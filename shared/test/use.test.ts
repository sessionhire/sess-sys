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
