import * as THREE from 'three'

/**
 * Something drawn, stood in the room someone is in, at its real size (ADR 0336). An iPhone does it with its own viewer, given
 * a USDZ file made here; Android's Chrome does it in the page. Nothing the camera sees leaves the phone: neither way tells
 * this page what it looks at, only where the floor is.
 */

export async function standsInRooms(): Promise<'iphone' | 'android' | undefined> {
  if (document.createElement('a').relList.supports?.('ar')) return 'iphone'
  return (await navigator.xr?.isSessionSupported('immersive-ar').catch(() => false)) ? 'android' : undefined
}

/** As a file for the iPhone's viewer, which lights every surface itself: a screen's face is made to shine, as it does. */
export async function usdzOf(kit: THREE.Object3D): Promise<Blob> {
  const { USDZExporter } = await import('three/examples/jsm/exporters/USDZExporter.js')
  const mine: THREE.Material[] = []
  const was: [THREE.Mesh, THREE.Material | THREE.Material[]][] = []
  kit.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    was.push([o, o.material])
    const plain = (m: THREE.Material) => {
      if (!(m instanceof THREE.MeshBasicMaterial)) return m
      const shining = new THREE.MeshStandardMaterial({ color: '#000', emissive: '#fff', emissiveMap: m.map, roughness: 1 })
      mine.push(shining)
      return shining
    }
    o.material = Array.isArray(o.material) ? o.material.map(plain) : plain(o.material)
  })
  try {
    const bytes = await new USDZExporter().parseAsync(kit, { quickLookCompatible: true })
    return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'model/vnd.usdz+zip' })
  } finally {
    for (const [o, m] of was) o.material = m
    for (const m of mine) m.dispose()
  }
}

/** How small a thing metres wide is made to go on a table: about half a metre across. */
const TABLE = 0.5

/** Android's: the floor is found, a tap stands it there, another moves it. Resolves once they've closed it. Called from a press, as the browser asks. */
export async function standInRoom(kit: THREE.Object3D, { over, said, size, close }: { over: HTMLElement; said: HTMLElement; size: HTMLElement; close: HTMLElement }): Promise<void> {
  over.hidden = false
  const session = await navigator.xr!.requestSession('immersive-ar', { requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay'], domOverlay: { root: over } }).catch((err: unknown) => {
    over.hidden = true
    throw err
  })
  const stops = new AbortController()
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.2, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fff' }))
  const ended = new Promise<void>((done) => session.addEventListener('end', () => done(), { once: true }))
  try {
    const on = { signal: stops.signal }
    renderer.xr.enabled = true
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera()
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 3), ring, kit)
    ring.visible = kit.visible = false
    ring.matrixAutoUpdate = false
    const words = () => (said.textContent = kit.visible ? 'Tap the floor to move it. Walk round it.' : 'Move your phone slowly until a ring shows on the floor, then tap to stand it there.')
    words()

    const across = new THREE.Box3().setFromObject(kit).getSize(new THREE.Vector3())
    let small = false
    size.setAttribute('aria-pressed', 'false')
    size.addEventListener(
      'click',
      () => {
        small = !small
        size.setAttribute('aria-pressed', String(small))
        kit.scale.setScalar(small ? TABLE / Math.max(across.x, across.y, across.z, TABLE) : 1)
      },
      on
    )
    close.addEventListener('click', () => void session.end(), on)
    // A press on the words and buttons isn't one on the floor.
    over.addEventListener('beforexrselect', (e) => e.preventDefault(), on)
    session.addEventListener('select', () => {
      if (!ring.visible) return
      kit.position.setFromMatrixPosition(ring.matrix)
      const eye = new THREE.Vector3().setFromMatrixPosition(renderer.xr.getCamera().matrixWorld)
      kit.rotation.y = Math.atan2(eye.x - kit.position.x, eye.z - kit.position.z)
      kit.visible = true
      words()
    })

    renderer.xr.setReferenceSpaceType('local')
    await renderer.xr.setSession(session)
    const looking = await session.requestReferenceSpace('viewer')
    const hits = await session.requestHitTestSource?.({ space: looking })
    renderer.setAnimationLoop((_, frame?: XRFrame) => {
      const space = renderer.xr.getReferenceSpace()
      const floor = frame && hits && space ? frame.getHitTestResults(hits)[0]?.getPose(space) : undefined
      ring.visible = !!floor
      if (floor) ring.matrix.fromArray(floor.transform.matrix)
      renderer.render(scene, camera)
    })
    await ended
  } finally {
    // Gone wrong part of the way in, the camera isn't left on.
    await session.end().catch(() => {})
    stops.abort()
    renderer.setAnimationLoop(null)
    ring.geometry.dispose()
    ring.material.dispose()
    renderer.dispose()
    over.hidden = true
  }
}
