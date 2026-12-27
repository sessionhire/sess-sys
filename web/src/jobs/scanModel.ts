import { plural } from '@sh/shared'
import { ShapeUtils, Vector2 } from 'three'
import { closeGlb, packModel } from '../venue/file.ts'
import type { FoundDoor } from './phoneScan.ts'

/**
 * What the iPhone's lidar saw, made into a model (ADR 0337). A room scan is walls, doors and furniture as flat pieces with
 * where each stands: the walls are cut where a door, a window or an opening is in them, everything is turned square and put
 * round its middle, and each kind is a part of its own, which the 3D view has as a layer. A shape scan is triangles as they
 * were caught, sorted by what the phone took each to be.
 */

type P3 = [number, number, number]
type P2 = [number, number]
/** Column by column, as the phone has it: along, up, out, then where its middle is. */
type Matrix = number[]

export interface RoomSurface {
  is: 'wall' | 'door' | 'window' | 'opening' | 'floor' | 'other'
  size: P3
  at: Matrix
  curve?: { x: number; z: number; radius: number; from: number; to: number }
  story?: number
  corners?: P2[]
}
export interface RoomsScan {
  format: string
  version: number
  rooms: number
  surfaces: RoomSurface[]
  objects: { is: string; size: P3; at: Matrix; story?: number }[]
}

const place = (m: Matrix, [x, y, z]: P3): P3 => [0, 1, 2].map((i) => m[i]! * x + m[4 + i]! * y + m[8 + i]! * z + m[12 + i]!) as P3
/** Where a point is as the piece itself measures: along, up and out from its middle. */
const within = (m: Matrix, p: P3): P3 => {
  const d = [p[0] - m[12]!, p[1] - m[13]!, p[2] - m[14]!]
  return [0, 4, 8].map((c) => m[c]! * d[0]! + m[c + 1]! * d[1]! + m[c + 2]! * d[2]!) as P3
}

/** One part of the model, filled as it goes. */
class Part {
  points: number[] = []
  corners: number[] = []
  point(p: P3) {
    this.points.push(...p)
    return this.points.length / 3 - 1
  }
  quad(a: P3, b: P3, c: P3, d: P3) {
    const [i, j, k, l] = [this.point(a), this.point(b), this.point(c), this.point(d)] as const
    this.corners.push(i, j, k, i, k, l)
  }
}

/** Colours of nothing in particular, so what's marked and laid out in it stands out. Each red, green, blue and how solid. */
const PAINT: Record<string, [number, number, number, number]> = {
  Walls: [0.72, 0.73, 0.75, 1],
  Floor: [0.42, 0.43, 0.45, 1],
  Ceiling: [0.8, 0.8, 0.82, 1],
  Doors: [0.35, 0.24, 0.15, 1],
  Windows: [0.45, 0.62, 0.72, 0.35],
  Stairs: [0.5, 0.5, 0.52, 1],
}
const PLAIN: [number, number, number, number] = [0.55, 0.52, 0.48, 1]

/** A GLB of named parts, each its own mesh. */
export function modelOf(parts: Iterable<[name: string, points: Float32Array, corners: Uint32Array]>): ArrayBuffer {
  const used = [...parts].filter(([, , c]) => c.length)
  const chunks: Uint8Array[] = []
  const [accessors, bufferViews, meshes, nodes, materials]: Record<string, unknown>[][] = [[], [], [], [], []]
  let length = 0
  const add = (a: Float32Array | Uint32Array, target: number) => {
    bufferViews!.push({ buffer: 0, byteOffset: length, byteLength: a.byteLength, target })
    chunks.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength))
    length += a.byteLength
    return bufferViews!.length - 1
  }
  for (const [i, [name, points, corners]] of used.entries()) {
    const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]] as [P3, P3]
    for (let k = 0; k < points.length; k++) {
      const a = k % 3
      if (points[k]! < min[a]!) min[a] = points[k]!
      if (points[k]! > max[a]!) max[a] = points[k]!
    }
    accessors!.push({ bufferView: add(points, 34962), componentType: 5126, count: points.length / 3, type: 'VEC3', min, max }, { bufferView: add(corners, 34963), componentType: 5125, count: corners.length, type: 'SCALAR' })
    const paint = PAINT[name.replace(/^Level \d+ /, '').replace(/^./, (c) => c.toUpperCase())] ?? PLAIN
    materials!.push({ name, pbrMetallicRoughness: { baseColorFactor: paint, metallicFactor: 0, roughnessFactor: 1 }, doubleSided: true, ...(paint[3] < 1 ? { alphaMode: 'BLEND' } : {}) })
    meshes!.push({ name, primitives: [{ attributes: { POSITION: i * 2 }, indices: i * 2 + 1, material: i }] })
    nodes!.push({ name, mesh: i })
  }
  const bin = new Uint8Array(length)
  let at = 0
  for (const c of chunks) {
    bin.set(c, at)
    at += c.length
  }
  return closeGlb({ asset: { version: '2.0', generator: 'Session Hire' }, scene: 0, scenes: [{ nodes: used.map((_, i) => i) }], nodes, meshes, materials, accessors, bufferViews, buffers: [{ byteLength: length }] }, bin)
}

interface Hole {
  from: number
  to: number
  low: number
  high: number
}

/** The line a wall follows on the floor: from its own along to a place, as `t` goes across it. */
function lineOf(s: RoomSurface): { at: (along: number) => P2; alongOf: (x: number, z: number) => number; bends: number[] } {
  const w = s.size[0]
  const flat = { at: (along: number): P2 => [along, 0], alongOf: (x: number) => x, bends: [] }
  const c = s.curve
  if (!c || !(c.radius > 0) || Math.abs(c.to - c.from) < 0.02) return flat
  const on = (t: number): P2 => [c.x + c.radius * Math.cos(c.from + (c.to - c.from) * t), c.z + c.radius * Math.sin(c.from + (c.to - c.from) * t)]
  const [a, b] = [on(0), on(1)]
  const round = c.radius * Math.abs(c.to - c.from)
  const straight = Math.hypot(b[0] - a[0], b[1] - a[1])
  // Taken only where it comes out as wide as the wall says it is, whichever way that was measured.
  if (Math.min(Math.abs(round - w), Math.abs(straight - w)) > Math.max(0.3, w * 0.15)) return flat
  const back = a[0] > b[0]
  const t = (along: number) => (back ? 1 - (along + w / 2) / w : (along + w / 2) / w)
  const steps = Math.max(2, Math.ceil(Math.abs(c.to - c.from) / (Math.PI / 18)))
  const bends = Array.from({ length: steps - 1 }, (_, i) => ((i + 1) / steps) * w - w / 2)
  return {
    at: (along) => on(t(along)),
    alongOf: (x, z) => {
      let [best, least] = [0, Infinity]
      for (let i = 0; i <= 200; i++) {
        const along = (i / 200) * w - w / 2
        const [px, pz] = on(t(along))
        const d = Math.hypot(px - x, pz - z)
        if (d < least) [best, least] = [along, d]
      }
      return best
    },
    bends,
  }
}

/** How far a door can be off a wall's own face and still be in it: walls are flat pieces, and doors stand a little proud. */
const IN_WALL = 0.35

/** A wall standing, less what's cut out of it, a column at a time between each edge of anything in it. */
function wall(part: Part, s: RoomSurface, cuts: readonly RoomSurface[], turned: (p: P3) => P3) {
  const [w, h] = s.size
  const line = lineOf(s)
  const outline: P2[] = s.corners && s.corners.length > 2 ? s.corners : [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]
  const [left, right] = [Math.min(...outline.map((p) => p[0])), Math.max(...outline.map((p) => p[0]))]
  const holes: Hole[] = cuts.flatMap((c) => {
    const [x, y, z] = within(s.at, [c.at[12]!, c.at[13]!, c.at[14]!])
    const along = line.alongOf(x, z)
    const [lx, lz] = line.at(along)
    if (Math.hypot(lx - x, lz - z) > IN_WALL || along < left - 0.1 || along > right + 0.1 || Math.abs(y) > h / 2 + 0.3) return []
    // Facing the way the wall does there, not one in the wall it meets at the corner.
    if (!line.bends.length && Math.abs(within([...c.at.slice(0, 12), 0, 0, 0, 1], [s.at[8]!, s.at[9]!, s.at[10]!])[2]) < 0.7) return []
    return [{ from: along - c.size[0] / 2, to: along + c.size[0] / 2, low: y - c.size[1] / 2, high: y + c.size[1] / 2 }]
  })
  const edges = [...outline.map((p) => p[0]), ...line.bends, ...holes.flatMap((o) => [o.from, o.to])].filter((x) => x >= left - 1e-6 && x <= right + 1e-6).sort((a, b) => a - b)
  const breaks = edges.filter((x, i) => i === 0 || x - edges[i - 1]! > 1e-4)
  for (let i = 1; i < breaks.length; i++) {
    const [a, b] = [breaks[i - 1]!, breaks[i]!]
    const middle = (a + b) / 2
    // Where the outline crosses this column, bottom to top, at each of its sides.
    const crosses: { a: number; b: number }[] = []
    outline.forEach((p, k) => {
      const q = outline[(k + 1) % outline.length]!
      if (p[0] < middle === q[0] < middle) return
      const at = (x: number) => p[1] + ((x - p[0]) / (q[0] - p[0])) * (q[1] - p[1])
      crosses.push({ a: at(a), b: at(b) })
    })
    crosses.sort((p, q) => p.a + p.b - q.a - q.b)
    for (let k = 1; k < crosses.length; k += 2) {
      let solid = [{ low: crosses[k - 1]!, high: crosses[k]! }]
      for (const o of holes) {
        if (o.from > middle || o.to < middle) continue
        solid = solid.flatMap(({ low, high }) => [
          { low, high: { a: Math.min(high.a, o.low), b: Math.min(high.b, o.low) } },
          { low: { a: Math.max(low.a, o.high), b: Math.max(low.b, o.high) }, high },
        ])
      }
      const [[ax, az], [bx, bz]] = [line.at(a), line.at(b)]
      for (const { low, high } of solid) {
        // What's left over a door that reaches the ceiling, or under it, is a sliver of nothing.
        if (high.a - low.a < 0.02 && high.b - low.b < 0.02) continue
        const up = (x: number, y: number, z: number) => turned(place(s.at, [x, y, z]))
        part.quad(up(ax, low.a, az), up(bx, low.b, bz), up(bx, Math.max(low.b, high.b), bz), up(ax, Math.max(low.a, high.a), az))
      }
    }
  }
}

/** A flat piece, by its corners or as the rectangle it is. */
function sheet(part: Part, s: RoomSurface, turned: (p: P3) => P3) {
  const [w, h] = s.size
  const corners: P2[] = s.corners && s.corners.length > 2 ? s.corners : [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]
  const first = part.points.length / 3
  for (const [x, y] of corners) part.point(turned(place(s.at, [x, y, 0])))
  for (const t of ShapeUtils.triangulateShape(corners.map(([x, y]) => new Vector2(x, y)), [])) part.corners.push(...t.map((i) => first + i))
}

function box(part: Part, [w, h, d]: P3, at: Matrix, turned: (p: P3) => P3) {
  const c = (x: number, y: number, z: number) => turned(place(at, [(x * w) / 2, (y * h) / 2, (z * d) / 2]))
  for (const s of [-1, 1]) {
    part.quad(c(-1, -1, s), c(1, -1, s), c(1, 1, s), c(-1, 1, s))
    part.quad(c(s, -1, -1), c(s, -1, 1), c(s, 1, 1), c(s, 1, -1))
    part.quad(c(-1, s, -1), c(1, s, -1), c(1, s, 1), c(-1, s, 1))
  }
}

/** What each kind of furniture is called, as many of it. RoomPlan's own words for the rest. */
const OBJECTS: Record<string, string> = {
  table: 'Tables', chair: 'Chairs', sofa: 'Sofas', bed: 'Beds', storage: 'Cupboards', stairs: 'Stairs', television: 'Screens', refrigerator: 'Fridges', stove: 'Cookers', oven: 'Ovens',
  dishwasher: 'Dishwashers', washerDryer: 'Washing machines', sink: 'Sinks', toilet: 'Toilets', bathtub: 'Baths', fireplace: 'Fireplaces',
}

/** Thrown where the scan has nothing to stand on. */
const NO_WALLS = "The scan found no walls, so there's no plan to make from it. Scan the shape instead."

/** Rooms scanned on the phone, as a venue's plan: `id` names the drawing, for what's marked on it. */
export function fromRooms(scan: RoomsScan, id: string): { file: ArrayBuffer; doors: FoundDoor[]; said: string } {
  const of = (...is: RoomSurface['is'][]) => scan.surfaces.filter((s) => is.includes(s.is))
  const walls = of('wall')
  if (!walls.length) throw new Error(NO_WALLS)
  // Which way most of the walls run, a quarter turn being as good as none.
  let [sin, cos] = [0, 0]
  for (const s of walls) {
    if (s.curve) continue
    const way = Math.atan2(s.at[2]!, s.at[0]!) * 4
    sin += Math.sin(way) * s.size[0]
    cos += Math.cos(way) * s.size[0]
  }
  const turn = Math.atan2(sin, cos) / 4
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const turned = ([x, y, z]: P3): P3 => [x * c + z * s, y, z * c - x * s]

  const parts = new Map<string, Part>()
  const levels = new Set(scan.surfaces.map((x) => x.story ?? 0))
  const lowest = Math.min(...levels)
  const part = (name: string, story: number | undefined) => {
    const named = levels.size > 1 ? `Level ${(story ?? 0) - lowest + 1} ${name.toLowerCase()}` : name
    return parts.get(named) ?? parts.set(named, new Part()).get(named)!
  }
  const cuts = of('door', 'window', 'opening')
  for (const w of walls) wall(part('Walls', w.story), w, cuts, turned)
  for (const f of of('floor')) sheet(part('Floor', f.story), f, turned)
  for (const d of of('door')) sheet(part('Doors', d.story), { ...d, corners: undefined } as RoomSurface, turned)
  for (const w of of('window')) sheet(part('Windows', w.story), { ...w, corners: undefined } as RoomSurface, turned)
  for (const o of scan.objects) box(part(OBJECTS[o.is] ?? 'Other things', o.story), o.size, o.at, turned)

  const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]] as [P3, P3]
  for (const { points } of parts.values())
    for (let i = 0; i < points.length; i++) {
      min[i % 3] = Math.min(min[i % 3]!, points[i]!)
      max[i % 3] = Math.max(max[i % 3]!, points[i]!)
    }
  if (!of('floor').length) {
    // Older iPhones find no floor, so there's a plain one under it all.
    part('Floor', lowest).quad([min[0], min[1], min[2]], [max[0], min[1], min[2]], [max[0], min[1], max[2]], [min[0], min[1], max[2]])
  }
  const middle: P3 = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2]
  const glb = modelOf([...parts].map(([name, p]) => [name, Float32Array.from(p.points, (v, i) => v - middle[i % 3]!), Uint32Array.from(p.corners)]))
  const doors = of('door').map((d) => {
    const [x, , z] = turned([d.at[12]!, d.at[13]!, d.at[14]!])
    return { right: x - middle[0], toward: z - middle[2], width: d.size[0], high: d.size[1] }
  })
  const file = packModel({ id: `scan-${id}`, name: 'Venue', kind: 'model', fileName: 'Rooms scan.glb', metresPerUnit: 1, origin: [0, 0], zUp: false, layers: [] }, glb)
  const m = (n: number) => `${n.toLocaleString('en-IE', { maximumFractionDigits: 1 })} m`
  return { file, doors, said: `${plural(Math.max(1, scan.rooms), 'room')}, ${m(max[0] - min[0])} by ${m(max[2] - min[2])}${doors.length ? `, with ${plural(doors.length, 'door')}` : ''}.` }
}

/** ARKit's own numbers for what a triangle is. */
const SHAPES = ['Everything else', 'Walls', 'Floor', 'Ceiling', 'Tables', 'Seats', 'Windows', 'Doors']
const NOTHING_CAUGHT = 'The scan has nothing in it. Try again, walking slowly within 5 m of what matters.'

/** The surface of a place, sorted into what the phone took each part of it to be. The importer squares and centres it, as any scan. */
export function fromShape(bytes: ArrayBuffer): { file: ArrayBuffer; doors: FoundDoor[]; said: string } {
  const view = new DataView(bytes)
  if (new TextDecoder().decode(new Uint8Array(bytes, 0, Math.min(8, bytes.byteLength))) !== 'SHSHAPE1') throw new Error(NOTHING_CAUGHT)
  const meshes: { points: Float32Array; corners: Uint32Array; kinds: Uint8Array }[] = []
  for (let at = 8; at + 8 <= bytes.byteLength; ) {
    const [points, faces] = [view.getUint32(at, true), view.getUint32(at + 4, true)]
    at += 8
    const kinds = Math.ceil(faces / 4) * 4
    if (at + points * 12 + faces * 12 + kinds > bytes.byteLength) break
    meshes.push({ points: new Float32Array(bytes, at, points * 3), corners: new Uint32Array(bytes, at + points * 12, faces * 3), kinds: new Uint8Array(bytes, at + points * 12 + faces * 12, faces) })
    at += points * 12 + faces * 12 + kinds
  }
  const parts = SHAPES.flatMap((name, kind): [string, Float32Array, Uint32Array][] => {
    let count = 0
    for (const m of meshes) for (const k of m.kinds) if ((k < SHAPES.length ? k : 0) === kind) count++
    if (!count) return []
    const corners = new Uint32Array(count * 3)
    const points: number[] = []
    let n = 0
    for (const m of meshes) {
      const moved = new Map<number, number>()
      for (let f = 0; f < m.kinds.length; f++) {
        const k = m.kinds[f]!
        if ((k < SHAPES.length ? k : 0) !== kind) continue
        for (let j = 0; j < 3; j++) {
          const from = m.corners[f * 3 + j]!
          let to = moved.get(from)
          if (to === undefined) {
            to = points.length / 3
            points.push(m.points[from * 3]!, m.points[from * 3 + 1]!, m.points[from * 3 + 2]!)
            moved.set(from, to)
          }
          corners[n++] = to
        }
      }
    }
    return [[name, Float32Array.from(points), corners]]
  })
  if (!parts.length) throw new Error(NOTHING_CAUGHT)
  const triangles = parts.reduce((n, [, , c]) => n + c.length / 3, 0)
  return { file: modelOf(parts), doors: [], said: `The shape of the place, in ${triangles.toLocaleString('en-IE')} pieces.` }
}
