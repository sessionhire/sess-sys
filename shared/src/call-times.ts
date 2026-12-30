import { daysLabel, eachDay } from './crew-days.ts'

/**
 * A call's time on each of its days (ADR 0344). A call has one call time for its days, and any day that starts at another
 * time says its own: `callTimes`, by day, holding only the days that differ. Everything that says when someone is wanted on
 * a day asks here, so the invite, the call sheet, their page and the rest check can't disagree.
 */

/** The call's usual time, and the days that differ from it. */
export interface Timed {
  callTime: string | null
  callTimes?: Readonly<Record<string, string>> | null | undefined
}

/** When the call starts on a day: that day's own time, or the call's usual one; null while nobody has said. */
export const callTimeOn = (c: Timed, day: string): string | null => c.callTimes?.[day] ?? c.callTime

/** The days that differ, in order, without any the call no longer has or that say the usual time; undefined when there are none. */
export function tidyCallTimes(c: Timed & { start: string; end: string }): Record<string, string> | undefined {
  const out = Object.entries(c.callTimes ?? {})
    .filter(([d, t]) => d >= c.start && d <= c.end && t !== c.callTime)
    .sort(([a], [b]) => (a < b ? -1 : 1))
  return out.length ? Object.fromEntries(out) : undefined
}

/** The call with its days' own times tidied, and the field gone when no day has one, as the server sends it. */
export function withCallTimes<C extends Timed & { start: string; end: string }>(call: C): C {
  const { callTimes: _, ...rest } = call
  const times = tidyCallTimes(call)
  return { ...rest, ...(times ? { callTimes: times } : {}) } as C
}

/** The days' own times once their call moves by so many days: the second day's early start stays on the second day. */
export function moveCallTimes(times: Timed['callTimes'], by: number): Record<string, string> | undefined {
  if (!times) return undefined
  return Object.fromEntries(Object.entries(times).map(([d, t]) => [new Date(Date.parse(`${d}T12:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10), t]))
}

/** The days by when they start, the earliest day's time first; days with no time last, under null. */
export function daysByCallTime(c: Timed, days: readonly string[]): { time: string | null; days: string[] }[] {
  const by = new Map<string | null, string[]>()
  for (const d of [...days].sort()) {
    const t = callTimeOn(c, d)
    by.set(t, [...(by.get(t) ?? []), d])
  }
  return [...by].map(([time, on]) => ({ time, days: on })).sort((a, b) => Number(a.time === null) - Number(b.time === null))
}

/**
 * When someone is wanted on these days, after the word "call": "07:30", or "07:30 on Fri 2 Oct, 09:00 on Sat 3 Oct" where
 * the days differ, and "to be confirmed on Sun 4 Oct" for one with no time beside others that have one. Empty when no day has.
 */
export function callTimeWords(c: Timed, days: readonly string[], today?: string): string {
  const by = daysByCallTime(c, days)
  if (by.length < 2) return (by.length ? by[0]!.time : c.callTime) ?? ''
  // "Fri 2 Oct and Sun 4 Oct": the days of one time joined by a word, so a comma is always the next time.
  return by.map((g) => `${g.time ?? 'to be confirmed'} on ${daysLabel(g.days, today).replace(/, ([^,]*)$/, ' and $1')}`).join(', ')
}

/** Whether when the call starts differs on any day the two share. */
export function callTimesDiffer(a: Timed & { start: string; end: string }, b: Timed & { start: string; end: string }): boolean {
  return changedCallDays(a, b).length > 0
}

/** The days the two share on which they start at different times: who to tell of a change, and that there was one. */
export const changedCallDays = (a: Timed & { start: string; end: string }, b: Timed & { start: string; end: string }): string[] =>
  eachDay(b.start, b.end).filter((d) => d >= a.start && d <= a.end && callTimeOn(a, d) !== callTimeOn(b, d))
