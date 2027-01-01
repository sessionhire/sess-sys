import { CLAUDE_CLIENT, newId, TASK_DISMISS_NOT_YOURS, TASK_CLAUDES, TASK_FIRST_NOT_YOURS, TASK_NO_ANSWER, TASK_NOT_YOURS, TASK_ON_ITS_JOB, TASK_PLAN_NOT_YOURS, TASK_WORKED_OUT, dayLabel, irishToday, type NoticesPage } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { describe, expect, it } from 'vitest'
import { day } from './company.ts'
import { applyMutation } from '../src/commands.ts'
import { IPHONE, server, staff } from './people.ts'

/**
 * The shared to-do list's kept tasks (ADR 0286): anyone on staff writes one, takes one nobody has and ticks their own;
 * the office, heads and directors give any task to anyone on staff and say what is done first; staff crew are sent only
 * what is theirs or nobody's. What the devices work out keeps only who has it and the mark, and is never ticked.
 */

const person = (id: string, name: string) => ({ id, name, kind: 'staff' as const, email: `${id}@sessionhire.com`, phone: '+353871234567', skills: [], dayRateCents: null, notes: '' })

async function company() {
  const { app, db } = await server()
  const colly = await staff(app, db, 'Colly Hewson', IPHONE, 'phonec0ffee')
  const sean = await staff(app, db, 'Sean Walsh', IPHONE, 'phonebeef')
  const aoife = await staff(app, db, 'Aoife Brennan', IPHONE, 'phonecafe')
  for (const p of [person('colly', 'Colly Hewson'), person('sean', 'Sean Walsh'), person('aoife', 'Aoife Brennan'), { ...person('fred', 'Fred Lancer'), kind: 'freelancer' as const, email: 'fred@example.com' }])
    expect(await colly.send('person.upsert', p)).toMatchObject({ status: 'applied' })
  expect(await colly.send('project.create', { id: 'gala', name: 'Autumn Gala', clientId: null, venueId: null, status: 'confirmed', kind: 'gig', notes: '' })).toMatchObject({ status: 'applied' })
  expect(await colly.send('phase.add', { id: 'gala-show', projectId: 'gala', name: 'Show', start: day(4), end: day(5), venueId: null, notes: '' })).toMatchObject({ status: 'applied' })
  expect(await colly.send('person.role', { id: 'colly', role: 'director' })).toMatchObject({ status: 'applied' })
  expect(await colly.send('person.role', { id: 'sean', role: 'crew' })).toMatchObject({ status: 'applied' })
  expect(await colly.send('person.role', { id: 'aoife', role: 'crew' })).toMatchObject({ status: 'applied' })
  return { app, db, colly, sean, aoife }
}

const task = (id: string, over: Record<string, unknown> = {}) => ({ id, title: 'Order haze fluid', note: '', jobId: null, ownerId: null, dueOn: null, ...over })

/** The tasks a signed-in device is sent. */
async function tasksSeen(app: FastifyInstance, cookies: Record<string, string>) {
  const res = await app.inject({ url: '/api/sync/pull?after=0', cookies })
  const latest = new Map<string, { op: string; data: { id: string } | null }>()
  for (const c of res.json().changes as { entity: string; id: string; op: string; data: { id: string } | null }[]) if (c.entity === 'task') latest.set(c.id, c)
  return [...latest.values()]
    .filter((c) => c.op === 'put' && c.data)
    .map((c) => c.data!.id)
    .sort()
}

describe('the to-do list', () => {
  it('keeps a written task with who wrote it, whatever the device says, and ticks it once', async () => {
    const { colly } = await company()
    expect(await colly.send('task.save', task('t1', { title: '  ', by: 'colly' }))).toMatchObject({ status: 'rejected', reason: { message: 'What to do is needed.' } })
    // Signed in as Colly, naming Sean: it's Colly's.
    expect(await colly.send('task.save', task('t1', { jobId: 'gala', ownerId: 'sean', dueOn: day(2), by: 'sean' }))).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 't1')).toMatchObject({ kind: 'hand', title: 'Order haze fluid', jobId: 'gala', ownerId: 'sean', dueOn: day(2), madeBy: 'colly', first: false, doneAt: null })
    expect(await colly.send('task.save', task('t1', { jobId: 'nowhere' }))).toMatchObject({ status: 'rejected', reason: { message: 'That job is no longer in the app.' } })
    expect(await colly.send('task.save', task('t1', { ownerId: 'fred' }))).toMatchObject({ status: 'rejected' })

    expect(await colly.send('task.done', { id: 't1', done: true })).toMatchObject({ status: 'applied' })
    const ticked = (await colly.record('task', 't1')) as { doneAt: string; doneBy: string }
    expect(ticked).toMatchObject({ doneBy: 'colly' })
    expect(ticked.doneAt).toBeTruthy()
    // Ticked again is the same tick.
    expect(await colly.send('task.done', { id: 't1', done: true })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 't1')).toMatchObject({ doneAt: ticked.doneAt })
    expect(await colly.send('task.done', { id: 't1', done: false })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 't1')).toMatchObject({ doneAt: null, doneBy: null })

    expect(await colly.send('task.remove', { id: 't1' })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 't1')).toBeFalsy()
    // Already gone is what was asked for.
    expect(await colly.send('task.remove', { id: 't1' })).toMatchObject({ status: 'applied' })
  })

  it('holds staff crew to what is theirs, and sends them only that', async () => {
    const { app, colly, sean, aoife } = await company()
    expect(await colly.send('task.save', task('open'))).toMatchObject({ status: 'applied' })
    expect(await colly.send('task.save', task('aoifes', { ownerId: 'aoife' }))).toMatchObject({ status: 'applied' })
    expect(await sean.send('task.save', task('seans', { ownerId: 'sean' }))).toMatchObject({ status: 'applied' })
    // Their own to write; not to hand to someone else, nor to change another's.
    expect(await sean.send('task.save', task('s2', { ownerId: 'aoife' }))).toMatchObject({ status: 'rejected', reason: { message: TASK_NOT_YOURS } })
    expect(await sean.send('task.save', task('open', { title: 'Mine now' }))).toMatchObject({ status: 'rejected', reason: { message: TASK_NOT_YOURS } })
    expect(await sean.send('task.first', { id: 'seans', first: true })).toMatchObject({ status: 'rejected', reason: { message: TASK_FIRST_NOT_YOURS } })

    expect(await tasksSeen(app, sean.cookies)).toEqual(['open', 'seans'])
    expect(await tasksSeen(app, aoife.cookies)).toEqual(['aoifes', 'open'])
    expect(await tasksSeen(app, colly.cookies)).toEqual(['aoifes', 'open', 'seans'])

    // One nobody has is taken, not given; another's is neither ticked nor taken.
    expect(await sean.send('task.give', { id: 'open', ownerId: 'aoife' })).toMatchObject({ status: 'rejected', reason: { message: TASK_NOT_YOURS } })
    expect(await sean.send('task.give', { id: 'open', ownerId: 'sean' })).toMatchObject({ status: 'applied' })
    expect(await aoife.send('task.give', { id: 'open', ownerId: 'aoife' })).toMatchObject({ status: 'rejected', reason: { message: TASK_NOT_YOURS } })
    expect(await aoife.send('task.done', { id: 'open', done: true })).toMatchObject({ status: 'rejected', reason: { message: TASK_NOT_YOURS } })
    // Taken by Sean, it is no longer on Aoife's device.
    expect(await tasksSeen(app, aoife.cookies)).toEqual(['aoifes'])
    expect(await sean.send('task.done', { id: 'open', done: true })).toMatchObject({ status: 'applied' })
    // Put back, it is anyone's again.
    expect(await sean.send('task.done', { id: 'open', done: false })).toMatchObject({ status: 'applied' })
    expect(await sean.send('task.give', { id: 'open', ownerId: null })).toMatchObject({ status: 'applied' })
    expect(await tasksSeen(app, aoife.cookies)).toEqual(['aoifes', 'open'])
    // Only what they wrote is theirs to remove.
    expect(await sean.send('task.remove', { id: 'open' })).toMatchObject({ status: 'rejected', reason: { message: TASK_NOT_YOURS } })
    expect(await sean.send('task.remove', { id: 'seans' })).toMatchObject({ status: 'applied' })
  })

  it('keeps who has a worked-out task and its mark, and never a tick', async () => {
    const { colly } = await company()
    expect(await colly.send('task.give', { id: 'fault.f1', ownerId: 'sean' })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 'fault.f1')).toMatchObject({ kind: 'auto', title: '', ownerId: 'sean', first: false })
    expect(await colly.send('task.first', { id: 'fault.f1', first: true })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 'fault.f1')).toMatchObject({ ownerId: 'sean', first: true })
    expect(await colly.send('task.done', { id: 'fault.f1', done: true })).toMatchObject({ status: 'rejected', reason: { message: TASK_WORKED_OUT } })
    expect(await colly.send('task.save', task('fault.f1'))).toMatchObject({ status: 'rejected', reason: { message: TASK_WORKED_OUT } })
    expect(await colly.send('task.remove', { id: 'fault.f1' })).toMatchObject({ status: 'rejected', reason: { message: TASK_WORKED_OUT } })
    // An id the devices never work out is nobody's row.
    expect(await colly.send('task.give', { id: 'made.up', ownerId: 'sean' })).toMatchObject({ status: 'rejected' })
    // A job's own task takes the mark; who has it is said on the job.
    expect(await colly.send('task.first', { id: 'step.gala.prep', first: true })).toMatchObject({ status: 'applied' })
    expect(await colly.send('task.give', { id: 'step.gala.prep', ownerId: 'sean' })).toMatchObject({ status: 'rejected', reason: { message: TASK_ON_ITS_JOB } })
  })

  it("tells the history a task's words only to those who are sent the task (ADR 0357)", async () => {
    // Proves: what the to-do list keeps from a role, the history keeps from it too, whatever was done to the task.
    const { app, db, colly, sean, aoife } = await company()
    const claude = (args: Record<string, unknown>) => applyMutation(db, CLAUDE_CLIENT, { id: newId(), name: 'task.raise', args: args as never, createdAt: new Date().toISOString() }, { device: 'Claude, from the operations mailbox' })
    expect(await colly.send('task.save', task('ring', { title: 'Ring Acme about the unpaid invoice', ownerId: 'aoife', by: 'colly' }))).toMatchObject({ status: 'applied' })
    expect(await colly.send('task.first', { id: 'ring', first: true })).toMatchObject({ status: 'applied' })
    expect(await claude({ id: 'ask', raised: 'question', title: 'Can the quote drop to 12,000?', note: '', jobId: 'gala', threadId: 'thread-1', opens: 'quote', dueOn: day(0) })).toMatchObject({ status: 'applied' })
    expect(await colly.send('task.give', { id: 'ask', ownerId: 'aoife' })).toMatchObject({ status: 'applied' })
    expect(await colly.send('task.save', task('haze', { by: 'colly' }))).toMatchObject({ status: 'applied' })
    const told = async (cookies: Record<string, string>) => ((await app.inject({ url: '/api/history', cookies })).json().entries as { command: string; what: string }[]).filter((e) => e.command.startsWith('task.')).map((e) => e.what)

    // A director reads every word, and Aoife the two that are hers.
    const all = (await told(colly.cookies)).join('\n')
    expect(all).toContain('“Ring Acme about the unpaid invoice”')
    expect(all).toContain('Gave “Can the quote drop to 12,000?” to Aoife Brennan')
    const hers = (await told(aoife.cookies)).join('\n')
    expect(hers).toContain('Marked “Ring Acme about the unpaid invoice” to do first')
    expect(hers).toContain('Gave “Can the quote drop to 12,000?” to Aoife Brennan')
    // Seán is sent neither, so the history tells him that something was done and to whom, and never the words; the one
    // nobody has is his to read, as it is on his list.
    const his = await told(sean.cookies)
    expect(his).toContain('Marked a task on the to-do list to do first')
    expect(his).toContain('Gave a task on the to-do list to Aoife Brennan')
    expect(his).toContain('Changed “Order haze fluid” on the to-do list')
    expect(JSON.stringify((await app.inject({ url: '/api/history', cookies: sean.cookies })).json())).not.toMatch(/Acme|12,000/)
    // Given to him, it's his to read from then on, in what was done before as well.
    expect(await colly.send('task.give', { id: 'ring', ownerId: 'sean' })).toMatchObject({ status: 'applied' })
    expect((await told(sean.cookies)).join('\n')).toContain('Gave “Ring Acme about the unpaid invoice” to Sean Walsh')
    // The bell says it the same way.
    const bell = (await app.inject({ url: '/api/notices', cookies: sean.cookies })).json() as NoticesPage
    expect(JSON.stringify(bell)).not.toMatch(/12,000/)
  })

  it("keeps what Claude raises for the office and directors, and whoever they give one to, and takes a question's answer (ADR 0287)", async () => {
    const { app, db, colly, sean, aoife } = await company()
    const question = { id: 'ask-1', raised: 'question' as const, title: 'What time is load-in?', note: '', jobId: 'gala', threadId: 'thread-1', opens: 'quote' as const, dueOn: day(0) }
    // Only the server's own Claude raises one: a signed-in device is turned down, whoever it is.
    expect(await colly.send('task.raise', question)).toMatchObject({ status: 'rejected', reason: { message: TASK_CLAUDES } })
    const claude = (name: 'task.raise', args: typeof question | Record<string, unknown>) => applyMutation(db, CLAUDE_CLIENT, { id: newId(), name, args: args as never, createdAt: new Date().toISOString() }, { device: 'Claude, from the operations mailbox' })
    expect(await claude('task.raise', question)).toMatchObject({ status: 'applied' })
    expect(await claude('task.raise', { ...question, id: 'follow-1', raised: 'follow-up', title: 'Chase the gala quote', note: 'Sent nine days ago.', threadId: null })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 'ask-1')).toMatchObject({ kind: 'hand', raised: 'question', title: 'What time is load-in?', jobId: 'gala', threadId: 'thread-1', opens: 'quote', answer: '', ownerId: null, madeBy: null })
    // Raised again, what people did since stands.
    expect(await colly.send('task.give', { id: 'ask-1', ownerId: 'colly' })).toMatchObject({ status: 'applied' })
    expect(await claude('task.raise', { ...question, title: 'Reworded' })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 'ask-1')).toMatchObject({ title: 'What time is load-in?', ownerId: 'colly' })

    // Staff crew aren't sent Claude's, though nobody has one of them; given one, they are, and can answer it.
    expect(await tasksSeen(app, colly.cookies)).toEqual(['ask-1', 'follow-1'])
    expect(await tasksSeen(app, sean.cookies)).toEqual([])
    expect(await sean.send('task.answer', { id: 'ask-1', answer: 'From 8am' })).toMatchObject({ status: 'rejected', reason: { message: TASK_NOT_YOURS } })
    expect(await colly.send('task.give', { id: 'ask-1', ownerId: 'sean' })).toMatchObject({ status: 'applied' })
    expect(await tasksSeen(app, sean.cookies)).toEqual(['ask-1'])
    expect(await tasksSeen(app, aoife.cookies)).toEqual([])

    expect(await sean.send('task.answer', { id: 'ask-1', answer: '   ' })).toMatchObject({ status: 'rejected', reason: { message: 'The answer is needed.' } })
    expect(await sean.send('task.answer', { id: 'ask-1', answer: ' From 8am, by the back lane ' })).toMatchObject({ status: 'applied' })
    const answered = (await colly.record('task', 'ask-1')) as { doneAt: string }
    expect(answered).toMatchObject({ answer: 'From 8am, by the back lane', doneBy: 'sean' })
    expect(answered.doneAt).toEqual(expect.any(String))
    // A later answer changes the words, not whose tick it is.
    expect(await colly.send('task.answer', { id: 'ask-1', answer: 'From 9am' })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 'ask-1')).toMatchObject({ answer: 'From 9am', doneBy: 'sean', doneAt: answered.doneAt })
    // Only a question takes one.
    expect(await colly.send('task.answer', { id: 'follow-1', answer: 'Done' })).toMatchObject({ status: 'rejected', reason: { message: TASK_NO_ANSWER } })
    // One of Claude's is changed, ticked and removed as any written task is.
    expect(await colly.send('task.save', task('follow-1', { title: 'Chase the gala quote by phone', jobId: 'gala' }))).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 'follow-1')).toMatchObject({ raised: 'follow-up', title: 'Chase the gala quote by phone', opens: 'quote' })
    expect(await colly.send('task.done', { id: 'follow-1', done: true })).toMatchObject({ status: 'applied' })
    expect(await colly.send('task.remove', { id: 'follow-1' })).toMatchObject({ status: 'applied' })
  })

  it('keeps how long a task takes when someone says, and the usual times the office sets (ADR 0288)', async () => {
    const { colly, sean, aoife } = await company()
    expect(await colly.send('task.save', task('t1', { ownerId: 'sean', minutes: 45 }))).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 't1')).toMatchObject({ minutes: 45 })
    // An older version of the app doesn't say: the time stays.
    expect(await colly.send('task.save', task('t1', { ownerId: 'sean', title: 'Order haze' }))).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 't1')).toMatchObject({ title: 'Order haze', minutes: 45 })
    expect(await colly.send('task.save', task('t1', { ownerId: 'sean', minutes: null }))).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 't1')).toMatchObject({ minutes: null })
    // Staff crew say how long their own takes, not someone else's or a worked-out one nobody gave them.
    expect(await sean.send('task.time', { id: 't1', minutes: 30 })).toMatchObject({ status: 'applied' })
    expect(await aoife.send('task.time', { id: 't1', minutes: 5 })).toMatchObject({ status: 'rejected', reason: { message: TASK_NOT_YOURS } })
    expect(await aoife.send('task.time', { id: 'fault.f1', minutes: 5 })).toMatchObject({ status: 'rejected', reason: { message: TASK_NOT_YOURS } })
    // A worked-out task's time is the first thing kept about it, beside who has it and the mark.
    expect(await colly.send('task.time', { id: 'test.pat.y10p.2026-12', minutes: 120 })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 'test.pat.y10p.2026-12')).toMatchObject({ kind: 'auto', minutes: 120, ownerId: null, first: false })
    expect(await colly.send('task.time', { id: 'nothing-like-it', minutes: 5 })).toMatchObject({ status: 'rejected' })
    expect(await colly.send('task.time', { id: 't1', minutes: 0 })).toMatchObject({ status: 'rejected', reason: { message: 'A time is at least a minute.' } })

    // The usual times are the office's and the directors'.
    expect(await sean.send('todo.times', { times: { written: 20 } })).toMatchObject({ status: 'rejected' })
    expect(await colly.send('todo.times', { times: { written: 20, 'step.prep': 4 } })).toMatchObject({ status: 'applied' })
    expect(await colly.record('setting', 'todo')).toMatchObject({ taskTimes: { written: 20, 'step.prep': 4 } })
    expect(await colly.send('todo.times', { times: { nonsense: 20 } })).toMatchObject({ status: 'rejected', reason: { message: 'That is not a kind of task.' } })
  })
  it('plans a task for a day, gives it with the plan, and tells whoever has it in their bell (ADR 0289)', async () => {
    const { app, colly, sean, aoife } = await company()
    const bell = async (who: { cookies: Record<string, string> }) => ((await app.inject({ url: '/api/notices', cookies: who.cookies })).json() as NoticesPage).notices.filter((n) => n.about.entity === 'task').map((n) => n.said ?? n.what)
    expect(await colly.send('task.save', task('t1'))).toMatchObject({ status: 'applied' })
    // Put on Sean's day: his, and planned, in one change.
    expect(await colly.send('task.plan', { id: 't1', planOn: day(2), ownerId: 'sean', said: 'Something else' })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 't1')).toMatchObject({ ownerId: 'sean', planOn: day(2), title: 'Order haze fluid' })
    expect(await bell(sean)).toEqual([`Yours now: Order haze fluid, planned for ${dayLabel(day(2), irishToday())}`])
    // Moved to another day, it stays his.
    expect(await colly.send('task.plan', { id: 't1', planOn: day(3) })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 't1')).toMatchObject({ ownerId: 'sean', planOn: day(3) })
    expect((await bell(sean))[0]).toBe(`Planned for ${dayLabel(day(3), irishToday())}: Order haze fluid`)
    // His own day is his to change, and never news to him.
    expect(await sean.send('task.plan', { id: 't1', planOn: day(4) })).toMatchObject({ status: 'applied' })
    expect(await bell(sean)).toHaveLength(2)
    expect(await aoife.send('task.plan', { id: 't1', planOn: day(1) })).toMatchObject({ status: 'rejected', reason: { message: TASK_PLAN_NOT_YOURS } })
    expect(await sean.send('task.plan', { id: 't1', planOn: day(1), ownerId: 'aoife' })).toMatchObject({ status: 'rejected', reason: { message: TASK_PLAN_NOT_YOURS } })
    expect(await colly.send('task.plan', { id: 't1', planOn: null })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 't1')).toMatchObject({ ownerId: 'sean', planOn: null })
    expect((await bell(sean))[0]).toBe('Off the plan: Order haze fluid')

    // A worked-out task keeps what it was called when planned, so the bell can say it; staff crew take one nobody has with a day.
    expect(await aoife.send('task.plan', { id: 'fault.f1', planOn: day(1), ownerId: 'aoife', said: 'Fix 2 × SM58' })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 'fault.f1')).toMatchObject({ kind: 'auto', ownerId: 'aoife', planOn: day(1), title: 'Fix 2 × SM58' })
    expect(await colly.send('task.give', { id: 'fault.f1', ownerId: 'sean', said: 'Fix 2 × SM58' })).toMatchObject({ status: 'applied' })
    expect((await bell(sean))[0]).toBe(`Yours now: Fix 2 × SM58, planned for ${dayLabel(day(1), irishToday())}`)
    expect((await bell(aoife))[0]).toBe('Fix 2 × SM58 is with Sean Walsh now')

    // A job's own task is given on its job; here it takes only its day, and whoever has it on the job hears.
    expect(await colly.send('task.plan', { id: 'step.gala.prep', planOn: day(2), ownerId: 'sean' })).toMatchObject({ status: 'rejected', reason: { message: TASK_ON_ITS_JOB } })
    expect(await colly.send('jobStep.set', { projectId: 'gala', step: 'prep', ownerId: 'aoife' })).toMatchObject({ status: 'applied' })
    expect(await colly.send('task.plan', { id: 'step.gala.prep', planOn: day(2), said: 'Pick Autumn Gala' })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 'step.gala.prep')).toMatchObject({ kind: 'auto', ownerId: null, planOn: day(2) })
    expect((await bell(aoife))[0]).toBe(`Planned for ${dayLabel(day(2), irishToday())}: Pick Autumn Gala`)
    expect(await sean.send('task.plan', { id: 'step.gala.prep', planOn: day(3) })).toMatchObject({ status: 'rejected', reason: { message: TASK_PLAN_NOT_YOURS } })
    expect(await aoife.send('task.plan', { id: 'step.gala.prep', planOn: day(3) })).toMatchObject({ status: 'applied' })
    expect(await colly.send('task.plan', { id: 'nothing-like-it', planOn: day(1) })).toMatchObject({ status: 'rejected' })

    // The working day is the office's and the directors'.
    expect(await sean.send('todo.hours', { minutes: 450, people: {} })).toMatchObject({ status: 'rejected' })
    expect(await colly.send('todo.hours', { minutes: 450, people: { sean: 240, aoife: 0 } })).toMatchObject({ status: 'applied' })
    expect(await colly.record('setting', 'todo')).toMatchObject({ workDay: { minutes: 450, people: { sean: 240, aoife: 0 } } })
    expect(await colly.send('todo.hours', { minutes: 2000, people: {} })).toMatchObject({ status: 'rejected' })
  })

  it('moves a repeating task on when ticked, takes it off the plan, and puts the tick back (ADR 0291)', async () => {
    const { colly, sean } = await company()
    expect(await colly.send('task.save', task('bins', { title: 'Put the bins out', ownerId: 'sean', dueOn: day(-1), repeat: 'week' }))).toMatchObject({ status: 'applied' })
    expect(await colly.send('task.plan', { id: 'bins', planOn: day(0) })).toMatchObject({ status: 'applied' })
    // An older version of the app says nothing of it, and it stays repeating.
    expect(await colly.send('task.save', task('bins', { title: 'Put the bins out', ownerId: 'sean', dueOn: day(-1) }))).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 'bins')).toMatchObject({ repeat: 'week', planOn: day(0), lastDoneOn: null })

    // Sean's own to tick: never done for good, wanted a week on from the day it was wanted, and to be planned again.
    expect(await sean.send('task.done', { id: 'bins', done: true, on: day(0) })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 'bins')).toMatchObject({ doneAt: null, dueOn: day(6), planOn: null, lastDoneOn: day(0), lastDueOn: day(-1) })
    // Ticked again the same day, it moves on again; put back, it's the last tick that is undone.
    expect(await sean.send('task.done', { id: 'bins', done: false, on: day(0) })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 'bins')).toMatchObject({ doneAt: null, dueOn: day(-1), lastDoneOn: null, lastDueOn: null })
    // With nothing to put back, nothing changes.
    expect(await sean.send('task.done', { id: 'bins', done: false, on: day(0) })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 'bins')).toMatchObject({ dueOn: day(-1) })

    // No longer repeating, it's ticked for good like any other.
    expect(await colly.send('task.save', task('bins', { title: 'Put the bins out', ownerId: 'sean', dueOn: day(-1), repeat: null }))).toMatchObject({ status: 'applied' })
    expect(await sean.send('task.done', { id: 'bins', done: true, on: day(0) })).toMatchObject({ status: 'applied' })
    expect(((await colly.record('task', 'bins')) as { doneAt: string | null }).doneAt).toBeTruthy()
  })

  it("lets the office and directors dismiss a task that doesn't need doing, and bring it back (ADR 0292)", async () => {
    const { app, colly, sean, aoife } = await company()
    expect(await colly.send('person.role', { id: 'aoife', role: 'head' })).toMatchObject({ status: 'applied' })
    expect(await colly.send('task.save', task('haze', { ownerId: 'sean' }))).toMatchObject({ status: 'applied' })
    // Staff crew and heads don't, even of their own.
    expect(await sean.send('task.dismiss', { id: 'haze', dismissed: true })).toMatchObject({ status: 'rejected', reason: { message: TASK_DISMISS_NOT_YOURS } })
    expect(await aoife.send('task.dismiss', { id: 'haze', dismissed: true })).toMatchObject({ status: 'rejected', reason: { message: TASK_DISMISS_NOT_YOURS } })

    // A written task keeps everything about it, with when and by whom; dismissed again, those stay.
    expect(await colly.send('task.dismiss', { id: 'haze', dismissed: true, said: 'Not its words' })).toMatchObject({ status: 'applied' })
    const first = (await colly.record('task', 'haze')) as { dismissedAt: string | null }
    expect(first).toMatchObject({ kind: 'hand', title: 'Order haze fluid', ownerId: 'sean', dismissedBy: 'colly' })
    expect(first.dismissedAt).toBeTruthy()
    expect(await colly.send('task.dismiss', { id: 'haze', dismissed: true })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 'haze')).toMatchObject({ dismissedAt: first.dismissedAt, dismissedBy: 'colly' })
    expect(await sean.send('task.dismiss', { id: 'haze', dismissed: false })).toMatchObject({ status: 'rejected', reason: { message: TASK_DISMISS_NOT_YOURS } })
    expect(await colly.send('task.dismiss', { id: 'haze', dismissed: false })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 'haze')).toMatchObject({ dismissedAt: null, dismissedBy: null, ownerId: 'sean' })

    // One the app works out keeps the dismissal under its id, with what it was called, and reaches staff crew whoever has it,
    // as their devices work the row out too.
    expect(await colly.send('task.give', { id: 'fault.f1', ownerId: 'aoife' })).toMatchObject({ status: 'applied' })
    expect(await tasksSeen(app, sean.cookies)).toEqual(['haze'])
    expect(await colly.send('task.dismiss', { id: 'fault.f1', dismissed: true, said: 'Fix 2 × SM58' })).toMatchObject({ status: 'applied' })
    expect(await colly.record('task', 'fault.f1')).toMatchObject({ kind: 'auto', title: 'Fix 2 × SM58', ownerId: 'aoife', dismissedBy: 'colly' })
    expect(await tasksSeen(app, sean.cookies)).toEqual(['fault.f1', 'haze'])
    expect(await colly.send('task.dismiss', { id: 'fault.f1', dismissed: false })).toMatchObject({ status: 'applied' })
    expect(await tasksSeen(app, sean.cookies)).toEqual(['haze'])
    // A job's own task too, off the list only; a made-up id is nobody's row, and nothing kept has nothing to bring back.
    expect(await colly.send('task.dismiss', { id: 'step.gala.prep', dismissed: true, said: 'Pick the kit for Autumn Gala' })).toMatchObject({ status: 'applied' })
    expect(await colly.send('task.dismiss', { id: 'made.up', dismissed: true })).toMatchObject({ status: 'rejected' })
    expect(await colly.send('task.dismiss', { id: 'test.pat.m1.2026-12', dismissed: false })).toMatchObject({ status: 'applied' })
    expect(await tasksSeen(app, colly.cookies)).toEqual(['fault.f1', 'haze', 'step.gala.prep'])
  })
  it('tells whoever had a task in their bell when it is dismissed or brought back, never whoever did it (ADR 0297)', async () => {
    const { app, colly, sean, aoife } = await company()
    const bell = async (who: { cookies: Record<string, string> }) => ((await app.inject({ url: '/api/notices', cookies: who.cookies })).json() as NoticesPage).notices.filter((n) => n.about.entity === 'task').map((n) => n.said ?? n.what)
    expect(await colly.send('task.save', task('haze', { ownerId: 'sean' }))).toMatchObject({ status: 'applied' })
    expect(await colly.send('task.save', task('open'))).toMatchObject({ status: 'applied' })
    const before = (await bell(sean)).length
    expect(await colly.send('task.dismiss', { id: 'haze', dismissed: true })).toMatchObject({ status: 'applied' })
    expect((await bell(sean))[0]).toBe('No need to do: Order haze fluid (Colly Hewson dismissed it)')
    // Dismissed again is no news; brought back is.
    expect(await colly.send('task.dismiss', { id: 'haze', dismissed: true })).toMatchObject({ status: 'applied' })
    expect(await bell(sean)).toHaveLength(before + 1)
    expect(await colly.send('task.dismiss', { id: 'haze', dismissed: false })).toMatchObject({ status: 'applied' })
    expect((await bell(sean))[0]).toBe('Back on your list: Order haze fluid')
    // One nobody has tells nobody, and whoever dismissed it isn't told of their own.
    expect(await colly.send('task.dismiss', { id: 'open', dismissed: true })).toMatchObject({ status: 'applied' })
    expect(await bell(sean)).toHaveLength(before + 2)
    expect(await bell(aoife)).toEqual([])
    expect((await bell(colly)).filter((s) => /No need|Back on/.test(s))).toEqual([])
    // A job's own task dismissed tells whoever has it on the job.
    expect(await colly.send('jobStep.set', { projectId: 'gala', step: 'prep', ownerId: 'aoife' })).toMatchObject({ status: 'applied' })
    expect(await colly.send('task.dismiss', { id: 'step.gala.prep', dismissed: true, said: 'Pick Autumn Gala' })).toMatchObject({ status: 'applied' })
    expect((await bell(aoife))[0]).toBe('No need to do: Pick Autumn Gala (Colly Hewson dismissed it)')
  })
})
