/**
 * Load weight (ADR 0251): what a job's kit weighs, for the van. It adds up
 * each line's product weight times how many, a rack with the kit built into
 * it, on the day the most of it is out at once. A product with no weight
 * isn't guessed at: it's counted apart, so the figure is said as at least
 * that much and the office can see which products to weigh.
 */
import { dayLabel, eachDay } from './crew-days.ts'
import { namesInWords } from './reach.ts'

/** What a line of kit needs to be weighed. */
export interface LoadLine {
  modelId: string
  qty: number
  /** The line's days; undefined when it has none yet, so it's counted on every day. */
  span: { start: string; end: string } | undefined
}

/** What one of a product weighs, and how many things in one have no weight (a rack's case and the kit in it). */
export interface OneWeighs {
  name: string
  kg: number
  missing: number
}

/** A product on the load with no weight, or a rack with some of its kit unweighed. */
export interface Unweighed {
  modelId: string
  name: string
  /** How many of it are on the load. */
  qty: number
  /** How many things with no weight that makes: for a rack, each of its parts that has none. */
  missing: number
}

export interface Load {
  /** What the weighed kit comes to, to the kilo. */
  kg: number
  /** How many things have no weight, so aren't in `kg`. */
  missing: number
  /** Which products those are, the most first. */
  unweighed: Unweighed[]
  /** How many things are on the load in all. */
  things: number
  /** The day the most is out at once, when the job's lines are out on different days; undefined when they're all out together. */
  day: string | undefined
}

/** Longer than this and a line's days are taken as a slip, not checked one by one. */
const MOST_DAYS = 400

/**
 * The load on the day the most kit is out at once: a line for one phase
 * only adds to the lines out on its days. With every line out together,
 * that's all of it. Heaviest by weight first, then by things not weighed.
 */
export function loadOf(lines: readonly LoadLine[], weighs: (modelId: string) => OneWeighs | undefined): Load | undefined {
  const known = lines.filter((l) => l.qty > 0 && weighs(l.modelId))
  if (known.length === 0) return undefined
  const days = new Set<string>()
  for (const l of known) if (l.span && l.span.start <= l.span.end) for (const d of eachDay(l.span.start, l.span.end).slice(0, MOST_DAYS)) days.add(d)
  const out = (d: string | undefined) => known.filter((l) => !d || !l.span || (l.span.start <= d && d <= l.span.end))
  // Every line is out on the same days, or none has days: one load, no day to name.
  const together = days.size === 0 || [...days].every((d) => out(d).length === known.length)
  let best: { day: string | undefined; on: LoadLine[]; load: Load } | undefined
  for (const day of together ? [undefined] : [...days].sort()) {
    const on = out(day)
    const load = weigh(on, weighs, day)
    if (!best || load.kg > best.load.kg || (load.kg === best.load.kg && load.missing > best.load.missing)) best = { day, on, load }
  }
  return best!.load
}

function weigh(lines: readonly LoadLine[], weighs: (modelId: string) => OneWeighs | undefined, day: string | undefined): Load {
  let kg = 0
  let things = 0
  const unweighed = new Map<string, Unweighed>()
  for (const l of lines) {
    const w = weighs(l.modelId)!
    kg += w.kg * l.qty
    things += l.qty
    if (w.missing > 0) {
      const u = unweighed.get(l.modelId) ?? { modelId: l.modelId, name: w.name, qty: 0, missing: 0 }
      u.qty += l.qty
      u.missing += w.missing * l.qty
      unweighed.set(l.modelId, u)
    }
  }
  const list = [...unweighed.values()].sort((a, b) => b.missing - a.missing || a.name.localeCompare(b.name))
  return { kg: Math.round(kg), missing: list.reduce((n, u) => n + u.missing, 0), unweighed: list, things, day }
}

/** "1,240 kg". */
export const kgWords = (kg: number) => `${kg.toLocaleString('en-IE')} kg`

/** A van booked on the job, as the load is set against it. */
export interface LoadVan {
  vehicleId: string
  name: string
  payloadKg: number | null
  /** The days it's booked for. */
  days: readonly string[]
}

/**
 * A load against the vans that carry it (ADR 0251, step 2): each van once,
 * their payloads added, as a load can be split between them. Undefined with
 * no van.
 */
export type VanFit = { kind: 'unknown'; vans: LoadVan[]; noPayload: LoadVan[] } | { kind: 'over' | 'fits'; vans: LoadVan[]; payloadKg: number; byKg: number }

export function vanFit(load: Pick<Load, 'kg'>, booked: readonly LoadVan[]): VanFit | undefined {
  const vans = [...new Map(booked.map((v) => [v.vehicleId, v])).values()].sort((a, b) => a.name.localeCompare(b.name))
  if (vans.length === 0) return undefined
  const noPayload = vans.filter((v) => v.payloadKg === null)
  if (noPayload.length) return { kind: 'unknown', vans, noPayload }
  const payloadKg = vans.reduce((n, v) => n + v.payloadKg!, 0)
  return load.kg > payloadKg ? { kind: 'over', vans, payloadKg, byKg: load.kg - payloadKg } : { kind: 'fits', vans, payloadKg, byKg: payloadKg - load.kg }
}

/**
 * One run (ADR 0369): the vans booked on a day, and the kit that rides with
 * them. Days with the same vans and the same kit are one run.
 */
export interface VanRun {
  /** The days it's true of, in order. */
  days: string[]
  /** What rides: its weight, and what on it has no weight. */
  load: Load
  fit: VanFit
}

/**
 * The load against the vans day by day (ADR 0369). A van carries only what
 * rides on a day it's booked, so two vans booked on different days are never
 * added together. Which kit rides which day isn't written down anywhere, so
 * it's taken from the days: a line goes out with the vans booked on the last
 * day on or before its first, and comes back with those on the first day on
 * or after its last; where no van is booked that early or that late, with the
 * nearest one booked during its days. A line with no days rides every run.
 * Runs come in day order; one where nothing riding has a weight is left out,
 * as there's nothing to set against.
 */
export function vanRuns(lines: readonly LoadLine[], weighs: (modelId: string) => OneWeighs | undefined, booked: readonly LoadVan[]): VanRun[] {
  const known = lines.filter((l) => l.qty > 0 && weighs(l.modelId))
  const vanDays = [...new Set(booked.flatMap((v) => v.days))].sort()
  if (known.length === 0 || vanDays.length === 0) return []
  const riding = new Map<string, LoadLine[]>(vanDays.map((d) => [d, []]))
  for (const l of known) {
    const span = l.span && l.span.start <= l.span.end ? l.span : undefined
    if (!span) {
      for (const d of vanDays) riding.get(d)!.push(l)
      continue
    }
    const out = vanDays.findLast((d) => d <= span.start) ?? vanDays.find((d) => d <= span.end)
    const back = vanDays.find((d) => d >= span.end) ?? vanDays.findLast((d) => d >= span.start)
    for (const d of new Set([out, back])) if (d) riding.get(d)!.push(l)
  }
  const runs = new Map<string, VanRun>()
  for (const day of vanDays) {
    const on = riding.get(day)!
    if (on.length === 0) continue
    const load = weigh(on, weighs, day)
    if (load.kg === 0) continue
    const fit = vanFit(
      load,
      booked.filter((v) => v.days.includes(day)),
    )!
    const key = [fit.vans.map((v) => `${v.vehicleId}:${v.payloadKg}`).join('|'), load.kg, load.missing].join(' ')
    const same = runs.get(key)
    if (same) same.days.push(day)
    else runs.set(key, { days: [day], load, fit })
  }
  return [...runs.values()]
}

/** The run that most wants looking at: over by the most, then a van with no payload, then the least to spare; the earlier of two alike. */
export function worstRun(runs: readonly VanRun[]): VanRun | undefined {
  const rank = (r: VanRun): [number, number] => (r.fit.kind === 'over' ? [0, -r.fit.byKg] : r.fit.kind === 'unknown' ? [1, 0] : [2, r.fit.byKg])
  return [...runs].sort((a, b) => rank(a)[0] - rank(b)[0] || rank(a)[1] - rank(b)[1])[0]
}

/** More days than this and a run names its first and how many more. */
const DAYS_NAMED = 3

/**
 * What tells one run from another, for the sentence: its days, and what
 * travels when that isn't the job's load as the card's figure gives it.
 * Undefined for a job with one run carrying that load, which needs neither.
 */
export function runNamed(run: VanRun, runs: readonly VanRun[], load: Pick<Load, 'kg' | 'missing'>, today?: string): RunNamed | undefined {
  const own = run.load.kg !== load.kg || run.load.missing !== load.missing
  if (runs.length < 2 && !own) return undefined
  const days =
    run.days.length > DAYS_NAMED
      ? `${dayLabel(run.days[0]!, today)} and ${run.days.length - 1} more days`
      : namesInWords(run.days.map((d) => dayLabel(d, today)))
  return { days, travels: own ? `${run.load.missing ? 'at least ' : ''}${kgWords(run.load.kg)}` : undefined }
}

export interface RunNamed {
  /** "Mon 11 Jan", "Mon 11 Jan and Fri 15 Jan". */
  days: string
  /** "2,300 kg" or "at least 2,300 kg", when it isn't the figure the card leads with. */
  travels: string | undefined
}

/**
 * The load against the vans in a sentence, as the job's Transport tab and the
 * pick list say it. `named` says which run it is, where the job has more than
 * one or the run isn't the job's whole load.
 */
export function vanFitWords(fit: VanFit, load: Pick<Load, 'missing'>, named?: RunNamed): string {
  const names = namesInWords(fit.vans.map((v) => v.name))
  const on = named ? ` on ${named.days}` : ''
  if (fit.kind === 'unknown') {
    const none = namesInWords(fit.noPayload.map((v) => v.name))
    return `${none} ${fit.noPayload.length === 1 ? 'has' : 'have'} no payload given, so the load${on} can't be set against ${fit.vans.length === 1 ? 'it' : 'them'}.`
  }
  const between = fit.vans.length > 1 ? ' between them' : ''
  const payload = `${names}${fit.vans.length > 1 ? ' carry' : ' carries'} ${kgWords(fit.payloadKg)}${between}`
  // "At least" already says the unweighed kit is still to come.
  const when = named?.travels ? `, when ${named.travels} travels` : ''
  if (fit.kind === 'over')
    return `Over by ${kgWords(fit.byKg)}${on}${when || (load.missing ? `${on ? ',' : ''} before the kit with no weight` : '')}: ${payload}.`
  return load.missing && !when
    ? `${payload}: ${kgWords(fit.byKg)} to spare${on} so far, with the kit that has no weight still to count.`
    : `${payload}: ${kgWords(fit.byKg)} to spare${on}${when}.`
}
