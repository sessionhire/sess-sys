import {
  drawingChanged,
  drawingOf,
  newId,
  nextSightName,
  onFloor,
  onPlan,
  SIGHT_IS_TO_LOOK_AT,
  VENUE_SIGHT_KINDS,
  VENUE_SIGHT_WORDS,
  venueSightDetails,
  type OnFloor,
  type PlanSettings,
  type VenueSightKind,
  type VenueSightView,
  numberTyped,
} from '@sh/shared'
import { useCallback, useEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { Icon } from '../Icon.tsx'
import { More } from '../MoreMenu.tsx'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { UnitBox } from '../UnitBox.tsx'
import { useLate } from '../useLate.ts'
import { readyPhoto, sendSight, sightBytes } from './sights.ts'
import type { readSplat, Up } from './splatFile.ts'

/**
 * What a venue looks like, on its 3D plan (ADR 0337): 360 photos to look round in, and scans of how it looks, seen in the
 * building's place. Added by whoever marks the plan. Each is put where it was taken, so a photo is found by its place and a
 * scan lies over the walls it was made of.
 */

/** A scan as the drawing shows it: its file, and where it goes, in metres from the middle. */
export interface SeenScan {
  file: ArrayBuffer
  x: number
  z: number
  up: number
  turn: number
  size: number
  /** Over the building, to be lined up with it, rather than in its place. */
  both: boolean
}
export interface SightPin {
  id?: string | undefined
  name: string
  x: number
  z: number
  up: number
}

const typedNumber = (s: string) => (s.trim() ? numberTyped(s) : NaN)
const shownNumber = (n: number) => String(Math.round(n * 1000) / 1000 || 0)

export function VenueSights({
  planId,
  settings,
  sights,
  mayAdd,
  tapped,
  onScan,
  onPin,
  within,
  hidden = false,
}: {
  planId: string
  settings: PlanSettings
  sights: readonly VenueSightView[]
  mayAdd: boolean
  /** Set to what a tap on the plan does, while one is being placed. */
  tapped: RefObject<((at: OnFloor) => void) | undefined>
  onScan: (scan: SeenScan | undefined) => void
  onPin: (pin: SightPin | undefined) => void
  /** Where a photo's own screen goes. */
  within: RefObject<HTMLElement | null>
  /** Out of sight while something else is being placed on the plan. */
  hidden?: boolean
}) {
  const [form, setForm] = useState<{ n: number; kind: VenueSightKind; sight?: VenueSightView }>()
  const [on, setOn] = useState<string>()
  const [getting, setGetting] = useState<string>()
  const late = useLate(!!getting)
  const [said, setSaid] = useState('')
  const [removing, setRemoving] = useState<string>()
  const { run, error } = useAct()
  const list = useRef<HTMLDivElement>(null)
  const now = drawingOf(settings)
  const moved = sights.filter((s) => s.drawing !== now)
  const placed = (s: VenueSightView): Omit<SeenScan, 'file' | 'both'> => {
    const { right, toward } = onFloor(settings, s.at)
    return { x: right, z: toward, up: s.up, turn: s.turn, size: s.size }
  }
  const show = async (s: VenueSightView) => {
    if (on === s.id) {
      setOn(undefined)
      return onScan(undefined)
    }
    setGetting(s.id)
    await run(async () => {
      const file = await sightBytes(s)
      onScan({ file, ...placed(s), both: false })
      setOn(s.id)
    })
    setGetting(undefined)
  }
  const look = (first: VenueSightView) =>
    run(async () => {
      const { lookRound } = await import('./lookRound.ts').catch(() => {
        throw new Error("The part that opens 360 photos hasn't come down yet. It needs signal the first time.")
      })
      const photos = sights.filter((s) => s.kind === 'photo')
      lookRound({
        spots: photos,
        first: first.id,
        into: within.current ?? document.body,
        load: async (id) => new Blob([await sightBytes(photos.find((s) => s.id === id)!)], { type: 'image/jpeg' }),
        ...(mayAdd
          ? {
              onFacing: async (id: string, turn: number) => {
                const { pending: _p, kind: _k, bytes: _b, fileAt: _f, ...s } = client.view().venueSights.of(planId).find((x) => x.id === id) ?? photos.find((x) => x.id === id)!
                return client.mutate('venueSight.save', { ...s, turn }).then(
                  () => true,
                  () => false
                )
              },
            }
          : {}),
      })
    })
  const open = (kind: VenueSightKind, sight?: VenueSightView) => {
    setSaid('')
    setOn(undefined)
    onScan(undefined)
    setForm((was) => ({ n: (was?.n ?? 0) + 1, kind, ...(sight ? { sight } : {}) }))
  }
  const close = (saved?: string) => {
    setForm(undefined)
    onScan(undefined)
    onPin(undefined)
    if (saved) setSaid(`${saved} is on the plan.`)
    list.current?.focus({ preventScroll: true })
  }
  const editing = form?.sight && sights.find((s) => s.id === form.sight!.id)
  if (!sights.length && !mayAdd) return null
  return (
    <section className="card venue-marks venue-sights" aria-label="What it looks like" hidden={hidden}>
      <h2>What it looks like</h2>
      {form && (
        <SightForm key={form.n} planId={planId} settings={settings} kind={form.kind} sight={editing ?? form.sight} name={nextSightName(form.kind, sights)} tapped={tapped} onScan={onScan} onPin={onPin} onDone={close} />
      )}
      <div ref={list} tabIndex={-1} role="group" aria-label="Photos and scans on it" className="venue-marks-list">
        <p aria-live="polite" className={said ? 'added' : undefined}>
          {said}
        </p>
        {!form && moved.length > 0 && <p className="warn-line">{drawingChanged(moved, sights)} Check each is still where it should be, with Change.</p>}
        {sights.length > 0 ? <p className="hint">{SIGHT_IS_TO_LOOK_AT}</p> : <p className="hint">Nothing yet. A 360 photo from each corner, or a scan, shows everyone the place before they go.</p>}
        <Refusal error={error} />
        {!form && mayAdd && (
          <div className="filters" role="group" aria-label="Add what it looks like">
            <button type="button" onClick={() => open('photo')}>
              Add a 360 photo
            </button>
            <button type="button" onClick={() => open('scan')}>
              Add a scan of how it looks
            </button>
          </div>
        )}
        {VENUE_SIGHT_KINDS.map((kind) => {
          const these = sights.filter((s) => s.kind === kind)
          if (!these.length) return null
          return (
            <div key={kind} className="venue-marks-kind">
              <h3 className="group">{VENUE_SIGHT_WORDS[kind].heading}</h3>
              {/* A card each, as a venue's documents are (Colly, 27 December 2026); on the inset tone, as they stand inside the plan's panel. */}
              <ul className="documents">
                {these.map((s) => (
                  <li key={s.id} className="row doc doc-card">
                    <span className="doc-mark" aria-hidden="true">
                      <Icon name={kind === 'photo' ? 'image' : 'venue'} />
                    </span>
                    <div className="doc-what">
                      <b>{s.name}</b>
                      {s.note && <p className="lines">{s.note}</p>}
                      {s.pending && (
                        <span className="doc-tags">
                          <Pending pending={s.pending} />
                        </span>
                      )}
                    </div>
                    {mayAdd && !form && removing !== s.id && (
                      <More
                        iconOnly
                        label={`More for ${s.name}`}
                        items={[
                          { key: 'change', label: 'Change', onChoose: () => open(kind, s) },
                          { key: 'remove', label: 'Remove', loss: true, onChoose: () => setRemoving(s.id) },
                        ]}
                      />
                    )}
                    <div className="actions">
                      {kind === 'photo' ? (
                        <button type="button" onClick={() => void look(s)} aria-label={`Look round from ${s.name}`}>
                          Look round
                        </button>
                      ) : (
                        !form && (
                          <button type="button" onClick={() => void show(s)} aria-pressed={on === s.id} disabled={getting === s.id} aria-busy={getting === s.id} aria-label={`Show ${s.name} in 3D`}>
                            {late && getting === s.id ? 'Getting it…' : on === s.id ? 'Showing it' : 'Show it'}
                          </button>
                        )
                      )}
                    </div>
                    {removing === s.id && (
                      <Confirm
                        question={`Remove ${s.name}? Its file is deleted too.`}
                        yes="Remove it"
                        loss
                        onYes={() => {
                          setRemoving(undefined)
                          if (on === s.id) {
                            setOn(undefined)
                            onScan(undefined)
                          }
                          void run(() => client.mutate('venueSight.remove', { id: s.id, planId }))
                        }}
                        onNo={() => setRemoving(undefined)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}

interface Boxes {
  name: string
  right: string
  toward: string
  up: string
  turn: string
  size: string
  note: string
}
const UP_WORDS: Record<Up, string> = { y: 'As it came', '-y': 'Turned over', z: 'Stood up' }

function SightForm({
  planId,
  settings,
  kind,
  sight,
  name,
  tapped,
  onScan,
  onPin,
  onDone,
}: {
  planId: string
  settings: PlanSettings
  kind: VenueSightKind
  sight: VenueSightView | undefined
  name: string
  tapped: RefObject<((at: OnFloor) => void) | undefined>
  onScan: (scan: SeenScan | undefined) => void
  onPin: (pin: SightPin | undefined) => void
  onDone: (saved?: string) => void
}) {
  const scan = kind === 'scan'
  const [start] = useState<Boxes>(() => ({ name, right: scan ? '0' : '', toward: scan ? '0' : '', up: scan ? '0' : '1.6', turn: '0', size: '1', note: '' }))
  const at = sight && onFloor(settings, sight.at)
  const { f, set, overtaken, seen } = useBoxes<Boxes>(
    'venueSight.save',
    sight && at ? { name: sight.name, right: shownNumber(at.right), toward: shownNumber(at.toward), up: shownNumber(sight.up), turn: shownNumber(sight.turn), size: shownNumber(sight.size), note: sight.note } : start
  )
  const [busy, setBusy] = useState(false)
  const late = useLate(busy)
  const { run, error, refuse } = useAct()
  const [file, setFile] = useState<Blob>()
  // A scan as it was read, for turning it the other way up, and as it'll be kept.
  const read = useRef<Awaited<ReturnType<typeof readSplat>>>(undefined)
  const [up, setUp] = useState<Up>()
  const [bytes, setBytes] = useState<ArrayBuffer>()
  const [told, setTold] = useState('')
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => void (live.current = false)
  }, [])

  const pack = useCallback(async (way: Up) => {
    const { packSplat } = await import('./splatFile.ts')
    if (!read.current || !live.current) return
    const made = packSplat(read.current.splats, way)
    setUp(way)
    setBytes(made.file)
    setFile(new Blob([made.file]))
    const [w, d] = [made.box.high[0] - made.box.low[0], made.box.high[2] - made.box.low[2]].map((n) => n.toLocaleString('en-IE', { maximumFractionDigits: 1 }))
    setTold(`About ${w} m by ${d} m as it came.${made.from > made.count ? ` Made lighter for phones: the ${(made.from - made.count).toLocaleString('en-IE')} faintest pieces of ${made.from.toLocaleString('en-IE')} are left out.` : ''}`)
  }, [])
  const pick = async (picked: File | undefined) => {
    setFile(undefined)
    setBytes(undefined)
    setTold('')
    read.current = undefined
    refuse('')
    if (!picked) return
    setBusy(true)
    await run(async () => {
      if (!scan) return setFile(await readyPhoto(picked))
      const { readSplat } = await import('./splatFile.ts')
      const got = await readSplat(picked)
      if (!live.current) return
      read.current = got
      await pack(got.up)
    })
    if (live.current) setBusy(false)
  }
  // One that's there already is shown as it's moved.
  useEffect(() => {
    if (!sight || !scan) return
    void sightBytes(sight).then(
      (b) => live.current && setBytes(b),
      () => undefined
    )
    // Its file never changes.
  }, [sight?.id, scan])

  const [x, z, high, turn, size] = [typedNumber(f.right), typedNumber(f.toward), typedNumber(f.up), typedNumber(f.turn), scan ? typedNumber(f.size) : 1]
  useEffect(() => {
    onPin({ id: sight?.id, name: f.name.trim(), x, z, up: high })
  }, [onPin, sight?.id, f.name, x, z, high])
  useEffect(() => {
    if (scan && bytes && [x, z, high, turn].every(Number.isFinite) && size > 0) onScan({ file: bytes, x, z, up: high, turn, size, both: true })
  }, [onScan, scan, bytes, x, z, high, turn, size])
  useEffect(() => {
    tapped.current = (to) => {
      refuse('')
      set({ right: shownNumber(Math.round(to.right * 100) / 100), toward: shownNumber(Math.round(to.toward * 100) / 100) })
    }
    return () => {
      tapped.current = undefined
    }
  })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!sight && !file) return refuse(scan ? 'Choose the scan first.' : 'Choose the photo first.')
    if (![x, z].every(Number.isFinite)) return refuse(scan ? 'Say where its middle goes, in metres, or tap the plan.' : 'Tap the plan where the camera stood.')
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    const still = sight && at && shownNumber(at.right) === f.right && shownNumber(at.toward) === f.toward
    const details = {
      id: sight?.id ?? newId(),
      planId,
      kind,
      name: f.name.trim(),
      at: still ? sight.at : onPlan(settings, { right: x, toward: z }),
      up: high,
      turn: Number.isFinite(turn) ? ((turn % 360) + 360) % 360 : turn,
      size,
      note: f.note,
      drawing: drawingOf(settings),
    }
    const parsed = venueSightDetails.safeParse(details)
    if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'Check the numbers and try again.')
    setBusy(true)
    const taken = await run(async () => {
      if (!sight) return sendSight(parsed.data, file!)
      const { kind: _, ...rest } = parsed.data
      await client.mutate('venueSight.save', rest, seen)
    })
    if (!live.current) return
    setBusy(false)
    if (taken) onDone(parsed.data.name)
  }
  const box = (key: 'right' | 'toward' | 'up' | 'turn' | 'size', words: string, unit: string, spoken: string) => (
    <label>
      {words}
      <UnitBox unit={unit}>
        <input inputMode="text" value={f[key]} onChange={(e) => set({ [key]: e.target.value })} aria-label={spoken} autoComplete="off" />
      </UnitBox>
    </label>
  )
  return (
    <form className="grid-form venue-mark-form" aria-label={sight ? `Change ${sight.name}` : scan ? 'Add a scan of how it looks' : 'Add a 360 photo'} onSubmit={submit}>
      <p className="wide venue-mark-ask">
        <b>{sight ? `Change ${sight.name}` : scan ? 'Add a scan of how it looks' : 'Add a 360 photo'}.</b>{' '}
        {scan ? "It's shown over the plan as you line it up: tap where its middle goes, then turn it until the walls meet." : 'Tap the plan where the camera stood.'}
      </p>
      {!sight && (
        <label className="wide">
          {scan ? 'The scan' : 'The photo'}
          <input type="file" accept={scan ? (matchMedia('(pointer: coarse)').matches ? undefined : '.ply,.spz,.splat') : 'image/*'} onChange={(e) => void pick(e.target.files?.[0])} />
          <small>
            {scan
              ? 'A Gaussian splat as PLY, SPZ or SPLAT. Scaniverse makes one on an iPhone and exports the first two. It needs signal to send.'
              : 'A whole 360 photo, as the camera’s own app exports it: a JPEG twice as wide as it is high. It needs signal to send.'}
          </small>
        </label>
      )}
      <p className="wide hint" role="status">
        {late && !error ? 'Making it ready…' : told}
      </p>
      {up && (
        <div className="wide filters" role="group" aria-label="Which way up">
          {(Object.keys(UP_WORDS) as Up[]).map((k) => (
            <button key={k} type="button" aria-pressed={up === k} disabled={busy} onClick={() => void run(() => pack(k))}>
              {UP_WORDS[k]}
            </button>
          ))}
        </div>
      )}
      <label className="wide">
        Name <input value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={60} autoComplete="off" placeholder={scan ? undefined : 'e.g. Mix position'} />
      </label>
      <fieldset className="wide venue-mark-place">
        <legend>{scan ? 'Where its middle goes, from the middle of the plan' : 'Where the camera stood, from the middle of the plan'}</legend>
        {box('right', 'To the right, facing the stage', 'm', 'Metres to the right, facing the stage')}
        {box('toward', 'Away from the stage', 'm', 'Metres away from the stage')}
        <small>A minus is to the left, or toward the stage. A tap on the plan fills these in.</small>
      </fieldset>
      {box('up', scan ? 'Its floor over the plan’s' : 'Camera off the floor', 'm', scan ? 'Its floor over the plan’s, in metres' : 'Camera off the floor, in metres')}
      {scan && box('turn', 'Turned to the left', '°', 'Turned to the left, in degrees')}
      {scan && box('size', 'Times bigger', '×', 'Times bigger than it came')}
      {!scan && <p className="wide hint">Once it's on, open it, face the stage and press The stage is straight ahead, so it always opens that way.</p>}
      <label className="wide">
        Note <textarea rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} maxLength={500} placeholder={scan ? 'e.g. scanned with the seating in' : 'e.g. socket panel behind the curtain, left'} />
      </label>
      <Refusal error={error} className="wide" />
      <div className="wide actions">
        <button type="submit" className="primary" disabled={busy} aria-busy={busy}>
          {sight ? 'Save changes' : scan ? 'Save scan' : 'Save 360 photo'}
        </button>
        <button type="button" className="link quiet" onClick={() => onDone()}>
          Cancel
        </button>
      </div>
    </form>
  )
}
