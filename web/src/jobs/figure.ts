import * as THREE from 'three'

const FIGURE = '#c98a5b'

/** A person of 1.8 m, so the screen's size is seen at a glance. */
export function person() {
  const all = new THREE.Group()
  const skin = new THREE.MeshStandardMaterial({ color: FIGURE, roughness: 0.9 })
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 1.14, 6, 16), skin)
  body.position.y = 0.76
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 14), skin)
  head.position.y = 1.68
  all.add(body, head)
  return all
}
