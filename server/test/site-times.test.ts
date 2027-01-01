import { SITE_TIME_NOT_BOOKED, SITE_TIME_NOT_YOURS, SITE_TIME_TOO_SOON } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { day, today } from './company.ts'
import { IPHONE, server, staff } from './people.ts'

/**
 * Hours on site (ADR 0284): a booked person's arrival and leaving, on a
 * booked day that has come. Staff say their own; the office and heads say
 * anyone's. Saying them again changes them.
 */

const person = (id: string, name: string) => ({
  id,
  name,
  kind: 'staff' as const,
  email: `${id}@sessionhire.com`,
  phone: '+353871234567',
  skills: [],
  dayRateCents: null,
  notes: '',
})

async function company() {
  const { app, db } = await server()
  const colly = await staff(app, db, 'Colly Hewson', IPHONE, 'phonec0ffee')
  const sean = await staff(app, db, 'Sean Walsh', IPHONE, 'phonebeef')
  const aoife = await staff(app, db, 'Aoife Brennan', IPHONE, 'phonecafe')
  const applied = { status: 'applied' }
  for (const p of [person('colly', 'Colly Hewson'), person('sean', 'Sean Walsh'), person('aoife', 'Aoife Brennan')])
    expect(await colly.send('person.upsert', p)).toMatchObject(applied)
  expect(
    await colly.send('project.create', { id: 'gala', name: 'Autumn Gala', clientId: null, venueId: null, status: 'confirmed', kind: 'gig', notes: '' }),
  ).toMatchObject(applied)
  expect(await colly.send('phase.add', { id: 'show', projectId: 'gala', name: 'Show', start: day(-1), end: day(1), venueId: null, notes: '' })).toMatchObject(
    applied,
  )
  const call = {
    projectId: 'gala',
    phaseId: 'show',
    project: 'Autumn Gala',
    phase: 'Show',
    venue: '',
    start: day(-1),
    end: day(1),
    callTime: '08:00',
    needed: 2,
    dayRateCents: null,
    details: '',
    replyBy: null,
  }
  expect(await colly.send('call.create', { id: 'crew', role: 'Crew', ...call })).toMatchObject(applied)
  for (const who of ['sean', 'aoife']) {
    const id = `${who}-crew`
    expect(await colly.send('offer.send', { id, callId: 'crew', personId: who, override: false })).toMatchObject(applied)
    expect(await colly.send('offer.respond', { id, answer: 'accept', days: null, note: '' })).toMatchObject(applied)
    expect(await colly.send('offer.confirm', { id })).toMatchObject(applied)
  }
  expect(await colly.send('person.role', { id: 'colly', role: 'director' })).toMatchObject(applied)
  expect(await colly.send('person.role', { id: 'sean', role: 'crew' })).toMatchObject(applied)
  expect(await colly.send('person.role', { id: 'aoife', role: 'crew' })).toMatchObject(applied)
  return { app, colly, sean, aoife }
}

describe('hours on site', () => {
  it('are said for a booked day that has come, by the person or the office, and changed by saying them again', async () => {
    const { colly, sean } = await company()
    // Sean says his own for today, as he gets there.
    expect(await sean.send('siteTime.set', { offerId: 'sean-crew', day: today, arrived: '07:50', left: null })).toMatchObject({ status: 'applied' })
    expect(await sean.record('siteTime', `sean-crew.${today}`)).toMatchObject({
      personId: 'sean',
      jobId: 'gala',
      day: today,
      arrived: '07:50',
      left: null,
      by: 'sean',
    })
    // Then when he leaves.
    expect(await sean.send('siteTime.set', { offerId: 'sean-crew', day: today, arrived: '07:50', left: '22:15' })).toMatchObject({ status: 'applied' })
    expect(await sean.record('siteTime', `sean-crew.${today}`)).toMatchObject({ arrived: '07:50', left: '22:15' })
    // The office puts yesterday right for him.
    expect(await colly.send('siteTime.set', { offerId: 'sean-crew', day: day(-1), arrived: '08:30', left: '20:00' })).toMatchObject({ status: 'applied' })
    expect(await colly.record('siteTime', `sean-crew.${day(-1)}`)).toMatchObject({ arrived: '08:30', by: 'colly' })
  })

  it("aren't said for a day to come, a day not booked, or someone else", async () => {
    const { sean } = await company()
    expect(await sean.send('siteTime.set', { offerId: 'sean-crew', day: day(1), arrived: '08:00', left: null })).toMatchObject({
      status: 'rejected',
      reason: { message: SITE_TIME_TOO_SOON },
    })
    expect(await sean.send('siteTime.set', { offerId: 'sean-crew', day: day(-5), arrived: '08:00', left: null })).toMatchObject({
      status: 'rejected',
      reason: { message: SITE_TIME_NOT_BOOKED },
    })
    expect(await sean.send('siteTime.set', { offerId: 'nobody', day: today, arrived: '08:00', left: null })).toMatchObject({
      status: 'rejected',
      reason: { message: SITE_TIME_NOT_BOOKED },
    })
    expect(await sean.send('siteTime.set', { offerId: 'aoife-crew', day: today, arrived: '08:00', left: null })).toMatchObject({
      status: 'rejected',
      reason: { message: SITE_TIME_NOT_YOURS },
    })
  })

  it('are told in the history to the person and the office, and to anyone else only that they changed (ADR 0357)', async () => {
    // Proves: the history holds back the same times the feed does, so it can't be read around.
    const { app, colly, sean, aoife } = await company()
    expect(await colly.send('siteTime.set', { offerId: 'sean-crew', day: day(-1), arrived: '07:45', left: '23:55' })).toMatchObject({ status: 'applied' })
    const told = async (cookies: Record<string, string>) => ((await app.inject({ url: '/api/history', cookies })).json().entries as { command: string; what: string }[]).filter((e) => e.command === 'siteTime.set').map((e) => e.what)
    const whole = [expect.stringMatching(/^Said Sean Walsh's hours on site on .+: got there 07:45, left 23:55$/)]
    expect(await told(colly.cookies)).toEqual(whole)
    expect(await told(sean.cookies)).toEqual(whole)
    // Aoife is on the same job and is sent none of Sean's hours; the history says they changed, and no more.
    const hers = await told(aoife.cookies)
    expect(hers).toEqual([expect.stringMatching(/^Changed Sean Walsh's hours on site on \S+ \d+ \S+$/)])
    expect(JSON.stringify((await app.inject({ url: '/api/history', cookies: aoife.cookies })).json())).not.toMatch(/07:45|23:55/)
  })
})
