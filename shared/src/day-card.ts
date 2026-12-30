import { dayLabel, daysBetween } from './crew-days.ts'
import { irishToday } from './day.ts'

/**
 * Today's job on a person's phone (ADR 0345): when it's sent, what it says and when it's over, worked out in one place so
 * the notification, and the live card after it, can't disagree. Only ever about their own confirmed booking: no rate, no
 * phone number, no client and nobody else on the job, since a Lock Screen is read by whoever picks the phone up.
 */

/** It's sent this long before the call. */
export const DAY_CARD_LEAD_MS = 2 * 3_600_000
/** It's over this long after the call, for someone who never says they're there. */
export const DAY_CARD_AFTER_CALL_MS = 2 * 3_600_000
/** And this long after they say they are. */
export const DAY_CARD_AFTER_HERE_MS = 3_600_000

/** One day of a booking, as a card needs it. */
export interface DayBooking {
  offerId: string
  callId: string
  day: string
  /** When they're wanted that day; null while nobody has said. */
  time: string | null
  job: string
  /** The part of the job: "Load in"; empty for a call not for one. */
  part: string
  role: string
  venue: string
}

/** What a card says. Kept with it once sent, so a change can say what it was. */
export interface DayCard {
  job: string
  /** "Load in · Audio tech". */
  part: string
  call: string
  venue: string
  /** "Next: Thu, call 14:00, same place"; empty with nothing after it. */
  next: string
}

const CLOCK = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Dublin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** The moment it's this time on this day in Ireland. In the hour the clocks skip in spring, the same distance past the hour before. */
export function irishMoment(day: string, time: string): number {
  const asIfUtc = Date.parse(`${day}T${time}:00Z`)
  /** How far Ireland's clock is ahead of UTC at a moment. */
  const ahead = (at: number) => Date.parse(`${CLOCK.format(at).replace(' ', 'T')}:00Z`) - at
  const first = asIfUtc - ahead(asIfUtc)
  return asIfUtc - ahead(first)
}

/** When a booking's card is due, while its call time is known. */
export const dayCardDue = (b: Pick<DayBooking, 'day'>, time: string) => irishMoment(b.day, time) - DAY_CARD_LEAD_MS

/** When a card is over: an hour after they said they were there, or two hours after the call. */
export function dayCardEnds(day: string, time: string, arrived: string | null | undefined): number {
  return arrived ? irishMoment(day, arrived) + DAY_CARD_AFTER_HERE_MS : irishMoment(day, time) + DAY_CARD_AFTER_CALL_MS
}

const order = (b: Pick<DayBooking, 'day' | 'time'>) => `${b.day} ${b.time ?? '99:99'}`

/** Their booking after this one, today or another day: one with no time yet comes last on its day. */
export function bookingAfter<B extends DayBooking>(after: Pick<DayBooking, 'offerId' | 'day' | 'time'>, all: readonly B[]): B | undefined {
  return all
    .filter((b) => !(b.offerId === after.offerId && b.day === after.day) && order(b) > order(after))
    .sort((a, b) => (order(a) < order(b) ? -1 : 1))[0]
}

/** "Next: Thu, call 14:00, same place", as seen on `today`: the day by its name inside a week, with its date past that. */
export function nextLine(from: Pick<DayBooking, 'venue'>, next: DayBooking | undefined, today: string): string {
  if (!next) return ''
  const away = daysBetween(today, next.day)
  const when = away <= 0 ? 'today' : away === 1 ? 'tomorrow' : away < 7 ? dayLabel(next.day).slice(0, 3) : dayLabel(next.day, today)
  const where = !next.venue ? '' : next.venue === from.venue ? 'same place' : next.venue
  return `Next: ${[when, next.time ? `call ${next.time}` : 'call time to come', where].filter(Boolean).join(', ')}`
}

/** The card for a day of a booking whose call time is known, with what they're on after it. */
export function dayCard(b: DayBooking & { time: string }, all: readonly DayBooking[], now: number): DayCard {
  return {
    job: b.job.trim() || 'Your job',
    part: [b.part, b.role].map((s) => s.trim()).filter(Boolean).join(' · '),
    call: b.time,
    venue: b.venue.trim(),
    next: nextLine(b, bookingAfter(b, all), irishToday(new Date(now))),
  }
}

/** What a card says as an ordinary notification, and what changed when it's news. */
export function dayCardWords(card: DayCard, was?: DayCard): { title: string; body: string } {
  const moved = was && was.call !== card.call
  const place = was && was.venue !== card.venue && card.venue
  return {
    title: `Call ${card.call}${moved ? ` (was ${was.call})` : ''} · ${card.job}`,
    body: [card.part, place ? `Now at ${card.venue}` : card.venue, card.next].filter(Boolean).join('\n'),
  }
}

/** Whether a change is one to tell them of: when, or where. What's next is put right without a word. */
export const dayCardMoved = (was: DayCard, card: DayCard) => was.call !== card.call || (was.venue !== card.venue && !!card.venue)

/** The word that it's off: the job itself, or only their place on it. */
export function dayCardOffWords(card: DayCard, why: 'job' | 'booking'): { title: string; body: string } {
  return why === 'job'
    ? { title: `Not going ahead · ${card.job}`, body: `The ${card.call} call is off. Ring the office if you're already on your way.` }
    : { title: `You're off ${card.job}`, body: `The ${card.call} call has been taken off your bookings. Ring the office if you didn't expect it.` }
}

/** What "Send me a test" sends, so it looks as the real one does. */
export const DAY_CARD_SAMPLE: DayCard = { job: 'Test job', part: 'Load in · Audio tech', call: '07:30', venue: 'This is only a test', next: 'Next: Thu, call 14:00, same place' }
