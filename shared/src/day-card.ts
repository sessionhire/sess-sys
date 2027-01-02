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
  /** Where on the map, "53.3467,-6.2283"; empty where nobody has set the venue's pin. */
  pin?: string
  /** The office's rough finish time, if it gave one. */
  finish?: string | null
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
  /** The venue's pin, for Directions on a live card; empty without one. */
  pin?: string
  /** When they said they were there, and then when it's likely to be over: a live card turns to these. */
  here?: string
  finish?: string
}

const CLOCK = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Dublin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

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
  return all.filter((b) => !(b.offerId === after.offerId && b.day === after.day) && order(b) > order(after)).sort((a, b) => (order(a) < order(b) ? -1 : 1))[0]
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
export function dayCard(b: DayBooking & { time: string }, all: readonly DayBooking[], now: number, arrived?: string | null): DayCard {
  return {
    job: b.job.trim() || 'Your job',
    part: [b.part, b.role]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' · '),
    call: b.time,
    venue: b.venue.trim(),
    next: nextLine(b, bookingAfter(b, all), irishToday(new Date(now))),
    ...(b.pin ? { pin: b.pin } : {}),
    ...(arrived ? { here: arrived, ...(b.finish ? { finish: b.finish } : {}) } : {}),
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

/**
 * Why a card is off: the job itself is stopped, only their place on it has gone, or the job has gone back to waiting on the
 * client's yes (`hold`: they're still on it, and it isn't booked until the client says so).
 */
export type DayCardOff = 'job' | 'booking' | 'hold'

/** The word that it's off, by why. */
export function dayCardOffWords(card: DayCard, why: DayCardOff): { title: string; body: string } {
  if (why === 'job') return { title: `Not going ahead · ${card.job}`, body: `The ${card.call} call is off. Ring the office if you're already on your way.` }
  // Before, this said "You're off", which wasn't true of someone still on a job the client hasn't confirmed (audit of 1 January 2027).
  if (why === 'hold')
    return {
      title: `Not confirmed yet · ${card.job}`,
      body: `The ${card.call} call is off for now: the client hasn't said yes yet. Ring the office before you set out.`,
    }
  return { title: `You're off ${card.job}`, body: `The ${card.call} call has been taken off your bookings. Ring the office if you didn't expect it.` }
}

/** The word that it's on again, after a card said it was off: the call as it now stands. */
export function dayCardBackWords(card: DayCard): { title: string; body: string } {
  return { title: `Back on: call ${card.call} · ${card.job}`, body: dayCardWords(card).body }
}

/**
 * The live card's words (ADR 0346), worked out here so the iPhone and Android apps only draw them and a change to the
 * wording needs no new app. The iPhone app's CallCardAttributes.swift and Android's CallCards.java read these by name:
 * one may be added, but never renamed or dropped while an app that asks for it is on anyone's phone.
 */
export interface DayCardFace {
  state: 'call' | 'here' | 'off'
  /** The one big line: "Call 07:30", "On site since 08:52". */
  head: string
  /** The few characters there's room for beside a phone's clock. */
  short: string
  /** The call time it was, when that's the news. */
  was: string
  job: string
  part: string
  venue: string
  /** "Finish about 18:00", or what to do when it's off. */
  note: string
  next: string
  /** Where Directions goes; empty draws no button. */
  to: string
}

/** Room on a Lock Screen, and Apple's limit of 4 KB for all of it. */
const clip = (s: string, most = 90) => (s.length > most ? `${s.slice(0, most - 1).trimEnd()}…` : s)

export function dayCardFace(card: DayCard, about: { was?: DayCard; off?: DayCardOff } = {}): DayCardFace {
  const { was, off } = about
  const same = { job: clip(card.job), part: clip(card.part) }
  if (off)
    return {
      ...same,
      state: 'off',
      head: off === 'job' ? 'Not going ahead' : off === 'hold' ? 'Not confirmed yet' : "You're off this job",
      short: 'Off',
      was: '',
      venue: '',
      note: dayCardOffWords(card, off).body,
      next: clip(card.next),
      to: '',
    }
  if (card.here)
    return {
      ...same,
      state: 'here',
      head: `On site since ${card.here}`,
      short: card.here,
      was: '',
      venue: '',
      note: card.finish ? `Finish about ${card.finish}` : '',
      next: clip(card.next),
      to: '',
    }
  const place = was && was.venue !== card.venue && card.venue
  return {
    ...same,
    state: 'call',
    head: `Call ${card.call}`,
    short: card.call,
    was: was && was.call !== card.call ? was.call : '',
    venue: clip(place ? `Now at ${card.venue}` : card.venue),
    note: '',
    next: clip(card.next),
    to: card.pin ?? '',
  }
}

/** The same card where a phone draws a heading and lines of text, as Android does. */
export function dayCardText(face: DayCardFace): { title: string; body: string } {
  return {
    title: `${face.head}${face.was ? ` (was ${face.was})` : ''} · ${face.job}`,
    body: [face.part, face.venue, face.note, face.next].filter(Boolean).join('\n'),
  }
}

/** What "Send me a test" sends, so it looks as the real one does. */
export const DAY_CARD_SAMPLE: DayCard = {
  job: 'Test job',
  part: 'Load in · Audio tech',
  call: '07:30',
  venue: 'This is only a test',
  next: 'Next: Thu, call 14:00, same place',
}
