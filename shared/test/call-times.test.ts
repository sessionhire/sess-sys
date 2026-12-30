import { describe, expect, it } from 'vitest'
import { bookingLine, glanceParts, nextBooking } from '../src/bookings.ts'
import { callTimeOn, callTimesDiffer, callTimeWords, daysByCallTime, moveCallTimes, tidyCallTimes } from '../src/call-times.ts'
import { callSheet, callSheetText, type SheetCall } from '../src/callsheet.ts'
import { bookedTemplateValues, callTimeTemplateValues, offerMessage, offerTemplateValues, tellMessage, type CrewCall } from '../src/crew.ts'
import { ownShortRest, shiftsByPerson, shortRest } from '../src/rest.ts'
import { earliestCall } from '../src/road.ts'
import { isNews, sinceYes } from '../src/since-yes.ts'

/**
 * A call's time on each of its days (ADR 0344): one call time for the call, and any day that starts at another saying its
 * own. Everything that says when someone is wanted says that day's time, and a call with one time reads as it always did.
 */

const FRI = '2026-10-02'
const SAT = '2026-10-03'
const SUN = '2026-10-04'
const call: CrewCall = {
  id: 'c1', projectId: 'j1', phaseId: null, project: 'Harbour Lights', phase: 'Show', venue: 'Spencer Dock', role: 'Audio tech', start: FRI, end: SUN,
  callTime: '07:30', callTimes: { [SAT]: '14:00' }, needed: 1, dayRateCents: 30000, details: '', replyBy: null, status: 'open',
}
const plain: CrewCall = { ...call, callTimes: undefined }
const who = { name: 'Aoife Byrne', kind: 'freelancer' as const }

describe('the days of a call that start at another time', () => {
  it('say their own time, and the rest the call time', () => {
    expect([FRI, SAT, SUN].map((d) => callTimeOn(call, d))).toEqual(['07:30', '14:00', '07:30'])
    expect(callTimeOn({ callTime: null, callTimes: { [SAT]: '14:00' } }, FRI)).toBeNull()
  })

  it('are kept only where they differ, on days the call has', () => {
    expect(tidyCallTimes({ ...call, callTimes: { [SUN]: '09:00', [FRI]: '07:30', '2026-10-05': '10:00', [SAT]: '14:00' } })).toEqual({ [SAT]: '14:00', [SUN]: '09:00' })
    expect(tidyCallTimes({ ...call, callTimes: { [FRI]: '07:30' } })).toBeUndefined()
    expect(tidyCallTimes(plain)).toBeUndefined()
  })

  it('stay on their day of the job as it moves', () => {
    expect(moveCallTimes({ [SAT]: '14:00', '2026-10-31': '09:00' }, 1)).toEqual({ [SUN]: '14:00', '2026-11-01': '09:00' })
  })

  it('are said beside the days they are for, and one time for every day is said alone', () => {
    expect(callTimeWords(call, [FRI, SAT, SUN])).toBe('07:30 on Fri 2 Oct and Sun 4 Oct, 14:00 on Sat 3 Oct')
    expect(callTimeWords(call, [SAT])).toBe('14:00')
    expect(callTimeWords(plain, [FRI, SAT])).toBe('07:30')
    expect(callTimeWords({ callTime: null }, [FRI])).toBe('')
    expect(callTimeWords({ callTime: null, callTimes: { [SAT]: '14:00' } }, [FRI, SAT])).toBe('14:00 on Sat 3 Oct, to be confirmed on Fri 2 Oct')
    expect(daysByCallTime(call, [SUN, FRI])).toEqual([{ time: '07:30', days: [FRI, SUN] }])
  })

  it('are a change only on a day whose start moved', () => {
    expect(callTimesDiffer(call, plain)).toBe(true)
    expect(callTimesDiffer(call, { ...call, end: SAT })).toBe(false)
    expect(callTimesDiffer(plain, { ...plain, callTimes: { [FRI]: '07:30' } })).toBe(false)
  })
})

describe('what someone is told', () => {
  it('is their own days with their own times, in the offer, the messages and the templates', () => {
    expect(offerMessage(who, call, 'LINK')).toContain('Audio tech, Fri 2 Oct to Sun 4 Oct, call 07:30 on Fri 2 Oct and Sun 4 Oct, 14:00 on Sat 3 Oct')
    expect(offerMessage(who, plain, 'LINK')).toContain('Audio tech, Fri 2 Oct to Sun 4 Oct, call 07:30\n')
    expect(offerTemplateValues(who, call)[4]).toBe('07:30 on Fri 2 Oct and Sun 4 Oct, 14:00 on Sat 3 Oct')
    expect(bookedTemplateValues(who, call, [SAT])[4]).toBe('14:00')
    expect(callTimeTemplateValues(who, call, [SAT])[2]).toBe('14:00')
    expect(tellMessage('confirmed', who, { call, days: [SAT] }, 'LINK').text).toContain('Audio tech, Sat 3 Oct, call 14:00')
  })

  it("is the day's own on the line at a glance and in the order of their work", () => {
    const one = { o: { id: 'a', status: 'confirmed' as const, days: [SAT] }, c: call }
    const two = { o: { id: 'b', status: 'confirmed' as const, days: [SAT] }, c: { ...plain, project: 'Tay Launch', callTime: '09:00' } }
    const next = nextBooking([one, two], SAT, (t) => [t.o, t.c])!
    expect(next.booking).toBe(two)
    expect(glanceParts({ offers: 0, next: { ...call, day: SAT } }, SAT)[0]!.text.replace(/\u00a0/g, ' ')).toBe('Next: Harbour Lights, today, call 14:00')
    expect(bookingLine(one.o, call, FRI).replace(/\u00a0/g, ' ')).toBe('Audio tech · Show · Sat 3 Oct · call 14:00')
  })

  it('is on the call sheet, and in the copy for the group', () => {
    const on: SheetCall = { ...call, callTimes: call.callTimes!, offers: [{ personId: 'aoife', status: 'confirmed', days: [FRI, SAT, SUN] }] }
    const sheet = callSheet({ job: { name: 'Harbour Lights', notes: '' }, client: null, phase: { name: 'Show', start: FRI, end: SUN, notes: '' }, venue: null, contact: null, calls: [on], people: new Map([['aoife', { id: 'aoife', name: 'Aoife Byrne', phone: null }]]), kit: [] }, 'crew')
    expect(sheet.calls[0]!.callTime).toBe('07:30 on Fri 2 Oct and Sun 4 Oct, 14:00 on Sat 3 Oct')
    expect(callSheetText(sheet)).toContain('07:30 on Fri 2 Oct and Sun 4 Oct, 14:00 on Sat 3 Oct: Audio tech: Aoife Byrne')
  })

  it('says a day that moved since they said yes, and until that day comes', () => {
    const yes = { days: [FRI, SAT], callTime: '07:30', venue: '' }
    const now = new Date('2026-10-01T10:00:00Z')
    const said = sinceYes(yes, yes, [{ at: now, after: { ...yes, callTimes: { [SAT]: '14:00' } } }], now)
    expect(said).toEqual({ was: { callTime: '07:30' }, unclear: false })
    // News until the next call after it, by that day's own time.
    const onSat = new Date('2026-10-03T07:00:00Z')
    expect(isNews(onSat, { days: [SAT], callTime: '07:30', callTimes: { [SAT]: '14:00' } }, new Date('2026-10-03T10:00:00Z'))).toBe(true)
    expect(isNews(onSat, { days: [SAT], callTime: '07:30', callTimes: { [SAT]: '14:00' } }, new Date('2026-10-03T13:30:00Z'))).toBe(false)
  })
})

describe('what goes by a call time', () => {
  it("counts the hours of rest to each day's own call", () => {
    const early = { ...call, callTimes: { [SAT]: '05:00' }, finishTime: '20:00' }
    expect(ownShortRest({ ...early, callTimes: undefined })).toBe('')
    expect(ownShortRest(early)).toBe("A day ends about 20:00 and the call on Sat 3 Oct is 05:00: 9 hours between, under the 11 hours' rest a day should leave.")
    const booked = shiftsByPerson({ calls: [{ ...early, days: [FRI], offers: [{ personId: 'aoife', status: 'confirmed', days: [FRI] }] }] } as never).get('aoife')
    expect(shortRest(booked, { project: 'Tay', callTime: '09:00', callTimes: { [SAT]: '06:00' }, finishTime: null }, [SAT])?.minutes).toBe(600)
  })

  it("has the van there for the day's earliest", () => {
    expect(earliestCall([{ ...call, callTimes: { [SAT]: '06:00' } }], 'j1', null, SAT)).toBe('06:00')
    expect(earliestCall([{ ...call, callTime: null, callTimes: { [SAT]: '06:00' } }], 'j1', null, FRI)).toBeNull()
  })
})
