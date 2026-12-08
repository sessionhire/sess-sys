/**
 * Damage and loss on a job (ADR 0252): the kit that came back from a job
 * damaged, or didn't come back, set out for the client as a statement. It's
 * read from the faults reported against the job (ADR 0018) and each
 * product's value of one, the cost to replace it; nothing is stored, so the
 * statement is always what the faults say now.
 *
 * A report that turned out wrong isn't on it: damage found not faulty, or
 * missing kit that was found. An item reported missing twice (two phones,
 * or two taps) is one loss, as the repair list counts it.
 */
import type { FaultKind, FaultOutcome } from './faults.ts'

/** What the statement needs of a fault, with its item's number and its product's name and value. */
export interface DamageFault {
  id: string
  kind: FaultKind
  assetId: string | null
  /** The item's number, such as AUD-0123-004; null for counted kit. */
  number: string | null
  /** The product's name as the stock list shows it. */
  name: string
  qty: number
  /** What's wrong, or where it was last seen. */
  note: string
  outcome: FaultOutcome | null
  at: string
  /** What one of the product costs to replace; null when the stock list has no value for it. */
  valueCents: number | null
}

export interface DamageLine {
  faultId: string
  kind: FaultKind
  /** "AUD-0123-004 d&b Y10P" for an item, the product's name for counted kit (how many is `qty`). */
  what: string
  qty: number
  note: string
  /** Where it stands, in the client's words: "Damaged, repaired", "Lost". */
  state: string
  /** What one costs to replace, and the line's (that times how many); null with no value on the stock list. */
  valueOfOneCents: number | null
  valueCents: number | null
  /** When it was reported. */
  at: string
}

export interface Damage {
  /** Oldest first, as it came back: damage, then what's missing. */
  lines: DamageLine[]
  /** What the lines with a value come to. */
  valuedCents: number
  /** How many lines have no value on the stock list, so aren't in `valuedCents`. */
  unvalued: number
}

/** Where a fault stands, said for the client rather than the warehouse. */
export function damageState(kind: FaultKind, outcome: FaultOutcome | null): string {
  if (kind === 'missing') return outcome === 'written-off' ? 'Lost' : 'Not returned'
  if (outcome === 'fixed') return 'Damaged, repaired'
  if (outcome === 'written-off') return 'Damaged beyond repair'
  return 'Damaged'
}

/** Reports that were wrong: nothing for the client to hear about. */
const WRONG: readonly (FaultOutcome | null)[] = ['not-faulty', 'found']

/** A job's damage and loss from its faults; undefined when there's none. */
export function damageOf(faults: readonly DamageFault[]): Damage | undefined {
  const kept = faults.filter((f) => !WRONG.includes(f.outcome)).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
  const missingItems = new Set<string>()
  const lines: DamageLine[] = []
  for (const f of kept) {
    if (f.kind === 'missing' && f.assetId) {
      if (missingItems.has(f.assetId)) continue
      missingItems.add(f.assetId)
    }
    const qty = f.assetId ? 1 : f.qty
    lines.push({
      faultId: f.id,
      kind: f.kind,
      what: f.assetId ? [f.number, f.name].filter(Boolean).join(' ') : f.name,
      qty,
      note: f.note.trim(),
      state: damageState(f.kind, f.outcome),
      valueOfOneCents: f.valueCents,
      valueCents: f.valueCents === null ? null : f.valueCents * qty,
      at: f.at,
    })
  }
  if (!lines.length) return undefined
  // Damage first, then what's missing, each oldest first: the order kit is checked back in.
  lines.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'damaged' ? -1 : 1))
  return {
    lines,
    valuedCents: lines.reduce((s, l) => s + (l.valueCents ?? 0), 0),
    unvalued: lines.filter((l) => l.valueCents === null).length,
  }
}

/** "Damage and loss - Nissan launch.pdf": the file as the client saves it, in characters every system takes. */
export function damageFileName(jobName: string): string {
  const safe =
    jobName
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .replace(/[^\w .()&'-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60) || 'job'
  return `Damage and loss - ${safe}.pdf`
}
