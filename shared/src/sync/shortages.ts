import { dayLabel, eachDay } from '../crew.ts'
import { MOST_HOLD_DAYS } from '../crew-days.ts'
import type { ProjectStatus } from '../jobs.ts'
import { byName, type ListFilter, type ListSort } from '../lists.ts'
import { DEPARTMENT_LABELS, DEPARTMENTS, plural } from '../stock.ts'
import type { KitHold, KitLineView, KitView } from './kit-view.ts'
import { addDays, mondayOf } from './plan.ts'
import type { ModelView } from './stock-view.ts'

/**
 * The shortage forecast (ADR 0280; idea B5 of the gap analysis of 6 December 2026, Colly's pick of 12 December): each
 * product that booked jobs need more of than we have on some day from today on, worked out across all its jobs at once
 * rather than line by line, so the number is how many to hire in, not how short each line is. Confirmed jobs and quotes
 * sent hold their kit (ADR 0183), as on the Kit tab; enquiries are pencilled in and only said as what they'd add. What
 * a job already has sub-hired isn't asked of our own, and sub-hires over several shows count as ours on their days
 * (ADR 0258), so kit already hired in is never asked for twice.
 *
 * Each gets a day to order it by: its first short day less the notice a supplier needs (a week, until a supplier says
 * otherwise), and is grouped by that: order now, order in the next fortnight, or later. Worked out on the device from
 * the kit it already has; nothing is stored.
 */

/** The notice a supplier needs, until one says otherwise: a week. */
export const SHORT_NOTICE_DAYS = 7
/** How many weeks the forecast draws, this one first. */
export const SHORT_WEEKS = 12

export type ShortageGroup = 'now' | 'soon' | 'later' | 'pencilled'

export const SHORTAGE_GROUPS: readonly ShortageGroup[] = ['now', 'soon', 'later', 'pencilled']

export const SHORTAGE_GROUP_LABELS: Record<ShortageGroup, string> = {
  now: 'Order now',
  soon: 'Order in the next fortnight',
  later: 'Later',
  pencilled: 'Only if enquiries go ahead',
}

/** One week of a product's forecast, Monday to Sunday: the most short on any of its days. */
export interface ShortageWeek {
  monday: string
  /** The most short on a day that week, with the jobs that hold their kit. */
  short: number
  /** The most short on a day that week if the enquiries and quotes pencilled in went ahead too. */
  ifPencilled: number
}

/** A job with the product out on one of its short days. */
export interface ShortageJob {
  jobId: string
  name: string
  status: ProjectStatus | undefined
  hold: KitHold
  /** How many of our own it has out on those days, at most. */
  qty: number
  /** Its first day the product is short. */
  day: string
}

export interface Shortage {
  modelId: string
  model: ModelView | undefined
  /** How many we have that can go out, before what's hired in over several shows. */
  owned: number
  /** The most short on any day from today on, with the jobs that hold their kit; 0 when only enquiries would make it short. */
  short: number
  /** The first day it's short at all, or would be if the enquiries went ahead when it isn't otherwise. */
  first: string
  /** The day it's most short. */
  worst: string
  /** The last day it's short. */
  last: string
  /** How many days from today on it's short. */
  days: number
  /** The most short on a day if the enquiries pencilled in went ahead too. */
  ifPencilled: number
  /** The day to order it by: the first short day less the supplier's notice. */
  orderBy: string
  group: ShortageGroup
  /** This week and the eleven after it. */
  weeks: ShortageWeek[]
  /** Whether it's short after the weeks drawn as well. */
  after: boolean
  /** The jobs with it out on its short days, soonest first. */
  jobs: ShortageJob[]
  /** How many of it the jobs on its short days already have sub-hired. */
  hired: number
  /** Who we last hired it from (ADR 0281): on a job's kit or a sub-hire over several shows, the latest. */
  supplier: string | undefined
  /** The days' notice the order-by day allows for: the supplier's, or the usual week. */
  notice: number
  /** Sub-hires over several shows not sent yet with it on them over its short days: they count once marked as ordered. */
  drafts: ShortageDraft[]
  /** How much more to subhire on which job's line so none is short, the jobs booked last taking it first (ADR 0281). */
  cover: { lineId: string; jobId: string; add: number }[]
}

/** A sub-hire over several shows still a draft, with the product on it. */
export interface ShortageDraft {
  id: string
  number: number | null
  supplier: string
  qty: number
}

/** What the forecast reads of the orders to suppliers. */
export interface ShortageOrder {
  id: string
  projectId: string | null
  supplier: string
  status: string
  number: number | null
  inDay: string | null
  backDay: string | null
  lines: readonly { modelId: string; qty: number }[]
}

interface Day {
  held: number
  pencilled: number
  lines: KitLineView[]
}

/** The shortage forecast from the kit on jobs, soonest to order first. */
export function shortages(
  kit: Pick<KitView, 'lines' | 'hiredIn'>,
  today: string,
  {
    notice: usual = SHORT_NOTICE_DAYS,
    weeks = SHORT_WEEKS,
    orders = [],
    noticeOf = () => undefined,
  }: {
    notice?: number
    weeks?: number
    /** Orders to suppliers, for who we last hired each product from and the drafts that would cover it. */
    orders?: readonly ShortageOrder[]
    /** A supplier's days of notice, by name; undefined or null for the usual. */
    noticeOf?: (supplier: string) => number | null | undefined
  } = {},
): Shortage[] {
  const lastFrom = lastSuppliers(kit.lines, orders)
  const byModel = new Map<string, KitLineView[]>()
  for (const l of kit.lines) {
    if (l.hold === 'none' || !l.held || l.held.end < today || (l.own <= 0 && l.subhireQty <= 0)) continue
    const list = byModel.get(l.modelId)
    if (list) list.push(l)
    else byModel.set(l.modelId, [l])
  }
  const thisWeek = mondayOf(today)
  const out: Shortage[] = []
  for (const [modelId, lines] of byModel) {
    const hired = kit.hiredIn.get(modelId) ?? []
    const owned = lines[0]!.owned
    const days = new Map<string, Day>()
    for (const l of lines) {
      if (l.own <= 0) continue
      for (const d of eachDay(l.held!.start < today ? today : l.held!.start, l.held!.end, MOST_HOLD_DAYS)) {
        let x = days.get(d)
        if (!x) days.set(d, (x = { held: 0, pencilled: 0, lines: [] }))
        if (l.hold === 'held') x.held += l.own
        else x.pencilled += l.own
        x.lines.push(l)
      }
    }
    let short = 0
    let ifPencilled = 0
    let first: string | undefined
    let firstPencilled: string | undefined
    let worst: string | undefined
    let worstPencilled: string | undefined
    let last: string | undefined
    let count = 0
    const shortDays: string[] = []
    const pencilledDays: string[] = []
    const week = new Map<string, { short: number; ifPencilled: number }>()
    for (const d of [...days.keys()].sort()) {
      const x = days.get(d)!
      const have = owned + hired.reduce((n, h) => (h.start <= d && d <= h.end ? n + h.qty : n), 0)
      const s = Math.max(0, x.held - have)
      const p = Math.max(0, x.held + x.pencilled - have)
      if (s > 0) {
        count++
        shortDays.push(d)
        first ??= d
        last = d
        if (s > short) [short, worst] = [s, d]
      }
      if (p > 0) {
        pencilledDays.push(d)
        firstPencilled ??= d
        if (p > ifPencilled) [ifPencilled, worstPencilled] = [p, d]
      }
      if (s > 0 || p > 0) {
        const m = mondayOf(d)
        const w = week.get(m) ?? { short: 0, ifPencilled: 0 }
        week.set(m, { short: Math.max(w.short, s), ifPencilled: Math.max(w.ifPencilled, p) })
      }
    }
    if (ifPencilled === 0) continue
    const from = first ?? firstPencilled!
    const supplier = lastFrom.get(modelId)
    const notice = (supplier !== undefined ? noticeOf(supplier) : undefined) ?? usual
    const orderBy = addDays(from, -notice)
    const end_ = (last ?? pencilledDays[pencilledDays.length - 1])!
    const drafts = orders
      .filter((o) => o.projectId === null && o.status === 'draft' && !!o.inDay && !!o.backDay && o.inDay <= end_ && o.backDay >= from)
      .flatMap((o) => o.lines.filter((l) => l.modelId === modelId).map((l) => ({ id: o.id, number: o.number, supplier: o.supplier, qty: l.qty })))
    const group: ShortageGroup = short === 0 ? 'pencilled' : orderBy <= today ? 'now' : orderBy <= addDays(today, 14) ? 'soon' : 'later'
    const drawn = Array.from({ length: weeks }, (_, i) => addDays(thisWeek, 7 * i))
    const end = addDays(thisWeek, 7 * weeks)
    // The jobs on its short days: those holding it when it's short, or all of them when only the enquiries would make it so.
    const on = short > 0 ? shortDays : pencilledDays
    const jobs = new Map<string, ShortageJob>()
    for (const d of on)
      for (const l of days.get(d)!.lines) {
        const j = jobs.get(l.projectId)
        if (j) j.qty = Math.max(j.qty, l.own)
        else jobs.set(l.projectId, { jobId: l.projectId, name: l.job?.name ?? 'A job', status: l.job?.status, hold: l.hold, qty: l.own, day: d })
      }
    const sub = lines.filter((l) => jobs.has(l.projectId)).reduce((n, l) => n + l.subhireQty, 0)
    out.push({
      modelId,
      model: lines[0]!.model,
      owned,
      short,
      first: from,
      worst: worst ?? worstPencilled!,
      last: last ?? pencilledDays[pencilledDays.length - 1]!,
      days: count,
      ifPencilled,
      orderBy,
      group,
      weeks: drawn.map((monday) => ({ monday, ...(week.get(monday) ?? { short: 0, ifPencilled: 0 }) })),
      after: [...week.keys()].some((m) => m >= end),
      jobs: [...jobs.values()].sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name) || a.jobId.localeCompare(b.jobId)),
      hired: sub,
      supplier,
      notice,
      drafts,
      cover: short > 0 ? coverOf(lines, days, (d) => owned + hired.reduce((n, h) => (h.start <= d && d <= h.end ? n + h.qty : n), 0)) : [],
    })
  }
  const name = new Intl.Collator('en-IE', { sensitivity: 'base' })
  return out.sort(
    (a, b) =>
      SHORTAGE_GROUPS.indexOf(a.group) - SHORTAGE_GROUPS.indexOf(b.group) ||
      a.orderBy.localeCompare(b.orderBy) ||
      b.short - a.short ||
      name.compare(a.model?.name ?? '', b.model?.name ?? '') ||
      a.modelId.localeCompare(b.modelId),
  )
}

/** How many to order now: the products whose day to order by has come with jobs holding them short. */
export const toOrderNow = (list: readonly Shortage[]) => list.filter((s) => s.group === 'now').length

/**
 * A warning for whoever runs the stock (ADR 0282): a job that holds its kit (confirmed, or a quote sent) has a product
 * short, or the day to order one by has come with it still short. Each has a key that stays the same while the
 * warning holds, so a device says each once, on the bell and as a pop-up, and again only if it ends and comes back.
 */
export interface ShortageWarning {
  key: string
  kind: 'short' | 'order'
  modelId: string
  title: string
  body: string
}

/** The warnings in a forecast, the products to order now first: at most one 'order' and one 'short' a job, a product. */
export function shortageWarnings(list: readonly Shortage[], today: string): ShortageWarning[] {
  const out: ShortageWarning[] = []
  for (const s of list) {
    if (s.short <= 0) continue
    const name = s.model?.name ?? 'A product'
    const held = s.jobs.filter((j) => j.hold === 'held')
    const draft = s.drafts.length > 0 ? ' A sub-hire for it is still a draft.' : ''
    if (s.orderBy <= today) {
      const on = `${held[0]?.name ?? 'a job'}${held.length > 1 ? ` and ${plural(held.length - 1, 'other job')}` : ''}`
      out.push({
        key: `order:${s.modelId}:${s.orderBy}`,
        kind: 'order',
        modelId: s.modelId,
        title: `Order ${s.short} × ${name} now`,
        body: `${s.orderBy === today ? 'Today is the day to order by' : `The day to order by was ${dayLabel(s.orderBy, today)}`}: short from ${dayLabel(s.first, today)}, for ${on}.${draft}`,
      })
    }
    for (const j of held) {
      const by = addDays(j.day, -s.notice)
      out.push({
        key: `short:${s.modelId}:${j.jobId}`,
        kind: 'short',
        modelId: s.modelId,
        title: `${j.name} is short of ${name}`,
        body: `Short from ${dayLabel(j.day, today)}: ${by <= today ? 'order now' : `order by ${dayLabel(by, today)}`}.${draft}`,
      })
    }
  }
  return out.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'order' ? -1 : 1))
}

/** Stock › Shortages' order and filters: soonest to order first, all of it unless asked otherwise. */
const orderFirst = (a: Shortage, b: Shortage) =>
  SHORTAGE_GROUPS.indexOf(a.group) - SHORTAGE_GROUPS.indexOf(b.group) || a.orderBy.localeCompare(b.orderBy) || byName(a.model?.name ?? '', b.model?.name ?? '')
export const SHORTAGE_SORTS: readonly ListSort<Shortage>[] = [
  { key: 'order', label: 'Soonest to order first', compare: orderFirst },
  { key: 'most', label: 'Most short first', compare: (a, b) => Math.max(b.short, b.ifPencilled) - Math.max(a.short, a.ifPencilled) || orderFirst(a, b) },
  { key: 'name', label: 'Product, A to Z', compare: (a, b) => byName(a.model?.name ?? '', b.model?.name ?? '') || orderFirst(a, b) },
]
export const SHORTAGE_FILTERS: readonly ListFilter<Shortage>[] = [
  {
    key: 'group',
    label: 'When to order',
    any: 'Any time',
    options: SHORTAGE_GROUPS.map((g) => ({ key: g, label: SHORTAGE_GROUP_LABELS[g], test: (s: Shortage) => s.group === g })),
  },
  {
    key: 'department',
    label: 'Department',
    any: 'Every department',
    options: DEPARTMENTS.map((d) => ({ key: d, label: DEPARTMENT_LABELS[d], test: (s: Shortage) => s.model?.department === d })),
  },
]

/** Who each product was last hired in from: the latest job's kit or sub-hire over several shows that names one. */
function lastSuppliers(lines: readonly KitLineView[], orders: readonly ShortageOrder[]): Map<string, string> {
  const when = new Map<string, { day: string; name: string }>()
  const note = (modelId: string, day: string, name: string) => {
    const was = when.get(modelId)
    if (name.trim() && (!was || day >= was.day)) when.set(modelId, { day, name: name.trim() })
  }
  for (const l of lines) if (l.subhireQty > 0 && l.supplier.trim()) note(l.modelId, l.span?.start ?? '', l.supplier)
  for (const o of orders) if (o.status !== 'cancelled') for (const x of o.lines) note(x.modelId, o.inDay ?? '', o.supplier)
  return new Map([...when].map(([id, w]) => [id, w.name]))
}

/**
 * How much more to subhire on each job's line so the product is short on no day (ADR 0281): on the worst day, the job
 * booked to start last takes as much as it can, then the next worst day, until none is short. So kit already ours goes
 * to the jobs first in, and no more is hired in than the worst day needs.
 */
function coverOf(lines: readonly KitLineView[], days: ReadonlyMap<string, Day>, have: (d: string) => number) {
  const add = new Map<string, number>()
  const left = (l: KitLineView) => l.own - (add.get(l.id) ?? 0)
  const lastIn = (a: KitLineView, b: KitLineView) =>
    (b.span?.start ?? '').localeCompare(a.span?.start ?? '') || (a.job?.name ?? '').localeCompare(b.job?.name ?? '') || a.id.localeCompare(b.id)
  for (let guard = 0; guard < 1000; guard++) {
    let worst: string | undefined
    let most = 0
    for (const [d, x] of days) {
      const out = x.lines.filter((l) => l.hold === 'held').reduce((n, l) => n + left(l), 0)
      const s = out - have(d)
      if (s > most || (s === most && s > 0 && worst !== undefined && d < worst)) [most, worst] = [s, d]
    }
    if (!worst || most <= 0) break
    const take = days
      .get(worst)!
      .lines.filter((l) => l.hold === 'held' && left(l) > 0)
      .sort(lastIn)[0]
    if (!take) break
    add.set(take.id, (add.get(take.id) ?? 0) + Math.min(most, left(take)))
  }
  return lines.filter((l) => add.has(l.id)).map((l) => ({ lineId: l.id, jobId: l.projectId, add: add.get(l.id)! }))
}
