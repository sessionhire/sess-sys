import { PUSH_SETTING_ID, type CommandArgs } from '@sh/shared'
import { emit, type Ctx } from '../kernel.ts'
import { getSetting } from '../office/store.ts'

/**
 * Whether the iPhone app is sent a notification when a job's stage is given to someone (ADR 0267). Turning it on sends
 * nothing at once: only stages given from then on go, as they're given.
 */
export const pushHandlers: {
  'push.use': (ctx: Ctx, args: CommandArgs<'push.use'>) => Promise<void>
  'push.dayCards': (ctx: Ctx, args: CommandArgs<'push.dayCards'>) => Promise<void>
} = {
  async 'push.use'(ctx, a) {
    await ctx.tx.query(
      `INSERT INTO settings (id, phone_push) VALUES ($1, $2)
       ON CONFLICT (id) DO UPDATE SET phone_push = EXCLUDED.phone_push, updated_at = now()`,
      [PUSH_SETTING_ID, a.on],
    )
    await emit(ctx, 'setting', PUSH_SETTING_ID, await getSetting(ctx.tx, PUSH_SETTING_ID))
  },
  /** Whether everyone booked is sent their call two hours before it (ADR 0345): apart from the switch above, which it leaves alone. */
  async 'push.dayCards'(ctx, a) {
    await ctx.tx.query(
      `INSERT INTO settings (id, day_cards) VALUES ($1, $2)
       ON CONFLICT (id) DO UPDATE SET day_cards = EXCLUDED.day_cards, updated_at = now()`,
      [PUSH_SETTING_ID, a.on],
    )
    await emit(ctx, 'setting', PUSH_SETTING_ID, await getSetting(ctx.tx, PUSH_SETTING_ID))
  },
}
