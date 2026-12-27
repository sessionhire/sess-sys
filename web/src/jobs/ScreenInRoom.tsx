import { plural, type ScreenAt } from '@sh/shared'
import { round, roomMetres, roomRound, roomSays, SCREEN_DEPTH, settled, startAt, type Platform, type Room, type RoomStands, type ScreenSize } from '@sh/shared/screen-room'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { Refusal, useAct } from '../act.tsx'
import { Icon } from '../Icon.tsx'
import { UnitBox } from '../UnitBox.tsx'
import { useLate } from '../useLate.ts'
import { drawModel, drawPlan, readModel } from '../venue/draw'
import { readVenue } from '../venue/file'
import { castShadows, daylight, dressVenue, type VenueLook } from '../venue/look'
import { venueTools } from '../venue/tools'
import { floorFor } from './venueStage.ts'
import { wholeScreen, type WholeScreen } from './wholeScreen.ts'

/**
 * A quote's LED screens standing in the venue's 3D plan (ADR 0326), loaded only when someone asks to see them. Each starts
 * where one mostly goes, at the back of the stage; dragging one moves it over the floor and the fields beside it say where it
 * is to the centimetre, which is also how it's moved from a keyboard. As it's moved, what the plan says of it there is worked
 * out again (`@sh/shared/screen-room`). The picture put on the quote is what's in view.
 *
 * The plan is drawn by the code that draws it on the venue's page (web/src/venue), and a person stands by the screen for its
 * size, as in Pixel Map Maker.
 */

export interface RoomScreen {
  size: ScreenSize
  stands: RoomStands
  /** Panels across and down, drawn on its face. */
  cols: number
  rows: number
}

type Look = 'audience' | 'angle' | 'above'
const LOOKS: [Look, string][] = [
  ['audience', 'From the audience'],
  ['angle', 'At an angle'],
  ['above', 'From above'],
]

const STEEL = '#9aa1ac'
const FACE = '#1b1f27'
const FIGURE = '#c98a5b'
const CHOSEN = '#0a84a5'
/** The picture's own ground and size: the same whatever theme and screen it was made on. The view is its shape, so it's what's seen. */
const PAPER = '#f4f5f7'
const PICTURE = [1600, 900] as const
/** How far off a wall or the floor's lines a drag moves it at a time. */
const STEP = 0.05

function letGo(drawn: THREE.Object3D) {
  drawn.traverse((o) => {
    if (!(o instanceof THREE.Mesh || o instanceof THREE.LineSegments)) return
    o.geometry.dispose()
    for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) {
      m.map?.dispose()
      m.dispose()
    }
  })
}

/** The plan as the sums take it: every triangle drawn, how far it goes, and its platforms. */
function measure(drawn: THREE.Object3D): { room: Room; platforms: Platform[] } {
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

/** A square truss, long along y: four tubes and a rung every half metre, enough to be read as truss. */
function truss(length: number, side = 0.29) {
  const parts: THREE.BufferGeometry[] = []
  const half = side / 2
  for (const [x, z] of [[-half, -half], [half, -half], [half, half], [-half, half]] as const) parts.push(new THREE.CylinderGeometry(0.024, 0.024, length, 6).translate(x, length / 2, z))
  const rungs = Math.max(1, Math.round(length / 0.5))
  for (let i = 0; i <= rungs; i++)
    for (const s of [-half, half]) {
      parts.push(new THREE.BoxGeometry(side, 0.02, 0.02).translate(0, (i / rungs) * length, s))
      parts.push(new THREE.BoxGeometry(0.02, 0.02, side).translate(s, (i / rungs) * length, 0))
    }
  const all = mergeGeometries(parts.map((g) => g.toNonIndexed()))
  for (const g of parts) g.dispose()
  return all
}

/** The screen's face: the job's name on it, and its panels. */
function face(s: RoomScreen, words: string) {
  const c = document.createElement('canvas')
  const scale = 1024 / Math.max(s.size.w, s.size.h)
  c.width = Math.max(64, Math.round(s.size.w * scale))
  c.height = Math.max(64, Math.round(s.size.h * scale))
  const g = c.getContext('2d')!
  const wash = g.createLinearGradient(0, 0, c.width, c.height)
  wash.addColorStop(0, '#24426b')
  wash.addColorStop(1, FACE)
  g.fillStyle = wash
  g.fillRect(0, 0, c.width, c.height)
  g.strokeStyle = 'rgba(255,255,255,.14)'
  g.lineWidth = 1.5
  g.beginPath()
  // One line a panel, unless there are so many they'd be a grey haze.
  if (s.cols <= 60 && s.rows <= 60) {
    for (let i = 1; i < s.cols; i++) g.moveTo((c.width * i) / s.cols, 0), g.lineTo((c.width * i) / s.cols, c.height)
    for (let i = 1; i < s.rows; i++) g.moveTo(0, (c.height * i) / s.rows), g.lineTo(c.width, (c.height * i) / s.rows)
  }
  g.stroke()
  const font = (px: number) => `600 ${px}px 'IBM Plex Sans', system-ui, sans-serif`
  g.font = font(100)
  g.font = font(Math.max(12, Math.min(c.height * 0.24, (100 * c.width * 0.84) / Math.max(1, g.measureText(words).width))))
  g.fillStyle = '#fff'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(words, c.width / 2, c.height / 2, c.width * 0.92)
  const map = new THREE.CanvasTexture(c)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  return map
}

/** A screen and what holds it: its middle at 0 and its bottom edge on y = 0. */
function drawScreen(s: RoomScreen, words: string): THREE.Group {
  const { w, h } = s.size
  const group = new THREE.Group()
  const back = new THREE.MeshStandardMaterial({ color: '#3a3f48', roughness: 0.8 })
  // Lit as a screen is, not by the room. Its front is the box's fifth side.
  const front = new THREE.MeshBasicMaterial({ map: face(s, words) })
  const panel = new THREE.Mesh(new THREE.BoxGeometry(w, h, SCREEN_DEPTH), [back, back, back, back, front, back])
  panel.position.y = h / 2
  panel.name = 'panel'
  group.add(panel)
  const steel = new THREE.MeshStandardMaterial({ color: STEEL, roughness: 0.5, metalness: 0.4 })
  if (s.stands === 'hung') {
    const bar = new THREE.Mesh(truss(w + 0.5), steel)
    bar.rotation.z = Math.PI / 2
    bar.position.set((w + 0.5) / 2, h + 0.35, 0)
    group.add(bar)
    const chains = Math.max(2, Math.ceil(w / 4) + 1)
    for (let i = 0; i < chains; i++) {
      const x = -w / 2 + 0.3 + ((w - 0.6) * i) / (chains - 1)
      const motor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.4, 0.22), steel)
      motor.position.set(x, h + 0.75, 0)
      group.add(motor)
    }
  } else {
    const legs = Math.max(2, Math.ceil(w / 2.5))
    for (let i = 0; i < legs; i++) {
      const x = -w / 2 + 0.2 + ((w - 0.4) * i) / (legs - 1)
      const leg = new THREE.Mesh(truss(h), steel)
      leg.position.set(x, 0, -SCREEN_DEPTH / 2 - 0.18)
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.02, 1), steel)
      plate.position.set(x, 0.01, -SCREEN_DEPTH / 2 - 0.45)
      group.add(leg, plate)
    }
  }
  const round = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.08, h + 0.08, SCREEN_DEPTH + 0.08)), new THREE.LineBasicMaterial({ color: CHOSEN }))
  round.position.y = h / 2
  round.name = 'chosen'
  group.add(round)
  return group
}

/** A person of 1.8 m, so the screen's size is seen at a glance. */
function person() {
  const all = new THREE.Group()
  const skin = new THREE.MeshStandardMaterial({ color: FIGURE, roughness: 0.9 })
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 1.14, 6, 16), skin)
  body.position.y = 0.76
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 14), skin)
  head.position.y = 1.68
  all.add(body, head)
  return all
}

interface Stage {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  controls: OrbitControls
  /** On a phone it's moved on the whole screen (ADR 0331). */
  whole: WholeScreen
  look: VenueLook
  render: () => void
}

/** The numbers saying where a screen is. */
const FIELDS = [
  { key: 'x', label: 'Across', unit: 'm', step: 0.5, less: 'to the left', more: 'to the right', hint: 'From the plan’s middle: a minus is to the audience’s left.' },
  { key: 'z', label: 'Towards the audience', unit: 'm', step: 0.5, less: 'back', more: 'forward', hint: 'From the plan’s middle: a minus is upstage.' },
  { key: 'up', label: 'Bottom edge, off the floor', unit: 'm', step: 0.25, less: 'down', more: 'up', hint: '' },
  { key: 'turn', label: 'Turned', unit: '°', step: 5, less: 'to the audience’s left', more: 'to the audience’s right', hint: '' },
] as const

export interface ScreenInRoomProps {
  /** The venue file as it's kept. */
  plan: ArrayBuffer
  venue: string
  /** What's written on the screens: the job. */
  words: string
  screens: RoomScreen[]
  /** Which one was asked about. */
  first: number
  /** Where they were left, or were in the picture on the quote; none starts them at the back of the stage. */
  places: ScreenAt[] | undefined
  onPlaces: (places: ScreenAt[]) => void
  /** Puts the picture on the quote; none for someone who can't, or a version that has gone. */
  onPicture: (jpeg: Blob, places: ScreenAt[]) => Promise<void>
  /** Whether there's one on it already. */
  again: boolean
}

export default function ScreenInRoom({ plan: file, venue, words, screens, first, places: were, onPlaces, onPicture, again }: ScreenInRoomProps) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const stage = useRef<Stage>(undefined)
  const [plan, setPlan] = useState<{ drawn: THREE.Group; room: Room; platforms: Platform[] }>()
  const [wrong, setWrong] = useState<string>()
  const [ready, setReady] = useState(0)
  /** Up by one each time it has gone to the whole screen or back, and so changed shape. */
  const [turned, setTurned] = useState(0)
  const [look, setLook] = useState<Look | undefined>('audience')
  const [chosen, setChosen] = useState(Math.min(first, screens.length - 1))
  const [places, setPlaces] = useState<ScreenAt[]>([])
  const { run, error } = useAct()
  const [sending, setSending] = useState(false)
  const late = useLate(sending)

  // Read and drawn, once for each file; then each screen where it was, or where it starts.
  useEffect(() => {
    let live = true
    let mine: THREE.Group | undefined
    void (async () => {
      try {
        const kept = readVenue(file)
        if (!kept) throw new Error("The venue's plan can't be read. Put a new one in its place on the venue's page.")
        const { def, geometry } = kept
        mine = geometry.kind === 'plan' ? drawPlan(def, geometry.layers, 1) : drawModel(def, await readModel(geometry.glb), 1)
        castShadows(mine, geometry.kind)
        if (!live) return letGo(mine)
        const { room, platforms } = measure(mine)
        setPlaces(were?.length === screens.length ? were : startAt(room, platforms, screens))
        setPlan({ drawn: mine, room, platforms })
      } catch (err) {
        if (live) setWrong(err instanceof Error && !(err instanceof SyntaxError) ? err.message : "The venue's plan can't be read. Put a new one in its place on the venue's page.")
      }
    })()
    return () => {
      live = false
      if (mine) letGo(mine)
    }
    // Drawn again only for another file: where the screens were is only where they start.
  }, [file])

  const at = places[chosen]
  const screen = screens[chosen]!
  const said = useMemo(() => {
    if (!plan || !at) return undefined
    const round = roomRound(plan.room, screen.size, at)
    return { round, ...roomSays(plan.room, screen.size, screen.stands, at, round) }
  }, [plan, at, screen])
  // Any other screen that doesn't fit is named, so it isn't missed on the one in hand.
  const others = useMemo(
    () => (plan ? places.flatMap((p, i) => (i !== chosen && screens[i] && roomSays(plan.room, screens[i].size, screens[i].stands, p, roomRound(plan.room, screens[i].size, p)).tone === 'bad' ? [i + 1] : [])) : []),
    [plan, places, chosen, screens]
  )

  const move = (i: number, to: Partial<ScreenAt>) =>
    setPlaces((ps) => {
      const was = ps[i]
      if (!was || !plan) return ps
      const next = { ...was, ...to }
      // Moved over the floor it stands on whatever is there; its height is only typed.
      const put = to.up === undefined ? settled(plan.room, screens[i]!.size, screens[i]!.stands, next) : next
      return ps.map((p, k) => (k === i ? put : p))
    })
  useEffect(() => {
    if (places.length) onPlaces(places)
  }, [places])
  // What the scene's own handlers read: they're made once.
  const now = useRef({ places, move, chosen })
  now.current = { places, move, chosen }

  // The scene, once there's a plan to show.
  useEffect(() => {
    const el = box.current
    if (!el || !plan) return
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      setWrong("This browser can't draw in 3D. Try on another machine.")
      return
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    const canvas = renderer.domElement
    let reshaped = false
    const whole = wholeScreen(el, {
      title: `${plural(screens.length, 'LED screen')} in ${venue}`,
      looks: LOOKS,
      onLook: (k) => setLook(k as Look),
      onTurn: () => {
        hold()
        reshaped = true
      },
    })
    const { holder } = whole
    const over = document.createElement('div')
    over.className = 'venue-pins'
    over.setAttribute('aria-hidden', 'true')
    holder.append(canvas, over)
    const scene = new THREE.Scene()
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    // Made again as something moves, and not as it's only looked round.
    renderer.shadowMap.autoUpdate = false
    const day = daylight({ floor: floorFor(el) })
    day.fit(new THREE.Box3().setFromObject(plan.drawn))
    scene.add(day.group, plan.drawn)
    const looks = dressVenue(plan.drawn)
    const groups = screens.map((s) => drawScreen(s, words))
    const figure = person()
    figure.name = 'person'
    for (const [i, g] of groups.entries()) g.userData.screen = i
    for (const o of [...groups, figure]) castShadows(o, 'plan')
    scene.add(...groups, figure)
    const { x0, x1, z0, z1 } = plan.room.extent
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 10_000)
    const controls = new OrbitControls(camera, canvas)
    controls.enableDamping = false
    // Moved only where a drag is all its own: on the page a phone's swipe scrolls and leaves the screens where they are.
    const hold = () => {
      controls.enabled = whole.live()
      canvas.style.touchAction = whole.live() ? 'none' : 'manipulation'
    }
    hold()
    // Everything but the eye asks for the shadows again; the eye doesn't.
    const see = () => {
      looks.see(camera, controls.target)
      renderer.render(scene, camera)
      tools.place()
    }
    const render = () => {
      renderer.shadowMap.needsUpdate = true
      see()
    }
    const tools = venueTools({ scene, camera: () => camera, canvas, over, solid: () => [plan.drawn, ...groups], venue: () => plan.drawn, look: () => looks, render })
    whole.tools(tools.el)
    controls.addEventListener('change', see)
    controls.addEventListener('start', () => setLook(undefined))

    // A screen dragged moves over the floor, at the height it was taken hold of; anywhere else turns the view.
    const ray = new THREE.Raycaster()
    const under = (e: { clientX: number; clientY: number }) => {
      const r = canvas.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera)
      return ray
    }
    const panels = groups.map((g) => g.getObjectByName('panel')!)
    const hit = (e: { clientX: number; clientY: number }) => under(e).intersectObjects(panels, false)[0]
    let held: { i: number; pointer: number; level: THREE.Plane; from: THREE.Vector3; was: ScreenAt } | undefined
    const onFloor = (e: PointerEvent, level: THREE.Plane) => under(e).ray.intersectPlane(level, new THREE.Vector3())
    const down = (e: PointerEvent) => {
      const h = whole.live() && !tools.measuring() && e.isPrimary && e.button === 0 ? hit(e) : undefined
      if (!h) return
      const i = h.object.parent!.userData.screen as number
      setChosen(i)
      const was = now.current.places[i]!
      // Looked at from near its own height, a level plane runs off to the horizon: it follows across its own face instead.
      const steep = Math.abs(ray.ray.direction.y) > 0.12
      const level = steep
        ? new THREE.Plane(new THREE.Vector3(0, 1, 0), -h.point.y)
        : new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(Math.sin((was.turn * Math.PI) / 180), 0, Math.cos((was.turn * Math.PI) / 180)), h.point)
      held = { i, pointer: e.pointerId, level, from: h.point.clone(), was }
      controls.enabled = false
      canvas.setPointerCapture(e.pointerId)
      e.stopImmediatePropagation()
    }
    const drag = (e: PointerEvent) => {
      if (!held || e.pointerId !== held.pointer) {
        if (e.pointerType === 'mouse' && !e.buttons) canvas.style.cursor = hit(e) ? 'move' : ''
        return
      }
      const to = onFloor(e, held.level)
      if (!to) return
      const step = (n: number) => round(Math.round(n / STEP) * STEP)
      const within = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
      now.current.move(held.i, { x: step(within(held.was.x + to.x - held.from.x, x0, x1)), z: step(within(held.was.z + to.z - held.from.z, z0, z1)) })
    }
    const up = (e: PointerEvent) => {
      if (!held || e.pointerId !== held.pointer) return
      held = undefined
      hold()
    }
    canvas.addEventListener('pointerdown', down, { capture: true })
    canvas.addEventListener('pointermove', drag)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', up)

    const watch = new ResizeObserver(() => {
      const [w, h] = [holder.clientWidth, holder.clientHeight]
      if (!w || !h) return
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      render()
      if (reshaped) setTurned((n) => n + 1)
      reshaped = false
    })
    watch.observe(holder)
    stage.current = { renderer, scene, camera, controls, whole, look: looks, render }
    setReady((n) => n + 1)
    return () => {
      watch.disconnect()
      tools.dispose()
      looks.dispose()
      day.dispose()
      controls.dispose()
      scene.remove(plan.drawn)
      letGo(scene)
      renderer.dispose()
      whole.dispose()
      stage.current = undefined
    }
  }, [plan, screens, words, venue])

  // Each screen where it is, the one in hand with its edge marked, and the person beside the first.
  useEffect(() => {
    const t = stage.current
    if (!t) return
    for (const o of t.scene.children) {
      const i = o.userData.screen as number | undefined
      const p = i === undefined ? undefined : places[i]
      if (!p) continue
      o.position.set(p.x, p.up, p.z)
      o.rotation.y = (p.turn * Math.PI) / 180
      o.getObjectByName('chosen')!.visible = i === chosen && screens.length > 1
    }
    const [p, s] = [places[0], screens[0]]
    const who = t.scene.getObjectByName('person')
    if (p && s && who && plan) {
      const a = (p.turn * Math.PI) / 180
      const [side, out] = [s.size.w / 2 + 0.6, 0.6]
      const [x, z] = [p.x + side * Math.cos(a) + out * Math.sin(a), p.z - side * Math.sin(a) + out * Math.cos(a)]
      const floor = settled(plan.room, { w: 0.3, h: 1.8 }, 'ground', { x, z, up: 0, turn: 0 }).up
      who.position.set(x, floor, z)
    }
    t.render()
  }, [places, chosen, ready, plan, screens])

  // One of the looks: the audience's from inside the room, near enough for the screens to fill the view.
  useEffect(() => {
    const t = stage.current
    t?.whole.set({ look })
    if (!t || !plan || !look || !now.current.places.length) return
    const el = t.whole.holder
    const up = THREE.MathUtils.degToRad(t.camera.fov)
    const across = 2 * Math.atan(Math.tan(up / 2) * (el.clientWidth / Math.max(1, el.clientHeight)))
    const around = new THREE.Box3().setFromObject(plan.drawn)
    if (look === 'audience') {
      const seen = new THREE.Box3()
      for (const o of t.scene.children) if (o.userData.screen !== undefined) seen.expandByObject(o)
      const [mid, size] = [seen.getCenter(new THREE.Vector3()), seen.getSize(new THREE.Vector3())]
      const far = Math.max((size.x * 0.95) / Math.tan(across / 2), (size.y * 1.15) / Math.tan(up / 2), 6)
      // Kept inside the front wall, or it would be looked at through it.
      const z = Math.max(mid.z + 4, Math.min(seen.max.z + far, around.max.z - 0.5))
      t.controls.target.set(mid.x, mid.y * 0.85, mid.z)
      t.camera.position.set(mid.x + far * 0.12, Math.max(2.4, mid.y * 0.9), z)
    } else {
      const ball = around.getBoundingSphere(new THREE.Sphere())
      const far = Math.max(ball.radius, 1) / Math.sin(Math.min(up, across) / 2)
      t.controls.target.copy(ball.center)
      t.camera.position.fromArray(look === 'above' ? [0, 1, 0.001] : [0.45, 0.6, 0.75]).normalize().multiplyScalar(far * 0.85).add(ball.center)
    }
    const reach = around.getSize(new THREE.Vector3()).length()
    t.camera.near = Math.max(0.05, reach / 2000)
    t.camera.far = reach * 20
    t.camera.updateProjectionMatrix()
    t.controls.maxDistance = reach * 6
    t.controls.update()
    t.render()
  }, [look, plan, ready, turned])

  useEffect(() => {
    if (said) stage.current?.whole.set({ label: `${plural(screens.length, 'LED screen')} in ${venue}, in 3D. ${said.head}.`, say: `${said.head}. Drag the screen to move it, or anywhere else to look round.` })
  }, [said?.head, ready, screens, venue])

  /** What's in view, on light paper at the picture's own size, without the mark round the one in hand. */
  const picture = () =>
    new Promise<Blob>((resolve, reject) => {
      const t = stage.current
      const el = t?.whole.holder
      if (!t || !el) return reject(new Error('The picture couldn’t be drawn. Try again.'))
      const { renderer, scene, camera, controls, look: looks } = t
      const marks = scene.children.flatMap((o) => o.getObjectByName('chosen') ?? [])
      const seen = marks.map((o) => o.visible)
      for (const o of marks) o.visible = false
      const [aspect, ratio] = [camera.aspect, renderer.getPixelRatio()]
      scene.background = new THREE.Color(PAPER)
      renderer.setPixelRatio(1)
      renderer.setSize(...PICTURE, false)
      camera.aspect = PICTURE[0] / PICTURE[1]
      camera.updateProjectionMatrix()
      looks.see(camera, controls.target)
      renderer.render(scene, camera)
      renderer.domElement.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture couldn’t be made. Try again.'))), 'image/jpeg', 0.86)
      scene.background = null
      camera.aspect = aspect
      camera.updateProjectionMatrix()
      renderer.setPixelRatio(ratio)
      renderer.setSize(el.clientWidth, el.clientHeight, false)
      for (const [i, o] of marks.entries()) o.visible = seen[i]!
      t.render()
    })
  const put = async () => {
    setSending(true)
    await run(async () => onPicture(await picture(), places))
    setSending(false)
  }

  if (wrong) return <Refusal error={wrong} />
  if (!plan || !at || !said) return <p className="hint">Drawing it in 3D…</p>
  const r = said.round
  const clear = (m: number | null) => (m === null ? 'Nothing drawn' : roomMetres(m))
  const many = screens.length > 1
  return (
    <div className="in-room">
      <div className="venue-3d in-room-scene">
        <div className="filters" role="group" aria-label="Look at it">
          {LOOKS.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={look === k} onClick={() => setLook(k)}>
              {label}
            </button>
          ))}
        </div>
        <div ref={box} className="venue-3d-scene" />
        <p className="hint">{matchMedia('(pointer: coarse)').matches ? 'Open it full screen to drag the screen or look round.' : 'Drag the screen to move it, or anywhere else to look round.'} The person is 1.8 m tall.</p>
        <div className={`in-room-said ${said.tone}`} role="status">
          <b>{said.head}</b>
          {said.notes.map((n) => (
            <p key={n.text}>{n.text}</p>
          ))}
          {others.length > 0 && <p>Screen {others.join(' and ')} doesn’t fit where it is.</p>}
        </div>
        <div className="actions">
          <button type="button" className={said.tone === 'bad' ? undefined : 'primary'} disabled={sending} aria-busy={sending} onClick={() => void put()}>
            <Icon name="image" />
            {late ? 'Putting it on…' : again ? 'Replace the picture on the quote' : 'Put this picture on the quote'}
          </button>
        </div>
        <Refusal error={error} />
      </div>
      <div className="in-room-side">
        {many && (
          <div className="filters" role="group" aria-label="Which screen">
            {screens.map((s, i) => (
              <button key={i} type="button" aria-pressed={chosen === i} onClick={() => setChosen(i)}>
                Screen {i + 1}
              </button>
            ))}
          </div>
        )}
        <dl className="screen-facts">
          {(
            [
              ['Left of it', clear(r.left)],
              ['Right of it', clear(r.right)],
              ['Behind it', clear(r.behind)],
              ['Above it', clear(r.above)],
              ['Its top is at', roomMetres(at.up + screen.size.h)],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className={v === 'Nothing drawn' ? 'unknown' : undefined}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <fieldset className="in-room-where">
          <legend>{many ? `Where screen ${chosen + 1} is` : 'Where it is'}</legend>
          {FIELDS.map((f) => (
            <Where key={`${f.key} ${chosen}`} id={`${id}-${f.key}`} f={f} value={at[f.key]} set={(n) => move(chosen, { [f.key]: n })} />
          ))}
        </fieldset>
        <button type="button" className="link quiet in-room-back" onClick={() => setPlaces(startAt(plan.room, plan.platforms, screens))}>
          Start again at the back of the {plan.platforms.length ? 'stage' : 'room'}
        </button>
        <p className="hint">A first look, going by the plan: it isn’t a survey. Heights in a floor plan are often a guess, and what isn’t drawn isn’t checked.</p>
      </div>
    </div>
  )
}

/** One of the numbers, typed, or a step at a time: a phone's keys may have no minus. */
function Where({ id, f, value, set }: { id: string; f: (typeof FIELDS)[number]; value: number; set: (n: number) => void }) {
  const [typed, setTyped] = useState<string>()
  const read = (s: string) => {
    const n = Number(s.trim().replace(',', '.').replace('−', '-'))
    return s.trim() && Number.isFinite(n) && Math.abs(n) <= (f.key === 'turn' ? 360 : 5000) ? round(n) : undefined
  }
  const by = (d: number) => {
    setTyped(undefined)
    const n = round(value + d)
    set(f.key === 'turn' ? ((n + 540) % 360) - 180 : n)
  }
  return (
    <div className="in-room-field">
      <label htmlFor={id}>{f.label}</label>
      <div className="in-room-steps">
        <button type="button" onClick={() => by(-f.step)} aria-label={`Move it ${f.less}`}>
          <span aria-hidden="true">−</span>
        </button>
        <UnitBox unit={f.unit}>
          <input
            id={id}
            autoComplete="off"
            value={typed ?? String(value)}
            aria-describedby={f.hint ? `${id}-hint` : undefined}
            onChange={(e) => {
              setTyped(e.target.value)
              const n = read(e.target.value)
              if (n !== undefined) set(n)
            }}
            onBlur={() => setTyped(undefined)}
          />
        </UnitBox>
        <button type="button" onClick={() => by(f.step)} aria-label={`Move it ${f.more}`}>
          <span aria-hidden="true">+</span>
        </button>
      </div>
      {f.hint && (
        <p className="hint" id={`${id}-hint`}>
          {f.hint}
        </p>
      )}
    </div>
  )
}
