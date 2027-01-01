import { newId, type CommandInput, type CommandName, type DamageEmailPrefill, type DamageStatement, type Mutation } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE, Gmail } from '../src/assistant/gmail.ts'
import { seal } from '../src/calendar/crypto.ts'
import { getDamageStatement } from '../src/finance/store.ts'
import { WINDOWS, server, staff } from './people.ts'

/**
 * Emailing a job's damage and loss statement to the client (ADR 0252, step
 * 3): from the operations mailbox, with the statement as a PDF, only once the
 * office has turned it on and every line has a charge. Gmail and Google are
 * stood in for; what the app hands Gmail is read back.
 */

const SECRET = 'google-secret'

function m<N extends CommandName>(name: N, args: CommandInput<N>): Mutation {
  return { id: newId(), name, args, createdAt: new Date().toISOString() } as Mutation
}

function fakeGmail() {
  const sent: Buffer[] = []
  let answer = 200
  /** Takes what it's handed and then answers with trouble of its own, as a Gmail that has the email and doesn't say so. */
  let lost = 0
  /** Whether a look in Sent shows what was taken. */
  let shown = true
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('https://oauth2.googleapis.com/token')) return json({ access_token: 'access', expires_in: 3600 })
    if (url === 'https://gmail.test/messages/send') {
      if (answer !== 200) return json({ error: { message: 'no' } }, answer)
      const { raw } = JSON.parse(String(init?.body)) as { raw: string }
      sent.push(Buffer.from(raw, 'base64url'))
      if (lost) return json({ error: { message: 'backend error' } }, lost)
      return json({ id: `g${sent.length}`, threadId: `t${sent.length}` })
    }
    // A look in Sent for an email's own mark (ADR 0362), by its Message-ID.
    const asked = url.startsWith('https://gmail.test/messages?') ? new URL(url).searchParams.get('q') : null
    if (asked?.startsWith('rfc822msgid:'))
      return json({ messages: sent.flatMap((raw, i) => (shown && raw.toString('utf8').includes(`Message-ID: <${asked.slice('rfc822msgid:'.length)}>`) ? [{ id: `g${i + 1}`, threadId: `t${i + 1}` }] : [])) })
    if (url.startsWith('https://gmail.test/messages')) return json({ messages: [] })
    return new Response('{}', { status: 404 })
  }) as typeof globalThis.fetch
  return { fetch, sent, fail: (status: number) => (answer = status), lose: (status: number) => (lost = status), show: (on: boolean) => (shown = on) }
}

async function setup() {
  const gmail = fakeGmail()
  const { app, db } = await server({
    calendar: { clientId: 'client', clientSecret: SECRET, fetch: gmail.fetch, gapMs: 0, settleMs: 3_600_000, pollMs: 0 },
    gmail: new Gmail(gmail.fetch, 'https://gmail.test'),
    mx: async () => true,
    recheckMs: 0,
  })
  const adam = await staff(app, db, 'Adam Byrne', WINDOWS, 'office')
  const send = async (...mutations: Mutation[]) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/sync/push',
      cookies: adam.cookies,
      headers: { 'user-agent': WINDOWS },
      payload: { clientId: 'office', mutations },
    })
    for (const r of res.json().results) expect(r).toMatchObject({ status: 'applied' })
  }
  const base = { department: 'audio', category: '', isCase: false, notes: '' } as const
  const at = '2026-12-06T10:00:00.000Z'
  await send(
    m('office.update', {
      name: 'Session Hire office',
      phone: '+353 1 234 5678',
      email: 'office@sessionhire.com',
      vatNumber: 'IE 1234567T',
      address: 'Unit 4, Docklands Business Park\nDublin 3',
    }),
    m('client.upsert', {
      id: 'liffey',
      name: 'Liffey Brands',
      contacts: [{ name: 'Ruairí Kelly', role: 'Producer', email: 'ruairi@example.com', phone: null }],
      notes: '',
      address: '14 Ormond Quay\nDublin 7',
    }),
    m('model.create', { id: 'y10p', name: 'd&b Y10P', tracking: 'serialised', valueCents: 150_000, ...base }),
    m('model.create', { id: 'xlr', name: 'XLR 10 m', tracking: 'bulk', valueCents: 2_000, ...base }),
    m('place.upsert', { id: 'bay', name: 'Bay A3', notes: '' }),
    m('asset.add', { id: 'spk', modelId: 'y10p', number: null, serial: '', placeId: 'bay', caseId: null, notes: '', fromCount: false }),
    m('project.create', { id: 'launch', name: 'Liffey Brands Launch', clientId: 'liffey', venueId: null, status: 'confirmed', notes: '' } as never),
    m('phase.add', { id: 'show', projectId: 'launch', name: 'Show', start: '2026-12-05', end: '2026-12-05', venueId: null, notes: '' } as never),
    m('fault.report', {
      id: 'blown',
      kind: 'damaged',
      assetId: 'spk',
      modelId: 'y10p',
      qty: 1,
      note: 'Blown driver',
      at,
      usable: false,
      projectId: 'launch',
    } as never),
    m('fault.report', {
      id: 'lost',
      kind: 'missing',
      assetId: null,
      modelId: 'xlr',
      qty: 3,
      note: 'Not in the van',
      at,
      usable: false,
      projectId: 'launch',
    } as never),
  )
  const connect = () =>
    app.assistantMailbox.connected({
      email: 'operations@sessionhire.com',
      sub: 'ops-sub',
      sealedKey: seal(SECRET, 'refresh', 'ops-sub'),
      by: adam.id,
      scopes: [GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE],
    })
  const prefill = () => app.inject({ url: '/api/jobs/launch/damage/email', cookies: adam.cookies })
  const post = (body: Record<string, unknown>) =>
    app.inject({ method: 'POST', url: '/api/jobs/launch/damage/email?client=office', cookies: adam.cookies, headers: { 'user-agent': WINDOWS }, payload: body })
  return { app, db, adam, gmail, send, connect, prefill, post }
}

const body = (key = 'press-one-1') => ({ to: ['ruairi@example.com'], subject: 'Damage and loss', message: 'Hi Ruairí, attached.', key, copy: true })

describe('emailing the damage statement (ADR 0252, step 3)', () => {
  it('stays off until the office turns it on, and sends nothing while it is', async () => {
    const s = await setup()
    await s.connect()
    await s.send(m('damage.charge', { id: 'blown', ask: 'amount', cents: 18_000 }))
    const first = (await s.prefill()).json() as DamageEmailPrefill
    expect(first).toMatchObject({ canSend: false, why: expect.stringContaining('Sending damage statements by email is off') })
    const refused = await s.post(body())
    expect(refused.statusCode).toBe(409)
    expect(s.gmail.sent).toHaveLength(0)
  })

  it("won't send while a line has no charge decided", async () => {
    const s = await setup()
    await s.connect()
    await s.send(m('quoting.damageEmail', { on: true }))
    const first = (await s.prefill()).json() as DamageEmailPrefill
    expect(first.canSend).toBe(false)
    expect(first.why).toMatch(/1 line of damage has no charge decided yet/)
    expect((await s.post(body())).statusCode).toBe(422)
    expect(s.gmail.sent).toHaveLength(0)
  })

  it('fills the compose box in, sends from operations@ with the PDF, keeps it on the statement, and sends one press once', async () => {
    const s = await setup()
    await s.connect()
    await s.send(
      m('quoting.damageEmail', { on: true }),
      m('damage.charge', { id: 'blown', ask: 'amount', cents: 18_000 }),
      m('damage.vat', { projectId: 'launch', on: true }),
    )

    const first = (await s.prefill()).json() as DamageEmailPrefill
    expect(first).toMatchObject({
      to: ['ruairi@example.com'],
      from: 'operations@sessionhire.com',
      fileName: 'Damage and loss - Liffey Brands Launch.pdf',
      canSend: true,
      why: null,
    })
    expect(first.message).toContain('Hi Ruairí,')
    // 180 + 3 × 20 = 240, with VAT at 23%: 295.20.
    expect(first.message).toContain('1 damaged and 1 not returned')
    expect(first.message).toContain('€295.20 including VAT')

    const res = await s.post(body())
    expect(res.statusCode, res.body).toBe(200)
    expect(res.json().emailed).toMatchObject({ to: ['ruairi@example.com'], by: 'Adam Byrne' })
    expect(s.gmail.sent).toHaveLength(1)
    const raw = s.gmail.sent[0]!.toString('utf8')
    expect(raw).toContain('To: ruairi@example.com')
    expect(raw).toContain('application/pdf')
    expect(raw).toContain('Damage and loss - Liffey Brands Launch.pdf')

    const statement = (await getDamageStatement(s.db.reads, 'launch')) as DamageStatement
    expect(statement).toMatchObject({ vat: true, emailed: { to: ['ruairi@example.com'], by: 'Adam Byrne' } })
    const kept = await s.db.reads.query<{ gross_cents: number; vat: boolean; pdf: number }>(
      'SELECT gross_cents, vat, length(pdf_base64) AS pdf FROM damage_emails',
    )
    expect(kept.rows).toEqual([{ gross_cents: 29_520, vat: true, pdf: expect.any(Number) }])

    // The same press again, after a lost signal: what it made, and no second email.
    const again = await s.post(body())
    expect(again.statusCode).toBe(200)
    expect(s.gmail.sent).toHaveLength(1)

    // The history says it, for whoever sees money.
    const history = await s.app.inject({ url: '/api/history', cookies: s.adam.cookies })
    expect(JSON.stringify(history.json())).toContain('Emailed the damage and loss statement for Liffey Brands Launch to the client')
  })

  it('says nothing went when Gmail turns it down', async () => {
    const s = await setup()
    await s.connect()
    await s.send(m('quoting.damageEmail', { on: true }), m('damage.charge', { id: 'blown', ask: 'none', cents: null }))
    s.gmail.fail(429)
    const res = await s.post(body())
    expect(res.statusCode).toBe(502)
    expect(res.json().error).toMatch(/Nothing was sent/)
    expect(await getDamageStatement(s.db.reads, 'launch')).toBeUndefined()
    // Turned down, the press is let go: it can go again.
    s.gmail.fail(200)
    expect((await s.post(body())).statusCode).toBe(200)
    expect(s.gmail.sent).toHaveLength(1)
  })

  it('says it may have gone when Gmail never answers, and looks in Sent before another goes (ADR 0362)', async () => {
    const s = await setup()
    await s.connect()
    await s.send(m('quoting.damageEmail', { on: true }), m('damage.charge', { id: 'blown', ask: 'none', cents: null }))
    // Gmail has it, doesn't say so, and hasn't filed it where a look finds it.
    s.gmail.lose(503)
    s.gmail.show(false)
    const first = await s.post(body())
    expect(first.statusCode).toBe(502)
    expect(first.json().error).toContain('Gmail didn’t confirm that it took this email, so it may have gone.')
    expect(first.json().error).not.toMatch(/Nothing was sent/)
    expect(await getDamageStatement(s.db.reads, 'launch')).toBeUndefined()
    // Pressed again at once: too soon to tell, nothing goes.
    s.gmail.lose(0)
    const soon = await s.post(body())
    expect(soon.statusCode).toBe(409)
    expect(soon.json().error).toContain('Give it a minute')
    expect(s.gmail.sent).toHaveLength(1)
    // It shows in Sent: the next press is answered with it, written down, and no second one goes.
    s.gmail.show(true)
    const found = await s.post(body())
    expect(found.statusCode, found.body).toBe(200)
    expect(s.gmail.sent).toHaveLength(1)
    expect((await getDamageStatement(s.db.reads, 'launch'))?.emailed).toMatchObject({ to: ['ruairi@example.com'] })
    expect((await s.db.query('SELECT 1 FROM damage_emails')).rows).toHaveLength(1)
    expect((await s.db.query('SELECT 1 FROM damage_email_sends')).rows).toHaveLength(0)
  })

  it('finds in Sent at once an email Gmail took without saying so (ADR 0362)', async () => {
    const s = await setup()
    await s.connect()
    await s.send(m('quoting.damageEmail', { on: true }), m('damage.charge', { id: 'blown', ask: 'none', cents: null }))
    s.gmail.lose(503)
    const res = await s.post(body())
    expect(res.statusCode, res.body).toBe(200)
    expect(s.gmail.sent).toHaveLength(1)
    expect((await s.db.query('SELECT 1 FROM damage_emails')).rows).toHaveLength(1)
  })
})
