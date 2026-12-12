import type { CommandArgs, Mutation } from '../commands.ts'
import { MAX_NUMBER, numberText, numberValue, runNumber, type LabelEntities, type LabelRun } from '../labels.ts'
import { readCode } from '../stock.ts'
import type { WarehouseView } from './stock-view.ts'

/**
 * Labels (ADR 0015) on a device: the numbers set aside for printing, with
 * this person's own waiting changes laid over them, how many of each run's
 * labels are on items so far, and the next free number as far as this
 * device knows. A cancelled run is off the list, but its numbers still
 * count as set aside, since they're never given out again.
 */

export interface LabelRunView extends LabelRun {
  pending: boolean
  /** How many of its labels, from the first, have been printed (see LabelRun). */
  printed: number
  /** "SH-000101" or "0123-001", or empty until the server has set the numbers aside. */
  firstNumber: string
  /** "SH-000600", or empty as above. */
  lastNumber: string
  /** How many of its numbers are on items, or were before a new label replaced them. */
  used: number
}

export interface LabelsView {
  /** Newest first; ones waiting to be set aside at the top. Not the cancelled ones. */
  runs: LabelRunView[]
  /** The next free number as far as this device knows: one after the highest used or set aside, cancelled runs too. The server has the last word. Empty once all are used. */
  next: string
  /** The run on the list a number was set aside in, if any. */
  runOf(number: string): LabelRunView | undefined
}

type Tables = { [E in keyof LabelEntities]: Record<string, LabelEntities[E]> }

export function labelsView(
  entities: Partial<Tables>,
  outbox: readonly (Mutation & { appliedSeq?: number })[],
  cursor: number,
  warehouse: WarehouseView
): LabelsView {
  const runs = new Map<string, LabelRun & { pending: boolean; printed: number }>()
  // Runs saved before audit finding 19 have no cancelled flag yet, and before ADR 0195 no product.
  for (const r of Object.values(entities.labelRun ?? {}))
    runs.set(r.id, { ...r, cancelled: r.cancelled ?? false, modelId: r.modelId ?? null, prefix: r.prefix ?? '', printed: r.printed ?? 0, pending: false })
  for (const m of outbox) {
    if (m.appliedSeq !== undefined && m.appliedSeq <= cursor) continue
    if (m.name === 'labels.reserve') {
      const a = m.args as CommandArgs<'labels.reserve'>
      if (!runs.has(a.id)) runs.set(a.id, { ...a, first: null, createdAt: m.createdAt, cancelled: false, modelId: a.modelId ?? null, prefix: '', printed: 0, pending: true })
    } else if (m.name === 'labels.update') {
      const a = m.args as CommandArgs<'labels.update'>
      const found = runs.get(a.id)
      if (found) runs.set(a.id, { ...found, name: a.name ?? found.name, notes: a.notes ?? found.notes, pending: true })
    } else if (m.name === 'labels.printed') {
      const a = m.args as CommandArgs<'labels.printed'>
      const found = runs.get(a.id)
      if (found) runs.set(a.id, { ...found, printed: Math.max(found.printed ?? 0, Math.min(a.upTo, found.count)), pending: true })
    } else if (m.name === 'labels.cancel') {
      const found = runs.get((m.args as CommandArgs<'labels.cancel'>).id)
      if (found) runs.set(found.id, { ...found, cancelled: true, pending: true })
    }
  }

  // A cancelled run's numbers are never given out again, so they still raise the next free number.
  let highest = 0
  for (const r of runs.values()) if (r.first !== null && !r.prefix) highest = Math.max(highest, r.first + r.count - 1)

  const views: LabelRunView[] = [...runs.values()]
    .filter((r) => !r.cancelled)
    .map((r) => ({
      ...r,
      firstNumber: r.first === null ? '' : runNumber(r, 0),
      lastNumber: r.first === null ? '' : runNumber(r, r.count - 1),
      used: 0,
    }))
  const placed = views.filter((r) => r.first !== null && !r.prefix).sort((a, b) => a.first! - b.first!)
  /** A product's runs (ADR 0195), by the product's part of their codes. */
  const coded = new Map<string, LabelRunView[]>()
  for (const r of views) if (r.first !== null && r.prefix) coded.set(r.prefix, [...(coded.get(r.prefix) ?? []), r])
  const codedRunOf = (number: string) => {
    const c = readCode(number)
    return c && coded.get(c.prefix)?.find((r) => c.item >= r.first! && c.item < r.first! + r.count)
  }
  /** The run holding a number: runs never overlap, so the last one starting at or before it. */
  const runAt = (n: number) => {
    let lo = 0
    let hi = placed.length - 1
    let found: LabelRunView | undefined
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (placed[mid]!.first! <= n) {
        found = placed[mid]
        lo = mid + 1
      } else hi = mid - 1
    }
    return found && n < found.first! + found.count ? found : undefined
  }

  for (const number of warehouse.byNumber.keys()) {
    if (readCode(number)) {
      const run = codedRunOf(number)
      if (run) run.used++
      continue
    }
    const n = numberValue(number)
    highest = Math.max(highest, n)
    const run = runAt(n)
    if (run) run.used++
  }

  return {
    runs: views.sort((a, b) => Number(b.pending) - Number(a.pending) || b.createdAt.localeCompare(a.createdAt) || (b.first ?? 0) - (a.first ?? 0) || a.id.localeCompare(b.id)),
    next: highest < MAX_NUMBER ? numberText(highest + 1) : '',
    runOf: (number: string) => (readCode(number) ? codedRunOf(number) : runAt(numberValue(number))),
  }
}
