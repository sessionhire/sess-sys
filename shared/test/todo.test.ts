import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Person } from '../src/crew.ts'
import type { ProjectStatus } from '../src/jobs.ts'
import type { Entities, EntityName } from '../src/model.ts'
import type { Change, PullResponse, PushRequest, PushResponse } from '../src/protocol.ts'
import { stepId } from '../src/steps.ts'
import { readingFor, readsTaskOf } from '../src/reading.ts'
import { AUTO_TASKS, taskIdFor, type Task } from '../src/tasks.ts'
import { PLAIN_PRODUCT, type Asset, type Model } from '../src/stock.ts'
import { MemoryStorage, SyncClient, type Transport } from '../src/sync/client.ts'
import { kindMinutes, minutesWords } from '../src/task-times.ts'
import { byNeed, neededWords, TODO_DONE_SHOWN_MS, todoBand, todoDueCount, todoRows, todoWhose } from '../src/sync/todo.ts'
import { mondayOf, weekOf } from '../src/sync/plan.ts'
import { cellWords, taskPlan } from '../src/sync/task-plan.ts'

/**
 * The shared to-do list (ADR 0286): one list from a job's own tasks, what the app can see wants doing, and what someone
 * wrote, each with the day it's needed by and why, in an order two devices agree on. What a device is waiting to send
 * shows at once.
 */

// A Tuesday, so "this week" runs to Sunday the 25th.
const NOW = new Date('2026-10-20T09:00:00Z')
const today = '2026-10-20'
const day = (n: number) => new Date(Date.UTC(2026, 9, 20 + n)).toISOString().slice(0, 10)

class Server implements Transport {
  seq = 0
  changes: Change[] = []
  give<E extends EntityName>(entity: E, data: Entities[E] & { id: string }) {
    this.changes.push({ seq: ++this.seq, entity, id: data.id, op: 'put', data })
  }
  async push(req: PushRequest): Promise<PushResponse> {
    return { results: req.mutations.map((m) => ({ id: m.id, status: 'applied', seq: ++this.seq })) }
  }
  async pull(after: number): Promise<PullResponse> {
    return { changes: this.changes.filter((c) => c.seq > after), cursor: this.seq, more: false }
  }
}

function job(server: Server, id: string, name: string, status: ProjectStatus, days: readonly [number, number]) {
  server.give('project', { id, name, clientId: null, venueId: null, status, notes: '' })
  server.give('phase', { id: `${id}-show`, projectId: id, name: 'Show', start: day(days[0]), end: day(days[1]), venueId: null, notes: '' })
}

const person = (id: string, name: string): Person => ({ id, name, kind: 'staff', email: null, phone: null, skills: [], dayRateCents: null, notes: '', linkToken: `${id}abcdefghijklmnopqrstuvwx`.slice(0, 24), archived: false, approvesLeave: false, role: null, department: null, level: 1, knownAs: null, certificates: {}, company: null })
const task = (id: string, title: string, over: Partial<Task> = {}): Task => ({ id, kind: 'hand', title, note: '', jobId: null, ownerId: null, dueOn: null, first: false, doneAt: null, doneBy: null, madeBy: 'ana', madeAt: '2026-10-19T09:00:00Z', ...over })

async function company() {
  const server = new Server()
  server.give('person', person('ana', 'Ana Byrne'))
  server.give('person', person('cian', 'Cian Daly'))
  // Out the day after tomorrow, and a fortnight off.
  job(server, 'tay', 'Tay Launch', 'confirmed', [2, 2])
  job(server, 'tamar', 'Tamar Show', 'confirmed', [14, 15])
  server.give('jobStep', { id: stepId('tamar', 'crew'), projectId: 'tamar', step: 'crew', ownerId: 'cian', dueOn: day(-1), doneAt: null, doneBy: null })
  server.give('task', task('ring', 'Ring the venue', { ownerId: 'ana', dueOn: today }))
  server.give('task', task('haze', 'Order haze fluid', { jobId: 'tay' }))
  server.give('task', task('tidy', 'Tidy the cable wall'))
  server.give('task', task('old', 'Done long ago', { doneAt: '2026-10-18T09:00:00Z', doneBy: 'ana' }))
  const phone = await new SyncClient({ storage: new MemoryStorage(), transport: server, clientId: 'phone', now: () => NOW }).open()
  await phone.sync()
  return { server, phone }
}

const all = { can: () => true }

describe('when a task is needed', () => {
  it('falls in a part of the list by its day, a week ending on its Sunday', () => {
    expect([null, day(-1), today, day(1), day(5), day(6)].map((d) => todoBand(d, today))).toEqual(['whenever', 'late', 'today', 'tomorrow', 'week', 'later'])
    expect([day(-1), day(-3), today, day(1), day(4)].map((d) => neededWords(d, today))).toEqual(['1 day late', '3 days late', 'today', 'tomorrow', 'by Sat 24 Oct'])
  })
})

describe('the to-do list', () => {
  it("is a job's own tasks, with the day worked back from the job, and what someone wrote, in the order it's needed", async () => {
    const { phone } = await company()
    const view = phone.view()
    const me = view.crew.people.find((p) => p.id === 'ana')
    const rows = todoRows(view, today, { me, ...all }, NOW.getTime())
    // Sorted as the list is, and by nothing else.
    expect([...rows].sort(byNeed).map((r) => r.id)).toEqual(rows.map((r) => r.id))
    expect(rows.find((r) => r.id === 'old')).toBeUndefined()

    const said = (id: string) => {
      const r = rows.find((x) => x.id === id)!
      return [r.from, r.band, r.neededBy, r.why, r.tone ?? '', r.owner?.name ?? '']
    }
    // A day set on a job's task wins, and late says how late; it's Cian's, as the job says.
    expect(said('step.tamar.crew')).toEqual(['step', 'late', day(-1), `Starts ${'Tue 3 Nov'} · 1 day late`, 'bad', 'Cian Daly'])
    expect(rows.find((r) => r.id === 'step.tamar.crew')).toMatchObject({ title: 'Book the crew for Tamar Show', href: '#jobs/tamar/task/crew', step: { projectId: 'tamar', step: 'crew' } })
    // A written task with a day; one about a job with none is wanted the day before the job; one with neither is for whenever.
    expect(said('ring')).toEqual(['hand', 'today', today, 'Wanted today', 'warn', 'Ana Byrne'])
    expect(said('haze')).toEqual(['hand', 'tomorrow', day(1), 'Starts Thu 22 Oct', 'warn', ''])
    expect(said('tidy')).toEqual(['hand', 'whenever', null, '', '', ''])
    // Late first, then today, then tomorrow; whenever is last.
    const order = rows.map((r) => r.id)
    expect(order.indexOf('step.tamar.crew')).toBeLessThan(order.indexOf('ring'))
    expect(order.indexOf('ring')).toBeLessThan(order.indexOf('haze'))
    expect(order.at(-1)).toBe('tidy')

    expect(todoWhose(rows, 'mine', 'ana').map((r) => r.id)).toEqual(['ring'])
    expect(todoWhose(rows, 'nobody', 'ana').every((r) => r.ownerId === null)).toBe(true)
    expect(todoWhose(rows, 'everyone', 'ana')).toHaveLength(rows.length)
    expect(todoDueCount(rows, 'ana')).toBe(1)
    expect(todoDueCount(rows, 'cian')).toBe(1)
    expect(todoDueCount(rows, undefined)).toBe(0)
  })

  it("asks for a call time where someone is booked today or tomorrow with none, a row a job, until it's set (ADR 0344)", async () => {
    const { server, phone } = await company()
    const call = (id: string, over: object) => ({ id, projectId: 'tay', phaseId: null, project: 'Tay Launch', phase: '', venue: '', role: 'Audio tech', start: day(0), end: day(2), callTime: null, needed: 1, dayRateCents: null, details: '', replyBy: null, status: 'open' as const, ...over })
    const offer = (id: string, callId: string, status: 'confirmed' | 'accepted', days: string[]) => ({ id, callId, personId: 'cian', status, days, dayRateCents: null, counterRateCents: null, note: '', respondedAt: null, respondedVia: null, override: false, seenAt: null })
    server.give('crewCall', call('audio', {}))
    server.give('crewCall', call('lx', { role: 'LX op' }))
    server.give('crewCall', call('later', { role: 'Rigger' }))
    server.give('crewCall', call('asked', { role: 'Stagehand' }))
    server.give('offer', offer('o1', 'audio', 'confirmed', [day(1)]))
    server.give('offer', offer('o2', 'lx', 'confirmed', [day(1), day(2)]))
    // Not till the day after tomorrow, and not booked yet: neither asks.
    server.give('offer', offer('o3', 'later', 'confirmed', [day(2)]))
    server.give('offer', offer('o4', 'asked', 'accepted', [day(1)]))
    await phone.sync()
    const row = () => todoRows(phone.view(), today, all, NOW.getTime()).find((r) => r.id === 'calltime.tay')
    expect(row()).toMatchObject({ title: 'Set the call time for Tay Launch', line: 'Audio tech, LX op', why: 'Crew booked tomorrow with no call time', href: '#jobs/tay/crew', band: 'today' })
    // One day's own time is enough for the day it's for.
    await phone.mutate('call.update', { id: 'audio', callTimes: { [day(1)]: '09:00' } })
    expect(row()).toMatchObject({ line: 'LX op' })
    await phone.mutate('call.update', { id: 'lx', callTime: '08:00' })
    expect(row()).toBeUndefined()
  })

  it('shows a tick, a name and a mark at once with no signal, and lets a ticked task go after its moment', async () => {
    const { phone } = await company()
    const me = phone.view().crew.people.find((p) => p.id === 'ana')
    const rows = () => todoRows(phone.view(), today, { me, ...all }, NOW.getTime())
    await phone.mutate('task.give', { id: 'tidy', ownerId: 'ana', by: 'ana' })
    await phone.mutate('task.first', { id: 'tidy', first: true, by: 'ana' })
    // Marked to do first with no day: wanted today, ahead of what was already today's.
    expect(rows().find((r) => r.id === 'tidy')).toMatchObject({ ownerId: 'ana', first: true, band: 'today', pending: true })
    expect(todoWhose(rows(), 'mine', 'ana').map((r) => r.id)).toEqual(['tidy', 'ring'])

    await phone.mutate('task.done', { id: 'ring', done: true, by: 'ana' })
    expect(rows().find((r) => r.id === 'ring')).toMatchObject({ done: true, tone: undefined })
    // Not counted as due while it waits to go, and gone once its moment is up.
    expect(todoDueCount(rows(), 'ana')).toBe(1)
    expect(todoRows(phone.view(), today, { me, ...all }, NOW.getTime() + TODO_DONE_SHOWN_MS + 1).find((r) => r.id === 'ring')).toBeUndefined()

    await phone.mutate('task.save', { id: 'new', title: '  Label the new drums ', note: '', jobId: null, ownerId: null, dueOn: day(3), by: 'ana' })
    expect(rows().find((r) => r.id === 'new')).toMatchObject({ title: 'Label the new drums', band: 'week', why: 'Wanted Fri 23 Oct', pending: true })
    await phone.mutate('task.remove', { id: 'new' })
    expect(rows().find((r) => r.id === 'new')).toBeUndefined()
    // A mark on a job's own task is kept beside it; who has it stays the job's to say.
    await phone.mutate('task.first', { id: 'step.tamar.crew', first: true, by: 'ana' })
    expect(rows().find((r) => r.id === 'step.tamar.crew')).toMatchObject({ first: true, ownerId: 'cian' })
  })

  it('offers a row only to someone who can do it', async () => {
    const { phone } = await company()
    const view = phone.view()
    const crew = todoRows(view, today, { can: (a) => a === 'steps' }, NOW.getTime())
    expect(new Set(crew.map((r) => r.from))).toEqual(new Set(['hand', 'step']))
  })

  it('is sent in full to the office, heads and directors, in part to staff crew, and not at all to a freelancer', () => {
    const open = { ownerId: null, madeBy: 'ana' }
    const cians = { ownerId: 'cian', madeBy: 'ana' }
    const seen = (role: Parameters<typeof readingFor>[0], personId: string) => [open, cians].map((t) => readsTaskOf(readingFor(role, { personId }), t))
    expect(seen('director', 'x')).toEqual([true, true])
    expect(seen('office', 'x')).toEqual([true, true])
    expect(seen('head', 'x')).toEqual([true, true])
    expect(seen('crew', 'cian')).toEqual([true, true])
    expect(seen('crew', 'ana')).toEqual([true, true])
    expect(seen('crew', 'dara')).toEqual([true, false])
    expect(seen('freelancer', 'cian')).toEqual([false, false])
  })

  it("lists what Claude raised as its own, a question taking an answer that ticks it at once (ADR 0287)", async () => {
    const { server, phone } = await company()
    server.give('task', task('ask', 'What time is load-in?', { raised: 'question', threadId: 't1', opens: 'quote', jobId: 'tay', dueOn: today, madeBy: null, answer: '' }))
    server.give('task', task('chase', 'Chase the Tamar quote', { raised: 'follow-up', opens: 'quote', jobId: 'tamar', note: 'Sent nine days ago and not answered.', dueOn: today, madeBy: null, answer: '' }))
    await phone.sync()
    const rows = () => todoRows(phone.view(), today, all, NOW.getTime())
    expect(rows().find((r) => r.id === 'ask')).toMatchObject({ from: 'hand', about: 'claude', raised: 'question', line: 'Tay Launch · Claude asks, from their email', href: '#jobs/tay/quote', band: 'today', why: 'Wanted today' })
    expect(rows().find((r) => r.id === 'chase')).toMatchObject({ about: 'claude', raised: 'follow-up', line: 'Tamar Show · Sent nine days ago and not answered.', href: '#jobs/tamar/quote' })
    expect(rows().find((r) => r.id === 'ring')).toMatchObject({ about: 'written', raised: undefined })
    expect(phone.view().tasks.ofThread('t1').map((t) => t.id)).toEqual(['ask'])

    await phone.mutate('task.answer', { id: 'ask', answer: ' From 8am, by the back lane ', by: 'ana' })
    expect(phone.view().tasks.byId('ask')).toMatchObject({ answer: 'From 8am, by the back lane', doneBy: 'ana', pending: true })
    expect(rows().find((r) => r.id === 'ask')).toMatchObject({ done: true })
    // Still with the thread once its moment on the list is over, for the job's page.
    expect(phone.view().tasks.ofThread('t1')).toHaveLength(1)

    // The office and directors are sent Claude's; a head or staff crew only one given to them; a freelancer none.
    const of = (ownerId: string | null) => ({ ownerId, madeBy: null, raised: 'question' })
    expect(readsTaskOf(readingFor('office', {}), of(null))).toBe(true)
    expect(readsTaskOf(readingFor('director', {}), of('cian'))).toBe(true)
    expect(readsTaskOf(readingFor('head', { personId: 'cian' }), of(null))).toBe(false)
    expect(readsTaskOf(readingFor('head', { personId: 'cian' }), of('cian'))).toBe(true)
    expect(readsTaskOf(readingFor('crew', { personId: 'ana' }), of(null))).toBe(false)
    expect(readsTaskOf(readingFor('crew', { personId: 'ana' }), of('ana'))).toBe(true)
  })

  it("reckons how long each row takes from its kind's usual time, the office's own, or what someone said of it (ADR 0288)", async () => {
    const { server, phone } = await company()
    const rows = () => todoRows(phone.view(), today, all, NOW.getTime())
    const of = (id: string) => rows().find((r) => r.id === id)
    expect(of('ring')).toMatchObject({ minutes: 15, minutesSet: false, timeKind: 'written' })
    expect(of('step.tamar.crew')).toMatchObject({ minutes: 30, timeKind: 'step.crew' })
    // A kind that grows with the work is a time for each one, and never less than its least.
    expect(kindMinutes({}, 'step.prep', 0)).toBe(15)
    expect(kindMinutes({}, 'step.prep', 20)).toBe(60)
    expect(kindMinutes({ 'step.prep': 5 }, 'step.prep', 20)).toBe(100)
    expect(kindMinutes({}, 'test', 1)).toBe(10)
    expect(kindMinutes({}, 'timesheets', 3)).toBe(15)
    expect(kindMinutes({}, 'step.prep', 9999)).toBe(960)
    expect([5, 60, 150, 480].map(minutesWords)).toEqual(['5 min', '1 h', '2 h 30 min', '8 h'])

    // The office's usual time, with no signal, then one task's own; back to the usual.
    await phone.mutate('todo.times', { times: { written: 20 } })
    expect(of('ring')).toMatchObject({ minutes: 20, minutesSet: false })
    await phone.mutate('task.time', { id: 'ring', minutes: 45, by: 'ana' })
    expect(of('ring')).toMatchObject({ minutes: 45, minutesSet: true, usualMinutes: 20, pending: true })
    await phone.mutate('task.time', { id: 'step.tamar.crew', minutes: 90, by: 'ana' })
    expect(of('step.tamar.crew')).toMatchObject({ minutes: 90, minutesSet: true, ownerId: 'cian' })
    await phone.mutate('task.time', { id: 'ring', minutes: null, by: 'ana' })
    expect(of('ring')).toMatchObject({ minutes: 20, minutesSet: false })
    await phone.mutate('task.save', { id: 'haze', title: 'Order haze fluid', note: '', jobId: 'tay', ownerId: null, dueOn: null, minutes: 60, by: 'ana' })
    expect(of('haze')).toMatchObject({ minutes: 60, minutesSet: true })
    void server
  })
  it("lays the week out as people by days, each day against the hours its person has, with the rest still to plan (ADR 0289)", async () => {
    const { server, phone } = await company()
    server.give('task', task('lapsed', 'Sweep the yard', { ownerId: 'cian', planOn: day(-1) }))
    await phone.sync()
    const rows = () => todoRows(phone.view(), today, all, NOW.getTime())
    const of = (id: string) => rows().find((r) => r.id === id)
    const week = weekOf(mondayOf(today))
    const laid = () => taskPlan(phone.view(), rows(), week, today)
    const cell = (who: string, on: string) => laid().lanes.find((l) => l.person.id === who)!.cells.find((c) => c.day === on)!
    expect(laid().lanes.map((l) => l.person.id)).toEqual(['ana', 'cian'])
    expect(laid().tray.map((r) => r.id)).toContain('tidy')
    // A plan gone by with the task not done: back to be planned, saying when it was.
    expect(of('lapsed')).toMatchObject({ planOn: null, planLapsed: day(-1) })
    expect(laid().tray.map((r) => r.id)).toContain('lapsed')

    // Put on Ana's Wednesday with no signal: hers, on the day, and brought forward on the list to its day.
    expect(of('tidy')).toMatchObject({ band: 'whenever', planOn: null })
    await phone.mutate('task.plan', { id: 'tidy', planOn: day(1), ownerId: 'ana', said: 'Tidy the cable wall', by: 'ana' })
    expect(of('tidy')).toMatchObject({ band: 'tomorrow', planOn: day(1), ownerId: 'ana', neededBy: null, pending: true })
    expect(laid().tray.map((r) => r.id)).not.toContain('tidy')
    expect(cell('ana', day(1))).toMatchObject({ minutes: 15, room: 480, over: 0, off: null })
    expect(cellWords(cell('ana', day(1)), minutesWords)).toBe('15 min of 8 h')
    expect(cellWords(cell('ana', day(2)), minutesWords)).toBe('8 h free')
    expect(cell('ana', day(4))).toMatchObject({ off: 'Weekend', room: 0 })
    // The plan never puts a row past the day it's needed.
    await phone.mutate('task.plan', { id: 'ring', planOn: day(2), by: 'ana' })
    expect(of('ring')).toMatchObject({ band: 'today', planOn: day(2) })

    // A job's own task takes its day and stays with whoever has it on the job.
    await phone.mutate('task.plan', { id: 'step.tamar.crew', planOn: day(1), said: 'Book the crew for Tamar Show', by: 'ana' })
    expect(cell('cian', day(1)).rows.map((r) => r.id)).toEqual(['step.tamar.crew'])

    // The office's working day, and one person's own: a day says how far over it is.
    await phone.mutate('todo.hours', { minutes: 450, people: { ana: 10 } })
    expect(cell('ana', day(1))).toMatchObject({ room: 10, over: 5 })
    expect(cellWords(cell('ana', day(1)), minutesWords)).toBe('15 min of 10 min, 5 min over')
    expect(cell('cian', day(1)).room).toBe(450)
    // Off the plan: back to be planned, still hers.
    await phone.mutate('task.plan', { id: 'tidy', planOn: null, by: 'ana' })
    expect(of('tidy')).toMatchObject({ planOn: null, ownerId: 'ana', band: 'whenever' })
    expect(laid().tray.map((r) => r.id)).toContain('tidy')
  })
  it('gives a freelancer a row on the days they are booked in the warehouse, and shows what they said is done (ADR 0290)', async () => {
    const { server, phone } = await company()
    server.give('person', { ...person('fred', 'Fred Lancer'), kind: 'freelancer' })
    server.give('person', { ...person('gina', 'Gina Hand'), kind: 'freelancer' })
    const call = (id: string, phase: string, on: string) =>
      server.give('crewCall', { id, projectId: 'tay', phaseId: null, project: 'Tay Launch', phase, venue: '', role: 'Hand', start: on, end: on, callTime: null, needed: 1, dayRateCents: null, details: '', replyBy: null, status: 'open' })
    const booked = (id: string, callId: string, personId: string, on: string) =>
      server.give('offer', { id, callId, personId, status: 'confirmed', days: [on], dayRateCents: null, counterRateCents: null, note: '', respondedAt: null, respondedVia: null, override: false, seenAt: null })
    call('wh', 'Warehouse day', day(1))
    call('gig', 'Show', day(2))
    booked('fred-wh', 'wh', 'fred', day(1))
    booked('gina-gig', 'gig', 'gina', day(2))
    booked('cian-wh', 'wh', 'cian', day(1))
    booked('cian-gig', 'gig', 'cian', day(2))
    // A round of tests Fred has, planned for his day, that he said is done from his link.
    server.give('task', { ...task('fault.f9', 'Fix the hazer', { ownerId: 'fred', planOn: day(1), doneAt: '2026-10-20T08:00:00Z', doneBy: 'fred' }), kind: 'auto' })
    await phone.sync()
    const rows = todoRows(phone.view(), today, all, NOW.getTime())
    const laid = taskPlan(phone.view(), rows, weekOf(mondayOf(today)), today)
    // Staff first, then the freelancer in for the week; one booked only on the show has no row.
    expect(laid.lanes.map((l) => l.person.id)).toEqual(['ana', 'cian', 'fred'])
    const cell = (who: string, on: string) => laid.lanes.find((l) => l.person.id === who)!.cells.find((c) => c.day === on)!
    expect(cell('fred', day(1))).toMatchObject({ off: null, room: 480 })
    expect(cell('fred', day(2))).toMatchObject({ off: 'Not booked', room: 0 })
    // Staff on a job's warehouse day are in the warehouse; on its show they're the job's.
    expect(cell('cian', day(1))).toMatchObject({ off: null, room: 480 })
    expect(cell('cian', day(2))).toMatchObject({ off: 'On Tay Launch', room: 0 })
  })

  it('moves a repeating task on to its next day when ticked, off the plan, and puts the tick back (ADR 0291)', async () => {
    const { server, phone } = await company()
    server.give('task', task('bins', 'Put the bins out', { ownerId: 'ana', dueOn: day(-1), planOn: today, repeat: 'week' }))
    await phone.sync()
    const me = phone.view().crew.people.find((p) => p.id === 'ana')
    const row = () => todoRows(phone.view(), today, { me, ...all }, NOW.getTime()).find((r) => r.id === 'bins')!
    expect(row()).toMatchObject({ band: 'late', planOn: today, done: false })
    await phone.mutate('task.done', { id: 'bins', done: true, on: today, by: 'ana' })
    // Not done for good: wanted a week after the day it was wanted, and to be planned again.
    expect(row()).toMatchObject({ done: false, neededBy: day(6), planOn: null, band: 'later', pending: true })
    expect(phone.view().tasks.byId('bins')).toMatchObject({ doneAt: null, lastDoneOn: today, lastDueOn: day(-1) })
    await phone.mutate('task.done', { id: 'bins', done: false, on: today, by: 'ana' })
    expect(phone.view().tasks.byId('bins')).toMatchObject({ dueOn: day(-1), lastDoneOn: null, lastDueOn: null })
    expect(row()).toMatchObject({ band: 'late' })
    // Written as repeating from the form; an older app's save, with no word on it, leaves it as it is.
    await phone.mutate('task.save', { id: 'tidy', title: 'Tidy the cable wall', note: '', jobId: null, ownerId: null, dueOn: null, repeat: 'month', by: 'ana' })
    await phone.mutate('task.save', { id: 'tidy', title: 'Tidy the cable wall', note: '', jobId: null, ownerId: null, dueOn: null, by: 'ana' })
    expect(phone.view().tasks.byId('tidy')).toMatchObject({ repeat: 'month' })
    await phone.mutate('task.done', { id: 'tidy', done: true, on: today, by: 'ana' })
    expect(phone.view().tasks.byId('tidy')).toMatchObject({ dueOn: '2026-11-20', lastDoneOn: today, lastDueOn: null })
  })

  it("pulls a round of tests forward when the kit goes out on a job before it's due (ADR 0291)", async () => {
    const { server, phone } = await company()
    const model: Model = { ...PLAIN_PRODUCT, aliases: [], id: 'motor', name: 'CM Lodestar 1 t', department: 'rigging', category: '', tracking: 'serialised', isCase: false, valueCents: null, notes: '', patMonths: 12, liftingMonths: null, mistake: false }
    const asset = (id: string): Asset => ({ id, modelId: 'motor', number: `SH-${id.padStart(6, '0')}`, formerNumbers: [], serial: '', oldNumber: '', patDue: null, placeId: null, caseId: null, status: 'active', retiredReason: null, retiredNote: null, notes: '' }) as Asset
    server.give('model', model)
    for (const id of ['1', '2']) {
      server.give('asset', asset(id))
      // Tested a year ago less twenty days: due in twenty days.
      server.give('inspection', { id: `t${id}`, assetId: id, kind: 'pat', passed: true, at: '2025-11-09T12:00:00.000Z', by: 'Test Co', note: '' })
    }
    await phone.sync()
    const me = phone.view().crew.people.find((p) => p.id === 'ana')
    const round = () => todoRows(phone.view(), today, { me, ...all }, NOW.getTime()).find((r) => r.id.startsWith('test.pat.motor'))!
    expect(round()).toMatchObject({ title: 'PAT 2 × CM Lodestar 1 t', neededBy: '2026-11-09' })
    // Booked on a job out for a month from day 14: the test falls due while it's away, so it wants doing the day before the kit is held for it (kit is held from the day before a job).
    job(server, 'tour', 'Winter Tour', 'confirmed', [14, 40])
    server.give('kitLine', { id: 'tour-motor', projectId: 'tour', phaseId: null, modelId: 'motor', qty: 2, subhireQty: 0, supplier: '', notes: '' })
    await phone.sync()
    expect(round()).toMatchObject({ neededBy: day(12) })
    expect(round().why).toContain("Goes out on Winter Tour before it's due")
  })

  it("leaves a dismissed task off the list, the counts and the plan, and lists it to be brought back (ADR 0292)", async () => {
    const { phone } = await company()
    const me = phone.view().crew.people.find((p) => p.id === 'ana')
    const rows = (dismissed = false) => todoRows(phone.view(), today, { me, ...all, dismissed }, NOW.getTime())
    expect(rows(true)).toEqual([])
    const before = rows().length
    expect(todoDueCount(rows(), 'ana')).toBe(1)

    // A written one, and a job's own task: gone at once with no signal, and the only rows when the dismissed are asked for.
    await phone.mutate('task.dismiss', { id: 'ring', dismissed: true, said: 'Ring the venue', by: 'ana' })
    await phone.mutate('task.dismiss', { id: 'step.tamar.crew', dismissed: true, said: 'Crew Tamar Show', by: 'ana' })
    expect(rows().map((r) => r.id)).not.toContain('ring')
    expect(rows().map((r) => r.id)).not.toContain('step.tamar.crew')
    expect(rows().length).toBe(before - 2)
    expect(todoDueCount(rows(), 'ana')).toBe(0)
    expect(rows(true).map((r) => r.id).sort()).toEqual(['ring', 'step.tamar.crew'])
    expect(phone.view().tasks.byId('ring')).toMatchObject({ kind: 'hand', title: 'Ring the venue', ownerId: 'ana', dismissedBy: 'ana', pending: true })
    expect(phone.view().tasks.byId('step.tamar.crew')).toMatchObject({ kind: 'auto', title: 'Crew Tamar Show', dismissedBy: 'ana' })

    // Brought back, it is as it was: whose it is and its day.
    await phone.mutate('task.dismiss', { id: 'ring', dismissed: false, by: 'ana' })
    expect(rows().find((r) => r.id === 'ring')).toMatchObject({ ownerId: 'ana', band: 'today' })
    expect(rows(true).map((r) => r.id)).toEqual(['step.tamar.crew'])

    // A worked-out task dismissed is sent to staff crew whoever has it; a written one only as before; a freelancer neither.
    const gone = { kind: 'auto', ownerId: 'cian', madeBy: 'ana', dismissedAt: '2026-10-20T09:00:00Z' }
    expect(readsTaskOf(readingFor('crew', { personId: 'dara' }), gone)).toBe(true)
    expect(readsTaskOf(readingFor('crew', { personId: 'dara' }), { ...gone, kind: 'hand' })).toBe(false)
    expect(readsTaskOf(readingFor('crew', { personId: 'dara' }), { ...gone, dismissedAt: null })).toBe(false)
    expect(readsTaskOf(readingFor('freelancer', { personId: 'dara' }), gone)).toBe(false)
  })

  it('asks whoever ran a show how it went, from its last day, until they say (flows review, 14 December 2026)', async () => {
    const { server, phone } = await company()
    job(server, 'mill', 'Mill Gig', 'confirmed', [-1, -1])
    server.give('jobStep', { id: stepId('mill', 'show'), projectId: 'mill', step: 'show', ownerId: 'ana', dueOn: null, doneAt: null, doneBy: null })
    await phone.sync()
    const people = phone.view().crew.people
    const rows = (who = 'ana') => todoRows(phone.view(), today, { me: people.find((p) => p.id === who), ...all }, NOW.getTime()).filter((r) => r.id.startsWith('debrief.'))
    expect(rows()).toMatchObject([{ id: 'debrief.mill.ana', title: 'Say how Mill Gig went', ownerId: 'ana', about: 'jobs', href: '#jobs/mill', neededBy: day(1) }])
    // Not someone who wasn't there, and not once said.
    expect(rows('cian')).toEqual([])
    server.give('debrief', { id: 'd1', jobId: 'mill', by: 'ana', wrong: '', unused: '', venue: '', savedAt: '2026-10-20T08:00:00Z' })
    await phone.sync()
    expect(rows()).toEqual([])
  })

  it('puts a quote the client asked to change on To do as Amend, until a new version goes (flows review, 14 December 2026)', async () => {
    const { server, phone } = await company()
    job(server, 'gala', 'Autumn Gala', 'quoted', [20, 21])
    const quote = (id: string, version: number, extra: object = {}) =>
      server.give('quote', {
        id,
        projectId: 'gala',
        version,
        status: 'sent',
        lines: [],
        discountPct: 0,
        notes: '',
        madeAt: '2026-10-18T10:00:00Z',
        savedAt: '2026-10-18T10:00:00Z',
        sentOn: day(-2),
        answeredOn: null,
        invoicedOn: null,
        invoiceRef: '',
        paidOn: null,
        ...extra,
      })
    quote('v1', 1, { changesAsked: { name: 'Aoife Byrne', at: '2026-10-19T10:00:00Z', note: 'Two more wedges' } })
    await phone.sync()
    const me = phone.view().crew.people.find((p) => p.id === 'ana')
    const rows = (can: (a: string) => boolean = () => true) => todoRows(phone.view(), today, { me, can }, NOW.getTime()).filter((r) => r.id.startsWith('amend.'))
    expect(rows()).toMatchObject([{ id: 'amend.gala', title: 'Amend the quote for Autumn Gala', line: 'Aoife Byrne asked for changes: “Two more wedges”', href: '#jobs/gala/quote' }])
    expect(rows((a) => a !== 'money')).toEqual([])
    // Asked again, both are on the line, oldest first (audit of 1 January 2027, finding 31; ADR 0375).
    quote('v1', 1, {
      changesAsked: { name: 'Cathal Byrne', at: '2026-10-19T11:00:00Z', note: 'And a 7am get-in', earlier: [{ name: 'Aoife Byrne', at: '2026-10-19T10:00:00Z', note: 'Two more wedges' }] },
    })
    await phone.sync()
    expect(rows()).toMatchObject([{ id: 'amend.gala', line: 'Cathal Byrne asked for changes 2 times: “Two more wedges”, then “And a 7am get-in”' }])
    quote('v2', 2)
    await phone.sync()
    expect(rows()).toEqual([])
  })

  it('raises tasks from what was asked to buy, kit hired in and vans booked on jobs (ADR 0293)', async () => {
    const { server, phone } = await company()
    const me = phone.view().crew.people.find((p) => p.id === 'ana')
    const rows = (can: (a: string) => boolean = () => true, who = me) => todoRows(phone.view(), today, { me: who, can }, NOW.getTime())
    const ids = (starts: string, can?: (a: string) => boolean, who = me) => rows(can, who).filter((r) => r.id.startsWith(starts)).map((r) => r.id)

    // Asked for: to decide; agreed: to order; ordered: nobody's task.
    await phone.mutate('purchase.ask', { id: 'nl4', title: 'NL4 connectors', details: '20 of them', link: '', department: null, by: 'cian' })
    expect(rows().find((r) => r.id === 'buy.nl4.asked')).toMatchObject({ title: 'Decide on buying NL4 connectors', about: 'buying', line: 'Cian Daly asked', band: 'whenever', href: '#stock/buy' })
    await phone.mutate('purchase.status', { id: 'nl4', status: 'agreed', notes: '' })
    expect(ids('buy.')).toEqual(['buy.nl4.agreed'])
    expect(rows().find((r) => r.id === 'buy.nl4.agreed')).toMatchObject({ title: 'Order NL4 connectors', why: 'Agreed, not ordered yet' })
    // Only whoever can say where a purchase is at is offered it.
    expect(ids('buy.', (a) => a === 'steps')).toEqual([])
    await phone.mutate('purchase.status', { id: 'nl4', status: 'ordered', notes: '' })
    expect(ids('buy.')).toEqual([])

    // Kit hired in for a job out the day after tomorrow, with nothing ordered: to order, wanted before the kit is due.
    const model: Model = { ...PLAIN_PRODUCT, aliases: [], id: 'wash', name: 'Wash light', department: 'lighting', category: '', tracking: 'bulk', isCase: false, valueCents: null, notes: '', patMonths: null, liftingMonths: null, mistake: false }
    server.give('model', model)
    server.give('kitLine', { id: 'tay-wash', projectId: 'tay', phaseId: null, modelId: 'wash', qty: 6, subhireQty: 6, supplier: 'PSI Lights', notes: '' })
    await phone.sync()
    const hire = rows().find((r) => r.id.startsWith('hire.'))
    expect(hire).toMatchObject({ id: 'hire.tay.psi-lights.order', title: 'Order the hire from PSI Lights for Tay Launch', about: 'buying', line: '1 product', neededBy: day(-1), stops: false, href: '#jobs/tay/kit' })
    expect(ids('hire.', (a) => a === 'steps')).toEqual([])

    // A van on that job with no driver: a driver to find, wanted the day before it goes.
    await phone.mutate('vehicle.save', { id: 'luton', name: 'The Luton', registration: '', kind: 'van', seats: 3, payloadKg: null, notes: '', checks: {} })
    await phone.mutate('vehicleBooking.add', { id: 'run', vehicleId: 'luton', projectId: 'tay', phaseId: null, start: day(2), end: day(2), driverId: null, notes: '', override: false })
    expect(ids('van.')).toEqual(['van.run.driver'])
    expect(rows().find((r) => r.id === 'van.run.driver')).toMatchObject({ title: 'Find a driver for The Luton on Tay Launch', about: 'vans', neededBy: day(1), ownerId: null })
    // With a driver, the run is theirs, on the day it goes; someone else on staff crew isn't shown it, they are.
    await phone.mutate('vehicleBooking.update', { id: 'run', driverId: 'cian' })
    expect(ids('van.')).toEqual(['van.run.drive'])
    expect(rows().find((r) => r.id === 'van.run.drive')).toMatchObject({ title: 'Drive The Luton for Tay Launch', ownerId: 'cian', neededBy: day(2) })
    const cian = phone.view().crew.people.find((p) => p.id === 'cian')
    expect(ids('van.', (a) => a === 'steps')).toEqual([])
    expect(ids('van.', (a) => a === 'steps', cian)).toEqual(['van.run.drive'])
    // Given to someone else, it's theirs; dismissed, it's gone.
    await phone.mutate('task.give', { id: 'van.run.drive', ownerId: 'ana', said: 'Drive The Luton for Tay Launch', by: 'ana' })
    expect(rows().find((r) => r.id === 'van.run.drive')).toMatchObject({ ownerId: 'ana' })
    await phone.mutate('task.dismiss', { id: 'van.run.drive', dismissed: true, by: 'ana' })
    expect(ids('van.')).toEqual([])
  })

  it('raises a fault on a vehicle until it is fixed, and the documents sent from it until they are filed (ADR 0353)', async () => {
    const { server, phone } = await company()
    server.give('vehicle', { id: 'luton', name: 'The Luton', registration: '', kind: 'van', seats: 3, payloadKg: null, notes: '', checks: {}, outOfService: null, archived: false })
    await phone.sync()
    const rows = (can: (a: string) => boolean = () => true) => todoRows(phone.view(), today, { me: phone.view().crew.people.find((p) => p.id === 'ana'), can }, NOW.getTime()).filter((r) => r.id.startsWith('van-'))
    await phone.mutate('vehicleFault.report', { id: 'brakes', vehicleId: 'luton', note: 'Brakes grinding', safe: false, reporter: 'Cian' })
    expect(rows()).toMatchObject([{ id: 'van-fault.brakes', title: 'Sort out a fault on The Luton', line: 'Brakes grinding', neededBy: today, stops: true, href: '#stock/vehicles/luton' }])
    await phone.mutate('vehicleFault.close', { id: 'brakes', closed: true, repair: 'New pads' })
    expect(rows()).toEqual([])
    const sent = { vehicleId: 'luton', kind: 'receipt' as const, title: 'Receipt', link: null, shown: false, file: { type: 'pdf' as const, bytes: 9, at: NOW.toISOString() }, sender: 'Cian', checkedAt: null, addedAt: NOW.toISOString() }
    server.give('vehicleDocument', { id: 'r1', ...sent })
    server.give('vehicleDocument', { id: 'r2', ...sent })
    await phone.sync()
    expect(rows()).toMatchObject([{ id: 'van-papers.luton', title: 'Check 2 documents sent from The Luton' }])
    expect(rows((a) => a === 'steps')).toEqual([])
    await phone.mutate('vehicleDocument.save', { id: 'r1', vehicleId: 'luton', kind: 'receipt', title: 'Tyres', link: null, shown: false })
    await phone.mutate('vehicleDocument.remove', { id: 'r2' })
    expect(rows()).toEqual([])
  })

  it('chases missing kit: found or written off within a week of the report, late after, with what it is worth (ADR 0299)', async () => {
    const { server, phone } = await company()
    const model: Model = { ...PLAIN_PRODUCT, aliases: [], id: 'xlr', name: 'XLR 10 m', department: 'audio', category: '', tracking: 'bulk', isCase: false, valueCents: 2000, notes: '', patMonths: null, liftingMonths: null, mistake: false }
    server.give('model', model)
    const fault = (id: string, at: string) => ({ id, kind: 'missing' as const, assetId: null, modelId: 'xlr', qty: 3, projectId: 'tay', usable: false, note: 'Not in the van', repair: '', at, outcome: null, closedAt: null })
    server.give('fault', fault('new', `${day(-2)}T10:00:00Z`))
    server.give('fault', fault('old', `${day(-10)}T10:00:00Z`))
    await phone.sync()
    const rows = todoRows(phone.view(), today, all, NOW.getTime()).filter((r) => r.id.startsWith('fault.'))
    expect(rows.map((r) => [r.id, r.title, r.neededBy, r.band])).toEqual(
      expect.arrayContaining([
        ['fault.new', 'Find 3 × XLR 10 m', day(5), todoBand(day(5), today)],
        ['fault.old', 'Find 3 × XLR 10 m', day(-3), 'late'],
      ]),
    )
    expect(rows.find((r) => r.id === 'fault.old')!.why).toMatch(/^Missing since .+, about €60 to replace\. Find it, or write it off · 3 days late$/)
  })
})

describe('a worked-out task when its job or its person becomes part of another (ADR 0305)', () => {
  it('has its job or person found in its id, whichever kind it is, so whose it was and what was said of it go too', () => {
    // What makes the ids is read as it's written, so a new kind of task whose id says a job or a person is caught here.
    const source = readFileSync(new URL('../src/sync/todo.ts', import.meta.url), 'utf8')
    const made = [...source.matchAll(new RegExp(`\`((?:${AUTO_TASKS.join('|')})\\.[^\`]*)\``, 'g'))].map((m) => m[1]!)
    const about = { job: /\bjob\??\.id\b|\bjobId\b|\bprojectId\b/, person: /\b(?:person|me)\??\.id\b|\bpersonId\b/ }
    const found: string[] = []
    for (const id of made) {
      const parts = id.split(/\.(?![^{]*\})/)
      for (const what of ['job', 'person'] as const) {
        const at = parts.findIndex((p) => about[what].test(p))
        if (at < 0) continue
        const say = (who: string) => parts.map((p, i) => (i === at ? who : p.startsWith('$') ? 'other' : p)).join('.')
        expect(taskIdFor(say('dup'), what, 'dup', 'gala'), `${id}: say in TASK_ABOUT (shared/src/tasks.ts) which part of it is the ${what}`).toBe(say('gala'))
        found.push(`${parts[0]} ${what}`)
      }
    }
    expect(found.sort()).toEqual(['amend job', 'answered job', 'calltime job', 'cert person', 'debrief job', 'debrief person', 'hire job', 'lapsed job', 'moved job', 'short job', 'step job'])
  })

  it('is of a kind the server takes a name, a day and a mark for', () => {
    const source = readFileSync(new URL('../src/sync/todo.ts', import.meta.url), 'utf8')
    const kinds = [...source.matchAll(/\bid: [`']([a-z]+)/g)].map((m) => m[1]!)
    expect(kinds.length).toBeGreaterThan(AUTO_TASKS.length / 2)
    expect(
      kinds.filter((k) => !(AUTO_TASKS as readonly string[]).includes(k)),
      'say it in AUTO_TASKS (shared/src/tasks.ts), or it can’t be given to anyone, planned or dismissed',
    ).toEqual([])
  })
})
