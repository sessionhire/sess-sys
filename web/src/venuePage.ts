import type { LaidOut } from '@sh/shared'
import * as THREE from 'three'
import { drawMarks, type DrawnMark } from './jobs/venueMarks3d.ts'
import { drawVenue, LOOKS, reach, sizeInWords, stageIn, type Look, type Stage } from './jobs/venueStage.ts'
import { sizeOf } from './venue/draw'
import { drawLaidOut } from './venue/layout'

/**
 * Draws the venue on the page crew open from their call sheet (ADR 0330,
 * server/src/crew/venue-page.ts). Built as a file of its own, with nothing
 * of the app in it: that page is the server's, and most who open it have
 * never signed in here.
 */

interface PlacedSight {
  id: string
  kind: 'photo' | 'scan'
  name: string
  x: number
  z: number
  up: number
  turn: number
  size: number
}

const at = <E extends HTMLElement>(id: string) => document.getElementById(id) as E
const [plan, said, again, scene, looks] = [at('plan'), at('plan-said'), at('plan-again'), at('plan-scene'), at('plan-looks')]

function fail(why: string, retry: boolean) {
  scene.hidden = looks.hidden = true
  said.textContent = why
  again.hidden = !retry
}

async function show() {
  let got: { file: unknown; marks: Omit<DrawnMark, 'current'>[]; layout: LaidOut[]; moved: string; sights: PlacedSight[] }
  try {
    const res = await fetch(plan.dataset.plan!, { cache: 'no-store' })
    // A page rather than the drawing is the server asking who this is again: loading this one shows it.
    if (!(res.headers.get('content-type') ?? '').includes('json')) return fail("The 3D drawing can't be opened just now.", true)
    const body = await res.json()
    if (!res.ok) return fail(body.error ?? "The 3D drawing can't be opened just now.", res.status >= 500)
    got = body
  } catch {
    return fail("The 3D drawing didn't come. It needs signal: try again when you have some.", true)
  }
  const moved = document.getElementById('plan-moved')
  if (moved && got.moved) {
    moved.textContent = got.moved
    moved.hidden = false
  }
  let building: ArrayBuffer
  try {
    // A model comes on its own, as the file it is (ADR 0334); a drawing came with the marks.
    if (got.file) building = new TextEncoder().encode(JSON.stringify(got.file)).buffer as ArrayBuffer
    else {
      const res = await fetch(plan.dataset.plan!.replace(/\/drawing$/, '/model'), { cache: 'no-store' })
      if (!res.ok || !(res.headers.get('content-type') ?? '').includes('gltf')) return fail("The 3D drawing can't be opened just now.", true)
      building = await res.arrayBuffer()
    }
  } catch {
    return fail("The 3D drawing didn't come. It needs signal: try again when you have some.", true)
  }
  said.textContent = 'Drawing it in 3D…'
  let drawn
  try {
    drawn = (await drawVenue(building)).drawn
  } catch {
    return fail("This plan can't be drawn. Tell the office, so they can put it right.", false)
  }
  scene.hidden = looks.hidden = false
  let stage
  try {
    stage = stageIn(scene, drawn, plan.dataset.name!, (look) => from(look))
  } catch {
    return fail("This browser can't draw in 3D. Try on another phone or computer.", false)
  }
  const buttons = LOOKS.map(([look, words]) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = words
    b.addEventListener('click', () => from(look))
    looks.append(b)
    return [look, b] as const
  })
  const from = (look: Look | undefined) => {
    for (const [l, b] of buttons) b.setAttribute('aria-pressed', String(l === look))
    // Turned by hand: none of them is it any more.
    if (!look) return
    stage.look(look)
  }
  if (got.layout.length) stage.stand(new THREE.Group().add(...got.layout.map((i) => drawLaidOut(i))))
  const kit = [
    ...got.layout.map((i) => ({ name: i.name, at: [i.x, i.up + i.h, i.z] as [number, number, number], current: false })),
    ...got.sights.filter((s) => s.kind === 'photo').map((s) => ({ name: s.name, at: [s.x, s.up, s.z] as [number, number, number], current: false })),
  ]
  stage.after = drawMarks(stage.scene, stage.camera, stage.over, got.marks.map((m) => ({ ...m, current: false })), reach(drawn), kit).place
  const size = sizeInWords(sizeOf(drawn))
  stage.whole.set({ label: `${plan.dataset.name} in 3D: ${size}.` })
  from('angle')
  said.textContent = `${size}. ${stage.whole.live() ? 'Drag to turn it, scroll to zoom.' : 'Tap it to turn it and zoom in, full screen.'}`
  sightsIn(got.sights, stage)
}

/** What it looks like (ADR 0337): the page's own buttons, brought to life now there's a drawing for them. */
function sightsIn(sights: PlacedSight[], stage: Stage) {
  const part = document.getElementById('sights')
  if (!part || !sights.length) return
  const say = document.createElement('p')
  say.className = 'small'
  say.setAttribute('role', 'status')
  part.append(say)
  const file = async (id: string) => {
    const res = await fetch(plan.dataset.plan!.replace(/\/drawing$/, `/sight/${encodeURIComponent(id)}`), { cache: 'no-store' }).catch(() => undefined)
    // A page rather than the file is the server asking who this is again.
    if (!res?.ok || (res.headers.get('content-type') ?? '').includes('html')) throw new Error("It didn't come. It needs signal: try again when you have some.")
    return res.blob()
  }
  const photos = sights.filter((s) => s.kind === 'photo')
  const scans = new Map<HTMLButtonElement, PlacedSight>()
  let on: HTMLButtonElement | undefined
  const press = async (b: HTMLButtonElement, s: PlacedSight) => {
    say.textContent = ''
    b.disabled = true
    try {
      if (s.kind === 'photo') return (await import('./jobs/lookRound.ts')).lookRound({ spots: photos, first: s.id, into: document.body, load: file })
      if (on === b) {
        on = undefined
        stage.asItLooks(undefined)
      } else {
        say.textContent = 'Getting it…'
        const [{ drawSplat }, bytes] = await Promise.all([import('./jobs/splat.ts'), file(s.id).then((f) => f.arrayBuffer())])
        const splat = drawSplat(bytes)
        splat.mesh.position.set(s.x, s.up, s.z)
        splat.mesh.rotation.y = THREE.MathUtils.degToRad(s.turn)
        splat.mesh.scale.setScalar(s.size)
        stage.asItLooks(splat)
        on = b
        say.textContent = ''
        scene.scrollIntoView({ block: 'nearest' })
      }
      for (const other of scans.keys()) other.setAttribute('aria-pressed', String(other === on))
    } catch (err) {
      say.textContent = err instanceof Error ? err.message : "It didn't open. Try it again."
    } finally {
      b.disabled = false
    }
  }
  for (const b of part.querySelectorAll<HTMLButtonElement>('button[data-sight]')) {
    const s = sights.find((x) => x.id === b.dataset.sight)
    if (!s) {
      b.hidden = true
      continue
    }
    if (s.kind === 'scan') {
      scans.set(b, s)
      b.setAttribute('aria-pressed', 'false')
    }
    b.addEventListener('click', () => void press(b, s))
  }
  part.hidden = false
}

void show()
