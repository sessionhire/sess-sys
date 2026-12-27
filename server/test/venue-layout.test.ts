import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { READS_EVERYTHING, type LayoutItem, type VenueFeed, type VenueFeedMade, type VenueLayoutFeed } from '@sh/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { dirStore } from '../src/backup/store.ts'
import { asRead } from '../src/reading.ts'
import { IPHONE, server, staff } from './people.ts'

/** A job laid out in its venue (ADR 0335): one job's own, gone with its room, and read by another app only through a link made for it. */

const folders: string[] = []
afterEach(() => {
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true })
})

const PLAN = Buffer.from(JSON.stringify({ format: 'letissier/venue', version: 1, venue: { id: 'a', name: 'The Heritage', kind: 'plan', metresPerUnit: 0.001, origin: [20_000, 12_000], zUp: false, layers: [] }, plan: [] }))
const SCREEN: LayoutItem = {
  id: 'i1', projectId: 'gala', planId: 'p1', kind: 'screen', name: 'Main screen', at: [22_000, 17_000], up: 1.2, turn: 10, width: 6, height: 3.5, depth: 0.1,
  hung: false, weightKg: 610, hangsFrom: [], cols: 12, rows: 7, lineId: null, note: 'Centre on the stage', drawing: 'a',
}

async function setUp() {
  const dir = mkdtempSync(join(tmpdir(), 'sh-venue-layout-'))
  folders.push(dir)
  const { app, db } = await server({ documentStore: dirStore(dir) })
  const colly = await staff(app, db, 'Colly Hewson', IPHONE, 'phone-c0ffee')
  await colly.send('venue.upsert', { id: 'heritage', name: 'The Heritage', address: '', notes: '' })
  for (const [id, name] of [['gala', 'Winter gala'], ['launch', 'Launch night']] as const) expect(await colly.send('project.create', { id, name, clientId: null, venueId: 'heritage', status: 'confirmed', notes: '' })).toMatchObject({ status: 'applied' })
  for (const [id, title] of [['p1', 'Main hall'], ['p2', 'Balcony']] as const) {
    const q = new URLSearchParams({ client: 'phonec0ffee', owner: 'venue', ownerId: 'heritage', kind: 'plan-3d', title, link: '', crew: '0' })
    expect((await app.inject({ method: 'POST', url: `/api/attachments/${id}/file?${q}`, headers: { 'content-type': 'application/octet-stream' }, cookies: colly.cookies, payload: PLAN })).statusCode).toBe(200)
  }
  const link = async (mayReadJobs: boolean) => {
    const res = await app.inject({ method: 'POST', url: '/api/venue-feed-links', payload: { name: 'Pixel Map Maker', mayReadJobs }, cookies: colly.cookies })
    return new URL(res.json<VenueFeedMade>().address).pathname
  }
  return { app, db, colly, link }
}

describe('a job laid out in its venue', () => {
  it('is kept as it was put, and said in the history', async () => {
    const { db, colly } = await setUp()
    expect(await colly.send('layoutItem.save', SCREEN)).toMatchObject({ status: 'applied' })
    expect(await colly.record<LayoutItem>('layoutItem', 'i1')).toEqual(SCREEN)
    expect(await colly.send('jobRoom.add', { id: 'r1', projectId: 'gala', planId: 'p1' })).toMatchObject({ status: 'applied' })
    // Said by two people is said once.
    await colly.send('jobRoom.add', { id: 'r2', projectId: 'gala', planId: 'p1' })
    expect((await db.query('SELECT id FROM job_rooms')).rows).toEqual([{ id: 'r1' }])
    expect(await colly.send('layoutItem.remove', { id: 'i1', projectId: 'gala' })).toMatchObject({ status: 'applied' })
    const said = (await colly.history()).entries.map((e) => e.what)
    expect(said.some((s) => /^Put .*Main screen.* in .*Winter gala.*layout at The Heritage/.test(s))).toBe(true)
    expect(said.some((s) => /^Took .*Main screen.* out of .*Winter gala/.test(s))).toBe(true)
    expect(said.some((s) => /Winter gala.* is in Main hall at The Heritage/.test(s))).toBe(true)
  })

  it("goes only on a venue's 3D plan, stays its own job's, and goes with its room", async () => {
    const { colly } = await setUp()
    expect(await colly.send('layoutItem.save', { ...SCREEN, planId: 'nothing' })).toMatchObject({ status: 'rejected', reason: { code: 'not-found' } })
    expect(await colly.send('layoutItem.save', { ...SCREEN, projectId: 'nothing' })).toMatchObject({ status: 'rejected', reason: { code: 'not-found' } })
    await colly.send('layoutItem.save', SCREEN)
    expect(await colly.send('layoutItem.save', { ...SCREEN, projectId: 'launch' })).toMatchObject({ status: 'rejected', reason: { code: 'conflict' } })
    await colly.send('layoutItem.save', { ...SCREEN, id: 'i2', planId: 'p2' })
    await colly.send('jobRoom.add', { id: 'r1', projectId: 'gala', planId: 'p1' })
    expect(await colly.send('attachment.remove', { id: 'p1' })).toMatchObject({ status: 'applied' })
    expect(await colly.record('layoutItem', 'i1')).toBeNull()
    expect(await colly.record('jobRoom', 'r1')).toBeNull()
    expect(await colly.record('layoutItem', 'i2')).toMatchObject({ planId: 'p2' })
  })

  it('is read by another app through a link made for it, and by no other', async () => {
    const { app, db, colly, link } = await setUp()
    await colly.send('layoutItem.save', SCREEN)
    const plain = await link(false)
    const list = await app.inject({ url: plain })
    expect(list.body).not.toMatch(/gala|Main screen/i)
    expect((await app.inject({ url: `${plain}/p1/layout?job=gala` })).statusCode).toBe(403)
    const path = await link(true)
    expect((await app.inject({ url: path })).json<VenueFeed>().venues.find((v) => v.id === 'p1')).toMatchObject({ jobs: [{ id: 'gala', name: 'Winter gala' }] })
    const got = await app.inject({ url: `${path}/p1/layout?job=gala` })
    // In metres from the plan's middle, so an app draws it without knowing the drawing.
    expect(got.json<VenueLayoutFeed>()).toMatchObject({ format: 'letissier/venue-layout', job: { name: 'Winter gala' }, items: [{ kind: 'screen', x: 2, z: -5, up: 1.2, turn: 10, w: 6, h: 3.5 }] })
    expect((await app.inject({ url: `${path}/p1/layout?job=launch` })).statusCode).toBe(404)
    // Nor to a role that isn't sent the plan.
    const change = [{ entity: 'layoutItem', op: 'put' as const, data: SCREEN }]
    expect(await asRead(db, change, { ...READS_EVERYTHING, clientDocuments: false })).toEqual([{ entity: 'layoutItem', op: 'delete', data: null }])
  })
})
