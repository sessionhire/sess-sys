import type { Movement } from './moves.ts'

/**
 * What picks have really taken (ADR 0291), read from the scans the app already has: every item scanned out carries the
 * time on the phone that scanned it. Nobody starts or stops a clock, and nothing here is about a person: a pick is a
 * job's, whoever scanned.
 *
 * A pick's time is the time between its scans, sitting by sitting: a gap longer than twenty minutes is a break or
 * another day, and isn't counted. Its size is the number of different products scanned, as a pick list's lines are
 * products. A pick too small or too quick to say anything (under five products, under three minutes) is left out.
 */

export const PICK_BREAK_MS = 20 * 60_000
export const LEARN_FROM_PICKS = 12
const LEAST_PRODUCTS = 5
const LEAST_MINUTES = 3

export interface PickTiming {
  jobId: string
  /** Minutes of scanning, breaks left out. */
  minutes: number
  /** Different products scanned out. */
  lines: number
  /** When its last scan was. */
  at: string
}

export function pickTimings(moves: Iterable<Pick<Movement, 'id' | 'projectId' | 'direction' | 'modelId' | 'at' | 'undoes' | 'said'>>): PickTiming[] {
  const undone = new Set<string>()
  const all = [...moves]
  for (const m of all) if (m.undoes) undone.add(m.undoes)
  const byJob = new Map<string, typeof all>()
  for (const m of all) {
    // Kit said at the check back to have gone (ADR 0296) wasn't picked then: it says nothing of how long a pick takes.
    if (m.direction !== 'out' || m.undoes || m.said || undone.has(m.id)) continue
    byJob.set(m.projectId, [...(byJob.get(m.projectId) ?? []), m])
  }
  const out: PickTiming[] = []
  for (const [jobId, scans] of byJob) {
    scans.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
    let ms = 0
    for (let i = 1; i < scans.length; i++) {
      const gap = Date.parse(scans[i]!.at) - Date.parse(scans[i - 1]!.at)
      if (gap > 0 && gap <= PICK_BREAK_MS) ms += gap
    }
    const lines = new Set(scans.map((s) => s.modelId)).size
    const minutes = Math.round(ms / 60_000)
    if (lines >= LEAST_PRODUCTS && minutes >= LEAST_MINUTES) out.push({ jobId, minutes, lines, at: scans.at(-1)!.at })
  }
  return out.sort((a, b) => b.at.localeCompare(a.at) || a.jobId.localeCompare(b.jobId))
}

export interface PickLearnt {
  /** How many picks it's from: the latest few. */
  picks: number
  /** Minutes a kit line, the middle one of them, to one decimal place. */
  perLine: number
  /** That as whole minutes, at least one: what the usual time could be set to. */
  suggest: number
}

/** What the latest picks say a kit line takes; undefined until there are three to go on. */
export function learntPick(timings: readonly PickTiming[]): PickLearnt | undefined {
  const latest = timings.slice(0, LEARN_FROM_PICKS)
  if (latest.length < 3) return undefined
  const each = latest.map((t) => t.minutes / t.lines).sort((a, b) => a - b)
  const mid = each.length % 2 ? each[(each.length - 1) / 2]! : (each[each.length / 2 - 1]! + each[each.length / 2]!) / 2
  return { picks: latest.length, perLine: Math.round(mid * 10) / 10, suggest: Math.max(1, Math.round(mid)) }
}
