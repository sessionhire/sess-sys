import { newId, QUOTE_SETTINGS_ID, siteTimeId, stockId, TODO_SETTING_ID, type CommandInput, type CommandName, type Consumable, type Debrief, type EntityName, type FlySheet, type LoadOut, type Model, type MutationResult, type Person, type QuoteSettings, type Setting, type SiteTime, type Task } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { linkHash } from '../src/crew/link-check.ts'
import { PERSON_LEFT, PERSON_MOVED } from '../src/crew/merge.ts'
import { pgliteDb, type Db } from '../src/db.ts'
import { JOB_LEFT, JOB_MOVED } from '../src/projects/merge.ts'
import { PRODUCT_LEFT, PRODUCT_MOVED } from '../src/stock/merge.ts'
import { ident, tablesInOrder } from '../src/tables.ts'
import { AT, callRow, DAY, everythingOf, hang, jobRow, LATER, model, NAMES_A_PERSON, NEXT, put, saying, type Kept, type Values } from './places.ts'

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

describe('combining two people', () => {
  it('has a way for every place in the database that says a person', async () => {
    const { db } = await server()
    const places = await saying(db, 'people', NAMES_A_PERSON)
    expect(places.filter((p) => !PERSON_MOVED.includes(p) && !(p in PERSON_LEFT)), 'Say how these move in server/src/crew/merge.ts').toEqual([])
    // And nothing listed that has gone since, or twice.
    expect([...PERSON_MOVED, ...Object.keys(PERSON_LEFT)].filter((p) => !places.includes(p))).toEqual([])
    expect(new Set(PERSON_MOVED).size).toBe(PERSON_MOVED.length)
  })

  it('moves everything the one that goes had, and leaves nothing naming them', async () => {
    const { app, db } = await server()
    const gone = 'gone-4d1c'
    await put(db, gone, everythingOf(gone))
    const before = await naming(db, PERSON_MOVED, gone)
    expect(PERSON_MOVED.filter((p) => !before[p]), 'Give each of these a row above').toEqual([])

    await send(app, 'person.merge', { id: 'aoife', from: [gone] })

    expect(await tablesWith(db, gone)).toEqual(['changes', 'mutations', 'person_merges'])
    expect(await copiesWith(db, gone)).toEqual([])

    // One debrief a job: what each said of Gala, once, with hers first; Ball's as it was.
    expect(await latest<Debrief>(db, 'debrief', 'gala-kept')).toMatchObject({ by: 'aoife', wrong: 'The lift was small.\n\nParking was tight.', unused: '', venue: 'Load in at the back.' })
    expect(await latest<Debrief>(db, 'debrief', 'ball-gone')).toMatchObject({ by: 'aoife', jobId: 'ball', unused: 'Two spare desks.' })
    // One open of the fly sheet, at the later version either had.
    expect(await latest<FlySheet>(db, 'flySheet', 'hang')).toMatchObject({ issued: { by: 'aoife' }, ticks: [{ row: 'b1', by: 'aoife' }], opened: [{ personId: 'aoife', version: 2, at: LATER }] })
    // The hours of a booking they both had are the kept booking's, with what it lacked from the other.
    expect(await latest<SiteTime>(db, 'siteTime', siteTimeId('first', DAY))).toMatchObject({ personId: 'aoife', arrived: '07:55', left: '18:00', by: 'aoife' })
    expect(await latest<SiteTime>(db, 'siteTime', siteTimeId('first', NEXT))).toMatchObject({ personId: 'aoife', arrived: '09:00', left: null })
    expect(await latest<SiteTime>(db, 'siteTime', siteTimeId('own', DAY))).toMatchObject({ personId: 'aoife', left: '23:30', by: 'aoife' })
    // A task the app works out for each person is hers now, dismissed or planned as it was.
    expect(await latest<Task>(db, 'task', 'cert.aoife.safe-pass.2031-01-01')).toMatchObject({ dismissedAt: AT, dismissedBy: 'aoife' })
    expect(await latest<Task>(db, 'task', 'debrief.gala.aoife')).toMatchObject({ planOn: DAY })
    // The best either had at each game, and off the boards, as one of them had left.
    expect((await db.query('SELECT person_id, game, best FROM person_game_scores ORDER BY game')).rows).toEqual([
      { person_id: 'aoife', game: 'focus', best: 40 },
      { person_id: 'aoife', game: 'van', best: 3010 },
    ])
    expect((await db.query('SELECT person_id FROM people_off_board')).rows).toEqual([{ person_id: 'aoife' }])
    // One guest a day: her own answer stands.
    const { rows: guests } = await db.query('SELECT day_id, person_id, offer_id, response FROM calendar_guests ORDER BY day_id')
    expect(guests).toEqual([
      { day_id: `show.${DAY}`, person_id: 'aoife', offer_id: 'first', response: 'accepted' },
      { day_id: `show.${NEXT}`, person_id: 'aoife', offer_id: 'first', response: 'accepted' },
    ])
    // A phone the old link knew is known still, on her link; one from a link replaced since isn't.
    expect((await db.query('SELECT id, person_id, link_hash FROM link_devices')).rows).toEqual([{ id: 'phone', person_id: 'aoife', link_hash: linkHash('aoife-link') }])
    // Copied in on every quote email once, as herself, and the hours the other worked in a day are hers, as she had none of her own.
    expect(await latest<QuoteSettings>(db, 'quoteSettings', QUOTE_SETTINGS_ID)).toMatchObject({ quoteCc: ['aoife'] })
    expect(await latest<Setting>(db, 'setting', TODO_SETTING_ID)).toMatchObject({ workDay: { minutes: 480, people: { aoife: 240 } } })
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
      // What it has in one of its venue's rooms (ADR 0335).
      ['venue_layout_items', { id: 'laid', project_id: gone, plan_id: 'plan', kind: 'truss', name: 'Front truss', at: '[0,0]', up_m: 5, turn: 0, width_m: 12, height_m: 0.29, depth_m: 0.29, hung: true, note: '', drawing: 'hall' }, 'layoutItem'],
      ['job_rooms', { id: 'room', project_id: gone, plan_id: 'plan' }, 'jobRoom'],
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
      ['fly_sheets', { id: 'hang', project_id: gone, content: JSON.stringify(hang) }, 'flySheet'],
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
    expect(await latest(db, 'layoutItem', 'laid')).toMatchObject({ projectId: 'gala', name: 'Front truss' })
    expect(await latest(db, 'jobRoom', 'room')).toMatchObject({ projectId: 'gala', planId: 'plan' })
    // Not on devices, so not sent to them: a day taken off the calendar, and a deleted version's email.
    expect(await latest(db, 'calendarDay', `lx.${NEXT}`)).toBeUndefined()
    expect(await latest(db, 'quoteEmail', 'mail1')).toBeUndefined()
  })
})

/**
 * Combining two products (ADR 0231) had a list kept by hand of where a product's id is, and two places were missing from
 * it (audit of 1 January 2027). The same two checks as for people and jobs: every column that says a product has a way,
 * and after a combine nothing names the one that went but its own line, which says what it is now, and the history.
 */
describe('combining two products', () => {
  const line = (modelId: string) => ({ id: 'l1', kind: 'kit', what: 'Gaffa tape', ref: null, group: 'Audio', qty: 1, days: 1, unitCents: 500, vat: '23', modelId })
  const product = (id: string, name: string, more: Values = {}): Values => ({ id, name, department: 'audio', tracking: 'bulk', ...more })
  const rack = (id: string, name: string): Values => ({ id, name, department: 'audio', tracking: 'serialised', is_case: true, is_rack: true })

  /** A counted product with a row in every place that names one, beside the tape it was typed in twice as. */
  const counted = (gone: string): Kept[] => [
    ['projects', jobRow('gala', 'Gala')],
    ['places', { id: 'bay', name: 'Bay 4' }],
    ['models', product('tape', 'Gaffer tape')],
    ['models', product('stand', 'Mic stand', { accessories: JSON.stringify([{ modelId: gone, qty: 1 }]), not_same: JSON.stringify([gone]) }), 'model'],
    ['models', rack('rack', 'Wedge rack')],
    ['models', product(gone, 'Gaffa tape', { not_same: '["stand"]' })],
    ['stock', { id: stockId(gone, { placeId: 'bay', caseId: null }), model_id: gone, place_id: 'bay', qty: 2 }, 'stock'],
    ['kit_lines', { id: 'kit', project_id: 'gala', model_id: gone, qty: 2 }, 'kitLine'],
    ['movements', { id: 'out', project_id: 'gala', direction: 'out', model_id: gone, qty: 2, at: AT }, 'movement'],
    ['consumables', { model_id: gone, reorder_at: 6, set_at: AT }, 'consumable', gone],
    ['consumable_uses', { id: 'used', project_id: 'gala', model_id: gone, qty: 1 }, 'consumableUse'],
    ['faults', { id: 'fault', kind: 'missing', model_id: gone, qty: 1, at: AT }, 'fault'],
    ['label_runs', { id: 'run', model_id: gone, prefix: '0123', first_number: 1, count: 2 }, 'labelRun'],
    ['rack_slots', { id: 'in-rack', rack_id: 'rack', model_id: gone, side: 'front', qty: 1 }, 'rackSlot'],
    ['kit_names', { id: 'name', text: 'gaffa', model_id: gone }, 'kitName'],
    ['product_prices', { model_id: gone, day_cents: 500 }, 'productPrice', gone],
    ['model_photos', { id: 'photo', model_id: gone, photo_key: 'k', photo_type: 'jpeg', photo_bytes: 1 }],
    ['rms_accessories_dropped', { model_id: gone, accessory_id: 'stand' }],
    ['rms_accessories_dropped', { model_id: 'stand', accessory_id: gone }],
    ['packages', { id: 'pack', name: 'Stage kit', department: 'audio', day_cents: 1000, items: JSON.stringify([{ modelId: gone, qty: 2 }]) }, 'package'],
    ['quotes', { id: 'quote', project_id: 'gala', version: 1, status: 'draft', lines: JSON.stringify([line(gone)]) }, 'quote'],
    ['counts', { id: 'count', place_id: 'bay', started_at: AT, finished_at: AT, summary: '{}', products: JSON.stringify([{ modelId: gone, recorded: 2, counted: 2, away: 0 }]) }, 'count'],
    ['load_outs', { id: 'gala.loadout', project_id: 'gala', pieces: 4, short: JSON.stringify([{ modelId: gone, qty: 1 }, { modelId: 'tape', qty: 2 }]) }, 'loadOut'],
    ['subhire_orders', { id: 'order', project_id: 'gala', supplier: 'PSI', number: 1, lines: JSON.stringify([{ modelId: gone, qty: 1, cents: null }]) }, 'subhireOrder'],
    ['mail_threads', { id: 'thread', kind: 'enquiry', last_at: AT, project_id: 'gala', drafted_lines: JSON.stringify([line(gone)]) }],
  ]
  /** And a rack with numbered items and a layout, which a counted product can't take. */
  const numbered = (gone: string): Kept[] => [
    ['models', rack('amps', 'Amp rack')],
    ['models', rack(gone, 'Amprack')],
    ['assets', { id: 'a1', model_id: gone, status: 'active' }, 'asset'],
    ['rack_slots', { id: 'its-own', rack_id: gone, model_id: 'stand', side: 'front', qty: 1 }, 'rackSlot'],
  ]

  /** What else in the stock list names it: the rest of the products, apart from its own line. */
  const otherProducts = async (db: Db, gone: string) =>
    (await db.query<{ id: string }>(`SELECT id FROM models r WHERE id <> $1 AND strpos(row_to_json(r)::text, $1) > 0 ORDER BY id`, [gone])).rows.map((r) => r.id)

  it('has a way for every column in the database that says a product', async () => {
    const { db } = await server()
    const places = await saying(db, 'models', '(^|_)model_id$|^rack_id$')
    expect(places.filter((p) => !PRODUCT_MOVED.includes(p) && !(p in PRODUCT_LEFT)), 'Say how these move in server/src/stock/merge.ts').toEqual([])
    expect([...PRODUCT_MOVED, ...Object.keys(PRODUCT_LEFT)].filter((p) => !places.includes(p))).toEqual([])
    expect(new Set(PRODUCT_MOVED).size).toBe(PRODUCT_MOVED.length)
  })

  it('moves everything the one that goes had, and leaves nothing naming it but its own line', async () => {
    const { app, db } = await server()
    const gone = 'gone-7a3f'
    const item = 'gone-51c2'
    await put(db, gone, counted(gone))
    await put(db, item, numbered(item))
    const [ofOne, ofOther] = [await naming(db, PRODUCT_MOVED, gone), await naming(db, PRODUCT_MOVED, item)]
    expect(PRODUCT_MOVED.filter((p) => !ofOne[p] && !ofOther[p]), 'Give each of these a row above').toEqual([])

    await send(app, 'model.merge', { id: 'tape', from: [gone] })
    await send(app, 'model.merge', { id: 'amps', from: [item] })

    for (const id of [gone, item]) {
      expect(await tablesWith(db, id)).toEqual(['changes', 'models', 'mutations'])
      expect(await otherProducts(db, id)).toEqual([])
      // Devices keep its own line, which says what it is now, and nothing else that names it.
      expect(await copiesWith(db, id)).toEqual([`model:${id}`])
      expect(await latest<Model>(db, 'model', id)).toMatchObject({ mistake: true, mergedInto: id === gone ? 'tape' : 'amps' })
    }

    // Used up on jobs, with its level, is the kept one's now (it had no setting of its own), and devices are told both ways.
    expect((await db.query('SELECT model_id, reorder_at FROM consumables')).rows).toEqual([{ model_id: 'tape', reorder_at: 6 }])
    expect(await latest<Consumable>(db, 'consumable', 'tape')).toMatchObject({ id: 'tape', reorderAt: 6 })
    expect(await latest<Consumable>(db, 'consumable', gone)).toBeUndefined()
    // The van's check names the kept one, once, with what was short of both added up.
    expect(await latest<LoadOut>(db, 'loadOut', 'gala.loadout')).toMatchObject({ short: [{ modelId: 'tape', qty: 3 }] })
    // What the office said isn't an accessory is said of the kept one, on either side.
    expect((await db.query('SELECT model_id, accessory_id FROM rms_accessories_dropped ORDER BY 1, 2')).rows).toEqual([
      { model_id: 'stand', accessory_id: 'tape' },
      { model_id: 'tape', accessory_id: 'stand' },
    ])
    // The stand's accessory and what it isn't the same as are the kept one.
    expect(await latest<Model>(db, 'model', 'stand')).toMatchObject({ accessories: [{ modelId: 'tape', qty: 1 }], notSame: ['tape'] })
    // Claude's draft still reads as the quote does.
    const { rows: drafted } = await db.query<{ same: boolean }>(`SELECT t.drafted_lines = q.lines AS same FROM mail_threads t JOIN quotes q ON q.project_id = t.project_id`)
    expect(drafted).toEqual([{ same: true }])
    // Its items and its layout are the kept rack's.
    expect((await db.query('SELECT model_id FROM assets')).rows).toEqual([{ model_id: 'amps' }])
    expect((await db.query(`SELECT rack_id FROM rack_slots WHERE id = 'its-own'`)).rows).toEqual([{ rack_id: 'amps' }])
  })

  it('keeps its own setting for what is used up, and says why a product others were combined into can’t be removed', async () => {
    const { app, db } = await server()
    const gone = 'gone-2d9e'
    await put(db, gone, [
      ['models', product('tape', 'Gaffer tape')],
      ['models', product(gone, 'Gaffa tape')],
      ['consumables', { model_id: 'tape', reorder_at: 10, set_at: AT }],
      ['consumables', { model_id: gone, reorder_at: 6, set_at: AT }, 'consumable', gone],
    ])
    await send(app, 'model.merge', { id: 'tape', from: [gone] })
    expect((await db.query('SELECT model_id, reorder_at FROM consumables')).rows).toEqual([{ model_id: 'tape', reorder_at: 10 }])
    expect(await latest<Consumable>(db, 'consumable', gone)).toBeUndefined()

    const res = await app.inject({
      method: 'POST',
      url: '/api/sync/push',
      payload: { clientId: 'office-laptop', mutations: [{ id: newId(), name: 'model.remove', args: { id: 'tape' }, createdAt: new Date().toISOString() }] },
    })
    expect(res.json().results[0]).toMatchObject({
      status: 'rejected',
      reason: { code: 'conflict', message: "Gaffer tape has had another product combined into it, and that one's codes and records now open this one, so it can't be removed. Mark it as added by mistake instead." },
    })
  })
})

