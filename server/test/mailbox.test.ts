import { irishToday, newId, workingDayAfter, type ClaudeLog, type ClaudeMade, type CommandInput, type CommandName, type EnquiryReading, type MailboxStatus, type MailReading, type MailThread, type Mutation, type QuoteAdvice } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.ts'
import { NoAnswer, unreachable, type Ask, type Asked } from '../src/assistant/claude.ts'
import { bodyOf, Gmail, withoutQuoted } from '../src/assistant/gmail.ts'
import { seal } from '../src/calendar/crypto.ts'
import { pgliteDb } from '../src/db.ts'
import { handOffs } from '../src/notices.ts'
import { readAlerts } from '../src/status-alerts.ts'

/**
 * Claude reading the operations mailbox (ADR 0098): a new enquiry becomes
 * a job with its quote drafted, the draft follows the thread until someone
 * changes it, and after that what the mail asks for is offered to take or
 * leave. Gmail, Google and Anthropic are all stood in for here.
 */

let cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn()
  cleanup = []
})

function m<N extends CommandName>(name: N, args: CommandInput<N>): Mutation {
  return { id: newId(), name, args, createdAt: new Date().toISOString() } as Mutation
}
async function ok(app: FastifyInstance, ...mutations: Mutation[]) {
  const res = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations } })
  for (const r of res.json().results) expect(r).toMatchObject({ status: 'applied' })
}

const SECRET = 'google-secret'
const b64 = (s: string) => Buffer.from(s).toString('base64url')

interface FakeMail {
  id: string
  threadId: string
  from: string
  subject: string
  text: string
  at: number
  bulk?: boolean
  /** Files attached, by name. */
  files?: string[]
}

function fakeGoogle(mails: FakeMail[]) {
  const asked: string[] = []
  /** `real`: the list keeps to its `after:` and comes a hundred at a time, as Gmail's does. Left off, every email is listed at once. */
  const as = { real: false }
  const fetch = (async (input: string | URL | Request) => {
    const url = String(input)
    asked.push(url)
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('https://oauth2.googleapis.com/token')) return json({ access_token: 'access', expires_in: 3600 })
    if (url.startsWith('https://oauth2.googleapis.com/revoke')) return json({})
    const one = url.match(/^https:\/\/gmail\.test\/messages\/([^?/]+)\?format=minimal/)?.[1]
    if (one) {
      const x = mails.find((y) => y.id === one)
      return x ? json({ id: x.id, threadId: x.threadId, internalDate: String(x.at) }) : new Response('{}', { status: 404 })
    }
    if (url.startsWith('https://gmail.test/messages')) {
      const newest = [...mails].sort((a, b) => b.at - a.at)
      const ids = (list: FakeMail[]) => list.map((x) => ({ id: x.id, threadId: x.threadId }))
      if (!as.real) return json({ messages: ids(newest) })
      const q = new URL(url).searchParams
      const listed = newest.filter((x) => x.at >= Number(q.get('q')!.replace('after:', '')) * 1000)
      const from = Number(q.get('pageToken') ?? 0)
      return json({ messages: ids(listed.slice(from, from + 100)), ...(from + 100 < listed.length ? { nextPageToken: String(from + 100) } : {}) })
    }
    const thread = url.match(/^https:\/\/gmail\.test\/threads\/([^?]+)/)?.[1]
    if (thread)
      return json({
        messages: mails
          .filter((x) => x.threadId === thread)
          .sort((a, b) => a.at - b.at)
          .map((x) => ({
            id: x.id,
            threadId: x.threadId,
            internalDate: String(x.at),
            payload: {
              mimeType: 'multipart/alternative',
              headers: [
                { name: 'From', value: x.from },
                { name: 'To', value: 'Adam <adam@sessionhire.com>' },
                { name: 'Cc', value: 'operations@sessionhire.com' },
                { name: 'Subject', value: x.subject },
                ...(x.bulk ? [{ name: 'List-Unsubscribe', value: '<mailto:out@news.ie>' }] : []),
              ],
              parts: [
                { mimeType: 'text/plain', body: { data: b64(x.text) } },
                // A signature's logo, set into the text: not a file anyone sent.
                { mimeType: 'image/png', filename: 'logo.png', headers: [{ name: 'Content-ID', value: '<logo>' }], body: {} },
                ...(x.files ?? []).map((filename) => ({ mimeType: 'application/pdf', filename, body: {} })),
              ],
            },
          })),
      })
    return new Response('{}', { status: 404 })
  }) as typeof globalThis.fetch
  return { fetch, asked, as }
}

const empty = { name: '', client: '', venue: '', start: '', end: '', phases: [], kit: [], crew: [], other: [], questions: [], summary: '', asker: '', quoteBy: '' }
const noAdvice: QuoteAdvice = { note: '', add: [], remove: [], change: [], discountPct: null }
const year = new Date().getFullYear() + 1
const launch: EnquiryReading = {
  ...empty,
  name: 'Nissan launch',
  client: 'Nissan Ireland',
  venue: 'The Convention Centre',
  start: `${year}-03-04`,
  end: `${year}-03-05`,
  kit: [{ qty: 8, what: 'Y10P', department: 'audio' }],
  questions: ['What time are doors?'],
  summary: 'A car launch for 300.',
}

async function setup(answer: (a: Asked) => Partial<MailReading>) {
  const mails: FakeMail[] = []
  const google = fakeGoogle(mails)
  const asked: Asked[] = []
  const ask: Ask = async (a) => {
    asked.push(a)
    return { json: { kind: 'other', jobId: '', enquiry: empty, advice: noAdvice, ...answer(a) }, model: 'claude-opus-5-5', inputTokens: 8_000, outputTokens: 1_500 }
  }
  const db = await pgliteDb()
  const options = {
    db,
    claude: { apiKey: 'test', model: 'claude-opus-5-5', limitCents: 5_000, ask },
    calendar: { clientId: 'client', clientSecret: SECRET, fetch: google.fetch, gapMs: 0, settleMs: 3_600_000, pollMs: 0 },
    gmail: new Gmail(google.fetch, 'https://gmail.test'),
  }
  const app = await buildApp(options)
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  /** Another server on the same database, as the one coming is to the one going during a deploy. */
  const second = async () => {
    const other = await buildApp(options)
    cleanup.push(() => other.close())
    return other
  }
  await ok(app, m('assistant.use', { on: true }), m('model.create', { id: 'y10p', name: 'd&b Y10P', department: 'audio', category: '', tracking: 'bulk', isCase: false, valueCents: null, notes: '' } as never), m('price.product', { modelId: 'y10p', dayCents: 4_000 } as never))
  const mailbox = app.assistantMailbox
  const connect = async () => {
    await mailbox.connected({ email: 'operations@sessionhire.com', sub: 'ops-sub', sealedKey: seal(SECRET, 'refresh', 'ops-sub'), by: null })
    await mailbox.look()
  }
  const mail = (x: Omit<FakeMail, 'at'>) => mails.push({ ...x, at: Date.now() + mails.length * 1000 })
  return { app, db, asked, mailbox, connect, mail, mails, google, second }
}

const threads = async (app: FastifyInstance, projectId?: string) =>
  ((await app.inject({ url: `/api/assistant/mail${projectId ? `?projectId=${projectId}` : ''}` })).json() as { threads: MailThread[] }).threads

describe('Claude reading the operations mailbox (ADR 0098)', () => {
  it('drafts a new enquiry into a job and its quote, as Claude in the history', async () => {
    const s = await setup(() => ({ kind: 'enquiry', enquiry: launch }))
    s.mail({ id: 'm1', threadId: 't1', from: 'Aoife Byrne <aoife@nissan.ie>', subject: 'Launch in March', text: 'Hi, could you quote for 8 Y10Ps on 4 and 5 March?\n\nOn Mon, someone wrote:\n> old stuff' })
    await s.connect()

    // What Claude was shown: the thread without what it quotes, and that the office is @sessionhire.com.
    expect(s.asked).toHaveLength(1)
    expect(s.asked[0]!.user).toContain('could you quote for 8 Y10Ps')
    expect(s.asked[0]!.user).not.toContain('old stuff')
    expect(s.asked[0]!.system).toContain('@sessionhire.com is the office')

    const { rows: jobs } = await s.db.query<{ id: string; name: string; status: string; notes: string; client: string; venue: string }>(
      'SELECT p.id, p.name, p.status, p.notes, c.name AS client, v.name AS venue FROM projects p LEFT JOIN clients c ON c.id = p.client_id LEFT JOIN venues v ON v.id = p.venue_id'
    )
    expect(jobs).toEqual([expect.objectContaining({ name: 'Nissan launch', status: 'enquiry', client: 'Nissan Ireland', venue: 'The Convention Centre' })])
    expect(jobs[0]!.notes).toContain('Aoife Byrne <aoife@nissan.ie>')
    const { rows: quotes } = await s.db.query<{ status: string; lines: { what: string; qty: number; days: number; unitCents: number; modelId: string }[] }>('SELECT status, lines FROM quotes')
    // Matched to the stock list and priced from the price list, for the job's two days.
    expect(quotes).toEqual([{ status: 'draft', lines: [expect.objectContaining({ what: 'd&b Y10P', qty: 8, days: 2, unitCents: 4_000, modelId: 'y10p' })] }])
    const { rows: made } = await s.db.query<{ client_id: string; device: string; name: string }>(`SELECT client_id, device, name FROM mutations WHERE client_id = 'claude' ORDER BY received_at`)
    // The last is what it would ask the client, on the to-do list (ADR 0287).
    expect(made.map((x) => x.name)).toEqual(['client.upsert', 'venue.upsert', 'project.create', 'phase.add', 'quote.save', 'task.raise'])
    expect(made[0]!.device).toBe('Claude, from the operations mailbox')
    const history = (await s.app.inject({ url: '/api/history' })).json() as { entries: { who: { kind: string; name: string } }[] }
    expect(history.entries.find((e) => e.who.kind === 'claude')?.who.name).toBe('Claude')

    const [t] = await threads(s.app)
    expect(t).toMatchObject({ id: 't1', subject: 'Launch in March', from: 'Aoife Byrne', kind: 'enquiry', projectId: jobs[0]!.id, drafting: true, questions: ['What time are doors?'], advice: null })
    expect(await (await s.app.inject({ url: '/api/assistant/mailbox' })).json()).toMatchObject({ state: 'on', account: 'operations@sessionhire.com', threads: 1 } satisfies Partial<MailboxStatus>)

    // Nothing new: nothing asked again.
    await s.mailbox.look()
    expect(s.asked).toHaveLength(1)
  })

  it('names the files attached to an email, which it does not read, to Claude and beside its summary (audit of 22 December 2026, small ones)', async () => {
    const s = await setup(() => ({ kind: 'enquiry', enquiry: launch }))
    s.mail({ id: 'm1', threadId: 't1', from: 'Aoife Byrne <aoife@nissan.ie>', subject: 'Launch in March', text: 'Hi, the plot and rider are attached.', files: ['Stage plot.pdf', 'Rider v2.pdf'] })
    await s.connect()
    // Claude is told they are there and that it can't see them; the logo in the signature isn't one.
    expect(s.asked[0]!.user).toContain("Attached files (not shown to you, so don't guess what they say): Stage plot.pdf, Rider v2.pdf")
    expect(s.asked[0]!.user).not.toContain('logo.png')
    const [thread] = await threads(s.app)
    expect(thread!.summary).toBe('A car launch for 300. Attached and not read: Stage plot.pdf, Rider v2.pdf. Open the email for them.')
  })

  it('puts what it would ask the client on the to-do list, hears the answer on its next reading, and takes off what it no longer asks (ADR 0287)', async () => {
    let questions = ['What time are doors?', 'Is there a lift to the room?']
    const s = await setup(() => ({ kind: 'enquiry', enquiry: { ...launch, questions } }))
    s.mail({ id: 'm1', threadId: 't1', from: 'Aoife Byrne <aoife@nissan.ie>', subject: 'Launch in March', text: 'Hi, could you quote for 8 Y10Ps on 4 and 5 March?' })
    await s.connect()
    const tasks = async () =>
      (await s.db.query<{ id: string; title: string; raised: string; thread_id: string; project_id: string; opens: string; answer: string; done: boolean; owner_id: string | null }>(
        `SELECT id, title, raised, thread_id, project_id, opens, answer, done_at IS NOT NULL AS done, owner_id FROM tasks ORDER BY title`
      )).rows
    const jobId = (await s.db.query<{ id: string }>('SELECT id FROM projects')).rows[0]!.id
    const first = await tasks()
    expect(first).toMatchObject([
      { title: 'Is there a lift to the room?', raised: 'question', thread_id: 't1', project_id: jobId, opens: 'quote', answer: '', done: false },
      { title: 'What time are doors?', raised: 'question', done: false },
    ])
    // Nothing was asked of Claude about earlier questions on the first reading.
    expect(s.asked[0]!.user).not.toContain('<asked>')

    // The office gives one to someone and answers the other.
    await ok(s.app, m('person.upsert', { id: 'sean', name: 'Sean Walsh', kind: 'staff', email: 'sean@sessionhire.com', phone: '+353871234567', skills: [], dayRateCents: null, notes: '' } as never))
    const lift = first[0]!
    const doors = first[1]!
    await ok(s.app, m('task.give', { id: lift.id, ownerId: 'sean' }), m('task.answer', { id: doors.id, answer: 'Doors at 7pm, load-in from 2.' }))
    expect((await tasks()).find((t) => t.id === doors.id)).toMatchObject({ answer: 'Doors at 7pm, load-in from 2.', done: true })

    // New mail: Claude is shown what it asked and what was answered, repeats the open one, and asks a new one.
    questions = ['is there a lift to the room', 'Do they need a stage?']
    s.mail({ id: 'm2', threadId: 't1', from: 'Aoife Byrne <aoife@nissan.ie>', subject: 'Re: Launch in March', text: 'Also two radio mics please.' })
    await s.mailbox.look()
    const again = s.asked.at(-1)!
    expect(again.user).toContain('<asked>')
    expect(again.user).toContain('"question":"What time are doors?","answer":"Doors at 7pm, load-in from 2."')
    expect(again.user).toContain('"question":"Is there a lift to the room?","answer":null')
    expect(again.system).toContain('never ask again what has an answer')
    // The one still asked keeps who has it; the answered one stays as the job's record; the new one is added.
    expect(await tasks()).toMatchObject([
      { title: 'Do they need a stage?', done: false, owner_id: null },
      { id: lift.id, owner_id: 'sean', done: false },
      { id: doors.id, done: true },
    ])

    // Claude asks nothing more: the open ones go, the answered one stays.
    questions = []
    s.mail({ id: 'm3', threadId: 't1', from: 'Aoife Byrne <aoife@nissan.ie>', subject: 'Re: Launch in March', text: 'There is a lift, and no stage.' })
    await s.mailbox.look()
    expect(await tasks()).toMatchObject([{ id: doors.id, done: true }])
  })

  it("wants a question two working days on, for whoever has the job's quote (audit of 22 December 2026, finding 16)", async () => {
    let questions = ['What time are doors?']
    const s = await setup(() => ({ kind: 'enquiry', enquiry: { ...launch, questions } }))
    s.mail({ id: 'm1', threadId: 't1', from: 'Aoife Byrne <aoife@nissan.ie>', subject: 'Launch in March', text: 'Hi, could you quote for 8 Y10Ps on 4 and 5 March?' })
    await s.connect()
    const tasks = async () => (await s.db.query<{ title: string; due: string; owner_id: string | null }>(`SELECT title, to_char(due_on, 'YYYY-MM-DD') AS due, owner_id FROM tasks ORDER BY title`)).rows
    const due = workingDayAfter(irishToday(), 2)
    // Nobody has the quote yet, so it's nobody's; and it isn't late the morning after it's read.
    expect(await tasks()).toEqual([{ title: 'What time are doors?', due, owner_id: null }])
    expect(due > irishToday()).toBe(true)

    // Sean takes the quote. The next thing to ask is his from the start.
    const jobId = (await s.db.query<{ id: string }>('SELECT id FROM projects')).rows[0]!.id
    await ok(s.app, m('person.upsert', { id: 'sean', name: 'Sean Walsh', kind: 'staff', email: 'sean@sessionhire.com', phone: '+353871234567', skills: [], dayRateCents: null, notes: '' } as never), m('jobStep.set', { projectId: jobId, step: 'quote', ownerId: 'sean' } as never))
    questions = ['What time are doors?', 'Do they need a stage?']
    s.mail({ id: 'm2', threadId: 't1', from: 'Aoife Byrne <aoife@nissan.ie>', subject: 'Re: Launch in March', text: 'Also two radio mics please.' })
    await s.mailbox.look()
    expect(await tasks()).toEqual([
      { title: 'Do they need a stage?', due, owner_id: 'sean' },
      { title: 'What time are doors?', due, owner_id: null },
    ])
  })

  it('lists once the questions it asked before the to-do list took them, and not again when one is taken off', async () => {
    const s = await setup(() => ({ kind: 'enquiry', enquiry: launch }))
    s.mail({ id: 'm1', threadId: 't1', from: 'Aoife Byrne <aoife@nissan.ie>', subject: 'Launch in March', text: 'Hi, could you quote for 8 Y10Ps on 4 and 5 March?' })
    await s.connect()
    // As a thread read before this: its question on no list.
    await s.db.query(`DELETE FROM tasks`)
    await s.db.query(`UPDATE mail_notes SET on_list = false`)
    expect(await s.mailbox.listWaitingQuestions()).toBe(1)
    const { rows } = await s.db.query<{ id: string; title: string }>(`SELECT id, title FROM tasks`)
    expect(rows).toMatchObject([{ title: 'What time are doors?' }])
    await ok(s.app, m('task.remove', { id: rows[0]!.id }))
    expect(await s.mailbox.listWaitingQuestions()).toBe(0)
    expect((await s.db.query(`SELECT id FROM tasks`)).rows).toHaveLength(0)
  })

  it('puts our own product on the draft first when Claude picks one from the stock list, and quotes the rest as asked (ADR 0246)', async () => {
    // "Line array tops" matches nothing on the list by its words: Claude picked the Y10P for it, by its name there.
    const s = await setup(() => ({
      kind: 'enquiry',
      enquiry: {
        ...launch,
        kit: [
          { qty: 8, what: 'Line array tops', department: 'audio', product: 'D&B Y10P' },
          { qty: 2, what: 'Kling & Freitag CA 1215', department: 'audio', product: '' },
          { qty: 1, what: 'Hazer', department: 'lighting', product: 'Not on the list' },
        ],
      },
    }))
    s.mail({ id: 'm1', threadId: 't1', from: 'aoife@nissan.ie', subject: 'Launch', text: 'Quote for 8 line array tops, 2 CA 1215s and a hazer please, 4 and 5 March.' })
    await s.connect()

    // Claude was sent the stock list ahead of the rest, under its department, and told to pick from it first.
    expect(s.asked[0]!.stock).toContain('Audio: d&b Y10P')
    expect(s.asked[0]!.system).toContain('first look on the company’s own stock list')
    const { rows } = await s.db.query<{ lines: { what: string; modelId: string | null; unitCents: number }[] }>('SELECT lines FROM quotes')
    expect(rows[0]!.lines.map((l) => [l.what, l.modelId, l.unitCents])).toEqual([
      ['d&b Y10P', 'y10p', 4_000],
      ['Kling & Freitag CA 1215', null, 0],
      ['Hazer', null, 0],
    ])
  })

  it('keeps its draft up to date as the thread goes on, then offers changes once someone has changed it', async () => {
    let reading: Partial<MailReading> = { kind: 'enquiry', enquiry: launch }
    const s = await setup(() => reading)
    s.mail({ id: 'm1', threadId: 't1', from: 'aoife@nissan.ie', subject: 'Launch', text: 'Quote for 8 Y10Ps please, 4 and 5 March.' })
    await s.connect()
    const { rows } = await s.db.query<{ id: string; project_id: string }>('SELECT id, project_id FROM quotes')
    const quote = rows[0]!

    // The client adds a sound engineer: the draft nobody has changed follows, and the thread knows its job.
    reading = { kind: 'job', enquiry: { ...launch, crew: [{ qty: 1, role: 'Sound engineer', days: null }] } }
    s.mail({ id: 'm2', threadId: 't1', from: 'aoife@nissan.ie', subject: 'Re: Launch', text: 'And a sound engineer, thanks.' })
    await s.mailbox.look()
    expect(s.asked[1]!.system).toContain('This thread is about the job "Nissan launch"')
    expect(s.asked[1]!.user).not.toContain('<quote>')
    let lines = (await s.db.query<{ lines: { id: string; what: string }[] }>('SELECT lines FROM quotes')).rows[0]!.lines
    expect(lines.map((l) => l.what)).toEqual(['d&b Y10P', 'Sound engineer'])

    // Someone changes it by hand: Claude stops changing it, and is shown its lines to say what the next mail changes.
    await ok(s.app, m('quote.save', { id: quote.id, projectId: quote.project_id, lines: lines.slice(0, 1) as never, discountPct: 5, notes: '' }))
    lines = (await s.db.query<{ lines: { id: string; what: string }[] }>('SELECT lines FROM quotes')).rows[0]!.lines
    const y10 = lines[0]!.id
    reading = { kind: 'job', enquiry: launch, advice: { note: 'Two more Y10Ps.', add: [], remove: [], change: [{ lineId: y10, qty: 10, days: null, discountPct: null, priceCents: null }, { lineId: 'made-up', qty: 1, days: null, discountPct: null, priceCents: null }], discountPct: null } }
    s.mail({ id: 'm3', threadId: 't1', from: 'aoife@nissan.ie', subject: 'Re: Launch', text: 'Make it 10 Y10Ps.' })
    await s.mailbox.look()
    expect(s.asked[2]!.user).toContain(`<quote>\n{"status":"draft","discountPct":5,"lines":[{"id":"${y10}"`)
    expect((await s.db.query<{ lines: unknown[] }>('SELECT lines FROM quotes')).rows[0]!.lines).toHaveLength(1)
    const [t] = await threads(s.app, quote.project_id)
    // A line that isn't on the quote is left out.
    expect(t).toMatchObject({ drafting: false, advice: { note: 'Two more Y10Ps.', change: [{ lineId: y10, qty: 10 }] } })

    // Taken or left, the changes go.
    expect((await s.app.inject({ method: 'POST', url: '/api/assistant/mail/t1/done' })).statusCode).toBe(200)
    expect((await threads(s.app, quote.project_id))[0]!.advice).toBeNull()
  })

  it('links mail about a job already in the app, and leaves the rest alone', async () => {
    const s = await setup((a) => (a.user.includes('Gala') ? { kind: 'job', jobId: 'gala' } : { kind: 'other' }))
    await ok(s.app, m('project.create', { id: 'gala', name: 'Autumn gala', clientId: null, venueId: null, status: 'quoted', kind: 'gig', notes: '' }))
    s.mail({ id: 'm1', threadId: 'gala-thread', from: 'events@hotel.ie', subject: 'Gala timings', text: 'Gala load in is 2pm.' })
    s.mail({ id: 'm2', threadId: 'invoice', from: 'accounts@supplier.ie', subject: 'Invoice 42', text: 'Please find attached.' })
    s.mail({ id: 'm3', threadId: 'news', from: 'news@shop.ie', subject: 'Sale on now', text: 'Big sale!', bulk: true })
    await s.connect()
    // The newsletter is never sent to Claude.
    expect(s.asked).toHaveLength(2)
    expect(s.asked[0]!.system).toContain('"id":"gala"')
    expect((await s.db.query('SELECT id FROM projects')).rows).toHaveLength(1)
    expect((await threads(s.app)).map((t) => [t.id, t.kind, t.projectId])).toEqual([['gala-thread', 'job', 'gala']])
  })

  it('stops while Claude is off, and hands the key back when disconnected', async () => {
    const s = await setup(() => ({ kind: 'other' }))
    await ok(s.app, m('assistant.use', { on: false }))
    s.mail({ id: 'm1', threadId: 't1', from: 'a@b.ie', subject: 'Hello', text: 'Hi' })
    await s.connect()
    expect(s.asked).toHaveLength(0)
    expect(s.google.asked.some((u) => u.includes('gmail.test'))).toBe(false)

    await s.mailbox.disconnect()
    expect(await (await s.app.inject({ url: '/api/assistant/mailbox' })).json()).toMatchObject({ state: 'off' })
    expect(s.google.asked.some((u) => u.includes('/revoke'))).toBe(true)
  })

  it('reads from the moment Claude is turned on, not the mail from before (ADR 0198)', async () => {
    const s = await setup(() => ({ kind: 'other' }))
    const after = () => {
      const asked = s.google.asked.filter((u) => u.startsWith('https://gmail.test/messages'))
      return Number(new URL(asked.at(-1)!).searchParams.get('q')!.replace('after:', '')) * 1000
    }
    // Connected while on: from now, not a week back.
    const connectedAt = Date.now()
    await s.connect()
    expect(after()).toBeGreaterThanOrEqual(Math.floor(connectedAt / 1000) * 1000)

    // Off for a while, then on again: what came while it was off is left alone.
    await ok(s.app, m('assistant.use', { on: false }))
    await s.db.query(`UPDATE assistant_mailbox SET read_after = now() - interval '20 days'`)
    const onAt = Date.now()
    await ok(s.app, m('assistant.use', { on: true }))
    await s.mailbox.look()
    expect(after()).toBeGreaterThanOrEqual(Math.floor(onAt / 1000) * 1000)

    // Saying on again while it's on moves nothing.
    const { rows: before } = await s.db.query<{ read_after: Date }>('SELECT read_after FROM assistant_mailbox')
    await ok(s.app, m('assistant.use', { on: true }))
    const { rows: still } = await s.db.query<{ read_after: Date }>('SELECT read_after FROM assistant_mailbox')
    expect(still[0]!.read_after).toEqual(before[0]!.read_after)
  })
})

describe('two servers side by side, as during a deploy (audit, 1 January 2027)', () => {
  it('read one new enquiry once: one job, one draft, and Claude asked once', async () => {
    // Proves: the server going and the one coming no longer each ask Claude about the same email and make their own job
    // and quote from it. A thread is one server's while it's read, written down where the other sees it.
    const s = await setup(() => ({ kind: 'enquiry', enquiry: launch }))
    await s.connect()
    const coming = await s.second()
    s.mail({ id: 'm1', threadId: 't1', from: 'Aoife Byrne <aoife@nissan.ie>', subject: 'Launch in March', text: 'Could you quote for 8 Y10Ps on 4 and 5 March?' })
    s.mail({ id: 'm2', threadId: 't2', from: 'Dara Quinn <dara@rte.ie>', subject: 'Studio day', text: 'Could you quote for 8 Y10Ps for a studio day?' })
    await Promise.all([s.mailbox.look(), coming.assistantMailbox.look()])
    expect(s.asked).toHaveLength(2)
    expect((await s.db.query('SELECT 1 FROM projects')).rows).toHaveLength(2)
    expect((await s.db.query('SELECT 1 FROM quotes')).rows).toHaveLength(2)
    expect((await s.db.query('SELECT thread_id FROM mail_reads ORDER BY thread_id')).rows).toEqual([{ thread_id: 't1' }, { thread_id: 't2' }])
    // Nothing is left held once it's read.
    expect((await s.db.query('SELECT 1 FROM assistant_work')).rows).toHaveLength(0)

    // One the other server has in hand is left to it, and read by whoever looks once its time is up.
    s.mail({ id: 'm3', threadId: 't3', from: 'Niamh Daly <niamh@aviva.ie>', subject: 'Awards night', text: 'Could you quote for 8 Y10Ps for our awards?' })
    await s.db.query(`INSERT INTO assistant_work (id, holder, until) VALUES ('mail:t3', 'the-server-going', now() + interval '5 minutes')`)
    await s.mailbox.look()
    expect(s.asked).toHaveLength(2)
    await s.db.query(`UPDATE assistant_work SET until = now() - interval '1 second' WHERE id = 'mail:t3'`)
    await s.mailbox.look()
    expect(s.asked).toHaveLength(3)
    expect((await s.db.query('SELECT 1 FROM projects')).rows).toHaveLength(3)
  })

  it('carry on with the job a try made before it was stopped, where each try used to make another', async () => {
    // Proves: a server stopped between making an enquiry's job and its quote, or a quote the app turned down, no longer
    // leaves a job behind for the next try to make again: up to three jobs for one email. The next try finds the job the
    // thread already has and gives it what it lacks.
    const s = await setup(() => ({ kind: 'enquiry', enquiry: launch }))
    const real = (s.mailbox as any).claude.bind(s.mailbox) as (name: string, args: unknown) => Promise<void>
    let stop = true
    vi.spyOn(s.mailbox as any, 'claude').mockImplementation(async (...a: unknown[]) => {
      if (a[0] === 'quote.save' && stop) throw new Error('The server stopped here.')
      return real(a[0] as string, a[1])
    })
    s.mail({ id: 'm1', threadId: 't1', from: 'Aoife Byrne <aoife@nissan.ie>', subject: 'Launch in March', text: 'Could you quote for 8 Y10Ps on 4 and 5 March?' })
    await s.connect()
    expect((await s.db.query('SELECT 1 FROM projects')).rows).toHaveLength(1)
    expect((await s.db.query('SELECT 1 FROM quotes')).rows).toHaveLength(0)
    const { rows: held } = await s.db.query<{ made: string }>(`SELECT made FROM assistant_work WHERE id = 'mail:t1'`)
    expect(held).toEqual([{ made: expect.any(String) }])

    // The next look, by the server coming: the same job, now with its quote, and the thread is its.
    stop = false
    const coming = await s.second()
    await coming.assistantMailbox.look()
    const { rows: jobs } = await s.db.query<{ id: string }>('SELECT id FROM projects')
    expect(jobs).toEqual([{ id: held[0]!.made }])
    expect((await s.db.query('SELECT 1 FROM phases')).rows).toHaveLength(1)
    const { rows: quotes } = await s.db.query<{ project_id: string; status: string }>('SELECT project_id, status FROM quotes')
    expect(quotes).toEqual([{ project_id: held[0]!.made, status: 'draft' }])
    expect(await threads(s.app)).toMatchObject([{ id: 't1', kind: 'enquiry', projectId: held[0]!.made, drafting: true }])
    const { rows: made } = await s.db.query<{ name: string }>(`SELECT name FROM mutations WHERE client_id = 'claude' AND name IN ('project.create', 'phase.add', 'quote.save') AND status = 'applied' ORDER BY received_at`)
    expect(made.map((x) => x.name)).toEqual(['project.create', 'phase.add', 'quote.save'])
    expect((await s.db.query('SELECT 1 FROM assistant_work')).rows).toHaveLength(0)
  })
})

describe('a thread Claude can’t read (ADR 0199)', () => {
  it('is tried three times without holding the rest back, then set aside until new mail comes on it', async () => {
    const s = await setup((a) => {
      if (a.user.includes('Broken')) throw new NoAnswer('Claude wouldn’t answer that one.')
      return { kind: 'other' }
    })
    s.mail({ id: 'm1', threadId: 'broken', from: 'a@b.ie', subject: 'Broken', text: 'Broken thread' })
    s.mail({ id: 'm2', threadId: 'fine', from: 'c@d.ie', subject: 'Fine', text: 'A fine thread' })
    await s.connect()
    // The broken thread, read first, doesn't stop the one after it.
    expect(s.asked.map((a) => a.user.includes('Broken'))).toEqual([true, false])
    const status = async () => (await s.app.inject({ url: '/api/assistant/mailbox' })).json() as MailboxStatus
    expect((await status()).failing).toMatchObject([{ tries: 1, setAside: false, problem: 'Claude wouldn’t answer that one.' }])
    const check = async () => ((await s.app.inject({ url: '/api/status?again=1' })).json() as { checks: { id: string; state: string; says: string }[] }).checks.find((c) => c.id === 'mailbox')!
    expect(await check()).toMatchObject({ state: 'warn' })

    await s.mailbox.look()
    await s.mailbox.look()
    expect(s.asked.filter((a) => a.user.includes('Broken'))).toHaveLength(3)
    expect((await status()).failing).toMatchObject([{ tries: 3, setAside: true }])
    expect((await check()).says).toContain('set aside')

    // Set aside: not asked about (or paid for) again.
    await s.mailbox.look()
    expect(s.asked.filter((a) => a.user.includes('Broken'))).toHaveLength(3)

    // New mail on it starts it again, from one try.
    s.mail({ id: 'm3', threadId: 'broken', from: 'a@b.ie', subject: 'Re: Broken', text: 'Any news?' })
    await s.mailbox.look()
    expect(s.asked.filter((a) => a.user.includes('Broken'))).toHaveLength(4)
    expect((await status()).failing).toMatchObject([{ tries: 1, setAside: false }])
  })

  it('is forgotten once it reads', async () => {
    let broken = true
    const s = await setup((a) => {
      if (broken && a.user.includes('Broken')) throw new NoAnswer('Claude’s answer couldn’t be read. Try again.')
      return { kind: 'other' }
    })
    s.mail({ id: 'm1', threadId: 'broken', from: 'a@b.ie', subject: 'Broken', text: 'Broken thread' })
    await s.connect()
    broken = false
    await s.mailbox.look()
    expect((await (await s.app.inject({ url: '/api/assistant/mailbox' })).json()).failing).toEqual([])
  })
})

describe('Claude not there, and mail waiting for it (ADR 0364)', () => {
  const statusOf = async (app: FastifyInstance, id: string) =>
    ((await app.inject({ url: '/api/status?again=1' })).json() as { checks: { id: string; state: string; says: string; todo?: string }[] }).checks.find((c) => c.id === id)!
  const mailboxOf = async (app: FastifyInstance) => (await app.inject({ url: '/api/assistant/mailbox' })).json() as MailboxStatus

  it('holds nothing against the mail: no try is counted, nothing is set aside, and it is read once Claude is back', async () => {
    let there = false
    const s = await setup(() => {
      if (!there) throw Object.assign(new Error('Overloaded'), { status: 529 })
      return { kind: 'enquiry', enquiry: launch }
    })
    s.mail({ id: 'm1', threadId: 't1', from: 'Aoife Byrne <aoife@nissan.ie>', subject: 'Launch in March', text: 'Could you quote for 8 Y10Ps?' })
    s.mail({ id: 'm2', threadId: 't2', from: 'c@d.ie', subject: 'Another', text: 'And another thing.' })
    await s.connect()
    // The look stopped at the first: the second wasn't asked about while Claude wasn't there.
    expect(s.asked).toHaveLength(1)
    for (let i = 0; i < 4; i++) await s.mailbox.look()
    expect(s.asked).toHaveLength(5)
    expect(await mailboxOf(s.app)).toMatchObject({ state: 'on', failing: [], problem: 'Claude couldn’t be reached, so the mail is waiting for it. Anthropic is having trouble (529).' })
    expect((await s.db.query('SELECT 1 FROM mail_failures')).rows).toEqual([])
    expect((await s.db.query('SELECT 1 FROM mail_seen')).rows).toEqual([])
    // Said as Claude's own trouble, with nothing for anyone to do yet; on the mailbox's line too.
    const claude = await statusOf(s.app, 'claude')
    expect(claude).toMatchObject({ state: 'warn', todo: expect.stringContaining('no email is set aside') })
    expect(claude.says).toMatch(/^On, but it couldn’t be asked the last 5 times, since \d{4}-\d\d-\d\d \d\d:\d\d UTC\. Anthropic is having trouble \(529\)\.$/)
    expect(await statusOf(s.app, 'mailbox')).toMatchObject({ state: 'warn', says: expect.stringContaining('Claude couldn’t be reached') })
    // A few minutes of it is a blip, not news for the bell.
    await s.app.statusWatch.look()
    expect(await readAlerts(s.db)).toEqual([])

    there = true
    await s.mailbox.look()
    expect(s.asked).toHaveLength(7)
    expect((await s.db.query('SELECT name FROM projects')).rows).toEqual([{ name: 'Nissan launch' }, { name: 'Nissan launch' }])
    expect(await mailboxOf(s.app)).toMatchObject({ state: 'on', failing: [], problem: null })
    expect(await statusOf(s.app, 'claude')).toMatchObject({ state: 'ok' })
  })

  it('tells a key that is turned down, an account out of credit and a busy moment from an ask Claude can’t take', () => {
    const said = (status: number | undefined, message = 'x') => unreachable(status === undefined ? new Error(message) : Object.assign(new Error(message), { status }))
    expect(said(401)).toMatchObject({ key: true, why: 'Anthropic didn’t accept the key (401).' })
    expect(said(400, 'Your credit balance is too low to access the Anthropic API.')).toMatchObject({ key: true, why: 'Anthropic says the account is out of credit.' })
    expect(said(429)).toMatchObject({ key: false })
    expect(said(500)).toMatchObject({ key: false })
    expect(said(undefined, 'Request timed out.')).toMatchObject({ key: false, why: 'Anthropic took too long to answer.' })
    expect(said(undefined, 'Connection error.')).toMatchObject({ key: false, why: 'Anthropic couldn’t be reached.' })
    // Too long, or badly made: the same next time, so it is the ask's own.
    expect(said(400, 'prompt is too long')).toBeUndefined()
    expect(said(413)).toBeUndefined()
    expect(unreachable(new NoAnswer('Claude wouldn’t answer that one.'))).toBeUndefined()
  })

  it('goes to the directors’ bell at once when the key is turned down', async () => {
    const s = await setup(() => {
      throw Object.assign(new Error('invalid x-api-key'), { status: 401 })
    })
    s.mail({ id: 'm1', threadId: 't1', from: 'a@b.ie', subject: 'Hello', text: 'Hi' })
    await s.connect()
    expect(await statusOf(s.app, 'claude')).toMatchObject({ state: 'bad', todo: expect.stringContaining('ANTHROPIC_API_KEY') })
    await s.app.statusWatch.look()
    expect(await readAlerts(s.db)).toMatchObject([{ id: 'claude', says: expect.stringContaining('Anthropic didn’t accept the key (401).') }])
  })

  it('reads on from where it stopped after a long stop, oldest first, and moves its start on as it goes', async () => {
    const s = await setup(() => ({ kind: 'other' }))
    s.google.as.real = true
    const readAfter = async () => new Date((await s.db.query<{ read_after: Date }>('SELECT read_after FROM assistant_mailbox')).rows[0]!.read_after).getTime()
    await s.connect()
    // Three days' stop: 230 emails came, a conversation each, and all but the ten oldest are already dealt with.
    const start = Date.now() - 3 * 86_400_000
    await s.db.query(`UPDATE assistant_mailbox SET read_after = $1`, [new Date(start - 60_000)])
    const at = (i: number) => start + i * 600_000
    for (let i = 0; i < 230; i++) s.mail({ id: `m${i}`, threadId: `t${i}`, from: 'a@b.ie', subject: `Mail ${i}`, text: `Number ${i}` })
    for (const [i, x] of s.mails.entries()) x.at = at(i)
    await s.db.query(`INSERT INTO mail_seen (id, thread_id) SELECT 'm' || i, 't' || i FROM generate_series(10, 229) AS i`)

    await s.mailbox.look()
    // The oldest six, which the newest two hundred don't reach.
    expect(s.asked.map((a) => a.user.match(/Number \d+/)![0])).toEqual(['Number 0', 'Number 1', 'Number 2', 'Number 3', 'Number 4', 'Number 5'])
    // Four wait for the next look, and the start is just behind the oldest of them.
    expect(await readAfter()).toBe(at(6) - 3_600_000)
    await s.mailbox.look()
    expect(s.asked).toHaveLength(10)
    // Nothing waiting: the next look lists the last day of mail in one page, not three days of it in three.
    expect(await readAfter()).toBeGreaterThan(Date.now() - 86_400_000 - 60_000)
    const lists = () => s.google.asked.filter((u) => u.startsWith('https://gmail.test/messages?')).length
    const before = lists()
    expect(before).toBe(1 + 3 + 3)
    await s.mailbox.look()
    expect(s.asked).toHaveLength(10)
    expect(lists() - before).toBe(1)
  })

  it('counts every email of a long conversation as read, so it is asked about once', async () => {
    const s = await setup(() => ({ kind: 'other' }))
    for (let i = 0; i < 25; i++) s.mail({ id: `m${i}`, threadId: 'long', from: i % 2 ? 'Adam <adam@sessionhire.com>' : 'a@b.ie', subject: 'Re: The long one', text: `Round ${i}` })
    await s.connect()
    expect(s.asked).toHaveLength(1)
    // Claude is shown the latest twenty.
    expect(s.asked[0]!.user).toContain('Round 24')
    expect(s.asked[0]!.user).not.toContain('Round 4\n')
    await s.mailbox.look()
    await s.mailbox.look()
    expect(s.asked).toHaveLength(1)
    expect((await s.db.query('SELECT 1 FROM mail_seen')).rows).toHaveLength(25)
  })

  it('isn’t sent what the mailbox itself sent until someone answers it, and that doesn’t hold an enquiry back', async () => {
    const s = await setup((a) => (a.user.includes('quote for') ? { kind: 'enquiry', enquiry: launch } : { kind: 'other' }))
    // Sign-in codes and a quote, sent by the app from operations@, then an enquiry.
    for (let i = 0; i < 8; i++) s.mail({ id: `code${i}`, threadId: `code${i}`, from: 'Session Hire <operations@sessionhire.com>', subject: 'Your sign-in code', text: `Your code is 12345${i}.` })
    s.mail({ id: 'q1', threadId: 'quote', from: 'Session Hire <Operations@SessionHire.com>', subject: 'Quote Q-0042', text: 'Your quote is attached. Say yes at https://app.example/a/s3cr3t-t0ken when you are ready.' })
    s.mail({ id: 'e1', threadId: 'enquiry', from: 'Aoife Byrne <aoife@nissan.ie>', subject: 'Launch in March', text: 'Could you quote for 8 Y10Ps?' })
    await s.connect()
    // One look: only the enquiry went to Claude, and nothing of the rest is kept or logged.
    expect(s.asked).toHaveLength(1)
    expect(s.asked[0]!.user).toContain('quote for 8 Y10Ps')
    expect((await threads(s.app)).map((t) => t.id)).toEqual(['enquiry'])
    expect((await s.db.query<{ thread_id: string }>('SELECT thread_id FROM mail_reads')).rows).toEqual([{ thread_id: 'enquiry' }])
    await s.mailbox.look()
    expect(s.asked).toHaveLength(1)

    // The client answers the quote: the conversation is new mail, and is read whole.
    s.mail({ id: 'q2', threadId: 'quote', from: 'Aoife Byrne <aoife@nissan.ie>', subject: 'Re: Quote Q-0042', text: 'Thanks, can we add two more?' })
    await s.mailbox.look()
    expect(s.asked).toHaveLength(2)
    expect(s.asked[1]!.user).toContain('Your quote is attached. Say yes at [link] when you are ready.')
    // A link in the mailbox's own email is for whoever it was sent to: Claude is shown that there was one, not the link.
    expect(s.asked[1]!.user).not.toContain('s3cr3t')
    // A colleague writing from their own address is read as before.
    s.mail({ id: 'a1', threadId: 'adam', from: 'Adam <adam@sessionhire.com>', subject: 'As discussed', text: 'Following our call.' })
    await s.mailbox.look()
    expect(s.asked).toHaveLength(3)
  })
})

describe('what Claude did, for the office to see (ADR 0200)', () => {
  const log = async (app: FastifyInstance, show = 'all') => (await app.inject({ url: `/api/assistant/log?show=${show}` })).json() as ClaudeLog
  const made = async (app: FastifyInstance) => (await app.inject({ url: '/api/assistant/made' })).json() as ClaudeMade

  it('logs every thread read: what Claude took it to be and why, what it made, and what it cost', async () => {
    const s = await setup((a) =>
      a.user.includes('Y10P') ? { kind: 'enquiry', reason: 'Aoife asks for a quote for a launch.', enquiry: launch } : { kind: 'other', reason: 'A supplier’s invoice, not a client asking for anything.' }
    )
    s.mail({ id: 'm1', threadId: 't1', from: 'Aoife Byrne <aoife@nissan.ie>', subject: 'Launch in March', text: 'Could you quote for 8 Y10Ps on 4 and 5 March?' })
    s.mail({ id: 'm2', threadId: 'inv', from: 'accounts@supplier.ie', subject: 'Invoice 42', text: 'Please find attached.' })
    s.mail({ id: 'm3', threadId: 'news', from: 'news@shop.ie', subject: 'Sale on now', text: 'Big sale!', bulk: true })
    await s.connect()

    const all = await log(s.app)
    expect(all.counts).toEqual({ all: 3, made: 1, aside: 2, problems: 0 })
    const { rows: job } = await s.db.query<{ id: string; client_id: string; venue_id: string }>('SELECT id, client_id, venue_id FROM projects')
    const { rows: quote } = await s.db.query<{ id: string }>('SELECT id FROM quotes')
    const enquiry = all.reads.find((r) => r.threadId === 't1')!
    expect(enquiry).toMatchObject({ subject: 'Launch in March', from: 'Aoife Byrne', messages: 1, decision: 'enquiry', projectId: job[0]!.id, reason: 'Aoife asks for a quote for a launch.', problem: null })
    expect(enquiry.did).toEqual([
      { what: 'client', id: job[0]!.client_id },
      { what: 'venue', id: job[0]!.venue_id },
      { what: 'job', id: job[0]!.id },
      { what: 'days', id: job[0]!.id },
      { what: 'quote', id: quote[0]!.id },
    ])
    expect(enquiry.costCents).toBeGreaterThan(0)
    expect(all.reads.find((r) => r.threadId === 'inv')).toMatchObject({ decision: 'other', reason: 'A supplier’s invoice, not a client asking for anything.', did: [] })
    // A newsletter isn't sent to Claude, so it costs nothing, and says so.
    expect(all.reads.find((r) => r.threadId === 'news')).toMatchObject({ decision: 'skipped', costCents: 0, subject: 'Sale on now' })
    expect((await log(s.app, 'made')).reads.map((r) => r.threadId)).toEqual(['t1'])
    expect((await log(s.app, 'aside')).reads.map((r) => r.threadId).sort()).toEqual(['inv', 'news'])

    // Claude asked for the reason in the same answer, not a second time.
    expect(s.asked).toHaveLength(2)
    expect(JSON.stringify(s.asked[0]!.schema)).toContain('"reason"')

    // Marked as Claude's until someone changes them: the client edited loses its mark, the job and venue keep theirs.
    expect(await made(s.app)).toEqual({ jobs: [job[0]!.id], clients: [job[0]!.client_id], venues: [job[0]!.venue_id] })
    await ok(s.app, m('client.upsert', { id: job[0]!.client_id, name: 'Nissan Ireland', contacts: [], notes: 'Checked' } as never))
    expect(await made(s.app)).toEqual({ jobs: [job[0]!.id], clients: [], venues: [job[0]!.venue_id] })
    // Someone changing the quote ends the job's mark.
    const { rows: q } = await s.db.query<{ id: string; lines: unknown; discount_pct: string }>('SELECT id, lines, discount_pct FROM quotes')
    await ok(s.app, m('quote.save', { id: q[0]!.id, projectId: job[0]!.id, lines: q[0]!.lines, discountPct: 10, notes: 'Checked' } as never))
    expect((await made(s.app)).jobs).toEqual([])

    // Erasing anyone empties the log, as it does what Claude read.
    await s.db.query(`DELETE FROM mail_reads`)
    expect((await log(s.app)).reads).toEqual([])
  })

  it('logs a thread it couldn’t read, with why, under Problems', async () => {
    const s = await setup(() => {
      throw new NoAnswer('Claude’s answer was too long to finish. Try a shorter enquiry, or part of it.')
    })
    s.mail({ id: 'm1', threadId: 'broken', from: 'Aoife <a@b.ie>', subject: 'Broken', text: 'Broken thread' })
    await s.connect()
    await s.mailbox.look()
    await s.mailbox.look()
    const problems = await log(s.app, 'problems')
    expect(problems.reads.map((r) => [r.decision, r.subject, r.problem])).toEqual([
      ['set-aside', 'Broken', 'Claude’s answer was too long to finish. Try a shorter enquiry, or part of it.'],
      ['failed', 'Broken', 'Claude’s answer was too long to finish. Try a shorter enquiry, or part of it.'],
      ['failed', 'Broken', 'Claude’s answer was too long to finish. Try a shorter enquiry, or part of it.'],
    ])
    expect(problems.reads[0]!.reason).toContain('set aside')
  })

  it('tells directors and the office of each new enquiry Claude made, on their bell', async () => {
    const s = await setup(() => ({ kind: 'enquiry', enquiry: launch }))
    const person = { phone: null, skills: [], dayRateCents: null, notes: '' }
    await ok(s.app, m('person.upsert', { id: 'niamh', name: 'Niamh', kind: 'staff', email: 'niamh@sessionhire.com', ...person } as never), m('person.role', { id: 'niamh', role: 'office' } as never))
    await ok(s.app, m('person.upsert', { id: 'sean', name: 'Seán', kind: 'freelancer', email: null, ...person } as never))
    s.mail({ id: 'm1', threadId: 't1', from: 'Aoife Byrne <aoife@nissan.ie>', subject: 'Launch in March', text: 'Could you quote for 8 Y10Ps?' })
    await s.connect()
    expect((await handOffs(s.db.reads, 'niamh', null, [])).map((h) => h.say)).toEqual([
      'New enquiry from the operations mailbox: Nissan launch. Claude drafted the job and its quote; check both.',
    ])
    expect(await handOffs(s.db.reads, 'sean', null, [])).toEqual([])
  })
})

describe('reading an email', () => {
  it('takes the text part, or the HTML as text, without what it quotes', () => {
    expect(bodyOf({ mimeType: 'text/html', body: { data: b64('<p>Hi&nbsp;there</p><p>Two <b>mics</b></p>') } })).toBe('Hi there\nTwo mics')
    // Markup is read tag by tag: style and script never show, an entity is decoded once, and nothing is ever HTML again.
    expect(bodyOf({ mimeType: 'text/html', body: { data: b64('<html><head><title>Quote</title><style>p { color: red }</style></head><body><h2>Hello</h2><script>if (a < b) { x() }</script><div>Fish &amp;amp; chips, 3 &lt; 4<br>Line two</div><!-- a note --></body></html>') } })).toBe('Hello\nFish &amp; chips, 3 < 4\nLine two')
    expect(withoutQuoted('Yes please.\n\nOn Tue, 3 Mar 2027, Adam <adam@sessionhire.com> wrote:\n> Shall we?')).toBe('Yes please.')
    expect(withoutQuoted('Fine\n-----Original Message-----\nFrom: x')).toBe('Fine')
  })
})
