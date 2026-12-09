import { z } from 'zod'
import { MOST_ALIASES } from './stock.ts'
import { colourFromName, colourKey } from './product-colour.ts'
import type { Model } from './stock.ts'

/**
 * Combining products that are the same thing (ADR 0231): a product typed in
 * twice, as "PIONEER RMX1000" and "Pioneer RMX 1000", is two products with
 * half the stock, the jobs and the prices each. Combining keeps one and
 * makes the others part of it: their items, counts, kit on jobs, quotes,
 * packages, faults, rack layouts and labels are the kept one's, their names
 * become names it also goes by, and anything it lacks is filled in from
 * them. The others stay in the stock list's records, out of every list, so
 * the history still reads them and a code printed with their number still
 * opens the one kept. Nothing here changes anything; Admin › Data and a
 * product's page send `model.merge` once someone has chosen.
 */

const id = z.string().min(1).max(64)

/**
 * The details someone can pick between when two are combined, side by side: the product's own facts, and its price a
 * day (`price`, kept apart from the product, ADR 0042). Its id in a list brought in and an LED panel's facts are filled
 * in only, as nobody reads them to choose; notes and photos come from both.
 */
export const PICKED_FACTS = [
  'colour',
  'category',
  'code',
  'price',
  'valueCents',
  'marginPct',
  'supplier',
  'hireDayCents',
  'patMonths',
  'liftingMonths',
  'functionMonths',
  'units',
  'depthMm',
  'weightKg',
  'powerW',
  'caseWidthMm',
  'caseHeightMm',
  'caseDepthMm',
  'powerLimitA',
] as const
export type PickedFact = (typeof PICKED_FACTS)[number]
/** Whose each detail is kept, by product id, where someone picked. */
export type KeptDetails = Partial<Record<PickedFact, string>>

/** At most this many products made part of one at a time: one typed in twice or three times, not a list. */
export const PRODUCTS_AT_ONCE = 10

export const mergeProductCommandSchemas = {
  /**
   * Make `from` part of `id`: `id`'s details are kept, any it lacks filled in from the others. It can't be split again in
   * one go. `keep` says, detail by detail, whose to keep where someone picked (one of `id` and `from`); a detail left out
   * is filled in as before.
   */
  'model.merge': z
    .object({
      id,
      from: z.array(id).min(1, 'Pick a product to combine it with.').max(PRODUCTS_AT_ONCE, `Up to ${PRODUCTS_AT_ONCE} products at a time, please.`),
      keep: z.partialRecord(z.enum(PICKED_FACTS), id).optional(),
    })
    .refine((m) => !m.from.includes(m.id) && new Set(m.from).size === m.from.length, { message: 'Pick each product once.' })
    .refine((m) => Object.values(m.keep ?? {}).every((k) => k === m.id || m.from.includes(k)), { message: 'Keep details only from the products being combined.' }),
  /** Two products that look alike but aren't the same thing, so they aren't offered for combining again. */
  'model.notSame': z.object({ id, other: id }).refine((m) => m.id !== m.other, { message: 'Pick two different products.' }),
}

type Named = Pick<Model, 'id' | 'name' | 'mistake'> & { lengthM?: number | null; colour?: string | null; aliases?: readonly string[]; notSame?: readonly string[] }

/** A length as the refusal says it. */
const lengthWords = (m: { lengthM?: number | null }) => (m.lengthM ? `${m.lengthM} m long` : 'without a length')
/** A colour as the refusal says it. */
const colourWords = (m: { name: string; colour?: string | null }) => (productColour(m) ?? '').toLowerCase()
/** Its colour, from its field or else its name, so "Pipe & Drape Black" and "Pipe & Drape" in black are the same colour. */
export const productColour = (m: { name: string; colour?: string | null }) => m.colour || colourFromName(m.name)

/**
 * Why these can't be combined, in words a person can act on, or nothing. The
 * same test the server makes first; the server also checks what only it
 * holds (numbered items on a counted product, two rack layouts).
 */
export function mergeProductsRefusal(into: Named, from: readonly Named[]): string | undefined {
  if (!from.length) return 'Pick a product to combine it with.'
  if (from.some((m) => m.id === into.id) || new Set(from.map((m) => m.id)).size !== from.length) return 'Pick each product once.'
  const gone = [into, ...from].find((m) => m.mistake)
  if (gone) return `${gone.name} is out of the stock list already, so it can't be combined with anything.`
  // A name and a length make a product (ADR 0202): a 5 m XLR and a 10 m XLR are two, and their labels say so.
  const other = from.find((m) => (m.lengthM ?? null) !== (into.lengthM ?? null))
  if (other) return `${other.name} is ${lengthWords(other)} and ${into.name} is ${lengthWords(into)}. Cables of different lengths stay apart; give them the same length first if they really are one.`
  // And a colour (ADR 0247): black drape and white drape are two, each with its own counts. One with no colour said is
  // only one nobody gave a colour yet (Colly, 9 December 2026: a black projector and the same projector typed in with
  // none), so it combines, and the colour is picked like any other detail.
  const hues = [into, ...from].filter((m) => productColour(m))
  const odd = hues.find((m) => colourKey(productColour(m)) !== colourKey(productColour(hues[0]!)))
  if (odd) return `${odd.name} is ${colourWords(odd)} and ${hues[0]!.name} is ${colourWords(hues[0]!)}. Different colours stay apart; give them the same colour first if they really are one.`
  return undefined
}

/**
 * Which of them is kept unless someone says otherwise: the one most used
 * (by `uses`, the caller's count of its stock, jobs and quotes), then the
 * one with the longer name, as it usually says more, then the first.
 */
export function keptProductOf<M extends Pick<Model, 'id' | 'name'>>(products: readonly M[], uses: (m: M) => number): M {
  return [...products].sort((a, b) => uses(b) - uses(a) || b.name.trim().length - a.name.trim().length || a.id.localeCompare(b.id))[0]!
}

/** What the kept product lacks and another has, filled in: the facts a product page shows. */
const FILLED = [
  'category',
  'valueCents',
  'patMonths',
  'liftingMonths',
  'functionMonths',
  'marginPct',
  'listId',
  'code',
  'units',
  'depthMm',
  'weightKg',
  'powerW',
  'supplier',
  'hireDayCents',
  'caseWidthMm',
  'caseHeightMm',
  'caseDepthMm',
  'powerLimitA',
  'panel',
] as const satisfies readonly (keyof Model)[]
export type FilledFact = (typeof FILLED)[number]

const empty = (v: unknown) => v === undefined || v === null || v === '' || v === 0

/**
 * The kept product as it will be: its own details, any it lacks filled in
 * from the others in the order given, the others' names and other names among
 * its own other names, and their notes after its own. A detail in `keep` is
 * the one picked, the product's value as it is, even none.
 */
export function mergedProduct<M extends Partial<Model> & Pick<Model, 'id' | 'name'>>(into: M, from: readonly M[], keep: KeptDetails = {}): M {
  const one: M = { ...into }
  for (const k of FILLED) {
    const picked = (keep as Record<string, string | undefined>)[k]
    const whose = picked && [into, ...from].find((m) => m.id === picked)
    if (whose) {
      ;(one as Record<string, unknown>)[k] = whose[k] ?? null
      continue
    }
    if (!empty(one[k])) continue
    const got = from.find((m) => !empty(m[k]))
    if (got) (one as Record<string, unknown>)[k] = got[k]
  }
  // Its colour (ADR 0247), read from the field or else the name: the one picked, else its own, else the first of theirs,
  // so a product with none takes the colour of the one it's the same as.
  const pickedColour = keep.colour && [into, ...from].find((m) => m.id === keep.colour)
  if (pickedColour) one.colour = productColour(pickedColour) ?? null
  else if (!productColour(into)) {
    const got = from.find((m) => productColour(m))
    if (got) one.colour = productColour(got)
  }
  // Each once, whatever its case, never the kept name itself. Other names are typed split at commas, so a name with one
  // ("DI box, active") goes in without it, still found by its words.
  const aliases: string[] = []
  for (const n of [...(into.aliases ?? []), ...from.flatMap((m) => [m.name, ...(m.aliases ?? [])])]) {
    const a = n.replace(/[,;\n]/g, ' ').trim().replace(/\s+/g, ' ')
    if (a && a.toLowerCase() !== into.name.trim().toLowerCase() && !aliases.some((x) => x.toLowerCase() === a.toLowerCase())) aliases.push(a)
  }
  one.aliases = aliases.slice(0, MOST_ALIASES)
  const notes = [into.notes, ...from.map((m) => m.notes)].map((n) => (n ?? '').trim()).filter(Boolean)
  if (notes.length) one.notes = [...new Set(notes)].join('\n\n').slice(0, 2000)
  return one
}

/** Words that say what kind of thing it is rather than which, left out when names are compared: "D&B D80" is "D&B D80 Amplifier". */
const FILLER = new Set(['the', 'in', 'inch', 'cable', 'lead', 'mixer', 'mixing', 'desk', 'console', 'amplifier', 'amp', 'microphone', 'mic', 'unit'])

/**
 * A name as words and numbers: "Djm 900 nxs 2" and "DJM-900NXS2" are djm900 and nxs2. A few letters just before a number
 * are one word with it, as a model is written ("RMX 1000" is rmx1000), so D12 and J12 aren't the same word. "&" is and,
 * so "D&B" is d&b however it's spaced.
 */
export function productWords(name: string): { words: Set<string>; numbers: string } {
  const parts = name.toLowerCase().replace(/&/g, ' and ').match(/[a-z]+|[0-9]+/g) ?? []
  const isNumber = (p: string | undefined) => !!p && /^[0-9]/.test(p)
  const words: string[] = []
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]!
    if (isNumber(p)) continue
    if (p.length <= 4 && isNumber(parts[i + 1])) words.push(p + String(Number(parts[++i])))
    else if (!FILLER.has(p)) words.push(p)
  }
  return {
    words: new Set(words),
    // The numbers in order, as they tell models apart: an SM57 is not an SM58, nor a 1/2 tonne motor a 1 tonne one.
    numbers: parts.filter(isNumber).map((p) => String(Number(p))).join(' '),
  }
}

export interface SameProducts<M> {
  /** The pair's ids in order, which says the pair. */
  key: string
  products: [M, M]
  /** True when the names are the same once spaces, capitals and stops are put aside; else one name says all the other does, and more. */
  sure: boolean
}

/**
 * Products that look like one thing typed in twice, a pair at a time, the
 * surest first. Two are offered when their names have the same numbers in
 * the same order and all the words of one are in the other ("D&B D80" and
 * "D&B D80 Amplifier", "PIONEER RMX1000" and "Pioneer RMX 1000"); never two
 * of different lengths, as those are two products (ADR 0202), nor two
 * someone has said aren't the same, nor any out of the stock list. A name of
 * one word ("Fan", "NL4 cable") says too little to be offered by itself,
 * unless it's a model with a number of two digits or more ("XONE 92 mixer").
 */
export function sameProducts<M extends Named>(all: readonly M[]): SameProducts<M>[] {
  const products = all.filter((m) => !m.mistake).sort((a, b) => a.id.localeCompare(b.id))
  const parts = products.map((m) => productWords(m.name))
  const found: SameProducts<M>[] = []
  for (let i = 0; i < products.length; i++) {
    const a = products[i]!
    const pa = parts[i]!
    for (let j = i + 1; j < products.length; j++) {
      const b = products[j]!
      const pb = parts[j]!
      if (pa.numbers !== pb.numbers) continue
      if ((a.lengthM ?? null) !== (b.lengthM ?? null)) continue
      if (productColour(a) && productColour(b) && colourKey(productColour(a)) !== colourKey(productColour(b))) continue
      if (a.notSame?.includes(b.id) || b.notSame?.includes(a.id)) continue
      const [small, big] = pa.words.size <= pb.words.size ? [pa, pb] : [pb, pa]
      if (small.words.size < 2 && ![...small.words].some((w) => /[0-9]{2}/.test(w))) continue
      if (![...small.words].every((w) => big.words.has(w))) continue
      found.push({ key: `${a.id}|${b.id}`, products: [a, b], sure: small.words.size === big.words.size })
    }
  }
  return found.sort((x, y) => Number(y.sure) - Number(x.sure) || x.products[0].name.localeCompare(y.products[0].name))
}
