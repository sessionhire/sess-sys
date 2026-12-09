import type { CommandArgs, Mutation } from '../commands.ts'
import { countAfter, gotTotals, noneGot, subhireWanted, type SubhireEntities, type SubhireGot, type SubhireOrder, type SubhireOrderCost } from '../subhire.ts'
import { STOPPED } from '../jobs.ts'
import { byName, type ListFilter, type ListSort } from '../lists.ts'
import { supplierKey } from '../suppliers.ts'
import type { JobView, JobsView } from './jobs-view.ts'
import type { KitLineView, KitView } from './kit-view.ts'
import type { ModelView, WarehouseView } from './stock-view.ts'
import type { SuppliersView, SupplierView } from './suppliers-view.ts'

/**
 * Orders to suppliers as a device sees them (ADR 0254): each with its job,
 * its supplier's details, each line's product and, on a device sent money,
 * what was agreed for it; and for each job, what its kit subhires from each
 * supplier against what's been ordered, so the job's Kit tab can say what
 * still needs ordering and where an order no longer matches the kit.
 */

export interface OrderLineView {
  modelId: string
  model: ModelView | undefined
  qty: number
  /** What was agreed for the line, for the whole hire; null for not yet; undefined on a device not sent money. */
  cents: number | null | undefined
  /** The kit itself: how many came in, went out, came back and went back to them (ADR 0255). */
  got: SubhireGot
}

export interface OrderView extends SubhireOrder {
  pending: boolean
  job: JobView | undefined
  /** The supplier with its details, if it has them. */
  from: SupplierView | undefined
  lines: OrderLineView[]
  /** Whether this device holds the prices: it's sent money. */
  priced: boolean
  /** Every line's price added up, once every line has one. */
  totalCents: number | undefined
  /** Where its kit is, all told (ADR 0255). */
  totals: ReturnType<typeof gotTotals>
  /** Products counted that are no longer on the order, so what came in of them isn't lost from sight. */
  extra: OrderLineView[]
}

/** A product where the job's kit and its order to a supplier say different numbers. */
export interface OrderDiffers {
  modelId: string
  model: ModelView | undefined
  /** How many the job's kit subhires from them. */
  kit: number
  /** How many the order says. */
  ordered: number
}

/** What a job hires in from one supplier, and its order to them. */
export interface JobSupplier {
  key: string
  name: string
  from: SupplierView | undefined
  /** What the job's kit subhires from them, by product, in the kit's order. */
  wanted: { modelId: string; model: ModelView | undefined; qty: number }[]
  /** The order that stands: the one not cancelled, if any. */
  order: OrderView | undefined
  /** Orders to them for this job that were cancelled. */
  cancelled: OrderView[]
  /** Where the kit and the standing order disagree; empty when they match or there's no order. */
  differs: OrderDiffers[]
  /** The days to suggest for a new order: the first day the kit is held, and the last. */
  span: { start: string; end: string } | undefined
}

export interface JobSubhire {
  suppliers: JobSupplier[]
  /** Kit lines with some subhired and no supplier named, which can't be ordered until one is. */
  unnamed: KitLineView[]
}

export interface SubhireView {
  /** Every order, the newest number first; ones still waiting for a number first of all. */
  orders: OrderView[]
  of(id: string): OrderView | undefined
  /** What a job hires in, supplier by supplier. */
  job(jobId: string): JobSubhire
  /** Every job that hires anything in, or has an order: what Stock › Sub-hire works from (ADR 0256). */
  jobIds: string[]
  /** Sub-hires over several shows, not tied to one job (ADR 0258), not cancelled, soonest in first. */
  long: OrderView[]
  /** The sub-hires over several shows sent to the supplier whose days meet a job's. */
  longFor(jobId: string): OrderView[]
}

type Tables = { [E in keyof SubhireEntities]: Record<string, SubhireEntities[E]> }

/** The prices a change leaves: each line's own if it says one, else what that product had, else none. */
export function costAfter(lines: readonly { modelId: string; cents?: number | null }[], before: SubhireOrderCost | undefined): SubhireOrderCost['lines'] {
  const had = new Map((before?.lines ?? []).map((l) => [l.modelId, l.cents]))
  return lines.map((l) => ({ modelId: l.modelId, cents: l.cents !== undefined ? l.cents : (had.get(l.modelId) ?? null) }))
}

/** The orders on the device's copy with the changes still waiting to go, and, on a device sent money, their prices. */
export function ordersOf(
  entities: Partial<Tables>,
  outbox: readonly (Mutation & { appliedSeq?: number })[],
  cursor: number,
  sentMoney: boolean,
): { orders: Map<string, SubhireOrder & { pending: boolean }>; costs: Map<string, SubhireOrderCost> } {
  const orders = new Map<string, SubhireOrder & { pending: boolean }>()
  const costs = new Map<string, SubhireOrderCost>()
  for (const o of Object.values(entities.subhireOrder ?? {})) orders.set(o.id, { ...o, pending: false })
  if (sentMoney) for (const c of Object.values(entities.subhireOrderCost ?? {})) costs.set(c.id, c)
  for (const m of outbox) {
    if (m.appliedSeq !== undefined && m.appliedSeq <= cursor) continue
    switch (m.name) {
      case 'subhireOrder.create': {
        const a = m.args as CommandArgs<'subhireOrder.create'>
        if (orders.has(a.id)) break
        orders.set(a.id, {
          id: a.id,
          projectId: a.projectId,
          supplier: a.supplier.trim().replace(/\s+/g, ' '),
          number: null,
          status: 'draft',
          delivery: a.delivery,
          inDay: a.inDay,
          backDay: a.backDay,
          lines: a.lines.map((l) => ({ modelId: l.modelId, qty: l.qty })),
          supplierRef: '',
          notes: a.notes.trim(),
          got: [],
          pending: true,
        })
        if (sentMoney) costs.set(a.id, { id: a.id, lines: costAfter(a.lines, undefined) })
        break
      }
      case 'subhireOrder.update': {
        const a = m.args as CommandArgs<'subhireOrder.update'>
        const o = orders.get(a.id)
        if (!o) break
        orders.set(a.id, {
          ...o,
          ...(a.supplier !== undefined ? { supplier: a.supplier.trim().replace(/\s+/g, ' ') } : {}),
          ...(a.status !== undefined ? { status: a.status } : {}),
          ...(a.delivery !== undefined ? { delivery: a.delivery } : {}),
          ...(a.inDay !== undefined ? { inDay: a.inDay } : {}),
          ...(a.backDay !== undefined ? { backDay: a.backDay } : {}),
          ...(a.lines !== undefined ? { lines: a.lines.map((l) => ({ modelId: l.modelId, qty: l.qty })) } : {}),
          ...(a.supplierRef !== undefined ? { supplierRef: a.supplierRef.trim() } : {}),
          ...(a.notes !== undefined ? { notes: a.notes.trim() } : {}),
          pending: true,
        })
        if (a.lines && sentMoney) costs.set(a.id, { id: a.id, lines: costAfter(a.lines, costs.get(a.id)) })
        break
      }
      case 'subhireOrder.count': {
        const a = m.args as CommandArgs<'subhireOrder.count'>
        const o = orders.get(a.id)
        if (!o) break
        const after = countAfter(o, a, () => 'It')
        if ('got' in after) orders.set(a.id, { ...o, got: after.got, pending: true })
        break
      }
      case 'subhireOrder.remove': {
        const id = (m.args as CommandArgs<'subhireOrder.remove'>).id
        orders.delete(id)
        costs.delete(id)
        break
      }
    }
  }
  return { orders, costs }
}

export function subhireView(
  entities: Partial<Tables>,
  outbox: readonly (Mutation & { appliedSeq?: number })[],
  cursor: number,
  jobs: JobsView,
  kit: KitView,
  warehouse: WarehouseView,
  suppliers: SuppliersView,
  sentMoney: boolean,
): SubhireView {
  const { orders, costs } = ordersOf(entities, outbox, cursor, sentMoney)

  const models = new Map<string, ModelView>()
  for (const m of warehouse.models) models.set(m.id, m)
  for (const m of warehouse.mistakes.values()) models.set(m.id, m)
  const jobOf = new Map(jobs.jobs.map((j) => [j.id, j]))

  const views: OrderView[] = [...orders.values()].map((o) => {
    const cost = costs.get(o.id)
    const cents = new Map((cost?.lines ?? []).map((l) => [l.modelId, l.cents]))
    const got = new Map((o.got ?? []).map((g) => [g.modelId, g]))
    const lines = o.lines.map((l) => ({
      ...l,
      model: models.get(l.modelId),
      cents: sentMoney ? (cents.get(l.modelId) ?? null) : undefined,
      got: got.get(l.modelId) ?? noneGot(l.modelId),
    }))
    const extra = (o.got ?? [])
      .filter((g) => !o.lines.some((l) => l.modelId === g.modelId) && (g.in > 0 || g.out > 0))
      .map((g) => ({ modelId: g.modelId, qty: 0, model: models.get(g.modelId), cents: undefined, got: g }))
    const all = lines.every((l) => typeof l.cents === 'number')
    return {
      ...o,
      got: o.got ?? [],
      totals: gotTotals({ lines: o.lines, got: o.got ?? [] }),
      extra,
      job: o.projectId ? jobOf.get(o.projectId) : undefined,
      from: suppliers.named(o.supplier),
      lines,
      priced: sentMoney,
      totalCents: sentMoney && all ? lines.reduce((n, l) => n + (l.cents ?? 0), 0) : undefined,
    }
  })
  views.sort((a, b) => (a.number === null ? 0 : 1) - (b.number === null ? 0 : 1) || (b.number ?? 0) - (a.number ?? 0) || a.id.localeCompare(b.id))
  const byId = new Map(views.map((v) => [v.id, v]))
  const byJob = new Map<string, OrderView[]>()
  for (const v of views) if (v.projectId) byJob.set(v.projectId, [...(byJob.get(v.projectId) ?? []), v])
  // Sub-hires over several shows (ADR 0258), not cancelled, soonest in first.
  const long = views
    .filter((v) => v.projectId === null && v.status !== 'cancelled')
    .sort((a, b) => (a.inDay ?? '').localeCompare(b.inDay ?? '') || a.id.localeCompare(b.id))

  const jobSubhire = (jobId: string): JobSubhire => {
    const lines = kit.byJob.get(jobId) ?? []
    const wanted = subhireWanted(
      lines.filter((l) => l.supplier.trim()),
      supplierKey,
    )
    const unnamed = lines.filter((l) => l.subhireQty > 0 && !l.supplier.trim())
    const out = new Map<string, JobSupplier>()
    const entry = (key: string, name: string) => {
      let s = out.get(key)
      if (!s) out.set(key, (s = { key, name, from: suppliers.named(name), wanted: [], order: undefined, cancelled: [], differs: [], span: undefined }))
      return s
    }
    for (const [key, w] of wanted) {
      const s = entry(key, suppliers.named(w.supplier)?.name ?? w.supplier)
      s.wanted = [...w.lines].map(([modelId, qty]) => ({ modelId, model: models.get(modelId), qty }))
      for (const l of lines) {
        if (l.subhireQty <= 0 || supplierKey(l.supplier) !== key || !l.held) continue
        s.span = {
          start: s.span && s.span.start < l.held.start ? s.span.start : l.held.start,
          end: s.span && s.span.end > l.held.end ? s.span.end : l.held.end,
        }
      }
    }
    for (const o of byJob.get(jobId) ?? []) {
      const s = entry(supplierKey(o.supplier), o.from?.name ?? o.supplier)
      if (o.status === 'cancelled') s.cancelled.push(o)
      else if (!s.order) s.order = o
    }
    for (const s of out.values()) {
      if (!s.order) continue
      const kitQty = new Map(s.wanted.map((w) => [w.modelId, w.qty]))
      const ordered = new Map(s.order.lines.map((l) => [l.modelId, l.qty]))
      for (const modelId of new Set([...kitQty.keys(), ...ordered.keys()])) {
        const k = kitQty.get(modelId) ?? 0
        const o = ordered.get(modelId) ?? 0
        if (k !== o) s.differs.push({ modelId, model: models.get(modelId), kit: k, ordered: o })
      }
    }
    return { suppliers: [...out.values()].sort((a, b) => a.name.localeCompare(b.name)), unnamed }
  }

  const jobIds = [
    ...new Set([...[...kit.byJob].filter(([, ls]) => ls.some((l) => l.subhireQty > 0 && l.supplier.trim())).map(([id]) => id), ...byJob.keys()]),
  ].filter((id) => jobOf.has(id))
  const longFor = (jobId: string) => {
    const span = jobOf.get(jobId)?.span
    return span ? long.filter((o) => o.status !== 'draft' && o.inDay! <= span.end && o.backDay! >= span.start) : []
  }
  return { orders: views, of: (id) => byId.get(id), job: jobSubhire, jobIds, long, longFor }
}

/**
 * Where a job's hire from one supplier is at (ADR 0256), for Stock › Sub-hire: still to order (no order, or one not sent),
 * to confirm, due in at our warehouse, with us waiting for the job, out with it, due back to them, or done. Each with the day it's due, and late
 * once that day has passed.
 */
export const SUBHIRE_PHASES = ['order', 'confirm', 'in', 'here', 'out', 'back', 'done'] as const
export type SubhirePhase = (typeof SUBHIRE_PHASES)[number]
export const SUBHIRE_PHASE_LABELS: Record<SubhirePhase, string> = {
  order: 'To order',
  confirm: 'To confirm',
  in: 'Due in',
  here: 'With us',
  out: 'Out with the job',
  back: 'Due back to them',
  done: 'Done',
}

export interface SubhireRow {
  /** Undefined for a sub-hire over several shows (ADR 0258). */
  job: JobView | undefined
  s: JobSupplier
  phase: SubhirePhase
  /** The day it's due by: the job's first day to order or confirm, the order's day in, the job's first day while it's with us, its last day out, the day back. */
  due: string | undefined
  late: boolean
}

export function subhireRows(view: SubhireView, jobs: JobsView, today: string): SubhireRow[] {
  const jobOf = new Map(jobs.jobs.map((j) => [j.id, j]))
  const rows: SubhireRow[] = []
  for (const id of view.jobIds) {
    const job = jobOf.get(id)
    if (!job) continue
    for (const s of view.job(id).suppliers) {
      const o = s.order
      const t = o?.totals
      const over = !!job.span && job.span.end < today
      let phase: SubhirePhase
      let due: string | undefined
      if (!o || o.status === 'draft') {
        // Nothing to hire in any more, or a job that's over or not going ahead with nothing ordered: nothing to do.
        if (s.wanted.length === 0 || STOPPED.includes(job.status) || (over && !o)) continue
        ;[phase, due] = ['order', o?.inDay ?? job.span?.start]
      } else if (t!.in === 0 && t!.out === 0)
        [phase, due] = o.status === 'ordered' ? ['confirm', o.inDay ?? job.span?.start] : ['in', o.inDay ?? job.span?.start]
      else if (t!.out === 0 && t!.returned === 0) [phase, due] = ['here', job.span?.start]
      else if (t!.out > t!.back) [phase, due] = ['out', job.span?.end]
      else if (t!.in > t!.returned) [phase, due] = ['back', o.backDay ?? job.span?.end]
      else [phase, due] = ['done', o.backDay ?? job.span?.end]
      rows.push({ job, s, phase, due, late: phase !== 'done' && !!due && due < today })
    }
  }
  // Sub-hires over several shows (ADR 0258): with us from the day in to the day back, then due back to them.
  for (const o of view.long) {
    const t = o.totals
    let phase: SubhirePhase
    let due: string | undefined
    if (o.status === 'draft') [phase, due] = ['order', o.inDay ?? undefined]
    else if (t.in === 0) [phase, due] = [o.status === 'ordered' ? 'confirm' : 'in', o.inDay ?? undefined]
    else if (t.in > t.returned) [phase, due] = o.backDay && o.backDay > today ? ['here', o.backDay] : ['back', o.backDay ?? undefined]
    else [phase, due] = ['done', o.backDay ?? undefined]
    const s: JobSupplier = {
      key: supplierKey(o.supplier),
      name: o.from?.name ?? o.supplier,
      from: o.from,
      wanted: o.lines.map((l) => ({ modelId: l.modelId, model: l.model, qty: l.qty })),
      order: o,
      cancelled: [],
      differs: [],
      span: o.inDay && o.backDay ? { start: o.inDay, end: o.backDay } : undefined,
    }
    rows.push({ job: undefined, s, phase, due, late: phase !== 'done' && phase !== 'here' && !!due && due < today })
  }
  return rows
}

/** What we agreed to pay each supplier on orders not cancelled whose kit comes in from `since` on, for whoever sees money. */
export function subhireSpend(view: SubhireView, since: string): { name: string; cents: number; orders: number; unpriced: number }[] {
  const by = new Map<string, { name: string; cents: number; orders: number; unpriced: number }>()
  for (const o of view.orders) {
    if (o.status === 'cancelled' || !o.priced) continue
    const day = o.inDay ?? o.job?.span?.start
    if (!day || day < since) continue
    const key = supplierKey(o.supplier)
    const e = by.get(key) ?? { name: o.from?.name ?? o.supplier, cents: 0, orders: 0, unpriced: 0 }
    e.orders++
    for (const l of o.lines) typeof l.cents === 'number' ? (e.cents += l.cents) : e.unpriced++
    by.set(key, e)
  }
  return [...by.values()].sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name))
}

/**
 * What hiring in `qty` of a product from a supplier costs, from the price agreed on the job's order to them: the
 * order's price for that product shared out by how many, so a quote line hiring in part of an order costs its part.
 * Undefined while there's no order to them, it has no price for the product, or the device isn't sent money.
 */
export function agreedCost(
  job: JobSubhire,
  supplier: string,
  modelId: string | null | undefined,
  qty: number,
): { cents: number; order: OrderView } | undefined {
  if (!modelId || qty <= 0 || !supplier.trim()) return undefined
  const order = job.suppliers.find((s) => s.key === supplierKey(supplier))?.order
  const line = order?.lines.find((l) => l.modelId === modelId)
  if (!order || !line || typeof line.cents !== 'number' || line.qty <= 0) return undefined
  return { cents: Math.round((line.cents * qty) / line.qty), order }
}

/** What Stock › Sub-hire says in place of a job's name for a sub-hire over several shows (ADR 0258). */
export const LONG_NAME = 'Several shows'

/** Stock › Sub-hire's order and filters (ADR 0256): soonest due first, what still needs doing unless asked otherwise. */
const dueFirst = (a: SubhireRow, b: SubhireRow) => (a.due ? 0 : 1) - (b.due ? 0 : 1) || (a.due ?? '').localeCompare(b.due ?? '') || byName(a.s.name, b.s.name)
export const SUBHIRE_ROW_SORTS: readonly ListSort<SubhireRow>[] = [
  { key: 'due', label: 'Soonest due first', compare: dueFirst },
  { key: 'supplier', label: 'Supplier, A to Z', compare: (a, b) => byName(a.s.name, b.s.name) || dueFirst(a, b) },
  { key: 'job', label: 'Job, A to Z', compare: (a, b) => byName(a.job?.name ?? LONG_NAME, b.job?.name ?? LONG_NAME) || dueFirst(a, b) },
]
export const SUBHIRE_ROW_FILTERS: readonly ListFilter<SubhireRow>[] = [
  {
    key: 'phase',
    label: "Where it's at",
    any: 'Everything',
    options: [
      { key: 'open', label: 'Still to do', test: (r) => r.phase !== 'done' },
      { key: 'late', label: 'Late', test: (r) => r.late },
      ...SUBHIRE_PHASES.map((p) => ({ key: p, label: SUBHIRE_PHASE_LABELS[p], test: (r: SubhireRow) => r.phase === p })),
    ],
  },
]
