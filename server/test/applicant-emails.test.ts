import { describe, expect, it, vi } from 'vitest'
import { GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE, Gmail } from '../src/assistant/gmail.ts'
import { seal } from '../src/calendar/crypto.ts'
import { applicantEmail } from '../src/applications/emails.ts'
import { WINDOWS, server, staff } from './people.ts'

/**
 * Emails to people who applied (ADR 0193): off until the office turns them on; then one goes from the operations
 * mailbox when someone is taken on, with their own page's address, and a polite one when they're turned down. What
 * the app hands Gmail is read back as the person would get it, and the address it went to isn't kept after.
 */

const SECRET = 'google-secret'
const FORM = { 'content-type': 'application/x-www-form-urlencoded' }

function fakeGmail() {
  const sent: string[] = []
  /** What Gmail answers a send with, and whether it takes the email first, as one that has it and doesn't say so. */
  let answer = 200
  let takes = true
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('https://oauth2.googleapis.com/token')) return json({ access_token: 'access', expires_in: 3600 })
    if (url === 'https://gmail.test/messages/send') {
      const { raw } = JSON.parse(String(init?.body)) as { raw: string }
      if (takes) sent.push(Buffer.from(raw, 'base64url').toString('utf8'))
      if (answer !== 200) return json({ error: { message: 'no' } }, answer)
      return json({ id: `g${sent.length}`, threadId: `t${sent.length}` })
    }
    // A look in Sent for an email's own mark (ADR 0362), by its Message-ID.
    const asked = url.startsWith('https://gmail.test/messages?') ? new URL(url).searchParams.get('q') : null
    if (asked?.startsWith('rfc822msgid:'))
      return json({ messages: sent.flatMap((raw, i) => (raw.includes(`Message-ID: <${asked.slice('rfc822msgid:'.length)}>`) ? [{ id: `g${i + 1}`, threadId: `t${i + 1}` }] : [])) })
    return json({ messages: [] })
  }) as typeof globalThis.fetch
  return { fetch, sent, answer: (status: number, taking = true) => ((answer = status), (takes = taking)) }
}

/** The email as read: its headers, and its text decoded. */
function read(raw: string) {
  const [head, body] = raw.split('\r\n\r\n')
  return { head: head!, text: Buffer.from(body!.replace(/\s/g, ''), 'base64').toString('utf8') }
}

async function setUp() {
  const gmail = fakeGmail()
  const { app, db } = await server({
    calendar: { clientId: 'client', clientSecret: SECRET, fetch: gmail.fetch, gapMs: 0, settleMs: 3_600_000, pollMs: 0, appUrl: 'https://app.example' },
    gmail: new Gmail(gmail.fetch, 'https://gmail.test'),
  })
  const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
  await app.assistantMailbox.connected({ email: 'operations@sessionhire.com', sub: 'ops-sub', sealedKey: seal(SECRET, 'refresh', 'ops-sub'), by: colly.id, scopes: [GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE] })
  await colly.send('applications.use', { on: true })
  const apply = (first: string, email: string) =>
    app.inject({
      method: 'POST',
      url: '/join',
      headers: FORM,
      payload: new URLSearchParams({ t: String(Date.now() - 60_000), firstName: first, lastName: 'Test', email, phone: '087 123 4567', skills: 'Rigger', agree: 'yes' }).toString(),
    })
  const idOf = async (email: string) => (await db.query<{ id: string }>('SELECT id FROM applications WHERE email = $1', [email])).rows[0]!.id
  return { app, db, colly, gmail, apply, idOf }
}

describe('emailing people who apply (ADR 0193)', () => {
  it('sends nothing while it is off, and the Apply page says nothing about an email', async () => {
    const { app, db, colly, gmail, apply, idOf } = await setUp()
    expect((await app.inject({ url: '/join' })).body).not.toContain("We'll email you here")
    await apply('Aoife', 'aoife@example.com')
    await colly.send('application.take', { id: await idOf('aoife@example.com'), personId: 'aoife' })
    await app.applicantEmails.kick()
    expect(gmail.sent).toEqual([])
    expect((await db.query('SELECT 1 FROM applicant_emails')).rows).toEqual([])
  })

  it('says so before they send, then emails their own page on taking them on, and a polite word on turning them down', async () => {
    const { app, db, colly, gmail, apply, idOf } = await setUp()
    expect(await colly.send('applications.email', { on: true })).toMatchObject({ status: 'applied' })
    const page = (await app.inject({ url: '/join' })).body
    expect(page).toContain("We'll email you here once we've read your application")
    expect(page).toContain("you'll get an email from us")

    await apply('Aoife', 'aoife@example.com')
    await apply('Cian', 'cian@example.com')
    await colly.send('application.take', { id: await idOf('aoife@example.com'), personId: 'aoife' })
    await colly.send('application.drop', { id: await idOf('cian@example.com') })
    await app.applicantEmails.kick()

    expect(gmail.sent).toHaveLength(2)
    const taken = read(gmail.sent[0]!)
    expect(taken.head).toContain('To: aoife@example.com')
    expect(taken.head).toContain('From: Session Hire <operations@sessionhire.com>')
    expect(taken.text).toContain('Hi Aoife,')
    const { rows } = await db.query<{ link_token: string }>(`SELECT link_token FROM people WHERE id = 'aoife'`)
    expect(taken.text).toContain(`https://app.example/f/${rows[0]!.link_token}`)
    const declined = read(gmail.sent[1]!)
    expect(declined.head).toContain('To: cian@example.com')
    expect(declined.text).toContain("we don't have work that suits it just now, so we haven't kept your details")

    // Gone, and nothing of who they were for kept.
    const kept = (await db.query<{ state: string; to_email: string | null; first_name: string | null }>('SELECT state, to_email, first_name FROM applicant_emails')).rows
    expect(kept).toEqual([
      { state: 'sent', to_email: null, first_name: null },
      { state: 'sent', to_email: null, first_name: null },
    ])
    expect(JSON.stringify(await colly.history())).toContain('Turned on emailing people who apply')
  })

  it('sends one email when Gmail takes it without saying so, and tries again one Gmail turned down (ADR 0362)', async () => {
    const { app, db, colly, gmail, apply, idOf } = await setUp()
    await colly.send('applications.email', { on: true })
    await apply('Aoife', 'aoife@example.com')
    await apply('Cian', 'cian@example.com')

    // Gmail has it and answers with trouble of its own: found in Sent, so it's sent, once, however often it's gone round.
    gmail.answer(503)
    await colly.send('application.take', { id: await idOf('aoife@example.com'), personId: 'aoife' })
    await app.applicantEmails.kick()
    await app.applicantEmails.kick()
    expect(gmail.sent).toHaveLength(1)
    expect(gmail.sent[0]).toMatch(/^Message-ID: <sh\.[0-9a-f]{32}@sessionhire\.com>$/m)
    expect((await db.query<{ state: string; tries: number }>('SELECT state, tries FROM applicant_emails')).rows).toEqual([{ state: 'sent', tries: 0 }])

    // Turned down before it was taken: it waits, says why, and goes on a later round.
    gmail.answer(429, false)
    await colly.send('application.drop', { id: await idOf('cian@example.com') })
    await app.applicantEmails.kick()
    expect(gmail.sent).toHaveLength(1)
    const waiting = (await db.query<{ state: string; tries: number; problem: string | null }>(`SELECT state, tries, problem FROM applicant_emails WHERE kind = 'declined'`)).rows
    expect(waiting).toMatchObject([{ state: 'queued', problem: 'Gmail didn’t take it.' }])
    expect(waiting[0]!.tries).toBeGreaterThan(0)
    gmail.answer(200)
    await app.applicantEmails.kick()
    expect(gmail.sent).toHaveLength(2)
    expect((await db.query<{ state: string }>(`SELECT state FROM applicant_emails WHERE kind = 'declined'`)).rows).toEqual([{ state: 'sent' }])
  })

  it("says which emails haven't gone, by who was taken on, and never an address (user flows of 24 November 2026, gap 7)", async () => {
    const { app, db, colly, apply, idOf } = await setUp()
    await colly.send('applications.email', { on: true })
    await apply('Aoife', 'aoife@example.com')
    await colly.send('application.take', { id: await idOf('aoife@example.com'), personId: 'aoife' })
    await app.applicantEmails.kick()
    // As the sender leaves them: one given up on for someone taken on, one for someone turned down, one still being tried.
    await db.query(`DELETE FROM applicant_emails`)
    await db.query(`INSERT INTO applicant_emails (id, kind, person_id, state, problem, tries, made_at) VALUES
      ('e1', 'taken', 'aoife', 'failed', 'The mailbox couldn’t send it within a day.', 3, now() - interval '2 days'),
      ('e2', 'declined', NULL, 'failed', 'Gmail didn’t take it.', 5, now() - interval '1 day'),
      ('e3', 'declined', NULL, 'queued', 'The mailbox isn’t connected.', 2, now()),
      ('e4', 'declined', NULL, 'queued', NULL, 0, now()),
      ('e5', 'taken', 'aoife', 'failed', 'Old news.', 1, now() - interval '40 days')`)
    const res = await app.inject({ url: '/api/applications/emails', cookies: colly.cookies })
    expect(res.statusCode).toBe(200)
    const { notGone } = res.json() as { notGone: { id: string; kind: string; state: string; person: { id: string; name: string } | null; problem: string }[] }
    // Newest first; not the one only just queued, nor one from over a month ago.
    expect(notGone.map((e) => [e.id, e.kind, e.state, e.person, e.problem])).toEqual([
      ['e3', 'declined', 'waiting', null, 'The mailbox isn’t connected.'],
      ['e2', 'declined', 'failed', null, 'Gmail didn’t take it.'],
      ['e1', 'taken', 'failed', { id: 'aoife', name: 'Aoife Test' }, 'The mailbox couldn’t send it within a day.'],
    ])
    expect(res.body).not.toContain('example.com')
    // One that went isn't listed.
    await db.query(`UPDATE applicant_emails SET state = 'sent'`)
    expect((await app.inject({ url: '/api/applications/emails', cookies: colly.cookies })).json()).toEqual({ notGone: [] })
  })

  it('does not send one queued before the office turned it off again', async () => {
    const { app, db, colly, gmail } = await setUp()
    await colly.send('applications.email', { on: false })
    await db.query(`INSERT INTO applicant_emails (id, kind, to_email, first_name, state) VALUES ('e1', 'declined', 'aoife@example.com', 'Aoife', 'queued')`)
    await app.applicantEmails.kick()
    expect(gmail.sent).toEqual([])
    expect((await db.query('SELECT state, to_email FROM applicant_emails')).rows).toEqual([{ state: 'failed', to_email: null }])
  })

  it('writes as the office, with how to reach it', () => {
    const e = applicantEmail('taken', 'Aoife', 'https://app.example/f/abc', { name: 'Session Hire office', phone: '+353 1 234 5678', email: 'office@sessionhire.com' })
    expect(e.subject).toBe("You're on the Session Hire crew list")
    expect(e.text).toContain('ring +353 1 234 5678 or email office@sessionhire.com')
  })

  it('asks the database again only while an email waits to go (ADR 0008; audit of 1 January 2027)', async () => {
    const { app, db, colly, gmail, apply, idOf } = await setUp()
    await colly.send('applications.email', { on: true })
    await apply('Cian', 'cian@example.com')
    const kick = vi.spyOn(app.applicantEmails, 'kick')
    const settle = async () => {
      await Promise.all(kick.mock.results.map((r) => r.value))
      await new Promise((r) => setImmediate(r))
    }
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    try {
      // As the server starts, with nothing to send: one look, and no more however long it runs.
      app.applicantEmails.start()
      await app.applicantEmails.kick()
      await settle()
      await vi.advanceTimersByTimeAsync(60 * 60_000)
      await settle()
      expect(kick).toHaveBeenCalledTimes(1)

      // Gmail turns one down: it waits, and is tried again a minute on, by itself.
      gmail.answer(429, false)
      await colly.send('application.drop', { id: await idOf('cian@example.com') })
      await settle()
      expect((await db.query<{ state: string }>('SELECT state FROM applicant_emails')).rows).toEqual([{ state: 'queued' }])
      const before = kick.mock.calls.length
      gmail.answer(200)
      await vi.advanceTimersByTimeAsync(61_000)
      await settle()
      expect(kick.mock.calls.length).toBe(before + 1)
      expect(gmail.sent).toHaveLength(1)
      expect((await db.query<{ state: string }>('SELECT state FROM applicant_emails')).rows).toEqual([{ state: 'sent' }])
      // Gone: nothing waits, so nothing looks again.
      await vi.advanceTimersByTimeAsync(60 * 60_000)
      await settle()
      expect(kick.mock.calls.length).toBe(before + 1)
    } finally {
      app.applicantEmails.stop()
      vi.useRealTimers()
    }
  })
})
