import type { AppReports } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { flashOf, IPHONE, server, staff, WINDOWS } from './people.ts'

/** Bugs and ideas about the app from a freelancer's own page (ADR 0317), and the office's list of them. */

const PERSON = { phone: null, skills: [], dayRateCents: null, notes: '', email: null, kind: 'freelancer' as const }

async function setUp() {
  const { app, db } = await server()
  const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
  await colly.send('person.upsert', { ...PERSON, id: 'colly', name: 'Colly Hewson', kind: 'staff', email: 'colly@sessionhire.com' })
  await colly.send('person.role', { id: 'colly', role: 'director' })
  await colly.send('person.upsert', { ...PERSON, id: 'dara', name: 'Dara Kelly' })
  await colly.send('person.upsert', { ...PERSON, id: 'aoife', name: 'Aoife Byrne' })
  const link = async (id: string) => `/f/${(await db.query<{ link_token: string }>('SELECT link_token FROM people WHERE id = $1', [id])).rows[0]!.link_token}`
  const post = (url: string, fields: Record<string, string>) =>
    app.inject({ method: 'POST', url: `${url}/app`, headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': IPHONE }, payload: new URLSearchParams(fields).toString() })
  const list = async () => (await app.inject({ url: '/api/reports', cookies: colly.cookies })).json<AppReports>().reports
  const settle = (id: string, state: string) => app.inject({ method: 'POST', url: `/api/reports/${id}`, cookies: colly.cookies, payload: { state } })
  return { app, db, colly, dara: await link('dara'), aoife: await link('aoife'), post, list, settle }
}

describe("bugs and ideas from a freelancer's page", () => {
  it('goes to the office once however often it is sent, on their bell and in the history, and back to its sender only', async () => {
    const { app, colly, dara, aoife, post, list } = await setUp()
    expect((await app.inject({ url: dara })).body).toMatch(/href="[^"]*\/app">Report a bug or send an idea ›/)
    const bug = { id: 'abcdef1234', kind: 'bug', what: ' The map is blank.\r\nI pressed <b>Venue</b>. ' }
    const sent = await post(dara, bug)
    expect(sent.statusCode).toBe(303)
    await post(dara, bug)
    expect(await list()).toMatchObject([{ id: 'abcdef1234', kind: 'bug', state: 'open', device: 'Safari on iPhone', from: { id: 'dara', name: 'Dara Kelly' } }])

    const page = (await app.inject({ url: sent.headers.location as string })).body
    expect(flashOf(page).ok).toBe(true)
    expect(page).toContain("What you've sent (1)")
    expect(page).toContain('I pressed &lt;b&gt;Venue&lt;/b&gt;.')
    expect((await app.inject({ url: `${aoife}/app` })).body).not.toContain('The map is blank')

    const bell = (await app.inject({ url: '/api/notices', cookies: colly.cookies })).json() as { notices: { forYou?: string; about: unknown }[] }
    expect(bell.notices.filter((n) => n.forYou).map((n) => [n.forYou, n.about])).toEqual([['Dara Kelly reported a bug in the app.', { entity: 'appReport', id: 'abcdef1234' }]])
    const history = JSON.stringify(await colly.history())
    expect(history).toContain('Reported a bug in the app')
    expect(history).not.toContain('The map is blank')
  })

  it('says what is missing where it is missing, with what was typed kept', async () => {
    const { dara, post, list } = await setUp()
    const none = await post(dara, { kind: '', what: 'A dark mode for the call sheet' })
    expect(none.statusCode).toBe(422)
    expect(flashOf(none.body)).toEqual({ ok: false, message: "Say whether something isn't working or you have an idea." })
    expect(none.body).toContain('>A dark mode for the call sheet</textarea>')
    const empty = await post(dara, { kind: 'idea', what: '   ' })
    expect(flashOf(empty.body)).toEqual({ ok: false, message: 'Say what it is first.' })
    expect(empty.body).toMatch(/value="idea" required checked/)
    expect(await list()).toEqual([])
  })

  it('takes twenty a day from one person, and still takes someone else’s', async () => {
    const { dara, aoife, post, list } = await setUp()
    for (let i = 0; i < 20; i++) expect((await post(dara, { kind: 'idea', what: `Idea ${i}` })).statusCode).toBe(303)
    const over = await post(dara, { kind: 'idea', what: 'One more' })
    expect(over.statusCode).toBe(422)
    expect(over.body).toContain('>One more</textarea>')
    expect((await post(aoife, { kind: 'idea', what: 'Mine' })).statusCode).toBe(303)
    expect(await list()).toHaveLength(21)
  })

  it('tells its sender where it is at, comes off the bell once settled, and can be opened again', async () => {
    const { app, colly, dara, post, list, settle } = await setUp()
    await post(dara, { id: 'abcdef1234', kind: 'idea', what: 'Show the weather' })
    await post(dara, { id: 'abcdef5678', kind: 'bug', what: 'Blank page' })
    expect((await settle('abcdef1234', 'no')).statusCode).toBe(200)
    expect((await list()).map((r) => [r.id, r.state])).toEqual([['abcdef5678', 'open'], ['abcdef1234', 'no']])
    expect((await app.inject({ url: `${dara}/app` })).body).toContain('<span class="tag">Not doing</span>')
    const bell = (await app.inject({ url: '/api/notices', cookies: colly.cookies })).body
    expect(bell).toContain('Dara Kelly reported a bug in the app.')
    expect(bell).not.toContain('sent an idea for the app')
    await settle('abcdef1234', 'open')
    expect((await list()).every((r) => r.state === 'open')).toBe(true)
    expect((await settle('abcdef1234', 'lost')).statusCode).toBe(400)
    expect((await settle('nothere', 'done')).statusCode).toBe(404)
  })

  it('is read and settled by the office and directors only', async () => {
    const { app, db, colly, dara, post } = await setUp()
    await post(dara, { id: 'abcdef1234', kind: 'bug', what: 'Blank page' })
    await colly.send('person.upsert', { ...PERSON, id: 'sean', name: 'Sean Crew', kind: 'staff', email: 'sean@sessionhire.com' })
    await colly.send('person.role', { id: 'sean', role: 'crew' })
    const sean = await staff(app, db, 'Sean Crew', IPHONE, 'sean-phone')
    expect((await app.inject({ url: '/api/reports', cookies: sean.cookies })).statusCode).toBe(403)
    expect((await app.inject({ method: 'POST', url: '/api/reports/abcdef1234', cookies: sean.cookies, payload: { state: 'done' } })).statusCode).toBe(403)
    expect((await app.inject({ url: '/api/reports' })).statusCode).toBe(401)
  })
})
