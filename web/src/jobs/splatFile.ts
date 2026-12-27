import { SPLAT_HEAD } from '@sh/shared'
import { SPLAT_START, type SplatBox } from './splat.ts'

/**
 * A scan of how a place looks (a Gaussian splat; ADR 0337), as a scanning app exports it, made into the one small file this
 * app keeps: PLY, SPLAT and SPZ all come to the same 16 bytes a splat, stood upright round its own middle with its floor at
 * nothing. Read in parts, as a PLY of a hall is hundreds of megabytes, and only on the device that adds it.
 */

/** Which way is up in the file, as apps differ and none say. */
export const UPS = ['y', '-y', 'z'] as const
export type Up = (typeof UPS)[number]

export const SPLAT_ACCEPT = '.ply,.spz,.splat'
/** As many as a phone turns smoothly. Past it, the faintest and smallest go first. */
const MOST = 750_000
/** As many as are read at all, for the phone's memory. */
const MOST_READ = 4_000_000
const TOO_MANY = 'That scan is too large to read here. Export it again with fewer splats, or scan it in parts.'
const NOT_ONE = "That isn't a splat this can read. In the scanning app, export it as a Gaussian splat: PLY or SPZ."
const DAMAGED = "That scan is cut short or damaged. Export it from the scanning app again."

interface Splats {
  count: number
  at: Float32Array
  /** The three sizes, as they're drawn. */
  size: Float32Array
  /** x, y, z, w. */
  turn: Float32Array
  paint: Uint8Array
}
const room = (count: number): Splats => {
  if (count > MOST_READ) throw new Error(TOO_MANY)
  if (!(count > 0)) throw new Error(NOT_ONE)
  return { count, at: new Float32Array(count * 3), size: new Float32Array(count * 3), turn: new Float32Array(count * 4), paint: new Uint8Array(count * 4) }
}
const byte = (n: number) => Math.max(0, Math.min(255, Math.round(n)))

/** Goes over rows of a file without having all of it at once. */
async function rows(file: Blob, from: number, each: number, count: number, read: (v: DataView, at: number, i: number) => void) {
  if (from + each * count > file.size) throw new Error(DAMAGED)
  const most = Math.max(1, Math.floor((8 * 1024 * 1024) / each))
  for (let i = 0; i < count; i += most) {
    const n = Math.min(most, count - i)
    const v = new DataView(await file.slice(from + i * each, from + (i + n) * each).arrayBuffer())
    for (let k = 0; k < n; k++) read(v, k * each, i + k)
  }
}

const SIZES: Record<string, number> = { char: 1, uchar: 1, int8: 1, uint8: 1, short: 2, ushort: 2, int16: 2, uint16: 2, int: 4, uint: 4, int32: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 }

async function fromPly(file: Blob): Promise<Splats> {
  const head = new TextDecoder('latin1').decode(await file.slice(0, 64 * 1024).arrayBuffer())
  const end = /end_header\r?\n/.exec(head)
  if (!end || !/format binary_little_endian/.test(head)) throw new Error(NOT_ONE)
  const lines = head.slice(0, end.index).split(/\r?\n/)
  // Its splats are the first thing in it; anything after them isn't read.
  const [first, ...later] = lines.flatMap((l, i) => (l.startsWith('element ') ? [i] : []))
  const count = Number(/^element vertex (\d+)/.exec(lines[first ?? 0] ?? '')?.[1])
  const has: Record<string, number> = {}
  let each = 0
  for (const l of lines.slice(first, later[0])) {
    const [, type, name] = /^property (\S+) (\S+)$/.exec(l.trim()) ?? []
    if (!type || !name) continue
    if (!SIZES[type]) throw new Error(NOT_ONE)
    if (/^(float|float32)$/.test(type)) has[name] = each
    each += SIZES[type]
  }
  const wanted = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3']
  if (!count || wanted.some((n) => has[n] === undefined)) throw new Error(NOT_ONE)
  const [x, y, z, r, g, b, o, s0, s1, s2, w, i, j, k] = wanted.map((n) => has[n]!) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number]
  const s = room(count)
  await rows(file, end.index + end[0].length, each, count, (v, at, n) => {
    const f = (from: number) => v.getFloat32(at + from, true)
    s.at.set([f(x), f(y), f(z)], n * 3)
    s.size.set([Math.exp(f(s0)), Math.exp(f(s1)), Math.exp(f(s2))], n * 3)
    s.turn.set([f(i), f(j), f(k), f(w)], n * 4)
    const lit = (c: number) => byte((0.5 + 0.2820948 * c) * 255)
    s.paint.set([lit(f(r)), lit(f(g)), lit(f(b)), byte(255 / (1 + Math.exp(-f(o))))], n * 4)
  })
  return s
}

async function fromSplat(file: Blob): Promise<Splats> {
  if (!file.size || file.size % 32) throw new Error(NOT_ONE)
  const s = room(file.size / 32)
  await rows(file, 0, 32, s.count, (v, at, n) => {
    for (let a = 0; a < 3; a++) {
      s.at[n * 3 + a] = v.getFloat32(at + a * 4, true)
      s.size[n * 3 + a] = v.getFloat32(at + 12 + a * 4, true)
    }
    for (let a = 0; a < 4; a++) s.paint[n * 4 + a] = v.getUint8(at + 24 + a)
    const q = (a: number) => (v.getUint8(at + 28 + a) - 128) / 128
    s.turn.set([q(1), q(2), q(3), q(0)], n * 4)
  })
  return s
}

const SPZ = 0x5053474e

async function fromSpz(file: Blob): Promise<Splats> {
  let bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const { gunzipSync } = await import('fflate')
    try {
      bytes = gunzipSync(bytes)
    } catch {
      throw new Error(DAMAGED)
    }
  }
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 16 || v.getUint32(0, true) !== SPZ) throw new Error(NOT_ONE)
  const version = v.getUint32(4, true)
  if (version < 1 || version > 4) throw new Error('That SPZ is a newer kind than this can read. Export it as PLY instead.')
  const s = room(v.getUint32(8, true))
  const n = s.count
  const turns = version >= 3 ? 4 : 3
  const lengths = [n * (version === 1 ? 6 : 9), n, n * 3, n * 3, n * turns]
  const parts: Uint8Array[] = []
  if (version < 4) {
    let at = 16
    for (const l of lengths) parts.push(bytes.subarray(at, (at += l)))
  } else {
    if (bytes.length < 32) throw new Error(DAMAGED)
    // Each part packed on its own, with a list of how long each is before the first.
    const { decompress } = await import('fzstd')
    const list = v.getUint32(16, true)
    let at = list + bytes[15]! * 16
    if (bytes[15]! < 5 || at > bytes.length) throw new Error(DAMAGED)
    for (let i = 0; i < 5; i++) {
      const long = Number(v.getBigUint64(list + i * 16, true))
      try {
        parts.push(decompress(bytes.subarray(at, (at += long)), new Uint8Array(lengths[i]!)))
      } catch {
        throw new Error(DAMAGED)
      }
    }
  }
  if (parts.some((p, i) => p.length !== lengths[i])) throw new Error(DAMAGED)
  const [places, solid, colours, sizes, quats] = parts as [Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array]
  const one = 2 ** v.getUint8(13)
  const half = (h: number) => {
    const [sign, e, f] = [h >> 15 ? -1 : 1, (h >> 10) & 31, h & 1023]
    return e === 31 ? NaN : e ? sign * 2 ** (e - 15) * (1 + f / 1024) : sign * 2 ** -14 * (f / 1024)
  }
  for (let i = 0; i < n * 3; i++) {
    s.at[i] = version === 1 ? half(places[i * 2]! | (places[i * 2 + 1]! << 8)) : (((places[i * 3]! << 8) | (places[i * 3 + 1]! << 16) | (places[i * 3 + 2]! << 24)) >> 8) / one
    s.size[i] = Math.exp(sizes[i]! / 16 - 10)
  }
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) s.paint[i * 4 + a] = byte((0.5 + (0.2820948 * (colours[i * 3 + a]! / 255 - 0.5)) / 0.15) * 255)
    s.paint[i * 4 + 3] = solid[i]!
    const q = [0, 0, 0, 0]
    let left = 1
    if (turns === 3) {
      for (let a = 0; a < 3; a++) left -= (q[a] = quats[i * 3 + a]! / 127.5 - 1) ** 2
      q[3] = Math.sqrt(Math.max(0, left))
    } else {
      // The largest of the four is left out, and is whatever makes them one.
      let said = (quats[i * 4]! | (quats[i * 4 + 1]! << 8) | (quats[i * 4 + 2]! << 16) | (quats[i * 4 + 3]! << 24)) >>> 0
      const largest = said >>> 30
      for (let a = 3; a >= 0; a--) {
        if (a === largest) continue
        q[a] = (Math.SQRT1_2 * (said & 511)) / 511
        if ((said >>> 9) & 1) q[a] = -q[a]!
        left -= q[a]! ** 2
        said >>>= 10
      }
      q[largest] = Math.sqrt(Math.max(0, left))
    }
    s.turn.set(q, i * 4)
  }
  return s
}

/** The file read, before it's stood up: kept while someone finds which way is up. */
export async function readSplat(file: File): Promise<{ splats: Splats; up: Up }> {
  const kind = /\.([a-z]+)$/i.exec(file.name)?.[1]?.toLowerCase()
  const start = new Uint8Array(await file.slice(0, 4).arrayBuffer())
  const head = String.fromCharCode(...start)
  // By what's in it before its name, as a phone renames what it shares.
  if (head.startsWith('ply')) return { splats: await fromPly(file), up: '-y' }
  if (head === 'NGSP' || (start[0] === 0x1f && start[1] === 0x8b)) return { splats: await fromSpz(file), up: 'y' }
  if (kind === 'splat') return { splats: await fromSplat(file), up: '-y' }
  throw new Error(NOT_ONE)
}

/** Where a share of the way through the sorted numbers comes, so a few stray splats far off don't say where the middle is. */
function at(share: number, of: (i: number) => number, count: number): number {
  const step = Math.max(1, Math.floor(count / 20_000))
  const some: number[] = []
  for (let i = 0; i < count; i += step) some.push(of(i))
  some.sort((a, b) => a - b)
  return some[Math.min(some.length - 1, Math.floor(share * some.length))]!
}

/** The file that's kept: stood up as `up` says, round its middle, its floor at nothing. */
export function packSplat(s: Splats, up: Up): { file: ArrayBuffer; count: number; from: number; box: SplatBox } {
  // How much each is seen: how solid it is, over its two larger sides.
  const seen = new Float32Array(s.count)
  for (let i = 0; i < s.count; i++) {
    const [a, b, c] = [s.size[i * 3]!, s.size[i * 3 + 1]!, s.size[i * 3 + 2]!]
    const area = (a * b * c) / Math.min(a, b, c)
    const fine = Number.isFinite(s.at[i * 3]! + s.at[i * 3 + 1]! + s.at[i * 3 + 2]! + area)
    seen[i] = fine && s.paint[i * 4 + 3]! > 4 ? s.paint[i * 4 + 3]! * area : -1
  }
  const least = s.count > MOST ? Float32Array.from(seen).sort()[s.count - MOST]! : 0
  const kept: number[] = []
  for (let i = 0; i < s.count && kept.length < MOST; i++) if (seen[i]! >= Math.max(0, least)) kept.push(i)
  if (!kept.length) throw new Error(NOT_ONE)
  const [x, y, z] = [0, 1, 2].map((a) => (i: number) => s.at[kept[i]! * 3 + a]!) as [(i: number) => number, (i: number) => number, (i: number) => number]
  // Turned about x: not at all, half round, or a quarter.
  const stood: [(i: number) => number, (i: number) => number, (i: number) => number] = up === 'y' ? [x, y, z] : up === '-y' ? [x, (i) => -y(i), (i) => -z(i)] : [x, z, (i) => -y(i)]
  const [qx, qw] = up === 'y' ? [0, 1] : up === '-y' ? [1, 0] : [-Math.SQRT1_2, Math.SQRT1_2]
  const n = kept.length
  const middle = [(at(0.02, stood[0], n) + at(0.98, stood[0], n)) / 2, at(0.02, stood[1], n), (at(0.02, stood[2], n) + at(0.98, stood[2], n)) / 2]
  const low = [Infinity, Infinity, Infinity]
  const high = [-Infinity, -Infinity, -Infinity]
  // Reached to from the middle no further than thirty times the usual, or one stray would coarsen every place.
  const far = stood.map((f) => 30 * Math.max(0.5, at(0.98, f, n) - at(0.02, f, n)))
  for (let i = 0; i < n; i++)
    for (let a = 0; a < 3; a++) {
      const p = Math.max(-far[a]!, Math.min(far[a]!, stood[a]!(i) - middle[a]!))
      low[a] = Math.min(low[a]!, p)
      high[a] = Math.max(high[a]!, p)
    }
  const file = new ArrayBuffer(SPLAT_START + n * 16)
  const v = new DataView(file)
  new Uint8Array(file).set(new TextEncoder().encode(SPLAT_HEAD))
  v.setUint32(8, n, true)
  for (let a = 0; a < 3; a++) {
    v.setFloat32(16 + a * 4, low[a]!, true)
    v.setFloat32(28 + a * 4, high[a]!, true)
  }
  for (let i = 0; i < n; i++) {
    const k = kept[i]!
    const to = SPLAT_START + i * 16
    for (let a = 0; a < 3; a++) {
      const p = Math.max(low[a]!, Math.min(high[a]!, stood[a]!(i) - middle[a]!))
      v.setUint16(to + a * 2, Math.round(((p - low[a]!) / Math.max(1e-6, high[a]! - low[a]!)) * 65535), true)
    }
    const size = (a: number) => byte((Math.log(Math.max(1e-9, s.size[k * 3 + a]!)) + 10) * 16)
    v.setUint8(to + 6, size(0))
    v.setUint8(to + 7, size(1))
    for (let a = 0; a < 4; a++) v.setUint8(to + 8 + a, s.paint[k * 4 + a]!)
    v.setUint8(to + 12, size(2))
    const [bx, by, bz, bw] = [s.turn[k * 4]!, s.turn[k * 4 + 1]!, s.turn[k * 4 + 2]!, s.turn[k * 4 + 3]!]
    const q = [qw * bx + qx * bw, qw * by - qx * bz, qw * bz + qx * by, qw * bw - qx * bx]
    const long = Math.hypot(...q) || 1
    const sign = q[3]! < 0 ? -1 : 1
    for (let a = 0; a < 3; a++) v.setUint8(to + 13 + a, byte(((sign * q[a]!) / long) * 127 + 128))
  }
  return { file, count: n, from: s.count, box: { low: low as SplatBox['low'], high: high as SplatBox['high'] } }
}
