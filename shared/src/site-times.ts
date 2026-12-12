import { z } from 'zod'
import { day } from './day.ts'

/**
 * Hours on site (ADR 0284; gap A11 of the gap analysis of 6 December 2026): when each person booked on a job got there
 * and when they left, day by day, set beside the call time and the finish the job planned. Crew are paid a day rate
 * (ADR 0022), so this pays nobody differently: it says how long the days really were, so a long day is seen (for the
 * rest guard's sake, ADR 0250, and for what the client is charged when a day runs over), and the next quote for the
 * same job can be planned on the truth.
 *
 * Kept a booking a day: the person themselves says it (staff in the app, a freelancer on their own link), or the office
 * or a head does for them. Nothing here contacts anyone.
 */

const id = z.string().min(1).max(64)
/** A time of day, such as 08:00. */
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'A time of day, such as 08:00.')

export interface SiteTime {
  /** `<booking>.<day>`: one a booking a day. */
  id: string
  offerId: string
  personId: string
  jobId: string
  day: string
  /** When they got there, and when they left: a time at or before the arrival is the next morning. Null until said. */
  arrived: string | null
  left: string | null
  /** Who said it, while they're in the app; null with sign-in off or on their link. */
  by: string | null
  savedAt: string
}

export interface SiteTimeEntities {
  siteTime: SiteTime
}
export const SITE_TIME_ENTITY_NAMES = ['siteTime'] as const

export const siteTimeId = (offerId: string, day: string) => `${offerId}.${day}`

export const siteTimeCommandSchemas = {
  /** When someone booked got to the job on a day, and when they left; null clears either. */
  'siteTime.set': z.object({ offerId: id, day, arrived: clock.nullable(), left: clock.nullable() }),
} as const

export const SITE_TIME_NOT_BOOKED = "That day isn't one of their booked days on the job."
export const SITE_TIME_NOT_YOURS = 'You can say only your own hours. Ask the office or a head of department to change someone else’s.'
export const SITE_TIME_TOO_SOON = 'Hours on site are said on the day or after it.'

/** A day on site longer than this is a long day, said in amber where hours are shown. */
export const LONG_DAY_HOURS = 12

const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

/** How many minutes they were there; a leaving time at or before the arrival is the next morning. Undefined until both are said. */
export function minutesOnSite(t: Pick<SiteTime, 'arrived' | 'left'>): number | undefined {
  if (!t.arrived || !t.left) return undefined
  const span = minutesOf(t.left) - minutesOf(t.arrived)
  return span > 0 ? span : span + 24 * 60
}

/** "9 h 30" or "10 h": short, for a column of hours. */
export function hoursShort(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')}`
}

/** How the day went against the plan: minutes after the call time they got there, and minutes past the planned finish they left. */
export function againstPlan(
  t: Pick<SiteTime, 'arrived' | 'left'>,
  plan: { callTime: string | null; finishTime?: string | null },
): { late?: number; over?: number } {
  const out: { late?: number; over?: number } = {}
  if (t.arrived && plan.callTime) {
    const late = minutesOf(t.arrived) - minutesOf(plan.callTime)
    if (late > 0 && late < 12 * 60) out.late = late
  }
  if (t.left && plan.finishTime && plan.callTime) {
    // Both measured from the call time, so a finish after midnight compares as the next morning.
    const from = (x: string) => (minutesOf(x) - minutesOf(plan.callTime!) + 24 * 60) % (24 * 60) || 24 * 60
    const over = from(t.left) - from(plan.finishTime)
    if (over > 0) out.over = over
  }
  return out
}

/** Whether a reader is sent someone's hours: whoever reads every job's crew, and the person themselves. */
export const readsSiteTimeOf = (r: { clientDocuments?: boolean; personId?: string | null }, t: { personId: string }) =>
  r.clientDocuments !== false || (!!r.personId && t.personId === r.personId)
