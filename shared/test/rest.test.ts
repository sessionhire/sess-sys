import { describe, expect, it } from 'vitest'
import { bookedDaysByPerson, hoursWords, ordinal, ownShortRest, restNotesByDay, restOutlook, restWarning, shiftsByPerson, shortRest, shortRests, shortRestWarning, shortRestWords, tooManyDaysInARow } from '../src/rest.ts'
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

describe('the hours between days', () => {
  const shift = (project: string, callTime: string | null, finishTime: string | null) => ({ project, callTime, finishTime })
  const booked = (entries: [string, ReturnType<typeof shift>][]) => new Map(entries.map(([d, s]) => [d, [s]]))

  it('speaks when a late finish meets an early call the next day, across two jobs', () => {
    const r = shortRest(booked([['2026-12-11', shift('Long build', '08:00', '23:00')]]), shift('Show after', '08:00', null), ['2026-12-12'])
    expect(r).toEqual({ minutes: 540, finish: { day: '2026-12-11', time: '23:00', project: 'Long build', nextMorning: false }, call: { day: '2026-12-12', time: '08:00', project: 'Show after' } })
    expect(shortRestWords(r!)).toBe('9 hours between days')
    expect(shortRestWarning('Aoife', r!, '2026-12-01')).toBe(
      'With this, Aoife would have 9 hours between a 23:00 finish on Long build, Fri 11 Dec, and the 08:00 call on Show after, Sat 12 Dec. The offer can still go.'
    )
  })

  it('looks the other way too: the offered day finishes late before a day they hold', () => {
    const r = shortRest(booked([['2026-12-12', shift('Get-in', '07:00', '17:00')]]), shift('Late show', '14:00', '02:00'), ['2026-12-11'])
    // 02:00 is the next morning, the call's own day: five hours.
    expect(r?.minutes).toBe(300)
    expect(shortRestWarning('Aoife', r!, '2026-12-01')).toBe(
      'With this, Aoife would have 5 hours between a 02:00 finish on Late show, Sat 12 Dec, and the 07:00 call on Get-in, the same day. The offer can still go.'
    )
  })

  it('says nothing at eleven hours, with a time not known, or with a day between', () => {
    expect(shortRest(booked([['2026-12-11', shift('A', '08:00', '21:00')]]), shift('B', '08:00', null), ['2026-12-12'])).toBeNull()
    expect(shortRest(booked([['2026-12-11', shift('A', '08:00', null)]]), shift('B', '08:00', null), ['2026-12-12'])).toBeNull()
    expect(shortRest(booked([['2026-12-11', shift('A', '08:00', '23:00')]]), shift('B', null, null), ['2026-12-12'])).toBeNull()
    expect(shortRest(booked([['2026-12-10', shift('A', '08:00', '23:00')]]), shift('B', '08:00', null), ['2026-12-12'])).toBeNull()
  })

  it("finds the call's own days too close, and leaves gaps it is no part of alone", () => {
    const r = shortRest(undefined, shift('Tour', '08:00', '23:30'), ['2026-12-11', '2026-12-12'])
    expect(r?.minutes).toBe(510)
    expect(shortRestWarning('Aoife', r!, '2026-12-01')).toBe('With this, Aoife would have 8 hours 30 minutes between a 23:30 finish, Fri 11 Dec, and the 08:00 call, Sat 12 Dec. The offer can still go.')
    const held = new Map([
      ['2026-12-01', [shift('A', '08:00', '23:00')]],
      ['2026-12-02', [shift('B', '06:00', '12:00')]],
    ])
    expect(shortRest(held, shift('C', '12:00', '18:00'), ['2026-12-05'])).toBeNull()
  })

  it('reads the times off booked calls only', () => {
    const view = {
      calls: [
        { id: 'a', status: 'open', project: 'A', callTime: '08:00', finishTime: '23:00', offers: [{ personId: 'p', status: 'accepted', days: ['2026-12-07'] }, { personId: 'q', status: 'offered', days: ['2026-12-07'] }] },
        { id: 'b', status: 'open', project: 'B', callTime: null, offers: [{ personId: 'p', status: 'confirmed', days: ['2026-12-08'] }] },
      ],
    } as never
    const by = shiftsByPerson(view)
    expect(by.get('p')?.get('2026-12-07')).toEqual([{ project: 'A', callTime: '08:00', finishTime: '23:00' }])
    expect(by.get('p')?.get('2026-12-08')).toEqual([{ project: 'B', callTime: null, finishTime: null }])
    expect(by.has('q')).toBe(false)
  })

  it('counts the night the clocks change as the hours it really is (audit of 1 January 2027)', () => {
    // Sunday 28 March 2027: 01:00 becomes 02:00, so 21:00 to 08:00 is ten hours, not the eleven the clock says.
    const spring = shortRest(booked([['2027-03-27', shift('Build', '08:00', '21:00')]]), shift('Show', '08:00', null), ['2027-03-28'])
    expect(spring).toMatchObject({ minutes: 600, finish: { day: '2027-03-27', time: '21:00' }, call: { day: '2027-03-28', time: '08:00' } })
    // The week before, the same times leave the full eleven.
    expect(shortRest(booked([['2027-03-20', shift('Build', '08:00', '21:00')]]), shift('Show', '08:00', null), ['2027-03-21'])).toBeNull()
    // Sunday 31 October 2027: 02:00 becomes 01:00, so 22:00 to 08:00 is eleven hours, and nothing is said.
    expect(shortRest(booked([['2027-10-30', shift('Build', '08:00', '22:00')]]), shift('Show', '08:00', null), ['2027-10-31'])).toBeNull()
    expect(shortRest(booked([['2027-10-23', shift('Build', '08:00', '22:00')]]), shift('Show', '08:00', null), ['2027-10-24'])).toMatchObject({ minutes: 600 })
    // A finish the next morning is after the change already: 03:00 to 12:00 that Sunday is nine hours either way.
    expect(shortRest(booked([['2027-03-27', shift('Late show', '16:00', '03:00')]]), shift('Get-out', '12:00', null), ['2027-03-28'])).toMatchObject({ minutes: 540 })
    // Someone's booked days, read the same way.
    expect(
      shortRests(
        booked([
          ['2027-03-27', shift('Build', '08:00', '21:00')],
          ['2027-03-28', shift('Show', '08:00', '18:00')],
        ]),
      ),
    ).toMatchObject([{ minutes: 600 }])
    // And a call's own days: the short night is named, as the other nights are longer.
    expect(ownShortRest({ callTime: '08:00', finishTime: '21:00', start: '2027-03-26', end: '2027-03-29' })).toMatch(/^Each day ends about 21:00 and the next call is 08:00: 10 hours between on the night the clocks go forward, under the 11 hours' rest/)
    expect(ownShortRest({ callTime: '08:00', finishTime: '21:00', start: '2027-03-22', end: '2027-03-25' })).toBe('')
    expect(ownShortRest({ callTime: '08:00', finishTime: '22:00', start: '2027-10-30', end: '2027-10-31' })).toBe('')
  })

  it("says a call's own days are too close, on the call", () => {
    expect(ownShortRest({ callTime: '08:00', finishTime: '23:00', start: '2026-12-11', end: '2026-12-12' })).toBe("Each day ends about 23:00 and the next call is 08:00: 9 hours between, under the 11 hours' rest a day should leave.")
    expect(ownShortRest({ callTime: '08:00', finishTime: '23:00', start: '2026-12-11', end: '2026-12-11' })).toBe('')
    expect(ownShortRest({ callTime: '08:00', finishTime: '18:00', start: '2026-12-11', end: '2026-12-12' })).toBe('')
    expect(hoursWords(45)).toBe('45 minutes')
    expect(hoursWords(60)).toBe('1 hour')
  })
})

describe('rest over what someone is already booked for', () => {
  const shift = (project: string, callTime: string | null, finishTime: string | null) => [{ project, callTime, finishTime }]

  it('marks the planner from the seventh day of a run on, and the morning after a late finish', () => {
    const booked = new Set(eachDay('2026-12-07', '2026-12-14'))
    const shifts = new Map([
      ['2026-12-07', shift('Build', '08:00', '23:00')],
      ['2026-12-08', shift('Show', '08:00', '18:00')],
    ])
    const notes = restNotesByDay(booked, shifts)
    expect(notes.get('2026-12-12')).toBeUndefined()
    expect(notes.get('2026-12-13')).toEqual(['7th day in a row'])
    expect(notes.get('2026-12-14')).toEqual(['8th day in a row'])
    expect(notes.get('2026-12-08')).toEqual(['9 hours after a 23:00 finish'])
    expect([21, 22, 23, 11, 12, 13, 101].map(ordinal)).toEqual(['21st', '22nd', '23rd', '11th', '12th', '13th', '101st'])
  })

  it("says it on a person's page for days still to come, and nothing of runs gone by", () => {
    const booked = new Set([...eachDay('2026-11-01', '2026-11-08'), ...eachDay('2026-12-07', '2026-12-14')])
    const shifts = new Map([
      ['2026-12-07', shift('Build', '08:00', '23:00')],
      ['2026-12-08', shift('Show', '08:00', '18:00')],
    ])
    expect(restOutlook(booked, shifts, '2026-12-01')).toEqual([
      'Booked 8 days in a row, Mon 7 Dec to Mon 14 Dec, with no day off.',
      '9 hours between a 23:00 finish on Build, Mon 7 Dec, and the 08:00 call on Show, Tue 8 Dec.',
    ])
    expect(restOutlook(new Set(eachDay('2026-12-07', '2026-12-12')), undefined, '2026-12-01')).toEqual([])
    // The same short night on every day of one call is said once.
    const tour = new Map(eachDay('2026-12-07', '2026-12-09').map((d) => [d, shift('Tour', '08:00', '23:00')]))
    expect(restOutlook(new Set(tour.keys()), tour, '2026-12-01')).toEqual(['9 hours between a 23:00 finish and the 08:00 call the next day, 2 nights from Mon 7 Dec.'])
  })
})
