import { irishToday, roleCan, SITE_TIME_NOT_BOOKED, SITE_TIME_NOT_YOURS, SITE_TIME_TOO_SOON, siteTimeId, type CommandArgs } from '@sh/shared'
import { personByEmail } from '../crew/store.ts'
import { emit, Refused, type Ctx } from '../kernel.ts'
import { bookingForHours, getSiteTime } from './store.ts'

/**
 * Hours on site (ADR 0284): a booked person's arrival and leaving on one of their booked days, on the day or after it.
 * Staff say their own; the office and heads (who change crew) say anyone's; a freelancer says theirs on their own link,
 * which checks the booking is theirs before it sends. Nothing here contacts anyone.
 */

type Handler<N extends 'siteTime.set'> = (ctx: Ctx, args: CommandArgs<N>) => Promise<void>

export const siteTimeHandlers: { 'siteTime.set': Handler<'siteTime.set'> } = {
  async 'siteTime.set'(ctx, a) {
    const b = await bookingForHours(ctx.tx, a.offerId)
    if (!b || !b.jobId || b.status !== 'confirmed' || !b.days.includes(a.day)) throw new Refused({ code: 'conflict', message: SITE_TIME_NOT_BOOKED })
    if (a.day > irishToday()) throw new Refused({ code: 'conflict', message: SITE_TIME_TOO_SOON })
    const me = ctx.user ? ((await personByEmail(ctx.tx, ctx.user.email))?.id ?? null) : null
    // Someone who can't change crew says only their own; a link has already checked it's theirs.
    if (ctx.via === 'app' && ctx.role && !roleCan(ctx.role, 'crew') && me !== b.personId) throw new Refused({ code: 'forbidden', message: SITE_TIME_NOT_YOURS })
    const id = siteTimeId(a.offerId, a.day)
    const by = ctx.via === 'link' ? b.personId : me
    await ctx.tx.query(
      `INSERT INTO site_times (id, offer_id, day, arrived, "left", by_person, saved_at) VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (id) DO UPDATE SET arrived = $4, "left" = $5, by_person = $6, saved_at = now()`,
      [id, a.offerId, a.day, a.arrived, a.left, by],
    )
    await emit(ctx, 'siteTime', id, await getSiteTime(ctx.tx, id))
  },
}
