import { eachDay } from '../crew.ts'
import { setsOf } from './kit-sets.ts'
import { kitFromQuote, kitWants, type KitToAdd } from './quote-kit.ts'

/**
 * The quote is the job's plan (ADR 0126; audit of the quote flow, 8 November 2026, findings 4, 8 and 9): its kit is the
 * job's kit, pencilled while it's quoted; its crew lines are the calls the job will need; and a line's days are the days
 * the job works, not every day from its first to its last.
 */

/** The note on a kit line the quote put on the job's list, which the quote may take back while the job isn't confirmed. */
export const FROM_THE_QUOTE = 'From the quote'

/**
 * The days a job works: each day of its phases, counted once, so the week between a build and a show isn't charged.
 * The days from its first to its last for a job whose phases cover them all, and 1 for a job with no days yet.
 */
export function workDays(job: { phases: readonly { start: string; end: string }[]; span?: { start: string; end: string } }): number {
  const days = new Set<string>()
  for (const p of job.phases) if (p.start <= p.end) for (const d of eachDay(p.start, p.end)) days.add(d)
  if (days.size) return days.size
  return job.span ? Math.max(1, eachDay(job.span.start, job.span.end).length) : 1
}

type QuoteKitLine = { id?: string; kind: string; what?: string; screen?: unknown; accessory?: number; modelId?: string | null; qty: number; subhireQty?: number; supplier?: string; packageId?: string; under?: string | null }
type JobKitLine = { id: string; modelId: string; qty: number; subhireQty: number; phaseId: string | null; notes: string; supplier?: string; under?: string | null; package?: string }

/** A line the quote put on the kit list: for the whole job, noted as the quote's. */
const fromQuote = (k: JobKitLine) => k.phaseId === null && k.notes === FROM_THE_QUOTE

/**
 * A product the quote put on the kit list more than once, as one line (Kormac, 2 December 2026): a quote line made 1 and
 * then 20 put on a line of 1 and then another of 19, and the kit card and pick list read "1 × Absen Data Link" with
 * "19 × Absen Data Link" under it. The oldest of each product's quote lines (same supplier) takes the others' counts, and
 * the others come off. Scans and counts out are kept by product, not by line, so nothing picked is lost.
 */
export function quoteLinesToFold(kit: readonly JobKitLine[]): { change: { id: string; qty: number; subhireQty: number }[]; remove: string[] } {
  const groups = new Map<string, JobKitLine[]>()
  // One in a package and one on its own are two lines (ADR 0310).
  for (const [k, set] of setsOf(kit)) {
    const key = `${k.modelId} ${k.supplier ?? ''} ${set}`
    if (fromQuote(k)) groups.set(key, [...(groups.get(key) ?? []), k])
  }
  const change: { id: string; qty: number; subhireQty: number }[] = []
  const remove: string[] = []
  for (const list of groups.values()) {
    if (list.length < 2) continue
    const [keep, ...rest] = [...list].sort((a, b) => a.id.localeCompare(b.id))
    change.push({ id: keep!.id, qty: list.reduce((n, k) => n + k.qty, 0), subhireQty: list.reduce((n, k) => n + k.subhireQty, 0) })
    remove.push(...rest.map((k) => k.id))
  }
  return { change, remove }
}

/** A line the quote put on, put right: its new count, and what it's under where that changed (ADR 0310). */
export interface KitToChange {
  id: string
  qty: number
  subhireQty: number
  /** The set it goes to: its package's name, or the product it goes with; neither for on its own. */
  to?: { package?: string; with?: string }
}

/** What to do to a job's kit list for it to hold what its draft quote wants. */
export interface KitToMatch {
  /** Products the quote wants more of than the list has, each to go on as a line of its own. */
  add: KitToAdd[]
  /** Lines the quote put on that it now wants more or fewer of, or has under something else. */
  change: KitToChange[]
  /** Lines the quote put on that it no longer wants at all. */
  remove: string[]
}

/**
 * How a job's kit list follows its draft quote while the job is pencilled in: whatever the quote wants that the list
 * hasn't got goes on (as `kitFromQuote` finds it), and where the list has more than the quote wants, only the lines the
 * quote put there (noted "From the quote", for the whole job) come down, those under something the quote has fewer in
 * first, then newest first by id, so kit the warehouse added or changed by hand is never taken off. A product the quote
 * has in one place only is put there on the list too, so a package renamed on the quote is renamed on the list.
 */
export function kitToMatch(
  lines: readonly QuoteKitLine[],
  packageItems: (packageId: string) => readonly { modelId: string; qty: number }[] | undefined,
  kit: readonly JobKitLine[]
): KitToMatch {
  const sets = setsOf(kit)
  const wants = kitWants(lines, packageItems)
  const wantsOf = (modelId: string) => wants.filter((w) => w.modelId === modelId)
  const change = new Map<string, KitToChange>()
  const add: KitToAdd[] = []
  // More of a product the quote already put on goes on that line, not a new one beside it (Kormac, 2 December 2026).
  for (const a of kitFromQuote(lines, packageItems, kit)) {
    const places = wantsOf(a.modelId)
    const set = places.find((w) => w.package === a.package && w.with === a.with)!.set
    const ours = kit
      .filter((k) => fromQuote(k) && k.modelId === a.modelId && (k.supplier ?? '') === a.supplier && (places.length === 1 || sets.get(k) === set))
      .sort((x, y) => Number(sets.get(y) === set) - Number(sets.get(x) === set) || x.id.localeCompare(y.id))[0]
    if (ours) change.set(ours.id, { id: ours.id, qty: ours.qty + a.qty, subhireQty: ours.subhireQty + a.subhireQty })
    else add.push(a)
  }
  const remove = new Set<string>()
  const byModel = new Map<string, JobKitLine[]>()
  for (const k of kit) byModel.set(k.modelId, [...(byModel.get(k.modelId) ?? []), k])
  for (const [modelId, list] of byModel) {
    const places = wantsOf(modelId)
    let over = list.reduce((n, k) => n + k.qty, 0) - places.reduce((n, w) => n + w.qty, 0)
    const ours = list.filter(fromQuote).sort((a, b) => b.id.localeCompare(a.id))
    const left = new Map(ours.map((k) => [k, k.qty]))
    const take = (k: JobKitLine, most: number) => {
      const less = Math.min(over, left.get(k)!, most)
      if (less <= 0) return 0
      over -= less
      left.set(k, left.get(k)! - less)
      return less
    }
    const surplus = new Map<string, number>()
    for (const k of list) surplus.set(sets.get(k)!, (surplus.get(sets.get(k)!) ?? 0) + k.qty)
    for (const w of places) if (surplus.has(w.set)) surplus.set(w.set, surplus.get(w.set)! - w.qty)
    for (const k of ours) surplus.set(sets.get(k)!, surplus.get(sets.get(k)!)! - take(k, surplus.get(sets.get(k)!)!))
    for (const k of ours) take(k, Infinity)
    for (const k of ours) {
      const qty = left.get(k)!
      if (qty === 0) remove.add(k.id)
      else if (qty < k.qty) change.set(k.id, { id: k.id, qty, subhireQty: Math.min(k.subhireQty, qty) })
      const only = places.length === 1 ? places[0]! : undefined
      if (qty > 0 && only && sets.get(k) !== only.set) {
        const to = { ...(only.package ? { package: only.package } : {}), ...(only.with ? { with: only.with } : {}) }
        change.set(k.id, { id: k.id, qty, subhireQty: Math.min(k.subhireQty, qty), ...change.get(k.id), to })
      }
    }
  }
  return { add, change: [...change.values()], remove: [...remove] }
}

/** A role the quote has crew for that the job hasn't asked for yet, and how many more. */
export interface CallToMake {
  role: string
  needed: number
}

/**
 * The crew on a quote that the job's calls don't cover yet (finding 8): each role on its crew lines, by name in any case,
 * against the job's calls for that role that aren't cancelled. Only ever more, as with kit: a call the office made bigger
 * or for another role stays as it is.
 *
 * A quote built from the job names a call's line "Rigger (Load in)" and keeps the call's id on it, so such a line counts against
 * that call, and a call is known by "role (phase)" as well as its role; else one made from the job looked not asked for yet
 * beside itself (ADR 0140, part 5).
 */
export function callsFromQuote(
  lines: readonly { kind: string; what: string; qty: number; extra?: unknown; ref?: string | null }[],
  calls: readonly { id?: string; role: string; phase?: string; needed: number; status: string }[]
): CallToMake[] {
  const key = (s: string) => s.trim().toLowerCase()
  const live = calls.filter((c) => c.status !== 'cancelled')
  const ids = new Set(calls.flatMap((c) => (c.id ? [c.id] : [])))
  const named = (c: (typeof calls)[number]) => [key(c.role), ...(c.phase?.trim() ? [key(`${c.role} (${c.phase})`)] : [])]
  const wanted = new Map<string, CallToMake>()
  for (const l of lines) {
    // Built from a call the job has, cancelled or not: that call is its answer, as the quote's own "since" says when it changes.
    if (l.kind !== 'crew' || l.extra || !l.what.trim() || l.qty <= 0 || (l.ref && ids.has(l.ref))) continue
    const found = wanted.get(key(l.what))
    if (found) found.needed += Math.ceil(l.qty)
    else wanted.set(key(l.what), { role: l.what.trim(), needed: Math.ceil(l.qty) })
  }
  const out: CallToMake[] = []
  for (const [k, w] of wanted) {
    const have = live.filter((c) => named(c).includes(k)).reduce((n, c) => n + c.needed, 0)
    if (w.needed > have) out.push({ role: w.role, needed: Math.min(100, w.needed - have) })
  }
  return out
}

/**
 * What a job's quote charges a day for a crew call's role (ADR 0167): the line built from the call, else one named for its
 * role, with or without its phase. Undefined when the quote has no such line. It's what the client pays, before any discount.
 */
export function quotedRateFor(
  lines: readonly { kind: string; what: string; unitCents: number; extra?: unknown; ref?: string | null; words?: unknown }[],
  call: { id: string; role: string; phase?: string }
): number | undefined {
  const key = (s: string) => s.trim().toLowerCase()
  const crew = lines.filter((l) => l.kind === 'crew' && !l.extra && !l.words)
  const names = [key(call.role), ...(call.phase?.trim() ? [key(`${call.role} (${call.phase})`)] : [])]
  return (crew.find((l) => l.ref === call.id) ?? crew.find((l) => names.includes(key(l.what))))?.unitCents
}
