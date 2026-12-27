import { gzipSync, zstdCompressSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { fromRooms, fromShape, type RoomsScan, type RoomSurface } from '../../web/src/jobs/scanModel.ts'
import { SPLAT_START } from '../../web/src/jobs/splat.ts'
import { packSplat, readSplat } from '../../web/src/jobs/splatFile.ts'
import { openGlb, readVenue } from '../../web/src/venue/file.ts'

/** A phone's scans made into a venue's plan, and a splat into the file the app keeps (ADR 0337). */

/** Standing at (x, y, z) with its along turned `deg` from x toward z. */
const stood = (x: number, y: number, z: number, deg = 0) => {
  const a = (deg * Math.PI) / 180
  return [Math.cos(a), 0, Math.sin(a), 0, 0, 1, 0, 0, -Math.sin(a), 0, Math.cos(a), 0, x, y, z, 1]
}
/** A room 8 m by 6 m by 3 m scanned at 20°, with a door in one long wall and a window over a sill in the other. */
function room(deg = 20): RoomsScan {
  const a = (deg * Math.PI) / 180
  const at = (x: number, z: number): [number, number] => [x * Math.cos(a) - z * Math.sin(a) + 3, x * Math.sin(a) + z * Math.cos(a) - 7]
  const piece = (is: RoomSurface['is'], w: number, h: number, x: number, y: number, z: number, turn = 0): RoomSurface => {
    const [px, pz] = at(x, z)
    return { is, size: [w, h, 0], at: stood(px, y, pz, deg + turn), story: 0 }
  }
  return {
    format: 'sessionhire/rooms',
    version: 1,
    rooms: 1,
    surfaces: [
      piece('wall', 8, 3, 0, 0.1, -3),
      piece('wall', 8, 3, 0, 0.1, 3),
      piece('wall', 6, 3, -4, 0.1, 0, 90),
      piece('wall', 6, 3, 4, 0.1, 0, 90),
      piece('door', 1.8, 2.1, 2, -0.35, -3),
      piece('window', 2, 1, -1, 0.3, 3),
    ],
    objects: [{ is: 'table', size: [1.6, 0.75, 0.8], at: stood(...([at(0, 0)[0], -1.025, at(0, 0)[1]] as const), deg), story: 0 }],
  }
}
/** Each part's triangles, by its name. */
function partsOf(glb: ArrayBuffer) {
  const { json, bin } = openGlb(glb)
  return Object.fromEntries(
    (json.nodes as { name: string; mesh: number }[]).map((n) => {
      const { attributes, indices } = json.meshes[n.mesh].primitives[0]
      const read = (i: number, wide: number) => {
        const v = json.bufferViews[json.accessors[i].bufferView]
        const bytes = bin.slice(v.byteOffset, v.byteOffset + v.byteLength).buffer
        return wide === 3 ? new Float32Array(bytes) : new Uint32Array(bytes)
      }
      const [points, corners] = [read(attributes.POSITION, 3), read(indices, 1)]
      const p = (i: number) => [0, 1, 2].map((k) => points[corners[i]! * 3 + k]!) as [number, number, number]
      return [n.name, Array.from({ length: corners.length / 3 }, (_, t) => [p(t * 3), p(t * 3 + 1), p(t * 3 + 2)] as const)]
    })
  )
}
type Tri = readonly [[number, number, number], [number, number, number], [number, number, number]]
const areaOf = (all: readonly Tri[]) =>
  all.reduce((sum, [a, b, c]) => {
    const [u, v] = [b.map((n, i) => n - a[i]!), c.map((n, i) => n - a[i]!)] as [number[], number[]]
    return sum + Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!) / 2
  }, 0)
const spanOf = (all: readonly Tri[], axis: number) => {
  const n = all.flat().map((p) => p[axis]!)
  return [Math.min(...n), Math.max(...n)]
}

describe("a phone's scan of rooms", () => {
  it('stands square round its middle, at its real size, with the doors and windows cut out of the walls', () => {
    const { file, doors, said } = fromRooms(room(), 'one')
    expect(readVenue(file)!.def).toMatchObject({ id: 'scan-one', kind: 'model', metresPerUnit: 1, zUp: false })
    const parts = partsOf(file)
    expect(Object.keys(parts)).toEqual(['Walls', 'Doors', 'Windows', 'Tables', 'Floor'])
    for (const [axis, [low, high]] of [[0, [-4, 4]], [1, [0, 3]], [2, [-3, 3]]] as const) {
      expect(spanOf(parts.Walls!, axis)[0]).toBeCloseTo(low, 3)
      expect(spanOf(parts.Walls!, axis)[1]).toBeCloseTo(high, 3)
    }
    // 84 m² of wall, less the door and the window.
    expect(areaOf(parts.Walls!)).toBeCloseTo(84 - 1.8 * 2.1 - 2, 2)
    expect(areaOf(parts.Floor!)).toBeCloseTo(48, 2)
    expect(doors).toHaveLength(1)
    expect(doors[0]!.right).toBeCloseTo(2, 3)
    expect(doors[0]!.toward).toBeCloseTo(-3, 3)
    expect(doors[0]).toMatchObject({ width: 1.8, high: 2.1 })
    expect(said).toBe('1 room, 8 m by 6 m, with 1 door.')
  })

  it('takes a gable, a curved wall and a second storey as they are', () => {
    const scan = room(0)
    // A gable: a point 1 m over the middle of the end wall.
    scan.surfaces[2]!.corners = [[-3, -1.5], [3, -1.5], [3, 1.5], [0, 2.5], [-3, 1.5]]
    const parts = partsOf(fromRooms(scan, 'g').file)
    expect(areaOf(parts.Walls!)).toBeCloseTo(84 + 3 - 1.8 * 2.1 - 2, 2)
    // Half of a round room 4 m across, up a floor.
    const round: RoomSurface = { is: 'wall', size: [Math.PI * 2, 3, 0], at: stood(3, 3.1, -7), story: 1, curve: { x: 0, z: 0, radius: 2, from: 0, to: Math.PI } }
    const two = partsOf(fromRooms({ ...room(0), surfaces: [...room(0).surfaces, round] }, 'r').file)
    expect(Object.keys(two)).toContain('Level 2 walls')
    expect(spanOf(two['Level 2 walls']!, 0)[1]! - spanOf(two['Level 2 walls']!, 0)[0]!).toBeCloseTo(4, 2)
    expect(areaOf(two['Level 2 walls']!)).toBeCloseTo(Math.PI * 6, 0)
  })

  it('says so when it found no walls', () => {
    expect(() => fromRooms({ format: '', version: 1, rooms: 1, surfaces: [], objects: [] }, 'x')).toThrow('found no walls')
  })
})

describe("a phone's scan of a shape", () => {
  it('is sorted into what the phone took each part to be', () => {
    const part = (kinds: number[]) => {
      const faces = kinds.length
      const bytes = Buffer.alloc(8 + 48 + faces * 12 + Math.ceil(faces / 4) * 4)
      bytes.writeUInt32LE(4, 0)
      bytes.writeUInt32LE(faces, 4)
      ;[0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1].forEach((n, i) => bytes.writeFloatLE(n, 8 + i * 4))
      kinds.forEach((k, f) => {
        ;[0, 1 + (f % 2), 2 + (f % 2)].forEach((c, i) => bytes.writeUInt32LE(c, 56 + (f * 3 + i) * 4))
        bytes[56 + faces * 12 + f] = k
      })
      return bytes
    }
    const all = Buffer.concat([Buffer.from('SHSHAPE1'), part([2, 2]), part([2, 1, 99])])
    const { file } = fromShape(all.buffer.slice(all.byteOffset, all.byteOffset + all.length) as ArrayBuffer)
    const parts = partsOf(file)
    expect(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v.length]))).toEqual({ 'Everything else': 1, Walls: 1, Floor: 3 })
    expect(() => fromShape(new TextEncoder().encode('SHSHAPE1').buffer as ArrayBuffer)).toThrow('nothing in it')
  })
})

/** Four splats at the corners of a 4 m square, one of them 2 m up, as each app writes them. */
const SPLATS = [
  { at: [0, 0, 0], size: [0.1, 0.2, 0.05], turn: [0, 0, 0, 1], paint: [200, 40, 30, 255] },
  { at: [4, 0, 0], size: [0.1, 0.1, 0.1], turn: [0.5, 0.5, 0.5, 0.5], paint: [10, 220, 30, 200] },
  { at: [4, 2, 4], size: [0.4, 0.1, 0.1], turn: [0, 0.6, 0, 0.8], paint: [10, 40, 230, 128] },
  { at: [0, 0, 4], size: [0.1, 0.1, 0.3], turn: [0.1, -0.7, 0.1, 0.7], paint: [128, 128, 128, 250] },
]
const file = (bytes: Buffer, name: string) => new File([new Uint8Array(bytes)], name)
function ply() {
  const names = ['x', 'y', 'z', 'nx', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3']
  const head = `ply\nformat binary_little_endian 1.0\nelement vertex ${SPLATS.length}\n${names.map((n) => `property float ${n}\n`).join('')}end_header\n`
  const rows = SPLATS.flatMap(({ at, size, turn, paint }) => [
    ...at, 0, ...paint.slice(0, 3).map((c) => (c / 255 - 0.5) / 0.2820948), Math.log(paint[3]! / 255 / (1 - Math.min(0.999999, paint[3]! / 255))), ...size.map(Math.log), turn[3]!, ...turn.slice(0, 3),
  ])
  return Buffer.concat([Buffer.from(head), Buffer.from(new Float32Array(rows).buffer)])
}
function spz(version: 2 | 3 | 4) {
  const fixed = Buffer.alloc(SPLATS.length * 9)
  SPLATS.forEach((s, i) => s.at.forEach((n, a) => fixed.writeIntLE(Math.round(n * 4096), (i * 3 + a) * 3, 3)))
  const turned = SPLATS.flatMap(({ turn }) => {
    const long = Math.hypot(...turn)
    const q = turn.map((n) => n / long)
    if (version === 2) return q.slice(0, 3).map((n) => Math.round((n * Math.sign(q[3]!) + 1) * 127.5))
    const largest = q.reduce((best, n, i) => (Math.abs(n) > Math.abs(q[best]!) ? i : best), 0)
    let said = largest
    q.forEach((n, i) => i !== largest && (said = said * 1024 + (n * Math.sign(q[largest]!) < 0 ? 512 : 0) + Math.round(Math.abs(n) * Math.SQRT2 * 511)))
    return [said & 255, (said >>> 8) & 255, (said >>> 16) & 255, said >>> 24]
  })
  const parts = [
    fixed,
    Buffer.from(SPLATS.map((s) => s.paint[3]!)),
    Buffer.from(SPLATS.flatMap((s) => s.paint.slice(0, 3).map((c) => Math.round((((c / 255 - 0.5) / 0.2820948) * 0.15 + 0.5) * 255)))),
    Buffer.from(SPLATS.flatMap((s) => s.size.map((n) => Math.round((Math.log(n) + 10) * 16)))),
    Buffer.from(turned),
  ]
  const head = Buffer.alloc(version === 4 ? 32 : 16)
  head.writeUInt32LE(0x5053474e, 0)
  head.writeUInt32LE(version, 4)
  head.writeUInt32LE(SPLATS.length, 8)
  head[13] = 12
  if (version !== 4) return gzipSync(Buffer.concat([head, ...parts]))
  const packed = parts.map((p) => zstdCompressSync(p))
  const list = Buffer.alloc(80)
  packed.forEach((p, i) => {
    list.writeBigUInt64LE(BigInt(p.length), i * 16)
    list.writeBigUInt64LE(BigInt(parts[i]!.length), i * 16 + 8)
  })
  head[15] = 5
  head.writeUInt32LE(32, 16)
  return Buffer.concat([head, list, ...packed])
}
function splat() {
  return Buffer.concat(
    SPLATS.map(({ at, size, turn, paint }) => {
      const long = Math.hypot(...turn)
      return Buffer.concat([Buffer.from(new Float32Array([...at, ...size]).buffer), Buffer.from(paint), Buffer.from([turn[3]!, ...turn.slice(0, 3)].map((n) => Math.min(255, Math.round((n / long) * 128 + 128))))])
    })
  )
}

describe('a scan of how a place looks', () => {
  it('reads the same from every kind of file the scanning apps make', async () => {
    for (const [bytes, name, up] of [[ply(), 'a.ply', '-y'], [splat(), 'a.splat', '-y'], [spz(2), 'a.spz', 'y'], [spz(3), 'a.spz', 'y'], [spz(4), 'a.spz', 'y']] as const) {
      const { splats, up: guessed } = await readSplat(file(bytes, name))
      expect(guessed, name).toBe(up)
      expect(splats.count).toBe(4)
      SPLATS.forEach((s, i) => {
        s.at.forEach((n, a) => expect(splats.at[i * 3 + a]).toBeCloseTo(n, 2))
        s.size.forEach((n, a) => expect(Math.abs(Math.log(splats.size[i * 3 + a]! / n))).toBeLessThan(0.04))
        s.paint.forEach((n, a) => expect(Math.abs(splats.paint[i * 4 + a]! - n)).toBeLessThan(3))
        const q = [0, 1, 2, 3].map((a) => splats.turn[i * 4 + a]!)
        const long = Math.hypot(...q) * Math.hypot(...s.turn)
        expect(Math.abs(q.reduce((sum, n, a) => sum + n * s.turn[a]!, 0)) / long).toBeGreaterThan(0.999)
      })
    }
  })

  it('is kept standing on its floor round its middle, whichever way up it came', async () => {
    const { splats } = await readSplat(file(ply(), 'a.ply'))
    for (const up of ['y', '-y'] as const) {
      const { file: kept, count, box } = packSplat(splats, up)
      expect([count, kept.byteLength]).toEqual([4, SPLAT_START + 64])
      expect(box.high[0] - box.low[0]).toBeCloseTo(4, 3)
      expect(box.high[1] - box.low[1]).toBeCloseTo(2, 3)
      const heights = [0, 1, 2, 3].map((i) => new DataView(kept).getUint16(SPLAT_START + i * 16 + 2, true))
      expect(heights.indexOf(up === 'y' ? 65535 : 0), up).toBe(2)
    }
  })

  it('says what to do with a file that is no use', async () => {
    for (const [bytes, name] of [[Buffer.from('hello there'), 'a.txt'], [Buffer.from('ply\nformat binary_little_endian 1.0\nelement vertex 3\nproperty float x\nend_header\n'), 'mesh.ply']] as const)
      await expect(readSplat(file(bytes, name))).rejects.toThrow('PLY or SPZ')
    await expect(readSplat(file(ply().subarray(0, -20), 'a.ply'))).rejects.toThrow('cut short')
  })
})
