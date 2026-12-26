import { onFloor, type OnFloor, type VenueMarkView } from '@sh/shared'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { Refusal, useAct } from '../act.tsx'
import { glideTo } from '../glide.ts'
import { keepFile } from '../files.ts'
import { drawModel, drawPlan, readModel, sizeOf } from '../venue/draw'
import { unpackVenue } from '../venue/file'
import { mvrOf, objectsIn } from '../venue/mvr'
import type { VenueDef } from '../venue/types'
import { VenueMarks, type MarkDraft } from './VenueMarks.tsx'
import { drawMarks, floorAt } from './venueMarks3d.ts'

/**
 * A venue's building in 3D (ADR 0311), loaded only when someone asks to see
 * it: a floor plan with its walls and platforms stood up, or a model, at
 * its real size. Turned by dragging, zoomed by scrolling or pinching, or
 * set to one of three looks, which work from a keyboard. It's drawn by the
 * code Pixel Map Maker and Throw Calc draw it with (web/src/venue), so it's
 * the same building in each. What's marked on it (ADR 0325) is drawn over
 * it, and put there by a tap; the drawing itself isn't changed here.
 */

type Look = 'angle' | 'above' | 'audience'
const LOOKS: [Look, string][] = [
  ['angle', 'At an angle'],
  ['above', 'From above'],
  ['audience', 'From the audience'],
]

/** Walls are seen through, so what's inside is seen from any side. */
const WALLS = 0.45

const metres = (n: number) => `${n >= 10 ? Math.round(n) : Math.round(n * 10) / 10} m`

/** Everything drawn, let go of: the graphics card keeps it until told. */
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

/** Half as far across as the building is, and never nothing. */
const reach = (drawn: THREE.Object3D) => Math.max(new THREE.Box3().setFromObject(drawn).getBoundingSphere(new THREE.Sphere()).radius, 1)

/** `text` is the venue file as it's kept; `name` the venue's; `planId` the document it is, whose marks these are. */
export default function Venue3D({ text, name, planId, marks, mayMark }: { text: string; name: string; planId: string; marks: readonly VenueMarkView[]; mayMark: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const over = useRef<HTMLDivElement>(null)
  const stage = useRef<{ scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; render: () => void; after?: (() => void) | undefined }>(undefined)
  const tapped = useRef<((at: OnFloor) => void) | undefined>(undefined)
  const [draft, setDraft] = useState<MarkDraft>()
  const [def, setDef] = useState<VenueDef>()
  const [look, setLook] = useState<Look>('angle')
  const [drawn, setDrawn] = useState<THREE.Group>()
  const [wrong, setWrong] = useState<string>()
  const { run, error } = useAct()
  const size = useMemo(() => drawn && sizeOf(drawn), [drawn])

  // Read and drawn, once for each file.
  useEffect(() => {
    let live = true
    let mine: THREE.Group | undefined
    void (async () => {
      try {
        const { def, geometry } = unpackVenue(JSON.parse(text))
        mine = geometry.kind === 'plan' ? drawPlan(def, geometry.layers, WALLS) : drawModel(def, await readModel(geometry.glb), WALLS)
        if (live) {
          setDef(def)
          setDrawn(mine)
        } else letGo(mine)
      } catch (err) {
        if (live) setWrong(err instanceof Error && !(err instanceof SyntaxError) ? err.message : "That file can't be read. Put a new one in its place.")
      }
    })()
    return () => {
      live = false
      if (mine) letGo(mine)
    }
  }, [text])

  // The scene, the camera and the controls, once there's something to show.
  useEffect(() => {
    const el = box.current
    if (!el || !drawn) return
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      setWrong("This browser can't draw in 3D. Save the file and open it in Pixel Map Maker or Throw Calc on another machine.")
      return
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    el.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 2.2), drawn)
    const sun = new THREE.DirectionalLight(0xffffff, 1.6)
    sun.position.set(0.5, 1, 0.8)
    scene.add(sun)
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 10_000)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = false
    // As the rack in 3D (Rack3D.tsx): on a phone a swipe up or down scrolls the page, a sideways drag turns it and two fingers zoom.
    if (matchMedia('(pointer: coarse)').matches) renderer.domElement.style.touchAction = 'pan-y'
    const render = () => {
      renderer.render(scene, camera)
      stage.current?.after?.()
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
    // A tap or a click where it began, not the end of a turn, is a place on the floor for whatever is being marked.
    let from: [number, number] | undefined
    const radius = reach(drawn)
    const down = (e: PointerEvent) => {
      from = e.isPrimary ? [e.clientX, e.clientY] : undefined
    }
    const click = (e: MouseEvent) => {
      if (!tapped.current || !from || Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 6) return
      const at = floorAt(camera, renderer.domElement, e.clientX, e.clientY, radius)
      if (at) tapped.current({ right: at[0], toward: at[1] })
    }
    renderer.domElement.addEventListener('pointerdown', down)
    renderer.domElement.addEventListener('click', click)
    stage.current = { scene, camera, controls, render }
    return () => {
      watch.disconnect()
      controls.dispose()
      scene.remove(drawn)
      renderer.dispose()
      renderer.domElement.remove()
      stage.current = undefined
    }
  }, [drawn])

  // One of the looks, far enough back for all of it.
  useEffect(() => {
    const t = stage.current
    const el = box.current
    if (!t || !el || !drawn) return
    const around = new THREE.Box3().setFromObject(drawn).getBoundingSphere(new THREE.Sphere())
    const radius = Math.max(around.radius, 1)
    const up = THREE.MathUtils.degToRad(t.camera.fov)
    const across = 2 * Math.atan(Math.tan(up / 2) * (el.clientWidth / Math.max(1, el.clientHeight)))
    const far = radius / Math.sin(Math.min(up, across) / 2)
    const from: Record<Look, [number, number, number]> = { angle: [0.5, 0.55, 0.7], above: [0, 1, 0.001], audience: [0, 0.12, 1] }
    t.camera.near = far / 1000
    t.camera.far = far * 10
    t.camera.updateProjectionMatrix()
    t.controls.target.copy(around.center)
    t.controls.maxDistance = far * 3
    t.camera.position.set(...from[look]).normalize().multiplyScalar(far).add(around.center)
    t.controls.update()
    t.render()
  }, [look, drawn])

  // What's marked on it, with the one being put on as it stands now.
  useEffect(() => {
    const t = stage.current
    if (!t || !over.current || !drawn || !def) return
    const at = (points: VenueMarkView['points']) =>
      points.map((p): [number, number] => {
        const { right, toward } = onFloor(def, p)
        return [right, toward]
      })
    const all = [
      ...marks.filter((m) => m.id !== draft?.id).map((m) => ({ kind: m.kind, name: m.name, at: at(m.points), height: m.height ?? 0, current: false })),
      ...(draft ? [{ kind: draft.kind, name: draft.name, at: at(draft.points), height: draft.height, current: true }] : []),
    ]
    const { place, clear } = drawMarks(t.scene, t.camera, over.current, all, reach(drawn))
    t.after = place
    t.render()
    return () => {
      t.after = undefined
      clear()
    }
  }, [marks, draft, drawn, def])

  // Marking begins from above, where a tap lands on what it looks to, with the plan on the screen.
  const marking = !!draft
  useEffect(() => {
    if (!marking) return
    setLook('above')
    if (box.current) glideTo(box.current, { block: 'nearest' })
  }, [marking])

  if (wrong) return <Refusal error={wrong} />
  if (!drawn || !size || !def) return <p className="hint">Drawing it in 3D…</p>
  const [wide, high, deep] = size
  const measured = `${metres(wide)} wide, ${metres(deep)} deep${high > 0.05 ? `, ${metres(high)} high` : ''}`
  const mvr = () => run(async () => keepFile(new File([mvrOf(name, crypto.randomUUID(), objectsIn(drawn)) as BlobPart], `${name.replace(/[\\/:*?"<>|]+/g, ' ')}.mvr`, { type: 'application/octet-stream' })))
  return (
    <div className="venue-3d">
      <div className="filters" role="group" aria-label="Look at it">
        {LOOKS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={look === k} onClick={() => setLook(k)}>
            {label}
          </button>
        ))}
      </div>
      <div ref={box} className="venue-3d-scene" data-marking={marking || undefined} role="img" aria-label={`${name} in 3D: ${measured}.`}>
        <div ref={over} className="venue-pins" aria-hidden="true" />
      </div>
      <VenueMarks planId={planId} settings={def} marks={marks} mayMark={mayMark} tapped={tapped} onDraft={setDraft} />
      <p className="hint">{measured}. If that's the wrong size, or it's on its side, save the file, put it right in Pixel Map Maker or Throw Calc, and put the new one here.</p>
      <div className="actions">
        <button type="button" onClick={() => void mvr()}>
          Save as MVR, for Light
        </button>
      </div>
      <Refusal error={error} />
    </div>
  )
}
