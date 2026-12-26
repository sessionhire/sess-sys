import { describe, expect, it } from 'vitest'
import { footOf, roomRound, roomSays, settled, startAt, type Room } from '../src/screen-room.ts'
import { pictureStands, screensMark, type QuoteLine, type QuotePicture } from '../src/index.ts'

/** A wall from one point of the floor to another, and a platform's top and sides. */
const wall = (ax: number, az: number, bx: number, bz: number, h: number) => [ax, 0, az, bx, 0, bz, bx, h, bz, ax, 0, az, bx, h, bz, ax, h, az]
const slab = (x0: number, x1: number, z0: number, z1: number, y: number) => [x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z0, x1, y, z1, x0, y, z1]
const hall = (...more: number[][]): Room => ({
  triangles: new Float32Array([wall(-20, -12, 20, -12, 6), wall(20, -12, 20, 12, 6), wall(20, 12, -20, 12, 6), wall(-20, 12, -20, -12, 6), ...more].flat()),
  extent: { x0: -20, x1: 20, z0: -12, z1: 12 },
  top: 6,
})
const STAGE = { x0: -6, x1: 6, z0: -11, z1: -3, top: 1.2 }
const stage = [slab(-6, 6, -11, -3, 1.2), wall(-6, -11, 6, -11, 1.2), wall(6, -11, 6, -3, 1.2), wall(6, -3, -6, -3, 1.2), wall(-6, -3, -6, -11, 1.2)]
const size = { w: 5, h: 3 }

describe('the room round a screen', () => {
  it('measures each way to the nearest thing level with it', () => {
    const room = hall(...stage)
    const at = { x: 1, z: -9, up: 1.2, turn: 0 }
    const r = roomRound(room, size, at)
    expect(r.hits).toBe(false)
    expect(r.left).toBeCloseTo(18.5, 1)
    expect(r.right).toBeCloseTo(16.5, 1)
    expect(r.behind).toBeCloseTo(2.95, 1)
    expect(r.inFront).toBeCloseTo(20.95, 1)
    expect(r.above).toBeNull()
    expect(r.under.high).toBeCloseTo(1.2)
    expect(r.under.low).toBeCloseTo(1.2)
    expect(roomSays(room, size, 'ground', at, r)).toEqual({ tone: 'ok', head: 'It fits, going by the plan', notes: [] })
  })

  it('finds a thin post no corner of the screen is near', () => {
    const room = hall(wall(0.4, -5, 0.5, -5, 6))
    const at = { x: 0, z: -5, up: 0, turn: 0 }
    expect(roomRound(room, size, at).hits).toBe(true)
    expect(roomRound(room, size, { ...at, z: -4 }).behind).toBeCloseTo(0.95, 1)
    expect(roomSays(room, size, 'ground', at, roomRound(room, size, at)).tone).toBe('bad')
  })

  it('turns with the screen: left and right are the audience’s as they face it', () => {
    // Turned to face the audience's right, its own left is towards the audience.
    const r = roomRound(hall(), size, { x: 0, z: 0, up: 0, turn: 90 })
    expect(r.behind).toBeCloseTo(19.95, 1)
    expect(r.left).toBeCloseTo(9.5, 1)
    expect(r.right).toBeCloseTo(9.5, 1)
    const near = roomRound(hall(), size, { x: 0, z: 5, up: 0, turn: 90 })
    expect(near.left).toBeCloseTo(4.5, 1)
    expect(near.right).toBeCloseTo(14.5, 1)
    expect(footOf(size, { x: 0, z: 5, up: 0, turn: 90 }).map(([, z]) => Math.round(z * 10) / 10).sort((a, b) => a - b)).toEqual([2.5, 2.5, 7.5, 7.5])
  })

  it('says when it goes through a wall, hangs over an edge, or has nothing under it', () => {
    const room = hall(...stage)
    const says = (at: { x: number; z: number; up: number; turn: number }, stands: 'hung' | 'ground' = 'ground') => roomSays(room, size, stands, at, roomRound(room, size, at)).notes.map((n) => n.text)
    expect(says({ x: 19, z: 0, up: 0, turn: 0 })).toEqual(['It goes through something in the plan.', 'It’s partly outside the plan.'])
    expect(says({ x: 5, z: -8, up: 1.2, turn: 0 })).toEqual(['Part of it hangs over the edge, 1.2 m above what’s below.'])
    expect(says({ x: 0, z: 5, up: 1, turn: 0 })).toEqual(['There’s nothing under it: it’s 1 m up in the air.'])
    expect(says({ x: 0, z: 5, up: 1, turn: 0 }, 'hung')).toEqual([])
    expect(says({ x: 0, z: -11.5, up: 0, turn: 0 }, 'hung')).toEqual([])
    expect(says({ x: 14, z: -11.5, up: 0, turn: 0 })).toEqual(['There’s 0.5 m behind it. Its uprights and base plates want about 1 m.'])
    expect(says({ x: 0, z: 5, up: 4, turn: 0 }, 'hung')).toEqual(['Its top is at 7 m, higher than the 6 m the plan goes up to. Check the height with the venue.'])
  })

  it('measures to a roof that’s drawn, and says a plan with nothing stood up can’t tell', () => {
    const roofed = hall(slab(-20, 20, -12, 12, 6))
    const at = { x: 0, z: 0, up: 2.5, turn: 0 }
    const r = roomRound(roofed, size, at)
    expect(r.above).toBeCloseTo(0.5, 1)
    expect(roomSays(roofed, size, 'hung', at, r).notes.map((n) => n.text)).toEqual(['There’s 0.5 m above it. Truss and motors want about 1 m.'])
    const flat: Room = { triangles: new Float32Array(), extent: { x0: -5, x1: 5, z0: -5, z1: 5 }, top: 0 }
    const f = roomRound(flat, size, { x: 0, z: 0, up: 0, turn: 0 })
    expect(roomSays(flat, size, 'ground', { x: 0, z: 0, up: 0, turn: 0 }, f).head).toBe('Can’t tell from this plan')
  })
})

describe('where a screen starts, and what it settles on', () => {
  it('starts at the back of the biggest platform, side by side', () => {
    const room = hall(...stage)
    const ground = { size, stands: 'ground' as const }
    expect(startAt(room, [{ x0: 10, x1: 12, z0: 0, z1: 2, top: 0.4 }, STAGE], [ground])).toEqual([{ x: 0, z: -9.8, up: 1.2, turn: 0 }])
    const two = startAt(room, [STAGE], [ground, { size, stands: 'hung' }])
    expect(two).toEqual([{ x: -2.75, z: -9.8, up: 1.2, turn: 0 }, { x: 2.75, z: -9.8, up: 3.2, turn: 0 }])
    expect(startAt(hall(), [], [ground])).toEqual([{ x: 0, z: -10.8, up: 0, turn: 0 }])
  })

  it('steps a ground stack on and off a stage but not onto a roof, and leaves a hung one be', () => {
    const room = hall(...stage, slab(-20, 20, -12, 12, 6))
    expect(settled(room, size, 'ground', { x: 0, z: -8, up: 0, turn: 0 }).up).toBe(1.2)
    expect(settled(room, size, 'ground', { x: 0, z: 5, up: 1.2, turn: 0 }).up).toBe(0)
    expect(settled(room, size, 'hung', { x: 0, z: -8, up: 3, turn: 0 }).up).toBe(3)
  })
})

describe('whether a quote’s picture is still of its screens', () => {
  const line = (over: Partial<QuoteLine> = {}) => ({ qty: 1, screen: { panel: 'p1', cols: 10, rows: 6, stands: 'hung' }, ...over }) as QuoteLine
  const lines = [line(), { qty: 60, modelId: 'p1' } as QuoteLine]
  const picture: QuotePicture = { plan: 'a', mark: screensMark(lines), places: [{ x: 0, z: 0, up: 1, turn: 0 }], venueId: 'v1', venue: 'The hall', width: 1600, height: 900, at: '2026-12-26T10:00:00Z' }

  it('stands while the screens and the venue are the same, whatever the rest of the quote does', () => {
    expect(pictureStands({ picture, lines: [...lines, { qty: 2, what: 'A van' } as unknown as QuoteLine] }, 'v1')).toBe(true)
    expect(pictureStands({ picture, lines }, 'v2')).toBe(false)
    expect(pictureStands({ picture, lines }, undefined)).toBe(false)
    expect(pictureStands({ picture, lines: [line({ qty: 2 })] }, 'v1')).toBe(false)
    expect(pictureStands({ picture, lines: [line({ screen: { panel: 'p1', cols: 10, rows: 6, stands: 'ground' } })] }, 'v1')).toBe(false)
    expect(pictureStands({ lines }, 'v1')).toBe(false)
  })
})
