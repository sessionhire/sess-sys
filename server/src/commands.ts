import {
  cleanText,
  COMMAND_NEEDS,
  commandSchemas,
  RATES_REFUSAL,
  RATES_REFUSAL_DEPARTMENT,
  departmentForRole,
  readingFor,
  readsRatesIn,
  refusalFor,
  roleMayRun,
  setsRates,
  changesLinkOf,
  readsLinkOf,
  LINKS_REFUSAL,
  type ReaderOf,
  type Reading,
  type Role,
  type CommandArgs,
  type CommandName,
  type Mutation,
  type MutationResult,
} from '@sh/shared'
import { crewHandlers } from './crew/handlers.ts'
import { lateHandlers } from './crew/late.ts'
import { mergeHandlers } from './crew/merge.ts'
import { timesheetHandlers } from './crew/timesheets.ts'
import { faultForLog, type Db, type Queryable } from './db.ts'
import { describeDevice } from './devices.ts'
import { documentHandlers } from './documents/handlers.ts'
import { attachmentHandlers } from './documents/attachments.ts'
import { venueLayoutHandlers } from './documents/venue-layout.ts'
import { venueSightHandlers } from './documents/venue-sights.ts'
import { venueMarkHandlers } from './documents/venue-marks.ts'
import { jobPhotoHandlers } from './documents/job-photos.ts'
import { argsToStore, erasureHandlers, refuseIfErased } from './erasure/handlers.ts'
import { CHARACTERS, isCharacterError, isHeldUp, Refused, type Ctx } from './kernel.ts'
import { leaveHandlers } from './leave/handlers.ts'
import { reportError } from './monitoring.ts'
import { notOverwriting } from './seen.ts'
import { onServerClock } from './device-time.ts'
import { officeHandlers } from './office/handlers.ts'
import { headsSeeRates } from './office/store.ts'
import { projectHandlers } from './projects/handlers.ts'
import { mergeJobHandlers } from './projects/merge.ts'
import { stockHandlers } from './stock/handlers.ts'
import { kitHandlers } from './stock/kit.ts'
import { mergeProductHandlers, toKeptProducts } from './stock/merge.ts'
import { categoryHandlers } from './stock/categories.ts'
import { notesKitHandlers } from './stock/notes-kit.ts'
import { labelHandlers } from './stock/labels.ts'
import { faultHandlers } from './stock/faults.ts'
import { inspectionHandlers } from './stock/inspections.ts'
import { itemCertificateHandlers } from './stock/certificates.ts'
import { moveHandlers } from './stock/moves.ts'
import { countHandlers } from './stock/counts.ts'
import { financeHandlers } from './finance/handlers.ts'
import { ownCalendarHandlers } from './crew/own-calendars.ts'
import { vehicleHandlers } from './vehicles/handlers.ts'
import { vehiclePaperHandlers } from './vehicles/papers.ts'
import { stepHandlers } from './steps/handlers.ts'
import { rackHandlers } from './stock/racks.ts'
import { purchaseHandlers } from './purchases/handlers.ts'
import { applicationHandlers } from './applications/handlers.ts'
import { useHandlers } from './use/handlers.ts'
import { pushHandlers } from './push/handlers.ts'
import { trackerHandlers } from './trackers/handlers.ts'
import { orderHandlers, supplierHandlers } from './subhire/handlers.ts'
import { debriefHandlers } from './debriefs/handlers.ts'
import { taskHandlers } from './tasks/handlers.ts'
import { siteTimeHandlers } from './site-times/handlers.ts'
import { flySheetHandlers } from './fly-sheets/handlers.ts'
import { loadOutHandlers } from './load-outs/handlers.ts'
import { consumableHandlers } from './consumables/handlers.ts'

/**
 * Where the server decides. Each mutation runs in its own transaction:
 * check it has not been seen before, validate it, apply it, write the
 * resulting changes to the feed, and record the answer. Either all of that
 * happens or none of it does, so a crash halfway through leaves the device
 * to resend and get a clean answer.
 */

export type Handler<N extends CommandName> = (ctx: Ctx, args: CommandArgs<N>) => Promise<void>

const handlers: { [N in CommandName]: Handler<N> } = {
  ...crewHandlers,
  ...mergeHandlers,
  ...projectHandlers,
  ...mergeJobHandlers,
  ...stockHandlers,
  ...kitHandlers,
  ...mergeProductHandlers,
  ...categoryHandlers,
  ...notesKitHandlers,
  ...labelHandlers,
  ...moveHandlers,
  ...faultHandlers,
  ...inspectionHandlers,
  ...itemCertificateHandlers,
  ...timesheetHandlers,
  ...officeHandlers,
  ...leaveHandlers,
  ...lateHandlers,
  ...erasureHandlers,
  ...documentHandlers,
  ...countHandlers,
  ...attachmentHandlers,
  ...venueMarkHandlers,
  ...venueLayoutHandlers,
  ...venueSightHandlers,
  ...jobPhotoHandlers,
  ...financeHandlers,
  ...ownCalendarHandlers,
  ...vehicleHandlers,
  ...vehiclePaperHandlers,
  ...stepHandlers,
  ...rackHandlers,
  ...purchaseHandlers,
  ...applicationHandlers,
  ...useHandlers,
  ...pushHandlers,
  ...trackerHandlers,
  ...supplierHandlers,
  ...debriefHandlers,
  ...taskHandlers,
  ...siteTimeHandlers,
  ...loadOutHandlers,
  ...flySheetHandlers,
  ...consumableHandlers,
  ...orderHandlers,
}

/** Whether this reader may make a new link for the person a change names: one whose link they're sent (ADR 0046). */
async function mayChangeLink(q: Queryable, reading: Reading, name: CommandName, args: unknown): Promise<boolean> {
  const id = changesLinkOf(name, args)
  if (!id || reading.links === 'all') return true
  const { rows } = await q.query<{ department: string | null }>('SELECT department FROM people WHERE id = $1', [id])
  // Nobody by that id: the handler says so.
  return !rows[0] || readsLinkOf(reading, { id, department: rows[0].department })
}

/**
 * The department of what a change sets or keeps a rate on, for a head who
 * reads only their own department's rates (ADR 0062): a call's (as sent, or
 * as its role suggests), a booking's call's, or a person's. Undefined for a
 * change that touches no rate.
 */
async function rateDepartmentOf(q: Queryable, name: CommandName, args: unknown): Promise<{ department: string | null } | undefined> {
  const a = (args ?? {}) as { id?: string; role?: string; department?: string | null }
  const one = async (sql: string) => {
    const { rows } = await q.query<{ department: string | null }>(sql, [a.id])
    return rows[0] ? { department: rows[0].department } : undefined
  }
  switch (name) {
    case 'call.create':
      return { department: a.department ?? departmentForRole(a.role ?? '') }
    case 'call.update':
      return a.department !== undefined ? { department: a.department } : one('SELECT department FROM crew_calls WHERE id = $1')
    case 'offer.confirm':
    case 'timesheet.send':
    case 'timesheet.approve':
    case 'timesheet.reopen':
      return one('SELECT c.department FROM offers o JOIN crew_calls c ON c.id = o.call_id WHERE o.id = $1')
    case 'person.upsert':
      return (await one('SELECT department FROM people WHERE id = $1')) ?? { department: a.department ?? null }
    default:
      return undefined
  }
}

/** Where a command came from, kept on it for the history (ADR 0006). */
export interface From {
  /**
   * 'link' or 'calendar' only when the server itself runs a command for a
   * person using their private link, or answering in Google Calendar; a
   * device can't claim either.
   */
  via?: Ctx['via']
  /** The signed-in member of staff whose device sent it: the history's "who". */
  userId?: string
  /** The same account with its email, for the handlers that check who is asking (ADR 0024). */
  user?: { id: string; email: string }
  /**
   * What the sender may change (ADR 0034): their role once roles are on, or
   * the persona chosen on a demo. Absent while roles are off, and for links
   * and the calendar, so nothing is checked.
   */
  role?: Role
  /** Who the sender is, for what they read (ADR 0046): their person on the Crew tab and their department. */
  reader?: ReaderOf
  /** When the device sent it, by the device's own clock. */
  sentAt?: string
  /** How far behind the server's clock that is, in milliseconds, when it's far enough to be the clock (device-time.ts). */
  clockBehind?: number
  /** The kind of device, such as "Safari on iPhone". */
  device?: string
}

/**
 * Who is asking, as a signed-in request says it: the account, and once roles are on its role and who they are on the Crew
 * tab. The one way a route that runs commands says it, so a change is held to the same role whichever screen sent it: a
 * push, or a list brought in (audit, 1 January 2027, finding 2). Nobody while sign-in is off, and no role while roles are.
 */
export function askerOf(req: { user?: { id: string; email: string } | null; role?: Role | null; reader?: ReaderOf | null; headers: { 'user-agent'?: string | undefined } }): From {
  return {
    userId: req.user?.id,
    ...(req.user ? { user: { id: req.user.id, email: req.user.email } } : {}),
    ...(req.role ? { role: req.role, reader: req.reader ?? {} } : {}),
    device: describeDevice(req.headers['user-agent']),
  }
}

export async function applyMutation(db: Db, clientId: string, m: Mutation, from: From = {}): Promise<MutationResult> {
  return db.transaction((tx) => applyMutationIn(tx, clientId, m, from))
}

/**
 * A change turned down before anything is read: one this version doesn't have, one the sender's role can't make, or one
 * not in the shape the server takes. Checked before the write lock is taken, as none of them needs it (audit, 20 October
 * 2026, finding 66). Undefined for one that goes on to be checked against the data.
 */
export function refusedOnSight(m: Mutation, from: From = {}): MutationResult | undefined {
  // A command this version doesn't have, such as the old sync test's (ADR 0001), from a phone still on an older version.
  if (!Object.hasOwn(commandSchemas, m.name)) return { id: m.id, status: 'rejected', reason: { code: 'invalid', message: UNKNOWN } }
  // A role that can't make this kind of change is told so, whatever is in it (ADR 0034).
  if (from.role && !roleMayRun(from.role, m.name))
    return { id: m.id, status: 'rejected', reason: { code: 'forbidden', message: refusalFor(from.role, COMMAND_NEEDS[m.name]) } }
  const parsed = commandSchemas[m.name].safeParse(m.args, { reportInput: true })
  if (!parsed.success) return { id: m.id, status: 'rejected', reason: { code: 'invalid', message: invalidMessage(parsed.error.issues[0]) } }
  return undefined
}

/** Whether a change refused on sight is kept in the history: all are but one this version doesn't have (see `recordMutation`). */
const kept = (m: Mutation) => Object.hasOwn(commandSchemas, m.name)

/**
 * Write a command's row in the history, unless it's there already: the row of the first time, when a resend got here
 * first or a push before this one applied it. One trip for both (audit, 20 October 2026, finding 15). About someone
 * erased on request, only what erasing keeps is stored, even of a change turned down (ADR 0027); its text is cleaned as
 * the schema will clean it, so a NUL from an older version of the app can't fail the push.
 */
async function recordMutation(tx: Queryable, clientId: string, m: Mutation, from: From, result: MutationResult | undefined): Promise<MutationResult | undefined> {
  const stored = cleanArgs(await argsToStore(tx, m.name, m.args))
  const { rows } = await tx.query(
    `INSERT INTO mutations (id, client_id, user_id, name, args, created_at, sent_at, device, received_at, status, result)
     VALUES ($1, $2, $3, $4, $5, coalesce($6::timestamptz, clock_timestamp()), $7, $8, clock_timestamp(), $9, $10)
     ON CONFLICT (id) DO NOTHING RETURNING id`,
    [
      m.id,
      clientId,
      from.userId ?? null,
      m.name,
      JSON.stringify(stored),
      timestampOrNull(m.createdAt),
      from.sentAt ?? null,
      from.device ?? null,
      result?.status ?? 'applied',
      JSON.stringify(result ?? {}),
    ]
  )
  if (rows[0]) return undefined
  const seen = await tx.query<{ result: MutationResult }>('SELECT result FROM mutations WHERE id = $1', [m.id])
  return { ...seen.rows[0]!.result, duplicate: true }
}

/**
 * A change refused on sight, written down as turned down (the history keeps it) without the write lock: it writes
 * nothing to the change feed. A resend gets the first answer back, as for any other.
 */
export async function recordRefusal(tx: Queryable, clientId: string, m: Mutation, from: From, result: MutationResult): Promise<MutationResult> {
  // Nothing is kept of one this version doesn't have: a resend gets the same answer anyway.
  if (!kept(m)) return result
  return (await recordMutation(tx, clientId, m, from, result)) ?? result
}

/**
 * The same, as part of a transaction the caller already has, so the
 * command stands or falls with the caller's other changes: the calendar
 * sync records a crew member's answer and acts on it together.
 *
 * With `own`, the transaction is this one change's alone and the caller took the write lock as it began, as a push does:
 * the lock isn't asked for again, and the savepoint is left to the commit (audit, 20 October 2026, finding 15).
 */
export async function applyMutationIn(tx: Queryable, clientId: string, m: Mutation, from: From = {}, log?: Log, opts: { own?: boolean } = {}): Promise<MutationResult> {
  // One writer at a time; see `emit`. At Session Hire's volume (a few
  // people, hundreds of jobs a year) this costs nothing.
  if (!opts.own) await tx.query('SELECT pg_advisory_xact_lock(7331)')

  // Turned down on sight, it's still written down, unless this version doesn't have it: it can never apply, so it's
  // turned down in words and nothing is kept, the history included, and the rest of the push carries on.
  const onSight = refusedOnSight(m, from)
  if (onSight) return kept(m) ? ((await recordMutation(tx, clientId, m, from, onSight)) ?? onSight) : onSight
  // Record the mutation first so the changes it writes can point at it, or answer as the first time for one seen before.
  // Arrival is read after taking the lock, so the history's order is the order changes were made in.
  const before = await recordMutation(tx, clientId, m, from, undefined)
  if (before) return before
  const parsed = commandSchemas[m.name].safeParse(m.args) as { success: true; data: unknown }

  // Whether the sender reads crew rates (ADR 0046): a head of department only when a director lets them, and then only
  // their own department's (ADR 0062), so for a change to another department's call, booking or person, not at all.
  const reading = readingFor(from.role, { ...from.reader, headsSeeRates: from.role === 'head' && (await headsSeeRates(tx)) })
  const target = reading.ratesBy === 'department' ? await rateDepartmentOf(tx, m.name, m.args) : undefined
  const seesRates = reading.rates && (!target || readsRatesIn(reading, target.department))
  const ctx: Ctx = {
    tx,
    mutationId: m.id,
    seq: 0,
    via: from.via ?? 'app',
    ...(from.user ? { user: from.user } : {}),
    ...(from.role ? { role: from.role } : {}),
    ...(seesRates ? {} : { seesRates: false }),
    ...(reading.links === 'all' ? {} : { readsLinkOf: (person: { id: string; department?: string | null }) => readsLinkOf(reading, person) }),
  }
  let result: MutationResult
  if (await followsRefused(tx, clientId, m)) {
    // It followed a change that wasn't made (ADR 0365): a job's kit isn't changed for a quote that wasn't saved.
    result = { id: m.id, status: 'rejected', reason: { code: 'conflict', message: FOLLOWED_REFUSED, follows: m.after! } }
  } else if (!seesRates && setsRates(m.name, parsed.data)) {
    // Setting crew pay, or deciding a timesheet, is for a role that reads rates (ADR 0046).
    result = { id: m.id, status: 'rejected', reason: { code: 'forbidden', message: reading.rates ? RATES_REFUSAL_DEPARTMENT : RATES_REFUSAL } }
  } else if (!(await mayChangeLink(tx, reading, m.name, parsed.data))) {
    // A new link for someone is for a role that reads their link (ADR 0046).
    result = { id: m.id, status: 'rejected', reason: { code: 'forbidden', message: LINKS_REFUSAL } }
  } else {
    try {
      await tx.query('SAVEPOINT cmd')
      await refuseIfErased(tx, m.name, parsed.data)
      // An edit made against an older copy isn't saved over what someone else has changed since (seen.ts).
      // A phone offline while products were combined (ADR 0231) still names the ones made part of another: its change is for the kept one.
      // The times it carries are put on the server's clock, and none is kept later than now (device-time.ts).
      const kept = onServerClock(m.name, (await toKeptProducts(tx, parsed.data)) as Record<string, unknown>, from.clockBehind ?? 0, Date.now())
      const args = await notOverwriting(tx, clientId, m, kept, { seesRates })
      await (handlers[m.name] as Handler<CommandName>)(ctx, args as never)
      // A transaction of its own commits what's under the savepoint anyway: one trip fewer.
      if (!opts.own) await tx.query('RELEASE SAVEPOINT cmd')
      if (ctx.seq === 0) ctx.seq = await currentSeq(tx)
      result = { id: m.id, status: 'applied', seq: ctx.seq }
    } catch (err) {
      // Whatever went wrong, the transaction takes nothing more until the
      // savepoint is rolled back. If even that fails the connection is gone,
      // and failing the whole push is right.
      await tx.query('ROLLBACK TO SAVEPOINT cmd')
      if (err instanceof Refused) {
        result = { id: m.id, status: 'rejected', reason: err.reason }
      } else if (isCharacterError(err)) {
        // A character the database can't hold, in a part nobody types (typed text is cleaned): what was sent, not
        // the server's fault, so it's turned down like any refusal and not reported. Before the calendar's own
        // case, as trying it again next round would only find the same character.
        log?.info({ command: m.name }, 'Turned down a change with a character the database cannot hold')
        result = { id: m.id, status: 'rejected', reason: { code: 'invalid', message: CHARACTERS } }
      } else {
        // The calendar sync runs an answer inside its own round and tries
        // again next time: it wants the fault, not a change dropped for good.
        if (ctx.via === 'calendar') throw err
        // The database only held it up (audit of 1 January 2027): a push's change is not written down as dropped, with
        // the words for a fault in the app, when the same change a few seconds on would have been made. Thrown, the
        // push answers "busy" and the device sends it again shortly, as it does when the write lock is held. Three
        // times at most for one change: one that is held up every time is dropped as before, so it can't keep every
        // change behind it waiting for ever.
        if (opts.own && isHeldUp(err) && heldUpAgain(m.id)) throw err
        // The server's fault, not the device's: a database error the handler
        // didn't see coming, or a bug. Thrown, it would fail the whole push,
        // and the phone would show "No signal" and resend the same batch for
        // ever, with every later change stuck behind it. So the change is
        // dropped with a reason the person can read, recorded like any other
        // refusal so a resend gets the same answer, and logged and reported
        // by the command's name, never with what was in it.
        log?.warn({ err: faultForLog(err), command: m.name }, 'Dropped a change the server could not apply')
        reportError(err, { area: 'commands', command: m.name })
        result = { id: m.id, status: 'rejected', reason: { code: 'invalid', message: DROPPED } }
      }
    }
  }
  await tx.query('UPDATE mutations SET status = $2, result = $3 WHERE id = $1', [m.id, result.status, JSON.stringify(result)])
  return result
}

/** How many times a change has been sent back as held up, on this server: a few hundred at most are remembered. */
const heldUp = new Map<string, number>()
const MOST_HELD_UP = 3

/** Counts a change the database held up, and whether it is to be sent back for another try (the first three times). */
function heldUpAgain(id: string): boolean {
  const times = (heldUp.get(id) ?? 0) + 1
  heldUp.delete(id)
  if (times > MOST_HELD_UP) return false
  heldUp.set(id, times)
  if (heldUp.size > 500) heldUp.delete(heldUp.keys().next().value!)
  return true
}

/** Said of a change turned down with the one it followed. A device that knows `follows` doesn't list it: the first one's refusal says why. */
export const FOLLOWED_REFUSED = 'The change this followed was turned down, so this one wasn’t made either.'

/**
 * Whether the change this one follows (`Mutation.after`) was turned down: the same device's, as only it can name one. One
 * the history doesn't have is no reason to refuse: nothing is known of it.
 */
async function followsRefused(tx: Queryable, clientId: string, m: Mutation): Promise<boolean> {
  if (!m.after) return false
  const { rows } = await tx.query<{ status: string }>('SELECT status FROM mutations WHERE id = $1 AND client_id = $2', [m.after, clientId])
  return rows[0]?.status === 'rejected'
}

/**
 * A command's arguments as the history keeps them: every piece of text,
 * keys too, cleaned as the schemas clean typed text. They're stored before
 * they're checked, so a change from an older version of the app with a NUL
 * in it is still recorded, and applied as cleaned, rather than failing the
 * whole push.
 */
function cleanArgs(v: unknown): unknown {
  if (typeof v === 'string') return cleanText(v)
  if (Array.isArray(v)) return v.map(cleanArgs)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [cleanText(k), cleanArgs(x)]))
  return v
}

const DROPPED = "The server couldn't apply this change, so it was dropped. Check it and send it again."
const UNKNOWN = "The app doesn't do this any more, so it wasn't made."

/** A change from an older version of the app, which leaves out something this version needs (audit, P3: words). */
export const OLDER_APP = 'This was made on an older version of the app, which left out something it now needs, so it wasn\'t made. Close the app and open it again to update it, then make the change again.'

/**
 * Why a change's contents are turned down, in words. A field missing altogether, which zod says only as the wrong type
 * with nothing given, is what an older version of the app sends when a command has gained one, so it says that. The
 * parse reports what it was given (reportInput) so a missing field can be told from one that's there but wrong.
 */
function invalidMessage(issue: { code: string; message: string; input?: unknown } | undefined): string {
  if (!issue) return 'Invalid request.'
  if (issue.code === 'invalid_type' && issue.input === undefined) return OLDER_APP
  return issue.message
}

/** Where a dropped change is noted, besides the error report, and a refused one: the request's log. */
export interface Log {
  warn(detail: object, message: string): void
  info(detail: object, message: string): void
}

/**
 * A device's own timestamp, as Postgres will always take it, or null when it
 * isn't one. Checked here, mutation by mutation, rather than in the push's
 * schema: the insert runs outside the savepoint, so a value Postgres
 * refused would fail the whole push and strand the device just the same,
 * and a schema check would turn the whole push away instead.
 */
function timestampOrNull(s: string): string | null {
  const ms = Date.parse(s)
  if (Number.isNaN(ms)) return null
  // Only a four-digit year: Postgres has no year 0, and JavaScript writes a
  // year beyond 9999 (or before 0) in a form Postgres doesn't read.
  const iso = new Date(ms).toISOString()
  return /^[1-9]\d{3}-/.test(iso) ? iso : null
}

export async function currentSeq(q: Queryable): Promise<number> {
  const { rows } = await q.query<{ seq: string | null }>('SELECT max(seq) AS seq FROM changes')
  return Number(rows[0]?.seq ?? 0)
}
