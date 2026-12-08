import { describe, expect, it } from 'vitest'
import { bookedDaysByPerson, restWarning, tooManyDaysInARow } from '../src/rest.ts'
import { eachDay } from '../src/crew-days.ts'

const set = (start: string, end: string) => new Set(eachDay(start, end))

describe('the rest guard', () => {
  it('says nothing for six days in a row', () => {
    expect(tooManyDaysInARow(set('2026-12-07', '2026-12-10'), ['2026-12-11', '2026-12-12'])).toBeNull()
  })

  it('speaks at the seventh, across what they hold either side', () => {
    const booked = new Set([...set('2026-12-07', '2026-12-10'), ...set('2026-12-13', '2026-12-14')])
    expect(tooManyDaysInARow(booked, ['2026-12-11', '2026-12-12'])).toEqual({ start: '2026-12-07', end: '2026-12-14', days: 8 })
  })

  it('counts a long call on its own, and across a month end', () => {
    expect(tooManyDaysInARow(undefined, eachDay('2026-12-28', '2027-01-03'))).toEqual({ start: '2026-12-28', end: '2027-01-03', days: 7 })
  })

  it('leaves a long run the offer is no part of alone', () => {
    expect(tooManyDaysInARow(set('2026-12-01', '2026-12-08'), ['2026-12-10'])).toBeNull()
  })

  it('says nothing when they are booked on all of its days already', () => {
    expect(tooManyDaysInARow(set('2026-12-01', '2026-12-08'), ['2026-12-03', '2026-12-04'])).toBeNull()
  })

  it('counts booked days only, on calls still going, leaving out the call offered', () => {
    const offer = (personId: string, status: string, days: string[]) => ({ personId, status, days })
    const view = {
      calls: [
        { id: 'a', status: 'open', offers: [offer('p', 'accepted', ['2026-12-07']), offer('p2', 'offered', ['2026-12-07'])] },
        { id: 'b', status: 'open', offers: [offer('p', 'confirmed', ['2026-12-08'])] },
        { id: 'c', status: 'cancelled', offers: [offer('p', 'accepted', ['2026-12-09'])] },
        { id: 'd', status: 'open', offers: [offer('p', 'accepted', ['2026-12-10'])] },
      ],
    } as never
    const booked = bookedDaysByPerson(view, 'd')
    expect([...booked.get('p')!]).toEqual(['2026-12-07', '2026-12-08'])
    expect(booked.has('p2')).toBe(false)
  })

  it('says it in words', () => {
    expect(restWarning('Aoife', { start: '2026-12-07', end: '2026-12-14', days: 8 }, '2026-12-01')).toBe(
      'With this, Aoife would work 8 days in a row, Mon 7 Dec to Mon 14 Dec, with no day off. The offer can still go.'
    )
  })
})
