import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MAX_SIGHT_BYTES, READS_EVERYTHING, SPLAT_HEAD, type VenueSight } from '@sh/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { dirStore } from '../src/backup/store.ts'
import { asRead } from '../src/reading.ts'
import { IPHONE, server, staff } from './people.ts'

/** What a venue looks like, on its 3D plan (ADR 0337): each with its file, read by whoever reads the plan, and gone with it. */

const folders: string[] = []
afterEach(() => {
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true })
})

const PLAN = Buffer.from(JSON.stringify({ format: 'letissier/venue', version: 1, venue: { id: 'a', name: 'The Heritage', kind: 'plan', metresPerUnit: 0.001, origin: [0, 0], zUp: false, layers: [] }, plan: [] }))
const PHOTO = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 1, 2])
const SCAN = Buffer.concat([Buffer.from(SPLAT_HEAD), Buffer.alloc(56)])
const SPOT = { planId: 'p1', kind: 'photo', name: 'Mix position', at: [0, -9_000] as [number, number], up: 1.6, turn: 90, size: 1, note: '', drawing: 'a' }

async function setUp() {
  const dir = mkdtempSync(join(tmpdir(), 'sh-venue-sights-'))
  folders.push(dir)
  const { app, db } = await server({ documentStore: dirStore(dir) })
  const colly = await staff(app, db, 'Colly Hewson', IPHONE, 'phone-c0ffee')
  await colly.send('venue.upsert', { id: 'heritage', name: 'The Heritage', address: '', notes: '' })
  const post = (url: string, payload: Buffer, cookies = colly.cookies) => app.inject({ method: 'POST', url, headers: { 'content-type': 'application/octet-stream' }, cookies, payload })
  const q = new URLSearchParams({ client: 'phonec0ffee', owner: 'venue', ownerId: 'heritage', kind: 'plan-3d', title: 'Main hall', link: '', crew: '0' })
  expect((await post(`/api/attachments/p1/file?${q}`, PLAN)).statusCode).toBe(200)
  const add = (id: string, file: Buffer, details: object = SPOT) => post(`/api/venue-sights/${id}/file?${new URLSearchParams({ client: 'phonec0ffee', details: JSON.stringify(details) })}`, file)
  return { app, db, colly, add }
}

describe('what a venue looks like', () => {
  it('is kept with its file, moved without it, and said in the history', async () => {
    const { app, colly, add } = await setUp()
    expect((await add('mix', PHOTO)).statusCode).toBe(200)
    expect((await add('seen', SCAN, { ...SPOT, kind: 'scan', name: 'As it looks', size: 1.05 })).statusCode).toBe(200)
    expect(await colly.record<VenueSight>('venueSight', 'mix')).toEqual({ ...SPOT, id: 'mix', bytes: PHOTO.length, fileAt: expect.any(String) })
    const got = await app.inject({ url: '/api/venue-sights/mix/file', cookies: colly.cookies })
    expect([got.statusCode, got.headers['content-type'], got.rawPayload]).toEqual([200, 'image/jpeg', PHOTO])
    const { kind: _, ...rest } = SPOT
    expect(await colly.send('venueSight.save', { ...rest, id: 'mix', name: 'Front of house', turn: 0 })).toMatchObject({ status: 'applied' })
    expect(await colly.record('venueSight', 'mix')).toMatchObject({ kind: 'photo', name: 'Front of house', turn: 0, bytes: PHOTO.length })
    const said = (await colly.history()).entries.map((e) => e.what)
    expect(said.some((s) => /^Added the 360 photo .*Mix position.* to .*The Heritage.*'s 3D plan/.test(s))).toBe(true)
    expect(said.some((s) => /^Changed the 360 photo .*Front of house/.test(s))).toBe(true)
  })

  it('is refused where there is no plan for it, for a file that is something else, and when it is too large', async () => {
    const { app, colly, add } = await setUp()
    const none = await add('x', PHOTO, { ...SPOT, planId: 'nothing' })
    expect(none.statusCode).toBe(409)
    expect((await add('x', SCAN)).json<{ error: string }>().error).toContain("isn't a 360 photo")
    expect((await add('x', Buffer.from('ply\nformat ascii 1.0'), { ...SPOT, kind: 'scan' })).statusCode).toBe(415)
    expect((await add('x', PHOTO, { ...SPOT, name: '' })).statusCode).toBe(400)
    expect((await add('x', Buffer.concat([PHOTO, Buffer.alloc(MAX_SIGHT_BYTES)]))).statusCode).toBe(413)
    expect((await add('mix', PHOTO)).statusCode).toBe(200)
    expect((await add('mix', PHOTO)).statusCode).toBe(409)
    expect((await app.inject({ url: '/api/venue-sights/mix/file' })).statusCode).toBe(401)
    const { kind: _, ...rest } = SPOT
    expect(await colly.send('venueSight.save', { ...rest, id: 'gone' })).toMatchObject({ status: 'rejected' })
    // The plan it is on never changes (shared/src/checked.ts): a save that names another is refused, and it stays where it was.
    expect(await colly.send('venueSight.save', { ...rest, id: 'mix', planId: 'another' })).toMatchObject({ status: 'rejected' })
    expect(await colly.record('venueSight', 'mix')).toMatchObject({ planId: 'p1' })
  })

  it('goes with its plan, and is held back from whoever the plan is', async () => {
    const { db, colly, add, app } = await setUp()
    await add('mix', PHOTO)
    await add('seen', SCAN, { ...SPOT, kind: 'scan' })
    const sight = await colly.record<VenueSight>('venueSight', 'mix')
    expect(await asRead(db, [{ entity: 'venueSight', op: 'put' as const, data: sight }], { ...READS_EVERYTHING, clientDocuments: false })).toEqual([{ entity: 'venueSight', op: 'delete', data: null }])
    expect(await colly.send('venueSight.remove', { id: 'seen', planId: 'p1' })).toMatchObject({ status: 'applied' })
    expect(await colly.send('attachment.remove', { id: 'p1' })).toMatchObject({ status: 'applied' })
    expect(await colly.record('venueSight', 'mix')).toBeNull()
    expect((await db.query('SELECT id FROM venue_sights')).rows).toEqual([])
    expect((await app.inject({ url: '/api/venue-sights/mix/file', cookies: colly.cookies })).statusCode).toBe(404)
  })
})
