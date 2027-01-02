import { z } from 'zod'
import { day } from './day.ts'
import { months } from './inspections.ts'
import { euroWords } from './money.ts'
import { euroCents, needed, text, whole, wrongType } from './plain.ts'
import { colourText } from './product-colour.ts'
import { manualLink, setupNotes } from './product-help.ts'

/**
 * The warehouse catalogue (ADR 0013): products, the numbered items of them,
 * the places kit lives, cases, and counted stock.
 *
 * The code calls a product a model, since the Phase 0 sync test already had
 * products, and a numbered item an asset, as the architecture does; the app
 * says product and item.
 *
 * Nothing is labelled yet, so a numbered product can be counted until its
 * items are labelled: 24 × d&b Y10P counted at the warehouse are 24 not
 * labelled yet, and labelling one turns one counted into one item.
 */

const id = z.string().min(1).max(64)
/** The tallest rack there is: 60 rack units. */
export const MAX_UNITS = 60

/** How much of a rack's width a thing takes (ADR 0076). */
export const RACK_WIDTHS = ['full', 'half', 'third'] as const
export type RackWidth = (typeof RACK_WIDTHS)[number]
export const RACK_WIDTH_LABELS: Record<RackWidth, string> = { full: 'Full width', half: 'Half width', third: 'A third' }
/** How many fit side by side. */
export const RACK_WIDTH_PARTS: Record<RackWidth, number> = { full: 1, half: 2, third: 3 }
/**
 * The parts a rack is built with besides kit (ADR 0079): a
 * blank panel over an empty unit, a vent panel, a shelf for kit that isn't
 * rack-mount, and a drawer for cables and spares.
 */
export const RACK_PARTS = ['blank', 'vent', 'shelf', 'drawer'] as const
export type RackPart = (typeof RACK_PARTS)[number]
export const RACK_PART_LABELS: Record<RackPart, string> = { blank: 'A blank panel', vent: 'A vent panel', shelf: 'A shelf', drawer: 'A drawer' }
/** Kilos to a tenth, as typed: "12.5". */
const kilos = z
  .number(wrongType('The weight is a number of kilos, such as 12.5.'))
  .min(0, 'The weight is a number of kilos, such as 12.5.')
  .max(5000, 'The weight can be up to 5,000 kg.')
  .transform((n) => Math.round(n * 10) / 10)
/** A cable's length in metres to a tenth, as typed: "10" or "0.5" (ADR 0106). */
const metres = z
  .number(wrongType('The length is a number of metres, such as 10 or 0.5.'))
  .min(0.1, 'The length is a number of metres, such as 10 or 0.5.')
  .max(1000, 'The length can be up to 1,000 m.')
  .transform((n) => Math.round(n * 10) / 10)
/**
 * What makes a product an LED panel (ADR 0207): one cabinet's size in mm, and how many pixels it has across and down
 * where they're known. Asked once, by the screen builder on a quote or on the product's page, since a stock list says
 * neither; a screen is then worked out from it in whole panels.
 *
 * Its receiving card is with them (ADR 0210): the card inside the panel that takes its data, as its maker names it
 * ("A5s Plus"), which says which processors drive it (led-panel.ts). Kept as its name, so a card a later version adds
 * reads here as one not known. Null or left out where it isn't given, as on every panel kept before it was asked.
 */
export const panelFacts = z
  .object({
    widthMm: whole(50, 3000, "A panel's width in mm"),
    heightMm: whole(50, 3000, "A panel's height in mm"),
    pixelsW: whole(1, 4000, 'The pixels across').nullable().default(null),
    pixelsH: whole(1, 4000, 'The pixels down').nullable().default(null),
    card: text(40, 'The receiving card')
      .transform((s) => s || null)
      .nullable()
      .optional(),
  })
  .refine((p) => (p.pixelsW === null) === (p.pixelsH === null), 'Give the pixels both across and down, or neither.')
export type PanelFacts = z.infer<typeof panelFacts>
/** A stock code as kept: trimmed, so the phone shows what the server keeps. */
const stockCode = text(30, 'The stock code').transform((s) => s.trim())
/** Money in euro cents, so sums never drift. */
const cents = euroCents(1_000_000_00, 'A value')

/** Lasers have their own since 9 November 2026 (ADR 0137), so a job's lasers can be told from its lighting. */
export const DEPARTMENTS = ['audio', 'lighting', 'video', 'lasers', 'staging', 'rigging', 'power', 'other'] as const
export type Department = (typeof DEPARTMENTS)[number]
export const DEPARTMENT_LABELS: Record<Department, string> = {
  audio: 'Audio',
  lighting: 'Lighting',
  video: 'Video',
  lasers: 'Lasers',
  staging: 'Staging',
  rigging: 'Rigging',
  power: 'Power',
  other: 'Other',
}

/** Categories to suggest before any are in use. Any other can be typed. */
export const CATEGORY_IDEAS = [
  'Speakers',
  'Amps',
  'Mics',
  'Consoles',
  'Stage boxes',
  'Cables',
  'Fixtures',
  'Dimmers',
  'Screens',
  'Projectors',
  'Truss',
  'Motors',
  'Distros',
  'Cases',
] as const

/**
 * Numbered (serialised): each one has its own label, for anything worth
 * more than about €150, needing its own test or inspection history, or
 * likely to go missing. Counted (bulk): quantities only.
 */
/** The most other names a product can have. */
export const MOST_ALIASES = 20

/** Other names as typed, split at commas: trimmed, each once whatever its case, and none that is the name itself. */
export function aliasesOf(typed: string, name = ''): string[] {
  const out: string[] = []
  for (const part of typed.split(/[,;\n]/)) {
    const a = part.trim().replace(/\s+/g, ' ')
    if (a && a.toLowerCase() !== name.trim().toLowerCase() && !out.some((x) => x.toLowerCase() === a.toLowerCase())) out.push(a)
  }
  return out
}

/** Said when the margin target isn't a percentage from 0.1 to 100 to one decimal place. */
export const MARGIN_TARGET_HINT = 'A margin target is a percentage of what one cost to buy, from 0.1 to 100, such as 10 or 2.5.'
/** A margin target (ADR 0188): a percentage from 0.1 to 100, to one decimal place. */
export const marginTargetPct = z
  .number(wrongType(MARGIN_TARGET_HINT))
  .min(0.1, MARGIN_TARGET_HINT)
  .max(100, MARGIN_TARGET_HINT)
  .refine((n) => Math.abs(Math.round(n * 10) - n * 10) < 1e-9, MARGIN_TARGET_HINT)

/** The most accessories one product can have (ADR 0245). */
export const MOST_ACCESSORIES = 20
/** The most of one accessory that can go with each one of a product. */
export const MOST_OF_AN_ACCESSORY = 1000
/**
 * Something that goes out with a product (ADR 0245): a speaker's stand, its cable and its cover. `qty` is how many go
 * with each one, so four speakers bring four stands. One that isn't `offered` comes whenever the product is put on a
 * quote; an offered one is named beside the product there, to add in a press. `charged` puts it on at its own price
 * from the price list; otherwise it's included in the product's price, at nothing.
 */
export const accessory = z.object({
  modelId: id,
  qty: whole(1, MOST_OF_AN_ACCESSORY, 'How many go with each one'),
  offered: z.boolean().default(false),
  charged: z.boolean().default(false),
})
export type Accessory = z.infer<typeof accessory>
/** A product's accessories, each product once. */
export const accessories = z
  .array(accessory)
  .max(MOST_ACCESSORIES, `Up to ${MOST_ACCESSORIES} accessories, please.`)
  .refine((list) => new Set(list.map((x) => x.modelId)).size === list.length, 'Each accessory once: change how many go with it.')

export const TRACKING = ['serialised', 'bulk'] as const
export type Tracking = (typeof TRACKING)[number]

export const model = z.object({
  id,
  name: needed(200, "The product's name", "The product's name"),
  department: z.enum(DEPARTMENTS),
  /** Typed, such as Speakers or Cables; the app suggests the ones in use. */
  category: text(100, 'The category'),
  tracking: z.enum(TRACKING),
  /** Holds other kit: a road case, rack, bag or cable bundle. Always numbered. */
  isCase: z.boolean(),
  /** What one would cost to replace. */
  valueCents: cents.nullable(),
  notes: text(2000, 'The notes'),
  /** How often its items need an electrical test (PAT), and a thorough examination, in months; null for never (ADR 0020). */
  patMonths: months.default(null),
  liftingMonths: months.default(null),
  /** How often its items need a function test, that they work as they should, in months; null for never (ADR 0243). */
  functionMonths: months.default(null),
  /** Its items need a function test each time they come back from a job, before they can go out again (ADR 0244). */
  functionAfterJob: z.boolean().default(false),
  /**
   * What it should make a day it's charged (ADR 0188), as a percentage of what one cost to buy, when that's above the
   * office's target for every product; null or left out to take the office's.
   */
  marginPct: marginTargetPct.nullable().optional(),
  /**
   * Other names it goes by (ADR 0070): what crew and the notes call it, such
   * as "58" or "Beta 58" for a Shure SM58. Found by the product picker and by
   * Kit from the notes as the name is. Left out by an older app, so a default.
   */
  aliases: z.array(needed(100, 'Another name', 'Another name')).max(MOST_ALIASES, `Up to ${MOST_ALIASES} other names, please.`).default([]),
  /**
   * Its id in the list it was brought in from, such as Current RMS's (audit,
   * 20 October 2026, finding 7), so a later bring-in of the same list finds
   * it however it has been renamed there. Empty or left out for none.
   */
  listId: text(100, 'Its id in the list').optional(),
  /**
   * A rack (ADR 0074): kit built up in a rack case that travels as one, with
   * a layout of what goes where (rackSlot). Its items are the built racks,
   * each holding the kit in it, so it's always a numbered case. What's in a
   * built rack goes with the rack, not on its own.
   */
  isRack: z.boolean().default(false),
  /** Its own short stock code, such as RK-MON-A; found as its name is. Empty for none. */
  code: stockCode.default(''),
  /**
   * Its size in a rack (ADR 0074): how many rack units high, and how deep,
   * for anything that goes in one; for a rack, the room in it. Null where
   * not given.
   */
  units: whole(1, MAX_UNITS, 'Rack units').nullable().default(null),
  depthMm: whole(1, 3000, 'The depth in mm').nullable().default(null),
  /** What one weighs, to a tenth of a kilo; for a rack, the case empty. */
  weightKg: kilos.nullable().default(null),
  /** What it draws at most, in watts. */
  powerW: whole(0, 100_000, 'The power in watts').nullable().default(null),
  /**
   * Dry hire stock (ADR 0075): not ours, hired in from a supplier whenever a
   * job or a rack needs it, so it has no items or counts of its own and is
   * never short. Its value is then what one would cost to buy.
   */
  dryHire: z.boolean().default(false),
  /** Who it's hired from, as typed. */
  supplier: text(200, 'The supplier').transform((s) => s.trim()).default(''),
  /** What the supplier charges for one a day. */
  hireDayCents: euroCents(100_000_00, 'A hire price').nullable().default(null),
  /**
   * Made to go on a rack's rails (ADR 0076): its height in rack units, how
   * wide it is across the rails and its depth then mean something, and it
   * can be put on the rails in a layout. Kit that isn't can go loose in one.
   */
  rackMount: z.boolean().default(false),
  /** How much of the rails' width it takes: a whole 19-inch width, half or a third. */
  rackWidth: z.enum(RACK_WIDTHS).default('full'),
  /** A rack's case from the outside, in mm, for the truck and the lift (ADR 0076). Null where not given. */
  caseWidthMm: whole(1, 3000, 'The width in mm').nullable().default(null),
  caseHeightMm: whole(1, 3000, 'The height in mm').nullable().default(null),
  caseDepthMm: whole(1, 3000, 'The depth in mm').nullable().default(null),
  /** A rack's case on castors, so it's wheeled rather than lifted. */
  castors: z.boolean().default(false),
  /** What a rack's power can take, in amps, such as a 16 A distro in it. Null where not given. */
  powerLimitA: whole(1, 125, 'The amps').nullable().default(null),
  /** A rack part rather than kit (ADR 0079): a blank, a vent, a shelf or a drawer; null for kit. Only rack-mount products are. */
  rackPart: z.enum(RACK_PARTS).nullable().default(null),
  /**
   * How long one is, in metres, for a cable (ADR 0106): printed big on its
   * cable labels with the colour the company gives that length. Null where
   * not given, as for everything that isn't a cable.
   */
  lengthM: metres.nullable().default(null),
  /**
   * Its own colour, where the same thing is held in more than one (ADR 0247): black drape and white drape are two products,
   * each with its colour, shown after its name. Null for the rest.
   */
  colour: colourText.default(null),
  /**
   * Help on site (ADR 0248): a link to its manual, and its set-up notes for whoever is standing in front of one, shown on
   * the page a scan of its label opens. Empty for none, as products made before it read.
   */
  manualLink: manualLink.default(''),
  setupNotes: setupNotes.default(''),
  /**
   * An LED panel's size and pixels (ADR 0207), which the screen builder on a quote works a screen out from, and the
   * receiving card inside it (ADR 0210), which says which processors drive it. Null or left out for everything that
   * isn't one.
   */
  panel: panelFacts.nullable().optional(),
})
/**
 * A product of our own that isn't a rack and has no size or stock code given (ADR 0074), as products made before racks read,
 * and no function test (ADR 0243, 0244), as products made before those read.
 */
export const PLAIN_PRODUCT = {
  functionMonths: null,
  functionAfterJob: false,
  isRack: false,
  code: '',
  units: null,
  depthMm: null,
  weightKg: null,
  powerW: null,
  dryHire: false,
  supplier: '',
  hireDayCents: null,
  rackMount: false,
  rackWidth: 'full',
  caseWidthMm: null,
  caseHeightMm: null,
  caseDepthMm: null,
  castors: false,
  powerLimitA: null,
  rackPart: null,
  lengthM: null,
  colour: null,
  manualLink: '',
  setupNotes: '',
} as const

export type Model = z.infer<typeof model> & {
  /**
   * Marked as added by mistake (audit finding 19): kept for the history, with
   * its items retired as `mistake` and its counts gone, and out of every list.
   */
  mistake: boolean
  /**
   * Its photo (ADR 0083): when it was put up, which makes its address
   * (productPhotoPath). Set by the server, never by an edit; none until
   * someone puts one up.
   */
  photo?: { at: string } | null
  /**
   * Its other photos (ADR 0233), after the cover, oldest first: each by its
   * id and when it was put up, which make its address
   * (productMorePhotoPath). Set by the server; left out when there are none.
   */
  morePhotos?: { id: string; at: string }[]
  /**
   * Its product number (ADR 0195): four digits, given by the server in turn,
   * the first part of its items' codes, "0123-004", never another's.
   * Null on a device until the server has given it.
   */
  codeNumber?: number | null
  /**
   * Added on Stock › Add products (ADR 0203) by someone who doesn't run the
   * stock, and not yet looked over by someone who does. Set by the server,
   * never by an edit; left out when it isn't.
   */
  toCheck?: boolean
  /**
   * When it was set to need a function test after every job (ADR 0244): only kit back from a job since then waits for one, so
   * setting it doesn't stop everything that came back before. Set by the server; left out while it isn't set, and on a device
   * until the server has heard of it.
   */
  functionAfterJobFrom?: string
  /**
   * Added by the office, for the warehouse to finish (ADR 0224): its weight,
   * power, photo, labels or a count. `by` is the email of who added it, empty
   * while sign-in is off. Set by the server, never by an edit; left out when
   * it isn't, or once marked finished. It leaves Stock › To finish by itself
   * once nothing is missing (finishGaps).
   */
  toFinish?: { by: string }
  /**
   * Made part of another product (ADR 0231): the one it is now. Set by the
   * server, never by an edit, and only with `mistake`, as it's out of every
   * list; left out for every other product.
   */
  mergedInto?: string
  /**
   * Products someone said look like it but aren't the same thing (ADR 0231),
   * so they aren't offered for combining with it again. Left out when none.
   */
  notSame?: string[]
  /**
   * What goes out with it (ADR 0245), in the order they're listed on a quote. Changed on its own from the product's
   * page (model.update), never when a product is made. Left out when it has none.
   */
  accessories?: Accessory[]
}

/** A product's accessories that are still in the stock list, each with its product: one removed since is passed over. */
export function accessoriesOf<M extends { id: string }>(m: { id: string; accessories?: readonly Accessory[] } | undefined, models: readonly M[]): (Accessory & { model: M })[] {
  return (m?.accessories ?? []).flatMap((a) => {
    const model = a.modelId === m!.id ? undefined : models.find((x) => x.id === a.modelId)
    return model ? [{ ...a, model }] : []
  })
}

/**
 * What a set of products brings with it (ADR 0245), as a package's kit does: the accessories of each that always come,
 * each product once with how many in all, leaving out anything the set already holds, which was put there on purpose.
 * Charged if any product it comes with charges for it.
 */
export function accessoriesWith(
  items: readonly { modelId: string; qty: number }[],
  models: readonly { id: string; accessories?: readonly Accessory[] }[]
): { modelId: string; qty: number; charged: boolean }[] {
  const held = new Set(items.map((i) => i.modelId))
  const out: { modelId: string; qty: number; charged: boolean }[] = []
  for (const i of items)
    for (const a of accessoriesOf(models.find((m) => m.id === i.modelId), models)) {
      if (a.offered || held.has(a.modelId)) continue
      const found = out.find((x) => x.modelId === a.modelId)
      if (found) {
        found.qty += a.qty * i.qty
        found.charged ||= a.charged
      } else out.push({ modelId: a.modelId, qty: a.qty * i.qty, charged: a.charged })
    }
  return out
}

/** Why an item is no longer stock. `mistake` is for one that never was: it's hidden everywhere but the history. */
export const RETIRED_REASONS = ['sold', 'scrapped', 'lost', 'stolen', 'mistake'] as const
export type RetiredReason = (typeof RETIRED_REASONS)[number]
export const RETIRED_LABELS: Record<RetiredReason, string> = { sold: 'Sold', scrapped: 'Scrapped', lost: 'Lost', stolen: 'Stolen', mistake: 'Added by mistake' }

/**
 * One numbered item. Its id is internal and never printed, so a worn label
 * can be replaced without touching its history. It lives at a place or in
 * a case, never both; neither while nobody has said where.
 */
export interface Asset {
  id: string
  modelId: string
  /** Its Session Hire number, as on its label. Given by the server; empty on a device until then. */
  number: string
  /** Numbers it had before a new label replaced them, oldest first. Never used again. */
  formerNumbers: string[]
  /** The manufacturer's serial. */
  serial: string
  /**
   * A tag it had before Session Hire's labels, such as an old asset number or
   * a maker's barcode, brought in with the stock list (ADR 0026), so scanning
   * it still finds the item. Empty for none; never one in Session Hire's form.
   */
  oldNumber: string
  /** When the stock list said its next PAT is due, used until a test is recorded here (ADR 0026); null for none. */
  patDue: string | null
  placeId: string | null
  caseId: string | null
  status: 'active' | 'retired'
  retiredReason: RetiredReason | null
  retiredNote: string | null
  notes: string
}

/** Where kit lives: the warehouse, a bay or shelf, a van, the repair bench. */
export const place = z.object({
  id,
  name: needed(200, "The place's name", "The place's name"),
  notes: text(2000, 'The notes'),
})
export type Place = z.infer<typeof place>

/** How many of a product are at a place or in a case. Gone once there are none. */
export interface Stock {
  /** From the product and where: see `stockId`. */
  id: string
  modelId: string
  placeId: string | null
  caseId: string | null
  qty: number
}

export interface StockEntities {
  model: Model
  asset: Asset
  place: Place
  stock: Stock
}
export const STOCK_ENTITY_NAMES = ['model', 'asset', 'place', 'stock'] as const

/** A place or a case, as commands name where something is. */
export interface Where {
  placeId: string | null
  caseId: string | null
}

/** The id of the counted stock of a product at a place or in a case, the same on every device. */
export const stockId = (modelId: string, w: Where) => `${modelId}@${w.placeId ? `p:${w.placeId}` : `c:${w.caseId}`}`

/** Cases inside cases, counted from the outermost: a rack in a truck pack is two deep. */
export const MAX_CASE_DEPTH = 5

/** The most of anything counted in one place. */
export const MAX_QTY = 1_000_000

/**
 * "SH-000123" from what a person types or a scanner reads: "SH-000123",
 * "sh 123", "SH123", "000123" or "123", or a label's link ending in
 * /a/000123. Undefined for anything else.
 */
export function normaliseNumber(text: string): string | undefined {
  const code = readCode(text)
  if (code) return code.code
  const t = text.trim().toUpperCase()
  const m = /^(?:SH[\s-]*)?(\d{1,6})$/.exec(t) ?? /\/A\/(\d{1,6})\/?$/.exec(t)
  if (!m || Number(m[1]) === 0) return undefined
  return `SH-${m[1]!.padStart(6, '0')}`
}

/**
 * Written in Session Hire's own form, "SH-000123" or "sh 123", or a code,
 * "0123-004" (ADR 0195), as against digits alone, which could be any old
 * tag (ADR 0026).
 */
export const inShForm = (text: string) => (/^\s*sh[\s-]*\d{1,6}\s*$/i.test(text) && normaliseNumber(text) !== undefined) || readCode(text) !== undefined

/**
 * A label's number in full, all six of its digits, as a scanner reads it or
 * a person copies it off the label: "SH-000123", "sh 000123", "000123", or
 * the label's link ending in /a/000123. Undefined for one that's shorter,
 * "123" or "SH-12", which may still be on its way to a longer one, so the
 * Stock search opens an item on its own only for a whole number (UX sweep,
 * 6 November 2026, move 8).
 */
export function wholeNumber(text: string): string | undefined {
  const t = text.trim().toUpperCase()
  if (/^(?:SH[\s-]*)?\d{6}$/.test(t) || /\/A\/\d{6}\/?$/.test(t)) return normaliseNumber(t)
  // A code is whole with all seven of its digits, as printed: "0123-004", not "5-004", which may be the end of one.
  return /^(?:[A-Z]{3}[\s-]*)?\d{4}[\s-]+\d{3}$/.test(t) || /^[A-Z]{3}[\s-]*\d{7}$/.test(t) ? readCode(t)?.code : undefined
}

/**
 * Codes that say what something is (ADR 0195): the product's number and the
 * item's, "0123-004", a d&b speaker and the fourth of them labelled. Digits
 * and a hyphen only, so a QR code, a Code 128 barcode and a keyboard scanner
 * all read them as printed, and always the same width, so a list of them
 * lines up. The hyphen tells one from an SH- number written short ("123"),
 * and from an old tag that is digits alone. Codes first went out with the
 * department's letters in front, "AUD-0123-004" (Colly dropped them the same
 * day, 24 November 2026), so a label printed then still reads as its code.
 */
const LETTERS_ONCE = /^(?:AUD|LGT|VID|LAS|STG|RIG|PWR|GEN)[\s-]*/
/**
 * The one example of a label's number shown wherever a person is asked for one, in the app and on the pages opened from a
 * link: a code as the labels read now. One page showed an SH- number of a length no label has (audit of 1 January 2027).
 */
export const CODE_EXAMPLE = '0123-004'
/** The most products there can be codes for, since their numbers are four digits. */
export const MAX_PRODUCT_NUMBER = 9999
/** The most items of one product there can be codes for, since their numbers are three digits. */
export const MAX_ITEM_NUMBER = 999

/** "0123", a product's part of its codes; empty until the server has given it a number. */
export const productCode = (m: Pick<Model, 'codeNumber'>) => (m.codeNumber ? String(m.codeNumber).padStart(4, '0') : '')

/**
 * A product's code on its own, "0123" as on a bag of cables, from what a person types or a scanner reads: exactly four digits, or
 * one of the department letters it was first printed with. A short SH- number written the same way gives way to it, since no
 * label had been stuck on anything by then (Colly, 24 November 2026).
 */
export function readProductCode(text: string): string | undefined {
  const t = text.trim().toUpperCase().replace(LETTERS_ONCE, '')
  return /^\d{4}$/.test(t) && Number(t) > 0 ? t : undefined
}

/** "0123-004" from a product's part and an item's number. */
export const itemCode = (prefix: string, n: number) => `${prefix}-${String(n).padStart(3, '0')}`

/**
 * A code as typed or scanned, in full: "0123-004", "123 4", or one printed
 * with letters in front before they were dropped, "AUD-0123-004". Undefined
 * for anything else, digits alone among them.
 */
export function readCode(text: string): { code: string; prefix: string; item: number } | undefined {
  const t = text.trim().toUpperCase()
  const lettered = LETTERS_ONCE.test(t)
  const rest = t.replace(LETTERS_ONCE, '')
  const m = /^(\d{1,4})[\s-]+(\d{1,3})$/.exec(rest) ?? (lettered ? /^(\d{4})(\d{3})$/.exec(rest) : null)
  if (!m || Number(m[1]) === 0 || Number(m[2]) === 0) return undefined
  const prefix = m[1]!.padStart(4, '0')
  const item = Number(m[2])
  return { code: itemCode(prefix, item), prefix, item }
}

const oneOrNone = [(w: Where) => !(w.placeId && w.caseId), { message: 'Something lives at a place or in a case, not both.' }] as const
const exactlyOne = [(w: Where) => !!w.placeId !== !!w.caseId, { message: 'Say where: a place or a case.' }] as const
const caseIsNumbered = [
  (m: { tracking?: Tracking; isCase?: boolean }) => !(m.isCase && m.tracking === 'bulk'),
  { message: 'A case has its own number, so it is numbered, not counted.' },
] as const
const rackIsOurs = [
  (m: { isRack?: boolean; dryHire?: boolean }) => !(m.isRack && m.dryHire),
  { message: 'A rack is built here, so it is ours, not dry hired.' },
] as const
const rackIsCase = [
  (m: { isRack?: boolean; isCase?: boolean }) => !(m.isRack && m.isCase === false),
  { message: 'A rack holds other kit, so it is a case.' },
] as const
const rackIsNotMounted = [
  (m: { isRack?: boolean; rackMount?: boolean }) => !(m.isRack && m.rackMount),
  { message: 'A rack holds rack-mount kit; it doesn\'t go on the rails of another.' },
] as const
const partIsMounted = [
  (m: { isRack?: boolean; rackMount?: boolean; rackPart?: RackPart | null }) => !(m.rackPart && (m.rackMount === false || m.isRack)),
  { message: 'A blank, vent, shelf or drawer goes on the rails, so it is rack-mount.' },
] as const
const somethingToChange = [
  (u: Record<string, unknown>) => Object.keys(u).some((k) => k !== 'id' && u[k] !== undefined),
  { message: 'Nothing to change.' },
] as const

const where = { placeId: id.nullable(), caseId: id.nullable() }
/** As typed or scanned; the server reads it as `normaliseNumber` does. Null: the next free number. */
const typedNumber = text(100, 'The number').nullable()
/** An old tag kept on an item (ADR 0026); left out by an older app, so optional. */
const oldNumber = text(100, 'The old number')
const patDue = day.nullable()

export const stockCommandSchemas = {
  'model.create': model.refine(...caseIsNumbered).refine(...rackIsCase).refine(...rackIsOurs).refine(...rackIsNotMounted).refine(...partIsMounted),
  /** Only the fields the person changed, as for jobs. */
  'model.update': z
    .object({
      id,
      name: model.shape.name.optional(),
      department: model.shape.department.optional(),
      category: model.shape.category.optional(),
      tracking: model.shape.tracking.optional(),
      isCase: model.shape.isCase.optional(),
      valueCents: model.shape.valueCents.optional(),
      notes: model.shape.notes.optional(),
      patMonths: months.optional(),
      liftingMonths: months.optional(),
      functionMonths: months.optional(),
      functionAfterJob: z.boolean().optional(),
      marginPct: marginTargetPct.nullable().optional(),
      aliases: model.shape.aliases.removeDefault().optional(),
      listId: model.shape.listId,
      isRack: z.boolean().optional(),
      code: stockCode.optional(),
      units: model.shape.units.removeDefault().optional(),
      depthMm: model.shape.depthMm.removeDefault().optional(),
      weightKg: model.shape.weightKg.removeDefault().optional(),
      powerW: model.shape.powerW.removeDefault().optional(),
      dryHire: z.boolean().optional(),
      supplier: model.shape.supplier.removeDefault().optional(),
      hireDayCents: model.shape.hireDayCents.removeDefault().optional(),
      rackMount: z.boolean().optional(),
      rackWidth: model.shape.rackWidth.removeDefault().optional(),
      caseWidthMm: model.shape.caseWidthMm.removeDefault().optional(),
      caseHeightMm: model.shape.caseHeightMm.removeDefault().optional(),
      caseDepthMm: model.shape.caseDepthMm.removeDefault().optional(),
      castors: z.boolean().optional(),
      powerLimitA: model.shape.powerLimitA.removeDefault().optional(),
      rackPart: model.shape.rackPart.removeDefault().optional(),
      lengthM: model.shape.lengthM.removeDefault().optional(),
      colour: model.shape.colour.removeDefault().optional(),
      manualLink: manualLink.optional(),
      setupNotes: setupNotes.optional(),
      panel: panelFacts.nullable().optional(),
      /** What goes out with it (ADR 0245), the whole list as it should now be; empty for none. */
      accessories: accessories.optional(),
    })
    .refine(...somethingToChange)
    .refine((u) => !u.accessories?.some((x) => x.modelId === u.id), { message: "A product can't be its own accessory." })
    .refine(...caseIsNumbered)
    .refine(...rackIsCase)
    .refine(...rackIsOurs)
    .refine(...rackIsNotMounted)
    .refine(...partIsMounted),
  /**
   * A new product from Stock › Add products (ADR 0203), which anyone may add: a product of our own, never a rack, dry hire or a
   * rack part, with what a photo and a look on the web can say of it. Changing it afterwards is stock's.
   */
  'model.add': model
    .pick({ id: true, name: true, department: true, category: true, tracking: true, isCase: true, valueCents: true, notes: true })
    .extend({
      patMonths: months.default(null),
      aliases: model.shape.aliases,
      units: model.shape.units,
      depthMm: model.shape.depthMm,
      weightKg: model.shape.weightKg,
      powerW: model.shape.powerW,
      rackMount: model.shape.rackMount,
      lengthM: model.shape.lengthM,
    })
    .refine(...caseIsNumbered),
  /**
   * What a photo of a product already on the list told (ADR 0219), filled in where the product has nothing: a category, a value,
   * a weight, power, rack units and depth, and other names added to its own. Anyone who adds products may; what's already there
   * is never changed, as changing it is stock's.
   */
  'model.fill': model
    .pick({ category: true, valueCents: true, weightKg: true, powerW: true, units: true, depthMm: true })
    .partial()
    .extend({ id, aliases: model.shape.aliases.removeDefault().optional() }),
  /** Looked over (ADR 0203): a product added by someone who doesn't run the stock is no longer waiting to be checked. */
  'model.checked': z.object({ id }),
  /** Finished (ADR 0224): a product the office added is no longer on the warehouse's To finish list, whatever it still lacks. */
  'model.finished': z.object({ id }),
  /** Refused while it has items, retired ones included, or counted stock. */
  'model.remove': z.object({ id }),
  /**
   * Added by mistake: the product and its items are hidden everywhere but
   * the history, its items retired as `mistake` and its counts taken away.
   * Refused while any of it is out on a job, on a job's kit, or in a case
   * that still holds kit.
   */
  'model.mistake': z.object({ id }),
  'place.upsert': place,
  /** Refused while anything is at it. */
  'place.remove': z.object({ id }),
  'asset.add': z
    .object({
      id,
      modelId: id,
      number: typedNumber,
      serial: text(100, 'The serial'),
      ...where,
      notes: text(2000, 'The notes'),
      /** One of those counted where it's going, not labelled until now: take one off the count. */
      fromCount: z.boolean(),
      oldNumber: oldNumber.default(''),
      patDue: patDue.default(null),
    })
    .refine(...oneOrNone),
  /** Field by field. A new product must be numbered, and a case if this holds anything. */
  'asset.update': z
    .object({
      id,
      modelId: id.optional(),
      serial: text(100, 'The serial').optional(),
      notes: text(2000, 'The notes').optional(),
      oldNumber: oldNumber.optional(),
      patDue: patDue.optional(),
    })
    .refine(...somethingToChange),
  /** Where it lives. A case takes everything in it along. */
  'asset.move': z.object({ id, ...where }).refine(...oneOrNone),
  /** A new label: the old number becomes a former one, never used again. */
  'asset.relabel': z.object({ id, number: typedNumber }),
  /** Kept, with its number, but no longer stock. A case is emptied first. */
  'asset.retire': z.object({ id, reason: z.enum(RETIRED_REASONS), note: text(500, 'The note') }),
  /** A retired item back in stock, such as a lost one that turned up. */
  'asset.reinstate': z.object({ id }),
  /** How many are there now, after counting. None takes the count away. */
  'stock.set': z.object({ modelId: id, ...where, qty: whole(0, MAX_QTY, 'How many') }).refine(...exactlyOne),
  /** Some of a count moved elsewhere; refused if fewer are there. */
  'stock.move': z
    .object({
      modelId: id,
      fromPlaceId: id.nullable(),
      fromCaseId: id.nullable(),
      toPlaceId: id.nullable(),
      toCaseId: id.nullable(),
      qty: whole(1, MAX_QTY, 'How many'),
    })
    .refine((m) => !!m.fromPlaceId !== !!m.fromCaseId && !!m.toPlaceId !== !!m.toCaseId, { message: 'Say where from and where to.' })
    .refine((m) => (m.fromPlaceId ?? m.fromCaseId) !== (m.toPlaceId ?? m.toCaseId), { message: "That's where they are already." }),
} as const

/** "€1,250", or "€12.50": the one rule for an amount that isn't a quote's line (money.ts). */
export function valueLabel(c: number): string {
  return euroWords(c)
}

/** "1 item", "12 items". */
export function plural(n: number, one: string, many: string = `${one}s`): string {
  return `${n.toLocaleString('en-IE')} ${n === 1 ? one : many}`
}

/**
 * Why a product can't be marked as added by mistake while some of it is
 * out with a job, in the same words on the phone and from the server:
 * "d&b Y10P is out with Nissan launch (SH-000001 and 5 counted). Scan it
 * back first."
 */
export function stillOutReason(product: string, out: readonly { what: string; job: string }[]): string {
  const jobs = [...new Set(out.map((o) => o.job))].sort((a, b) => a.localeCompare(b))
  const whats = out.length > 3 ? [...out.slice(0, 2).map((o) => o.what), `${out.length - 2} more`] : out.map((o) => o.what)
  const listed = whats.length < 2 ? whats[0] : `${whats.slice(0, -1).join(', ')} and ${whats.at(-1)}`
  const where = jobs.length === 1 ? `${jobs[0]} (${listed})` : `${jobs.length} jobs (${jobs.slice(0, 3).join(', ')}${jobs.length > 3 ? '…' : ''})`
  return `${product} is out with ${where}. Scan it back first.`
}
