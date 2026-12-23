import { describe, expect, it } from 'vitest'
import { BILLED_FROM, billingOf, quotedOn, quoteStanding, type JobBilling } from '../src/billing.ts'
import type { CommandInput, CommandName } from '../src/commands.ts'
import type { PullResponse, PushRequest, PushResponse } from '../src/protocol.ts'
import type { Quote } from '../src/quotes.ts'
import { readingFor, readsMoney } from '../src/reading.ts'
import { ROLES, roleSeesMoney } from '../src/roles.ts'
import { MemoryStorage, SyncClient, type Transport } from '../src/sync/client.ts'
import { jobsToBill, quotesToFollow } from '../src/sync/money-view.ts'
import { standing } from '../src/sync/standing.ts'

/**
 * Whether a job that's over has been billed (ADR 0306): the rule on its own, from the first day the app follows it; then on a
 * device, the jobs it lists, what the office says of one with no signal, and what that does to who owes and what a job made.
 */

const today = '2027-02-10'
type Job = Parameters<typeof billingOf>[0]
type Q = Parameters<typeof billingOf>[1][number]
const job = (j: Partial<Job> = {}): Job => ({ status: 'confirmed', kind: 'gig', madeOn: '2027-01-12', span: { start: '2027-02-05', end: '2027-02-06' }, ...j })
const quote = (q: Partial<Q> = {}): Q => ({ status: 'accepted', sentOn: '2027-01-15', madeAt: '2027-01-14T10:00:00.000Z', invoicedOn: null, paidOn: null, ...q })
const at = (j: Partial<Job>, quotes: Q[] = [], said?: Omit<JobBilling, 'id'>) => billingOf(job(j), quotes, said, today)

describe('where a job’s billing stands', () => {
  it('asks about every job that went ahead and is over, whatever became of its quote, and says which', () => {
    expect(at({}, [quote()])).toEqual({ state: 'due', since: '2027-02-06', why: 'accepted' })
    expect(at({}, [quote({ status: 'sent' })])).toEqual({ state: 'due', since: '2027-02-06', why: 'sent' })
    expect(at({}, [quote({ status: 'draft', sentOn: null })])).toEqual({ state: 'due', since: '2027-02-06', why: 'draft' })
    expect(at({})).toEqual({ state: 'due', since: '2027-02-06', why: 'none' })
    expect(at({ kind: 'hire' })).toMatchObject({ state: 'due', why: 'none' })
    // A gig from before kinds.
    expect(at({ kind: undefined })).toMatchObject({ state: 'due', why: 'none' })
  })

  it('asks nothing until the day after its last, nor of one called off, not going ahead yet or with no days', () => {
    expect(at({ span: { start: '2027-02-09', end: today } }, [quote()])).toEqual({ state: 'to-come' })
    expect(at({ span: { start: '2027-02-09', end: today } })).toEqual({ state: 'none' })
    expect(at({ span: undefined }, [quote()])).toEqual({ state: 'to-come' })
    for (const status of ['cancelled', 'lost'] as const) expect(at({ status }, [quote()])).toEqual({ state: 'none' })
    // Over and still an enquiry: to mark lost, or, with a yes, to confirm. Money asks for each in its own list.
    expect(at({ status: 'enquiry' })).toEqual({ state: 'none' })
    expect(at({ status: 'quoted' }, [quote()])).toEqual({ state: 'to-come' })
    expect(at({}, [quote({ status: 'declined' })])).toEqual({ state: 'none' })
  })

  it('leaves out errands and meetings, unless one was quoted', () => {
    for (const kind of ['errand', 'meeting'] as const) {
      expect(at({ kind })).toEqual({ state: 'none' })
      expect(at({ kind }, [quote()])).toMatchObject({ state: 'due', why: 'accepted' })
    }
  })

  it('starts with the jobs quoted from 1 January 2027: those before are billed in the system the app takes over from', () => {
    expect(BILLED_FROM).toBe('2027-01-01')
    expect(at({}, [quote({ sentOn: '2026-12-31' })])).toEqual({ state: 'before' })
    expect(at({}, [quote({ sentOn: '2027-01-01' })])).toMatchObject({ state: 'due' })
    // Not accepted, there's nothing to say of it.
    expect(at({}, [quote({ sentOn: '2026-12-31', status: 'sent' })])).toEqual({ state: 'none' })
    // Quoted in December and again in January: the version that stands says when.
    expect(at({}, [quote({ sentOn: '2027-01-04' }), quote({ sentOn: '2026-12-20', status: 'sent' })])).toMatchObject({ state: 'due' })
    // A draft goes by the day it was started, in Ireland, and a job with no quote by the day it was put in the app.
    expect(at({}, [quote({ status: 'draft', sentOn: null, madeAt: '2026-12-31T23:30:00.000Z' })])).toEqual({ state: 'none' })
    expect(at({ madeOn: '2026-12-31' })).toEqual({ state: 'none' })
    expect(at({ madeOn: '2027-01-01' })).toMatchObject({ state: 'due', why: 'none' })
    // One from before the app kept the day, and one brought in from a calendar.
    expect(at({ madeOn: undefined })).toEqual({ state: 'none' })
    expect(at({ sourceCalendar: 'jobs@example.com' })).toEqual({ state: 'none' })
    expect(at({ sourceCalendar: 'jobs@example.com' }, [quote()])).toMatchObject({ state: 'due', why: 'accepted' })
  })

  it('takes an invoice over what was said, and what was said over the rest', () => {
    const said = { how: 'nothing', at: '2027-02-08T09:00:00.000Z', by: 'Orla' } as const
    expect(at({}, [quote()], said)).toEqual({ state: 'said', ...said })
    expect(at({}, [], said)).toEqual({ state: 'said', ...said })
    expect(at({}, [quote({ invoicedOn: '2027-02-09' })], said)).toEqual({ state: 'invoiced', on: '2027-02-09', paidOn: null })
    // An invoiced version stays the one that counts under a later draft.
    expect(at({}, [quote({ status: 'draft', sentOn: null }), quote({ invoicedOn: '2027-02-09', paidOn: '2027-03-01' })])).toEqual({ state: 'invoiced', on: '2027-02-09', paidOn: '2027-03-01' })
  })

  it('reads the version that stands: the last to go, or the draft where none has or the last was turned down', () => {
    const [draft, sent, no] = [quote({ status: 'draft', sentOn: null }), quote({ status: 'sent' }), quote({ status: 'declined' })]
    expect(quoteStanding([draft, sent])).toBe(sent)
    expect(quoteStanding([draft, no])).toBe(draft)
    expect(quoteStanding([no, sent])).toBe(no)
    expect(quoteStanding([draft])).toBe(draft)
    expect(quoteStanding([])).toBeUndefined()
    expect(quotedOn({ madeOn: '2027-01-02' }, undefined)).toBe('2027-01-02')
  })
})

/** A server that applies everything. */
class Server implements Transport {
  seq = 0
  changes: PullResponse['changes'] = []
  push = async (req: PushRequest): Promise<PushResponse> => ({ results: req.mutations.map((m) => ({ id: m.id, status: 'applied' as const, seq: ++this.seq })) })
  pull = async (after: number): Promise<PullResponse> => ({ changes: this.changes.filter((c) => c.seq > after), cursor: Math.max(after, this.seq), more: false })
  put(entity: PullResponse['changes'][number]['entity'], id: string, data: unknown) {
    this.changes.push({ seq: ++this.seq, entity, id, op: 'put', data })
  }
  job(id: string, name: string, end: string, more: object = {}) {
    this.put('project', id, { id, name, clientId: 'bw', venueId: null, status: 'confirmed', notes: '', madeOn: '2027-01-10', ...more })
    this.put('phase', `${id}.show`, { id: `${id}.show`, projectId: id, name: 'Show', start: end, end, venueId: null, notes: '' })
  }
  quote(id: string, projectId: string, more: Partial<Quote> = {}) {
    const line = { id: 'l', kind: 'other', what: 'PA', ref: null, group: '', qty: 1, days: 1, unitCents: 100000, vat: '23' }
    this.put('quote', id, {
      ...{ id, projectId, version: 1, status: 'accepted', lines: [line], discountPct: 0, notes: '', madeAt: '2027-01-11T09:00:00.000Z', savedAt: '2027-01-11T09:00:00.000Z' },
      ...{ sentOn: '2027-01-12', answeredOn: '2027-01-14', invoicedOn: null, invoiceRef: '', paidOn: null },
      ...more,
    })
  }
}

async function office() {
  const server = new Server()
  server.put('client', 'bw', { id: 'bw', name: 'Brightwater Events', contacts: [], notes: '' })
  server.job('gala', 'Winter Gala', '2027-02-06')
  server.quote('q1', 'gala')
  server.job('launch', 'Harbour Launch', '2027-01-20')
  server.job('awards', 'Quay Awards', '2027-02-06')
  server.quote('q2', 'awards', { status: 'sent', answeredOn: null })
  server.job('party', 'Dock Party', '2027-02-08')
  server.quote('q3', 'party', { status: 'draft', sentOn: null, answeredOn: null })
  // Not for the list: still to come, invoiced, quoted before the app took over, and a van run.
  server.job('spring', 'Spring Ball', '2027-03-01')
  server.quote('q4', 'spring')
  server.job('paid', 'City Lights', '2027-01-30')
  server.quote('q5', 'paid', { invoicedOn: '2027-02-01' })
  server.job('old', 'Pier Dinner', '2027-01-15')
  server.quote('q6', 'old', { sentOn: '2026-12-10' })
  server.job('van', 'Van to the NCT', '2027-01-25', { kind: 'errand' })
  const device = await new SyncClient({ storage: new MemoryStorage(), transport: server, clientId: 'phone' }).open()
  await device.sync()
  // As each thing was pressed, which is when it's said to have been.
  const press = <N extends CommandName>(name: N, args: CommandInput<N>) => device.mutate(name, args)
  return { device, press, server }
}

describe('jobs that ended and aren’t billed, on a device', () => {
  it('lists each once, the longest over first, with the quote it has and why it’s there', async () => {
    const { device } = await office()
    const view = device.view()
    expect(jobsToBill(view, today).map((x) => [x.job.name, x.why, x.quote?.id, x.days])).toEqual([
      ['Harbour Launch', 'none', undefined, 21],
      ['Quay Awards', 'sent', 'q2', 4],
      ['Winter Gala', 'accepted', 'q1', 4],
      ['Dock Party', 'draft', 'q3', 2],
    ])
    expect(standing(view, today)['not-billed'].map((x) => x.job.id)).toEqual(jobsToBill(view, today).map((x) => x.job.id))
    // The company's, not a department's.
    expect(standing(view, today, { department: 'Audio' })['not-billed']).toEqual([])
    // One job, one thing to do: it isn't a client to ring or a quote to send as well.
    const f = quotesToFollow(view.money, today)
    expect([f.waiting, f.chase, f.passed, f.overDrafts, f.drafts, f.outOfStep].flat()).toEqual([])
    expect(jobsToBill(view, '2027-01-20')).toEqual([])
  })

  it('takes one off as soon as it’s said, with no signal, and puts it back when that’s taken back', async () => {
    const { device, press } = await office()
    await press('billing.said', { projectId: 'launch', how: 'nothing' })
    await press('billing.said', { projectId: 'gala', how: 'elsewhere' })
    let m = device.view().money
    expect(jobsToBill(device.view(), today).map((x) => x.job.id)).toEqual(['awards', 'party'])
    const of = (id: string) => m.billing(device.view().jobs.jobs.find((j) => j.id === id)!, today)
    expect(of('launch')).toMatchObject({ state: 'said', how: 'nothing', by: null })
    expect([m.billingPending('launch'), m.billingPending('awards')]).toEqual([true, false])
    await press('billing.said', { projectId: 'launch', how: null })
    m = device.view().money
    expect(of('launch')).toMatchObject({ state: 'due', why: 'none' })
    // A quote of a job that's been answered isn't listed as one to send either.
    await press('billing.said', { projectId: 'party', how: 'nothing' })
    expect(quotesToFollow(device.view().money, today).overDrafts).toEqual([])
    expect(jobsToBill(device.view(), today).map((x) => x.job.id)).toEqual(['launch', 'awards'])
  })

  it('leaves what’s billed outside the app out of who owes, and counts nothing for a job there’s nothing to charge for', async () => {
    const { device, press } = await office()
    let m = device.view().money
    // Winter Gala and Spring Ball to invoice, City Lights invoiced; the Pier Dinner was quoted before the app took over.
    expect(m.owed).toMatchObject([{ client: 'Brightwater Events', cents: 3 * 123000, invoiced: 123000 }])
    expect(m.owed[0]!.quotes.map((x) => x.job.name)).toEqual(['City Lights', 'Winter Gala', 'Spring Ball'])
    expect(m.billedOutside.map((x) => x.job.name)).toEqual(['Pier Dinner'])
    // It was sold all the same: only what's owed is somewhere else's to say.
    expect(m.job('old')).toMatchObject({ setAside: undefined, quoted: 100000, margin: 100000 })
    const confirmed = () => device.view().money.months.reduce((s, x) => s + x.confirmed, 0)
    expect(confirmed()).toBe(4 * 100000)

    await press('billing.said', { projectId: 'gala', how: 'elsewhere' })
    m = device.view().money
    expect(m.billedOutside.map((x) => x.job.name)).toEqual(['Pier Dinner', 'Winter Gala'])
    expect(m.owed[0]).toMatchObject({ cents: 2 * 123000 })
    expect(m.job('gala')).toMatchObject({ setAside: undefined, quoted: 100000, margin: 100000 })
    expect(confirmed()).toBe(4 * 100000)

    await press('billing.said', { projectId: 'gala', how: 'nothing' })
    m = device.view().money
    expect(m.billedOutside.map((x) => x.job.name)).toEqual(['Pier Dinner'])
    expect(m.owed[0]).toMatchObject({ cents: 2 * 123000 })
    expect(m.job('gala')).toMatchObject({ setAside: 'nothing', quoted: 0, margin: null })
    expect(confirmed()).toBe(3 * 100000)

    // Invoiced after all, it counts everywhere, whatever was said before.
    await press('quote.invoiced', { id: 'q1', on: '2027-02-10', ref: 'SH-1100' })
    m = device.view().money
    expect(m.owed[0]).toMatchObject({ cents: 3 * 123000, invoiced: 2 * 123000 })
    expect(m.job('gala')).toMatchObject({ setAside: undefined, quoted: 100000 })
    expect(confirmed()).toBe(4 * 100000)
  })

  it('says nothing to a role that isn’t sent money, whose device would find no quote on any job', async () => {
    for (const role of ROLES) expect([role, readsMoney(readingFor(role))]).toEqual([role, roleSeesMoney(role)])
    expect(readsMoney(undefined)).toBe(true)
    const { device } = await office()
    const view = device.view()
    expect(jobsToBill({ ...view, reading: readingFor('head', { department: 'Audio' }) }, today)).toEqual([])
    expect(jobsToBill({ ...view, reading: readingFor('office') }, today)).toHaveLength(4)
  })

  it('knows the day a job was put in the app before the server has said', async () => {
    const { device, press } = await office()
    await press('project.create', { id: 'new', name: 'New Job', clientId: null, venueId: null, status: 'confirmed', notes: '' })
    expect(device.view().jobs.jobs.find((j) => j.id === 'new')!.madeOn).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})
