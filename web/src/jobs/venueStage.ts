import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { drawModel, drawPlan, readModel } from '../venue/draw'
import { unpackVenue } from '../venue/file'
import type { VenueDef } from '../venue/types'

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

/** Walls are seen through, so what's inside is seen from any side. */
const WALLS = 0.45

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
export async function drawVenue(file: unknown): Promise<{ def: VenueDef; drawn: THREE.Group }> {
  const { def, geometry } = unpackVenue(file)
  return { def, drawn: geometry.kind === 'plan' ? drawPlan(def, geometry.layers, WALLS) : drawModel(def, await readModel(geometry.glb), WALLS) }
}

export interface Stage {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  canvas: HTMLCanvasElement
  render: () => void
  /** From one of the three sides, far enough back for all of it. */
  look: (from: Look) => void
  /** Run after each drawing, for what is laid over it. */
  after?: (() => void) | undefined
  close: () => void
}

/** What's drawn, put in `el` to be turned and zoomed. Throws where the browser can't draw in 3D. */
export function stageIn(el: HTMLElement, drawn: THREE.Object3D): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  const canvas = renderer.domElement
  el.appendChild(canvas)
  const scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 2.2), drawn)
  const sun = new THREE.DirectionalLight(0xffffff, 1.6)
  sun.position.set(0.5, 1, 0.8)
  scene.add(sun)
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 10_000)
  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = false
  // As the rack in 3D (Rack3D.tsx): on a phone a swipe up or down scrolls the page, a sideways drag turns it and two fingers zoom.
  if (matchMedia('(pointer: coarse)').matches) canvas.style.touchAction = 'pan-y'
  const render = () => {
    renderer.render(scene, camera)
    stage.after?.()
  }
  controls.addEventListener('change', render)
  const watch = new ResizeObserver(() => {
    const [w, h] = [el.clientWidth, el.clientHeight]
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    render()
  })
  watch.observe(el)
  const stage: Stage = {
    scene,
    camera,
    canvas,
    render,
    look(side) {
      const { center, radius } = around(drawn)
      const up = THREE.MathUtils.degToRad(camera.fov)
      const across = 2 * Math.atan(Math.tan(up / 2) * (el.clientWidth / Math.max(1, el.clientHeight)))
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
      controls.dispose()
      scene.remove(drawn)
      renderer.dispose()
      canvas.remove()
    },
  }
  return stage
}
