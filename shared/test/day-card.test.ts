import { describe, expect, it } from 'vitest'
import { bookingAfter, dayCard, dayCardDue, dayCardEnds, dayCardFace, dayCardMoved, dayCardOffWords, dayCardText, dayCardWords, irishMoment, nextLine, type DayBooking } from '../src/index.ts'

/** Today's job on a phone (ADR 0345): when it's due and over, and what it says. */

const at = (s: string) => Date.parse(s)
const b = (over: Partial<DayBooking> = {}): DayBooking & { time: string } =>
  ({ offerId: 'o1', callId: 'c1', day: '2027-01-12', time: '07:30', job: 'Harbour Lights', part: 'Load in', role: 'Audio tech', venue: 'RDS Main Hall', ...over }) as DayBooking & { time: string }

describe("a day's card", () => {
  it('goes by the clock in Ireland, winter and summer, and across the nights it changes', () => {
    expect(irishMoment('2027-01-12', '07:30')).toBe(at('2027-01-12T07:30:00Z'))
    expect(irishMoment('2027-07-12', '07:30')).toBe(at('2027-07-12T06:30:00Z'))
    // Clocks go forward on Sun 28 Mar 2027 at 01:00, and back on Sun 31 Oct at 02:00.
    expect(irishMoment('2027-03-28', '00:30')).toBe(at('2027-03-28T00:30:00Z'))
    expect(irishMoment('2027-03-28', '08:00')).toBe(at('2027-03-28T07:00:00Z'))
    expect(irishMoment('2027-10-31', '08:00')).toBe(at('2027-10-31T08:00:00Z'))
    expect(irishMoment('2027-10-31', '00:30')).toBe(at('2027-10-30T23:30:00Z'))
  })

  it('is due two hours before the call, the evening before for one just after midnight', () => {
    expect(dayCardDue(b(), '07:30')).toBe(at('2027-01-12T05:30:00Z'))
    expect(dayCardDue(b(), '01:00')).toBe(at('2027-01-11T23:00:00Z'))
  })

  it('is over an hour after they say they are there, or two hours after the call', () => {
    expect(dayCardEnds('2027-01-12', '07:30', null)).toBe(at('2027-01-12T09:30:00Z'))
    expect(dayCardEnds('2027-01-12', '07:30', '07:20')).toBe(at('2027-01-12T08:20:00Z'))
  })

  it("says when, where and what's next, and nothing else", () => {
    const next = b({ offerId: 'o2', day: '2027-01-14', time: '14:00' })
    const card = dayCard(b(), [b(), next, b({ offerId: 'o3', day: '2027-02-20' })], at('2027-01-12T05:30:00Z'))
    expect(card).toEqual({ job: 'Harbour Lights', part: 'Load in · Audio tech', call: '07:30', venue: 'RDS Main Hall', next: 'Next: Thu, call 14:00, same place' })
    expect(dayCardWords(card)).toEqual({ title: 'Call 07:30 · Harbour Lights', body: 'Load in · Audio tech\nRDS Main Hall\nNext: Thu, call 14:00, same place' })
    // A call with no part, no venue and nothing after it leaves no gaps.
    expect(dayCardWords(dayCard(b({ part: '', venue: '' }), [b()], at('2027-01-12T05:30:00Z')))).toEqual({ title: 'Call 07:30 · Harbour Lights', body: 'Audio tech' })
  })

  it("finds what's next by day and time, their other job today first, one with no time yet last on its day", () => {
    const later = b({ offerId: 'o2', time: '18:00' })
    const unset = b({ offerId: 'o3', time: null })
    const tomorrow = b({ day: '2027-01-13' })
    expect(bookingAfter(b(), [tomorrow, unset, later, b()])).toBe(later)
    expect(bookingAfter(later, [tomorrow, unset, later, b()])).toBe(unset)
    expect(bookingAfter(b(), [unset, tomorrow])).toBe(unset)
    expect(bookingAfter(tomorrow, [b(), later, tomorrow])).toBeUndefined()
  })

  it('names the day as it is nearest, with its date past a week and its year across one', () => {
    const line = (day: string, over: Partial<DayBooking> = {}) => nextLine({ venue: 'RDS Main Hall' }, { ...b({ day }), ...over }, '2027-01-12')
    expect(line('2027-01-12', { venue: '3Arena' })).toBe('Next: today, call 07:30, 3Arena')
    expect(line('2027-01-13')).toBe('Next: tomorrow, call 07:30, same place')
    expect(line('2027-01-18')).toBe('Next: Mon, call 07:30, same place')
    expect(line('2027-01-19', { time: null })).toBe('Next: Tue 19 Jan, call time to come, same place')
    expect(line('2028-01-04', { venue: '' })).toBe('Next: Tue 4 Jan 2028, call 07:30')
    expect(nextLine({ venue: '' }, undefined, '2027-01-12')).toBe('')
  })

  it('says what a move was, and that it is off, but a change to what is next says nothing', () => {
    const was = dayCard(b(), [], 0)
    const card = { ...was, call: '09:00' }
    expect(dayCardMoved(was, card)).toBe(true)
    expect(dayCardWords(card, was).title).toBe('Call 09:00 (was 07:30) · Harbour Lights')
    expect(dayCardWords({ ...was, venue: 'Hall 4' }, was)).toEqual({ title: 'Call 07:30 · Harbour Lights', body: 'Load in · Audio tech\nNow at Hall 4' })
    expect(dayCardMoved(was, { ...was, next: 'Next: Thu' })).toBe(false)
    expect(dayCardOffWords(was, 'job').title).toBe('Not going ahead · Harbour Lights')
    expect(dayCardOffWords(was, 'booking').body).toContain('taken off your bookings')
  })

  it('turns a live card from the call, to being there, to being off', () => {
    const was = dayCard(b({ pin: '53.3,-6.2', finish: '18:00' }), [], 0)
    expect(dayCardFace(was)).toMatchObject({ state: 'call', head: 'Call 07:30', short: '07:30', was: '', venue: 'RDS Main Hall', note: '', to: '53.3,-6.2' })
    expect(dayCardText(dayCardFace({ ...was, call: '09:00' }, { was }))).toEqual({ title: 'Call 09:00 (was 07:30) · Harbour Lights', body: 'Load in · Audio tech\nRDS Main Hall' })
    expect(dayCardFace({ ...was, venue: 'Hall 4' }, { was }).venue).toBe('Now at Hall 4')
    const there = dayCard(b({ pin: '53.3,-6.2', finish: '18:00' }), [], 0, '07:20')
    // There now: when and where are behind them.
    expect(dayCardText(dayCardFace(there))).toEqual({ title: 'On site since 07:20 · Harbour Lights', body: 'Load in · Audio tech\nFinish about 18:00' })
    expect(dayCardFace(there).to).toBe('')
    expect(dayCardFace(was, { off: 'booking' })).toMatchObject({ state: 'off', head: "You're off this job", to: '' })
  })
})
