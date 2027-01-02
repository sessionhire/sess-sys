/**
 * Crew's days: every day of a call, how far apart two days are, how calls
 * and offers move with their phase, and days and rates in words.
 */
import { MONTH_WORDS as MONTHS, WEEKDAY_WORDS as WEEKDAYS } from './dates.ts'
import { euroWords } from './money.ts'

/** The most days listed where nothing says otherwise: past it, an end day is more likely a typing slip. */
const MOST_DAYS = 400
/**
 * The most days a job's kit is listed as out for, from today on (audit of 1 January 2027). One part of a job is a year
 * at most, but a job with parts far apart, or two year-long ones, is longer than 400 days, and its kit read as free
 * from the 401st though the job still had it. Three years is past any job there has been, and still stops a year typed wrong.
 */
export const MOST_HOLD_DAYS = 1_100

/** Every day from start to end, inclusive, up to `most` of them. */
export function eachDay(start: string, end: string, most = MOST_DAYS): string[] {
  const out: string[] = []
  const d = new Date(`${start}T00:00:00Z`)
  for (let i = 0; i < most; i++) {
    const s = d.toISOString().slice(0, 10)
    if (s > end) break
    out.push(s)
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return out
}

const dayMs = 86_400_000
const shiftDay = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * dayMs).toISOString().slice(0, 10)

/** How many days `to` is after `from`; negative when before. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / dayMs)
}

/**
 * The day to ask for an answer by, offered when a call is made (audit
 * finding 21): two days before the first day, or the day before when the
 * job is close, so an answer comes before the job does; none for a job
 * that's over, which a reply-by can't come after. The office can clear it
 * or pick another.
 */
export function suggestedReplyBy(start: string, end: string, today: string): string | null {
  if (end < today) return null
  // Two days before only while that leaves a day to answer in; a job that starts today, or has started, wants its answers today.
  const twoBefore = shiftDay(start, -2)
  const day = twoBefore > today ? twoBefore : shiftDay(start, -1)
  return day > today ? day : today
}

/**
 * Whether a phase's new span holds the whole of its old one: it got longer
 * at one end or both, but didn't move, so nothing on it needs to.
 */
export function phaseOnlyGrew(from: { start: string; end: string }, to: { start: string; end: string }): boolean {
  return to.start <= from.start && to.end >= from.end
}

/**
 * Where a call lands when its phase moves: shifted by the same number of
 * days as the phase's start. A call that was inside the phase stays inside
 * it, cut to the phase's new span, or given the phase's days when none of
 * its own fit; a call that was already outside its phase just moves with
 * it. A phase that only grows hasn't moved, so its calls stay where they
 * are: the crew keep the days they agreed. The server and the device's
 * view work it out the same way.
 */
export function movedCallSpan(
  call: { start: string; end: string },
  from: { start: string; end: string },
  to: { start: string; end: string }
): { start: string; end: string } {
  if (phaseOnlyGrew(from, to)) return { start: call.start, end: call.end }
  const shift = daysBetween(from.start, to.start)
  let start = shiftDay(call.start, shift)
  let end = shiftDay(call.end, shift)
  if (call.start < from.start || call.end > from.end) return { start, end }
  if (start < to.start) start = to.start
  if (end > to.end) end = to.end
  return start > end ? { start: to.start, end: to.end } : { start, end }
}

/**
 * A call on a phase is for the phase's days (audit of crew offers, 12
 * November 2026, finding 11; ADR 0159). The calendar has a day only for a
 * phase's days, so anyone held for a call's day outside them has no invite
 * for it, and was sent a cancellation for the day the call left. These are
 * the days of a call outside its phase: none when it keeps to them.
 */
export function daysOffPhase(call: { start: string; end: string }, phase: { start: string; end: string }): string[] {
  return eachDay(call.start, call.end).filter((d) => d < phase.start || d > phase.end)
}

/**
 * The days of a call across a job's phases that none of them has (ADR 0159 left it open; audit of 12 November 2026, at 2):
 * a call's days are one run, so one across two phases with a gap between holds the gap too, and nobody on it is invited
 * for those days, as the calendar has no day for them.
 */
export function daysInNoPhase(call: { start: string; end: string }, phases: readonly { start: string; end: string }[]): string[] {
  return eachDay(call.start, call.end).filter((d) => !phases.some((p) => p.start <= d && d <= p.end))
}

/**
 * Said on its card while the days are to come: "The call holds Sat 12 Dec, which no phase of the job has: crew on it are
 * asked for that day too, with no calendar invite for it. Add a phase for that day, or ask for crew for each phase on its
 * own." A day between two phases can't be taken out of a call, as its days are one run; one past the job's first or last
 * phase, left by a phase that moved, can.
 */
export function noPhaseLine(off: string[], phases: readonly { start: string; end: string }[], today?: string): string {
  const one = off.length === 1
  const first = phases.reduce((m, p) => (p.start < m ? p.start : m), phases[0]?.start ?? '')
  const last = phases.reduce((m, p) => (p.end > m ? p.end : m), phases[0]?.end ?? '')
  const between = off.some((d) => first < d && d < last)
  const way = between ? `Add a phase for ${one ? 'that day' : 'those days'}, or add crew to each phase on its own.` : "Change the call's days or add a phase."
  return `The call holds ${daysLabel(off, today)}, which no phase of the job has: crew on it are asked for ${one ? 'that day' : 'those days'} too, with no calendar invite for ${one ? 'it' : 'them'}. ${way}`
}

/** The rule in words, for the forms that keep to it and the refusals: "Show is Sat 12 Dec: crew on it are asked for that day." */
export function phaseDaysRule(phase: { name: string; start: string; end: string }, today?: string): string {
  const one = phase.start === phase.end
  const when = one ? dayLabel(phase.start, today) : `${dayLabel(phase.start, today)} to ${dayLabel(phase.end, today)}`
  return `${phase.name} is ${when}: crew on it are asked for ${one ? 'that day' : 'those days, or some of them'}.`
}

/** The way to a call on other days, from its Change form: the phase takes its crew with it. */
export const MOVE_THE_PHASE = 'To move the call, move the phase: its crew go with it.'
/** The way to crew on another day, from the form that asks for them. */
export const ADD_A_PHASE = 'For another day, add a phase.'

/**
 * A call already outside its phase, from before the rule (ADR 0159), said on its card: what it costs and the way back.
 * "Show is Sat 12 Dec, so nobody on the call has a calendar invite for Sun 13 Dec. Change the call's days or move the phase."
 */
export function offPhaseLine(off: string[], phase: { name: string; start: string; end: string }, today?: string): string {
  const one = phase.start === phase.end
  const when = one ? dayLabel(phase.start, today) : `${dayLabel(phase.start, today)} to ${dayLabel(phase.end, today)}`
  return `${phase.name} is ${when}, so nobody on the call has a calendar invite for ${daysLabel(off, today)}. Change the call's days or move the phase.`
}

/**
 * An offer's days once its call's days change: all the new days when it
 * held all the old ones, otherwise the days the person chose that are
 * still in range. When the whole job has moved, `shift` moves the chosen
 * days with it first, so the second day's person is still on the second
 * day. Empty means the person would be left with nothing, which the server
 * refuses for anyone booked rather than quietly un-booking them.
 */
export function offerDaysAfter(held: readonly string[], oldDays: readonly string[], newDays: readonly string[], shift = 0): string[] {
  if (oldDays.every((d) => held.includes(d))) return [...newDays]
  return held.map((d) => (shift ? shiftDay(d, shift) : d)).filter((d) => newDays.includes(d))
}

/**
 * Whether someone who'd said yes, or asked for a rate, is asked again once their call's days change to `days` (ADR 0260):
 * one of them is a day they never answered for, so nobody knows yet if they're free then. A call time that moves isn't.
 */
export function askedAgainFor(offer: { status: string; days: readonly string[] }, days: readonly string[]): boolean {
  return offer.status !== 'offered' && days.length > 0 && days.some((d) => !offer.days.includes(d))
}


/**
 * "Fri 3 Oct", the way crew write dates. Built by hand so it reads the same on every phone. Given today, a day outside
 * this calendar year or more than six months from today carries its year, "Sun 25 Jan 2026", so a page that runs from
 * April to March, or a timesheet approved last year, says which year it means (audit, 20 October 2026, finding 89).
 */
export function dayLabel(d: string, today?: string): string {
  const date = new Date(`${d}T12:00:00Z`)
  const label = `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`
  return today && (d.slice(0, 4) !== today.slice(0, 4) || Math.abs(daysBetween(today, d)) > HALF_A_YEAR) ? `${label} ${d.slice(0, 4)}` : label
}

/** More than this many days from today, a date says its year. */
const HALF_A_YEAR = 183

export function daysLabel(days: string[], today?: string): string {
  if (days.length === 0) return ''
  const sorted = [...days].sort()
  const all = eachDay(sorted[0]!, sorted[sorted.length - 1]!)
  const label = (d: string) => dayLabel(d, today)
  if (all.length === sorted.length && sorted.length > 1) return `${label(sorted[0]!)} to ${label(sorted[sorted.length - 1]!)}`
  return sorted.map(label).join(', ')
}

export function euro(c: number | null | undefined): string {
  if (c === null || c === undefined) return 'rate to agree'
  return euroWords(c)
}
