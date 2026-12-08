/**
 * The rest guard on crew offers (ADR 0250): before an offer goes, the form
 * says when taking it would leave someone working more days in a row than
 * is good for them, counted across every job they're booked on. It warns
 * and never stops the offer: the office knows the days and the person, and
 * a freelancer's week is theirs to agree.
 */
import { dayLabel, daysBetween } from './crew-days.ts'
import { HOLDING } from './crew.ts'
import type { CrewView } from './sync/crew-view.ts'

/**
 * The most days in a row that pass without a word. Irish working-time
 * rules give an employee a day off in every seven (or two in fourteen), so
 * a seventh day in a row is where the form speaks.
 */
export const MOST_DAYS_IN_A_ROW = 6

/** A run of days in a row, first to last. */
export interface DaysInARow {
  start: string
  end: string
  days: number
}

/** The days each person is booked for (accepted or confirmed) on calls still going, but for one call: the one being offered. */
export function bookedDaysByPerson(view: Pick<CrewView, 'calls'>, exceptCallId?: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  for (const c of view.calls) {
    if (c.id === exceptCallId || c.status !== 'open') continue
    for (const o of c.offers) {
      if (!HOLDING.includes(o.status)) continue
      let days = out.get(o.personId)
      if (!days) out.set(o.personId, (days = new Set()))
      for (const d of o.days) days.add(d)
    }
  }
  return out
}

/**
 * The longest run of days in a row someone would work if they took these
 * days on top of what they're booked for, when it's past the limit and the
 * new days are part of it. Nothing when the run is within the limit, or
 * when they're booked on all of these days already: the offer adds nothing
 * to it then, and the clash is what the form says.
 */
export function tooManyDaysInARow(booked: ReadonlySet<string> | undefined, days: readonly string[], most = MOST_DAYS_IN_A_ROW): DaysInARow | null {
  const fresh = days.filter((d) => !booked?.has(d))
  if (!fresh.length) return null
  const all = [...new Set([...(booked ?? []), ...days])].sort()
  let best: DaysInARow | null = null
  let from = 0
  for (let i = 0; i < all.length; i++) {
    const last = i === all.length - 1 || daysBetween(all[i]!, all[i + 1]!) !== 1
    if (!last) continue
    const run = { start: all[from]!, end: all[i]!, days: i - from + 1 }
    if (run.days > most && fresh.some((d) => d >= run.start && d <= run.end) && (!best || run.days > best.days)) best = run
    from = i + 1
  }
  return best
}

/** In a few words, beside a name in a list: "8 days in a row". */
export const inARowWords = (run: DaysInARow) => `${run.days} days in a row`

/** Said under the person picked: "With this, Aoife would work 8 days in a row, Mon 7 Dec to Mon 14 Dec, with no day off. The offer can still go." */
export function restWarning(firstName: string, run: DaysInARow, today?: string): string {
  return `With this, ${firstName} would work ${inARowWords(run)}, ${dayLabel(run.start, today)} to ${dayLabel(run.end, today)}, with no day off. The offer can still go.`
}
