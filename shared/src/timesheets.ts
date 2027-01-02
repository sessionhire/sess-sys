import { z } from 'zod'
import { dayLabel, daysLabel, euro, firstName, type CrewCall, type Offer, type Person } from './crew.ts'
import { day } from './day.ts'
import type { FileType } from './documents.ts'
import { EURO_HINT } from './money.ts'
import { cleanText, euroCents, text, wrongType } from './plain.ts'

/**
 * Timesheets (ADR 0022): what a freelancer worked on a booking, so they're
 * paid for it. Freelancers bill a day rate, so a timesheet is the days they
 * worked at the booking's agreed rate, and any extras such as parking,
 * tolls or mileage, not hours. One for each booking: sent from their
 * private link, or put in by the office for them, then checked, changed if
 * need be, and approved by the office in one step. What was sent is kept
 * beside what was approved, so the freelancer sees any change. Staff are
 * paid through payroll, so their bookings have none.
 */

const id = z.string().min(1).max(64)
/** Euro cents, as everywhere else. */
const rate = euroCents(100_000_00, 'A day rate')

/** A timesheet has room for this many extras. */
export const MAX_EXTRAS = 10

export const timesheetExtra = z.object({
  what: z.string().transform(cleanText).pipe(z.string().trim().min(1, 'Say what each extra is for.').max(100, 'What an extra is for can be up to 100 characters.')),
  cents: z.number(wrongType(EURO_HINT)).int(EURO_HINT).min(1, 'An extra needs an amount.').max(10_000_00, 'An extra can be up to €10,000.'),
})
export type TimesheetExtra = z.infer<typeof timesheetExtra>

/** Sent, and waiting on the office; or approved, with the figures the office agreed. */
export type TimesheetStatus = 'sent' | 'approved'

export interface Timesheet {
  /** The booking's: a timesheet has its offer's id, so there's only ever one. */
  id: string
  status: TimesheetStatus
  /** The days worked: some or all of the booking's, or others of the job's if the office says so. */
  days: string[]
  /** For each day: the booking's agreed rate, unless the office changed it when approving. */
  dayRateCents: number | null
  extras: TimesheetExtra[]
  /** As it was sent, before any change by the office. */
  sent: { days: string[]; dayRateCents: number | null; extras: TimesheetExtra[] }
  /** From the freelancer, for the office. */
  note: string
  /** From the office when approving, for the freelancer: why something changed. */
  officeNote: string
  sentAt: string
  /** Sent by the freelancer on their link, or put in by the office in the app. */
  sentVia: 'link' | 'app'
  approvedAt: string | null
  /**
   * Set by the server on what it sends a role that doesn't read rates (ADR
   * 0046): the rate is left out (null) and each extra's amount is 0, so a
   * screen says the amounts are hidden rather than adding them up. Never stored.
   */
  amountsHidden?: boolean
  /** The receipts behind its extras, and the freelancer's invoice for it (ADR 0390), in the order they came. Left out when there are none. */
  papers?: TimesheetPaper[]
}

/** What's kept with a timesheet: a receipt for an extra, or the freelancer's invoice. */
export const TIMESHEET_PAPER_KINDS = ['receipt', 'invoice'] as const
export type TimesheetPaperKind = (typeof TIMESHEET_PAPER_KINDS)[number]

export interface TimesheetPaper {
  id: string
  kind: TimesheetPaperKind
  /** The file's type and size, never its name or where it's kept. */
  type: FileType
  bytes: number
  at: string
  /** Sent by the freelancer on their link, or added by the office. */
  via: 'link' | 'app'
  /** An invoice's own number, as they gave it. */
  number?: string
  /** What an invoice comes to before VAT, as they gave it, to hold against what was approved. */
  cents?: number
}

/** A timesheet has room for this many receipts, and one invoice. */
export const MAX_RECEIPTS = 20
/** How many receipts go in one send from the link: one form, of a size a phone on site can send. */
export const RECEIPTS_AT_ONCE = 5

/** What a paper is sent with. Its file goes beside it, so it needs signal and isn't a command. */
export const timesheetPaperDetails = z
  .object({
    id,
    offerId: id,
    kind: z.enum(TIMESHEET_PAPER_KINDS),
    number: text(60, 'The invoice number').default(''),
    cents: z.number(wrongType(EURO_HINT)).int(EURO_HINT).min(1, EURO_HINT).max(10_000_000_00, EURO_HINT).nullable().default(null),
  })
  .refine((p) => p.kind !== 'invoice' || p.cents !== null, { message: 'Put in what the invoice comes to before VAT, in euro.', path: ['cents'] })
export type TimesheetPaperDetails = z.infer<typeof timesheetPaperDetails>

/** What the server records a paper sent as: not a command, as it carries the file. */
export const TIMESHEET_PAPER_ACTION = 'timesheet.paper'

/** Said where there is nowhere to keep files yet. */
export const PAPERS_WAIT = "Receipts and invoices wait on the storage bucket, which isn't set up on this server."

export const receiptsOf = (t: Pick<Timesheet, 'papers'> | undefined): TimesheetPaper[] => (t?.papers ?? []).filter((p) => p.kind === 'receipt')
export const invoiceOf = (t: Pick<Timesheet, 'papers'> | undefined): TimesheetPaper | undefined => (t?.papers ?? []).find((p) => p.kind === 'invoice')

/**
 * Why a receipt or an invoice can't go on a timesheet (now), or null when it can. Receipts go with what was sent, until
 * it's paid. An invoice is for what the office approved, so it waits for that; one still to come can follow a payment,
 * as accounts need it either way, but the one a payment was made on stays.
 */
export function noPaperReason(kind: TimesheetPaperKind, t: Pick<Timesheet, 'status' | 'papers'> | undefined, paid: boolean): string | null {
  if (!t) return kind === 'receipt' ? 'Send the timesheet first, then its receipts.' : 'An invoice goes with an approved timesheet, and there is none for this booking yet.'
  if (kind === 'receipt') {
    if (paid) return 'This one is paid, so its receipts are settled.'
    return receiptsOf(t).length >= MAX_RECEIPTS ? `A timesheet has room for ${MAX_RECEIPTS} receipts.` : null
  }
  if (t.status !== 'approved') return 'The office checks the timesheet first. Once it is approved, the invoice is for that amount.'
  return paid && invoiceOf(t) ? 'This one is paid, so its invoice is settled.' : null
}

/** How an invoice stands against what was approved, before VAT: the same, or so many cents over (or under, as a minus). */
export function invoiceAgainst(t: Pick<Timesheet, 'days' | 'dayRateCents' | 'extras' | 'papers'>): { over: number } | undefined {
  const invoice = invoiceOf(t)
  return invoice?.cents === undefined ? undefined : { over: invoice.cents - timesheetTotal(t).total }
}

/** "Invoice 0042 for €678, as approved", "Invoice for €700: €22 more than approved". Before VAT, both. */
export function invoiceLine(t: Pick<Timesheet, 'days' | 'dayRateCents' | 'extras' | 'papers'>): string | undefined {
  const invoice = invoiceOf(t)
  const against = invoiceAgainst(t)
  if (!invoice || !against) return undefined
  const what = `Invoice${invoice.number ? ` ${invoice.number}` : ''} for ${euro(invoice.cents ?? 0)}`
  return against.over === 0 ? `${what}, as approved` : `${what}: ${euro(Math.abs(against.over))} ${against.over > 0 ? 'more' : 'less'} than approved`
}

export interface TimesheetEntities {
  timesheet: Timesheet
}
export const TIMESHEET_ENTITY_NAMES = ['timesheet'] as const

const days = z.array(day).min(1, 'Tick at least one day worked.').max(400)
const extras = z.array(timesheetExtra).max(MAX_EXTRAS, `A timesheet has room for ${MAX_EXTRAS} extras.`)

export const timesheetCommandSchemas = {
  /** Send a booking's timesheet, or change what was sent while the office hasn't approved it. */
  'timesheet.send': z.object({ id, days, extras, note: text(1000, 'The note') }),
  /** Approve it with the figures the office agrees, which may differ from what was sent. */
  'timesheet.approve': z.object({ id, days, dayRateCents: rate, extras, officeNote: text(1000, 'The note') }),
  /** Take an approval back, to change it. */
  'timesheet.reopen': z.object({ id }),
  /** Take a receipt or the invoice off it; its file is deleted from the storage. */
  'timesheet.paperRemove': z.object({ id, paper: id }),
} as const

/** The days at the rate, the extras, and both. */
export function timesheetTotal(t: { days: readonly string[]; dayRateCents: number | null; extras: readonly TimesheetExtra[] }) {
  const fees = t.days.length * (t.dayRateCents ?? 0)
  const extrasCents = t.extras.reduce((sum, e) => sum + e.cents, 0)
  return { fees, extras: extrasCents, total: fees + extrasCents }
}

/** "2 days at €320, and €43 of extras: €683". */
export function timesheetSummary(t: { days: readonly string[]; dayRateCents: number | null; extras: readonly TimesheetExtra[] }): string {
  const { extras, total } = timesheetTotal(t)
  const n = `${t.days.length} day${t.days.length === 1 ? '' : 's'}`
  const plus = extras ? `, and ${euro(extras)} of extras` : ''
  if (t.dayRateCents === null) return `${n}, rate to agree${plus}`
  return `${n} at ${euro(t.dayRateCents)}${plus}: ${euro(total)}`
}

/**
 * What the office changed from what was sent, in words for the freelancer:
 * "Fri 18 Sep only, not Fri 18 Sep to Sat 19 Sep", "Parking: €15, not €18",
 * "Left out: Mileage €40", "Added: Tolls €3.10".
 */
export function timesheetChanges(t: Pick<Timesheet, 'days' | 'dayRateCents' | 'extras' | 'sent'>): string[] {
  const out: string[] = []
  const sortedDays = (d: readonly string[]) => [...d].sort().join()
  if (sortedDays(t.days) !== sortedDays(t.sent.days)) out.push(`Days: ${daysLabel([...t.days])}, not ${daysLabel([...t.sent.days])}`)
  if (t.dayRateCents !== t.sent.dayRateCents) out.push(`Day rate: ${euro(t.dayRateCents)}, not ${euro(t.sent.dayRateCents)}`)
  const key = (e: TimesheetExtra) => e.what.trim().toLowerCase()
  const before = new Map(t.sent.extras.map((e) => [key(e), e]))
  const after = new Map(t.extras.map((e) => [key(e), e]))
  for (const [k, e] of before) {
    const now = after.get(k)
    if (!now) out.push(`Left out: ${e.what} ${euro(e.cents)}`)
    else if (now.cents !== e.cents) out.push(`${now.what}: ${euro(now.cents)}, not ${euro(e.cents)}`)
  }
  for (const [k, e] of after) if (!before.has(k)) out.push(`Added: ${e.what} ${euro(e.cents)}`)
  return out
}

/**
 * How long after its last day a booking with no timesheet is still asked
 * for: as long as an approved one stays on the freelancer's page (ADR 0110).
 * Older than that, it was paid some other way or it's a matter for the office.
 */
export const TIMESHEET_ASKED_DAYS = 60

/** A day so many days before another, at noon so no clock change moves it. */
const daysBefore = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)

/**
 * Which bookings are asked for a timesheet (ADR 0110): those that started on
 * or after the day the company turned timesheets on, and ended in the last
 * two months. Given only where someone is asked (the freelancer's link and
 * the office's lists), so the office can still put one in for any booking.
 */
export type TimesheetAsking = { from: string | null }

/**
 * Why a booking can't have a timesheet (yet), or null when it can: it's a
 * freelancer's, confirmed, on a job going ahead, and its first day has come.
 * Where someone is asked for it (`asking`), also that it began once
 * timesheets were on and ended within TIMESHEET_ASKED_DAYS.
 * The server, the app and the freelancer's page all ask this, so they agree.
 */
export function noTimesheetReason(
  offer: Pick<Offer, 'status' | 'days'> & Partial<Pick<Offer, 'respondedVia' | 'respondedAt'>>,
  call: Pick<CrewCall, 'status'>,
  person: Pick<Person, 'kind'> | undefined,
  today: string,
  asking?: TimesheetAsking
): string | null {
  if (person?.kind === 'staff') return "Staff are paid through payroll, so there's no timesheet for this."
  if (call.status !== 'open') return 'This job was cancelled, so there is no timesheet for it. Talk to the office about any cancellation fee.'
  if (offer.status !== 'confirmed') return 'Only a confirmed booking has a timesheet.'
  const sorted = [...offer.days].sort()
  const first = sorted[0]
  if (first && first > today) return `The timesheet opens on ${dayLabel(first)}, the first day of the booking.`
  // Brought in from Google Calendar after its last day (ADR 0037): the record of who worked, paid some other way, not a timesheet to chase.
  const last = sorted.at(-1)
  if (offer.respondedVia === 'calendar' && last && offer.respondedAt && offer.respondedAt.slice(0, 10) > last)
    return 'This booking was brought in from the calendar after it happened, so it has no timesheet.'
  // Not a backlog of every booking since the calendar came in, on the day timesheets go on (ADR 0110).
  if (asking?.from && first && first < asking.from)
    return 'This booking started before timesheets were used here, so there is no timesheet for it. Talk to the office if it has not been paid.'
  if (asking && last && last < daysBefore(today, TIMESHEET_ASKED_DAYS))
    return 'This booking ended more than two months ago, so there is no timesheet for it now. Talk to the office if it has not been paid.'
  return null
}

/**
 * Whether a booking's days are done, to count it as a timesheet to send
 * (ADR 0110): from the evening of its last day, so one that starts today
 * isn't "to send" while they're still on site. The page still lets them send it.
 */
export function timesheetDue(days: readonly string[], today: string, clock: string): boolean {
  const last = [...days].sort().at(-1)
  return !!last && (last < today || (last === today && clock >= TIMESHEET_EVENING))
}

/** When a day's work is counted as done, in Ireland, for timesheetDue. */
export const TIMESHEET_EVENING = '18:00'

/** Asking for a timesheet, for WhatsApp, a text or an email. */
export function timesheetMessage(p: Pick<Person, 'name'> & Partial<Pick<Person, 'knownAs'>>, c: Pick<CrewCall, 'project' | 'phase'>, link: string): { text: string; subject: string } {
  const first = firstName(p)
  const job = `${c.project}${c.phase ? ` (${c.phase})` : ''}`
  return {
    text: `Hi ${first}, could you send your timesheet for ${job}? Tick the days you worked and add any extras, such as parking or mileage, here: ${link}`,
    subject: `Timesheet: ${job}`,
  }
}
