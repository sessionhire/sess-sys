import { reportShotPath, type AppReports } from '@sh/shared'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dirStore } from '../src/backup/store.ts'
import { flashOf, IPHONE, server, staff, WINDOWS } from './people.ts'

/** Bugs and ideas about the app from a freelancer's own page (ADR 0317), and the office's list of them. */

const PERSON = { phone: null, skills: [], dayRateCents: null, notes: '', email: null, kind: 'freelancer' as const }

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('a screenshot')])
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('another')])
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')

/** The form as a phone's browser posts it with files. */
function withFiles(fields: Record<string, string>, files: Buffer[]) {
  const boundary = '----phone7MA4YWxk'
  const parts = [
    ...Object.entries(fields).map(([k, v]) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)),
    ...(files.length ? files : [Buffer.alloc(0)]).map((f) => Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="IMG_1.png"\r\nContent-Type: image/png\r\n\r\n`), f, Buffer.from('\r\n')])),
    Buffer.from(`--${boundary}--\r\n`),
  ]
  return { headers: { 'content-type': `multipart/form-data; boundary=${boundary}`, 'user-agent': IPHONE }, payload: Buffer.concat(parts) }
}

async function setUp(more: Parameters<typeof server>[0] = {}) {
  const { app, db } = await server(more)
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

  it('tells its sender where it is at, comes off the bell once someone has picked it up, and can go back', async () => {
    const { app, db, colly, dara, post, list, settle } = await setUp()
    await post(dara, { id: 'abcdef1234', kind: 'idea', what: 'Show the weather' })
    await post(dara, { id: 'abcdef5678', kind: 'bug', what: 'Blank page' })
    expect((await settle('abcdef1234', 'no')).statusCode).toBe(200)
    expect((await list()).map((r) => [r.id, r.state])).toEqual([['abcdef5678', 'open'], ['abcdef1234', 'no']])
    expect((await app.inject({ url: `${dara}/app` })).body).toContain('<span class="tag">Not doing</span>')
    const bell = (await app.inject({ url: '/api/notices', cookies: colly.cookies })).body
    expect(bell).toContain('Dara Kelly reported a bug in the app.')
    expect(bell).not.toContain('sent an idea for the app')
    const own = async () => (await app.inject({ url: dara })).body
    expect(await own()).toContain("What you've sent: 1 not doing.")
    await settle('abcdef1234', 'building')
    await settle('abcdef5678', 'looking')
    expect((await list()).map((r) => [r.id, r.state, !!r.movedAt])).toEqual([['abcdef5678', 'looking', true], ['abcdef1234', 'building', true]])
    expect(await own()).toContain("What you've sent: 1 looking into it, 1 being built.")
    expect((await app.inject({ url: `${dara}/app` })).body).toMatch(/<span class="tag">Being built<\/span>[\s\S]*Being built since /)
    expect((await app.inject({ url: '/api/notices', cookies: colly.cookies })).body).not.toContain('reported a bug in the app')
    expect(JSON.stringify(await colly.history())).toContain('Marked a report about the app as being built')
    await settle('abcdef5678', 'done')
    // Live is news on their page for a while, and stays under what they sent.
    await db.query("UPDATE app_reports SET moved_at = now() - interval '20 days' WHERE id = 'abcdef5678'")
    expect(await own()).toContain("What you've sent: 1 being built.")
    expect((await app.inject({ url: `${dara}/app` })).body).toContain('<span class="tag">Live</span>')
    await settle('abcdef1234', 'open')
    expect((await list()).map((r) => r.state)).toEqual(['open', 'done'])
    expect(await own()).not.toContain("What you've sent")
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

  const kept = () => {
    const dir = mkdtempSync(join(tmpdir(), 'sh-report-shots-'))
    dirs.push(dir)
    return { store: { documentStore: dirStore(dir) }, count: () => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length }
  }

  it('takes screenshots with one, as long as it can keep them, and shows them to the office only', async () => {
    const { store, count } = kept()
    const { app, db, colly, dara, list } = await setUp(store)
    expect((await app.inject({ url: `${dara}/app` })).body).toContain('type="file"')
    // Over the 5 MB the rest of the server takes, as an iPhone's screenshot of a photo can be.
    const big = Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024, 1)])
    const send = () => app.inject({ method: 'POST', url: `${dara}/app`, ...withFiles({ id: 'abcdef1234', kind: 'bug', what: 'The map is blank' }, [big, JPEG]) })
    const sent = await send()
    expect(sent.statusCode).toBe(303)
    await send()
    expect(count()).toBe(2)
    const [report] = await list()
    expect(report!.shots).toHaveLength(2)
    expect((await app.inject({ url: sent.headers.location as string })).body).toContain('With 2 screenshots')
    const urls = report!.shots.map((s) => reportShotPath('abcdef1234', s))
    const first = await app.inject({ url: urls[0]!, cookies: colly.cookies })
    expect(first.headers['content-type']).toBe('image/png')
    expect(first.headers['content-security-policy']).toContain('sandbox')
    expect(first.rawPayload.equals(big)).toBe(true)
    expect((await app.inject({ url: urls[1]!, cookies: colly.cookies })).headers['content-type']).toBe('image/jpeg')
    expect((await app.inject({ url: urls[0]! })).statusCode).toBe(401)
    expect((await app.inject({ url: reportShotPath('other', report!.shots[0]!), cookies: colly.cookies })).statusCode).toBe(404)
    await colly.send('person.upsert', { ...PERSON, id: 'sean', name: 'Sean Crew', kind: 'staff', email: 'sean@sessionhire.com' })
    await colly.send('person.role', { id: 'sean', role: 'crew' })
    const sean = await staff(app, db, 'Sean Crew', IPHONE, 'sean-phone')
    expect((await app.inject({ url: urls[0]!, cookies: sean.cookies })).statusCode).toBe(403)
    // One about their own details, as a bug with them is: who they are, and how to reach them.
    await colly.send('person.upsert', { ...PERSON, id: 'dara', name: 'Dara Kelly', email: 'dara@example.com', phone: '+353871234567' })
    await app.inject({ method: 'POST', url: `${dara}/app`, ...withFiles({ id: 'bcdefa2345', kind: 'bug', what: 'Dara Kelly here. My page has 087 123 4567 and Dara@Example.com, both right, but won’t save.' }, []) })
    // Erased: the words stay, less what they say of who wrote them (ADR 0388), and the screenshots go from the storage too.
    await colly.send('person.archive', { id: 'dara', archived: true })
    expect(await colly.send('person.erase', { id: 'dara' })).toMatchObject({ status: 'applied' })
    const after = await list()
    expect(after.map((r) => ({ what: r.what, shots: r.shots })).sort((a, b) => a.what.localeCompare(b.what))).toEqual([
      { what: 'Erased person here. My page has  and , both right, but won’t save.', shots: [] },
      { what: 'The map is blank', shots: [] },
    ])
    expect(JSON.stringify(after)).not.toMatch(/Dara|dara@|4567/)
    await vi.waitFor(() => expect(count()).toBe(0))
  })

  it('sends nothing when a picture is refused, says why under the field, and keeps what was typed', async () => {
    const { store, count } = kept()
    const { app, dara, list } = await setUp(store)
    const send = (files: Buffer[], what = 'The map\r\nis blank') => app.inject({ method: 'POST', url: `${dara}/app`, ...withFiles({ kind: 'bug', what }, files) })
    const svg = await send([PNG, SVG])
    expect(svg.statusCode).toBe(422)
    expect(flashOf(svg.body).message).toContain("isn't a picture the office can open")
    expect(svg.body).toContain('id="shots-error"')
    expect(svg.body).toContain('Choose your screenshots again')
    expect(svg.body).toMatch(/>The map\r?\nis blank<\/textarea>/)
    expect(flashOf((await send([PNG, PNG, PNG, PNG])).body).message).toContain("That's 4 screenshots, and 3 is the most.")
    expect((await send([], 'x'.repeat(2100))).statusCode).toBe(422)
    expect(await list()).toEqual([])
    expect(count()).toBe(0)
    // With none chosen the browser sends an empty file, which is no screenshot.
    expect((await send([])).statusCode).toBe(303)
    expect((await list())[0]!.shots).toEqual([])
  })

  it('has no place for screenshots on a server with nowhere to keep them', async () => {
    const { app, dara, post, list } = await setUp()
    expect((await app.inject({ url: `${dara}/app` })).body).not.toContain('type="file"')
    const tried = await app.inject({ method: 'POST', url: `${dara}/app`, ...withFiles({ kind: 'bug', what: 'Blank' }, [PNG]) })
    expect(tried.statusCode).toBe(422)
    expect(tried.body).toContain('Send it without them')
    expect((await post(dara, { kind: 'bug', what: 'Blank' })).statusCode).toBe(303)
    expect(await list()).toHaveLength(1)
  })
})
