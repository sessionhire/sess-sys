import { describe, expect, it } from 'vitest'
import { beamShares, pointInWords, runsTo, runInWords, seatIn, sightlines, soundOf, throughDoors, weightsOn, type LayoutItem, type PlanSettings, type VenueMark } from '../src/index.ts'

/** What a layout means (ADR 0338). The plan is in metres round its own middle, so a place reads as it's drawn: right, and toward the stage. */
const PLAN: PlanSettings = { id: 'hall', kind: 'plan', metresPerUnit: 1, origin: [0, 0], zUp: false }
const mark = (name: string, kind: VenueMark['kind'], at: [number, number], more: Partial<VenueMark> = {}): VenueMark => ({
  id: name, planId: 'p', kind, name, points: [at], height: null, loadKg: null, source: '', supply: '', width: null, high: null, note: '', drawing: 'hall', ...more,
})
const item = (name: string, kind: LayoutItem['kind'], at: [number, number], size: [number, number, number], more: Partial<LayoutItem> = {}): LayoutItem => ({
  id: name, projectId: 'j', planId: 'p', kind, name, at, up: 0, turn: 0, width: size[0], height: size[1], depth: size[2], hung: false, weightKg: null, hangsFrom: [], cols: null, rows: null, lineId: null, note: '', drawing: 'hall', ...more,
})
const near = (got: number[], want: number[]) => want.forEach((w, i) => expect(got[i]).toBeCloseTo(w, 4))

describe('a level length on its points', () => {
  it('is shared as a beam is', () => {
    near(beamShares([0, 10], 10), [0.5, 0.5])
    // The middle of three takes five eighths; four evenly spaced take 0.4, 1.1, 1.1 and 0.4 of a span.
    near(beamShares([0, 5, 10], 10), [3 / 16, 10 / 16, 3 / 16])
    near(beamShares([0, 4, 8, 12], 12), [0.4 / 3, 1.1 / 3, 1.1 / 3, 0.4 / 3])
    // An overhang puts more on the point beside it, and taken far enough lifts the other.
    near(beamShares([0, 6], 10), [1 / 6, 5 / 6])
    expect(beamShares([0, 4], 10)[0]).toBeLessThan(0)
    for (const at of [[1, 3, 8], [0.5, 2, 5, 9.5], [0, 1, 2, 3, 10]]) expect(beamShares(at, 10).reduce((a, b) => a + b)).toBeCloseTo(1, 9)
  })
})

describe('what lands on the rigging points', () => {
  const [r1, r2, r3] = [mark('R1', 'rigging', [-5, 0], { loadKg: 250, source: 'house plan' }), mark('R2', 'rigging', [0, 0], { loadKg: 250 }), mark('R3', 'rigging', [5, 0])]
  it('adds everything on each, against the limit that was typed', () => {
    const truss = item('Truss', 'truss', [0, 0], [10, 0.3, 0.3], { hung: true, weightKg: 400, hangsFrom: ['R1', 'R2', 'R3'] })
    const { points } = weightsOn(PLAN, [r1, r2, r3], [truss, item('Fill', 'speaker', [0, 0], [0.5, 1, 0.5], { hung: true, weightKg: 40, hangsFrom: ['R2'] })])
    expect(points.map((p) => [p.name, p.kg, p.is])).toEqual([['R2', 290, 'over'], ['R3', 75, 'unsure'], ['R1', 75, 'within']])
    expect(points.map(pointInWords)).toEqual(['About 290 kg, 40 kg over the 250 kg it holds', 'About 75 kg · load limit not known', 'About 75 kg of the 250 kg it holds'])
    // Turned a quarter, it's still held along its length.
    const up = [[0, -5], [0, 0], [0, 5]].map((at, i) => mark(`R${i + 1}`, 'rigging', at as [number, number]))
    expect(weightsOn(PLAN, up, [{ ...truss, turn: 90 }]).points.map((p) => p.kg)).toEqual([75, 250, 75])
  })
  it("never calls it within when a weight isn't known, and says what isn't held", () => {
    const { points, loose, off, tips } = weightsOn(PLAN, [r1, r2, r3], [
      item('Screen', 'screen', [-2.5, 0], [5, 3, 0.1], { hung: true, hangsFrom: ['R1', 'R2'] }),
      item('Bar', 'truss', [-4, 0], [6, 0.3, 0.3], { hung: true, weightKg: 60, hangsFrom: ['R2'] }),
      item('Lamp', 'other', [0, 9], [1, 1, 1], { hung: true, weightKg: 10, hangsFrom: ['R1'] }),
      item('Loose', 'truss', [0, 0], [3, 0.3, 0.3], { hung: true }),
    ])
    expect(points.map((p) => [p.name, p.is, p.unweighed])).toEqual([['R1', 'unsure', ['Screen']], ['R2', 'unsure', ['Screen']]])
    expect(pointInWords(points[0]!)).toBe('At least 10 kg of the 250 kg it holds')
    expect([loose, off, tips]).toEqual([['Loose'], [{ name: 'Lamp', points: ['R1'] }], ['Bar']])
  })
  it('counts a line array at what its boxes and frame weigh, as the least it can be, until a weight is typed (ADR 0343)', () => {
    const hang = (array: LayoutItem['array'], more: Partial<LayoutItem> = {}) => item('Left hang', 'speaker', [0, 0], [1, 1, 1], { hung: true, hangsFrom: ['R2'], array, ...more })
    // Four J at 60 kg and the J Flying frame at 65 kg.
    const j = { box: 'J' as const, boxes: ['J8', 'J8', 'J8', 'J12'], splays: [0, 1, 2], tilt: 2 }
    const [p] = weightsOn(PLAN, [r2], [hang(j)]).points
    expect([p!.kg, p!.is, p!.unweighed]).toEqual([305, 'over', []])
    expect(p!.partly).toEqual(['Left hang is counted as its boxes and frame alone, as no weight is given for it'])
    expect(pointInWords(p!)).toBe('At least 305 kg, 55 kg over the 250 kg it holds')
    // A frame whose weight wasn't read isn't guessed: three K2 are 168 kg and no more is said of them.
    const k2 = weightsOn(PLAN, [r2], [hang({ box: 'K2', boxes: ['K2', 'K2', 'K2'], splays: [1, 2], tilt: 0 })]).points[0]!
    expect([k2.kg, k2.is]).toEqual([168, 'unsure'])
    expect(k2.partly).toEqual(['Left hang is counted as its boxes alone, as no weight is given for it'])
    expect(pointInWords(k2)).toBe('At least 168 kg of the 250 kg it holds')
    // A weight typed is the weight, as for anything else.
    const typed = weightsOn(PLAN, [r2], [hang(j, { weightKg: 240 })]).points[0]!
    expect([typed.kg, typed.is, typed.partly]).toEqual([240, 'within', []])
    expect(pointInWords(typed)).toBe('About 240 kg of the 250 kg it holds')
  })
  it("never takes a screen's panels for all that hangs (ADR 0368)", () => {
    // 84 panels at 8 kg are 672 kg, from two points that hold 350 kg each: with the truss on, each is over.
    const [s1, s2] = [mark('S1', 'rigging', [-2.5, 0], { loadKg: 350 }), mark('S2', 'rigging', [2.5, 0], { loadKg: 350 })]
    const screen = (more: Partial<LayoutItem> = {}) => item('LED screen', 'screen', [0, 0], [6, 3.5, 0.1], { hung: true, hangsFrom: ['S1', 'S2'], cols: 12, rows: 7, panelsKg: 672, ...more })
    const on = (i: LayoutItem) => weightsOn(PLAN, [s1, s2], [i]).points[0]!
    // No weight typed: counted at its panels, as the least it could be, and the point is never called fine.
    const empty = on(screen())
    expect([empty.kg, empty.is, empty.unweighed]).toEqual([336, 'unsure', []])
    expect(empty.partly).toEqual(['LED screen is counted as its panels alone, with no bars, truss or motors'])
    expect(pointInWords(empty)).toBe('At least 336 kg of the 350 kg it holds')
    // The panels' own figure typed in, or less: the same, as typed.
    expect(pointInWords(on(screen({ weightKg: 672 })))).toBe('At least 336 kg of the 350 kg it holds')
    expect(on(screen({ weightKg: 672 })).is).toBe('unsure')
    expect([on(screen({ weightKg: 600 })).kg, on(screen({ weightKg: 600 })).is]).toEqual([300, 'unsure'])
    // More than the panels is a weight someone worked out: said as any other, and it can be over or fine.
    const whole = on(screen({ weightKg: 711 }))
    expect([whole.kg, whole.is, whole.partly]).toEqual([356, 'over', []])
    expect(pointInWords(whole)).toBe('About 356 kg, 6 kg over the 350 kg it holds')
    expect(on(screen({ weightKg: 690 })).is).toBe('within')
    // One from before this, or whose panel has no weight: as typed, and not known when nothing is.
    expect(on(screen({ panelsKg: null, weightKg: 672 })).is).toBe('within')
    expect(on(screen({ panelsKg: undefined })).unweighed).toEqual(['LED screen'])
    // Panels are a screen's: the figure on anything else counts for nothing.
    expect(on(item('Truss', 'truss', [0, 0], [6, 0.3, 0.3], { hung: true, hangsFrom: ['S1', 'S2'], weightKg: 100, panelsKg: 672 })).partly).toEqual([])
  })
})

it('says how far cable goes, from the nearest supply and from control', () => {
  const marks = [mark('P1', 'power', [-10, 0]), mark('P2', 'power', [9, 0])]
  const screen = item('Screen', 'screen', [0, 4], [4, 3, 0.2], { up: 2, hung: true })
  const { power, signal, noPower } = runsTo(PLAN, marks, [screen, item('FOH', 'control', [0, -12], [2, 1, 2])])
  // P2 to the right-hand end: 7 m across the room and nearly 4 m up it, then 5 m to over the screen.
  expect(power.map((r) => [r.to, r.from, r.metres])).toEqual([['FOH', 'P2', 19], ['Screen', 'P2', 16]])
  expect(runInWords(power[1]!)).toBe('About 16 m from P2: 11 m across the floor and 5 m up')
  expect(signal.map((r) => [r.to, r.from, r.metres])).toEqual([['Screen', 'FOH', 21]])
  expect(noPower).toBe(false)
  expect(runsTo(PLAN, [], [screen]).noPower).toBe(true)
})

it("says what won't go through a door, or only on its side", () => {
  const door = (name: string, width: number | null, high: number | null) => mark(name, 'door', [0, 0], { width, high })
  const kit = [item('Sub', 'speaker', [0, 0], [1.2, 0.8, 1.1]), item('Tower', 'other', [0, 0], [0.8, 2.4, 0.8]), item('Truss', 'truss', [0, 0], [12, 0.3, 0.3])]
  expect(throughDoors([door('D1', 0.9, 2), door('D2', 1.3, 2.5), door('D3', null, 2)], kit)).toEqual({
    tried: 2,
    unmeasured: ['D3'],
    doors: [
      { id: 'D1', name: 'D1', wide: 0.9, high: 2, never: [], turned: ['Sub', 'Tower'] },
      { id: 'D2', name: 'D2', wide: 1.3, high: 2.5, never: [], turned: [] },
    ],
  })
  expect(throughDoors([door('D1', 0.7, 0.7)], kit).doors[0]).toMatchObject({ never: ['Sub', 'Tower'], turned: [] })
  // A line array comes in a box at a time (ADR 0343): eight J are nearly 3 m of them, and each is 1.1 m by 0.36 m by 0.57 m.
  const hang = item('Hang', 'speaker', [0, 0], [1.1, 2.88, 0.57], { hung: true, array: { box: 'J', boxes: Array<string>(8).fill('J8'), splays: Array<number>(7).fill(0), tilt: 0 } })
  expect(throughDoors([door('D1', 0.9, 2)], [hang]).doors[0]).toMatchObject({ never: [], turned: [] })
  // The same size in one piece only goes through lying down.
  expect(throughDoors([door('D1', 0.9, 2)], [{ ...hang, array: null }]).doors[0]).toMatchObject({ never: [], turned: ['Hang'] })
  // A box is turned for a narrow door, and stopped by one smaller than it any way round.
  expect(throughDoors([door('D1', 0.5, 2)], [hang]).doors[0]).toMatchObject({ never: [], turned: ['Hang'] })
  expect(throughDoors([door('D1', 0.3, 0.5)], [hang]).doors[0]).toMatchObject({ never: ['Hang'], turned: [] })
})

describe('what the seats see', () => {
  const screen = item('Screen', 'screen', [0, 0], [6, 3, 0.1], { up: 1 })
  const seats = item('Seats', 'seats', [0, -10], [10, 0.9, 10])
  it('gives distances, the heads in front and the side', () => {
    const [v] = sightlines(PLAN, [screen, seats])
    expect([v!.near, v!.far].map(Math.round)).toEqual([6, 15])
    // The back row's eyes are 14.5 m or a little more away: 1.2 m, and 12 cm for each 0.9 m of it.
    expect(v!.clears).toBeCloseTo(1.2 + (Math.hypot(4.5, 14.5) * 0.12) / 0.9, 3)
    expect(v!.hidden).toBeCloseTo(v!.clears - 1, 9)
    expect(v!.aside).toBeCloseTo((Math.atan2(4.5, 5.5) * 180) / Math.PI, 6)
    expect(v!.blocked).toEqual([])
    // Turned to the wall behind, nobody sees its face.
    expect(sightlines(PLAN, [{ ...screen, turn: 180 }, seats])[0]!.aside).toBeGreaterThan(90)
  })
  it('finds what stands between, and nothing that is only near', () => {
    const tower = item('Delay', 'speaker', [0, -4], [1, 4, 1])
    const [v] = sightlines(PLAN, [screen, seats, tower, item('Truss', 'truss', [0, -1], [8, 0.3, 0.3], { up: 5, hung: true })])
    expect(v!.blocked.map((b) => b.name)).toEqual(['Delay'])
    expect(v!.blocked[0]!.from).toBeGreaterThanOrEqual(3)
    expect(sightlines(PLAN, [screen, seats, { ...tower, at: [9, -4] }])[0]!.blocked).toEqual([])
  })
  it('sits in the back row, or the front', () => {
    expect(seatIn(PLAN, [screen, seats], 'Seats', 'back')).toEqual({ from: [0, 1.2, 14.5], at: [0, 2.5, -0] })
    expect(seatIn(PLAN, [screen, seats], 'Seats', 'front')!.from[2]).toBeCloseTo(5.5)
  })
  it('counts rows that rise towards the back (ADR 0347)', () => {
    const flat = sightlines(PLAN, [screen, seats])[0]!
    // Ten metres deep is eleven rows, so ten steps: 27 cm each, which is 15 cm more than the head in front. Over 15 m that
    // looks 2.5 m further down the screen than the back row's own eyes, and no further.
    const raked = { ...seats, rise: 2.7 }
    const [v] = sightlines(PLAN, [screen, raked])
    expect(v!.clears).toBeCloseTo(2.7 + 1.2 + (Math.hypot(4.5, 14.5) * (0.12 - 0.27)) / 0.9, 6)
    expect(v!.hidden).toBeCloseTo(v!.clears - 1, 9)
    expect(v!.hidden).toBeLessThan(flat.hidden / 5)
    // Half a metre a row sees all of it.
    expect(sightlines(PLAN, [screen, { ...seats, rise: 5 }])[0]!.hidden).toBe(0)
    // The front row is on the floor as before, and the back row's eyes are 2.7 m higher.
    expect(v!.near).toBeCloseTo(flat.near, 9)
    expect(v!.far).toBeCloseTo(Math.hypot(4.5, 14.5, 2.5 - (2.7 + 1.2)), 6)
    // A gentle slope, 5 cm a row, hides less than a flat floor and still some.
    const gentle = sightlines(PLAN, [screen, { ...seats, rise: 0.5 }])[0]!
    expect(gentle.clears).toBeCloseTo(0.5 + 1.2 + (Math.hypot(4.5, 14.5) * (0.12 - 0.05)) / 0.9, 6)
    expect(gentle.hidden).toBeGreaterThan(0)
    expect(gentle.hidden).toBeLessThan(flat.hidden)
    // Rows that rise towards the screen put the heads in front higher still.
    expect(sightlines(PLAN, [screen, { ...seats, rise: 0.5, turn: 180 }])[0]!.hidden).toBeGreaterThan(flat.hidden)
    // From a seat: the back row is up its steps, the front row on the floor.
    expect(seatIn(PLAN, [screen, raked], 'Seats', 'back')!.from).toEqual([0, 2.7 + 1.2, 14.5])
    expect(seatIn(PLAN, [screen, raked], 'Seats', 'front')!.from[1]).toBeCloseTo(1.2, 9)
    // A desk that hid the screen from the back of a flat floor is seen over from up the steps.
    const desk = item('Desk', 'control', [0, -4.5], [3, 1.8, 1])
    const hides = (s: LayoutItem) => sightlines(PLAN, [screen, s, desk])[0]!.blocked[0]?.from ?? 0
    expect(hides(seats)).toBeGreaterThan(0)
    expect(hides(raked)).toBeLessThan(hides(seats))
  })
})

describe('what the sums of what the seats hear are given (ADR 0347)', () => {
  const k2 = { box: 'K2' as const, boxes: ['K2', 'K2', 'K2', 'K2'], splays: [0.25, 1, 2], tilt: 2 }
  const j = { box: 'J' as const, boxes: ['J8', 'J8'], splays: [1], tilt: 0 }
  const hang = (name: string, at: [number, number], more: Partial<LayoutItem> = {}) => item(name, 'speaker', at, [1.3, 1.5, 0.5], { hung: true, up: 6, array: k2, ...more })
  const stalls = item('Stalls', 'seats', [0, -15], [20, 0.9, 18])
  it('is each line array where it is drawn, a family of boxes at a time, and the seats with their rise', () => {
    const got = soundOf(PLAN, [
      hang('Left', [-6, -1], { turn: 10 }),
      hang('Right', [6, -1], { turn: -10 }),
      item('Out fill', 'speaker', [9, -1], [0.7, 0.7, 0.4], { array: j, up: 1.2 }),
      item('Wedge', 'speaker', [0, 1], [0.6, 0.4, 0.5]),
      stalls,
      item('Balcony', 'seats', [0, -30], [20, 0.9, 9], { up: 4, rise: 3, drawing: 'old' }),
      item('Screen', 'screen', [0, 0], [6, 3, 0.1]),
    ])
    // d&b's first, as the list of boxes has them, whatever order they were put in.
    expect(got.groups.map((g) => [g.box, g.name, g.arrays.map((a) => a.name)])).toEqual([
      ['J', 'J8 or J12', ['Out fill']],
      ['K2', 'K2', ['Left', 'Right']],
    ])
    expect(got.groups[1]!.arrays[0]).toEqual({ id: 'Left', name: 'Left', array: k2, hung: true, x: -6, z: 1, up: 6, turn: 10 })
    expect(got.seats).toEqual([
      { id: 'Stalls', name: 'Stalls', x: 0, z: 15, w: 20, d: 18, turn: 0, up: 0, rise: 0 },
      { id: 'Balcony', name: 'Balcony', x: 0, z: 30, w: 20, d: 9, turn: 0, up: 4, rise: 3 },
    ])
    // A speaker sized by hand isn't in it, and what was put on another drawing may not be where it says.
    expect(got.others).toEqual(['Wedge'])
    expect(got.moved).toEqual(['Balcony'])
  })
  it('is nothing with no arrays or no seats', () => {
    expect(soundOf(PLAN, [stalls])).toEqual({ groups: [], seats: [expect.objectContaining({ id: 'Stalls' })], others: [], moved: [] })
    expect(soundOf(PLAN, [hang('Left', [-6, -1])]).seats).toEqual([])
  })
})
