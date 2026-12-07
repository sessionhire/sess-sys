import { MOST_ACCESSORIES, MOST_OF_AN_ACCESSORY, type Accessory } from './stock.ts'

/**
 * Accessories suggested from Current RMS's past quotes (ADR 0245, step 3). There, an accessory is a line under a
 * product's line; here, each product keeps its own list. So the history is read for which stock-list product went
 * under which, on how many quotes, and how many for each one, and the office is offered each pair to accept onto the
 * product's list or to drop. Nothing is added on its own: a past quote is evidence, not a rule.
 */

/** One accessory line of a past quote, with the product line it was under. */
export interface RmsAccessoryLine {
  opportunityId: number
  /** The product it was under: its id and name in Current RMS, and how many of it. */
  productId: number | null
  product: string
  productQty: number
  /** The accessory: the same, and what one was charged. */
  accessoryId: number | null
  accessory: string
  qty: number
  unitCents: number
}

/** How many past quotes each product in Current RMS was on, as a line of its own. */
export interface RmsProductCount {
  productId: number | null
  product: string
  quotes: number
}

/** One accessory the past quotes suggest for a product: as it would go on the product's list, and why. */
export interface AccessoryIdea extends Accessory {
  /** The product it would be an accessory of. */
  of: string
  /** The past quotes it went out under that product on, and how many that product was on in all. */
  quotes: number
  outOf: number
}

interface IdeaModel {
  id: string
  name: string
  aliases?: readonly string[]
  listId?: string
  rackPart?: unknown
  accessories?: readonly { modelId: string }[]
}

/** Fewer quotes than this say nothing: once is how one job happened to be written. */
export const FEWEST_QUOTES_FOR_AN_IDEA = 2

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

/**
 * What the past quotes suggest, for the stock list as it is now. A line is matched to a product here by its id in
 * Current RMS, then by its name or another name it goes by; lines of anything not on the stock list say nothing. A pair
 * seen on fewer than two quotes is left out, as is one already on the product's list or one the office has dropped.
 *
 * How many for each one is what was most often written (four stands for four speakers is one each), at least one. It
 * always comes where it was on at least half of the product's quotes, and is only offered otherwise; it's charged
 * where most of those quotes charged for it. A product's ideas are in the order of how often each was seen.
 */
export function accessoryIdeas(
  lines: readonly RmsAccessoryLine[],
  counts: readonly RmsProductCount[],
  models: readonly IdeaModel[],
  dropped: readonly { of: string; modelId: string }[] = []
): AccessoryIdea[] {
  const byListId = new Map<string, IdeaModel>()
  const byName = new Map<string, IdeaModel>()
  for (const m of models) if (m.listId) byListId.set(m.listId, m)
  // A product's own name before another's other name.
  for (const m of models) for (const a of m.aliases ?? []) if (!byName.has(key(a))) byName.set(key(a), m)
  for (const m of models) byName.set(key(m.name), m)
  const find = (id: number | null, name: string) => (id === null ? undefined : byListId.get(String(id))) ?? byName.get(key(name))

  // A product here can be several there (renamed, or entered twice): its quotes are theirs added up.
  const outOf = new Map<string, number>()
  for (const c of counts) {
    const m = find(c.productId, c.product)
    if (m) outOf.set(m.id, (outOf.get(m.id) ?? 0) + c.quotes)
  }

  const pairs = new Map<string, { of: IdeaModel; model: IdeaModel; quotes: Set<number>; each: Map<number, number>; charged: number; lines: number }>()
  for (const l of lines) {
    const of = find(l.productId, l.product)
    const model = find(l.accessoryId, l.accessory)
    if (!of || !model || of.id === model.id || of.rackPart) continue
    const k = `${of.id}\n${model.id}`
    const p = pairs.get(k) ?? { of, model, quotes: new Set<number>(), each: new Map<number, number>(), charged: 0, lines: 0 }
    pairs.set(k, p)
    p.quotes.add(l.opportunityId)
    const each = Math.min(MOST_OF_AN_ACCESSORY, Math.max(1, Math.round(l.productQty > 0 ? l.qty / l.productQty : l.qty)))
    p.each.set(each, (p.each.get(each) ?? 0) + 1)
    p.lines += 1
    if (l.unitCents > 0) p.charged += 1
  }

  const gone = new Set(dropped.map((d) => `${d.of}\n${d.modelId}`))
  const ideas: AccessoryIdea[] = []
  for (const [k, p] of pairs) {
    if (p.quotes.size < FEWEST_QUOTES_FOR_AN_IDEA || gone.has(k)) continue
    if (p.of.accessories?.some((a) => a.modelId === p.model.id)) continue
    // The count most often written; of two as common, the smaller.
    const qty = [...p.each].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0]
    const all = Math.max(outOf.get(p.of.id) ?? 0, p.quotes.size)
    ideas.push({ of: p.of.id, modelId: p.model.id, qty, offered: p.quotes.size * 2 < all, charged: p.charged * 2 > p.lines, quotes: p.quotes.size, outOf: all })
  }
  const name = (id: string) => models.find((m) => m.id === id)?.name ?? ''
  ideas.sort((a, b) => name(a.of).localeCompare(name(b.of)) || b.quotes - a.quotes || name(a.modelId).localeCompare(name(b.modelId)))
  // No more for a product than its list has room for.
  const room = new Map<string, number>()
  return ideas.filter((i) => {
    const left = room.get(i.of) ?? MOST_ACCESSORIES - (models.find((m) => m.id === i.of)?.accessories?.length ?? 0)
    room.set(i.of, left - 1)
    return left > 0
  })
}
