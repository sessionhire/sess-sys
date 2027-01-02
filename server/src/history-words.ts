import {
  cardWords,
  dayLabel,
  daysLabel,
  DEPARTMENT_LABELS,
  eachDay,
  euro,
  fullDayLabel,
  invitesLabel,
  irishToday,
  LATE_BY,
  LATE_KEPT_DAYS,
  lateWords,
  leaveDays,
  levelLabel,
  minutesWords,
  GRADE_LABELS,
  isGrade,
  gradeNeededWords,
  needsLabel,
  normaliseNumber,
  numberText,
  itemCode,
  panelFacts,
  panelWords,
  plural,
  RETIRED_LABELS,
  STATUS_LABELS,
  tidyNeeds,
  timesheetSummary,
  valueLabel,
  type Department,
  type ProjectStatus,
  type RetiredReason,
} from '@sh/shared'
import { RATE_LABELS, TURN_DOWN_LABELS, type RateRule, type TurnDownReason } from '@sh/shared'
import { certificateName, certificateOf, DOCUMENT_ACTIONS, DOCUMENT_KINDS, DOCUMENT_TITLES, fileLabel, FILE_TYPES, titleInSentence, type FileType } from '@sh/shared'
import { countSummaryWords, isCountSummary } from '@sh/shared'
import { orderNumber } from '@sh/shared'
import { ROLE_LABELS, type Role } from '@sh/shared'
import { lengthLabel, LOGO_ACTIONS, OWN_CALENDAR_ACTIONS, PHOTO_ACTIONS, PRODUCT_PHOTO_ACTIONS } from '@sh/shared'
import { LEFT_OUT_REASONS, leftOutLabel, type LeftOutReason } from '@sh/shared'
import { APPLICATION_KEPT_MONTHS, PAYMENT_KEPT_IDLE_MONTHS } from '@sh/shared'
import { VEHICLE_KIND_LABELS, type VehicleKind } from '@sh/shared'
import { STAGE_LABELS, STEP_LABELS, type JobStage, type JobStep } from '@sh/shared'
import { PURCHASE_STATUS_LABELS, type PurchaseStatus } from '@sh/shared'
import { aliasesOf, FILLABLE } from '@sh/shared'
import { RACK_PART_LABELS, type RackPart } from '@sh/shared'
import { ATTACHMENT_FILE_ACTION, ATTACHMENT_KINDS, ATTACHMENT_TITLES, attachmentTitleInSentence, loadWords, VENUE_CORRECTED_ACTION, VENUE_PUT_BACK_ACTION, VENUE_MARK_KINDS, VENUE_SIGHT_FILE_ACTION, VENUE_SIGHT_KINDS, VENUE_SIGHT_WORDS, VENUE_MARK_WORDS } from '@sh/shared'
import { VEHICLE_DOCUMENT_FILE_ACTION, VEHICLE_DOCUMENT_KINDS, VEHICLE_DOCUMENT_SENT_ACTION, VEHICLE_FAULT_SENT_ACTION, VEHICLE_PAGE_ACTION, vehicleDocumentLabel } from '@sh/shared'
import { ITEM_CERTIFICATE_FILE_ACTION, ITEM_CERTIFICATE_KINDS, ITEM_CERTIFICATE_LABELS } from '@sh/shared'
import { JOB_PHOTO_ADD_ACTION } from '@sh/shared'
import { CABLED_SAYS, type CabledFrom } from '@sh/shared'
import { REPORT_STATE_LABELS, type ReportState } from '@sh/shared'

/**
 * The history's words (ADR 0006): what each recorded change did, said as a
 * person reads it, from history.ts's entries.
 */

/** What the server records a download of everything as. Not a command, so no device can send it. */
export const EXPORT_COMMAND = 'data.export'
/** What it records bringing in the crew list as (ADR 0025), likewise. */
export const IMPORT_PEOPLE_ACTION = 'people.import'
/** And bringing in the stock list (ADR 0026). */
export const IMPORT_STOCK_ACTION = 'stock.import'
/** What it records erasing someone again after a restore as (ADR 0027), likewise. */
export const ERASED_AGAIN_ACTION = 'person.erase-again'
/** And taking what an erasure kept, once the law no longer asks for it (ADR 0027). */
export const ERASED_WHEN_DUE_ACTION = 'person.erase-due'
/** An application to join from the public Apply page (ADR 0190): the server's own change, by nobody signed in. Only its id is kept. */
export const APPLICATION_IN_ACTION = 'application.receive'
/** Someone's payment details given or changed by the office (ADR 0193): only whose, never what. */
export const PAYMENT_DETAILS_ACTION = 'person.payment'
/** Someone's payment details looked at in full (ADR 0193): who looked, and whose. */
export const PAYMENT_SEEN_ACTION = 'person.payment-seen'
/** Applications nobody acted on for 6 months, gone (ADR 0193): how many, never whose. */
export const APPLICATIONS_EXPIRED_ACTION = 'applications.expire'
/** Payment details nobody needs any more, gone (ADR 0193): how many, never whose. */
export const PAYMENTS_IDLE_ACTION = 'person.payment-idle'
/** Someone's passport number and date of birth given or changed by the office (ADR 0228): only whose, never what. */
export const IDENTITY_DETAILS_ACTION = 'person.identity'
/** Someone's passport number and date of birth looked at in full (ADR 0228): who looked, and whose. */
export const IDENTITY_SEEN_ACTION = 'person.identity-seen'
/** Passport numbers and dates of birth nobody needs any more, gone (ADR 0228): how many, never whose. */
export const IDENTITIES_IDLE_ACTION = 'person.identity-idle'
/** A member of staff signed out of the app on every device by a director (the breach plan, ADR 0193): whose, and how many. */
export const SIGNED_OUT_EVERYWHERE_ACTION = 'person.sign-out'
/** A bug or an idea about the app sent from someone's own page (ADR 0317): only which, never what it says. */
export const REPORT_SENT_ACTION = 'report.send'
/** And the office saying where one is at. */
export const REPORT_SETTLED_ACTION = 'report.settle'
/** And clearing running late 30 days after its day (ADR 0028). */
export const LATE_CLEARED_ACTION = 'late.clear-old'
/** And taking the fuel price from a new month of the AA's survey (ADR 0086). */
export const FUEL_FROM_AA_ACTION = 'quoting.fuel-from-aa'
/** A quote emailed to the client from the operations mailbox (ADR 0101): the server's own record of the send. */
export const QUOTE_EMAIL_ACTION = 'quote.email'
/** A job's damage statement emailed to the client from the operations mailbox (ADR 0252, step 3): the server's own record. */
export const DAMAGE_EMAIL_ACTION = 'damage.email'
/** What came back to a quote's email (ADR 0172): a bounce, a delay or the client's reply, heard by the app. */
export const QUOTE_EMAIL_NEWS_ACTION = 'quote.emailNews'
/** A client accepting a quote on its link (ADR 0121): the server's own change, by nobody signed in. */
export const QUOTE_ONLINE_ACTION = 'quote.acceptedOnline'
/** A client asking for changes to a quote on its link (user flows of 14 December 2026): the server's own change. */
export const QUOTE_CHANGES_ACTION = 'quote.changesAsked'
/** A deleted quote put back from the history (ADR 0135): a server route, since no device still has it to show while it waits. */
export const QUOTE_PUT_BACK_ACTION = 'quote.putBack'
/** The picture of its LED screens in the venue put on a quote, or taken off (ADR 0326). */
export const QUOTE_PICTURE_ACTION = 'quote.picture'
/** The days of a quote from Current RMS corrected here, or put back to Current RMS's (ADR 0138): a server route, as the copy isn't on devices. */
export const RMS_DATES_ACTION = 'rms.dates'

/**
 * Whose documents a reader reads in full in the history (ADR 0062, audit, 20 October 2026, finding 38): true for everyone's,
 * a person's id for only their own, null for nobody's. Another person's is said without its title, day or file.
 */
export type DocumentsRead = true | string | null

/**
 * Whose to-do tasks and hours on site the history says in full: those the reader is sent on their device (ADR 0284, 0286,
 * 0287), as it follows them for rates, notes and documents. For anyone else's, that a task changed and not its words, and
 * that hours were said and not the times (ADR 0357). Absent is every one, as the export and the office read it.
 */
export interface HistoryReads {
  task: (task: Data) => boolean
  hoursOf: (personId: unknown) => boolean
}

export type Data = Record<string, unknown>
export type Look = (entity: string, id: unknown) => Data | undefined

const text = (v: unknown, fallback: string) => (typeof v === 'string' && v ? v : fallback)
const dates = (start: unknown, end: unknown) =>
  typeof start === 'string' && typeof end === 'string' ? daysLabel(eachDay(start, end)) : 'on dates since removed'
/** "12 months", "a month". */
const monthsText = (n: number) => (n === 1 ? 'month' : `${n} months`)
const clip = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
/** "SH-000101 to SH-000600", or "SH-000101" for one, once the server has set them aside. */
const runRange = (r: Data | undefined) =>
  typeof r?.first === 'number' && typeof r.count === 'number'
    ? (() => {
        // A product's codes (ADR 0195), or SH- numbers.
        const at = (n: number) => (typeof r.prefix === 'string' && r.prefix ? itemCode(r.prefix, n) : numberText(n))
        return `${at(r.first)}${r.count > 1 ? ` to ${at(r.first + r.count - 1)}` : ''}`
      })()
    : undefined
/** "a", "a and b", "a, b and c". */
const inWords = (parts: string[]) => (parts.length < 2 ? (parts[0] ?? 'nothing') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`)
/** How the office has a job's LED screens cabled (ADR 0217), as a job's change says it: "an LED screen cabled for the crew with data from the top". */
function cabledWords(list: unknown): string {
  const way = (from: unknown) => (typeof from === 'string' && from in CABLED_SAYS ? CABLED_SAYS[from as CabledFrom] : 'another way')
  const says = (Array.isArray(list) ? (list as Data[]) : []).map((k) => inWords([...(k.data ? [`data ${way(k.data)}`] : []), ...(k.power ? [`power ${way(k.power)}`] : [])]))
  if (!says.length) return 'its LED screens cabled as the wiring plan suggests'
  return says.length === 1 ? `an LED screen cabled for the crew with ${says[0]}` : `${says.length} LED screens cabled for the crew: ${says.join('; ')}`
}

/**
 * What an entry did, in words, as the History tab and the exported history
 * show it. `left` is the item as the command left it, for the ones that
 * give an item its number. `from` says whether a freelancer did it on their
 * own link, for the few commands that read differently in their voice.
 */
/**
 * In words. `notes` false leaves out what people wrote about their own time
 * off, pulling out and running late, and the reasons they were given (ADR
 * 0062). `rates` false leaves crew pay out (ADR 0046), for a reader whose
 * role doesn't see it: the history says a rate changed, never to what.
 * `docs` says whose documents it names in full (DocumentsRead).
 */
export function describe(command: string, a: Data, look: Look, left?: Data, from?: 'app' | 'link' | 'calendar' | 'whatsapp', rates = true, notes = true, docs: DocumentsRead = true, reads?: HistoryReads): string {
  const person = (id: unknown) => text(look('person', id)?.name, 'someone')
  const call = (id: unknown) => {
    const c = look('crewCall', id)
    return `${text(c?.role, 'a role')} on ${text(c?.project, 'a job')}`
  }
  const offer = (id: unknown) => {
    const o = look('offer', id)
    return { who: person(o?.personId), what: call(o?.callId) }
  }
  const job = (id: unknown) => text(look('project', id)?.name, 'a job')
  /** A to-do task by its words (ADR 0286); one the app works out has none kept, so it's "a task". */
  /** Whether this reader is sent the task, as it stands now or last stood; one the app has no record of is nobody's to read. */
  const readsTask = (id: unknown) => {
    const t = look('task', id)
    return !reads || (!!t && reads.task(t))
  }
  const task = (id: unknown) => {
    const t = look('task', id)
    return readsTask(id) && typeof t?.title === 'string' && t.title ? `“${t.title}”` : 'a task on the to-do list'
  }
  const client = (id: unknown) => text(look('client', id)?.name, 'a client')
  const venue = (id: unknown) => text(look('venue', id)?.name, 'a venue')
  const status = (s: unknown) => (typeof s === 'string' && s in STATUS_LABELS ? STATUS_LABELS[s as ProjectStatus].toLowerCase() : 'another status')
  const model = (id: unknown) => text(look('model', id)?.name, 'a product')
  const item = (id: unknown) => {
    const found = look('asset', id)
    return found ? `${text(found.number, 'an item')} (${model(found.modelId)})` : 'an item'
  }
  /** "SH-000123 (d&b Y10P)", or "3 × XLR 10m", as the fault names it. */
  const faultOn = (id: unknown) => {
    const f = look('fault', id)
    if (!f) return 'some kit'
    return f.assetId ? item(f.assetId) : `${typeof f.qty === 'number' ? f.qty : 'some'} × ${model(f.modelId)}`
  }
  const placeName = (id: unknown) => text(look('place', id)?.name, 'a place')
  /** "Bay A3", or a case: "SH-000512 (Cable bag)". */
  const spot = (placeId: unknown, caseId: unknown) => (placeId ? placeName(placeId) : item(caseId))
  const where = (placeId: unknown, caseId: unknown) => (placeId ? ` at ${placeName(placeId)}` : caseId ? ` in ${item(caseId)}` : '')
  const tracking = (t: unknown) => (t === 'bulk' ? 'counted' : 'numbered')
  const retired = (r: unknown) => (typeof r === 'string' && r in RETIRED_LABELS ? RETIRED_LABELS[r as RetiredReason].toLowerCase() : 'retired')
  const department = (d: unknown) => (typeof d === 'string' && d in DEPARTMENT_LABELS ? DEPARTMENT_LABELS[d as Department] : 'another department')
  const numberGiven = (typed: unknown) => (typeof typed === 'string' && normaliseNumber(typed)) || text(left?.number, 'a number')
  const phaseName = (id: unknown) => text(look('phase', id)?.name, 'a phase')
  const vehicle = (id: unknown) => text(look('vehicle', id)?.name, 'a vehicle')
  const purchase = (id: unknown) => text(look('purchaseRequest', id)?.title, 'a request')
  /** "Desk case tracker", or "Digital Matter 416581" before it has a name (ADR 0107). */
  const tracker = (id: unknown) => {
    const t = look('tracker', id)
    return t ? text(t.name, `tracker ${text(t.serial, '')}`.trim()) : 'a tracker'
  }
  /** ", 2 subhired from PRG". */
  const subhired = (n: unknown, from: unknown) =>
    typeof n === 'number' && n > 0 ? `, ${n} subhired${typeof from === 'string' && from.trim() ? ` from ${clip(from.trim())}` : ''}` : ''
  /** "annual leave", "a day in lieu", "3 days in lieu" (ADR 0024). */
  const leaveWords = (type: unknown, days: number) => (type === 'lieu' ? (days === 1 ? 'a day in lieu' : `${days} days in lieu`) : 'annual leave')
  /** A request as the record has it: whose, what and when. */
  const leaveOf = (id: unknown) => {
    const r = look('leaveRequest', id)
    return r ? { who: person(r.personId), what: `${leaveWords(r.type, typeof r.days === 'number' ? r.days : 0)}, ${dates(r.start, r.end)}` } : { who: 'someone', what: 'leave' }
  }
  const lieuOf = (id: unknown) => {
    const e = look('lieuEntry', id)
    const n = typeof e?.days === 'number' ? e.days : 1
    return e ? { who: person(e.personId), what: `${n === 1 ? 'day' : `${n} days`} in lieu for ${typeof e.day === 'string' ? dayLabel(e.day) : 'a day since removed'}` } : { who: 'someone', what: 'day in lieu' }
  }
  /** "Colly Hewson approved" while the device says who (sign-in off), else "Approved": the entry's own who names them. */
  const decided = (by: unknown, approved: unknown) => {
    const verb = approved ? 'approved' : 'declined'
    return by ? `${person(by)} ${verb}` : verb[0]!.toUpperCase() + verb.slice(1)
  }
  const why = (approved: unknown, reason: unknown) => (notes && !approved && typeof reason === 'string' && reason.trim() ? `: ${clip(reason.trim())}` : '')
  /** What someone wrote about their own time, left out for staff crew and freelancers reading others' (ADR 0062). */
  const said = (note: unknown, before: string, after = '') => (notes && typeof note === 'string' && note.trim() ? `${before}${clip(note.trim())}${after}` : '')
  /** ", needing working at height and IPAF" (ADR 0028); nothing when a call needs nothing. */
  const needsIn = (v: unknown) => tidyNeeds(Array.isArray(v) ? v : [])
  const needing = (needs: unknown) => (needsIn(needs).length ? `, needing ${needsLabel(needsIn(needs))}` : '')
  /** A running late (ADR 0028): whose, and the job and phase it's for, through its call. */
  const lateOf = (id: unknown, offerId?: unknown) => {
    const l = look('runningLate', id)
    const o = look('offer', offerId ?? l?.offerId)
    const c = look('crewCall', l?.callId ?? o?.callId)
    return { who: person(l?.personId ?? o?.personId), job: c ? `${text(c.project, 'a job')}${typeof c.phase === 'string' && c.phase ? ` (${c.phase})` : ''}` : 'a job' }
  }

  switch (command) {
    case 'person.upsert':
      return `Saved ${text(a.name, 'someone')}'s details`
    // Applications to join (ADR 0190): who was taken on by name, as they're on the Crew tab now; one turned down by none, as
    // what they sent is gone.
    case PAYMENT_DETAILS_ACTION:
      return a.gone === true ? `Took ${person(a.personId)}'s payment details off` : `Changed ${person(a.personId)}'s payment details`
    case REPORT_SENT_ACTION:
      return a.kind === 'bug' ? 'Reported a bug in the app' : 'Sent an idea for the app'
    case REPORT_SETTLED_ACTION:
      return `Marked a report about the app as ${(REPORT_STATE_LABELS[a.state as ReportState] ?? 'moved on').toLowerCase()}`
    case APPLICATIONS_EXPIRED_ACTION:
      return `Deleted ${plural(Number(a.count) || 1, 'application')} to join that nobody had taken on or turned down in ${APPLICATION_KEPT_MONTHS} months`
    case PAYMENTS_IDLE_ACTION:
      return `Deleted the payment details of ${plural(Number(a.count) || 1, 'person', 'people')} who had left or hadn't been booked or asked for in ${PAYMENT_KEPT_IDLE_MONTHS} months`
    case IDENTITY_DETAILS_ACTION:
      return a.gone === true ? `Took ${person(a.personId)}'s passport number and date of birth off` : `Changed ${person(a.personId)}'s passport number and date of birth`
    case IDENTITY_SEEN_ACTION:
      return `Looked at ${person(a.personId)}'s passport number and date of birth in full`
    case IDENTITIES_IDLE_ACTION:
      return `Deleted the passport numbers and dates of birth of ${plural(Number(a.count) || 1, 'person', 'people')} who had left or hadn't been booked or asked for in ${PAYMENT_KEPT_IDLE_MONTHS} months`
    case SIGNED_OUT_EVERYWHERE_ACTION:
      return `Signed ${person(a.personId)} out of the app on every phone and computer${Number(a.count) ? ` (${plural(Number(a.count), 'device')})` : ''}`
    case PAYMENT_SEEN_ACTION:
      return `Looked at ${person(a.personId)}'s payment details in full`
    case APPLICATION_IN_ACTION:
      return a.again === true ? 'An application to join came in again from the Apply page' : 'An application to join came in from the Apply page'
    case 'application.take':
      return `Took ${person(a.personId)} on from their application, as an applicant`
    case 'application.drop':
      return 'Turned down an application to join; what they sent was deleted'
    case 'applications.email':
      return a.on === true ? 'Turned on emailing people who apply when they’re taken on or turned down' : 'Turned off emailing people who apply'
    case 'use.record':
      return a.on === true ? 'Turned on the record of the screens people open' : 'Turned off the record of the screens people open'
    case 'push.use':
      return a.on === true ? 'Turned on notifications on phones' : 'Turned off notifications on phones'
    case 'push.dayCards':
      return a.on === true ? 'Turned on telling everyone booked their call on their phone' : 'Turned off telling everyone booked their call on their phone'
    case 'applications.ppsn':
      return a.on === true ? 'Turned on asking for PPS numbers with payment details' : 'Turned off asking for PPS numbers with payment details'
    case 'applications.use':
      return a.on === true ? 'Turned on applications to join on the Apply page' : 'Turned off applications to join on the Apply page'
    case 'person.level':
      // An erased person's level went with the rest of their details (ADR 0027).
      // Since grades took the level's place (ADR 0234) it only says vetted or not; an older entry keeps the level it moved them to.
      if (a.level === 0) return `Marked ${person(a.id)} as an applicant, not vetted`
      if (a.level === 1) return `Marked ${person(a.id)} as vetted`
      return `Moved ${person(a.id)} to ${typeof a.level === 'number' ? levelLabel(a.level) : 'another level'}`
    case 'person.grade':
      // An erased person's skills and grades went with the rest of their details (ADR 0027).
      if (typeof a.skill !== 'string') return `Graded ${person(a.id)} at one of their skills`
      return isGrade(a.grade) ? `Graded ${person(a.id)} as ${a.skill}: ${GRADE_LABELS[a.grade]}` : `Cleared ${person(a.id)}'s grade as ${a.skill}`
    case 'person.skill':
      return typeof a.skill === 'string' ? `Added ${a.skill} to ${person(a.id)}'s skills` : `Added a skill to ${person(a.id)}`
    case 'person.role':
      // Warehouse was a role until ADR 0051, and the history still says so.
      if (a.role === 'warehouse') return `Gave ${person(a.id)} the role Warehouse`
      return typeof a.role === 'string' && a.role in ROLE_LABELS ? `Gave ${person(a.id)} the role ${ROLE_LABELS[a.role as Role]}` : `Changed ${person(a.id)}'s role`
    case 'person.newLink':
      return `Gave ${person(a.id)} a new private link; the old one stopped working`
    case 'person.archive':
      return a.archived ? `Archived ${person(a.id)}` : `Brought ${person(a.id)} back`
    // Their photo (ADR 0065): that it changed, never the picture.
    case PHOTO_ACTIONS.put:
      return `${a.replaced ? 'Put a new photo' : 'Put a photo'} on ${person(a.id)}'s page`
    case PHOTO_ACTIONS.remove:
      return `Took the photo off ${person(a.id)}'s page`
    // The others' names as they were: their last copies stay in the feed (ADR 0055).
    case 'person.merge': {
      const others = Array.isArray(a.from) ? a.from : []
      const names = others.slice(0, 5).map(person)
      if (others.length > 5) names.push(`${others.length - 5} more`)
      return `Made ${inWords(names.length ? names : ['others'])} part of ${person(a.id)}, as one person`
    }
    // Not which address: the history is read by every member of staff.
    case 'person.mainEmail':
      return `Made another of ${person(a.id)}'s email addresses their main one`
    // No name: the history is read by every member of staff, and keeps this for good (ADR 0027).
    case 'person.erase':
      return "Erased a person's details on request"
    case ERASED_AGAIN_ACTION:
      return "Erased a person's details again, after the data was put back from a backup"
    case ERASED_WHEN_DUE_ACTION:
      return a.name
        ? "Erased the name kept with a person's records, as the law no longer asks for it"
        : "Deleted an erased person's leave records whose three years were up"
    case 'person.contact': {
      // Which details changed, never what they are now: the history is read by every member of staff.
      const parts: string[] = []
      if (a.email !== undefined) parts.push('email address')
      if (a.phone !== undefined) parts.push('phone number')
      const who = person(a.id)
      return from === 'link' ? `${who} changed their ${inWords(parts)}` : `Changed ${who}'s ${inWords(parts)}`
    }
    // Offers on WhatsApp (ADR 0125): theirs to choose, or turned off by the office when they asked.
    case 'person.whatsapp': {
      const who = person(a.id)
      if (from === 'link' || from === 'whatsapp') return a.on === true ? `${who} turned on offers on WhatsApp` : `${who} turned off offers on WhatsApp`
      return `Turned off offers on WhatsApp for ${who}`
    }
    // Their own calendar (ADR 0044), never with its address, which no entry carries.
    case OWN_CALENDAR_ACTIONS.share: {
      const who = person(a.personId)
      if (from === 'link') return `${who} ${a.replaced ? 'shared a different calendar' : "shared when they're busy in their own calendar"}, to be read only`
      return `${a.replaced ? 'Changed' : 'Added'} ${who}'s own calendar, from the address they sent, to read when they're busy`
    }
    case 'ownCalendar.stop': {
      const who = person(a.personId)
      return from === 'link' ? `${who} stopped sharing their own calendar` : `Stopped reading ${who}'s own calendar`
    }
    case 'unavailability.add':
      return `Marked ${person(a.personId)} away ${dates(a.start, a.end)}${said(a.note, ' (', ')')}`
    case 'unavailability.remove': {
      const u = look('unavailability', a.id)
      return u ? `Removed ${person(u.personId)}'s days off, ${dates(u.start, u.end)}` : 'Removed some days off'
    }
    case 'call.create':
      return `Added ${a.needed} × ${text(a.role, 'crew')} to ${text(a.project, 'a job')}${typeof a.phase === 'string' && a.phase ? ` (${a.phase})` : ''}, ${dates(a.start, a.end)}${needing(a.needsCertificates)}${isGrade(a.gradeNeeded) && a.gradeNeeded >= 2 ? `, ${gradeNeededWords(a.gradeNeeded)}` : ''}`
    case 'call.cancel':
      return `Cancelled the call for ${call(a.id)}`
    // Asked for again once its job was going again (ADR 0164).
    case 'call.reopen':
      return `Brought back the call for ${call(a.id)}, cancelled with its job`
    case 'call.department': {
      const n = Array.isArray(a.ids) ? a.ids.length : 0
      const to = typeof a.department === 'string' && a.department ? `the department ${clip(a.department)}` : 'no department'
      return n === 1 ? `Gave the call for ${call((a.ids as unknown[])[0])} ${to}` : `Gave ${n} crew calls ${to}`
    }
    case 'call.update': {
      const c = look('crewCall', a.id)
      const parts: string[] = []
      if (a.role !== undefined) parts.push(`role to ${text(a.role, 'a role')}`)
      if (a.start !== undefined || a.end !== undefined) parts.push(`dates to ${dates(a.start ?? c?.start, a.end ?? c?.end)}`)
      if (a.callTime !== undefined) parts.push(typeof a.callTime === 'string' ? `call time to ${a.callTime}` : 'no call time')
      if (a.callTimes !== undefined) parts.push(a.callTimes && Object.keys(a.callTimes).length ? "some days' own call times" : 'every day at the call time')
      if (a.finishTime !== undefined) parts.push(typeof a.finishTime === 'string' ? `finish time to ${a.finishTime}` : 'no finish time')
      if (a.needed !== undefined) parts.push(`how many to ${a.needed}`)
      if (a.dayRateCents !== undefined) parts.push(!rates ? 'the day rate' : typeof a.dayRateCents === 'number' ? `day rate to ${euro(a.dayRateCents)}` : 'rate to agree')
      if (a.department !== undefined) parts.push(typeof a.department === 'string' && a.department ? `department to ${clip(a.department)}` : 'no department')
      if (a.gradeNeeded !== undefined) parts.push(isGrade(a.gradeNeeded) && a.gradeNeeded >= 2 ? `grade needed to ${gradeNeededWords(a.gradeNeeded)}` : 'any grade')
      if (a.details !== undefined) parts.push('the details')
      if (a.replyBy !== undefined) parts.push(typeof a.replyBy === 'string' ? `reply by ${dayLabel(a.replyBy)}` : 'no reply-by day')
      if (a.project !== undefined) parts.push(`job to ${text(a.project, 'a job')}`)
      if (a.phase !== undefined) parts.push(typeof a.phase === 'string' && a.phase ? `phase to ${a.phase}` : 'no phase')
      if (a.venue !== undefined) parts.push(typeof a.venue === 'string' && a.venue ? `venue to ${clip(a.venue)}` : 'no venue')
      if (a.needsCertificates !== undefined) parts.push(needsIn(a.needsCertificates).length ? `certificates needed to ${needsLabel(needsIn(a.needsCertificates))}` : 'no certificates needed')
      return `Changed the call for ${call(a.id)}: ${inWords(parts)}`
    }
    case 'offer.send':
      return `Offered ${call(a.callId)} to ${person(a.personId)}${a.override ? ', despite a clash or a day off' : ''}`
    case 'offer.respond': {
      const o = offer(a.id)
      if (a.answer === 'decline') return `${o.who} declined ${o.what}`
      if (a.answer === 'counter') return rates ? `${o.who} asked for ${euro(a.counterRateCents as number)} a day for ${o.what}` : `${o.who} asked for a different rate for ${o.what}`
      if (a.answer === 'pullOut') return `${o.who} can't make it: ${o.what}${said(a.note, ' (', ')')}`
      // A No in Google to every day they'd said yes to, with days still unanswered (ADR 0152).
      if (a.answer === 'undecided') return `${o.who} said no to the days they'd said yes to for ${o.what}; still asked for ${daysLabel(Array.isArray(a.days) ? (a.days as string[]) : [])}`
      const asked = Array.isArray(a.asked) && a.asked.length ? `; no answer yet for ${daysLabel(a.asked as string[])}` : ''
      return `${o.who} accepted ${o.what}${Array.isArray(a.days) && a.days.length ? `, ${daysLabel(a.days as string[])}` : ''}${asked}`
    }
    case 'offer.seen': {
      const o = offer(a.id)
      if (Array.isArray(a.days)) return `Noted that ${o.who} said no on Google Calendar to ${daysLabel(a.days as string[])} of ${o.what}, and kept them booked`
      const was = look('offer', a.id)?.status
      if (was === 'pulled-out') return `Noted that ${o.who} can't make ${o.what}`
      if (was === 'declined') return `Noted that ${o.who} declined ${o.what}`
      if (was === 'offered') return `Noted that ${o.who} hasn't answered ${o.what}`
      return `Noted ${o.who}'s answer on ${o.what}`
    }
    case 'office.update':
      return `Set the office details: ${inWords([text(a.name, 'no name'), text(a.phone, 'no phone'), text(a.email, 'no email'), ...(a.vatNumber ? [`VAT number ${text(a.vatNumber, '').trim()}`] : []), ...(a.address ? ['an address'] : [])])}`
    case 'company.details': {
      const said = (v: unknown) => text(v, '').trim()
      return `Set the company's details for quotes: ${inWords([said(a.legalName) || said(a.tradingName) || 'no name', ...(said(a.croNumber) ? [`CRO number ${said(a.croNumber)}`] : []), ...(said(a.vatNumber) ? [`VAT number ${said(a.vatNumber)}`] : []), ...(said(a.registeredAddress) ? ['a registered office'] : []), ...(said(a.directors) ? ['the directors'] : [])])}`
    }
    case 'reading.heads':
      return a.rates === true ? 'Let heads of department see crew rates' : 'Kept crew rates from heads of department'
    case 'messages.prompt':
      return a.on === true ? 'Turned on messages to crew' : 'Turned off messages to crew'
    case 'timesheets.use':
      if (a.on === true && typeof a.from === 'string') return `Turned on timesheets for bookings from ${dayLabel(a.from)}`
      return a.on === true ? 'Turned on timesheets' : 'Turned off timesheets'
    case 'assistant.use':
      return a.on === true ? 'Turned on Claude' : 'Turned off Claude'
    case 'links.check':
      return a.on === true ? "Turned on checking new phones on freelancers' links" : "Turned off checking new phones on freelancers' links"
    case 'links.signIn':
      return a.on === true ? 'Turned on freelancers signing in with a code' : 'Turned off freelancers signing in with a code'
    case 'whatsapp.use':
      return a.mode === 'on' ? 'Turned on offers on WhatsApp' : a.mode === 'test' ? 'Turned on offers on WhatsApp to the test numbers only' : 'Turned off offers on WhatsApp'
    case 'logo.blackWhite':
      return a.on === true ? 'Turned on the logo in pure black and white on labels' : 'Turned off the logo in pure black and white on labels'
    case 'cables.printer':
      return a.address ? `Set the cable-label printer's address on the Wi-Fi to ${String(a.address)}` : "Took away the cable-label printer's address on the Wi-Fi"
    case 'todo.times':
      return 'Set how long tasks usually take'
    case 'todo.hours':
      return 'Set the working day tasks are planned against'
    case 'cables.colours':
      return `Set the colours for cable lengths${Array.isArray(a.colours) ? ` (${a.colours.length})` : ''}`
    // The company's logo (ADR 0106): that it changed, never the picture.
    case LOGO_ACTIONS.put:
      return a.replaced ? 'Put up a new company logo' : 'Put up the company logo'
    case LOGO_ACTIONS.remove:
      return 'Took the company logo down'
    // Trackers on kit (ADR 0107).
    case 'trackers.use':
      return a.on === true ? 'Turned on trackers' : 'Turned off trackers'
    case 'trackers.home':
      return a.home ? `Put the warehouse on the map, ${typeof a.radiusM === 'number' ? `${a.radiusM.toLocaleString('en-IE')} m` : 'a little'} around it` : 'Took the warehouse off the map'
    case 'tracker.attach':
      return a.assetId ? `Put ${tracker(a.id)} on ${item(a.assetId)}` : `Took ${tracker(a.id)} off its item`
    case 'tracker.name':
      return text(a.name, '').trim() ? `Called ${tracker(a.id)} “${clip(text(a.name, '').trim())}”` : `Took the name off ${tracker(a.id)}`
    case 'tracker.archive':
      return a.archived ? `Put ${tracker(a.id)} away` : `Brought ${tracker(a.id)} back into use`
    case 'offer.confirm': {
      const o = offer(a.id)
      return `Confirmed ${o.who} for ${o.what}`
    }
    case 'offer.refuse': {
      const o = offer(a.id)
      return `Said no to the rate ${o.who} asked for ${o.what}: the offer stands at the rate offered`
    }
    case 'offer.cancel': {
      const o = offer(a.id)
      return `Withdrew the offer of ${o.what} to ${o.who}`
    }
    // Taken back before anything went to them (ADR 0162).
    case 'offer.undo': {
      const o = offer(a.id)
      return `Took back the offer of ${o.what} to ${o.who} before it went`
    }
    case 'client.upsert':
      return `Saved the client ${text(a.name, 'a client')}`
    case 'venue.upsert':
      return `Saved the venue ${text(a.name, 'a venue')}`
    // Suppliers (ADR 0253).
    case 'supplier.upsert':
      return `Saved the supplier ${text(a.name, 'a supplier')}`
    case 'supplier.remove':
      return `Took ${text(look('supplier', a.id)?.name, 'a supplier')} off the suppliers list`
    // Orders to suppliers (ADR 0254).
    case 'subhireOrder.create':
      return `Made an order to ${text(String(a.supplier ?? '').trim().replace(/\s+/g, ' '), 'a supplier')} for ${a.projectId ? job(a.projectId) : 'several shows'}`
    case 'subhireOrder.update': {
      const o = look('subhireOrder', a.id)
      const which = `${orderNumber(typeof o?.number === 'number' ? o.number : null)} to ${text(o?.supplier, 'a supplier')}`
      if (a.status === 'ordered') return `Marked ${which} as ordered`
      if (a.status === 'confirmed') return `Marked ${which} as confirmed${text(String(a.supplierRef ?? '').trim(), '') ? `, their reference ${String(a.supplierRef).trim()}` : ''}`
      if (a.status === 'cancelled') return `Cancelled ${which}`
      if (a.status === 'draft') return `Marked ${which} as not sent yet`
      return `Changed ${which}`
    }
    case 'subhireOrder.remove':
      return `Took away an order not sent yet`
    // The kit itself (ADR 0255).
    case 'subhireOrder.count': {
      const o = look('subhireOrder', a.id)
      const which = `${orderNumber(typeof o?.number === 'number' ? o.number : null)} from ${text(o?.supplier, 'a supplier')}`
      if (a.stage === 'in') return `Booked in the kit on ${which}`
      if (a.stage === 'out') return `Counted out the kit on ${which} with the job`
      if (a.stage === 'back') return `Counted back the kit on ${which} from the job`
      return `Sent the kit on ${which} back to them`
    }
    case 'venue.pin': {
      const name = text(look('venue', a.id)?.name, 'a venue')
      return a.pin ? `Put ${name} on the map` : `Took ${name} off the map`
    }
    case 'project.create':
      return `Added the job ${text(a.name, 'a job')}${a.clientId ? ` for ${client(a.clientId)}` : ''}, ${status(a.status)}`
    case 'project.update': {
      const parts: string[] = []
      if (a.name !== undefined) parts.push(`name to ${text(a.name, 'a job')}`)
      // The job's new state in the office's words, not the command's "status to" (UX sweep, 6 November 2026, move 4).
      if (a.status !== undefined) parts.push(`now ${status(a.status)}`)
      if (a.clientId !== undefined) parts.push(a.clientId ? `client to ${client(a.clientId)}` : 'no client')
      if (a.venueId !== undefined) parts.push(a.venueId ? `venue to ${venue(a.venueId)}` : 'no venue')
      if (a.notes !== undefined) parts.push('the notes for the crew')
      if (a.officeNotes !== undefined) parts.push('the office notes')
      if (a.prepDays !== undefined) parts.push(`kit held ${a.prepDays ? plural(Number(a.prepDays), 'day') : 'no days'} before, to get it ready`)
      if (a.returnDays !== undefined) parts.push(`kit held ${a.returnDays ? plural(Number(a.returnDays), 'day') : 'no days'} after, to check it back in`)
      if (a.hire !== undefined) parts.push(a.hire && (a.hire as { handover?: string }).handover === 'delivery' ? 'the delivery, its times and address' : 'the collection and its times')
      if (a.cabled !== undefined) parts.push(cabledWords(a.cabled))
      if (parts.length === 1 && a.status === 'cancelled') return `Cancelled the job ${job(a.id)}`
      if (parts.length === 1 && a.status === 'confirmed') return `Confirmed the job ${job(a.id)}`
      return `Changed the job ${job(a.id)}: ${inWords(parts)}`
    }
    // Taken back before anything went to its crew (ADR 0220).
    case 'project.undoStop':
      return `Took back stopping the job ${job(a.id)} before its crew heard: ${status(a.status)} again`
    case 'phase.add':
      return `Added ${text(a.name, 'a phase')} to ${job(a.projectId)}, ${dates(a.start, a.end)}`
    case 'phase.update': {
      const p = look('phase', a.id)
      const parts: string[] = []
      if (a.name !== undefined) parts.push(`name to ${text(a.name, 'a phase')}`)
      if (a.start !== undefined || a.end !== undefined) parts.push(`dates to ${dates(a.start ?? p?.start, a.end ?? p?.end)}${a.moveCrew ? ', with its crew, asked again for the new days' : ''}`)
      if (a.venueId !== undefined) parts.push(a.venueId ? `venue to ${venue(a.venueId)}` : "venue to the job's")
      if (a.notes !== undefined) parts.push('the notes')
      if (a.contactId !== undefined) parts.push(a.contactId ? `the contact on the day to ${person(a.contactId)}` : 'no contact on the day')
      if (a.localCrew !== undefined) parts.push(a.localCrew ? `local crew to ${a.localCrew}` : 'no local crew')
      return `Changed ${text(p?.name, 'a phase')} on ${job(p?.projectId)}: ${inWords(parts)}`
    }
    case 'phase.remove': {
      const p = look('phase', a.id)
      return p ? `Removed ${text(p.name, 'a phase')} from ${job(p.projectId)}` : 'Removed a phase'
    }
    case 'project.merge': {
      const others = Array.isArray(a.from) ? a.from : []
      const names = others.slice(0, 5).map(job)
      if (others.length > 5) names.push(`${others.length - 5} more`)
      return `Made ${inWords(names.length ? names : ['other jobs'])} part of ${text(a.name, 'a job')}`
    }
    case 'calendar.connect':
      return `Connected Google Calendar as ${text(a.account, 'a Google account')}`
    case 'calendar.use':
      return `Chose ${text(a.calendar, 'a calendar')} as the calendar for jobs`
    case 'calendar.invites':
      if (a.on !== true) return 'Turned off crew invites on Google Calendar'
      return `Turned on crew invites on Google Calendar${typeof a.invites === 'number' && typeof a.people === 'number' ? ` (${invitesLabel(a.invites, a.people)})` : ''}`
    case 'calendar.tell':
      if (a.mode === 'on') return "Turned on telling crew what happens next on Google Calendar: they're booked, their call time moved, or why a day is off"
      if (a.mode === 'test') return `Turned on telling crew what happens next on Google Calendar, only to ${typeof a.to === 'number' ? (a.to === 1 ? '1 address' : `${a.to} addresses`) : 'the addresses listed'}, to try it`
      return 'Turned off telling crew what happens next on Google Calendar'
    case 'calendar.disconnect':
      return `Disconnected Google Calendar${typeof a.account === 'string' ? ` (${a.account})` : ''}${typeof a.calendar === 'string' ? `, taking the app's days off ${a.calendar}` : ''}`
    case 'data.made-up':
      return 'Put in made-up data to try the app with, all of it shown in the history as from "Made-up data"'
    case 'data.fresh':
      return `Started fresh: deleted everything${typeof a.rows === 'number' ? ` (${a.rows.toLocaleString('en-IE')} rows)` : ''} except the staff accounts`
    case IMPORT_PEOPLE_ACTION: {
      const n = (v: unknown) => (typeof v === 'number' ? v : 0)
      const parts = [`${n(a.added)} added`, `${n(a.updated)} updated`]
      if (n(a.unchanged) > 0) parts.push(`${n(a.unchanged)} unchanged`)
      if (n(a.skipped) > 0) parts.push(`${n(a.skipped)} skipped`)
      if (n(a.locked) > 0) parts.push(`locked details kept for ${n(a.locked)}`)
      return `Brought in the crew list: ${parts.join(', ')}`
    }
    case IMPORT_STOCK_ACTION: {
      const n = typeof a.rows === 'number' ? a.rows : 0
      const skipped = typeof a.skipped === 'number' && a.skipped > 0 ? `, ${a.skipped.toLocaleString('en-IE')} skipped` : ''
      return `Brought in the stock list (${n.toLocaleString('en-IE')} ${n === 1 ? 'row' : 'rows'}${skipped})`
    }
    case 'calendar.import': {
      const count = (v: unknown, one: string, many: string) => (typeof v === 'number' && v > 0 ? `${v.toLocaleString('en-IE')} ${v === 1 ? one : many}` : undefined)
      const some = (parts: (string | undefined)[]) => parts.filter((p): p is string => p !== undefined)
      const added = count(a.added, 'job', 'jobs')
      const what = some([count(a.jobs, 'job', 'jobs'), added && `more days for ${added}`])
      const details = some([
        count(a.days, 'day', 'days'),
        count(a.crew, 'crew booking or offer', 'crew bookings and offers'),
        count(a.people, 'new person', 'new people'),
        count(a.venues, 'new venue', 'new venues'),
      ])
      const from = typeof a.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.from) ? `, from ${new Date(`${a.from}T12:00:00Z`).toLocaleDateString('en-IE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}` : ''
      const left = Array.isArray(a.leftOut)
        ? a.leftOut.flatMap((l: Data) => (typeof l?.count === 'number' && l.count > 0 && !['inApp', 'before'].includes(l.reason as string) && LEFT_OUT_REASONS.includes(l.reason as LeftOutReason) ? [leftOutLabel({ reason: l.reason as LeftOutReason, count: l.count })] : []))
        : []
      return `Brought in ${what.length ? inWords(what) : 'jobs'} from ${text(a.calendar, 'a calendar')} on Google Calendar${from}${details.length ? `: ${inWords(details)}` : ''}${left.length ? `. Left out: ${inWords(left)}` : ''}`
    }
    case 'calendar.takeBack': {
      const count = (v: unknown, one: string, many: string) => (typeof v === 'number' && v > 0 ? `${v.toLocaleString('en-IE')} ${v === 1 ? one : many}` : undefined)
      const details = [count(a.jobs, 'job', 'jobs'), count(a.days, 'day', 'days'), count(a.crew, 'crew booking or offer', 'crew bookings and offers'), count(a.people, 'person added from the invites', 'people added from the invites')].filter(
        (p): p is string => p !== undefined
      )
      const kept = count(a.kept, 'person added from the invites', 'people added from the invites')
      return `Took back everything brought in from Google Calendar, to bring it in again${details.length ? `: ${inWords(details)}` : ''}${kept ? `. Kept ${kept}, named, changed or used since` : ''}`
    }
    case 'model.create':
      return `Added the product ${text(a.name, 'a product')} (${department(a.department)}, ${tracking(a.tracking)}${a.isRack ? ', a rack' : a.isCase ? ', holds other kit' : ''}${a.rackMount ? ', rack-mount' : ''}${typeof a.rackPart === 'string' ? `, ${RACK_PART_LABELS[a.rackPart as RackPart]?.toLowerCase() ?? 'a rack part'}` : ''}${typeof a.code === 'string' && a.code.trim() ? `, stock code ${clip(a.code.trim())}` : ''}${a.dryHire ? `, dry hire${typeof a.supplier === 'string' && a.supplier.trim() ? ` from ${clip(a.supplier.trim())}` : ''}` : ''})`
    case 'model.add':
      return `Added the product ${text(a.name, 'a product')} (${department(a.department)}, ${tracking(a.tracking)}${a.isCase ? ', holds other kit' : ''}) on Add products`
    case 'model.fill': {
      const told = FILLABLE.filter(([k]) => a[k] !== undefined).map(([, w]) => w)
      return `Filled in ${told.length ? inWords(told) : 'nothing new'} on ${model(a.id)}`
    }
    case 'model.checked':
      return `Looked over ${model(a.id)}, added on Add products`
    case 'model.finished':
      return `Marked ${model(a.id)} finished, off the warehouse's To finish list`
    case 'model.update': {
      const parts: string[] = []
      if (a.name !== undefined) parts.push(`name to ${text(a.name, 'a product')}`)
      if (a.department !== undefined) parts.push(`department to ${department(a.department)}`)
      if (a.category !== undefined) parts.push(typeof a.category === 'string' && a.category.trim() ? `category to ${a.category.trim()}` : 'no category')
      if (a.tracking !== undefined) parts.push(`${tracking(a.tracking)}`)
      if (a.isCase !== undefined) parts.push(a.isCase ? 'holds other kit' : "doesn't hold other kit")
      if (a.valueCents !== undefined) parts.push(typeof a.valueCents === 'number' ? `value to ${valueLabel(a.valueCents)}` : 'no value')
      if (a.notes !== undefined) parts.push('the notes')
      if (a.patMonths !== undefined) parts.push(typeof a.patMonths === 'number' ? `a PAT every ${monthsText(a.patMonths)}` : 'no PAT')
      if (a.marginPct !== undefined) parts.push(typeof a.marginPct === 'number' ? `margin target to ${a.marginPct}% of its value a day` : "the office's margin target")
      if (a.liftingMonths !== undefined)
        parts.push(typeof a.liftingMonths === 'number' ? `a thorough examination every ${monthsText(a.liftingMonths)}` : 'no thorough examination')
      if (a.functionMonths !== undefined)
        parts.push(typeof a.functionMonths === 'number' ? `a function test every ${monthsText(a.functionMonths)}` : 'no function test')
      if (a.functionAfterJob !== undefined) parts.push(a.functionAfterJob ? 'a function test after every job' : 'no function test after every job')
      if (Array.isArray(a.aliases))
        parts.push(a.aliases.length ? `other names to ${aliasesOf(a.aliases.filter((x) => typeof x === 'string').join(',')).join(', ')}` : 'no other names')
      // Racks (ADR 0074).
      if (a.isRack !== undefined) parts.push(a.isRack ? 'a rack' : 'not a rack')
      if (a.code !== undefined) parts.push(typeof a.code === 'string' && a.code.trim() ? `stock code to ${clip(a.code.trim())}` : 'no stock code')
      // Rack-mount kit and rack cases (ADR 0076).
      if (a.rackMount !== undefined) parts.push(a.rackMount ? 'rack-mount' : 'not rack-mount')
      const sized = (['units', 'depthMm', 'weightKg', 'powerW', 'rackWidth'] as const).filter((k) => a[k] !== undefined)
      if (sized.length) parts.push('its size')
      // Rack parts (ADR 0079).
      if (a.rackPart !== undefined) parts.push(typeof a.rackPart === 'string' ? (RACK_PART_LABELS[a.rackPart as RackPart]?.toLowerCase() ?? 'a rack part') : 'kit, not a rack part')
      if ((['caseWidthMm', 'caseHeightMm', 'caseDepthMm', 'castors', 'powerLimitA'] as const).some((k) => a[k] !== undefined)) parts.push('its case')
      // Dry hire stock (ADR 0075).
      if (a.dryHire !== undefined) parts.push(a.dryHire ? 'dry hire' : 'ours')
      if (a.supplier !== undefined) parts.push(typeof a.supplier === 'string' && a.supplier.trim() ? `hired from ${clip(a.supplier.trim())}` : 'no supplier')
      if (a.hireDayCents !== undefined) parts.push(typeof a.hireDayCents === 'number' ? `hire price to ${valueLabel(a.hireDayCents)} a day` : 'no hire price')
      if (a.lengthM !== undefined) parts.push(typeof a.lengthM === 'number' ? `length to ${lengthLabel(a.lengthM)}` : 'no length')
      // A product's own colour (ADR 0247).
      if (a.colour !== undefined) parts.push(typeof a.colour === 'string' && a.colour.trim() ? `colour to ${clip(a.colour.trim())}` : 'no colour')
      // Help on site (ADR 0248): the manual's link and the set-up notes.
      if (a.manualLink !== undefined) parts.push(typeof a.manualLink === 'string' && a.manualLink.trim() ? 'the link to its manual' : 'no manual')
      if (a.setupNotes !== undefined) parts.push('the set-up notes')
      // An LED panel's size (ADR 0207), and the receiving card inside it where that is given (ADR 0210).
      if (a.panel !== undefined) {
        const panel = panelFacts.safeParse(a.panel)
        parts.push(panel.success ? `its panel size to ${panelWords(panel.data)}${panel.data.card ? ` (${cardWords(panel.data.card)})` : ''}` : 'not an LED panel')
      }
      // What goes out with it (ADR 0245): each named, with how many for each one.
      if (a.accessories !== undefined) {
        const list = Array.isArray(a.accessories) ? a.accessories.filter((x): x is { modelId: string; qty?: unknown } => !!x && typeof x.modelId === 'string') : []
        parts.push(list.length ? `its accessories to ${inWords(list.slice(0, 5).map((x) => `${typeof x.qty === 'number' ? x.qty : 1} × ${model(x.modelId)}`))}${list.length > 5 ? ` and ${list.length - 5} more` : ''}` : 'no accessories')
      }
      if (a.listId !== undefined) parts.push(typeof a.listId === 'string' && a.listId ? `its id in the list it came from to ${a.listId}` : 'no id from a list')
      return `Changed the product ${model(a.id)}: ${inWords(parts)}`
    }
    case 'model.remove':
      return `Removed the product ${model(a.id)}`
    case 'model.mistake':
      return `Marked the product ${model(a.id)} as added by mistake`
    // The others' names as they were: they keep their rows, out of every list (ADR 0231).
    case 'model.merge': {
      const others = Array.isArray(a.from) ? a.from : []
      const names = others.slice(0, 5).map(model)
      if (others.length > 5) names.push(`${others.length - 5} more`)
      return `Made ${inWords(names.length ? names : ['other products'])} part of ${model(a.id)}, as one product`
    }
    // A category renamed on every product in it (ADR 0265).
    case 'category.rename':
      return `Renamed the product category ${text(a.from, 'a category')} to ${text(a.to, 'another name')}`
    case 'model.notSame':
      return `Said ${model(a.id)} and ${model(a.other)} aren't the same product`
    // A product's photo (ADR 0083): that it changed, never the picture.
    case PRODUCT_PHOTO_ACTIONS.put:
      return `${a.replaced ? 'Put a new photo' : 'Put a photo'} on the product ${model(a.id)}`
    case PRODUCT_PHOTO_ACTIONS.remove:
      return `Took the photo off the product ${model(a.id)}`
    // Its several photos (ADR 0233).
    case PRODUCT_PHOTO_ACTIONS.add:
      return a.cover ? `Put a photo on the product ${model(a.id)}` : `Added a photo to the product ${model(a.id)}`
    case PRODUCT_PHOTO_ACTIONS.cover:
      return `Made another photo the cover of the product ${model(a.id)}`
    case PRODUCT_PHOTO_ACTIONS.drop:
      return `Took a photo off the product ${model(a.id)}`
    case 'place.upsert':
      return `Saved the place ${text(a.name, 'a place')}`
    case 'place.remove':
      return `Removed the place ${placeName(a.id)}`
    case 'asset.add':
      return `Added ${numberGiven(a.number)} (${model(a.modelId)})${where(a.placeId, a.caseId)}${a.fromCount ? ', one of those counted there' : ''}`
    case 'asset.update': {
      const parts: string[] = []
      if (a.modelId !== undefined) parts.push(`product to ${model(a.modelId)}`)
      if (a.serial !== undefined) parts.push(typeof a.serial === 'string' && a.serial.trim() ? `serial to ${clip(a.serial.trim())}` : 'no serial')
      if (a.notes !== undefined) parts.push('the notes')
      if (a.oldNumber !== undefined) parts.push(typeof a.oldNumber === 'string' && a.oldNumber.trim() ? `old number to ${clip(a.oldNumber.trim())}` : 'no old number')
      if (a.patDue !== undefined) parts.push(typeof a.patDue === 'string' ? `PAT due ${fullDayLabel(a.patDue)}` : 'no PAT due day')
      return `Changed ${item(a.id)}: ${inWords(parts)}`
    }
    case 'asset.move':
      if (a.placeId) return `Moved ${item(a.id)} to ${placeName(a.placeId)}`
      if (a.caseId) return `Put ${item(a.id)} in ${item(a.caseId)}`
      return `Cleared where ${item(a.id)} is kept`
    case 'asset.relabel': {
      const found = look('asset', a.id)
      const before = Array.isArray(left?.formerNumbers) ? left.formerNumbers.at(-1) : undefined
      return `Put a new label on ${model(found?.modelId)}: ${numberGiven(a.number)}${typeof before === 'string' ? `, replacing ${before}` : ''}`
    }
    case 'asset.retire':
      return `Retired ${item(a.id)}: ${retired(a.reason)}${typeof a.note === 'string' && a.note.trim() ? ` (${clip(a.note.trim())})` : ''}`
    case 'asset.reinstate':
      return `Brought back ${item(a.id)}`
    case 'stock.set':
      return `Counted ${a.qty === 0 ? 'no' : `${a.qty} ×`} ${model(a.modelId)}${where(a.placeId, a.caseId)}`
    case 'stock.move':
      return `Moved ${a.qty} × ${model(a.modelId)} from ${spot(a.fromPlaceId, a.fromCaseId)} to ${spot(a.toPlaceId, a.toCaseId)}`
    case 'kit.add':
      return `Added ${a.qty} × ${model(a.modelId)} to the kit for ${job(a.projectId)}, ${a.phaseId ? `for ${phaseName(a.phaseId)}` : 'whole job'}${subhired(a.subhireQty, a.supplier)}`
    case 'kit.update': {
      const k = look('kitLine', a.id)
      const parts: string[] = []
      if (a.modelId !== undefined) parts.push(`product to ${model(a.modelId)}`)
      if (a.qty !== undefined) parts.push(`how many to ${a.qty}`)
      if (a.phaseId !== undefined) parts.push(a.phaseId ? `for ${phaseName(a.phaseId)}` : 'for the whole job')
      if (a.subhireQty !== undefined) parts.push(typeof a.subhireQty === 'number' && a.subhireQty > 0 ? `${a.subhireQty} subhired` : 'none subhired')
      if (a.supplier !== undefined) parts.push(typeof a.supplier === 'string' && a.supplier.trim() ? `subhired from ${clip(a.supplier.trim())}` : 'no supplier')
      if (a.notes !== undefined) parts.push('the note')
      if (a.package !== undefined || a.under !== undefined) parts.push('what it is listed under')
      return `Changed ${model(k?.modelId)} on the kit for ${job(k?.projectId)}: ${inWords(parts)}`
    }
    case 'kit.remove': {
      const k = look('kitLine', a.id)
      return k ? `Took ${model(k.modelId)} off the kit for ${job(k.projectId)}` : 'Took some kit off a job'
    }
    // Racks' layouts (ADR 0074): "Put Shure ULXD4Q at U3 on the front of Monitor rack".
    case 'rackSlot.set': {
      const at = typeof a.top === 'number' ? `at U${a.top} on the ${a.side === 'rear' ? 'back' : 'front'}` : 'loose'
      const many = typeof a.qty === 'number' && a.qty > 1 ? `${a.qty} × ` : ''
      // Placing across the rails, labels, groups and shelves (ADR 0079).
      const across = typeof a.top === 'number' && (a.across === 'middle' || a.across === 'right') ? `, ${a.across === 'middle' ? 'in the middle' : 'on the right'},` : ''
      const inIt = typeof a.top !== 'number' && typeof a.inSlotId === 'string' ? (look('rackSlot', a.inSlotId) ? ` in the ${model(look('rackSlot', a.inSlotId)!.modelId)}` : ' in a shelf or drawer') : ''
      const marked = [typeof a.label === 'string' && a.label.trim() && `labelled ${clip(a.label.trim())}`, typeof a.group === 'string' && a.group.trim() && `in the group ${clip(a.group.trim())}`].filter(Boolean)
      return `Put ${many}${model(a.modelId)} ${at}${across}${inIt} in the layout of ${model(a.rackId)}${marked.length ? `, ${inWords(marked as string[])}` : ''}`
    }
    case 'rackSlot.remove': {
      const was = look('rackSlot', a.id)
      return was ? `Took ${model(was.modelId)} out of the layout of ${model(was.rackId)}` : 'Took something out of a rack layout'
    }
    case 'kit.fromNotes': {
      // Kit read from jobs' notes (ADR 0043): each line is how many there should be, so it may have added fewer, or none.
      const jobs = (Array.isArray(a.jobs) ? a.jobs : []) as Data[]
      const lines = jobs.reduce((n, j) => n + (Array.isArray(j.lines) ? j.lines.length : 0), 0)
      const names = Array.isArray(a.names) ? a.names.length : 0
      const whose = jobs.length === 1 ? job(jobs[0]?.projectId) : plural(jobs.length, 'job')
      const what = lines ? `Put kit from the notes on ${whose} (${plural(lines, 'line')})` : `Read the notes of ${whose} for kit, with nothing to add`
      return names ? `${what}, and remembered ${plural(names, 'name')} the notes use` : what
    }
    case 'labels.reserve': {
      const r = look('labelRun', a.id)
      const what = typeof a.name === 'string' && a.name.trim() ? ` (${clip(a.name.trim())})` : ''
      const count = typeof a.count === 'number' ? a.count : 0
      return `Set aside ${runRange(r) ?? `${count.toLocaleString('en-IE')} ${count === 1 ? 'number' : 'numbers'}`} for printing labels${what}`
    }
    case 'labels.update': {
      const parts: string[] = []
      if (a.name !== undefined) parts.push(typeof a.name === 'string' && a.name.trim() ? `what they're for to ${clip(a.name.trim())}` : "what they're for")
      if (a.notes !== undefined) parts.push('the notes')
      return `Changed the labels ${runRange(look('labelRun', a.id)) ?? 'set aside'}: ${inWords(parts)}`
    }
    case 'labels.printed':
      return `Printed the labels ${runRange(look('labelRun', a.id)) ?? 'set aside'}${typeof a.upTo === 'number' ? `: ${a.upTo.toLocaleString('en-IE')} of them so far` : ''}`
    case 'labels.cancel':
      return `Cancelled the labels ${runRange(look('labelRun', a.id)) ?? 'set aside'}`
    case 'move.record': {
      const way = a.direction === 'in' ? 'back in from' : 'out to'
      // An Undo beside a scan's answer says what it took back, not that kit moved (audit, 5 November 2026, finding 8).
      if (a.undoes) {
        if (a.assetId) return `Undid a scan of ${item(a.assetId)} on ${job(a.projectId)}`
        return `Undid a count of ${typeof a.qty === 'number' ? a.qty : 'some'} × ${model(a.modelId)} on ${job(a.projectId)}`
      }
      // Said at the check back of kit never scanned or counted out (ADR 0296).
      if (a.said === 'stayed') return `Said ${typeof a.qty === 'number' ? a.qty : 'some'} × ${model(a.modelId)} didn't go to ${job(a.projectId)}`
      if (a.said === 'went') return `Said ${a.assetId ? item(a.assetId) : `${typeof a.qty === 'number' ? a.qty : 'some'} × ${model(a.modelId)}`} went to ${job(a.projectId)} without being counted out`
      if (a.assetId) return `Scanned ${item(a.assetId)} ${way} ${job(a.projectId)}`
      return `Counted ${typeof a.qty === 'number' ? a.qty : 'some'} × ${model(a.modelId)} ${way} ${job(a.projectId)}`
    }
    case 'fault.report': {
      const what = a.assetId ? item(a.assetId) : `${typeof a.qty === 'number' ? a.qty : 'some'} × ${model(a.modelId)}`
      const from = a.projectId ? ` ${a.kind === 'missing' ? 'from' : 'back from'} ${job(a.projectId)}` : ''
      const note = typeof a.note === 'string' && a.note.trim() ? `: ${clip(a.note.trim())}` : ''
      if (a.kind === 'missing') return `Reported ${what} missing${from}${note}`
      return `Reported ${what} damaged${from}${a.usable ? ', fit to go out' : ", can't go out"}${note}`
    }
    case 'fault.update': {
      const parts: string[] = []
      if (a.usable !== undefined) parts.push(a.usable ? 'fit to go out' : "can't go out")
      if (a.note !== undefined) parts.push(look('fault', a.id)?.kind === 'missing' ? 'where it was last seen' : "what's wrong")
      if (a.repair !== undefined) parts.push('the repair notes')
      return `Changed the fault on ${faultOn(a.id)}: ${inWords(parts)}`
    }
    case 'fault.close': {
      const on = faultOn(a.id)
      if (a.outcome === 'written-off') return `Wrote off ${on}`
      if (a.outcome === 'found') return `Found ${on}`
      if (a.outcome === 'not-faulty') return `Marked ${on} as not faulty`
      return `Marked ${on} as fixed`
    }
    case 'inspection.record': {
      const what = a.kind === 'lifting' ? 'thorough examination' : a.kind === 'function' ? 'function test' : 'PAT'
      const by = typeof a.by === 'string' && a.by.trim() ? ` by ${clip(a.by.trim())}` : ''
      const note = typeof a.note === 'string' && a.note.trim() ? `: ${clip(a.note.trim())}` : ''
      const day = typeof a.at === 'string' ? ` on ${dayLabel(irishToday(new Date(a.at)))}` : ''
      return `Recorded ${item(a.assetId)} ${a.passed ? 'passing' : 'failing'} its ${what}${day}${by}${note}`
    }
    // A count (ADR 0030): who counted, where, and what it found; the fixes are lines of their own. Who is as the count was
    // kept, not as the phone said: someone it couldn't name, or erased since, is kept as nobody.
    case 'count.record': {
      const said = isCountSummary(a.summary) ? `: ${countSummaryWords(a.summary)}` : ''
      const kept = look('count', a.id)
      const by = kept ? kept.by : a.by
      return `${by ? `${person(by)} counted` : 'Counted'} ${a.caseId ? `what's in ${item(a.caseId)}` : placeName(a.placeId)}${said}`
    }
    // A count begun or discarded (ADR 0177): who's counting where.
    case 'count.begin': {
      const kept = look('countStart', a.id)
      const by = kept ? kept.by : a.by
      return `${by ? `${person(by)} started counting` : 'Started counting'} ${a.caseId ? `what's in ${item(a.caseId)}` : placeName(a.placeId)}`
    }
    case 'count.end': {
      const kept = look('countStart', a.id)
      return `Discarded a count${kept ? ` of ${kept.caseId ? `what's in ${item(kept.caseId)}` : placeName(kept.placeId)}` : ''}`
    }
    case 'timesheet.send': {
      const o = offer(a.id)
      const n = Array.isArray(a.days) ? a.days.length : 0
      const extras = Array.isArray(a.extras) ? (a.extras as { cents?: unknown }[]).reduce((sum, e) => sum + (typeof e.cents === 'number' ? e.cents : 0), 0) : 0
      return `Sent ${o.who}'s timesheet for ${o.what}: ${n} day${n === 1 ? '' : 's'}${extras ? (rates ? `, and ${euro(extras)} of extras` : ', and extras') : ''}`
    }
    case 'timesheet.approve': {
      const o = offer(a.id)
      const figures = { days: Array.isArray(a.days) ? (a.days as string[]) : [], dayRateCents: typeof a.dayRateCents === 'number' ? a.dayRateCents : null, extras: Array.isArray(a.extras) ? (a.extras as { what: string; cents: number }[]) : [] }
      if (!rates) return `Approved ${o.who}'s timesheet for ${o.what}: ${figures.days.length} day${figures.days.length === 1 ? '' : 's'}${figures.extras.length ? ', and extras' : ''}`
      return `Approved ${o.who}'s timesheet for ${o.what}: ${timesheetSummary(figures)}`
    }
    case 'timesheet.reopen': {
      const o = offer(a.id)
      return `Reopened ${o.who}'s timesheet for ${o.what}, to change it`
    }
    case 'leave.request': {
      // An erased person's request keeps no dates here (ADR 0027): kept under the Working Time Act, the record has its
      // own, which never change once asked for; once its three years are up, neither has any.
      const r = typeof a.start === 'string' ? undefined : look('leaveRequest', a.id)
      const [start, end] = r ? [r.start, r.end] : [a.start, a.end]
      const n = typeof start === 'string' && typeof end === 'string' ? leaveDays(start, end) : 0
      const count = typeof start === 'string' ? ` (${n} day${n === 1 ? '' : 's'})` : ''
      return `${person(a.personId)} asked for ${leaveWords(a.type, n)}, ${dates(start, end)}${count}`
    }
    case 'leave.cancel': {
      const r = leaveOf(a.id)
      return `${r.who} cancelled their ${r.what}`
    }
    case 'leave.decide': {
      const r = leaveOf(a.id)
      return `${decided(a.by, a.approved)} ${r.who}'s ${r.what}${why(a.approved, a.reason)}`
    }
    case 'lieu.log': {
      // As for a request: an erased person's entry has its day and days on the record while it's kept.
      const e = typeof a.day === 'string' ? a : (look('lieuEntry', a.id) ?? a)
      return `${person(a.personId)} logged ${leaveWords('lieu', typeof e.days === 'number' ? e.days : 1)} for ${typeof e.day === 'string' ? dayLabel(e.day) : 'a day'}`
    }
    case 'lieu.cancel': {
      const e = lieuOf(a.id)
      return `${e.who} cancelled their ${e.what}`
    }
    case 'lieu.decide': {
      const e = lieuOf(a.id)
      return `${decided(a.by, a.approved)} ${e.who}'s ${e.what}${why(a.approved, a.reason)}`
    }
    case 'leave.allowance': {
      // An erased person's keeps no figures (ADR 0027). Their allowance may still be on record, but it holds the last
      // figures set, not necessarily these.
      const to = typeof a.days === 'number' ? ` to ${a.days} day${a.days === 1 ? '' : 's'}, ${a.carriedOver} carried over` : ''
      // Their own, said plainly: only an approver with nobody else to ask can (audit, 20 October 2026, finding 84).
      if (a.by && a.by === a.personId) return `${person(a.by)} set their own ${a.year} allowance${to}`
      return `${a.by ? `${person(a.by)} set` : 'Set'} ${person(a.personId)}'s ${a.year} allowance${to}`
    }
    case 'leave.open':
      return `${a.by ? `${person(a.by)} opened` : 'Opened'} ${typeof a.year === 'number' ? a.year : 'a year'} for leave`
    case 'late.say': {
      const l = lateOf(a.id, a.offerId)
      const how = lateWords({ by: LATE_BY.find((b) => b === a.by) ?? null, arriveAt: typeof a.arriveAt === 'string' ? a.arriveAt : null })
      const note = said(a.note, ': ')
      const what = `${how} for ${l.job}${typeof a.day === 'string' ? `, ${dayLabel(a.day)}` : ''}${note}`
      // From the app it's the office noting someone who rang; the entry's own who names whoever noted it.
      return from === 'app' ? `Noted that ${l.who} rang to say they'll be ${what}` : `${l.who} said they'll be ${what}`
    }
    // Both carry the booking once the record has gone 30 days after its day, so they still say whose it was.
    case 'late.arrived': {
      const l = lateOf(a.id, a.offerId)
      return from === 'app' ? `Marked ${l.who} as there now, at ${l.job}` : `${l.who} said they're there now, at ${l.job}`
    }
    case 'late.seen': {
      const l = lateOf(a.id, a.offerId)
      return `Noted that ${l.who} is running late for ${l.job}`
    }
    // No name, as for erasing: it's about everyone whose went that day.
    case LATE_CLEARED_ACTION:
      return `Cleared running late more than ${LATE_KEPT_DAYS} days after its day, notes and all`
    // People's documents (ADR 0029). Once their person is erased, a command keeps no title or date, so the kind names it.
    case 'document.save':
    case 'document.check':
    case 'document.remove':
    case DOCUMENT_ACTIONS.file:
    case DOCUMENT_ACTIONS.send:
      return documentWords(command, a, look, person, docs)
    // Documents kept on venues and clients (ADR 0032): "Saved The Heritage's floor plan, as a link".
    case 'attachment.save':
    case 'attachment.remove':
    case ATTACHMENT_FILE_ACTION: {
      const d = look('attachment', a.id)
      const kind = ATTACHMENT_KINDS.find((k) => k === (a.kind ?? d?.kind))
      const by = a.owner ?? d?.owner
      const owner = by === 'client' ? client : by === 'job' ? job : venue
      const whose = `${owner(a.ownerId ?? d?.ownerId)}'s ${attachmentTitleInSentence(text(a.title ?? d?.title, (kind && ATTACHMENT_TITLES[kind]) || 'document'))}`
      const file = typeof a.type === 'string' && a.type in FILE_TYPES && typeof a.bytes === 'number' ? ` (${fileLabel({ type: a.type as FileType, bytes: a.bytes })})` : ''
      if (command === 'attachment.remove') return d ? `Removed ${whose}` : 'Removed a document'
      if (command === 'attachment.save') return `Saved ${whose}${typeof a.link === 'string' ? ', as a link' : ''}`
      return a.added ? `Added ${whose}, with its file${file}` : `${a.replaced ? 'Put a new file on' : 'Put a file on'} ${whose}${file}`
    }
    // Put right in another app, through its venue feed link (ADR 0323), so by whoever has that: the link's name says where.
    case VENUE_CORRECTED_ACTION:
      if (!a.app) return `Put ${venue(a.ownerId)}'s ${attachmentTitleInSentence(text(a.title, '3D plan'))} right`
      return `Put ${venue(a.ownerId)}'s ${attachmentTitleInSentence(text(a.title, '3D plan'))} right from another app, with the link for ${text(a.app, 'it')}`
    // Back to an earlier file of it (ADR 0334).
    case VENUE_PUT_BACK_ACTION:
      return `Went back to an earlier file of ${venue(a.ownerId)}'s ${attachmentTitleInSentence(text(a.title, '3D plan'))}`
    // Marks on a venue's 3D plan (ADR 0325), a rigging point's load limit said each time, as it's what someone may be asked about.
    case 'venueMark.save':
    case 'venueMark.remove': {
      const was = look('venueMark', a.id)
      const kind = VENUE_MARK_KINDS.find((k) => k === (a.kind ?? was?.kind))
      const what = `the ${kind ? VENUE_MARK_WORDS[kind].one : 'mark'} ${text(a.name ?? was?.name, '')}`.trim()
      const on = `${venue(look('attachment', a.planId ?? was?.planId)?.ownerId)}'s 3D plan`
      if (command === 'venueMark.remove') return `Took ${what} off ${on}`
      const holds = kind === 'rigging' ? `: ${loadWords({ loadKg: typeof a.loadKg === 'number' ? a.loadKg : null })}` : ''
      return `Marked ${what} on ${on}${holds}`
    }
    // What a venue looks like, on its 3D plan (ADR 0337).
    case VENUE_SIGHT_FILE_ACTION:
    case 'venueSight.save':
    case 'venueSight.remove': {
      const was = look('venueSight', a.id)
      const kind = VENUE_SIGHT_KINDS.find((k) => k === (a.kind ?? was?.kind))
      const what = `the ${kind ? VENUE_SIGHT_WORDS[kind].one : 'view'} ${text(a.name ?? was?.name, '')}`.trim()
      const on = `${venue(look('attachment', a.planId ?? was?.planId)?.ownerId)}'s 3D plan`
      return command === 'venueSight.remove' ? `Took ${what} off ${on}` : command === 'venueSight.save' ? `Changed ${what} on ${on}` : `Added ${what} to ${on}`
    }
    // A job laid out in its venue (ADR 0335).
    case 'layoutItem.save':
    case 'layoutItem.remove': {
      const was = look('layoutItem', a.id)
      const what = text(a.name ?? was?.name, 'something')
      return command === 'layoutItem.remove' ? `Took ${what} out of ${job(a.projectId)}'s layout` : `Put ${what} in ${job(a.projectId)}'s layout at ${venue(look('attachment', a.planId ?? was?.planId)?.ownerId)}`
    }
    case 'jobRoom.add':
    case 'jobRoom.remove': {
      const plan = look('attachment', a.planId ?? look('jobRoom', a.id)?.planId)
      return `Said ${job(a.projectId)} ${command === 'jobRoom.add' ? 'is' : "isn't"} in ${text(plan?.title, 'a room')} at ${venue(plan?.ownerId)}`
    }
    // Jobs' debriefs (ADR 0257): who said how a job went, never what they said, which only some readers are sent.
    case 'debrief.save':
      return `Said how ${job(a.jobId)} went`
    // The shared to-do list (ADR 0286): "Added “Ring the Marker about the lift” to the to-do list, for Aoife Byrne".
    case 'task.save': {
      const was = look('task', a.id)
      const what = readsTask(a.id) ? `“${text(a.title ?? was?.title, 'a task')}”` : 'a task'
      return was ? `Changed ${what} on the to-do list` : `Added ${what} to the to-do list${a.ownerId ? `, for ${person(a.ownerId)}` : ''}`
    }
    case 'task.give':
      return a.ownerId ? `Gave ${task(a.id)} to ${person(a.ownerId)}` : `Took whoever had ${task(a.id)} off it`
    case 'task.first':
      return a.first ? `Marked ${task(a.id)} to do first` : `Took “do first” off ${task(a.id)}`
    case 'task.done':
      // One that comes round again (ADR 0291) is done for this time, and stays on the list.
      return a.done ? `${look('task', a.id)?.repeat ? 'Did' : 'Ticked'} ${task(a.id)} on the to-do list${look('task', a.id)?.repeat ? ', for this time' : ''}` : `Took the tick off ${task(a.id)} on the to-do list`
    // Dismissed as not needing doing (ADR 0292), or brought back.
    case 'task.dismiss':
      return a.dismissed ? `Dismissed ${task(a.id)} on the to-do list, as not needing doing` : `Brought ${task(a.id)} back to the to-do list`
    case 'task.remove':
      return `Took ${task(a.id)} off the to-do list`
    // What Claude raises (ADR 0287), and a question's answer: that it was answered, never what was said.
    case 'task.raise':
      return `Put ${readsTask(a.id) ? `“${text(a.title, 'a task')}”` : 'a task'} on the to-do list${a.raised === 'question' ? ', to ask the client' : ', to follow up'}`
    case 'task.answer':
      return `Wrote the answer to ${task(a.id)}`
    case 'task.plan': {
      const whose = a.ownerId ? ` for ${person(a.ownerId)}` : ''
      return typeof a.planOn === 'string' ? `Planned ${task(a.id)}${whose} for ${dayLabel(a.planOn)}` : `Took ${task(a.id)} off the plan`
    }
    case 'task.time':
      return typeof a.minutes === 'number' ? `Said ${task(a.id)} takes ${minutesWords(a.minutes)}` : `Put ${task(a.id)} back to its usual time`
    // A job's load-out check (ADR 0302): "Checked the van at the load-out of Gala: 2 of 40 pieces not on it".
    case 'loadOut.check': {
      const short = Array.isArray(a.short) ? a.short.reduce((n: number, s: Data) => n + (typeof s?.qty === 'number' ? s.qty : 0), 0) : 0
      return `Checked the van at the load-out of ${job(a.jobId)}: ${short ? `${short} of ${a.pieces} ${a.pieces === 1 ? 'piece' : 'pieces'} not on it` : `all ${a.pieces} ${a.pieces === 1 ? 'piece' : 'pieces'} on it`}`
    }
    // A job's fly sheets (ADR 0390): "Issued version 2 of the fly sheet Main left on Gala".
    case 'flySheet.save':
    case 'flySheet.issue':
    case 'flySheet.remove':
    case 'flySheet.tick':
    case 'flySheet.open': {
      const s = look('flySheet', a.id)
      const sheet = `the fly sheet ${text(a.name ?? s?.name, '')}`.trim()
      const on = ` on ${job(a.jobId ?? s?.jobId)}`
      if (command === 'flySheet.save') return `Saved ${sheet}${on}`
      if (command === 'flySheet.remove') return `Took ${sheet} off ${job(s?.jobId)}`
      if (command === 'flySheet.issue') return `Checked and issued ${sheet}${on} to the crew`
      if (command === 'flySheet.open') return `Opened version ${a.version} of ${sheet}${on}`
      const row = ((s?.issued as Data | undefined)?.rows as Data[] | undefined)?.find((r) => r.key === a.row)
      return `${a.on ? 'Ticked' : 'Took the tick off'} ${text(row?.label, 'a line').toLowerCase()} on ${sheet}${on}`
    }
    // Hours on site (ADR 0284): "Said Aoife Byrne's hours on site on Fri 18 Dec: 08:00 to 23:30".
    case 'siteTime.set': {
      const o = look('offer', a.offerId)
      const said = [a.arrived && `got there ${a.arrived}`, a.left && `left ${a.left}`].filter(Boolean).join(', ')
      const on = `${person(o?.personId)}'s hours on site on ${typeof a.day === 'string' ? dayLabel(a.day) : 'a day'}`
      // The times are theirs and the office's (ADR 0284): anyone else reads that they were said.
      if (reads && !reads.hoursOf(o?.personId)) return `Changed ${on}`
      return `Said ${on}${said ? `: ${said}` : ', cleared'}`
    }
    // Consumables (ADR 0285).
    case 'consumable.set':
      return a.used ? `Marked ${model(a.modelId)} as used up on jobs${typeof a.reorderAt === 'number' ? `, to order more at ${a.reorderAt}` : ''}` : `Marked ${model(a.modelId)} as kit that comes back`
    case 'consumable.used':
      return `Settled ${a.qty} × ${model(a.modelId)} as used on ${job(a.projectId)}`
    // Photos of jobs (ADR 0182): "Put a photo on Electric Picnic 2026: “Main stage at dusk”".
    case JOB_PHOTO_ADD_ACTION:
    case 'jobPhoto.save':
    case 'jobPhoto.remove': {
      const p = look('jobPhoto', a.id)
      const on = job(a.jobId ?? p?.jobId)
      const caption = typeof (a.caption ?? p?.caption) === 'string' && (a.caption ?? p?.caption) ? `: “${clip(String(a.caption ?? p?.caption))}”` : ''
      if (command === 'jobPhoto.remove') return p ? `Took a photo off ${on}${caption}` : 'Took a photo off a job'
      if (command === 'jobPhoto.save') return `Changed what a photo of ${on} says${caption}`
      return `Put a photo on ${on}${caption}`
    }
    // Certificates on items (ADR 0094): "Saved the PAT certificate for SH-000123 (CM Lodestar) and 11 more items, as a link".
    case 'itemCertificate.save':
    case 'itemCertificate.remove':
    case ITEM_CERTIFICATE_FILE_ACTION: {
      const c = look('itemCertificate', a.id)
      const kind = ITEM_CERTIFICATE_KINDS.find((k) => k === (a.kind ?? c?.kind))
      const title = kind === 'other' || !kind ? text(a.title ?? c?.title, 'a certificate') : ITEM_CERTIFICATE_LABELS[kind]
      const ids: unknown[] = Array.isArray(a.assetIds) ? a.assetIds : Array.isArray(c?.assetIds) ? c.assetIds : []
      const more = ids.length > 1 ? ` and ${ids.length - 1} more ${ids.length === 2 ? 'item' : 'items'}` : ''
      const what = `${kind === 'other' ? `“${clip(title)}”` : `the ${title.charAt(0).toLowerCase()}${title.slice(1)}`} for ${ids.length ? item(ids[0]) : 'an item'}${more}`
      const file = typeof a.type === 'string' && a.type in FILE_TYPES && typeof a.bytes === 'number' ? ` (${fileLabel({ type: a.type as FileType, bytes: a.bytes })})` : ''
      if (command === 'itemCertificate.remove') return c ? `Removed ${what}` : 'Removed a certificate'
      if (command === 'itemCertificate.save') return `Saved ${what}${typeof a.link === 'string' ? ', as a link' : ''}`
      return a.added ? `Added ${what}, with its file${file}` : `${a.replaced ? 'Put a new file on' : 'Put a file on'} ${what}${file}`
    }
    // Money (ADR 0042), in words with no amounts: every member of staff reads the history, and only some see money.
    case 'quote.save':
    case 'quote.sent':
    case 'quote.answer':
    case 'quote.invoiced':
    case 'quote.paid':
    case 'quote.delete':
    case 'quote.drop':
    case 'quote.shows':
    case 'quote.stands':
    case QUOTE_PICTURE_ACTION:
    case QUOTE_PUT_BACK_ACTION: {
      const q = look('quote', a.id)
      const version = typeof q?.version === 'number' ? `version ${q.version} of ` : ''
      const of = `${version}the quote for ${job(q?.projectId ?? a.projectId)}`
      const on = typeof a.on === 'string' ? ` on ${dayLabel(a.on)}` : ''
      if (command === 'quote.save') return `Saved ${of}`
      // Deleted and put back (ADR 0135): the history is where a deleted one is found again.
      if (command === 'quote.delete') return `Deleted ${of}${typeof q?.number === 'number' ? `, quote ${q.number}` : ''}`
      if (command === 'quote.drop') return `Discarded ${of} before it was sent`
      if (command === 'quote.shows')
        return `Chose that ${of} shows the client ${a.shows === 'totals' ? 'each group’s total only' : a.shows === 'lines' ? 'its lines without their price each' : 'its lines and their prices'}`
      // The job moved after it went, and it stands all the same (ADR 0307).
      if (command === 'quote.stands') return a.for === null ? `Took back that ${of} stands as it was sent` : `Said ${of} stands as it was sent, though the job has moved since`
      if (command === QUOTE_PICTURE_ACTION) return a.off ? `Took the picture of its LED screens off ${of}` : typeof a.turns === 'string' ? `Let the client turn ${a.turns === 'room' ? 'the room and its LED screens' : a.turns === 'screens' ? 'its LED screens, without the room,' : 'nothing'} in 3D on ${of}` : `Put a picture of its LED screens in ${typeof a.venue === 'string' ? a.venue : 'the venue'} on ${of}`
      if (command === QUOTE_PUT_BACK_ACTION) return `Put back ${of}, deleted before`
      if (command === 'quote.sent') return `Marked ${of} as sent to the client${on}`
      if (command === 'quote.answer')
        return a.answer === 'none'
          ? `Took back the client's answer to ${of}`
          : `Recorded that the client ${a.answer === 'accepted' ? 'accepted' : 'turned down'} ${of}${on}${a.answer === 'declined' && typeof a.why === 'string' && a.why in TURN_DOWN_LABELS ? `: ${TURN_DOWN_LABELS[a.why as TurnDownReason].toLowerCase()}` : ''}`
      if (command === 'quote.invoiced') return a.on === null ? `Took back the invoice for ${of}` : `Marked ${of} invoiced${on}${typeof a.ref === 'string' && a.ref.trim() ? `, as ${clip(a.ref.trim())}` : ''}`
      return a.on === null ? `Took back the payment for ${of}` : `Marked ${of} paid${on}`
    }
    case QUOTE_EMAIL_ACTION: {
      const q = look('quote', a.id)
      const version = typeof q?.version === 'number' ? `version ${q.version} of ` : ''
      const to = typeof a.to === 'number' && a.to > 1 ? `, to ${a.to} addresses` : ''
      return `Emailed ${version}the quote for ${job(q?.projectId ?? a.projectId)} to the client${a.again === true ? ' again' : ''}${to}`
    }
    case DAMAGE_EMAIL_ACTION: {
      const to = typeof a.to === 'number' && a.to > 1 ? `, to ${a.to} addresses` : ''
      return `Emailed the damage and loss statement for ${job(a.projectId)} to the client${a.again === true ? ' again' : ''}${to}`
    }
    case QUOTE_EMAIL_NEWS_ACTION: {
      const q = look('quote', a.quoteId)
      const quote = `the quote for ${job(q?.projectId ?? a.projectId)}`
      const who = typeof a.who === 'string' ? a.who : ''
      if (a.kind === 'bounced') return `The email with ${quote} bounced for ${who}${typeof a.why === 'string' ? `: ${a.why}` : ''}`
      if (a.kind === 'delayed') return `The email with ${quote} is delayed for ${who}: the mail system is still trying`
      return `${who || 'The client'} replied to the email with ${quote}`
    }
    case 'quoting.email':
      return a.on === true ? 'Turned on sending quotes to clients by email from the operations mailbox' : 'Turned off sending quotes by email'
    case 'quoting.quoteCc':
      return Array.isArray(a.people) && a.people.length ? `Set who is copied in on every quote email (${a.people.length})` : 'Stopped copying anyone in on quote emails'
    case 'quoting.damageEmail':
      return a.on === true ? 'Turned on sending damage statements to clients by email from the operations mailbox' : 'Turned off sending damage statements by email'
    case 'quoting.delivery':
      return typeof a.baseCents === 'number'
        ? `Set a van's delivery or collection at ${euro(a.baseCents)} a trip for the first ${typeof a.baseKm === 'number' ? a.baseKm : 0} km${typeof a.centsPerKm === 'number' ? `, then ${euro(a.centsPerKm)} a km` : ''}`
        : typeof a.centsPerKm === 'number'
          ? `Set a van's delivery and collection at ${euro(a.centsPerKm)} a km from the warehouse`
          : "Took off the price of a van's delivery and collection"
    case 'quoting.ownKit':
      return typeof a.costPct === 'number' ? `Set own kit's running cost at ${a.costPct}% of its price, for the margin` : "Took off own kit's running cost, so the margin leaves own kit out"
    case 'quoting.marginTarget':
      return typeof a.pct === 'number' ? `Set the margin target at ${a.pct}% of what a product cost to buy, a day` : 'Took off the margin target'
    case 'quoting.reducedDays':
      return `Set travel and warehouse days at ${typeof a.pct === 'number' ? a.pct : '?'}% of the day rate, paid and charged`
    case 'quoting.online':
      return a.on === true ? 'Turned on clients accepting quotes online' : 'Turned off clients accepting quotes online'
    case QUOTE_ONLINE_ACTION: {
      const q = look('quote', a.id)
      const version = typeof q?.version === 'number' ? `version ${q.version} of ` : ''
      return `${text(a.name, 'The client')} accepted ${version}the quote for ${job(q?.projectId ?? a.projectId)} online, for the client`
    }
    case QUOTE_CHANGES_ACTION: {
      const q = look('quote', a.id)
      const version = typeof q?.version === 'number' ? `version ${q.version} of ` : ''
      // In their words (ADR 0375), so what was asked is read here whatever they asked after it. Entries from before carry none.
      const words = typeof a.note === 'string' ? a.note.replace(/\s+/g, ' ').trim() : ''
      return `${text(a.name, 'The client')} asked for changes to ${version}the quote for ${job(q?.projectId ?? a.projectId)} on their link${words ? `: “${words.length > 300 ? `${words.slice(0, 299)}…` : words}”` : ''}`
    }
    case 'quoting.update':
      return `Set what printed quotes say: ${typeof a.nextNumber === 'number' ? `the next is number ${a.nextNumber}` : 'numbers carry on from the highest'}, with the terms and bank details`
    case RMS_DATES_ACTION: {
      const quote = `Current RMS quote ${text(a.number, String(a.id ?? ''))}`.trim()
      if (typeof a.start !== 'string' || typeof a.end !== 'string') return `Put the days of ${quote} back to the ones Current RMS gives`
      const days = `${a.start === a.end ? dayLabel(a.start) : `${dayLabel(a.start)} to ${dayLabel(a.end)}`} ${a.end.slice(0, 4)}`
      return `Corrected the days of ${quote} to ${days}, here only`
    }
    case FUEL_FROM_AA_ACTION:
      return `Took the fuel price from the AA's ${text(a.month, 'latest')} survey: ${typeof a.centsPerLitre === 'number' ? `${a.centsPerLitre}c a litre` : 'a new price'}`
    case 'quoting.travel':
      return `Set how travel and subsistence are charged: travel past ${typeof a.travelFromKm === 'number' ? a.travelFromKm : '?'} km from Dublin, ${
        typeof a.fuelCentsPerLitre === 'number' ? `fuel at ${a.fuelCentsPerLitre}c a litre` : 'no fuel price'
      }, ${typeof a.perDiemCents === 'number' ? `a per diem of ${euro(a.perDiemCents)}` : 'no per diem'}${
        a.roomCents === undefined ? '' : `, ${typeof a.roomCents === 'number' ? `a room at ${euro(a.roomCents)} a night` : 'no room price'}${typeof a.stayFromKm === 'number' ? ` past ${a.stayFromKm} km` : ''}`
      }`
    case 'price.product':
      return a.dayCents === null
        ? `Took ${model(a.modelId)} off the price list`
        : `Set the price of ${model(a.modelId)}${typeof a.rate === 'string' && a.rate in RATE_LABELS ? `, charged ${RATE_LABELS[a.rate as RateRule]}` : ''}`
    case 'rms.fillMembers':
      return a.add === true ? 'Filled in clients and venues from Current RMS, and added the ones on its quotes' : 'Filled in clients and venues from Current RMS'
    case 'price.fromRms':
      return a.overwrite === true
        ? 'Filled in hire prices and replacement values from Current RMS, over prices set here too'
        : 'Filled in hire prices and replacement values from Current RMS'
    case 'price.rulesFromRms':
      return a.all === true ? "Set every product's rate rule from Current RMS's quotes" : "Set the rate rule of products with none from Current RMS's quotes"
    case 'package.save':
      return `Saved the package ${text(a.name, 'a package')}`
    case 'package.remove': {
      const p = look('package', a.id)
      return `Took the package ${text(p?.name, 'a package')} off the price list`
    }
    case 'price.role':
      return a.dayCents === null ? `Took ${text(a.role, 'a role')} off the price list, to quote it at its booked rate` : `Set the day price for ${text(a.role, 'a role')}`
    case 'role.defaults': {
      const parts: string[] = []
      if (a.payCents !== undefined) parts.push(a.payCents === null ? 'no day rate' : !rates ? 'the day rate' : `day rate to ${euro(a.payCents as number)}`)
      if (a.gradeNeeded !== undefined) parts.push(isGrade(a.gradeNeeded) && a.gradeNeeded >= 2 ? `grade needed to ${gradeNeededWords(a.gradeNeeded)}` : 'any grade')
      if (a.department !== undefined) parts.push(typeof a.department === 'string' && a.department ? `department to ${clip(a.department)}` : 'the department its name suggests')
      if (a.needsCertificates !== undefined) parts.push(needsIn(a.needsCertificates).length ? `certificates needed to ${needsLabel(needsIn(a.needsCertificates))}` : 'no certificates needed')
      if (Array.isArray(a.grades))
        for (const g of a.grades as { grade?: unknown; dayCents?: unknown; payCents?: unknown }[]) {
          if (!isGrade(g?.grade) || g.grade < 2) continue
          const name = GRADE_LABELS[g.grade]
          if (g.dayCents !== undefined) parts.push(g.dayCents === null ? `no price of its own for ${name}` : !rates ? `the price for ${name}` : `price for ${name} to ${euro(g.dayCents as number)}`)
          if (g.payCents !== undefined) parts.push(g.payCents === null ? `no day rate of its own for ${name}` : !rates ? `the day rate for ${name}` : `day rate for ${name} to ${euro(g.payCents as number)}`)
        }
      return `Changed what a call for ${typeof a.role === 'string' && a.role.trim() ? clip(a.role.trim().replace(/\s+/g, ' ')) : 'a role'} starts with: ${inWords(parts)}`
    }
    case 'price.client':
      return a.pct === null ? `Took ${client(a.clientId)}'s discount off` : `Set ${client(a.clientId)}'s discount`
    case 'cost.paid': {
      const o = offer(a.id)
      return a.on === null ? `Took back the payment of ${o.who}'s timesheet for ${o.what}` : `Marked ${o.who}'s timesheet for ${o.what} paid on ${typeof a.on === 'string' ? dayLabel(a.on) : 'a day'}`
    }
    // What a damage statement asks the client for (ADR 0252).
    case 'damage.charge': {
      const how = a.ask === 'value' ? 'what it costs to replace' : a.ask === 'amount' ? 'an amount' : a.ask === 'none' ? 'nothing' : 'what is asked by default'
      return `Set the damage statement to ask ${how} for ${faultOn(a.id)}`
    }
    case 'damage.vat':
      return a.on ? `Added VAT to the damage statement for ${job(a.projectId)}` : `Took VAT off the damage statement for ${job(a.projectId)}`
    case 'damage.sentOtherwise':
      return a.on ? `Marked the damage statement for ${job(a.projectId)} sent another way` : `Marked the damage statement for ${job(a.projectId)} not sent after all`
    // A job with no invoice in the app (ADR 0306).
    case 'billing.said':
      return a.how === null ? `Took back what was said of the billing for ${job(a.projectId)}` : a.how === 'nothing' ? `Said there was nothing to charge for ${job(a.projectId)}` : `Marked ${job(a.projectId)} billed elsewhere`
    // Vans and drivers (ADR 0047).
    case 'vehicle.save': {
      const kind = typeof a.kind === 'string' && a.kind in VEHICLE_KIND_LABELS ? VEHICLE_KIND_LABELS[a.kind as VehicleKind].toLowerCase() : 'vehicle'
      const reg = typeof a.registration === 'string' && a.registration.trim() ? ` (${a.registration.trim().toUpperCase()})` : ''
      return `Saved the ${kind} ${text(a.name, 'a vehicle')}${reg}, with its checks`
    }
    case 'vehicle.offRoad': {
      const out = a.out as Data | null | undefined
      if (!out) return `Put ${vehicle(a.id)} back on the road`
      const note = typeof out.note === 'string' && out.note.trim() ? `: ${clip(out.note.trim())}` : ''
      return `Took ${vehicle(a.id)} off the road${typeof out.since === 'string' ? ` from ${dayLabel(out.since)}` : ''}${typeof out.until === 'string' ? ` until ${dayLabel(out.until)}` : ''}${note}`
    }
    case 'vehicle.archive':
      return a.archived ? `Retired ${vehicle(a.id)}` : `Brought back ${vehicle(a.id)}`
    // A vehicle's papers and its page (ADR 0353): "Aoife sent a CVRT for Big Van from its page". Nobody is signed in there, so the
    // words name whoever they said they were.
    case 'vehicleDocument.save':
    case 'vehicleDocument.remove':
    case VEHICLE_DOCUMENT_FILE_ACTION: {
      const d = look('vehicleDocument', a.id)
      const of = vehicle(a.vehicleId ?? d?.vehicleId)
      const what = `“${clip(text(a.title ?? d?.title, 'a document'))}”`
      if (command === 'vehicleDocument.remove') return d ? `Removed ${what} from ${of}` : "Removed a vehicle's document"
      const where = a.shown ? ', shown in the vehicle' : ''
      if (command === 'vehicleDocument.save') return `Saved ${what} for ${of}${where}`
      const file = typeof a.type === 'string' && a.type in FILE_TYPES && typeof a.bytes === 'number' ? ` (${fileLabel({ type: a.type as FileType, bytes: a.bytes })})` : ''
      return `${a.added ? 'Added' : a.replaced ? 'Put a new file on' : 'Put a file on'} ${what} for ${of}${file}${where}`
    }
    case VEHICLE_DOCUMENT_SENT_ACTION: {
      const kind = VEHICLE_DOCUMENT_KINDS.find((k) => k === a.kind)
      return `${text(a.sender, 'Someone')} sent a document for ${vehicle(a.vehicleId)} from its page${kind && kind !== 'other' ? `: ${vehicleDocumentLabel(kind, 'van')}` : ''}`
    }
    case 'vehicleFault.report':
    case VEHICLE_FAULT_SENT_ACTION:
      return `${command === 'vehicleFault.report' ? 'Logged' : `${text(a.reporter, 'Someone')} logged`} a fault on ${vehicle(a.vehicleId)}${command === 'vehicleFault.report' ? '' : ' from its page'}: “${clip(text(a.note, 'no words'))}”${a.safe ? '' : ', not safe to drive'}`
    case 'vehicleFault.close': {
      const f = look('vehicleFault', a.id)
      const what = `a fault on ${vehicle(f?.vehicleId)}${f ? `: “${clip(text(f.note, 'no words'))}”` : ''}`
      return a.closed ? `Marked as fixed ${what}` : `Opened again ${what}`
    }
    case VEHICLE_PAGE_ACTION:
      return `Made a new QR code for ${vehicle(a.vehicleId)}, so the one before it stops working`
    case 'vehicleBooking.add': {
      const driver = a.driverId ? `, ${person(a.driverId)} driving` : ', no driver yet'
      return `Booked ${vehicle(a.vehicleId)} for ${job(a.projectId)} (${a.phaseId ? phaseName(a.phaseId) : 'whole job'}), ${dates(a.start, a.end)}${driver}${a.override ? ', though it clashed' : ''}`
    }
    case 'vehicleBooking.update': {
      const b = look('vehicleBooking', a.id)
      const parts: string[] = []
      if (a.vehicleId !== undefined) parts.push(`vehicle to ${vehicle(a.vehicleId)}`)
      if (a.phaseId !== undefined) parts.push(a.phaseId ? `for ${phaseName(a.phaseId)}` : 'for the whole job')
      if (a.start !== undefined || a.end !== undefined) parts.push(`days to ${dates(a.start ?? b?.start, a.end ?? b?.end)}`)
      if (a.driverId !== undefined) parts.push(a.driverId ? `${person(a.driverId)} driving` : 'no driver')
      if (a.notes !== undefined) parts.push('the note')
      return `Changed ${vehicle(a.vehicleId ?? b?.vehicleId)} on ${job(b?.projectId)}: ${inWords(parts)}${a.override ? ', though it clashed' : ''}`
    }
    case 'vehicleBooking.remove': {
      const b = look('vehicleBooking', a.id)
      return b ? `Took ${vehicle(b.vehicleId)} off ${job(b.projectId)}` : 'Took a vehicle off a job'
    }
    // The Board's order (ADR 0143): "Moved Harbour Lights to the top of Planning on the Board".
    case 'jobRank.set': {
      const ids = Array.isArray(a.ids) ? (a.ids as string[]) : []
      const column = typeof a.stage === 'string' && a.stage in STAGE_LABELS ? STAGE_LABELS[a.stage as JobStage] : 'a column'
      if (a.clear) return `Put ${column} on the Board back in date order`
      return `Put ${ids.length === 1 ? job(ids[0]) : plural(ids.length, 'job')} in order in ${column} on the Board`
    }
    // A job's steps (ADR 0073): "Gave Picked on Harbour Lights to Aoife Brennan", "Ticked Back in on Harbour Lights".
    case 'jobStep.set': {
      const step = typeof a.step === 'string' && a.step in STEP_LABELS ? `“${STEP_LABELS[a.step as JobStep]}”` : 'a step'
      const parts: string[] = []
      if (a.ownerId !== undefined) parts.push(a.ownerId ? `gave ${step} on ${job(a.projectId)} to ${person(a.ownerId)}` : `took whoever had ${step} on ${job(a.projectId)} off it`)
      if (a.dueOn !== undefined) parts.push(a.dueOn ? `set ${parts.length ? 'it' : `${step} on ${job(a.projectId)}`} due by ${dayLabel(a.dueOn as string)}` : `took the due date off ${parts.length ? 'it' : `${step} on ${job(a.projectId)}`}`)
      if (a.done !== undefined) parts.push(`${a.done ? 'ticked' : 'took the tick off'} ${parts.length ? 'it' : `${step} on ${job(a.projectId)}`}`)
      const said = parts.join(' and ') || `changed ${step} on ${job(a.projectId)}`
      return said[0]!.toUpperCase() + said.slice(1)
    }
    // The purchase list (ADR 0077): "Asked for NL4T connectors to be bought", "Said Mics is Ordered".
    case 'purchase.ask':
      return `Asked for ${text(a.title, 'something')} to be bought`
    case 'purchase.update': {
      const r = look('purchaseRequest', a.id)
      const parts = [a.title !== undefined && 'what it is', a.details !== undefined && 'how many and details', a.link !== undefined && 'the link', a.department !== undefined && 'the department'].filter(
        (p): p is string => !!p
      )
      return `Changed ${parts.length ? inWords(parts) : 'a request'} on the purchase list for ${text(r?.title ?? a.title, 'a request')}`
    }
    case 'purchase.status': {
      const status = typeof a.status === 'string' && a.status in PURCHASE_STATUS_LABELS ? PURCHASE_STATUS_LABELS[a.status as PurchaseStatus] : 'changed'
      return `Marked ${purchase(a.id)} on the purchase list ${status.toLowerCase()}${a.notes ? ', with a note' : ''}`
    }
    case 'purchase.remove':
      return `Took ${purchase(a.id)} off the purchase list`
    case 'purchase.vote':
      return `${a.vote === false ? 'Took back a vote for' : 'Voted for'} ${purchase(a.requestId)} on the purchase list`
    case 'purchase.bringIn': {
      const n = Array.isArray(a.requests) ? a.requests.length : 0
      return `Brought in a purchase list of ${n.toLocaleString('en-IE')} request${n === 1 ? '' : 's'}`
    }
    case EXPORT_COMMAND:
      return `Downloaded everything${a.format === 'json' ? ' as JSON' : ''}${typeof a.rows === 'number' ? ` (${a.rows.toLocaleString('en-IE')} rows)` : ''}`
    default:
      return command
  }
}

/** "Thu 3 Nov 2027": a document's day wants its year. */
const fullDay = (d: string) => `${dayLabel(d)} ${d.slice(0, 4)}`

/**
 * A document's change in words (ADR 0029): whose, and its title as it
 * reads mid-sentence ("Dara Quinn's public liability insurance"), from the
 * command or the record as it is now; a certificate's card says what it
 * set the certificate to.
 */
function documentWords(command: string, a: Data, look: Look, person: (id: unknown) => string, docs: DocumentsRead = true): string {
  const d = look('document', a.id)
  const personId = a.personId ?? d?.personId
  // Someone else's, for a reader not sent it: whose, and nothing of what it is, when it runs out or its file.
  if (docs !== true && personId !== docs) {
    const one = `one of ${person(personId)}'s documents`
    switch (command) {
      case 'document.save':
        return `Saved ${one}`
      case 'document.check':
        return `Checked ${one}`
      case 'document.remove':
        return `Removed ${one}`
      case DOCUMENT_ACTIONS.file:
        return a.added ? `Added ${one}, with its file` : `Put a file on ${one}`
      default:
        return `${person(personId)} sent a document`
    }
  }
  const kind = DOCUMENT_KINDS.find((k) => k === (a.kind ?? d?.kind))
  const title = titleInSentence(text(a.title ?? d?.title, (kind && DOCUMENT_TITLES[kind]) || 'document'))
  const whose = `${person(a.personId ?? d?.personId)}'s ${title}`
  const cert = kind && certificateOf(kind)
  const on = (v: unknown) => (typeof v === 'string' ? fullDay(v) : undefined)
  const file = typeof a.type === 'string' && a.type in FILE_TYPES && typeof a.bytes === 'number' ? ` (${fileLabel({ type: a.type as FileType, bytes: a.bytes })})` : ''
  switch (command) {
    case 'document.save':
      if (cert && a.expires !== undefined) return `Saved ${whose}, with their ${certificateName(cert)} ${on(a.expires) ? `running out on ${on(a.expires)}` : 'held, with no expiry'}`
      return `Saved ${whose}${on(a.expires) ? `, running out ${on(a.expires)}` : ''}`
    case 'document.check': {
      const instead = d?.renews ? ', in place of the one before' : ''
      if (cert && a.expires !== undefined) return `Checked ${whose}${instead}, and set their ${certificateName(cert)} to ${on(a.expires) ? `run out on ${on(a.expires)}` : 'no expiry'}`
      return `Checked ${whose}${instead}${on(a.expires) ? `, running out ${on(a.expires)}` : ''}`
    }
    case 'document.remove':
      return d ? `Removed ${whose}` : 'Removed a document'
    case DOCUMENT_ACTIONS.file:
      if (a.added) return `Added ${whose}, with its file${file}`
      return `${a.replaced ? 'Put a new file on' : 'Put a file on'} ${whose}${file}`
    default:
      return `${person(a.personId ?? d?.personId)} sent ${a.renews ? 'a renewed' : 'a new'} ${title}${on(a.expires) ? `, running out ${on(a.expires)}` : ''}${file}`
  }
}
