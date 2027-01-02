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
  hung: false, weightKg: 610, hangsFrom: [], cols: 12, rows: 7, lineId: null, note: 'Centre on the stage', drawing: 'a', array: null, rise: 0, panelsKg: null,
}
/** Seats that rise towards the back (ADR 0347): the back row 5.4 m over the front one. */
const STALLS: LayoutItem = { ...SCREEN, id: 's1', kind: 'seats', name: 'Stalls', up: 0, turn: 0, width: 20, height: 0.9, depth: 27, weightKg: null, cols: null, rows: null, note: '', rise: 5.4 }
/** A PA hang (ADR 0343): four J from the top down, and the angle at each of the three joints. */
const J = { box: 'J' as const, boxes: ['J8', 'J8', 'J8', 'J12'], splays: [0, 1, 2], tilt: 2 }
const HANG: LayoutItem = { ...SCREEN, id: 'h1', kind: 'speaker', name: 'Left hang', up: 5, width: 1.1, height: 1.44, depth: 0.57, hung: true, weightKg: 305, cols: null, rows: null, note: '', array: J }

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

  it("keeps a line array's boxes and angles, leaves them alone for an app that knows of none, and holds its maker's limits", async () => {
    const { app, colly, link } = await setUp()
    expect(await colly.send('layoutItem.save', HANG)).toMatchObject({ status: 'applied' })
    expect(await colly.record<LayoutItem>('layoutItem', 'h1')).toEqual(HANG)
    // An app from before there were arrays sends none: what's kept stays, with whatever else it changed.
    const { array: _, ...before } = HANG
    expect(await colly.send('layoutItem.save', { ...before, name: 'Stage left' })).toMatchObject({ status: 'applied' })
    expect(await colly.record<LayoutItem>('layoutItem', 'h1')).toEqual({ ...HANG, name: 'Stage left' })
    // Another app draws it a cabinet at a time: the frame it hangs from, then each box.
    const got = (await app.inject({ url: `${await link(true)}/p1/layout?job=gala` })).json<VenueLayoutFeed>()
    expect(got.items.map((i) => [i.name, i.w, i.parts?.length])).toEqual([['Stage left', 1.1, 5]])
    // Only what the boxes and their maker allow is kept: an angle the joint has, and no more in a stack than may stand.
    const refused = (message: RegExp) => ({ status: 'rejected', reason: { code: 'invalid', message: expect.stringMatching(message) } })
    expect(await colly.send('layoutItem.save', { ...HANG, array: { ...J, splays: [0, 9, 2] } })).toMatchObject(refused(/doesn't set to 9°/))
    const seven = { ...J, boxes: Array<string>(7).fill('J8'), splays: Array<number>(6).fill(0), tilt: 0 }
    expect(await colly.send('layoutItem.save', { ...HANG, hung: false, array: seven })).toMatchObject(refused(/^Up to 6 J8 or J12 stand in a stack/))
    expect(await colly.send('layoutItem.save', { ...HANG, array: seven })).toMatchObject({ status: 'applied' })
    // Nor by standing one that was kept: the older app is told why, in the same words.
    expect(await colly.send('layoutItem.save', { ...before, hung: false })).toMatchObject(refused(/^Up to 6 J8 or J12 stand in a stack/))
    expect((await colly.record<LayoutItem>('layoutItem', 'h1'))?.hung).toBe(true)
    // It's a speaker's alone: said of anything else it's refused, and it goes when the thing is no longer one.
    expect(await colly.send('layoutItem.save', { ...HANG, kind: 'truss' })).toMatchObject(refused(/^Only a speaker/))
    expect(await colly.send('layoutItem.save', { ...before, kind: 'other' })).toMatchObject({ status: 'applied' })
    expect((await colly.record<LayoutItem>('layoutItem', 'h1'))?.array).toBeNull()
    // And taken off, it's a speaker sized by hand again.
    await colly.send('layoutItem.save', HANG)
    expect(await colly.send('layoutItem.save', { ...HANG, array: null })).toMatchObject({ status: 'applied' })
    expect((await colly.record<LayoutItem>('layoutItem', 'h1'))?.array).toBeNull()
  })

  it('keeps how far a block of seats rises towards the back, and leaves it alone for an app that knows of none', async () => {
    const { app, colly, link } = await setUp()
    expect(await colly.send('layoutItem.save', STALLS)).toMatchObject({ status: 'applied' })
    expect(await colly.record<LayoutItem>('layoutItem', 's1')).toEqual(STALLS)
    // An app from before seats could rise says nothing of it: it stays, with whatever else was changed.
    const { rise: _, ...before } = STALLS
    expect(await colly.send('layoutItem.save', { ...before, name: 'Stalls, block A' })).toMatchObject({ status: 'applied' })
    expect(await colly.record<LayoutItem>('layoutItem', 's1')).toEqual({ ...STALLS, name: 'Stalls, block A' })
    // Another app, and the page crew open, draw it up to its back row.
    const got = (await app.inject({ url: `${await link(true)}/p1/layout?job=gala` })).json<VenueLayoutFeed>()
    expect(got.items).toMatchObject([{ kind: 'seats', w: 20, d: 27, rise: 5.4, h: expect.closeTo(6.3, 9) }])
    // Flat again when that's said, and only seats rise: said of anything else it's refused, and it goes when the thing is no longer seats.
    expect(await colly.send('layoutItem.save', { ...STALLS, rise: 0 })).toMatchObject({ status: 'applied' })
    expect((await colly.record<LayoutItem>('layoutItem', 's1'))?.rise).toBe(0)
    const refused = (message: RegExp) => ({ status: 'rejected', reason: { code: 'invalid', message: expect.stringMatching(message) } })
    expect(await colly.send('layoutItem.save', { ...STALLS, kind: 'deck' })).toMatchObject(refused(/^Only a block of seats rises/))
    expect(await colly.send('layoutItem.save', { ...STALLS, rise: 80 })).toMatchObject(refused(/How much higher the back row is is a number of metres up to 50/))
    await colly.send('layoutItem.save', STALLS)
    expect(await colly.send('layoutItem.save', { ...before, kind: 'deck' })).toMatchObject({ status: 'applied' })
    expect((await colly.record<LayoutItem>('layoutItem', 's1'))?.rise).toBe(0)
  })

  it("keeps what a screen's panels weigh alone, and leaves it for an app that knows of none (ADR 0368)", async () => {
    const { colly } = await setUp()
    // Placed from the quote with no weight typed: its 84 panels at 8 kg, kept beside an empty weight.
    const HUNG: LayoutItem = { ...SCREEN, hung: true, up: 4, weightKg: null, panelsKg: 672 }
    expect(await colly.send('layoutItem.save', HUNG)).toMatchObject({ status: 'applied' })
    expect(await colly.record<LayoutItem>('layoutItem', 'i1')).toEqual(HUNG)
    // An app from before this says nothing of the panels: they stay, with whatever else was changed.
    const { panelsKg: _, ...before } = HUNG
    expect(await colly.send('layoutItem.save', { ...before, note: 'Upstage centre' })).toMatchObject({ status: 'applied' })
    expect(await colly.record<LayoutItem>('layoutItem', 'i1')).toEqual({ ...HUNG, note: 'Upstage centre' })
    // Only a screen has panels: said of anything else it's refused, and it goes when the thing is no longer a screen.
    expect(await colly.send('layoutItem.save', { ...HUNG, kind: 'truss', cols: null, rows: null })).toMatchObject({ status: 'rejected', reason: { code: 'invalid', message: 'Only an LED screen has panels.' } })
    expect(await colly.send('layoutItem.save', { ...before, kind: 'truss', cols: null, rows: null })).toMatchObject({ status: 'applied' })
    expect((await colly.record<LayoutItem>('layoutItem', 'i1'))?.panelsKg).toBeNull()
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
