import { combineNotYours, emailNotYours, hasEmail, holdsARole, mayChangeWhoSignsIn, mergedPerson, ownAddressRefusal, staffAddressRefusal, signInAbility, mergeRefusal, nameParts, offerKept, ROLE_LABELS, voteId, whoSignsInRefusal, siteTimeId, withMainEmail, type CommandArgs, type Offer, type Person } from '@sh/shared'
import { dayEntity, readDaysById } from '../calendar/store.ts'
import { as, movePlaces, type Place } from '../combine.ts'
import { getConsumableUse } from '../consumables/store.ts'
import { moveDebriefs } from '../debriefs/combine.ts'
import { getDocument, queueFile } from '../documents/store.ts'
import { getJobPhoto } from '../documents/job-photos.ts'
import { emit, emitAll, emitRemoved, emitRemovedAll, Refused, type Ctx } from '../kernel.ts'
import { getAllowanceById, getEntry, getRequest } from '../leave/store.ts'
import { combineInSettings } from '../office/listed.ts'
import { moveFlySheetPeople } from '../fly-sheets/store.ts'
import { getLoadOut } from '../load-outs/store.ts'
import { getPhase } from '../projects/store.ts'
import { getSiteTime, siteTimesOf } from '../site-times/store.ts'
import { getCount, getCountStart } from '../stock/counts.ts'
import { moveTaskIds } from '../tasks/combine.ts'
import { getTask } from '../tasks/store.ts'
import { getBooking } from '../vehicles/store.ts'
import { getStep } from '../steps/store.ts'
import { getPurchase, getVote } from '../purchases/store.ts'
import { getLate } from './late.ts'
import { linkHash } from './link-check.ts'
import { getOwnCalendar } from './own-calendars.ts'
import { getAway, getOffers, getPerson } from './store.ts'

/**
 * Combining people brought in twice (ADR 0055): one is kept, and every
 * record of the others becomes theirs, told to devices as it moves. The
 * lists below are every place a person's id is kept (ADR 0305; the same
 * places erasing reads, erasure/places.ts): a new one goes in one of them,
 * or server/test/combine-places.test.ts fails. Left out, it stopped the
 * combining for anyone with one, as the others' rows are deleted at the end
 * and their foreign keys refuse it, or it pointed at someone who is gone.
 */

/** What names a person in a column, or in several, and has nothing else to change with it. */
const MOVED: readonly Place[] = [
  { table: 'unavailability', columns: ['person_id'], told: as('unavailability', getAway) },
  { table: 'documents', columns: ['person_id'], told: as('document', getDocument) },
  { table: 'leave_requests', columns: ['person_id', 'decided_by'], told: as('leaveRequest', getRequest) },
  { table: 'lieu_entries', columns: ['person_id', 'decided_by'], told: as('lieuEntry', getEntry) },
  { table: 'running_late', columns: ['person_id'], told: as('runningLate', getLate) },
  { table: 'site_times', columns: ['by_person'], told: as('siteTime', getSiteTime) },
  { table: 'counts', columns: ['counted_by'], told: as('count', getCount) },
  { table: 'count_starts', columns: ['counted_by'], told: as('countStart', getCountStart) },
  { table: 'load_outs', columns: ['by_person'], told: as('loadOut', getLoadOut) },
  { table: 'consumable_uses', columns: ['by_person'], told: as('consumableUse', getConsumableUse) },
  { table: 'vehicle_bookings', columns: ['driver_id'], told: as('vehicleBooking', getBooking) },
  { table: 'job_steps', columns: ['owner_id', 'done_by'], told: as('jobStep', getStep) },
  { table: 'tasks', columns: ['owner_id', 'made_by', 'done_by', 'dismissed_by'], told: as('task', getTask) },
  { table: 'purchase_requests', columns: ['asked_by'], told: as('purchaseRequest', getPurchase) },
  { table: 'job_photos', columns: ['added_by'], told: as('jobPhoto', getJobPhoto) },
  // Who crew ring on the day (ADR 0021): phases name a person without a foreign key.
  { table: 'phases', columns: ['contact_id'], told: as('phase', getPhase) },
  // Only the server keeps these: an applicant's email still to go carries the link of whoever they are by then.
  { table: 'applicant_emails', columns: ['person_id'] },
  { table: 'push_sent', columns: ['person_id'] },
  { table: 'push_devices', columns: ['person_id'] },
  { table: 'day_cards', columns: ['person_id'] },
  { table: 'app_reports', columns: ['person_id'] },
  { table: 'games_first', columns: ['person_id'] },
  { table: 'use_screens', columns: ['person_id'] },
  // Someone made part of a person who is now made part of another: their old link opens whoever is kept now.
  { table: 'person_merges', columns: ['into_id'] },
]

/** Every column that says a person, moved as it is or in a way of its own below. */
export const PERSON_MOVED: readonly string[] = [
  ...MOVED.flatMap((p) => p.columns.map((c) => `${p.table}.${c}`)),
  ...['offers', 'whatsapp_messages', 'calendar_guests', 'own_calendars', 'leave_allowances', 'purchase_votes', 'payment_details', 'identity_details', 'person_game_scores', 'people_off_board'].map((t) => `${t}.person_id`),
  'debriefs.by_person',
  ...['fly_sheets.issued_by', 'fly_sheet_ticks.by_person', 'fly_sheet_opened.person_id'],
  ...['link_devices', 'link_code_events', 'link_codes', 'link_lost', 'crew_sessions', 'crew_sign_in_codes'].map((t) => `${t}.person_id`),
]
/** The ones left as they are, and why. */
export const PERSON_LEFT: Readonly<Record<string, string>> = {
  'person_merges.from_id': 'Who each old link was for, written as they are combined.',
  'erasures.person_id': "Someone whose details were erased can't be combined with anyone, so none of these names one of them.",
}

export const mergeHandlers = {
  async 'person.merge'(ctx: Ctx, a: CommandArgs<'person.merge'>) {
    const { tx } = ctx
    const into = await getPerson(tx, a.id)
    if (!into) throw new Refused({ code: 'not-found', message: "That person isn't in the app any more. Look at the list again." })
    const from: Person[] = []
    for (const id of a.from) {
      const p = await getPerson(tx, id)
      if (!p) throw new Refused({ code: 'not-found', message: "One of those people isn't in the app any more. Look at the list again." })
      from.push(p)
    }
    const all = [into, ...from]
    const ids = from.map((p) => p.id)
    const { rows: erased } = await tx.query<{ person_id: string }>('SELECT person_id FROM erasures WHERE person_id = ANY($1::text[])', [[into.id, ...ids]])
    if (erased.length) throw new Refused({ code: 'conflict', message: "One of them had their details erased on request, so they can't be combined with anyone." })
    const why = mergeRefusal(into, from)
    if (why) throw new Refused({ code: 'conflict', message: why })
    // Their addresses decide who signs in as what (ADR 0034), so someone with a role is combined only by who can change that.
    // A director's addresses need a director (audit, 20 October 2026, finding 10), so a director among them is checked first.
    const holders = all.filter((p) => p.kind === 'staff' && holdsARole(p))
    const holder = holders.find((p) => p.role === 'director') ?? holders[0]
    if (ctx.via !== 'app') throw new Refused({ code: 'forbidden', message: 'Only the office can combine people.' })
    if (holder && !mayChangeWhoSignsIn(ctx.role, holder.role))
      throw new Refused({
        code: 'forbidden',
        message: `${holder.name} signs in as ${ROLE_LABELS[holder.role!]}, so only ${signInAbility(holder.role) === 'company' ? 'directors' : 'the office and directors'} can combine them with someone.${ctx.role ? ` Your role is ${ROLE_LABELS[ctx.role]}.` : ''}`,
      })
    // Combining gives one person the other's addresses, and a freelancer's get them in to their own page (ADR 0312), so each
    // freelancer among them is one whose link the sender is sent (ADR 0356).
    const outside = ctx.readsLinkOf && all.find((p) => p.kind === 'freelancer' && !ctx.readsLinkOf!(p))
    if (outside) throw new Refused({ code: 'forbidden', message: combineNotYours(outside.name) })
    // A staff person given someone else's addresses signs in with them too (ADR 0226), so that's the office's and directors'.
    const gains = from.some((p) => !!p.email?.trim() || (p.otherEmails ?? []).length > 0)
    if (into.kind === 'staff' && gains && !mayChangeWhoSignsIn(ctx.role)) throw new Refused({ code: 'forbidden', message: staffAddressRefusal(into.name, ctx.role ?? undefined) })
    // Combining someone with the sender's own address into another person would hand the sender's account to them.
    // A director may still combine her own two records, as a director may change anyone's addresses.
    if (ctx.user && !mayChangeWhoSignsIn(ctx.role, 'director') && !hasEmail(into, ctx.user.email) && from.some((p) => hasEmail(p, ctx.user!.email)))
      throw new Refused({ code: 'forbidden', message: ownAddressRefusal(ctx.user.email) })

    const onDays = await moveOffers(ctx, into.id, ids)
    await moveGuests(ctx, into.id, ids, onDays)
    await moveOneEach(ctx, into.id, ids)
    await moveVotes(ctx, into.id, ids)
    await moveDebriefs(ctx, 'by_person', into.id, ids)
    await moveFlySheetPeople(ctx, into.id, ids)
    // Theirs to do (ADR 0286): the tasks the app works out for each person know them by their id.
    await moveTaskIds(ctx, 'person', into.id, ids)
    await movePlaces(ctx, MOVED, into.id, ids)
    await combineInSettings(ctx, into.id, ids)

    // Their links open the one person from now on: a freelancer who saved theirs, or subscribed to its calendar feed, loses nothing.
    const { rows: links } = await tx.query<{ id: string; link_token: string }>('SELECT id, link_token FROM people WHERE id = ANY($1::text[]) ORDER BY id', [ids])
    for (const l of links) await tx.query('INSERT INTO person_merges (from_id, into_id, link_token) VALUES ($1, $2, $3) ON CONFLICT (from_id) DO NOTHING', [l.id, into.id, l.link_token])
    await movePhones(ctx, into, from)

    await movePhoto(ctx, into.id, ids)
    // Payment details (ADR 0193): the one kept keeps theirs; if they had none, the newest of the others' comes with them.
    await tx.query(
      `UPDATE payment_details SET person_id = $1
       WHERE person_id = (SELECT person_id FROM payment_details WHERE person_id = ANY($2::text[]) ORDER BY changed_at DESC, person_id LIMIT 1)
         AND NOT EXISTS (SELECT 1 FROM payment_details WHERE person_id = $1)`,
      [into.id, ids]
    )
    await tx.query('DELETE FROM payment_details WHERE person_id = ANY($1::text[])', [ids])
    // Their passport number and date of birth (ADR 0228) likewise.
    await tx.query(
      `UPDATE identity_details SET person_id = $1
       WHERE person_id = (SELECT person_id FROM identity_details WHERE person_id = ANY($2::text[]) ORDER BY changed_at DESC, person_id LIMIT 1)
         AND NOT EXISTS (SELECT 1 FROM identity_details WHERE person_id = $1)`,
      [into.id, ids]
    )
    await tx.query('DELETE FROM identity_details WHERE person_id = ANY($1::text[])', [ids])
    // At the hidden games (ADR 0341) the one person has the best any of them had, and is off the boards if any of them left.
    await tx.query(
      `INSERT INTO person_game_scores (person_id, game, best, at) SELECT DISTINCT ON (game) $1, game, best, at FROM person_game_scores WHERE person_id = ANY($2::text[]) ORDER BY game, best DESC, at
       ON CONFLICT (person_id, game) DO UPDATE SET best = EXCLUDED.best, at = EXCLUDED.at WHERE person_game_scores.best < EXCLUDED.best`,
      [into.id, ids]
    )
    await tx.query('INSERT INTO people_off_board (person_id, at) SELECT $1, min(at) FROM people_off_board WHERE person_id = ANY($2::text[]) HAVING count(*) > 0 ON CONFLICT DO NOTHING', [into.id, ids])
    for (const table of ['person_game_scores', 'people_off_board']) await tx.query(`DELETE FROM ${table} WHERE person_id = ANY($1::text[])`, [ids])
    const one = mergedPerson(into, from)
    await tx.query('DELETE FROM people WHERE id = ANY($1::text[])', [ids])
    await tx.query(
      `UPDATE people SET name = $2, email = $3, other_emails = $4, phone = $5, skills = $6, day_rate_cents = $7, notes = $8, archived = $9, approves_leave = $10,
         department = $11, level = $12, known_as = $13, certificates = $14, company_name = $15, company_vat_number = $16, company_cro_number = $17, role = $18,
         first_name = $19, last_name = $20, name_checked = $21, trades_as = $22, vat_registered = $23,
         home_address = $24, emergency_contact = $25, dietary = $26, skill_grades = $27, whatsapp_off = $28
       WHERE id = $1`,
      [
        one.id,
        one.name,
        one.email,
        JSON.stringify(one.otherEmails ?? []),
        one.phone,
        JSON.stringify(one.skills),
        one.dayRateCents,
        one.notes,
        one.archived,
        one.approvesLeave,
        one.department,
        one.level,
        one.knownAs,
        JSON.stringify(one.certificates),
        one.company?.name ?? null,
        one.company?.vatNumber ?? null,
        one.company?.croNumber ?? null,
        one.role,
        nameParts(one).firstName,
        nameParts(one).lastName,
        one.nameChecked ?? false,
        one.company?.as ?? null,
        one.company?.vatRegistered ?? null,
        one.homeAddress ?? null,
        one.emergencyContact ? JSON.stringify(one.emergencyContact) : null,
        one.dietary ?? null,
        JSON.stringify(one.skillGrades ?? {}),
        one.whatsappOff ?? false,
      ]
    )
    // The others' earlier copies stay in the feed, so the history still reads their names as they were.
    await emitRemovedAll(ctx, 'person', ids)
    await emit(ctx, 'person', into.id, await getPerson(tx, into.id))
  },

  /**
   * One of the addresses someone answers to made their main one (ADR 0064).
   * They answer to the same addresses after, so nobody's sign-in or role
   * changes, and no address can come to belong to two people; who may
   * change a role holder's email is still who may change this.
   */
  async 'person.mainEmail'(ctx: Ctx, a: CommandArgs<'person.mainEmail'>) {
    const { tx } = ctx
    const person = await getPerson(tx, a.id)
    if (!person) throw new Refused({ code: 'not-found', message: 'That person no longer exists.' })
    if (ctx.via !== 'app') throw new Refused({ code: 'forbidden', message: "Your email can't be changed here. Ask the office to change it." })
    if (person.archived) throw new Refused({ code: 'conflict', message: `${person.name} has been archived. Bring them back on the Crew tab to change their email.` })
    const next = withMainEmail(person, a.email)
    if (!next) throw new Refused({ code: 'conflict', message: `${person.name} isn't found by that address any more. Look at their page again.` })
    if (holdsARole(person) && !mayChangeWhoSignsIn(ctx.role, person.role)) throw new Refused({ code: 'forbidden', message: whoSignsInRefusal(person.name, person.role!, ctx.role) })
    // Which address a freelancer's mail goes to is changed by whoever could change the addresses (ADR 0356).
    if (person.kind === 'freelancer' && ctx.readsLinkOf && !ctx.readsLinkOf(person)) throw new Refused({ code: 'forbidden', message: emailNotYours(person.name) })
    await tx.query('UPDATE people SET email = $2, other_emails = $3 WHERE id = $1', [person.id, next.email, JSON.stringify(next.otherEmails)])
    await emit(ctx, 'person', person.id, await getPerson(tx, person.id))
  },
}

/**
 * Their photo (ADR 0065): the one kept keeps theirs; with none, they take
 * the newest of the others'. Every other photo goes on the list of files to
 * delete, in the same change.
 */
async function movePhoto(ctx: Ctx, intoId: string, ids: string[]) {
  const { tx } = ctx
  const { rows } = await tx.query<{ id: string; photo_key: string; photo_type: string; photo_bytes: number; photo_at: Date }>(
    'SELECT id, photo_key, photo_type, photo_bytes, photo_at FROM people WHERE id = ANY($1::text[]) AND photo_key IS NOT NULL ORDER BY id = $2 DESC, photo_at DESC, id',
    [[intoId, ...ids], intoId]
  )
  const [kept, ...gone] = rows
  if (!kept) return
  for (const g of gone) await queueFile(tx, g.photo_key, true)
  if (kept.id === intoId) return
  // Off the one it came from first: a key is kept by one person only.
  await tx.query('UPDATE people SET photo_key = NULL, photo_type = NULL, photo_bytes = NULL, photo_at = NULL WHERE id = $1', [kept.id])
  await tx.query('UPDATE people SET photo_key = $2, photo_type = $3, photo_bytes = $4, photo_at = $5 WHERE id = $1', [intoId, kept.photo_key, kept.photo_type, kept.photo_bytes, kept.photo_at])
}

/**
 * The phones their links open on (ADR 0114). An old link opens the one person's page from now on, so a phone it knew is
 * known still, and what it has had today (codes sent, wrong ones typed) counts with the one person's. Phones known to a
 * link that had been replaced already, a code not used yet and when a lost link was last sent go.
 */
async function movePhones(ctx: Ctx, into: Person, from: readonly Person[]) {
  for (const table of ['link_devices', 'link_code_events'])
    for (const p of from)
      await ctx.tx.query(`UPDATE ${table} SET person_id = $1, link_hash = $2 WHERE person_id = $3 AND link_hash = $4`, [into.id, linkHash(into.linkToken), p.id, linkHash(p.linkToken)])
  // Signed in with a code (ADR 0312), they stay so, as the one person, whose page has the address they used.
  await ctx.tx.query('UPDATE crew_sessions SET person_id = $1 WHERE person_id = ANY($2::text[])', [into.id, from.map((p) => p.id)])
  for (const table of ['link_devices', 'link_code_events', 'link_codes', 'link_lost', 'crew_sign_in_codes'])
    await ctx.tx.query(`DELETE FROM ${table} WHERE person_id = ANY($1::text[])`, [from.map((p) => p.id)])
}

/**
 * Their offers become the one person's. Two of them offered the same call
 * is one person offered it twice: one is kept (offerKept), holding every
 * day either held, and the other goes, its running late, its hours on site
 * and its guest days on Google Calendar moving to the one kept. Two
 * timesheets for one call can't be one, so that is refused. Says which days
 * on Google Calendar had a guest move to another offer.
 */
async function moveOffers(ctx: Ctx, intoId: string, ids: string[]): Promise<Set<string>> {
  const { tx } = ctx
  const everyone = [intoId, ...ids]
  const { rows } = await tx.query<{ id: string }>('SELECT id FROM offers WHERE person_id = ANY($1::text[]) ORDER BY id', [everyone])
  const offers = await getOffers(tx, rows.map((r) => r.id))
  const { rows: sheets } = await tx.query<{ id: string }>('SELECT id FROM timesheets WHERE id = ANY($1::text[])', [offers.map((o) => o.id)])
  const hasSheet = new Set(sheets.map((s) => s.id))
  const byCall = new Map<string, Offer[]>()
  for (const o of offers) byCall.set(o.callId, [...(byCall.get(o.callId) ?? []), o])

  const gone: string[] = []
  const changed = new Set<string>()
  const onDays = new Set<string>()
  /** The offers whose hours on site are sent again: those that took another's, and every one that moves, as hours say whose they are by their offer. */
  const hours = new Set<string>()
  for (const [callId, same] of byCall) {
    if (same.length < 2) continue
    if (same.filter((o) => hasSheet.has(o.id)).length > 1) {
      const { rows: call } = await tx.query<{ project: string; role: string }>('SELECT project, role FROM crew_calls WHERE id = $1', [callId])
      throw new Refused({
        code: 'conflict',
        message: `Two of them have a timesheet for ${call[0] ? `${call[0].role} on ${call[0].project}` : 'the same job'}. One person has one timesheet for a booking, so sort those out first.`,
      })
    }
    const { kept, days } = offerKept(same, (o) => hasSheet.has(o.id))
    if (days.join() !== kept.days.join()) {
      await tx.query('UPDATE offers SET days = $2 WHERE id = $1', [kept.id, JSON.stringify(days)])
      changed.add(kept.id)
    }
    for (const o of same) {
      if (o.id === kept.id) continue
      // A day they said they'd be late on stays, unless the one kept already has it.
      const { rows: stays } = await tx.query<{ id: string }>(
        `UPDATE running_late r SET offer_id = $1, person_id = $3 WHERE offer_id = $2 AND NOT EXISTS (SELECT 1 FROM running_late k WHERE k.offer_id = $1 AND k.day = r.day) RETURNING id`,
        [kept.id, o.id, intoId]
      )
      for (const l of stays) await emit(ctx, 'runningLate', l.id, await getLate(tx, l.id))
      const { rows: late } = await tx.query<{ id: string }>('DELETE FROM running_late WHERE offer_id = $1 RETURNING id', [o.id])
      for (const l of late) await emitRemoved(ctx, 'runningLate', l.id)
      if (await moveHours(ctx, kept.id, o.id)) hours.add(kept.id)
      const { rows: guests } = await tx.query<{ day_id: string }>(
        `UPDATE calendar_guests g SET offer_id = $1 WHERE offer_id = $2 AND NOT EXISTS (SELECT 1 FROM calendar_guests k WHERE k.offer_id = $1 AND k.day_id = g.day_id) RETURNING day_id`,
        [kept.id, o.id]
      )
      const { rows: twice } = await tx.query<{ day_id: string }>('DELETE FROM calendar_guests WHERE offer_id = $1 RETURNING day_id', [o.id])
      for (const g of [...guests, ...twice]) onDays.add(g.day_id)
      // What went on WhatsApp about it (ADR 0125) follows the offer kept, so an answer to it still finds an offer.
      await tx.query('UPDATE whatsapp_messages SET offer_id = $1 WHERE offer_id = $2', [kept.id, o.id])
      gone.push(o.id)
    }
  }
  if (gone.length) {
    await tx.query('DELETE FROM offers WHERE id = ANY($1::text[])', [gone])
    await emitRemovedAll(ctx, 'offer', gone)
  }
  const { rows: moved } = await tx.query<{ id: string }>('UPDATE offers SET person_id = $1 WHERE person_id = ANY($2::text[]) RETURNING id', [intoId, ids])
  await tx.query('UPDATE whatsapp_messages SET person_id = $1 WHERE person_id = ANY($2::text[])', [intoId, ids])
  for (const m of moved) {
    changed.add(m.id)
    hours.add(m.id)
  }
  const sorted = [...changed].sort()
  if (sorted.length) await emitAll(ctx, 'offer', (await getOffers(tx, sorted)).map((o) => ({ id: o.id, data: o })))
  for (const id of [...hours].sort()) for (const t of await siteTimesOf(tx, id)) await emit(ctx, 'siteTime', t.id, t)
  return onDays
}

/** The hours on site said for an offer that goes (ADR 0284), to the one kept: a day both have keeps the kept one's, with what it lacks filled from the other. */
async function moveHours(ctx: Ctx, keptId: string, goneId: string): Promise<boolean> {
  const said = await siteTimesOf(ctx.tx, goneId)
  for (const t of said) {
    await ctx.tx.query(
      `INSERT INTO site_times (id, offer_id, day, arrived, "left", by_person, saved_at) SELECT $2, $3, day, arrived, "left", by_person, saved_at FROM site_times WHERE id = $1
       ON CONFLICT (offer_id, day) DO UPDATE SET arrived = coalesce(site_times.arrived, EXCLUDED.arrived), "left" = coalesce(site_times."left", EXCLUDED."left")`,
      [t.id, siteTimeId(keptId, t.day), keptId]
    )
    await ctx.tx.query('DELETE FROM site_times WHERE id = $1', [t.id])
    await emitRemoved(ctx, 'siteTime', t.id)
  }
  return said.length > 0
}

/**
 * Who the app has on each day in Google Calendar (ADR 0009), one row a person a day: where two of them are on one, the kept
 * person's stands. Devices are told of each of those days again, as a day names its guests, and of those whose guest has
 * moved to another offer (`onDays`); one taken off the calendar isn't on devices, so it stays off them. What is in Google
 * itself is put right the next time the app looks, as after any change.
 */
async function moveGuests(ctx: Ctx, intoId: string, ids: string[], onDays: Set<string>) {
  const { rows: twice } = await ctx.tx.query<{ day_id: string }>(
    `DELETE FROM calendar_guests g WHERE person_id = ANY($2::text[])
       AND EXISTS (SELECT 1 FROM calendar_guests k WHERE k.day_id = g.day_id AND (k.person_id = $1 OR (k.person_id = ANY($2::text[]) AND k.person_id < g.person_id))) RETURNING day_id`,
    [intoId, ids]
  )
  const { rows: moved } = await ctx.tx.query<{ day_id: string }>('UPDATE calendar_guests SET person_id = $1 WHERE person_id = ANY($2::text[]) RETURNING day_id', [intoId, ids])
  for (const g of [...twice, ...moved]) onDays.add(g.day_id)
  if (onDays.size) for (const d of await readDaysById(ctx.tx, [...onDays])) if (d.state !== 'removed') await emit(ctx, 'calendarDay', d.id, dayEntity(d))
}

/**
 * What a person has one of. Their own calendar (ADR 0044): the one kept
 * keeps theirs, or else takes the first of the others', whose id becomes
 * theirs. A leave allowance for a year (ADR 0024): the one kept keeps
 * theirs for a year both have, as it's a setting, not leave taken.
 */
async function moveOneEach(ctx: Ctx, intoId: string, ids: string[]) {
  const { tx } = ctx
  const { rows: cals } = await tx.query<{ id: string }>('SELECT id FROM own_calendars WHERE person_id = ANY($1::text[]) ORDER BY id', [ids])
  const has = await getOwnCalendar(tx, intoId)
  for (const [i, c] of cals.entries()) {
    if (!has && i === 0) {
      await tx.query(
        `INSERT INTO own_calendars (id, person_id, address, added_by, added_at, read_at, tried_at, problem, busy, until_day)
         SELECT $2, $2, address, added_by, added_at, read_at, tried_at, problem, busy, until_day FROM own_calendars WHERE id = $1`,
        [c.id, intoId]
      )
    }
    await tx.query('DELETE FROM own_calendars WHERE id = $1', [c.id])
    await emitRemoved(ctx, 'ownCalendar', c.id)
  }
  if (!has && cals.length) await emit(ctx, 'ownCalendar', intoId, await getOwnCalendar(tx, intoId))

  const { rows: dropped } = await tx.query<{ id: string }>(
    `DELETE FROM leave_allowances a WHERE person_id = ANY($1::text[])
       AND (EXISTS (SELECT 1 FROM leave_allowances k WHERE k.person_id = $2 AND k.year = a.year)
         OR EXISTS (SELECT 1 FROM leave_allowances o WHERE o.person_id = ANY($1::text[]) AND o.year = a.year AND o.id < a.id))
     RETURNING id`,
    [ids, intoId]
  )
  if (dropped.length) await emitRemovedAll(ctx, 'leaveAllowance', dropped.map((d) => d.id))
  // Moved under the kept person's own id for the year, as every read finds an allowance by it (audit, 20 October 2026, finding 8):
  // kept under the old person's id it was never found again, and the balance fell back to the default.
  const { rows: moved } = await tx.query<{ was: string; id: string }>(
    `UPDATE leave_allowances a SET person_id = $1, id = $1 || '-' || a.year FROM leave_allowances o
      WHERE o.id = a.id AND a.person_id = ANY($2::text[]) RETURNING o.id AS was, a.id`,
    [intoId, ids]
  )
  if (moved.length) await emitRemovedAll(ctx, 'leaveAllowance', moved.map((m) => m.was).sort())
  for (const m of moved.sort((x, y) => x.id.localeCompare(y.id))) await emit(ctx, 'leaveAllowance', m.id, await getAllowanceById(tx, m.id))
}

/**
 * Votes for the purchase list (ADR 0077): one a person, kept by the request
 * and the person together. The kept person's vote stands; another's vote
 * becomes theirs where they hadn't voted, and goes where they had.
 */
async function moveVotes(ctx: Ctx, intoId: string, ids: string[]) {
  const { rows } = await ctx.tx.query<{ id: string; request_id: string }>('SELECT id, request_id FROM purchase_votes WHERE person_id = ANY($1::text[]) ORDER BY id', [ids])
  for (const r of rows) {
    await ctx.tx.query('DELETE FROM purchase_votes WHERE id = $1', [r.id])
    await emitRemoved(ctx, 'purchaseVote', r.id)
    const to = voteId(r.request_id, intoId)
    if (await getVote(ctx.tx, to)) continue
    await ctx.tx.query('INSERT INTO purchase_votes (id, request_id, person_id) VALUES ($1, $2, $3)', [to, r.request_id, intoId])
    await emit(ctx, 'purchaseVote', to, await getVote(ctx.tx, to))
  }
}
