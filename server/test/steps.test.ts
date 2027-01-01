import { newId, type NoticesPage, type RankRecord, type StepRecord } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { company, day, m, ok, phone } from './company.ts'
import { IPHONE, server, staff, WINDOWS } from './people.ts'

/**
 * A job's steps (ADR 0073): from the quote to the kit put away, each given
 * to a member of staff, on their list on Home and in their Notifications;
 * ticked by the app where the job's own records tell it, by hand elsewhere.
 */

const PERSON = { phone: null, skills: [], dayRateCents: null, notes: '' }

async function office() {
  const { app, db } = await server()
  const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
  const aoife = await staff(app, db, 'Aoife Byrne', IPHONE, 'phone-a1b2c3')
  await colly.send('person.upsert', { id: 'colly', name: 'Colly Hewson', kind: 'staff', email: 'colly@sessionhire.com', ...PERSON })
  await colly.send('person.upsert', { id: 'aoife', name: 'Aoife Byrne', kind: 'staff', email: 'aoife@sessionhire.com', ...PERSON })
  await colly.send('person.upsert', { id: 'dara', name: 'Dara Kelly', kind: 'freelancer', email: null, ...PERSON })
  await colly.send('project.create', { id: 'j1', name: 'Electric Picnic', clientId: null, venueId: null, status: 'confirmed', notes: '' })
  await colly.send('phase.add', { id: 'build', projectId: 'j1', name: 'Build', start: '2026-10-02', end: '2026-10-04', venueId: null, notes: '' })
  return { app, colly, aoife }
}

describe("a job's steps", () => {
  it('are given to staff, ticked by them, and tell them in the app, in the words the history uses', async () => {
    const { app, colly, aoife } = await office()
    expect(await colly.send('jobStep.set', { projectId: 'j1', step: 'deprep', ownerId: 'aoife' })).toMatchObject({ status: 'applied' })
    expect(await colly.record<StepRecord>('jobStep', 'j1.deprep')).toEqual({ id: 'j1.deprep', projectId: 'j1', step: 'deprep', ownerId: 'aoife', dueOn: null, doneAt: null, doneBy: null })

    // Steps are for staff, who have a list; a freelancer is refused by name.
    expect(await colly.send('jobStep.set', { projectId: 'j1', step: 'crew', ownerId: 'dara' })).toMatchObject({
      status: 'rejected',
      reason: { message: 'Dara Kelly is a freelancer. Tasks are for staff, who see them on Home.' },
    })

    // Aoife ticks hers: the server knows it was her from her sign-in, whatever the device says.
    expect(await aoife.send('jobStep.set', { projectId: 'j1', step: 'deprep', done: true, by: 'colly' })).toMatchObject({ status: 'applied' })
    const ticked = await aoife.record<StepRecord>('jobStep', 'j1.deprep')
    expect(ticked).toMatchObject({ ownerId: 'aoife', doneBy: 'aoife' })
    expect(ticked.doneAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    // Aoife hears of the step given to her, as hers, while it's hers; never of her own tick.
    const hers: NoticesPage = (await app.inject({ url: '/api/notices', cookies: aoife.cookies })).json()
    const steps = hers.notices.filter((n) => n.about.entity === 'jobStep')
    expect(steps.map((n) => [n.who.name, n.what, n.why])).toContainEqual(['Colly Hewson', 'Gave “Checked and deprepped” on Electric Picnic to Aoife Byrne', 'you'])
    expect(steps.some((n) => n.who.name === 'Aoife Byrne')).toBe(false)
    // Ticked again is the same tick, and handing it on keeps it.
    await colly.send('jobStep.set', { projectId: 'j1', step: 'deprep', ownerId: 'colly', done: true })
    expect(await colly.record<StepRecord>('jobStep', 'j1.deprep')).toMatchObject({ ownerId: 'colly', doneAt: ticked.doneAt, doneBy: 'aoife' })
    await colly.send('jobStep.set', { projectId: 'j1', step: 'deprep', done: false })
    expect(await colly.record<StepRecord>('jobStep', 'j1.deprep')).toMatchObject({ ownerId: 'colly', doneAt: null, doneBy: null })
    // A day it's due by (ADR 0104), set and taken off again; nothing else changes with it.
    expect(await colly.send('jobStep.set', { projectId: 'j1', step: 'deprep', dueOn: '2026-10-06' })).toMatchObject({ status: 'applied' })
    expect(await colly.record<StepRecord>('jobStep', 'j1.deprep')).toMatchObject({ ownerId: 'colly', dueOn: '2026-10-06', doneAt: null })
    await colly.send('jobStep.set', { projectId: 'j1', step: 'deprep', dueOn: null })
    expect(await colly.record<StepRecord>('jobStep', 'j1.deprep')).toMatchObject({ dueOn: null })

    const said = (await colly.history()).entries.filter((e) => e.command === 'jobStep.set' && e.outcome === 'done').map((e) => e.what)
    expect(said).toEqual([
      'Took the due date off “Checked and deprepped” on Electric Picnic',
      'Set “Checked and deprepped” on Electric Picnic due by Tue 6 Oct',
      'Took the tick off “Checked and deprepped” on Electric Picnic',
      'Gave “Checked and deprepped” on Electric Picnic to Colly Hewson and ticked it',
      'Ticked “Checked and deprepped” on Electric Picnic',
      'Gave “Checked and deprepped” on Electric Picnic to Aoife Byrne',
    ])

  })

  it("keep the tick on the quote gone out and on the client's answer to those who can change jobs (ADR 0361)", async () => {
    const { colly, aoife } = await office()
    await colly.send('person.role', { id: 'colly', role: 'director' })
    await colly.send('person.upsert', { id: 'aoife', name: 'Aoife Byrne', kind: 'staff', email: 'aoife@sessionhire.com', ...PERSON, department: 'Audio' })
    expect(await colly.send('person.role', { id: 'aoife', role: 'head' })).toMatchObject({ status: 'applied' })
    await colly.send('project.create', { id: 'j2', name: 'Dodder Workshop', clientId: null, venueId: null, status: 'quoted', notes: '' })
    await colly.send('phase.add', { id: 'day', projectId: 'j2', name: 'Show', start: '2026-10-09', end: '2026-10-09', venueId: null, notes: '' })

    // A head is given either, and sets its day, as any task; the tick isn't theirs, on or off.
    expect(await aoife.send('jobStep.set', { projectId: 'j2', step: 'confirmed', ownerId: 'aoife', dueOn: '2026-10-01' })).toMatchObject({ status: 'applied' })
    for (const [step, label] of [
      ['confirmed', 'Confirmed'],
      ['quote', 'Quote sent'],
    ] as const)
      expect(await aoife.send('jobStep.set', { projectId: 'j2', step, done: true })).toMatchObject({
        status: 'rejected',
        reason: { code: 'forbidden', message: `Only the office and directors can tick ${label}, or take its tick off: it says where the job stands with its client. Your role is Head of department.` },
      })
    expect(await aoife.record<StepRecord>('jobStep', 'j2.confirmed')).toMatchObject({ ownerId: 'aoife', doneAt: null })
    expect(await aoife.send('jobStep.set', { projectId: 'j2', step: 'crew', done: true })).toMatchObject({ status: 'applied' })

    expect(await colly.send('jobStep.set', { projectId: 'j2', step: 'quote', done: true })).toMatchObject({ status: 'applied' })
    expect(await aoife.send('jobStep.set', { projectId: 'j2', step: 'quote', done: false })).toMatchObject({ status: 'rejected', reason: { code: 'forbidden' } })
    // Sent with the tick as it stands, by a device that sends everything it shows, it changes nothing and is taken.
    expect(await aoife.send('jobStep.set', { projectId: 'j2', step: 'quote', done: true, dueOn: '2026-10-02' })).toMatchObject({ status: 'applied' })
    expect(await colly.record<StepRecord>('jobStep', 'j2.quote')).toMatchObject({ dueOn: '2026-10-02', doneBy: 'colly' })
  })

  it("stop with the job: nothing new on a cancelled job or an errand, though a name or a tick can still come off", async () => {
    const { colly } = await office()
    await colly.send('jobStep.set', { projectId: 'j1', step: 'kit', ownerId: 'aoife' })
    await colly.send('project.update', { id: 'j1', status: 'cancelled' })
    expect(await colly.send('jobStep.set', { projectId: 'j1', step: 'crew', ownerId: 'aoife' })).toMatchObject({
      status: 'rejected',
      reason: { message: 'Electric Picnic is cancelled, so its tasks are stopped.' },
    })
    expect(await colly.send('jobStep.set', { projectId: 'j1', step: 'kit', ownerId: null })).toMatchObject({ status: 'applied' })
    await colly.send('project.create', { id: 'e1', name: 'Collect the hazers', clientId: null, venueId: null, status: 'confirmed', notes: '', kind: 'errand' })
    expect(await colly.send('jobStep.set', { projectId: 'e1', step: 'prep', done: true })).toMatchObject({ status: 'rejected', reason: { message: 'Errands and meetings have no stages.' } })
  })

  it('start with the Quoting stage given to whoever starts the quote, unless someone has it already (Colly, 18 November 2026)', async () => {
    const { colly, aoife } = await office()
    const owners = async (id: string) =>
      Promise.all(['quote', 'confirmed'].map(async (s) => (await colly.record<StepRecord>('jobStep', `${id}.${s}`).catch(() => undefined))?.ownerId ?? null))

    // A new enquiry, as the New quote page, a quick quote or a quote from a past job makes it: Aoife started it, so it's hers.
    await aoife.send('project.create', { id: 'q1', name: 'Longitude', clientId: null, venueId: null, status: 'enquiry', notes: '' })
    expect(await owners('q1')).toEqual(['aoife', 'aoife'])
    // Writing its first quote changes nothing: it's already hers, and Colly's first save doesn't take it off her.
    await colly.send('quote.save', { id: 'q1v1', projectId: 'q1', lines: [], discountPct: 0, notes: '' })
    expect(await owners('q1')).toEqual(['aoife', 'aoife'])

    // A job already in the app with nobody on it: the first quote written for it gives the stage to who wrote it.
    await colly.send('project.create', { id: 'q2', name: 'All Together Now', clientId: null, venueId: null, status: 'enquiry', notes: '' })
    await colly.send('jobStep.set', { projectId: 'q2', step: 'quote', ownerId: null })
    await colly.send('jobStep.set', { projectId: 'q2', step: 'confirmed', ownerId: null })
    expect(await owners('q2')).toEqual([null, null])
    await aoife.send('quote.save', { id: 'q2v1', projectId: 'q2', lines: [], discountPct: 0, notes: '' })
    expect(await owners('q2')).toEqual(['aoife', 'aoife'])

    // A stage someone was given stays theirs; a later version gives nothing.
    await colly.send('project.create', { id: 'q3', name: 'Body and Soul', clientId: null, venueId: null, status: 'quoted', notes: '' })
    await colly.send('jobStep.set', { projectId: 'q3', step: 'quote', ownerId: 'aoife' })
    await colly.send('jobStep.set', { projectId: 'q3', step: 'confirmed', ownerId: null })
    await colly.send('quote.save', { id: 'q3v1', projectId: 'q3', lines: [], discountPct: 0, notes: '' })
    expect(await owners('q3')).toEqual(['aoife', null])

    // A confirmed job is past Quoting, and errands and meetings have no stages: nobody is given anything.
    await colly.send('project.create', { id: 'q4', name: 'Sold already', clientId: null, venueId: null, status: 'confirmed', notes: '' })
    await colly.send('project.create', { id: 'q5', name: 'Collect the hazers', clientId: null, venueId: null, status: 'enquiry', notes: '', kind: 'errand' })
    expect(await owners('q4')).toEqual([null, null])
    expect(await owners('q5')).toEqual([null, null])
  })

  it('are ticked by the app from the job itself, and each person has their own list, offline too', async () => {
    const { app } = await company()
    const { client, signal } = await phone(app)
    let gala = client.view().steps.of('gala')!
    // The gala is confirmed, so its quote went and the client said yes; crew is under way. It's on today with nothing short,
    // so its kit and vans were settled (ADR 0109). Nothing is scanned out yet, so it's still going out: picking is next,
    // and crew is left open from before (ADR 0140 part 6).
    expect(gala.steps.map((s) => [s.key, s.state, s.auto ?? s.hint ?? s.skipped])).toEqual([
      ['quote', 'done', expect.stringMatching(/^Sent /)],
      ['confirmed', 'done', 'The job is confirmed'],
      ['crew', 'later', expect.stringMatching(/^\d+ of \d+ booked/)],
      ['kit', 'done', 'Settled: the job is under way'],
      ['prep', 'now', '0 of 10 out'],
      ['show', 'later', expect.stringMatching(/^On until /)],
      ['back', 'later', 'Nothing out yet'],
      ['deprep', 'later', undefined],
    ])
    expect(gala.current?.key).toBe('prep')
    expect(gala.stage?.key).toBe('going')
    expect(gala.behind.map((s) => s.key)).toEqual(['crew'])

    // Given out and ticked with no signal: shown at once, as the server then has it.
    signal.on = false
    await client.mutate('jobStep.set', { projectId: 'gala', step: 'prep', ownerId: 'cian' })
    await client.mutate('jobStep.set', { projectId: 'gala', step: 'deprep', ownerId: 'cian' })
    await client.mutate('jobStep.set', { projectId: 'gala', step: 'kit', done: true, by: 'aoife' })
    gala = client.view().steps.of('gala')!
    expect(gala.steps.find((s) => s.key === 'kit')).toMatchObject({ done: true, pending: true, ticked: { by: { id: 'aoife' } } })
    expect(client.view().steps.mine('cian').map((s) => [s.step.key, s.next])).toEqual([
      ['prep', true],
      ['deprep', false],
    ])
    signal.on = true
    await client.sync()
    await client.sync()
    expect(client.view().problems).toEqual([])
    expect(client.view().steps.of('gala')!.steps.find((s) => s.key === 'kit')).toMatchObject({ done: true, pending: false, ticked: { by: { id: 'aoife' } } })

    // Everything scanned out: picked. Everything back: back in, ticked by the app.
    const at = new Date().toISOString()
    await ok(
      app,
      m('move.record', { id: newId(), projectId: 'gala', direction: 'out', assetId: 'a1', modelId: 'y10p', qty: 1, at }),
      m('move.record', { id: newId(), projectId: 'gala', direction: 'out', assetId: 'a2', modelId: 'y10p', qty: 1, at }),
      m('move.record', { id: newId(), projectId: 'gala', direction: 'out', assetId: null, modelId: 'xlr', qty: 8, at })
    )
    await client.sync()
    gala = client.view().steps.of('gala')!
    expect(gala.steps.find((s) => s.key === 'prep')).toMatchObject({ done: true, auto: 'Everything went out' })
    expect(gala.steps.find((s) => s.key === 'back')).toMatchObject({ done: false, hint: '10 still out' })
    const later = new Date(Date.now() + 1000).toISOString()
    await ok(
      app,
      m('move.record', { id: newId(), projectId: 'gala', direction: 'in', assetId: 'a1', modelId: 'y10p', qty: 1, at: later }),
      m('move.record', { id: newId(), projectId: 'gala', direction: 'in', assetId: 'a2', modelId: 'y10p', qty: 1, at: later }),
      m('move.record', { id: newId(), projectId: 'gala', direction: 'in', assetId: null, modelId: 'xlr', qty: 8, at: later })
    )
    await client.sync()
    gala = client.view().steps.of('gala')!
    // Picked stays done once it's back: it went out.
    // All back isn't the check back done (ADR 0298): it waits for someone to finish it.
    expect(gala.steps.filter((s) => s.done).map((s) => s.key)).toEqual(['quote', 'confirmed', 'kit', 'prep'])
    expect(gala.steps.find((s) => s.key === 'back')).toMatchObject({ done: false, hint: 'All back: finish the check back', facts: { toFinish: true } })
  })

  it("tell the truth after the dates (ADR 0109): kit never scanned is still to check however long ago, a job with none is through a fortnight on, and a sale gone by asks what happened", async () => {
    const { app } = await company()
    const job = (id: string, status: 'confirmed' | 'enquiry', from: number, to: number) => [
      m('project.create', { id, name: id, clientId: null, venueId: null, status, notes: '' }),
      m('phase.add', { id: `${id}-show`, projectId: id, name: 'Show', start: day(from), end: day(to), venueId: null, notes: '' }),
    ]
    await ok(
      app,
      ...job('unscanned', 'confirmed', -5, -4),
      m('kit.add', { id: 'unscanned-xlr', projectId: 'unscanned', phaseId: null, modelId: 'xlr', qty: 4, subhireQty: 0, supplier: '', notes: '' }),
      ...job('bare', 'confirmed', -30, -29),
      ...job('old', 'confirmed', -30, -29),
      m('kit.add', { id: 'old-xlr', projectId: 'old', phaseId: null, modelId: 'xlr', qty: 4, subhireQty: 0, supplier: '', notes: '' }),
      ...job('stale', 'enquiry', -10, -10)
    )
    const { client } = await phone(app)
    const view = client.view().steps
    const states = (id: string) => view.of(id)!.steps.map((s) => [s.key, s.state, s.auto ?? s.hint ?? s.skipped])

    // Kit on the pick list and none scanned: not "nothing went out", but a check that it's back. The kit was settled once it was on.
    const unscanned = view.of('unscanned')!
    expect(unscanned.stage?.key).toBe('back')
    expect(states('unscanned').slice(3)).toEqual([
      ['kit', 'done', 'Settled: the job is over'],
      ['prep', 'later', '0 of 4 out'],
      ['show', 'done', expect.stringMatching(/^Finished /)],
      ['back', 'now', "4 never scanned out: check they're back"],
      ['deprep', 'later', undefined],
    ])
    expect(unscanned.stages.find((s) => s.key === 'going')).toMatchObject({ state: 'done', done: 0, of: 1 })

    // Over a fortnight ago with no kit to check back and no fault open: through, its open tasks taken as done by the app.
    const bare = view.of('bare')!
    expect(bare.finished).toBe(true)
    expect(bare.behind).toEqual([])
    // Its de-prep was never a task: nothing went out (audit of 22 December 2026, finding 17).
    expect(bare.steps.find((s) => s.key === 'deprep')?.skipped).toBe('No kit went out to de-prep')
    expect(bare.steps.find((s) => s.key === 'show')?.auto ?? bare.steps.find((s) => s.key === 'back')?.auto ?? '').toMatch(/^(Finished |Taken as done: it ended .+ with nothing still out$)/)
    // With kit nobody checked back, however long ago, it waits for a person to finish the check back (ADR 0298).
    const old = view.of('old')!
    expect(old.finished).toBe(false)
    expect(old.steps.find((s) => s.key === 'back')).toMatchObject({ done: false, hint: "4 never scanned out: check they're back" })

    // Still an enquiry after its day: the one thing left is to say what happened.
    const stale = view.of('stale')!
    expect(stale.lapsed).toBe(true)
    expect(stale.current).toMatchObject({ key: 'confirmed', hint: 'Its dates have passed with no answer' })
    expect(view.of('enq')!.lapsed).toBe(false)
  })

  it('come along when two jobs or two people are made one, a job keeping one of each step', async () => {
    const { app } = await company()
    await ok(
      app,
      m('project.create', { id: 'dup', name: 'Autumn Gala LX', clientId: null, venueId: null, status: 'confirmed', notes: '' }),
      m('jobStep.set', { projectId: 'gala', step: 'crew', ownerId: 'aoife' }),
      m('jobStep.set', { projectId: 'dup', step: 'crew', ownerId: 'cian', done: true }),
      m('jobStep.set', { projectId: 'dup', step: 'deprep', ownerId: 'cian' }),
      m('project.merge', { id: 'gala', from: ['dup'], name: 'Autumn Gala' }),
      m('person.upsert', { id: 'cian2', name: 'Cian M', kind: 'staff', email: 'cian.m@example.com', phone: null, skills: [], dayRateCents: null, notes: '' }),
      m('jobStep.set', { projectId: 'gala', step: 'back', ownerId: 'cian2' }),
      m('person.merge', { id: 'cian', from: ['cian2'] })
    )
    const { client } = await phone(app)
    const gala = client.view().steps.of('gala')!
    // The gala's own crew step stays Aoife's; the deprep only the other job had is the gala's now; Cian M is Cian.
    expect(gala.steps.filter((s) => s.ownerId).map((s) => [s.key, s.ownerId, !!s.ticked])).toEqual([
      ['crew', 'aoife', false],
      ['back', 'cian', false],
      ['deprep', 'cian', false],
    ])
    expect(client.view().steps.of('dup')).toBeUndefined()
  })

  it("put a column of the Board in order, top first, and give it back to the jobs' days (ADR 0143)", async () => {
    const { colly } = await office()
    await colly.send('project.create', { id: 'j2', name: 'Longitude', clientId: null, venueId: null, status: 'confirmed', notes: '' })
    expect(await colly.send('jobRank.set', { stage: 'planning', ids: ['j2', 'gone', 'j1'] })).toMatchObject({ status: 'applied' })
    // A job no longer in the app is passed over; the rest keep their places as sent.
    expect(await colly.record<RankRecord>('jobRank', 'j2')).toEqual({ id: 'j2', stage: 'planning', rank: 1 })
    expect(await colly.record<RankRecord>('jobRank', 'j1')).toEqual({ id: 'j1', stage: 'planning', rank: 3 })
    expect(await colly.send('jobRank.set', { stage: 'planning', ids: ['gone'] })).toMatchObject({ status: 'rejected', reason: { message: 'Those jobs are no longer in the app.' } })
    expect(await colly.send('jobRank.set', { stage: 'planning', ids: ['j1'], clear: true })).toMatchObject({ status: 'applied' })
    expect(await colly.record<RankRecord>('jobRank', 'j1')).toBeNull()
    expect(await colly.record<RankRecord>('jobRank', 'j2')).toMatchObject({ rank: 1 })
  })
})
