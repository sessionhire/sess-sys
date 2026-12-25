import { newId, USE_KEPT_DAYS } from '@sh/shared'
import { describe, expect, it, vi } from 'vitest'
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

  it('puts a freelancer’s page down to them once their phone has opened it before, by the route and never the link (ADR 0324)', async () => {
    // Proves: a first look, which could be a message app's preview, is nobody's; the same phone back again is theirs; the
    // office looking, signed in to the app in that browser, is nobody's; and directors read it by name.
    const { app, db, colly, rows } = await setUp()
    await colly.send('person.upsert', { id: 'dara', name: 'Dara Kelly', kind: 'freelancer', email: 'dara@example.com', ...PERSON })
    const token = (await db.query<{ link_token: string }>('SELECT link_token FROM people WHERE id = $1', ['dara'])).rows[0]!.link_token
    const first = await app.inject({ url: `/f/${token}` })
    expect(first.statusCode).toBe(200)
    expect((await app.inject({ url: '/f/not-a-link' })).statusCode).toBeGreaterThanOrEqual(400)
    // The count is written as the answer goes out.
    await new Promise((r) => setTimeout(r, 50))
    const kept = await rows()
    expect(kept).toHaveLength(1)
    expect(kept[0]).toMatchObject({ who: 'link', user_id: null, visit: null, client_id: null, screen: '/f/:token' })
    expect(JSON.stringify(kept)).not.toContain(token)

    const again = async (cookies: Record<string, string>) => {
      expect((await app.inject({ url: `/f/${token}`, cookies })).statusCode).toBe(200)
      await new Promise((r) => setTimeout(r, 50))
      return (await db.query<{ person_id: string | null }>(`SELECT person_id FROM use_screens ORDER BY id DESC LIMIT 1`)).rows[0]!.person_id
    }
    const phone = Object.fromEntries(first.cookies.map((c) => [c.name, c.value]))
    expect(await again(phone)).toBe('dara')
    expect(await again({ ...phone, ...colly.cookies })).toBeNull()
    expect(await again({})).toBeNull()

    const summary = (await app.inject({ url: '/api/use/summary?days=7', cookies: colly.cookies })).json()
    expect(summary.freelancers).toEqual([{ personId: 'dara', name: 'Dara Kelly', opens: 1, days: 1, lastAt: expect.any(String) }])
    expect(summary.pages).toEqual([{ screen: '/f/:token', who: 'link', opens: 4, people: 1 }])
    const now = (await app.inject({ url: '/api/use/now', cookies: colly.cookies })).json()
    expect(now.lately).toEqual([{ key: 'person-dara', name: 'Dara Kelly', you: false, screen: '/f/:token', minutes: 0 }])
    expect(now.pages).toEqual([{ screen: '/f/:token', opens: 3 }])
    // In the file of everything held on them.
    expect((await app.inject({ url: `/f/${token}/data.json`, cookies: phone })).json().pagesYouOpened).toEqual([expect.objectContaining({ page: '/f/:token', times: 1 })])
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

describe('Admin › Use (ADR 0216)', () => {
  it('says who used the app, which screens, and where they went next, for directors', async () => {
    const { app, db, colly, report } = await setUp()
    const maeve = await staff(app, db, 'Maeve Daly', WINDOWS, 'office-maeve')
    const v1 = newId()
    await report(colly, [{ screen: '#home', ago: 50_000 }, { screen: '#jobs', ago: 40_000 }, { screen: '#jobs/:id', ago: 30_000 }, { screen: '#jobs', ago: 20_000 }, { screen: '#jobs/:id/crew', ago: 10_000 }], v1)
    await report(maeve, [{ screen: '#jobs', ago: 9_000 }, { screen: '#jobs/:id', ago: 8_000 }], newId())
    await db.query(`INSERT INTO use_screens (at, who, screen) VALUES (now(), 'link', '/f/:token')`)
    const summary = (await app.inject({ url: '/api/use/summary?days=7', cookies: colly.cookies })).json()
    expect(summary.days).toBe(7)
    expect(summary.byDay).toHaveLength(7)
    expect(summary.byDay[6]).toMatchObject({ people: 2, opens: 7 })
    expect(summary.people).toEqual([expect.objectContaining({ name: 'Colly Hewson', opens: 5, visits: 1, days: 1 }), expect.objectContaining({ name: 'Maeve Daly', opens: 2, visits: 1 })])
    expect(summary.screens[0]).toEqual({ screen: '#jobs', opens: 3, people: 2 })
    expect(summary.pages).toEqual([{ screen: '/f/:token', who: 'link', opens: 1, people: 0 }])
    expect(summary.freelancers).toEqual([])

    const around = (await app.inject({ url: `/api/use/around?days=7&screen=${encodeURIComponent('#jobs')}`, cookies: colly.cookies })).json()
    expect(around.opens).toBe(3)
    expect(around.after).toEqual([{ screen: '#jobs/:id', count: 2 }, { screen: '#jobs/:id/crew', count: 1 }])
    expect(around.before).toEqual(expect.arrayContaining([{ screen: '#home', count: 1 }, { screen: '#jobs/:id', count: 1 }, { screen: null, count: 1 }]))
    const end = (await app.inject({ url: `/api/use/around?days=7&screen=${encodeURIComponent('#jobs/:id/crew')}`, cookies: colly.cookies })).json()
    expect(end.after).toEqual([{ screen: null, count: 1 }])
  })

  it('sets the journeys the app expects beside what visits did, and gives the paths to download (ADR 0218)', async () => {
    const { app, db, colly, report } = await setUp()
    const done = (name: string, secondsAgo: number, args: object = {}, client = 'office-c0ffee') =>
      db.query(`INSERT INTO mutations (id, client_id, name, args, created_at, received_at, status, result, user_id) VALUES ($1, $2, $3, $4, now() - make_interval(secs => $5), now() - make_interval(secs => $5), 'applied', '{}', $6)`, [newId(), client, name, JSON.stringify(args), secondsAgo, colly.id])
    // One visit asked crew as drawn; one added a role, looked at a person and stopped; one picked a job out.
    const [asked, stopped, picked] = [newId(), newId(), newId()]
    await report(colly, [{ screen: '#jobs', ago: 600_000 }, { screen: '#jobs/:id/crew', ago: 540_000 }], asked)
    await done('call.create', 500)
    await done('offer.send', 480)
    await report(colly, [{ screen: '#jobs/:id/crew', ago: 300_000 }, { screen: '#crew/person/:id', ago: 200_000 }], stopped)
    await done('call.create', 250)
    await report(colly, [{ screen: '#jobs/:id/pick', ago: 100_000 }], picked)
    await done('move.record', 90, { direction: 'out' })
    // Someone else's device, and a thing that was turned away: neither is part of these visits.
    await done('offer.send', 240, {}, 'another-device')
    await db.query(`UPDATE mutations SET status = 'rejected' WHERE client_id = 'another-device'`)

    const seen = (await app.inject({ url: '/api/use/journeys?days=7', cookies: colly.cookies })).json()
    expect(seen).toMatchObject({ days: 7, visits: 3 })
    const journey = (key: string) => seen.journeys.find((j: { key: string }) => j.key === key)
    expect(journey('crew').steps.map((s: { reached: number }) => s.reached)).toEqual([2, 2, 1])
    expect(journey('crew').minutes).toBe(1)
    expect(journey('crew').stops).toEqual([{ step: 1, count: 1, next: [{ screen: '#crew/person/:id', count: 1 }] }])
    expect(journey('pick').steps.map((s: { reached: number }) => s.reached)).toEqual([1, 1])
    expect(journey('leave').steps.map((s: { reached: number }) => s.reached)).toEqual([0, 0])
    expect(JSON.stringify(seen)).not.toContain('Colly')

    const csv = await app.inject({ url: '/api/use/paths.csv?days=7', cookies: colly.cookies })
    expect(csv.headers['content-type']).toContain('text/csv')
    expect(csv.headers['content-disposition']).toMatch(/attachment; filename="paths-last-7-days-\d{4}-\d{2}-\d{2}\.csv"/)
    const lines = csv.body.trim().split('\r\n')
    expect(lines[0]).toBe('Visit,Visit id,Step,When (UTC),Kind,What,In words,Who,Role,On,Version')
    expect(lines).toHaveLength(1 + 9)
    expect(lines.slice(1, 5).map((l) => l.split(',').slice(4, 8).join(','))).toEqual(['Screen,#jobs,Jobs,Colly Hewson', 'Screen,#jobs/:id/crew,Jobs › a job › Crew,Colly Hewson', 'Done,call.create,Call: create,Colly Hewson', 'Done,offer.send,Offer: send,Colly Hewson'])
    expect(lines.at(-1)).toContain('Done,move.record:out,Move: record out,Colly Hewson')
  })

  it('is the directors’ alone once roles are on', async () => {
    const { app, db, colly } = await setUp()
    const maeve = await staff(app, db, 'Maeve Daly', WINDOWS, 'office-maeve')
    await colly.send('person.upsert', { id: 'colly', name: 'Colly Hewson', kind: 'staff', email: colly.email, ...PERSON })
    await colly.send('person.upsert', { id: 'maeve', name: 'Maeve Daly', kind: 'staff', email: maeve.email, ...PERSON })
    await colly.send('person.role', { id: 'colly', role: 'director' })
    await colly.send('person.role', { id: 'maeve', role: 'office' })
    for (const url of ['/api/use', '/api/use/summary', '/api/use/around?screen=%23jobs', '/api/use/journeys', '/api/use/paths.csv']) {
      expect((await app.inject({ url, cookies: maeve.cookies })).statusCode, url).toBe(403)
      expect((await app.inject({ url, cookies: colly.cookies })).statusCode, url).toBe(200)
    }
    expect((await maeve.send('use.record', { on: false })).status).toBe('rejected')
  })
})

describe('who is in the app now (ADR 0318)', () => {
  type Socket = Awaited<ReturnType<Awaited<ReturnType<typeof setUp>>['app']['injectWS']>>
  async function live() {
    const made = await setUp()
    const maeve = await staff(made.app, made.db, 'Maeve Daly', WINDOWS, 'office-maeve')
    await made.app.ready()
    const open = (who: { session: string }) => made.app.injectWS('/api/sync/live', { headers: { cookie: `sh_session=${who.session}` } })
    const say = (ws: Socket, screen: string | null, more: object = {}) => ws.send(JSON.stringify({ type: 'here', screen, desk: true, looking: true, ago: 0, ...more }))
    const now = async () => (await made.app.inject({ url: '/api/use/now', cookies: made.colly.cookies })).json()
    return { ...made, maeve, open, say, now }
  }

  it('shows each person’s screen while they have the app open, moves with them, and lets go as they leave', async () => {
    const { db, colly, maeve, open, say, now } = await live()
    const [hers, his] = [await open(maeve), await open(colly)]
    say(hers, '#jobs/:id/crew', { ago: 130_000 })
    say(his, '#admin/use', { desk: false })
    await vi.waitFor(async () => expect((await now()).here).toHaveLength(2))
    expect((await now()).here).toEqual([
      { key: colly.id, name: 'Colly Hewson', you: true, places: [{ screen: '#admin/use', desk: false, looking: true, minutes: 0 }] },
      { key: maeve.id, name: 'Maeve Daly', you: false, places: [{ screen: '#jobs/:id/crew', desk: true, looking: true, minutes: 2 }] },
    ])
    say(hers, '#stock')
    await vi.waitFor(async () => expect((await now()).here[1].places[0].screen).toBe('#stock'))
    // Behind another tab: still open, after whoever is looking.
    say(his, '#admin/use', { looking: false })
    await vi.waitFor(async () => expect((await now()).here.map((p: { name: string }) => p.name)).toEqual(['Maeve Daly', 'Colly Hewson']))
    // Signed out says so; closing says it by itself.
    say(his, null)
    hers.terminate()
    await vi.waitFor(async () => expect((await now()).here).toEqual([]))
    // None of it was written down.
    expect((await db.query('SELECT 1 FROM use_screens')).rows).toEqual([])
    his.terminate()
  })

  it('takes only a screen’s shape, and carries on after anything else', async () => {
    const { maeve, open, say, now } = await live()
    const ws = await open(maeve)
    ws.send('not json')
    say(ws, '#jobs/Dara Kelly')
    say(ws, '#home', { padding: 'x'.repeat(2_000) })
    say(ws, '#quotes')
    await vi.waitFor(async () => expect((await now()).here).toHaveLength(1))
    expect((await now()).here[0].places).toEqual([{ screen: '#quotes', desk: true, looking: true, minutes: 0 }])
    ws.terminate()
  })

  it('says who else used it in the last hour, with links counted and nobody to them', async () => {
    const { db, colly, maeve, report, open, say, now } = await live()
    await report(maeve, [{ screen: '#jobs', ago: 20 * 60_000 }, { screen: '#stock', ago: 10 * 60_000 }])
    await report(colly, [{ screen: '#home', ago: 61 * 60_000 }])
    await db.query(`INSERT INTO use_screens (at, who, screen) VALUES (now(), 'link', '/f/:token'), (now() - interval '2 hours', 'link', '/f/:token')`)
    expect(await now()).toEqual({ on: true, here: [], lately: [{ key: maeve.id, name: 'Maeve Daly', you: false, screen: '#stock', minutes: 10 }], pages: [{ screen: '/f/:token', opens: 1 }] })
    // In the app now, so not among those who were.
    const ws = await open(maeve)
    say(ws, '#stock')
    await vi.waitFor(async () => expect(await now()).toMatchObject({ here: [{ name: 'Maeve Daly' }], lately: [] }))
    ws.terminate()
  })

  it('is the directors’ alone, and shows nobody while the record is off', async () => {
    const { app, colly, maeve, open, say, now } = await live()
    const ws = await open(maeve)
    say(ws, '#stock')
    await vi.waitFor(async () => expect((await now()).here).toHaveLength(1))
    await colly.send('use.record', { on: false })
    expect(await now()).toEqual({ on: false, here: [], lately: [], pages: [] })
    expect((await app.inject({ url: '/api/use/now' })).statusCode).toBe(401)
    ws.terminate()
  })
})
