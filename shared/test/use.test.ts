import { describe, expect, it } from 'vitest'
import { screenShape, useReport } from '../src/use.ts'
import { newId } from '../src/ids.ts'

/** How the app is used (ADR 0215): a screen is kept as its shape, never which record it showed. */
describe('the shape of a screen', () => {
  it('keeps places and tabs, and drops which record it was', () => {
    const id = newId()
    expect(screenShape('#jobs')).toBe('#jobs')
    expect(screenShape(`#jobs/${id}`)).toBe('#jobs/:id')
    expect(screenShape(`#jobs/${id}/crew`)).toBe('#jobs/:id/crew')
    expect(screenShape('#jobs/v1-venue-00001')).toBe('#jobs/:id')
    expect(screenShape('#stock/0123-004')).toBe('#stock/:id')
    expect(screenShape('#jobs/money/current-rms/4512')).toBe('#jobs/money/current-rms/:id')
    expect(screenShape('#crew/person/dara-kelly-2')).toBe('#crew/person/:id')
    expect(screenShape('#admin/data')).toBe('#admin/data')
  })

  it('calls a day or a month a day, and an empty address Home', () => {
    expect(screenShape('#jobs/plan/2026-11-29')).toBe('#jobs/plan/:day')
    expect(screenShape('#jobs/month/2026-11')).toBe('#jobs/month/:day')
    expect(screenShape('')).toBe('#home')
    expect(screenShape('#')).toBe('#home')
  })

  it('never lets through words someone typed', () => {
    expect(screenShape('#jobs/Electric%20Picnic')).toBe('#jobs/:id')
    expect(screenShape('#stock/find?q=dara')).toBe('#stock/find')
    expect(screenShape(`#crew/${'a'.repeat(30)}`)).toBe('#crew/:id')
  })

  it('makes only shapes the server takes', () => {
    const visit = newId()
    for (const hash of ['#jobs', `#jobs/${newId()}/crew`, '#jobs/plan/2026-11-29', '', '#stock/%E0%A4%A', '#a/b/c/d/e/f/g/h/i/j'])
      expect(useReport.safeParse({ visit, desk: true, version: '1.0.0', screens: [{ screen: screenShape(hash), ago: 0 }] }).success, hash).toBe(true)
    expect(useReport.safeParse({ visit, desk: true, version: '1.0.0', screens: [{ screen: '#jobs/Dara Kelly', ago: 0 }] }).success).toBe(false)
  })
})

describe('a screen in words', () => {
  it('says the place, the kind of record and the tab', async () => {
    const { screenWords } = await import('../src/use.ts')
    expect(screenWords('#home')).toBe('Home')
    expect(screenWords('/f/:token/sheet/:id', true)).toBe('Their own page › Call sheet')
    expect(screenWords('#jobs/:id/crew')).toBe('Jobs › a job › Crew')
    expect(screenWords('#jobs/plan/:day')).toBe('Jobs › Plan › a day')
    expect(screenWords('#crew/person/:id')).toBe('Crew › Person › a person')
    expect(screenWords('#jobs/money/current-rms/:id')).toBe('Jobs › Money › Current rms › a past quote')
    expect(screenWords('#admin/data')).toBe('Admin › Data')
    expect(screenWords('/f/:token')).toBe('A freelancer’s page')
    expect(screenWords('/f/:token/sheet/:id')).toBe('A freelancer’s page › Call sheet')
    // The pages whose address isn't what the app calls them (audit of 1 January 2027), whatever the route calls the one it is.
    expect(screenWords('/f/:token/sheet/:call/venue/:id')).toBe('A freelancer’s page › Call sheet › The venue in 3D')
    expect(screenWords('/f/:token/sheet/:call/venue/:id/drawing')).toBe('A freelancer’s page › Call sheet › The venue in 3D › its drawing')
    expect(screenWords('/q/:token/3d')).toBe('A client’s quote page › The screen in 3D')
    expect(screenWords('/f/:token/app', true)).toBe('Their own page › Report a bug or idea')
    expect(screenWords('/f/:token/data')).toBe('A freelancer’s page › Everything we hold on them')
    expect(screenWords('sent /f/:token/app')).toBe('A freelancer’s page › Report a bug or idea › sent')
    // One with no name of its own is still its address's words.
    expect(screenWords('/f/:token/payment')).toBe('A freelancer’s page › Payment')
    expect(screenWords('sent /f/:token/offers/:id')).toBe('A freelancer’s page › Offers › sent')
    expect(screenWords('/q/:token')).toBe('A client’s quote page')
    expect(screenWords('/join')).toBe('The Apply page')
  })
})
