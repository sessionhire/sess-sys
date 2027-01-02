/**
 * How a date is written, in one place (ADR 0381). A screen that shows a date takes it from here or from `dayLabel`
 * (crew-days.ts), and none asks the phone to write one: the phone's own way differs from one make to the next, and it
 * reads a moment in the zone the phone is set to, so a phone abroad put a late evening on the day after. Every day the
 * app shows is the day in Ireland (day.ts), and the words are built by hand so they read the same everywhere.
 *
 * The shapes, and where each belongs:
 *   "Fri 3 Oct"           a day of work, in a list or a line: `dayLabel`, which adds the year when it's far off
 *   "Fri 3 Oct 2027"      a day that has to say its year: `dayDateLabel` (a certificate running out, what's kept until)
 *   "3 Oct 2027"          a date on a record: `dateLabel` (a test passed, a quote sent), or "3 Oct" without its year
 *   "3 October 2027"      a date in a heading or on paper: `fullDate`, with its weekday where paper says when it was printed
 *   "3 November"          a date in a sentence, with its year when it isn't this one: `longDate` (certificates.ts)
 *   "October 2027"        a month: `monthLabel` (sync/plan.ts)
 *   "3 Oct 2027, 14:05"   a moment on a record: `stampLabel`
 */
import { irishToday } from './day.ts'

export const WEEKDAY_WORDS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
export const MONTH_WORDS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const
const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const

/** A day written as 2027-10-03, at its noon, so no zone can move it. */
const noon = (day: string) => new Date(`${day}T12:00:00Z`)

/** "Fri": the weekday of a day. */
export function weekdayLabel(day: string): string {
  return WEEKDAY_WORDS[noon(day).getUTCDay()] ?? ''
}

/** "3 Oct 2027", a date on a record; "3 Oct" where the year is said beside it or there's no room. */
export function dateLabel(day: string, year = true): string {
  const d = noon(day)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getUTCDate()} ${MONTH_WORDS[d.getUTCMonth()]}${year ? ` ${d.getUTCFullYear()}` : ''}`
}

/** "Fri 3 Oct 2027": a day with its weekday that always says its year. */
export function dayDateLabel(day: string): string {
  const date = dateLabel(day)
  return date && `${weekdayLabel(day)} ${date}`
}

/** "3 October 2027", a date in a heading or on paper; "Fri 3 October 2027" with its weekday. */
export function fullDate(day: string, weekday = false): string {
  const d = noon(day)
  if (Number.isNaN(d.getTime())) return ''
  return `${weekday ? `${WEEKDAY_WORDS[d.getUTCDay()]} ` : ''}${d.getUTCDate()} ${LONG_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

/** The day in Ireland a moment falls on, as 2027-10-03. */
export function irishDay(at: string | number | Date): string {
  return irishToday(new Date(at))
}

/** One formatter for the time in Ireland, made once (as day.ts makes its own). */
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Dublin' })

/** "14:05": the time in Ireland of a moment, or of now. */
export function irishClock(at: string | number | Date = new Date()): string {
  const d = new Date(at)
  return Number.isNaN(d.getTime()) ? '' : clock.format(d)
}

/** "3 Oct 2027, 14:05": a moment on a record, in Ireland. */
export function stampLabel(at: string | number | Date): string {
  const time = irishClock(at)
  return time && `${dateLabel(irishDay(at))}, ${time}`
}
