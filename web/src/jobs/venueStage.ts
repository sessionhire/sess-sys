import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { drawModel, drawPlan, readModel } from '../venue/draw'
import { readVenue } from '../venue/file'
import { castShadows, daylight, dressVenue } from '../venue/look'
import { venueTools, type VenueTools } from '../venue/tools'
import type { VenueDef } from '../venue/types'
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
export async function drawVenue(file: ArrayBuffer): Promise<{ def: VenueDef; drawn: THREE.Group }> {
  const kept = readVenue(file)
  if (!kept) throw new Error("That file can't be read. Put a new one in its place.")
  const { def, geometry } = kept
  const drawn = geometry.kind === 'plan' ? drawPlan(def, geometry.layers, 1) : drawModel(def, await readModel(geometry.glb), 1)
  castShadows(drawn, geometry.kind)
  return { def, drawn }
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
  /** From one of the three sides, far enough back for all of it. */
  look: (from: Look) => void
  /** Run after each drawing, for what is laid over it. */
  after?: (() => void) | undefined
  close: () => void
}

/** What's drawn, put in `el` to be turned and zoomed. `onLook` is one of the three sides picked on the whole screen. Throws where the browser can't draw in 3D. */
export function stageIn(el: HTMLElement, drawn: THREE.Object3D, title: string, onLook: (from: Look) => void, onMeasured?: (length: number | null) => void): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  const canvas = renderer.domElement
  const whole = wholeScreen(el, { title, looks: LOOKS, onLook: (k) => onLook(k as Look), onTurn: () => turn() })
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
  let last: Look | undefined
  let refit = false
  controls.addEventListener('start', () => (last = undefined))
  const turn = () => {
    hold()
    refit = true
  }
  const render = () => {
    looks.see(camera, controls.target)
    renderer.render(scene, camera)
    stage.after?.()
    tools.place()
  }
  let kit: THREE.Object3D | undefined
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
  whole.tools(tools.el)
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
    look(side) {
      last = side
      whole.set({ look: side })
      const { center, radius } = around(drawn)
      const up = THREE.MathUtils.degToRad(camera.fov)
      const across = 2 * Math.atan(Math.tan(up / 2) * (holder.clientWidth / Math.max(1, holder.clientHeight)))
      const far = Math.max(radius, 1) / Math.sin(Math.min(up, across) / 2)
      const from: Record<Look, [number, number, number]> = { angle: [0.5, 0.55, 0.7], above: [0, 1, 0.001], audience: [0, 0.12, 1] }
      camera.near = far / 1000
      camera.far = far * 10
      camera.updateProjectionMatrix()
      controls.target.copy(center)
      controls.maxDistance = far * 3
      camera.position.set(...from[side]).normalize().multiplyScalar(far).add(center)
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
      scene.remove(drawn)
      renderer.dispose()
      whole.dispose()
    },
  }
  return stage
}
