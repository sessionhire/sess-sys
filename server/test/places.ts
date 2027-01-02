import { QUOTE_SETTINGS_ID, siteTimeId, TODO_SETTING_ID, voteId, type EntityName, type FlyContent } from '@sh/shared'
import { linkHash } from '../src/crew/link-check.ts'
import type { Db } from '../src/db.ts'
import { ident } from '../src/tables.ts'

/**
 * Every place in the database that names a person, an account or a job, asked of the database rather than kept as a list, and
 * a row in each that names one person. For the tests that combining two people moves them all (ADR 0305), and that the file
 * someone downloads of what's kept on them has them all (ADR 0308).
 */

/** The columns that say one: those with a foreign key to it, and those named for it without one (another system's own ids are numbers). */
export async function saying(db: Db, table: 'people' | 'projects' | 'users' | 'models', named: string): Promise<string[]> {
  const { rows } = await db.query<{ at: string }>(
    `SELECT c.conrelid::regclass::text || '.' || a.attname AS at
       FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
      WHERE c.contype = 'f' AND c.confrelid = $1::regclass
     UNION
     SELECT table_name || '.' || column_name FROM information_schema.columns WHERE table_schema = current_schema() AND data_type = 'text' AND column_name ~ $2
     ORDER BY 1`,
    [table, named],
  )
  return rows.map((r) => r.at)
}
/** What a column that names a person is called, where it has no foreign key. */
export const NAMES_A_PERSON = '(^|_)person_id$|^contact_id$|^from_id$'

export type Values = Record<string, unknown>
/** A row in a table, and the record devices know it as, if they do. */
export type Kept = [table: string, values: Values, entity?: EntityName, id?: string]

/** Puts each row in, with a copy on devices that names whoever is going, as one from before would. */
export async function put(db: Db, gone: string, rows: readonly Kept[]) {
  for (const [table, values, entity, id] of rows) {
    const keys = Object.keys(values)
    await db.query(`INSERT INTO ${ident(table)} (${keys.map(ident).join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(values))
    if (entity) await stale(db, entity, (id ?? values.id) as string, gone)
  }
}
const stale = (db: Db, entity: EntityName, id: string, gone: string) =>
  db.query(`INSERT INTO changes (entity, entity_id, op, data) VALUES ($1, $2, 'put', $3)`, [entity, id, JSON.stringify({ id, was: gone })])

export const AT = '2030-01-05T09:00:00.000Z'
export const LATER = '2030-01-06T09:00:00.000Z'
export const DAY = '2031-03-04'
export const NEXT = '2031-03-05'
export const jobRow = (id: string, name: string): Values => ({ id, name, status: 'confirmed' })
export const callRow = (id: string, job: string, phase: string): Values => ({ id, project: job, role: 'Audio tech', start_day: DAY, end_day: NEXT, needed: 2, status: 'open', project_id: job, phase_id: phase })
export const model: Kept = ['models', { id: 'sm58', name: 'SM58', department: 'audio', tracking: 'bulk' }]

export const hang: FlyContent = { name: 'Main left', design: 'Plot v1', box: 'J', boxes: ['J8'], splays: [], frame: '', frameAngle: 0, top: 9, bottom: 8, weightKg: 125, points: [], note: '' }

/** Someone with a row in every place that names a person, beside Aoife Byrne, who has the same name and shares some of the work. Their link is `gone-link`, hers `aoife-link`. */
export const everythingOf = (gone: string): Kept[] => [
  ['people', { id: 'aoife', kind: 'freelancer', name: 'Aoife Byrne', link_token: 'aoife-link' }],
  ['people', { id: gone, kind: 'freelancer', name: 'Aoife Byrne', link_token: 'gone-link', whatsapp_off: true }],
  ['projects', jobRow('gala', 'Gala')],
  ['projects', jobRow('ball', 'Ball')],
  ['phases', { id: 'show', project_id: 'gala', name: 'Show', start_day: DAY, end_day: NEXT, contact_id: gone }, 'phase'],
  ['crew_calls', callRow('c1', 'gala', 'show')],
  ['crew_calls', callRow('c2', 'gala', 'show')],
  // Both were booked on the one call, and the one that goes on another too.
  ['offers', { id: 'first', call_id: 'c1', person_id: 'aoife', status: 'confirmed', days: `["${DAY}"]` }],
  ['offers', { id: 'second', call_id: 'c1', person_id: gone, status: 'confirmed', days: `["${DAY}","${NEXT}"]` }, 'offer'],
  ['offers', { id: 'own', call_id: 'c2', person_id: gone, status: 'confirmed', days: `["${DAY}"]` }, 'offer'],
  ['running_late', { id: 'late', person_id: gone, offer_id: 'own', call_id: 'c2', day: DAY, said_at: AT }, 'runningLate'],
  ['site_times', { id: siteTimeId('first', DAY), offer_id: 'first', day: DAY, arrived: '07:55', by_person: 'aoife' }],
  ['site_times', { id: siteTimeId('second', DAY), offer_id: 'second', day: DAY, arrived: '08:10', left: '18:00', by_person: gone }, 'siteTime'],
  ['site_times', { id: siteTimeId('second', NEXT), offer_id: 'second', day: NEXT, arrived: '09:00', by_person: gone }, 'siteTime'],
  ['site_times', { id: siteTimeId('own', DAY), offer_id: 'own', day: DAY, left: '23:30', by_person: gone }, 'siteTime'],
  ['unavailability', { id: 'away', person_id: gone, start_day: DAY, end_day: DAY, source: 'ops' }, 'unavailability'],
  ['documents', { id: 'card', person_id: gone, kind: 'safe-pass', title: '', sent_via: 'office', sent_at: AT }, 'document'],
  ['leave_requests', { id: 'leave', person_id: gone, type: 'annual', start_day: DAY, end_day: DAY, days: 1, status: 'approved', decided_by: gone }, 'leaveRequest'],
  ['leave_allowances', { id: `${gone}-2031`, person_id: gone, year: 2031, days: 21 }, 'leaveAllowance'],
  ['lieu_entries', { id: 'lieu', person_id: gone, day: DAY, days: 1, status: 'approved', decided_by: gone }, 'lieuEntry'],
  ['places', { id: 'bay', name: 'Bay 4' }],
  ['counts', { id: 'count', place_id: 'bay', started_at: AT, finished_at: AT, summary: '{}', counted_by: gone }, 'count'],
  ['count_starts', { id: 'counting', place_id: 'bay', started_at: AT, counted_by: gone }, 'countStart'],
  model,
  ['load_outs', { id: 'gala.loadout', project_id: 'gala', pieces: 4, by_person: gone }, 'loadOut'],
  ['consumable_uses', { id: 'tape', project_id: 'gala', model_id: 'sm58', qty: 2, by_person: gone }, 'consumableUse'],
  // Both had the fly sheet open, and the one that goes had the later version of it.
  ['fly_sheets', { id: 'hang', project_id: 'gala', content: JSON.stringify(hang), issued: JSON.stringify({ sheet: hang, rows: [], changes: [] }), issued_version: 2, issued_at: AT, issued_by: gone }, 'flySheet'],
  ['fly_sheet_ticks', { sheet_id: 'hang', line: 'b1', ticked: true, version: 2, by_person: gone, at: AT }],
  ['fly_sheet_opened', { sheet_id: 'hang', person_id: 'aoife', version: 1, at: AT }],
  ['fly_sheet_opened', { sheet_id: 'hang', person_id: gone, version: 2, at: LATER }],
  ['vehicles', { id: 'van', name: 'Crafter', kind: 'van' }],
  ['vehicle_bookings', { id: 'drive', vehicle_id: 'van', project_id: 'gala', start_day: DAY, end_day: DAY, driver_id: gone }, 'vehicleBooking'],
  ['job_steps', { id: 'gala.quote', project_id: 'gala', step: 'quote', owner_id: gone, done_at: AT, done_by: gone }, 'jobStep'],
  ['tasks', { id: 'fix', kind: 'hand', title: 'Fix the flight case', owner_id: gone, made_by: gone, done_at: AT, done_by: gone, dismissed_at: AT, dismissed_by: gone }, 'task'],
  // A certificate's task Aoife said not to ask about, which is kept under the other's id.
  ['tasks', { id: `cert.${gone}.safe-pass.2031-01-01`, kind: 'auto', dismissed_at: AT, dismissed_by: 'aoife' }, 'task'],
  ['tasks', { id: `debrief.gala.${gone}`, kind: 'auto', plan_on: DAY }, 'task'],
  ['purchase_requests', { id: 'spare', title: 'Spare truss', asked_on: DAY, asked_by: gone }, 'purchaseRequest'],
  ['purchase_requests', { id: 'cable', title: 'Cable', asked_on: DAY }],
  ['purchase_votes', { id: voteId('spare', gone), request_id: 'spare', person_id: gone }, 'purchaseVote'],
  ['purchase_votes', { id: voteId('cable', 'aoife'), request_id: 'cable', person_id: 'aoife' }],
  ['purchase_votes', { id: voteId('cable', gone), request_id: 'cable', person_id: gone }, 'purchaseVote'],
  ['app_reports', { id: 'bug', kind: 'bug', what: 'The map is blank.', person_id: gone }],
  ['games_first', { id: 'first', game: 'focus', role: 'freelancer', person_id: gone }],
  ['person_game_scores', { person_id: 'aoife', game: 'van', best: 900 }],
  ['person_game_scores', { person_id: gone, game: 'van', best: 3010 }],
  ['person_game_scores', { person_id: gone, game: 'focus', best: 40 }],
  ['people_off_board', { person_id: gone }],
  ['use_screens', { who: 'link', person_id: gone, screen: '/f/:token' }],
  ['app_report_shots', { id: 'shot', report_id: 'bug', place: 0, file_key: 'documents/shot', file_type: 'png', file_bytes: 1 }],
  ['job_photos', { id: 'photo', project_id: 'gala', file_key: 'k1', thumb_key: 't1', width: 1, height: 1, bytes: 1, added_at: AT, added_by: gone }, 'jobPhoto'],
  // Each said how Gala went; only the one that goes said how Ball did.
  ['debriefs', { id: 'gala-kept', project_id: 'gala', by_person: 'aoife', wrong: 'The lift was small.', venue: 'Load in at the back.', saved_at: LATER }],
  ['debriefs', { id: 'gala-gone', project_id: 'gala', by_person: gone, wrong: 'Parking was tight.', venue: 'Load in at the back.', saved_at: AT }, 'debrief'],
  ['debriefs', { id: 'ball-gone', project_id: 'ball', by_person: gone, unused: 'Two spare desks.', saved_at: AT }, 'debrief'],
  ['own_calendars', { id: gone, person_id: gone, address: 'https://calendar.example/a.ics', added_by: 'office', until_day: NEXT }, 'ownCalendar'],
  ['payment_details', { person_id: gone, sealed: 'sealed' }],
  ['identity_details', { person_id: gone, sealed: 'sealed' }],
  ['applicant_emails', { id: 'taken', kind: 'taken', person_id: gone, state: 'queued' }],
  ['push_sent', { id: 'told', person_id: gone, state: 'sent' }],
  ['push_devices', { token: 'secret-crew-token', person_id: gone, crew_session: 'signed-in' }],
  ['day_cards', { id: siteTimeId('own', DAY), offer_id: 'own', person_id: gone, day: DAY, state: 'over', card: '{"job":"Ball","call":"07:30"}' }],
  ['person_merges', { from_id: 'older', into_id: gone, link_token: 'older-link' }],
  ['whatsapp_messages', { id: 'said', person_id: gone, kind: 'offer', to_number: '+353871234567', state: 'sent', offer_id: 'second' }],
  // Two of the job's days in Google Calendar: both are on the first, and only the one that goes is on the second.
  ['calendar_days', { id: `show.${DAY}`, phase_id: 'show', project_id: 'gala', day: DAY, calendar_id: 'jobs', event_id: 'e1', state: 'on', title: 'Gala' }, 'calendarDay'],
  ['calendar_days', { id: `show.${NEXT}`, phase_id: 'show', project_id: 'gala', day: NEXT, calendar_id: 'jobs', event_id: 'e2', state: 'on', title: 'Gala' }, 'calendarDay'],
  ['calendar_guests', { day_id: `show.${DAY}`, person_id: 'aoife', offer_id: 'first', email: 'a@example.com', response: 'accepted' }],
  ['calendar_guests', { day_id: `show.${DAY}`, person_id: gone, offer_id: 'own', email: 'b@example.com', response: 'needsAction' }],
  ['calendar_guests', { day_id: `show.${NEXT}`, person_id: gone, offer_id: 'second', email: 'b@example.com', response: 'accepted' }],
  ['link_devices', { id: 'phone', person_id: gone, link_hash: linkHash('gone-link'), secret_hash: 's1', seen: true }],
  ['link_devices', { id: 'old-phone', person_id: gone, link_hash: linkHash('a link since replaced'), secret_hash: 's2', seen: true }],
  ['link_code_events', { person_id: gone, link_hash: linkHash('gone-link'), kind: 'sent' }],
  ['link_codes', { person_id: gone, link_hash: linkHash('gone-link'), code_hash: 'c', expires_at: AT }],
  ['link_lost', { person_id: gone, sent_at: AT }],
  ['crew_sessions', { id: 'signed-in', person_id: gone, email: 'b@example.com', expires_at: '2032-01-01T00:00:00.000Z' }],
  ['crew_sign_in_codes', { person_id: gone, email: 'b@example.com', code_hash: 'c', expires_at: AT }],
  // Lists of people inside a setting, which no column names: who is copied in on every quote email, and whose working day differs.
  ['quote_settings', { id: QUOTE_SETTINGS_ID, quote_cc: `{${gone},aoife}` }, 'quoteSettings'],
  ['settings', { id: TODO_SETTING_ID, work_day: JSON.stringify({ minutes: 480, people: { [gone]: 240 } }) }, 'setting'],
]
