/** How the app writes sizes and times, the same on every screen. */
import { dateLabel, daysBetween, euroWords, irishClock, irishDay, irishToday } from '@sh/shared'

export function size(bytes = 0) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** "today at 03:02", "yesterday at 03:01", "tomorrow at 03:00", or "28 Sep at 03:00": the day and the time in Ireland, whatever zone the phone is in (ADR 0381). */
export function when(iso: string) {
  return `${dayOf(iso)} at ${irishClock(iso)}`
}

/**
 * "today", "yesterday", "tomorrow", or "28 Sep": the day `when` says, for a row with no room for the time. With `year`, a day
 * in another year says which, "14 Oct 2025", as a crew day does (audit, 20 October 2026, finding 89).
 */
export function dayOf(iso: string, year = false) {
  const day = irishDay(iso)
  const today = irishToday()
  const off = daysBetween(today, day)
  if (off === 0) return 'today'
  if (off === -1) return 'yesterday'
  if (off === 1) return 'tomorrow'
  return dateLabel(day, year && day.slice(0, 4) !== today.slice(0, 4))
}

/** What a screen says where a rate this device isn't sent would be (ADR 0046). */
export const RATE_HIDDEN = 'rate hidden for your role'

/** "€320", "rate to agree", or that it's hidden for this role (ADR 0046), never "€0" or "€NaN". */
export function rateText(cents: number | null | undefined, hidden: boolean | undefined): string {
  if (hidden) return RATE_HIDDEN
  if (cents === null || cents === undefined) return 'rate to agree'
  return euroWords(cents)
}
