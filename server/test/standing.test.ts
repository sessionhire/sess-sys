import { answersHeading, BILLED_FROM, jobFilters, jobSorts, listed, quotesToFollow, standing, STOPPED, waitingHeading, type StandingKey } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { call, checks, company, day, m, ok, person, phone, today } from './company.ts'

/**
 * How things stand (ADR 0033; Move 3 of the sweep of 6 November 2026): every
 * count Home shows is the number of rows in a list worked out in one place
 * (shared/src/sync/standing.ts), and the screen it opens heads that list
 * with the same number. Here a company with something in every list, put in
 * as the office would, so no count is checked against nothing: each list
 * holds what it says and leaves out what it doesn't, and where the screen it
 * opens reads its own rule, as the Jobs list's filters and the Quotes page
 * do, the two agree. Each count on Home is tapped in e2e/home.spec.ts.
 */

/** A day this many days from today, at ten in the morning, as a device records it. */
const at = (n: number) => `${day(n)}T10:00:00Z`

async function everythingWaiting() {
  const { app } = await company()
  await ok(
    app,
    // Running late on today's call, said for them by the office, and not yet noted.
    m('late.say', { id: 'late-dara', offerId: 'dara-now', day: today, by: '30', arriveAt: null, note: 'Traffic on the M50' }),
    // A yes to confirm on a call still short after it, and a call after the fortnight still needing crew.
    person('niamh', 'Niamh Kelly', 'freelancer'),
    call('lights', 'gala', 'show', 5, 5, { role: 'LX tech', needed: 2 }),
    m('offer.send', { id: 'niamh-lights', callId: 'lights', personId: 'niamh', override: false }),
    m('offer.respond', { id: 'niamh-lights', answer: 'accept', days: null, note: '' }),
    call('launch', 'enq', 'launch', 20, 20, { project: 'Spring Launch', role: 'Stagehand', needed: 1 }),
    // A certificate running out in twelve days.
    person('roisin', 'Róisín Farrell', 'freelancer', { certificates: { 'safe-pass': { held: true, expires: day(12), note: '' } } }),
    // Kit on the job that's over, never scanned out; kit on a job in nine days; more speakers on the gala's show than there are,
    // and on the enquiry, which would only be short if it went ahead.
    m('kit.add', { id: 'past-xlr', projectId: 'past', phaseId: null, modelId: 'xlr', qty: 5, subhireQty: 0, supplier: '', notes: '' }),
    m('project.create', { id: 'later', name: 'Winter Ball', clientId: null, venueId: null, status: 'confirmed', notes: '' }),
    m('phase.add', { id: 'ball', projectId: 'later', name: 'Show', start: day(9), end: day(9), venueId: null, notes: '' }),
    m('kit.add', { id: 'later-xlr', projectId: 'later', phaseId: null, modelId: 'xlr', qty: 4, subhireQty: 0, supplier: '', notes: '' }),
    m('kit.add', { id: 'more', projectId: 'gala', phaseId: 'show', modelId: 'y10p', qty: 3, subhireQty: 0, supplier: '', notes: '' }),
    m('kit.add', { id: 'enq-y10p', projectId: 'enq', phaseId: null, modelId: 'y10p', qty: 4, subhireQty: 0, supplier: '', notes: '' }),
    // Three cables damaged in one report, and not fit to go out, beside the speaker that is.
    m('fault.report', { id: 'f3', kind: 'damaged', assetId: null, modelId: 'xlr', qty: 3, projectId: null, usable: false, note: 'Pins bent', at: at(0) }),
    // One speaker failed its PAT; the other's is due in about ten days.
    m('inspection.record', { id: 'pat-a2', assetId: 'a2', kind: 'pat', passed: false, at: at(0), by: 'Cian Murphy', note: '' }),
    m('inspection.record', { id: 'pat-a1', assetId: 'a1', kind: 'pat', passed: true, at: at(-355), by: 'Cian Murphy', note: '' }),
    // A van whose test runs out in ten days.
    m('vehicle.save', { id: 'van2', name: 'Small Van', registration: '242-D-102', kind: 'van', seats: 3, payloadKg: 800, notes: '', checks: { ...checks, test: { needed: true, expires: day(10) } } }),
    // The gala's crew task was due yesterday.
    m('jobStep.set', { projectId: 'gala', step: 'crew', dueOn: day(-1) }),
    // An enquiry and a quote whose dates have passed with no answer.
    m('project.create', { id: 'old', name: 'Summer Party', clientId: null, venueId: null, status: 'enquiry', notes: '' }),
    m('phase.add', { id: 'party', projectId: 'old', name: 'Show', start: day(-5), end: day(-5), venueId: null, notes: '' }),
    m('project.create', { id: 'gone', name: 'Quay Awards', clientId: 'bw', venueId: null, status: 'quoted', notes: '' }),
    m('phase.add', { id: 'awards', projectId: 'gone', name: 'Show', start: day(-4), end: day(-4), venueId: null, notes: '' }),
    m('quote.save', { id: 'q2', projectId: 'gone', lines: [{ id: 'l2', kind: 'kit', what: 'XLR 10 m', ref: 'xlr', group: 'Audio', qty: 10, days: 1, unitCents: 500, vat: '23' }], discountPct: 0, notes: '' }),
    m('quote.sent', { id: 'q2', on: day(-12) }),
    // A quote sent nine days ago for a job in a fortnight, with no answer: worth a call. The gala's, sent yesterday, is only waiting.
    m('project.create', { id: 'docks', name: 'Docklands Awards', clientId: 'bw', venueId: null, status: 'quoted', notes: '' }),
    m('phase.add', { id: 'docks-show', projectId: 'docks', name: 'Show', start: day(15), end: day(15), venueId: null, notes: '' }),
    m('quote.save', { id: 'q3', projectId: 'docks', lines: [{ id: 'l3', kind: 'kit', what: 'XLR 10 m', ref: 'xlr', group: 'Audio', qty: 20, days: 1, unitCents: 500, vat: '23' }], discountPct: 0, notes: '' }),
    m('quote.sent', { id: 'q3', on: day(-9) }),
    // A job that went ahead three days ago on an accepted quote, not invoiced yet, and quoted since the app has followed that.
    m('project.create', { id: 'done', name: 'Harbour Dinner', clientId: 'bw', venueId: null, status: 'confirmed', notes: '' }),
    m('phase.add', { id: 'dinner', projectId: 'done', name: 'Show', start: day(-3), end: day(-3), venueId: null, notes: '' }),
    m('quote.save', { id: 'q4', projectId: 'done', lines: [{ id: 'l4', kind: 'kit', what: 'XLR 10 m', ref: 'xlr', group: 'Audio', qty: 4, days: 1, unitCents: 500, vat: '23' }], discountPct: 0, notes: '' }),
    m('quote.sent', { id: 'q4', on: day(-20) > BILLED_FROM ? day(-20) : BILLED_FROM }),
    m('quote.answer', { id: 'q4', answer: 'accepted', on: day(-18) }),
    // The spring launch's quote, not sent yet, wanted today (ADR 0127).
    m('quote.save', { id: 'q5', projectId: 'enq', lines: [], discountPct: 0, notes: '' }),
    m('jobStep.set', { projectId: 'enq', step: 'quote', dueOn: day(0) }),
    // A quote the client said yes to two days ago, for a job in a month that's still only quoted.
    m('project.create', { id: 'yes', name: 'Lakeside Wedding', clientId: 'bw', venueId: null, status: 'quoted', notes: '' }),
    m('phase.add', { id: 'wedding', projectId: 'yes', name: 'Show', start: day(30), end: day(30), venueId: null, notes: '' }),
    m('quote.save', { id: 'q6', projectId: 'yes', lines: [{ id: 'l6', kind: 'kit', what: 'XLR 10 m', ref: 'xlr', group: 'Audio', qty: 6, days: 1, unitCents: 500, vat: '23' }], discountPct: 0, notes: '' }),
    m('quote.sent', { id: 'q6', on: day(-6) }),
    m('quote.answer', { id: 'q6', answer: 'accepted', on: day(-2) }),
    // A quote sent two days ago for a day in six weeks, and the job made two days long since (ADR 0307).
    m('project.create', { id: 'fair', name: 'Spring Book Fair', clientId: 'bw', venueId: null, status: 'quoted', notes: '' }),
    m('phase.add', { id: 'fair-show', projectId: 'fair', name: 'Show', start: day(40), end: day(40), venueId: null, notes: '' }),
    m('quote.save', { id: 'q7', projectId: 'fair', lines: [{ id: 'l7', kind: 'kit', what: 'XLR 10 m', ref: 'xlr', group: 'Audio', qty: 6, days: 1, unitCents: 500, vat: '23' }], discountPct: 0, notes: '' }),
    m('quote.sent', { id: 'q7', on: day(-2) }),
    m('phase.update', { id: 'fair-show', end: day(41) }),
    // The Apply page turned on, and someone has applied.
    m('applications.use', { on: true })
  )
  const applied = await app.inject({
    method: 'POST',
    url: '/join',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams({ t: String(Date.now() - 60_000), firstName: 'Fionn', lastName: 'Walsh', email: 'fionn@example.com', phone: '087 123 4567', skills: 'LX', agree: 'yes' }).toString(),
  })
  expect(applied.statusCode, applied.body.slice(0, 400)).toBe(303)
  const { client } = await phone(app)
  return client.view()
}

/** Ids, to compare lists by what's in them. */
const ids = (rows: readonly { id: string }[]) => rows.map((r) => r.id)

describe('how things stand', () => {
  it('has something in every list a count opens, each holding what it says and leaving out what it does not', async () => {
    const view = await everythingWaiting()
    const lists = standing(view, today)
    // No count is checked against nothing.
    const empty = (Object.keys(lists) as StandingKey[]).filter((k) => lists[k].length === 0)
    expect(empty).toEqual([])

    // Crew: Dara running late, Niamh's yes, the calls short in the fortnight (not those filled, nor the launch in twenty days),
    // Dara's timesheet, Aoife's leave for Cian to decide, and Róisín's Safe Pass.
    expect(lists.late.map((l) => l.person?.name)).toEqual(['Dara Quinn'])
    expect(lists.answers).toHaveLength(1)
    expect(lists.answers.map((a) => ('offer' in a ? a.offer.id : undefined))).toEqual(['niamh-lights'])
    expect(ids(lists['crew-needed']).sort()).toEqual(['lights', 'sound'])
    expect(lists.timesheets.map((r) => r.offer.id)).toEqual(['dara-then'])
    expect(standing(view, today, { me: { id: 'cian' } }).leave.map((q) => q.person?.id)).toEqual(['aoife'])
    // Her own request is another approver's to decide (audit, 5 November 2026, finding 28).
    expect(standing(view, today, { me: { id: 'aoife' } }).leave).toEqual([])
    expect(lists.certificates.map((r) => r.person.name)).toEqual(['Róisín Farrell'])

    // Stock: the gala, going out today, to pick; the Winter Ball, in nine days, is in the fortnight's pick lists and not to pick yet.
    expect(lists['to-pick'].map((p) => p.job.id)).toEqual(['gala'])
    expect(view.moves.soon.map((p) => p.job.id)).toEqual(['gala', 'later'])
    expect(lists['still-out'].map((k) => [k.job.id, k.said])).toEqual([['past', "5 never scanned out: check they're back"]])
    // Short for the confirmed gala in the fortnight; the enquiry's line is short only if it goes ahead, under the rest on Stock.
    expect(lists['kit-short'].every((l) => l.projectId === 'gala')).toBe(true)
    expect(view.kit.short.filter((l) => !lists['kit-short'].includes(l)).map((l) => l.id)).toEqual(['enq-y10p'])
    // Every repair open, and of them the one that stops kit going out: a report of three cables is one repair, as its row is.
    expect(ids(lists.faults).sort()).toEqual(['f1', 'f3'])
    expect(lists['damaged-stopped'].map((f) => [f.id, f.qty])).toEqual([['f3', 3]])
    expect(lists['cant-go'].map((d) => [d.asset.id, d.state])).toEqual([['a2', 'failed']])
    expect(lists['tests-soon'].map((d) => [d.asset.id, d.state])).toEqual([['a1', 'soon']])
    expect(lists.vehicles.map((r) => [r.vehicle.id, r.kind])).toEqual([['van2', 'test']])
    expect(lists.counts.length).toBeGreaterThan(0)

    // Jobs: the gala's crew task late; the Winter Ball being planned with its next task down to nobody; the enquiry and the
    // quote whose dates passed, the most recent first.
    expect(lists['tasks-late'].map((s) => s.job.id)).toEqual(['gala'])
    expect(lists['tasks-nobody'].map((s) => s.job.id)).toEqual(['later'])
    expect(lists['no-answer'].map((s) => s.job.id)).toEqual(['gone', 'old'])

    // Money: the quote sent nine days ago with no answer, worth a call; not the gala's, sent yesterday, nor the Quay Awards',
    // whose dates have passed.
    expect(lists.quotes.map((q) => [q.job.id, q.days])).toEqual([['docks', 9]])
    // And the spring launch's draft, wanted today, as Quotes leads with it.
    expect(lists['quotes-due'].map((q) => [q.job.id, q.wanted])).toEqual([['enq', today]])
    // What came in from outside (user flows of 24 November 2026, gap 4): the yes whose job is still only quoted, as Quotes ›
    // To follow up lists it, and the application nobody has read; neither is a department's.
    expect(lists['quotes-answered'].map((q) => [q.job.id, q.days])).toEqual([['yes', 2]])
    expect(lists['quotes-answered'].map((q) => q.quote.id)).toEqual(quotesToFollow(view.money, today).outOfStep.map((q) => q.quote.id))
    // And the quote whose job has moved since it went, as To follow up lists it.
    expect(lists['quotes-moved'].map((q) => [q.job.id, q.days])).toEqual([['fair', 2]])
    expect(lists['quotes-moved'].map((q) => q.quote.id)).toEqual(quotesToFollow(view.money, today).moved.map((q) => q.quote.id))
    expect(lists.applications.map((a) => a.name)).toEqual(['Fionn Walsh'])
    const audioOnly = standing(view, today, { department: 'Audio' })
    expect([audioOnly['quotes-answered'].length, audioOnly['quotes-moved'].length, audioOnly.applications.length]).toEqual([0, 0, 0])
  })

  it('is the list the screen it opens shows, where that screen reads a rule of its own', async () => {
    const view = await everythingWaiting()
    const lists = standing(view, today)
    // The Jobs list, coming up, on the filters the count opens it with (audit, 5 November 2026, finding 20).
    const coming = view.jobs.jobs.filter((j) => !STOPPED.includes(j.status) && !(j.span && j.span.end < today))
    const filters = jobFilters(() => false, false, (j) => view.steps.of(j.id))
    const jobsList = (chosen: Record<string, string>) => listed(coming, filters, jobSorts(false), { sort: 'date', filters: chosen }).map((j) => j.id)
    expect(lists['tasks-late'].map((s) => s.job.id).sort()).toEqual(jobsList({ tasks: 'late' }).sort())
    expect(lists['tasks-nobody'].map((s) => s.job.id).sort()).toEqual(jobsList({ tasks: 'nobody-soon' }).sort())
    // Quotes' "Dates passed with no answer" is the quotes sent among them, the Board's fold all of them.
    const passed = quotesToFollow(view.money, today).passed.map((q) => q.job.id)
    expect(passed).toEqual(['gone'])
    for (const id of passed) expect(lists['no-answer'].map((s) => s.job.id)).toContain(id)
    // Quotes' Waiting for an answer: the quotes worth a call are its longest waiting, the first rows, and its heading says how
    // many after how many are waiting (Move 10 of the sweep of 6 November 2026).
    const follow = quotesToFollow(view.money, today)
    expect(lists.quotes.map((q) => q.quote.id)).toEqual(follow.chase.map((q) => q.quote.id))
    expect(follow.waiting.slice(0, lists.quotes.length).map((q) => q.quote.id)).toEqual(lists.quotes.map((q) => q.quote.id))
    expect(follow.waiting.map((q) => q.quote.id)).toEqual(['q3', 'q1'])
    expect(waitingHeading(follow.waiting.length, follow.chase.length)).toBe('Waiting for an answer (2) · 1\u00a0worth a call')
    // Answers to check heads the answers and says who's running late after them, each a count Home shows.
    expect(answersHeading(lists.answers.length, lists.late.length)).toBe('Answers to check (1) · 1 running late')
  })

  it("narrows a department's lists to its people and its kit, and leaves out the jobs' own", async () => {
    const view = await everythingWaiting()
    const audio = standing(view, today, { department: 'Audio' })
    const lx = standing(view, today, { department: 'LX' })
    // The cables and speakers are Audio's kit, so its repairs, tests and kit short are Audio's and none of LX's.
    expect(ids(audio.faults).sort()).toEqual(['f1', 'f3'])
    expect([lx.faults.length, lx['cant-go'].length, lx['tests-soon'].length, lx['kit-short'].length]).toEqual([0, 0, 0, 0])
    // Kit still out, tasks, dates passed and quotes worth a call are the job's, not a department's.
    for (const d of [audio, lx]) expect([d['still-out'].length, d['tasks-late'].length, d['tasks-nobody'].length, d['no-answer'].length, d.quotes.length]).toEqual([0, 0, 0, 0, 0])
    // Leave waits on whoever approves it, not on a department (ADR 0024): Aoife's request is Cian's to decide, whichever
    // department he's looking at (Move 3 of the sweep of 6 November 2026).
    for (const department of ['Audio', 'LX']) expect(standing(view, today, { me: { id: 'cian' }, department }).leave.map((q) => q.person?.id)).toEqual(['aoife'])
    // A department's count is never more than the company's.
    const all = standing(view, today)
    for (const d of [audio, lx]) for (const key of Object.keys(all) as StandingKey[]) expect(d[key].length).toBeLessThanOrEqual(all[key].length)
  })
})
