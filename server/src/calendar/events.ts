import { createHash } from 'node:crypto'
import {
  ASKED_STATUSES,
  calendarDayId,
  calendarTitles,
  callTimeOn,
  dayLabel,
  DEPARTMENT_LABELS,
  DEPARTMENTS,
  eachDay,
  euroText,
  firstName,
  HOLD_WORDS,
  holdTitle,
  JOB_STAGES,
  STAGE_LABELS,
  tells,
  toldOf,
  toldTitle,
  type CalendarLink,
  type Department,
  type JobStage,
  type QuoteLine,
  type ToldStanding,
} from '@sh/shared'
import type { Queryable } from '../db.ts'
import type { EventBody } from './google.ts'
import { yesNotTaken } from './sync-problems.ts'

/**
 * What the calendar should hold (ADR 0008): one all-day event for every day
 * of every phase of a confirmed job, from today on, in the shape crew know
 * from today's calendar, worked out afresh from the jobs each time. And who
 * would be invited to each (ADR 0009): everyone offered the day or booked on
 * it, who has an email address in the app.
 */

/** Someone to invite to a day's event, because of an offer. */
export interface WantedGuest {
  personId: string
  offerId: string
  email: string
}

export interface Wanted {
  /** `calendarDayId(phaseId, day)`; a personal copy adds `/<person id>`. */
  key: string
  /**
   * Set on a person's own copy of the day (1.163.0, Colly's choice): the event goes on the connected account's own
   * calendar with that person as its only guest, greeting them and naming their role. The shared day on the jobs
   * calendar then has no guests.
   */
  personId?: string
  phaseId: string
  projectId: string
  day: string
  title: string
  body: EventBody
  /** Changes whenever anything in the event would, but its guests. */
  hash: string
  /** People offered the day or booked on it, with an address to invite, by person id. */
  guests: WantedGuest[]
  /** People offered the day or booked on it with no email address in the app, so never invited, by name. */
  noEmail: string[]
  /**
   * On a person's own copy that tells them what happens next (ADR 0153): where they stand and their call time, as
   * `toldOf` has it, to know a change to either as news. Unset when their invites don't tell them.
   */
  told?: string
  /**
   * On a person's own copy that holds their Yes from before their call moved, now asked again (ADR 0260): the copy comes off
   * quietly and a new one goes, as after a No (ADR 0157), so Google asks them afresh.
   */
  afresh?: true
}

export interface CrewLine {
  role: string
  callTime: string | null
  confirmed: string[]
  /** Said yes, not yet confirmed by the office. */
  toConfirm: string[]
  /** Places nobody holds yet. */
  missing: number
}

export interface DayFacts {
  job: string
  /** Where the job is on its way (ADR 0104), worked out as the job page does from its status, dates and scans. */
  stage: JobStage
  /** Crew are asked before the client has said yes (ADR 0008, 1.162.0): they're asked to hold the day, and it isn't booked (ADR 0150). */
  hold: boolean
  client: string | null
  phase: string
  /** Where this day falls in the phase, from 1. */
  dayNumber: number
  phaseStart: string
  phaseEnd: string
  venue: { name: string; address: string; notes: string } | null
  jobNotes: string
  phaseNotes: string
  crew: CrewLine[]
  /** The day's pick list: the phase's kit and the whole job's, a line per product. */
  kit: KitItem[]
  /** Per diems and fuel, as the job's quote has them; null with no quote, when nothing is known. */
  allowances: Allowances | null
  /** The job in the app, when the app knows its own address. */
  appLink: string | null
}

export interface KitItem {
  department: Department
  category: string
  product: string
  qty: number
  /** How many of them are hired in from another company. */
  subhireQty: number
}

/** What the job's quote covers for the crew (ADR 0086), so they know before they say yes. */
export interface Allowances {
  /** The per diem a day when the quote charges subsistence, else null. */
  perDiemCents: number | null
  /** Subsistence is switched off on the quote (ADR 0223), so there's no per diem. */
  mealsProvided: boolean
  /** Fuel for a car there and back when the quote charges travel, else null. */
  fuelCents: number | null
  /** How far each way, when the travel line says. */
  km: number | null
  /** Whether the quote charges the crew's rooms (ADR 0156). Left out, it doesn't. */
  rooms?: boolean
  /** The job puts the crew up (ADR 0156), so there are no rooms to charge. */
  accommodationProvided?: boolean
}

/** What a person's own copy of a day says to them first: asking, thanking, or telling them where they stand. */
export interface Greeting {
  /** The name they go by, as their page and the office's messages greet them (audit of 12 November 2026, finding 15). */
  first: string
  role: string
  callTime: string | null
  status: string
  day: string
  /** The client hasn't said yes to the job yet (ADR 0150): they're asked to hold the day, and nothing says "booked". */
  hold?: boolean
  /**
   * What they pressed on this day's invite, where their offer doesn't follow it (ADR 0152): a No to a day they're still
   * asked for, or a Yes the app couldn't take, with the reason their page would have given.
   */
  said?: { no: true } | { notTaken: string }
  /** They asked for a different rate and the office said no: the offer stands at the rate offered (ADR 0152). */
  rateRefused?: boolean
  /**
   * A Yes they pressed here while their rate was with the office, which then said no to it: it doesn't count, and still
   * reads Yes in Google, so pressing it again would do nothing. Their page takes the yes.
   */
  yesBefore?: boolean
}

export function greeting(g: Greeting): string {
  const what = `${g.role} on ${dayLabel(g.day)}${g.callTime ? `, call ${g.callTime}` : ''}`
  // Each invite follows its own day's answer (audit of 12 November 2026, findings 3 and 16): a Yes the app couldn't take says
  // so, rather than leave them believing the day is theirs, and a No stands until they change it.
  // The reason is their page's own, which names the day ("Sat 2 Mar has just been filled. Still open: Sun 3 Mar.").
  if (g.said && 'notTaken' in g.said) return `Thanks ${g.first}, but we couldn't take your yes. ${g.said.notTaken}`
  if (g.said) return `Thanks ${g.first}, you said no to ${dayLabel(g.day)}. If that changes, press Yes on this invite.`
  // A rate asked for waits on the office, and a Yes or No pressed on the invite settles nothing (finding 7), so it asks for neither.
  if (g.status === 'countered') return `Thanks ${g.first}, your rate request for ${what} is with the office. Nothing is agreed yet: we'll come back to you.`
  if (g.hold) {
    if (g.status === 'confirmed') return `Hi ${g.first}, we have you down as ${what}. Please hold the day: it's booked once the client says yes.`
    if (g.status === 'accepted') return `Thanks ${g.first}, you said yes to ${what}. Please hold the day: it isn't booked yet, and we'll confirm it with you.`
    if (g.status === 'offered' && g.yesBefore)
      return `Hi ${g.first}, we can't agree the rate you asked for, but if you can hold ${dayLabel(g.day)} for us at the rate offered, to work as ${g.role}${g.callTime ? `, call ${g.callTime}` : ''}, say yes on your page.`
    return `Hi ${g.first}, ${g.status === 'offered' && g.rateRefused ? "we can't agree the rate you asked for, but " : ''}can you hold ${dayLabel(g.day)} for us, to work as ${g.role}${g.callTime ? `, call ${g.callTime}` : ''}? Press Yes or No on this invite to let us know.`
  }
  if (g.status === 'confirmed') return `Hi ${g.first}, you're booked as ${what}. Here's the info for the day.`
  if (g.status === 'accepted') return `Thanks ${g.first}, you said yes to ${what}. We'll confirm it with you soon. Here's the info for the day.`
  // The rate is named in the rows under the greeting (personalCopy), not in the greeting.
  if (g.status === 'offered' && g.yesBefore)
    return `Hi ${g.first}, we can't agree the rate you asked for, but the offer stands: if you can work as ${what} at the rate offered, say yes on your page.`
  if (g.status === 'offered' && g.rateRefused) return `Hi ${g.first}, we can't agree the rate you asked for, but the offer stands: are you available to work as ${what}? Press Yes or No on this invite to let us know.`
  return `Hi ${g.first}, are you available to work as ${what}? Press Yes or No on this invite to let us know.`
}

const DESCRIPTION_MAX = 8000

/**
 * A person's own copy of a day, laid out for them (Colly, 14 December 2026): their greeting, then the facts they need to
 * decide in labelled rows (role, day, call, venue, rate, per diems, travel, accommodation, the day to answer by), then the one
 * link to their page, then the rest. It used to run as paragraphs with the facts between them, and said the job's stage,
 * which is the office's word. A row with nothing to say is left out, but a per diem or travel the job's quote hasn't settled
 * yet says so, rather than read as forgotten. The address is Google's own Location, under the description, so the venue
 * here is its name.
 */
export function personalCopy(
  f: DayFacts,
  g: {
    hello: string
    day: string
    role: string
    callTime: string | null
    status: string
    replyBy: string | null
    staff: boolean
    rateCents: number | null
    link: string | null
  },
  max = DESCRIPTION_MAX,
): string {
  const asked = g.status === 'offered' || g.status === 'countered'
  const days = eachDay(f.phaseStart, f.phaseEnd).length
  const day = `${dayLabel(g.day)} (${f.phase}${days > 1 ? `, day ${f.dayNumber} of ${days}` : ''})`
  const rate = g.staff
    ? ''
    : g.status === 'countered'
      ? 'Rate: your request is with the office'
      : g.rateCents !== null
        ? `Rate: ${euro(g.rateCents)} a day`
        : 'Rate: to agree, see your page'
  const a = f.allowances
  const rows = [
    `Role: ${g.role}`,
    `Day: ${day}`,
    `Call: ${g.callTime ?? 'to be confirmed'}`,
    !asked && f.client ? `Client: ${f.client}` : '',
    f.venue ? `Venue: ${f.venue.name}` : '',
    rate,
    `Per diems: ${!a ? 'to be confirmed' : a.perDiemCents !== null ? `${euro(a.perDiemCents)} a day` : 'not approved'}`,
    `Travel: ${!a ? 'to be confirmed' : a.fuelCents !== null ? `fuel covered, about ${euro(a.fuelCents)} a car there and back${a.km !== null ? ` (${a.km} km each way)` : ''}` : 'not covered'}`,
    a?.rooms ? 'Accommodation: covered' : a?.accommodationProvided ? 'Accommodation: provided by the job' : '',
    g.status === 'offered' && g.replyBy ? `Answer by: ${dayLabel(g.replyBy)}` : '',
  ].filter(Boolean)
  const link = !g.link
    ? ''
    : g.status === 'offered'
      ? `Answer or see the details on your page:\n${g.link}`
      : g.status === 'countered'
        ? `To change your answer or see the details, use your page:\n${g.link}`
        : `The call sheet and the details are on your page:\n${g.link}`
  const head = [g.hello, rows.join('\n'), link, f.hold ? HOLD_WORDS.onCalendar : ''].filter(Boolean).join('\n\n')
  const rest: string[] = []
  if (asked) rest.push(SHEET_LATER)
  else {
    if (f.venue?.notes.trim()) rest.push(`At the venue\n${f.venue.notes.trim()}`)
    if (f.crew.length) rest.push(['Crew', ...f.crew.map(crewLine)].join('\n'))
    if (f.jobNotes.trim()) rest.push(`Job notes\n${f.jobNotes.trim()}`)
    if (f.phaseNotes.trim()) rest.push(`${f.phase} notes\n${f.phaseNotes.trim()}`)
    const kit = pickList(f.kit)
    if (kit) rest.push(kit)
  }
  const tail = rest.join('\n\n')
  const room = max - head.length - 2
  return tail ? `${head}\n\n${tail.length > room ? `${tail.slice(0, Math.max(0, room - 1))}…` : tail}` : head
}

/** The venue and its address on one line, for Google's location (which links it to Maps). */
export function location(v: DayFacts['venue']): string {
  if (!v) return ''
  const address = v.address
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(', ')
  const text = !address ? v.name : address.toLowerCase().startsWith(v.name.toLowerCase()) ? address : `${v.name}, ${address}`
  return text.slice(0, 1000)
}

/**
 * A role and who has it: the people the office has confirmed by name, and every other place as TBC (Colly, 11 November
 * 2026), so nobody reads a yes not yet confirmed, or an ask, as a booking.
 */
function crewLine(c: CrewLine): string {
  const tbc = c.toConfirm.length + c.missing
  const who = [...c.confirmed, ...(tbc ? [tbc === 1 ? 'TBC' : `${tbc} TBC`] : [])]
  return `${c.role}${c.callTime ? `, call ${c.callTime}` : ''}: ${who.join(', ')}`
}

/**
 * What someone only asked reads in place of the rest of the day's sheet (ADR 0151): the client, the crew, the notes for
 * the crew and the pick list are for people on the job, and an email can't be unsent.
 */
export const SHEET_LATER = "Once you've said yes, this invite fills in with the day's sheet: the client, the crew, the notes and the pick list."

/**
 * The event's description: the day's job sheet, names only (never rates or phone numbers). `max` is the room it has: a
 * person's own copy opens with lines of its own, and the whole stays inside what Google takes. `short` is the copy for
 * someone only asked so far (ADR 0151, audit of 12 November 2026, finding 2): the stage, the day, where, and what the
 * quote covers for crew, which they need to decide; the rest once they've said yes. A job's office notes are on neither.
 */
export function description(f: DayFacts, max = DESCRIPTION_MAX, short = false): string {
  const days = eachDay(f.phaseStart, f.phaseEnd).length
  const when = days > 1 ? `${f.phase}, day ${f.dayNumber} of ${days}: ${dayLabel(f.phaseStart)} to ${dayLabel(f.phaseEnd)}` : `${f.phase}, ${dayLabel(f.phaseStart)}`
  const blocks: string[] = [stageLine(f), [!short && f.client ? `Client: ${f.client}` : '', when].filter(Boolean).join('\n')]
  if (f.venue) {
    blocks.push(
      [
        `Venue: ${f.venue.name}`,
        f.venue.address.trim().replace(/\s*\r?\n\s*/g, ', '),
        !short && f.venue.notes.trim() ? `At the venue: ${f.venue.notes.trim()}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    )
  }
  if (!short && f.crew.length) blocks.push(['Crew', ...f.crew.map(crewLine)].join('\n'))
  if (!short && f.jobNotes.trim()) blocks.push(`Job notes\n${f.jobNotes.trim()}`)
  if (!short && f.phaseNotes.trim()) blocks.push(`${f.phase} notes\n${f.phaseNotes.trim()}`)
  if (f.allowances) blocks.push(allowancesText(f.allowances))
  const kit = short ? '' : pickList(f.kit)
  if (kit) blocks.push(kit)
  if (short) blocks.push(SHEET_LATER)
  const text = blocks.join('\n\n')
  // The link to the job always fits: a long pick list is cut short before it is.
  const link = f.appLink ? `\n\nThe job in the Session Hire app: ${f.appLink}` : ''
  const room = max - link.length
  return `${text.length > room ? `${text.slice(0, room - 1)}…` : text}${link}`
}

/** The job's stage, and what HOLD in the title asks of the crew (ADR 0150), as the first thing on the event. */
export function stageLine(f: Pick<DayFacts, 'stage' | 'hold'>): string {
  const stage = `Job stage: ${STAGE_LABELS[f.stage]} (${JOB_STAGES.indexOf(f.stage) + 1} of ${JOB_STAGES.length})`
  return f.hold ? `${HOLD_WORDS.onCalendar}\n${stage}` : stage
}

/**
 * The stage from the job's records, as the job page works it out (shared/src/sync/steps-view.ts): not confirmed is
 * still Quoting; on its days it's On the job once kit has gone out (or Going out while there's kit and none has);
 * before them, Going out once any kit has gone, else Planning; after them, Back.
 */
export function stageOf(j: { status: string; start: string; end: string; hasKit: boolean; kitOut: boolean }, today: string): JobStage {
  if (j.status !== 'confirmed') return 'selling'
  if (j.end < today) return 'back'
  if (j.start <= today) return j.hasKit && !j.kitOut ? 'going' : 'on'
  return j.kitOut ? 'going' : 'planning'
}

const euro = (cents: number) => `€${euroText(cents)}`

/** Per diems and fuel in words for crew: what the quote covers, never what the client is charged for anything else. */
export function allowancesText(a: Allowances): string {
  // Switched off on the quote says no more than not approved (ADR 0223): the office may switch it off for any reason.
  const pd = a.perDiemCents !== null ? `Per diems: approved, ${euro(a.perDiemCents)} a day each` : 'Per diems: not approved'
  const fuel = a.fuelCents !== null ? `Fuel: covered, about ${euro(a.fuelCents)} a car there and back${a.km !== null ? ` (${a.km} km each way)` : ''}` : 'Fuel: not covered'
  // Said only on a job the crew stay over for (ADR 0156), so a job nearer home reads as it always has.
  const stay = a.rooms ? 'Accommodation: covered' : a.accommodationProvided ? 'Accommodation: provided by the job' : null
  if (stay) return ['Per diems, fuel and accommodation', pd, fuel, stay].join('\n')
  return ['Per diems and fuel', pd, fuel].join('\n')
}

/** What the quote covers for crew, from its travel, subsistence and accommodation lines (ADR 0086, ADR 0156). */
export function allowancesOf(lines: readonly QuoteLine[], mealsProvided: boolean, accommodationProvided = false): Allowances {
  const sub = lines.find((l) => l.extra === 'subsistence')
  const travel = lines.find((l) => l.extra === 'travel')
  const km = travel ? /(\d+) km each way/.exec(travel.what)?.[1] : undefined
  return {
    perDiemCents: sub ? sub.unitCents : null,
    mealsProvided,
    fuelCents: travel ? travel.unitCents : null,
    km: km ? Number(km) : null,
    ...(lines.some((l) => l.extra === 'accommodation') ? { rooms: true } : {}),
    ...(accommodationProvided ? { accommodationProvided: true } : {}),
  }
}

/** The day's kit as a list under a heading for each department, in the departments' usual order. Quantities only, never prices. */
export function pickList(kit: readonly KitItem[]): string {
  if (!kit.length) return ''
  const groups = DEPARTMENTS.map((d) => ({
    d,
    items: kit.filter((k) => k.department === d).sort((a, b) => a.category.localeCompare(b.category) || a.product.localeCompare(b.product)),
  })).filter((g) => g.items.length)
  const item = (k: KitItem) => `• ${k.qty} × ${k.product}${k.subhireQty ? ` (${k.subhireQty === k.qty ? 'all' : k.subhireQty} hired in)` : ''}`
  return ['Pick list', ...groups.map((g) => [DEPARTMENT_LABELS[g.d], ...g.items.map(item)].join('\n'))].join('\n\n')
}

const BASE32HEX = '0123456789abcdefghijklmnopqrstuv'

/**
 * The event's id, worked out rather than made up, so writing the same day
 * twice (after a crash, or from two servers during a deploy) finds the
 * first event instead of making a second. Google allows only the base32hex
 * letters a to v and digits. `generation` moves on when an event has gone
 * for good and a new one has to be made.
 */
export function eventId(appKey: string, calendarId: string, phaseId: string, day: string, generation: number): string {
  const digest = createHash('sha256').update([appKey, calendarId, phaseId, day, generation].join('|')).digest()
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of digest) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += BASE32HEX[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
    value &= 0xff
  }
  return out.slice(0, 40)
}

interface PhaseRow {
  phase_id: string
  phase: string
  start_day: string
  end_day: string
  phase_notes: string
  project_id: string
  job: string
  status: string
  job_start: string
  job_end: string
  has_kit: boolean
  kit_out: boolean
  job_notes: string
  client: string | null
  venue_name: string | null
  venue_address: string | null
  venue_notes: string | null
  /** The job came from a Google calendar (ADR 0011): its days are the organiser's event, so the app writes none of its own. */
  brought: boolean
}

interface KitRow {
  project_id: string
  phase_id: string | null
  model_id: string
  product: string
  department: Department
  category: string
  qty: number
  subhire_qty: number
}

interface QuoteRow {
  project_id: string
  lines: QuoteLine[]
  meals_provided: boolean
  accommodation_provided: boolean
}

/** When a call starts on a day (ADR 0344): each day's event says its own. */
const timeOn = (c: Pick<CallRow, 'call_time' | 'call_times'>, day: string) => callTimeOn({ callTime: c.call_time, callTimes: c.call_times }, day)

interface CallRow {
  id: string
  project_id: string
  phase_id: string | null
  role: string
  call_time: string | null
  /** The days that start at another time (ADR 0344). */
  call_times: Record<string, string> | null
  needed: number
  start_day: string
  end_day: string
  /** The day to answer by, when the office set one. */
  reply_by: string | null
  offers: {
    id: string
    status: string
    days: string[]
    /** Days still asked of someone who said yes to others (ADR 0152). */
    asked: string[]
    /** Offered again after the office said no to the rate they asked for (ADR 0152). */
    refused: boolean
    /** Asked again, as their call moved to days they never said yes to (ADR 0260). */
    again: boolean
    personId: string
    name: string
    first: string
    knownAs: string | null
    kind: string
    /** The day rate the offer is made at, as their page shows it; null while it's to agree. */
    rate: number | null
    email: string | null
    token: string
    /** False on a job brought in from Google Calendar for an offer with no invite of its own (ADR 0157). */
    own: boolean
  }[]
}

/** What a person last pressed on their own copy of a day, where it matters to what the copy says (ADR 0152). */
interface SaidRow {
  day_id: string
  day: string
  offer_id: string
  response: string
  problem: string | null
}

/**
 * An offer whose wait is over (ADR 0162): one made by Offer sends nothing for OFFER_WAIT_SECONDS, so the office can take a
 * wrong pick back with Undo before any invite goes, and it brings no job onto the calendar until then. Offers made before,
 * or not by Offer, never waited.
 */
const GONE = '(o.goes_at IS NULL OR o.goes_at <= now())'

/** Which offer a person is invited by when two cover the same day: the one that holds it, then the one furthest on. */
const RANK: Record<string, number> = { confirmed: 0, accepted: 1, countered: 2, offered: 3 }

/** Everything that should be on the calendar from `today` on, by `calendarDayId`. */
export async function wantedEvents(
  q: Queryable,
  {
    today,
    appKey,
    appUrl,
    personal = false,
    tell,
    on,
  }: {
    today: string
    appKey: string
    appUrl: string | null
    /** Each guest gets their own copy of the day, and the shared day has none (invites on). */
    personal?: boolean
    /** Whose own copies tell them what happens next (ADR 0153): the connection's switch and the addresses it tries. */
    tell?: Pick<CalendarLink, 'tell' | 'tellTo'>
    /**
     * Filled with every day that's on, by `calendarDayId`, whether or not the app writes it: a day of a job brought in from
     * Google Calendar is the organiser's event, and only each person's own copy of it is the app's (ADR 0157).
     */
    on?: Set<string>
  }
): Promise<Map<string, Wanted>> {
  const { rows: phases } = await q.query<PhaseRow>(
    `SELECT ph.id AS phase_id, ph.name AS phase, ph.start_day::text, ph.end_day::text, ph.notes AS phase_notes,
            p.id AS project_id, p.name AS job, p.status, p.notes AS job_notes, c.name AS client,
            (SELECT min(start_day)::text FROM phases WHERE project_id = p.id) AS job_start,
            (SELECT max(end_day)::text FROM phases WHERE project_id = p.id) AS job_end,
            EXISTS (SELECT 1 FROM kit_lines WHERE project_id = p.id) AS has_kit,
            EXISTS (SELECT 1 FROM movements m WHERE m.project_id = p.id AND m.direction = 'out' AND m.undoes IS NULL
                     AND NOT EXISTS (SELECT 1 FROM movements u WHERE u.undoes = m.id)) AS kit_out,
            v.name AS venue_name, v.address AS venue_address, v.notes AS venue_notes, p.source_calendar IS NOT NULL AS brought
       FROM phases ph
       JOIN projects p ON p.id = ph.project_id
       LEFT JOIN clients c ON c.id = p.client_id
       LEFT JOIN venues v ON v.id = coalesce(ph.venue_id, p.venue_id)
      -- A job brought in from Google Calendar only where each person gets their own copy of a day (ADR 0157).
      WHERE (p.source_calendar IS NULL OR $3::boolean) AND ph.end_day >= $1::date
        AND (p.status = 'confirmed'
             -- Not yet a yes, but crew are asked for it: on the calendar as HOLD, hold the day (ADR 0008, 1.162.0; ADR 0150).
             OR (p.status IN ('enquiry', 'quoted') AND EXISTS (
                   SELECT 1 FROM crew_calls cc JOIN offers o ON o.call_id = cc.id
                    WHERE cc.project_id = p.id AND cc.status = 'open' AND o.status = ANY($2::text[]) AND ${GONE})))
      ORDER BY ph.start_day, ph.id`,
    [today, ASKED_STATUSES, personal]
  )
  const projectIds = [...new Set(phases.map((p) => p.project_id))]
  const { rows: calls } = projectIds.length
    ? await q.query<CallRow>(
        `SELECT cc.id, cc.project_id, cc.phase_id, cc.role, cc.call_time, cc.call_times, cc.needed, cc.start_day::text, cc.end_day::text, cc.reply_by::text,
                coalesce(json_agg(json_build_object('id', o.id, 'status', o.status, 'days', o.days, 'asked', o.asked, 'refused', o.status = 'offered' AND o.counter_rate_cents IS NOT NULL, 'again', o.status = 'offered' AND o.asked_again_at IS NOT NULL, 'personId', pe.id, 'name', pe.name, 'first', pe.first_name,
                                                    'knownAs', pe.known_as, 'kind', pe.kind, 'rate', o.day_rate_cents, 'email', pe.email, 'token', pe.link_token,
                                                    'own', o.no_own_invite IS NULL)
                                  ORDER BY pe.name, o.id)
                         FILTER (WHERE o.id IS NOT NULL), '[]') AS offers
           FROM crew_calls cc
           LEFT JOIN offers o ON o.call_id = cc.id AND o.status IN ('offered', 'countered', 'accepted', 'confirmed') AND ${GONE}
           LEFT JOIN people pe ON pe.id = o.person_id
          WHERE cc.status = 'open' AND cc.project_id = ANY($1::text[]) AND cc.end_day >= $2::date
          GROUP BY cc.id
          ORDER BY cc.role, cc.call_time NULLS LAST, cc.id`,
        [projectIds, today]
      )
    : { rows: [] as CallRow[] }
  const { rows: kitRows } = projectIds.length
    ? await q.query<KitRow>(
        `SELECT k.project_id, k.phase_id, k.model_id, m.name AS product, m.department, m.category,
                sum(k.qty)::int AS qty, sum(k.subhire_qty)::int AS subhire_qty
           FROM kit_lines k
           JOIN models m ON m.id = k.model_id
          WHERE k.project_id = ANY($1::text[])
          GROUP BY k.project_id, k.phase_id, k.model_id, m.name, m.department, m.category`,
        [projectIds]
      )
    : { rows: [] as KitRow[] }
  // Each job's quote that counts: the one accepted, else the latest.
  const { rows: quoteRows } = projectIds.length
    ? await q.query<QuoteRow>(
        `SELECT DISTINCT ON (project_id) project_id, lines, meals_provided, accommodation_provided
           FROM quotes
          WHERE project_id = ANY($1::text[]) AND deleted_at IS NULL AND status <> 'declined'
          ORDER BY project_id, (status = 'accepted') DESC, version DESC`,
        [projectIds]
      )
    : { rows: [] as QuoteRow[] }
  const allowancesByJob = new Map(quoteRows.map((r) => [r.project_id, allowancesOf(r.lines, r.meals_provided, r.accommodation_provided)]))
  // A No or a Yes on a person's own copy that their offer doesn't follow, so their copy can say so (ADR 0152).
  const { rows: guestRows } =
    personal && projectIds.length
      ? await q.query<SaidRow>(
          `SELECT g.day_id, d.day::text AS day, g.offer_id, g.response, g.problem
             FROM calendar_guests g JOIN calendar_days d ON d.id = g.day_id
            WHERE d.project_id = ANY($1::text[]) AND d.day >= $2::date AND d.state <> 'removed' AND d.id LIKE '%/%/%'`,
          [projectIds, today]
        )
      : { rows: [] as SaidRow[] }
  const saidOn = new Map(guestRows.filter((r) => r.response === 'declined' || r.response === 'accepted' || r.problem !== null).map((r) => [r.day_id, r]))
  // A day's Yes needs a Yes on every copy of it they have (a call across two phases that day has two): one on only some is
  // no answer yet for the day (dayAnswer), so nothing to tell them about.
  const notAllYes = new Set(guestRows.filter((r) => r.response !== 'accepted').map((r) => `${r.offer_id} ${r.day}`))

  const out = new Map<string, Wanted>()
  for (const p of phases) {
    // The phase's own kit and the whole job's, a line per product.
    const kitByModel = new Map<string, KitItem>()
    for (const k of kitRows) {
      if (k.project_id !== p.project_id || (k.phase_id !== null && k.phase_id !== p.phase_id)) continue
      const had = kitByModel.get(k.model_id)
      if (had) {
        had.qty += k.qty
        had.subhireQty += k.subhire_qty
      } else kitByModel.set(k.model_id, { department: k.department, category: k.category, product: k.product, qty: k.qty, subhireQty: k.subhire_qty })
    }
    const kit = [...kitByModel.values()]
    const days = eachDay(p.start_day, p.end_day)
    const hold = p.status !== 'confirmed'
    const stage = stageOf({ status: p.status, start: p.job_start, end: p.job_end, hasKit: p.has_kit, kitOut: p.kit_out }, today)
    const titles = calendarTitles(p.job, { name: p.phase, start: p.start_day, end: p.end_day }).map((t) => (hold ? holdTitle(t) : t))
    days.forEach((day, i) => {
      if (day < today) return
      const covering = calls.filter(
        (c) => c.project_id === p.project_id && (c.phase_id === p.phase_id || c.phase_id === null) && c.start_day <= day && day <= c.end_day
      )
      const crew = covering.map((c): CrewLine => {
        const on = c.offers.filter((o) => (o.status === 'accepted' || o.status === 'confirmed') && o.days.includes(day))
        return {
          role: c.role,
          callTime: timeOn(c, day),
          confirmed: on.filter((o) => o.status === 'confirmed').map((o) => o.name),
          toConfirm: on.filter((o) => o.status === 'accepted').map((o) => o.name),
          missing: Math.max(0, c.needed - on.length),
        }
      })
      const invited = new Map<string, WantedGuest & { rank: number; offer: CallRow['offers'][number]; call: CallRow; status: string }>()
      const noEmail = new Set<string>()
      for (const [c, o] of covering.flatMap((c) => c.offers.map((o) => [c, o] as const))) {
        // On a job brought in from Google Calendar, an offer that came in with it, from the organiser's own guests, or was made
        // before such jobs had invites of their own, has none (ADR 0157).
        if (p.brought && !o.own) continue
        // A day someone who said yes to others hasn't answered is still asked of them (ADR 0152), and its copy asks.
        const asking = o.status === 'accepted' && (o.asked ?? []).includes(day)
        if (!o.days.includes(day) && !asking) continue
        const email = o.email?.trim()
        if (!email) {
          noEmail.add(o.name)
          continue
        }
        const status = asking ? 'offered' : o.status
        const had = invited.get(o.personId)
        const rank = RANK[status] ?? 9
        if (!had || rank < had.rank || (rank === had.rank && o.id < had.offerId)) invited.set(o.personId, { personId: o.personId, offerId: o.id, email, rank, offer: o, call: c, status })
      }
      const guests = [...invited.values()]
        .map(({ personId, offerId, email }) => ({ personId, offerId, email }))
        .sort((a, b) => a.personId.localeCompare(b.personId))
      const facts: DayFacts = {
        job: p.job,
        stage,
        hold,
        client: p.client,
        phase: p.phase,
        dayNumber: i + 1,
        phaseStart: p.start_day,
        phaseEnd: p.end_day,
        venue: p.venue_name !== null ? { name: p.venue_name, address: p.venue_address ?? '', notes: p.venue_notes ?? '' } : null,
        jobNotes: p.job_notes,
        phaseNotes: p.phase_notes,
        crew,
        kit,
        allowances: allowancesByJob.get(p.project_id) ?? null,
        appLink: appUrl ? `${appUrl}/#jobs/${p.project_id}` : null,
      }
      const next = new Date(`${day}T12:00:00Z`)
      next.setUTCDate(next.getUTCDate() + 1)
      const body: EventBody = {
        summary: titles[i]!,
        location: location(facts.venue),
        description: description(facts),
        start: { date: day },
        end: { date: next.toISOString().slice(0, 10) },
        status: 'confirmed',
        extendedProperties: { private: { sh: appKey, shJob: p.project_id, shPhase: p.phase_id, shDay: day } },
        guestsCanSeeOtherGuests: false,
        guestsCanInviteOthers: false,
      }
      const key = calendarDayId(p.phase_id, day)
      on?.add(key)
      const hash = (b: EventBody) => createHash('sha256').update(JSON.stringify(b)).digest('base64url').slice(0, 32)
      // A job brought in from Google Calendar has the organiser's event as its day (ADR 0011): only each person's own copy of
      // it is the app's (ADR 0157).
      if (!p.brought)
        out.set(key, {
          key,
          phaseId: p.phase_id,
          projectId: p.project_id,
          day,
          title: titles[i]!,
          body,
          hash: hash(body),
          guests: personal ? [] : guests,
          noEmail: [...noEmail].sort(),
        })
      if (!personal) return
      // Each person's own copy: their greeting first, by the name they go by, and where they stand; then their page, which has their
      // rate and how to answer; then the day: in short until they've said yes (ADR 0151), then as everyone on the job sees it. All of
      // it description, so a change to it is never emailed (ADR 0009).
      for (const g of invited.values()) {
        const first = firstName({ name: g.offer.name, knownAs: g.offer.knownAs, firstName: g.offer.first }) || 'there'
        const personKey = `${key}/${g.personId}`
        // What they last pressed on this copy, where the offer doesn't follow it: a Yes not taken, or a No to a day still asked.
        const pressed = saidOn.get(personKey)
        const held = (g.status === 'accepted' || g.status === 'confirmed') && g.offer.days.includes(day)
        // A Yes they gave before their call moved, on a day it still has: they're asked again for it (ADR 0260), so this copy
        // goes out afresh and the old Yes doesn't stand on it, or count, or read as a Yes not taken.
        const afresh = g.offer.again === true && pressed?.offer_id === g.offerId && pressed.response === 'accepted' && pressed.problem === null
        const notTaken = !afresh && pressed?.offer_id === g.offerId && pressed.response === 'accepted' && !held ? yesNotTaken(pressed.problem) : null
        const said = notTaken ? { notTaken } : pressed?.offer_id === g.offerId && pressed.response === 'declined' && g.status === 'offered' ? { no: true as const } : undefined
        // A Yes for the whole day that still doesn't count was pressed while their rate was with the office. A Yes on one of two
        // copies of a day isn't the day's answer yet, and its copy asks as before.
        const yesBefore =
          !afresh && !said && pressed?.offer_id === g.offerId && pressed.response === 'accepted' && g.status === 'offered' && !notAllYes.has(`${g.offerId} ${day}`)
        const hello = greeting({ first, role: g.call.role, callTime: timeOn(g.call, day), status: g.status, day, hold, said, rateRefused: g.offer.refused === true, yesBefore })
        const copyText = personalCopy(facts, {
          hello,
          day,
          role: g.call.role,
          callTime: timeOn(g.call, day),
          status: g.status,
          // A day to answer by that has gone isn't asked for again.
          replyBy: g.call.reply_by !== null && g.call.reply_by >= today ? g.call.reply_by : null,
          staff: g.offer.kind === 'staff',
          rateCents: g.offer.rate,
          link: appUrl ? `${appUrl}/f/${g.offer.token}` : null,
        })
        // Where they stand and their call time, in the title, when their invites tell them what happens next (ADR 0153): being
        // booked, or a call time that moves, is then a change of title, which Google emails them.
        const telling = tells(tell, g.email)
        const standing: ToldStanding = g.status === 'confirmed' ? (hold ? 'picked' : 'booked') : g.status === 'accepted' ? 'yes' : 'asked'
        const mine: EventBody = {
          ...body,
          ...(telling ? { summary: toldTitle(titles[i]!, standing, timeOn(g.call, day)) } : {}),
          description: copyText,
          extendedProperties: { private: { ...body.extendedProperties.private, shPerson: g.personId } },
        }
        out.set(personKey, {
          key: personKey,
          personId: g.personId,
          phaseId: p.phase_id,
          projectId: p.project_id,
          day,
          title: titles[i]!,
          body: mine,
          hash: hash(mine),
          guests: [{ personId: g.personId, offerId: g.offerId, email: g.email }],
          noEmail: [],
          ...(telling ? { told: toldOf(standing, timeOn(g.call, day)) } : {}),
          ...(afresh ? { afresh: true } : {}),
        })
      }
    })
  }
  return out
}
