import type { LaidOut } from '@sh/shared'
import * as THREE from 'three'
import { person } from './jobs/figure.ts'
import { usdzOf, standsInRooms, standInRoom } from './jobs/inYourRoom.ts'
import { drawVenue, letGo, stageIn } from './jobs/venueStage.ts'
import { drawLaidOut } from './venue/layout'
import { castShadows } from './venue/look'

/**
 * A quote's LED screens for its client to turn, on the page of their link (ADR 0336, server/src/finance/quote-room-page.ts).
 * A file of its own with nothing of the app in it, as the crew's is (venuePage.ts).
 */

const at = <E extends HTMLElement>(id: string) => document.getElementById(id) as E
const [room, picture, said, again, scene, looks] = [at('room'), at('room-picture'), at('room-said'), at('room-again'), at('room-scene'), at('room-looks')]

/** Whatever goes wrong, the quote's own picture stays where it was. */
function fail(why: string, retry: boolean) {
  scene.hidden = looks.hidden = true
  picture.hidden = false
  said.textContent = why
  again.hidden = !retry
}

const LOOKS = [
  ['front', 'From the front'],
  ['back', 'From the back'],
  ['angle', 'At an angle'],
  ['above', 'From above'],
] as const
/** A standing person's eyes. */
const EYES = 1.6
const metres = (m: number) => `${Math.max(1, Math.round(m))} m`

async function show() {
  let got: { screens: LaidOut[]; room: unknown; model: boolean }
  let building: ArrayBuffer | undefined
  try {
    const res = await fetch(`${room.dataset.from}/drawing`, { cache: 'no-store' })
    if (!(res.headers.get('content-type') ?? '').includes('json')) return fail("It can't be opened in 3D just now.", true)
    const body = await res.json()
    if (!res.ok) return fail(body.error ?? "It can't be opened in 3D just now.", res.status >= 500)
    got = body
    if (got.room) building = new TextEncoder().encode(JSON.stringify(got.room)).buffer as ArrayBuffer
    else if (got.model) {
      const model = await fetch(`${room.dataset.from}/model`, { cache: 'no-store' })
      if (model.ok && (model.headers.get('content-type') ?? '').includes('gltf')) building = await model.arrayBuffer()
    }
  } catch {
    return fail("It didn't come in 3D. It needs signal: try again when you have some.", true)
  }

  const kit = new THREE.Group()
  const drawn = got.screens.map((s) => drawLaidOut(s))
  kit.add(...drawn)
  let walls: THREE.Group | undefined
  try {
    walls = building && (await drawVenue(building)).drawn
  } catch {
    // The screens are still worth seeing without the room.
  }
  const panels = new THREE.Box3()
  for (const s of got.screens) for (const [x, y] of [[-s.w / 2, 0], [s.w / 2, s.h]] as const) panels.expandByPoint(new THREE.Vector3(x, y, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), (s.turn * Math.PI) / 180).add(new THREE.Vector3(s.x, s.up, s.z)))
  const middle = panels.getCenter(new THREE.Vector3())
  const wide = panels.getSize(new THREE.Vector3())
  const turn = (got.screens[0]!.turn * Math.PI) / 180
  /** Straight out from the first screen's face. */
  const out = new THREE.Vector3(Math.sin(turn), 0, Math.cos(turn))

  const ray = new THREE.Raycaster()
  const floorAt = (p: THREE.Vector3) => {
    if (!walls) return 0
    walls.updateMatrixWorld(true)
    ray.set(new THREE.Vector3(p.x, 2.5, p.z), new THREE.Vector3(0, -1, 0))
    return Math.max(0, ray.intersectObject(walls, true)[0]?.point.y ?? 0)
  }
  // Near enough to fill the view, and as far as the room goes.
  const front = Math.max(3, wide.y * 1.6, Math.max(wide.x, wide.z) * 1.25 + 0.5)
  let back = Math.max(front * 2, 15)
  if (walls) {
    walls.updateMatrixWorld(true)
    ray.set(middle.clone().setY(EYES + 0.9).addScaledVector(out, front), out)
    const wall = ray.intersectObject(walls, true)[0]
    if (wall) back = Math.max(front + 1, front + wall.distance - 1)
  }
  const stand = (away: number) => {
    const p = middle.clone().addScaledVector(out, away)
    return p.setY(floorAt(p) + EYES)
  }

  // Someone 1.8 m tall beside it, for its size.
  const who = person()
  const side = new THREE.Vector3(Math.cos(turn), 0, -Math.sin(turn))
  who.position.copy(middle).addScaledVector(side, wide.length() / 2 + 0.7).addScaledVector(out, 0.7)
  who.position.y = floorAt(who.position)
  who.userData.venueKit = 'People'
  castShadows(who, 'plan')
  kit.add(who)

  picture.hidden = true
  scene.hidden = looks.hidden = false
  let stage
  try {
    stage = stageIn(scene, walls ?? kit, room.dataset.name!, (look) => from(look), undefined, {
      looks: LOOKS,
      plain: true,
      eye: (look) => (look === 'front' || look === 'back' ? { from: stand(look === 'front' ? front : back), at: middle } : undefined),
    })
  } catch {
    return fail("This browser can't draw in 3D. This is the picture on your quote.", false)
  }
  const buttons = LOOKS.map(([look, words]) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = words
    b.addEventListener('click', () => from(look))
    looks.append(b)
    return [look, b] as const
  })
  const move = stage.whole.live() ? 'Drag to turn it, scroll to zoom.' : 'Tap it to turn it and zoom in, full screen.'
  const from = (look: string | undefined) => {
    for (const [l, b] of buttons) b.setAttribute('aria-pressed', String(l === look))
    // Turned by hand: none of them is it any more.
    if (!look) return
    stage.look(look)
    const away = look === 'front' ? front : look === 'back' ? back : 0
    said.textContent = `${away ? `As you'd see it standing about ${metres(away)} away. ` : ''}The person is 1.8 m tall. ${move}`
  }
  if (walls) stage.stand(kit)
  stage.whole.set({ label: `${room.dataset.name}, in 3D.` })
  from('front')
  await offerYours(got.screens)
}

/** Standing in their own room at its real size: the iPhone's own viewer, or the browser's on Android. Not offered where neither is. */
async function offerYours(screens: LaidOut[]) {
  const by = await standsInRooms()
  if (!by) return
  const [yours, how, go, told] = [at('yours'), at('yours-how'), at('yours-go'), at('yours-said')]
  // Turned to face them and brought to the middle, whichever way they faced in the venue.
  const kit = () => {
    const group = new THREE.Group()
    const facing = new THREE.Group()
    facing.add(...screens.map((s) => drawLaidOut(s)))
    facing.rotation.y = (-screens[0]!.turn * Math.PI) / 180
    group.add(facing)
    group.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(group)
    const mid = box.getCenter(new THREE.Vector3())
    facing.position.set(-mid.x, 0, -mid.z)
    group.updateMatrixWorld(true)
    return group
  }
  how.textContent = 'Your camera shows the floor in front of you and stands it there at its real size, so you need the space: a car park or an empty hall is ideal.'
  if (by === 'iphone') {
    const made = kit()
    const file = await usdzOf(made).catch(() => undefined)
    letGo(made)
    if (!file) return
    const a = document.createElement('a')
    a.className = 'button ar-link'
    a.rel = 'ar'
    a.download = 'led-screen.usdz'
    a.href = URL.createObjectURL(file)
    // The iPhone opens its viewer only from a link round one picture.
    const img = document.createElement('img')
    img.src = picture.getAttribute('src')!
    img.alt = ''
    a.append(img, 'Point your camera at the floor')
    go.replaceChildren(a)
    told.textContent = 'Pinch to make it small enough for a table.'
  } else {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = 'Point your camera at the floor'
    b.addEventListener('click', () => {
      told.textContent = ''
      const made = kit()
      standInRoom(made, { over: at('room-ar'), said: at('room-ar-said'), size: at('room-ar-size'), close: at('room-ar-close') })
        .catch(() => (told.textContent = "The camera view couldn't start. Allow the camera for this page, then try again."))
        .finally(() => letGo(made))
    })
    go.replaceChildren(b)
  }
  yours.hidden = false
}

void show()
