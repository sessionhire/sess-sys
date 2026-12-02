import { eachDay } from '../crew.ts'
import { kitFromQuote, type KitToAdd } from './quote-kit.ts'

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

type QuoteKitLine = { id?: string; kind: string; modelId?: string | null; qty: number; subhireQty?: number; supplier?: string; packageId?: string; under?: string | null }
type JobKitLine = { id: string; modelId: string; qty: number; subhireQty: number; phaseId: string | null; notes: string; supplier?: string }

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
  for (const k of kit) if (fromQuote(k)) groups.set(`${k.modelId} ${k.supplier ?? ''}`, [...(groups.get(`${k.modelId} ${k.supplier ?? ''}`) ?? []), k])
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

/** What to do to a job's kit list for it to hold what its draft quote wants. */
export interface KitToMatch {
  /** Products the quote wants more of than the list has, each to go on as a line of its own. */
  add: KitToAdd[]
  /** Lines the quote put on that it now wants fewer of: their new count. */
  change: { id: string; qty: number; subhireQty: number }[]
  /** Lines the quote put on that it no longer wants at all. */
  remove: string[]
}

/**
 * How a job's kit list follows its draft quote while the job is pencilled in: whatever the quote wants that the list
 * hasn't got goes on (as `kitFromQuote` finds it), and where the list has more than the quote wants, only the lines the
 * quote put there (noted "From the quote", for the whole job) come down, newest first by id, so kit the warehouse added
 * or changed by hand is never taken off.
 */
export function kitToMatch(
  lines: readonly QuoteKitLine[],
  packageItems: (packageId: string) => readonly { modelId: string; qty: number }[] | undefined,
  kit: readonly JobKitLine[]
): KitToMatch {
  // More of a product the quote already put on goes on that line, not a new one beside it (Kormac, 2 December 2026).
  const change: KitToMatch['change'] = []
  const add: KitToAdd[] = []
  for (const a of kitFromQuote(lines, packageItems, kit)) {
    const ours = kit.filter((k) => fromQuote(k) && k.modelId === a.modelId && (k.supplier ?? '') === a.supplier).sort((x, y) => x.id.localeCompare(y.id))[0]
    if (ours) change.push({ id: ours.id, qty: ours.qty + a.qty, subhireQty: ours.subhireQty + a.subhireQty })
    else add.push(a)
  }
  // What the quote wants of each product, as kitFromQuote counts it: an empty list shows all of it.
  const wanted = new Map(kitFromQuote(lines, packageItems, []).map((k) => [k.modelId, k.qty]))
  const remove: string[] = []
  const byModel = new Map<string, JobKitLine[]>()
  for (const k of kit) byModel.set(k.modelId, [...(byModel.get(k.modelId) ?? []), k])
  for (const [modelId, list] of byModel) {
    let over = list.reduce((n, k) => n + k.qty, 0) - (wanted.get(modelId) ?? 0)
    if (over <= 0) continue
    const ours = list.filter(fromQuote).sort((a, b) => b.id.localeCompare(a.id))
    for (const k of ours) {
      if (over <= 0) break
      const less = Math.min(over, k.qty)
      over -= less
      if (less === k.qty) remove.push(k.id)
      else change.push({ id: k.id, qty: k.qty - less, subhireQty: Math.min(k.subhireQty, k.qty - less) })
    }
  }
  return { add, change, remove }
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
