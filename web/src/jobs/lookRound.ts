import * as THREE from 'three'

/**
 * A 360 photo, looked round in on the whole screen (ADR 0337): turned by dragging or with the arrow keys, closer by pinching,
 * scrolling or + and -, and on to the next spot by its name. No React in it, as the crew's page has none (venuePage.ts).
 */

export interface Spot {
  id: string
  name: string
  /** Degrees anticlockwise from above: from its middle facing the stage. */
  turn: number
}

const [WIDEST, NEAREST] = [90, 25]
/** Turned by the keys, in degrees. */
const STEP = 15

export function lookRound({
  spots,
  first,
  load,
  onFacing,
  into,
}: {
  spots: readonly Spot[]
  first: string
  /** Where its dialog goes, for the page's own look. */
  into: HTMLElement
  load: (id: string) => Promise<Blob>
  /** Someone who may say so has said that what's in the middle of the view is the stage. */
  onFacing?: (id: string, turn: number) => Promise<boolean>
}): void {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') => {
    const made = document.createElement(tag)
    made.className = className
    made.textContent = text
    if (made instanceof HTMLButtonElement) made.type = 'button'
    return made
  }
  const was = document.activeElement
  const dialog = make('dialog', 'photo-viewer whole-screen look-round')
  const bar = make('div', 'photo-viewer-bar')
  const title = make('span', '')
  const close = make('button', '', 'Close')
  close.autofocus = true
  bar.append(title, close)
  const holder = make('div', 'whole-holder')
  holder.tabIndex = 0
  holder.setAttribute('role', 'img')
  const foot = make('div', 'whole-foot')
  const say = make('p', 'hint small')
  say.setAttribute('role', 'status')
  foot.append(say)
  dialog.append(bar, holder, foot)

  let renderer: THREE.WebGLRenderer | undefined
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true })
  } catch {
    // Said below.
  }
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 10)
  camera.rotation.order = 'YXZ'
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false })
  const ball = new THREE.Mesh(new THREE.SphereGeometry(5, 64, 32), material)
  // Seen from inside the right way round.
  ball.scale.x = -1
  ball.visible = false
  scene.add(ball)
  // From the stage, degrees anticlockwise; and up.
  let [round, up] = [0, 0]
  let shown: Spot | undefined
  const render = () => {
    camera.rotation.set(THREE.MathUtils.degToRad(up), THREE.MathUtils.degToRad(round), 0)
    camera.updateProjectionMatrix()
    renderer?.render(scene, camera)
  }
  const turn = (by: number, rise: number) => {
    round = (((round + by) % 360) + 360) % 360
    up = Math.max(-85, Math.min(85, up + rise))
    render()
  }
  const zoom = (times: number) => {
    camera.fov = Math.max(NEAREST, Math.min(WIDEST, camera.fov * times))
    render()
  }
  const stand = () => (ball.rotation.y = THREE.MathUtils.degToRad((shown?.turn ?? 0) - 90))
  const HOW = 'Drag to look round. Pinch or scroll to go closer.'

  const buttons = new Map<string, HTMLButtonElement>()
  if (spots.length > 1) {
    const group = make('div', 'filters looks')
    group.setAttribute('role', 'group')
    group.setAttribute('aria-label', 'Look round from')
    for (const s of spots) {
      const b = make('button', '', s.name)
      b.addEventListener('click', () => void go(s.id))
      buttons.set(s.id, b)
      group.append(b)
    }
    foot.append(group)
  }
  if (onFacing) {
    const facing = make('button', '', 'The stage is straight ahead')
    facing.addEventListener('click', async () => {
      if (!shown || !ball.visible) return
      const [at, spot] = [round, shown]
      const to = ((((spot.turn - at) % 360) + 540) % 360) - 180
      facing.disabled = true
      const done = await onFacing(spot.id, Math.round(to * 10) / 10)
      facing.disabled = false
      say.textContent = done ? 'Kept: it opens facing the stage.' : "That wasn't kept. Try again."
      if (!done) return
      spot.turn = to
      if (shown !== spot) return
      stand()
      round = 0
      render()
    })
    foot.append(facing)
  }

  async function go(id: string) {
    const spot = mine.find((s) => s.id === id) ?? mine[0]!
    shown = spot
    title.textContent = spot.name
    dialog.setAttribute('aria-label', `Look round from ${spot.name}`)
    holder.setAttribute('aria-label', `A 360 photo from ${spot.name}. The arrow keys look round.`)
    for (const [k, b] of buttons) b.setAttribute('aria-pressed', String(k === spot.id))
    if (!renderer) return void (say.textContent = "This browser can't draw in 3D. Try on another phone or computer.")
    say.textContent = 'Getting the photo…'
    ball.visible = false
    render()
    try {
      const url = URL.createObjectURL(await load(spot.id))
      const picture = new Image()
      picture.src = url
      try {
        await picture.decode()
      } finally {
        URL.revokeObjectURL(url)
      }
      // Gone on to another while it came, or closed.
      if (shown !== spot || !dialog.open) return
      material.map?.dispose()
      const map = new THREE.Texture(picture)
      map.colorSpace = THREE.SRGBColorSpace
      map.anisotropy = renderer.capabilities.getMaxAnisotropy()
      map.needsUpdate = true
      material.map = map
      material.needsUpdate = true
      ball.visible = true
      stand()
      say.textContent = HOW
      render()
    } catch (err) {
      if (shown === spot) say.textContent = err instanceof Error && !(err instanceof DOMException) ? err.message : "The photo didn't open. Try it again."
    }
  }
  const mine = spots.map((s) => ({ ...s }))

  const touches = new Map<number, [number, number]>()
  const apart = () => {
    const [a, b] = [...touches.values()]
    return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0
  }
  holder.addEventListener('pointerdown', (e) => {
    holder.setPointerCapture(e.pointerId)
    touches.set(e.pointerId, [e.clientX, e.clientY])
  })
  holder.addEventListener('pointermove', (e) => {
    const from = touches.get(e.pointerId)
    if (!from) return
    const before = apart()
    touches.set(e.pointerId, [e.clientX, e.clientY])
    if (touches.size > 1) {
      if (before && apart()) zoom(before / apart())
      return
    }
    // The photo goes with the finger.
    const each = camera.fov / Math.max(1, holder.clientHeight)
    turn((e.clientX - from[0]) * each, (e.clientY - from[1]) * each)
  })
  for (const over of ['pointerup', 'pointercancel'] as const) holder.addEventListener(over, (e) => void touches.delete(e.pointerId))
  // A drag in from the edge looks round, rather than leaving the page.
  holder.addEventListener('touchstart', (e) => e.touches[0]!.clientX < 24 && e.preventDefault(), { passive: false })
  holder.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      zoom(Math.exp(e.deltaY * 0.001))
    },
    { passive: false }
  )
  dialog.addEventListener('keydown', (e) => {
    const ways: Record<string, () => void> = { ArrowLeft: () => turn(STEP, 0), ArrowRight: () => turn(-STEP, 0), ArrowUp: () => turn(0, STEP), ArrowDown: () => turn(0, -STEP), '+': () => zoom(0.85), '=': () => zoom(0.85), '-': () => zoom(1.18) }
    const way = ways[e.key]
    if (!way) return
    e.preventDefault()
    way()
  })
  const watch = new ResizeObserver(() => {
    const [w, h] = [holder.clientWidth, holder.clientHeight]
    if (!w || !h) return
    renderer?.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer?.setSize(w, h, false)
    camera.aspect = w / h
    render()
  })
  const shut = () => dialog.close()
  close.addEventListener('click', shut)
  addEventListener('hashchange', shut)
  dialog.addEventListener('close', () => {
    removeEventListener('hashchange', shut)
    watch.disconnect()
    material.map?.dispose()
    material.dispose()
    ball.geometry.dispose()
    renderer?.dispose()
    dialog.remove()
    if (was instanceof HTMLElement) was.focus({ preventScroll: true })
  })
  if (renderer) holder.append(renderer.domElement)
  into.append(dialog)
  dialog.showModal()
  watch.observe(holder)
  void go(first)
}
