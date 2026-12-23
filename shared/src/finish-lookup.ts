import { z } from 'zod'
import { fillOf, productReading, SURENESS, type Sureness } from './new-products.ts'
import type { CommandArgs } from './commands.ts'
import type { ModelView } from './sync/stock-view.ts'
import { finishGaps } from './to-finish.ts'

/**
 * Claude fills in what a product on Stock › To finish is missing (ADR 0230).
 * The office adds a product by its name and little else (ADR 0224); Claude
 * looks the make and model up on the web, as Add products does from a photo
 * (ADR 0203), for its weight, the most it draws, its rack size and what one
 * costs new. What it finds is suggested, never saved: a person ticks what to
 * take, the sure ones ticked already, and only empty boxes are filled. A
 * photo, labels and a count need the kit in hand, so they stay the
 * warehouse's.
 */

/** At most this many web searches for one product: the maker's page and a price. */
export const FINISH_LOOKUP_SEARCHES = 3
/** About what one look-up costs, in US cents: the words, and up to three searches. For the estimate before it starts. */
export const FINISH_LOOKUP_ABOUT_CENTS = 10
/** How many products are looked up at once from the page. */
export const FINISH_LOOKUPS_AT_ONCE = 3

export const finishLookupAsk = z.object({
  modelId: z.string().trim().min(1, 'Which product?').max(100),
})
export type FinishLookupAsk = z.input<typeof finishLookupAsk>

/** What Claude found for one product, read as leniently as a photo's reading (ADR 0096): anything out of range is dropped. */
export const finishReading = productReading.pick({
  known: true,
  weightKg: true,
  powerW: true,
  rackUnits: true,
  depthMm: true,
  valueEuro: true,
  sure: true,
  said: true,
  sources: true,
}).extend({
  // 0 is an answer here: it draws nothing, such as a passive speaker or a stand, and To finish asks until that's said.
  powerW: z.preprocess((v) => (typeof v === 'number' && v >= 0 && v <= 100_000 ? Math.round(v) : null), z.number().nullable()),
})
export type FinishReading = z.infer<typeof finishReading>

/** What the server sends back for one product: the reading, and what it cost. */
export interface FinishLookup {
  modelId: string
  reading: FinishReading
  cents: number
}

/** Whether products can be looked up now (why not, when not), and what's left of this month's limit, in US cents. */
export interface FinishLookupStatus {
  ok: boolean
  why?: string
  leftCents: number
}

const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false })
const str = { type: 'string' }
const numOrNull = { anyOf: [{ type: 'number' }, { type: 'null' }] }

export const FINISH_READING_SCHEMA = obj({
  known: { type: 'boolean' },
  weightKg: numOrNull,
  powerW: numOrNull,
  rackUnits: numOrNull,
  depthMm: numOrNull,
  valueEuro: numOrNull,
  sure: { type: 'string', enum: [...SURENESS] },
  said: str,
  sources: { type: 'array', items: obj({ title: str, url: str }) },
})

type Fill = Omit<CommandArgs<'model.fill'>, 'id'>
type Lookable = Pick<
  ModelView,
  'photo' | 'weightKg' | 'powerW' | 'lengthM' | 'rackMount' | 'units' | 'depthMm' | 'total' | 'tracking' | 'valueCents' | 'category' | 'aliases' | 'name'
>

/**
 * What of Claude's reading would go on the product: its weight, its power unless it's a cable (ADR 0202), its rack size when it
 * goes on a rack, and its value, each only where the product has none (ADR 0219). Empty when it would fill nothing.
 */
export function finishFill(m: Lookable, r: FinishReading): Fill {
  if (!r.known) return {}
  const gaps = finishGaps(m)
  const told: Fill = {
    ...(r.weightKg !== null ? { weightKg: r.weightKg } : {}),
    ...(r.powerW !== null && gaps.includes('power') ? { powerW: r.powerW } : {}),
    ...(m.rackMount && r.rackUnits !== null ? { units: r.rackUnits } : {}),
    ...(m.rackMount && r.depthMm !== null ? { depthMm: r.depthMm } : {}),
    ...(r.valueEuro !== null ? { valueCents: Math.round(r.valueEuro * 100) } : {}),
  }
  return fillOf(m, told)
}

/** A fill in a few words, for the suggestion: "4.2 kg, 350 W, 2 U, 320 mm deep and worth €1,200". */
export function finishFillWords(f: Fill): string {
  const parts = [
    f.weightKg !== undefined && `${f.weightKg} kg`,
    f.powerW !== undefined && `${f.powerW} W at most`,
    f.units !== undefined && `${f.units} U high`,
    f.depthMm !== undefined && `${f.depthMm} mm deep`,
  ].filter((p): p is string => !!p)
  const value = f.valueCents !== undefined && f.valueCents !== null ? `€${Math.round(f.valueCents / 100).toLocaleString('en-IE')} new` : ''
  const all = value ? [...parts, value] : parts
  return all.length < 2 ? (all[0] ?? '') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`
}

/** How sure Claude is, in a word for the suggestion. */
export const SURE_WORDS: Record<Sureness, string> = {
  sure: 'Sure',
  likely: 'Likely',
  guess: 'A guess',
}
