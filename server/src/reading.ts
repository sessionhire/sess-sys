import {
  applicationAsRead,
  readsApplications,
  type Application,
  callAsRead,
  clientAsRead,
  offerAsRead,
  personAsRead,
  isKnownEntity,
  readingFor,
  readsDocumentOf,
  readsEverything,
  readsTrackers,
  notesAsRead,
  projectAsRead,
  readsAttachmentOf,
  readsDebriefOf,
  readsFlyDrafts,
  sheetForCrew,
  type FlySheet,
  readsVehicleDocumentOf,
  readsVenueMarksOf,
  readsTaskOf,
  readsSiteTimeOf,
  timesheetAsRead,
  type CrewCall,
  type Document,
  type EntityName,
  type Offer,
  type Person,
  type Project,
  type ReaderOf,
  type Reading,
  type Role,
  type RuledEntity,
  type Timesheet,
} from '@sh/shared'
import type { Queryable } from './db.ts'
import type { HistoryReads } from './history-words.ts'
import { headsSeeRates } from './office/store.ts'

/**
 * Whose to-do tasks and hours on site the history says in full to this reader (ADR 0357): the ones the feed sends their
 * device, by the same two rules. None is held back for a reader who is sent everything.
 */
export const historyReads = (reading: Reading): HistoryReads | undefined =>
  readsEverything(reading)
    ? undefined
    : {
        task: (t) => readsTaskOf(reading, t as Parameters<typeof readsTaskOf>[1]),
        hoursOf: (personId) => typeof personId === 'string' && readsSiteTimeOf(reading, { personId }),
      }

/**
 * The change feed narrowed to what a role reads of crew rates and private
 * links (ADR 0046), of other people's details, documents and time off
 * (ADR 0062), of jobs' office notes (ADR 0151) and debriefs (ADR 0257), and of when clients pay (audit of 3 December 2026, S5). The feed keeps every record as it was written; each one
 * is cut down as it goes out, so a device holds only what it may show. The
 * rules are shared/src/reading.ts's.
 */

/** What this request reads: its role, who it is, and for a head, whether a director lets them see rates. */
export async function readingOf(q: Queryable, role: Role | null, reader: ReaderOf): Promise<Reading> {
  return readingFor(role, { ...reader, headsSeeRates: role === 'head' && (await headsSeeRates(q)) })
}

/** The bookings that are this reader's own, whose timesheets they always read. Only asked for when a page has timesheets on it. */
async function ownOffers(q: Queryable, personId: string): Promise<Set<string>> {
  const { rows } = await q.query<{ id: string }>('SELECT id FROM offers WHERE person_id = $1', [personId])
  return new Set(rows.map((r) => r.id))
}

/** The department of each booking's call, for a head who reads only their department's rates. A timesheet has its booking's id. */
async function callDepartments(q: Queryable, offerIds: string[]): Promise<Map<string, string | null>> {
  if (!offerIds.length) return new Map()
  const { rows } = await q.query<{ id: string; department: string | null }>(
    'SELECT o.id, c.department FROM offers o JOIN crew_calls c ON c.id = o.call_id WHERE o.id = ANY($1::text[])',
    [offerIds]
  )
  return new Map(rows.map((r) => [r.id, r.department]))
}

/** What's on a 3D plan, and read by whoever reads the plan: its marks, what it looks like (ADR 0337), and what jobs lay out in it (ADR 0335). */
const ON_PLANS = new Set(['venueMark', 'layoutItem', 'jobRoom', 'venueSight'])

/** Which of these 3D plans are for the crew now, whose marks go with them (ADR 0330). Marks are sent afresh when that changes. */
async function crewPlans(q: Queryable, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set()
  const { rows } = await q.query<{ id: string }>('SELECT id FROM attachments WHERE crew AND id = ANY($1::text[])', [ids])
  return new Set(rows.map((r) => r.id))
}

/**
 * A page of the feed as this reader is sent it: people, calls, offers,
 * timesheets and time off cut down, other people's documents left out, and
 * everything else as it is. A document left out still moves the cursor on.
 *
 * Every kind of record says who is sent it (READ_BY, ADR 0388): the ones with a rule each have their case here, and
 * this doesn't build while one is missing. A kind the app doesn't know is sent to nobody who isn't sent everything.
 */
export async function asRead<C extends { entity: string; op: 'put' | 'delete'; data: unknown }>(q: Queryable, changes: C[], reading: Reading): Promise<C[]> {
  if (readsEverything(reading)) return changes
  const mine = reading.personId && changes.some((c) => c.entity === 'timesheet') ? await ownOffers(q, reading.personId) : new Set<string>()
  const departments =
    reading.ratesBy === 'department'
      ? await callDepartments(q, changes.filter((c) => c.op === 'put' && (c.entity === 'offer' || c.entity === 'timesheet')).map((c) => (c.data as { id: string }).id))
      : new Map<string, string | null>()
  const forCrew = await crewPlans(q, changes.flatMap((c) => (c.op === 'put' && ON_PLANS.has(c.entity) && c.data ? [(c.data as { planId: string }).planId] : [])))
  return changes.flatMap((c) => {
    if (c.op !== 'put' || !c.data) return [c]
    if (!isKnownEntity(c.entity)) return []
    const kind: EntityName = c.entity
    switch (kind) {
      case 'person':
        return [{ ...c, data: personAsRead(c.data as Person, reading) }]
      case 'crewCall':
        return [{ ...c, data: callAsRead(c.data as CrewCall, reading) }]
      case 'project':
        return [{ ...c, data: projectAsRead(c.data as Project, reading) }]
      case 'client':
        return [{ ...c, data: clientAsRead(c.data as { paymentTerms?: unknown }, reading) }]
      case 'offer': {
        const o = c.data as Offer
        return [{ ...c, data: offerAsRead(o, reading, departments.get(o.id)) }]
      }
      case 'timesheet': {
        const t = c.data as Timesheet
        return [{ ...c, data: timesheetAsRead(t, mine.has(t.id), reading, departments.get(t.id)) }]
      }
      case 'leaveRequest':
      case 'lieuEntry':
      case 'unavailability':
      case 'runningLate':
      // What an approver wrote on someone's allowance for a year, as what is written on their time off.
      case 'leaveAllowance':
        return [{ ...c, data: notesAsRead(c.data as { personId: string; note: string; reason?: string }, reading) }]
      case 'document':
        return readsDocumentOf(reading, c.data as Document) ? [c] : []
      case 'attachment':
        // One made office-only after it was sent is taken off the device, rather than left as it was (ADR 0196).
        return readsAttachmentOf(reading, c.data as { owner: string; crew?: boolean }) ? [c] : [{ ...c, op: 'delete' as const, data: null }]
      case 'venueMark':
      case 'layoutItem':
      case 'jobRoom':
      case 'venueSight':
        return readsVenueMarksOf(reading, { crew: forCrew.has((c.data as { planId: string }).planId) }) ? [c] : [{ ...c, op: 'delete' as const, data: null }]
      case 'vehicleDocument':
        // One that no longer shows in the vehicle is taken off a staff crew device, rather than left as it was (ADR 0353).
        return readsVehicleDocumentOf(reading, c.data as { shown: boolean }) ? [c] : [{ ...c, op: 'delete' as const, data: null }]
      case 'debrief':
        return readsDebriefOf(reading, c.data as { by: string | null }) ? [c] : []
      // Crew are sent a fly sheet as it was issued, and none that hasn't been (ADR 0390).
      case 'flySheet': {
        if (readsFlyDrafts(reading)) return [c]
        const data = sheetForCrew(c.data as FlySheet)
        return data ? [{ ...c, data }] : [{ ...c, op: 'delete' as const, data: null }]
      }
      // A kept task given to someone else is taken off a staff crew device, rather than left as nobody's (ADR 0286).
      case 'task':
        return readsTaskOf(reading, c.data as { ownerId: string | null; madeBy: string | null; raised?: string | null; kind?: string; dismissedAt?: string | null }) ? [c] : [{ ...c, op: 'delete' as const, data: null }]
      // Hours on site (ADR 0284): whoever reads every job's crew, and the person themselves.
      case 'siteTime':
        return readsSiteTimeOf(reading, c.data as { personId: string }) ? [c] : []
      case 'application':
        return readsApplications(reading) ? [{ ...c, data: applicationAsRead(c.data as Application, reading) }] : []
      case 'tracker':
      case 'trackerSettings':
        return readsTrackers(reading) ? [c] : []
      default: {
        // Everyone's, or money's, which the feed has already held back from a role that isn't sent it. Checked as it
        // is built: a kind with a rule and no case above is left in `kind` here, and doesn't fit.
        const _rest: Exclude<EntityName, RuledEntity> = kind
        return [c]
      }
    }
  })
}
