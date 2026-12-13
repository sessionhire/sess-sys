import { TASK_FIRST_NOT_YOURS, TASK_NOT_YOURS, TASK_ON_ITS_JOB, TASK_WORKED_OUT } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { describe, expect, it } from 'vitest'
import { day } from './company.ts'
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
  return { app, colly, sean, aoife }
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
})
