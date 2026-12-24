import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { VenueFeed, VenueFeedLinks, VenueFeedMade } from '@sh/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { dirStore } from '../src/backup/store.ts'
import { pathForLog } from '../src/http.ts'
import { IPHONE, server, staff } from './people.ts'

/**
 * The venue feed (ADR 0314): a private link reads venues' 3D plans, and
 * nothing else, from any site and with no sign-in, until it's turned off.
 */

const folders: string[] = []
afterEach(() => {
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true })
})

const PLAN = Buffer.from(JSON.stringify({ format: 'letissier/venue', version: 1, venue: { id: 'a', name: 'The Heritage', kind: 'plan' }, plan: [] }))
/** A plan with something in it to put right, and something this server doesn't know of. */
const HALL = {
  format: 'letissier/venue',
  version: 1,
  venue: { id: 'a', name: 'The Heritage', kind: 'plan', fileName: 'hall.dxf', metresPerUnit: 1, origin: [0, 0], zUp: false, layers: [{ name: 'WALLS', use: 'lines', height: 4 }, { name: 'SEATS', use: 'lines', height: 4 }] },
  plan: [{ name: 'WALLS', lines: [{ points: [0, 0, 1000, 0], closed: false }] }],
  later: 'kept',
}
const SETTINGS = { id: 'a', metresPerUnit: 0.001, origin: [500, 0], zUp: false, layers: [{ name: 'WALLS', use: 'walls', height: 6 }] }
const PDF = Buffer.from('%PDF-1.4\n% Made up for a test.\n')

async function setUp() {
  const dir = mkdtempSync(join(tmpdir(), 'sh-venue-feed-'))
  folders.push(dir)
  const { app, db } = await server({ documentStore: dirStore(dir) })
  const colly = await staff(app, db, 'Colly Hewson', IPHONE, 'phone-c0ffee')
  await colly.send('venue.upsert', { id: 'heritage', name: 'The Heritage', address: 'Killenard, gate code 4471', notes: 'Ask for Made Up at the dock' })
  await colly.send('venue.upsert', { id: 'pier', name: 'Pier Hall', address: '', notes: '' })
  const upload = (id: string, details: Record<string, string>, data: Buffer) =>
    app.inject({
      method: 'POST',
      url: `/api/attachments/${id}/file?${new URLSearchParams({ client: 'phonec0ffee', owner: 'venue', ownerId: 'heritage', link: '', crew: '0', ...details })}`,
      headers: { 'content-type': 'application/octet-stream', 'user-agent': IPHONE },
      cookies: colly.cookies,
      payload: data,
    })
  expect((await upload('p1', { kind: 'plan-3d', title: 'Main hall' }, PLAN)).statusCode).toBe(200)
  expect((await upload('f1', { kind: 'floor-plan', title: 'Floor plan' }, PDF)).statusCode).toBe(200)
  const post = (path: string, payload: object = {}, cookies: Record<string, string> | undefined = colly.cookies) => app.inject({ method: 'POST', url: path, payload, cookies })
  const make = async (name: string, maySave?: boolean) => {
    const res = await post('/api/venue-feed-links', { name, maySave })
    expect(res.statusCode).toBe(200)
    const made = res.json<VenueFeedMade>()
    return { ...made, path: new URL(made.address).pathname, code: made.address.split('/').at(-1)! }
  }
  const links = async () => (await app.inject({ url: '/api/venue-feed-links', cookies: colly.cookies })).json<VenueFeedLinks>().links
  // As another site's page asks: no cookies, and an origin of its own.
  const ask = (url: string) => app.inject({ url, headers: { origin: 'https://pixelmap.example' } })
  const save = (url: string, updated: string, venue: object = {}) =>
    app.inject({ method: 'POST', url, headers: { origin: 'https://pixelmap.example' }, payload: { updated, venue: { ...SETTINGS, ...venue } } })
  const when = async (path: string) => (await ask(path)).json<VenueFeed>().venues[0]!.updated
  return { app, db, post, make, links, ask, save, when, upload }
}

describe('the venue feed', () => {
  it('lists the venues with a 3D plan and gives the file, with nothing else about them', async () => {
    // Proves: a link reads the list and the plan with no sign-in, from another site; the address, notes and other documents aren't in it.
    const { make, ask, links } = await setUp()
    const { path } = await make('Pixel Map Maker')
    expect((await links())[0]).toMatchObject({ name: 'Pixel Map Maker', lastUsed: null })
    const list = await ask(path)
    expect(list.statusCode).toBe(200)
    expect(list.headers['access-control-allow-origin']).toBe('*')
    expect(list.headers['access-control-allow-credentials']).toBeUndefined()
    expect(list.headers['cache-control']).toBe('no-store')
    const feed = list.json<VenueFeed>()
    expect(feed).toEqual({
      format: 'letissier/venue-feed',
      version: 1,
      from: 'Session Hire',
      canSave: false,
      venues: [{ id: 'p1', venue: 'The Heritage', title: 'Main hall', bytes: PLAN.length, updated: expect.any(String) }],
    })
    expect(list.body).not.toMatch(/4471|Killenard|Made Up/)
    const file = await ask(`${path}/p1`)
    expect(file.headers['content-type']).toContain('application/json')
    expect(file.headers['access-control-allow-origin']).toBe('*')
    expect(file.rawPayload.equals(PLAN)).toBe(true)
    expect((await links())[0]!.lastUsed).toEqual(expect.any(String))

    // The floor plan is a document of that venue too, but not one the link opens.
    for (const id of ['f1', 'nothing', '..%2Fp1']) expect((await ask(`${path}/${id}`)).statusCode).toBe(404)
  })

  it('opens nothing without a link, or with one turned off, and says so to the app that asked', async () => {
    // Proves: a made-up code and a link turned off both get a 404 the other site can read; the other links go on working.
    const { post, make, ask, links } = await setUp()
    const one = await make('Pixel Map Maker')
    const two = await make('Throw Calc')
    expect((await post(`/api/venue-feed-links/${one.links[0]!.id}/stop`)).statusCode).toBe(200)
    expect((await links()).map((l) => l.name)).toEqual(['Throw Calc'])
    for (const path of [one.path, `${one.path}/p1`, `/venue-feed/${'x'.repeat(32)}`, '/venue-feed/short', `/venue-feed/${'x'.repeat(32)}/p1`]) {
      const res = await ask(path)
      expect([path, res.statusCode, res.headers['access-control-allow-origin']]).toEqual([path, 404, '*'])
      expect(res.json().error).toContain('turned off')
    }
    expect((await ask(two.path)).statusCode).toBe(200)
  })

  it('is made and turned off only by someone signed in, and a link opens nothing else here', async () => {
    // Proves: the links need a sign-in to list, make or stop; a name is needed; the API's own answers still can't be read by another site.
    const { app, post, make, ask } = await setUp()
    const { code } = await make('Pixel Map Maker')
    expect((await ask('/api/venue-feed-links')).statusCode).toBe(401)
    expect((await app.inject({ method: 'POST', url: '/api/venue-feed-links', payload: { name: 'Mine' } })).statusCode).toBe(401)
    expect((await post('/api/venue-feed-links', { name: '  ' })).statusCode).toBe(400)
    expect((await post('/api/venue-feed-links', { name: 'x'.repeat(61) })).statusCode).toBe(400)
    const api = await app.inject({ url: '/api/venue-feed-links', headers: { authorization: `Bearer ${code}`, origin: 'https://pixelmap.example' } })
    expect([api.statusCode, api.headers['access-control-allow-origin']]).toEqual([401, undefined])
  })

  it("never keeps or logs a link's code", async () => {
    // Proves: the table holds a hash alone, the list never gives the address again, and the log's path is masked.
    const { db, make, links } = await setUp()
    const { code, path } = await make('Pixel Map Maker')
    expect(JSON.stringify((await db.query('SELECT * FROM venue_feed_links')).rows)).not.toContain(code)
    expect(JSON.stringify(await links())).not.toContain(code)
    expect(pathForLog(`${path}/p1`)).toBe('/venue-feed/:token/p1')
  })

  it("puts a plan's settings right with a link that may, and nothing else in it", async () => {
    // Proves: size, middle and layers are saved for the next app; the name, drawing, other layers and unknown parts stay; the history says it; the old file goes.
    const { app, db, make, ask, save, when, upload, links } = await setUp()
    expect((await upload('p1', { kind: 'plan-3d', title: 'Main hall' }, Buffer.from(JSON.stringify(HALL)))).statusCode).toBe(200)
    const { path } = await make('Pixel Map Maker', true)
    expect((await links())[0]).toMatchObject({ maySave: true })
    expect((await ask(path)).json<VenueFeed>().canSave).toBe(true)
    const first = await when(path)
    const saved = await save(`${path}/p1`, first, { name: 'Renamed', layers: [...SETTINGS.layers, { name: 'MADE UP', use: 'walls', height: 3 }] })
    expect([saved.statusCode, saved.headers['access-control-allow-origin']]).toEqual([200, '*'])
    const updated = await when(path)
    expect(updated).not.toBe(first)
    expect(saved.json()).toEqual({ updated })
    const file = await ask(`${path}/p1`)
    expect(file.body.startsWith('{"format":"letissier/venue"')).toBe(true)
    expect(file.json()).toEqual({ ...HALL, venue: { ...HALL.venue, metresPerUnit: 0.001, origin: [500, 0], layers: [{ name: 'WALLS', use: 'walls', height: 6 }, HALL.venue.layers[1]] } })
    const { rows } = await db.query<{ file_bytes: number }>("SELECT file_bytes FROM attachments WHERE id = 'p1'")
    expect(rows[0]!.file_bytes).toBe(file.rawPayload.length)
    await app.documents.tidy()
    expect(await app.documents.strays()).toBe(0)
    const { rows: said } = await db.query<{ args: object }>("SELECT args FROM mutations WHERE name = 'venuePlan.corrected'")
    expect(said.map((r) => r.args)).toEqual([{ id: 'p1', owner: 'venue', ownerId: 'heritage', title: 'Main hall', app: 'Pixel Map Maker' }])

    // The same again changes nothing, so it's no newer and the history has no more to say.
    expect((await save(`${path}/p1`, updated)).json()).toEqual({ updated })
    expect((await db.query("SELECT 1 FROM mutations WHERE name = 'venuePlan.corrected'")).rows).toHaveLength(1)
  })

  it('saves nothing with a link that only reads, over a newer plan, or that makes no sense', async () => {
    // Proves: each is refused in words the other site can read, and the plan is as it was.
    const { make, ask, save, when, upload } = await setUp()
    expect((await upload('p1', { kind: 'plan-3d', title: 'Main hall' }, Buffer.from(JSON.stringify(HALL)))).statusCode).toBe(200)
    const reads = await make('Throw Calc')
    const saves = await make('Pixel Map Maker', true)
    const now = await when(saves.path)
    const refused = async (res: ReturnType<typeof save>, status: number, words: RegExp) => {
      const { statusCode, headers, body } = await res
      expect([statusCode, headers['access-control-allow-origin']]).toEqual([status, '*'])
      expect(body).toMatch(words)
    }
    await refused(save(`${reads.path}/p1`, now), 403, /only read/)
    await refused(save(`/venue-feed/${'x'.repeat(32)}/p1`, now), 404, /turned off/)
    await refused(save(`${saves.path}/f1`, now), 404, /no longer there/)
    await refused(save(`${saves.path}/p1`, '2020-01-01T00:00:00.000Z'), 409, /since you opened it/)
    await refused(save(`${saves.path}/p1`, now, { id: 'another-drawing' }), 409, /since you opened it/)
    await refused(save(`${saves.path}/p1`, now, { metresPerUnit: 0 }), 400, /couldn't be read/)
    expect((await ask(`${saves.path}/p1`)).json()).toEqual(HALL)
    // Two at once, from the same opening: one is saved and the other is told, rather than lost.
    const both = await Promise.all([save(`${saves.path}/p1`, now), save(`${saves.path}/p1`, now, { metresPerUnit: 0.0254 })])
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 409])
  })

  it('tells a browser that another site may send corrections, and no cookies', async () => {
    // Proves: the browser's question before a POST of JSON is answered, or no app could save.
    const { app, make } = await setUp()
    const { path } = await make('Pixel Map Maker', true)
    const res = await app.inject({ method: 'OPTIONS', url: `${path}/p1`, headers: { origin: 'https://pixelmap.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } })
    expect(res.statusCode).toBe(204)
    expect(res.headers).toMatchObject({ 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' })
    expect(res.headers['access-control-allow-credentials']).toBeUndefined()
  })
})
