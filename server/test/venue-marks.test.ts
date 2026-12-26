import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { READS_EVERYTHING, type VenueFeedMade, type VenueMark } from '@sh/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { dirStore } from '../src/backup/store.ts'
import { asRead } from '../src/reading.ts'
import { IPHONE, server, staff } from './people.ts'

/** Marks on a venue's 3D plan (ADR 0325): kept on the plan, gone with it, in the history, and not in the venue feed. */

const folders: string[] = []
afterEach(() => {
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true })
})

const PLAN = Buffer.from(JSON.stringify({ format: 'letissier/venue', version: 1, venue: { id: 'a', name: 'The Heritage', kind: 'plan' }, plan: [] }))
const POINT = {
  id: 'm1', planId: 'p1', kind: 'rigging' as const, name: 'R1', points: [[25_000.5, 9_000]] as [number, number][], height: 7.5, loadKg: 500, source: 'House rigging plan', supply: '', width: null, high: null, note: 'Beam clamp', drawing: 'a',
}

async function setUp() {
  const dir = mkdtempSync(join(tmpdir(), 'sh-venue-marks-'))
  folders.push(dir)
  const { app, db } = await server({ documentStore: dirStore(dir) })
  const colly = await staff(app, db, 'Colly Hewson', IPHONE, 'phone-c0ffee')
  await colly.send('venue.upsert', { id: 'heritage', name: 'The Heritage', address: '', notes: '' })
  for (const id of ['p1', 'p2']) {
    const q = new URLSearchParams({ client: 'phonec0ffee', owner: 'venue', ownerId: 'heritage', kind: 'plan-3d', title: 'Main hall', link: '', crew: '0' })
    expect((await app.inject({ method: 'POST', url: `/api/attachments/${id}/file?${q}`, headers: { 'content-type': 'application/octet-stream' }, cookies: colly.cookies, payload: PLAN })).statusCode).toBe(200)
  }
  await colly.send('attachment.save', { id: 'l1', owner: 'venue', ownerId: 'heritage', kind: 'rigging', title: 'Rigging plot', link: 'https://example.com/plot' })
  const kept = async () => (await db.query<{ id: string }>('SELECT id FROM venue_marks ORDER BY id')).rows.map((r) => r.id)
  return { app, db, colly, kept }
}

describe("marks on a venue's 3D plan", () => {
  it('are kept as they were marked, changed, and said in the history with what a point holds', async () => {
    const { colly } = await setUp()
    expect(await colly.send('venueMark.save', POINT)).toMatchObject({ status: 'applied' })
    expect(await colly.record<VenueMark>('venueMark', 'm1')).toEqual(POINT)
    expect(await colly.send('venueMark.save', { ...POINT, loadKg: null, height: null })).toMatchObject({ status: 'applied' })
    expect(await colly.record<VenueMark>('venueMark', 'm1')).toMatchObject({ loadKg: null, height: null, points: POINT.points })
    expect(await colly.send('venueMark.remove', { id: 'm1', planId: 'p1' })).toMatchObject({ status: 'applied' })
    expect(await colly.send('venueMark.remove', { id: 'm1', planId: 'p1' })).toMatchObject({ status: 'applied' })
    const said = (await colly.history()).entries.map((e) => e.what)
    expect(said).toContain("Marked the rigging point R1 on The Heritage's 3D plan: holds up to 500 kg")
    expect(said).toContain("Marked the rigging point R1 on The Heritage's 3D plan: load limit not known")
    expect(said).toContain("Took the rigging point R1 off The Heritage's 3D plan")
  })

  it('go only on a 3D plan, stay on the one they were put on, and go with it', async () => {
    const { colly, kept } = await setUp()
    for (const planId of ['l1', 'nothing']) expect(await colly.send('venueMark.save', { ...POINT, planId })).toMatchObject({ status: 'rejected', reason: { code: 'not-found' } })
    await colly.send('venueMark.save', POINT)
    await colly.send('venueMark.save', { ...POINT, id: 'm2', planId: 'p2' })
    expect(await colly.send('venueMark.save', { ...POINT, planId: 'p2' })).toMatchObject({ status: 'rejected', reason: { code: 'conflict' } })
    expect(await colly.send('attachment.remove', { id: 'p1' })).toMatchObject({ status: 'applied' })
    expect(await kept()).toEqual(['m2'])
    expect(await colly.record('venueMark', 'm1')).toBeNull()
  })

  it("aren't in the venue feed, nor sent to anyone who isn't sent the plan", async () => {
    const { app, db, colly } = await setUp()
    await colly.send('venueMark.save', POINT)
    const made = await app.inject({ method: 'POST', url: '/api/venue-feed-links', payload: { name: 'Pixel Map Maker' }, cookies: colly.cookies })
    const path = new URL(made.json<VenueFeedMade>().address).pathname
    for (const url of [path, `${path}/p1`]) expect((await app.inject({ url })).body).not.toMatch(/R1|Beam clamp|House rigging/)
    const change = [{ entity: 'venueMark', op: 'put' as const, data: POINT }]
    expect(await asRead(db, change, { ...READS_EVERYTHING, clientDocuments: false })).toEqual([{ entity: 'venueMark', op: 'delete', data: null }])
  })
})
