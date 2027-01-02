import { describe, expect, it } from 'vitest'
import { dateLabel, dayDateLabel, dayLabel, fullDate, irishClock, irishDay, stampLabel, weekdayLabel } from '../src/index.ts'

describe('a date is written one way (ADR 0381)', () => {
  it('writes a date on a record with its year, or without', () => {
    expect(dateLabel('2027-10-03')).toBe('3 Oct 2027')
    expect(dateLabel('2027-10-03', false)).toBe('3 Oct')
    expect(dateLabel('2027-09-30')).toBe('30 Sep 2027')
  })

  it('writes a month the way a day of work does, so the two never differ', () => {
    for (let m = 1; m <= 12; m++) {
      const day = `2027-${String(m).padStart(2, '0')}-15`
      expect(dayLabel(day)).toBe(`${weekdayLabel(day)} ${dateLabel(day, false)}`)
    }
  })

  it('writes a day with its weekday and its year', () => {
    expect(dayDateLabel('2027-10-03')).toBe('Sun 3 Oct 2027')
  })

  it('writes a date in full, with its weekday where asked', () => {
    expect(fullDate('2027-10-03')).toBe('3 October 2027')
    expect(fullDate('2027-10-03', true)).toBe('Sun 3 October 2027')
  })

  it("says nothing for a date that isn't one", () => {
    expect(dateLabel('')).toBe('')
    expect(dayDateLabel('nonsense')).toBe('')
    expect(fullDate('2027-13-40')).toBe('')
    expect(irishClock('nonsense')).toBe('')
    expect(stampLabel('nonsense')).toBe('')
  })

  it('reads a moment as the day and the time in Ireland, whatever zone the phone is in', () => {
    // Half eleven at night in Ireland in summer is half ten at night in UTC: the same day.
    expect(irishDay('2027-07-01T22:30:00Z')).toBe('2027-07-01')
    expect(irishClock('2027-07-01T22:30:00Z')).toBe('23:30')
    // Half eleven at night in UTC in summer is already the next day in Ireland.
    expect(irishDay('2027-07-01T23:30:00Z')).toBe('2027-07-02')
    expect(irishClock('2027-07-01T23:30:00Z')).toBe('00:30')
    // In winter Ireland is on UTC.
    expect(irishClock('2027-01-05T09:05:00Z')).toBe('09:05')
    expect(stampLabel('2027-07-01T23:30:00Z')).toBe('2 Jul 2027, 00:30')
  })
})
