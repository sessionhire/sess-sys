import { byLayoutKind, limitFaults, MOST_LAID_OUT, NOT_ON_A_PLAN, PLAN_3D, type CommandArgs, type JobRoom, type LayoutItem } from '@sh/shared'
import type { Queryable } from '../db.ts'
import { emit, emitRemoved, emitRemovedAll, Refused, type Ctx } from '../kernel.ts'

/**
 * Jobs laid out in their venues (ADR 0335): which rooms a job is in and what
 * goes where. Each is one job's, on one 3D plan, and goes with either.
 * Whoever reads the plan reads them, as its marks are.
 */

const COLS = 'id, project_id, plan_id, kind, name, at, up_m, turn, width_m, height_m, depth_m, hung, weight_kg, hangs_from, cols, rows, line_id, note, drawing, pa_array, rise_m, panels_kg'

type Row = Record<string, any>

const toItem = (r: Row): LayoutItem => ({
  id: r.id,
  projectId: r.project_id,
  planId: r.plan_id,
  kind: r.kind,
  name: r.name,
  at: r.at,
  up: r.up_m,
  turn: r.turn,
  width: r.width_m,
  height: r.height_m,
  depth: r.depth_m,
  hung: r.hung,
  weightKg: r.weight_kg,
  hangsFrom: r.hangs_from,
  cols: r.cols,
  rows: r.rows,
  lineId: r.line_id,
  note: r.note,
  drawing: r.drawing,
  array: r.pa_array ?? null,
  rise: r.rise_m ?? 0,
  panelsKg: r.panels_kg ?? null,
})
const toRoom = (r: Row): JobRoom => ({ id: r.id, projectId: r.project_id, planId: r.plan_id })

export async function getLayoutItem(q: Queryable, id: string): Promise<LayoutItem | undefined> {
  const { rows } = await q.query(`SELECT ${COLS} FROM venue_layout_items WHERE id = $1`, [id])
  return rows[0] ? toItem(rows[0]) : undefined
}
export async function getJobRoom(q: Queryable, id: string): Promise<JobRoom | undefined> {
  const { rows } = await q.query('SELECT id, project_id, plan_id FROM job_rooms WHERE id = $1', [id])
  return rows[0] ? toRoom(rows[0]) : undefined
}

/** What a job has in one room, by kind and name as the app lists it. */
export async function layoutOf(q: Queryable, projectId: string, planId: string): Promise<LayoutItem[]> {
  const { rows } = await q.query(`SELECT ${COLS} FROM venue_layout_items WHERE project_id = $1 AND plan_id = $2`, [projectId, planId])
  return rows.map(toItem).sort(byLayoutKind)
}

/** The plans a job says it's in, or has something in. */
export async function jobRoomPlans(q: Queryable, projectId: string): Promise<{ planId: string }[]> {
  const { rows } = await q.query<{ plan_id: string }>(
    'SELECT plan_id FROM job_rooms WHERE project_id = $1 UNION SELECT plan_id FROM venue_layout_items WHERE project_id = $1 ORDER BY plan_id',
    [projectId],
  )
  return rows.map((r) => ({ planId: r.plan_id }))
}

/** What's laid out in a room sent again, as who reads it has changed with the plan (reading.ts). */
export async function sendLayoutsIn(ctx: Ctx, planId: string) {
  const { rows } = await ctx.tx.query<Row>(`SELECT ${COLS} FROM venue_layout_items WHERE plan_id = $1 ORDER BY id`, [planId])
  for (const r of rows) await emit(ctx, 'layoutItem', r.id, toItem(r))
  const { rows: rooms } = await ctx.tx.query<Row>('SELECT id, project_id, plan_id FROM job_rooms WHERE plan_id = $1 ORDER BY id', [planId])
  for (const r of rooms) await emit(ctx, 'jobRoom', r.id, toRoom(r))
}

/** All of it gone, as the plan is removed. */
export async function removeLayoutsIn(ctx: Ctx, planId: string) {
  const { rows } = await ctx.tx.query<{ id: string }>('DELETE FROM venue_layout_items WHERE plan_id = $1 RETURNING id', [planId])
  await emitRemovedAll(ctx, 'layoutItem', rows.map((r) => r.id).sort())
  const { rows: rooms } = await ctx.tx.query<{ id: string }>('DELETE FROM job_rooms WHERE plan_id = $1 RETURNING id', [planId])
  await emitRemovedAll(ctx, 'jobRoom', rooms.map((r) => r.id).sort())
}

/** The plan and the job it's for, both held so neither goes at the same moment. */
async function room(ctx: Ctx, projectId: string, planId: string) {
  const { rows } = await ctx.tx.query('SELECT 1 FROM attachments WHERE id = $1 AND kind = $2 AND venue_id IS NOT NULL FOR SHARE', [planId, PLAN_3D])
  if (!rows.length) throw new Refused({ code: 'not-found', message: NOT_ON_A_PLAN })
  const { rows: jobs } = await ctx.tx.query('SELECT 1 FROM projects WHERE id = $1 FOR SHARE', [projectId])
  if (!jobs.length) throw new Refused({ code: 'not-found', message: 'That job no longer exists.' })
}

type VenueLayoutCommand = 'layoutItem.save' | 'layoutItem.remove' | 'jobRoom.add' | 'jobRoom.remove'
type Handler<N extends VenueLayoutCommand> = (ctx: Ctx, args: CommandArgs<N>) => Promise<void>

export const venueLayoutHandlers: { [N in VenueLayoutCommand]: Handler<N> } = {
  async 'layoutItem.save'(ctx, a) {
    await room(ctx, a.projectId, a.planId)
    const was = await getLayoutItem(ctx.tx, a.id)
    // The id is the device's to choose, so one already used would write over another job's.
    if (was && was.projectId !== a.projectId) throw new Refused({ code: 'conflict', message: 'That is in another job’s layout.' })
    if (!was) {
      const { rows } = await ctx.tx.query<{ n: number }>('SELECT count(*)::int AS n FROM venue_layout_items WHERE project_id = $1', [a.projectId])
      if (rows[0]!.n >= MOST_LAID_OUT)
        throw new Refused({ code: 'conflict', message: `A job can have up to ${MOST_LAID_OUT} things laid out. Remove some first.` })
    }
    // An app from before a speaker could be an array says nothing of one, so it stays as it was (ADR 0343); only a speaker has one.
    const array = a.kind !== 'speaker' ? null : a.array !== undefined ? a.array : (was?.array ?? null)
    // Kept that way, it is still held to what its maker allows, hung or stood as it's now said to be.
    const [over] = array && a.array === undefined ? limitFaults(array, a.hung) : []
    if (over) throw new Refused({ code: 'invalid', message: over })
    // The same of one from before seats could rise towards the back (ADR 0347); only seats do.
    const rise = a.kind !== 'seats' ? 0 : a.rise !== undefined ? a.rise : (was?.rise ?? 0)
    // And of one from before a screen kept what its panels weigh (ADR 0368); only a screen has panels.
    const panelsKg = a.kind !== 'screen' ? null : a.panelsKg !== undefined ? a.panelsKg : (was?.panelsKg ?? null)
    await ctx.tx.query(
      `INSERT INTO venue_layout_items (${COLS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
       ON CONFLICT (id) DO UPDATE SET plan_id = $3, kind = $4, name = $5, at = $6, up_m = $7, turn = $8, width_m = $9, height_m = $10, depth_m = $11, hung = $12, weight_kg = $13, hangs_from = $14,
         cols = $15, rows = $16, line_id = $17, note = $18, drawing = $19, pa_array = $20, rise_m = $21, panels_kg = $22`,
      [
        a.id,
        a.projectId,
        a.planId,
        a.kind,
        a.name,
        JSON.stringify(a.at),
        a.up,
        a.turn,
        a.width,
        a.height,
        a.depth,
        a.hung,
        a.weightKg,
        a.hangsFrom,
        a.cols,
        a.rows,
        a.lineId,
        a.note,
        a.drawing,
        array && JSON.stringify(array),
        rise,
        panelsKg,
      ],
    )
    await emit(ctx, 'layoutItem', a.id, await getLayoutItem(ctx.tx, a.id))
  },

  async 'layoutItem.remove'(ctx, a) {
    // Removed once is removed: a second device's Remove finds nothing to do.
    const { rows } = await ctx.tx.query('DELETE FROM venue_layout_items WHERE id = $1 AND project_id = $2 RETURNING id', [a.id, a.projectId])
    if (rows.length) await emitRemoved(ctx, 'layoutItem', a.id)
  },

  async 'jobRoom.add'(ctx, a) {
    await room(ctx, a.projectId, a.planId)
    // Said by two people is said once.
    const { rows } = await ctx.tx.query(
      `INSERT INTO job_rooms (id, project_id, plan_id) SELECT $1, $2, $3 WHERE NOT EXISTS (SELECT 1 FROM job_rooms WHERE project_id = $2 AND plan_id = $3)
       ON CONFLICT (id) DO NOTHING RETURNING id`,
      [a.id, a.projectId, a.planId],
    )
    if (rows.length) await emit(ctx, 'jobRoom', a.id, await getJobRoom(ctx.tx, a.id))
  },

  async 'jobRoom.remove'(ctx, a) {
    const { rows } = await ctx.tx.query('DELETE FROM job_rooms WHERE id = $1 AND project_id = $2 RETURNING id', [a.id, a.projectId])
    if (rows.length) await emitRemoved(ctx, 'jobRoom', a.id)
  },
}
