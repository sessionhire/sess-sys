import { byKindAndName, NOT_ON_A_PLAN, PLAN_3D, type CommandArgs, type VenueMark } from '@sh/shared'
import type { Queryable } from '../db.ts'
import { emit, emitRemoved, emitRemovedAll, Refused, type Ctx } from '../kernel.ts'

/**
 * Marks on venues' 3D plans (ADR 0325): rigging points, power, doors and
 * the way in. Each is on one plan for good, and goes with it. Whoever
 * reads the plan reads them, the crew too for one that's for them (ADR
 * 0330); the venue feed doesn't give them.
 */

const COLS = 'id, plan_id, kind, name, points, height_m, load_kg, source, supply, width_m, high_m, note, drawing'

type Row = Record<string, any>

const toMark = (r: Row): VenueMark => ({
  id: r.id,
  planId: r.plan_id,
  kind: r.kind,
  name: r.name,
  points: r.points,
  height: r.height_m,
  loadKg: r.load_kg,
  source: r.source,
  supply: r.supply,
  width: r.width_m,
  high: r.high_m,
  note: r.note,
  drawing: r.drawing,
})

async function getVenueMark(q: Queryable, id: string): Promise<VenueMark | undefined> {
  const { rows } = await q.query(`SELECT ${COLS} FROM venue_marks WHERE id = $1`, [id])
  return rows[0] ? toMark(rows[0]) : undefined
}

/** A plan's marks, by kind and name as the app lists them. */
export async function marksOf(q: Queryable, planId: string): Promise<VenueMark[]> {
  const { rows } = await q.query(`SELECT ${COLS} FROM venue_marks WHERE plan_id = $1`, [planId])
  return rows.map(toMark).sort(byKindAndName)
}

/** A plan's marks sent again, as who reads them has changed with it (reading.ts). */
export async function sendMarksOf(ctx: Ctx, planId: string) {
  for (const m of await marksOf(ctx.tx, planId)) await emit(ctx, 'venueMark', m.id, m)
}

/** A plan's marks gone, as it's removed itself. */
export async function removeMarksOf(ctx: Ctx, planId: string) {
  const { rows } = await ctx.tx.query<{ id: string }>('DELETE FROM venue_marks WHERE plan_id = $1 RETURNING id', [planId])
  await emitRemovedAll(ctx, 'venueMark', rows.map((r) => r.id))
}

type VenueMarkCommand = 'venueMark.save' | 'venueMark.remove'
type Handler<N extends VenueMarkCommand> = (ctx: Ctx, args: CommandArgs<N>) => Promise<void>

export const venueMarkHandlers: { [N in VenueMarkCommand]: Handler<N> } = {
  async 'venueMark.save'(ctx, a) {
    // Held while it's marked, so a plan removed at the same moment takes this with it.
    const { rows } = await ctx.tx.query('SELECT 1 FROM attachments WHERE id = $1 AND kind = $2 AND venue_id IS NOT NULL FOR SHARE', [a.planId, PLAN_3D])
    if (!rows.length) throw new Refused({ code: 'not-found', message: NOT_ON_A_PLAN })
    const was = await getVenueMark(ctx.tx, a.id)
    // The id is the device's to choose, so one already used would write over another plan's.
    if (was && was.planId !== a.planId) throw new Refused({ code: 'conflict', message: 'That mark is on another plan.' })
    await ctx.tx.query(
      `INSERT INTO venue_marks (${COLS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (id) DO UPDATE SET kind = $3, name = $4, points = $5, height_m = $6, load_kg = $7, source = $8, supply = $9, width_m = $10, high_m = $11, note = $12, drawing = $13`,
      [a.id, a.planId, a.kind, a.name, JSON.stringify(a.points), a.height, a.loadKg, a.source, a.supply, a.width, a.high, a.note, a.drawing]
    )
    await emit(ctx, 'venueMark', a.id, await getVenueMark(ctx.tx, a.id))
  },

  async 'venueMark.remove'(ctx, a) {
    // Removed once is removed: a second device's Remove finds nothing to do.
    const { rows } = await ctx.tx.query('DELETE FROM venue_marks WHERE id = $1 RETURNING id', [a.id])
    if (rows.length) await emitRemoved(ctx, 'venueMark', a.id)
  },
}
