import { yearBefore } from './earnings.ts'
import type { ListFilter, ListSort } from './lists.ts'

/**
 * Buy or sub-hire (ADR 0283; idea B4 of the gap analysis of 6 December 2026): for each product we hire in, how often
 * and how much, set beside what buying enough of our own would cost, with a plain piece of advice. Worked out from
 * what we hired in: Current RMS's orders back to 2021 (the lines it marks as sub-rent, with what the client was
 * charged for them) and, here, the jobs' kit hired in and the orders to suppliers with what we agreed to pay
 * (ADR 0254). What we paid is only known from the app's own orders; before them, and for a job here with no price
 * agreed yet (ADR 0370), what the client was charged for the hired-in kit is the most it can have cost us, and is said
 * as that.
 */

/** One product hired in for one job, or on one sub-hire over several shows. */
export interface HiredInHire {
  modelId: string
  /** "rms:123", a job's id, or "order:<id>" for a sub-hire over several shows. */
  job: string
  /** The job's first day, or the day the kit came in. */
  on: string | null
  qty: number
  /** What the client was charged for it hired in, before VAT, where known. */
  chargedCents?: number
  /** What we agreed to pay the supplier for it; null while no price is agreed: an order not priced yet, or kit hired in on a job with no order (ADR 0370). */
  paidCents?: number | null
}

/** A product's hiring in, all told and in the last twelve months. */
export interface HiredInProduct {
  modelId: string
  /** All told: jobs, pieces hired in, and the last time. */
  jobs: number
  units: number
  last: string | null
  year: {
    jobs: number
    units: number
    /** The most hired in for one job. */
    peak: number
    chargedCents: number
    paidCents: number
    /**
     * Of what was charged, the part for hires we have no agreed price for (audit of 22 December 2026, finding 13): the
     * most those can have cost us, counted beside what we paid for the rest. Left out by a sum from before it.
     */
    restCents?: number
    /** Hires in the year with no agreed price yet: an order not priced, or a job's kit hired in with no order at all (ADR 0370). */
    unpriced: number
  }
}

export interface HiredInSums {
  products: HiredInProduct[]
  /** The first day any of it is from. */
  since: string | null
  today: string
}

/** Each product's hiring in, from the hires, a job counted once a product: the most of its hires' pieces, every price added. */
export function hiredInSums(hires: readonly HiredInHire[], today: string): HiredInSums {
  const from = yearBefore(today)
  const byJob = new Map<string, HiredInHire & { priced: boolean; unpriced: boolean }>()
  for (const h of hires) {
    const k = `${h.modelId}\u0000${h.job}`
    const was = byJob.get(k) ?? { modelId: h.modelId, job: h.job, on: h.on, qty: 0, chargedCents: 0, paidCents: 0, priced: false, unpriced: false }
    was.qty = Math.max(was.qty, h.qty)
    if (h.on && (!was.on || h.on < was.on)) was.on = h.on
    was.chargedCents! += h.chargedCents ?? 0
    if (typeof h.paidCents === 'number') {
      was.paidCents! += h.paidCents
      was.priced = true
    } else if (h.paidCents === null) was.unpriced = true
    byJob.set(k, was)
  }
  const products = new Map<string, HiredInProduct>()
  let since: string | null = null
  for (const h of byJob.values()) {
    if (h.on && h.on > today) continue
    if (h.on && (!since || h.on < since)) since = h.on
    const p = products.get(h.modelId) ?? {
      modelId: h.modelId,
      jobs: 0,
      units: 0,
      last: null,
      year: { jobs: 0, units: 0, peak: 0, chargedCents: 0, paidCents: 0, restCents: 0, unpriced: 0 },
    }
    p.jobs++
    p.units += h.qty
    if (h.on && (!p.last || h.on > p.last)) p.last = h.on
    if (h.on && h.on > from) {
      p.year.jobs++
      p.year.units += h.qty
      p.year.peak = Math.max(p.year.peak, h.qty)
      p.year.chargedCents += Math.round(h.chargedCents ?? 0)
      p.year.paidCents += h.paidCents ?? 0
      if (!h.priced) p.year.restCents = (p.year.restCents ?? 0) + Math.round(h.chargedCents ?? 0)
      if (h.unpriced && !h.priced) p.year.unpriced++
    }
    products.set(h.modelId, p)
  }
  return { products: [...products.values()].sort((a, b) => b.year.jobs - a.year.jobs || b.jobs - a.jobs || a.modelId.localeCompare(b.modelId)), since, today }
}

/** What a year's hiring in is counted from: what we paid, what clients were charged (the most it can have cost), or some of each. */
export type HireBasis = 'paid' | 'charged' | 'both'

export type HireAdvice = 'buy' | 'weigh' | 'hire' | 'value'

export const HIRE_ADVICE: readonly HireAdvice[] = ['buy', 'weigh', 'hire', 'value']

export const HIRE_ADVICE_LABELS: Record<HireAdvice, string> = {
  buy: 'Worth buying',
  weigh: 'Worth weighing up',
  hire: 'Keep hiring in',
  value: 'Needs its value to compare',
}

/** Paying for itself within this many months is worth buying; within the longer, worth weighing up. */
export const BUY_WITHIN_MONTHS = 12
export const WEIGH_WITHIN_MONTHS = 36
/** Hired in this often in a year is worth weighing up, whatever it cost: each is a phone call and a van run. */
export const OFTEN_JOBS = 6

export interface HireAdvised {
  advice: HireAdvice
  /** How many to buy: the most hired in for one job in the year, or the most short ahead. */
  buy: number
  /** What buying them would cost, from the replacement value; undefined without one. */
  buyCents: number | undefined
  /**
   * A year's hiring in: what we paid where a price was agreed, and for every other hire what the client was charged, which
   * is the most it can have cost. Both are counted (finding 13): once one order had a price, only the priced hires were,
   * so four hires at €500 read as one at €50.
   */
  yearCents: number
  basis: HireBasis | undefined
  /** Of `yearCents`, what we paid; the rest is what clients were charged. */
  paidCents: number
  /** How long buying would take to pay for itself at the year's rate. */
  months: number | undefined
}

/** The advice for one product: buy, weigh it up, keep hiring in, or say its value so it can be compared. */
export function buyOrHire(
  p: Pick<HiredInProduct, 'year'> | undefined,
  { valueCents, short = 0 }: { valueCents: number | null | undefined; short?: number },
): HireAdvised {
  const year = p?.year ?? { jobs: 0, units: 0, peak: 0, chargedCents: 0, paidCents: 0, unpriced: 0 }
  const buy = Math.max(year.peak, short, 1)
  // With nothing paid, everything charged is the most it can have cost; with some paid, only the hires that have no price.
  const rest = year.paidCents > 0 ? (year.restCents ?? 0) : year.chargedCents
  const basis: HireBasis | undefined = year.paidCents > 0 ? (rest > 0 ? 'both' : 'paid') : rest > 0 ? 'charged' : undefined
  const paidCents = year.paidCents
  const yearCents = paidCents + rest
  if (!valueCents) return { advice: 'value', buy, buyCents: undefined, yearCents, basis, paidCents, months: undefined }
  const buyCents = valueCents * buy
  const months = yearCents > 0 ? Math.max(1, Math.ceil((buyCents / yearCents) * 12)) : undefined
  // Said "at best" when any of it is from what the client was charged: what we paid can only have been less, so it pays back
  // slower, and it's worth buying only on what we know we paid.
  const advice: HireAdvice =
    months !== undefined && months <= BUY_WITHIN_MONTHS && basis === 'paid'
      ? 'buy'
      : (months !== undefined && months <= WEIGH_WITHIN_MONTHS) || year.jobs >= OFTEN_JOBS
        ? 'weigh'
        : 'hire'
  return { advice, buy, buyCents, yearCents, basis, paidCents, months }
}

/** A row of Stock › Buy or hire: the product's hiring in, what's short ahead, and the advice. */
export interface BuyOrHireRow {
  modelId: string
  name: string
  department: string | undefined
  hired: HiredInProduct | undefined
  /** The most short ahead on jobs that hold their kit (ADR 0280), and on how many jobs. */
  short: number
  shortJobs: number
  owned: number
  advised: HireAdvised
}

const order = (a: BuyOrHireRow, b: BuyOrHireRow) =>
  HIRE_ADVICE.indexOf(a.advised.advice) - HIRE_ADVICE.indexOf(b.advised.advice) ||
  (a.advised.months ?? Infinity) - (b.advised.months ?? Infinity) ||
  (b.hired?.year.jobs ?? 0) - (a.hired?.year.jobs ?? 0) ||
  a.name.localeCompare(b.name)

export const BUY_OR_HIRE_SORTS: readonly ListSort<BuyOrHireRow>[] = [
  { key: 'advice', label: 'Most worth buying first', compare: order },
  { key: 'often', label: 'Hired in most often first', compare: (a, b) => (b.hired?.year.jobs ?? 0) - (a.hired?.year.jobs ?? 0) || order(a, b) },
  { key: 'name', label: 'Product, A to Z', compare: (a, b) => a.name.localeCompare(b.name) || order(a, b) },
]

export const BUY_OR_HIRE_FILTERS: readonly ListFilter<BuyOrHireRow>[] = [
  {
    key: 'advice',
    label: 'Advice',
    any: 'Any advice',
    options: HIRE_ADVICE.map((a) => ({ key: a, label: HIRE_ADVICE_LABELS[a], test: (r: BuyOrHireRow) => r.advised.advice === a })),
  },
]
