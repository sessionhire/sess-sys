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

/**
 * Step 2 (ADR 0250): the hours between one day's finish and the next day's
 * call. A call says about when its days end; the form says when an offer
 * would leave someone less than eleven hours between a finish and the next
 * call, on one job or across two. Like the days in a row, it warns and never
 * stops the offer.
 */

/** The fewest hours between a finish and the next call that pass without a word: the daily rest in Irish working-time rules. */
export const LEAST_HOURS_BETWEEN = 11

/** A day's work on a call, as far as its times are known. */
export interface Shift {
  project: string
  callTime: string | null
  finishTime: string | null
}

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

/**
 * Whether a finish time is the morning after: at or before the call time
 * (call 14:00, finish 02:00), or, with no call time, before six.
 */
export const finishesNextMorning = (s: Pick<Shift, 'callTime' | 'finishTime'>): boolean =>
  !!s.finishTime && (s.callTime ? minutes(s.finishTime) <= minutes(s.callTime) : minutes(s.finishTime) < 6 * 60)

/** Each person's booked days with their times, on calls still going but for the one being offered; the later finish and the earlier call where a day has two. */
export function shiftsByPerson(view: Pick<CrewView, 'calls'>, exceptCallId?: string): Map<string, Map<string, Shift[]>> {
  const out = new Map<string, Map<string, Shift[]>>()
  for (const c of view.calls) {
    if (c.id === exceptCallId || c.status !== 'open') continue
    for (const o of c.offers) {
      if (!HOLDING.includes(o.status)) continue
      let days = out.get(o.personId)
      if (!days) out.set(o.personId, (days = new Map()))
      for (const d of o.days) days.set(d, [...(days.get(d) ?? []), { project: c.project, callTime: c.callTime, finishTime: c.finishTime ?? null }])
    }
  }
  return out
}

/** Too little rest between two days in a row: the finish, the next call, and the minutes between. */
export interface ShortRest {
  minutes: number
  finish: { day: string; time: string; project: string; nextMorning: boolean }
  call: { day: string; time: string; project: string }
}

/**
 * The shortest rest under the limit that taking these days would give
 * someone: between a finish and the call on the day after, where one of the
 * two is a day of the call being offered that they aren't booked on
 * already. Nothing when every gap is long enough or a time isn't known.
 */
export function shortRest(booked: ReadonlyMap<string, readonly Shift[]> | undefined, offered: Shift, days: readonly string[], least = LEAST_HOURS_BETWEEN): ShortRest | null {
  const fresh = new Set(days.filter((d) => !booked?.has(d)))
  if (!fresh.size) return null
  const on = (d: string): readonly Shift[] => (fresh.has(d) ? [offered] : (booked?.get(d) ?? []))
  const nextDay = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  let worst: ShortRest | null = null
  const pairs = new Set<string>()
  for (const d of fresh) {
    pairs.add(d)
    pairs.add(new Date(Date.parse(`${d}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10))
  }
  for (const d of [...pairs].sort()) {
    const next = nextDay(d)
    for (const a of on(d)) {
      if (!a.finishTime) continue
      const late = finishesNextMorning(a)
      for (const b of on(next)) {
        if (!b.callTime) continue
        // From the finish to the call: a finish the next morning is on the call's own day.
        const gap = minutes(b.callTime) + (late ? 0 : 24 * 60) - minutes(a.finishTime)
        if (gap >= least * 60 || (worst && gap >= worst.minutes)) continue
        worst = { minutes: Math.max(0, gap), finish: { day: late ? next : d, time: a.finishTime, project: a.project, nextMorning: late }, call: { day: next, time: b.callTime, project: b.project } }
      }
    }
  }
  return worst
}

/** "9 hours", "9 hours 30 minutes", "45 minutes". */
export function hoursWords(mins: number): string {
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return [h ? `${h} ${h === 1 ? 'hour' : 'hours'}` : '', m || !h ? `${m} ${m === 1 ? 'minute' : 'minutes'}` : ''].filter(Boolean).join(' ')
}

/** In a few words, beside a name in a list: "9 hours between days". */
export const shortRestWords = (r: ShortRest) => `${hoursWords(r.minutes)} between days`

/**
 * Said under the person picked: "With this, Aoife would have 9 hours
 * between a 23:00 finish on Long build, Fri 15 Jan, and the 08:00 call on
 * Show after, Sat 16 Jan. The offer can still go." One job is named once.
 */
export function shortRestWarning(firstName: string, r: ShortRest, today?: string): string {
  const same = r.finish.project === r.call.project
  const finish = `a ${r.finish.time} finish${same ? '' : ` on ${r.finish.project}`}, ${dayLabel(r.finish.day, today)}`
  const call = `the ${r.call.time} call${same ? '' : ` on ${r.call.project}`}, ${r.finish.day === r.call.day ? 'the same day' : dayLabel(r.call.day, today)}`
  return `With this, ${firstName} would have ${hoursWords(r.minutes)} between ${finish}, and ${call}. The offer can still go.`
}

/** A call's own days, when they follow each other too closely for anyone: "Each day ends at 23:00 and the next call is 08:00: 9 hours between." */
export function ownShortRest(call: { callTime: string | null; finishTime?: string | null | undefined; start: string; end: string }, least = LEAST_HOURS_BETWEEN): string {
  if (!call.callTime || !call.finishTime || call.start === call.end) return ''
  const late = finishesNextMorning({ callTime: call.callTime, finishTime: call.finishTime })
  const gap = minutes(call.callTime) + (late ? 0 : 24 * 60) - minutes(call.finishTime)
  if (gap >= least * 60) return ''
  return `Each day ends about ${call.finishTime}${late ? ' the next morning' : ''} and the next call is ${call.callTime}: ${hoursWords(Math.max(0, gap))} between, under the ${least} hours' rest a day should leave.`
}

/** Under the Finish box on a call's forms: what it's for, and that it isn't sent. */
export const FINISH_HINT = "About when the day ends, de-rig included. Only used to check people's rest between days: crew aren't sent it."
