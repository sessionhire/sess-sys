import { PA_BOXES, arrayShape, sideHalves, type SpeakerArray } from './pa-arrays.ts'
import { SEATED_HEAD, riseAt } from './seats.ts'

/**
 * What line arrays sound like over the seats (ADR 0344): the sums behind "What the seats hear" on a job's layout, and
 * the angles worked out for an array.
 *
 * Every box is taken as a strip that moves air evenly from top to bottom, cut into short pieces. The level at a seat is
 * all the pieces added together with their timing, which is what makes boxes help or cancel each other. Side to side a
 * box is as wide as its maker says, and nothing more is known of it.
 *
 * Direct sound only: nothing comes back off a wall, a floor or a roof, nothing stands in the way, and no box has been
 * measured. It sets one seat against another and doesn't say how loud anything is. It has not yet been compared with a
 * real design, and whatever shows it says so.
 *
 * Metres, degrees and hertz. On the plan x is to the audience's right, z is towards the audience, and a turn is
 * anticlockwise seen from above with 0 facing the audience: a venue plan's own.
 */

/** Metres a second. */
const C = 343
const rad = Math.PI / 180
/** How much of a box's front moves air. */
const LIVE = 0.9
const sinc = (u: number) => (Math.abs(u) < 1e-4 ? 1 : Math.sin(u) / u)
const dB = (power: number) => 10 * Math.log10(power + 1e-30)

/** The air it's all worked out in: a hall, near enough. */
export interface Air {
  /** Degrees Celsius. */
  temp: number
  /** How humid, as a percentage. */
  rh: number
}
export const HEARD_AIR: Air = { temp: 20, rh: 50 }

/** What air takes out of sound, in dB a metre (ISO 9613-1). */
export function airLoss(f: number, temp = 20, rh = 50): number {
  const [T, T0, T01] = [temp + 273.15, 293.15, 273.16]
  const h = rh * 10 ** (-6.8346 * (T01 / T) ** 1.261 + 4.6151)
  const frO = 24 + (4.04e4 * h * (0.02 + h)) / (0.391 + h)
  const frN = (T / T0) ** -0.5 * (9 + 280 * h * Math.exp(-4.17 * ((T / T0) ** (-1 / 3) - 1)))
  return (
    8.686 *
    f *
    f *
    (1.84e-11 * (T / T0) ** 0.5 + (T / T0) ** -2.5 * ((0.01275 * Math.exp(-2239.1 / T)) / (frO + (f * f) / frO) + (0.1068 * Math.exp(-3352 / T)) / (frN + (f * f) / frN)))
  )
}

/** Tones spread evenly across a band, so one narrow cancellation doesn't decide the picture. */
export function tones(f: number, octaves = 1, n = 9): number[] {
  return Array.from({ length: n }, (_, i) => f * 2 ** (octaves * ((i + 0.5) / n - 0.5)))
}

/** One kind of box as the sums take it. */
interface Kind {
  /** Up its front, in metres. */
  h: number
  /** Radians one covers up and down by itself, for a constant curvature box; 0 for any other. */
  arc: number
  /** The angle to each side at which it's 6 dB down, to the left and the right of someone facing it, and how low each holds. */
  l: number
  r: number
  hl: number
  hr: number
}
/** One box where it is, seen from the side: the top of its front, out and up, and where it aims. */
export interface SoundBox extends Kind {
  x: number
  y: number
  /** Degrees below level. */
  a: number
  /** The cosine and sine of that: it aims along (c, -n), and its front runs down along (-n, -c). */
  c: number
  n: number
}

/** How wide a source has to be to hold a half angle at a frequency: the first place an even strip is 6 dB down. */
const SIX = 1.8955

/** Each box of an array as the sums take it, from the top. */
function kindsOf(a: Pick<SpeakerArray, 'box' | 'boxes' | 'side'>): Kind[] {
  const box = PA_BOXES[a.box]
  // Where its maker doesn't say how low the angle holds, it's as low as a source the cabinet's width can hold it.
  const hold = (half: number) => box.holds ?? ((SIX / Math.PI) * C) / (box.w * Math.sin(half * rad))
  return a.boxes.map((name) => {
    const v = box.versions.find((x) => x.name === name) ?? box.versions[0]
    const [l, r] = sideHalves(a, name)
    return { h: v.h, arc: (v.arc ?? 0) * rad, l, r, hl: hold(l), hr: hold(r) }
  })
}

/**
 * Boxes hung from the top with their front edges touching, each turned down by its joint more than the one above.
 * `first` is how far below level the top one aims, and `x`, `y` where the top of its front is. `angles` are what a
 * joint sets to; with none the boxes set it themselves, each joint half of the two boxes' own angles.
 */
function hang(kinds: readonly Kind[], angles: readonly number[] | null, first: number, splays: readonly number[], x = 0, y = 0): SoundBox[] {
  const out: SoundBox[] = []
  let a = first
  for (let i = 0; i < kinds.length; i++) {
    const k = kinds[i]!
    if (i) a += angles ? (splays[i - 1] ?? angles[0]!) : (kinds[i - 1]!.arc + k.arc) / 2 / rad
    const [c, n] = [Math.cos(a * rad), Math.sin(a * rad)]
    out.push({ x, y, a, c, n, h: k.h, arc: k.arc, l: k.l, r: k.r, hl: k.hl, hr: k.hr })
    x -= n * k.h
    y -= c * k.h
  }
  return out
}

/** How far a whole array turns from its top box to its bottom one. */
function turned(kinds: readonly Kind[], angles: readonly number[] | null, splays: readonly number[]): number {
  let total = 0
  for (let i = 1; i < kinds.length; i++) total += angles ? (splays[i - 1] ?? angles[0]!) : (kinds[i - 1]!.arc + kinds[i]!.arc) / 2 / rad
  return total
}

/**
 * The same chain standing on the ground: its bottom box aims up by `tilt`, the bottom of that box's front is `base` up
 * and nothing out, and each box above aims higher by the joint under it.
 */
function stand(kinds: readonly Kind[], angles: readonly number[] | null, base: number, tilt: number, splays: readonly number[]): SoundBox[] {
  const boxes = hang(kinds, angles, -tilt - turned(kinds, angles, splays), splays)
  const last = boxes.at(-1)!
  const [fx, fy] = [last.x - last.n * last.h, last.y - last.c * last.h]
  for (const b of boxes) {
    b.x -= fx
    b.y += base - fy
  }
  return boxes
}

/** An array's boxes as it's kept, from the top of its top box's front: hung or standing, as `arrayShape` draws it. */
export function soundBoxes(a: SpeakerArray, hung: boolean): SoundBox[] {
  const kinds = kindsOf(a)
  const { angles } = PA_BOXES[a.box]
  return hang(kinds, angles, hung ? a.tilt : -a.tilt - turned(kinds, angles, a.splays), a.splays)
}

/**
 * The boxes cut into pieces short enough that each is a simple strip even close up: five numbers a piece, where its
 * middle is (out, up), the way it faces (cosine, sine) and how long it is. A constant curvature box sends a curved
 * wave: its pieces sit on an arc and fan out across the box's own angle.
 */
function pieces(boxes: readonly SoundBox[], f: number): number[] {
  const out: number[] = []
  for (const b of boxes) {
    const live = b.h * LIVE
    let n = Math.max(1, Math.ceil(live / Math.min(0.12, (C / f) * 1.5)))
    if (b.arc) n = Math.max(n, Math.ceil(b.arc / rad / 2.5))
    const l = live / n
    // The part that moves air fans out the box's whole angle by itself.
    const R = b.arc ? live / 2 / Math.sin(b.arc / 2) : 0
    for (let i = 0; i < n; i++) {
      const t = (b.h - live) / 2 + l * (i + 0.5)
      if (!b.arc) {
        out.push(b.x - b.n * t, b.y - b.c * t, b.c, b.n, l)
        continue
      }
      const sin = (t - b.h / 2) / R
      const cos = Math.sqrt(1 - sin * sin)
      const off = R * (cos - Math.cos(b.arc / 2))
      out.push(b.x - b.n * t + b.c * off, b.y - b.c * t - b.n * off, b.c * cos - b.n * sin, b.n * cos + b.c * sin, l / cos)
    }
  }
  return out
}

/** How much of a box's sound goes forward only: none at the bottom, most of it higher up. */
const forward = (f: number) => Math.min(0.9, Math.max(0, Math.log2(f / 80) / 4))

/**
 * Power (not dB) at places on the line straight out from an array, averaged over the tones. `points` are out and up,
 * one after another, from the same place the boxes are given from.
 */
export function levelsAhead(boxes: readonly SoundBox[], points: ArrayLike<number>, freqs: readonly number[], air: Air | null = HEARD_AIR): Float64Array {
  const out = new Float64Array(points.length / 2)
  for (const f of freqs) {
    const p = pieces(boxes, f)
    const k = (2 * Math.PI * f) / C
    const al = air ? airLoss(f, air.temp, air.rh) / 8.686 : 0
    const bk = forward(f)
    for (let j = 0; j < out.length; j++) {
      const [px, py] = [points[j * 2]!, points[j * 2 + 1]!]
      let [re, im] = [0, 0]
      for (let i = 0; i < p.length; i += 5) {
        const [dx, dy] = [px - p[i]!, py - p[i + 1]!]
        const r = Math.max(0.1, Math.sqrt(dx * dx + dy * dy))
        const fwd = (dx * p[i + 2]! - dy * p[i + 3]!) / r
        const along = (dx * p[i + 3]! + dy * p[i + 2]!) / r
        const g = (p[i + 4]! * sinc((k * p[i + 4]! * along) / 2) * (1 - bk + bk * (0.5 + 0.5 * fwd)) * Math.exp(-al * r)) / r
        re += g * Math.cos(k * r)
        im -= g * Math.sin(k * r)
      }
      out[j]! += (re * re + im * im) / freqs.length
    }
  }
  return out
}

/**
 * The half angle at which a box is 6 dB down at a frequency, in degrees. At and above `hold` it is its maker's. Below
 * that it opens the way a source of fixed width does: the sine of the half angle grows as the frequency falls. Once the
 * level square to the side is less than 6 dB down the figure is past 90: the half angle the same curve would have.
 */
export function halfAngle(nominal: number, hold: number, f: number): number {
  const s = Math.sin(nominal * rad) * Math.max(1, hold / f)
  if (s <= 1) return Math.asin(s) / rad
  return 90 * Math.sqrt(6.0206 / (-20 * Math.log10(sinc(SIX / s))))
}

/** The quietest a box is taken to be to the side of where it aims: 24 dB down. */
const FLOOR = 10 ** (-24 / 20)
/**
 * How much quieter a box is to the side. `lat` is the sine of the angle off its own up and down plane, 0 straight ahead
 * and 1 square to the side: 6 dB down at the half angle, falling as the square of the angle, and never under the floor.
 */
export function sideGain(lat: number, half: number): number {
  const phi = Math.asin(Math.min(1, Math.abs(lat))) / rad
  return Math.max(FLOOR, 10 ** (-0.30103 * (phi / half) ** 2))
}

/**
 * A curved box seen from the side looks straighter, so its pieces add up better there than they do straight ahead. Its
 * maker's side to side angle is for the whole box, so each piece's share to the side is divided by how much better: in
 * the box's own level plane the level then follows the maker's angle and nothing else. Gives that share at STEPS + 1
 * cosines of the angle off the box's up and down plane, from square to the side to straight ahead. A straight box needs
 * none of it: its pieces add up the same from every side.
 */
const STEPS = 96
function straighter(b: SoundBox, p: readonly number[], k: number, share: (fwd: number) => number): Float64Array {
  const t = new Float64Array(STEPS + 1)
  for (let m = 0; m <= STEPS; m++) {
    const q = m / STEPS
    let [re, im] = [0, 0]
    for (let i = 0; i < p.length; i += 5) {
      // The piece against where the box aims.
      const cb = b.c * p[i + 2]! + b.n * p[i + 3]!
      const sb = b.c * p[i + 3]! - b.n * p[i + 2]!
      const g = (p[i + 4]! * sinc((k * p[i + 4]! * q * sb) / 2) * share(q * cb)) / share(q)
      const ph = k * q * (p[i]! * b.c - p[i + 1]! * b.n)
      re += g * Math.cos(ph)
      im += g * Math.sin(ph)
    }
    t[m] = Math.hypot(re, im)
  }
  const ahead = t[STEPS]!
  for (let m = 0; m <= STEPS; m++) t[m]! /= ahead
  return t
}

/** An array where it is in a room: its boxes from one place on the floor, that place, and the way it faces. */
export interface SoundArray {
  boxes: SoundBox[]
  x: number
  z: number
  turn: number
}

/**
 * Power (not dB) at places in the room, averaged over the tones. `points` are x, up and z, one after another.
 * Inside an array the pieces are added with their timing. Between arrays the powers are added, which is what a band of
 * sound and a head that moves average out to; with `together` every piece of every array is added with its timing,
 * which shows the stripes two arrays playing the same thing make.
 */
export function levelsAround(arrays: readonly SoundArray[], points: ArrayLike<number>, freqs: readonly number[], air: Air | null = HEARD_AIR, together = false): Float64Array {
  const n = points.length / 3
  const out = new Float64Array(n)
  for (const f of freqs) {
    const k = (2 * Math.PI * f) / C
    const al = air ? airLoss(f, air.temp, air.rh) / 8.686 : 0
    const bk = forward(f)
    const share = (fwd: number) => 1 - bk + bk * (0.5 + 0.5 * fwd)
    const re = together ? new Float64Array(n) : null
    const im = together ? new Float64Array(n) : null
    for (const A of arrays) {
      const [st, ct] = [Math.sin(A.turn * rad), Math.cos(A.turn * rad)]
      const parts = A.boxes.map((b) => {
        const p = pieces([b], f)
        return { p, l: halfAngle(b.l, b.hl, f), r: halfAngle(b.r, b.hr, f), s: b.arc ? straighter(b, p, k, share) : null }
      })
      for (let j = 0; j < n; j++) {
        const [X, Y, Z] = [points[j * 3]! - A.x, points[j * 3 + 1]!, points[j * 3 + 2]! - A.z]
        // Out along the way the array faces, and across it towards the audience's right.
        const [pu, pv] = [X * st + Z * ct, X * ct - Z * st]
        let [sr, si] = [0, 0]
        for (const part of parts) {
          const p = part.p
          for (let i = 0; i < p.length; i += 5) {
            const [dx, dy] = [pu - p[i]!, Y - p[i + 1]!]
            const r = Math.max(0.1, Math.sqrt(dx * dx + dy * dy + pv * pv))
            const fwd = (dx * p[i + 2]! - dy * p[i + 3]!) / r
            const along = (dx * p[i + 3]! + dy * p[i + 2]!) / r
            const lat = pv / r
            // The front and back share is the one straight ahead has, taken out again across the box so that out to
            // the side the level is its maker's angle and nothing else.
            const q = Math.sqrt(Math.max(0, 1 - lat * lat))
            let g = (p[i + 4]! * sinc((k * p[i + 4]! * along) / 2) * (share(fwd) / share(q)) * sideGain(lat, lat < 0 ? part.l : part.r) * Math.exp(-al * r)) / r
            if (part.s) {
              const at = q * STEPS
              const m = Math.min(STEPS - 1, Math.floor(at))
              g /= part.s[m]! + (part.s[m + 1]! - part.s[m]!) * (at - m)
            }
            sr += g * Math.cos(k * r)
            si -= g * Math.sin(k * r)
          }
        }
        if (re && im) {
          re[j]! += sr
          im[j]! += si
        } else out[j]! += (sr * sr + si * si) / freqs.length
      }
    }
    if (re && im) for (let j = 0; j < n; j++) out[j]! += (re[j]! * re[j]! + im[j]! * im[j]!) / freqs.length
  }
  return out
}

/**
 * A block of seats as the sums take it: its middle on the floor, how wide and deep, which way it's turned (0: its rows
 * run across the room and its front row is the one nearest the stage), its floor at the front row, and how much higher
 * the back row is.
 */
export interface SeatBlock {
  id: string
  name: string
  x: number
  z: number
  w: number
  d: number
  turn: number
  up: number
  rise: number
}

/** Ears over a block of seats, a place every `step` metres: x, up and z one after another, the front row first and each row from the audience's left. */
export function earsOver(block: Omit<SeatBlock, 'id' | 'name'>, step = 1): { points: number[]; nx: number; nz: number } {
  const [nx, nz] = [Math.max(1, Math.round(block.w / step)), Math.max(1, Math.round(block.d / step))]
  const [st, ct] = [Math.sin(block.turn * rad), Math.cos(block.turn * rad)]
  const points: number[] = []
  for (let iz = 0; iz < nz; iz++) {
    const along = (iz + 0.5) / nz
    const up = block.up + riseAt(block.rise, block.d, along) + SEATED_HEAD
    for (let ix = 0; ix < nx; ix++) {
      const [a, d] = [((ix + 0.5) / nx - 0.5) * block.w, (along - 0.5) * block.d]
      points.push(block.x + a * ct + d * st, up, block.z - a * st + d * ct)
    }
  }
  return { points, nx, nz }
}

/** An array as a job's layout has it: its middle on the floor, its lowest point over the floor and the way it faces. */
export interface PlacedArray {
  id: string
  name: string
  array: SpeakerArray
  hung: boolean
  x: number
  z: number
  up: number
  turn: number
}

/** A placed array for the sums: its boxes from its own middle on the floor, as it's drawn. */
export function soundArray(p: Omit<PlacedArray, 'id' | 'name'>): SoundArray {
  const first = arrayShape(p.array, p.hung).boxes[0]!
  const boxes = soundBoxes(p.array, p.hung)
  for (const b of boxes) {
    b.x += first.out
    b.y += first.up + p.up
  }
  return { boxes, x: p.x, z: p.z, turn: p.turn }
}

/** The bands the seats' level is shown in: low, where the length of the array decides; the middle; and high, where its angles do. */
export const HEARD_BANDS = [250, 1000, 4000] as const
export const bandSaid = (f: number) => (f >= 1000 ? `${f / 1000} kHz` : `${f} Hz`)
/** How many places at most the seats are worked out at: past that, each place stands for more of them. */
const MOST_PLACES = 4000

export interface HeardAsk {
  arrays: PlacedArray[]
  seats: SeatBlock[]
}
export interface HeardBlock {
  id: string
  /** Places across, from the audience's left, and deep, front row first. */
  nx: number
  nz: number
  /** By band, each place's level in dB against the loudest place of that band in any block: 0 or under. Front row first. */
  down: number[][]
}
export interface Heard {
  bands: number[]
  /** How far apart the places are, in metres, near enough. */
  step: number
  blocks: HeardBlock[]
  /** By band, how many dB apart the places are: all but the loudest and the quietest one in twenty, and all of them. */
  even: { most: number; all: number }[]
}

/** How uneven levels are: the middle nine in ten of them, in dB. */
export function spread(db: readonly number[]): number {
  if (!db.length) return 0
  const s = [...db].sort((a, b) => a - b)
  const q = (t: number) => s[Math.round(t * (s.length - 1))]!
  return q(0.95) - q(0.05)
}

const tenth = (n: number) => Math.round(n * 10) / 10

/**
 * What every seat hears from these arrays, band by band, against the loudest seat. The arrays are taken as playing the
 * same thing at the same level into every box, and their powers are added.
 */
export function heard(ask: HeardAsk, bands: readonly number[] = HEARD_BANDS): Heard {
  const area = ask.seats.reduce((sum, b) => sum + b.w * b.d, 0)
  const step = Math.max(1, Math.ceil(Math.sqrt(area / MOST_PLACES)))
  const over = ask.seats.map((b) => ({ id: b.id, ...earsOver(b, step) }))
  const points = over.flatMap((o) => o.points)
  const arrays = ask.arrays.map(soundArray)
  const blocks: HeardBlock[] = over.map((o) => ({ id: o.id, nx: o.nx, nz: o.nz, down: [] }))
  const even: Heard['even'] = []
  for (const f of bands) {
    const db = Array.from(arrays.length ? levelsAround(arrays, points, tones(f)) : new Float64Array(points.length / 3), dB)
    const top = db.reduce((a, b) => Math.max(a, b), -Infinity)
    let from = 0
    for (const b of blocks) {
      b.down.push(db.slice(from, from + b.nx * b.nz).map((v) => tenth(v - top)))
      from += b.nx * b.nz
    }
    even.push(db.length ? { most: tenth(spread(db)), all: tenth(top - db.reduce((a, b) => Math.min(a, b), Infinity)) } : { most: 0, all: 0 })
  }
  return { bands: [...bands], step, blocks, even }
}

/** Which place of a block's is over a spot on the floor, or none when the spot isn't in the block. */
export function placeAt(block: Pick<SeatBlock, 'x' | 'z' | 'w' | 'd' | 'turn'>, of: Pick<HeardBlock, 'nx' | 'nz'>, x: number, z: number): { ix: number; iz: number } | null {
  const [st, ct] = [Math.sin(block.turn * rad), Math.cos(block.turn * rad)]
  const [dx, dz] = [x - block.x, z - block.z]
  const [a, d] = [dx * ct - dz * st, dx * st + dz * ct]
  if (Math.abs(a) > block.w / 2 || Math.abs(d) > block.d / 2) return null
  return { ix: Math.min(of.nx - 1, Math.floor((a / block.w + 0.5) * of.nx)), iz: Math.min(of.nz - 1, Math.floor((d / block.d + 0.5) * of.nz)) }
}

/** A row of seats seen from the side of an array: how far out it is and how high its ears are. */
export type SeatRow = readonly [out: number, up: number]
/** The seats an array plays to, nearest first, as the angles are worked out for them: a row every metre, and every two for a first look. */
export interface SeatRows {
  fine: SeatRow[]
  rough: SeatRow[]
  /** One slope or one floor: the angles then only grow down the array. */
  level: boolean
}
type Row = SeatRow
type Rows = SeatRows

/**
 * The seats an array plays to, as a line seen from its side: those in front of it and inside the widest of its boxes'
 * cover, each row as far out as it is from the array and as high as its ears. Rows the same distance out and the same
 * height are one, whichever block they're in.
 */
function rowsFor(from: { x: number; z: number; turn: number }, halves: readonly [number, number], seats: readonly SeatBlock[], step: number): Row[] {
  const [st, ct] = [Math.sin(from.turn * rad), Math.cos(from.turn * rad)]
  const rows = new Map<string, { out: number; up: number; n: number }>()
  for (const block of seats) {
    const { points } = earsOver(block, 0.5)
    for (let i = 0; i < points.length; i += 3) {
      const [X, Z] = [points[i]! - from.x, points[i + 2]! - from.z]
      const [pu, pv] = [X * st + Z * ct, X * ct - Z * st]
      if (pu <= 0) continue
      const off = Math.atan2(pv, pu) / rad
      if (off < -halves[0] || off > halves[1]) continue
      const out = Math.hypot(pu, pv)
      const key = `${Math.floor(out / step)}/${Math.round(points[i + 1]! * 2)}`
      const row = rows.get(key) ?? { out: 0, up: 0, n: 0 }
      row.out += out
      row.up += points[i + 1]!
      row.n++
      rows.set(key, row)
    }
  }
  return [...rows.values()].map((r): Row => [r.out / r.n, r.up / r.n]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
}

/** Whether rows are all one floor or one slope: no step of a metre and a half between one row and the next out, steeper than seats are ever raked. */
const oneLevel = (rows: readonly Row[]) => rows.every((r, i) => !i || Math.abs(r[1] - rows[i - 1]![1]) < 1.5 || Math.abs(r[1] - rows[i - 1]![1]) < 0.7 * (r[0] - rows[i - 1]![0]))

/** How uneven the level is over rows, around 2 and 5 kHz: what the angles are judged by. It says nothing of how loud, which is what the rules on where the top and bottom boxes aim are for. */
const JUDGED = [2000, 5000]
interface Judged {
  points: number[]
  bands: number[][]
}
const judgedOver = (rows: readonly Row[], each: number): Judged => ({ points: rows.flatMap(([x, y]) => [x, y]), bands: JUDGED.map((f) => tones(f, 1, each)) })
function uneven(boxes: readonly SoundBox[], set: Judged): number {
  let t = 0
  for (const fs of set.bands) {
    const d = Array.from(levelsAhead(boxes, set.points, fs), dB)
    const m = d.reduce((a, c) => a + c, 0) / d.length
    t += d.reduce((a, c) => a + (c - m) ** 2, 0) / d.length
  }
  return t
}
/** How many degrees past the front row the bottom box aims: above zero, more than half of it fires in under the audience. */
function aimPast(boxes: readonly SoundBox[], front: Row): number {
  const b = boxes.at(-1)!
  return b.a - Math.atan2(b.y - front[1], front[0] - b.x) / rad
}
/**
 * Where an array aims against the rows in front of it, from where its boxes really are. `over`: degrees its top box
 * aims above the row it sees least far down. For a box that covers more than 10 degrees it is the top 10 of its cover
 * that count, so a wide box is judged like a narrow one sitting at its top edge. `past`: degrees its bottom box aims
 * below the nearest row.
 */
function aims(boxes: readonly SoundBox[], rows: readonly Row[]): { over: number; past: number } {
  const down = (b: SoundBox, s: Row) => Math.atan2(b.y - s[1], s[0] - b.x) / rad
  const top = boxes[0]!
  const shallow = rows.reduce((least, s) => Math.min(least, down(top, s)), Infinity)
  return { over: shallow - top.a + ((top.arc ? top.arc / rad : 10) - 10) / 2, past: aimPast(boxes, rows[0]!) }
}
/** As far over the last row, or under the front one, as an array may aim: past that it's playing to a wall or a floor. */
const SPARE = 2 + 1e-9

/**
 * Angles for a hung array: tries them until the level around 2 and 5 kHz is as even as it gets over the rows, using
 * only angles the box sets to. It looks roughly from several starting points, then finely from the best of them. The
 * starting points and the number of tries are fixed, so the same question gets the same answer on every device.
 *
 * - The top box never aims more than 2 degrees above the last row, to the half degree. Sound sent over the last heads
 *   only comes back off the wall, and with few boxes it is the cheap way to look even.
 * - Angles that shrink again further down are hard to rig and rarely right, so over one level of seats they only grow.
 * - With more boxes than the room needs, the evenest answer parks the spare ones aiming at the floor in front of the
 *   first row. Then it is worked out again with the bottom box held on the audience, unless the array hangs so low
 *   that even a straight one would overshoot.
 *
 * `top` is how high the top of the top box's front is, and the rows are given from there. Gives how far down the top box
 * aims and the angle at each joint.
 */
function hungAngles(kinds: readonly Kind[], A: readonly number[], top: number, rows: Rows, work = 900_000): { tilt: number; splays: number[] } {
  const { fine } = rows
  const count = kinds.length
  const sets = [judgedOver(rows.rough, 3), judgedOver(fine, 5)] as const
  // Inside here a tilt is how far up the top box aims, so less is further down.
  const build = (tilt: number, splays: readonly number[]) => hang(kinds, A, -tilt, splays, 0, top)
  const down = (p: Row, y: number) => Math.atan2(y - p[1], p[0]) / rad
  const lo = fine.reduce((least, s) => Math.min(least, down(s, top)), Infinity)
  const hi = fine.reduce((most, s) => Math.max(most, down(s, top - count * kinds[0]!.h)), -Infinity)
  const tilt0 = -Math.round(lo * 2) / 2
  const most = -Math.ceil((lo - 2) * 2) / 2
  const near = (v: number) => A.reduce((b, a, i) => (Math.abs(a - v) < Math.abs(A[b]! - v) ? i : b), 0)
  const ok = (ix: readonly number[]) => ix.every((v, i) => v >= 0 && v < A.length && (!rows.level || !i || v >= ix[i - 1]!))
  const score = (tilt: number, ix: readonly number[], set: Judged) => {
    const sp = ix.map((i) => A[i]!)
    let jumps = 0
    for (let i = 1; i < sp.length; i++) jumps += Math.max(0, sp[i - 1]! - sp[i]!) ** 2 + Math.max(0, sp[i]! - sp[i - 1]! - 4) ** 2 * 0.5
    return uneven(build(tilt, sp), set) + jumps * 0.15
  }
  const straight: number[] = Array(count - 1).fill(0)
  const low = (tilt: number, ix: readonly number[]) => aimPast(build(tilt, ix.map((i) => A[i]!)), fine[0]!) > SPARE
  // What a try costs grows with the boxes and the rows, so bigger questions get fewer tries and take about as long.
  const total = Math.max(0, hi - lo)
  const budget = work / (count * fine.length)
  interface At {
    tilt: number
    ix: number[]
    best: number
  }
  // keep: the bottom box has to stay on the audience as well.
  const search = (keep: boolean): At => {
    let spent = 0
    const from = keep && low(tilt0, straight) ? most : tilt0
    // Change one thing at a time for as long as it helps.
    const settle = (at: { tilt: number; ix: number[] }, set: Judged, cost: number, limit: number): At => {
      let { tilt, ix } = at
      let best = score(tilt, ix, set)
      for (let round = 0; round < 20 && spent < limit; round++) {
        let moved = false
        const tryIt = (t: number, c: number[]) => {
          if (!ok(c) || spent >= limit) return
          spent += cost
          if (t > most || (keep && low(t, c))) return
          const v = score(t, c, set)
          if (v < best - 1e-6) {
            best = v
            ix = c
            tilt = t
            moved = true
          }
        }
        for (const d of [0.5, -0.5]) tryIt(tilt + d, ix)
        for (let i = 0; i < ix.length; i++)
          for (const d of [1, -1, 2, -2]) {
            const c = [...ix]
            c[i]! += d
            tryIt(tilt, c)
            // The same total, shared differently between this joint and the two below.
            if (Math.abs(d) === 1)
              for (let j = i + 1; j < Math.min(ix.length, i + 3); j++) {
                const e = [...ix]
                e[i]! += d
                e[j]! -= d
                tryIt(tilt, e)
              }
          }
        if (!moved) break
      }
      return { tilt, ix, best }
    }
    const found: At[] = []
    for (const [power, share] of [
      [1.3, 1],
      [0.6, 1],
      [2.4, 1],
      [1.3, 0.75],
      [2, 1.25],
    ] as const) {
      const w = Array.from({ length: count - 1 }, (_, i) => (i + 1) ** power)
      const W = w.reduce((a, c) => a + c, 0)
      const ix = w.map((v) => near((total * share * v) / W)).sort((a, b) => a - b)
      // A start that overshoots gives angle back from the bottom.
      if (keep)
        while (ix.length && ix.at(-1)! > 0 && low(from, ix)) {
          ix[ix.length - 1]!--
          ix.sort((a, b) => a - b)
        }
      found.push(settle({ tilt: from, ix }, sets[0], 0.3, budget * 0.6))
    }
    found.sort((a, b) => a.best - b.best)
    let win: At | null = null
    // Finely from each rough answer, best first, for as long as the tries last. Two that came to the same angles are done once.
    const done = new Set<string>()
    for (const at of found) {
      const key = `${at.tilt}/${at.ix.join(' ')}`
      if (done.has(key) || (win && spent >= budget)) continue
      done.add(key)
      const r = settle(at, sets[1], 1, budget)
      if (!win || r.best < win.best - 1e-6) win = r
    }
    return win!
  }
  let win = search(false)
  if (low(win.tilt, win.ix) && !low(most, straight)) win = search(true)
  return { tilt: -win.tilt, splays: win.ix.map((i) => A[i]!) }
}

/**
 * How far down the top box of a hung array aims when its boxes set their own angles to each other, so the tilt is all
 * there is to find. It starts as high as the top box may go and only comes down. A tilt is out if the bottom box would
 * aim more than 2 degrees past the front row: of the rest the evenest wins, with cover that stops well short of the
 * front row counted against it.
 */
function hungTilt(kinds: readonly Kind[], top: number, rows: Rows): number {
  const { fine } = rows
  const set = judgedOver(fine, 5)
  const lo = fine.reduce((least, s) => Math.min(least, Math.atan2(top - s[1], s[0]) / rad), Infinity)
  const highest = -Math.ceil((lo - 2 + (kinds[0]!.arc / rad - 10) / 2) * 2) / 2
  const score = (tilt: number) => {
    const b = hang(kinds, null, -tilt, [], 0, top)
    const aim = aimPast(b, fine[0]!)
    const reach = aim + b.at(-1)!.arc / rad / 2
    return { tilt, out: Math.max(0, aim - 2), v: uneven(b, set) + Math.max(0, -5 - reach) ** 2 * 0.05 }
  }
  const better = (a: { out: number; v: number }, b: { out: number; v: number }) => a.out < b.out - 1e-6 || (a.out < b.out + 1e-6 && a.v < b.v - 1e-6)
  let at = score(highest)
  for (let i = 0; i < 40; i++) {
    const next = score(at.tilt - 0.5)
    if (!better(next, at)) break
    at = next
  }
  return -at.tilt
}

/** What a ground stack's angles couldn't keep to: nothing, its bottom box under the front row, its top box over the last one, or both. */
export type Forced = false | 'under' | 'over' | 'both'

/**
 * Angles for a ground stack: every set the box and its frame allow is tried, and the evenest around 2 and 5 kHz wins.
 * The rules are a hung array's, taken from where the boxes really are:
 * - only angles the box and its frame have, and angles that grow down the stack (the top box aims highest);
 * - the top box never aims more than 2 degrees over the last row;
 * - the bottom box never aims more than 2 degrees under the front row, where a base angle allows that without breaking
 *   the rule above. Where none does (a stack that sits lower than people's ears is the usual case) the highest base
 *   angle that still keeps the top box off the back wall is used: aiming into the floor in front is the other cheap way
 *   to look even.
 * If even the straightest stack at the lowest base angle sends the top box over the last row, that is what is given,
 * and it says so.
 *
 * `base` is how high the bottom of the bottom box's front is, and the rows are given from there. `tilts` are the base
 * angles to try.
 */
function stackAngles(kinds: readonly Kind[], A: readonly number[] | null, base: number, rows: Rows, tilts: readonly number[]): { tilt: number; splays: number[]; forced: Forced } {
  const { fine } = rows
  const count = kinds.length
  const sets = [judgedOver(rows.rough, 3), judgedOver(fine, 5)] as const
  const build = (tilt: number, splays: readonly number[]) => stand(kinds, A, base, tilt, splays)
  const says = (tilt: number, splays: number[]) => {
    const a = aims(build(tilt, splays), fine)
    const [over, under] = [a.over > SPARE, a.past > SPARE]
    return { tilt, splays, forced: (over && under ? 'both' : over ? 'over' : under ? 'under' : false) as Forced }
  }
  // The straightest stack turns least, so at each base angle it says whether any set there keeps the top box down.
  // Where the bottom box aims depends on the base angle alone.
  const straightest: number[] = A ? Array(count - 1).fill(A[0]) : []
  const can = tilts.map((t) => ({ t, ...aims(build(t, straightest), fine) })).filter((e) => e.over <= SPARE)
  if (!can.length) return says(Math.min(...tilts), straightest)
  const on = can.filter((e) => e.past <= SPARE)
  const use = on.length ? on : [can.reduce((a, b) => (b.past < a.past ? b : a))]
  const found: { tilt: number; splays: number[]; v: number }[] = []
  const offer = (tilt: number, splays: number[]) => found.push({ tilt, splays, v: uneven(build(tilt, splays), sets[0]) })
  for (const { t } of use) {
    if (!A) {
      offer(t, [])
      continue
    }
    // Every set of angles that grows down the stack, stopped as soon as the top box would be over the last row.
    const walk = (ix: number[]) => {
      if (ix.length === count - 1) return void offer(t, ix.map((i) => A[i]!))
      // Joints are chosen from the bottom up, so each new one is no bigger than the one under it.
      const most = ix.length ? ix[0]! : A.length - 1
      for (let i = 0; i <= most; i++) {
        const next = [i, ...ix]
        // The least the whole stack can now turn: the joints above this one at the smallest angle.
        const least = [...Array<number>(count - 1 - next.length).fill(A[0]!), ...next.map((c) => A[c]!)]
        if (aims(build(t, least), fine).over > SPARE) break
        walk(next)
      }
    }
    walk([])
  }
  // Finely, for the best of the rough answers.
  found.sort((a, b) => a.v - b.v)
  let win: { tilt: number; splays: number[]; v: number } | null = null
  for (const c of found.slice(0, 12)) {
    const v = uneven(build(c.tilt, c.splays), sets[1])
    if (!win || v < win.v - 1e-9) win = { ...c, v }
  }
  return says(win!.tilt, win!.splays)
}

/** The base angles tried for a stack whose frame's own weren't read: every half degree from 7 down to 7 up. */
const ANY_BASE = Array.from({ length: 29 }, (_, i) => -7 + i * 0.5)

/**
 * The angles for an array from the rows it plays to, seen from its side. `edge` is how high the edge that stays put is,
 * and the rows are given from it: the top of a hung one's top box, or the bottom of a stack's bottom box.
 */
export function anglesOver(array: SpeakerArray, hung: boolean, edge: number, rows: SeatRows): { array: SpeakerArray; forced: Forced } {
  const box = PA_BOXES[array.box]
  const kinds = kindsOf(array)
  if (!hung) {
    const got = stackAngles(kinds, box.angles, edge, rows, box.stack?.base ?? ANY_BASE)
    return { array: { ...array, tilt: got.tilt, splays: got.splays }, forced: got.forced }
  }
  const found: SpeakerArray = box.angles ? { ...array, ...hungAngles(kinds, box.angles, edge, rows) } : { ...array, tilt: hungTilt(kinds, edge, rows) }
  return { array: found, forced: aimPast(hang(kinds, box.angles, found.tilt, found.splays, 0, edge), rows.fine[0]!) > SPARE ? 'under' : false }
}

export interface AnglesAsk {
  array: PlacedArray
  seats: SeatBlock[]
}
export interface AnglesFound {
  /** The array with the angles found for it, or none when there are no seats in front of it to find them for. */
  array: SpeakerArray | null
  /** How many rows of seats, a metre apart, it was worked out over. */
  rows: number
  /** How far from it the nearest and the farthest of those seats are, in metres along the floor. */
  near: number
  far: number
  forced: Forced
}

/**
 * The angles that make an array as even as it gets over the seats in front of it: how far its top box tilts and the
 * angle at each joint when it hangs, or what its frame sets its bottom box to and the joints when it stands. Where it
 * is stays put: the top of a hung one's top box, and the bottom of a stack's bottom box.
 */
export function anglesFor({ array: placed, seats }: AnglesAsk): AnglesFound {
  const { edge, rows } = sideOn(placed, seats)
  const fine = rows(1)
  if (!fine.length) return { array: null, rows: 0, near: 0, far: 0, forced: false }
  return {
    ...anglesOver(placed.array, placed.hung, edge, { fine, rough: rows(2), level: oneLevel(fine) }),
    rows: fine.length,
    near: tenth(fine[0]![0]),
    far: tenth(fine.at(-1)![0]),
  }
}

/**
 * A placed array seen from its side, from the edge of it that stays put: the top of a hung one's top box's front, or
 * the bottom of a stack's bottom one's. Its boxes as they are now, with how far out and up they are from that edge's
 * place on the floor, how high the edge is, and the rows of seats in front of it.
 */
function sideOn(placed: PlacedArray, seats: readonly SeatBlock[]) {
  const kinds = kindsOf(placed.array)
  const now = soundArray(placed).boxes
  const last = now.at(-1)!
  const [out, edge] = placed.hung ? [now[0]!.x, now[0]!.y] : [last.x - last.n * last.h, last.y - last.c * last.h]
  const [st, ct] = [Math.sin(placed.turn * rad), Math.cos(placed.turn * rad)]
  const from = { x: placed.x + out * st, z: placed.z + out * ct, turn: placed.turn }
  const halves = [Math.max(...kinds.map((k) => k.l)), Math.max(...kinds.map((k) => k.r))] as const
  return { boxes: now.map((b) => ({ ...b, x: b.x - out })), edge, rows: (step: number) => rowsFor(from, halves, seats, step) }
}

export type AimsClear = 'over' | 'under' | 'none'
/**
 * Whether an array aims clear of every seat in front of it. 'over': even its bottom box aims above the farthest of
 * them. 'under': even its top box aims below the nearest, at the floor in front of the first row. 'none': no seat is
 * in front of it at all. What the seats get from it is then off the edge of its cover, where this sum knows least, and
 * how even they are says nothing of whether they're played to: that has to be said beside the figures.
 *
 * A seat counts as played to within half a box's own cover of where the box aims, and 2 degrees more to be sure. Up
 * and down a box covers about its biggest joint angle, which its maker sets so that two boxes just meet; a curved box
 * covers its own angle.
 */
export function aimsClear(placed: PlacedArray, seats: readonly SeatBlock[]): AimsClear | null {
  const { boxes, rows } = sideOn(placed, seats)
  const all = rows(1)
  if (!all.length) return 'none'
  const { angles } = PA_BOXES[placed.array.box]
  const cover = (b: SoundBox) => (b.arc ? b.arc / rad : angles ? Math.max(...angles) : 10) / 2 + 2
  const down = (b: SoundBox, s: Row) => Math.atan2(b.y - s[1], s[0] - b.x) / rad
  const [top, bottom] = [boxes[0]!, boxes.at(-1)!]
  if (all.every((s) => down(bottom, s) > bottom.a + cover(bottom))) return 'over'
  if (all.every((s) => down(top, s) < top.a - cover(top))) return 'under'
  return null
}
