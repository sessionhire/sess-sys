/**
 * Whether an LED screen fits in a venue's 3D plan (ADR 0325): what it would go through, how much room there is round it,
 * and what it stands on. Worked out from the triangles the plan is drawn with, in metres: x to the audience's right, y up,
 * z towards the audience. No drawing here, so it can be tested without one; ScreenInRoom.tsx draws it.
 *
 * It's a first look against a plan, not a survey. A floor plan has no ceiling, its walls' heights are mostly guesses, and
 * what the plan leaves out isn't there to be hit, so anything it can't tell is said as that rather than as fitting.
 */

import type { ScreenAt } from './quotes.ts'

/** A screen's size, in metres. */
export interface ScreenSize {
  w: number
  h: number
}
export type RoomStands = 'hung' | 'ground'

/** The plan as it's drawn: nine numbers a triangle, and how far the whole drawing goes, its floor lines too. */
export interface Room {
  triangles: Float32Array
  extent: { x0: number; x1: number; z0: number; z1: number }
  /** The top of the tallest thing stood up in it; 0 where nothing is. */
  top: number
}

/** How thick a screen is taken to be. */
export const SCREEN_DEPTH = 0.1
/** What a ground-stacked screen's uprights and base plates want behind it. */
export const LEGS_BEHIND = 1
/** What a hung screen's truss and motors want above it. */
export const RIG_ABOVE = 1
/** Touching isn't going through: a screen on a stage, or against a wall. */
const TOUCH = 0.02
/** How far up a ground-stacked screen steps as it's moved onto something: a stage, not a balcony or a roof. */
export const STEP_UP = 1.5

/** The room round a screen, in metres; null where nothing is drawn that way. */
export interface RoomRound {
  /** It goes through something. */
  hits: boolean
  /** Left and right as the audience sees it. */
  left: number | null
  right: number | null
  behind: number | null
  inFront: number | null
  above: number | null
  /** The highest and the lowest of what's under it, the floor being 0. */
  under: { high: number; low: number }
  outside: boolean
}

type Point = [number, number, number]

/** The part of a shape between two planes across one axis. */
function between(shape: Point[], axis: 0 | 1 | 2, lo: number, hi: number): Point[] {
  for (const [edge, side] of [[lo, 1], [hi, -1]] as const) {
    const out: Point[] = []
    for (let i = 0; i < shape.length; i++) {
      const a = shape[i]!
      const b = shape[(i + 1) % shape.length]!
      const da = (a[axis] - edge) * side
      const db = (b[axis] - edge) * side
      if (da >= 0) out.push(a)
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db)
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t])
      }
    }
    shape = out
    if (!shape.length) break
  }
  return shape
}

/** The corners of a screen on the floor, in the plan's own metres. */
export function footOf(size: ScreenSize, at: ScreenAt): [number, number][] {
  const a = (at.turn * Math.PI) / 180
  const [cos, sin] = [Math.cos(a), Math.sin(a)]
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, k]) => {
    const [x, z] = [(i * size.w) / 2, (k * SCREEN_DEPTH) / 2]
    return [at.x + x * cos + z * sin, at.z - x * sin + z * cos]
  })
}

/** Every triangle as the screen sees it: its middle at 0, its own left and right along x. `each` is told of those that could matter. */
function asSeen(room: Room, at: ScreenAt, each: (a: Point, b: Point, c: Point) => void) {
  const a = (at.turn * Math.PI) / 180
  const [cos, sin] = [Math.cos(a), Math.sin(a)]
  const t = room.triangles
  const point = (i: number): Point => {
    const [dx, dz] = [t[i]! - at.x, t[i + 2]! - at.z]
    return [dx * cos - dz * sin, t[i + 1]!, dx * sin + dz * cos]
  }
  for (let i = 0; i + 8 < t.length; i += 9) each(point(i), point(i + 3), point(i + 6))
}

/** The points along a screen's foot what's under it is looked for at. */
const ALONG = 11
/** How high a triangle is over one point of the floor, if it's over it at all. */
function over(a: Point, b: Point, c: Point, x: number, z: number): number | undefined {
  const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2])
  // Upright, seen edge on from above.
  if (Math.abs(d) < 1e-9) return undefined
  const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d
  const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d
  const w = 1 - u - v
  return u >= -1e-6 && v >= -1e-6 && w >= -1e-6 ? u * a[1] + v * b[1] + w * c[1] : undefined
}

/** What's under a screen's foot, no higher than `most`: the highest and the lowest, the floor being 0. */
export function underneath(room: Room, size: ScreenSize, at: ScreenAt, most: number): { high: number; low: number } {
  const found = new Array<number>(ALONG).fill(0)
  const reach = size.w / 2 - TOUCH
  asSeen(room, at, (a, b, c) => {
    if (Math.min(a[0], b[0], c[0]) > reach || Math.max(a[0], b[0], c[0]) < -reach || Math.min(a[2], b[2], c[2]) > 0 || Math.max(a[2], b[2], c[2]) < 0) return
    for (let i = 0; i < ALONG; i++) {
      const y = over(a, b, c, -reach + (2 * reach * i) / (ALONG - 1), 0)
      if (y !== undefined && y <= most && y > found[i]!) found[i] = y
    }
  })
  return { high: Math.max(...found), low: Math.min(...found) }
}

/** The room round a screen where it is. */
export function roomRound(room: Room, size: ScreenSize, at: ScreenAt): RoomRound {
  const half = [size.w / 2, SCREEN_DEPTH / 2] as const
  // The screen, a touch smaller than it is.
  const box = [
    [-half[0] + TOUCH, half[0] - TOUCH],
    [at.up + TOUCH, at.up + size.h - TOUCH],
    [-half[1] + TOUCH, half[1] - TOUCH],
  ] as const
  // How far the nearest thing is each way: what's level with the screen that way, and how near its near side is.
  const ways = [
    { key: 'left', axis: 0, sign: -1 },
    { key: 'right', axis: 0, sign: 1 },
    { key: 'behind', axis: 2, sign: -1 },
    { key: 'inFront', axis: 2, sign: 1 },
    { key: 'above', axis: 1, sign: 1 },
  ] as const
  const near: Record<(typeof ways)[number]['key'], number | null> = { left: null, right: null, behind: null, inFront: null, above: null }
  let hits = false
  asSeen(room, at, (a, b, c) => {
    const tri: Point[] = [a, b, c]
    const lo = [0, 1, 2].map((k) => Math.min(a[k]!, b[k]!, c[k]!))
    const hi = [0, 1, 2].map((k) => Math.max(a[k]!, b[k]!, c[k]!))
    const level = (k: 0 | 1 | 2) => hi[k]! >= box[k][0] && lo[k]! <= box[k][1]
    const [x, y, z] = [level(0), level(1), level(2)]
    if (x && y && z && !hits) {
      const inside = between(between(between(tri, 0, ...box[0]), 1, ...box[1]), 2, ...box[2])
      if (inside.length) hits = true
    }
    for (const w of ways) {
      if (w.axis === 0 ? !(y && z) : w.axis === 1 ? !(x && z) : !(x && y)) continue
      const face = w.sign > 0 ? box[w.axis][1] : box[w.axis][0]
      if (w.sign > 0 ? hi[w.axis]! < face : lo[w.axis]! > face) continue
      let part = tri
      for (const k of [0, 1, 2] as const) if (k !== w.axis) part = between(part, k, ...box[k])
      // The part of it past the screen's own side.
      part = between(part, w.axis, ...(w.sign > 0 ? ([face, Infinity] as const) : ([-Infinity, face] as const)))
      for (const p of part) {
        const gap = Math.max(0, (p[w.axis] - face) * w.sign - TOUCH)
        const was = near[w.key]
        if (was === null || gap < was) near[w.key] = gap
      }
    }
  })
  const { x0, x1, z0, z1 } = room.extent
  return { hits, ...near, under: underneath(room, size, at, at.up + TOUCH), outside: footOf(size, at).some(([x, z]) => x < x0 - TOUCH || x > x1 + TOUCH || z < z0 - TOUCH || z > z1 + TOUCH) }
}

/** What the plan says of a screen where it is: what's wrong with it, or to check, worst first. */
export interface RoomSaid {
  tone: 'ok' | 'check' | 'bad'
  head: string
  notes: { tone: 'check' | 'bad'; text: string }[]
}

/** "3.2 m", or "12 m" once a tenth no longer matters. */
export const roomMetres = (m: number) => `${(m >= 10 ? Math.round(m) : Math.round(m * 10) / 10).toLocaleString('en-IE')} m`

export function roomSays(room: Room, size: ScreenSize, stands: RoomStands, at: ScreenAt, r: RoomRound): RoomSaid {
  const notes: RoomSaid['notes'] = []
  const bad = (text: string) => notes.push({ tone: 'bad', text })
  const check = (text: string) => notes.push({ tone: 'check', text })
  if (at.up < -TOUCH) bad('Part of it is under the floor.')
  if (r.hits) bad('It goes through something in the plan.')
  const { high, low } = r.under
  if (stands === 'ground' && at.up >= -TOUCH) {
    if (at.up - high > 0.05) bad(`There’s nothing under it: it’s ${roomMetres(at.up - high)} up in the air.`)
    else if (high - low > 0.05) bad(`Part of it hangs over the edge, ${roomMetres(high - low)} above what’s below.`)
  }
  if (r.outside) check('It’s partly outside the plan.')
  if (stands === 'ground' && !r.hits && r.behind !== null && r.behind < LEGS_BEHIND) check(`There’s ${roomMetres(r.behind)} behind it. Its uprights and base plates want about ${roomMetres(LEGS_BEHIND)}.`)
  if (stands === 'hung' && !r.hits && r.above !== null && r.above < RIG_ABOVE) check(`There’s ${roomMetres(r.above)} above it. Truss and motors want about ${roomMetres(RIG_ABOVE)}.`)
  const top = at.up + size.h
  const flat = !room.triangles.length
  if (flat) check('Nothing in this plan is stood up as a wall or a platform, so what the screen would meet can’t be told.')
  // Only where there's nothing over it: under a roof that's drawn, the room above is measured.
  else if (r.above === null && top > room.top + TOUCH) check(`Its top is at ${roomMetres(top)}, higher than the ${roomMetres(room.top)} the plan goes up to. Check the height with the venue.`)
  const tone = notes.some((n) => n.tone === 'bad') ? 'bad' : notes.length ? 'check' : 'ok'
  return { tone, head: { bad: 'It doesn’t fit there', check: flat ? 'Can’t tell from this plan' : 'It fits, with something to check', ok: 'It fits, going by the plan' }[tone], notes }
}

/** A stage or another platform in the plan, from above. */
export interface Platform {
  x0: number
  x1: number
  z0: number
  z1: number
  top: number
}

/** Between two screens side by side, to start with. */
const APART = 0.5

/**
 * Where a quote's screens start: side by side across the back of the biggest platform, or of the room where there's none, a
 * ground-stacked one on it with room for its legs behind, a hung one two metres above.
 */
export function startAt(room: Room, platforms: readonly Platform[], screens: readonly { size: ScreenSize; stands: RoomStands }[]): ScreenAt[] {
  const stage = [...platforms].sort((a, b) => (b.x1 - b.x0) * (b.z1 - b.z0) - (a.x1 - a.x0) * (a.z1 - a.z0))[0]
  const { x0, x1, z0, z1 } = stage ?? room.extent
  const wide = screens.reduce((t, s) => t + s.size.w, 0) + APART * Math.max(0, screens.length - 1)
  const back = z0 + Math.min((z1 - z0) / 2, LEGS_BEHIND + 0.2)
  let x = (x0 + x1) / 2 - wide / 2
  return screens.map(({ size, stands }) => {
    const at: ScreenAt = { x: round(x + size.w / 2), z: round(back), up: 0, turn: 0 }
    x += size.w + APART
    const floor = stage ? stage.top : underneath(room, size, at, STEP_UP).high
    return { ...at, up: round(stands === 'hung' ? floor + 2 : floor) }
  })
}

/** To the centimetre, as it's typed and kept. */
export const round = (m: number) => Math.round(m * 100) / 100 || 0

/** A ground-stacked screen at the height of what it's now over; a hung one stays at the height it was. */
export function settled(room: Room, size: ScreenSize, stands: RoomStands, at: ScreenAt): ScreenAt {
  return stands === 'hung' ? at : { ...at, up: round(underneath(room, size, at, Math.max(0, at.up) + STEP_UP).high) }
}
