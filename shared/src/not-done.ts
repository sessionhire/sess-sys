import { chargeWords, DEFAULT_VALID_DAYS, money, pctWord, VAT_LABELS, type Quote, type QuoteLine } from './quotes.ts'
import type { Problem } from './sync/client-types.ts'

/**
 * The list of changes that weren't done, as a person reads it (audit, 1 January 2027). A form that saves itself sends
 * a change after every pause in typing, so one quote the server turned down was eight entries with the same words,
 * each to dismiss by hand, and none of them said what had been changed. Here the same change to the same record, turned
 * down for the same reason, is one entry; and a quote's says what it would have changed in the quote that stands.
 */

/** Changes turned down that are one thing to the person who made them. */
export interface FoldedProblem {
  /** The last of them: each save sends the whole record, so this one holds everything typed. */
  newest: Problem
  /** The first of them, for when it began. */
  oldest: Problem
  /** Every change folded in here, by its id, oldest first: dismissing the entry dismisses them all. */
  ids: string[]
}

/** What makes two refusals one: the same change, to the same record, turned down in the same words. One with no record of its own stands alone. */
function sameAs(p: Problem): string {
  const record = (p.mutation.args as { id?: unknown } | null | undefined)?.id
  if (typeof record !== 'string' || !record) return `\n${p.mutation.id}`
  return [p.mutation.name, record, p.reason.code, p.reason.message].join('\n')
}

/** `problems` as kept, oldest first, folded: each entry sits where its newest change does. */
export function foldProblems(problems: readonly Problem[]): FoldedProblem[] {
  const folded = new Map<string, FoldedProblem>()
  for (const p of problems) {
    const key = sameAs(p)
    const had = folded.get(key)
    // Taken out and put back, so it moves to the end: the newest refusal is the one to read first.
    folded.delete(key)
    folded.set(key, { newest: p, oldest: had?.oldest ?? p, ids: [...(had?.ids ?? []), p.mutation.id] })
  }
  return [...folded.values()]
}

/** As many of a quote's changes as are listed before the rest are counted. */
const MOST_CHANGES = 40

const lineSaid = (l: QuoteLine) => `${l.what}: ${chargeWords(l)}`
/** A line as the quote charges it, so one that only moved up the list isn't called changed. */
const charged = (l: QuoteLine) => [l.what, chargeWords(l), l.vat].join('\n')
const isLine = (l: unknown): l is QuoteLine => typeof l === 'object' && l !== null && typeof (l as QuoteLine).id === 'string' && typeof (l as QuoteLine).what === 'string'
const orNone = (v: unknown, say: (n: number) => string) => (typeof v === 'number' ? say(v) : 'none')

/**
 * What a save of a quote would have changed in the quote that stands, a line each, to read and to copy: the lines
 * added, changed and taken off, and the figures under them. Lines the quote works out for itself (travel, subsistence)
 * aren't anyone's typing, so they're left out; and the kit under a package comes and goes with the package's own line.
 * With no quote standing (its first save was the one turned down) every line is one added.
 */
export function quoteChanges(sent: Record<string, unknown>, stands: Pick<Quote, 'lines' | 'discountPct' | 'notes' | 'validDays' | 'depositPct' | 'agreedCents'> | undefined): string[] {
  const lines = Array.isArray(sent.lines) ? sent.lines.filter(isLine) : []
  // A save with no list of lines in it says nothing about them: that isn't every line taken off.
  const before = Array.isArray(sent.lines) ? (stands?.lines ?? []) : []
  const was = new Map(before.map((l) => [l.id, l]))
  const now = new Map(lines.map((l) => [l.id, l]))
  const own = (l: QuoteLine) => !l.extra
  const added = lines.filter((l) => own(l) && !was.has(l.id))
  const gone = before.filter((l) => own(l) && !now.has(l.id))
  // Said by its package's line, when that came or went with it.
  const alone = (l: QuoteLine, others: readonly QuoteLine[]) => !l.under || !others.some((o) => o.id === l.under)
  const out: string[] = []
  for (const l of added) if (alone(l, added)) out.push(`Added ${lineSaid(l)}`)
  for (const l of lines) {
    const old = was.get(l.id)
    if (!old || !own(l) || charged(old) === charged(l)) continue
    const vat = old.vat === l.vat ? '' : `, VAT ${VAT_LABELS[l.vat] ?? l.vat}`
    const oldVat = old.vat === l.vat ? '' : `, VAT ${VAT_LABELS[old.vat] ?? old.vat}`
    out.push(`Changed ${lineSaid(l)}${vat} (was ${old.what === l.what ? '' : `${old.what}: `}${chargeWords(old)}${oldVat})`)
  }
  for (const l of gone) if (alone(l, gone)) out.push(`Took off ${l.what}`)
  const figure = (name: string, to: unknown, from: unknown, say: (n: number) => string) => {
    // Left out of what was sent: not something this save would have changed.
    if (to === undefined || (to ?? null) === (from ?? null)) return
    out.push(`${name} ${orNone(to, say)} (was ${orNone(from, say)})`)
  }
  figure('Discount', sent.discountPct, stands?.discountPct ?? 0, pctWord)
  figure('Agreed price', sent.agreedCents, stands?.agreedCents, money)
  figure('Deposit', sent.depositPct, stands?.depositPct, pctWord)
  figure('Prices hold for', sent.validDays, stands?.validDays ?? DEFAULT_VALID_DAYS, (n) => `${n} days`)
  const most = out.length > MOST_CHANGES ? [...out.slice(0, MOST_CHANGES), `And ${out.length - MOST_CHANGES} more.`] : out
  const notes = typeof sent.notes === 'string' ? sent.notes.trim() : ''
  return notes && notes !== (stands?.notes ?? '').trim() ? [...most, `Notes:\n${notes}`] : most
}
