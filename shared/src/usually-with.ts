import { inRacks } from './sync/quote-kit.ts'

/**
 * What usually goes with a product, from the app's own quotes (ADR 0245, step 4). Not an accessory, which is set on the
 * product and follows it everywhere: this is what the office has put on the same quote again and again (an amplifier
 * with a speaker, a stage box with a desk), read from the quotes themselves and offered beside the line, a press to
 * add. It needs no setting up and no upkeep, and says nothing until there are enough quotes to go by.
 */

/** A product on at least this many quotes has a habit to read. */
export const FEWEST_QUOTES_TO_GO_BY = 4
/** No more than this many are offered beside a line. */
export const MOST_USUALLY_WITH = 3

export interface UsuallyWith {
  modelId: string
  /** How many for each one of the product, as most often quoted; at least one. */
  qty: number
  /** The quotes both were on, of the quotes the product was on. */
  quotes: number
  outOf: number
}

interface QuoteLines {
  lines: readonly { id?: string; kind: string; modelId?: string | null; qty: number; under?: string | null; accessory?: number }[]
}

/**
 * What was on most of the quotes a product was on: each job's newest quote, the one being written left out by the
 * caller. Kit built into a rack isn't counted, since it came with the rack; nor is the product's own accessory under
 * its line, which the product's list already says. Another product counts where it was on at least three of those
 * quotes and at least two in three of them, the likeliest first.
 */
export function usuallyWith(quotes: readonly QuoteLines[], modelId: string): UsuallyWith[] {
  const seen = new Map<string, { quotes: number; each: Map<number, number> }>()
  let outOf = 0
  for (const q of quotes) {
    const racked = inRacks(q.lines)
    const kit = q.lines.filter((l) => l.kind === 'kit' && l.modelId && !racked.has(l))
    const heads = kit.filter((l) => l.modelId === modelId)
    if (!heads.length) continue
    outOf += 1
    const of = heads.reduce((n, l) => n + l.qty, 0)
    const own = new Set(heads.filter((l) => l.id).map((l) => l.id))
    const with_ = new Map<string, number>()
    for (const l of kit) {
      if (l.modelId === modelId || (l.accessory && l.under && own.has(l.under))) continue
      with_.set(l.modelId!, (with_.get(l.modelId!) ?? 0) + l.qty)
    }
    for (const [id, n] of with_) {
      const s = seen.get(id) ?? { quotes: 0, each: new Map<number, number>() }
      seen.set(id, s)
      s.quotes += 1
      const each = Math.max(1, Math.round(of > 0 ? n / of : n))
      s.each.set(each, (s.each.get(each) ?? 0) + 1)
    }
  }
  if (outOf < FEWEST_QUOTES_TO_GO_BY) return []
  return [...seen]
    .filter(([, s]) => s.quotes >= 3 && s.quotes * 3 >= outOf * 2)
    .map(([id, s]) => ({ modelId: id, qty: [...s.each].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0], quotes: s.quotes, outOf }))
    .sort((a, b) => b.quotes - a.quotes || a.modelId.localeCompare(b.modelId))
    .slice(0, MOST_USUALLY_WITH)
}
