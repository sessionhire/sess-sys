import { newId, siteTimeId, voteId, type CommandInput, type CommandName, type Debrief, type EntityName, type LoadOut, type MutationResult, type Person, type SiteTime, type Task } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { linkHash } from '../src/crew/link-check.ts'
import { PERSON_LEFT, PERSON_MOVED } from '../src/crew/merge.ts'
import { pgliteDb, type Db } from '../src/db.ts'
import { JOB_LEFT, JOB_MOVED } from '../src/projects/merge.ts'
import { ident, tablesInOrder } from '../src/tables.ts'

/**
 * Combining two people, or two jobs, leaves nothing behind (ADR 0305). Every column in the database that says a person or a
 * job is in a list of what moves, or in the short one of what is left and why, so a table made later can't be forgotten.
 * Then it's done, with a row in every one of those places that names the one going: afterwards nothing on the server names
 * it but the history, and no device is left with a copy that does.
 */

let cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn()
  cleanup = []
})

async function server() {
  const db = await pgliteDb()
  const app = await buildApp({ db })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  return { app, db }
}

async function send<N extends CommandName>(app: FastifyInstance, name: N, args: CommandInput<N>) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/sync/push',
    payload: { clientId: 'office-laptop', mutations: [{ id: newId(), name, args, createdAt: new Date().toISOString() }] },
  })
  const r = res.json().results[0] as MutationResult
  expect(r.status, JSON.stringify(r)).toBe('applied')
}

/** The columns that say a person or a job: those with a foreign key to it, and those named for it without one (another system's own ids are numbers). */
async function saying(db: Db, table: 'people' | 'projects', named: string): Promise<string[]> {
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

type Values = Record<string, unknown>
/** A row in a table, and the record devices know it as, if they do. */
type Kept = [table: string, values: Values, entity?: EntityName, id?: string]

/** Puts each row in, with a copy on devices that names whoever is going, as one from before would. */
async function put(db: Db, gone: string, rows: readonly Kept[]) {
  for (const [table, values, entity, id] of rows) {
    const keys = Object.keys(values)
    await db.query(`INSERT INTO ${ident(table)} (${keys.map(ident).join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(values))
    if (entity) await stale(db, entity, (id ?? values.id) as string, gone)
  }
}
const stale = (db: Db, entity: EntityName, id: string, gone: string) =>
  db.query(`INSERT INTO changes (entity, entity_id, op, data) VALUES ($1, $2, 'put', $3)`, [entity, id, JSON.stringify({ id, was: gone })])

/** How many rows name them in each of these places. */
async function naming(db: Db, places: readonly string[], who: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  for (const p of places) {
    const [table, column] = p.split('.') as [string, string]
    const { rows } = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${ident(table)} WHERE ${ident(column)} = $1`, [who])
    out[p] = rows[0]!.n
  }
  return out
}

/** Every table with a row that has this anywhere in it: in a column, inside a list, or as part of an id. */
async function tablesWith(db: Db, text: string): Promise<string[]> {
  const out: string[] = []
  for (const t of await tablesInOrder(db)) {
    const { rows } = await db.query(`SELECT 1 FROM ${ident(t)} r WHERE strpos(row_to_json(r)::text, $1) > 0 LIMIT 1`, [text])
    if (rows.length) out.push(t)
  }
  return out.sort()
}

/** The records devices still have a copy of that names them. */
async function copiesWith(db: Db, text: string): Promise<string[]> {
  const { rows } = await db.query<{ at: string }>(
    `SELECT entity || ':' || entity_id AS at FROM (SELECT DISTINCT ON (entity, entity_id) * FROM changes ORDER BY entity, entity_id, seq DESC) c
      WHERE op = 'put' AND strpos(coalesce(data::text, '') || entity_id, $1) > 0 ORDER BY 1`,
    [text],
  )
  return rows.map((r) => r.at)
}

async function latest<T>(db: Db, entity: EntityName, id: string): Promise<T | undefined> {
  const { rows } = await db.query<{ op: string; data: T }>('SELECT op, data FROM changes WHERE entity = $1 AND entity_id = $2 ORDER BY seq DESC LIMIT 1', [entity, id])
  return rows[0]?.op === 'put' ? rows[0].data : undefined
}

const AT = '2030-01-05T09:00:00.000Z'
const LATER = '2030-01-06T09:00:00.000Z'
const DAY = '2031-03-04'
const NEXT = '2031-03-05'
const jobRow = (id: string, name: string): Values => ({ id, name, status: 'confirmed' })
const callRow = (id: string, job: string, phase: string): Values => ({ id, project: job, role: 'Audio tech', start_day: DAY, end_day: NEXT, needed: 2, status: 'open', project_id: job, phase_id: phase })
const model: Kept = ['models', { id: 'sm58', name: 'SM58', department: 'audio', tracking: 'bulk' }]

describe('combining two people', () => {
  it('has a way for every place in the database that says a person', async () => {
    const { db } = await server()
    const places = await saying(db, 'people', '(^|_)person_id$|^contact_id$|^from_id$')
    expect(places.filter((p) => !PERSON_MOVED.includes(p) && !(p in PERSON_LEFT)), 'Say how these move in server/src/crew/merge.ts').toEqual([])
    // And nothing listed that has gone since, or twice.
    expect([...PERSON_MOVED, ...Object.keys(PERSON_LEFT)].filter((p) => !places.includes(p))).toEqual([])
    expect(new Set(PERSON_MOVED).size).toBe(PERSON_MOVED.length)
  })

  it('moves everything the one that goes had, and leaves nothing naming them', async () => {
    const { app, db } = await server()
    const gone = 'gone-4d1c'
    const aoife = { kind: 'freelancer', name: 'Aoife Byrne' }
    await put(db, gone, [
      ['people', { id: 'aoife', ...aoife, link_token: 'aoife-link' }],
      ['people', { id: gone, ...aoife, link_token: 'gone-link', whatsapp_off: true }],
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
      ['vehicles', { id: 'van', name: 'Crafter', kind: 'van' }],
      ['vehicle_bookings', { id: 'drive', vehicle_id: 'van', project_id: 'gala', start_day: DAY, end_day: DAY, driver_id: gone }, 'vehicleBooking'],
      ['job_steps', { id: 'gala.quote', project_id: 'gala', step: 'quote', owner_id: gone, done_at: AT, done_by: gone }, 'jobStep'],
      ['tasks', { id: 'fix', kind: 'hand', title: 'Fix the flight case', owner_id: gone, made_by: gone, done_at: AT, done_by: gone, dismissed_at: AT, dismissed_by: gone }, 'task'],
      // A certificate's task she said not to ask about, which is kept under her id.
      ['tasks', { id: `cert.${gone}.safe-pass.2031-01-01`, kind: 'auto', dismissed_at: AT, dismissed_by: 'aoife' }, 'task'],
      ['tasks', { id: `debrief.gala.${gone}`, kind: 'auto', plan_on: DAY }, 'task'],
      ['purchase_requests', { id: 'spare', title: 'Spare truss', asked_on: DAY, asked_by: gone }, 'purchaseRequest'],
      ['purchase_requests', { id: 'cable', title: 'Cable', asked_on: DAY }],
      ['purchase_votes', { id: voteId('spare', gone), request_id: 'spare', person_id: gone }, 'purchaseVote'],
      ['purchase_votes', { id: voteId('cable', 'aoife'), request_id: 'cable', person_id: 'aoife' }],
      ['purchase_votes', { id: voteId('cable', gone), request_id: 'cable', person_id: gone }, 'purchaseVote'],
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
    ])
    const before = await naming(db, PERSON_MOVED, gone)
    expect(PERSON_MOVED.filter((p) => !before[p]), 'Give each of these a row above').toEqual([])

    await send(app, 'person.merge', { id: 'aoife', from: [gone] })

    expect(await tablesWith(db, gone)).toEqual(['changes', 'mutations', 'person_merges'])
    expect(await copiesWith(db, gone)).toEqual([])

    // One debrief a job: what each said of Gala, once, with hers first; Ball's as it was.
    expect(await latest<Debrief>(db, 'debrief', 'gala-kept')).toMatchObject({ by: 'aoife', wrong: 'The lift was small.\n\nParking was tight.', unused: '', venue: 'Load in at the back.' })
    expect(await latest<Debrief>(db, 'debrief', 'ball-gone')).toMatchObject({ by: 'aoife', jobId: 'ball', unused: 'Two spare desks.' })
    // The hours of a booking they both had are the kept booking's, with what it lacked from the other.
    expect(await latest<SiteTime>(db, 'siteTime', siteTimeId('first', DAY))).toMatchObject({ personId: 'aoife', arrived: '07:55', left: '18:00', by: 'aoife' })
    expect(await latest<SiteTime>(db, 'siteTime', siteTimeId('first', NEXT))).toMatchObject({ personId: 'aoife', arrived: '09:00', left: null })
    expect(await latest<SiteTime>(db, 'siteTime', siteTimeId('own', DAY))).toMatchObject({ personId: 'aoife', left: '23:30', by: 'aoife' })
    // A task the app works out for each person is hers now, dismissed or planned as it was.
    expect(await latest<Task>(db, 'task', 'cert.aoife.safe-pass.2031-01-01')).toMatchObject({ dismissedAt: AT, dismissedBy: 'aoife' })
    expect(await latest<Task>(db, 'task', 'debrief.gala.aoife')).toMatchObject({ planOn: DAY })
    // One guest a day: her own answer stands.
    const { rows: guests } = await db.query('SELECT day_id, person_id, offer_id, response FROM calendar_guests ORDER BY day_id')
    expect(guests).toEqual([
      { day_id: `show.${DAY}`, person_id: 'aoife', offer_id: 'first', response: 'accepted' },
      { day_id: `show.${NEXT}`, person_id: 'aoife', offer_id: 'first', response: 'accepted' },
    ])
    // A phone the old link knew is known still, on her link; one from a link replaced since isn't.
    expect((await db.query('SELECT id, person_id, link_hash FROM link_devices')).rows).toEqual([{ id: 'phone', person_id: 'aoife', link_hash: linkHash('aoife-link') }])
    // Offers on WhatsApp stay off.
    expect((await latest<Person>(db, 'person', 'aoife'))?.whatsappOff).toBe(true)
  })
})

describe('making two jobs one', () => {
  it('has a way for every place in the database that says a job', async () => {
    const { db } = await server()
    const places = await saying(db, 'projects', '(^|_)(project|job)_id$')
    expect(places.filter((p) => !JOB_MOVED.includes(p) && !(p in JOB_LEFT)), 'Say how these move in server/src/projects/merge.ts').toEqual([])
    expect([...JOB_MOVED, ...Object.keys(JOB_LEFT)].filter((p) => !places.includes(p))).toEqual([])
    expect(new Set(JOB_MOVED).size).toBe(JOB_MOVED.length)
  })

  it('moves everything the one that goes had, and leaves nothing naming it', async () => {
    const { app, db } = await server()
    const gone = 'gone-9b2e'
    await put(db, gone, [
      ['people', { id: 'aoife', name: 'Aoife Byrne', kind: 'freelancer', link_token: 'aoife-link' }],
      ['people', { id: 'dara', name: 'Dara Kelly', kind: 'freelancer', link_token: 'dara-link' }],
      ['projects', jobRow('gala', 'Gala')],
      ['projects', { ...jobRow(gone, 'Gala - LX'), hire: JSON.stringify({ how: 'collected' }) }, 'project'],
      ['phases', { id: 'lx', project_id: gone, name: 'Show', start_day: DAY, end_day: NEXT }, 'phase'],
      ['crew_calls', callRow('call', gone, 'lx'), 'crewCall'],
      ['offers', { id: 'offer', call_id: 'call', person_id: 'aoife', status: 'confirmed', days: `["${DAY}"]` }],
      ['site_times', { id: siteTimeId('offer', DAY), offer_id: 'offer', day: DAY, arrived: '08:00' }, 'siteTime'],
      model,
      ['models', { id: 'par', name: 'Par can', department: 'lighting', tracking: 'bulk' }],
      ['kit_lines', { id: 'line', project_id: gone, model_id: 'sm58', qty: 2 }, 'kitLine'],
      ['faults', { id: 'fault', kind: 'damaged', model_id: 'sm58', qty: 1, at: AT, project_id: gone }, 'fault'],
      ['movements', { id: 'out', project_id: gone, direction: 'out', model_id: 'sm58', qty: 2, at: AT }, 'movement'],
      ['consumable_uses', { id: 'tape', project_id: gone, model_id: 'sm58', qty: 3 }, 'consumableUse'],
      ['vehicles', { id: 'van', name: 'Crafter', kind: 'van' }],
      ['vehicle_bookings', { id: 'drive', vehicle_id: 'van', project_id: gone, start_day: DAY, end_day: DAY }, 'vehicleBooking'],
      ['subhire_orders', { id: 'order', supplier: 'PSI', number: 7, project_id: gone }, 'subhireOrder'],
      ['job_photos', { id: 'photo', project_id: gone, file_key: 'k1', thumb_key: 't1', width: 1, height: 1, bytes: 1, added_at: AT }, 'jobPhoto'],
      ['attachments', { id: 'plan', kind: 'other', title: 'Plot', added_at: AT, project_id: gone }, 'attachment'],
      // Its quote, and an earlier version deleted since, which devices don't have, nor its email.
      ['quotes', { id: 'q1', project_id: gone, version: 1, status: 'sent', lines: '[]', deleted_at: AT }],
      ['quotes', { id: 'q2', project_id: gone, version: 2, status: 'accepted', lines: '[]' }, 'quote'],
      ['quote_emails', { id: 'mail1', quote_id: 'q1', project_id: gone, version: 1, from_address: 'o@example.com', to_addresses: '{c@example.com}', subject: 'Quote', pdf_base64: '' }],
      ['quote_emails', { id: 'mail2', quote_id: 'q2', project_id: gone, version: 2, from_address: 'o@example.com', to_addresses: '{c@example.com}', subject: 'Quote', pdf_base64: '' }, 'quoteEmail'],
      ['job_steps', { id: `${gone}.quote`, project_id: gone, step: 'quote', owner_id: 'aoife' }, 'jobStep'],
      ['tasks', { id: 'ring', kind: 'hand', title: 'Ring the venue', project_id: gone }, 'task'],
      // Who has the job's own quoting task, the day they mean to do it and how long it takes are kept under the job's id.
      ['tasks', { id: `step.${gone}.quote`, kind: 'auto', plan_on: DAY, minutes: 45 }, 'task'],
      ['tasks', { id: `lapsed.${gone}`, kind: 'auto', owner_id: 'dara', first: true }, 'task'],
      ['tasks', { id: `answered.${gone}`, kind: 'auto', dismissed_at: AT, dismissed_by: 'dara' }, 'task'],
      ['job_ranks', { project_id: gone, stage: 'quoting', rank: 1 }, 'jobRank', gone],
      ['kit_notes_read', { project_id: gone, sum: 'abc' }, 'notesRead', gone],
      ['calendar_days', { id: `lx.${DAY}`, phase_id: 'lx', project_id: gone, day: DAY, calendar_id: 'jobs', event_id: 'e1', state: 'on', title: 'Gala' }, 'calendarDay'],
      ['calendar_days', { id: `lx.${NEXT}`, phase_id: 'lx', project_id: gone, day: NEXT, calendar_id: 'jobs', event_id: 'e2', state: 'removed', title: 'Gala' }],
      ['calendar_imports', { uid: 'u1', day: DAY, calendar_id: 'jobs', event_id: 'e1', title: 'Gala', project_id: gone }],
      // The same person said how each went; someone else only the one that goes.
      ['debriefs', { id: 'kept', project_id: 'gala', by_person: 'aoife', wrong: 'The lift was small.', saved_at: AT }],
      ['debriefs', { id: 'aoife-lx', project_id: gone, by_person: 'aoife', wrong: 'Haze set off the alarm.', saved_at: LATER }, 'debrief'],
      ['debriefs', { id: 'dara-lx', project_id: gone, by_person: 'dara', venue: 'Bring a ladder.', saved_at: LATER }, 'debrief'],
      ['load_outs', { id: 'gala.loadout', project_id: 'gala', by_person: 'aoife', pieces: 4, short: '[{"modelId":"sm58","qty":1}]', saved_at: AT }],
      ['load_outs', { id: `${gone}.loadout`, project_id: gone, by_person: 'dara', pieces: 6, short: '[{"modelId":"par","qty":2},{"modelId":"sm58","qty":1}]', saved_at: LATER }, 'loadOut'],
      ['damage_statements', { project_id: 'gala', vat: false }],
      ['damage_statements', { project_id: gone, vat: true, emailed_at: AT, emailed_to: '{c@example.com}' }, 'damageStatement', gone],
      // Said of the one that goes and of nobody else: the whole is asked about again.
      ['job_billing', { project_id: gone, how: 'nothing' }, 'jobBilling', gone],
      ['damage_emails', { id: 'dmg', project_id: gone, sent_at: AT, from_address: 'o@example.com', to_addresses: '{c@example.com}', subject: 'Damage', message: '', gross_cents: 100, vat: true, pdf_base64: '' }],
      ['damage_email_sends', { key: 'send', project_id: gone, started_at: AT }],
      ['mail_threads', { id: 'thread', project_id: gone, kind: 'job', last_at: AT }],
      ['mail_reads', { thread_id: 'thread', decision: 'job', project_id: gone }],
      ['rms_opportunities', { id: 12, number: 'Q12', subject: 'Gala', state: 'order', status: 'reserved', read_at: AT }],
      ['rms_matches', { opportunity_id: 12, project_id: gone }],
      ['whatsapp_messages', { id: 'said', person_id: 'aoife', kind: 'job', to_number: '+353871234567', state: 'sent', project_id: gone }],
      ['push_sent', { id: 'told', person_id: 'aoife', project_id: gone, state: 'sent' }],
      ['job_stops', { project_id: gone, goes_at: AT, status: 'confirmed', office_notes: '', calls: '[]', offers: '[]' }],
      // Inside other records: the job an item was with when its tracker was last heard, and when its shelf was counted.
      ['trackers', { id: 'digital-matter:1', maker: 'digital-matter', serial: '1', place: JSON.stringify({ kind: 'withJob', jobId: gone, job: 'Gala - LX' }) }, 'tracker'],
      ['places', { id: 'bay', name: 'Bay 4' }],
      ['counts', { id: 'count', place_id: 'bay', started_at: AT, finished_at: AT, summary: '{}', items: JSON.stringify([{ assetId: 'a1', said: 'out', scanned: false, projectId: gone }, { assetId: 'a2', said: 'here', scanned: true }]) }, 'count'],
    ])
    const before = await naming(db, [...JOB_MOVED, ...Object.keys(JOB_LEFT)], gone)
    expect(Object.keys(before).filter((p) => !before[p]), 'Give each of these a row above').toEqual([])

    await send(app, 'project.merge', { id: 'gala', name: 'Gala', from: [gone] })

    expect(await tablesWith(db, gone)).toEqual(['changes', 'mutations'])
    expect(await copiesWith(db, gone)).toEqual([])

    expect(await latest<Debrief>(db, 'debrief', 'kept')).toMatchObject({ jobId: 'gala', by: 'aoife', wrong: 'The lift was small.\n\nHaze set off the alarm.', savedAt: LATER })
    expect(await latest<Debrief>(db, 'debrief', 'dara-lx')).toMatchObject({ jobId: 'gala', by: 'dara', venue: 'Bring a ladder.' })
    expect(await latest<LoadOut>(db, 'loadOut', 'gala.loadout')).toMatchObject({ by: 'dara', pieces: 10, short: [{ modelId: 'sm58', qty: 2 }, { modelId: 'par', qty: 2 }], savedAt: LATER })
    expect((await db.query('SELECT project_id, vat, emailed_to FROM damage_statements')).rows).toEqual([{ project_id: 'gala', vat: false, emailed_to: ['c@example.com'] }])
    expect(await latest(db, 'jobBilling', 'gala')).toBeUndefined()
    expect(await latest<SiteTime>(db, 'siteTime', siteTimeId('offer', DAY))).toMatchObject({ jobId: 'gala', arrived: '08:00' })
    // What was said of the job's own tasks is said of this one's; one dismissed for a part of it is asked again of the whole.
    expect(await latest<Task>(db, 'task', 'step.gala.quote')).toMatchObject({ planOn: DAY, minutes: 45 })
    expect(await latest<Task>(db, 'task', 'lapsed.gala')).toMatchObject({ ownerId: 'dara', first: true })
    expect(await latest(db, 'task', 'answered.gala')).toBeUndefined()
    expect((await db.query<{ place: unknown }>('SELECT place FROM trackers')).rows[0]!.place).toEqual({ kind: 'withJob', jobId: 'gala', job: 'Gala' })
    expect((await db.query<{ items: unknown }>('SELECT items FROM counts')).rows[0]!.items).toEqual([
      { assetId: 'a1', said: 'out', scanned: false, projectId: 'gala' },
      { assetId: 'a2', said: 'here', scanned: true },
    ])
    expect(await latest(db, 'project', 'gala')).toMatchObject({ hire: { how: 'collected' } })
    // Not on devices, so not sent to them: a day taken off the calendar, and a deleted version's email.
    expect(await latest(db, 'calendarDay', `lx.${NEXT}`)).toBeUndefined()
    expect(await latest(db, 'quoteEmail', 'mail1')).toBeUndefined()
  })
})
