import { bySight, MOST_SIGHTS, NOT_ON_A_PLAN, PLAN_3D, VENUE_SIGHT_FILE_ACTION, type CommandArgs, type VenueSight, type VenueSightDetails } from '@sh/shared'
import type { Db, Queryable } from '../db.ts'
import { emit, emitRemoved, emitRemovedAll, Refused, serverChange, type Ctx } from '../kernel.ts'
import { recordArgs, withFile, type Who } from './actions.ts'
import type { DocumentFiles } from './files.ts'
import { claimFile, queueFile } from './store.ts'

/**
 * What venues look like (ADR 0337): 360 photos and scans on their 3D plans.
 * Each is on one plan for good, has one file for good, and goes with the
 * plan. Whoever reads the plan reads them, as its marks are.
 */

const COLS = 'id, plan_id, kind, name, at, up_m, turn, size, note, drawing, file_bytes, file_at'

type Row = Record<string, any>

const toSight = (r: Row): VenueSight => ({
  id: r.id,
  planId: r.plan_id,
  kind: r.kind,
  name: r.name,
  at: r.at,
  up: r.up_m,
  turn: r.turn,
  size: r.size,
  note: r.note,
  drawing: r.drawing,
  bytes: r.file_bytes,
  fileAt: new Date(r.file_at).toISOString(),
})

export async function getSight(q: Queryable, id: string): Promise<VenueSight | undefined> {
  const { rows } = await q.query(`SELECT ${COLS} FROM venue_sights WHERE id = $1`, [id])
  return rows[0] ? toSight(rows[0]) : undefined
}
/** Where its file is kept, for the server alone. */
export async function sightKeyOf(q: Queryable, id: string): Promise<string | undefined> {
  const { rows } = await q.query<{ file_key: string }>('SELECT file_key FROM venue_sights WHERE id = $1', [id])
  return rows[0]?.file_key
}
export async function sightsOf(q: Queryable, planId: string): Promise<VenueSight[]> {
  const { rows } = await q.query(`SELECT ${COLS} FROM venue_sights WHERE plan_id = $1`, [planId])
  return rows.map(toSight).sort(bySight)
}

/** A plan's sent again, as who reads them has changed with it (reading.ts). */
export async function sendSightsOf(ctx: Ctx, planId: string) {
  for (const s of await sightsOf(ctx.tx, planId)) await emit(ctx, 'venueSight', s.id, s)
}
/** A plan's gone, with their files, as it's removed itself. */
export async function removeSightsOf(ctx: Ctx, planId: string) {
  const { rows } = await ctx.tx.query<{ id: string; file_key: string }>('DELETE FROM venue_sights WHERE plan_id = $1 RETURNING id, file_key', [planId])
  for (const r of rows) await queueFile(ctx.tx, r.file_key, true)
  await emitRemovedAll(ctx, 'venueSight', rows.map((r) => r.id).sort())
}

/** One added, with its file, by someone in the office. */
export function sightFile(db: Db, files: DocumentFiles, a: VenueSightDetails, data: Buffer, who: Who) {
  return withFile(files, data, (key) =>
    serverChange(db, { name: VENUE_SIGHT_FILE_ACTION, args: { ...a, bytes: data.length }, ...who }, async (ctx) => {
      // Held while it's added, so a plan removed at the same moment takes this with it.
      const { rows } = await ctx.tx.query('SELECT 1 FROM attachments WHERE id = $1 AND kind = $2 AND venue_id IS NOT NULL FOR SHARE', [a.planId, PLAN_3D])
      if (!rows.length) throw new Refused({ code: 'not-found', message: NOT_ON_A_PLAN })
      // Sent twice, over a signal that dropped the first answer: it's there already.
      if (await getSight(ctx.tx, a.id)) throw new Refused({ code: 'conflict', message: 'That one is there already.' })
      const { rows: has } = await ctx.tx.query<{ n: number }>('SELECT count(*)::int AS n FROM venue_sights WHERE plan_id = $1', [a.planId])
      if (has[0]!.n >= MOST_SIGHTS) throw new Refused({ code: 'conflict', message: `A plan can have up to ${MOST_SIGHTS} of these. Remove some first.` })
      await claimFile(ctx.tx, key)
      await ctx.tx.query(
        `INSERT INTO venue_sights (id, plan_id, kind, name, at, up_m, turn, size, note, drawing, file_key, file_bytes, file_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now())`,
        [a.id, a.planId, a.kind, a.name, JSON.stringify(a.at), a.up, a.turn, a.size, a.note, a.drawing, key, data.length]
      )
      await emit(ctx, 'venueSight', a.id, await getSight(ctx.tx, a.id))
      await recordArgs(ctx, { ...a, bytes: data.length })
    })
  )
}

type VenueSightCommand = 'venueSight.save' | 'venueSight.remove'
type Handler<N extends VenueSightCommand> = (ctx: Ctx, args: CommandArgs<N>) => Promise<void>

export const venueSightHandlers: { [N in VenueSightCommand]: Handler<N> } = {
  async 'venueSight.save'(ctx, a) {
    const { rows } = await ctx.tx.query('UPDATE venue_sights SET name = $3, at = $4, up_m = $5, turn = $6, size = $7, note = $8, drawing = $9 WHERE id = $1 AND plan_id = $2 RETURNING id', [
      a.id,
      a.planId,
      a.name,
      JSON.stringify(a.at),
      a.up,
      a.turn,
      a.size,
      a.note,
      a.drawing,
    ])
    if (!rows.length) throw new Refused({ code: 'not-found', message: "That isn't on the plan any more." })
    await emit(ctx, 'venueSight', a.id, await getSight(ctx.tx, a.id))
  },

  async 'venueSight.remove'(ctx, a) {
    // Removed once is removed: a second device's Remove finds nothing to do.
    const { rows } = await ctx.tx.query<{ file_key: string }>('DELETE FROM venue_sights WHERE id = $1 AND plan_id = $2 RETURNING file_key', [a.id, a.planId])
    if (!rows[0]) return
    await queueFile(ctx.tx, rows[0].file_key, true)
    await emitRemoved(ctx, 'venueSight', a.id)
  },
}
