import { randomBytes } from 'node:crypto'
import {
  CALENDAR_LINK_ID,
  DIAL_CODES,
  ERASED_NAME,
  erasedPerson,
  keptArgs,
  leaveRecordKept,
  nameKeptUntil,
  PERSON_COMMANDS,
  phoneDigits,
  WHATSAPP_SETTING_ID,
  type CommandName,
  type EntityName,
  type Erasure,
  type KeptRecords,
  type LeaveRecord,
  type Person,
  type PersonRecord,
} from '@sh/shared'
import { linkEntity, readLink, saveLink } from '../calendar/store.ts'
import { getOffer, getPerson } from '../crew/store.ts'
import { getTimesheet } from '../crew/timesheets.ts'
import type { Queryable } from '../db.ts'
import { queueFile, queueFilesOf } from '../documents/store.ts'
import { queueShotsOf } from '../reports/store.ts'
import { getDamageStatement, getJobBilling, getQuote, getQuoteEmail } from '../finance/store.ts'
import { emit, emitAll, emitRemoved, type Ctx } from '../kernel.ts'
import { getAllowanceById, getEntry, getRequest } from '../leave/store.ts'
import { forgetInSettings } from '../office/listed.ts'

/**
 * Everywhere a person's details live on the server, and what erasing them
 * does to each (ADR 0027). This is the one list: a new table or column
 * that holds a person's details goes here, and a new command that carries
 * them goes in PERSON_COMMANDS (shared/src/erasure.ts), or erasing someone
 * leaves it behind. The ADR's table says the same in words.
 */

/** Which rows are a person's, as a condition on the person's id ($1): by `person_id` unless a place says otherwise. */
const BY_PERSON = 'person_id = $1'
/** Through their bookings, for a record keyed by an offer (a booking's timesheet has its offer's id). */
export const BY_BOOKING = (column: string) => `${column} IN (SELECT id FROM offers WHERE person_id = $1)`
/** Today in Ireland, as the database works it out. */
const TODAY = `(now() AT TIME ZONE 'Europe/Dublin')::date`

/** Records of theirs that go: deleted, with every earlier copy in the change feed made a deletion. */
interface Gone {
  table: string
  /** As devices know it; none for a table devices never see. */
  entity?: EntityName
  /** Which rows are theirs; `person_id = $1` when not said. A table devices see needs an `id`. */
  theirs?: string
  /** The column that names them, when it isn't `person_id` (and `theirs` says it is them). */
  column?: string
  /** What goes with the rows outside the database, done first in the same change: a document's file in the storage. */
  first?: (tx: Queryable, personId: string) => Promise<void>
}

/**
 * Their own records that are about their life, not their work. Copies in
 * the change feed are found by the record's `personId` as well as by the
 * rows still here, so ones removed before (days off taken back, say) go too.
 */
export const GONE: readonly Gone[] = [
  // What they said on their link about running late, in their own words (ADR 0028). First, since its rows point at their
  // offers and calls: nothing that clears those later can trip on them. The office's queue and the contact's call sheet
  // lose the note with it.
  { table: 'running_late', entity: 'runningLate' },
  // Days off, approved leave's included: those have the request's id. The request is the record of the leave (LEAVE, below).
  { table: 'unavailability', entity: 'unavailability' },
  // Their documents (ADR 0029): no law asks for them, so they go at once. Their files, and their photo (ADR 0065), go on the list of files to delete
  // in the same change, and the server deletes them from the storage straight after, and again each day until they've gone.
  { table: 'documents', entity: 'document', first: queueFilesOf },
  // Screenshots with what they reported about the app (ADR 0319): a screen of theirs can show their name, days or pay. The words stay, with no name.
  { table: 'app_report_shots', theirs: 'report_id IN (SELECT id FROM app_reports WHERE person_id = $1)', first: queueShotsOf },
  // Their own calendar's address and their busy times (ADR 0044): about their life, not their work, so they go at once,
  // and the server stops reading it.
  { table: 'own_calendars', entity: 'ownCalendar' },
  // Their best scores at the hidden games, and whether they left the boards (ADR 0341).
  { table: 'person_game_scores' },
  { table: 'people_off_board' },
  // Claude's to-do lists (ADR 0097), which devices never see: what Claude wrote can name anyone from a job's notes, so
  // every list goes. The next one is written the next weekday morning, or when someone asks.
  { table: 'assistant_lists', theirs: '$1::text IS NOT NULL' },
  // What Claude read in the operations mailbox (ADR 0098), which devices never see: a thread's subject, sender, summary
  // and questions can name anyone, so all of it goes. The threads stay linked to their jobs, and the mail is still in
  // Gmail, read again when the thread next grows.
  { table: 'mail_notes', theirs: '$1::text IS NOT NULL' },
  // Claude's log of what it read (ADR 0200): a subject, a sender or Claude's reason can name anyone, so all of it goes.
  { table: 'mail_reads', theirs: '$1::text IS NOT NULL' },
  // Their address on Google Calendar invites, which devices never see. While invites are on, a day still to come keeps
  // theirs until the calendar's next run takes them off its event, and that run removes the row: gone now, it would
  // leave them on the event as a guest added by hand. Past events in Google keep theirs (ADR 0027).
  {
    table: 'calendar_guests',
    theirs: `person_id = $1 AND NOT (EXISTS (SELECT 1 FROM calendar_link WHERE state <> 'off' AND invites)
      AND day_id IN (SELECT id FROM calendar_days WHERE day >= ${TODAY} AND state <> 'removed'))`,
  },
  // The links of anyone they were combined with (ADR 0055), which opened them: secrets of theirs, so they go, and the
  // old links stop with their own.
  { table: 'person_merges', column: 'into_id', theirs: 'into_id = $1' },
  // Their PPS number, VAT number and bank account (ADR 0193), which devices never see: kept to pay them, so they go at once.
  { table: 'payment_details' },
  // Their passport number and date of birth (ADR 0228), likewise.
  { table: 'identity_details' },
  // The email telling them they were taken on (ADR 0193), which devices never see: its address is theirs.
  { table: 'applicant_emails' },
  // The pages of their own they opened (ADR 0324), which devices never see: about how they use the app, so they go, as staff's do with their account.
  { table: 'use_screens' },
]

/** Records of their work that stay, without what they wrote themselves. */
interface Stripped {
  table: string
  entity: EntityName
  /** Which rows are theirs; `person_id = $1` when not said. */
  theirs?: string
  /** Each column cleared, with the value it's cleared to. */
  clear: Record<string, unknown>
  /** The same, as the record's fields, in the copies devices hold and the change feed keeps. */
  fields: Record<string, unknown>
  read: (q: Queryable, id: string) => Promise<unknown>
}

export const STRIPPED: readonly Stripped[] = [
  // Bookings and offers are records of work; the note they wrote with each answer is theirs.
  { table: 'offers', entity: 'offer', clear: { note: '' }, fields: { note: '' }, read: getOffer },
  // Timesheets keep their figures, and the office's note on them; the freelancer's own note goes.
  { table: 'timesheets', entity: 'timesheet', theirs: BY_BOOKING('id'), clear: { note: '' }, fields: { note: '' }, read: getTimesheet },
]

/**
 * Pointers to them from records that aren't theirs, kept as they are: the
 * record is the business's, and the pointer reads as their name now reads,
 * "Erased person", or their name while it's kept for their records.
 * Nothing is done to these; they're listed so each is a decision, and a
 * test fails for a column with a foreign key to people that's in no list
 * here (one without a foreign key, such as phases.contact_id, needs adding
 * by hand).
 */
export const POINTERS: readonly { table: string; column: string }[] = [
  // Who crew ring on the day of a phase (ADR 0021); erasing is refused while the phase hasn't ended.
  { table: 'phases', column: 'contact_id' },
  // Who decided someone else's leave (ADR 0024).
  { table: 'leave_requests', column: 'decided_by' },
  { table: 'lieu_entries', column: 'decided_by' },
  // Who counted a place or a case (ADR 0030): a warehouse record, needed for what was found where, not for who found it,
  // and no law asks for the name, so the count stays and reads "Erased person" once their name goes.
  { table: 'counts', column: 'counted_by' },
  // Who's counting where (ADR 0177): the same, for a count under way or discarded.
  { table: 'count_starts', column: 'counted_by' },
  // Who drove a vehicle on a job (ADR 0047): the job's record, reading "Erased person" once their name goes; erasing is
  // refused while a booking they drive hasn't ended.
  { table: 'vehicle_bookings', column: 'driver_id' },
  // Who a job's step is down to, and who ticked it (ADR 0073): the job's record, reading "Erased person" once their name goes.
  { table: 'job_steps', column: 'owner_id' },
  { table: 'job_steps', column: 'done_by' },
  // Who asked for kit to be bought, and who voted for it (ADR 0077): the company's list, reading "Erased person" once their
  // name goes. What they wrote is about the kit, not them.
  { table: 'purchase_requests', column: 'asked_by' },
  { table: 'purchase_votes', column: 'person_id' },
  // Who put a photo on a job (ADR 0182): the job's record, reading "Erased person" once their name goes. The photo is of the
  // show; one of them is taken down by hand, as any photo is.
  { table: 'job_photos', column: 'added_by' },
  // Who wrote a job's debrief (ADR 0257): the job's record, reading "Erased person" once their name goes. What it says is
  // about the show; a line naming them is taken out by hand, as a job's notes are.
  { table: 'debriefs', column: 'by_person' },
  // The to-do list's kept tasks (ADR 0286): who has one, who wrote it, and who ticked or dismissed it. The task is the company's work,
  // reading "Erased person" once their name goes; one given to them is back with nobody when the list is next planned.
  { table: 'tasks', column: 'owner_id' },
  { table: 'tasks', column: 'done_by' },
  { table: 'tasks', column: 'dismissed_by' },
  { table: 'tasks', column: 'made_by' },
  // Who said someone's hours on site (ADR 0284): the booking's record; the hours go with the booking.
  { table: 'site_times', column: 'by_person' },
  // Who checked a job's load-out (ADR 0302): the job's record.
  { table: 'load_outs', column: 'by_person' },
  // Who sent a bug or an idea about the app (ADR 0317): what they wrote is about the app, reading "Erased person" once their name goes.
  { table: 'app_reports', column: 'person_id' },
  // The first to play a hidden game (ADR 0320): that someone was first stays true, reading "Erased person" once their name goes.
  { table: 'games_first', column: 'person_id' },
  // Who settled what a job used of its consumables (ADR 0285): the job's record.
  { table: 'consumable_uses', column: 'by_person' },
]

/**
 * Records of a job's money that say by name whose account did something. The record is the business's and stays; the name on
 * it is the account's, so it goes when the account's does: from the copies devices hold, and from earlier ones.
 */
export const SIGNED: readonly { entity: EntityName; ids: string; read: (q: Queryable, id: string) => Promise<unknown> }[] = [
  // Who said a sent quote stands though the job has moved (ADR 0307).
  { entity: 'quote', ids: 'SELECT id FROM quotes WHERE stands_by = $1', read: getQuote },
  // Who sent the client their quote (ADR 0101), or a damage statement (ADR 0252).
  { entity: 'quoteEmail', ids: 'SELECT id FROM quote_emails WHERE sent_by = $1', read: getQuoteEmail },
  { entity: 'damageStatement', ids: 'SELECT project_id AS id FROM damage_statements WHERE $1 IN (emailed_by, sent_otherwise_by)', read: getDamageStatement },
  // Who said how a job was billed (ADR 0306).
  { entity: 'jobBilling', ids: 'SELECT project_id AS id FROM job_billing WHERE said_by = $1', read: getJobBilling },
]

/** Records of theirs the law asks the business to keep for a time: stripped like STRIPPED while it lasts, then gone like GONE. */
interface ForATime extends Stripped {
  /** The columns the shared rule reads a leave record by (`LeaveRecord`): which year it belongs to, and its status. */
  record: string
}

/**
 * Their staff leave (ADR 0024). The Working Time Act asks for records of
 * leave to be kept for three years (LEAVE_RECORD_YEARS), so each stays
 * until three whole years after the end of its year, saying whose it is,
 * what, when, how many days, and who decided it and when. The person's
 * note, the approver's reason and the allowance's note go. Once its three
 * years are up it goes (the server looks each day: due.ts), and every one
 * left goes with the name: a record has to say whose it is. One still
 * waiting for a decision goes at once (leaveRecordKept).
 */
export const LEAVE: readonly ForATime[] = [
  { table: 'leave_requests', entity: 'leaveRequest', record: 'end_day::text AS "end", status', clear: { note: '', reason: '' }, fields: { note: '', reason: '' }, read: getRequest },
  { table: 'lieu_entries', entity: 'lieuEntry', record: 'day::text AS day, status', clear: { note: '', reason: '' }, fields: { note: '', reason: '' }, read: getEntry },
  { table: 'leave_allowances', entity: 'leaveAllowance', record: 'year', clear: { note: '' }, fields: { note: '' }, read: getAllowanceById },
]

/**
 * Where a command's record lives, to say whose it is, and the command that
 * made it, whose arguments erasing keeps: a record of theirs that went
 * (leave, say) is still known to be theirs by that.
 */
export const RECORDS: Record<PersonRecord, { table: string; madeBy: CommandName }> = {
  offer: { table: 'offers', madeBy: 'offer.send' },
  leaveRequest: { table: 'leave_requests', madeBy: 'leave.request' },
  lieuEntry: { table: 'lieu_entries', madeBy: 'lieu.log' },
  document: { table: 'documents', madeBy: 'document.save' },
}

/**
 * Each field of a person, by its column. Typed against Person, so a field
 * added to a person fails to compile here until it has a column (and
 * `erasedPerson` says whether it goes). The company is three columns;
 * the hidden flags (ADR 0046) are only ever on what's sent, never stored.
 * Whether their name was checked (ADR 0068) says nothing about them, and stays; so does whether they turned off offers
 * on WhatsApp (ADR 0125), with no number left to send them to.
 */
const PERSON_COLUMNS: { [K in Exclude<keyof Person, 'id' | 'kind' | 'company' | 'rateHidden' | 'companyHidden' | 'linkHidden' | 'detailsHidden' | 'levelHidden' | 'photo' | 'nameChecked' | 'whatsappOff'>]: string } = {
  name: 'name',
  firstName: 'first_name',
  lastName: 'last_name',
  email: 'email',
  otherEmails: 'other_emails',
  phone: 'phone',
  skills: 'skills',
  skillGrades: 'skill_grades',
  dayRateCents: 'day_rate_cents',
  notes: 'notes',
  linkToken: 'link_token',
  archived: 'archived',
  approvesLeave: 'approves_leave',
  department: 'department',
  level: 'level',
  knownAs: 'known_as',
  certificates: 'certificates',
  homeAddress: 'home_address',
  emergencyContact: 'emergency_contact',
  dietary: 'dietary',
  role: 'role',
}

type Row = Record<string, any>

export async function readErasure(q: Queryable, personId: string): Promise<Erasure | undefined> {
  const { rows } = await q.query<Row>(`SELECT person_id, erased_at, name_kept_until::text FROM erasures WHERE person_id = $1`, [personId])
  const r = rows[0]
  return r && { id: r.person_id, erasedAt: new Date(r.erased_at).toISOString(), nameKeptUntil: r.name_kept_until ?? null }
}

/**
 * What they have on record that keeps their name: their approved
 * timesheets and their staff leave, read as a device reads its copy
 * (keptRecordsOf in shared/src/sync/erasure-view.ts), so the two decide
 * the same day with the same rule (nameKept in shared/src/erasure.ts).
 */
export async function keptRecords(q: Queryable, personId: string): Promise<KeptRecords> {
  const { rows } = await q.query<{ approved_at: Date | string }>(
    `SELECT t.approved_at FROM timesheets t JOIN offers o ON o.id = t.id WHERE o.person_id = $1 AND t.status = 'approved' AND t.approved_at IS NOT NULL`,
    [personId]
  )
  const leave: LeaveRecord[] = []
  for (const l of LEAVE) leave.push(...(await q.query<LeaveRecord>(`SELECT ${l.record} FROM ${l.table} WHERE ${BY_PERSON}`, [personId])).rows)
  return { approvedAt: rows.map((r) => new Date(r.approved_at).toISOString()), leave }
}

export interface EraseHow {
  today: string
  /** When it was first done, for a restore doing it again. */
  at?: string
  /** The decision about the name, for a restore doing it again; otherwise worked out from their pay and leave records. */
  nameKeptUntil?: string | null
}

/**
 * Erase a person's details everywhere they live, inside the caller's
 * command or server change. No checks: the command checks first, and a
 * restore applying an erasure again owes the person it whatever the copy
 * says. Doing it again changes nothing more, except that leave records
 * whose three years are up go, and a kept name goes once its day has
 * come, with the leave records still kept for it. A name once gone never
 * comes back.
 */
export async function erasePerson(ctx: Ctx, personId: string, how: EraseHow): Promise<Erasure> {
  const { tx } = ctx
  const before = await getPerson(tx, personId)
  const was = await readErasure(tx, personId)
  let kept = how.nameKeptUntil !== undefined ? how.nameKeptUntil : nameKeptUntil(await keptRecords(tx, personId), how.today)
  if ((kept !== null && kept <= how.today) || (was && was.nameKeptUntil === null)) kept = null
  const erasure: Erasure = { id: personId, erasedAt: was?.erasedAt ?? how.at ?? new Date().toISOString(), nameKeptUntil: kept }

  await tx.query(
    `INSERT INTO erasures (person_id, erased_at, name_kept_until) VALUES ($1, $2, $3)
     ON CONFLICT (person_id) DO UPDATE SET name_kept_until = EXCLUDED.name_kept_until`,
    [personId, erasure.erasedAt, kept]
  )
  if (!before) return erasure
  // Anyone they were combined with (ADR 0055) was them: what the history and the feed hold under those ids is theirs too.
  const merged = await mergedInto(tx, personId)
  // Read before the copies that hold them are rewritten.
  const details = await detailsOf(tx, personId, merged)
  // First in the feed, so a device still holds their offers and leave when it hears, and can tell which of its changes were theirs.
  await emit(ctx, 'erasure', personId, erasure)

  const nameNow = kept !== null ? before.name : ERASED_NAME
  // Their records' ids, before any go, for the history.
  const records: Record<PersonRecord, string[]> = {
    offer: await idsOf(tx, `SELECT id FROM offers WHERE ${BY_PERSON}`, personId),
    leaveRequest: await idsOf(tx, `SELECT id FROM leave_requests WHERE ${BY_PERSON}`, personId, 'leaveRequest'),
    lieuEntry: await idsOf(tx, `SELECT id FROM lieu_entries WHERE ${BY_PERSON}`, personId, 'lieuEntry'),
    document: await idsOf(tx, `SELECT id FROM documents WHERE ${BY_PERSON}`, personId, 'document'),
  }

  for (const g of GONE) {
    const theirs = g.theirs ?? BY_PERSON
    await g.first?.(tx, personId)
    if (!g.entity) {
      await tx.query(`DELETE FROM ${g.table} WHERE ${theirs}`, [personId])
      continue
    }
    await remove(ctx, personId, { table: g.table, entity: g.entity, theirs }, await idsOf(tx, `SELECT id FROM ${g.table} WHERE ${theirs}`, personId, g.entity))
  }

  // Their leave: each decided record still in its three years stays, without its words, while the name does; the rest go.
  for (const l of LEAVE) {
    const { rows } = await tx.query<LeaveRecord & { id: string }>(`SELECT id, ${l.record} FROM ${l.table} WHERE ${BY_PERSON}`, [personId])
    const stay = new Set(kept === null ? [] : rows.filter((r) => leaveRecordKept(r, how.today)).map((r) => r.id))
    await remove(ctx, personId, l, (await idsOf(tx, `SELECT id FROM ${l.table} WHERE ${BY_PERSON}`, personId, l.entity)).filter((id) => !stay.has(id)))
    await strip(ctx, l, [...stay])
  }

  // Their receipts and invoices (ADR 0390) are the pay records Revenue asks for, with their name and bank on them: kept while
  // their name is, and gone with it, files and all.
  if (kept === null) {
    const { rows: papers } = await tx.query<{ file_key: string; timesheet_id: string }>(`DELETE FROM timesheet_papers WHERE ${BY_BOOKING('timesheet_id')} RETURNING file_key, timesheet_id`, [personId])
    for (const p of papers) await queueFile(tx, p.file_key, true)
    await tx.query(`UPDATE changes SET data = data - 'papers' WHERE entity = 'timesheet' AND ${BY_BOOKING('entity_id')} AND op = 'put' AND data ? 'papers'`, [personId])
    for (const id of [...new Set(papers.map((p) => p.timesheet_id))].sort()) await emit(ctx, 'timesheet', id, await getTimesheet(tx, id))
  }

  for (const s of STRIPPED) await strip(ctx, s, await idsOf(tx, `SELECT id FROM ${s.table} WHERE ${s.theirs ?? BY_PERSON}`, personId))

  // Their own row, and every earlier copy of it, as erasing leaves it. A new link secret matches no old link or feed address.
  const after = erasedPerson(before, kept !== null)
  const values: Record<string, unknown> = {}
  for (const [field, column] of Object.entries(PERSON_COLUMNS)) values[column] = after[field as keyof typeof PERSON_COLUMNS]
  values.skills = JSON.stringify(after.skills)
  values.skill_grades = JSON.stringify(after.skillGrades ?? {})
  values.other_emails = JSON.stringify(after.otherEmails ?? [])
  values.certificates = JSON.stringify(after.certificates)
  values.link_token = `erased-${randomBytes(18).toString('base64url')}`
  // The phones their link remembered, any code waiting, and when codes and the link were sent (ADR 0114): of a link that no longer opens.
  await tx.query(`DELETE FROM link_devices WHERE person_id = $1`, [personId])
  await tx.query(`DELETE FROM link_code_events WHERE person_id = $1`, [personId])
  await tx.query(`DELETE FROM link_codes WHERE person_id = $1`, [personId])
  await tx.query(`DELETE FROM link_lost WHERE person_id = $1`, [personId])
  // Where they were signed in with a code, and any code waiting (ADR 0312).
  await tx.query(`DELETE FROM crew_sessions WHERE person_id = $1`, [personId])
  await tx.query(`DELETE FROM crew_sign_in_codes WHERE person_id = $1`, [personId])
  // What went to them on WhatsApp (ADR 0125), with the number it went to.
  await tx.query(`DELETE FROM whatsapp_messages WHERE person_id = $1`, [personId])
  // What went to their phone (ADR 0267), with the words it said.
  await tx.query(`DELETE FROM push_sent WHERE person_id = $1`, [personId])
  // The phones they had their calls sent to, and what each said (ADR 0345).
  await tx.query(`DELETE FROM push_devices WHERE person_id = $1`, [personId])
  await tx.query(`DELETE FROM day_cards WHERE person_id = $1`, [personId])
  Object.assign(values, { company_name: null, company_vat_number: null, company_cro_number: null, trades_as: null, vat_registered: null })
  // Their photo (ADR 0065): its file went on the list of files to delete with their documents' (queueFilesOf).
  Object.assign(values, { photo_key: null, photo_type: null, photo_bytes: null, photo_at: null })
  const columns = Object.keys(values)
  await tx.query(`UPDATE people SET ${columns.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`, [personId, ...columns.map((c) => values[c])])
  await tx.query(`UPDATE changes SET data = $2 WHERE entity = 'person' AND entity_id = $1 AND op = 'put'`, [personId, JSON.stringify(after)])
  await emit(ctx, 'person', personId, after)
  // The copies of those they were combined with held the same details, and nothing reads them now but the history, which reads the name as it is.
  if (merged.length)
    await tx.query(`UPDATE changes SET data = jsonb_set($2::jsonb, '{id}', to_jsonb(entity_id)) WHERE entity = 'person' AND entity_id = ANY($1::text[]) AND op = 'put'`, [merged, JSON.stringify(after)])

  for (const userId of await accountsOf(tx, details.emails)) await eraseAccount(ctx, userId)
  await forgetTellTo(ctx, details.emails)
  await forgetCopies(ctx, details.emails)
  details.phones.push(...(await forgetInSettings(ctx, personId, details.phones)))
  const name = kept === null && before.name !== ERASED_NAME ? before.name : undefined
  for (const id of [personId, ...merged]) await stripHistory(tx, id, records, nameNow, { name: id === personId ? name : undefined, ...details })
  await cleanReports(tx, [personId, ...merged], { name, ...details })
  return erasure
}

/**
 * The bugs and ideas they sent about the app stay (ADR 0317): what they say is about the app. What the words say of
 * whoever wrote them does not (ADR 0388): their name reads "Erased person" once it goes, as it does beside the report,
 * and their emails and phones go, however they typed them.
 */
async function cleanReports(tx: Queryable, ids: readonly string[], details: TheirDetails) {
  const { rows } = await tx.query<{ id: string; what: string }>(`SELECT id, what FROM app_reports WHERE person_id = ANY($1::text[])`, [ids])
  for (const r of rows) {
    const what = withoutTheirs(r.what, details)
    if (what !== r.what) await tx.query(`UPDATE app_reports SET what = $2 WHERE id = $1`, [r.id, what])
  }
}

interface TheirDetails {
  /** Their name, once it goes; nothing while it is kept. */
  name?: string
  emails: readonly string[]
  phones: readonly string[]
}

/** Spaces, dots, dashes and brackets, as people put between the digits of a phone number. */
const BETWEEN_DIGITS = '[\\s().-]*'

/**
 * A phone as people type it in a sentence: with its country code, after a + or 00 or neither, or as dialled at home
 * with a 0 in the code's place, and with anything people put between the digits. As a whole number: never part of a
 * longer one.
 */
function typedPhone(phone: string): RegExp | undefined {
  const digits = phoneDigits(phone)
  if (digits.length < 7) return undefined
  const spaced = (d: string) => d.split('').join(BETWEEN_DIGITS)
  const forms = [`(?:(?:\\+|00)${BETWEEN_DIGITS})?${spaced(digits)}`]
  const code = DIAL_CODES.map(([c]) => c)
    .filter((c) => digits.startsWith(c) && digits.length - c.length >= 6)
    .sort((a, b) => b.length - a.length)[0]
  if (code) forms.push(`\\(?0\\)?${BETWEEN_DIGITS}${spaced(digits.slice(code.length))}`)
  return new RegExp(`(?<![0-9+])(?:${forms.join('|')})(?![0-9])`, 'g')
}

/** Words someone typed, less what they say of who typed them. Exported for its test. */
export function withoutTheirs(words: string, d: TheirDetails): string {
  let out = words
  // Their name as a whole name, in any case and with any space between its words: "Mary Kelly" is not in "Mary Kelly-Byrne".
  if (d.name?.trim()) {
    const name = d.name.trim().split(/\s+/).map(literally).join('\\s+')
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}'’-])${name}(?![\\p{L}\\p{N}-]|['’](?!s(?![\\p{L}\\p{N}]))[\\p{L}\\p{N}])`, 'giu'), ERASED_NAME)
  }
  for (const email of d.emails) {
    if (!email.trim()) continue
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}._%+-])${literally(email.trim())}(?![\\p{L}\\p{N}_%+-]|\\.[\\p{L}\\p{N}])`, 'giu'), '')
  }
  for (const phone of d.phones) {
    const typed = typedPhone(phone)
    if (typed) out = out.replace(typed, '')
  }
  return out
}

/**
 * Everyone made part of them (ADR 0055), by the links kept for them, and
 * by the history, which still says so after a new link stopped the old ones.
 */
async function mergedInto(tx: Queryable, personId: string): Promise<string[]> {
  const { rows } = await tx.query<{ id: string }>(
    `SELECT from_id AS id FROM person_merges WHERE into_id = $1
     UNION SELECT jsonb_array_elements_text(args->'from') FROM mutations WHERE name = 'person.merge' AND status = 'applied' AND args->>'id' = $1`,
    [personId]
  )
  return rows.map((r) => r.id).filter((id) => id !== personId).sort()
}

/** Ids from a query on the person's id, and, given an entity, every id of theirs in the change feed, including records since removed. */
async function idsOf(tx: Queryable, sql: string, personId: string, entity?: EntityName): Promise<string[]> {
  const { rows } = await tx.query<{ id: string }>(sql, [personId])
  const ids = new Set(rows.map((r) => r.id))
  if (entity) {
    const { rows: copies } = await tx.query<{ id: string }>(`SELECT DISTINCT entity_id AS id FROM changes WHERE entity = $1 AND data->>'personId' = $2`, [entity, personId])
    for (const r of copies) ids.add(r.id)
  }
  return [...ids]
}

/**
 * Records of theirs deleted, and every earlier copy of them in the change
 * feed made a deletion, so a new device's first sync finds none. `ids`
 * holds the feed's copies as well as the rows still here.
 */
async function remove(ctx: Ctx, personId: string, place: { table: string; entity: EntityName; theirs?: string }, ids: string[]) {
  if (!ids.length) return
  const { table, entity } = place
  const { rows } = await ctx.tx.query<{ id: string }>(`DELETE FROM ${table} WHERE ${place.theirs ?? BY_PERSON} AND id = ANY($2::text[]) RETURNING id`, [personId, ids])
  await ctx.tx.query(`UPDATE changes SET op = 'delete', data = NULL WHERE entity = $1 AND entity_id = ANY($2::text[])`, [entity, ids])
  for (const { id } of rows) await emitRemoved(ctx, entity, id)
}

/** Records kept without what was written in them, in the rows and in every earlier copy in the change feed; devices are sent each one that changed. */
async function strip(ctx: Ctx, s: Stripped, ids: string[]) {
  if (!ids.length) return
  const cols = Object.keys(s.clear)
  const { rows } = await ctx.tx.query<{ id: string }>(
    `UPDATE ${s.table} SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}
      WHERE id = ANY($1::text[]) AND (${cols.map((c, i) => `${c} IS DISTINCT FROM $${i + 2}`).join(' OR ')}) RETURNING id`,
    [ids, ...cols.map((c) => s.clear[c])]
  )
  await ctx.tx.query(`UPDATE changes SET data = data || $3::jsonb WHERE entity = $1 AND entity_id = ANY($2::text[]) AND op = 'put'`, [s.entity, ids, JSON.stringify(s.fields)])
  for (const { id } of rows) await emit(ctx, s.entity, id, await s.read(ctx.tx, id))
}

/**
 * Every email address and phone number on their record, now or in an
 * earlier copy, so one they changed goes too and finds an account made
 * with it. One someone else in the app still has is left out: it is
 * theirs as well (a shared number, or a second record for the same
 * person), so their history and their sign-in keep it.
 */
async function detailsOf(tx: Queryable, personId: string, merged: readonly string[] = []): Promise<{ emails: string[]; phones: string[] }> {
  const { rows } = await tx.query<{ email: string | null; phone: string | null }>(
    `SELECT data->>'email' AS email, data->>'phone' AS phone FROM changes WHERE entity = 'person' AND entity_id = ANY($2::text[]) AND op = 'put'
     UNION SELECT jsonb_array_elements_text(data->'otherEmails'), NULL FROM changes WHERE entity = 'person' AND entity_id = ANY($2::text[]) AND op = 'put' AND jsonb_typeof(data->'otherEmails') = 'array'
     UNION SELECT email, phone FROM people WHERE id = $1
     UNION SELECT jsonb_array_elements_text(other_emails), NULL FROM people WHERE id = $1`,
    [personId, [personId, ...merged]]
  )
  const { rows: others } = await tx.query<{ email: string | null; phone: string | null; other_emails: string[] }>(`SELECT email, phone, other_emails FROM people WHERE id <> $1`, [personId])
  const address = (e: string | null) => e?.trim().toLowerCase() ?? ''
  const shared = { emails: new Set(others.flatMap((o) => [address(o.email), ...(o.other_emails ?? [])])), phones: new Set(others.map((o) => phoneDigits(o.phone))) }
  const emails = rows.map((r) => address(r.email)).filter((e) => e && !shared.emails.has(e))
  const phones = rows.map((r) => r.phone?.trim() ?? '').filter((p) => p && !shared.phones.has(phoneDigits(p)))
  return { emails: [...new Set(emails)], phones: [...new Set(phones)] }
}

/** Their staff accounts: any that signs in with one of their addresses. */
async function accountsOf(tx: Queryable, emails: string[]): Promise<string[]> {
  if (!emails.length) return []
  const { rows } = await tx.query<{ id: string }>(`SELECT id FROM users WHERE lower(trim(email)) = ANY($1::text[]) ORDER BY id`, [emails])
  return rows.map((r) => r.id)
}

/**
 * A staff account of theirs: every session ended, so their devices are
 * signed out at once; the name the history shows becomes "Erased person",
 * even while their name is kept with their timesheets or leave, which
 * need it only on their person; the email, picture and Google id go, and
 * it is switched off, so signing in again with Google starts a new
 * account rather than this one.
 */
async function eraseAccount(ctx: Ctx, userId: string) {
  const { tx } = ctx
  const { rows } = await tx.query<{ name: string }>(`SELECT name FROM users WHERE id = $1`, [userId])
  const was = rows[0]
  if (!was) return
  await tx.query(`DELETE FROM sessions WHERE user_id = $1`, [userId])
  // The screens they opened (ADR 0215) are about how they worked, and go with the account.
  await tx.query(`DELETE FROM use_screens WHERE user_id = $1`, [userId])
  // And the trophies they were shown (ADR 0225).
  await tx.query(`DELETE FROM achievements_seen WHERE user_id = $1`, [userId])
  // And their best scores at the hidden games (ADR 0237).
  await tx.query(`DELETE FROM game_scores WHERE user_id = $1`, [userId])
  // And the phones it had the app on (ADR 0267).
  await tx.query(`DELETE FROM push_devices WHERE user_id = $1`, [userId])
  await tx.query(`UPDATE users SET name = $2, email = '', picture = NULL, google_sub = 'erased:' || id, disabled = true WHERE id = $1`, [userId, ERASED_NAME])
  // The calendar connection names who connected it, by the account's name: devices are sent it again, and its earlier copies lose it.
  if (was.name !== ERASED_NAME) {
    await tx.query(`UPDATE changes SET data = jsonb_set(data, '{connectedBy}', to_jsonb($2::text)) WHERE entity = 'calendarLink' AND op = 'put' AND data->>'connectedBy' = $1`, [
      was.name,
      ERASED_NAME,
    ])
    const link = await readLink(tx)
    if (link?.connectedBy === userId) await emit(ctx, 'calendarLink', CALENDAR_LINK_ID, linkEntity(link))
    // What they sent a client, or said of a job's money, likewise.
    for (const s of SIGNED) {
      const ids = await idsOf(tx, s.ids, userId)
      if (!ids.length) continue
      await tx.query(`UPDATE changes SET data = replace(data::text, $3, $4)::jsonb WHERE entity = $1 AND entity_id = ANY($2::text[]) AND op = 'put'`, [
        s.entity,
        ids,
        `"by": ${JSON.stringify(was.name)}`,
        `"by": ${JSON.stringify(ERASED_NAME)}`,
      ])
      const now: { id: string; data: unknown }[] = []
      for (const id of ids) {
        const data = await s.read(tx, id)
        if (data) now.push({ id, data })
      }
      await emitAll(ctx, s.entity, now)
    }
  }
}

/**
 * What they had a copy of when it went to a client: a quote (ADR 0101), a damage statement (ADR 0252). What was sent, and to
 * which client, is the business's record and stays; their address on it goes, from every device too.
 */
async function forgetCopies(ctx: Ctx, emails: readonly string[]) {
  const { tx } = ctx
  const theirs = (a: string) => `lower(trim(${a})) = ANY($1::text[])`
  await tx.query(`UPDATE damage_emails SET copy_to = NULL WHERE ${theirs('copy_to')}`, [emails])
  const { rows } = await tx.query<{ id: string }>(
    `UPDATE quote_emails SET cc_addresses = ARRAY(SELECT a FROM unnest(cc_addresses) a WHERE NOT ${theirs('a')}), copy_to = CASE WHEN ${theirs('copy_to')} THEN NULL ELSE copy_to END
      WHERE EXISTS (SELECT 1 FROM unnest(cc_addresses || copy_to) a WHERE ${theirs('a')}) RETURNING id`,
    [emails]
  )
  for (const { id } of rows) {
    const email = (await getQuoteEmail(tx, id))!
    // Who had a copy never changes once it's sent, so every copy of the record says the same.
    await tx.query(`UPDATE changes SET data = data || $2::jsonb WHERE entity = 'quoteEmail' AND entity_id = $1 AND op = 'put'`, [id, JSON.stringify({ copyTo: email.copyTo, cc: email.cc })])
    await emit(ctx, 'quoteEmail', id, email)
  }
}

/**
 * Their address among those telling crew what happens next is being tried on (ADR 0153) goes from the list; with none
 * left there, it's off, as it can't be tried on nobody.
 */
async function forgetTellTo(ctx: Ctx, emails: string[]) {
  const link = await readLink(ctx.tx)
  const theirs = (e: string) => emails.includes(e.trim().toLowerCase())
  if (!link?.tellTo.some(theirs)) return
  const tellTo = link.tellTo.filter((e) => !theirs(e))
  await saveLink(ctx, { tellTo, ...(link.tell === 'test' && !tellTo.length ? { tell: 'off' as const } : {}) })
}

/** A regular expression that matches the text exactly, whatever is in it. */
const literally = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** As the text sits inside JSON, so it can be found in a stored record. */
const inJson = (s: string) => JSON.stringify(s).slice(1, -1)
/**
 * A name as a whole name: not inside a longer word or a double-barrelled
 * name ("Mary Kelly" in "Mary Kelly-Byrne"), nor after an O' ("Brien
 * Smith" in "Seán Ó'Brien Smith"), but with an 's after it ("Ciara's").
 */
const wholeName = (name: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}'’-])${literally(inJson(name))}(?![\\p{L}\\p{N}-]|['’](?!s(?![\\p{L}\\p{N}]))[\\p{L}\\p{N}])`, 'gu')
/** An address as a whole address, for the database: "dan@gmail.com" is not in "jordan@gmail.com" or "dan@gmail.com.au". */
const wholeEmail = (email: string) => `(?<![[:alnum:]._%+-])${literally(inJson(email))}(?![[:alnum:]_%+-]|\\.[[:alnum:]])`
/** A number as a whole number, for the database: "000000" is not in a day rate of 1000000. */
const wholePhone = (phone: string) => `(?<![0-9])${literally(inJson(phone))}(?![0-9])`

/**
 * The history (ADR 0006), and anything else stored as text that held
 * their details. Each command about them keeps only what the rules in
 * PERSON_COMMANDS keep. A refusal that named them names "Erased person"
 * (refusals are written by the server from the person's name, so it
 * appears exactly; as a whole word, so "Al" never touches "Already").
 * Their email and phone go from every stored command and refusal, and
 * from earlier copies of the calendar connection, which named the account
 * it was made with, and of the WhatsApp switch, which listed who it was
 * tried on; the company's own details stay, whose number may be one of
 * its people's. Their link's device goes from the answers they made on it.
 */
async function stripHistory(
  tx: Queryable,
  personId: string,
  records: Record<PersonRecord, string[]>,
  nameNow: string,
  details: { name?: string; emails: string[]; phones: string[] }
) {
  for (const [command, rule] of Object.entries(PERSON_COMMANDS)) {
    const ids = rule.names.via ? records[rule.names.via] : [personId]
    if (!ids.length) continue
    const { rows } = await tx.query<{ id: string; args: unknown }>(`SELECT id, args FROM mutations WHERE name = $1 AND args->>$2::text = ANY($3::text[])`, [
      command,
      rule.names.field,
      ids,
    ])
    for (const r of rows) {
      const kept = keptArgs(command as CommandName, r.args, nameNow)
      if (JSON.stringify(kept) !== JSON.stringify(r.args)) await tx.query(`UPDATE mutations SET args = $2 WHERE id = $1`, [r.id, JSON.stringify(kept)])
    }
  }
  if (details.name) {
    // Matched here rather than by the database, whose idea of a letter depends on its locale: "Mhurchú" ends in one.
    const word = wholeName(details.name)
    const { rows } = await tx.query<{ id: string; result: string }>(`SELECT id, result::text AS result FROM mutations WHERE status = 'rejected' AND strpos(result::text, $1) > 0`, [
      inJson(details.name),
    ])
    for (const r of rows) {
      const result = r.result.replace(word, inJson(ERASED_NAME))
      if (result !== r.result) await tx.query(`UPDATE mutations SET result = $2::jsonb WHERE id = $1`, [r.id, result])
    }
  }
  for (const found of [...details.emails.map(wholeEmail), ...details.phones.map(wholePhone)]) {
    await tx.query(
      `UPDATE mutations SET args = regexp_replace(args::text, $1, '', 'gi')::jsonb, result = regexp_replace(result::text, $1, '', 'gi')::jsonb
        WHERE args::text ~* $1 OR result::text ~* $1`,
      [found]
    )
    await tx.query(
      `UPDATE changes SET data = regexp_replace(data::text, $1, '', 'gi')::jsonb WHERE (entity = 'calendarLink' OR (entity = 'setting' AND entity_id = $2)) AND op = 'put' AND data::text ~* $1`,
      [found, WHATSAPP_SETTING_ID]
    )
  }
  await tx.query(`UPDATE mutations SET device = NULL WHERE client_id = ANY($1::text[])`, [[`link:${personId}`, `calendar:${personId}`, `whatsapp:${personId}`]])
}
