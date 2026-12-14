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
import { z } from 'zod'
import type { FaultKind, FaultOutcome } from './faults.ts'
import { euroCents } from './plain.ts'
import { quoteEmailSend, STANDARD_VAT } from './quotes.ts'

/**
 * What the client is asked to pay for a line (step 2, Colly, 8 December 2026: "an amount on each line"): what it costs to
 * replace, an amount the office types (a repair, say), or nothing (wear and tear, or our own fault). It asks; it isn't an
 * invoice, which stays paused.
 */
export const DAMAGE_ASKS = ['value', 'amount', 'none'] as const
export type DamageAsk = (typeof DAMAGE_ASKS)[number]
export const DAMAGE_ASK_LABELS: Record<DamageAsk, string> = { value: 'What it costs to replace', amount: 'An amount', none: 'Nothing' }

/** The office's choice for a line, kept by its fault's id: money (ADR 0042), so only the roles that see money are sent it. */
export interface DamageCharge {
  id: string
  ask: DamageAsk
  /** The amount for the whole line, when `ask` is amount. */
  cents: number | null
}
/**
 * The statement as a whole, kept by its job's id: for now only whether VAT is added to the charges (Colly, 8 December
 * 2026: "Have VAT be toggleable"). Off unless the office turns it on, since a charge for loss or damage is often
 * compensation, outside VAT, and the accountant says which; on, it's added at the standard rate.
 */
export interface DamageStatement {
  id: string
  vat: boolean
  /** The last time the statement was emailed to the client (step 3): when, to whom, and by whom; left out until it has been. */
  emailed?: DamageEmailed | null
  /**
   * Marked as sent from the office's own mail or by hand (user flows of 14 December 2026, finding 4): when, and by whom;
   * left out until someone says so. With the statement's email off, this is how the app knows the client has it.
   */
  sentOtherwise?: { at: string; by: string | null } | null
}
export interface DamageEmailed {
  at: string
  to: string[]
  by: string | null
}
export interface DamageEntities {
  damageCharge: DamageCharge
  damageStatement: DamageStatement
}

/** The rate VAT is added at, when it is: the standard rate, as a quote's lines are by default. */
export const DAMAGE_VAT_PERCENT = Number(STANDARD_VAT)

/** What the charges come to before VAT, the VAT on them (none when it's off), and the two together, each to the cent. */
export function damageSums(askedCents: number, vat: boolean): { net: number; vat: number; gross: number } {
  const v = vat ? Math.round((askedCents * DAMAGE_VAT_PERCENT) / 100) : 0
  return { net: askedCents, vat: v, gross: askedCents + v }
}

export const damageCommandSchemas = {
  /** What to ask for a line, or null to go back to what's asked by default. */
  'damage.charge': z
    .object({ id: z.string().min(1).max(64), ask: z.enum(DAMAGE_ASKS).nullable(), cents: euroCents(1_000_000_00, 'An amount').nullable() })
    .refine((c) => c.ask !== 'amount' || c.cents !== null, { message: 'How much? Type the amount to ask.' }),
  /** Whether a job's statement adds VAT to its charges. */
  'damage.vat': z.object({ projectId: z.string().min(1).max(64), on: z.boolean() }),
  /** The statement went to the client another way (their own mail, by hand), or, off, that it didn't after all. */
  'damage.sentOtherwise': z.object({ projectId: z.string().min(1).max(64), on: z.boolean() }),
  /** Whether damage statements can be emailed to clients from the operations mailbox (step 3). The office's to decide, under Admin. */
  'quoting.damageEmail': z.object({ on: z.boolean() }),
} as const

/**
 * What the office sends with the statement (step 3): the addresses, the subject and the message above the attached PDF,
 * as the quote's email is, with this press's own key, so Send pressed again after a lost signal emails the client once.
 */
export const damageEmailSend = quoteEmailSend.omit({ number: true }).extend({ key: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, 'That send has no key.') })
export type DamageEmailSend = z.infer<typeof damageEmailSend>

/** The compose box for the statement's email as it opens, filled in by the server. */
export interface DamageEmailPrefill {
  /** The client's contacts' addresses. */
  to: string[]
  subject: string
  message: string
  /** The address it goes from, once the mailbox is connected. */
  from: string | null
  /** The PDF's name as it will be attached. */
  fileName: string
  /** Whether it can go now; when not, why not, in words. */
  canSend: boolean
  why: string | null
  /** Whoever is sending, for a copy to them; null when they're the mailbox itself or not known. */
  me: string | null
}

/**
 * What's asked when the office hasn't said: what's lost or beyond repair, what it costs to replace; damage still to be
 * seen to, nothing decided yet, since it may be wear and tear or a repair whose cost isn't known.
 */
export function defaultAsk(kind: FaultKind, outcome: FaultOutcome | null): DamageAsk | null {
  return kind === 'missing' || outcome === 'written-off' ? 'value' : null
}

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
  /** The office's choice of what to ask, if it has made one. */
  charge?: Pick<DamageCharge, 'ask' | 'cents'> | null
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
  /** What's asked: the office's choice, or the default; null while nothing's decided for damage. */
  ask: DamageAsk | null
  /** Whether the office chose it, rather than it being the default. */
  chosen: boolean
  /** What the line asks the client for; null while undecided, or asked at a value the stock list doesn't have. */
  askedCents: number | null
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
  /** What the lines ask the client for, added up. */
  askedCents: number
  /** Damage with nothing decided yet: not on the total, and not asked on the statement until it is. */
  undecided: number
  /** Lines asked at what they cost to replace, with no value on the stock list to ask. */
  unpriced: number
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
    const valueCents = f.valueCents === null ? null : f.valueCents * qty
    const ask = f.charge ? f.charge.ask : defaultAsk(f.kind, f.outcome)
    lines.push({
      faultId: f.id,
      kind: f.kind,
      what: f.assetId ? [f.number, f.name].filter(Boolean).join(' ') : f.name,
      qty,
      note: f.note.trim(),
      state: damageState(f.kind, f.outcome),
      valueOfOneCents: f.valueCents,
      valueCents,
      ask,
      chosen: !!f.charge,
      askedCents: ask === 'none' ? 0 : ask === 'amount' ? (f.charge?.cents ?? 0) : ask === 'value' ? valueCents : null,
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
    askedCents: lines.reduce((s, l) => s + (l.askedCents ?? 0), 0),
    undecided: lines.filter((l) => l.ask === null).length,
    unpriced: lines.filter((l) => l.ask === 'value' && l.valueCents === null).length,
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
