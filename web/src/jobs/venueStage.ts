import type { LayerOffer } from '@sh/shared'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { drawModel, drawPlan, readModel } from '../venue/draw'
import { readVenue } from '../venue/file'
import { castShadows, daylight, dressVenue } from '../venue/look'
import { marksOnLayers } from '../venue/plan'
import { venueTools, type VenueTools } from '../venue/tools'
import type { VenueDef } from '../venue/types'
import type { DrawnSplat } from './splat.ts'
import { FINGERS, wholeScreen, type WholeScreen } from './wholeScreen.ts'

/**
 * A venue's 3D plan on a page (ADR 0311): read, drawn, lit, turned and
 * looked at from three sides. Both the app (Venue3D.tsx) and the page crew
 * open from their call sheet (venuePage.ts, ADR 0330) show it with this, so
 * it's the same building in each.
 */

export type Look = 'angle' | 'above' | 'audience'
export const LOOKS: readonly (readonly [Look, string])[] = [
  ['angle', 'At an angle'],
  ['above', 'From above'],
  ['audience', 'From the audience'],
]

/** A look of nobody's name: from wherever `standAt` was told. */
const SEAT = 'seat'

const metres = (n: number) => `${n >= 10 ? Math.round(n) : Math.round(n * 10) / 10} m`

/** "40 m wide, 24 m deep, 4 m high". */
export const sizeInWords = ([wide, high, deep]: readonly [number, number, number]) => `${metres(wide)} wide, ${metres(deep)} deep${high > 0.05 ? `, ${metres(high)} high` : ''}`

/** Everything drawn, let go of: the graphics card keeps it until told. */
export function letGo(drawn: THREE.Object3D) {
  drawn.traverse((o) => {
    if (!(o instanceof THREE.Mesh || o instanceof THREE.LineSegments)) return
    o.geometry.dispose()
    for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) {
      m.map?.dispose()
      m.dispose()
    }
  })
}

const around = (drawn: THREE.Object3D) => new THREE.Box3().setFromObject(drawn).getBoundingSphere(new THREE.Sphere())

/** Half as far across as the building is, and never nothing. */
export const reach = (drawn: THREE.Object3D) => Math.max(around(drawn).radius, 1)

/** The building of a venue file, drawn. */
export async function drawVenue(file: ArrayBuffer): Promise<{ def: VenueDef; drawn: THREE.Group; /** What its layers offer as marks (ADR 0325, point 9), worked out when asked for. */ offered: () => LayerOffer[] }> {
  const kept = readVenue(file)
  if (!kept) throw new Error("That file can't be read. Put a new one in its place.")
  const { def, geometry } = kept
  const drawn = geometry.kind === 'plan' ? drawPlan(def, geometry.layers, 1) : drawModel(def, await readModel(geometry.glb), 1)
  castShadows(drawn, geometry.kind)
  return { def, drawn, offered: () => (geometry.kind === 'plan' ? marksOnLayers(def, geometry.layers) : []) }
}

/** A floor to stand on, a little off whichever ground it's drawn over. */
export function floorFor(el: Element) {
  const [r = 0, g = 0, b = 0] = (getComputedStyle(el).color.match(/[\d.]+/g) ?? []).map(Number)
  // Light words are on a dark ground. A colour in parts of one rather than of 255 is read the same way.
  return Math.max(r, g, b) > (Math.max(r, g, b) <= 1 ? 0.5 : 128) ? '#33373e' : '#cfd3d9'
}

export interface Stage {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  canvas: HTMLCanvasElement
  /** Laid over the drawing, for pins. */
  over: HTMLElement
  /** On a phone it's moved on the whole screen (ADR 0331). */
  whole: WholeScreen
  /** The tape measure, the cut and the layers (ADR 0333). */
  tools: VenueTools
  render: () => void
  /** What a job stands in it (ADR 0335), or nothing: drawn, measured to and throwing its shadow as the building does. */
  stand: (kit: THREE.Object3D | undefined) => void
  /** A scan of how it looks (ADR 0337), in the building's place or, with `both`, over it; or nothing. What's put in it is still put in the building. */
  asItLooks: (scan: DrawnSplat | undefined, both?: boolean) => void
  /** From one of the three sides, far enough back for all of it. */
  look: (from: string) => void
  /** As someone there would see it (ADR 0338), until another look is picked. */
  standAt: (from: readonly [number, number, number], at: readonly [number, number, number]) => void
  /** Run after each drawing, for what is laid over it. */
  after?: (() => void) | undefined
  close: () => void
}

/** A page's own looks (ADR 0336), some from where a person would stand rather than from outside it all. */
export interface OwnLooks {
  looks: readonly (readonly [string, string])[]
  /** Where a look is from and at; none for one of the three sides. */
  eye: (look: string) => { from: THREE.Vector3; at: THREE.Vector3 } | undefined
  /** Without the tape measure, the cut and the layers. */
  plain?: boolean
}

/** What's drawn, put in `el` to be turned and zoomed. `onLook` is one of the three sides picked on the whole screen, or nothing once it's been turned away from the one it had. Throws where the browser can't draw in 3D. */
export function stageIn(el: HTMLElement, drawn: THREE.Object3D, title: string, onLook: (from: Look | undefined) => void, onMeasured?: (length: number | null) => void, own?: OwnLooks): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  const canvas = renderer.domElement
  const whole = wholeScreen(el, {
    title,
    looks: own?.looks ?? LOOKS,
    // Straight there, lit or not: it may have been turned since, and the page's own state wouldn't know to go again.
    onLook: (k) => {
      stage.look(k)
      onLook(k as Look)
    },
    onTurn: () => turn(),
  })
  whole.set({ say: FINGERS })
  const { holder } = whole
  const over = document.createElement('div')
  over.className = 'venue-pins'
  over.setAttribute('aria-hidden', 'true')
  holder.append(canvas, over)
  const scene = new THREE.Scene()
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  // Nothing here moves but the eye, so the shadows are made once.
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  const day = daylight({ floor: floorFor(el) })
  day.fit(new THREE.Box3().setFromObject(drawn))
  scene.add(day.group, drawn)
  const looks = dressVenue(drawn)
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 10_000)
  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = false
  // Moved only where a drag is all its own: on the page a phone's swipe scrolls and leaves it still.
  const hold = () => {
    controls.enabled = whole.live()
    canvas.style.touchAction = whole.live() ? 'none' : 'manipulation'
  }
  hold()
  // Between the page and the whole screen its shape changes, so a look nobody has moved from is taken again to fit.
  let last: string | undefined
  let refit = false
  let seat: { from: THREE.Vector3; at: THREE.Vector3 } | undefined
  // Turned by hand it's no longer the look it had, so none is lit (design review, 27 December 2026). A press that turns nothing,
  // such as the tape measure's, leaves it lit.
  let held = false
  controls.addEventListener('start', () => {
    last = undefined
    held = true
  })
  controls.addEventListener('end', () => (held = false))
  controls.addEventListener('change', () => {
    if (!held) return
    held = false
    whole.set({ look: undefined })
    onLook(undefined)
  })
  const turn = () => {
    hold()
    refit = true
  }
  const render = () => {
    looks.see(camera, controls.target)
    scan?.sort(camera)
    renderer.render(scene, camera)
    stage.after?.()
    tools.place()
  }
  let kit: THREE.Object3D | undefined
  let scan: DrawnSplat | undefined
  /** Not drawn, but still there to be measured to and stood on, which taking it out of sight would stop. */
  const hide = (o: THREE.Object3D, hidden: boolean) =>
    o.traverse((c) => {
      for (const m of [(c as THREE.Mesh).material ?? []].flat()) m.visible = !hidden
    })
  const tools = venueTools({
    scene,
    camera: () => camera,
    canvas,
    over,
    solid: () => (kit ? [drawn, kit] : [drawn]),
    venue: () => drawn,
    look: () => looks,
    ...(onMeasured ? { onMeasured } : {}),
    render: () => {
      // A layer taken off takes its shadow with it.
      renderer.shadowMap.needsUpdate = true
      render()
    },
  })
  if (!own?.plain) whole.tools(tools.el)
  controls.addEventListener('change', render)
  const watch = new ResizeObserver(() => {
    const [w, h] = [holder.clientWidth, holder.clientHeight]
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    if (refit && last) stage.look(last)
    else render()
    refit = false
  })
  watch.observe(holder)
  const stage: Stage = {
    scene,
    camera,
    canvas,
    over,
    whole,
    tools,
    render,
    stand(next) {
      if (kit) {
        scene.remove(kit)
        letGo(kit)
      }
      kit = next
      if (kit) scene.add(kit)
      renderer.shadowMap.needsUpdate = true
      render()
    },
    asItLooks(next, both = false) {
      if (scan && scan !== next) {
        scene.remove(scan.mesh)
        scan.dispose()
      }
      scan = next
      if (scan) scene.add(scan.mesh)
      hide(drawn, !!scan && !both)
      hide(day.group, !!scan && !both)
      renderer.shadowMap.needsUpdate = true
      render()
    },
    standAt(from, at) {
      seat = { from: new THREE.Vector3(...from), at: new THREE.Vector3(...at) }
      stage.look(SEAT)
    },
    look(side) {
      last = side
      whole.set({ look: side })
      const eye = side === SEAT ? seat : own?.eye(side)
      // Wider from where someone stands, as they'd see it, and as wide across on a phone held upright.
      const shape = holder.clientWidth / Math.max(1, holder.clientHeight)
      camera.fov = eye ? Math.min(100, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(Math.PI / 6) / Math.min(1, shape)))) : 40
      const { center, radius } = around(drawn)
      const up = THREE.MathUtils.degToRad(camera.fov)
      const across = 2 * Math.atan(Math.tan(up / 2) * (holder.clientWidth / Math.max(1, holder.clientHeight)))
      const far = Math.max(radius, 1) / Math.sin(Math.min(up, across) / 2)
      const from: Record<Look, [number, number, number]> = { angle: [0.5, 0.55, 0.7], above: [0, 1, 0.001], audience: [0, 0.12, 1] }
      camera.near = eye ? 0.05 : far / 1000
      camera.far = far * 10
      camera.updateProjectionMatrix()
      controls.maxDistance = far * 3
      if (eye) {
        controls.target.copy(eye.at)
        camera.position.copy(eye.from)
        controls.update()
        return render()
      }
      controls.target.copy(center)
      camera.position.set(...from[side as Look]).normalize().multiplyScalar(far).add(center)
      controls.update()
      render()
    },
    close() {
      watch.disconnect()
      tools.dispose()
      looks.dispose()
      day.dispose()
      controls.dispose()
      if (kit) letGo(kit)
      scan?.dispose()
      hide(drawn, false)
      scene.remove(drawn)
      renderer.dispose()
      whole.dispose()
    },
  }
  return stage
}
