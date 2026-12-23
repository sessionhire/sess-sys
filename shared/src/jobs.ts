import { z } from 'zod'
import { dayLabel, eachDay, somethingToChange } from './crew.ts'
import { day } from './day.ts'
import { needed, text } from './plain.ts'
import { CABLED_FROM, MOST_SCREEN_COLS, MOST_SCREEN_ROWS, SCREEN_STANDS } from './quotes.ts'

/**
 * Jobs (ADR 0007): who a job is for, where it is, and its phases. The code
 * calls a job a project, as the architecture does; the app says "job".
 *
 * A job is made of phases (Prep, Build, Show, Load out…), each one or more
 * whole days in Irish time. A phase-day is what is a calendar event today,
 * titled "<Job> - <Phase> n/m", so this is the shape the calendar sync writes.
 */

const id = z.string().min(1).max(64)
const phone = z.string().regex(/^\+?[0-9 ()-]{6,40}$/, 'Phone numbers need digits only, ideally starting with +353.')

export const contact = z.object({
  name: needed(200, "The contact's name", "A contact's name"),
  /** Such as "Producer" or "Accounts". */
  role: text(100, "The contact's role"),
  email: z.string().email("That email address doesn't look right.").max(200, 'The email address can be up to 200 characters.').nullable(),
  phone: phone.nullable(),
})
export type Contact = z.infer<typeof contact>

/**
 * When a client pays (ADR 0119): before the job, or within so many days of the invoice (0 is "when the invoice
 * arrives"). Printed on their quotes. None means the company's own terms, which the quote prints anyway.
 */
export const MAX_PAYMENT_DAYS = 120
const PAYMENT_HINT = `Payment terms are "before the job" or a whole number of days from 0 to ${MAX_PAYMENT_DAYS}.`
export const paymentTerms = z.union([z.literal('before'), z.number({ error: PAYMENT_HINT }).int(PAYMENT_HINT).min(0, PAYMENT_HINT).max(MAX_PAYMENT_DAYS, PAYMENT_HINT)], {
  error: PAYMENT_HINT,
})
export type PaymentTerms = z.infer<typeof paymentTerms>
/** The days offered in the picker; any other the client already has is offered too. */
export const PAYMENT_DAYS = [0, 7, 14, 30, 60] as const

/** "Payment is due within 30 days of the invoice." As the quote prints it. */
export function paymentTermsLine(t: PaymentTerms | null | undefined): string | undefined {
  if (t === null || t === undefined) return undefined
  if (t === 'before') return 'Payment is due before the job.'
  if (t === 0) return 'Payment is due when the invoice arrives.'
  return `Payment is due within ${t} day${t === 1 ? '' : 's'} of the invoice.`
}
/** "30 days", as a picker or the client's page says it. */
export function paymentTermsLabel(t: PaymentTerms): string {
  if (t === 'before') return 'Before the job'
  if (t === 0) return 'When the invoice arrives'
  return `Within ${t} day${t === 1 ? '' : 's'} of the invoice`
}

export const client = z.object({
  id,
  name: needed(200, "The client's name", "The client's name"),
  contacts: z.array(contact).max(20, 'Up to 20 contacts, please.'),
  notes: text(2000, 'The notes'),
  /**
   * Where their quotes go (ADR 0084): a line each, as on a letter. Optional, so a save from an app older than it leaves
   * it as it was.
   */
  address: text(500, 'The address').optional(),
  /** When they pay (ADR 0119); null for the company's own terms. Optional, so an older app's save leaves it as it was. */
  paymentTerms: paymentTerms.nullable().optional(),
})
export type Client = z.infer<typeof client>

export const venue = z.object({
  id,
  name: needed(200, "The venue's name", "The venue's name"),
  /** As typed; an Eircode in it makes the map link exact. */
  address: text(500, 'The address'),
  /** Access, load-in, power, parking. */
  notes: text(4000, 'The notes'),
  /**
   * Who to ask for on site (ADR 0119): the venue's own person, such as the production manager. Printed on every call
   * sheet for a job there, for the crew. Null for none; optional, so an older app's save leaves it as it was.
   */
  contact: contact.nullable().optional(),
})
/** Where a venue is on the map (ADR 0057), in degrees as GPS gives them. */
export const pin = z.object({
  lat: z.number().min(-90, "That isn't a place on the map.").max(90, "That isn't a place on the map."),
  lng: z.number().min(-180, "That isn't a place on the map.").max(180, "That isn't a place on the map."),
})
export type Pin = z.infer<typeof pin>

/**
 * A venue as the server holds it. Its pin is set on its own (`venue.pin`),
 * never by saving the venue's details, so an older device saving a venue
 * leaves it where it is. Null until someone puts it on the map; missing
 * from copies made before maps.
 */
export type Venue = z.infer<typeof venue> & { pin?: Pin | null }

/**
 * What people decide about a job. What the system can see for itself (on
 * now, kit out, invoiced) comes from dates, scans and invoices instead.
 */
export const PROJECT_STATUSES = ['enquiry', 'quoted', 'confirmed', 'cancelled', 'lost'] as const
export type ProjectStatus = (typeof PROJECT_STATUSES)[number]

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  enquiry: 'Enquiry',
  quoted: 'Quoted',
  confirmed: 'Confirmed',
  cancelled: 'Cancelled',
  lost: 'Lost',
}

/** A job that isn't going ahead. Its crew calls are cancelled with it. */
export const STOPPED: readonly ProjectStatus[] = ['cancelled', 'lost']

/**
 * A stopped job as the link of everyone offered or booked on it says it (UX sweep, 6 November 2026, move 6): the first
 * line of a booking's card and its line in Offers that ended, as the client cancelling and a job that didn't go ahead
 * are different news. The office's question before stopping a job reads what they'll see from here, so the two say one thing.
 */
export const STOPPED_WORDS = { cancelled: 'the job was cancelled', lost: "the job didn't go ahead" } as const satisfies Partial<Record<ProjectStatus, string>>

/**
 * What kind of job it is (ADR 0037): a gig needs crew and kit on days; a
 * dry hire is kit going out with no crew; an errand is a van run or a
 * collection; a meeting is people and no kit. A job with no kind is a gig,
 * so jobs saved before kinds existed read as they were.
 */
export const PROJECT_KINDS = ['gig', 'hire', 'errand', 'meeting'] as const
export type ProjectKind = (typeof PROJECT_KINDS)[number]

export const KIND_LABELS: Record<ProjectKind, string> = {
  gig: 'Gig',
  hire: 'Dry hire',
  errand: 'Errand',
  meeting: 'Meeting',
}

/** The phase a day of each kind of job is when nothing says which (ADR 0037): a gig's is a Show. */
export const KIND_PHASE: Record<ProjectKind, string> = { gig: 'Show', hire: 'Hire', errand: 'Errand', meeting: 'Meeting' }

/** A job's kind, a gig when it doesn't say. */
export const kindOf = (p: { kind?: ProjectKind }): ProjectKind => p.kind ?? 'gig'

/**
 * Getting a job's kit ready and checking it back in (ADR 0031): the whole
 * days before its kit is needed that it's held for the job too, and after.
 */
export const DEFAULT_PREP_DAYS = 1
export const DEFAULT_RETURN_DAYS = 1
export const MAX_KIT_DAYS = 14
const kitDays = z
  .number()
  .int('Whole days, please.')
  .min(0, "Days can't be fewer than none.")
  .max(MAX_KIT_DAYS, `Up to ${MAX_KIT_DAYS} days, please.`)

/**
 * How a dry hire's kit gets to the client and back (ADR 0183; Colly's answer to the quote flow audit's fifth question,
 * 14 November 2026): we deliver it and bring it back, or they collect it and return it. A quote says the hire's days as
 * From and To for a delivery, and as Collection and Return for a collection.
 */
export const HANDOVERS = ['delivery', 'collection'] as const
export type Handover = (typeof HANDOVERS)[number]
export const HANDOVER_LABELS: Record<Handover, string> = { delivery: 'Delivery', collection: 'Collection' }
/** What the hire's first and last days are called, as the form and the quote say them. */
export const HANDOVER_DAYS: Record<Handover, { out: string; back: string }> = {
  delivery: { out: 'From', back: 'To' },
  collection: { out: 'Collection', back: 'Return' },
}
export const DELIVERY_ADDRESS_LENGTH = 500
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'A time is a time of day, such as 09:30.')
/** A dry hire's handover: which way, the times on its first and last days, and where it's delivered to with its pin. */
export const hireTerms = z.object({
  handover: z.enum(HANDOVERS),
  outTime: clock.optional(),
  backTime: clock.optional(),
  /** Where it's delivered to: a delivery only. */
  address: text(DELIVERY_ADDRESS_LENGTH, 'The delivery address').optional(),
  /** The delivery address on the map, which the delivery line on the quote is measured to. */
  pin: pin.nullable().optional(),
})
export type HireTerms = z.infer<typeof hireTerms>

/** "Fri 20 Nov, 10:00": a day of a dry hire with its time, when it has one. */
export const dayAndTime = (d: string, time: string | undefined) => `${dayLabel(d)}${time ? `, ${time}` : ''}`

/**
 * A dry hire's days as its quote says them (ADR 0183): From and To with their times for a delivery, Collection and Return
 * for a collection, and the address it goes to. Empty for anything that isn't a dry hire or has no days.
 */
export function hireWhen(job: { kind?: ProjectKind; hire?: HireTerms | null }, span: { start: string; end: string } | undefined): { label: string; text: string }[] {
  if (job.kind !== 'hire' || !span) return []
  const h = job.hire ?? { handover: 'collection' as const }
  const words = HANDOVER_DAYS[h.handover]
  const out = [
    { label: words.out, text: dayAndTime(span.start, h.outTime) },
    { label: words.back, text: dayAndTime(span.end, h.backTime) },
  ]
  // Its lines joined with commas, split rather than matched with a pattern that could run slow on a long address.
  const where = oneLine(h.address)
  if (h.handover === 'delivery' && where) out.push({ label: 'Delivered to', text: where })
  return out
}

/** The handover of a dry hire we deliver ourselves, or nothing: a collection, and anything that isn't a dry hire. */
export const deliveredTo = (job: { kind?: ProjectKind; hire?: HireTerms | null }): HireTerms | undefined =>
  job.kind === 'hire' && job.hire?.handover === 'delivery' ? job.hire : undefined

/** "12 Main Street, Naas": an address typed over several lines, on one. */
export const oneLine = (address: string | undefined) => (address ?? '').split('\n').map((l) => l.trim()).filter(Boolean).join(', ')

/**
 * A dry hire's handover as the warehouse needs it said (user flows of 24 November 2026, gap 2): who moves the kit and at
 * what time, going out and coming back. "Client collects 09:30", "Deliver by 10:00"; "Client returns 17:00", "We bring it
 * back 17:00". Nothing for a job that isn't a dry hire.
 */
export function hireHandover(job: { kind?: ProjectKind; hire?: HireTerms | null }): { out: string; back: string; delivered: boolean } | undefined {
  if (job.kind !== 'hire') return undefined
  const h = job.hire ?? { handover: 'collection' as const }
  const at = (t: string | undefined) => (t ? ` ${t}` : '')
  return h.handover === 'delivery'
    ? { out: h.outTime ? `Deliver by ${h.outTime}` : 'We deliver it', back: `We bring it back${at(h.backTime)}`, delivered: true }
    : { out: `Client collects${at(h.outTime)}`, back: `Client returns${at(h.backTime)}`, delivered: false }
}

/** More screens than this with a way of their own on one job is more likely a slip than a show. */
export const MOST_SCREENS_CABLED = 50

/**
 * How the office has one LED screen on a job's quote cabled (ADR 0217): its data lines, its power circuits or both, each
 * one of the wiring plan's ways (ADR 0214). The crew's copy of the plan opens on it, and each of them can still look at
 * the other ways on their own. Only a way that isn't the plan's own is kept: with none, the plan takes its own.
 *
 * It is kept with the job and not on the quote: it is settled after a quote is with the client, when a quote changes
 * only by a new version, and no client reads it. It belongs to the screen's line on the quote. A new version gives every
 * line a new id, so it also says what the screen was built of, where it stood among the quote's screens and how many
 * they were: what finds it again there (`officeCabling`, led-wiring.ts).
 */
export const screenCabling = z
  .object({
    line: id,
    panel: id,
    cols: z.number().int().min(1).max(MOST_SCREEN_COLS),
    rows: z.number().int().min(1).max(MOST_SCREEN_ROWS),
    stands: z.enum(SCREEN_STANDS),
    /** Which of the quote's screens built this way it was, from 1, and how many were built this way. */
    nth: z.number().int().min(1).max(1000),
    like: z.number().int().min(1).max(1000),
    /** How many screens the quote had. */
    of: z.number().int().min(1).max(1000),
    data: z.enum(CABLED_FROM).optional(),
    power: z.enum(CABLED_FROM).optional(),
  })
  .refine((c) => c.data !== undefined || c.power !== undefined, { message: 'A screen kept says how its data or its power is cabled.' })
export type ScreenCabling = z.infer<typeof screenCabling>
/** What a list of kept cabling says, the same whatever order its fields came back in: two lists that say the same have the same key. */
export const cabledKey = (list: readonly ScreenCabling[] | undefined): string =>
  JSON.stringify((list ?? []).map((k) => [k.line, k.panel, k.cols, k.rows, k.stands, k.nth, k.like, k.of, k.data ?? null, k.power ?? null]))

/** How much a job's notes hold, for the crew and for the office alike (ADR 0007). */
export const JOB_NOTES_LENGTH = 4000

export const project = z.object({
  id,
  name: needed(200, "The job's name", "The job's name"),
  clientId: id.nullable(),
  /** Where most of it happens; a phase can have its own. */
  venueId: id.nullable(),
  status: z.enum(PROJECT_STATUSES),
  /** Missing means a gig (ADR 0037). */
  kind: z.enum(PROJECT_KINDS).optional(),
  /** Notes for the crew: on the call sheet, and on the calendar for anyone who has said yes (ADR 0151). */
  notes: text(JOB_NOTES_LENGTH, 'The notes for the crew'),
  /**
   * Notes for the office, which never leave the app: never on the calendar, a call sheet, a message or a person's page
   * (ADR 0151). Missing on jobs saved before, and when there are none. Left out for staff crew and freelancers signed in.
   */
  officeNotes: text(JOB_NOTES_LENGTH, 'The office notes').optional(),
  /** Days its kit is held before it's needed, to get it ready; missing means the usual one (ADR 0031). */
  prepDays: kitDays.optional(),
  /** Days its kit is held after, to come back and be checked in; missing means the usual one. */
  returnDays: kitDays.optional(),
  /** A dry hire's handover (ADR 0183); missing on anything else, and on a dry hire from before, which was collected. */
  hire: hireTerms.nullable().optional(),
  /** How the office has its LED screens cabled (ADR 0217), a screen each; missing where the wiring plan takes its own way for all. */
  cabled: z.array(screenCabling).max(MOST_SCREENS_CABLED).optional(),
})

/** A job's days for getting kit ready and checking it back, the usual ones when it doesn't say. */
export const kitDaysOf = (p: { prepDays?: number; returnDays?: number }) => ({
  prep: p.prepDays ?? DEFAULT_PREP_DAYS,
  back: p.returnDays ?? DEFAULT_RETURN_DAYS,
})
export type Project = z.infer<typeof project> & {
  /**
   * Brought in from this Google calendar (ADR 0011), which keeps its events,
   * so the app doesn't write it to the jobs calendar. Only the server sets it.
   */
  sourceCalendar?: string
  /**
   * How long the job's quote holds (ADR 0194). Only the server sets it, from the job's newest version sent, kept off the
   * quote so every role, sent money or not, reads the same kit as held or not and the Quoting task's follow-ups fall on
   * the same days for all. Missing on a job with no quote sent in the app, and on one whose client said yes.
   */
  quoteHold?: QuoteHold
  /**
   * The day it was put in the app (ADR 0306), which a job with no quote goes by when its billing is asked about. Only the
   * server sets it. Missing on a job from before it was kept.
   */
  madeOn?: string
}

/**
 * How long a job's quote holds (ADR 0194; Colly, 24 November 2026: "after double the quote period or if the quote is
 * cancelled"). For a version with the client, its prices hold until `validUntil`, the day it was sent and its valid days
 * on, and its kit is held for as long again, until `heldUntil`, then pencilled in as an enquiry's is. Neither day when
 * the job's quote holds nothing: the client turned it down, or the one sent was taken back with none sent since.
 */
export interface QuoteHold {
  validUntil?: string
  heldUntil?: string
}

/** The usual phases, in the order they happen. Any other name can be typed. */
export const PHASE_NAMES = ['Prep', 'Warehouse', 'Travel', 'Load in', 'Build', 'Rehearsal', 'Show', 'Babysit', 'Load out'] as const

/** Longer than this is more likely a typing slip than a phase. */
export const MAX_PHASE_DAYS = 366

/** More local crew than this on one phase is more likely a typing slip. */
export const MAX_LOCAL_CREW = 999

/** How many crew the venue or client brings on a phase: a count, nobody booked through the app. */
const localCrew = z.number().int('Local crew is a whole number.').min(0, "Local crew can't be less than none.").max(MAX_LOCAL_CREW, `Local crew can be at most ${MAX_LOCAL_CREW}.`)

export const phase = z.object({
  id,
  projectId: id,
  name: needed(100, "The phase's name", "The phase's name"),
  start: day,
  end: day,
  /** Null: the job's venue. */
  venueId: id.nullable(),
  /** Notes for the crew, as the job's are (ADR 0151). */
  notes: text(2000, 'The notes for the crew'),
  /**
   * Who crew ring on the day (ADR 0021): a person, whose name and number go
   * on the phase's call sheet for everyone on it. Missing on phases saved
   * before call sheets, and from older versions of the app.
   */
  contactId: id.nullable().optional(),
  /** Crew found locally, by the venue or the client: just how many. Missing from older versions of the app means none. */
  localCrew: localCrew.optional(),
})
export type Phase = z.infer<typeof phase>

export interface JobEntities {
  client: Client
  venue: Venue
  project: Project
  phase: Phase
}
export const JOB_ENTITY_NAMES = ['client', 'venue', 'project', 'phase'] as const

const phaseDays = (p: { start: string; end: string }) => (Date.parse(p.end) - Date.parse(p.start)) / 86_400_000 + 1
const phaseFits = [
  (p: { start?: string; end?: string }) => !p.start || !p.end || p.start <= p.end,
  { message: 'The phase ends before it starts.' },
] as const
const phaseNotTooLong = [
  (p: { start?: string; end?: string }) => !p.start || !p.end || phaseDays({ start: p.start, end: p.end }) <= MAX_PHASE_DAYS,
  { message: `A phase can be at most ${MAX_PHASE_DAYS} days.` },
] as const

export const jobCommandSchemas = {
  /** Saved whole, like a person: clients are edited rarely. */
  'client.upsert': client,
  'venue.upsert': venue,
  /** Put a venue on the map, move its pin, or (null) take it off (ADR 0057). */
  'venue.pin': z.object({ id, pin: pin.nullable() }),
  /**
   * Fill clients and venues in from the copy of Current RMS's kept on the server (ADR 0136): gaps only, and those on
   * its quotes not here yet added when `add` is ticked. Worked out on the server, as the preview showed it.
   */
  'rms.fillMembers': z.object({ add: z.boolean() }),
  'project.create': project,
  /**
   * Only the fields the person changed, so two people changing different
   * things about a job both keep theirs. Stopping a job (cancelled, lost)
   * cancels its crew calls too.
   */
  'project.update': z
    .object({
      id,
      name: project.shape.name.optional(),
      clientId: project.shape.clientId.optional(),
      venueId: project.shape.venueId.optional(),
      status: project.shape.status.optional(),
      kind: z.enum(PROJECT_KINDS).optional(),
      notes: project.shape.notes.optional(),
      officeNotes: project.shape.officeNotes,
      prepDays: kitDays.optional(),
      returnDays: kitDays.optional(),
      hire: hireTerms.nullable().optional(),
      /** Every screen the office has a way for, said whole (ADR 0217): an empty list is the plan's own way for all. */
      cabled: project.shape.cabled,
      /**
       * Stopped from Cancel this job (ADR 0220): what it sends crew waits STOP_WAIT_SECONDS, so it can be undone. Stopped
       * anywhere else, it goes at once, as before.
       */
      waits: z.literal(true).optional(),
    })
    .refine(...somethingToChange),
  /**
   * Undo, just after Cancel this job (ADR 0220): while what it sends crew still waits, the job is as it was, with its
   * status, its office notes, its crew calls open and their offers as they stood. The device says what it was, from what
   * it showed as the press was made, so it can lay the change over its copy; the server puts back what it kept itself.
   */
  'project.undoStop': z.object({
    id,
    status: z.enum(['enquiry', 'quoted', 'confirmed']),
    officeNotes: text(JOB_NOTES_LENGTH, 'The office notes'),
    calls: z.array(id).max(500),
    offers: z.array(z.object({ id, status: z.enum(['offered', 'countered', 'accepted', 'confirmed']), asked: z.array(day).max(400) })).max(2000),
  }),
  'phase.add': phase.refine(...phaseFits).refine(...phaseNotTooLong),
  /**
   * Field by field, as for jobs. Its crew keep their own dates unless the
   * dates change with `moveCrew`: then its open calls, and the days their
   * offers hold, move by the same shift as the phase's start.
   */
  'phase.update': z
    .object({
      id,
      name: phase.shape.name.optional(),
      start: day.optional(),
      end: day.optional(),
      venueId: phase.shape.venueId.optional(),
      notes: phase.shape.notes.optional(),
      contactId: phase.shape.contactId,
      localCrew: localCrew.optional(),
      moveCrew: z.boolean().optional(),
    })
    .refine(...somethingToChange)
    // Saying whether to move the crew isn't a change on its own.
    .refine((u: Record<string, unknown>) => Object.keys(u).some((k) => k !== 'id' && k !== 'moveCrew' && u[k] !== undefined), { message: 'Nothing to change.' })
    .refine(...phaseFits)
    .refine(...phaseNotTooLong),
  /** Refused while the phase has crew; cancel them first. */
  'phase.remove': z.object({ id }),
  /**
   * Several jobs made one (ADR 0053), for a job a calendar brought in as
   * several ("EP - LX", "EP - Audio"): everything on the others becomes this
   * job's (ADR 0305), each phase named for what its job's name said ("LX",
   * "Audio"), and the others are gone. Refused when jobs made in the app and
   * jobs brought in are mixed, or more than one has a quote.
   */
  'project.merge': z
    .object({ id, from: z.array(id).min(1, 'Pick at least one job to join it.').max(100, 'Up to 100 jobs at a time, please.'), name: project.shape.name })
    .refine((m) => !m.from.includes(m.id) && new Set(m.from).size === m.from.length, { message: 'Each job can be joined once.' }),
} as const

/** "The Heritage, Killenard": the name and the first line of the address, for crew calls and the calendar. */
export function venueLabel(v: Pick<Venue, 'name' | 'address'>): string {
  const first = v.address.split(/\r?\n/)[0]!.trim()
  const label = first && !first.toLowerCase().startsWith(v.name.toLowerCase()) ? `${v.name}, ${first}` : first || v.name
  // As long as a crew call's venue can be.
  return label.length > 300 ? `${label.slice(0, 299)}…` : label
}

/** A map search for the venue; an Eircode in the address makes it exact, and its pin more so. */
export function mapLink(v: Pick<Venue, 'name' | 'address' | 'pin'>): string {
  if (v.pin) return `https://www.google.com/maps/search/?api=1&query=${v.pin.lat},${v.pin.lng}`
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([v.name, v.address.replace(/\s*\r?\n\s*/g, ', ')].filter(Boolean).join(', '))}`
}

/** Directions to a pin, in whatever maps app the phone opens Google's links with. */
export const directionsLink = (p: Pin) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`

/** An Eircode ("R32 PW10"), which the open map data mostly doesn't know: searches drop it and try again. */
const EIRCODE = /\b(?:[AC-FHKNPRTV-Y]\d{2}|D6W)\s?[0-9AC-FHKNPRTV-Y]{4}\b/gi

/**
 * What to search the map for to find a venue (ADR 0057), best first: its
 * name and address together, the address alone, then the address without
 * its Eircode, then the name alone. Many venues came in from calendar
 * titles with a name and no address, so the name on its own is the last
 * try. Each is said once.
 */
export function pinSearches(v: Pick<Venue, 'name' | 'address'>): string[] {
  const lines = v.address
    .split(/\r?\n|,/)
    .map((l) => l.trim())
    .filter(Boolean)
  const name = v.name.trim()
  // An address that starts with the venue's name says it once.
  const rest = lines.length && lines[0]!.toLowerCase() === name.toLowerCase() ? lines.slice(1) : lines
  const address = rest.join(', ')
  const bare = rest
    .map((l) => l.replace(EIRCODE, '').trim())
    .filter(Boolean)
    .join(', ')
  const all = [[name, address].filter(Boolean).join(', '), address, bare, name].filter((q) => q.length >= 3)
  return [...new Set(all)]
}

/**
 * A pin typed or pasted rather than searched for: "53.1336, -7.1512", or a
 * Google Maps or OpenStreetMap link to a place ("…/@53.1336,-7.1512,17z",
 * "…?q=53.1336,-7.1512", "#map=17/53.1336/-7.1512"). Undefined for
 * anything else, which is then searched for as words.
 */
export function pinFromText(text: string): Pin | undefined {
  const t = text.trim()
  const pairs = [
    /^(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)$/,
    /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/,
    /[?&](?:q|query|destination|ll|mlat)=(-?\d{1,2}\.\d+)(?:,|%2C|&mlon=)(-?\d{1,3}\.\d+)/i,
    /#map=\d+\/(-?\d{1,2}\.\d+)\/(-?\d{1,3}\.\d+)/,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
  ]
  for (const re of pairs) {
    const m = t.match(re)
    if (!m) continue
    const found = pin.safeParse({ lat: Number(m[1]), lng: Number(m[2]) })
    if (found.success) return found.data
  }
  return undefined
}

/** One place a search found, for someone to pick: what the map calls it, and where. */
export interface FoundPlace extends Pin {
  label: string
}

/** What looking for a venue on the map found (GET /api/places). */
export interface PlacesFound {
  /** Up to five places, best first. */
  found: FoundPlace[]
  /** What was searched for to find them; undefined when nothing was. */
  searched?: string
}

/** The title each day of a phase has on the calendar, as crew know it: "Nissan - Build 1/2". */
export function calendarTitles(job: string, p: Pick<Phase, 'name' | 'start' | 'end'>): string[] {
  const days = eachDay(p.start, p.end)
  return days.map((_, i) => `${job} - ${p.name}${days.length > 1 ? ` ${i + 1}/${days.length}` : ''}`)
}

/** A job's first and last day, from its phases; undefined while it has none. */
export function jobSpan(phases: readonly Pick<Phase, 'start' | 'end'>[]): { start: string; end: string } | undefined {
  if (phases.length === 0) return undefined
  let start = phases[0]!.start
  let end = phases[0]!.end
  for (const p of phases) {
    if (p.start < start) start = p.start
    if (p.end > end) end = p.end
  }
  return { start, end }
}

/** "Fri 3 Oct", or "Fri 3 Oct to Sun 5 Oct". */
/** With `today`, a day far from it says its year, as dayLabel does. */
export function spanLabel(s: { start: string; end: string }, today?: string): string {
  return s.start === s.end ? dayLabel(s.start, today) : `${dayLabel(s.start, today)} to ${dayLabel(s.end, today)}`
}

/**
 * A job's phases by name, a name used more than once said once with how
 * often (audit of 16 October, finding 9): "Build, Show 3 times, Load out"
 * for a residency rather than "Show, Show, Show".
 */
export function phaseNames(phases: readonly Pick<Phase, 'name'>[]): string {
  const counts = new Map<string, number>()
  for (const p of phases) counts.set(p.name, (counts.get(p.name) ?? 0) + 1)
  return [...counts].map(([name, n]) => (n > 1 ? `${name} ${n} times` : name)).join(', ')
}

/** Phases in the order they happen; phases starting the same day keep the order they were added in. */
export function byWhen(a: Pick<Phase, 'id' | 'start' | 'end'>, b: Pick<Phase, 'id' | 'start' | 'end'>): number {
  return a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.id.localeCompare(b.id)
}
