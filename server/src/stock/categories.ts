import { type CommandArgs } from '@sh/shared'
import { emit, Refused, type Ctx } from '../kernel.ts'
import { getModel } from './store.ts'

/**
 * Renaming a product category (ADR 0265): every product in it, however the
 * category is capitalised there, takes the new name, so a typo is put right
 * on all of them at once. A product that already says it as it's being
 * renamed is left as it is. Those added by mistake are renamed too, so the
 * history reads the same category as the list.
 */
export const categoryHandlers = {
  async 'category.rename'(ctx: Ctx, a: CommandArgs<'category.rename'>) {
    const { rows: all } = await ctx.tx.query<{ id: string; category: string }>(
      'SELECT id, category FROM models WHERE lower(btrim(category)) = lower(btrim($1)) ORDER BY id FOR UPDATE',
      [a.from],
    )
    if (all.length === 0)
      throw new Refused({
        code: 'not-found',
        message: `No product is in ${a.from} any more: it may have been renamed on another device. Look at the list again.`,
      })
    const ids = all.filter((m) => m.category !== a.to).map((m) => m.id)
    if (ids.length === 0) return
    await ctx.tx.query('UPDATE models SET category = $2 WHERE id = ANY($1::text[])', [ids, a.to])
    for (const id of ids) await emit(ctx, 'model', id, await getModel(ctx.tx, id))
  },
}
