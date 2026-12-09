import { addDays, irishToday, type CrewCall, type MutationResult } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { IPHONE, server, staff } from './people.ts'

/**
 * About when a call's day ends (ADR 0250, step 2), on the server: kept with the call, changed and cleared like any other
 * field, with the history saying so; refused when it isn't a time of day; and a call without one is sent as it always was.
 */

const said = (r: MutationResult) => (r.status === 'rejected' ? r.reason.message : 'applied')

describe("a call's finish time", () => {
  it('is kept with the call, changed and cleared', async () => {
    const { app, db } = await server()
    const colly = await staff(app, db, 'Colly Hewson', IPHONE, 'phone-c0ffee')
    const today = irishToday()
    const call = { id: 'lx', project: 'Harbour Lights Festival', phase: 'Show', venue: '', role: 'LX op', start: addDays(today, 7), end: addDays(today, 8), callTime: '08:00', needed: 2, dayRateCents: null, details: '', replyBy: null }
    expect(said(await colly.send('call.create', { ...call, finishTime: '23:00' }))).toBe('applied')
    expect((await colly.record<CrewCall>('crewCall', 'lx')).finishTime).toBe('23:00')
    // A call without one is sent as it always was.
    expect(said(await colly.send('call.create', { ...call, id: 'any', role: 'Stagehand' }))).toBe('applied')
    expect('finishTime' in (await colly.record<CrewCall>('crewCall', 'any'))).toBe(false)
    expect((await colly.send('call.create', { ...call, id: 'odd', finishTime: '25:00' })).status).toBe('rejected')
    expect((await colly.send('call.update', { id: 'lx', finishTime: 'late' })).status).toBe('rejected')

    expect(said(await colly.send('call.update', { id: 'lx', finishTime: '01:30' }))).toBe('applied')
    expect((await colly.record<CrewCall>('crewCall', 'lx')).finishTime).toBe('01:30')
    expect((await colly.record<CrewCall>('crewCall', 'lx')).callTime).toBe('08:00')
    expect(said(await colly.send('call.update', { id: 'lx', finishTime: null }))).toBe('applied')
    expect('finishTime' in (await colly.record<CrewCall>('crewCall', 'lx'))).toBe(false)
    await app.close()
  })
})
