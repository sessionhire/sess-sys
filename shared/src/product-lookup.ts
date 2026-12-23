import { z } from 'zod'
import type { CommandArgs } from './commands.ts'
import { FINISH_READING_SCHEMA, finishLookupAsk, finishReading, type FinishReading } from './finish-lookup.ts'
import { valueLabel } from './stock.ts'
import { fillOf, productReading } from './new-products.ts'
import { manualLink } from './product-help.ts'
import type { ModelView } from './sync/stock-view.ts'

/**
 * Claude looks one product up from its own page (ADR 0309): what's missing
 * is offered, and what's there is checked against the maker's figures and
 * shown side by side where it differs. As on To finish (ADR 0230), nothing is
 * saved until a person ticks it. A gap comes ticked when Claude is sure; a
 * change to something already there never does, as someone put it there.
 */

/** What can be typed to help: "the Mk2", a link, or a question about it. */
export const LOOKUP_SAID_LENGTH = 300

export const productLookupAsk = finishLookupAsk.extend({
  said: z.string().trim().max(LOOKUP_SAID_LENGTH, `What’s typed can be up to ${LOOKUP_SAID_LENGTH} letters.`).default(''),
})
export type ProductLookupAsk = z.input<typeof productLookupAsk>

/** What Claude found, read as leniently as To finish's: anything out of range is dropped, and only an https manual is kept. */
export const productLookupReading = finishReading.extend({
  category: productReading.shape.category,
  otherNames: productReading.shape.otherNames,
  manualUrl: z.preprocess((v) => (typeof v === 'string' && v.startsWith('https://') && manualLink.safeParse(v).success ? v : ''), z.string()),
})
export type ProductLookupReading = z.infer<typeof productLookupReading>

export interface ProductLookup {
  modelId: string
  reading: ProductLookupReading
  cents: number
}

/** A look-up made on To finish, which asks for less, as the product's page reads one. */
export const asProductReading = (r: FinishReading): ProductLookupReading => ({ category: '', otherNames: [], manualUrl: '', ...r })

const props = { ...FINISH_READING_SCHEMA.properties, category: { type: 'string' }, otherNames: { type: 'array', items: { type: 'string' } }, manualUrl: { type: 'string' } }
export const PRODUCT_LOOKUP_SCHEMA = { ...FINISH_READING_SCHEMA, properties: props, required: Object.keys(props) }

type Change = Omit<CommandArgs<'model.update'>, 'id'>
type Looked = Pick<
  ModelView,
  'name' | 'category' | 'aliases' | 'weightKg' | 'powerW' | 'lengthM' | 'rackMount' | 'units' | 'depthMm' | 'valueCents' | 'dryHire' | 'manualLink'
>

/** One thing Claude found that the product doesn't have, or has differently. */
export interface LookupRow {
  key: 'category' | 'weightKg' | 'powerW' | 'units' | 'depthMm' | 'valueCents' | 'aliases' | 'manualLink'
  /** "Weight". */
  label: string
  /** What the list has now, in words; null when it has nothing. */
  now: string | null
  /** What Claude found, in words. */
  found: string
  change: Change
  /** Ticked before anyone touches it. */
  ticked: boolean
}

/** What a price moves by before it's worth offering: shops differ by this much from one week to the next. */
const PRICE_MOVED = 0.05

/**
 * What Claude found that's worth offering on the product as it stands now: its gaps, then what differs. `mayChange` is for whoever
 * runs the stock; anyone else who adds products is offered only what they may fill in (model.fill). `others` is the rest of the
 * stock list, so a name another product goes by isn't suggested for this one.
 */
export function lookupRows(m: Looked, r: ProductLookupReading, mayChange: boolean, others: readonly { name: string; aliases: readonly string[] }[] = []): LookupRow[] {
  if (!r.known) return []
  const rows: LookupRow[] = []
  const offer = (key: LookupRow['key'], label: string, now: string | null, found: string, change: Change, tick = true) => {
    if (now !== null && !mayChange) return
    rows.push({ key, label, now, found, change, ticked: tick && now === null && r.sure === 'sure' })
  }
  if (r.category && !m.category.trim()) offer('category', 'Category', null, r.category, { category: r.category })
  if (r.weightKg !== null && r.weightKg !== m.weightKg) offer('weightKg', 'Weight', m.weightKg === null ? null : `${m.weightKg} kg`, `${r.weightKg} kg`, { weightKg: r.weightKg })
  // A cable draws nothing (ADR 0202), so its power is never offered.
  if (r.powerW !== null && m.lengthM === null && r.powerW !== m.powerW)
    offer('powerW', 'Most it draws', m.powerW === null ? null : `${m.powerW} W`, `${r.powerW} W`, { powerW: r.powerW })
  if (m.rackMount && r.rackUnits !== null && r.rackUnits !== m.units) offer('units', 'Height on a rack', m.units === null ? null : `${m.units} U`, `${r.rackUnits} U`, { units: r.rackUnits })
  if (m.rackMount && r.depthMm !== null && r.depthMm !== m.depthMm) offer('depthMm', 'Depth', m.depthMm === null ? null : `${m.depthMm} mm`, `${r.depthMm} mm`, { depthMm: r.depthMm })
  if (r.valueEuro !== null) {
    const cents = Math.round(r.valueEuro * 100)
    if (m.valueCents === null || Math.abs(cents - m.valueCents) > m.valueCents * PRICE_MOVED)
      offer('valueCents', m.dryHire ? 'To buy one' : 'Value of one', m.valueCents === null ? null : valueLabel(m.valueCents), valueLabel(cents), { valueCents: cents })
  }
  // Names and the manual are for a person to look at first, however sure Claude is of the figures.
  if (!m.aliases.length && r.otherNames.length) {
    const theirs = new Set(others.flatMap((o) => [o.name, ...o.aliases]).map((n) => n.trim().toLowerCase()))
    const aliases = fillOf({ ...m, aliases: [] }, { aliases: r.otherNames.filter((n) => !theirs.has(n.trim().toLowerCase())) }).aliases
    if (aliases?.length) offer('aliases', 'Also called', null, aliases.join(', '), { aliases }, false)
  }
  if (mayChange && r.manualUrl && !m.manualLink) offer('manualLink', 'Manual', null, r.manualUrl, { manualLink: r.manualUrl }, false)
  return [...rows.filter((x) => x.now === null), ...rows.filter((x) => x.now !== null)]
}

/** The ticked rows as one change. */
export const lookupChange = (rows: readonly LookupRow[]): Change => Object.assign({}, ...rows.map((r) => r.change)) as Change

/** Whether Claude could fill anything in for someone who can't change what's there: its button is only drawn for them when it can. */
export const lookupGaps = (m: Looked): boolean =>
  !m.category.trim() ||
  m.weightKg === null ||
  (m.powerW === null && m.lengthM === null) ||
  (m.rackMount && (m.units === null || m.depthMm === null)) ||
  m.valueCents === null ||
  !m.aliases.length
