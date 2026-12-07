import { nameWithLength } from './cable-colours.ts'
import { lineCents, linesUnder, quoteTotals, type QuoteLine } from './quotes.ts'

/**
 * What each product has earned from hire (ADR 0249): the jobs that went ahead, from the quotes accepted here and from
 * Current RMS's orders, each line's part of what the client was charged before VAT, added up by product and set beside
 * what it would cost to replace. Kit hired in from someone else isn't our own kit earning, so it is left out.
 *
 * A quote's total is often less than its lines come to (a discount off the whole, or a price agreed), so each line
 * takes its share of the total, in proportion. A job with a quote here and an order there is counted once, by the
 * quote here.
 */

/** One product on one job that went ahead: what it was charged, after the job's discount, before VAT. */
export interface Hire {
  modelId: string
  /** Which job, so a product on three lines of one quote is one job: "rms:123" or the job's own id. */
  job: string
  /** The job's first day, in Ireland; null where nobody said. */
  on: string | null
  cents: number
}

/** What one product has earned. */
export interface ProductEarned {
  modelId: string
  /** Before VAT, in all, and in the twelve months to today. */
  earnedCents: number
  yearCents: number
  /** The jobs it went out on, and the first and last of them. */
  jobs: number
  firstOn: string | null
  lastOn: string | null
}

export interface Earnings {
  /** Every product that has earned anything or been on a job, most earned first. */
  products: ProductEarned[]
  /** The first day any of it is from, and how many jobs in all. */
  since: string | null
  jobs: number
  /** Hire on those jobs that couldn't be tied to a product on the stock list: typed in by hand, or a name not on it. */
  unplacedCents: number
  /** The day the twelve months run to. */
  today: string
}

/** The same day a year before: the twelve months to a day start the day after it. */
export const yearBefore = (day: string) => `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`

/** Hires added up by product, most earned first, then by name's own order as given. */
export function productEarnings(hires: readonly Hire[], today: string): ProductEarned[] {
  const from = yearBefore(today)
  const by = new Map<string, ProductEarned & { seen: Set<string> }>()
  for (const h of hires) {
    let p = by.get(h.modelId)
    if (!p) by.set(h.modelId, (p = { modelId: h.modelId, earnedCents: 0, yearCents: 0, jobs: 0, firstOn: null, lastOn: null, seen: new Set() }))
    p.earnedCents += h.cents
    if (h.on && h.on > from && h.on <= today) p.yearCents += h.cents
    p.seen.add(h.job)
    if (h.on && (!p.firstOn || h.on < p.firstOn)) p.firstOn = h.on
    if (h.on && (!p.lastOn || h.on > p.lastOn)) p.lastOn = h.on
  }
  return [...by.values()]
    .map(({ seen, ...p }) => ({ ...p, earnedCents: Math.round(p.earnedCents), yearCents: Math.round(p.yearCents), jobs: seen.size }))
    .sort((a, b) => b.earnedCents - a.earnedCents || a.modelId.localeCompare(b.modelId))
}

/**
 * How many times over a product has earned what it would cost to replace all of it: what it earned over the value of
 * one times how many there are. Null with no value, or none counted, as there is nothing to set it beside.
 */
export function timesItsValue(earnedCents: number, valueCents: number | null | undefined, owned: number): number | null {
  if (!valueCents || valueCents <= 0 || owned <= 0) return null
  return earnedCents / (valueCents * owned)
}

/** "2.4 times", "0.3 times": to one place, and to none from ten up. */
export const timesWords = (times: number) => `${times >= 10 ? Math.round(times).toLocaleString('en-IE') : (Math.round(times * 10) / 10).toLocaleString('en-IE')} times`

/** A product as the names on past quotes are matched to it. */
export interface NamedProduct {
  id: string
  name: string
  aliases?: readonly string[]
  lengthM?: number | null
  colour?: string | null
}

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

/**
 * Finds the stock list's product for a name on a past quote: the name as the list shows it (with its length and
 * colour), then another name it goes by, then its bare name where only one product has it (a 5 m and a 10 m cable
 * share theirs, and neither is guessed at).
 */
export function productFinder(models: readonly NamedProduct[]): (name: string) => string | undefined {
  const by = new Map<string, string>()
  const bare = new Map<string, string[]>()
  for (const m of models) {
    const k = key(m.name)
    bare.set(k, [...(bare.get(k) ?? []), m.id])
  }
  for (const [k, ids] of bare) if (ids.length === 1) by.set(k, ids[0]!)
  for (const m of models) for (const a of m.aliases ?? []) if (!by.has(key(a))) by.set(key(a), m.id)
  for (const m of models) by.set(key(nameWithLength({ name: m.name, lengthM: m.lengthM ?? undefined, colour: m.colour ?? undefined })), m.id)
  return (name) => by.get(key(name))
}

/** One hire line of an order in Current RMS, with what its order came to. */
export interface RmsHireLine {
  opportunityId: number
  name: string
  /** The line's total before VAT, as the lines add up before any deal. */
  totalCents: number
  /** The order: what it came to after discounts, and what its lines came to before them. */
  netCents: number
  undiscountedCents: number
  on: string | null
}

/**
 * Current RMS's orders as hires. Each line's share of what the order came to: the lines there add up to the price
 * before any deal, so each is scaled by what the client was charged over that. Lines whose name is no product here
 * are added to what couldn't be placed.
 */
export function rmsHires(lines: readonly RmsHireLine[], find: (name: string) => string | undefined): { hires: Hire[]; unplacedCents: number } {
  const hires: Hire[] = []
  let unplaced = 0
  for (const l of lines) {
    const share = l.undiscountedCents > 0 ? Math.min(1, Math.max(0, l.netCents / l.undiscountedCents)) : 1
    const cents = l.totalCents * share
    const modelId = find(l.name)
    if (modelId) hires.push({ modelId, job: `rms:${l.opportunityId}`, on: l.on, cents })
    else unplaced += cents
  }
  return { hires, unplacedCents: Math.round(unplaced) }
}

type EarningLine = Pick<QuoteLine, 'id' | 'kind' | 'qty' | 'days' | 'unitCents' | 'vat' | 'per' | 'discountPct' | 'modelId' | 'under' | 'packageId' | 'subhireQty' | 'words'>

/**
 * A quote accepted here as hires. Each kit line of a product from the stock list, less the part of it hired in, takes
 * its share of the quote's total. A package priced as a whole is shared among the kit under it, by how many of each:
 * its own price says nothing of which part earned what. Kit typed in by hand, and a package with no kit listed, is
 * added to what couldn't be placed.
 */
export function quoteHires(q: { projectId: string; lines: readonly EarningLine[]; discountPct: number; agreedCents?: number | null }, on: string | null): { hires: Hire[]; unplacedCents: number } {
  const totals = quoteTotals(q)
  const share = totals.subtotal > 0 ? totals.net / totals.subtotal : 1
  const hires: Hire[] = []
  let unplaced = 0
  const own = (l: EarningLine) => (l.qty > 0 ? Math.max(0, l.qty - (l.subhireQty ?? 0)) / l.qty : 0)
  for (const l of q.lines) {
    if (l.kind !== 'kit' || l.words) continue
    const cents = lineCents(l) * share
    if (l.modelId) {
      if (cents > 0) hires.push({ modelId: l.modelId, job: q.projectId, on, cents: cents * own(l) })
      else if (!l.under) hires.push({ modelId: l.modelId, job: q.projectId, on, cents: 0 })
      continue
    }
    if (cents <= 0) continue
    const kit = l.packageId ? linesUnder(q.lines, l.id).filter((x) => x.kind === 'kit' && x.modelId && x.qty > 0) : []
    const pieces = kit.reduce((n, x) => n + x.qty, 0)
    if (!pieces) unplaced += cents
    else for (const x of kit) hires.push({ modelId: x.modelId!, job: q.projectId, on, cents: (cents * x.qty * own(x)) / pieces })
  }
  return { hires, unplacedCents: Math.round(unplaced) }
}

/** "€12,340": to the euro, as a sum over years is read. */
export const wholeEuros = (cents: number) => `€${Math.round(cents / 100).toLocaleString('en-IE')}`

/** "March 2026": the month a product last went out, as near as anyone needs. */
export function monthWords(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-IE', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/** A job a product earned on, as its page names it: a job here, or an order in Current RMS. */
export interface HireJob {
  job: string
  name: string
  client: string
  on: string | null
  /** The job here, to open; or the order in Current RMS, with its number there. */
  projectId?: string
  rmsId?: number
  number?: string
}

/** One product's earnings, for its own page (ADR 0249, step 2). */
export interface ProductEarnings {
  earned: ProductEarned
  /** By the year the job started, latest first; jobs with no day said are left out of these and counted in `earned`. */
  years: { year: string; cents: number; jobs: number }[]
  /** Each job it earned on, latest first, with what it earned there. */
  jobs: (HireJob & { cents: number })[]
  today: string
}

export function productEarned(hires: readonly Hire[], jobs: ReadonlyMap<string, HireJob>, modelId: string, today: string): ProductEarnings {
  const earned = productEarnings(hires, today)[0] ?? { modelId, earnedCents: 0, yearCents: 0, jobs: 0, firstOn: null, lastOn: null }
  const byJob = new Map<string, number>()
  for (const h of hires) byJob.set(h.job, (byJob.get(h.job) ?? 0) + h.cents)
  const list = [...byJob].map(([job, cents]) => ({ ...(jobs.get(job) ?? { job, name: '', client: '', on: hires.find((h) => h.job === job)?.on ?? null }), cents: Math.round(cents) }))
  // Latest first; a job with no day said goes last.
  list.sort((a, b) => (b.on ?? '').localeCompare(a.on ?? '') || a.job.localeCompare(b.job))
  const years = new Map<string, { year: string; cents: number; jobs: number }>()
  for (const j of list) {
    if (!j.on) continue
    const year = j.on.slice(0, 4)
    const y = years.get(year) ?? { year, cents: 0, jobs: 0 }
    y.cents += j.cents
    y.jobs++
    years.set(year, y)
  }
  return { earned, years: [...years.values()].sort((a, b) => b.year.localeCompare(a.year)), jobs: list, today }
}
