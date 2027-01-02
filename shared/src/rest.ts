/**
 * The rest guard on crew offers (ADR 0250): before an offer goes, the form
 * says when taking it would leave someone working more days in a row than
 * is good for them, counted across every job they're booked on. It warns
 * and never stops the offer: the office knows the days and the person, and
 * a freelancer's week is theirs to agree.
 */
import { callTimeOn, type Timed } from './call-times.ts'
import { dayLabel, daysBetween, eachDay } from './crew-days.ts'
import { irishMoment } from './day-card.ts'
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

const dayAfter = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

/**
 * The minutes between a day's finish and the call on the day after, as they really pass (audit of 1 January 2027).
 * By the clock alone it was an hour out twice a year: the night the clocks go forward is an hour shorter than the
 * clock says, and the night they go back an hour longer. A finish the next morning is on the call's own day.
 */
function restMinutes(day: string, finishTime: string, callTime: string, late: boolean): number {
  const next = dayAfter(day)
  return Math.round((irishMoment(next, callTime) - irishMoment(late ? next : day, finishTime)) / 60_000)
}

/**
 * Whether a finish time is the morning after: at or before the call time
 * (call 14:00, finish 02:00), or, with no call time, before six.
 */
export const finishesNextMorning = (s: Pick<Shift, 'callTime' | 'finishTime'>): boolean =>
  !!s.finishTime && (s.callTime ? minutes(s.finishTime) <= minutes(s.callTime) : minutes(s.finishTime) < 6 * 60)

/** A call on one of its days: that day's call time (ADR 0344) and about when it ends. */
export const shiftOn = (c: Timed & { project: string; finishTime?: string | null | undefined }, day: string): Shift => ({ project: c.project, callTime: callTimeOn(c, day), finishTime: c.finishTime ?? null })

/** Each person's booked days with their times, on calls still going but for the one being offered; the later finish and the earlier call where a day has two. */
export function shiftsByPerson(view: Pick<CrewView, 'calls'>, exceptCallId?: string): Map<string, Map<string, Shift[]>> {
  const out = new Map<string, Map<string, Shift[]>>()
  for (const c of view.calls) {
    if (c.id === exceptCallId || c.status !== 'open') continue
    for (const o of c.offers) {
      if (!HOLDING.includes(o.status)) continue
      let days = out.get(o.personId)
      if (!days) out.set(o.personId, (days = new Map()))
      for (const d of o.days) days.set(d, [...(days.get(d) ?? []), shiftOn(c, d)])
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
export function shortRest(booked: ReadonlyMap<string, readonly Shift[]> | undefined, offered: Shift & Pick<Timed, 'callTimes'>, days: readonly string[], least = LEAST_HOURS_BETWEEN): ShortRest | null {
  const fresh = new Set(days.filter((d) => !booked?.has(d)))
  if (!fresh.size) return null
  const on = (d: string): readonly Shift[] => (fresh.has(d) ? [shiftOn(offered, d)] : (booked?.get(d) ?? []))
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
        const gap = restMinutes(d, a.finishTime, b.callTime, late)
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
export function ownShortRest(call: Timed & { finishTime?: string | null | undefined; start: string; end: string }, least = LEAST_HOURS_BETWEEN): string {
  // Where the days start at different times (ADR 0344), the shortest night between two of them.
  if (call.callTimes && Object.keys(call.callTimes).length) {
    const worst = shortRests(new Map(eachDay(call.start, call.end).map((d) => [d, [shiftOn({ project: '', ...call }, d)]])), least).sort((a, b) => a.minutes - b.minutes)[0]
    if (!worst) return ''
    return `A day ends about ${worst.finish.time}${worst.finish.nextMorning ? ' the next morning' : ''} and the call on ${dayLabel(worst.call.day)} is ${worst.call.time}: ${hoursWords(worst.minutes)} between, under the ${least} hours' rest a day should leave.`
  }
  if (!call.callTime || !call.finishTime || call.start === call.end) return ''
  const late = finishesNextMorning({ callTime: call.callTime, finishTime: call.finishTime })
  // The shortest of its nights: they're all the same but for one the clocks change on, which is said.
  const byClock = minutes(call.callTime) + (late ? 0 : 24 * 60) - minutes(call.finishTime)
  const gap = Math.min(...eachDay(call.start, call.end).slice(0, -1).map((d) => restMinutes(d, call.finishTime!, call.callTime!, late)))
  if (gap >= least * 60) return ''
  return `Each day ends about ${call.finishTime}${late ? ' the next morning' : ''} and the next call is ${call.callTime}: ${hoursWords(Math.max(0, gap))} between${gap < byClock ? ' on the night the clocks go forward' : gap > byClock ? ' on the night the clocks go back' : ''}, under the ${least} hours' rest a day should leave.`
}

/** Under the Finish box on a call's forms: what it's for, and that it isn't sent. */
export const FINISH_HINT = "About when the day ends, de-rig included. Only used to check people's rest between days: crew aren't sent it."

/**
 * Step 3 (ADR 0250): the same two measures over what someone is already
 * booked for, so a long run or a short night is seen on the planner and on
 * their page before the Offer form is ever opened.
 */

/** Every run of booked days in a row past the limit, earliest first. */
export function longRuns(booked: ReadonlySet<string> | undefined, most = MOST_DAYS_IN_A_ROW): DaysInARow[] {
  const all = [...(booked ?? [])].sort()
  const out: DaysInARow[] = []
  let from = 0
  for (let i = 0; i < all.length; i++) {
    if (i < all.length - 1 && daysBetween(all[i]!, all[i + 1]!) === 1) continue
    if (i - from + 1 > most) out.push({ start: all[from]!, end: all[i]!, days: i - from + 1 })
    from = i + 1
  }
  return out
}

/** Every pair of booked days in a row with too little rest between them, earliest first: the shortest gap of each pair. */
export function shortRests(shifts: ReadonlyMap<string, readonly Shift[]> | undefined, least = LEAST_HOURS_BETWEEN): ShortRest[] {
  const out: ShortRest[] = []
  for (const d of [...(shifts?.keys() ?? [])].sort()) {
    const next = new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
    let worst: ShortRest | null = null
    for (const a of shifts!.get(d) ?? []) {
      if (!a.finishTime) continue
      const late = finishesNextMorning(a)
      for (const b of shifts!.get(next) ?? []) {
        if (!b.callTime) continue
        const gap = restMinutes(d, a.finishTime, b.callTime, late)
        if (gap >= least * 60 || (worst && gap >= worst.minutes)) continue
        worst = { minutes: Math.max(0, gap), finish: { day: late ? next : d, time: a.finishTime, project: a.project, nextMorning: late }, call: { day: next, time: b.callTime, project: b.project } }
      }
    }
    if (worst) out.push(worst)
  }
  return out
}

const shiftBack = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10)

/** "7th", "21st", "22nd", "23rd". */
export function ordinal(n: number): string {
  const tens = n % 100
  const end = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')
  return `${n}${end}`
}

/**
 * What the planner says on a person's day, in a few words: "7th day in a
 * row" from the seventh day of a run on, and "9 hours after a 23:00
 * finish" on the day a call comes too soon after the day before.
 */
export function restNotesByDay(booked: ReadonlySet<string> | undefined, shifts: ReadonlyMap<string, readonly Shift[]> | undefined): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const add = (d: string, words: string) => out.set(d, [...(out.get(d) ?? []), words])
  for (const run of longRuns(booked)) {
    let d = run.start
    for (let n = 1; n <= run.days; n++) {
      if (n > MOST_DAYS_IN_A_ROW) add(d, `${ordinal(n)} day in a row`)
      d = new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
    }
  }
  for (const r of shortRests(shifts)) add(r.call.day, `${hoursWords(r.minutes)} after a ${r.finish.time} finish`)
  return out
}

/**
 * What a person's page says of the days they're booked for that are still
 * to come: "Booked 8 days in a row, Mon 7 Dec to Mon 14 Dec, with no day
 * off." and "9 hours between a 23:00 finish on Long build, Fri 11 Dec, and
 * the 08:00 call on Show after, Sat 12 Dec." The same short night several
 * times over is said once: "9 hours between a 23:00 finish and the 08:00
 * call the next day, 6 nights from Mon 7 Dec."
 */
export function restOutlook(booked: ReadonlySet<string> | undefined, shifts: ReadonlyMap<string, readonly Shift[]> | undefined, today: string): string[] {
  const runs = longRuns(booked)
    .filter((r) => r.end >= today)
    .map((r) => `Booked ${inARowWords(r)}, ${dayLabel(r.start, today)} to ${dayLabel(r.end, today)}, with no day off.`)
  const groups = new Map<string, ShortRest[]>()
  for (const r of shortRests(shifts)) {
    if (r.call.day < today) continue
    const key = [r.finish.project, r.finish.time, r.call.project, r.call.time, r.finish.nextMorning].join('|')
    groups.set(key, [...(groups.get(key) ?? []), r])
  }
  const shorts = [...groups.values()].map((g) => {
    const r = g[0]!
    const same = r.finish.project === r.call.project
    const finish = `a ${r.finish.time} finish${same ? '' : ` on ${r.finish.project}`}`
    const call = `the ${r.call.time} call${same ? '' : ` on ${r.call.project}`}`
    if (g.length > 1) return `${hoursWords(r.minutes)} between ${finish} and ${call} ${r.finish.nextMorning ? 'the same day' : 'the next day'}, ${g.length} nights from ${dayLabel(r.finish.nextMorning ? shiftBack(r.finish.day) : r.finish.day, today)}.`
    return `${hoursWords(r.minutes)} between ${finish}, ${dayLabel(r.finish.day, today)}, and ${call}, ${r.finish.day === r.call.day ? 'the same day' : dayLabel(r.call.day, today)}.`
  })
  return [...runs, ...shorts]
}
