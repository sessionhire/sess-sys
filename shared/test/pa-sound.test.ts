import { describe, expect, it } from 'vitest'
import { PA_BOXES, PA_BOX_KEYS, PA_SIDES, arrayShape, type PaBoxKey, type PaSideKey, type SpeakerArray } from '../src/pa-arrays.ts'
import {
  HEARD_BANDS,
  aimsClear,
  airLoss,
  anglesFor,
  anglesOver,
  bandSaid,
  earsOver,
  halfAngle,
  heard,
  levelsAhead,
  levelsAround,
  placeAt,
  sideGain,
  soundArray,
  soundBoxes,
  spread,
  tones,
  type PlacedArray,
  type SeatBlock,
  type SeatRow,
  type SoundBox,
} from '../src/pa-sound.ts'
import { riseAt, rowRise, seatRows } from '../src/seats.ts'

/** What line arrays sound like over the seats, and the angles worked out for one (ADR 0344). */

const rad = Math.PI / 180
const dB = (p: number) => 10 * Math.log10(p + 1e-30)
const SIX = 20 * Math.log10(2)
const THREE = 10 * Math.log10(2)
const bands = [125, 500, 2000, 8000].map((f) => tones(f, 1, 5))

const first = (key: PaBoxKey) => PA_BOXES[key].versions[0].name
const of = (box: PaBoxKey, splays: number[], tilt: number, more: Partial<SpeakerArray> = {}): SpeakerArray => ({
  box,
  boxes: Array.from({ length: PA_BOXES[box].angles ? splays.length + 1 : 1 }, () => first(box)),
  splays,
  tilt,
  ...more,
})
/** Boxes with the top of the top one's front `top` up. */
const hungAt = (a: SpeakerArray, top: number): SoundBox[] => soundBoxes(a, true).map((b) => ({ ...b, y: b.y + top }))
/** The same standing, the bottom of the bottom one's front `base` up and nothing out. */
function stoodAt(a: SpeakerArray, base: number): SoundBox[] {
  const boxes = soundBoxes(a, false)
  const last = boxes.at(-1)!
  const [fx, fy] = [last.x - last.n * last.h, last.y - last.c * last.h]
  return boxes.map((b) => ({ ...b, x: b.x - fx, y: b.y + base - fy }))
}
const one = (boxes: SoundBox[], x = 0, z = 0, turn = 0) => ({ boxes, x, z, turn })

// The arrays used all through.
const V8 = () => hungAt(of('V', [0, 1, 1, 2, 2, 8, 13], 8.5), 9)
const K2 = (side?: PaSideKey) => hungAt(of('K2', [0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 1, 1, 2, 5, 10], 8.5, side ? { side } : {}), 11)
const A10 = () => hungAt({ box: 'A10', boxes: ['A10 Focus', 'A10 Focus', 'A10 Wide'], splays: [], tilt: 10, side: '70' }, 7)
const seats: SeatRow[] = Array.from({ length: 37 }, (_, i) => [4 + i, 1.2])

describe('air', () => {
  it('takes more out of high sound than low, and more out of it when dry', () => {
    // ISO 9613-1 at 20 °C and 50%: about 4.7 dB a kilometre at 1 kHz and 100 at 8 kHz.
    expect(airLoss(1000) * 1000).toBeCloseTo(4.66, 1)
    expect(airLoss(8000) * 1000).toBeGreaterThan(90)
    expect(airLoss(8000) * 1000).toBeLessThan(125)
    expect(airLoss(4000, 20, 20)).toBeGreaterThan(airLoss(4000, 20, 50))
  })
  it('spreads tones evenly across a band', () => {
    const t = tones(1000)
    expect(t).toHaveLength(9)
    expect(t[4]).toBeCloseTo(1000, 9)
    expect(t[0]! * t[8]!).toBeCloseTo(1e6, 3)
    expect(t[8]! / t[0]!).toBeCloseTo(2 ** (8 / 9), 9)
  })
})

describe("an array's boxes for the sums", () => {
  it.each([
    ['hung', true, of('J', [0, 1, 2, 4, 7], 3)],
    ['standing', false, of('V', [0, 1, 2, 4, 7], 3.5)],
    ['constant curvature, hung', true, { box: 'A10', boxes: ['A10 Focus', 'A10 Wide', 'A10 Wide'], splays: [], tilt: -2 } as SpeakerArray],
    ['constant curvature, standing', false, { box: 'A10', boxes: ['A10 Focus', 'A10 Wide', 'A10 Wide'], splays: [], tilt: 5 } as SpeakerArray],
  ])('are where it is drawn: %s', (_, hung, a) => {
    const placed = soundArray({ array: a, hung, x: 3, z: -2, up: 4, turn: 30 })
    const { boxes } = arrayShape(a, hung)
    expect(placed).toMatchObject({ x: 3, z: -2, turn: 30 })
    placed.boxes.forEach((b, i) => {
      expect(b.x).toBeCloseTo(boxes[i]!.out, 9)
      expect(b.y).toBeCloseTo(boxes[i]!.up + 4, 9)
      expect(b.a).toBeCloseTo(boxes[i]!.aim, 9)
      expect(b.h).toBe(boxes[i]!.h)
      expect(b.arc / rad).toBeCloseTo(boxes[i]!.arc, 9)
    })
  })

  it('a stack stands where it is put, and is the same chain of boxes as a hung array', () => {
    const sp = [0, 1, 2, 4, 7]
    const b = stoodAt(of('V', sp, 3.5), 1.4)
    const bot = b.at(-1)!
    expect(bot.x - bot.n * bot.h).toBeCloseTo(0, 12)
    expect(bot.y - bot.c * bot.h).toBeCloseTo(1.4, 12)
    expect(-bot.a).toBeCloseTo(3.5, 12)
    expect(-b[0]!.a).toBeCloseTo(17.5, 12)
    for (let i = 1; i < b.length; i++) {
      expect(b[i]!.a - b[i - 1]!.a).toBeCloseTo(sp[i - 1]!, 12)
      expect(Math.hypot(b[i]!.x - b[i - 1]!.x, b[i]!.y - b[i - 1]!.y)).toBeCloseTo(0.31, 12)
    }
    // The same boxes hung from the same place sound the same.
    const h = hungAt(of('V', sp, -17.5), b[0]!.y)
    const shifted = seats.flatMap(([x, y]) => [x - b[0]!.x, y])
    let worst = 0
    for (const fs of bands) {
      const [s, g] = [levelsAhead(b, seats.flat(), fs), levelsAhead(h, shifted, fs)]
      for (let i = 0; i < s.length; i++) worst = Math.max(worst, Math.abs(dB(s[i]!) - dB(g[i]!)))
    }
    expect(worst).toBeLessThan(1e-9)
    // A Focus over two Wide turns 20° then 30°.
    const a = stoodAt({ box: 'A10', boxes: ['A10 Focus', 'A10 Wide', 'A10 Wide'], splays: [], tilt: 5 }, 1)
    expect(-a.at(-1)!.a).toBeCloseTo(5, 12)
    expect(-a[0]!.a).toBeCloseTo(55, 12)
  })

  it('cover as wide as the cabinet says, or as the box is set', () => {
    expect(soundBoxes({ box: 'J', boxes: ['J8', 'J12'], splays: [0], tilt: 0 }, true).map((b) => [b.l, b.r, b.hl])).toEqual([
      [40, 40, 250],
      [60, 60, 250],
    ])
    expect(soundBoxes(of('K2', [], 0), true)[0]).toMatchObject({ l: 55, r: 55 })
    expect(soundBoxes(of('K2', [], 0, { side: '90L' }), true)[0]).toMatchObject({ l: 55, r: 35 })
    expect(soundBoxes(of('KARA2', [], 0, { side: '70' }), true)[0]).toMatchObject({ l: 35, r: 35 })
    // No word from its maker on how low the angle holds: as low as a source the cabinet's width can hold it.
    const t10 = soundBoxes(of('T10', [], 0), true)[0]!
    expect(t10.hl).toBeCloseTo(((1.8955 / Math.PI) * 343) / (0.47 * Math.sin(52.5 * rad)), 9)
  })
})

describe('the level at a seat', () => {
  it('straight out from one array is the same worked out in the room as from the side', () => {
    let worst = 0
    for (const make of [V8, K2, A10])
      for (const fs of bands) {
        const b = make()
        const two = levelsAhead(b, seats.flat(), fs)
        const three = levelsAround([one(b)], seats.flatMap(([x, y]) => [0, y, x]), fs)
        for (let i = 0; i < two.length; i++) worst = Math.max(worst, Math.abs(dB(two[i]!) - dB(three[i]!)))
      }
    expect(worst).toBeLessThan(1e-9)
  })

  it('is the same when the array and the seats are moved and turned together', () => {
    const pts: number[] = []
    for (let x = -12; x <= 12; x += 3) for (let z = 3; z <= 40; z += 4) pts.push(x, 1.2 + z * 0.05, z)
    const b = V8()
    const at = levelsAround([one(b)], pts, bands[2]!)
    let worst = 0
    for (const [ox, oz, turn] of [
      [5, -3, 30],
      [-14, 22, -75],
      [0, 0, 180],
      [3, 3, 247],
    ] as const) {
      const [st, ct] = [Math.sin(turn * rad), Math.cos(turn * rad)]
      const moved: number[] = []
      for (let i = 0; i < pts.length; i += 3) moved.push(ox + pts[i]! * ct + pts[i + 2]! * st, pts[i + 1]!, oz - pts[i]! * st + pts[i + 2]! * ct)
      const got = levelsAround([one(b, ox, oz, turn)], moved, bands[2]!)
      for (let i = 0; i < at.length; i++) worst = Math.max(worst, Math.abs(dB(at[i]!) - dB(got[i]!)))
    }
    expect(worst).toBeLessThan(1e-9)
  })

  /** How much quieter one box is a far way off at an angle to the side, in its own level plane, than straight ahead. */
  const toTheSide = (a: SpeakerArray, f: number, deg: number) => {
    const b = soundBoxes(a, true)
    const e = b[0]!
    const [far, mx, my] = [400, e.x - (e.n * e.h) / 2, e.y - (e.c * e.h) / 2]
    const at = (d: number) => dB(levelsAround([one(b)], [far * Math.sin(d * rad), my - far * Math.cos(d * rad) * e.n, mx + far * Math.cos(d * rad) * e.c], [f], null)[0]!)
    return at(deg) - at(0)
  }

  it("is 6 dB down at its maker's angle to each side, for every box and every setting", () => {
    let [worst, n] = [0, 0]
    for (const key of PA_BOX_KEYS) {
      const box = PA_BOXES[key]
      for (const version of box.versions)
        for (const side of box.sides ?? [undefined])
          for (const tilt of [0, -12])
            for (const f of [1000, 2000, 4000, 8000, 11000]) {
              const a: SpeakerArray = { box: key, boxes: [version.name], splays: [], tilt, ...(side ? { side } : {}) }
              const [l, r] = side ? PA_SIDES[side].halves : [version.wide! / 2, version.wide! / 2]
              worst = Math.max(worst, Math.abs(toTheSide(a, f, -l) + SIX), Math.abs(toTheSide(a, f, r) + SIX))
              n += 2
            }
    }
    expect(n).toBe(560)
    expect(worst).toBeLessThan(0.02)
  })

  it('tells the wide side of an uneven setting from the narrow one, on the side it says', () => {
    const wideRight = of('K2', [], 0, { side: '90R' })
    // Facing the array, to the right is the audience's right: more x.
    expect(toTheSide(wideRight, 4000, 35) - toTheSide(wideRight, 4000, -35)).toBeGreaterThan(3)
    const wideLeft = of('K2', [], 0, { side: '90L' })
    expect(toTheSide(wideLeft, 4000, -35) - toTheSide(wideLeft, 4000, 35)).toBeGreaterThan(3)
  })

  it('falls away beside a box and behind it, and never under its floor', () => {
    expect(toTheSide(of('V', [], 0), 4000, 90)).toBeLessThanOrEqual(-23.9)
    expect(toTheSide(of('V', [], 0), 4000, 180)).toBeLessThan(-15)
    expect(sideGain(0, 40)).toBe(1)
    expect(20 * Math.log10(sideGain(Math.sin(40 * rad), 40))).toBeCloseTo(-6.02, 2)
    expect(20 * Math.log10(sideGain(1, 20))).toBeCloseTo(-24, 9)
  })

  it('opens as the frequency falls below where the maker says the angle holds', () => {
    let last = 0
    for (let f = 16000; f >= 40; f /= 1.02) {
      const h = halfAngle(40, 250, f)
      expect(h).toBeGreaterThanOrEqual(last - 1e-9)
      last = h
    }
    expect(halfAngle(40, 250, 250)).toBeCloseTo(40, 9)
    expect(Math.abs(halfAngle(40, 250, 249.9) - 40)).toBeLessThan(0.05)
    // A V8 at 63 Hz is nearly as loud square to the side as straight ahead.
    const b = soundBoxes(of('V', [], 0), true)
    const lv = (f: number, a: number) => dB(levelsAround([one(b)], [200 * Math.sin(a * rad), -0.155, 200 * Math.cos(a * rad)], [f], null)[0]!)
    expect(lv(63, 90) - lv(63, 0)).toBeGreaterThan(-1.5)
    expect(lv(500, 90) - lv(500, 0)).toBeLessThan(-23)
  })

  it('from two arrays is 3 dB over one where their powers add, and 6 with their timing', () => {
    const [left, right] = [one(V8(), -6), one(V8(), 6)]
    const mid: number[] = []
    for (let z = 5; z <= 35; z += 5) mid.push(0, 1.2, z)
    const [alone, both, timed] = [levelsAround([left], mid, bands[2]!), levelsAround([left, right], mid, bands[2]!), levelsAround([left, right], mid, bands[2]!, undefined, true)]
    for (let i = 0; i < alone.length; i++) {
      expect(dB(both[i]!) - dB(alone[i]!)).toBeCloseTo(THREE, 9)
      expect(dB(timed[i]!) - dB(alone[i]!)).toBeCloseTo(SIX, 9)
    }
    // A room that is the same left and right gives the same levels left and right.
    const [pts, mirrored]: number[][] = [[], []]
    for (let x = 1; x <= 13; x += 2)
      for (let z = 4; z <= 34; z += 3) {
        pts!.push(x, 1.2, z)
        mirrored!.push(-x, 1.2, z)
      }
    const [p, q] = [levelsAround([left, right], pts!, bands[2]!), levelsAround([left, right], mirrored!, bands[2]!)]
    for (let i = 0; i < p.length; i++) expect(dB(p[i]!)).toBeCloseTo(dB(q[i]!), 9)
  })

  it('over a whole floor, timing between two arrays moves sound about but adds none', () => {
    const [left, right] = [one(V8(), -6), one(V8(), 6)]
    const area = earsOver({ x: 0, z: 20, w: 20, d: 30, turn: 0, up: 0, rise: 0 }, 1).points
    for (const f of [500, 2000]) {
      const fs = tones(f)
      const [powers, timed] = [levelsAround([left, right], area, fs), levelsAround([left, right], area, fs, undefined, true)]
      const sum = (a: Float64Array) => a.reduce((x, y) => x + y, 0)
      expect(Math.abs(dB(sum(timed)) - dB(sum(powers)))).toBeLessThan(1)
    }
  })

  it('agrees with the long way round: each box as 400 points, every one at its own true distance in the room', () => {
    const pts: number[] = []
    for (let x = -16; x <= 16; x += 4) for (let z = 4; z <= 40; z += 6) pts.push(x, 1.2 + (z > 20 ? (z - 20) * 0.2 : 0), z)
    let worst = 0
    for (const boxes of [V8(), K2('90R')])
      for (const f of [500, 2000, 8000]) {
        const arr = one(boxes, 3, -1, 20)
        const [st, ct] = [Math.sin(20 * rad), Math.cos(20 * rad)]
        const [k, al, bk, N] = [(2 * Math.PI * f) / 343, airLoss(f) / 8.686, Math.min(0.9, Math.max(0, Math.log2(f / 80) / 4)), 400]
        const share = (v: number) => 1 - bk + bk * (0.5 + 0.5 * v)
        const long: number[] = []
        for (let j = 0; j < pts.length; j += 3) {
          const [X, Y, Z] = [pts[j]! - arr.x, pts[j + 1]!, pts[j + 2]! - arr.z]
          const [pu, pv] = [X * st + Z * ct, X * ct - Z * st]
          let [re, im] = [0, 0]
          for (const b of boxes) {
            const [hl, hr, live] = [halfAngle(b.l, b.hl, f), halfAngle(b.r, b.hr, f), b.h * 0.9]
            for (let m = 0; m < N; m++) {
              const t = (b.h - live) / 2 + ((m + 0.5) / N) * live
              const [dx, dy] = [pu - (b.x - b.n * t), Y - (b.y - b.c * t)]
              const r = Math.sqrt(dx * dx + dy * dy + pv * pv)
              const [fwd, lat] = [(dx * b.c - dy * b.n) / r, pv / r]
              const g = ((live / N) * (share(fwd) / share(Math.sqrt(Math.max(0, 1 - lat * lat)))) * sideGain(lat, lat < 0 ? hl : hr) * Math.exp(-al * r)) / r
              re += g * Math.cos(k * r)
              im -= g * Math.sin(k * r)
            }
          }
          long.push(dB(re * re + im * im))
        }
        const ours = Array.from(levelsAround([arr], pts, [f]), dB)
        const top = Math.max(...long)
        const miss = long.flatMap((v, i) => (v > top - 25 ? [Math.abs(v - ours[i]!)] : [])).sort((a, b) => a - b)
        worst = Math.max(worst, miss[Math.floor(miss.length * 0.95)]!)
      }
    expect(worst).toBeLessThan(0.5)
  })
})

describe('seats', () => {
  it('are in rows 0.9 m deep, each a step higher where the block rises towards the back', () => {
    expect(seatRows(6)).toBe(6)
    expect(seatRows(0.5)).toBe(1)
    expect([0, 1, 2, 3].map((r) => rowRise(1.5, 4, r))).toEqual([0, 0.5, 1, 1.5])
    expect(rowRise(1.5, 1, 0)).toBe(0)
    expect(rowRise(0, 4, 3)).toBe(0)
    // A place in a block is on the row it's in.
    expect(riseAt(1.5, 3.6, 0.1)).toBe(0)
    expect(riseAt(1.5, 3.6, 0.3)).toBe(0.5)
    expect(riseAt(1.5, 3.6, 0.99)).toBe(1.5)
    expect(riseAt(1.5, 3.6, 1)).toBe(1.5)
  })

  it('have ears over them, front row first and each row from the audience’s left', () => {
    const flat = earsOver({ x: 0, z: 20, w: 20, d: 30, turn: 0, up: 0, rise: 0 }, 1)
    expect([flat.nx, flat.nz, flat.points.length]).toEqual([20, 30, 1800])
    expect(flat.points.slice(0, 3)).toEqual([-9.5, 1.2, 5.5])
    expect(flat.points.slice(-3)).toEqual([9.5, 1.2, 34.5])
    // Raked 6 m over its 33 rows, on a floor half a metre up: the back row's ears are 6 m over the front row's.
    const raked = earsOver({ x: 0, z: 20, w: 20, d: 30, turn: 0, up: 0.5, rise: 6 }, 1)
    expect(raked.points[1]).toBeCloseTo(1.7, 9)
    expect(raked.points.at(-2)).toBeCloseTo(7.7, 9)
    // Turned a quarter turn anticlockwise from above, its front row is to the audience's left of its middle.
    const turned = earsOver({ x: 0, z: 0, w: 2, d: 4, turn: 90, up: 0, rise: 0 }, 2)
    expect(turned.points.map((v) => Math.round(v * 1000) / 1000 + 0)).toEqual([-1, 1.2, 0, 1, 1.2, 0])
  })

  it('know which place is over a spot on the floor', () => {
    const block = { x: 2, z: 10, w: 8, d: 6, turn: 0 }
    const of = { nx: 8, nz: 6 }
    expect(placeAt(block, of, -1.9, 7.1)).toEqual({ ix: 0, iz: 0 })
    expect(placeAt(block, of, 5.99, 12.99)).toEqual({ ix: 7, iz: 5 })
    expect(placeAt(block, of, 6.1, 10)).toBeNull()
    expect(placeAt(block, of, 2, 13.1)).toBeNull()
    // The same place as the ears are over, whichever way the block is turned.
    const turned = { x: 2, z: 10, w: 8, d: 6, turn: 40, up: 0, rise: 0 }
    const { points, nx } = earsOver(turned, 1)
    for (const n of [0, 5, 17, 47]) expect(placeAt(turned, of, points[n * 3]!, points[n * 3 + 2]!)).toEqual({ ix: n % nx, iz: Math.floor(n / nx) })
  })
})

const stalls: SeatBlock = { id: 's', name: 'Stalls', x: 0, z: 16.5, w: 20, d: 27, turn: 0, up: 0, rise: 0 }
const hang = (more: Partial<PlacedArray> = {}): PlacedArray => ({ id: 'l', name: 'PA left', array: of('J', [1, 1, 2, 2, 6, 7, 7], 11), hung: true, x: -6, z: 0, up: 5.3, turn: 0, ...more })

describe('what the seats hear', () => {
  it('is each place against the loudest, band by band', () => {
    const got = heard({ arrays: [hang(), hang({ id: 'r', name: 'PA right', x: 6 })], seats: [stalls, { ...stalls, id: 'b', name: 'Balcony', z: 30, d: 9, up: 4, rise: 3 }] })
    expect(got.bands).toEqual([250, 1000, 4000])
    expect(got.step).toBe(1)
    expect(got.blocks.map((b) => [b.id, b.nx, b.nz, b.down.length, b.down[0]!.length])).toEqual([
      ['s', 20, 27, 3, 540],
      ['b', 20, 9, 3, 180],
    ])
    for (const [band] of got.bands.entries()) {
      const all = got.blocks.flatMap((b) => b.down[band]!)
      expect(Math.max(...all)).toBe(0)
      expect(Math.min(...all)).toBeLessThan(-3)
      expect(Math.min(...all)).toBeGreaterThan(-40)
      expect(got.even[band]!.all).toBeCloseTo(-Math.min(...all), 9)
      // Worked out before each figure is rounded to a tenth.
      expect(Math.abs(got.even[band]!.most - spread(all))).toBeLessThan(0.11)
      expect(got.even[band]!.most).toBeLessThanOrEqual(got.even[band]!.all)
    }
    // A left and a right the same: the room is the same on both sides.
    const row = got.blocks[0]!.down[2]!.slice(200, 220)
    expect(row).toEqual([...row].reverse())
    // Every figure is to a tenth of a dB.
    expect(got.blocks[0]!.down[1]!.every((v) => Math.abs(v * 10 - Math.round(v * 10)) < 1e-9)).toBe(true)
  })

  it('says nothing is heard where there is nothing to hear from, or no one to hear it', () => {
    expect(heard({ arrays: [], seats: [stalls] }).even).toEqual([0, 0, 0].map(() => ({ most: 0, all: 0 })))
    expect(heard({ arrays: [], seats: [stalls] }).blocks[0]!.down[0]!.every((v) => v === 0)).toBe(true)
    expect(heard({ arrays: [hang()], seats: [] })).toEqual({ bands: [250, 1000, 4000], step: 1, blocks: [], even: [0, 0, 0].map(() => ({ most: 0, all: 0 })) })
  })

  it('works a big room out at fewer places, each standing for more seats', () => {
    const arena = heard({ arrays: [hang()], seats: [{ ...stalls, w: 90, d: 90 }] }, [1000])
    expect([arena.step, arena.blocks[0]!.nx, arena.blocks[0]!.nz]).toEqual([2, 45, 45])
  })

  it('is quieter at the back than under a hang that only aims at the front', () => {
    const short = heard({ arrays: [hang({ array: of('J', [0, 0, 0], 25), x: 0 })], seats: [stalls] }, [4000])
    const { nx, nz, down } = short.blocks[0]!
    const rowMiddle = (iz: number) => down[0]![iz * nx + nx / 2]!
    expect(rowMiddle(nz - 1)).toBeLessThan(rowMiddle(4) - 6)
  })

  it('names its bands as crew say them', () => {
    expect(HEARD_BANDS.map(bandSaid)).toEqual(['250 Hz', '1 kHz', '4 kHz'])
  })

  it('counts how far apart nine in ten are', () => {
    expect(spread([])).toBe(0)
    expect(spread([-3])).toBe(0)
    expect(spread(Array.from({ length: 101 }, (_, i) => -i / 10))).toBeCloseTo(9, 9)
  })
})

/** A room seen from the side as the sketch these sums came from gave one: a floor that may rise, and a balcony. */
interface Room {
  first: number
  last: number
  ear: number
  rake: number
  rakeFrom: number
  balcony?: { first: number; last: number; height: number; rake: number }
}
function audience(room: Room, step: number): SeatRow[] {
  const at: SeatRow[] = []
  for (let x = room.first; x <= room.last + 1e-6; x += step) at.push([x, Math.max(0, x - room.rakeFrom) * Math.tan(room.rake * rad) + room.ear])
  const b = room.balcony
  if (b) for (let x = b.first; x <= b.last + 1e-6; x += step) at.push([x, b.height + (x - b.first) * Math.tan(b.rake * rad) + room.ear])
  return at
}
const rowsOf = (room: Room) => ({ fine: audience(room, 1), rough: audience(room, 2), level: !room.balcony })
const straight = (box: PaBoxKey, count: number): SpeakerArray => ({ box, boxes: Array(count).fill(first(box)), splays: PA_BOXES[box].angles ? Array(count - 1).fill(PA_BOXES[box].angles![0]) : [], tilt: 0 })

const flat: Room = { first: 3, last: 30, ear: 1.2, rake: 0, rakeFrom: 6 }
const raked: Room = { first: 5, last: 45, ear: 1.7, rake: 6, rakeFrom: 10 }
const steep: Room = { first: 4, last: 22, ear: 1.2, rake: 14, rakeFrom: 6 }
const balcony: Room = { first: 4, last: 28, ear: 1.2, rake: 4, rakeFrom: 8, balcony: { first: 18, last: 30, height: 5, rake: 20 } }
const near: Room = { first: 3, last: 15, ear: 1.2, rake: 0, rakeFrom: 6 }
const mid: Room = { first: 3, last: 25, ear: 1.2, rake: 8, rakeFrom: 6 }
const far: Room = { first: 3, last: 40, ear: 1.7, rake: 16, rakeFrom: 6 }

describe('the angles worked out for an array', () => {
  // Each answer is the one the sketch these sums were first written as gave to the same question (30 December 2026).
  it.each([
    ['J', 8, 8, flat, 11, [1, 1, 2, 2, 6, 7, 7]],
    ['V', 12, 11, raked, 5.5, [0, 1, 1, 1, 1, 2, 2, 3, 6, 10, 14]],
    ['Y', 6, 7, steep, 3, [1, 5, 5, 10, 14]],
    ['K2', 8, 9, balcony, -3, [0.25, 5, 5, 4, 5, 10, 10]],
    ['KARA2', 6, 6, flat, 8, [0, 1, 3, 7.5, 10]],
    ['T10', 6, 3.5, flat, 2.5, [0, 0, 0, 2, 4]],
    ['J', 1, 6, flat, 7.5, []],
  ] as const)('hung: %s x%i with its top %s m up', (box, count, top, room, tilt, splays) => {
    const got = anglesOver(straight(box, count), true, top, rowsOf(room))
    expect([got.array.tilt, got.array.splays]).toEqual([tilt, splays])
    expect(got.array.boxes).toHaveLength(count)
  })

  it.each([
    [['A10 Focus', 'A10 Focus', 'A10 Wide'], 5, flat, 5.5],
    [['A10 Focus', 'A10 Focus', 'A10 Focus', 'A10 Wide'], 6, steep, 0.5],
  ] as const)('hung, boxes that set their own angles: only the tilt is found, and the boxes stay as they are: %j', (boxes, top, room, tilt) => {
    const got = anglesOver({ box: 'A10', boxes: [...boxes], splays: [], tilt: 0, side: '70' }, true, top, rowsOf(room))
    expect(got.array).toEqual({ box: 'A10', boxes: [...boxes], splays: [], tilt, side: '70' })
  })

  it.each([
    ['J', 4, 1.2, near, -3, [0, 0, 0], 'over'],
    ['V', 4, 1.2, mid, 3.5, [0, 0, 1], false],
    ['V', 8, 2, far, 3.5, [0, 0, 0, 1, 1, 1, 5], false],
    ['Y', 6, 0.4, mid, 3.5, [0, 0, 0, 0, 2], 'under'],
    ['KARA2', 6, 2, far, 6, [0, 0, 1, 1, 5], false],
    ['Q1', 4, 1.2, near, -3, [0, 0, 0], false],
    ['T10', 6, 2, mid, -6.5, [0, 0, 1, 2, 7], false],
    ['J', 6, 0.4, near, -3, [0, 0, 0, 0, 0], 'both'],
  ] as const)('standing: %s x%i with its bottom %s m up', (box, count, base, room, tilt, splays, forced) => {
    const got = anglesOver(straight(box, count), false, base, rowsOf(room))
    expect([got.array.tilt, got.array.splays, got.forced]).toEqual([tilt, splays, forced])
  })

  it('keep a stack to its rules in every room tried', () => {
    const rooms: Room[] = []
    for (const last of [15, 40]) for (const rake of [0, 16]) rooms.push({ first: 3, last, ear: 1.2, rake, rakeFrom: 6 })
    const aims = (b: SoundBox[], rows: SeatRow[]) => {
      const down = (x: SoundBox, s: SeatRow) => Math.atan2(x.y - s[1], s[0] - x.x) / rad
      const [top, bot] = [b[0]!, b.at(-1)!]
      return { over: Math.min(...rows.map((s) => down(top, s))) - top.a + ((top.arc ? top.arc / rad : 10) - 10) / 2, past: bot.a - down(bot, rows[0]!) }
    }
    const bad: string[] = []
    let [n, kept, under, over] = [0, 0, 0, 0]
    for (const key of ['J', 'V', 'Q1', 'T10', 'KARA2', 'A10'] as const) {
      const box = PA_BOXES[key]
      const tilts = box.stack?.base ?? Array.from({ length: 29 }, (_, i) => -7 + i * 0.5)
      for (const count of [2, 5])
        for (const base of [0.4, 2])
          for (const room of rooms) {
            const rows = rowsOf(room)
            const r = anglesOver(straight(key, count), false, base, rows)
            const a = aims(stoodAt(r.array, base), rows.fine)
            const why: string[] = []
            n++
            if (!r.array.splays.every((s) => box.angles!.includes(s))) why.push('an angle the box does not have')
            if (!r.array.splays.every((s, i, all) => !i || s >= all[i - 1]!)) why.push('angles do not grow down the stack')
            if (!tilts.includes(r.array.tilt)) why.push('a base angle the frame does not have')
            const is = a.over > 2 + 1e-9 ? (a.past > 2 + 1e-9 ? 'both' : 'over') : a.past > 2 + 1e-9 ? 'under' : false
            if (r.forced !== is) why.push(`says ${r.forced}, is ${is}`)
            // What each base angle could do, from the straightest stack: it turns least.
            const can = tilts.map((t) => aims(stoodAt({ ...straight(key, count), tilt: t }, base), rows.fine)).filter((e) => e.over <= 2 + 1e-9)
            if (!can.length) {
              over++
              if (r.array.tilt !== Math.min(...tilts) || r.array.splays.some((s) => s !== box.angles![0])) why.push('nothing keeps the top box down, and this is not the straightest stack at the lowest base angle')
            } else {
              if (a.over > 2 + 1e-6) why.push(`top box ${a.over.toFixed(2)} over the last row when it need not be`)
              const best = Math.min(...can.map((e) => e.past))
              if (best <= 2 + 1e-9) {
                kept++
                if (a.past > 2 + 1e-6) why.push(`bottom box ${a.past.toFixed(2)} under the front row when it need not be`)
              } else {
                under++
                if (Math.abs(a.past - best) > 1e-6) why.push(`bottom box ${a.past.toFixed(2)} under the front row where ${best.toFixed(2)} was possible`)
              }
            }
            if (why.length) bad.push(`${key} x${count} base ${base} last ${room.last} rake ${room.rake}: ${why.join(', ')}`)
          }
    }
    expect(bad).toEqual([])
    expect(n).toBe(96)
    // Some of each: rooms where both aims are kept, where the bottom box can't reach the front row, and where the top box can't be kept down.
    expect([kept > 10, under > 10, over > 3]).toEqual([true, true, true])
  }, 30_000)
})

describe('the angles for an array where it is on a plan', () => {
  it('are worked out over the seats in front of it, with only angles its box sets to', () => {
    const start = hang({ array: straight('J', 8), x: 0, up: 8 - 8 * 0.36 })
    const got = anglesFor({ array: start, seats: [stalls] })
    expect(got.array).not.toBeNull()
    expect(got.array!.boxes).toEqual(start.array.boxes)
    expect(got.array!.splays.every((s) => PA_BOXES.J.angles!.includes(s))).toBe(true)
    expect(got.array!.splays.every((s, i, all) => !i || s >= all[i - 1]!)).toBe(true)
    // The top box aims at the back row or under it, never far over.
    expect(got.array!.tilt).toBeGreaterThan(8)
    expect(got.array!.tilt).toBeLessThan(16)
    expect(got.forced).toBe(false)
    expect(got.rows).toBeGreaterThan(20)
    // The seats it was worked out for, said by how far from it they are: the stalls start 3 m out and their far corners are 31.6 m out.
    expect(got.near).toBeGreaterThan(2.5)
    expect(got.near).toBeLessThan(4)
    expect(got.far).toBeGreaterThan(29.5)
    expect(got.far).toBeLessThan(32)
    // Straight and level it plays over every head; as found, the rows it reaches are far more even among themselves.
    const rows: SeatRow[] = Array.from({ length: 20 }, (_, i) => [8 + i, 1.2])
    const uneven = (a: SpeakerArray) => spread(Array.from(levelsAhead(hungAt(a, 8), rows.flat(), tones(4000)), dB))
    expect(uneven(got.array!)).toBeLessThan(4)
    const level = (a: SpeakerArray) => dB(levelsAhead(hungAt(a, 8), rows.flat(), tones(4000)).reduce((x, y) => x + y, 0))
    expect(level(got.array!)).toBeGreaterThan(level(start.array) + 6)
  })

  it('are the same wherever on the plan the array and its seats are, and whichever way they face', () => {
    const start = hang({ array: straight('V', 6), x: 0, up: 4 })
    const here = anglesFor({ array: start, seats: [stalls] })
    const [st, ct] = [Math.sin(70 * rad), Math.cos(70 * rad)]
    const there = anglesFor({
      array: { ...start, x: 5, z: -8, turn: 70 },
      seats: [{ ...stalls, x: 5 + stalls.z * st, z: -8 + stalls.z * ct, turn: 70 }],
    })
    expect(there).toEqual(here)
  })

  it('are for the seats it faces: none behind it or out to its side count', () => {
    const start = hang({ array: straight('J', 6), x: 0, up: 5 })
    expect(anglesFor({ array: { ...start, turn: 180 }, seats: [stalls] })).toEqual({ array: null, rows: 0, near: 0, far: 0, forced: false })
    expect(anglesFor({ array: start, seats: [] }).array).toBeNull()
    // A J8 covers 40° either side: a block 60° off to one side is another array's to cover.
    expect(anglesFor({ array: start, seats: [{ ...stalls, x: 30, z: 10, w: 6, d: 6 }] }).array).toBeNull()
  })

  it('is said to aim clear of the seats when none of them is between where its top and its bottom box aim', () => {
    // Straight and level 8 m up, as an array is until its angles are set: the farthest seat is under all of it.
    const start = hang({ array: straight('J', 8), x: 0, up: 8 - 8 * 0.36 })
    expect(aimsClear(start, [stalls])).toBe('over')
    // Aimed at them, it isn't.
    expect(aimsClear({ ...start, array: anglesFor({ array: start, seats: [stalls] }).array! }, [stalls])).toBeNull()
    // The same from a higher seat: the back of a rake comes up into where it aims.
    expect(aimsClear(start, [{ ...stalls, rise: 6 }])).toBeNull()
    // Tipped at the floor in front of seats that start far back.
    const back: SeatBlock = { ...stalls, z: 30, d: 10 }
    expect(aimsClear({ ...start, array: { ...start.array, tilt: 45 } }, [back])).toBe('under')
    // With rows near enough to be in it, it plays to those.
    expect(aimsClear({ ...start, array: { ...start.array, tilt: 45 } }, [stalls])).toBeNull()
    // Facing away, or with no seats.
    expect(aimsClear({ ...start, turn: 180 }, [stalls])).toBe('none')
    expect(aimsClear(start, [])).toBe('none')
    // A stack on the floor, level: its boxes are at the height of the heads.
    const stack: PlacedArray = { id: 'g', name: 'Stack', array: straight('Y', 4), hung: false, x: 0, z: 0, up: 0.4, turn: 0 }
    expect(aimsClear(stack, [stalls])).toBeNull()
    // The same on a tower over a block that ends near it: every head is well under it.
    expect(aimsClear({ ...stack, up: 6 }, [{ ...stalls, z: 9, d: 12 }])).toBe('over')
  })

  it('keep a stack to what its frame sets to, and say when the front row is out of its reach', () => {
    const start: PlacedArray = { id: 'g', name: 'Stack', array: straight('Y', 4), hung: false, x: 0, z: 0, up: 0.4, turn: 0 }
    const got = anglesFor({ array: start, seats: [stalls] })
    expect(PA_BOXES.Y.stack!.base).toContain(got.array!.tilt)
    expect(got.array!.splays.every((s) => PA_BOXES.Y.angles!.includes(s))).toBe(true)
    // Its bottom box is under people's ears and its frame can't aim it up at them.
    expect(got.forced).toBe('under')
  })

  it('give a hang with more boxes than the seats need its tilt, and say the bottom is spare when even straight it aims under the front row', () => {
    const low = anglesFor({ array: hang({ array: straight('J', 12), x: 0, up: 0.3 }), seats: [{ ...stalls, z: 9, d: 6 }] })
    expect(low.array).not.toBeNull()
    expect(['under', false]).toContain(low.forced)
  })
})
