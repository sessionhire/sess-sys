import { dayLabel, irishToday, newId, spanLabel, type CommandInput, type CommandName, type HistoryPage, type Mutation, type Quote, type QuoteEmail, type QuoteEmailPrefill } from '@sh/shared'
import { describe, expect, it, vi } from 'vitest'
import { GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE, Gmail } from '../src/assistant/gmail.ts'
import { seal } from '../src/calendar/crypto.ts'
import { encodedWord, mime } from '../src/finance/quote-email.ts'
import { WINDOWS, server, staff } from './people.ts'

/**
 * Sending a quote to the client by email (ADR 0101): from the operations
 * mailbox, with the quote as a PDF, once the office has turned it on and
 * connected the mailbox with sending allowed. Gmail and Google are stood in
 * for; what the app hands Gmail is read back as the client would get it.
 */

const SECRET = 'google-secret'
const today = irishToday()
const year = new Date().getFullYear() + 1

function m<N extends CommandName>(name: N, args: CommandInput<N>): Mutation {
  return { id: newId(), name, args, createdAt: new Date().toISOString() } as Mutation
}

/** Google's token endpoint and Gmail's send, with what was handed over kept to read. */
function fakeGmail() {
  const sent: { raw: Buffer; auth: string | null }[] = []
  let answer = 200
  /** Takes what it's handed and then answers with trouble of its own, as a Gmail that has the email and doesn't say so. */
  let lost = 0
  /** Whether a look in Sent shows what was taken: not yet, while Gmail is still filing it. */
  let shown = true
  /** Gmail gave each email an id of its own, so only the header beside it still carries the app's mark. */
  let ownIds = false
  /** What a look in Sent answers with, when Gmail can't be asked. */
  let looks = 200
  /** Whether Gmail has filed what was sent in Sent yet, as a read-back finds it. */
  let filed = true
  /** Each conversation's messages after the sent one, as the quote watcher reads them (ADR 0172). */
  const threads = new Map<string, Record<string, unknown>[]>()
  const sentAt = new Map<string, number>()
  /** Held: each send waits until let go, as a slow Gmail would. */
  let hold: Promise<void> | undefined
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('https://oauth2.googleapis.com/token')) return json({ access_token: 'access', expires_in: 3600 })
    if (url.startsWith('https://oauth2.googleapis.com/revoke')) return json({})
    if (url === 'https://gmail.test/messages/send') {
      if (hold) await hold
      if (answer !== 200) return json({ error: { message: 'no' } }, answer)
      const { raw } = JSON.parse(String(init?.body)) as { raw: string }
      sent.push({ raw: Buffer.from(raw, 'base64url'), auth: new Headers(init?.headers).get('authorization') })
      sentAt.set(`g${sent.length}`, Date.now())
      if (lost) return json({ error: { message: 'backend error' } }, lost)
      return json({ id: `g${sent.length}`, threadId: `t${sent.length}` })
    }
    // A look in Sent for an email's own mark (ADR 0362): by its Message-ID, then among the newest sent by the header beside it.
    const markOf = (raw: Buffer) => raw.toString('utf8').match(/^X-Session-Hire-Mark: (.+)$/m)?.[1] ?? ''
    const q = url.startsWith('https://gmail.test/messages?') ? new URL(url).searchParams : undefined
    if (q?.get('q')?.startsWith('rfc822msgid:') || q?.get('labelIds') === 'SENT') {
      if (looks !== 200) return json({ error: { message: 'no' } }, looks)
      const all = shown ? sent.map((e, i) => ({ id: `g${i + 1}`, threadId: `t${i + 1}`, mark: markOf(e.raw) })) : []
      const found = q.get('labelIds') ? all.reverse() : ownIds ? [] : all.filter((e) => e.mark === q.get('q')!.slice('rfc822msgid:'.length))
      return json({ messages: found.map(({ id, threadId }) => ({ id, threadId })) })
    }
    const heads = url.match(/^https:\/\/gmail\.test\/messages\/g(\d+)\?format=metadata/)
    if (heads) {
      const mark = markOf(sent[Number(heads[1]) - 1]!.raw)
      return json({ id: `g${heads[1]}`, internalDate: String(sentAt.get(`g${heads[1]}`)), payload: { headers: [{ name: 'X-Session-Hire-Mark', value: mark }, { name: 'Message-ID', value: ownIds ? '<CAown@mail.gmail.com>' : `<${mark}>` }] } })
    }
    const thread = url.match(/^https:\/\/gmail\.test\/threads\/(t\d+)\?format=metadata/)
    if (thread) {
      const n = thread[1]!.slice(1)
      const own = { id: `g${n}`, threadId: thread[1], labelIds: ['SENT'], internalDate: String(sentAt.get(`g${n}`) ?? 0), snippet: '', payload: { headers: [{ name: 'From', value: 'Session Hire <operations@sessionhire.com>' }] } }
      return json({ id: thread[1], messages: [own, ...(threads.get(thread[1]!) ?? [])] })
    }
    const one = url.match(/^https:\/\/gmail\.test\/messages\/(g\d+)\?format=minimal$/)
    if (one) return json({ id: one[1], labelIds: filed ? ['SENT'] : [] })
    if (url.startsWith('https://gmail.test/messages')) return json({ messages: [] })
    return new Response('{}', { status: 404 })
  }) as typeof globalThis.fetch
  return {
    fetch,
    sent,
    fail: (status: number) => (answer = status),
    lose: (status: number) => (lost = status),
    show: (on: boolean) => (shown = on),
    ownIds: (on: boolean) => (ownIds = on),
    failLooks: (status: number) => (looks = status),
    file: (on: boolean) => (filed = on),
    /** Something comes back into a conversation: a message with these headers and preview, now. */
    reply: (thread: string, id: string, headers: Record<string, string>, snippet: string, labels: string[] = ['INBOX']) =>
      threads.set(thread, [...(threads.get(thread) ?? []), { id, threadId: thread, labelIds: labels, internalDate: String(Date.now() + 1000), snippet, payload: { headers: Object.entries(headers).map(([name, value]) => ({ name, value })) } }]),
    holdSends: () => {
      let go!: () => void
      hold = new Promise((r) => (go = r))
      return () => ((hold = undefined), go())
    },
  }
}

/** The email as the client's mail program reads it: the headers, the text, and the PDF. */
function readMail(raw: Buffer) {
  const text = raw.toString('utf8')
  const [head, ...rest] = text.split('\r\n\r\n')
  const headers = Object.fromEntries(
    head!
      .replace(/\r\n[ \t]/g, ' ')
      .split('\r\n')
      .map((l) => [l.slice(0, l.indexOf(':')).toLowerCase(), l.slice(l.indexOf(':') + 1).trim()])
  )
  const boundary = headers['content-type']!.match(/boundary="([^"]+)"/)![1]!
  const parts = rest
    .join('\r\n\r\n')
    .split(`--${boundary}`)
    .slice(1, -1)
    .map((p) => {
      const [h, ...b] = p.replace(/^\r\n/, '').split('\r\n\r\n')
      return { head: h!, body: Buffer.from(b.join('\r\n\r\n').replace(/\s/g, ''), 'base64'), raw: b.join('\r\n\r\n') }
    })
  return { headers, parts }
}

/** The parts inside a multipart part, each with its head and its body decoded. */
function inner(part: { head: string; raw: string }): { head: string; body: Buffer; raw: string }[] {
  const boundary = part.head.match(/boundary="([^"]+)"/)![1]!
  return readMail(Buffer.from(`Content-Type: multipart/x; boundary="${boundary}"\r\n\r\n${part.raw}`)).parts
}

async function setup() {
  const gmail = fakeGmail()
  const { app, db } = await server({
    calendar: { clientId: 'client', clientSecret: SECRET, fetch: gmail.fetch, gapMs: 0, settleMs: 3_600_000, pollMs: 0 },
    gmail: new Gmail(gmail.fetch, 'https://gmail.test'),
    // No real DNS: "nomail.ie" takes no email, everything else does.
    mx: async (d: string) => d !== 'nomail.ie',
    recheckMs: 0,
  })
  const adam = await staff(app, db, 'Adam Byrne', WINDOWS, 'office')
  const send = async (...mutations: Mutation[]) => {
    const res = await app.inject({ method: 'POST', url: '/api/sync/push', cookies: adam.cookies, headers: { 'user-agent': WINDOWS }, payload: { clientId: 'office', mutations } })
    for (const r of res.json().results) expect(r).toMatchObject({ status: 'applied' })
  }
  await send(
    m('office.update', { name: 'Session Hire office', phone: '+353 1 234 5678', email: 'office@sessionhire.com', vatNumber: 'IE 1234567T', address: 'Unit 4, Docklands Business Park\nDublin 3' }),
    m('client.upsert', { id: 'liffey', name: 'Liffey Brands', contacts: [{ name: 'Ruairí Kelly', role: 'Producer', email: 'ruairi@example.com', phone: null }, { name: 'Accounts', role: 'Accounts', email: null, phone: null }], notes: '', address: '14 Ormond Quay\nDublin 7' }),
    m('project.create', { id: 'launch', name: 'Liffey Brands Launch', clientId: 'liffey', venueId: null, status: 'enquiry', kind: 'gig', notes: '' } as never),
    m('phase.add', { id: 'show', projectId: 'launch', name: 'Show', start: `${year}-03-04`, end: `${year}-03-05`, venueId: null, notes: '' } as never),
    m('quoting.update', { nextNumber: 1115, terms: 'Payment within 30 days of the invoice.', bank: 'Session Hire Ltd\nIBAN IE00 BANK 0000 0000 0000 00' }),
    m('quote.save', { id: 'q1', projectId: 'launch', lines: [{ id: 'l1', kind: 'other', what: 'Delivery to the venue', ref: null, group: '', qty: 1, days: 1, per: 'once', unitCents: 18000, vat: '13.5', discountPct: 0 }], discountPct: 0, notes: 'Load in from 8am.', depositPct: 50 } as never)
  )
  const mailbox = app.assistantMailbox
  const connect = (scopes: string[]) => mailbox.connected({ email: 'operations@sessionhire.com', sub: 'ops-sub', sealedKey: seal(SECRET, 'refresh', 'ops-sub'), by: adam.id, scopes })
  const prefill = (id = 'q1') => app.inject({ url: `/api/quotes/${id}/email`, cookies: adam.cookies })
  const post = (body: Record<string, unknown>, id = 'q1') => app.inject({ method: 'POST', url: `/api/quotes/${id}/email?client=office`, cookies: adam.cookies, headers: { 'user-agent': WINDOWS }, payload: body })
  return { app, db, adam, gmail, send, connect, prefill, post }
}

describe('sending a quote to the client by email (ADR 0101)', () => {
  it('fills the compose box in, then sends from operations@ with the PDF, numbering the quote and keeping a record', async () => {
    const s = await setup()
    await s.send(m('quoting.email', { on: true }))
    await s.connect([GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE])

    // The compose box: the client's contacts that have an address, the number the quote will get, and the sums in words.
    const first = (await s.prefill()).json() as QuoteEmailPrefill
    expect(first).toMatchObject({ to: ['ruairi@example.com'], subject: 'Quote 1115 from Session Hire: Liffey Brands Launch', from: 'operations@sessionhire.com', fileName: 'Quote 1115 - Liffey Brands Launch.pdf', number: 1115, canSend: true, why: null })
    expect(first.message).toContain('Hi Ruairí,')
    expect(first.message).toContain(`quote 1115, €204.30 including VAT`)
    expect(first.message).toContain('A deposit of €102.15 confirms the booking.')
    expect(first.message).toContain('Adam Byrne\nSession Hire · +353 1 234 5678')
    // No link for the client to accept while that's off (ADR 0121); once on, the version's own link, on the app's address.
    expect(first.message).not.toContain('/q/')
    await s.send(m('quoting.online', { on: true }))
    expect(((await s.prefill()).json() as QuoteEmailPrefill).message).toMatch(/To accept it, use this link: http:\/\/[^/]+\/q\/[A-Za-z0-9_-]{24}\n/)

    const res = await s.post({ to: ['ruairi@example.com', 'accounts@example.com'], subject: first.subject, message: 'Hi Ruairí,\n\nQuote attached as discussed.\n\nAdam', number: 1115 })
    expect(res.statusCode, res.body).toBe(200)
    const { email } = res.json() as { email: QuoteEmail }
    expect(email).toMatchObject({ quoteId: 'q1', projectId: 'launch', version: 1, number: 1115, by: 'Adam Byrne', from: 'operations@sessionhire.com', to: ['ruairi@example.com', 'accounts@example.com'], subject: first.subject })

    // What Gmail was handed: from operations@, replies to Adam and operations@, the message, and the quote as a PDF.
    expect(s.gmail.sent).toHaveLength(1)
    expect(s.gmail.sent[0]!.auth).toBe('Bearer access')
    const mail = readMail(s.gmail.sent[0]!.raw)
    expect(mail.headers).toMatchObject({
      from: 'Session Hire <operations@sessionhire.com>',
      to: 'ruairi@example.com, accounts@example.com',
      'reply-to': 'Adam Byrne <adam@sessionhire.com>, operations@sessionhire.com',
      subject: 'Quote 1115 from Session Hire: Liffey Brands Launch',
      'mime-version': '1.0',
    })
    expect(mail.parts).toHaveLength(2)
    // The message as typed for a mail program that shows only text, and laid out beside it (ADR 0187).
    expect(mail.parts[0]!.head).toContain('multipart/alternative')
    const [plain, laid] = inner(mail.parts[0]!)
    expect(plain!.head).toContain('text/plain; charset=UTF-8')
    expect(plain!.body.toString('utf8')).toBe('Hi Ruairí,\r\n\r\nQuote attached as discussed.\r\n\r\nAdam')
    expect(laid!.head).toContain('text/html; charset=UTF-8')
    const html = laid!.body.toString('utf8')
    expect(html).toContain('<p class="sh-ink"')
    expect(html).toContain('Hi Ruairí,')
    expect(html).toContain('Quote attached as discussed.')
    expect(html).toContain('€204.30')
    expect(html).toContain(`5 March ${year}`)
    expect(html).toContain('VAT number IE 1234567T')
    expect(html).toContain('Quote 1115 - Liffey Brands Launch.pdf')
    // Answers taken online: the button to the version's own link, on the app's address.
    expect(html).toMatch(/<a href="http:\/\/[^/"]+\/q\/[A-Za-z0-9_-]{24}"[^>]*>View and accept the quote<\/a>/)
    // No logo put up: the company's name in words, and no picture carried.
    expect(html).not.toContain('cid:')
    expect(mail.parts[1]!.head).toContain('application/pdf; name="Quote 1115 - Liffey Brands Launch.pdf"')
    expect(mail.parts[1]!.head).toContain('Content-Disposition: attachment; filename="Quote 1115 - Liffey Brands Launch.pdf"')
    expect(mail.parts[1]!.body.subarray(0, 5).toString()).toBe('%PDF-')
    expect(mail.parts[1]!.body.toString('latin1')).toContain('(Quote 1115 for Liffey Brands Launch)\nendobj')

    // The quote went: sent today, as quote 1115, and the enquiry is quoted; the record is on the feed for every device that sees money.
    expect(await s.adam.record('quote', 'q1')).toMatchObject({ status: 'sent', sentOn: today, number: 1115 })
    expect(await s.adam.record('project', 'launch')).toMatchObject({ status: 'quoted' })
    expect(await s.adam.record('quoteEmail', email.id)).toMatchObject({ id: email.id, to: ['ruairi@example.com', 'accounts@example.com'] })
    const history = (await s.adam.history()) as HistoryPage
    const words = history.entries.map((e) => e.what)
    expect(words).toContain(`Marked version 1 of the quote for Liffey Brands Launch as sent to the client on ${dayLabel(today)}`)
    expect(words).toContain('Emailed version 1 of the quote for Liffey Brands Launch to the client, to 2 addresses')
    expect(history.entries.find((e) => e.command === 'quote.email')?.who).toMatchObject({ kind: 'staff', name: 'Adam Byrne' })
    // The office's record: the PDF that went, and the message, kept on the server; the export leaves the PDF out.
    const { rows } = await s.db.query<{ message: string; gmail_id: string; sent_by: string; size: number }>('SELECT message, gmail_id, sent_by, length(pdf_base64) AS size FROM quote_emails')
    expect(rows).toEqual([expect.objectContaining({ message: 'Hi Ruairí,\n\nQuote attached as discussed.\n\nAdam', gmail_id: 'g1', sent_by: s.adam.id })])
    expect(rows[0]!.size).toBeGreaterThan(1000)

    // Sent again, to one more address: another record, the quote as it is, and the history says again.
    const again = await s.post({ to: ['md@example.com'], subject: 'Quote 1115, again', message: 'For your files.' })
    expect(again.statusCode, again.body).toBe(200)
    expect(s.gmail.sent).toHaveLength(2)
    expect((await s.adam.history()).entries.map((e) => e.what)).toContain('Emailed version 1 of the quote for Liffey Brands Launch to the client again')
    // Sent again from the box that showed the number 1115, after a quote elsewhere could have taken it: the number stands.
    expect((await s.prefill()).json()).toMatchObject({ number: 1115, subject: 'Quote 1115 from Session Hire: Liffey Brands Launch' })
  })

  it('goes again for the job as it was first sent, to the client it went to at the address they have now (ADR 0307)', async () => {
    const s = await setup()
    await s.send(m('quoting.email', { on: true }))
    await s.connect([GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE])
    const went = (await s.prefill()).json() as QuoteEmailPrefill
    const when = spanLabel({ start: `${year}-03-04`, end: `${year}-03-05` })
    expect(went.message).toContain(`Please find our quote for Liffey Brands Launch on ${when} attached`)
    expect((await s.post({ to: went.to, subject: went.subject, message: went.message })).statusCode).toBe(200)

    // The job is longer, renamed and someone else's since; the client it was for has a new address.
    await s.send(
      m('phase.update', { id: 'show', start: `${year}-03-04`, end: `${year}-03-08` } as never),
      m('client.upsert', { id: 'agency', name: 'Tolka Agency', contacts: [{ name: 'Orla Fay', role: '', email: 'orla@example.com', phone: null }], notes: '' }),
      m('client.upsert', { id: 'liffey', name: 'Liffey Brands', contacts: [{ name: 'Ruairí Kelly', role: 'Producer', email: 'ruairi.kelly@example.com', phone: null }], notes: '', address: '14 Ormond Quay\nDublin 7' }),
      m('project.update', { id: 'launch', name: 'Agency Launch', clientId: 'agency' })
    )
    const again = (await s.prefill()).json() as QuoteEmailPrefill
    expect(again).toMatchObject({ to: ['ruairi.kelly@example.com'], subject: went.subject, fileName: went.fileName })
    expect(again.message).toContain(`Please find our quote for Liffey Brands Launch on ${when} attached`)
    expect((await s.post({ to: again.to, subject: again.subject, message: again.message })).statusCode).toBe(200)
    const [mail] = [readMail(s.gmail.sent[1]!.raw)]
    expect(mail.parts[1]!.head).toContain('filename="Quote 1115 - Liffey Brands Launch.pdf"')
    expect(inner(mail.parts[0]!)[1]!.body.toString('utf8')).toContain(when)
    expect((await s.adam.record<Quote>('quote', 'q1')).forJob).toMatchObject({ name: 'Liffey Brands Launch', client: { id: 'liffey' }, phases: [{ id: 'show', start: `${year}-03-04`, end: `${year}-03-05` }] })
  })

  it('sends nothing until it is turned on and the mailbox is connected with sending allowed, and says why', async () => {
    const s = await setup()
    const body = { to: ['ruairi@example.com'], subject: 'Quote', message: 'Hi' }
    expect((await s.prefill()).json()).toMatchObject({ canSend: false, why: expect.stringContaining('Sending quotes by email is off') })
    expect((await s.post(body)).json()).toMatchObject({ error: expect.stringContaining('off. Turn it on under Admin') })

    await s.send(m('quoting.email', { on: true }))
    expect((await s.prefill()).json()).toMatchObject({ canSend: false, from: null, why: expect.stringContaining('isn’t connected') })
    expect((await s.post(body)).statusCode).toBe(409)

    // Connected before sending was asked for: it reads, and says to connect again to send.
    await s.connect([GMAIL_READ_SCOPE])
    expect(await (await s.app.inject({ url: '/api/assistant/mailbox', cookies: s.adam.cookies })).json()).toMatchObject({ state: 'on', canSend: false })
    const readOnly = await s.post(body)
    expect(readOnly.statusCode).toBe(409)
    expect(readOnly.json().error).toContain('connected to read only')

    await s.connect([GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE])
    expect((await s.post({ ...body, to: ['not an address'] })).json()).toMatchObject({ error: 'That email address doesn’t look right.' })
    expect((await s.post({ ...body, to: [] })).json()).toMatchObject({ error: 'Say who it goes to.' })
    expect((await s.post({ ...body, subject: '  ' })).json()).toMatchObject({ error: 'A subject is needed.' })
    expect((await s.post(body, 'nothing')).statusCode).toBe(404)
    // Nothing went, and the quote is still a draft.
    expect(s.gmail.sent).toHaveLength(0)
    expect(await s.adam.record('quote', 'q1')).toMatchObject({ status: 'draft', number: null })

    // Gmail turns it down before taking it (ADR 0130): the quote has its number but is still a draft, nothing went and no
    // record is kept, and it says so, so Send again or printing it uses the same number.
    s.gmail.fail(429)
    const down = await s.post(body)
    expect(down.statusCode).toBe(502)
    expect(down.json().error).toContain('Nothing was sent')
    expect(down.json().error).toContain('It keeps number 1115 and is still a draft')
    expect(await s.adam.record('quote', 'q1')).toMatchObject({ status: 'draft', number: 1115 })
    expect((await s.prefill()).json()).toMatchObject({ number: 1115 })
    expect((await s.db.query('SELECT 1 FROM quote_emails')).rows).toHaveLength(0)
    // Google no longer lets the app at the mailbox: said so until it's connected again.
    s.gmail.fail(403)
    expect((await s.post(body)).json().error).toContain('Google won’t let the app send')
    expect(await (await s.app.inject({ url: '/api/assistant/mailbox', cookies: s.adam.cookies })).json()).toMatchObject({ state: 'reconnect', canSend: false })
    expect((await s.post(body)).statusCode).toBe(409)
  })

  it('copies in the staff the office chose on every quote email, ticked as it opens, and only them (Colly, 14 December 2026)', async () => {
    const s = await setup()
    await s.send(m('quoting.email', { on: true }))
    await s.connect([GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE])
    await s.send(m('person.upsert', { id: 'olan', name: 'Olan Byrne', kind: 'staff', email: 'olan@sessionhire.com', phone: null, skills: [], dayRateCents: null, notes: '' }))
    await s.send(m('person.upsert', { id: 'nomail', name: 'No Mail', kind: 'staff', email: null, phone: null, skills: [], dayRateCents: null, notes: '' }))
    expect(((await s.prefill()).json() as QuoteEmailPrefill).cc).toEqual([])
    await s.send(m('quoting.quoteCc', { people: ['olan', 'nomail'] }))
    const start = (await s.prefill()).json() as QuoteEmailPrefill
    // Only those with an address; the one with none is left off.
    expect(start.cc).toEqual([{ name: 'Olan Byrne', address: 'olan@sessionhire.com' }])
    // An address the office never chose doesn't go, even if sent.
    const res = await s.post({ to: ['ruairi@example.com'], subject: start.subject, message: 'Attached.', number: start.number, key: 'press-cc-1234', cc: ['olan@sessionhire.com', 'someone@example.com'] })
    expect(res.statusCode, res.body).toBe(200)
    expect((res.json() as { email: QuoteEmail }).email.cc).toEqual(['olan@sessionhire.com'])
    expect(readMail(s.gmail.sent[0]!.raw).headers.cc).toBe('olan@sessionhire.com')
  })

  it('sends one email for one press however often it is asked, copies the sender, and reads it back from Sent (ADR 0171)', async () => {
    const s = await setup()
    await s.send(m('quoting.email', { on: true }))
    await s.connect([GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE])
    const start = (await s.prefill()).json() as QuoteEmailPrefill
    // The copy goes to whoever is sending: Adam, not the mailbox.
    expect(start.me).toBe('adam@sessionhire.com')
    const body = { to: ['ruairi@example.com'], subject: start.subject, message: 'Attached.', number: start.number, key: 'press-one-1234', copy: true }

    // Gmail is slow: while the first ask is going, the same press asked again waits rather than sends, and says so.
    const go = s.gmail.holdSends()
    const first = s.post(body)
    await new Promise((r) => setTimeout(r, 300))
    expect((await s.app.inject({ url: '/api/quotes/q1/email/sends/press-one-1234', cookies: s.adam.cookies })).json()).toEqual({ state: 'sending' })
    const meanwhile = await s.post(body)
    expect(meanwhile.statusCode).toBe(409)
    expect(meanwhile.json().error).toContain('still going')
    go()
    const res = await first
    expect(res.statusCode, res.body).toBe(200)
    const { email } = res.json() as { email: QuoteEmail }
    // Gmail filed it in Sent, read back before the answer; the copy went to Adam, hidden from the client.
    expect(email).toMatchObject({ copyTo: 'adam@sessionhire.com' })
    expect(email.inSentAt).toEqual(expect.any(String))
    const mail = readMail(s.gmail.sent[0]!.raw)
    expect(mail.headers.bcc).toBe('adam@sessionhire.com')
    expect(mail.headers.to).toBe('ruairi@example.com')

    // Asked again after a lost signal: the same email back, and nothing more sent.
    const again = await s.post(body)
    expect(again.statusCode).toBe(200)
    expect((again.json() as { email: QuoteEmail }).email.id).toBe(email.id)
    expect(s.gmail.sent).toHaveLength(1)
    expect((await s.app.inject({ url: '/api/quotes/q1/email/sends/press-one-1234', cookies: s.adam.cookies })).json()).toMatchObject({ state: 'sent', email: { id: email.id } })
    // A press the server never heard of: not gone, so it can go.
    expect((await s.app.inject({ url: '/api/quotes/q1/email/sends/never-pressed-1', cookies: s.adam.cookies })).json()).toEqual({ state: 'none' })

    // A new press without the copy, Gmail slow to file it: sent, not yet in Sent, and no Bcc.
    s.gmail.file(false)
    const second = await s.post({ ...body, key: 'press-two-1234', copy: false })
    expect(second.statusCode).toBe(200)
    expect((second.json() as { email: QuoteEmail }).email).toMatchObject({ copyTo: null, inSentAt: null })
    expect(readMail(s.gmail.sent[1]!.raw).headers.bcc).toBeUndefined()
    expect(s.gmail.sent).toHaveLength(2)

    // A press the server stopped before Gmail was handed anything (held long ago, no mark kept, no email): asked about, it
    // can't say; pressed again, there is nothing to look for in Sent, so it goes (ADR 0362).
    await s.db.query(`INSERT INTO quote_email_sends (key, quote_id, started_at) VALUES ('press-lost-1234', 'q1', now() - interval '10 minutes')`)
    expect((await s.app.inject({ url: '/api/quotes/q1/email/sends/press-lost-1234', cookies: s.adam.cookies })).json()).toEqual({ state: 'unsure' })
    const lost = await s.post({ ...body, key: 'press-lost-1234' })
    expect(lost.statusCode, lost.body).toBe(200)
    expect(s.gmail.sent).toHaveLength(3)
  })

  it('a press Gmail turns down can be pressed again, and goes once', async () => {
    const s = await setup()
    await s.send(m('quoting.email', { on: true }))
    await s.connect([GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE])
    const start = (await s.prefill()).json() as QuoteEmailPrefill
    const body = { to: ['ruairi@example.com'], subject: start.subject, message: 'Attached.', number: start.number, key: 'press-retry-12' }
    s.gmail.fail(429)
    const refused = await s.post(body)
    expect(refused.statusCode).toBe(502)
    expect(refused.json().error).toContain('Nothing was sent')
    expect((await s.app.inject({ url: '/api/quotes/q1/email/sends/press-retry-12', cookies: s.adam.cookies })).json()).toEqual({ state: 'none' })
    s.gmail.fail(200)
    expect((await s.post(body)).statusCode).toBe(200)
    expect(s.gmail.sent).toHaveLength(1)
  })

  describe('an email goes once, and only what is known is said (ADR 0362)', () => {
    const ready = async () => {
      const s = await setup()
      await s.send(m('quoting.email', { on: true }))
      await s.connect([GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE])
      const start = (await s.prefill()).json() as QuoteEmailPrefill
      const body = { to: ['ruairi@example.com'], subject: start.subject, message: 'Attached.', number: start.number, key: 'press-once-123' }
      const state = async (key = body.key) => (await s.app.inject({ url: `/api/quotes/q1/email/sends/${key}`, cookies: s.adam.cookies })).json()
      return { s, body, state }
    }

    it('carries a mark of its own, as its Message-ID and in a header beside it', async () => {
      const { s, body } = await ready()
      expect((await s.post(body)).statusCode).toBe(200)
      const { headers } = readMail(s.gmail.sent[0]!.raw)
      expect(headers['message-id']).toMatch(/^<sh\.[0-9a-f]{32}@sessionhire\.com>$/)
      expect(`<${headers['x-session-hire-mark']}>`).toBe(headers['message-id'])
    })

    it('finds in Sent an email Gmail took without saying so, and records it: sent, once', async () => {
      const { s, body, state } = await ready()
      s.gmail.lose(503)
      const res = await s.post(body)
      expect(res.statusCode, res.body).toBe(200)
      expect((res.json() as { email: QuoteEmail }).email).toMatchObject({ to: ['ruairi@example.com'], number: 1115 })
      expect(s.gmail.sent).toHaveLength(1)
      expect(await s.adam.record('quote', 'q1')).toMatchObject({ status: 'sent', number: 1115 })
      expect(await state()).toMatchObject({ state: 'sent' })
      expect((await s.db.query('SELECT 1 FROM quote_email_sends')).rows).toHaveLength(0)
      // Pressed again all the same: the same email back, nothing more sent.
      s.gmail.lose(0)
      expect((await s.post(body)).statusCode).toBe(200)
      expect(s.gmail.sent).toHaveLength(1)
    })

    it('says it may have gone when Gmail never answers and it is not in Sent yet, holds the press, and looks before another goes', async () => {
      const { s, body, state } = await ready()
      // Gmail has it but hasn't filed it where a look finds it.
      s.gmail.lose(503)
      s.gmail.show(false)
      const first = await s.post(body)
      expect(first.statusCode).toBe(502)
      expect(first.json().error).toContain('Gmail didn’t confirm that it took this email, so it may have gone.')
      expect(first.json().error).toContain('It has number 1115 and stays a draft until it’s known.')
      expect(first.json().error).not.toContain('Nothing was sent')
      expect(await state()).toEqual({ state: 'unsure' })
      expect(await s.adam.record('quote', 'q1')).toMatchObject({ status: 'draft', number: 1115 })
      expect((await s.db.query('SELECT 1 FROM quote_emails')).rows).toHaveLength(0)

      // Pressed again at once, from this box or a new one: too soon to tell, and nothing goes.
      s.gmail.lose(0)
      for (const key of [body.key, 'press-other-12']) {
        const soon = await s.post({ ...body, key })
        expect(soon.statusCode).toBe(409)
        expect(soon.json().error).toContain('Give it a minute')
      }
      expect(s.gmail.sent).toHaveLength(1)

      // It shows in Sent after all: the next press is answered with it, written down as it went, and no second one goes.
      s.gmail.show(true)
      const found = await s.post({ ...body, key: 'press-other-12', message: 'Typed over since.' })
      expect(found.statusCode, found.body).toBe(200)
      expect((found.json() as { email: QuoteEmail }).email).toMatchObject({ to: ['ruairi@example.com'], number: 1115 })
      expect((await s.db.query('SELECT message, send_key FROM quote_emails')).rows).toEqual([{ message: 'Attached.', send_key: 'press-once-123' }])
      expect(s.gmail.sent).toHaveLength(1)
      expect(await s.adam.record('quote', 'q1')).toMatchObject({ status: 'sent', number: 1115 })
      expect(await state()).toMatchObject({ state: 'sent' })
      expect((await s.db.query('SELECT 1 FROM quote_email_sends')).rows).toHaveLength(0)
    })

    it('finds it by the header beside it when Gmail gave the email an id of its own', async () => {
      const { s, body } = await ready()
      s.gmail.lose(503)
      s.gmail.ownIds(true)
      const res = await s.post(body)
      expect(res.statusCode, res.body).toBe(200)
      expect(s.gmail.sent).toHaveLength(1)
      expect((await s.db.query('SELECT gmail_id FROM quote_emails')).rows).toEqual([{ gmail_id: 'g1' }])
    })

    it('lets a press go a minute on when its email never reached Sent, and sends then', async () => {
      const { s, body, state } = await ready()
      s.gmail.fail(503)
      expect((await s.post(body)).statusCode).toBe(502)
      expect(await state()).toEqual({ state: 'unsure' })
      await s.db.query(`UPDATE quote_email_sends SET unsure_at = now() - interval '2 minutes'`)
      s.gmail.fail(200)
      const res = await s.post(body)
      expect(res.statusCode, res.body).toBe(200)
      expect(s.gmail.sent).toHaveLength(1)
      expect((await s.db.query('SELECT 1 FROM quote_emails')).rows).toHaveLength(1)
    })

    it('sends nothing more while Gmail cannot be asked whether the last one went', async () => {
      const { s, body } = await ready()
      s.gmail.lose(503)
      s.gmail.show(false)
      expect((await s.post(body)).statusCode).toBe(502)
      await s.db.query(`UPDATE quote_email_sends SET unsure_at = now() - interval '2 minutes'`)
      s.gmail.lose(0)
      s.gmail.failLooks(503)
      const res = await s.post({ ...body, key: 'press-other-12' })
      expect(res.statusCode).toBe(502)
      expect(res.json().error).toContain('can’t tell whether the last one went')
      expect(s.gmail.sent).toHaveLength(1)
    })

    it('looks in Sent for a press the server stopped part way through, before anything more goes', async () => {
      const { s, body } = await ready()
      s.gmail.lose(503)
      s.gmail.show(false)
      expect((await s.post(body)).statusCode).toBe(502)
      // As a server that stopped mid-send leaves it: held, its mark kept, never marked unsure.
      await s.db.query(`UPDATE quote_email_sends SET unsure_at = NULL, started_at = now() - interval '10 minutes'`)
      s.gmail.lose(0)
      s.gmail.show(true)
      const res = await s.post({ ...body, key: 'press-other-12' })
      expect(res.statusCode, res.body).toBe(200)
      expect(s.gmail.sent).toHaveLength(1)
      expect(await s.adam.record('quote', 'q1')).toMatchObject({ status: 'sent' })
    })
  })

  it('checks the addresses before Send: a domain that takes no email, and a slip in a common one', async () => {
    const s = await setup()
    const res = await s.app.inject({ method: 'POST', url: '/api/quotes/email/check', cookies: s.adam.cookies, payload: { to: ['anna@gmial.com', 'bob@nomail.ie', 'ruairi@example.com', 'not an address'] } })
    expect(res.statusCode).toBe(200)
    expect(res.json().addresses).toEqual([
      { address: 'anna@gmial.com', problem: null, suggest: 'anna@gmail.com' },
      { address: 'bob@nomail.ie', problem: 'nomail.ie can’t receive email, so it would bounce. Check the spelling.', suggest: null },
      { address: 'ruairi@example.com', problem: null, suggest: null },
    ])
  })

  it('watches the email for what comes back: a delay, then a bounce, and the client’s reply, each told to the sender (ADR 0172)', async () => {
    const s = await setup()
    await s.send(m('quoting.email', { on: true }))
    await s.connect([GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE])
    const start = (await s.prefill()).json() as QuoteEmailPrefill
    const res = await s.post({ to: ['ruairi@example.com', 'accounts@example.com'], subject: start.subject, message: 'Attached.', number: start.number, key: 'press-watch-12' })
    const { email } = res.json() as { email: QuoteEmail }
    expect(email).toMatchObject({ threadId: 't1', bounced: null, delayed: null, replies: 0, reply: null })
    const watch = s.app.quoteWatch

    // Nothing back yet: looked at, nothing said.
    expect(await watch.look()).toBe(1)
    expect(await s.adam.record('quoteEmail', email.id)).toMatchObject({ bounced: null, replies: 0 })
    // Looked at again only once its time comes: five minutes in the first hour.
    expect(await watch.look()).toBe(0)

    // The mail system is still trying for one address.
    s.gmail.reply('t1', 'd1', { From: 'Mail Delivery Subsystem <mailer-daemon@googlemail.com>', Subject: 'Delivery Status Notification (Delay)' }, 'Message delayed. Your message to accounts@example.com has not been delivered yet. Gmail will keep trying.')
    await s.db.query('UPDATE quote_emails SET looked_at = NULL')
    await watch.look()
    expect(await s.adam.record('quoteEmail', email.id)).toMatchObject({ delayed: { to: ['accounts@example.com'] }, bounced: null })

    // Then it gives up: a bounce, for that address, said why in plain words; the delay is gone.
    s.gmail.reply('t1', 'b1', { From: 'Mail Delivery Subsystem <mailer-daemon@googlemail.com>', Subject: 'Delivery Status Notification (Failure)', 'X-Failed-Recipients': 'accounts@example.com', 'Content-Type': 'multipart/report; report-type=delivery-status; boundary="x"' }, 'Address not found Your message wasn&#39;t delivered to accounts@example.com because the address couldn&#39;t be found')
    // And the client writes back.
    s.gmail.reply('t1', 'r1', { From: 'Ruairí Kelly <ruairi@example.com>', Subject: 'Re: ' + start.subject }, 'Thanks, looks good. Can we add a second mic?')
    await s.db.query('UPDATE quote_emails SET looked_at = NULL')
    await watch.look()
    const after = (await s.adam.record('quoteEmail', email.id)) as QuoteEmail
    expect(after.bounced).toMatchObject({ to: ['accounts@example.com'], why: 'the address doesn’t exist' })
    expect(after.delayed).toBeNull()
    expect(after).toMatchObject({ replies: 1, reply: { from: 'Ruairí Kelly' } })

    // Said once each in the history, as the app's own, and so told to Adam, who sent it.
    const words = ((await s.adam.history()) as HistoryPage).entries.map((e) => e.what)
    expect(words.filter((w) => w.startsWith('The email with the quote for Liffey Brands Launch bounced'))).toEqual(['The email with the quote for Liffey Brands Launch bounced for accounts@example.com: the address doesn’t exist'])
    expect(words).toContain('Ruairí Kelly replied to the email with the quote for Liffey Brands Launch')
    expect(words).toContain('The email with the quote for Liffey Brands Launch is delayed for accounts@example.com: the mail system is still trying')
    const notices = (await s.app.inject({ url: '/api/notices', cookies: s.adam.cookies })).json() as { notices: { what: string; why: string; about: { entity: string } }[] }
    expect(notices.notices.map((n) => n.what)).toContain('The email with the quote for Liffey Brands Launch bounced for accounts@example.com: the address doesn’t exist')
    expect(notices.notices.find((n) => n.what.includes('bounced'))).toMatchObject({ why: 'sent', about: { entity: 'quoteEmail' } })

    // Read again with nothing new: nothing said twice.
    await s.db.query('UPDATE quote_emails SET looked_at = NULL')
    await watch.look()
    const again = ((await s.adam.history()) as HistoryPage).entries.map((e) => e.what)
    expect(again.length).toBe(words.length)

    // A week on, it's no longer watched.
    await s.db.query(`UPDATE quote_emails SET sent_at = now() - interval '8 days', looked_at = NULL`)
    expect(await watch.look()).toBe(0)
  })

  it('gives the quote as a PDF to look at, and the PDF that went', async () => {
    const s = await setup()
    const draft = await s.app.inject({ url: '/api/quotes/q1/pdf', cookies: s.adam.cookies })
    expect(draft.statusCode).toBe(200)
    expect(draft.headers['content-type']).toBe('application/pdf')
    expect(draft.headers['content-disposition']).toBe(`inline; filename="Draft quote - Liffey Brands Launch.pdf"; filename*=UTF-8''Draft%20quote%20-%20Liffey%20Brands%20Launch.pdf`)
    expect(draft.rawPayload.subarray(0, 5).toString()).toBe('%PDF-')
    expect(draft.rawPayload.toString('latin1')).toContain('(Draft quote for Liffey Brands Launch)\nendobj')
    // Next's Download the PDF (ADR 0166) saves it as a file instead.
    const saved = await s.app.inject({ url: '/api/quotes/q1/pdf?download=1', cookies: s.adam.cookies })
    expect(saved.headers['content-disposition']).toMatch(/^attachment; filename="Draft quote - Liffey Brands Launch.pdf"/)

    await s.send(m('quoting.email', { on: true }))
    await s.connect([GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE])
    const { email } = (await s.post({ to: ['ruairi@example.com'], subject: 'Quote', message: 'Hi' })).json() as { email: QuoteEmail }
    const went = await s.app.inject({ url: `/api/quotes/emails/${email.id}/pdf`, cookies: s.adam.cookies })
    expect(went.statusCode).toBe(200)
    expect(went.headers['content-disposition']).toContain('attachment; filename="Quote 1115 - Liffey Brands Launch.pdf"')
    expect(went.rawPayload.equals(readMail(s.gmail.sent[0]!.raw).parts[1]!.body)).toBe(true)
    expect((await s.app.inject({ url: '/api/quotes/emails/nothing/pdf', cookies: s.adam.cookies })).statusCode).toBe(404)
    // The quote itself is money: a freelancer's device is sent none of it.
    const outsider = await s.app.inject({ url: '/api/quotes/q1/pdf' })
    expect(outsider.statusCode).toBe(401)
  })

  it('writes the email as the standards ask: folded addresses, encoded words, base64 parts', () => {
    expect(encodedWord('Quote 1115: Launch')).toBe('Quote 1115: Launch')
    expect(encodedWord('Céad míle fáilte')).toBe('=?UTF-8?B?Q8OpYWQgbcOtbGUgZsOhaWx0ZQ==?=')
    const long = encodedWord('Fáilte '.repeat(20))
    expect(long.split('\r\n ').every((w) => w.length <= 75)).toBe(true)
    const raw = mime({
      from: { name: 'Session Hire', address: 'operations@sessionhire.com' },
      to: ['a@example.com', 'b@example.com'],
      replyTo: [{ name: 'Órla Ní Bhriain', address: 'orla@sessionhire.com' }],
      subject: 'Quote 1',
      text: 'Hi\nthere',
      attachment: { name: 'Quote 1 - Fáilte.pdf', type: 'application/pdf', bytes: Buffer.from('%PDF-1.7') },
      date: new Date('2026-10-30T12:00:00Z'),
    })
    const mail = readMail(raw)
    expect(mail.headers['to']).toBe('a@example.com, b@example.com')
    expect(mail.headers['reply-to']).toBe('=?UTF-8?B?w5NybGEgTsOtIEJocmlhaW4=?= <orla@sessionhire.com>')
    expect(mail.headers['date']).toBe('Fri, 30 Oct 2026 12:00:00 GMT')
    expect(raw.toString('utf8')).toContain('To: a@example.com,\r\n b@example.com')
    expect(mail.parts[0]!.body.toString()).toBe('Hi\r\nthere')
    expect(mail.parts[1]!.head).toContain(`filename="Quote 1 - Failte.pdf"; filename*=UTF-8''Quote%201%20-%20F%C3%A1ilte.pdf`)
    expect(mail.parts[1]!.body.toString()).toBe('%PDF-1.7')
  })

  it('looks at an email when its next look is due, and asks the database nothing with none being watched (ADR 0008; audit of 1 January 2027)', async () => {
    const s = await setup()
    await s.send(m('quoting.email', { on: true }))
    await s.connect([GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE])
    const watch = s.app.quoteWatch
    const look = vi.spyOn(watch, 'look')
    const settle = async () => {
      await Promise.all(look.mock.results.map((r) => r.value))
      await new Promise((r) => setImmediate(r))
    }
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    try {
      // No quote has been emailed: one look as the server starts, and no more however long it runs.
      watch.start()
      await vi.advanceTimersByTimeAsync(1_000)
      await settle()
      expect(look).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(6 * 60 * 60_000)
      await settle()
      expect(look).toHaveBeenCalledTimes(1)

      // A quote goes: its email is looked at a few seconds later.
      const start = (await s.prefill()).json() as QuoteEmailPrefill
      const res = await s.post({ to: ['ruairi@example.com'], subject: start.subject, message: 'Attached.', number: start.number, key: 'press-sleeps-1' })
      expect(res.statusCode).toBe(200)
      await vi.advanceTimersByTimeAsync(6_000)
      await settle()
      expect(look).toHaveBeenCalledTimes(2)
      // Then when its five minutes are up, and not each minute until then.
      await vi.advanceTimersByTimeAsync(4 * 60_000)
      await settle()
      expect(look).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(61_000)
      await settle()
      expect(look).toHaveBeenCalledTimes(3)

      // Its week is over: the next look finds nothing to watch, and there is no look after it.
      await s.db.query(`UPDATE quote_emails SET sent_at = now() - interval '8 days'`)
      await vi.advanceTimersByTimeAsync(5 * 60_000 + 1_000)
      await settle()
      expect(look).toHaveBeenCalledTimes(4)
      await vi.advanceTimersByTimeAsync(24 * 60 * 60_000)
      await settle()
      expect(look).toHaveBeenCalledTimes(4)
    } finally {
      watch.stop()
      vi.useRealTimers()
    }
  })
})
