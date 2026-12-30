import * as THREE from 'three'
import type { VenueMarkKind } from '@sh/shared'

/**
 * Marks drawn in a venue's 3D plan (ADR 0325): each on the floor where it is, a rigging point with a line up to its height, a
 * route along the floor with an arrow where it ends, and a pin over each with its name. The pins are the page's own text
 * laid over the drawing, so they're as readable at any zoom; one that would cover another waits until there's room for it.
 */

export interface DrawnMark {
  kind: VenueMarkKind
  name: string
  /** In metres on the floor, as three.js has it: x, then z. */
  at: [number, number][]
  height: number
  /** The one being put on or changed. */
  current: boolean
}

/**
 * Puts them in the scene and over it, with a pin for each thing a job has there too (`kit`, ADR 0335), which venue/layout draws.
 * One of those can be of a `kind` of its own, such as the seat whose sound is being read (ADR 0344). `place` sets the pins where
 * the camera has them now.
 */
export function drawMarks(scene: THREE.Scene, camera: THREE.Camera, over: HTMLElement, marks: readonly DrawnMark[], radius: number, kit: readonly { name: string; at: [number, number, number]; current: boolean; kind?: string }[] = []) {
  const group = new THREE.Group()
  const size = THREE.MathUtils.clamp(radius * 0.008, 0.12, 1)
  const pins: { el: HTMLElement; at: THREE.Vector3 }[] = []
  const pin = (name: string, kind: string, current: boolean) => {
    const el = document.createElement('span')
    el.className = 'venue-pin'
    el.dataset.kind = kind
    if (current) el.dataset.current = ''
    el.textContent = name || '?'
    over.append(el)
    return el
  }
  const kitPins = (current: boolean) => {
    for (const k of kit) if (k.current === current) pins.push({ el: pin(k.name, k.kind ?? 'kit', current), at: new THREE.Vector3(...k.at) })
  }
  kitPins(true)
  // The one being placed first, so its pin is the one there's always room for.
  for (const m of [...marks].sort((a, b) => Number(b.current) - Number(a.current))) {
    const first = m.at[0]
    if (!first) continue
    const el = pin(m.name, m.kind, m.current)
    const paint = new THREE.MeshBasicMaterial({ color: getComputedStyle(el).borderTopColor })
    const put = (geometry: THREE.BufferGeometry, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geometry, paint)
      mesh.position.set(x, y, z)
      group.add(mesh)
      return mesh
    }
    const [x, z] = first
    put(new THREE.CylinderGeometry(size, size, size * 0.2, 20), x, size * 0.1, z)
    if (m.height > 0) {
      put(new THREE.CylinderGeometry(size * 0.12, size * 0.12, m.height, 6), x, m.height / 2, z)
      put(new THREE.OctahedronGeometry(size), x, m.height, z)
    }
    m.at.slice(1).forEach(([bx, bz], i) => {
      const [ax, az] = m.at[i]!
      const long = Math.hypot(bx - ax, bz - az)
      if (long < 1e-6) return
      const last = i === m.at.length - 2
      const way = Math.atan2(bx - ax, bz - az)
      put(new THREE.BoxGeometry(size * 0.5, size * 0.1, long), (ax + bx) / 2, size * 0.05, (az + bz) / 2).rotation.y = way
      if (last) put(new THREE.ConeGeometry(size, size * 2.4, 12), bx, size * 0.2, bz).rotation.set(Math.PI / 2, way, 0, 'YXZ')
    })
    // A route starts at a door as a rule, so its pin is halfway along its longest stretch and not under the door's.
    let [px, pz, longest] = [x, z, 0]
    m.at.slice(1).forEach(([bx, bz], i) => {
      const [ax, az] = m.at[i]!
      const long = Math.hypot(bx - ax, bz - az)
      if (long > longest) [px, pz, longest] = [(ax + bx) / 2, (az + bz) / 2, long]
    })
    pins.push({ el, at: new THREE.Vector3(px, m.height, pz) })
  }
  // After the marks: what's drawn can be seen without its name, and a rigging point can't.
  kitPins(false)
  scene.add(group)

  const place = () => {
    const [w, h] = [over.clientWidth, over.clientHeight]
    const taken: DOMRect[] = []
    for (const { el, at } of pins) {
      const p = at.clone().project(camera)
      const [x, y] = [((p.x + 1) / 2) * w, ((1 - p.y) / 2) * h]
      const [pw, ph] = [el.offsetWidth, el.offsetHeight]
      // Its foot just over the mark.
      const box = new DOMRect(x - pw / 2, y - ph - 6, pw, ph)
      const hidden = p.z > 1 || x < 0 || y < 0 || x > w || y > h || taken.some((t) => box.left < t.right && box.right > t.left && box.top < t.bottom && box.bottom > t.top)
      el.style.visibility = hidden ? 'hidden' : 'visible'
      if (hidden) continue
      taken.push(box)
      el.style.transform = `translate(${Math.round(box.x)}px, ${Math.round(box.y)}px)`
    }
  }
  const clear = () => {
    scene.remove(group)
    group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      o.geometry.dispose()
      ;(o.material as THREE.Material).dispose()
    })
    for (const { el } of pins) el.remove()
  }
  return { place, clear }
}

/** Where on the floor a press on the drawing is, in metres: x, then z. Nothing for one at the sky, or far off the plan. */
export function floorAt(camera: THREE.Camera, canvas: HTMLElement, clientX: number, clientY: number, radius: number): [number, number] | undefined {
  const box = canvas.getBoundingClientRect()
  const ray = new THREE.Raycaster()
  ray.setFromCamera(new THREE.Vector2(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2), camera)
  const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0)), new THREE.Vector3())
  return hit && Math.hypot(hit.x, hit.z) < radius * 4 ? [hit.x, hit.z] : undefined
}
