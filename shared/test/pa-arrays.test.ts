import { describe, expect, it } from 'vitest'
import {
  anglesInWords,
  arrayFacts,
  arrayFaults,
  arrayShape,
  arrayWeight,
  flownWords,
  limitFaults,
  lowerCount,
  mostBoxes,
  PA_BOXES,
  PA_BOX_KEYS,
  PA_SIDE_KEYS,
  paBoxesIn,
  paBoxNamed,
  resized,
  sideHalves,
  sideOf,
  sideSaid,
  stackWords,
  straightArray,
  weightWords,
  type SpeakerArray,
} from '../src/pa-arrays.ts'
import { speakerArray } from '../src/pa-array-schema.ts'

/** Line array boxes, and an array of them hung or stood on the ground (ADR 0343). */

const j = (splays: number[], tilt = 0, boxes = Array.from({ length: splays.length + 1 }, () => 'J8')): SpeakerArray => ({ box: 'J', boxes, splays, tilt })
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-9)
const rad = Math.PI / 180

describe('the boxes', () => {
  it('each say where their figures were read, and only what was', () => {
    for (const key of PA_BOX_KEYS) {
      const box = PA_BOXES[key]
      expect(box.from, key).toMatch(/d&b|L-Acoustics/)
      expect(box.versions.length, key).toBeGreaterThan(0)
      for (const v of box.versions) expect(v.h > 0.1 && v.h < 0.6 && v.kg > 5 && v.kg < 150, `${key} ${v.name}`).toBe(true)
      // A box sets its angles at its joints, or by which box it is: never neither, never both.
      expect(!!box.angles !== box.versions.every((v) => v.arc), key).toBe(true)
      if (box.angles)
        expect(
          [...box.angles].sort((a, b) => a - b),
          key,
        ).toEqual(box.angles)
      if (box.stack) expect(box.stack.from, key).toBeTruthy()
      if (box.flown) expect(box.flown.from, key).toBeTruthy()
    }
  })

  it("say what isn't known as not known, never as no limit", () => {
    expect(stackWords('J')).toBe('Up to 6 stand in a stack on the J Flying frame.')
    expect(stackWords('V')).toBe('Up to 8 stand in a stack on the V Flying frame. That counts any V-SUB under them.')
    expect(stackWords('K2')).toBe("How many K2 may stand in a stack isn't known here: check L-Acoustics' manual first.")
    expect(stackWords('A10')).toMatch(/^How many A10 may stand in a stack isn't known here/)
    expect(flownWords('V')).toBe("Up to 24 hang in one array, and up to 10 at any angles. Past 10, whether these angles may hang is for d&b's software to say.")
    expect(flownWords('J')).toMatch(/^Up to 10 hang at any angles\. Past that/)
    expect(flownWords('Q1')).toMatch(/^Up to 20 hang in one array\./)
    expect(flownWords('K3')).toMatch(/isn't known here: it is for L-Acoustics' software to say\.$/)
    // Where a limit wasn't read, the most is what this draws, not the maker's word.
    expect([mostBoxes('J', false), mostBoxes('J', true), mostBoxes('Q1', true), mostBoxes('K2', false), mostBoxes('KARA2', false)]).toEqual([6, 24, 20, 24, 9])
    expect(anglesInWords(PA_BOXES.J.angles!)).toBe('0 to 7° in whole degrees')
    expect(anglesInWords(PA_BOXES.K2.angles!)).toBe('0.25, 1, 2, 3, 4, 5, 7.5 or 10°')
  })
})

describe('an array', () => {
  it('is only what its boxes can make', () => {
    expect(arrayFaults(j([0, 1, 2, 7]))).toEqual([])
    expect(arrayFaults(j([0, 1.5]))).toEqual(["A J8 joint doesn't set to 1.5°. It sets to 0 to 7° in whole degrees."])
    expect(arrayFaults(j([0, 8]))[0]).toMatch(/doesn't set to 8°/)
    expect(arrayFaults(j([0, 1], 0, ['J8', 'J8']))).toEqual(['2 boxes have 1 joints between them, and 2 angles were given.'])
    expect(arrayFaults(j([0], 0, ['J8', 'V8']))).toEqual(["V8 isn't one of J8 or J12."])
    expect(arrayFaults({ box: 'K2', boxes: ['K2', 'K2'], splays: [0.25], tilt: 0 })).toEqual([])
    expect(arrayFaults({ box: 'K2', boxes: ['K2', 'K2'], splays: [0], tilt: 0 })[0]).toMatch(/A K2 joint doesn't set to 0°/)
    expect(arrayFaults({ box: 'KARA2', boxes: ['Kara II', 'Kara II'], splays: [0], tilt: 0 })).toEqual([])
    expect(arrayFaults({ box: 'A10', boxes: ['A10 Focus', 'A10 Wide'], splays: [], tilt: 0 })).toEqual([])
    expect(arrayFaults({ box: 'A10', boxes: ['A10 Focus', 'A10 Wide'], splays: [10], tilt: 0 })).toEqual([
      'A10 Focus boxes set their own angles, so none are given.',
    ])
    expect(speakerArray.safeParse(j([0, 1, 2])).success).toBe(true)
    expect(speakerArray.safeParse(j([0, 1.5])).error?.issues[0]?.message).toMatch(/doesn't set to 1\.5°/)
    expect(speakerArray.safeParse({ ...j([]), boxes: [] }).success).toBe(false)
    expect(speakerArray.safeParse(j([0], 60)).error?.issues[0]?.message).toBe('How far it tilts is a number of degrees, from 45 down to 45 up.')
  })

  it('covers side to side as its cabinet does, or as its boxes are set', () => {
    // d&b's cabinets fix it: a J8 is 80° and a J12 120°, whatever else is said.
    expect(sideOf(j([0]))).toBeNull()
    expect(sideHalves(j([0]), 'J8')).toEqual([40, 40])
    expect(sideHalves(j([0]), 'J12')).toEqual([60, 60])
    expect(sideHalves({ box: 'T10' }, 'T10')).toEqual([52.5, 52.5])
    // L-Acoustics' are set on the box, and are wide until someone says.
    const k2 = straightArray('K2', ['K2', 'K2'])
    expect(sideOf(k2)).toBe('110')
    expect(sideHalves(k2, 'K2')).toEqual([55, 55])
    expect(sideHalves({ ...k2, side: '70' }, 'K2')).toEqual([35, 35])
    // Left and right are as someone standing in front sees them, facing it.
    expect(sideHalves({ ...k2, side: '90L' }, 'K2')).toEqual([55, 35])
    expect(sideHalves({ ...k2, side: '90R' }, 'K2')).toEqual([35, 55])
    expect(sideHalves({ box: 'A10', side: '70' }, 'A10 Wide')).toEqual([35, 35])
    // Every box says how wide it covers one way or the other, never both and never neither.
    for (const key of PA_BOX_KEYS) expect(!!PA_BOXES[key].sides !== PA_BOXES[key].versions.every((v) => v.wide), key).toBe(true)
    expect(arrayFaults({ ...k2, side: '70' })).toEqual([])
    expect(arrayFaults({ ...j([0]), side: '70' })).toEqual(["How wide a J8 covers side to side is the cabinet's own: it isn't set."])
    expect(speakerArray.safeParse({ ...k2, side: '90L' }).data).toEqual({ ...k2, side: '90L' })
    expect(speakerArray.safeParse({ ...k2, side: '80' }).error?.issues[0]?.message).toBe('Side to side, a box sets to 110°, 70°, or 90° wider to one side.')
    expect(speakerArray.safeParse({ ...j([0]), side: '70' }).error?.issues[0]?.message).toMatch(/is the cabinet's own/)
    // It stays as boxes come and go.
    expect(resized({ ...k2, side: '70' }, 6, 0).side).toBe('70')
  })

  it("holds the maker's limits, which turn on whether it hangs", () => {
    const eight = straightArray(
      'J',
      Array.from({ length: 8 }, () => 'J8'),
    )
    expect(limitFaults(eight, true)).toEqual([])
    expect(limitFaults(eight, false)).toEqual(['Up to 6 J8 or J12 stand in a stack on the J Flying frame. Hang it, or take some out.'])
    expect(limitFaults(straightArray('J', ['J8', 'J8'], 2), false)).toEqual(['On the J Flying frame the bottom box sits 3° down, level or 3° up.'])
    expect(limitFaults(straightArray('J', ['J8', 'J8'], -3), false)).toEqual([])
    // Hung, the top box aims wherever the frame is pulled to.
    expect(limitFaults(straightArray('J', ['J8', 'J8'], 2), true)).toEqual([])
    expect(
      limitFaults(
        straightArray(
          'Q1',
          Array.from({ length: 21 }, () => 'Q1'),
        ),
        true,
      ),
    ).toEqual(['Up to 20 Q1 hang in one array.'])
    // Not read is not refused: it is said beside the box instead.
    expect(
      limitFaults(
        straightArray(
          'K2',
          Array.from({ length: 12 }, () => 'K2'),
        ),
        false,
      ),
    ).toEqual([])
    expect(limitFaults(straightArray('Q1', ['Q1', 'Q1'], 4), false)).toEqual([])
  })

  it('starts straight, and keeps its angles from the top as boxes come and go', () => {
    expect(straightArray('K2', ['K2', 'K2', 'K2'])).toEqual({ box: 'K2', boxes: ['K2', 'K2', 'K2'], splays: [0.25, 0.25], tilt: 0 })
    expect(straightArray('A10', ['A10 Focus', 'A10 Wide']).splays).toEqual([])
    const a = resized(j([1, 2, 3]), 6, 2)
    expect(a).toEqual({ box: 'J', boxes: ['J8', 'J8', 'J8', 'J8', 'J12', 'J12'], splays: [1, 2, 3, 0, 0], tilt: 0 })
    expect(lowerCount(a)).toBe(2)
    expect(resized(a, 2, 5)).toEqual({ box: 'J', boxes: ['J12', 'J12'], splays: [1], tilt: 0 })
    expect(resized(straightArray('Q1', ['Q1']), 3, 2).boxes).toEqual(['Q1', 'Q1', 'Q1'])
    expect(resized(a, 99, 0).boxes).toHaveLength(24)
    expect(arrayFaults(resized(a, 99, 0))).toEqual([])
  })
})

describe("an array's shape", () => {
  it('is its cabinets one under another when it hangs straight', () => {
    const s = arrayShape(j([0, 0, 0]), true)
    near(s.h, 4 * 0.36)
    near(s.d, 0.57)
    near(s.top, 4 * 0.36)
    expect(s.w).toBe(1.1)
    expect(s.boxes.map((b) => b.aim)).toEqual([0, 0, 0, 0])
    // Its frame, then each cabinet by the middle of its front, which is at the front of the whole.
    expect(s.parts).toHaveLength(5)
    expect(s.parts[0]).toMatchObject({ frame: true, tilt: 0 })
    near(s.parts[0]!.up, 4 * 0.36 + 0.04)
    s.parts.slice(1).forEach((p, i) => {
      near(p.out, 0.57 / 2)
      near(p.up, (3.5 - i) * 0.36)
      expect(p).toMatchObject({ tilt: 0, w: 1.1, h: 0.36, d: 0.57 })
    })
    // Two J8 at their widest angle, 7°, meet at the back: each is drawn that much shorter there.
    near(s.parts[1]!.back!, 0.36 - 2 * 0.57 * Math.tan(3.5 * rad))
  })

  it('curves down by each joint, with the front edges touching', () => {
    const a = j([1, 3, 7], 2)
    const s = arrayShape(a, true)
    expect(s.boxes.map((b) => b.aim)).toEqual([2, 3, 6, 13])
    // Each box's top front edge is the bottom front edge of the one above.
    s.boxes.slice(1).forEach((b, i) => {
      const above = s.boxes[i]!
      near(b.out, above.out - Math.sin(above.aim * rad) * above.h)
      near(b.up, above.up - Math.cos(above.aim * rad) * above.h)
    })
    near(s.top, s.boxes[0]!.up)
    expect(s.h).toBeLessThan(4 * 0.36 + 0.57)
    // Aimed well down, the back of the top box is higher than its front edge, and the whole is that much taller than where its top is given.
    const steep = arrayShape(j([0], 10), true)
    expect(steep.h).toBeGreaterThan(steep.top + 0.05)
    expect(s.d).toBeGreaterThan(0.57)
    // The middle of the whole is the middle of its footprint, and nothing is below where it's measured from.
    const outs = s.parts.filter((p) => !p.frame).map((p) => p.out)
    expect(Math.max(...outs)).toBeLessThan(s.d / 2 + 1e-9)
    expect(Math.min(...s.boxes.map((b) => b.up - Math.cos(b.aim * rad) * b.h))).toBeGreaterThan(-1e-9)
  })

  it('stands on the ground the same chain turned up: the bottom box by the tilt, each above it higher', () => {
    const a = j([1, 3, 7], 3)
    const s = arrayShape(a, false)
    expect(s.boxes.map((b) => b.aim)).toEqual([-14, -13, -10, -3])
    expect(s.parts.some((p) => p.frame)).toBe(false)
    // The same shape as one hung with its top box aimed that far up.
    const hung = arrayShape({ ...a, tilt: -14 }, true)
    near(s.h, hung.h)
    near(s.d, hung.d)
    expect(s.parts.map((p) => p.tilt)).toEqual(hung.parts.slice(1).map((p) => p.tilt))
    // A stack that leans back is deeper than a cabinet and no taller than its boxes.
    expect(s.d).toBeGreaterThan(0.57)
    expect(s.h).toBeLessThan(4 * 0.36 + 0.3)
  })

  it('takes a constant curvature box’s angles from the boxes themselves', () => {
    const s = arrayShape({ box: 'A10', boxes: ['A10 Focus', 'A10 Focus', 'A10 Wide', 'A10 Wide'], splays: [], tilt: 0 }, true)
    expect(s.boxes.map((b) => b.aim)).toEqual([0, 10, 30, 60])
    expect(s.boxes.map((b) => b.arc)).toEqual([10, 10, 30, 30])
    expect(s.boxes.map((b) => b.h)).toEqual([0.35, 0.35, 0.347, 0.347])
    expect(arrayShape({ box: 'A10', boxes: ['A10 Wide'], splays: [], tilt: 0 }, false).boxes).toHaveLength(1)
  })

  it('is one cabinet for one box', () => {
    const s = arrayShape(straightArray('Q1', ['Q1']), false)
    near(s.h, 0.308)
    near(s.d, 0.41)
    expect(s.parts).toHaveLength(1)
  })
})

describe("an array's weight", () => {
  it('is its boxes, and its frame when it hangs and that is known', () => {
    const a = resized(j([0]), 8, 2)
    expect(arrayWeight(a, true)).toMatchObject({ kg: 545, boxes: 480, frameKnown: true })
    expect(arrayWeight(a, false)).toMatchObject({ kg: 480, frame: null, frameKnown: true })
    expect(weightWords(a, true)).toBe(
      '6 J8 and 2 J12 at 60 kg each and the J Flying frame at 65 kg come to 545 kg. Add the cable, and the motor if it hangs with it.',
    )
    const v = straightArray(
      'V',
      Array.from({ length: 8 }, () => 'V8'),
    )
    near(arrayWeight(v, true).kg, 297.4)
    expect(weightWords(v, true)).toMatch(/^8 V8 at 34 kg each and the V Flying frame at 25\.4 kg come to 297\.4 kg\./)
    const k = straightArray(
      'K2',
      Array.from({ length: 12 }, () => 'K2'),
    )
    expect(arrayWeight(k, true)).toMatchObject({ kg: 672, frame: null, frameKnown: false })
    expect(weightWords(k, true)).toBe(
      "12 K2 at 56 kg each come to 672 kg. The frame's weight isn't known here: add it, with the cable and the motor if it hangs with it.",
    )
    expect(weightWords(straightArray('Q1', ['Q1']), false)).toBe('1 Q1 at 22 kg comes to 22 kg. That is the boxes alone, without what they stand on.')
    expect(weightWords({ box: 'A10', boxes: ['A10 Focus', 'A10 Wide', 'A10 Wide'], splays: [], tilt: 0 }, false)).toMatch(
      /^1 A10 Focus at 22 kg and 2 A10 Wide at 20 kg come to 62 kg\./,
    )
  })

  it('is said in a line of the list', () => {
    expect(arrayFacts(resized(j([0, 1, 2], 2), 4, 1), true)).toEqual(['3 J8 and 1 J12', 'top box aims 2° down', 'angles from the top 0, 1, 2°'])
    expect(arrayFacts(j([0], -1.5), true)).toEqual(['2 J8', 'top box aims 1.5° up', 'angle 0°'])
    expect(arrayFacts(j([0], 3), false)).toEqual(['2 J8', 'bottom box aims 3° up', 'angle 0°'])
    expect(arrayFacts({ box: 'A10', boxes: ['A10 Focus', 'A10 Wide'], splays: [], tilt: 0 }, false)).toEqual([
      '1 A10 Focus and 1 A10 Wide',
      'bottom box aims level',
      'set to 110° side to side',
    ])
    expect(arrayFacts({ box: 'K2', boxes: ['K2', 'K2'], splays: [0.25], tilt: 1, side: '90L' }, true)).toEqual([
      '2 K2',
      'top box aims 1° down',
      'angle 0.25°',
      'set to 90° side to side, wider to the left as you face it',
    ])
    expect(PA_SIDE_KEYS.map(sideSaid)).toEqual(['110°', '70°', '90°, wider to the left as you face it', '90°, wider to the right as you face it'])
  })
})

describe('a box found by its name', () => {
  // As the live stock list writes them (read 30 December 2026).
  it.each([
    ['D&B J series J 8', 'J', 'J8'],
    ['D&B J series J12', 'J', 'J12'],
    ['D&B V Series V8', 'V', 'V8'],
    ['D&B V Series V12', 'V', 'V12'],
    ['D&B Y8', 'Y', 'Y8'],
    ['D&B Q1 Speaker', 'Q1', 'Q1'],
    ['D&B T10', 'T10', 'T10'],
    ['L acoustic K2', 'K2', 'K2'],
    ['L-Acoustics K3', 'K3', 'K3'],
    ['L-Acoustics Kara II', 'KARA2', 'Kara II'],
    ["L'acoustics a10 Speaker", 'A10', null],
    // And as they might be.
    ['d&b audiotechnik Y12', 'Y', 'Y12'],
    ['L-Acoustics A10 Wide', 'A10', 'A10 Wide'],
    ['L-Acoustics A10i Focus', null, null],
    ['L’Acoustics KARA 2', 'KARA2', 'Kara II'],
  ])('%s', (name, box, version) => {
    expect(paBoxNamed(name)).toEqual(box ? { box, version } : null)
  })

  it.each([
    'D&B J Series J SUB',
    'D&B J sub',
    'D&B J series Fly Frame',
    'D&B V subwoofer',
    'd&b V-GSUB',
    'd&b V10P',
    'd&B Y10P Speaker',
    'D&B YP10 & YP Bracket',
    'D&B Y Base Plate/Stack Adaptor',
    'D&B Q Fly Frame',
    'Q Flying Adapter',
    'D&B Q Sub',
    'D&B Q7 speaker',
    'D&B Q7 Fly Brackets',
    'L-Acoustics K2-LASERMOUNT',
    "L'acoustics sub spk",
    'L-Acoustics SB18',
    'L-Acoustics SB28',
    'L-Acoustics A-MOUNT',
    'L-Acoustics 5XT',
    'L-Acoustics LA4X',
    'L-Acoustics P1',
    'D&B D12',
    'D&B D20 Amplifier',
    'D&B D40',
    'D&B D80',
    'D&B D80 Amplifier',
    'D&B 6 way D80 Rack',
    'D&B Max 12 speaker',
    'D&B Max 2',
    'd&b Max 15',
    'D&B M4 Stage monitor',
    'D&B AL90 loudspeaker',
    'D&B B2 Sub',
    'D&B C6 Loudspeaker',
    'D&B E3',
    // Another maker's, or nobody's.
    'K2 mountain bike',
    'Yamaha V8',
    'Kara',
    '',
  ])('%s is not one', (name) => {
    expect(paBoxNamed(name)).toBeNull()
  })

  it("counts a quote's boxes family by family", () => {
    expect(
      paBoxesIn([
        { name: 'D&B J series J12', qty: 4 },
        { name: 'D&B J series J 8', qty: 12 },
        { name: 'D&B J series Fly Frame', qty: 2 },
        { name: 'D&B J sub', qty: 6 },
        { name: "L'acoustics a10 Speaker", qty: 4 },
        { name: 'D&B J series J 8', qty: 4 },
        { name: 'D&B T10', qty: 0 },
      ]),
    ).toEqual([
      {
        box: 'J',
        counts: [
          ['J8', 16],
          ['J12', 4],
        ],
        unsaid: 0,
      },
      { box: 'A10', counts: [], unsaid: 4 },
    ])
  })
})
