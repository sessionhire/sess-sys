import { addDays, newId, taskFreelancerRefusal, type CommandInput, type CommandName, type Mutation, type Task } from '@sh/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { scratchDb } from './scratch-db.ts'

/**
 * Tasks for a freelancer on a warehouse day (ADR 0290): booked for one, they can be given tasks for it, see them on
 * their own link under "Your tasks", and press Done. A written task is ticked; one the app works out is marked as said
 * done, for staff to record. Nobody else's task, no day they aren't in for, and nothing sent to anyone.
 */

const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn()
})

const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })
const m = <N extends CommandName>(name: N, args: CommandInput<N>): Mutation => ({ id: newId(), name, args, createdAt: new Date().toISOString() }) as Mutation

async function warehouse() {
  const db = await scratchDb()
  const app = await buildApp({ db })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  const push = async (...mutations: Mutation[]) => (await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations } })).json().results as { status: string; reason?: { message: string } }[]
  const send = async (...mutations: Mutation[]) => {
    for (const r of await push(...mutations)) expect(r.status === 'applied' ? 'applied' : JSON.stringify(r)).toBe('applied')
  }
  const person = (id: string, name: string) => m('person.upsert', { id, name, kind: 'freelancer', email: `${id}@example.com`, phone: null, skills: [], dayRateCents: 30000, notes: '' })
  const call = (id: string, phaseId: string, phase: string, start: string, end: string) =>
    m('call.create', { id, projectId: 'harbour', phaseId, project: 'Harbour Lights', phase, venue: '', role: 'Warehouse hand', start, end, callTime: '09:00', needed: 2, dayRateCents: 30000, details: '', replyBy: null })
  const booked = (id: string, callId: string, personId: string) => [m('offer.send', { id, callId, personId, override: false }), m('offer.respond', { id, answer: 'accept', days: null, note: '' }), m('offer.confirm', { id })]
  await send(
    m('project.create', { id: 'harbour', name: 'Harbour Lights', clientId: null, venueId: null, status: 'confirmed', kind: 'gig', notes: '' }),
    m('phase.add', { id: 'prep', projectId: 'harbour', name: 'Warehouse day', start: today, end: addDays(today, 1), venueId: null, notes: '' }),
    m('phase.add', { id: 'show', projectId: 'harbour', name: 'Show', start: addDays(today, 3), end: addDays(today, 3), venueId: null, notes: '' }),
    person('fred', 'Fred Lancer'),
    person('dara', 'Dara Quinn'),
    call('wh', 'prep', 'Warehouse day', today, addDays(today, 1)),
    call('gig', 'show', 'Show', addDays(today, 3), addDays(today, 3)),
    ...booked('fred-wh', 'wh', 'fred'),
    ...booked('dara-gig', 'gig', 'dara'),
  )
  const token = async (id: string) => (await db.query<{ link_token: string }>('SELECT link_token FROM people WHERE id = $1', [id])).rows[0]!.link_token
  const page = async (url: string) => (await app.inject({ url })).body.replace(/&#39;/g, "'").replace(/&quot;/g, '"')
  const post = async (url: string) => {
    const res = await app.inject({ method: 'POST', url, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: '' })
    return { status: res.statusCode, to: res.headers.location as string | undefined }
  }
  const kept = async (id: string): Promise<Task | undefined> => {
    const res = await app.inject({ url: '/api/sync/pull?after=0' })
    return (res.json().changes as { entity: string; id: string; op: string; data: Task }[]).filter((c) => c.entity === 'task' && c.id === id).at(-1)?.data
  }
  return { push, send, token, page, post, kept }
}

const written = (id: string, title: string, over: Record<string, unknown> = {}) => m('task.save', { id, title, note: '', jobId: null, ownerId: null, dueOn: null, ...over })

describe("tasks on a freelancer's link", () => {
  it('go to a freelancer only on a day they are booked in the warehouse', async () => {
    const { push, send, kept } = await warehouse()
    await send(written('sweep', 'Sweep the loading bay'), written('coil', 'Coil the 20 m looms'))
    // Booked today and tomorrow in the warehouse: either day, and no other.
    await send(m('task.plan', { id: 'sweep', planOn: addDays(today, 1), ownerId: 'fred' }))
    expect(await kept('sweep')).toMatchObject({ ownerId: 'fred', planOn: addDays(today, 1) })
    expect((await push(m('task.plan', { id: 'sweep', planOn: addDays(today, 2) })))[0]).toMatchObject({ status: 'rejected', reason: { message: taskFreelancerRefusal('Fred Lancer', addDays(today, 2)) } })
    expect((await push(m('task.plan', { id: 'coil', planOn: addDays(today, 5), ownerId: 'fred' })))[0]).toMatchObject({ status: 'rejected' })
    // With no day, a warehouse day still to come is enough.
    await send(m('task.give', { id: 'coil', ownerId: 'fred' }))
    // Booked on the show, never in the warehouse: not Dara's to have.
    expect((await push(m('task.give', { id: 'coil', ownerId: 'dara' })))[0]).toMatchObject({ status: 'rejected', reason: { message: taskFreelancerRefusal('Dara Quinn', null) } })
    expect((await push(m('task.plan', { id: 'coil', planOn: addDays(today, 3), ownerId: 'dara' })))[0]).toMatchObject({ status: 'rejected' })
  })

  it('shows them what is theirs, ticks a written task and marks a worked-out one as said done', async () => {
    const { send, token, page, post, kept } = await warehouse()
    const fred = await token('fred')
    expect(await page(`/f/${fred}`)).not.toContain('Your tasks')
    await send(
      written('sweep', 'Sweep the loading bay', { note: 'Brush is by the roller door.', jobId: 'harbour', minutes: 30 }),
      written('other', 'Ring the venue'),
      m('task.plan', { id: 'sweep', planOn: today, ownerId: 'fred' }),
      m('task.plan', { id: 'test.pat.sm58.2026-12', planOn: today, ownerId: 'fred', said: 'PAT test 12 × SM58' }),
    )
    const html = await page(`/f/${fred}`)
    expect(html).toContain('Your tasks')
    expect(html).toContain('Sweep the loading bay')
    expect(html).toContain('Today · Harbour Lights · about 30 min')
    expect(html).toContain('Brush is by the roller door.')
    expect(html).toContain('PAT test 12 × SM58')
    expect(html).not.toContain('Ring the venue')

    // Done on a written task: ticked, by them, and off their page.
    expect(await post(`/f/${fred}/tasks/sweep`)).toMatchObject({ status: 303, to: expect.stringContaining('m=task-done') })
    expect(await kept('sweep')).toMatchObject({ doneBy: 'fred' })
    expect((await kept('sweep'))!.doneAt).toBeTruthy()
    expect(await page(`/f/${fred}?m=task-done`)).toContain('Done. Thanks, the office can see it.')
    expect(await page(`/f/${fred}`)).not.toContain('Sweep the loading bay')
    // Done on one the app works out: said done, and still there for staff to record.
    expect(await post(`/f/${fred}/tasks/${encodeURIComponent('test.pat.sm58.2026-12')}`)).toMatchObject({ status: 303, to: expect.stringContaining('m=task-told') })
    expect(await kept('test.pat.sm58.2026-12')).toMatchObject({ kind: 'auto', doneBy: 'fred', ownerId: 'fred' })
    expect(await page(`/f/${fred}`)).toContain('You said this is done.')
    // Nobody else's task, from their link or anyone's.
    expect(await post(`/f/${fred}/tasks/other`)).toMatchObject({ status: 303, to: expect.stringContaining('m=task-not-yours') })
    expect(await post(`/f/${await token('dara')}/tasks/${encodeURIComponent('test.pat.sm58.2026-12')}`)).toMatchObject({ to: expect.stringContaining('m=task-not-yours') })
    expect((await kept('other'))!.doneAt).toBeNull()
  })
})
