import { departmentInWords, joinedPhaseName, joinedText, JOB_NOTES_LENGTH, kitDaysOf, loadOutId, quotedTwice, stepId, tailOf, type CommandArgs, type JobStep } from '@sh/shared'
import { dayEntity, readDaysById } from '../calendar/store.ts'
import { as, movePlaces, type Place } from '../combine.ts'
import { getConsumableUse } from '../consumables/store.ts'
import { getCalls } from '../crew/store.ts'
import { moveDebriefs } from '../debriefs/combine.ts'
import { getAttachment } from '../documents/attachments.ts'
import { getJobPhoto } from '../documents/job-photos.ts'
import { getDamageStatement, getJobBilling, getQuote, getQuoteEmail, jobBillingFor } from '../finance/store.ts'
import { emit, emitAll, emitRemoved, emitRemovedAll, Refused, type Ctx } from '../kernel.ts'
import { getFlySheet } from '../fly-sheets/store.ts'
import { getLoadOut } from '../load-outs/store.ts'
import { getSiteTime } from '../site-times/store.ts'
import { getStep } from '../steps/store.ts'
import { getCount } from '../stock/counts.ts'
import { getFault } from '../stock/faults.ts'
import { getKitLine } from '../stock/kit.ts'
import { getMovement } from '../stock/moves.ts'
import { emitOrder } from '../subhire/store.ts'
import { moveTaskIds } from '../tasks/combine.ts'
import { getJobRoom, getLayoutItem } from '../documents/venue-layout.ts'
import { getTask } from '../tasks/store.ts'
import { getTracker } from '../trackers/store.ts'
import { getBooking } from '../vehicles/store.ts'
import { renameCalls } from './handlers.ts'
import { getPhases, getProject } from './store.ts'

/**
 * Making one job of several (ADR 0053): a festival the calendar had as a job a department is one job again. Everything on
 * the others goes onto the one kept, told to devices as it moves, and the others go. Deleting a job takes some of what
 * names it along without a word (its debriefs, its load-out check, what it used), and leaves the rest pointing at a job
 * that isn't there, so everything is moved first. The lists below are every place a job's id is kept (ADR 0305): a new one
 * goes in one of them, or server/test/combine-places.test.ts fails.
 */

/** What says its job in a column, and has nothing else to change with it. */
const MOVED: readonly Place[] = [
  // The calls carry their job's name too, so devices are told of them once it has its new one, below.
  { table: 'crew_calls', columns: ['project_id'] },
  { table: 'kit_lines', columns: ['project_id'], told: as('kitLine', getKitLine) },
  { table: 'faults', columns: ['project_id'], told: as('fault', getFault) },
  { table: 'movements', columns: ['project_id'], told: as('movement', getMovement) },
  { table: 'consumable_uses', columns: ['project_id'], told: as('consumableUse', getConsumableUse) },
  { table: 'vehicle_bookings', columns: ['project_id'], told: as('vehicleBooking', getBooking) },
  { table: 'subhire_orders', columns: ['project_id'], told: emitOrder },
  { table: 'job_photos', columns: ['project_id'], told: as('jobPhoto', getJobPhoto) },
  // What it has laid out in its venue and the rooms it's in (ADR 0335). A room two of them are in is said twice, which reads as once.
  { table: 'venue_layout_items', columns: ['project_id'], told: as('layoutItem', getLayoutItem) },
  { table: 'job_rooms', columns: ['project_id'], told: as('jobRoom', getJobRoom) },
  { table: 'fly_sheets', columns: ['project_id'], told: as('flySheet', getFlySheet) },
  { table: 'attachments', columns: ['project_id'], told: as('attachment', getAttachment) },
  { table: 'quotes', columns: ['project_id'], told: as('quote', getQuote) },
  // The emails of a deleted version aren't on devices, as the version isn't (ADR 0135).
  {
    table: 'quote_emails',
    columns: ['project_id'],
    told: as('quoteEmail', async (q, id) => {
      const e = await getQuoteEmail(q, id)
      return e && (await getQuote(q, e.quoteId)) ? e : undefined
    }),
  },
  { table: 'tasks', columns: ['project_id'], told: as('task', getTask) },
  // Only the server keeps these. An email thread left without its job would have its next email read as a new enquiry, and an
  // order in the old system left matched to a job that's gone would be counted twice in what products earn.
  { table: 'mail_threads', columns: ['project_id'] },
  { table: 'mail_reads', columns: ['project_id'] },
  { table: 'rms_matches', columns: ['project_id'] },
  { table: 'calendar_imports', columns: ['project_id'] },
  { table: 'damage_emails', columns: ['project_id'] },
  { table: 'damage_email_sends', columns: ['project_id'] },
  { table: 'whatsapp_messages', columns: ['project_id'] },
  { table: 'push_sent', columns: ['project_id'] },
]

/** Every column that says a job, moved as it is or in a way of its own below. */
export const JOB_MOVED: readonly string[] = [
  ...MOVED.flatMap((p) => p.columns.map((c) => `${p.table}.${c}`)),
  ...['phases', 'job_steps', 'job_ranks', 'calendar_days', 'kit_notes_read', 'debriefs', 'load_outs', 'damage_statements', 'job_billing'].map((t) => `${t}.project_id`),
]
/** The ones left to go with their job, and why. */
export const JOB_LEFT: Readonly<Record<string, string>> = {
  'job_stops.project_id': 'What Undo puts back in the half minute after a job is cancelled (ADR 0220): a job that is part of another by then is not cancelled any more.',
}

export const mergeJobHandlers = {
  async 'project.merge'(ctx: Ctx, a: CommandArgs<'project.merge'>) {
    const into = await getProject(ctx.tx, a.id, true)
    if (!into) throw new Refused({ code: 'not-found', message: 'That job no longer exists.' })
    const from = []
    for (const id of a.from) {
      const job = await getProject(ctx.tx, id, true)
      if (!job) throw new Refused({ code: 'not-found', message: 'One of those jobs no longer exists. Look at the list again.' })
      from.push(job)
    }
    const all = [into, ...from]
    // A job brought in is left off the jobs calendar and one made in the app is written to it, so the two can't be one job.
    const made = all.find((j) => !j.sourceCalendar)
    const brought = all.find((j) => j.sourceCalendar)
    if (made && brought)
      throw new Refused({ code: 'conflict', message: `${made.name} was made in the app and ${brought.name} was brought in from Google Calendar, so they stay as separate jobs.` })
    const ids = from.map((j) => j.id)
    const { rows: quoted } = await ctx.tx.query<{ project_id: string }>('SELECT DISTINCT project_id FROM quotes WHERE project_id = ANY($1::text[]) ORDER BY project_id', [[a.id, ...ids]])
    if (quoted.length > 1)
      throw new Refused({ code: 'conflict', message: quotedTwice(all.filter((j) => quoted.some((q) => q.project_id === j.id)).map((j) => j.name)) })

    // Each job's days keep what its name said: EP's "Smirnoff LX" Show is the phase Smirnoff LX, and its calls are for LX.
    const { rows: phaseRows } = await ctx.tx.query<{ id: string; project_id: string; name: string }>(
      'SELECT id, project_id, name FROM phases WHERE project_id = ANY($1::text[]) ORDER BY id',
      [[a.id, ...ids]]
    )
    for (const ph of phaseRows) {
      const job = all.find((j) => j.id === ph.project_id)!
      const name = joinedPhaseName(ph.name, tailOf(job.name, a.name), job.kind)
      if (name !== ph.name) await ctx.tx.query('UPDATE phases SET name = $2 WHERE id = $1', [ph.id, name])
    }
    for (const job of all) {
      const department = departmentInWords(tailOf(job.name, a.name))
      if (department) await ctx.tx.query('UPDATE crew_calls SET department = $2 WHERE project_id = $1 AND department IS NULL', [job.id, department])
    }
    const { rows: hours } = await ctx.tx.query<{ id: string }>(
      'SELECT t.id FROM site_times t JOIN offers o ON o.id = t.offer_id JOIN crew_calls c ON c.id = o.call_id WHERE c.project_id = ANY($1::text[]) ORDER BY t.id',
      [ids]
    )

    const first = <T,>(pick: (j: (typeof all)[number]) => T | null | undefined) => all.map(pick).find((v) => v !== null && v !== undefined) ?? null
    // The one job is at the first place any of them is, so the days of one that was somewhere else say where they are themselves.
    const venueId = first((j) => j.venueId)
    for (const job of all)
      if (job.venueId && job.venueId !== venueId) await ctx.tx.query('UPDATE phases SET venue_id = $2 WHERE project_id = $1 AND venue_id IS NULL', [job.id, job.venueId])
    // A call for all of its job is for every phase on its days: on the one job that would be the others' too, with a calendar
    // invite for each. So one whose days are all in one phase of its own job goes onto that phase.
    await ctx.tx.query(
      `UPDATE crew_calls c SET phase_id = ph.id FROM phases ph
        WHERE c.project_id = ANY($1::text[]) AND c.phase_id IS NULL AND ph.project_id = c.project_id AND ph.start_day <= c.start_day AND c.end_day <= ph.end_day
          AND NOT EXISTS (SELECT 1 FROM phases o WHERE o.project_id = c.project_id AND o.id <> ph.id AND o.start_day <= c.end_day AND c.start_day <= o.end_day)`,
      [[a.id, ...ids]]
    )

    // Everything on the others becomes this job's, told to devices as it moves: its days first, as the rest is on them.
    await ctx.tx.query('UPDATE phases SET project_id = $1 WHERE project_id = ANY($2::text[])', [a.id, ids])
    await emitAll(ctx, 'phase', (await getPhases(ctx.tx, phaseRows.map((p) => p.id))).map((p) => ({ id: p.id, data: p })))
    await movePlaces(ctx, MOVED, a.id, ids)
    // Hours on site (ADR 0284) say their job by the call they're of.
    for (const { id } of hours) await emit(ctx, 'siteTime', id, await getSiteTime(ctx.tx, id))
    await moveTaskIds(ctx, 'job', a.id, ids)
    await moveSteps(ctx, a.id, ids)
    // A job's place on the Board stays with the job kept; the others' go with them (ADR 0143).
    const ranked = (await ctx.tx.query<{ project_id: string }>('DELETE FROM job_ranks WHERE project_id = ANY($1::text[]) RETURNING project_id', [ids])).rows
    await emitRemovedAll(ctx, 'jobRank', ranked.map((r) => r.project_id))
    const { rows: days } = await ctx.tx.query<{ id: string }>('UPDATE calendar_days SET project_id = $1 WHERE project_id = ANY($2::text[]) RETURNING id', [a.id, ids])
    // One taken off the calendar isn't on devices any more, so it stays off them.
    if (days.length) for (const d of await readDaysById(ctx.tx, days.map((r) => r.id))) if (d.state !== 'removed') await emit(ctx, 'calendarDay', d.id, dayEntity(d))
    // Their notes are joined below, so what was read of them for kit is read again.
    const { rows: read } = await ctx.tx.query<{ project_id: string }>('DELETE FROM kit_notes_read WHERE project_id = ANY($1::text[]) RETURNING project_id', [[a.id, ...ids]])
    await emitRemovedAll(ctx, 'notesRead', read.map((r) => r.project_id).sort())
    await moveDebriefs(ctx, 'project_id', a.id, ids)
    await moveLoadOuts(ctx, a.id, ids)
    await moveDamageStatements(ctx, a.id, ids)
    await moveBilling(ctx, a.id, ids)
    await moveTrackers(ctx, a.id, ids, a.name)
    await moveCounted(ctx, a.id, ids)

    // The notes for the crew and the office notes are each joined with their own kind (ADR 0151), so neither crosses over.
    const joined = (pick: (j: (typeof all)[number]) => string) => joinedText(all.map(pick), JOB_NOTES_LENGTH).text
    await ctx.tx.query(
      'UPDATE projects SET name = $2, notes = $3, client_id = $4, venue_id = $5, prep_days = $6, return_days = $7, office_notes = $8, cabled = $9, hire = $10, made_on = $11 WHERE id = $1',
      [
        a.id,
        a.name,
        joined((j) => j.notes),
        first((j) => j.clientId),
        venueId,
        Math.max(...all.map((j) => kitDaysOf(j).prep)),
        Math.max(...all.map((j) => kitDaysOf(j).back)),
        joined((j) => j.officeNotes ?? ''),
        // How its screens are cabled goes with the quote they are on (ADR 0217): only one of the jobs has a quote.
        first((j) => (j.cabled?.length ? JSON.stringify(j.cabled) : null)),
        // How a dry hire is handed over (ADR 0183).
        first((j) => (j.hire ? JSON.stringify(j.hire) : null)),
        // The day the last of them was put in (ADR 0306), so work the app is to follow the billing of still is.
        all.flatMap((j) => j.madeOn ?? []).sort().at(-1) ?? null,
      ]
    )
    await ctx.tx.query('DELETE FROM projects WHERE id = ANY($1::text[])', [ids])
    await emitRemovedAll(ctx, 'project', ids)
    await emit(ctx, 'project', a.id, await getProject(ctx.tx, a.id))
    // The calls carry the job's name and their phases' (renameCalls), and any department just given.
    await renameCalls(ctx, { projectId: a.id })
    const { rows: onJob } = await ctx.tx.query<{ id: string }>('SELECT id FROM crew_calls WHERE project_id = $1 ORDER BY id', [a.id])
    await emitAll(ctx, 'crewCall', (await getCalls(ctx.tx, onJob.map((r) => r.id))).map((c) => ({ id: c.id, data: c })))
  },
}

/** A job has one of each step (ADR 0073): this job's stays; a step only another had becomes this job's. */
async function moveSteps(ctx: Ctx, into: string, ids: readonly string[]) {
  const { rows: steps } = await ctx.tx.query<{ id: string; step: JobStep }>(
    'SELECT id, step FROM job_steps WHERE project_id = ANY($1::text[]) ORDER BY done_at IS NULL, owner_id IS NULL, id',
    [ids]
  )
  const { rows: kept } = await ctx.tx.query<{ step: JobStep }>('SELECT step FROM job_steps WHERE project_id = $1', [into])
  const taken = new Set(kept.map((r) => r.step))
  for (const r of steps) {
    if (!taken.has(r.step)) {
      taken.add(r.step)
      const to = stepId(into, r.step)
      await ctx.tx.query('INSERT INTO job_steps (id, project_id, step, owner_id, due_on, done_at, done_by) SELECT $2, $3, step, owner_id, due_on, done_at, done_by FROM job_steps WHERE id = $1', [r.id, to, into])
      await emit(ctx, 'jobStep', to, await getStep(ctx.tx, to))
    }
    await ctx.tx.query('DELETE FROM job_steps WHERE id = $1', [r.id])
    await emitRemoved(ctx, 'jobStep', r.id)
  }
}

/**
 * Load-out checks (ADR 0302): a job has one, known by the job. Another's becomes this job's; where both have one, they're
 * one check of both their vans, with the pieces and what was short of each added up, by whoever checked last.
 */
async function moveLoadOuts(ctx: Ctx, into: string, ids: readonly string[]) {
  const to = loadOutId(into)
  const { rows } = await ctx.tx.query<{ id: string }>('SELECT id FROM load_outs WHERE project_id = ANY($1::text[]) ORDER BY saved_at, id', [ids])
  for (const { id } of rows) {
    const kept = await getLoadOut(ctx.tx, to)
    if (!kept) await ctx.tx.query('UPDATE load_outs SET id = $2, project_id = $3 WHERE id = $1', [id, to, into])
    else {
      const short = kept.short.map((s) => ({ ...s }))
      for (const s of (await getLoadOut(ctx.tx, id))!.short) {
        const same = short.find((x) => x.modelId === s.modelId)
        if (same) same.qty += s.qty
        else short.push(s)
      }
      await ctx.tx.query(
        `UPDATE load_outs k SET pieces = k.pieces + t.pieces, short = $3::jsonb, by_person = CASE WHEN t.saved_at > k.saved_at THEN t.by_person ELSE k.by_person END, saved_at = greatest(k.saved_at, t.saved_at)
           FROM load_outs t WHERE k.id = $1 AND t.id = $2`,
        [to, id, JSON.stringify(short)]
      )
      await ctx.tx.query('DELETE FROM load_outs WHERE id = $1', [id])
    }
    await emitRemoved(ctx, 'loadOut', id)
    await emit(ctx, 'loadOut', to, await getLoadOut(ctx.tx, to))
  }
}

/** Damage statements (ADR 0252): one a job, known by the job. This job's choice about VAT stands, with the last time either's went to the client. */
async function moveDamageStatements(ctx: Ctx, into: string, ids: readonly string[]) {
  const later = (at: string, column: string) => `${column} = CASE WHEN EXCLUDED.${at} > coalesce(damage_statements.${at}, '-infinity') THEN EXCLUDED.${column} ELSE damage_statements.${column} END`
  const { rows } = await ctx.tx.query<{ project_id: string }>('SELECT project_id FROM damage_statements WHERE project_id = ANY($1::text[]) ORDER BY project_id', [ids])
  for (const { project_id: id } of rows) {
    await ctx.tx.query(
      `INSERT INTO damage_statements (project_id, vat, emailed_at, emailed_to, emailed_by, sent_otherwise_at, sent_otherwise_by)
       SELECT $2, vat, emailed_at, emailed_to, emailed_by, sent_otherwise_at, sent_otherwise_by FROM damage_statements WHERE project_id = $1
       ON CONFLICT (project_id) DO UPDATE SET ${[
         ...['emailed_at', 'emailed_to', 'emailed_by'].map((c) => later('emailed_at', c)),
         ...['sent_otherwise_at', 'sent_otherwise_by'].map((c) => later('sent_otherwise_at', c)),
       ].join(', ')}`,
      [id, into]
    )
    await ctx.tx.query('DELETE FROM damage_statements WHERE project_id = $1', [id])
    await emitRemoved(ctx, 'damageStatement', id)
  }
  if (rows.length) await emit(ctx, 'damageStatement', into, await getDamageStatement(ctx.tx, into))
}

/**
 * What was said of a job's billing (ADR 0306): of the one job only where it was said alike of every one of them, as nobody has
 * said it of the rest. Otherwise the whole is asked about again.
 */
async function moveBilling(ctx: Ctx, into: string, ids: readonly string[]) {
  const said = await jobBillingFor(ctx.tx, [into, ...ids])
  if (!said.size) return
  const alike = said.size === ids.length + 1 && new Set([...said.values()].map((b) => b.how)).size === 1
  const go = [...said.keys()].filter((id) => id !== into || !alike).sort()
  await ctx.tx.query('DELETE FROM job_billing WHERE project_id = ANY($1::text[])', [go])
  await emitRemovedAll(ctx, 'jobBilling', go)
}

/** Where a tracker was last seen names the job its item was with (ADR 0107), by the job's name as well. */
async function moveTrackers(ctx: Ctx, into: string, ids: readonly string[], name: string) {
  const { rows } = await ctx.tx.query<{ id: string }>(
    `UPDATE trackers SET place = place || jsonb_build_object('jobId', $1::text, 'job', $3::text) WHERE place->>'jobId' = ANY($2::text[]) RETURNING id`,
    [into, [into, ...ids], name]
  )
  for (const id of rows.map((r) => r.id).sort()) await emit(ctx, 'tracker', id, await getTracker(ctx.tx, id))
}

/** A count of a shelf says which of what wasn't there was out with a job (ADR 0030). */
async function moveCounted(ctx: Ctx, into: string, ids: readonly string[]) {
  const { rows } = await ctx.tx.query<{ id: string }>(
    `UPDATE counts SET items = (
         SELECT jsonb_agg(CASE WHEN i->>'projectId' = ANY($2::text[]) THEN i || jsonb_build_object('projectId', $1::text) ELSE i END ORDER BY n) FROM jsonb_array_elements(items) WITH ORDINALITY x(i, n))
       WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(items) i WHERE i->>'projectId' = ANY($2::text[])) RETURNING id`,
    [into, ids]
  )
  for (const id of rows.map((r) => r.id).sort()) await emit(ctx, 'count', id, await getCount(ctx.tx, id))
}
