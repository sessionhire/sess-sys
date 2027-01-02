import { addDays, irishToday, newId, type AssistantStatus, type NoticesPage, type TodoList, type CommandInput, type CommandName, type EnquiryReading, type Mutation, type QuoteAdvice } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { keepAlerts } from '../src/status-alerts.ts'
import { buildApp } from '../src/app.ts'
import { NoAnswer, type Ask, type Asked } from '../src/assistant/claude.ts'
import { pgliteDb } from '../src/db.ts'
import { Assistant } from '../src/assistant/routes.ts'
import { Todo } from '../src/assistant/todo.ts'

/**
 * Claude inside the app (ADR 0096): it reads an enquiry and suggests
 * changes to a quote, only when the server has a key, the office turned it
 * on, and the month's limit isn't spent. Anthropic is stood in for here.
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

const reading: EnquiryReading = {
  name: 'Nissan launch',
  client: 'Nissan Ireland',
  venue: 'The Convention Centre',
  start: '2027-03-04',
  end: '2027-03-05',
  phases: [],
  kit: [{ qty: 8, what: 'd&b Y10P', department: 'audio' }],
  crew: [{ qty: 1, role: 'Sound engineer', days: null }],
  other: [],
  questions: ['What time are doors?'],
  summary: 'A car launch.',
  asker: 'Aoife Byrne',
  quoteBy: '2027-02-20',
}

async function setup({ answer = reading as unknown, limitCents = 5_000, key = true, fail }: { answer?: unknown; limitCents?: number; key?: boolean; fail?: Error } = {}) {
  const asked: Asked[] = []
  const ask: Ask = async (a) => {
    asked.push(a)
    if (fail) throw fail
    return { json: answer, model: 'claude-opus-5-5', inputTokens: 10_000, outputTokens: 2_000 }
  }
  const db = await pgliteDb()
  const app = await buildApp({ db, claude: key ? { apiKey: 'test', model: 'claude-opus-5-5', limitCents, ask } : undefined })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  return { app, db, asked }
}

const status = async (app: FastifyInstance) => (await app.inject({ url: '/api/assistant' })).json() as AssistantStatus
const enquiry = (app: FastifyInstance, text = 'Hi, we need a PA and a sound engineer for our launch on 4 and 5 March.') =>
  app.inject({ method: 'POST', url: '/api/assistant/enquiry', payload: { text } })

describe('Claude inside the app', () => {
  it('is turned down until the server has a key and the office turns it on', async () => {
    const none = await setup({ key: false })
    expect(await status(none.app)).toMatchObject({ configured: false, on: false })
    expect((await enquiry(none.app)).statusCode).toBe(409)

    const { app, asked } = await setup()
    expect(await status(app)).toMatchObject({ configured: true, on: false, spentCents: 0, uses: 0 })
    const off = await enquiry(app)
    expect(off.statusCode).toBe(409)
    expect(off.json().error).toMatch(/turned off/)
    expect(asked).toHaveLength(0)
  })

  it('reads an enquiry, told the clients, venues and roles the company has, and counts what it cost', async () => {
    const { app, db, asked } = await setup()
    await ok(
      app,
      m('assistant.use', { on: true }),
      m('client.upsert', { id: 'nissan', name: 'Nissan Ireland', contacts: [], notes: '' }),
      m('price.role', { role: 'Sound engineer', dayCents: 45_000 })
    )
    const res = await enquiry(app)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual(reading)
    expect(asked[0]!.user).toContain('<enquiry>\nHi, we need a PA')
    expect(asked[0]!.system).toContain('Clients already known: Nissan Ireland.')
    expect(asked[0]!.system).toContain('Sound engineer')
    // 10,000 in at $4 a million and 2,000 out at $20: 4 + 4 cents.
    expect(await status(app)).toMatchObject({ on: true, spentCents: 8, uses: 1 })
    // Neither the words nor who asked are kept.
    expect((await db.query(`SELECT * FROM assistant_uses`)).rows[0]).toMatchObject({ kind: 'enquiry', input_tokens: 10_000, output_tokens: 2_000, cost_cents: 8, ok: true })
  })

  it('stops for the month once the limit is spent', async () => {
    const { app } = await setup({ limitCents: 8 })
    await ok(app, m('assistant.use', { on: true }))
    expect((await enquiry(app)).statusCode).toBe(200)
    const spent = await enquiry(app)
    expect(spent.statusCode).toBe(429)
    expect(spent.json().error).toMatch(/limit/)
  })

  it("tells directors in the bell once the month's limit is spent, until it's put right (audit of 22 December 2026, finding 35)", async () => {
    const { app, db } = await setup({ limitCents: 8 })
    const notices = async () => ((await app.inject({ url: '/api/notices?client=desk' })).json() as NoticesPage).notices
    await ok(app, m('assistant.use', { on: true }))
    // Nothing wrong: nothing said, and something never set up (backups, the calendar, the mailbox here) isn't news.
    await app.statusWatch.look()
    expect(await notices()).toEqual([])
    expect((await enquiry(app)).statusCode).toBe(200)
    await app.statusWatch.look()
    const [told] = await notices()
    expect(told).toMatchObject({ why: 'app', about: { entity: 'status', id: 'claude' }, who: { name: 'The app' }, forYou: 'It starts again on the 1st, or raise CLAUDE_MONTHLY_LIMIT_USD in Railway.' })
    expect(told!.what).toMatch(/^Claude: This month’s limit is used: \$0\.\d\d of \$0\.08 this month/)
    // A later look keeps when it began, so it isn't new again every five minutes.
    await app.statusWatch.look()
    expect((await notices())[0]).toMatchObject({ id: told!.id, madeAt: told!.madeAt })
    // Put right, it goes.
    await keepAlerts(db, [], new Date())
    expect(await notices()).toEqual([])
  })

  it('says why when Claude gives no answer, and counts what it cost', async () => {
    const { app } = await setup({ fail: new NoAnswer('Claude wouldn’t answer that one.', { model: 'claude-opus-5-5', inputTokens: 1_000, outputTokens: 0 }) })
    await ok(app, m('assistant.use', { on: true }))
    const res = await enquiry(app)
    expect(res.statusCode).toBe(502)
    expect(res.json().error).toBe('Claude wouldn’t answer that one.')
    expect(await status(app)).toMatchObject({ spentCents: 1, uses: 1 })
  })

  it('reads an answer that strays leniently, and turns down a short enquiry before asking', async () => {
    const { app, asked } = await setup({ answer: { ...reading, start: '4 March', kit: [{ qty: 0, what: 'Mics', department: 'sound' }], questions: 'none' } })
    await ok(app, m('assistant.use', { on: true }))
    expect((await enquiry(app, 'PA?')).statusCode).toBe(400)
    expect(asked).toHaveLength(0)
    const res = (await enquiry(app)).json() as EnquiryReading
    expect(res).toMatchObject({ start: '', kit: [{ qty: 1, what: 'Mics', department: 'other' }], questions: [] })
  })
})

describe('Claude’s to-do list (ADR 0097)', () => {
  const today = irishToday()
  const jobs = [
    m('project.create', { id: 'launch', name: 'Harbour launch', clientId: null, venueId: null, status: 'enquiry', kind: 'gig', notes: 'Client wants the quote by Friday.' }),
    m('phase.add', { id: 'launch-show', projectId: 'launch', name: 'Show', start: addDays(today, 10), end: addDays(today, 11), venueId: null, notes: '' }),
    m('project.create', { id: 'gala', name: 'Autumn gala', clientId: null, venueId: null, status: 'quoted', kind: 'gig', notes: '' }),
    m('phase.add', { id: 'gala-show', projectId: 'gala', name: 'Show', start: addDays(today, 30), end: addDays(today, 30), venueId: null, notes: '' }),
    m('quote.save', { id: 'gala-q', projectId: 'gala', lines: [{ id: 'l1', kind: 'other', what: 'PA', ref: null, group: '', qty: 1, days: 1, unitCents: 100_000, vat: '23', per: 'once' }], discountPct: 0, notes: '' }),
    m('quote.sent', { id: 'gala-q', on: addDays(today, -9) }),
  ]
  const answer = {
    summary: 'A quote to chase and one to send.',
    items: [
      { jobId: 'gala', where: 'quote', title: 'Chase the Autumn gala quote', why: 'Sent nine days ago and not answered.' },
      { jobId: 'made-up', where: 'job', title: 'Ring the Nissan people', why: 'Because.' },
    ],
  }

  it('is written from what wants doing, and each thing is a task on the shared to-do list (ADR 0287)', async () => {
    const { app, db, asked } = await setup({ answer })
    await ok(app, m('assistant.use', { on: true }), ...jobs)
    expect((await app.inject({ url: '/api/assistant/todo' })).json()).toEqual({ list: null })
    const made = await app.inject({ method: 'POST', url: '/api/assistant/todo' })
    expect(made.statusCode).toBe(200)
    const list = made.json().list as TodoList
    expect(list).toMatchObject({ how: 'asked', summary: 'A quote to chase and one to send.' })
    // A job Claude named that the app doesn't have links nowhere.
    expect(list.items).toMatchObject([
      { key: '1', jobId: 'gala', where: 'quote', doneAt: null },
      { key: '2', jobId: null, title: 'Ring the Nissan people' },
    ])
    const facts = JSON.parse(asked[0]!.user.replace(/^<facts>\n|\n<\/facts>$/g, ''))
    expect(facts.enquiriesWithNoQuoteSent).toMatchObject([{ jobId: 'launch', job: 'Harbour launch', quote: 'none yet' }])
    expect(facts.quotesWaitingForAnAnswer).toMatchObject([{ jobId: 'gala', sentOn: addDays(today, -9), total: '€1230.00' }])
    expect(facts.notesOfJobsComingUp).toMatchObject([{ jobId: 'launch', notes: 'Client wants the quote by Friday.' }])
    expect(facts.alreadyOnTheList).toEqual([])

    const tasks = async () =>
      (await db.query<{ id: string; title: string; raised: string; note: string; project_id: string | null; opens: string; due: string; owner_id: string | null }>(
        `SELECT id, title, raised, note, project_id, opens, to_char(due_on, 'YYYY-MM-DD') AS due, owner_id FROM tasks ORDER BY id`
      )).rows
    // Due the day it's written: `today` is from when this file loaded, so a run across midnight in Ireland is a day on (audit of 22 December 2026, finding 33).
    expect(await tasks()).toMatchObject([
      { id: `follow-${list.id}-1`, title: 'Chase the Autumn gala quote', raised: 'follow-up', note: 'Sent nine days ago and not answered.', project_id: 'gala', opens: 'quote', due: expect.toBeOneOf([today, addDays(today, 1)]) },
      { id: `follow-${list.id}-2`, title: 'Ring the Nissan people', project_id: null, opens: 'job' },
    ])
    const { rows: by } = await db.query<{ device: string }>(`SELECT DISTINCT device FROM mutations WHERE name = 'task.raise'`)
    expect(by).toEqual([{ device: 'Claude, from its morning look' }])

    // Someone takes one up. The next list leaves it where it is, tells Claude so, and takes away the one nobody took.
    await ok(app, m('person.upsert', { id: 'sean', name: 'Sean Walsh', kind: 'staff', email: 'sean@sessionhire.com', phone: '+353871234567', skills: [], dayRateCents: null, notes: '' } as never), m('task.give', { id: `follow-${list.id}-1`, ownerId: 'sean' }))
    const next = (await app.inject({ method: 'POST', url: '/api/assistant/todo' })).json().list as TodoList
    const told = JSON.parse(asked[1]!.user.replace(/^<facts>\n|\n<\/facts>$/g, ''))
    expect(told.alreadyOnTheList).toEqual([{ jobId: 'gala', title: 'Chase the Autumn gala quote' }])
    // Claude wrote the same two again: the one already there isn't doubled.
    expect((await tasks()).map((t) => [t.id, t.owner_id])).toEqual([
      [`follow-${list.id}-1`, 'sean'],
      [`follow-${next.id}-2`, null],
    ])
    // Ticking is the list's own now.
    expect((await app.inject({ method: 'POST', url: '/api/assistant/todo/done', payload: { listId: list.id, key: '1', done: true } })).statusCode).toBe(404)
  })

  it("doesn't bring back what the office dismissed, in any words, until the client writes again (audit of 22 December 2026, finding 15)", async () => {
    const mine = structuredClone(answer)
    const { app, db, asked } = await setup({ answer: mine })
    await ok(app, m('assistant.use', { on: true }), ...jobs)
    const list = (await app.inject({ method: 'POST', url: '/api/assistant/todo' })).json().list as TodoList
    await ok(app, m('task.dismiss', { id: `follow-${list.id}-1`, dismissed: true }))
    const open = async () => (await db.query<{ id: string; title: string }>(`SELECT id, title FROM tasks WHERE done_at IS NULL AND dismissed_at IS NULL ORDER BY id`)).rows

    // The next morning Claude writes the same thing in other words, and something else about another job.
    mine.items = [
      { jobId: 'gala', where: 'quote', title: 'Follow up with the gala client about their quote', why: 'Ten days now.' },
      { jobId: 'launch', where: 'quote', title: 'Send the Harbour launch quote', why: 'They want it by Friday.' },
    ]
    const next = (await app.inject({ method: 'POST', url: '/api/assistant/todo' })).json().list as TodoList
    const told = JSON.parse(asked[1]!.user.replace(/^<facts>\n|\n<\/facts>$/g, ''))
    expect(told.dealtWithLately).toMatchObject([{ jobId: 'gala', title: 'Chase the Autumn gala quote', how: "dismissed: doesn't need doing" }])
    expect(asked[1]!.system).toContain('dealtWithLately')
    // The list and the tasks agree: only the new thing came.
    expect(next.items.map((i) => i.title)).toEqual(['Send the Harbour launch quote'])
    expect(await open()).toEqual([{ id: `follow-${next.id}-1`, title: 'Send the Harbour launch quote' }])
    // The dismissed one is still there to bring back.
    expect((await db.query(`SELECT 1 FROM tasks WHERE id = $1 AND dismissed_at IS NOT NULL`, [`follow-${list.id}-1`])).rows).toHaveLength(1)

    // The client writes about the job: it's worth raising again.
    await db.query(`INSERT INTO mail_threads (id, project_id, kind, last_at, last_outside) VALUES ('t9', 'gala', 'job', now() + interval '1 minute', true)`)
    mine.items = [{ jobId: 'gala', where: 'quote', title: 'Answer the gala client about their quote', why: 'They wrote this morning.' }]
    const third = (await app.inject({ method: 'POST', url: '/api/assistant/todo' })).json().list as TodoList
    expect(third.items.map((i) => i.title)).toEqual(['Answer the gala client about their quote'])
  })

  it('is turned down while Claude is off, like the rest', async () => {
    const { app, asked } = await setup({ answer })
    expect((await app.inject({ method: 'POST', url: '/api/assistant/todo' })).statusCode).toBe(409)
    expect(asked).toHaveLength(0)
  })

  it('comes each weekday from 7am in Ireland, once a day, and not at the weekend', async () => {
    const { app, db } = await setup({ answer })
    await ok(app, m('assistant.use', { on: true }))
    let now = new Date('2026-11-02T06:30:00Z') // a Monday, 6.30am in Ireland
    const assistant = new Assistant(db, { apiKey: 'test', model: 'claude-opus-5-5', limitCents: 5_000, ask: async () => ({ json: answer, model: 'claude-opus-5-5', inputTokens: 1, outputTokens: 1 }) })
    const todo = new Todo(db, assistant, undefined, () => now)
    expect(await todo.due()).toBe(false)
    now = new Date('2026-11-02T07:05:00Z')
    expect(await todo.due()).toBe(true)
    await todo.make('morning')
    expect(await todo.due()).toBe(false)
    now = new Date('2026-11-07T09:00:00Z') // Saturday
    expect(await todo.due()).toBe(false)
    now = new Date('2026-11-09T07:00:00Z') // the next Monday
    expect(await todo.due()).toBe(true)
  })

  it('is made by one server when two look at once, as during a deploy (audit, 1 January 2027)', async () => {
    // Proves: the server going and the one coming, each on its own timer, no longer both write the morning's list, which
    // put every follow-up on the shared to-do list twice and asked Claude twice.
    const { app, db } = await setup({ answer })
    await ok(app, m('assistant.use', { on: true }))
    const now = new Date('2026-11-02T07:05:00Z')
    let asked = 0
    const server = () =>
      new Todo(
        db,
        new Assistant(db, {
          apiKey: 'test',
          model: 'claude-opus-5-5',
          limitCents: 5_000,
          ask: async () => {
            asked++
            await new Promise((r) => setTimeout(r, 20))
            return { json: answer, model: 'claude-opus-5-5', inputTokens: 1, outputTokens: 1 }
          },
        }),
        undefined,
        () => now,
      )
    const [going, coming] = [server(), server()]
    const made = await Promise.all([going.morning(), coming.morning()])
    expect(made.filter(Boolean)).toHaveLength(1)
    expect(asked).toBe(1)
    expect((await db.query('SELECT 1 FROM assistant_lists')).rows).toHaveLength(1)
    // Whichever looks next finds it made.
    expect(await coming.morning()).toBeUndefined()
    expect(await going.morning()).toBeUndefined()
    expect(asked).toBe(1)

    // One that fails is let go at once, for the next look to try.
    const next = new Date('2026-11-03T07:05:00Z')
    const failing = new Todo(db, new Assistant(db, { apiKey: 'test', model: 'claude-opus-5-5', limitCents: 5_000, ask: async () => Promise.reject(new NoAnswer('Claude gave no answer.')) }), undefined, () => next)
    await expect(failing.morning()).rejects.toThrow('Claude gave no answer.')
    const after = new Todo(db, new Assistant(db, { apiKey: 'test', model: 'claude-opus-5-5', limitCents: 5_000, ask: async () => ({ json: answer, model: 'claude-opus-5-5', inputTokens: 1, outputTokens: 1 }) }), undefined, () => next)
    expect(await after.morning()).toMatchObject({ how: 'morning' })
  })
})
