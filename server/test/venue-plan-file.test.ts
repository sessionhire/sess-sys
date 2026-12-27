import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PlanVersion, VenueFeed, VenueFeedMade } from '@sh/shared'
import { afterEach, describe, expect, it } from 'vitest'
// @ts-expect-error its types are beside it under another ending
import { MeshoptDecoder } from '../../web/node_modules/meshoptimizer/meshopt_decoder.mjs'
import { squeeze } from '../../web/src/jobs/squeeze.ts'
import { closeGlb, openGlb, packModel, packVenue, readVenue } from '../../web/src/venue/file.ts'
import { dirStore } from '../src/backup/store.ts'
import { IPHONE, server, staff } from './people.ts'

/** A venue's 3D plan as it's kept (ADR 0334): a model as the GLB it is, packed small, and its earlier files kept. */

const folders: string[] = []
afterEach(() => {
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true })
})

/** A floor of small squares, a little uneven, as a scan has it: `n` by `n` metres. */
function ground(n: number): { glb: ArrayBuffer; positions: Float32Array; indices: Uint32Array } {
  const across = n + 1
  const positions = new Float32Array(across * across * 3)
  for (let z = 0; z <= n; z++) for (let x = 0; x <= n; x++) positions.set([x, Math.sin(x * 12.9 + z * 78.2) * 0.02, z], (z * across + x) * 3)
  const indices = new Uint32Array(n * n * 6)
  for (let z = 0, i = 0; z < n; z++)
    for (let x = 0; x < n; x++, i += 6) {
      const a = z * across + x
      indices.set([a, a + across, a + 1, a + 1, a + across, a + across + 1], i)
    }
  const bin = new Uint8Array(positions.byteLength + indices.byteLength)
  bin.set(new Uint8Array(positions.buffer))
  bin.set(new Uint8Array(indices.buffer), positions.byteLength)
  const glb = closeGlb(
    {
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
      buffers: [{ byteLength: bin.length }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: positions.byteLength, target: 34962 },
        { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength, target: 34963 },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: across * across, type: 'VEC3', min: [0, -0.02, 0], max: [n, 0.02, n] },
        { bufferView: 1, componentType: 5125, count: indices.length, type: 'SCALAR' },
      ],
    },
    bin
  )
  return { glb, positions, indices }
}
const HALL = { id: 'scan', name: 'The Heritage', kind: 'model' as const, fileName: 'Secret client scan.glb', metresPerUnit: 1, origin: [0, 0] as [number, number], zUp: false, layers: [] }

describe('packing a model small', () => {
  it('takes less than half the room, with every corner within half a millimetre and the same triangles', async () => {
    const { glb, positions, indices } = ground(100)
    const small = await squeeze(glb)
    expect(small.byteLength).toBeLessThan(glb.byteLength / 2)
    const { json, bin } = openGlb(small)
    expect(json.extensionsRequired).toEqual(['EXT_meshopt_compression'])
    await MeshoptDecoder.ready
    const unpack = (i: number) => {
      const e = json.bufferViews[i].extensions.EXT_meshopt_compression
      const out = new Uint8Array(e.count * e.byteStride)
      MeshoptDecoder.decodeGltfBuffer(out, e.count, e.byteStride, bin.subarray(e.byteOffset, e.byteOffset + e.byteLength), e.mode, e.filter)
      return out.buffer
    }
    const back = new Float32Array(unpack(0))
    expect(positions.every((v, i) => Math.abs(v - back[i]!) <= 0.0005)).toBe(true)
    // A triangle may start from another of its corners, never turn over.
    const turned = (l: Uint32Array) => Array.from({ length: l.length / 3 }, (_, t) => [0, 1, 2].map((k) => [0, 1, 2].map((j) => l[t * 3 + ((k + j) % 3)]).join()).sort()[0])
    expect(turned(new Uint32Array(unpack(1)))).toEqual(turned(indices))
    // Packed once is enough.
    expect(await squeeze(small)).toBe(small)
  })
})

async function setUp() {
  const dir = mkdtempSync(join(tmpdir(), 'sh-venue-plan-'))
  folders.push(dir)
  const { app, db } = await server({ documentStore: dirStore(dir) })
  const colly = await staff(app, db, 'Colly Hewson', IPHONE, 'phone-c0ffee')
  await colly.send('venue.upsert', { id: 'heritage', name: 'The Heritage', address: '', notes: '' })
  const upload = (data: ArrayBuffer | Buffer, kind = 'plan-3d') =>
    app.inject({
      method: 'POST',
      url: `/api/attachments/${kind === 'plan-3d' ? 'p1' : 'f1'}/file?${new URLSearchParams({ client: 'phonec0ffee', owner: 'venue', ownerId: 'heritage', link: '', crew: '0', kind, title: 'Main hall' })}`,
      headers: { 'content-type': 'application/octet-stream', 'user-agent': IPHONE },
      cookies: colly.cookies,
      payload: Buffer.from(data as ArrayBuffer),
    })
  const get = (path: string) => app.inject({ url: `/api/attachments/p1/${path}`, cookies: colly.cookies })
  const post = (path: string, payload: object = {}) => app.inject({ method: 'POST', url: path, payload, cookies: colly.cookies })
  const versions = async () => (await get('versions')).json<{ versions: PlanVersion[] }>().versions
  const when = async () => (await db.query<{ at: Date }>("SELECT file_at AS at FROM attachments WHERE id = 'p1'")).rows[0]!.at
  return { app, db, send: colly.send, upload, get, post, versions, when }
}
const bytesOf = (b: Buffer): ArrayBuffer => new Uint8Array(b).buffer as ArrayBuffer

describe('a model kept as the GLB it is', () => {
  it('is given back as it was sent, and to another app the way it can read', async () => {
    // Proves: the app's copy is byte for byte; an app that says it takes a GLB gets one, one from before gets the same building in JSON.
    const { app, upload, get, post } = await setUp()
    const kept = packModel(HALL, ground(20).glb)
    expect((await upload(kept)).statusCode).toBe(200)
    const file = await get('file')
    expect(file.headers['content-type']).toContain('model/gltf-binary')
    expect(file.headers['content-disposition']).toMatch(/\.glb/)
    expect(file.rawPayload.equals(Buffer.from(kept))).toBe(true)

    const path = new URL((await post('/api/venue-feed-links', { name: 'Throw Calc', maySave: true })).json<VenueFeedMade>().address).pathname
    const ask = (accept: string) => app.inject({ url: `${path}/p1`, headers: { origin: 'https://throw.example', accept } })
    const now = await ask('model/gltf-binary, application/json')
    expect([now.headers['content-type'], now.rawPayload.equals(Buffer.from(kept))]).toEqual(['model/gltf-binary', true])
    const before = await ask('*/*')
    expect(before.headers['content-type']).toContain('application/json')
    expect(before.body.startsWith('{"format":"letissier/venue"')).toBe(true)
    const read = readVenue(bytesOf(before.rawPayload))!
    expect(read.def).toEqual(HALL)
    expect(read.geometry.kind === 'model' && openGlb(read.geometry.glb).bin.length).toBe(openGlb(kept).bin.length)

    // Put right from that app: its settings change and the building doesn't.
    const updated = (await app.inject({ url: path })).json<VenueFeed>().venues[0]!.updated
    const saved = await app.inject({ method: 'POST', url: `${path}/p1`, payload: { updated, venue: { id: 'scan', metresPerUnit: 0.5, origin: [0, 0], zUp: true, layers: [] } } })
    expect(saved.statusCode).toBe(200)
    const after = readVenue(bytesOf((await get('file')).rawPayload))!
    expect(after.def).toEqual({ ...HALL, metresPerUnit: 0.5, zUp: true })
    expect(after.geometry.kind === 'model' && Buffer.from(openGlb(after.geometry.glb).bin).equals(Buffer.from(openGlb(kept).bin))).toBe(true)
  })

  it('can be four times the size of any other file', async () => {
    // Proves: a building over 10 MB is kept; a PDF that size still isn't, and one past 40 MB is refused.
    const { upload } = await setUp()
    const { json, bin } = openGlb(ground(3).glb)
    const heavy = (mb: number) => {
      const more = new Uint8Array(bin.length + mb * 1024 * 1024)
      more.set(bin)
      return packModel(HALL, closeGlb({ ...json, buffers: [{ byteLength: more.length }] }, more))
    }
    expect((await upload(heavy(11))).statusCode).toBe(200)
    expect((await upload(Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(11 * 1024 * 1024)]), 'floor-plan')).statusCode).toBe(413)
    expect((await upload(heavy(40))).statusCode).toBe(413)
  })

  it('is refused as another document, or with nothing to say whose building it is', async () => {
    const { upload } = await setUp()
    const { glb } = ground(3)
    expect((await upload(glb)).statusCode).toBe(415)
    expect((await upload(packModel(HALL, glb), 'floor-plan')).statusCode).toBe(415)
  })
})

describe("a plan's earlier files", () => {
  const drawing = (id: string) => Buffer.from(JSON.stringify(packVenue({ ...HALL, id, kind: 'plan' }, { kind: 'plan', layers: [] })))

  it('are kept when one takes its place or its size is put right, and can be gone back to', async () => {
    // Proves: both leave the one before; going back swaps them, says so in the history, and leaves no file behind or unaccounted for.
    const { app, db, upload, get, post, versions, when } = await setUp()
    await upload(drawing('one'))
    expect(await versions()).toEqual([])
    await upload(drawing('two'))
    expect((await versions()).map((v) => v.why)).toEqual(['new-file'])
    const at = (await when()).toISOString()
    const right = (updated: string, id = 'two') => post('/api/attachments/p1/settings?client=phonec0ffee', { updated, venue: { id, metresPerUnit: 0.3048, origin: [0, 0], zUp: false, layers: [] } })
    expect((await right(at)).statusCode).toBe(200)
    expect(readVenue(bytesOf((await get('file')).rawPayload))!.def.metresPerUnit).toBe(0.3048)
    expect((await versions()).map((v) => v.why)).toEqual(['corrected', 'new-file'])
    // From a page opened before that, it's refused rather than written over.
    expect((await right(at)).statusCode).toBe(409)

    const first = (await versions())[1]!
    expect((await post(`/api/attachments/p1/versions/${first.id}/use?client=phonec0ffee`)).statusCode).toBe(200)
    expect((await get('file')).rawPayload.equals(drawing('one'))).toBe(true)
    expect((await versions()).map((v) => v.why)).toEqual(['put-back', 'corrected'])
    expect((await when()).toISOString() > at).toBe(true)
    expect((await post(`/api/attachments/p1/versions/${first.id}/use`)).statusCode).toBe(409)
    expect((await db.query("SELECT name FROM mutations WHERE name LIKE 'venuePlan%' ORDER BY 1")).rows).toEqual([{ name: 'venuePlan.corrected' }, { name: 'venuePlan.putBack' }])
    await app.documents.tidy()
    expect(await app.documents.strays()).toBe(0)
  })

  it('are kept to the last eight, and go with the plan', async () => {
    const { app, db, send, upload, versions } = await setUp()
    for (let i = 0; i < 11; i++) await upload(drawing(`d${i}`))
    expect(await versions()).toHaveLength(8)
    await app.documents.tidy()
    expect(await app.documents.strays()).toBe(0)
    await send('attachment.remove', { id: 'p1' })
    await app.documents.tidy()
    expect((await db.query('SELECT 1 FROM venue_plan_versions')).rows).toHaveLength(0)
    expect(await app.documents.strays()).toBe(0)
  })

  it('and its settings are the office’s: nobody signed out reads or changes them', async () => {
    const { app, upload } = await setUp()
    await upload(drawing('one'))
    for (const [method, path] of [['GET', 'versions'], ['POST', 'versions/x/use'], ['POST', 'settings']] as const) expect((await app.inject({ method, url: `/api/attachments/p1/${path}`, ...(method === 'POST' ? { payload: {} } : {}) })).statusCode).toBe(401)
  })
})
