import { CONSUMABLE_NO_JOB, CONSUMABLE_NOT_COUNTED, CONSUMABLE_NOT_ONE, type CommandArgs } from '@sh/shared'
import { personByEmail } from '../crew/store.ts'
import { emit, emitRemoved, Refused, type Ctx } from '../kernel.ts'
import { getProject } from '../projects/store.ts'
import { getModel } from '../stock/store.ts'
import { getConsumable, getConsumableUse } from './store.ts'

/**
 * Consumables (ADR 0285): a counted product marked as used up on jobs, with the level to order more at; and what a job
 * used of one, which is then no longer out with it. Taking it off the stock is the stock's own change, sent beside it
 * (`stock.set`), as a count is. Nothing here contacts anyone.
 */

type Handler<N extends 'consumable.set' | 'consumable.used'> = (ctx: Ctx, args: CommandArgs<N>) => Promise<void>

export const consumableHandlers: { 'consumable.set': Handler<'consumable.set'>; 'consumable.used': Handler<'consumable.used'> } = {
  async 'consumable.set'(ctx, a) {
    const model = await getModel(ctx.tx, a.modelId)
    if (!model || model.mergedInto) throw new Refused({ code: 'not-found', message: "That product isn't in the catalogue any more." })
    if (!a.used) {
      const { rows } = await ctx.tx.query('DELETE FROM consumables WHERE model_id = $1 RETURNING model_id', [a.modelId])
      if (rows.length) await emitRemoved(ctx, 'consumable', a.modelId)
      return
    }
    if (model.tracking !== 'bulk') throw new Refused({ code: 'conflict', message: CONSUMABLE_NOT_COUNTED })
    await ctx.tx.query(
      `INSERT INTO consumables (model_id, reorder_at, set_at) VALUES ($1, $2, now())
       ON CONFLICT (model_id) DO UPDATE SET reorder_at = $2`,
      [a.modelId, a.reorderAt],
    )
    await emit(ctx, 'consumable', a.modelId, await getConsumable(ctx.tx, a.modelId))
  },

  async 'consumable.used'(ctx, a) {
    if (await getConsumableUse(ctx.tx, a.id)) return
    if (!(await getConsumable(ctx.tx, a.modelId))) throw new Refused({ code: 'conflict', message: CONSUMABLE_NOT_ONE })
    if (!(await getProject(ctx.tx, a.projectId))) throw new Refused({ code: 'not-found', message: CONSUMABLE_NO_JOB })
    const by = ctx.user ? ((await personByEmail(ctx.tx, ctx.user.email))?.id ?? null) : null
    await ctx.tx.query('INSERT INTO consumable_uses (id, project_id, model_id, qty, by_person, at) VALUES ($1, $2, $3, $4, $5, now())', [
      a.id,
      a.projectId,
      a.modelId,
      a.qty,
      by,
    ])
    await emit(ctx, 'consumableUse', a.id, await getConsumableUse(ctx.tx, a.id))
  },
}
