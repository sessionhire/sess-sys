import { newId, USE_KEPT_DAYS } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { tidyUse } from '../src/use/routes.ts'
import { server, staff, WINDOWS } from './people.ts'

/**
 * How the app is used (ADR 0215): the screens people open, kept in the
 * app's own database for the directors. Staff by their account; the
 * server's own pages with nobody to them; 90 days, then counts.
 */

const PERSON = { phone: null, skills: [], dayRateCents: null, notes: '' }

async function setUp() {
  const { app, db } = await server()
  const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
  const report = (who: { cookies: Record<string, string> }, screens: { screen: string; ago: number; visit?: string }[], visit = newId()) =>
    app.inject({ method: 'POST', url: '/api/use?client=office-c0ffee', cookies: who.cookies, payload: { visit, desk: true, version: '1.253.0', screens } })
  const rows = async () => (await db.query<{ who: string; user_id: string | null; visit: string | null; client_id: string | null; screen: string; ago: number }>(`SELECT who, user_id, visit, client_id, screen, extract(epoch FROM now() - at)::float8 AS ago FROM use_screens ORDER BY at, id`)).rows
  return { app, db, colly, report, rows }
}

describe('the screens people open', () => {
  it('keeps each screen a member of staff opened, in order, under their account and visit', async () => {
    const { colly, report, rows } = await setUp()
    const visit = newId()
    const res = await report(colly, [{ screen: '#jobs', ago: 60_000 }, { screen: '#jobs/:id/crew', ago: 20_000 }], visit)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ kept: 2 })
    const kept = await rows()
    expect(kept.map((r) => r.screen)).toEqual(['#jobs', '#jobs/:id/crew'])
    expect(kept.every((r) => r.who === 'staff' && r.user_id === colly.id && r.visit === visit && r.client_id === 'office-c0ffee')).toBe(true)
    expect(kept[0]!.ago).toBeGreaterThan(55)
    expect(kept[0]!.ago).toBeLessThan(120)
  })

  it('turns away anything that is not a screen’s shape, and anyone not signed in', async () => {
    const { app, colly, report, rows } = await setUp()
    expect((await report(colly, [{ screen: '#jobs/Dara Kelly', ago: 0 }])).statusCode).toBe(400)
    expect((await report(colly, [])).statusCode).toBe(400)
    expect((await app.inject({ method: 'POST', url: '/api/use', payload: { visit: newId(), desk: true, version: '1', screens: [{ screen: '#jobs', ago: 0 }] } })).statusCode).toBe(401)
    expect(await rows()).toEqual([])
  })

  it('keeps nothing once a director turns it off, and says so on the card', async () => {
    const { app, colly, report, rows } = await setUp()
    expect((await colly.send('use.record', { on: false })).status).toBe('applied')
    expect((await report(colly, [{ screen: '#jobs', ago: 0 }])).json()).toEqual({ kept: 0 })
    expect(await rows()).toEqual([])
    expect((await app.inject({ url: '/api/use', cookies: colly.cookies })).json()).toMatchObject({ on: false, screens: 0 })
    await colly.send('use.record', { on: true })
    await report(colly, [{ screen: '#jobs', ago: 0 }])
    expect((await app.inject({ url: '/api/use', cookies: colly.cookies })).json()).toMatchObject({ on: true, screens: 1, people: 1, keptDays: USE_KEPT_DAYS })
  })

  it('counts a freelancer’s link page with nobody to it, by the route and never the link', async () => {
    const { app, db, colly, rows } = await setUp()
    await colly.send('person.upsert', { id: 'dara', name: 'Dara Kelly', kind: 'freelancer', email: 'dara@example.com', ...PERSON })
    const token = (await db.query<{ link_token: string }>('SELECT link_token FROM people WHERE id = $1', ['dara'])).rows[0]!.link_token
    expect((await app.inject({ url: `/f/${token}` })).statusCode).toBe(200)
    expect((await app.inject({ url: '/f/not-a-link' })).statusCode).toBeGreaterThanOrEqual(400)
    // The count is written as the answer goes out.
    await new Promise((r) => setTimeout(r, 50))
    const kept = await rows()
    expect(kept).toHaveLength(1)
    expect(kept[0]).toMatchObject({ who: 'link', user_id: null, visit: null, client_id: null, screen: '/f/:token' })
    expect(JSON.stringify(kept)).not.toContain(token)
  })

  it('turns screens past their 90 days into counts for the day, with nobody named', async () => {
    const { db, colly, report } = await setUp()
    await report(colly, [{ screen: '#jobs', ago: 0 }, { screen: '#stock', ago: 0 }])
    await db.query(`UPDATE use_screens SET at = '2026-08-01T10:00:00Z' WHERE screen = '#jobs'`)
    await db.query(`INSERT INTO use_screens (at, who, user_id, screen) VALUES ('2026-08-01T11:00:00Z', 'staff', $1, '#jobs')`, [colly.id])
    await tidyUse(db, new Date('2026-11-29T12:00:00Z'))
    await tidyUse(db, new Date('2026-11-29T12:00:00Z'))
    expect((await db.query(`SELECT screen FROM use_screens`)).rows).toEqual([{ screen: '#stock' }])
    expect((await db.query(`SELECT day::text, who, screen, opens FROM use_days`)).rows).toEqual([{ day: '2026-08-01', who: 'staff', screen: '#jobs', opens: 2 }])
  })
})
