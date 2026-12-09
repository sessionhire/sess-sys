import { describe, expect, it } from 'vitest'
import type { Phase, Project } from '../src/jobs.ts'
import type { KitLine } from '../src/kit.ts'
import { PLAIN_PRODUCT, type Asset, type Model } from '../src/stock.ts'
import { countAfter, hiredIn, subhireCommandSchemas, type SubhireOrder } from '../src/subhire.ts'
import { jobsView } from '../src/sync/jobs-view.ts'
import { kitView } from '../src/sync/kit-view.ts'
import { warehouseView } from '../src/sync/stock-view.ts'
import { subhireRows, subhireView } from '../src/sync/subhire-view.ts'
import { suppliersView } from '../src/sync/suppliers-view.ts'

/** Sub-hires over several shows (ADR 0258): their kit counts as ours from the day it comes in to the day it goes back. */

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
const project = (id: string, name: string): Project => ({ id, name, clientId: null, venueId: null, status: 'confirmed', notes: '' })
const phase = (id: string, projectId: string, start: string, end: string): Phase => ({ id, projectId, name: 'Show', start, end, venueId: null, notes: '' })
const line = (id: string, projectId: string, qty: number): KitLine => ({
  id,
  projectId,
  phaseId: null,
  modelId: 'm1',
  qty,
  subhireQty: 0,
  supplier: '',
  notes: '',
})
const long = (extra: Partial<SubhireOrder> = {}): SubhireOrder => ({
  id: 'o1',
  projectId: null,
  supplier: 'Murt Hire',
  number: 12,
  status: 'confirmed',
  delivery: 'deliver',
  inDay: '2026-10-10',
  backDay: '2026-10-25',
  lines: [{ modelId: 'm1', qty: 4 }],
  supplierRef: '',
  notes: '',
  got: [],
  ...extra,
})

function views(orders: SubhireOrder[]) {
  const warehouse = warehouseView({ model: table([model]), asset: table([asset('1'), asset('2')]) }, [], 0)
  const jobs = jobsView(
    {
      project: table([project('early', 'Before it comes'), project('during', 'Harbour Lights'), project('late', 'After it goes')]),
      phase: table([
        phase('p1', 'early', '2026-10-05', '2026-10-06'),
        phase('p2', 'during', '2026-10-15', '2026-10-16'),
        phase('p3', 'late', '2026-10-28', '2026-10-29'),
      ]),
    },
    [],
    0,
    [],
  )
  const kit = kitView(
    { kitLine: table([line('k1', 'early', 5), line('k2', 'during', 5), line('k3', 'late', 5)]), subhireOrder: table(orders) },
    [],
    0,
    jobs,
    warehouse,
    '2026-10-01',
  )
  return { jobs, warehouse, kit, short: (id: string) => kit.lines.find((l) => l.id === id)!.short }
}

describe('a sub-hire over several shows', () => {
  it('counts its kit as ours on its days, and only on them', () => {
    const before = views([])
    expect([before.short('k1'), before.short('k2'), before.short('k3')]).toEqual([3, 3, 3])
    const after = views([long()])
    // Two of our own and four of theirs from the 10th to the 25th.
    expect([after.short('k1'), after.short('k2'), after.short('k3')]).toEqual([3, 0, 3])
    expect(after.kit.lines.find((l) => l.id === 'k2')!.hiredIn.map((h) => [h.supplier, h.qty])).toEqual([['Murt Hire', 4]])
  })

  it("doesn't count while not sent, once cancelled, or once its kit has gone back", () => {
    expect(views([long({ status: 'draft' })]).short('k2')).toBe(3)
    expect(views([long({ status: 'cancelled' })]).short('k2')).toBe(3)
    const got = { modelId: 'm1', in: 4, out: 0, back: 0, returned: 4, damaged: 0, note: '' }
    expect(views([long({ got: [got] })]).short('k2')).toBe(3)
    // Once it's come in, what came in counts, not what was ordered.
    expect(views([long({ got: [{ ...got, in: 2, returned: 0 }] })]).short('k2')).toBe(1)
  })

  it('needs both its days, and goes out with each job on its pick list, not on the order', () => {
    const create = subhireCommandSchemas['subhireOrder.create']
    const args = {
      id: 'o2',
      projectId: null,
      supplier: 'Murt Hire',
      delivery: 'deliver',
      inDay: '2026-10-10',
      backDay: null,
      lines: [{ modelId: 'm1', qty: 1 }],
      notes: '',
    }
    expect(create.safeParse(args).success).toBe(false)
    expect(create.safeParse({ ...args, backDay: '2026-10-20' }).success).toBe(true)
    const after = countAfter(
      long({ got: [{ modelId: 'm1', in: 4, out: 0, back: 0, returned: 0, damaged: 0, note: '' }] }),
      { stage: 'out', lines: [{ modelId: 'm1', qty: 1 }] },
      () => 'Par can',
    )
    expect('reason' in after && after.reason).toMatch(/each job's own kit/)
    expect(hiredIn(long({ projectId: 'during' }))).toEqual([])
  })

  it('shows on Stock › Sub-hire with no job: with us until its day back, then due back', () => {
    const { jobs, warehouse, kit } = views([long({ got: [{ modelId: 'm1', in: 4, out: 0, back: 0, returned: 0, damaged: 0, note: '' }] })])
    const sub = subhireView(
      { subhireOrder: table([long({ got: [{ modelId: 'm1', in: 4, out: 0, back: 0, returned: 0, damaged: 0, note: '' }] })]) },
      [],
      0,
      jobs,
      kit,
      warehouse,
      suppliersView({}, [], 0, kit, warehouse),
      false,
    )
    expect(sub.long.map((o) => o.id)).toEqual(['o1'])
    expect(sub.longFor('during').map((o) => o.id)).toEqual(['o1'])
    expect(sub.longFor('early')).toEqual([])
    const row = (today: string) => subhireRows(sub, jobs, today).find((r) => r.s.order?.id === 'o1')!
    expect([row('2026-10-12').phase, row('2026-10-12').job, row('2026-10-12').late]).toEqual(['here', undefined, false])
    expect([row('2026-10-26').phase, row('2026-10-26').late]).toEqual(['back', true])
  })
})
