import { describe, expect, it } from 'vitest'
import { aimsSaid, allSaid, anglesSaid, bandNamed, blockSaid, HEARD_IS, HEARD_OURS, HEARD_STEPS, heardIn, heardNotes, heardStep, heardTable, partSaid, pinSaid, quietestSeat, seatSaid } from '../src/pa-heard.ts'
import { anglesFor, heard, type AnglesFound, type Heard, type PlacedArray, type SeatBlock } from '../src/pa-sound.ts'
import type { SpeakerArray } from '../src/pa-arrays.ts'

/** What the seats hear, in words (ADR 0344): the lines under the map, which have to stand without it. */

const j: SpeakerArray = { box: 'J', boxes: Array(8).fill('J8'), splays: [0, 1, 2, 3, 6, 7, 7], tilt: 11.5 }
const found = (more: Partial<AnglesFound> = {}): AnglesFound => ({ array: j, rows: 30, near: 3.2, far: 30.6, forced: false, ...more })

describe('the angles worked out for an array, in words', () => {
  it('say which seats they were for and what was set', () => {
    expect(anglesSaid(found(), true)).toEqual(['For the seats from 3 m to 31 m in front of it, the top box aims 11.5° down and the joints from the top are set to 0°, 1°, 2°, 3°, 6°, 7° and 7°.'])
    expect(anglesSaid(found({ array: { ...j, boxes: ['J8', 'J8'], splays: [3], tilt: 0 }, near: 8, far: 8.3 }), true)).toEqual([
      'For the seats 8 m in front of it, the top box aims level and the joint is set to 3°.',
    ])
  })

  it('say a stack by its bottom box, and a box that sets its own angles by its tilt alone', () => {
    expect(anglesSaid(found({ array: { box: 'Y', boxes: Array(4).fill('Y8'), splays: [0, 0, 0], tilt: 3 } }), false)[0]).toBe(
      'For the seats from 3 m to 31 m in front of it, the bottom box aims 3° up and the joints from the top are set to 0°, 0° and 0°.',
    )
    expect(anglesSaid(found({ array: { box: 'A10', boxes: ['A10 Focus', 'A10 Focus', 'A10 Wide'], splays: [], tilt: 5 } }), true)).toEqual([
      'For the seats from 3 m to 31 m in front of it, the top box aims 5° down.',
    ])
  })

  it('say what the boxes could not do', () => {
    expect(anglesSaid(found({ forced: 'under' }), true)[1]).toMatch(/aims at the floor in front of the first row/)
    expect(anglesSaid(found({ forced: 'under' }), false)[1]).toMatch(/under the front row's ears/)
    expect(anglesSaid(found({ forced: 'over' }), false)[1]).toMatch(/over the heads of the last row/)
    expect(anglesSaid(found({ forced: 'both' }), false)).toHaveLength(3)
    expect(anglesSaid(found({ forced: false }), false)).toHaveLength(1)
  })

  it('say nothing where there were no seats in front of it', () => {
    expect(anglesSaid(found({ array: null, rows: 0, near: 0, far: 0 }), true)).toEqual([])
  })
})

describe("the map's steps", () => {
  it('are three dB each, the loudest first, and the last takes everything past twelve', () => {
    expect(HEARD_STEPS).toHaveLength(5)
    expect([0, -0.1, -2.9, -3, -5.9, -6, -8.99, -9, -11.9, -12, -40].map(heardStep)).toEqual([0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4])
  })
  it('name a band in a word and its figure', () => {
    expect([250, 1000, 4000].map(bandNamed)).toEqual(['Low, 250 Hz', 'Middle, 1 kHz', 'High, 4 kHz'])
  })
})

/** Two blocks, three places across and four deep, with made-up levels: the front row first, each row from the audience's left. */
const made: Heard = {
  bands: [250, 1000, 4000],
  step: 1,
  blocks: [
    {
      id: 's',
      nx: 3,
      nz: 4,
      down: [
        [-1, 0, -1, -2, -1, -2, -3, -2, -3, -4, -3, -4],
        [-2, 0, -2, -3, -1, -3, -5, -3, -5, -7, -5, -9.4],
        [-3, 0, -3, -4, -2, -4, -8, -6, -8, -14, -11, -16],
      ],
    },
    { id: 'b', nx: 1, nz: 2, down: [[-5, -5], [-6, -6.4], [-13, -15]] },
  ],
  even: [
    { most: 4.4, all: 5 },
    { most: 6.6, all: 9.4 },
    { most: 14.2, all: 16 },
  ],
}
const stalls = { id: 's', name: 'Stalls', w: 3, d: 4 }
const box = { id: 'b', name: 'Box', w: 1, d: 2 }

describe('what the seats hear, in words', () => {
  it('says each block by its loudest and quietest seat, where the quietest is, and how even it is', () => {
    const [s, b] = heardIn(made, [stalls, box], 1)
    expect(s).toMatchObject({ id: 's', name: 'Stalls', loud: 0, quiet: -9.4, at: { ix: 2, iz: 3 }, hardly: 0 })
    expect(blockSaid(s!, made.blocks[0]!)).toEqual({
      said: `0 to 9 dB under the loudest seat, quietest at the back, on the right as you sit. Nine in ten of its seats are within ${s!.most} dB of each other.`,
      warn: null,
    })
    // A block of one place across and two deep is too small to have a front, a back or sides.
    expect(blockSaid(b!, made.blocks[1]!).said).toBe(`6 dB under the loudest seat throughout.`)
  })

  it('says how much of a block is hardly reached, and only then', () => {
    const [s, b] = heardIn(made, [stalls, box], 2)
    // Two of its twelve places are more than 12 dB under.
    expect(s!.hardly).toBeCloseTo(2 / 12)
    expect(blockSaid(s!, made.blocks[0]!).warn).toBe('About 2 in 10 of its seats are more than 12 dB under the loudest seat.')
    expect(blockSaid(b!, made.blocks[1]!).warn).toBe('All of its seats are more than 12 dB under the loudest seat.')
    expect(blockSaid({ ...s!, hardly: 0.02 }, made.blocks[0]!).warn).toBe('A few of its seats are more than 12 dB under the loudest seat.')
    expect(blockSaid({ ...s!, hardly: 0.97 }, made.blocks[0]!).warn).toBe('Nearly all of its seats are more than 12 dB under the loudest seat.')
  })

  it('says all the seats together', () => {
    expect(allSaid(made, 2)).toBe('Over all the seats, nine in ten are within 14 dB of each other and the quietest is 16 dB under the loudest.')
    expect(allSaid(made, 7)).toBe('')
  })

  it('says where in its block a place is, as someone sitting there has it', () => {
    const of = { nx: 9, nz: 9 }
    expect(partSaid(of, 0, 0)).toBe('at the front, on the left as you sit')
    expect(partSaid(of, 4, 4)).toBe('in the middle rows')
    expect(partSaid(of, 8, 8)).toBe('at the back, on the right as you sit')
    expect(partSaid({ nx: 2, nz: 9 }, 1, 8)).toBe('at the back')
    expect(partSaid({ nx: 1, nz: 1 }, 0, 0)).toBe('')
  })

  it('finds the quietest seat there is in a band, and says one seat in full', () => {
    expect(quietestSeat(made, 0)).toEqual({ block: 'b', ix: 0, iz: 0 })
    expect(quietestSeat(made, 2)).toEqual({ block: 's', ix: 2, iz: 3 })
    expect(quietestSeat({ ...made, blocks: [] }, 0)).toBeNull()
    expect(seatSaid(made, stalls, made.blocks[0]!, 2, 3)).toBe('Stalls, 4 m back from the front, 1 m to the right of the middle as you sit. Under the loudest seat by 4 dB at 250 Hz, 9 dB at 1 kHz and 16 dB at 4 kHz.')
    expect(seatSaid(made, stalls, made.blocks[0]!, 1, 0)).toBe('Stalls, at the front, in the middle. Under the loudest seat by 0 dB at 250 Hz, 0 dB at 1 kHz and 0 dB at 4 kHz.')
    expect(seatSaid(made, stalls, made.blocks[0]!, 0, 1)).toMatch(/^Stalls, 2 m back from the front, 1 m to the left of the middle as you sit\./)
    expect([-9.4, -0.4, 0].map(pinSaid)).toEqual(['9 dB under', 'Loudest', 'Loudest'])
  })

  it('gives the same figures as a table, front to back, with deep blocks in strips', () => {
    const t = heardTable(made, stalls, made.blocks[0]!)
    expect(t.caption).toBe('Stalls: dB under the loudest seat, by how far back from the front')
    expect(t.head).toEqual(['Back from the front', '250 Hz', '1 kHz', '4 kHz'])
    expect(t.rows).toEqual([
      { from: '0 to 1 m', cells: ['0 to 1', '0 to 2', '0 to 3'] },
      { from: '1 to 2 m', cells: ['1 to 2', '1 to 3', '2 to 4'] },
      { from: '2 to 3 m', cells: ['2 to 3', '3 to 5', '6 to 8'] },
      { from: '3 to 4 m', cells: ['3 to 4', '5 to 9', '11 to 16'] },
    ])
    // Two lines at most: two rows of places to a line.
    expect(heardTable(made, stalls, made.blocks[0]!, 2).rows).toEqual([
      { from: '0 to 2 m', cells: ['0 to 2', '0 to 3', '0 to 4'] },
      { from: '2 to 4 m', cells: ['2 to 4', '3 to 9', '6 to 16'] },
    ])
    expect(heardTable(made, box, made.blocks[1]!).rows[0]).toEqual({ from: '0 to 1 m', cells: ['5', '6', '13'] })
  })

  it('says what it is and what it leaves out, and what of this layout is not in it', () => {
    expect(HEARD_OURS).toBe('Our own sum, not yet compared with a real design.')
    expect(HEARD_IS).toMatch(/^It is the sound straight from the boxes: nothing off a wall, a floor or a roof/)
    expect(HEARD_IS).toContain("Subs aren't in it.")
    const one = { arrays: [{}] as PlacedArray[] }
    expect(heardNotes({ groups: [{ box: 'J', name: 'J8 or J12', arrays: [] }], others: [], moved: [] }, one, 1)).toEqual(["At ears 1.2 m over each row's floor, a place every metre, in still air at 20 °C."])
    expect(
      heardNotes(
        {
          groups: [
            { box: 'J', name: 'J8 or J12', arrays: [] },
            { box: 'K2', name: 'K2', arrays: [] },
          ],
          others: ['Front fill'],
          moved: ['PA left', 'Stalls'],
        },
        { arrays: [{}, {}] as PlacedArray[] },
        2,
      ),
    ).toEqual([
      "At ears 1.2 m over each row's floor, a place every 2 m, in still air at 20 °C.",
      'The 2 arrays are taken as playing the same thing at the same level.',
      "J8 or J12 and K2 are worked out apart: nothing here says how loud one family of boxes is against another, so they aren't added together.",
      "Not in it, as it isn't a line array: Front fill.",
      "PA left and Stalls were put in on another drawing of the room, so may not be where they're drawn.",
    ])
  })
})

describe('the words on the real sums', () => {
  const hall: SeatBlock = { id: 's', name: 'Stalls', x: 0, z: 16.5, w: 20, d: 27, turn: 0, up: 0, rise: 0 }
  const hang = (x: number): PlacedArray => ({ id: `pa${x}`, name: 'PA', array: j, hung: true, x, z: 0, up: 5.3, turn: 0 })

  it('read as a sentence for a left and right hang over the stalls', () => {
    const got = heard({ arrays: [hang(-6), hang(6)], seats: [hall] })
    const [s] = heardIn(got, [hall], 2)
    expect(s!.loud).toBe(0)
    expect(blockSaid(s!, got.blocks[0]!).said).toMatch(/^0 to \d+ dB under the loudest seat, quietest (at the front|in the middle rows|at the back)(, on the (left|right) as you sit)?\. Nine in ten of its seats are within \d+ dB of each other\.$/)
    expect(allSaid(got, 2)).toMatch(/^Over all the seats, nine in ten are within \d+ dB of each other and the quietest is \d+ dB under the loudest\.$/)
    const q = quietestSeat(got, 2)!
    expect(seatSaid(got, hall, got.blocks[0]!, q.ix, q.iz)).toMatch(/^Stalls, .+\. Under the loudest seat by \d+ dB at 250 Hz, \d+ dB at 1 kHz and \d+ dB at 4 kHz\.$/)
    expect(heardTable(got, hall, got.blocks[0]!).rows.length).toBeLessThanOrEqual(12)
  })

  it('say which arrays aim clear of every seat, before any figure is read as cover', () => {
    const level = (name: string, more: Partial<PlacedArray> = {}): PlacedArray => ({ ...hang(-6), name, array: { ...j, splays: Array(7).fill(0), tilt: 0 }, ...more })
    // Aimed at the seats: nothing to say.
    expect(aimsSaid([hang(-6), hang(6)], [hall])).toEqual([])
    // Straight and level, as an array is until its angles are set.
    expect(aimsSaid([level('PA left')], [hall])).toEqual(['PA left aims over the heads of every seat in front of it, so these figures say little. Change it to aim it at the seats.'])
    expect(aimsSaid([level('PA left'), level('PA right', { x: 6 })], [hall])).toEqual([
      'PA left and PA right aim over the heads of every seat in front of them, so these figures say little. Change them to aim them at the seats.',
    ])
    // Tipped at the floor in front of seats that start far back, and one that faces away, each in its own line.
    const back: SeatBlock = { ...hall, z: 30, d: 10 }
    expect(aimsSaid([level('Delay', { array: { ...j, splays: Array(7).fill(0), tilt: 45 } }), level('Spare', { turn: 180 }), level('Other', { turn: 180 })], [back])).toEqual([
      'Delay aims at the floor in front of the first row, so these figures say little. Change it to aim it at the seats.',
      'Spare and Other have no seats in front of them. Turn them to face the seats, or move them.',
    ])
    expect(aimsSaid([level('Spare', { turn: 180 })], [hall])).toEqual(['Spare has no seats in front of it. Turn it to face the seats, or move it.'])
  })

  it('read as a sentence for the angles found', () => {
    const said = anglesSaid(anglesFor({ array: { ...hang(0), array: { ...j, splays: Array(7).fill(0), tilt: 0 } }, seats: [hall] }), true)
    expect(said[0]).toMatch(/^For the seats from 3 m to 3\d m in front of it, the top box aims [\d.]+° down and the joints from the top are set to (\d+°, ){5}\d+° and \d+°\.$/)
  })
})
