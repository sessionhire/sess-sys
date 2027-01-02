import { HEARD_OURS, HEARD_STEPS, laidOut, onFloor, type LayerOffer, type OnFloor, type VenueMarkView, type VenueSightView } from '@sh/shared'
import { STEP_UP, underneath } from '@sh/shared/screen-room'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { Refusal, useAct } from '../act.tsx'
import { glideTo } from '../glide.ts'
import { useTheme } from '../theme.ts'
import { keepThumb } from '../thumbs.ts'
import { sizeOf } from '../venue/draw'
import { drawLaidOut } from '../venue/layout'
import { mvrOf, objectsIn } from '../venue/mvr'
import type { VenueDef } from '../venue/types'
import { measureRoom } from './measureRoom.ts'
import { LayoutChecks } from './LayoutChecks.tsx'
import { PlanCard } from './PlanCard.tsx'
import { PlanSize } from './PlanSize.tsx'
import { HEARING, type Hearing } from './SeatsHear.tsx'
import { VenueLayout, type JobLayout, type LayoutDraft } from './VenueLayout.tsx'
import { VenueMarks, type MarkDraft } from './VenueMarks.tsx'
import { VenueSights, type SeenScan, type SightPin } from './VenueSights.tsx'
import { drawMarks, floorAt } from './venueMarks3d.ts'
import { drawHeard, type HeardMap, type SeatAt } from './venueSound3d.ts'
import type { DrawnSplat } from './splat.ts'
import { FINGERS } from './wholeScreen.ts'
import { drawVenue, letGo, LOOKS, reach, sizeInWords, stageIn, type Look, type Stage } from './venueStage.ts'

/**
 * A venue's building in 3D (ADR 0311), loaded only when someone asks to see
 * it: a floor plan with its walls and platforms stood up, or a model, at
 * its real size. Turned by dragging, zoomed by scrolling or pinching (on a
 * phone, on the whole screen: ADR 0331), or
 * set to one of three looks, which work from a keyboard. It's drawn by the
 * code Pixel Map Maker and Throw Calc draw it with (web/src/venue), so it's
 * the same building in each. It's measured, cut through and taken apart by layers with the tools all of them share (ADR 0333). What's marked on it (ADR 0325) is drawn over
 * it, and put there by a tap; the drawing itself isn't changed here. Opened from a job, that job is laid out in it (ADR 0335),
 * and what its seats hear from its line arrays can be drawn over them, with a tap on a seat for its figure (ADR 0347).
 */

/**
 * `file` is the venue file as it's kept, put there at `updated`; `name` the venue's; `planId` the document it is, whose marks these are; `lookOnly` for crew, who don't keep plans right or take them elsewhere.
 *
 * It draws the page's cards, one for each thing on it (audit of 1 January 2027): the building, then from a job that job in the
 * room and the checks on it, what the place looks like, and what's marked on the building. `foot` is the page's last card, the
 * file, given the building with this job's kit as an MVR once there's a building drawn.
 */
export default function Venue3D({ file, updated, name, planId, marks, sights, mayMark, lookOnly, layout, foot }: { file: ArrayBuffer; updated: string; name: string; planId: string; marks: readonly VenueMarkView[]; sights: readonly VenueSightView[]; mayMark: boolean; lookOnly: boolean; /** The job it's opened from, laid out in it. */ layout?: JobLayout; foot?: (mvr: (() => File) | undefined) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const outer = useRef<HTMLElement>(null)
  const stage = useRef<Stage>(undefined)
  const tapped = useRef<((at: OnFloor) => void) | undefined>(undefined)
  // What the seats hear (ADR 0347): what of it is looked at, the map while it's drawn, and where a press on it goes.
  const [hearing, setHearing] = useState<Hearing>(HEARING)
  const [heardMap, setHeardMap] = useState<HeardMap>()
  const seatTapped = useRef<((at: SeatAt) => void) | undefined>(undefined)
  const seatAt = useRef<((x: number, y: number) => void) | undefined>(undefined)
  // Light or dark as the app is shown now. The map's steps run opposite ways in the two, so it's drawn again when that changes.
  const { shown: lit } = useTheme()
  const [draft, setDraft] = useState<MarkDraft>()
  const [putting, setPutting] = useState<LayoutDraft>()
  const [scan, setScan] = useState<SeenScan>()
  const [pin, setPin] = useState<SightPin>()
  const [def, setDef] = useState<VenueDef>()
  const [offered, setOffered] = useState<LayerOffer[]>([])
  const [look, setLook] = useState<Look | 'seat' | undefined>('angle')
  const [drawn, setDrawn] = useState<THREE.Group>()
  const [wrong, setWrong] = useState<string>()
  const [length, setLength] = useState<number | null>(null)
  const { run, error } = useAct()
  const size = useMemo(() => drawn && sizeOf(drawn), [drawn])
  // The building's own shapes, for what's under something put down: only once there's a job to lay out in it.
  const laying = !!layout?.mayLay
  const room = useMemo(() => (drawn && laying ? measureRoom(drawn).room : undefined), [drawn, laying])
  const items = layout?.items

  // Read and drawn, once for each file.
  useEffect(() => {
    let live = true
    let mine: THREE.Group | undefined
    void (async () => {
      try {
        const read = await drawVenue(file)
        mine = read.drawn
        if (live) {
          setDef(read.def)
          // Only whoever marks the plan is offered its layers as marks.
          setOffered(mayMark ? read.offered() : [])
          setDrawn(mine)
        } else letGo(mine)
      } catch (err) {
        if (live) setWrong(err instanceof Error ? err.message : "That file can't be read. Put a new one in its place.")
      }
    })()
    return () => {
      live = false
      if (mine) letGo(mine)
    }
  }, [file, mayMark])

  // The scene, the camera and the controls, once there's something to show.
  useEffect(() => {
    const el = box.current
    if (!el || !drawn) return
    let t: Stage
    try {
      t = stageIn(el, drawn, name, setLook, setLength)
      t.whole.set({ label: `${name} in 3D: ${sizeInWords(sizeOf(drawn))}.` })
    } catch {
      setWrong(`This browser can't draw in 3D. ${lookOnly ? 'Try on another phone or computer.' : 'Download the file and open it in Pixel Map Maker or Throw Calc on another machine.'}`)
      return
    }
    const { camera, canvas } = t
    // A tap or a click where it began, not the end of a turn, is a place on the floor for whatever is being marked.
    let from: [number, number] | undefined
    const radius = reach(drawn)
    const down = (e: PointerEvent) => {
      from = e.isPrimary ? [e.clientX, e.clientY] : undefined
    }
    const click = (e: MouseEvent) => {
      if (t.tools.measuring() || !from || Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 6) return
      // With nothing being placed, a press on a seat whose sound is drawn says that seat. Not a finger's on the page, which
      // opens it on the whole screen (ADR 0331): there it's zoomed until a seat is big enough to press.
      if (!tapped.current) return t.whole.live() ? seatAt.current?.(e.clientX, e.clientY) : undefined
      const at = floorAt(camera, canvas, e.clientX, e.clientY, radius)
      if (at) tapped.current({ right: at[0], toward: at[1] })
    }
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('click', click)
    stage.current = t
    // A small picture of it for its line in Documents, once it has been drawn and looked at for a moment.
    const pictured = setTimeout(() => {
      t.render()
      keepThumb(planId, updated, canvas, canvas.width, canvas.height)
    }, 1200)
    return () => {
      clearTimeout(pictured)
      t.close()
      stage.current = undefined
    }
  }, [drawn, lookOnly, name, planId, updated])

  // One of the looks.
  useEffect(() => (look === 'seat' || !look ? undefined : stage.current?.look(look)), [look, drawn, lookOnly, name])
  const sit = (from: [number, number, number], at: [number, number, number]) => {
    setLook('seat')
    stage.current?.standAt(from, at)
    if (box.current) glideTo(box.current, { block: 'nearest' })
  }

  // What the job has in it, with the one being put in as it stands now.
  const standing = useMemo(() => {
    if (!def) return []
    const others = (items ?? []).filter((i) => i.id !== putting?.id).map((i) => ({ ...laidOut(def, i), current: false }))
    return putting && Number.isFinite(putting.item.x) ? [...others, { ...putting.item, current: true }] : others
  }, [items, putting, def])
  useEffect(() => {
    const [t, el] = [stage.current, box.current]
    if (!t || !el || !drawn) return
    const ring = getComputedStyle(el).outlineColor
    t.stand(standing.length ? new THREE.Group().add(...standing.map((i) => drawLaidOut(i, i.current ? ring : undefined))) : undefined)
  }, [standing, drawn, lookOnly, name])

  // What's marked on it, with the one being put on as it stands now.
  useEffect(() => {
    const t = stage.current
    if (!t || !drawn || !def) return
    const at = (points: VenueMarkView['points']) =>
      points.map((p): [number, number] => {
        const { right, toward } = onFloor(def, p)
        return [right, toward]
      })
    const all = [
      ...marks.filter((m) => m.id !== draft?.id).map((m) => ({ kind: m.kind, name: m.name, at: at(m.points), height: m.height ?? 0, current: false })),
      ...(draft ? [{ kind: draft.kind, name: draft.name, at: at(draft.points), height: draft.height, current: true }] : []),
    ]
    const { place, clear } = drawMarks(t.scene, t.camera, t.over, all, reach(drawn), [
      ...standing.map((i) => ({ name: i.name, at: [i.x, i.up + i.h, i.z] as [number, number, number], current: i.current })),
      ...sights.filter((s) => s.kind === 'photo' && s.id !== pin?.id).map((s) => {
        const { right, toward } = onFloor(def, s.at)
        return { name: s.name, at: [right, s.up, toward] as [number, number, number], current: false }
      }),
      ...(pin && [pin.x, pin.z, pin.up].every(Number.isFinite) ? [{ name: pin.name, at: [pin.x, pin.up, pin.z] as [number, number, number], current: true }] : []),
      // The seat whose sound is said: first, so there's always room for it.
      ...(heardMap?.pin ? [{ name: heardMap.pin.label, at: heardMap.pin.at, current: true, kind: 'seat' }] : []),
    ])
    t.after = place
    t.render()
    return () => {
      t.after = undefined
      clear()
    }
  }, [marks, draft, standing, sights, pin, heardMap?.pin, drawn, def, lookOnly, name])

  // What the seats hear, over them, in the key's own colours as the page has them now.
  useEffect(() => {
    const [t, el] = [stage.current, box.current]
    if (!t || !el || !drawn || !heardMap) return
    const style = getComputedStyle(el)
    const map = drawHeard(
      heardMap,
      HEARD_STEPS.map((_, i) => style.getPropertyValue(`--ds-chart-seq-${HEARD_STEPS.length - i}`).trim()),
      style.color,
    )
    t.scene.add(map.mesh)
    seatAt.current = (x, y) => {
      const at = map.at(t.camera, t.canvas, x, y)
      if (at) seatTapped.current?.(at)
    }
    t.render()
    return () => {
      seatAt.current = undefined
      t.scene.remove(map.mesh)
      map.dispose()
      // Not once the plan itself has gone.
      if (stage.current === t) t.render()
    }
  }, [heardMap?.heard, heardMap?.band, heardMap?.picked, heardMap?.seats, lit, drawn, lookOnly, name])

  // How it looks, in the building's place or over it while it's lined up. Its file is read once, however often it's moved.
  const [seen, setSeen] = useState<{ file: ArrayBuffer; splat: DrawnSplat }>()
  useEffect(() => {
    const t = stage.current
    if (!t || !scan) {
      t?.asItLooks(undefined)
      return setSeen(undefined)
    }
    let live = true
    void import('./splat.ts').then(
      ({ drawSplat }) => {
        if (!live || stage.current !== t) return
        try {
          setSeen({ file: scan.file, splat: drawSplat(scan.file) })
        } catch (err) {
          void run(() => Promise.reject(err))
        }
      },
      () => live && void run(() => Promise.reject(new Error("The part that draws scans hasn't come down yet. It needs signal the first time.")))
    )
    return () => void (live = false)
  }, [scan?.file, drawn, lookOnly, name])
  useEffect(() => {
    const t = stage.current
    if (!t || !scan || seen?.file !== scan.file) return
    const { mesh } = seen.splat
    mesh.position.set(scan.x, scan.up, scan.z)
    mesh.rotation.y = THREE.MathUtils.degToRad(scan.turn)
    mesh.scale.setScalar(scan.size)
    mesh.updateMatrixWorld()
    t.asItLooks(seen.splat, scan.both)
  }, [scan, seen])

  // Marking begins from above, where a tap lands on what it looks to, with the plan on the screen.
  const marking = !!draft || !!putting || !!pin
  useEffect(() => {
    // A tap is then its place, on the page as on the whole screen.
    stage.current?.whole.set({ tapIsTaken: marking })
    if (!marking) return
    stage.current?.tools.stopMeasuring()
    setLook('above')
    if (box.current) glideTo(box.current, { block: 'nearest' })
  }, [marking, drawn])
  // What's said under it on a phone's whole screen, where the page's own words are out of sight.
  const heardSaid = heardMap
    ? `${heardMap.say}${heardMap.pressed ? '' : ' Tap a seat for its figure.'} ${heardMap.title}: each step fainter is 3 dB under the loudest seat. ${HEARD_OURS}`
    : ''
  useEffect(() => {
    stage.current?.whole.set({ say: marking ? `Tap where it goes, then Close. ${FINGERS}` : heardSaid ? `${heardSaid} ${FINGERS}` : FINGERS })
  }, [marking, heardSaid, drawn, lookOnly, name])

  if (wrong || !drawn || !size || !def)
    return (
      <>
        <PlanCard>{wrong ? <Refusal error={wrong} /> : <p className="hint">Drawing it in 3D…</p>}</PlanCard>
        {foot?.(undefined)}
      </>
    )
  const measured = sizeInWords(size)
  // The floor, a stage in the plan, or one of this job's own decks.
  const under = (at: OnFloor, foot: { w: number; h: number }, turn: number, but: string | undefined) => {
    const decks = (items ?? []).filter((i) => i.kind === 'deck' && i.id !== but).flatMap((i) => {
      const d = laidOut(def, i)
      const a = (d.turn * Math.PI) / 180
      const [dx, dz] = [at.right - d.x, at.toward - d.z]
      return Math.abs(dx * Math.cos(a) - dz * Math.sin(a)) <= d.w / 2 && Math.abs(dx * Math.sin(a) + dz * Math.cos(a)) <= d.d / 2 ? [d.up + d.h] : []
    })
    return Math.max(room ? underneath(room, foot, { x: at.right, z: at.toward, up: 0, turn }, STEP_UP).high : 0, ...decks)
  }
  const whole = () => (standing.length ? [drawn, ...standing.map((i) => drawLaidOut(i))] : [drawn])
  const mvr = () => new File([mvrOf(name, crypto.randomUUID(), whole().flatMap(objectsIn)) as BlobPart], `${name.replace(/[\\/:*?"<>|]+/g, ' ')}.mvr`, { type: 'application/octet-stream' })
  // One thing is placed at a time, so what's being put on it has the tap to itself: its card is then the one under the building.
  return (
    <>
      <PlanCard at={outer}>
        <div className="filters" role="group" aria-label="Look at it">
          {LOOKS.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={look === k} onClick={() => setLook(k)}>
              {label}
            </button>
          ))}
        </div>
        <div ref={box} className="venue-3d-scene" data-marking={marking || undefined} />
        {heardMap && (
          <div className="heard-key">
            <p>
              <b>{`What the seats hear: ${heardMap.title}.`}</b> {HEARD_OURS}
            </p>
            <ul aria-label="What the colours over the seats mean">
              {HEARD_STEPS.map((step, i) => (
                <li key={step}>
                  <span className="heard-swatch" data-step={i} aria-hidden="true" />
                  {step}
                </li>
              ))}
            </ul>
          </div>
        )}
        {/* Here before there's anything to say in it, so that a seat pressed on the plan is read out. */}
        <p className="heard-readout" aria-live="polite">
          {heardMap ? `${heardMap.say}${heardMap.pressed ? '' : matchMedia('(pointer: coarse)').matches ? ' Open it full screen to tap a seat for its figure.' : ' Tap a seat on the plan for its figure.'}` : ''}
        </p>
        <p className="hint">{lookOnly ? `${measured}, going by the plan. It's a guide, not a survey.` : `${measured}, going by the plan.`}</p>
        {!lookOnly && mayMark && <PlanSize def={def} updated={updated} planId={planId} length={length} />}
        <Refusal error={error} />
      </PlanCard>
      {layout && <VenueLayout layout={layout} planId={planId} settings={def} marks={marks} tapped={tapped} under={under} onDraft={setPutting} hidden={!!pin || !!draft} />}
      {layout && !putting && (
        <LayoutChecks
          settings={def}
          marks={marks}
          items={layout.items}
          onSit={sit}
          hearing={hearing}
          onHearing={(next) => {
            // Asked for on the plan, it's brought into sight.
            if (next.shown && !hearing.shown && box.current) glideTo(box.current, { block: 'nearest' })
            setHearing(next)
          }}
          onHeard={setHeardMap}
          seatTapped={seatTapped}
          hidden={!!pin || !!draft}
        />
      )}
      <VenueSights planId={planId} settings={def} sights={sights} mayAdd={mayMark} tapped={tapped} onScan={setScan} onPin={setPin} within={outer} hidden={!!draft || !!putting} />
      {/* From a job with nothing marked on the building there's nothing of it to read, and marking is begun on the venue's own page. */}
      {!(layout && !marks.length) && <VenueMarks planId={planId} settings={def} marks={marks} offered={offered} mayMark={mayMark} tapped={tapped} onDraft={setDraft} hidden={!!pin} forCrew={lookOnly} keptOn={layout ? name : undefined} />}
      {foot?.(lookOnly ? undefined : mvr)}
    </>
  )
}
