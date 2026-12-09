/**
 * Load weight (ADR 0251): what a job's kit weighs, for the van. It adds up
 * each line's product weight times how many, a rack with the kit built into
 * it, on the day the most of it is out at once. A product with no weight
 * isn't guessed at: it's counted apart, so the figure is said as at least
 * that much and the office can see which products to weigh.
 */
import { eachDay } from './crew-days.ts'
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
 * The load against the vans booked to carry it (ADR 0251, step 2): those
 * booked on the load's day, or every one when the load names no day, each
 * counted once. Their payloads are added, as a load can be split between
 * them. Undefined with no van booked.
 */
export type VanFit = { kind: 'unknown'; vans: LoadVan[]; noPayload: LoadVan[] } | { kind: 'over' | 'fits'; vans: LoadVan[]; payloadKg: number; byKg: number }

export function vanFit(load: Pick<Load, 'kg' | 'day'>, booked: readonly LoadVan[]): VanFit | undefined {
  const on = booked.filter((v) => !load.day || v.days.includes(load.day))
  const vans = [...new Map(on.map((v) => [v.vehicleId, v])).values()].sort((a, b) => a.name.localeCompare(b.name))
  if (vans.length === 0) return undefined
  const noPayload = vans.filter((v) => v.payloadKg === null)
  if (noPayload.length) return { kind: 'unknown', vans, noPayload }
  const payloadKg = vans.reduce((n, v) => n + v.payloadKg!, 0)
  return load.kg > payloadKg ? { kind: 'over', vans, payloadKg, byKg: load.kg - payloadKg } : { kind: 'fits', vans, payloadKg, byKg: payloadKg - load.kg }
}

/** The load against the vans in a sentence, as the job's Transport tab and the pick list say it. */
export function vanFitWords(fit: VanFit, load: Pick<Load, 'missing'>): string {
  const names = namesInWords(fit.vans.map((v) => v.name))
  if (fit.kind === 'unknown') {
    const none = namesInWords(fit.noPayload.map((v) => v.name))
    return `${none} ${fit.noPayload.length === 1 ? 'has' : 'have'} no payload given, so the load can't be set against ${fit.vans.length === 1 ? 'it' : 'them'}.`
  }
  const between = fit.vans.length > 1 ? ' between them' : ''
  const payload = `${names}${fit.vans.length > 1 ? ' carry' : ' carries'} ${kgWords(fit.payloadKg)}${between}`
  if (fit.kind === 'over') return `Over by ${kgWords(fit.byKg)}${load.missing ? ' before the kit with no weight' : ''}: ${payload}.`
  return load.missing
    ? `${payload}: ${kgWords(fit.byKg)} to spare so far, with the kit that has no weight still to count.`
    : `${payload}: ${kgWords(fit.byKg)} to spare.`
}
