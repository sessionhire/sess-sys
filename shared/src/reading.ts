import type { CommandName } from './commands.ts'
import { DEFAULT_LEVEL, tidyDepartment } from './crew-departments.ts'
import { sameDepartment, type CrewCall, type Offer, type Person } from './crew.ts'
import type { Document } from './documents.ts'
import type { Application } from './applications.ts'
import type { Project } from './jobs.ts'
import type { Role } from './roles.ts'
import type { Timesheet } from './timesheets.ts'

/**
 * What each role reads of crew pay and private links (ADR 0046), the
 * reading half of roles (ADR 0034). Money came first (ADR 0042): its tables
 * aren't sent at all to a role without it. Pay and links sit on records
 * every role needs (who's booked, on which days, whose timesheet is
 * waiting), so here the record is sent and the field is left out:
 *
 * - **Rates**: the day rate on a person, a call, an offer or booking, and a
 *   timesheet's rate and extras. The office and directors read them; heads
 *   of department only when a director lets them; the warehouse and staff
 *   crew never.
 * - **Private links**: a freelancer's link is a key to act as them. The
 *   office and directors read every one; a head of department those of
 *   people in their own department, whose offers they send; the warehouse
 *   and staff crew none.
 * - **Their own**: everyone reads their own rate, link, offers and
 *   timesheets, whatever their role.
 *
 * And what staff crew and freelancers read of other people (ADR 0062):
 *
 * - **Rates by department**: a head of department a director lets see rates
 *   reads those of their own department's people and calls, not everyone's.
 * - **Contact details**: someone's email, the office's notes on them and
 *   their company are the office's and heads'. Staff crew keep phone numbers,
 *   as they ring each other on the day; a freelancer signed in reads none.
 * - **Documents**: certificates and insurance, and their files, are read by
 *   the person they belong to, the office, directors and heads only.
 * - **Notes on time off and answers**: what someone wrote asking for leave,
 *   saying they're away or running late, or answering an offer, and the
 *   reason they were given. The days and answers stay, so the planner and
 *   the crew screens show who's away and who's on.
 * - **A job's office notes** (ADR 0151): the office's, directors' and heads',
 *   as clients' documents are. The notes for the crew are everyone's.
 *
 * The server sends what's left out as nothing (a null rate, an empty link,
 * a 0 extra) with a flag saying it's hidden, so every screen can say so
 * rather than "rate to agree" or "no link yet", and nothing adds up to a
 * wrong figure. With roles off, or sign-in off, everyone reads everything.
 */

export interface Reading {
  /** Crew rates: day rates on people, calls, offers and bookings, and timesheets' amounts. */
  rates: boolean
  /** Freelancers' private links: everyone's, their own department's (a head of department), or their own only. */
  links: 'all' | 'department' | 'own'
  /** The person this account is on the Crew tab, whose own rate, link, offers and timesheets they always read. */
  personId?: string
  /** For links by department: the head's own department, from their profile. */
  department?: string | null
  /** For a head who reads rates: only their own department's (ADR 0062). Absent is every rate. */
  ratesBy?: 'department'
  /** Other people's email, notes and company, and phone unless 'phones' (ADR 0062). Absent is all. */
  details?: 'all' | 'phones' | 'own'
  /** Other people's documents, certificates and insurance, and their files (ADR 0062). Absent is all. */
  documents?: 'all' | 'own'
  /**
   * Clients' documents (ADR 0032): false for staff crew and freelancers, as
   * a client's contract or purchase order carries the prices kept from them
   * (audit, 20 October 2026, finding 39). Heads see them, by Colly's choice
   * on 29 October. Venues' are everyone's. Absent is all.
   */
  clientDocuments?: false
  /**
   * When each client pays (ADR 0119): false for staff crew and freelancers, who aren't sent money or clients' documents
   * either (audit of 3 December 2026, S5). A client's contacts stay: crew ring them on site. Absent is all.
   */
  clientTerms?: false
  /**
   * A vehicle's documents that don't show in it (ADR 0353): false for staff crew and freelancers, as a receipt has prices on
   * it and one just sent hasn't been looked at. The ones shown in the vehicle are everyone's. Absent is all.
   */
  vehicleDocuments?: false
}

/** What a device reads with roles off, sign-in off, or for the office and directors. */
export const READS_EVERYTHING: Reading = { rates: true, links: 'all' }

/**
 * Whether this reader is sent money at all (ADR 0042): the office and directors, as `roleSeesMoney` has it. A device that
 * isn't has no quotes, so anything that says a job has none asks this first.
 */
export const readsMoney = (r: Reading | undefined) => !r || r.links === 'all'

/** Whether nothing is left out for this reader. */
export const readsEverything = (r: Reading | undefined) =>
  !r || (r.rates && !r.ratesBy && r.links === 'all' && (r.details ?? 'all') === 'all' && (r.documents ?? 'all') === 'all' && r.clientDocuments !== false)

/** Who is reading, as far as reading goes: their person on the Crew tab, their department, and the director's choice for heads. */
export interface ReaderOf {
  personId?: string
  department?: string | null
  headsSeeRates?: boolean
}

/** What a role reads. None is held to nothing, so reads everything, as before roles. */
export function readingFor(role: Role | null | undefined, who: ReaderOf = {}): Reading {
  if (!role || role === 'director' || role === 'office') return READS_EVERYTHING
  const own = who.personId ? { personId: who.personId } : {}
  if (role === 'head') {
    const rates = who.headsSeeRates === true
    return { rates, ...(rates ? { ratesBy: 'department' as const } : {}), links: 'department', ...own, department: who.department?.trim() || null }
  }
  return { rates: false, links: 'own', ...own, details: role === 'crew' || role === 'warehouse' ? 'phones' : 'own', documents: 'own', clientDocuments: false, clientTerms: false, ...(role === 'warehouse' ? {} : { vehicleDocuments: false as const }) }
}

/** Whether this reader reads the rates of a person or call in this department: every one, their own department's, or none. */
export function readsRatesIn(r: Reading, department: string | null | undefined): boolean {
  return r.rates && (r.ratesBy !== 'department' || sameDepartment(department, r.department))
}

/**
 * Whether this reader is sent the trackers on kit (ADR 0107): where the
 * company's most expensive kit is right now is for the office, directors
 * and heads, who look after it, and not for staff crew or freelancers.
 */
export const readsTrackers = (r: Reading | undefined) => !r || r.links !== 'own'

/**
 * Applications to join the crew (ADR 0190): what a stranger sent, read as people's email and notes are, by the office,
 * directors and heads of department, and never by staff crew or freelancers. A reader who doesn't read rates in the
 * department asked for isn't sent the rate or how they'd trade (ADR 0184).
 */
export const readsApplications = (r: Reading | undefined) => !r || (r.details ?? 'all') === 'all'

export function applicationAsRead(a: Application, r: Reading): Application {
  if (readsRatesIn(r, a.department)) return a
  return { ...a, dayRateCents: null, tradesAs: null, rateHidden: true }
}

/** Whether every rate there is reaches this reader, as the history and the notices need to tell figures. */
export const readsEveryRate = (r: Reading) => r.rates && r.ratesBy !== 'department'

/** Two readings the same, so a device knows when what it's sent has changed and reads its copy again (ADR 0046). */
export function sameReading(a: Reading | undefined, b: Reading | undefined): boolean {
  const key = (r: Reading | undefined) =>
    readsEverything(r)
      ? ''
      : JSON.stringify([
          r!.rates,
          r!.links,
          r!.personId ?? null,
          r!.links === 'department' || r!.ratesBy ? (r!.department ?? '').toLowerCase() : null,
          r!.ratesBy ?? null,
          r!.details ?? 'all',
          r!.documents ?? 'all',
          // Added on 3 December 2026: a device that last read without it reads its copy again, once, which takes the terms it holds away.
          r!.clientTerms !== false,
          r!.vehicleDocuments !== false,
        ])
  return key(a) === key(b)
}

/** A person as this reader is sent them: their rate, link and contact details left out where the reader doesn't read them. */
export function personAsRead(p: Person, r: Reading): Person {
  if (readsEverything(r) || p.id === r.personId) return p
  const out: Person = { ...p }
  // How they trade goes with their pay (ADR 0184): a reader who doesn't see their rate isn't sent it either.
  if (!readsRatesIn(r, p.department)) Object.assign(out, { dayRateCents: null, rateHidden: true }, p.company ? { company: null, companyHidden: true } : {})
  if (!readsLinkOf(r, p)) Object.assign(out, { linkToken: '', linkHidden: true })
  const details = r.details ?? 'all'
  if (details !== 'all') {
    const { otherEmails: _, ...rest } = out
    Object.assign(rest, { email: null, notes: '', company: null, homeAddress: null, emergencyContact: null, dietary: null, detailsHidden: true, level: DEFAULT_LEVEL, levelHidden: true }, details === 'own' ? { phone: null } : {})
    // Their face goes with their phone (ADR 0065): staff crew see who they're ringing, a freelancer signed in neither.
    if (details === 'own') delete (rest as Person).photo
    // Grades are the office's judgement of them, as the level was (ADR 0234).
    delete (rest as Person).skillGrades
    return rest
  }
  return out
}

/** A call as this reader is sent it: its rate left out where they don't read rates, or not its department's. */
export function callAsRead(c: CrewCall, r: Reading): CrewCall {
  const out = readsRatesIn(r, c.department) ? c : { ...c, dayRateCents: null, rateHidden: true }
  // The grade a role needs goes with the grades (ADR 0234): a reader who isn't sent people's grades isn't sent it either.
  if (readsEverything(r) || (r.details ?? 'all') === 'all' || out.gradeNeeded === undefined) return out
  const { gradeNeeded: _, ...rest } = out
  return rest
}

/** An offer or booking as this reader is sent it: both rates left out unless they read its call's, or it's their own. */
export function offerAsRead(o: Offer, r: Reading, callDepartment?: string | null): Offer {
  const read = notesAsRead(o, r)
  const rated = readsRatesIn(r, callDepartment) || o.personId === r.personId ? read : { ...read, dayRateCents: null, counterRateCents: null, rateHidden: true }
  // The grade they're on it at goes with the grades (ADR 0266): a reader who isn't sent people's grades, them included, isn't sent it.
  if (readsEverything(r) || (r.details ?? 'all') === 'all' || rated.grade === undefined) return rated
  const { grade: _, ...rest } = rated
  return rest
}

/**
 * A timesheet as this reader is sent it: the rate and the extras' amounts
 * left out unless they read its call's rates, or it's their own; and what
 * was written on it, by them and by the office, left out as for time off
 * unless it's their own or the reader reads everyone's details (ADR 0062,
 * audit, 20 October 2026, finding 37).
 */
export function timesheetAsRead(t: Timesheet, mine: boolean, r: Reading, callDepartment?: string | null): Timesheet {
  if (mine) return t
  const words = (r.details ?? 'all') === 'all' ? t : { ...t, note: '', officeNote: '' }
  if (readsRatesIn(r, callDepartment)) return words
  const none = (extras: Timesheet['extras']) => extras.map((e) => ({ ...e, cents: 0 }))
  return { ...words, dayRateCents: null, extras: none(t.extras), sent: { ...t.sent, dayRateCents: null, extras: none(t.sent.extras) }, amountsHidden: true }
}

/**
 * A job as this reader is sent it: its office notes left out for staff crew and freelancers (ADR 0151), who read
 * clients' documents no more than they read these. The notes for the crew stay: they're on the call sheet already.
 */
export function projectAsRead<P extends Pick<Project, 'officeNotes'>>(p: P, r: Reading): P {
  if (r.clientDocuments !== false || !p.officeNotes) return p
  const { officeNotes: _, ...rest } = p
  return rest as P
}

/**
 * A client as this reader is sent them: when they pay left out for staff crew and freelancers (audit of 3 December 2026,
 * S5), and marked so the page says nothing about terms, where "On the company's terms" would be a guess.
 */
export function clientAsRead<C extends { paymentTerms?: unknown }>(c: C, r: Reading): C {
  if (r.clientTerms !== false) return c
  const { paymentTerms: _, ...rest } = c
  return { ...rest, termsHidden: true } as unknown as C
}

/**
 * Whether this reader is sent a job's debrief (ADR 0257): the office, directors and heads every one, as they read a job's
 * office notes; anyone else only their own, as what went wrong can name people.
 */
export const readsDebriefOf = (r: Reading, d: { by: string | null }) => r.clientDocuments !== false || (!!r.personId && d.by === r.personId)

/**
 * Whether this reader is sent a kept task of the to-do list (ADR 0286): the office, directors and heads every one; staff
 * crew their own, the ones nobody has, and the ones they wrote; a freelancer none, as the list is the staff's own work
 * and a task's words can be about anything.
 */
export const readsTaskOf = (r: Reading, t: { ownerId: string | null; madeBy: string | null; raised?: string | null; kind?: string; dismissedAt?: string | null }) =>
  // What Claude raised (ADR 0287) comes from clients' email and the quotes: the office's and the directors', as the rest of
  // what Claude reads is, and whoever they give one to.
  t.raised ? r.links === 'all' || (!!r.personId && t.ownerId === r.personId) : r.clientDocuments !== false || (r.details !== 'own' &&
        (t.ownerId === null ||
          (!!r.personId && (t.ownerId === r.personId || t.madeBy === r.personId)) ||
          // A worked-out task dismissed (ADR 0292) goes to all staff, whoever had it: their devices work the row out too, and have to know to leave it off.
          (t.kind === 'auto' && !!t.dismissedAt)))

/** Whether this reader is sent someone's document: all of them, or their own only (ADR 0062). */
export const readsDocumentOf = (r: Reading, doc: Pick<Document, 'personId'>) => (r.documents ?? 'all') === 'all' || doc.personId === r.personId

/** Whether this reader is sent a vehicle's document: every one for whoever keeps the vehicles, for the rest those shown in it (ADR 0353). */
export const readsVehicleDocumentOf = (r: Reading, doc: { shown: boolean }) => r.vehicleDocuments !== false || doc.shown

/** Why someone can't open a vehicle's document, and who can. */
export const VEHICLE_DOCUMENTS_REFUSAL = 'That one is for whoever looks after the vehicles. The ones shown in the vehicle are open to everyone.'

/** Whose documents the history names in full for this reader: everyone's, their own (their id), or nobody's (null). */
export const documentsRead = (r: Reading): true | string | null => ((r.documents ?? 'all') === 'all' ? true : (r.personId ?? null))

/** Whether this reader is sent a venue's or client's document: a venue's always, a client's unless held back (finding 39). */
/**
 * Whether this reader reads a document kept on a venue, client or job. Staff crew and freelancers (clientDocuments false)
 * read only those for the crew (ADR 0196); a client's is never for them. The office, directors and heads read every one.
 */
export const readsAttachmentOf = (r: Reading, doc: { owner: string; crew?: boolean }) => r.clientDocuments !== false || (doc.owner !== 'client' && doc.crew !== false)

/** Whether this reader is sent the marks on a venue's 3D plan (ADR 0325): whoever reads the plan, crew only one that's for them (ADR 0330). */
export const readsVenueMarksOf = (r: Reading, plan: { crew: boolean }) => readsAttachmentOf(r, { owner: 'venue', crew: plan.crew })

/** Whether this reader is sent a fly sheet still being typed, and who has opened one (ADR 0390): the office, directors and heads. */
export const readsFlyDrafts = (r: Reading) => r.clientDocuments !== false

/** Why someone can't open a client's document, and who can. */
export const CLIENT_DOCUMENTS_REFUSAL =
  "Only the office, directors and heads of department see clients' documents, as they can carry the prices agreed, and the documents on a job or venue kept for the office. The ones for the crew are open to everyone."

/** Why someone can't open another person's document, and who can. */
export const DOCUMENTS_REFUSAL = "Only the office, directors and heads of department see other people's certificates and insurance. Your own are on your page."

/**
 * Someone's time off, running late or answer to an offer as this reader is
 * sent it: the days and the answer, without what they wrote about it or the
 * reason they were given, unless it's their own (ADR 0062).
 */
export function notesAsRead<T extends { personId: string; note: string; reason?: string }>(t: T, r: Reading): T {
  if ((r.details ?? 'all') === 'all' || t.personId === r.personId) return t
  return 'reason' in t ? { ...t, note: '', reason: '' } : { ...t, note: '' }
}

/**
 * Whether a change sets or agrees crew pay (ADR 0046), so it's for someone
 * who reads rates: a call made or changed with a rate, and a timesheet sent,
 * approved or reopened. Agreeing a counter-offer is too, which the server
 * sees from the offer itself. A person's usual rate isn't: an edit from a
 * role that doesn't read it keeps what the server has.
 */
export function setsRates(name: CommandName, args: unknown): boolean {
  const a = (args ?? {}) as Record<string, unknown>
  switch (name) {
    case 'call.create':
      return a.dayRateCents !== null && a.dayRateCents !== undefined
    case 'call.update':
      return a.dayRateCents !== undefined
    case 'timesheet.send':
    case 'timesheet.approve':
    case 'timesheet.reopen':
      return true
    default:
      return false
  }
}

/**
 * The person whose private link a change makes anew, so it's for someone
 * who reads that link (ADR 0046): a new link stops the old one, and one
 * this role isn't sent couldn't be sent on. None for any other change.
 */
export function changesLinkOf(name: CommandName, args: unknown): string | undefined {
  return name === 'person.newLink' ? ((args ?? {}) as { id?: string }).id : undefined
}

/** Whether this reader is sent the link of someone in this department, or it's their own. */
export function readsLinkOf(r: Reading, person: { id: string; department?: string | null }): boolean {
  return r.links === 'all' || person.id === r.personId || (r.links === 'department' && sameDepartment(person.department, r.department))
}

/** Why a role can't make a new link for someone whose link it isn't sent, and who can. */
export const LINKS_REFUSAL =
  "Only the office and directors see every freelancer's private link, and a head of department those of people in their own department, so a new link for this person is theirs to make and send."

/**
 * What a reader who isn't sent someone's link leaves as it is (ADR 0356), and why, or nothing for a change that's theirs to
 * make. A freelancer's email gets them in to their own page, by a code sent to it (ADR 0312), as their link does; and anyone's
 * department decides which head is sent their link and their rate (ADR 0046, 0062). So both are changed by a role that is
 * sent that person's link already: the office and directors for anyone, a head for their own department's people.
 */
export function linkReadersOnly(was: Pick<Person, 'name' | 'kind' | 'email' | 'department'>, next: { email?: string | null; department?: string | null }): string | undefined {
  const key = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()
  if (was.kind === 'freelancer' && next.email !== undefined && key(was.email) !== key(next.email)) return emailNotYours(was.name)
  if (next.department !== undefined && key(tidyDepartment(next.department ?? '')) !== key(tidyDepartment(was.department ?? ''))) return departmentNotYours(was.name)
  return undefined
}

/** Why a role can't change the email of a freelancer whose link it isn't sent, and who can. */
export const emailNotYours = (name: string) => `Only the office, directors and the head of their own department can change ${name}'s email: it's how a freelancer gets in to their own page.`

/** Why a head can't change the department of someone outside their own, and who can. */
export const departmentNotYours = (name: string) =>
  `Only the office and directors can change the department of someone outside your own, such as ${name}: a head of department is sent the links and rates of their own people.`

/** Why a head can't combine a freelancer outside their department with someone, and who can. */
export const combineNotYours = (name: string) => `Only the office and directors can combine ${name} with someone: they aren't in your department, and combining gives one person the other's email.`

/** Why a role that doesn't read rates can't set one, and who can. */
export const RATES_REFUSAL_DEPARTMENT =
  "You see the rates of your own department's people and calls, so a rate for anyone else's is the office's to set. Give the call your department, or ask the office."

export const RATES_REFUSAL =
  "Only the office and directors see crew rates, so setting a rate, agreeing one or deciding a timesheet is theirs. A director can let heads of department see rates in Admin."
