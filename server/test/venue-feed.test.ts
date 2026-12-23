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
  const make = async (name: string) => {
    const res = await post('/api/venue-feed-links', { name })
    expect(res.statusCode).toBe(200)
    const made = res.json<VenueFeedMade>()
    return { ...made, path: new URL(made.address).pathname, code: made.address.split('/').at(-1)! }
  }
  const links = async () => (await app.inject({ url: '/api/venue-feed-links', cookies: colly.cookies })).json<VenueFeedLinks>().links
  // As another site's page asks: no cookies, and an origin of its own.
  const ask = (url: string) => app.inject({ url, headers: { origin: 'https://pixelmap.example' } })
  return { app, db, post, make, links, ask }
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
})
