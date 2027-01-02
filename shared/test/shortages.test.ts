import { describe, expect, it } from 'vitest'
import type { Phase, Project, ProjectStatus } from '../src/jobs.ts'
import type { KitLine } from '../src/kit.ts'
import { PLAIN_PRODUCT, type Asset, type Model } from '../src/stock.ts'
import type { SubhireOrder } from '../src/subhire.ts'
import { jobsView } from '../src/sync/jobs-view.ts'
import { kitView } from '../src/sync/kit-view.ts'
import { shortages, shortageWarnings, toOrderNow } from '../src/sync/shortages.ts'
import { warehouseView } from '../src/sync/stock-view.ts'

/** The shortage forecast (ADR 0280): how many of a product to hire in, and by when, across all the jobs that need it. */

const table = <T extends { id: string }>(rows: readonly T[]): Record<string, T> => Object.fromEntries(rows.map((r) => [r.id, r]))
const model: Model = {
  ...PLAIN_PRODUCT,
  aliases: [],
  id: 'm1',
  name: 'Par can',
  department: 'lighting',
  category: '',
  tracking: 'serialised',
  isCase: false,
  valueCents: null,
  notes: '',
  patMonths: null,
  liftingMonths: null,
  mistake: false,
}
const asset = (id: string): Asset => ({
  id,
  modelId: 'm1',
  number: `SH-${id.padStart(6, '0')}`,
  formerNumbers: [],
  serial: '',
  oldNumber: '',
  patDue: null,
  placeId: null,
  caseId: null,
  status: 'active',
  retiredReason: null,
  retiredNote: null,
  notes: '',
})
const project = (id: string, name: string, status: ProjectStatus = 'confirmed'): Project => ({ id, name, clientId: null, venueId: null, status, notes: '' })
const phase = (id: string, projectId: string, start: string, end: string): Phase => ({ id, projectId, name: 'Show', start, end, venueId: null, notes: '' })
const line = (id: string, projectId: string, qty: number, subhireQty = 0): KitLine => ({
  id,
  projectId,
  phaseId: null,
  modelId: 'm1',
  qty,
  subhireQty,
  supplier: '',
  notes: '',
})

const TODAY = '2026-10-01' // a Thursday

function forecast(
  projects: readonly Project[],
  phases: readonly Phase[],
  lines: readonly KitLine[],
  orders: readonly SubhireOrder[] = [],
  owned = 4,
  noticeOf: (name: string) => number | null | undefined = () => undefined,
) {
  const warehouse = warehouseView({ model: table([model]), asset: table(Array.from({ length: owned }, (_, i) => asset(String(i + 1)))) }, [], 0)
  const jobs = jobsView({ project: table(projects), phase: table(phases) }, [], 0, [])
  const kit = kitView({ kitLine: table(lines), subhireOrder: table(orders) }, [], 0, jobs, warehouse, TODAY)
  return shortages(kit, TODAY, { orders, noticeOf })
}

describe('the shortage forecast', () => {
  it('adds up the jobs on the same days, so the number is how many to hire in, not how short each line is', () => {
    const list = forecast(
      [project('a', 'Harbour Lights'), project('b', 'Castle Gig')],
      [phase('p1', 'a', '2026-10-20', '2026-10-21'), phase('p2', 'b', '2026-10-21', '2026-10-22')],
      [line('k1', 'a', 3), line('k2', 'b', 3)],
    )
    expect(list).toHaveLength(1)
    const s = list[0]!
    // Four owned, six out from the 20th to the 22nd: each job holds its kit a day either side to get it ready and check it back.
    expect(s.short).toBe(2)
    expect(s.first).toBe('2026-10-20')
    expect(s.orderBy).toBe('2026-10-13')
    expect(s.group).toBe('soon')
    expect(s.jobs.map((j) => j.name)).toEqual(['Castle Gig', 'Harbour Lights'])
    expect(s.weeks).toHaveLength(12)
    expect(s.weeks[0]!.monday).toBe('2026-09-28')
    expect(s.weeks.find((w) => w.monday === '2026-10-19')!.short).toBe(2)
    expect(s.weeks.find((w) => w.monday === '2026-10-12')!.short).toBe(0)
  })

  it('counts kit on a job longer than 400 days as out for all of it (audit of 1 January 2027)', () => {
    // A residency with a part this month and a part sixteen months on holds its kit throughout. Another job inside its last weeks is short.
    const list = forecast(
      [project('a', 'Residency'), project('b', 'Castle Gig')],
      [phase('p1', 'a', '2026-10-20', '2026-10-21'), phase('p2', 'a', '2028-02-01', '2028-02-02'), phase('p3', 'b', '2028-01-10', '2028-01-11')],
      [line('k1', 'a', 3), line('k2', 'b', 3)],
    )
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ short: 2, first: '2028-01-09' })
    expect(list[0]!.jobs.map((j) => j.name)).toEqual(['Castle Gig', 'Residency'])
  })

  it('groups by the day to order by: now once it has come, a fortnight, or later', () => {
    const at = (start: string) => forecast([project('a', 'A')], [phase('p1', 'a', start, start)], [line('k1', 'a', 6)])[0]!
    expect(at('2026-10-05').group).toBe('now')
    expect(toOrderNow(forecast([project('a', 'A')], [phase('p1', 'a', '2026-10-05', '2026-10-05')], [line('k1', 'a', 6)]))).toBe(1)
    expect(at('2026-10-20').group).toBe('soon')
    expect(at('2026-12-01').group).toBe('later')
    expect(at('2027-03-01').after).toBe(true)
  })

  it('says what enquiries would add, apart, and leaves out what is already hired in', () => {
    const list = forecast(
      [project('a', 'Booked'), project('b', 'Maybe', 'enquiry')],
      [phase('p1', 'a', '2026-10-20', '2026-10-20'), phase('p2', 'b', '2026-10-20', '2026-10-20')],
      [line('k1', 'a', 4), line('k2', 'b', 2)],
    )
    expect(list[0]!.short).toBe(0)
    expect(list[0]!.ifPencilled).toBe(2)
    expect(list[0]!.group).toBe('pencilled')
    const hired = forecast([project('a', 'Booked')], [phase('p1', 'a', '2026-10-20', '2026-10-20')], [line('k1', 'a', 6, 2)])
    expect(hired).toEqual([])
  })

  it('counts a sub-hire over several shows as ours on its days', () => {
    const order: SubhireOrder = {
      id: 'o1',
      projectId: null,
      supplier: 'Murt Hire',
      number: 12,
      status: 'confirmed',
      delivery: 'deliver',
      inDay: '2026-10-10',
      backDay: '2026-10-25',
      lines: [{ modelId: 'm1', qty: 2 }],
      supplierRef: '',
      notes: '',
      got: [],
    }
    const args = [[project('a', 'A')], [phase('p1', 'a', '2026-10-20', '2026-10-20')], [line('k1', 'a', 6)]] as const
    expect(forecast(...args)[0]!.short).toBe(2)
    expect(forecast(...args, [order])).toEqual([])
  })

  it('leaves out cancelled jobs and what is over', () => {
    expect(forecast([project('a', 'A', 'cancelled')], [phase('p1', 'a', '2026-10-20', '2026-10-20')], [line('k1', 'a', 6)])).toEqual([])
    expect(forecast([project('a', 'A')], [phase('p1', 'a', '2026-09-01', '2026-09-02')], [line('k1', 'a', 6)])).toEqual([])
  })

  it('says how much to subhire on which job, the job booked last taking it first, and never more than the worst day needs', () => {
    const list = forecast(
      [project('a', 'Harbour Lights'), project('b', 'Castle Gig'), project('c', 'Late Show')],
      [phase('p1', 'a', '2026-10-20', '2026-10-21'), phase('p2', 'b', '2026-10-21', '2026-10-22'), phase('p3', 'c', '2026-10-30', '2026-10-30')],
      [line('k1', 'a', 3), line('k2', 'b', 3), line('k3', 'c', 5)],
    )
    const s = list[0]!
    // Six out on the 20th to 22nd of four: Castle Gig starts later, so it takes the two; five on the 30th: Late Show takes one.
    expect(s.short).toBe(2)
    expect(s.cover).toEqual([
      { lineId: 'k2', jobId: 'b', add: 2 },
      { lineId: 'k3', jobId: 'c', add: 1 },
    ])
  })

  it('takes who we last hired it from, and their notice for the day to order by', () => {
    const args = [
      [project('a', 'A'), project('old', 'Before')],
      [phase('p1', 'a', '2026-11-20', '2026-11-20'), phase('p0', 'old', '2026-09-01', '2026-09-01')],
    ] as const
    const lines = [line('k1', 'a', 6), { ...line('k0', 'old', 2, 2), supplier: 'Murt Hire' }]
    const usual = forecast(...args, lines)[0]!
    expect(usual.supplier).toBe('Murt Hire')
    expect(usual.notice).toBe(7)
    const slow = forecast(...args, lines, [], 4, (n) => (n === 'Murt Hire' ? 21 : undefined))[0]!
    expect(slow.notice).toBe(21)
    expect(slow.orderBy).toBe('2026-10-29')
  })

  it('names a draft sub-hire over several shows with it on, which counts once it is marked ordered', () => {
    const draft: SubhireOrder = {
      id: 'o9',
      projectId: null,
      supplier: 'Lightco',
      number: 31,
      status: 'draft',
      delivery: 'deliver',
      inDay: '2026-10-18',
      backDay: '2026-10-22',
      lines: [{ modelId: 'm1', qty: 2 }],
      supplierRef: '',
      notes: '',
      got: [],
    }
    const s = forecast([project('a', 'A')], [phase('p1', 'a', '2026-10-20', '2026-10-20')], [line('k1', 'a', 6)], [draft])[0]!
    expect(s.short).toBe(2)
    expect(s.drafts).toEqual([{ id: 'o9', number: 31, supplier: 'Lightco', qty: 2 }])
    expect(s.supplier).toBe('Lightco')
  })
})

describe('the warnings for whoever runs the stock', () => {
  it('says once a job holding its kit goes short, and again when the day to order by comes with it still short', () => {
    const list = forecast(
      [project('a', 'Harbour Lights'), project('b', 'Castle Gig'), project('c', 'Maybe Fest', 'enquiry')],
      [phase('p1', 'a', '2026-10-05', '2026-10-05'), phase('p2', 'b', '2026-11-20', '2026-11-20'), phase('p3', 'c', '2026-12-01', '2026-12-01')],
      [line('k1', 'a', 6), line('k2', 'b', 5), line('k3', 'c', 9)],
    )
    const warnings = shortageWarnings(list, TODAY)
    expect(warnings.map((w) => w.key)).toEqual(['order:m1:2026-09-27', 'short:m1:a', 'short:m1:b'])
    expect(warnings[0]).toMatchObject({ kind: 'order', title: 'Order 2 × Par can now' })
    expect(warnings[0]!.body).toBe('The day to order by was Sun 27 Sep: short from Sun 4 Oct, for Harbour Lights and 1 other job.')
    expect(warnings[2]).toMatchObject({ title: 'Castle Gig is short of Par can', body: 'Short from Thu 19 Nov: order by Thu 12 Nov.' })
  })

  it('says nothing of what only an enquiry would make short', () => {
    const list = forecast([project('c', 'Maybe Fest', 'enquiry')], [phase('p3', 'c', '2026-10-05', '2026-10-05')], [line('k3', 'c', 9)])
    expect(list).toHaveLength(1)
    expect(shortageWarnings(list, TODAY)).toEqual([])
  })
})
