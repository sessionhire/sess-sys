import type { Platform, Room } from '@sh/shared/screen-room'
import * as THREE from 'three'

/** A venue's plan as the sums take it (shared/src/screen-room.ts): every triangle drawn, how far it goes, and its platforms. */
export function measureRoom(drawn: THREE.Object3D): { room: Room; platforms: Platform[] } {
  drawn.updateMatrixWorld(true)
  const triangles: number[] = []
  const platforms: Platform[] = []
  const p = new THREE.Vector3()
  drawn.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    const at = o.geometry.getAttribute('position')
    const index = o.geometry.getIndex()
    const count = index ? index.count : at.count
    const from = triangles.length
    for (let i = 0; i < count; i++) {
      p.fromBufferAttribute(at, index ? index.getX(i) : i).applyMatrix4(o.matrixWorld)
      triangles.push(p.x, p.y, p.z)
    }
    if (o.userData.eachGroup !== 'Platform') return
    for (const g of o.geometry.groups) {
      const box: Platform = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, top: 0 }
      for (let i = from + g.start * 3; i < from + (g.start + g.count) * 3; i += 3) {
        const [x, y, z] = [triangles[i]!, triangles[i + 1]!, triangles[i + 2]!]
        box.x0 = Math.min(box.x0, x)
        box.x1 = Math.max(box.x1, x)
        box.z0 = Math.min(box.z0, z)
        box.z1 = Math.max(box.z1, z)
        box.top = Math.max(box.top, y)
      }
      platforms.push(box)
    }
  })
  const all = new THREE.Box3().setFromObject(drawn)
  let top = 0
  for (let i = 1; i < triangles.length; i += 3) top = Math.max(top, triangles[i]!)
  return { room: { triangles: new Float32Array(triangles), extent: { x0: all.min.x, x1: all.max.x, z0: all.min.z, z1: all.max.z }, top }, platforms }
}
