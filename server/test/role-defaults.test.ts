import type { MutationResult, RolePrice } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { IPHONE, server, staff } from './people.ts'

/**
 * What a call for a role starts with (ADR 0235), on the server: kept beside the role's price to the client, each changed
 * or cleared on its own, the record gone once nothing is set, and the history saying what changed.
 */

const said = (r: MutationResult) => (r.status === 'rejected' ? r.reason.message : 'applied')

describe("a role's defaults", () => {
  it('are kept beside its price, changed one at a time, and go when nothing is left', async () => {
    const { app, db } = await server()
    const colly = await staff(app, db, 'Colly Hewson', IPHONE, 'phone-c0ffee')
    // Defaults alone: a role with no price to the client yet.
    expect(said(await colly.send('role.defaults', { role: '  LX   op ', payCents: 25000, gradeNeeded: 4, department: 'lighting', needsCertificates: ['ipaf', 'safe-pass', 'ipaf'] }))).toBe('applied')
    expect(await colly.record<RolePrice>('rolePrice', 'lx op')).toEqual({ id: 'lx op', role: 'LX op', dayCents: null, payCents: 25000, gradeNeeded: 4, department: 'Lighting', needsCertificates: ['safe-pass', 'ipaf'] })
    // The price is set and taken off without touching them, and one default changes without the rest.
    expect(said(await colly.send('price.role', { role: 'LX op', dayCents: 38000 }))).toBe('applied')
    expect(said(await colly.send('role.defaults', { role: 'lx op', gradeNeeded: null }))).toBe('applied')
    expect(await colly.record<RolePrice>('rolePrice', 'lx op')).toEqual({ id: 'lx op', role: 'LX op', dayCents: 38000, payCents: 25000, department: 'Lighting', needsCertificates: ['safe-pass', 'ipaf'] })
    expect(said(await colly.send('price.role', { role: 'LX op', dayCents: null }))).toBe('applied')
    expect((await colly.record<RolePrice>('rolePrice', 'lx op')).payCents).toBe(25000)
    // Outside the grades, or a rate below nothing, is refused.
    expect((await colly.send('role.defaults', { role: 'LX op', gradeNeeded: 1 })).status).toBe('rejected')
    expect((await colly.send('role.defaults', { role: 'LX op', payCents: -1 })).status).toBe('rejected')
    // With everything cleared, the record goes.
    expect(said(await colly.send('role.defaults', { role: 'LX op', payCents: null, department: null, needsCertificates: [] }))).toBe('applied')
    expect(await colly.record<RolePrice>('rolePrice', 'lx op')).toBeFalsy()
    // A role with only a price is sent as it always was, and goes when the price does.
    expect(said(await colly.send('price.role', { role: 'Rigger', dayCents: 30000 }))).toBe('applied')
    expect(await colly.record<RolePrice>('rolePrice', 'rigger')).toEqual({ id: 'rigger', role: 'Rigger', dayCents: 30000 })
    expect(said(await colly.send('price.role', { role: 'Rigger', dayCents: null }))).toBe('applied')
    expect(await colly.record<RolePrice>('rolePrice', 'rigger')).toBeFalsy()
    // Each grade its own price and day rate (ADR 0236): one grade changes without the others or the role's own.
    expect(said(await colly.send('price.role', { role: 'Sound No.1', dayCents: 42000 }))).toBe('applied')
    expect(said(await colly.send('role.defaults', { role: 'Sound No.1', payCents: 28000, grades: [{ grade: 5, dayCents: 52000, payCents: 35000 }, { grade: 2, payCents: 20000 }] }))).toBe('applied')
    expect(await colly.record<RolePrice>('rolePrice', 'sound no.1')).toEqual({ id: 'sound no.1', role: 'Sound No.1', dayCents: 42000, payCents: 28000, byGrade: { 2: { payCents: 20000 }, 5: { dayCents: 52000, payCents: 35000 } } })
    expect(said(await colly.send('role.defaults', { role: 'Sound No.1', grades: [{ grade: 5, payCents: 36000 }] }))).toBe('applied')
    expect((await colly.record<RolePrice>('rolePrice', 'sound no.1')).byGrade).toEqual({ 2: { payCents: 20000 }, 5: { dayCents: 52000, payCents: 36000 } })
    // A grade cleared takes the role's own again; a grade outside the four is refused.
    expect(said(await colly.send('role.defaults', { role: 'Sound No.1', grades: [{ grade: 2, payCents: null }] }))).toBe('applied')
    expect((await colly.record<RolePrice>('rolePrice', 'sound no.1')).byGrade).toEqual({ 5: { dayCents: 52000, payCents: 36000 } })
    expect((await colly.send('role.defaults', { role: 'Sound No.1', grades: [{ grade: 1, payCents: 100 }] })).status).toBe('rejected')
    // The grades alone keep the record.
    expect(said(await colly.send('price.role', { role: 'Sound No.1', dayCents: null }))).toBe('applied')
    expect(said(await colly.send('role.defaults', { role: 'Sound No.1', payCents: null }))).toBe('applied')
    expect(await colly.record<RolePrice>('rolePrice', 'sound no.1')).toEqual({ id: 'sound no.1', role: 'Sound No.1', dayCents: null, byGrade: { 5: { dayCents: 52000, payCents: 36000 } } })
    const words = (await colly.history()).entries.map((e) => e.what)
    expect(words).toContain('Changed what a call for LX op starts with: day rate to €250, grade needed to Senior or above, department to lighting and certificates needed to Safe Pass and IPAF')
    expect(words).toContain('Changed what a call for lx op starts with: any grade')
    expect(words).toContain('Changed what a call for Sound No.1 starts with: day rate for Lead to €360')
  })
})
