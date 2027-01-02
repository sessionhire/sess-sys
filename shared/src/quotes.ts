import { z } from 'zod'
import { day } from './day.ts'
import { euroCents, needed, text, whole, wrongType } from './plain.ts'
import { DEPARTMENTS, marginTargetPct, type Department } from './stock.ts'
import { needs, type CertificateKind } from './crew-certificates.ts'
import type { JobBilling } from './billing.ts'
import type { DamageCharge, DamageStatement } from './damage.ts'
import type { QuotedJob } from './quoted-job.ts'

/**
 * Light finance (ADR 0042): a price list, quotes built from a job's kit and
 * crew, and the money they come to. The app is somewhere to see the money
 * and hand it on, not a ledger: nothing is sent to a client and nothing is
 * invoiced here. The office prints a quote as a PDF and sends it
 * themselves, and records what happened after, as it happened: the
 * client's answer, the invoice they wrote elsewhere, the day it was paid,
 * and the day a freelancer was paid.
 *
 * - **Prices**: a day price for each product and each crew role, and a
 *   discount for a client. A role with no price is quoted at the rate its
 *   crew were booked at.
 * - **Quotes**: one job's, in versions. A draft is changed as often as
 *   need be; once it's marked sent (or the client's answer is recorded) it
 *   stays as it was, and a change is a new version, so what the client saw
 *   is always there to read.
 * - **Irish VAT**: each line at 23%, 13.5% or 0%, worked out per rate on
 *   the net after the discount, in whole cents.
 *
 * Money is in euro cents everywhere, as for rates, so sums never drift.
 */

const id = z.string().min(1).max(64)

export const VAT_RATES = ['23', '13.5', '0'] as const
export type VatRate = (typeof VAT_RATES)[number]
export const VAT_LABELS: Record<VatRate, string> = { '23': '23%', '13.5': '13.5%', '0': '0%' }
/** The standard rate, for anything not said otherwise. 13.5% is for the few things Revenue puts at the reduced rate. */
export const STANDARD_VAT: VatRate = '23'
const PERCENT: Record<VatRate, number> = { '23': 23, '13.5': 13.5, '0': 0 }

/** What a line is: kit from the job's kit lines, crew from its calls, or anything else typed in (transport, a delivery). */
export const LINE_KINDS = ['kit', 'crew', 'other'] as const
export type LineKind = (typeof LINE_KINDS)[number]

/** How a line is charged: so much a day for the days charged, or once. */
export const LINE_PER = ['day', 'once'] as const
export type LinePer = (typeof LINE_PER)[number]

/**
 * How a product's price turns the days it's out into what's charged (ADR 0085), as Current RMS's three rate
 * definitions do: by the day; a "3 Day Week", where a week out is charged as three days at most; or by the week,
 * where the price is for a week and anything up to seven days is charged once. Since 30 November 2026 every product
 * is charged by one rule of the company's own (ADR 0222, Colly): a day price, a week out charged as three days and a
 * month as eight. The other three stay for quotes made before, a line charged as Current RMS charged it, and packages.
 */
export const RATE_RULES = ['month8', 'daily', 'week3', 'weekly'] as const
export type RateRule = (typeof RATE_RULES)[number]
export const RATE_LABELS: Record<RateRule, string> = { month8: '3 Day Week, 8 Day Month', daily: 'Daily', week3: '3 Day Week', weekly: 'Weekly' }
/** What the price is for, as a line says it: "€55.00 a day", "€120.00 a week". */
export const RATE_UNIT: Record<RateRule, 'day' | 'week'> = { month8: 'day', daily: 'day', week3: 'day', weekly: 'week' }

/** The rule every product is charged by (ADR 0222): only its day price is set. */
export const PRODUCT_RULE: RateRule = 'month8'
/** Days charged for a week out, and for a month (ADR 0222, Colly, 30 November 2026). */
export const WEEK_CHARGED_DAYS = 3
export const MONTH_CHARGED_DAYS = 8
/** The days a month out is, for the month's eight. */
export const MONTH_DAYS = 30

/** A product's price for a day, a week and a month (ADR 0222), from its day price. */
export const hireRates = (dayCents: number) => ({ day: dayCents, week: dayCents * WEEK_CHARGED_DAYS, month: dayCents * MONTH_CHARGED_DAYS })

/** What's charged for so many days out under a rule: days for Daily, 3 Day Week and Day, week, month; weeks for Weekly. */
export function chargedFor(rule: RateRule, out: number): number {
  const days = Math.max(0.5, out)
  if (rule === 'weekly') return Math.ceil(days / 7)
  if (rule === 'week3') return 3 * Math.floor(days / 7) + Math.min(3, Math.ceil(days % 7))
  if (rule === 'month8') {
    // Each whole month out is eight days; what's left is three days a week and the odd days up to three, never more than a month's.
    const left = days % MONTH_DAYS
    const inWeeks = WEEK_CHARGED_DAYS * Math.floor(left / 7) + Math.min(WEEK_CHARGED_DAYS, left % 7)
    return MONTH_CHARGED_DAYS * Math.floor(days / MONTH_DAYS) + Math.min(MONTH_CHARGED_DAYS, inWeeks)
  }
  return days
}

/** How a line's price reads after the figure: "once", "a day", "a week", or "a night" for the crew's rooms (ADR 0156). */
export const priceWords = (l: Pick<QuoteLine, 'per' | 'rate' | 'extra'>) =>
  l.per === 'once' ? 'once' : l.extra === 'accommodation' ? 'a night' : `a ${RATE_UNIT[l.rate ?? 'daily']}`

/** What a line given at no charge says on screen and on paper, where its amount goes (Colly, 14 November 2026: "No Charge"). */
export const NO_CHARGE = 'No charge'

/** The lines a quote works out for itself (ADR 0086), the crew's accommodation with them (ADR 0156). */
/** What can take a delivery out and bring it back (ADR 0201). */
export const DELIVERY_VEHICLES = ['van', 'truck'] as const
export type DeliveryVehicle = (typeof DELIVERY_VEHICLES)[number]
/** What a quote says about delivery and collection (ADR 0201): none, or which vehicle. */
export const DELIVERY_BY = ['none', ...DELIVERY_VEHICLES] as const
export type DeliveryBy = (typeof DELIVERY_BY)[number]
/** Which way it goes (Colly, 26 November 2026): there and back, or one way only. */
export const DELIVERY_TRIPS = ['both', 'delivery', 'collection'] as const
export type DeliveryTrips = (typeof DELIVERY_TRIPS)[number]

export const LINE_EXTRAS = ['travel', 'subsistence', 'accommodation', 'delivery'] as const
export type LineExtra = (typeof LINE_EXTRAS)[number]

/** A quote has room for this many lines: more than any job's kit and crew. */
export const MAX_LINES = 300

const DAYS_HINT = 'Days charged is a number of days, in halves, from 0.5 to 365.'
const lineDays = z
  .number({ error: DAYS_HINT })
  .min(0.5, DAYS_HINT)
  .max(365, DAYS_HINT)
  .refine((n) => Number.isInteger(n * 2), DAYS_HINT)
const QTY_HINT = 'How many is a whole number from 1 to 10,000.'
const lineQty = z.number({ error: QTY_HINT }).int(QTY_HINT).min(1, QTY_HINT).max(10_000, QTY_HINT)
const DISCOUNT_HINT = 'A discount is a percentage from 0 to 100, such as 10 or 12.5.'
export const discountPct = z
  .number({ error: DISCOUNT_HINT })
  .min(0, DISCOUNT_HINT)
  .max(100, DISCOUNT_HINT)
  .refine((n) => Number.isInteger(n * 10), DISCOUNT_HINT)
/** A day price, up to what any one thing could cost a day. */
const dayPrice = euroCents(100_000_00, 'A day price')
const LINE_DISCOUNT_HINT = 'A line’s discount is a percentage from 0 to 100, such as 30 or 12.5.'
const lineDiscount = z
  .number(wrongType(LINE_DISCOUNT_HINT))
  .min(0, LINE_DISCOUNT_HINT)
  .max(100, LINE_DISCOUNT_HINT)
  .refine((n) => Number.isInteger(n * 10), LINE_DISCOUNT_HINT)
const OUT_HINT = 'Days out is a number of days, in halves, from 0.5 to 365.'
const lineOut = z
  .number(wrongType(OUT_HINT))
  .min(0.5, OUT_HINT)
  .max(365, OUT_HINT)
  .refine((n) => Number.isInteger(n * 2), OUT_HINT)

const SUBHIRE_HINT = 'How many are hired in is a whole number from 0 to 10,000.'
const subhireQty = z.number(wrongType(SUBHIRE_HINT)).int(SUBHIRE_HINT).min(0, SUBHIRE_HINT).max(10_000, SUBHIRE_HINT)
/** What a line costs, up to what a whole quote could come to. */
const lineCost = euroCents(10_000_000_00, 'What a line costs')
export const SUPPLIER_LENGTH = 200

/** Room for what a package holds, as printed under its line. */
export const PACKAGE_INCLUDES_LENGTH = 1000

/** How an LED screen stands (ADR 0207): hung from truss on motors, or stood on the floor against truss uprights on base plates. */
export const SCREEN_STANDS = ['hung', 'ground'] as const
export type ScreenStands = (typeof SCREEN_STANDS)[number]
export const SCREEN_STANDS_LABELS: Record<ScreenStands, string> = { hung: 'Hung', ground: 'Ground stacked' }
/** The group an LED screen and its kit are listed under on a quote, until the office moves them. */
export const SCREEN_GROUP = 'LED screen'
/** The most panels across and down a screen is built from: 200 m of half-metre panels, which is more than any truss holds. */
export const MOST_SCREEN_COLS = 400
export const MOST_SCREEN_ROWS = 200
/**
 * The ways a screen's data lines, or its power circuits, are cabled on its wiring plan (ADR 0214): from one of its four
 * edges, or in the fewest cables. Left and right are as the plan is drawn, which is from behind, where a crew cables it:
 * the left is the audience's right.
 */
export const CABLED_FROM = ['top', 'bottom', 'left', 'right', 'fewest'] as const
export type CabledFrom = (typeof CABLED_FROM)[number]
/** A way in a few words, after "cabled": for a line of the history, or a notice that one was kept. */
export const CABLED_SAYS: Record<CabledFrom, string> = {
  top: 'from the top',
  bottom: 'from the bottom',
  left: "from the left as it's drawn",
  right: "from the right as it's drawn",
  fewest: 'in the fewest cables',
}
/**
 * What a screen's processor sends (ADR 0213): so many pictures a second, each colour in so many bits. A data line carries
 * so many bits a second, so a faster frame rate or a deeper colour leaves it fewer pixels. 60 Hz in 8-bit colour is what
 * every maker sizes a processor by, and what a screen is counted for unless its line says otherwise.
 */
export const SCREEN_HZ = [50, 60, 120] as const
export type ScreenHz = (typeof SCREEN_HZ)[number]
export const SCREEN_BITS = [8, 10, 12] as const
export type ScreenBits = (typeof SCREEN_BITS)[number]
export const USUAL_SCREEN_HZ: ScreenHz = 60
export const USUAL_SCREEN_BITS: ScreenBits = 8
const oneOf = <T extends number>(values: readonly T[], what: string) => z.number().refine((n): n is T => (values as readonly number[]).includes(n), `${what} isn't one a screen is counted for.`)

/**
 * The answers an LED screen was built from (ADR 0207), kept on its line so that pressing it opens the builder on them
 * again: which panel, how many across and down for one screen, and how it stands. The line's quantity is how many
 * screens like it. Its kit is the lines under it, counted for all of them. Whether every data line has a backup (ADR
 * 0209) is kept here too, only where it has: the kit says it by its counts alone, which the office can change. So are
 * its frame rate and colour depth (ADR 0213), each only where it isn't the usual one: the kit can't say them at all.
 */
export const lineScreen = z.object({
  panel: id,
  cols: whole(1, MOST_SCREEN_COLS, 'Panels across'),
  rows: whole(1, MOST_SCREEN_ROWS, 'Panels down'),
  stands: z.enum(SCREEN_STANDS),
  backup: z.boolean().optional(),
  hz: oneOf(SCREEN_HZ, 'That frame rate').optional(),
  bits: oneOf(SCREEN_BITS, 'That colour depth').optional(),
})
export type LineScreen = z.infer<typeof lineScreen>

/**
 * The quote a job's LED screens are wired from (ADR 0212): the one that counts (the invoiced one, else the newest that
 * has been sent), or with none sent yet its newest draft. `quotes` is the job's, newest first.
 */
export function quoteToWire<Q extends { status: string; invoicedOn?: string | null | undefined }>(quotes: readonly Q[]): Q | undefined {
  return quotes.find((q) => q.invoicedOn) ?? quotes.find((q) => q.status !== 'draft') ?? quotes[0]
}

export const quoteLine = z.object({
  id,
  kind: z.enum(LINE_KINDS),
  /** What the client reads: "d&b Y10P", "Audio tech (Show)", "Van and driver". */
  what: needed(200, 'What a line is for', 'What each line is for'),
  /** The product or crew call it was built from; null for one typed in. */
  ref: id.nullable(),
  /** Where it's listed on the quote: the kit's department, "Crew", or "Other". */
  group: text(60, 'The group'),
  qty: lineQty,
  /** Days charged: the days it's out or worked, unless the office charges fewer (a week for three, say). */
  days: lineDays,
  /** The price for one, for a day, or for the whole job when it's charged once. */
  unitCents: dayPrice,
  vat: z.enum(VAT_RATES),
  /**
   * Charged by the day (kit, crew), or once (delivery, transport, things sold). Left out by the app before it, which
   * meant by the day. A line charged once keeps 1 for its days, so a device from before reads the same amount.
   */
  per: z.enum(LINE_PER).optional(),
  /** The product a kit line is for, when it's one from the stock list: built from the job or picked on the quote. */
  modelId: id.nullable().optional(),
  /**
   * The product's rate rule (ADR 0085), for a line charged by it: `days` is then what the rule makes of `out`, the days
   * it's out, unless changed by hand. Under Weekly, `days` counts weeks and the price is for a week.
   */
  rate: z.enum(RATE_RULES).optional(),
  out: lineOut.optional(),
  /** Off this line alone, as a percentage, before any discount off the whole quote. */
  discountPct: lineDiscount.optional(),
  /**
   * A line the quote works out for itself (ADR 0086): the crew's travel to a venue far from Dublin, their
   * subsistence, or their accommodation when they stay over (ADR 0156). Worked out again on a draft whenever what it comes from changes, so it's never typed.
   */
  extra: z.enum(LINE_EXTRAS).optional(),
  /** The package a line was added from (ADR 0087), and what it held then, printed under it: "4 × Shure SM58, 2 × DI box". */
  packageId: id.optional(),
  includes: text(PACKAGE_INCLUDES_LENGTH, 'What a package includes').optional(),
  /**
   * The package's line this one is part of (ADR 0116): a package goes on as its line and the kit it holds, each a line
   * under it, shown folded under it on screen and printed under it on paper.
   */
  under: id.optional(),
  /**
   * An accessory of the product whose line it's under (ADR 0245): how many go with each one of that product, so its
   * count follows that line's until someone changes it. It goes out with the product, so the job's kit wants it, as it
   * doesn't what's built into a rack.
   */
  accessory: z.number().int().min(1).max(1000).optional(),
  /**
   * An LED screen (ADR 0207): the line the screen builder made, with the answers it was built from. Its kit is the
   * lines under it at their own prices, as for a package charged by its kit, and it has no price of its own.
   */
  screen: lineScreen.optional(),
  /**
   * A package priced as a whole (ADR 0116): what its items come to at the price list's prices, for one, a day or a week
   * as the line is charged, when it was added. Its price is a discount from this, and the quote says how much.
   */
  fullCents: dayPrice.optional(),
  /**
   * Given at no charge on purpose (audit of the quote flow, 8 November 2026, finding 1): cables, power, stands. Its price
   * is nothing, it's shown and printed as No charge (Colly, 14 November 2026), and it's never asked about as a line with no price. A product priced
   * at €0 on the price list goes on a quote this way.
   */
  included: z.literal(true).optional(),
  /**
   * Words only (ADR 0128; audit of the quote flow, finding 11): a heading or a note among the lines, "All cabling and
   * power included" or "Stage 2", printed as written with no numbers. Kept as one at nothing, charged once.
   */
  words: z.literal(true).optional(),
  /**
   * The cost side (ADR 0089), never printed: how many of a kit line are hired in from another company, and who from,
   * as a job's kit line has it (ADR 0014); and what the whole line costs Session Hire, before VAT. Left out, a crew line
   * costs its booked rate and our own kit nothing.
   */
  subhireQty: subhireQty.optional(),
  supplier: text(SUPPLIER_LENGTH, 'The supplier').optional(),
  costCents: lineCost.optional(),
})
export type QuoteLine = z.infer<typeof quoteLine>

/** A draft, still being put together; sent to the client; or answered by them. */
export const QUOTE_STATUSES = ['draft', 'sent', 'accepted', 'declined'] as const
export type QuoteStatus = (typeof QUOTE_STATUSES)[number]
export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = { draft: 'Draft', sent: 'Sent', accepted: 'Accepted', declined: 'Turned down' }

export interface Quote {
  id: string
  projectId: string
  /** 1, 2, 3…: given by the server in the order they're started, one job's at a time. */
  version: number
  status: QuoteStatus
  lines: QuoteLine[]
  /** Off everything, as a percentage: the client's usual discount when the quote was started, unless changed. */
  discountPct: number
  /** For the client, printed under the lines: what's included, how long the prices hold. */
  notes: string
  /** When it was first saved, and last changed. */
  madeAt: string
  savedAt: string
  /** The day the office marked it sent: they send it themselves. */
  sentOn: string | null
  /** The day the client's answer was recorded. */
  answeredOn: string | null
  /** Turned down, why, as the office heard it, and a note (research/quoting.md, feature 5); none for any other answer. */
  declinedWhy?: TurnDownReason | null
  declinedNote?: string
  /** The invoice the office wrote for it, elsewhere: the day, and its number as they wrote it. */
  invoicedOn: string | null
  invoiceRef: string
  paidOn: string | null
  /**
   * The quote's number (ADR 0084): the job's own, the same on every version, given by the server when the first version is
   * marked sent. None while it's only ever been a draft, and none on a quote sent before numbers.
   */
  number?: number | null
  /** How many days the prices hold from the day it's sent: 30 unless changed. */
  validDays?: number
  /** A deposit asked for before the job, as a percentage of the total with VAT; none unless set. */
  depositPct?: number | null
  /**
   * The price agreed before VAT, in cents (ADR 0085), in place of a discount percentage: the discount off the whole is
   * then whatever brings the lines to it. None unless agreed.
   */
  agreedCents?: number | null
  /** The job gives the crew their meals (ADR 0086), so no subsistence is charged. */
  mealsProvided?: boolean
  /** The job puts the crew up (ADR 0156), so no accommodation is charged. */
  accommodationProvided?: boolean
  /**
   * Delivery and collection (ADR 0201): none, by van or by truck. Left out until the office picks, when the quote takes
   * what the job starts on (a dry hire we deliver goes by van, anything else has none).
   */
  deliveryBy?: DeliveryBy
  /** A truck's delivery and collection is priced for each job (Colly, 26 November 2026): its price in cents, typed on the quote. */
  deliveryCents?: number | null
  /** Delivery and collection, or one of them only (ADR 0201, amended); left out is both. */
  deliveryTrips?: DeliveryTrips
  /**
   * Delivered and collected on each day of the job, not once at its start and end (Colly, 10 December 2026: "multiday
   * events where there is delivery and collection on each day"); left out is once.
   */
  deliveryEachDay?: boolean
  /** How far the venue is from Dublin city centre by road, each way, in km, as the office typed it; none takes it from the map. */
  travelKm?: number | null
  /**
   * Who at the client it's for (ADR 0128; audit of the quote flow, finding 6): one of the client's contacts by name, set
   * from Who asked and changed on the draft. Empty or none prints the client's first contact, as before.
   */
  forName?: string
  /**
   * The key in the client's link to this version (ADR 0121), /q/<key>: given by the server when the version is started.
   * The link answers only while the office has accepting online on. None on a version from before it, until then.
   */
  acceptToken?: string
  /**
   * Accepted by the client on their link (ADR 0121): the name they typed, and when, with their own reference (a purchase
   * order number, as a rule) when they gave one. None for an answer the office recorded.
   */
  acceptedOnline?: { name: string; at: string; ref?: string } | null
  /**
   * The client asked for changes on their link (user flows of 14 December 2026, finding 5): the name they typed, when, and
   * what they want changed. Stays on this version; the office answers by sending a new one, which has none.
   */
  changesAsked?: (ChangesAsk & { /** What they asked before that on this version, oldest first (ADR 0375): a second request never takes the place of the first. */ earlier?: ChangesAsk[] }) | null
  /**
   * What the client is shown of the lines (ADR 0295), on the client's side of the draft, the PDF, the printed page and
   * their link: each group's total alone, the lines without their price each, or the lines and their prices. Set on the
   * draft before it goes; a new version starts as the one before, and the first as group totals alone (Colly, 14 December
   * 2026). Left out, on a version from before it, is the lines and their prices, as it was sent.
   */
  clientShows?: ClientShows
  /**
   * A picture of its LED screens in the venue's 3D plan (ADR 0326), put on the draft by the office: what it's of, and when.
   * The picture itself is the server's to give. Shown to the client only while it's still of these screens there (`pictureStands`).
   */
  picture?: QuotePicture
  /**
   * The job this version is for (ADR 0307): while it's a draft, as the job was when its lines last had the job's days; once
   * it has gone, as the job was then, which is what the client is shown of it whatever the job does after. Given by the
   * server. Left out on a version that went before it was kept, which reads the job as it is.
   */
  forJob?: QuotedJob
  /**
   * The job has moved since this version went, and the office said it stands as it is all the same (ADR 0307): for which job,
   * by its mark (`jobMark`), so it's asked again if the job moves again, and when and who said it.
   */
  stands?: { for: string; at: string; by: string | null } | null
}

/** Where a screen is in a venue's plan (ADR 0326), in metres and degrees: its middle, x to the audience's right and z towards them, and its bottom edge off the floor. */
const metre = z.number().min(-5000).max(5000)
export const screenAt = z.object({ x: metre, z: metre, up: metre, turn: z.number().min(-360).max(360) })
export type ScreenAt = z.infer<typeof screenAt>
/** The most screens a picture has in it. */
export const MOST_PICTURED = 24
/** The largest a quote's picture may be, as a file. */
export const MAX_PICTURE_BYTES = 1024 * 1024

/** What the client can turn in 3D on their link (ADR 0336): the room with the screens in it, the screens alone, or nothing. */
export const CLIENT_TURNS = ['room', 'screens', 'nothing'] as const
export type ClientTurns = (typeof CLIENT_TURNS)[number]

/** A pictured screen as it's drawn: metres, and panels across and down. */
const screenDrawn = z.object({ w: z.number().positive().max(200), h: z.number().positive().max(100), cols: z.number().int().min(1).max(1000), rows: z.number().int().min(1).max(1000), hung: z.boolean() })

/** What a quote's picture is of, as the app says it: the plan, the screens on the quote (`screensMark`) and where each is. */
export const quotePictureOf = z.object({
  plan: id,
  mark: text(4000, 'The screens'),
  places: z.array(screenAt).min(1).max(MOST_PICTURED),
  /** Each of those screens, for the client to turn in 3D; left out by an app from before they could. */
  screens: z.array(screenDrawn).max(MOST_PICTURED).optional(),
  turns: z.enum(CLIENT_TURNS).optional(),
})
/** A quote's picture as it's kept, with the venue the plan is of, its size in pixels and when it was put on. */
export interface QuotePicture extends z.infer<typeof quotePictureOf> {
  venueId: string
  venue: string
  width: number
  height: number
  at: string
  /** The plan as it was when the screens were placed in it: another drawing or size since, and the room isn't shown round them. */
  placedIn?: string
}

/** What of a picture the client can turn: nothing, for one from before they could. */
export const clientTurns = (p: Pick<QuotePicture, 'places' | 'screens' | 'turns'>): ClientTurns => (p.screens?.length === p.places.length ? (p.turns ?? 'nothing') : 'nothing')

/** The LED screens on a quote, by their mark: how many of each, and what each is built of. The same while they're the same screens, whatever their kit costs. */
export const screensMark = (lines: readonly Pick<QuoteLine, 'qty' | 'screen'>[]): string =>
  lines.flatMap((l) => (l.screen ? [`${l.qty}:${l.screen.panel}:${l.screen.cols}x${l.screen.rows}:${l.screen.stands}`] : [])).join('|')

/** Whether a quote's picture is still of its screens, in the venue it's for: one that isn't is never shown to the client. */
export const pictureStands = (q: Pick<Quote, 'picture' | 'lines'>, venueId: string | undefined): boolean =>
  !!q.picture && q.picture.mark === screensMark(q.lines) && q.picture.venueId === venueId

/** What's said with the picture wherever the client sees it. */
export const pictureHeading = (p: Pick<QuotePicture, 'places' | 'venue'>) => `${p.places.length === 1 ? 'The LED screen' : 'The LED screens'} in ${p.venue}`
export const PICTURE_WORDS = 'Drawn from a plan of the venue, as a guide. The final position is agreed with you and the venue.'

/** What a quote shows the client of its lines (ADR 0295), least first. */
export const CLIENT_SHOWS = ['totals', 'lines', 'prices'] as const
export type ClientShows = (typeof CLIENT_SHOWS)[number]
/** What a job's first quote shows the client until the office says otherwise (Colly, 14 December 2026): each group's total. */
export const FIRST_CLIENT_SHOWS: ClientShows = 'totals'
/** What a version shows the client: a version from before the choice was sent with everything. */
export const clientShowsOf = (q: { clientShows?: ClientShows | null }): ClientShows => q.clientShows ?? 'prices'
/** The closing line under a quote's lines, as what it shows needs it said. */
export const pricesInWords = (shows: ClientShows) =>
  shows === 'totals'
    ? 'Prices are in euro: each group is the total for everything in it.'
    : shows === 'lines'
      ? 'Prices are in euro: each line is the total for how many, for the days charged or once.'
      : 'Prices are in euro: each line is how many, at its price, for the days charged or once.'

/**
 * The contact a quote is addressed to (ADR 0128): the one named as who it's for, as the client has them (so their role and
 * email come too), or just the name if they've since gone from the client; else the client's first contact.
 */
export function quoteContact<C extends { name: string }>(contacts: readonly C[], forName?: string): C | { name: string } | undefined {
  const name = forName?.trim()
  if (!name) return contacts[0]
  return contacts.find((c) => c.name.trim() === name) ?? { name }
}

/** One request for changes from the client's link: the name they typed, when, and what they want changed. */
export interface ChangesAsk {
  name: string
  at: string
  note: string
}

/** The most requests for changes one version of a quote keeps: past it the client is asked to ring or write, so none is dropped. */
export const MOST_CHANGE_ASKS = 20

/** Every request for changes on this version of a quote, oldest first (ADR 0375). */
export const changeAsks = (q: { changesAsked?: (ChangesAsk & { earlier?: ChangesAsk[] }) | null }): ChangesAsk[] =>
  q.changesAsked ? [...(q.changesAsked.earlier ?? []), { name: q.changesAsked.name, at: q.changesAsked.at, note: q.changesAsked.note }] : []

/** The client's link to a quote (ADR 0121), as a path on the app's own address. */
export const acceptPath = (token: string) => `/q/${token}`
/** The longest name a client can type to accept. */
export const ACCEPT_NAME_LENGTH = 120
/** The longest reference (a purchase order number) a client can give with their yes. */
export const ACCEPT_REF_LENGTH = 60
/** How long the changes a client asks for on their link can be. */
export const CHANGES_NOTE_LENGTH = 2000

/** Prices hold this long unless the quote says otherwise. */
export const DEFAULT_VALID_DAYS = 30

/**
 * What every printed quote says that isn't about the job (ADR 0084): the number the next one gets, the company's terms
 * and its bank details. One record, with the id "quoting". Money's, so only those who see money are sent it.
 */
export interface QuoteSettings {
  id: string
  /** The number the next quote gets; none set means one more than the highest given, or 1. */
  nextNumber: number | null
  terms: string
  bank: string
  /**
   * Travel and subsistence (ADR 0086): travel is charged on a job further than `travelFromKm` from Dublin city centre,
   * at the fuel a vehicle uses there and back; subsistence is so much a day for each of the crew. Left out by a
   * server from before them; a price not set yet is null, and that line isn't charged until it is.
   */
  travelFromKm?: number
  fuelCentsPerLitre?: number | null
  litresPer100Km?: number
  perDiemCents?: number | null
  /** The day the fuel price was last set, so the office can see when it wants checking. */
  fuelSetOn?: string | null
  /** Whether the server takes each new month's price from the AA's survey by itself; on unless turned off. */
  fuelAuto?: boolean
  /** The AA survey the fuel price came from, "October 2026"; null for one typed in. */
  fuelMonth?: string | null
  /** How many of the crew share a car to a job (ADR 0086): each car load is a trip. One unless set. */
  crewPerCar?: number
  /**
   * Accommodation (ADR 0156): past `stayFromKm` from Dublin city centre the crew stay over, and each crew night is
   * charged `roomCents`. Left out by a server from before it; a room price not set is null and charges nothing.
   */
  stayFromKm?: number
  roomCents?: number | null
  /**
   * A dry hire's delivery (ADR 0183, priced as of 15 November 2026): a set amount in cents covering the first
   * `deliveryBaseKm`, and each km past them at `deliveryCentsPerKm` (every km, with no set amount). Each is left out while
   * not set; with neither, a delivery puts no line on the quote and says so.
   */
  deliveryBaseCents?: number | null
  deliveryBaseKm?: number | null
  deliveryCentsPerKm?: number | null
  /**
   * Whether a quote can be sent to the client by email from the operations mailbox, with its PDF attached (ADR 0101).
   * Off until the office turns it on under Admin, as every way the app reaches anyone outside is (ADR 0048). Left out by
   * a server from before it.
   */
  emailQuotes?: boolean
  /**
   * Whether a job's damage statement can be emailed to the client from the operations mailbox, with its PDF attached (ADR
   * 0252, step 3). Off until the office turns it on under Admin, as every way the app reaches anyone outside is (ADR 0048).
   */
  emailDamage?: boolean
  /**
   * The staff copied in on every quote email (Colly, 14 December 2026), by their people records' ids: each a ticked box
   * in the compose box, taken off for one email by untucking it. Their addresses are their records', at the time it goes.
   */
  quoteCc?: string[]
  /**
   * Whether a client can accept a quote on its own link (ADR 0121), and whether the link goes in the email. Off until the
   * office turns it on under Admin, as every way the app reaches anyone outside is (ADR 0048). Left out by a server from
   * before it.
   */
  acceptOnline?: boolean
  /**
   * What our own kit costs us to run, as a share of what it's charged at (audit of the quote flow, 8 November 2026,
   * finding 19): wear, repairs, testing and the store. Null or left out until the office sets it, and then own kit is
   * left out of the margin's cost, and the margin says so.
   */
  ownKitCostPct?: number | null
  /**
   * Travel and warehouse days (ADR 0174): the share of a day rate a day of crew on one is paid and charged, as a
   * percentage. Left out by a server from before it, or until set, and then it's half.
   */
  reducedDayPct?: number
  /**
   * What a product should make a day it's charged (ADR 0188), as a share of what one cost to buy: the default target for
   * every product, which a product can raise on its own page. Null or left out until the office sets it, and then a
   * quote line's discount isn't coloured.
   */
  marginTargetPct?: number | null
}
export const QUOTE_SETTINGS_ID = 'quoting'

/** A product's price for a day, by the product's id. */
export interface ProductPrice {
  id: string
  dayCents: number
  /** How the price is charged (ADR 0085); Daily unless set. Under Weekly, `dayCents` is the price for a week. */
  rate?: RateRule
  /** Filled in from Current RMS (ADR 0132) rather than set here by hand; left out for one set here. */
  fromRms?: boolean
}

/**
 * What a crew role starts from when it is quoted or asked for, by the role as `roleKey` writes it, with the role as it was
 * typed: its price for a day to the client, and (ADR 0235) what a call for it starts with. Each is left out or null until
 * set; a role with none set has no record.
 */
export interface RolePrice {
  id: string
  role: string
  /** Its price for a day to the client; null quotes it at the rate its crew were asked for at. */
  dayCents: number | null
  /** The day rate its crew are asked for at, which Add a role starts from and a quote costs it at until someone is booked. */
  payCents?: number | null
  /** The lowest grade that suits it (ADR 0234), 2 Junior to 5 Lead; none is any. */
  gradeNeeded?: number | null
  /** Its department, over the one its name suggests. */
  department?: string | null
  /** The certificates its crew need. */
  needsCertificates?: CertificateKind[]
  /** A grade's own price and day rate (ADR 0236), over the role's; a grade with neither is left out. */
  byGrade?: GradeRates
}

/** What one grade of a role is priced and paid at, where that differs from the role's own. */
export interface GradeRate {
  dayCents?: number
  payCents?: number
}
/** By grade, 2 Junior to 5 Lead. */
export type GradeRates = { [grade: number]: GradeRate }

/** A role's grades with a price or a day rate of their own, tidied: whole grades 2 to 5, and nothing empty. */
export function tidyGradeRates(raw: unknown): GradeRates {
  const out: GradeRates = {}
  if (!raw || typeof raw !== 'object') return out
  for (const g of [2, 3, 4, 5]) {
    const r = (raw as Record<string, unknown>)[g] as GradeRate | undefined
    if (!r || typeof r !== 'object') continue
    const one: GradeRate = {}
    if (typeof r.dayCents === 'number' && Number.isInteger(r.dayCents) && r.dayCents >= 0) one.dayCents = r.dayCents
    if (typeof r.payCents === 'number' && Number.isInteger(r.payCents) && r.payCents >= 0) one.payCents = r.payCents
    if (one.dayCents !== undefined || one.payCents !== undefined) out[g] = one
  }
  return out
}

/** A role's grades after a change to some of them: each grade named takes what's given, null clearing it. */
export function gradeRatesWith(was: GradeRates | undefined, changes: readonly { grade: number; dayCents?: number | null; payCents?: number | null }[]): GradeRates {
  const next: Record<number, { dayCents?: number | null; payCents?: number | null }> = {}
  for (const [g, r] of Object.entries(tidyGradeRates(was))) next[Number(g)] = { ...r }
  for (const c of changes) {
    const one = { ...next[c.grade] }
    if (c.dayCents !== undefined) one.dayCents = c.dayCents
    if (c.payCents !== undefined) one.payCents = c.payCents
    next[c.grade] = one
  }
  return tidyGradeRates(next)
}

/** The price for a day of a role at a grade: the grade's own, else the role's. */
export const priceAtGrade = (r: Pick<RolePrice, 'dayCents' | 'byGrade'> | undefined, grade: number | null | undefined): number | undefined =>
  (grade != null ? r?.byGrade?.[grade]?.dayCents : undefined) ?? r?.dayCents ?? undefined
/** The day rate to crew for a role at a grade: the grade's own, else the role's. */
export const payAtGrade = (r: Pick<RolePrice, 'payCents' | 'byGrade'> | undefined, grade: number | null | undefined): number | undefined =>
  (grade != null ? r?.byGrade?.[grade]?.payCents : undefined) ?? r?.payCents ?? undefined

/** Whether anything is set for a role: with nothing, its record goes. */
export const roleHasDefaults = (r: Omit<RolePrice, 'id' | 'role'>) =>
  r.dayCents != null || r.payCents != null || r.gradeNeeded != null || !!r.department || (r.needsCertificates?.length ?? 0) > 0 || Object.keys(tidyGradeRates(r.byGrade)).length > 0

/** A client's usual discount, by the client's id. */
export interface ClientDiscount {
  id: string
  pct: number
}

/** When a freelancer was paid for an approved timesheet, by the timesheet's id (its booking's). */
export interface CostPaid {
  id: string
  paidOn: string
}

/**
 * A package (ADR 0087): kit quoted together at one price, as Current RMS's "Mic package" lines were. It goes on a quote
 * as one line, with what it holds printed under it.
 */
export interface Package {
  id: string
  name: string
  /** Where its line is listed on a quote, as kit is. */
  department: Department
  /** The price for the package, for a day, or a week under Weekly. */
  dayCents: number
  rate?: RateRule
  /** What it holds, from the stock list. */
  items: PackageItem[]
  /** Anything else it includes, printed after the items: "with clips and stands". */
  notes: string
}
export interface PackageItem {
  modelId: string
  qty: number
}

/**
 * A quote emailed to the client from the operations mailbox (ADR 0101): who it went to, when, by whom, and under what
 * subject, so the quote's page says what the client was sent and when. One record a send; sending again makes another.
 * The PDF that went, and the message's words, stay on the server, read back by their own route.
 */
export interface QuoteEmail {
  id: string
  quoteId: string
  projectId: string
  /** The quote's version and number as they were when it went. */
  version: number
  number: number | null
  /** When it went, by the server's clock. */
  at: string
  /** Who pressed Send: their name, or nothing while sign-in is off. */
  by: string
  /** The address it went from, and the ones it went to. */
  from: string
  to: string[]
  subject: string
  /** Whoever pressed Send, sent a copy of it (ADR 0171); null when no copy went. */
  copyTo: string | null
  /** The staff copied in on it, as the client saw them (Colly, 14 December 2026); left out by an older server. */
  cc?: string[]
  /** When the app read it back from the mailbox's Sent folder (ADR 0171); null until it has. */
  inSentAt: string | null
  /** Its conversation in the mailbox, to open in Gmail (ADR 0172). */
  threadId: string | null
  /** What came back in the week it's watched (ADR 0172): a bounce, for which addresses and why in words; a delay while the
   * mail system is still trying (gone once it bounces); and the client's replies, the latest with who from. */
  bounced: { at: string; to: string[]; why: string } | null
  delayed: { at: string; to: string[] } | null
  replies: number
  reply: { at: string; from: string } | null
}

/** How long a quote's email is watched for what comes back (ADR 0172). */
export const QUOTE_EMAIL_WATCH_DAYS = 7

/** The conversation in Gmail, opened as the mailbox (ADR 0172). */
export const gmailThreadUrl = (e: Pick<QuoteEmail, 'from' | 'threadId'>) => (e.threadId ? `https://mail.google.com/mail/u/${encodeURIComponent(e.from)}/#all/${encodeURIComponent(e.threadId)}` : null)

/** A sent version's latest email, when it bounced and nothing has gone since: what the office has to put right (ADR 0172). */
export function bouncedEmail(emails: readonly QuoteEmail[]): QuoteEmail | undefined {
  const latest = [...emails].sort((a, b) => b.at.localeCompare(a.at))[0]
  return latest?.bounced ? latest : undefined
}

export interface QuoteEntities {
  package: Package
  quote: Quote
  productPrice: ProductPrice
  rolePrice: RolePrice
  clientDiscount: ClientDiscount
  costPaid: CostPaid
  quoteSettings: QuoteSettings
  quoteEmail: QuoteEmail
  /** What a damage statement's line asks the client for (ADR 0252, step 2): money, so kept with it. */
  damageCharge: DamageCharge
  /** Whether a job's damage statement adds VAT (ADR 0252, step 2). */
  damageStatement: DamageStatement
  /** What the office said of a job's billing, where there's no invoice for it here (ADR 0306). */
  jobBilling: JobBilling
}
/**
 * Money's records. A role that can't see money (ADR 0042) is sent none of
 * them, so they never reach its phone: the server leaves them out of its
 * change feed.
 */
export const QUOTE_ENTITY_NAMES = ['quote', 'package', 'productPrice', 'rolePrice', 'clientDiscount', 'costPaid', 'quoteSettings', 'quoteEmail', 'damageCharge', 'damageStatement', 'jobBilling'] as const
/** With what was agreed for kit hired in (ADR 0254), kept apart from its order for the same reason. */
export const MONEY_ENTITY_NAMES: readonly string[] = [...QUOTE_ENTITY_NAMES, 'subhireOrderCost']

/** The same role however it's typed: "Audio Tech " and "audio tech" are one price. */
export const roleKey = (role: string) => role.trim().replace(/\s+/g, ' ').toLowerCase()

// A line under a package's line that has gone (two people on one draft, ADR 0113) is kept, listed as a line of its own.
const lines = z.array(quoteLine).max(MAX_LINES, `A quote has room for ${MAX_LINES} lines.`)
const answer = z.enum(['accepted', 'declined', 'none'])

/** Why a client turned a quote down (research/quoting.md, feature 5), as the office heard it. */
export const TURN_DOWN_REASONS = ['price', 'dates', 'elsewhere', 'off', 'unsaid'] as const
export type TurnDownReason = (typeof TURN_DOWN_REASONS)[number]
export const TURN_DOWN_LABELS: Record<TurnDownReason, string> = {
  price: 'The price',
  dates: 'The dates',
  elsewhere: 'Went with someone else',
  off: 'The event is off',
  unsaid: 'No reason given',
}
/** The longest note on why a quote was turned down. */
export const TURN_DOWN_NOTE_LENGTH = 300
const VALID_HINT = 'Prices hold for a whole number of days from 1 to 365.'
const validDays = z.number(wrongType(VALID_HINT)).int(VALID_HINT).min(1, VALID_HINT).max(365, VALID_HINT)
const DEPOSIT_HINT = 'A deposit is a whole percentage from 1 to 100, such as 25 or 50.'
const depositPct = z.number(wrongType(DEPOSIT_HINT)).int(DEPOSIT_HINT).min(1, DEPOSIT_HINT).max(100, DEPOSIT_HINT)
/** Up to eight figures, as Current RMS's are padded to ten. */
export const MAX_QUOTE_NUMBER = 99_999_999
const NUMBER_HINT = `A quote number is a whole number from 1 to ${MAX_QUOTE_NUMBER.toLocaleString('en-IE')}.`
const quoteNumber = z.number(wrongType(NUMBER_HINT)).int(NUMBER_HINT).min(1, NUMBER_HINT).max(MAX_QUOTE_NUMBER, NUMBER_HINT)
/** A price agreed for the whole quote, before VAT. */
const agreedCents = euroCents(10_000_000_00, 'The price agreed')
const CAR_HINT = 'How many share a car is a whole number from 1 to 8.'
const DELIVERY_KM_HINT = 'The km the set amount covers is a whole number from 0 to 1000.'
const STAY_HINT = 'The crew stay over past a whole number of km from 0 to 1,000.'
const KM_HINT = 'The distance is a whole number of km from 0 to 2,000.'
const travelKm = z.number(wrongType(KM_HINT)).int(KM_HINT).min(0, KM_HINT).max(2000, KM_HINT)
const FROM_HINT = 'Travel starts at a whole number of km from 0 to 1,000.'
/** Said when the share own kit costs to run isn't a whole number from 0 to 90. */
const REDUCED_HINT = 'A travel or warehouse day is a whole percentage of the day rate from 10 to 100, such as 50.'
const OWN_KIT_HINT = 'What own kit costs to run is a whole percentage from 0 to 90.'
const FUEL_HINT = 'The fuel price is in cent a litre, from 50 to 500, such as 174.9.'
const fuelPrice = z.number(wrongType(FUEL_HINT)).min(50, FUEL_HINT).max(500, FUEL_HINT).refine((n) => Number.isInteger(Math.round(n * 1000) / 100), FUEL_HINT)
const USE_HINT = 'What a vehicle uses is in litres for 100 km, from 1 to 40, such as 9.5.'
const fuelUse = z.number(wrongType(USE_HINT)).min(1, USE_HINT).max(40, USE_HINT).refine((n) => Number.isInteger(Math.round(n * 1000) / 100), USE_HINT)
/** Different products in one package. */
export const MOST_PACKAGE_ITEMS = 40
/** The company's terms, printed under every quote. */
export const TERMS_LENGTH = 4000

export const quoteCommandSchemas = {
  /**
   * Start a new version of a job's quote, or change its draft: every line,
   * the discount and the notes at once, as the screen has them. The server
   * numbers a new one.
   */
  'quote.save': z.object({
    id,
    projectId: id,
    lines,
    discountPct,
    notes: text(2000, 'The notes for the client'),
    // Optional, so a save from an app older than them leaves them as they were (ADR 0084).
    validDays: validDays.optional(),
    depositPct: depositPct.nullable().optional(),
    agreedCents: agreedCents.nullable().optional(),
    // Travel and subsistence (ADR 0086), left as they were by a save from an app older than them.
    mealsProvided: z.boolean().optional(),
    travelKm: travelKm.nullable().optional(),
    // Accommodation (ADR 0156), left as it was by a save from an app older than it.
    accommodationProvided: z.boolean().optional(),
    // Delivery and collection (ADR 0201): null for what the job starts on; left as it was by a save from an app older than it.
    deliveryBy: z.enum(DELIVERY_BY).nullable().optional(),
    deliveryCents: euroCents(100_000_00, 'The truck’s price').nullable().optional(),
    deliveryTrips: z.enum(DELIVERY_TRIPS).nullable().optional(),
    deliveryEachDay: z.boolean().optional(),
    // Who it's for (ADR 0128), left as it was by a save from an app older than it.
    forName: text(200, 'Who the quote is for').optional(),
    /**
     * What the draft held when this device's changes began (ADR 0113): each line's mark and the terms. The server keeps
     * what changed elsewhere since and the save didn't touch. Left out, by an app older than it, the save is the draft.
     */
    base: z
      .object({
        lines: z.record(z.string().max(64), z.string().max(16)).refine((r) => Object.keys(r).length <= MAX_LINES, 'Too many lines.'),
        discountPct: z.number(),
        notes: z.string().max(2000),
        validDays: z.number().nullable(),
        depositPct: z.number().nullable(),
        agreedCents: z.number().nullable(),
        mealsProvided: z.boolean(),
        travelKm: z.number().nullable(),
        accommodationProvided: z.boolean().optional(),
        deliveryBy: z.enum(DELIVERY_BY).nullable().optional(),
        deliveryCents: z.number().nullable().optional(),
        deliveryTrips: z.enum(DELIVERY_TRIPS).nullable().optional(),
        deliveryEachDay: z.boolean().optional(),
        forName: z.string().max(200).optional(),
      })
      .optional(),
  }),
  /** What the client is shown of a draft's lines (ADR 0295): its groups' totals, its lines, or its lines and their prices. */
  'quote.shows': z.object({ id, shows: z.enum(CLIENT_SHOWS) }),
  /** The office sent it to the client themselves (the app sends nothing): from now on it stays as it is. */
  'quote.sent': z.object({ id, on: day }),
  /** What the client said, as the office heard it, or "none" to take a mistaken answer back. */
  'quote.answer': z.object({
    id,
    answer,
    on: day,
    // Turned down, why (research/quoting.md, feature 5): optional, so an app older than it, and a quick "no", still answer.
    why: z.enum(TURN_DOWN_REASONS).optional(),
    note: text(TURN_DOWN_NOTE_LENGTH, 'Why it was turned down').optional(),
  }),
  /**
   * Delete a version of a quote (ADR 0135): an admin's alone, with what the person typed to say they meant it, which the
   * server checks too. It goes from every device and the client's link stops, but the server keeps it, so it can be put
   * back from the history.
   */
  'quote.delete': z.object({ id, typed: z.string().max(40) }),
  /**
   * Drop an amendment (ADR 0173): a draft made from a version the client already has, never sent, goes, and the version
   * the client has is the quote again. The office's, as making it was; a job's only quote is an admin's to delete.
   */
  'quote.drop': z.object({ id }),
  /**
   * The job has moved since a version went, and the version stands as it is (ADR 0307): for the job by its mark, as the
   * person saw it, or null to take that back.
   */
  'quote.stands': z.object({ id, for: z.string().min(1).max(20).nullable() }),
  /** The invoice for an accepted quote, written outside the app: the day and its number, or null to take it back. */
  'quote.invoiced': z.object({ id, on: day.nullable(), ref: text(60, 'The invoice number') }),
  /** The day an invoiced quote was paid, or null to take it back. */
  'quote.paid': z.object({ id, on: day.nullable() }),
  /**
   * What every printed quote says (ADR 0084): the number the next quote gets (null to carry on from the highest given),
   * the company's terms and its bank details.
   */
  'quoting.update': z.object({ nextNumber: quoteNumber.nullable(), terms: text(TERMS_LENGTH, 'The terms'), bank: text(500, 'The bank details') }),
  /**
   * How travel and subsistence are charged (ADR 0086): how far from Dublin city centre before travel is, the fuel
   * price and what a vehicle uses, and the per diem for each of the crew a day. Null for a price not set.
   */
  'quoting.travel': z.object({
    travelFromKm: z.number(wrongType(FROM_HINT)).int(FROM_HINT).min(0, FROM_HINT).max(1000, FROM_HINT),
    fuelCentsPerLitre: fuelPrice.nullable(),
    litresPer100Km: fuelUse,
    perDiemCents: euroCents(1000_00, 'A per diem').nullable(),
    on: day,
    // Left as they were by a save from an app older than them.
    fuelAuto: z.boolean().optional(),
    /** The AA survey a price read with "Read the AA's price" came from; null for one typed in. */
    fuelMonth: text(40, "The survey's month").nullable().optional(),
    crewPerCar: z.number(wrongType(CAR_HINT)).int(CAR_HINT).min(1, CAR_HINT).max(8, CAR_HINT).optional(),
    // Accommodation (ADR 0156): how far before the crew stay over, and a room a night. Left as they were by an older app.
    stayFromKm: z.number(wrongType(STAY_HINT)).int(STAY_HINT).min(0, STAY_HINT).max(1000, STAY_HINT).optional(),
    roomCents: euroCents(1000_00, 'A room a night').nullable().optional(),
  }),
  /** Whether quotes can be sent to the client by email from the operations mailbox (ADR 0101). The office's to decide, under Admin. */
  'quoting.email': z.object({ on: z.boolean() }),
  /** The staff copied in on every quote email, by their people records (Colly, 14 December 2026). The office's, under Admin. */
  'quoting.quoteCc': z.object({ people: z.array(z.string().min(1).max(64)).max(10, 'Up to 10 people, please.') }),
  /** Whether a client can accept a quote on its own link (ADR 0121). The office's to decide, under Admin. */
  'quoting.online': z.object({ on: z.boolean() }),
  /**
   * What a dry hire's delivery is charged (ADR 0183): a set amount covering the first so many km, and each km past them;
   * null for not set. The set amount and its km are left as they were by an app from before them.
   */
  'quoting.delivery': z.object({
    baseCents: euroCents(10_000_00, 'The set amount for a delivery').nullable().optional(),
    baseKm: z.number(wrongType(DELIVERY_KM_HINT)).int(DELIVERY_KM_HINT).min(0, DELIVERY_KM_HINT).max(1000, DELIVERY_KM_HINT).nullable().optional(),
    centsPerKm: euroCents(100_00, 'A km of delivery').nullable(),
  }),
  /** What own kit costs us to run, as a share of its price (finding 19 of the quote flow audit); null for not set. */
  'quoting.ownKit': z.object({ costPct: z.number(wrongType(OWN_KIT_HINT)).int(OWN_KIT_HINT).min(0, OWN_KIT_HINT).max(90, OWN_KIT_HINT).nullable() }),
  /** What every product should make a day it's charged, as a share of what one cost to buy (ADR 0188); null for not set. */
  'quoting.marginTarget': z.object({ pct: marginTargetPct.nullable() }),
  /** The share of a day rate a travel or warehouse day is paid and charged at (ADR 0174), as a whole percentage. */
  'quoting.reducedDays': z.object({ pct: z.number(wrongType(REDUCED_HINT)).int(REDUCED_HINT).min(10, REDUCED_HINT).max(100, REDUCED_HINT) }),
  /** A product's day price; null takes it off the price list. */
  'price.product': z.object({ modelId: id, dayCents: dayPrice.nullable(), rate: z.enum(RATE_RULES).optional() }),
  /**
   * Give each product on the price list the rate rule Current RMS charged it by most (ADR 0085), from the quotes read
   * from it. Products with a rule already set keep it unless `all`.
   */
  'price.rulesFromRms': z.object({ all: z.boolean() }),
  /**
   * Fill the price list in with each product's hire price from Current RMS (ADR 0132), as last read there: products
   * with no price, and those whose price came from Current RMS before. A price set here by hand is kept unless
   * `overwrite`.
   */
  'price.fromRms': z.object({ overwrite: z.boolean() }),
  /** Add or change a package (ADR 0087): its name, where it's listed, its price and rule, and what it holds. */
  'package.save': z.object({
    id,
    name: needed(200, 'The package’s name', 'A name for the package'),
    department: z.enum(DEPARTMENTS),
    dayCents: dayPrice,
    rate: z.enum(RATE_RULES),
    items: z
      .array(z.object({ modelId: id, qty: lineQty }))
      .max(MOST_PACKAGE_ITEMS, `A package holds up to ${MOST_PACKAGE_ITEMS} different products.`)
      .refine((items) => new Set(items.map((i) => i.modelId)).size === items.length, 'Each product is in a package once, with how many.'),
    notes: text(300, 'What else it includes'),
  }),
  /** Take a package off the price list. Quotes it's on keep their line as it was. */
  'package.remove': z.object({ id }),
  /** A crew role's day price; null quotes it at its booked rate again. */
  'price.role': z.object({ role: needed(100, 'The role', 'A role'), dayCents: dayPrice.nullable() }),
  /**
   * What a call for a role starts with (ADR 0235): the day rate its crew are asked for at, the grade it needs, its
   * department and the certificates its crew need. Only what's sent changes; null, or no certificates, clears one.
   */
  'role.defaults': z.object({
    role: needed(100, 'The role', 'A role'),
    payCents: dayPrice.nullable().optional(),
    gradeNeeded: whole(2, 5, 'The grade needed').nullable().optional(),
    department: text(60, 'The department').nullable().optional(),
    needsCertificates: needs.optional(),
    /** Grades with a price or a day rate of their own (ADR 0236): each one named takes what's given, null for the role's own. */
    grades: z
      .array(z.object({ grade: whole(2, 5, 'The grade'), dayCents: dayPrice.nullable().optional(), payCents: dayPrice.nullable().optional() }))
      .max(4)
      .optional(),
  }),
  /** A client's usual discount; null for none. */
  'price.client': z.object({ clientId: id, pct: discountPct.nullable() }),
  /** The day a freelancer was paid for an approved timesheet, or null to take it back. */
  'cost.paid': z.object({ id, on: day.nullable() }),
} as const

// The sums.

/** A line's amount: how many, for how many days, at the price for one a day, to the cent. */
export const lineCents = (l: Pick<QuoteLine, 'qty' | 'days' | 'unitCents' | 'per' | 'discountPct'>) =>
  Math.round(l.qty * (l.per === 'once' ? 1 : l.days) * l.unitCents * (1 - (l.discountPct ?? 0) / 100))

/**
 * What a line's own discount takes off it, in cents (Colly, 26 November 2026): the amount before the discount less the amount
 * after it. Nothing for a line with no discount, given at no charge, or with no price.
 */
export function lineDiscountCents(l: Pick<QuoteLine, 'qty' | 'days' | 'unitCents' | 'per' | 'discountPct' | 'included' | 'words'>): number {
  if (!l.discountPct || l.included || l.words || !(l.unitCents > 0)) return 0
  return lineCents({ ...l, discountPct: undefined }) - lineCents(l)
}

/** Whether any line of a quote has a discount of its own to show, so the printed quote gives discounts a column (Colly, 26 November 2026). */
export const anyLineDiscount = (lines: readonly Pick<QuoteLine, 'qty' | 'days' | 'unitCents' | 'per' | 'discountPct' | 'included' | 'words'>[]) =>
  lines.some((l) => lineDiscountCents(l) > 0)

/**
 * What a line costs Session Hire (ADR 0089), before VAT: what's typed on it, or else, for crew, what they're booked
 * at for the days charged, and for our own kit the share of its price it costs to run, once that's set, or nothing. Undefined while it isn't known: kit hired in, or anything
 * else, with no cost typed yet, or crew at a role nobody's been booked at.
 */
export function lineCostOf(
  l: Pick<QuoteLine, 'kind' | 'qty' | 'days' | 'unitCents' | 'per' | 'discountPct' | 'subhireQty' | 'costCents' | 'extra' | 'words'>,
  bookedCents?: number,
  ownKitPct?: number | null
): number | undefined {
  if (l.costCents !== undefined) return l.costCents
  if (l.kind === 'crew') return bookedCents === undefined ? undefined : Math.round(l.qty * (l.per === 'once' ? 1 : l.days) * bookedCents)
  // Own kit costs the share the office has set of what it's charged at (finding 19 of the quote flow audit), or nothing.
  if (l.kind === 'kit') return l.subhireQty ? undefined : ownKitPct ? Math.round((lineCents(l) * ownKitPct) / 100) : 0
  // Words between lines charge and cost nothing.
  if (l.words) return 0
  // Travel, subsistence and accommodation go on to the crew as they're charged (ADR 0086, ADR 0156): fuel, their per diem, rooms.
  return l.extra ? lineCents(l) : undefined
}

/** How a line's margin stands against its target (ADR 0188): at or above it, from half of it up, or below half. */
export type MarginMark = 'good' | 'short' | 'bad'

/** The target a product's own page set, when it's above the office's for every product, or else the office's; null when neither is set. */
export const marginTargetOf = (officePct: number | null | undefined, productPct: number | null | undefined): number | null =>
  Math.max(officePct ?? 0, productPct ?? 0) || null

/**
 * How a kit line's margin stands against what the product should make (Colly, 18 November 2026; ADR 0188). The target
 * is a share of what one cost to buy, for each one on the line and each day it's charged; the margin is what the line
 * comes to after its discount, less what it costs. At or above the target is good, from half of it short, under half
 * bad. Undefined for a line it doesn't fit: not our own kit, or no value or target to measure by.
 */
export function marginMark(
  l: Pick<QuoteLine, 'kind' | 'qty' | 'days' | 'unitCents' | 'per' | 'discountPct' | 'subhireQty' | 'costCents' | 'extra' | 'words' | 'included'>,
  valueCents: number | null | undefined,
  targetPct: number | null | undefined,
  ownKitPct?: number | null
): MarginMark | undefined {
  if (l.kind !== 'kit' || l.words || l.included || l.subhireQty || !valueCents || !targetPct || l.qty <= 0) return undefined
  const target = (valueCents * targetPct * l.qty * (l.per === 'once' ? 1 : l.days)) / 100
  const made = lineCents(l) - (lineCostOf(l, undefined, ownKitPct) ?? 0)
  return made >= target ? 'good' : made >= target / 2 ? 'short' : 'bad'
}

export interface QuoteMargin {
  /** What the lines with a cost known come to costing. */
  cost: number
  /** Before VAT, after every discount, less the cost. */
  margin: number
  /** The margin as a part of what's charged before VAT, to one place; null when nothing is charged. */
  pct: number | null
  /** Lines whose cost isn't known yet, left out of the cost. */
  unknown: number
  /** Whether own kit is on it at no cost because what it costs to run isn't set, so the margin says so. */
  ownUncosted?: true
}

/** What a quote makes (ADR 0089): what it's charged before VAT, after every discount, less what its lines cost. */
export function quoteMargin(net: number, costs: readonly (number | undefined)[], ownUncosted = false): QuoteMargin {
  const cost = costs.reduce<number>((sum, c) => sum + (c ?? 0), 0)
  const margin = net - cost
  return { cost, margin, pct: net ? Math.round((margin / net) * 1000) / 10 : null, unknown: costs.filter((c) => c === undefined).length, ...(ownUncosted ? { ownUncosted: true as const } : {}) }
}

/** Whether a quote's margin leaves own kit uncosted: own kit is on it, with nothing typed, and no share set to cost it by. */
export const ownKitUncosted = (lines: readonly Pick<QuoteLine, 'kind' | 'subhireQty' | 'costCents'>[], ownKitPct: number | null | undefined) =>
  !ownKitPct && lines.some((l) => l.kind === 'kit' && !l.subhireQty && l.costCents === undefined)

/** What a package holds, as printed under its line: "4 × Shure SM58, 2 × DI box, with clips and stands". */
export function packageIncludes(p: Pick<Package, 'items' | 'notes'>, nameOf: (modelId: string) => string | undefined): string {
  const items = p.items.map((i) => `${i.qty} × ${nameOf(i.modelId) ?? 'a product no longer listed'}`).join(', ')
  const notes = p.notes.trim()
  return (items && notes ? `${items}, ${notes}` : items || notes).slice(0, PACKAGE_INCLUDES_LENGTH)
}

/** What a package's items come to at the price list's prices (ADR 0116), and how many of them have no price to count. */
export interface PackageWorth {
  /** For a day, or for a week when the package is charged weekly. */
  cents: number
  /** Items with no price, or priced for a week when the package is by the day (or the other way), left out of `cents`. */
  unpriced: number
}

/**
 * What a package's items come to (ADR 0116): each product's price times how many, for the package's own unit, a day or a
 * week. A package starts at this, and a price of its own is a discount from it.
 */
export function packageWorth(
  p: Pick<Package, 'items'> & { rate?: RateRule },
  priceOf: (modelId: string) => { cents?: number; rate?: RateRule }
): PackageWorth {
  const unit = RATE_UNIT[p.rate ?? 'daily']
  let cents = 0
  let unpriced = 0
  for (const i of p.items) {
    const price = priceOf(i.modelId)
    if (price.cents === undefined || RATE_UNIT[price.rate ?? 'daily'] !== unit) unpriced++
    else cents += price.cents * i.qty
  }
  return { cents, unpriced }
}

/** What a package's own price takes off its items' total (ADR 0116): the euro and the percentage, to one place. */
export function packageSaving(fullCents: number, priceCents: number): { cents: number; pct: number } | undefined {
  if (!(fullCents > 0 && priceCents > 0 && priceCents < fullCents)) return undefined
  const cents = fullCents - priceCents
  return { cents, pct: Math.round((cents / fullCents) * 1000) / 10 }
}

/**
 * What a package's line saves on its items (ADR 0116), for its days and how many, before any discount off the line or the
 * quote: nothing unless it was priced below them.
 */
export function lineSaving(l: Pick<QuoteLine, 'qty' | 'days' | 'unitCents' | 'per' | 'fullCents'>): number {
  if (!l.fullCents || !(l.unitCents > 0) || l.unitCents >= l.fullCents) return 0
  const plain = { qty: l.qty, days: l.days, per: l.per }
  return lineCents({ ...plain, unitCents: l.fullCents }) - lineCents({ ...plain, unitCents: l.unitCents })
}

export interface RateTotal {
  rate: VatRate
  /** The lines at this rate, before the discount. */
  before: number
  discount: number
  net: number
  vat: number
  gross: number
}

export interface QuoteTotals {
  /** Every line, after its own discount and before the discount off the whole. */
  subtotal: number
  discount: number
  /** The discount off the whole as a percentage: the one set, or what an agreed price comes to, to one place. */
  discountPct: number
  net: number
  vat: number
  gross: number
  /** By VAT rate, in the order of VAT_RATES, only the rates that have lines. */
  rates: RateTotal[]
}

/**
 * What a quote comes to. The discount comes off each rate's lines, and the
 * VAT is worked out on what's left at that rate, each to the cent, as an
 * invoice has it; the totals are the sums of those, so they always add up.
 */
export function quoteTotals(q: {
  lines: readonly Pick<QuoteLine, 'qty' | 'days' | 'unitCents' | 'vat' | 'per' | 'discountPct'>[]
  discountPct: number
  agreedCents?: number | null
}): QuoteTotals {
  const at = VAT_RATES.map((rate) => ({ rate, lines: q.lines.filter((l) => l.vat === rate) })).filter((r) => r.lines.length)
  const befores = at.map((r) => r.lines.reduce((sum, l) => sum + lineCents(l), 0))
  const subtotal = befores.reduce((a, b) => a + b, 0)
  // An agreed price (ADR 0085) is a discount of whatever brings the lines to it, shared across the rates by their part
  // of the whole, the last taking what rounding leaves so it comes to the cent.
  const agreed = q.agreedCents ?? null
  const off = agreed === null ? null : Math.max(0, subtotal - agreed)
  let left = off ?? 0
  const rates: RateTotal[] = at.map((r, i) => {
    const before = befores[i]!
    let discount: number
    if (off === null) discount = Math.round((before * q.discountPct) / 100)
    else {
      discount = i === at.length - 1 ? left : subtotal ? Math.round((off * before) / subtotal) : 0
      left -= discount
    }
    const net = before - discount
    const vat = Math.round((net * PERCENT[r.rate]) / 100)
    return { rate: r.rate, before, discount, net, vat, gross: net + vat }
  })
  const sum = (k: keyof Omit<RateTotal, 'rate'>) => rates.reduce((s, r) => s + r[k], 0)
  const discount = sum('discount')
  const discountPct = off === null ? q.discountPct : subtotal ? Math.round((discount / subtotal) * 1000) / 10 : 0
  return { subtotal, discount, discountPct, net: sum('net'), vat: sum('vat'), gross: sum('gross'), rates }
}

/** "€1,250.00": always to the cent, as a quote and an invoice write it. */
export function money(cents: number): string {
  const sign = cents < 0 ? '−' : ''
  return `${sign}€${(Math.abs(cents) / 100).toLocaleString('en-IE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** "1 day", "1.5 days", "3 days". */
export const daysWord = (n: number) => `${n.toLocaleString('en-IE')} day${n === 1 ? '' : 's'}`

/** "12.5%". */
export const pctWord = (n: number) => `${n.toLocaleString('en-IE')}%`

/**
 * "4 × €45.00 a day × 3 days", "12 × €55.00 a week × 1 week", "€150.00 once", with a line's discount after: a line's sum in
 * words, under its name where there is no room for a column each (the app on a phone, the client's link).
 */
export function chargeWords(r: QuoteLine, prices = true): string {
  // Given at no charge on purpose (audit of the quote flow, 8 November 2026, finding 1).
  if (r.included) return r.qty === 1 ? NO_CHARGE : `${r.qty}, ${NO_CHARGE.toLowerCase()}`
  // Without its price each (ADR 0295): how many, for how long, and any discount, the amount saying what it comes to.
  if (!prices) {
    const less = r.discountPct ? `, less ${pctWord(r.discountPct)}` : ''
    if (r.per === 'once') return `${r.qty === 1 ? 'Once' : `${r.qty}, once`}${less}`
    if (r.rate === 'weekly') return `${r.qty} × ${r.days} week${r.days === 1 ? '' : 's'}${less}`
    return `${r.qty} × ${daysWord(r.days)}${less}`
  }
  const each = r.unitCents ? money(r.unitCents) : 'no price'
  const off = r.discountPct ? `, less ${pctWord(r.discountPct)}` : ''
  if (r.per === 'once') return `${r.qty === 1 ? '' : `${r.qty} × `}${each} once${off}`
  if (r.rate === 'weekly') return `${r.qty} × ${each} a week × ${r.days} week${r.days === 1 ? '' : 's'}${off}`
  const rule = (r.rate === 'week3' || r.rate === 'month8') && r.out !== undefined && r.out !== r.days ? ` (${daysWord(r.out)} out, ${RATE_LABELS[r.rate]})` : ''
  return `${r.qty} × ${each} a day × ${daysWord(r.days)}${rule}${off}`
}

// Building a quote from a job.

/** A kit line as a quote needs it. */
export interface KitToQuote {
  id: string
  modelId: string
  name: string
  /** The department's name, as the quote lists it: "Audio". */
  group: string
  /** The phase it's for, when it isn't the whole job. */
  phase?: string
  qty: number
  /** The days it's out on: its phase's, or the whole job's. */
  days: number
  /** How many of them the job hires in, and who from (ADR 0014), which the quote's line starts with (ADR 0089). */
  subhireQty?: number
  supplier?: string
  /**
   * Added at the pick list (Colly, 3 December 2026): why, as the picker said it ('' when they didn't). The office
   * puts it on the quote or says it isn't charged; until then it's offered as new, even for a product the quote has.
   */
  atPick?: string
}

/** A crew call as a quote needs it. */
export interface CrewToQuote {
  id: string
  role: string
  phase?: string
  needed: number
  days: number
  /** The rate its crew were asked for at, which it's quoted at with no price for the role. */
  bookedCents: number | null
  /** The grade the call needs (ADR 0234), which picks the role's price for that grade (ADR 0236). */
  grade?: number | null
}

export interface PriceList {
  product(modelId: string): number | undefined
  role(role: string, grade?: number | null): number | undefined
  /** A crew call's own price for a day, over its role's: a travel or warehouse day's, at its share of the role's (ADR 0174). */
  crew?(c: CrewToQuote): number | undefined
  /** A product's rate rule (ADR 0085); Daily when none is set. */
  rate?(modelId: string): RateRule | undefined
}

/**
 * A job's kit and crew as quote lines, each at its price for a day and for
 * the days it's out or worked, at the standard rate. A product with no
 * price is put in at nothing, for the office to price: the quote shows it,
 * rather than leaving it out. A role with no price is at its booked rate.
 */
/** The days a kit line is charged for so many days out: by its product's rule when it has one (ADR 0085). */
export function daysBy(rule: RateRule | undefined, out: number): Pick<QuoteLine, 'days' | 'rate' | 'out'> {
  const days = Math.max(1, out)
  return rule && rule !== 'daily' ? { days: chargedFor(rule, days), rate: rule, out: days } : { days }
}

export function linesFor(kit: readonly KitToQuote[], crew: readonly CrewToQuote[], prices: PriceList, newId: () => string): QuoteLine[] {
  const what = (name: string, phase?: string) => (phase ? `${name} (${phase})` : name)
  return [
    ...kit.map(
      (k): QuoteLine => ({
        id: newId(),
        kind: 'kit',
        what: what(k.name, k.phase).slice(0, 200),
        ref: k.id,
        group: k.group,
        qty: k.qty,
        ...daysBy(prices.rate?.(k.modelId), k.days),
        unitCents: prices.product(k.modelId) ?? 0,
        vat: STANDARD_VAT,
        per: 'day',
        modelId: k.modelId,
        ...(k.subhireQty ? { subhireQty: Math.min(k.subhireQty, k.qty), ...(k.supplier?.trim() ? { supplier: k.supplier.trim().slice(0, SUPPLIER_LENGTH) } : {}) } : {}),
      })
    ),
    ...crew.map(
      (c): QuoteLine => ({
        id: newId(),
        kind: 'crew',
        what: what(c.role, c.phase).slice(0, 200),
        ref: c.id,
        group: 'Crew',
        qty: c.needed,
        days: Math.max(1, c.days),
        unitCents: prices.crew?.(c) ?? prices.role(c.role, c.grade) ?? c.bookedCents ?? 0,
        vat: STANDARD_VAT,
        per: 'day',
      })
    ),
  ]
}

/** What the job has that its quote doesn't, what the quote has that the job no longer does, and how many have changed. */
export interface JobChanges {
  /** The job's kit and crew not on the quote, as lines to add. */
  added: QuoteLine[]
  /** Lines built from the job's kit or crew that the job no longer has. */
  gone: QuoteLine[]
  /** Lines built from the job whose how many is no longer the job's. */
  changed: { line: QuoteLine; qty: number }[]
}

/**
 * How a quote's lines stand against the job's kit and crew now, matched by
 * the kit line or crew call each was built from. Only how many is compared
 * here: which lines still have the days the job had is `linesBehind`'s
 * (ADR 0307), and the prices on a quote are the office's to change.
 *
 * Kit put on the job from the quote (ADR 0102) wasn't built into a line, so
 * a product the quote already has, on a line of its own or in one of its
 * packages, isn't offered again as new.
 */
export function changesFromJob(
  lines: readonly QuoteLine[],
  kit: readonly KitToQuote[],
  crew: readonly CrewToQuote[],
  prices: PriceList,
  newId: () => string,
  packaged: ReadonlySet<string> = new Set()
): JobChanges {
  const refs = new Map(lines.filter((l) => l.ref && l.kind !== 'other').map((l) => [l.ref!, l]))
  const kitIds = new Set(kit.map((k) => k.id))
  const quoted = new Set([...packaged, ...lines.filter((l) => l.kind === 'kit' && l.modelId && !(l.ref && kitIds.has(l.ref))).map((l) => l.modelId!)])
  const fresh = linesFor(
    kit.filter((k) => !refs.has(k.id) && (k.atPick !== undefined || !quoted.has(k.modelId))),
    crew.filter((c) => !refs.has(c.id)),
    prices,
    newId
  )
  const now = new Map<string, number>([...kit.map((k) => [k.id, k.qty] as const), ...crew.map((c) => [c.id, c.needed] as const)])
  const gone: QuoteLine[] = []
  const changed: JobChanges['changed'] = []
  for (const l of refs.values()) {
    const qty = now.get(l.ref!)
    if (qty === undefined) gone.push(l)
    else if (qty !== l.qty && qty >= 1) changed.push({ line: l, qty })
  }
  return { added: fresh, gone, changed }
}

/** What a package's line comes to with the lines under it (ADR 0116): its own price, and its kit's where that's priced. */
export function setCents(title: QuoteLine, lines: readonly QuoteLine[]): number {
  return lineCents(title) + linesUnder(lines, title.id).reduce((n, l) => n + lineCents(l), 0)
}

/**
 * What one group of a quote comes to (Colly, 18 November 2026): its lines, each package with its kit under it, before the
 * quote's own discount and VAT, as the subtotal printed at the end of the group.
 */
export function groupCents(group: readonly QuoteLine[], lines: readonly QuoteLine[]): number {
  return group.reduce((n, l) => n + (l.words ? 0 : setCents(l, lines)), 0)
}

/** The lines under a package's line (ADR 0116), in the quote's order. */
export function linesUnder<L extends { id: string; under?: string | null }>(lines: readonly L[], titleId: string): L[] {
  return lines.filter((l) => l.under === titleId && l.id !== titleId)
}

/**
 * A line that stands for the kit under it and may have no price of its own (ADR 0116): a package, or an LED screen
 * (ADR 0207). With no price it is charged by its kit, each line under it at its own price.
 */
export const headsKit = (l: { packageId?: string | null; screen?: unknown }): boolean => !!l.packageId || !!l.screen

/**
 * Whether a line still wants a price: one at nothing, unless it's given as included, a package's or a screen's line
 * whose kit is priced under it, or kit in a package priced as a whole (ADR 0116).
 */
export function needsPrice<L extends { id: string; unitCents: number; under?: string | null; modelId?: string | null; packageId?: string; screen?: unknown; included?: true; words?: true; accessory?: number }>(l: L, lines: readonly L[]): boolean {
  if (l.unitCents !== 0 || l.included || l.words) return false
  // A package or a screen charged by its kit: the kit under it has the prices.
  if (headsKit(l) && lines.some((x) => x.under === l.id && x.id !== l.id)) return false
  const head = l.under ? lines.find((x) => x.id === l.under) : undefined
  // Built into a rack: the rack's price is for it, whatever that is. An accessory that's charged (ADR 0245) has its own.
  if (head && !l.accessory && (head.unitCents > 0 || head.modelId)) return false
  return true
}

/** A quote's lines with new ids, as a new version or a copy takes them, each still under its package's line (ADR 0116). */
export function withNewIds<L extends { id: string; under?: string | null }>(lines: readonly L[], newId: () => string): L[] {
  const ids = new Map(lines.map((l) => [l.id, newId()]))
  return lines.map((l) => ({ ...l, id: ids.get(l.id)!, ...(l.under ? { under: ids.get(l.under) ?? l.under } : {}) }))
}

type Grouped = Pick<QuoteLine, 'kind' | 'group'> & { id?: string; under?: string | null; words?: true | boolean }

/** Where a group sits (ADR 0128): kit groups first, then crew, then anything else; words count as kit, so a heading leads. */
const bandOf = (l: Grouped) => (l.words || l.kind === 'kit' ? 0 : l.kind === 'crew' ? 1 : 2)

/**
 * The groups a quote lists its lines under, in its order: kit groups first, then crew, then anything else, and within
 * each the groups and their lines in the order the office put them (ADR 0128). A group is the office's own heading, the
 * kit's department until it's changed. Lines under a package's line (ADR 0116) are listed under it, not in a group of their own.
 */
export function linesByGroup<L extends Grouped>(lines: readonly L[]): { group: string; lines: L[] }[] {
  return grouped(lines).map(({ group, lines }) => ({ group, lines }))
}

function grouped<L extends Grouped>(lines: readonly L[]): { group: string; lines: L[]; band: number }[] {
  const out: { group: string; lines: L[]; band: number }[] = []
  const heads = new Set(lines.filter((l) => !l.under).map((l) => l.id))
  for (const l of lines) {
    if (l.under && heads.has(l.under)) continue
    const group = l.group || (l.kind === 'crew' ? 'Crew' : l.kind === 'other' ? 'Other' : 'Kit')
    let g = out.find((x) => x.group === group)
    if (!g) out.push((g = { group, lines: [], band: bandOf(l) }))
    else g.band = Math.min(g.band, bandOf(l))
    g.lines.push(l)
  }
  return out.sort((a, b) => a.band - b.band)
}

/** The lines in the order they're shown, each package's kit straight after its line. */
function shownOrder<L extends Grouped>(gs: readonly { lines: L[] }[], lines: readonly L[]): L[] {
  const out = gs.flatMap((g) => g.lines.flatMap((l) => [l, ...lines.filter((u) => !!u.under && u.under === l.id && u.id !== l.id)]))
  // Anything not reached (kit under a line that's gone) stays, at the end.
  return [...out, ...lines.filter((l) => !out.includes(l))]
}

/**
 * Moving a line up or down its group (ADR 0128), its kit with it if it's a package's: the lines in their new order, or
 * undefined at the group's top or bottom.
 */
export function moveLine<L extends Grouped>(lines: readonly L[], id: string, by: -1 | 1): L[] | undefined {
  const gs = grouped(lines)
  const g = gs.find((x) => x.lines.some((l) => l.id === id))
  if (!g) return undefined
  const at = g.lines.findIndex((l) => l.id === id)
  const to = at + by
  if (to < 0 || to >= g.lines.length) return undefined
  const moved = [...g.lines]
  ;[moved[at], moved[to]] = [moved[to]!, moved[at]!]
  g.lines = moved
  return shownOrder(gs, lines)
}

/**
 * Moving a whole group up or down (ADR 0128), past the group beside it in its band: kit groups move among kit groups,
 * crew's among crew's. The lines in their new order, or undefined where it can't go.
 */
export function moveGroup<L extends Grouped>(lines: readonly L[], group: string, by: -1 | 1): L[] | undefined {
  const gs = grouped(lines)
  const at = gs.findIndex((g) => g.group === group)
  const to = at + by
  if (at < 0 || to < 0 || to >= gs.length || gs[to]!.band !== gs[at]!.band) return undefined
  ;[gs[at], gs[to]] = [gs[to]!, gs[at]!]
  return shownOrder(gs, lines)
}

/**
 * The groups of a quote by band (ADR 0128): kit groups, then crew's, then the rest, each a list the office can put in its
 * own order, by dragging a group's grip (Colly, 18 November 2026). A group never leaves its band.
 */
export function groupBands<L extends Grouped>(lines: readonly L[]): { group: string; lines: L[] }[][] {
  const bands: { group: string; lines: L[] }[][] = []
  let at = -1
  for (const g of grouped(lines)) {
    if (g.band !== at) {
      bands.push([])
      at = g.band
    }
    bands[bands.length - 1]!.push({ group: g.group, lines: g.lines })
  }
  return bands
}

/** The lines with their groups in this order, each group kept in its band: what a drag of a group's grip puts down. */
export function orderGroups<L extends Grouped>(lines: readonly L[], order: readonly string[]): L[] {
  const gs = grouped(lines)
  const rank = (g: string) => {
    const i = order.indexOf(g)
    return i < 0 ? order.length : i
  }
  gs.sort((a, b) => a.band - b.band || rank(a.group) - rank(b.group))
  return shownOrder(gs, lines)
}

// VAT periods and the accountant's files.

/**
 * Revenue's VAT periods are two months, January and February first. The
 * one a day falls in: "2026-09", for September and October 2026.
 */
export function vatPeriodOf(d: string): { key: string; start: string; end: string; label: string } {
  const y = Number(d.slice(0, 4))
  const m = Number(d.slice(5, 7))
  const first = m % 2 === 1 ? m : m - 1
  const pad = (n: number) => String(n).padStart(2, '0')
  const lastDay = new Date(Date.UTC(y, first + 1, 0)).getUTCDate()
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return {
    key: `${y}-${pad(first)}`,
    start: `${y}-${pad(first)}-01`,
    end: `${y}-${pad(first + 1)}-${pad(lastDay)}`,
    label: `${names[first - 1]}–${names[first]} ${y}`,
  }
}

/** The month a day is in, for the money view: "2026-10", "October 2026". */
export function moneyMonth(d: string): { key: string; label: string } {
  const date = new Date(`${d.slice(0, 7)}-01T12:00:00Z`)
  return { key: d.slice(0, 7), label: date.toLocaleDateString('en-IE', { month: 'long', year: 'numeric', timeZone: 'UTC' }) }
}

/**
 * Text a spreadsheet would run as a formula (=, +, -, @ first) gets a '
 * in front, as the download of everything does; a plain number, negative
 * or not, is left alone.
 */
function spreadsheetSafe(cell: string): string {
  if (/^[=@\t\r]/.test(cell) || (/^[+-]/.test(cell) && !/^[+-][\d\s().,+-]*$/.test(cell))) return `'${cell}`
  return cell
}

/** A CSV file as Excel opens it: UTF-8 with its mark, so Seán comes through, and lines ending CR LF. */
export function csvText(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const line = (cells: readonly string[]) =>
    cells
      .map(spreadsheetSafe)
      .map((c) => (/[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c))
      .join(',')
  return `﻿${[header, ...rows].map(line).join('\r\n')}\r\n`
}

/** Cents as an accountant's spreadsheet wants a sum: 1250.00, with no euro sign. */
export const amount = (cents: number) => (cents / 100).toFixed(2)

// Sending a quote by email (ADR 0101).

/** How many addresses a quote goes to at most, and how long the subject and the message can be. */
export const QUOTE_EMAIL_LIMITS = { to: 10, subject: 200, message: 4000 } as const
const emailAddress = z.string().trim().email('That email address doesn’t look right.').max(200, 'An email address can be up to 200 characters.')
/** What the office sends: the addresses, the subject and the message above the attached PDF, as typed in the compose box. */
export const quoteEmailSend = z.object({
  to: z.array(emailAddress).min(1, 'Say who it goes to.').max(QUOTE_EMAIL_LIMITS.to, `Up to ${QUOTE_EMAIL_LIMITS.to} addresses, please.`),
  subject: needed(QUOTE_EMAIL_LIMITS.subject, 'The subject', 'A subject'),
  message: text(QUOTE_EMAIL_LIMITS.message, 'The message'),
  /** The quote number the compose box showed, so a number given to another quote in the meantime is caught; null for none shown. */
  number: z.number().int().positive().nullable().optional(),
  /**
   * This press's own key, made when the compose box opens (ADR 0171): the same key sent twice sends once, so pressing Send
   * again after a lost signal never emails the client twice.
   */
  key: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, 'That send has no key.').optional(),
  /** Send a copy to whoever pressed Send (ADR 0171). */
  copy: z.boolean().optional(),
  /** The staff copied in, as ticked in the compose box (Colly, 14 December 2026): only addresses the office set under Admin go. */
  cc: z.array(emailAddress).max(10).optional(),
})
export type QuoteEmailSend = z.infer<typeof quoteEmailSend>

/**
 * Where one press of Send is (ADR 0171), asked by its key when the phone stopped waiting for the answer: gone (with the
 * record), still going, not gone (send again, safely), or not known (Gmail never answered, or the server stopped part way:
 * the next press looks in Sent first, ADR 0362).
 */
export type QuoteSendState = { state: 'sent'; email: QuoteEmail } | { state: 'sending' } | { state: 'none' } | { state: 'unsure' }

/** Said when Gmail left a press of Send unanswered and its email isn't in Sent yet (ADR 0362): what is known, and what to do. */
export const SEND_UNSURE = 'Gmail didn’t confirm that it took this email, so it may have gone. Press Send again in a minute: the app looks in the mailbox’s Sent folder first, so it only goes once.'

/** Each address as the mail system sees it (ADR 0171): whether its domain takes email, and a likely spelling if it looks mistyped. */
export interface QuoteAddressCheck {
  address: string
  /** Why it would bounce, in words; null when it looks fine or couldn't be told. */
  problem: string | null
  /** The address with a common domain spelt right, when it looks like a slip: "anna@gmial.com" → "anna@gmail.com". */
  suggest: string | null
}

/** The domains people most often mistype, and the slips seen most. */
const COMMON_DOMAINS = ['gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.co.uk', 'outlook.com', 'outlook.ie', 'live.com', 'live.ie', 'yahoo.com', 'yahoo.co.uk', 'yahoo.ie', 'icloud.com', 'me.com', 'eircom.net', 'protonmail.com', 'aol.com', 'msn.com', 'mail.com']
const TOP_SLIPS: Record<string, string> = { con: 'com', cmo: 'com', ocm: 'com', vom: 'com', xom: 'com', comm: 'com', om: 'com', co: 'com', ei: 'ie', iw: 'ie', ue: 'ie' }

/** Letters apart, counting a swap of two neighbours as one (Damerau-Levenshtein, restricted). */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)))
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1)
    }
  return d[a.length]![b.length]!
}

/** "anna@gmial.com" → "anna@gmail.com": a common domain one or two letters off, or ".con" for ".com"; null when it looks right. */
export function likelyAddress(address: string): string | null {
  const at = address.lastIndexOf('@')
  if (at < 1) return null
  const user = address.slice(0, at)
  const domain = address.slice(at + 1).toLowerCase()
  if (COMMON_DOMAINS.includes(domain)) return null
  const best = COMMON_DOMAINS.map((d) => ({ d, n: distance(domain, d) })).sort((x, y) => x.n - y.n)[0]!
  if (best.n > 0 && best.n <= (best.d.length > 9 ? 2 : 1)) return `${user}@${best.d}`
  const dot = domain.lastIndexOf('.')
  const top = TOP_SLIPS[domain.slice(dot + 1)]
  if (dot > 0 && top) return `${user}@${domain.slice(0, dot + 1)}${top}`
  return null
}

/** What the compose box starts with, from the server. */
export interface QuoteEmailPrefill {
  /** The client's contacts' addresses. */
  to: string[]
  subject: string
  message: string
  /** The address it goes from, once the mailbox is connected. */
  from: string | null
  /** The PDF's name as it will be attached. */
  fileName: string
  /** The number the quote has, or will get when it goes. */
  number: number
  /** Whether it can go now; when not, why not, in words. */
  canSend: boolean
  why: string | null
  /** Whoever is sending, for the copy to them (ADR 0171); null when they're the mailbox itself or not known. */
  me: string | null
  /** The staff the office copies in on every quote email, each a ticked box (Colly, 14 December 2026); left out by an older server. */
  cc?: { name: string; address: string }[]
}

// The printed quote (ADR 0084).

/** "1115", or "1115 · version 2" once there's more than one; nothing for a quote with no number. */
export function quoteNumberLabel(q: Pick<Quote, 'number' | 'version'>): string {
  if (!q.number) return ''
  return q.version > 1 ? `${q.number} · version ${q.version}` : String(q.number)
}

/**
 * What's typed to delete a version (ADR 0135): its number once it has one, so it's this quote that goes and not the one
 * beside it; the word "delete" for one that's only ever been a draft.
 */
export const deleteWord = (q: Pick<Quote, 'number'>) => (q.number ? String(q.number) : 'delete')
/** Whether what was typed is the word, give or take spaces and capitals. */
export const deleteTyped = (q: Pick<Quote, 'number'>, typed: string) => typed.trim().toLowerCase() === deleteWord(q)

/** The day after `d` by `n` days, as YYYY-MM-DD. */
const plusDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** The last day the prices hold: so many days from the day it went (or, for a draft, from `today`). */
export const validUntil = (q: Pick<Quote, 'sentOn' | 'validDays'>, today: string) => plusDays(q.sentOn ?? today, q.validDays ?? DEFAULT_VALID_DAYS)

/** "28 October 2026": a day as a letter gives it, for the printed quote. */
export const letterDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

/** The deposit on a total with VAT, to the cent. */
export const depositCents = (grossCents: number, pct: number) => Math.round((grossCents * pct) / 100)

/** One line of a version as it compares with the version before. */
export interface LineChange {
  line: QuoteLine
  /** The same line in the version before. */
  was: QuoteLine
}

export interface VersionChanges {
  added: QuoteLine[]
  removed: QuoteLine[]
  /** In how many, the days, the price, how it's charged or its VAT. */
  changed: LineChange[]
  /** The discount off the whole, before and now, when it changed. */
  discount: { was: number; now: number } | null
  /** The price agreed before VAT, before and now (null for none), when it changed. */
  agreed: { was: number | null; now: number | null } | null
}

/** Which line of one version is which of the next: its product, else what it was built from, else its words. */
const lineKey = (l: QuoteLine) => (l.extra ? `x:${l.extra}` : l.modelId ? `m:${l.modelId}` : l.ref ? `r:${l.ref}` : `w:${l.kind}:${l.what.trim().toLowerCase()}`)
const sameTerms = (a: QuoteLine, b: QuoteLine) =>
  a.qty === b.qty &&
  a.unitCents === b.unitCents &&
  a.vat === b.vat &&
  (a.discountPct ?? 0) === (b.discountPct ?? 0) &&
  (a.per ?? 'day') === (b.per ?? 'day') &&
  ((a.per ?? 'day') === 'once' || a.days === b.days)

/**
 * What changed from one version to the next, for "What changed since version 1". A new version's lines get new ids, so
 * lines are matched by what they are; two of the same are matched in order.
 */
export function versionChanges(was: Pick<Quote, 'lines' | 'discountPct' | 'agreedCents'>, now: Pick<Quote, 'lines' | 'discountPct' | 'agreedCents'>): VersionChanges {
  const left = new Map<string, QuoteLine[]>()
  for (const l of was.lines) left.set(lineKey(l), [...(left.get(lineKey(l)) ?? []), l])
  const added: QuoteLine[] = []
  const changed: LineChange[] = []
  for (const l of now.lines) {
    const before = left.get(lineKey(l))?.shift()
    if (!before) added.push(l)
    else if (!sameTerms(before, l)) changed.push({ line: l, was: before })
  }
  const removed = [...left.values()].flat()
  const agreedWas = was.agreedCents ?? null
  const agreedNow = now.agreedCents ?? null
  const agreed = agreedWas === agreedNow ? null : { was: agreedWas, now: agreedNow }
  // With a price agreed on either, the percentage is only what it came to, so the agreed price says the change.
  const discount = agreed || was.discountPct === now.discountPct ? null : { was: was.discountPct, now: now.discountPct }
  return { added, removed, changed, discount, agreed }
}
