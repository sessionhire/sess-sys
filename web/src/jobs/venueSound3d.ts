import { earsOver, heardStep, type Heard, type SeatBlock } from '@sh/shared'
import * as THREE from 'three'

/**
 * What the seats hear, drawn over them in a venue's 3D plan (ADR 0344): a tile for each place the sums were done at, at
 * the height of the ears there, in the colour of the step its level is in. The colour is flat, which no light or shadow
 * changes, so a tile is the colour its swatch in the key is. The picked place has an edge in ink around its own colour.
 */

/** A place in a block of seats: across from the audience's left, and back from the front row. */
export interface SeatAt {
  block: string
  ix: number
  iz: number
}

/** What's drawn, with what's said of it beside the plan. */
export interface HeardMap {
  seats: readonly SeatBlock[]
  heard: Heard
  /** Which band, counted from 0. */
  band: number
  picked?: SeatAt | undefined
  /** Whether a person pressed that place, rather than its being the quietest, which is shown until one is. */
  pressed: boolean
  /** What it is a map of: "High, 4 kHz, from the J8 or J12". */
  title: string
  /** The picked place in full, for the line under the plan. */
  say: string
  /** The same in a few words, over the place itself. */
  pin?: { label: string; at: [number, number, number] } | undefined
}

const rad = Math.PI / 180

/**
 * `colours` are the key's, loudest step first, and `ink` the page's text colour. `at` is the place under a press on the
 * drawing, if it's on the seats.
 */
export function drawHeard(map: Pick<HeardMap, 'seats' | 'heard' | 'band' | 'picked'>, colours: readonly string[], ink: string) {
  const paint = colours.map((c) => new THREE.Color(c))
  const edge = new THREE.Color(ink)
  const [position, colour, whole]: [number[], number[], number[]] = [[], [], []]
  const places: SeatAt[] = []
  const tile = (corners: readonly (readonly [number, number, number])[], c: THREE.Color | null) => {
    for (const i of [0, 2, 1, 0, 3, 2]) {
      if (!c) whole.push(...corners[i]!)
      else {
        position.push(...corners[i]!)
        colour.push(c.r, c.g, c.b)
      }
    }
  }
  for (const b of map.heard.blocks) {
    const seat = map.seats.find((s) => s.id === b.id)
    const db = b.down[map.band]
    if (!seat || !db) continue
    const { points } = earsOver(seat, map.heard.step)
    const [st, ct] = [Math.sin(seat.turn * rad), Math.cos(seat.turn * rad)]
    const [wide, deep] = [seat.w / b.nx, seat.d / b.nz]
    // A gap between tiles, so each reads as one place and the seats show through.
    const gap = Math.min(0.06, Math.min(wide, deep) * 0.08)
    for (let i = 0; i < db.length; i++) {
      const [x, y, z] = [points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!]
      const corners = (hw: number, hd: number, up: number) =>
        (
          [
            [-hw, -hd],
            [hw, -hd],
            [hw, hd],
            [-hw, hd],
          ] as const
        ).map(([a, d]): [number, number, number] => [x + a * ct + d * st, y + up, z - a * st + d * ct])
      const [ix, iz] = [i % b.nx, Math.floor(i / b.nx)]
      const picked = map.picked?.block === b.id && map.picked.ix === ix && map.picked.iz === iz
      // The picked one stands a little proud, on a tile of ink a hand wider than itself.
      if (picked) tile(corners(wide / 2 + 0.1, deep / 2 + 0.1, 0.02), edge)
      tile(corners(wide / 2 - gap - (picked ? 0.06 : 0), deep / 2 - gap - (picked ? 0.06 : 0), picked ? 0.04 : 0), paint[heardStep(db[i]!)] ?? paint.at(-1)!)
      // What a press is tried against: the whole of the place, so one that lands in a gap between tiles is still a seat.
      tile(corners(wide / 2, deep / 2, 0), null)
      places.push({ block: b.id, ix, iz })
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3))
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false })
  const mesh = new THREE.Mesh(geometry, material)
  // Never drawn: only pressed on.
  const pressed = new THREE.BufferGeometry()
  pressed.setAttribute('position', new THREE.Float32BufferAttribute(whole, 3))
  const under = new THREE.Mesh(pressed, material)
  const ray = new THREE.Raycaster()
  return {
    mesh,
    at(camera: THREE.Camera, canvas: HTMLElement, clientX: number, clientY: number): SeatAt | undefined {
      const box = canvas.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2), camera)
      const hit = ray.intersectObject(under, false)[0]
      // Two triangles to a place.
      return hit?.faceIndex == null ? undefined : places[Math.floor(hit.faceIndex / 2)]
    },
    dispose() {
      geometry.dispose()
      pressed.dispose()
      material.dispose()
    },
  }
}
