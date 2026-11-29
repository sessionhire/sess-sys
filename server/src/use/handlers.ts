import { USE_SETTING_ID, type CommandArgs } from '@sh/shared'
import { emit, type Ctx } from '../kernel.ts'
import { getSetting } from '../office/store.ts'

/** Whether the screens people open are recorded (ADR 0215). Turning it off stops recording; what is already kept ages out in its 90 days. */
export const useHandlers: { 'use.record': (ctx: Ctx, args: CommandArgs<'use.record'>) => Promise<void> } = {
  async 'use.record'(ctx, a) {
    await ctx.tx.query(
      `INSERT INTO settings (id, no_use_record) VALUES ($1, $2)
       ON CONFLICT (id) DO UPDATE SET no_use_record = EXCLUDED.no_use_record, updated_at = now()`,
      [USE_SETTING_ID, !a.on]
    )
    await emit(ctx, 'setting', USE_SETTING_ID, await getSetting(ctx.tx, USE_SETTING_ID))
  },
}
