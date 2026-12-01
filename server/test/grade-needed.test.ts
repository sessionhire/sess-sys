import { addDays, irishToday, type CrewCall, type MutationResult } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { IPHONE, server, staff } from './people.ts'

/**
 * The grade a call's role needs (ADR 0234, step 3), on the server: kept with the call, Junior to Lead or none for any;
 * changed and cleared like any other field, with the history saying so; refused outside the grades; and in nobody's way:
 * someone under the grade, or not graded, is offered the call like anyone else.
 */

const said = (r: MutationResult) => (r.status === 'rejected' ? r.reason.message : 'applied')

describe('the grade a call needs', () => {
  it('is kept with the call, changed and cleared, and refuses nobody', async () => {
    const { app, db } = await server()
    const colly = await staff(app, db, 'Colly Hewson', IPHONE, 'phone-c0ffee')
    const today = irishToday()
    const call = { id: 'lx', project: 'Harbour Lights Festival', phase: 'Show', venue: '', role: 'LX op', start: addDays(today, 7), end: addDays(today, 8), callTime: null, needed: 2, dayRateCents: null, details: '', replyBy: null }
    expect(said(await colly.send('call.create', { ...call, gradeNeeded: 4 }))).toBe('applied')
    expect((await colly.record<CrewCall>('crewCall', 'lx')).gradeNeeded).toBe(4)
    // A call that asks for none is sent as it always was.
    expect(said(await colly.send('call.create', { ...call, id: 'any', role: 'Stagehand' }))).toBe('applied')
    expect('gradeNeeded' in (await colly.record<CrewCall>('crewCall', 'any'))).toBe(false)
    // Trainee or above is everyone graded, which Any already says: only Junior to Lead are grades to need.
    expect((await colly.send('call.create', { ...call, id: 'odd', gradeNeeded: 1 })).status).toBe('rejected')
    expect((await colly.send('call.update', { id: 'lx', gradeNeeded: 6 })).status).toBe('rejected')

    // Someone not graded at it is offered it like anyone: the grade only orders who is suggested.
    expect(said(await colly.send('person.upsert', { id: 'niamh', name: 'Niamh Daly', kind: 'freelancer', email: null, phone: null, skills: ['LX op'], dayRateCents: null, notes: '' }))).toBe('applied')
    expect(said(await colly.send('offer.send', { id: 'o-niamh', callId: 'lx', personId: 'niamh', override: false }))).toBe('applied')

    // Another change leaves it; changing it and clearing it are said in the history.
    expect(said(await colly.send('call.update', { id: 'lx', needed: 3 }))).toBe('applied')
    expect((await colly.record<CrewCall>('crewCall', 'lx')).gradeNeeded).toBe(4)
    expect(said(await colly.send('call.update', { id: 'lx', gradeNeeded: 5 }))).toBe('applied')
    expect((await colly.record<CrewCall>('crewCall', 'lx')).gradeNeeded).toBe(5)
    expect(said(await colly.send('call.update', { id: 'lx', gradeNeeded: null }))).toBe('applied')
    expect('gradeNeeded' in (await colly.record<CrewCall>('crewCall', 'lx'))).toBe(false)
    const words = (await colly.history()).entries.map((e) => e.what)
    expect(words.some((w) => w.startsWith('Added 2 × LX op') && w.endsWith(', Senior or above'))).toBe(true)
    expect(words).toContain('Changed the call for LX op on Harbour Lights Festival: grade needed to Lead')
    expect(words).toContain('Changed the call for LX op on Harbour Lights Festival: any grade')
  })
})
