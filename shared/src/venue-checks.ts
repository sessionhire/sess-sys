import { kgWords } from './load.ts'
import { arrayWeight, PA_BOX_KEYS, PA_BOXES, type PaBoxKey, type SpeakerArray } from './pa-arrays.ts'
import type { PlacedArray, SeatBlock } from './pa-sound.ts'
import { riseAt, SEAT_ROW, SEATED_HEAD, seatRows } from './seats.ts'
import { arrayOf, hangingWeight, laidOut, PANELS_ALONE, panelsOf, type LaidOut, type LayoutItem } from './venue-layout.ts'
import { drawingOf, onFloor, type OnFloor, type PlanSettings, type VenueMark } from './venue-marks.ts'

/**
 * What a job's layout means (ADR 0338), worked out from what's marked on the building and what's laid out in it: how much
 * lands on each rigging point against the limit someone typed, how far cable has to go, what won't go through a door, and
 * what the seats can see.
 *
 * Every figure here is a sum anyone could check with a pencil, and says what it leaves out. A limit is only ever the one
 * that was typed (ADR 0325): one not known is said as that, and never taken as enough. It's for finding a problem while
 * it's cheap to fix; a rigger still decides what's hung.
 */

type Item = LaidOut &
  Pick<LayoutItem, 'id' | 'hangsFrom'> & {
    /** Put on another drawing of the building, so its place isn't sure. */
    moved: boolean
    /** Its boxes, where it's a line array. */
    array: SpeakerArray | null
    /** What its panels weigh alone, where it's a screen placed from a quote. */
    panelsKg: number | null
  }
type Spot = OnFloor & { mark: VenueMark; moved: boolean }

const placed = (settings: PlanSettings, items: readonly LayoutItem[]): Item[] =>
  items.map((i) => ({ ...laidOut(settings, i), id: i.id, hangsFrom: i.hangsFrom, moved: i.drawing !== drawingOf(settings), array: arrayOf(i), panelsKg: panelsOf(i) }))
const spots = (settings: PlanSettings, marks: readonly VenueMark[]): Spot[] =>
  marks.flatMap((mark) => (mark.points[0] ? [{ ...onFloor(settings, mark.points[0]), mark, moved: mark.drawing !== drawingOf(settings) }] : []))

/** Where something on the floor is from the middle of an item, across it and in front of it. */
function within(i: Pick<LaidOut, 'x' | 'z' | 'turn'>, at: OnFloor): { across: number; front: number } {
  const a = (i.turn * Math.PI) / 180
  const [dx, dz] = [at.right - i.x, at.toward - i.z]
  return { across: dx * Math.cos(a) - dz * Math.sin(a), front: dx * Math.sin(a) + dz * Math.cos(a) }
}
/** The other way: a place on an item, on the floor. */
function outOf(i: Pick<LaidOut, 'x' | 'z' | 'turn'>, across: number, front: number): OnFloor {
  const a = (i.turn * Math.PI) / 180
  return { right: i.x + across * Math.cos(a) + front * Math.sin(a), toward: i.z - across * Math.sin(a) + front * Math.cos(a) }
}

/**
 * How a level, evenly loaded length is shared by what holds it up, as parts of one, by the three-moment equation. It's why
 * the middle one of three takes five eighths and not a third. `at` is in order along a length of `long`, each its own place.
 */
export function beamShares(at: readonly number[], long: number): number[] {
  const n = at.length
  if (n < 2) return at.map(() => 1)
  const w = 1 / long
  const span = at.slice(1).map((x, i) => x - at[i]!)
  const [left, right] = [at[0]!, long - at[n - 1]!]
  // The bending over each: an overhang's own at the ends, and between them one equation each, solved in turn.
  const bend = at.map(() => 0)
  bend[0] = (-w * left * left) / 2
  bend[n - 1] = (-w * right * right) / 2
  const c: number[] = []
  const d: number[] = []
  for (let i = 1; i < n - 1; i++) {
    const [a, b] = [span[i - 1]!, span[i]!]
    const rhs = (-w * (a ** 3 + b ** 3)) / 4 - (i === 1 ? a * bend[0]! : 0) - (i === n - 2 ? b * bend[n - 1]! : 0)
    const m = 2 * (a + b) - (i > 1 ? a * c[i - 1]! : 0)
    c[i] = b / m
    d[i] = (rhs - (i > 1 ? a * d[i - 1]! : 0)) / m
  }
  for (let i = n - 2; i > 0; i--) bend[i] = d[i]! - (i < n - 2 ? c[i]! * bend[i + 1]! : 0)
  return at.map((_, i) => {
    let r = (i === 0 ? w * left : 0) + (i === n - 1 ? w * right : 0)
    if (i > 0) r += (w * span[i - 1]!) / 2 + (bend[i - 1]! - bend[i]!) / span[i - 1]!
    if (i < n - 1) r += (w * span[i]!) / 2 + (bend[i + 1]! - bend[i]!) / span[i]!
    return r
  })
}

/** Closer along a length than this, in metres, two points hold the same place between them. */
const SAME_PLACE = 0.25
/** Farther off the thing it holds than this, a point isn't over it. */
const NOT_OVER = 1

interface Shares {
  /** By point, how much of it that point takes, as a part of one. */
  parts: Map<string, number>
  /** Points that aren't over it, so it's split evenly instead. */
  off: string[]
  /** Its middle isn't between its points, so it wouldn't hang level. */
  tips: boolean
}
function sharesOf(i: Item, from: readonly Spot[]): Shares {
  const even = new Map(from.map((p) => [p.mark.id, 1 / from.length]))
  if (i.moved || from.some((p) => p.moved)) return { parts: even, off: [], tips: false }
  const long = Math.max(i.w, i.d)
  const along = from.map((p) => {
    const { across, front } = within(i, p)
    const [on, aside] = i.w >= i.d ? [across, front] : [front, across]
    const over = Math.max(Math.abs(on) - long / 2, Math.abs(aside) - Math.min(i.w, i.d) / 2)
    return { p, on: Math.min(long, Math.max(0, on + long / 2)), over }
  })
  const off = along.filter((a) => a.over > NOT_OVER).map((a) => a.p.mark.name)
  if (off.length) return { parts: even, off, tips: false }
  along.sort((a, b) => a.on - b.on)
  const places: { on: number; at: string[] }[] = []
  for (const a of along) {
    const last = places.at(-1)
    if (last && a.on - last.on < SAME_PLACE) last.at.push(a.p.mark.id)
    else places.push({ on: a.on, at: [a.p.mark.id] })
  }
  const shares = beamShares(places.map((p) => p.on), long)
  // Held in one place, it hangs from its middle or not level.
  const tips = places.length === 1 ? Math.abs(places[0]!.on - long / 2) > Math.max(SAME_PLACE, long / 10) : shares.some((s) => s < -0.001)
  return { parts: new Map(places.flatMap((p, k) => p.at.map((id): [string, number] => [id, Math.max(0, shares[k]!) / p.at.length]))), off: [], tips }
}

export interface PointLoad {
  id: string
  name: string
  /** What's known to land on it, in kilos, rounded up. */
  kg: number
  /** What's on it with no weight, so isn't in `kg`. */
  unweighed: string[]
  /**
   * A line array on it with no weight typed (ADR 0343), each as it's said: its boxes are in `kg` at their maker's weight,
   * and its frame where that was read, which is the least it can weigh and not all of it.
   */
  partly: string[]
  limitKg: number | null
  source: string
  /** What hangs from it. */
  holds: string[]
  is: 'over' | 'within' | 'unsure'
}
export interface Weights {
  points: PointLoad[]
  /** Hung, and not said from what. */
  loose: string[]
  /** Hung from points that aren't over it. */
  off: { name: string; points: string[] }[]
  tips: string[]
}

/** What lands on each rigging point something hangs from, the ones over their limit first. */
export function weightsOn(settings: PlanSettings, marks: readonly VenueMark[], items: readonly LayoutItem[]): Weights {
  const points = spots(settings, marks).filter((p) => p.mark.kind === 'rigging')
  const on = new Map<string, { kg: number; unweighed: string[]; partly: string[]; holds: string[] }>()
  const out: Weights = { points: [], loose: [], off: [], tips: [] }
  for (const i of placed(settings, items)) {
    if (!i.hung) continue
    const from = points.filter((p) => i.hangsFrom.includes(p.mark.id))
    if (!from.length) {
      out.loose.push(i.name)
      continue
    }
    const { parts, off, tips } = sharesOf(i, from)
    if (off.length) out.off.push({ name: i.name, points: off })
    if (tips) out.tips.push(i.name)
    for (const [id, part] of parts) {
      const p = on.get(id) ?? { kg: 0, unweighed: [], partly: [], holds: [] }
      p.holds.push(i.name)
      const hangs = hangingWeight(i)
      if (hangs.panelsAlone) {
        // A screen at its panels' weight: the bars, truss and motors can't be in it, so this is the least it could be (ADR 0368).
        p.kg += hangs.kg! * part
        p.partly.push(`${i.name} is counted as ${PANELS_ALONE}, with no bars, truss or motors`)
      } else if (i.weightKg !== null) p.kg += i.weightKg * part
      else if (i.array) {
        const known = arrayWeight(i.array, true)
        p.kg += known.kg * part
        p.partly.push(`${i.name} is counted as its boxes${known.frame ? ' and frame' : ''} alone, as no weight is given for it`)
      } else p.unweighed.push(i.name)
      on.set(id, p)
    }
  }
  const order = { over: 0, unsure: 1, within: 2 }
  out.points = points
    .flatMap(({ mark }) => {
      const p = on.get(mark.id)
      if (!p) return []
      const kg = Math.ceil(p.kg - 1e-6)
      const short = p.unweighed.length > 0 || p.partly.length > 0
      const is = mark.loadKg !== null && kg > mark.loadKg ? ('over' as const) : mark.loadKg === null || short ? ('unsure' as const) : ('within' as const)
      return [{ id: mark.id, name: mark.name, kg, unweighed: p.unweighed, partly: p.partly, limitKg: mark.loadKg, source: mark.source, holds: p.holds, is }]
    })
    .sort((a, b) => order[a.is] - order[b.is] || a.name.localeCompare(b.name, 'en-IE', { numeric: true }))
  return out
}

/** "About 312 kg of the 500 kg it holds". */
export function pointInWords(p: PointLoad): string {
  const kg = `${p.unweighed.length || p.partly.length ? 'at least' : 'about'} ${kgWords(p.kg)}`
  const said =
    p.kg === 0
      ? p.limitKg === null
        ? 'weight and load limit not known'
        : `weight not known · holds up to ${kgWords(p.limitKg)}`
      : p.limitKg === null
        ? `${kg} · load limit not known`
        : p.is === 'over'
          ? `${kg}, ${kgWords(p.kg - p.limitKg)} over the ${kgWords(p.limitKg)} it holds`
          : `${kg} of the ${kgWords(p.limitKg)} it holds`
  return said.charAt(0).toUpperCase() + said.slice(1)
}
export const WEIGHTS_ARE = "Worked out as if each thing hangs level with its weight spread evenly. Starting, stopping and anything added later aren't in it. A rigger has to check it before anything is hung."

/** What takes power, and what's fed from the control position. */
const PLUGGED: readonly LaidOut['kind'][] = ['screen', 'speaker', 'projector', 'control']
const FED: readonly LaidOut['kind'][] = ['screen', 'speaker', 'projector']

export interface Run {
  /** The thing it goes to. */
  id: string
  to: string
  from: string
  /** Square across the floor, and up or down at the ends, in metres. */
  floor: number
  rise: number
  metres: number
}
export interface Runs {
  power: Run[]
  signal: Run[]
  /** Something here takes power, and no supply is marked. */
  noPower: boolean
}

/** How far cable goes to each thing: from the nearest supply that's marked, and from the nearest control position. The longest first. */
export function runsTo(settings: PlanSettings, marks: readonly VenueMark[], items: readonly LayoutItem[]): Runs {
  const all = placed(settings, items)
  const supplies = spots(settings, marks)
    .filter((p) => p.mark.kind === 'power')
    .map((p) => ({ name: p.mark.name, right: p.right, toward: p.toward }))
  const controls = all.filter((i) => i.kind === 'control').map((i) => ({ name: i.name, right: i.x, toward: i.z }))
  const run = (i: Item, froms: readonly ({ name: string } & OnFloor)[]): Run[] => {
    // To the nearest place on it, as a cable meets the end of a screen, not its middle.
    const near = froms
      .map((f) => {
        const at = within(i, f)
        const to = outOf(i, Math.max(-i.w / 2, Math.min(i.w / 2, at.across)), Math.max(-i.d / 2, Math.min(i.d / 2, at.front)))
        return { name: f.name, floor: Math.abs(f.right - to.right) + Math.abs(f.toward - to.toward) }
      })
      .sort((a, b) => a.floor - b.floor)[0]
    if (!near) return []
    // Something hung is met from over it; anything else from the floor it's off.
    const rise = i.hung ? Math.max(0, i.up + i.h) : Math.max(0, i.up)
    return [{ id: i.id, to: i.name, from: near.name, floor: near.floor, rise, metres: Math.ceil(near.floor + rise - 1e-6) }]
  }
  const longest = (a: Run, b: Run) => b.metres - a.metres || a.to.localeCompare(b.to, 'en-IE', { numeric: true })
  const plugged = all.filter((i) => PLUGGED.includes(i.kind))
  return {
    power: plugged.flatMap((i) => run(i, supplies)).sort(longest),
    signal: all.filter((i) => FED.includes(i.kind)).flatMap((i) => run(i, controls)).sort(longest),
    noPower: plugged.length > 0 && !supplies.length,
  }
}
const whole = (n: number) => `${Math.round(n)} m`
export const runInWords = (r: Run) => `About ${r.metres} m from ${r.from}${r.rise >= 0.5 ? `: ${whole(r.floor)} across the floor and ${whole(r.rise)} up` : ''}`
export const RUNS_ARE = 'Square across the floor and straight up, from the nearest one marked. Add what you need for slack and for going round things.'

/** What comes in one piece. Truss, screens, stage, control and seats come in parts, so their size here isn't what's carried. */
const ONE_PIECE: readonly LaidOut['kind'][] = ['speaker', 'projector', 'other']
/** What of it is carried in: an array comes in a box at a time, and anything else whole. */
function carried(i: LayoutItem): [number, number, number] {
  const array = arrayOf(i)
  if (!array) return [i.width, i.height, i.depth]
  const box = PA_BOXES[array.box]
  return [box.w, Math.max(...box.versions.map((v) => v.h)), box.d]
}
export interface DoorCheck {
  id: string
  name: string
  wide: number
  high: number
  /** What won't go through it any way round, and what only goes through on its side or end. */
  never: string[]
  turned: string[]
}
export interface Doors {
  doors: DoorCheck[]
  /** How many things were tried. */
  tried: number
  /** Doors with no size, so not tried. */
  unmeasured: string[]
}

export function throughDoors(marks: readonly VenueMark[], items: readonly LayoutItem[]): Doors {
  const pieces = items.filter((i) => ONE_PIECE.includes(i.kind))
  const doors = marks.filter((m) => m.kind === 'door')
  return {
    tried: pieces.length,
    unmeasured: doors.filter((m) => m.width === null || m.high === null).map((m) => m.name),
    doors: doors.flatMap(({ id, name, width: wide, high }) => {
      if (wide === null || high === null) return []
      const never: string[] = []
      const turned: string[] = []
      for (const i of pieces) {
        const [width, height, depth] = carried(i)
        if (Math.min(width, depth) <= wide && height <= high) continue
        const [a, b] = [width, height, depth].sort((x, y) => x - y) as [number, number, number]
        ;(a <= Math.min(wide, high) && b <= Math.max(wide, high) ? turned : never).push(i.name)
      }
      return [{ id, name, wide, high, never, turned }]
    }),
  }
}

/** Someone sitting down: their eye off the floor, the top of the head in front over that, and from one row to the next, in metres. */
export const SEATED = { eye: SEATED_HEAD, over: 0.12, row: SEAT_ROW }
/** How high the floor is under a place in a block of seats, `front` metres from its middle towards its back: a step up each row where it rises (ADR 0347). */
const floorIn = (s: Pick<LaidOut, 'up' | 'd' | 'rise'>, front: number) => s.up + riseAt(s.rise ?? 0, s.d, front / s.d + 0.5)

export interface Sightline {
  seatsId: string
  seats: string
  screen: string
  /** From the nearest and the farthest seat to the middle of the screen, in metres. */
  near: number
  far: number
  /** How far to the side of straight on the worst seat is, in degrees; 90 or more can't see the front of it. */
  aside: number
  /** How much of the bottom of it the head in front hides from the back row, in metres, and where its bottom edge would clear them. */
  hidden: number
  clears: number
  /** What stands or hangs between them, and from how many of the nine places tried in the block it hides some of the screen. */
  blocked: { name: string; from: number }[]
}

/** Whether the line from one place to another goes through a box. */
function through(i: LaidOut, a: readonly [number, number, number], b: readonly [number, number, number]): boolean {
  const [p, q] = [a, b].map(([x, y, z]) => {
    const w = within(i, { right: x, toward: z })
    return [w.across, y - i.up - i.h / 2, w.front]
  }) as [number[], number[]]
  const half = [i.w / 2, i.h / 2, i.d / 2]
  let [from, to] = [0, 1]
  for (let k = 0; k < 3; k++) {
    const d = q[k]! - p[k]!
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(p[k]!) > half[k]!) return false
      continue
    }
    const [t, u] = [(-half[k]! - p[k]!) / d, (half[k]! - p[k]!) / d]
    from = Math.max(from, Math.min(t, u))
    to = Math.min(to, Math.max(t, u))
    if (from > to) return false
  }
  return true
}

/** What each block of seats sees of each screen. */
export function sightlines(settings: PlanSettings, items: readonly LayoutItem[]): Sightline[] {
  const all = placed(settings, items)
  const screens = all.filter((i) => i.kind === 'screen')
  return all
    .filter((i) => i.kind === 'seats')
    .flatMap((s) =>
      screens.map((o): Sightline => {
        const middle = o.up + o.h / 2
        // Half a metre in from the edges: where someone's head is, not where the block ends.
        const [x, z] = [Math.max(0, s.w / 2 - 0.5), Math.max(0, s.d / 2 - 0.5)]
        // Each place with its own eye: where the block rises, the rows behind sit higher.
        const from = [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((f) => ({ ...outOf(s, a * x, f * z), front: f * z, eye: floorIn(s, f * z) + SEATED.eye })))
        const seen = from.map((p) => {
          const { across, front } = within(o, p)
          return { p, flat: Math.hypot(across, front), far: Math.hypot(across, front, middle - p.eye), aside: (Math.atan2(Math.abs(across), front) * 180) / Math.PI }
        })
        const last = seen.reduce((a, b) => (b.flat > a.flat ? b : a))
        const back = last.flat
        // The head in front is a row nearer the screen: a step lower where the rows rise away from it, and a step higher where they rise towards it.
        const rows = seatRows(s.d)
        const step = rows > 1 ? (s.rise ?? 0) / (rows - 1) : 0
        const drop = within(s, { right: o.x, toward: o.z }).front < last.p.front ? step : -step
        // Only with a row in front of the back one.
        const clears = Math.max(s.w, s.d) >= SEATED.row * 2 && back > 0 ? last.p.eye + (back * (SEATED.over - drop)) / SEATED.row : 0
        const targets = [
          [0, 0],
          ...[-0.45, 0.45].flatMap((a) => [-0.45, 0.45].map((b) => [a, b])),
        ].map(([a, b]) => {
          const at = outOf(o, a! * o.w, o.d / 2)
          return [at.right, middle + b! * o.h, at.toward] as const
        })
        const blocked = all
          .filter((i) => i.id !== o.id && i.kind !== 'seats' && i.kind !== 'deck')
          .flatMap((i) => {
            const n = from.filter((p) => targets.some((t) => through(i, [p.right, p.eye, p.toward], t))).length
            return n ? [{ name: i.name, from: n }] : []
          })
          .sort((a, b) => b.from - a.from || a.name.localeCompare(b.name))
        return {
          seatsId: s.id,
          seats: s.name,
          screen: o.name,
          near: Math.min(...seen.map((v) => v.far)),
          far: Math.max(...seen.map((v) => v.far)),
          aside: Math.max(...seen.map((v) => v.aside)),
          hidden: Math.min(o.h, Math.max(0, clears - o.up)),
          clears,
          blocked,
        }
      })
    )
}
export const PLACES_TRIED = 9
/** Beyond this to the side, a flat picture looks less than half as wide as it is. */
export const HALF_AS_WIDE = 60

/** One seat of a block, sitting down: the middle of the back row, or of the front, and what it looks at. */
export function seatIn(settings: PlanSettings, items: readonly LayoutItem[], seatsId: string, row: 'back' | 'front'): { from: [number, number, number]; at: [number, number, number] } | undefined {
  const all = placed(settings, items)
  const s = all.find((i) => i.id === seatsId)
  if (!s) return undefined
  const screens = all.filter((i) => i.kind === 'screen')
  const near = screens.sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z))[0]
  // The rows run across the way to the screen; with none, the seats look to the stage.
  const to = near ?? { x: s.x, z: s.z - 100, up: SEATED.eye, h: 0 }
  const edges = [s.d / 2 - 0.5, 0.5 - s.d / 2]
    .map((front) => ({ ...outOf(s, 0, front), floor: floorIn(s, front) }))
    .sort((a, b) => Math.hypot(a.right - to.x, a.toward - to.z) - Math.hypot(b.right - to.x, b.toward - to.z))
  const seat = edges[row === 'front' ? 0 : 1]!
  return { from: [seat.right, seat.floor + SEATED.eye, seat.toward], at: [to.x, to.up + to.h / 2, to.z] }
}

/** A job's line arrays of one family of boxes, as the sums take them. */
export interface SoundGroup {
  box: PaBoxKey
  /** The family as a list names it: "J8 or J12". */
  name: string
  arrays: PlacedArray[]
}
export interface SoundOf {
  /**
   * The line arrays, a family of boxes at a time (ADR 0347). Nothing here says how loud one maker's box is against
   * another's, so two families are never added together: each is worked out as if it played alone.
   */
  groups: SoundGroup[]
  seats: SeatBlock[]
  /** Speakers that aren't line arrays, which aren't in it. */
  others: string[]
  /** Arrays and seats put on another drawing of the building, so where they are isn't sure. */
  moved: string[]
}

/** What a job's layout gives the sums of what the seats hear: its line arrays and its blocks of seats, each where it's drawn. */
export function soundOf(settings: PlanSettings, items: readonly LayoutItem[]): SoundOf {
  const all = placed(settings, items)
  const of = new Map<PaBoxKey, PlacedArray[]>()
  for (const i of all) if (i.array) of.set(i.array.box, [...(of.get(i.array.box) ?? []), { id: i.id, name: i.name, array: i.array, hung: i.hung, x: i.x, z: i.z, up: i.up, turn: i.turn }])
  return {
    groups: PA_BOX_KEYS.flatMap((box) => (of.has(box) ? [{ box, name: PA_BOXES[box].name, arrays: of.get(box)! }] : [])),
    seats: all.filter((i) => i.kind === 'seats').map((i) => ({ id: i.id, name: i.name, x: i.x, z: i.z, w: i.w, d: i.d, turn: i.turn, up: i.up, rise: i.rise ?? 0 })),
    others: all.filter((i) => i.kind === 'speaker' && !i.array).map((i) => i.name),
    moved: all.filter((i) => i.moved && (i.array || i.kind === 'seats')).map((i) => i.name),
  }
}
