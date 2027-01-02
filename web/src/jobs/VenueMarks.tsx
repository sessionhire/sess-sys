import {
  drawingChanged,
  drawingOf,
  layersToMark,
  markFacts,
  marksFromLayer,
  LOADS_AS_TYPED,
  MARK_NOT_PLACED,
  MAY_BE_MOVED,
  newId,
  nextMarkName,
  noteForCrew,
  layerOfferTaken,
  layerOfferWords,
  onFloor,
  onPlan,
  plural,
  VENUE_MARK_KINDS,
  VENUE_MARK_WORDS,
  type LayerOffer,
  type OnFloor,
  type PlanPoint,
  type PlanSettings,
  type VenueMarkKind,
  type VenueMarkView,
  numberTyped,
} from '@sh/shared'
import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { Empty } from '../Empty.tsx'
import { ShowAll } from '../Fold.tsx'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { UnitBox } from '../UnitBox.tsx'

/**
 * What's marked on a venue's 3D plan (ADR 0325): its rigging points and what each holds, its power, its doors and the way in,
 * once for every later job. The list is in words, so it says everything the drawing does, with no signal and no 3D; marks are
 * put on with the plan open, by a tap on it or by typing how far from its middle.
 */

/** The mark being put on or changed, as the drawing shows it. */
export interface MarkDraft {
  id?: string | undefined
  kind: VenueMarkKind
  name: string
  points: PlanPoint[]
  height: number
}

/** A number as someone types it: null for a box left empty, not a number for anything else, which the schema refuses in words. */
const typedNumber = (s: string) => (s.trim() ? numberTyped(s) : null)
const shownNumber = (n: number | null) => (n === null ? '' : String(n))
const twoPlaces = (n: number) => String(Math.round(n * 100) / 100 || 0)

/** The marks in words, kind by kind. `onChange` and `mayRemove` for whoever can. */
export function MarkList({ marks, onChange, mayRemove = false, forCrew = false }: { marks: readonly VenueMarkView[]; onChange?: ((m: VenueMarkView) => void) | undefined; mayRemove?: boolean; /** Read by crew, who aren't shown the office's note of which layer a mark came from. */ forCrew?: boolean }) {
  return VENUE_MARK_KINDS.map((kind) => {
    const these = marks.filter((m) => m.kind === kind)
    if (!these.length) return null
    const { heading, many } = VENUE_MARK_WORDS[kind]
    return (
      <div key={kind} className="venue-marks-kind">
        <h3 className="group">{heading}</h3>
        <ShowAll items={these} limit={6} what={many}>
          {(shown) => (
            <ul>
              {shown.map((m) => (
                <MarkRow key={m.id} mark={m} onChange={onChange} mayRemove={mayRemove} forCrew={forCrew} />
              ))}
            </ul>
          )}
        </ShowAll>
      </div>
    )
  })
}

function MarkRow({ mark: m, onChange, mayRemove, forCrew }: { mark: VenueMarkView; onChange?: ((m: VenueMarkView) => void) | undefined; mayRemove: boolean; forCrew: boolean }) {
  const [removing, setRemoving] = useState(false)
  const { run, error } = useAct()
  const facts = markFacts(m).join(' · ')
  const note = forCrew ? noteForCrew(m.note) : m.note
  return (
    <li className="row">
      <div>
        <b>{m.name}</b>
        {facts && <p>{facts.charAt(0).toUpperCase() + facts.slice(1)}</p>}
        {note && <p className="lines">{note}</p>}
      </div>
      <Pending pending={m.pending} />
      {!removing && (onChange || mayRemove) && (
        <div className="actions">
          {onChange && (
            <button type="button" className="link quiet" onClick={() => onChange(m)} aria-label={`Change ${m.name}`}>
              Change
            </button>
          )}
          {mayRemove && (
            <button type="button" className="link quiet" onClick={() => setRemoving(true)} aria-label={`Remove ${m.name}`}>
              Remove
            </button>
          )}
        </div>
      )}
      {removing && (
        <Confirm
          question={`Take the ${VENUE_MARK_WORDS[m.kind].one} ${m.name} off the plan, with what's said of it?`}
          yes="Remove it"
          loss
          onYes={() => {
            setRemoving(false)
            void run(() => client.mutate('venueMark.remove', { id: m.id, planId: m.planId }))
          }}
          onNo={() => setRemoving(false)}
        />
      )}
      <Refusal error={error} />
    </li>
  )
}

/** Under the open plan: the form while something is being marked, then what's marked, and a button for each kind. */
export function VenueMarks({
  planId,
  settings,
  marks,
  offered = [],
  mayMark,
  forCrew = false,
  tapped,
  onDraft,
  hidden = false,
  keptOn,
}: {
  planId: string
  settings: PlanSettings
  marks: readonly VenueMarkView[]
  /** What the drawing's layers offer as marks (point 9): none is added until its button is pressed. */
  offered?: readonly LayerOffer[]
  mayMark: boolean
  /** Read by crew. */
  forCrew?: boolean
  /** Set to what a tap on the plan does, while something is being marked. */
  tapped: RefObject<((at: OnFloor) => void) | undefined>
  onDraft: (draft: MarkDraft | undefined) => void
  /** Out of sight while something else is being placed on the plan. */
  hidden?: boolean
  /** Opened from a job: the venue these are kept on, said so nobody takes them for the job's own. */
  keptOn?: string | undefined
}) {
  // Each time the form opens it's a new one, so nothing typed for one mark is left in the next.
  const [form, setForm] = useState<{ n: number; kind: VenueMarkKind; mark?: VenueMarkView; like?: Boxes }>()
  const [said, setSaid] = useState('')
  // The marks a layer's button just added, for as long as they can be taken off again in one press.
  const [taken, setTaken] = useState<{ ids: string[]; gone: string }>()
  const [busy, setBusy] = useState(false)
  const { run, error } = useAct()
  const list = useRef<HTMLDivElement>(null)
  const open = (kind: VenueMarkKind, mark?: VenueMarkView, like?: Boxes) => {
    setSaid('')
    setTaken(undefined)
    setForm((was) => ({ n: (was?.n ?? 0) + 1, kind, ...(mark ? { mark } : {}), ...(like ? { like } : {}) }))
  }
  const close = () => {
    setForm(undefined)
    // The form goes with the focus in it: to the list it came from, rather than lost.
    list.current?.focus({ preventScroll: true })
  }
  const now = drawingOf(settings)
  const moved = marks.filter((m) => m.drawing !== now)
  const toMark = mayMark ? layersToMark(offered, marks, settings) : []
  const takeUp = async (o: LayerOffer) => {
    setBusy(true)
    setSaid('')
    setTaken(undefined)
    const made = marksFromLayer(o, { planId, drawing: now }, marks, o.at.map(() => newId()))
    const on: string[] = []
    const all = await run(async () => {
      for (const m of made) {
        await client.mutate('venueMark.save', m)
        on.push(m.id)
      }
    })
    setBusy(false)
    // Stopped part of the way, what did go on is there to see and to take off.
    if (on.length) setTaken({ ids: on, gone: `${on.length === 1 ? 'It is' : `All ${on.length} are`} off the plan again.` })
    if (all) setSaid(layerOfferTaken(o))
    list.current?.focus({ preventScroll: true })
  }
  const takeOff = async () => {
    if (!taken) return
    setBusy(true)
    const here = new Set(marks.map((m) => m.id))
    const off = await run(async () => {
      for (const id of taken.ids) if (here.has(id)) await client.mutate('venueMark.remove', { id, planId })
    })
    setBusy(false)
    if (off) {
      setSaid(taken.gone)
      setTaken(undefined)
    }
    list.current?.focus({ preventScroll: true })
  }
  const editing = form?.mark && marks.find((m) => m.id === form.mark!.id)
  return (
    <section className="card venue-marks" aria-label="Marked on the building" hidden={hidden}>
      <h2>Marked on the building</h2>
      {keptOn && <p className="hint">The building's own, kept on {keptOn}: every job there has them.</p>}
      {form && (
        <MarkForm
          key={form.n}
          planId={planId}
          settings={settings}
          kind={form.kind}
          mark={editing ?? form.mark}
          like={form.like}
          name={nextMarkName(form.kind, marks)}
          tapped={tapped}
          onDraft={onDraft}
          onDone={(saved, another) => {
            if (another) open(form.kind, undefined, another)
            else close()
            if (saved) setSaid(`${saved} is on the plan.`)
          }}
        />
      )}
      <div ref={list} tabIndex={-1} role="group" aria-label="Marked on it" className="venue-marks-list">
        <p aria-live="polite" className={said ? 'added' : undefined}>
          {said}
        </p>
        {taken && !form && (
          <div className="actions">
            <button type="button" disabled={busy} aria-busy={busy} onClick={() => void takeOff()}>
              {taken.ids.length === 1 ? 'Undo: take it off again' : `Undo: take all ${taken.ids.length} off again`}
            </button>
          </div>
        )}
        {!form && moved.length > 0 && !mayMark && <p className="warn-line">{`${drawingChanged(moved, marks)} ${MAY_BE_MOVED}`}</p>}
        {!form && moved.length > 0 && mayMark && (
          <div className="warn-line">
            <p>
              {drawingChanged(moved, marks)} Check each is still where it should be.
            </p>
            <button
              type="button"
              onClick={() =>
                void run(async () => {
                  for (const { pending: _, ...m } of moved) await client.mutate('venueMark.save', { ...m, drawing: now })
                })
              }
            >
              {moved.length === 1 ? "It's in the right place" : "They're all in the right place"}
            </button>
          </div>
        )}
        <Refusal error={error} />
        {marks.length === 0 && !form && (
          <Empty>{mayMark ? 'Nothing marked on it yet. Mark it once and every later job here has it.' : 'Nothing marked on it yet.'}</Empty>
        )}
        {!form && mayMark && (
          <div className="filters" role="group" aria-label="Mark on the plan">
            {VENUE_MARK_KINDS.map((k) => (
              <button key={k} type="button" onClick={() => open(k)}>
                Add a {VENUE_MARK_WORDS[k].one}
              </button>
            ))}
          </div>
        )}
        {!form && toMark.length > 0 && (
          <div className="venue-marks-offer">
            <p className="hint">
              {toMark.length === 1 ? 'A layer of the drawing is' : 'Layers of the drawing are'} named for these. Nothing is added until you press, and each one can be changed or removed after.
            </p>
            <div className="filters" role="group" aria-label="Mark from the drawing's layers">
              {toMark.map((o) => (
                <button key={`${o.kind} ${o.layer}`} type="button" disabled={busy} aria-busy={busy} onClick={() => void takeUp(o)}>
                  {layerOfferWords(o)}
                </button>
              ))}
            </div>
          </div>
        )}
        <MarkList marks={marks} onChange={mayMark && !form ? (m) => open(m.kind, m) : undefined} mayRemove={mayMark && !form} forCrew={forCrew} />
        {marks.some((m) => m.kind === 'rigging') && <p className="hint">{LOADS_AS_TYPED}</p>}
      </div>
    </section>
  )
}

/** The form's boxes, as text. */
interface Boxes {
  name: string
  points: PlanPoint[]
  height: string
  loadKg: string
  source: string
  supply: string
  width: string
  high: string
  note: string
}

const PLACED: Record<VenueMarkKind, string> = {
  rigging: 'Tap the plan under the point, then say how high it is.',
  power: 'Tap the plan where the supply is.',
  door: 'Tap the plan at the door.',
  route: 'Tap the plan where the route starts, then each turn, then where it ends.',
}

function MarkForm({
  planId,
  settings,
  kind,
  mark,
  like,
  name,
  tapped,
  onDraft,
  onDone,
}: {
  planId: string
  settings: PlanSettings
  kind: VenueMarkKind
  mark: VenueMarkView | undefined
  like: Boxes | undefined
  name: string
  tapped: RefObject<((at: OnFloor) => void) | undefined>
  onDraft: (draft: MarkDraft | undefined) => void
  onDone: (saved?: string, another?: Boxes) => void
}) {
  const [start] = useState<Boxes>(() => ({ height: '', loadKg: '', source: '', supply: '', width: '', high: '', note: '', ...like, name, points: [] }))
  const { f, set, overtaken, seen } = useBoxes<Boxes>(
    'venueMark.save',
    mark
      ? {
          name: mark.name,
          points: mark.points,
          height: shownNumber(mark.height),
          loadKg: shownNumber(mark.loadKg),
          source: mark.source,
          supply: mark.supply,
          width: shownNumber(mark.width),
          high: shownNumber(mark.high),
          note: mark.note,
        }
      : start,
    { says: { points: () => 'somewhere else on the plan' } }
  )
  // What's in the two boxes of its place while they're typed in: "3." isn't a place yet.
  const [typed, setTyped] = useState<{ right: string; toward: string }>()
  const [busy, setBusy] = useState(false)
  const { run, error, refuse } = useAct()
  const route = kind === 'route'
  const words = VENUE_MARK_WORDS[kind]
  const last = f.points.at(-1)
  const at = last && onFloor(settings, last)
  const shown = typed ?? { right: at ? twoPlaces(at.right) : '', toward: at ? twoPlaces(at.toward) : '' }

  const putLast = (to: OnFloor) => set({ points: [...f.points.slice(0, -1), onPlan(settings, to)] })
  const type = (next: { right: string; toward: string }) => {
    setTyped(next)
    refuse('') // What it was refused for may be what's being put right.
    const [right, toward] = [typedNumber(next.right), typedNumber(next.toward)]
    if (right !== null && toward !== null && Number.isFinite(right) && Number.isFinite(toward)) putLast({ right, toward })
  }
  // A tap moves the mark, or is a route's next point. The latest form each time, so it has what's been typed since.
  useEffect(() => {
    tapped.current = (to) => {
      setTyped(undefined)
      refuse('')
      if (route) set({ points: [...f.points, onPlan(settings, to)] })
      else putLast(to)
    }
    return () => {
      tapped.current = undefined
    }
  })
  const high = kind === 'rigging' ? typedNumber(f.height) : null
  const height = high !== null && high > 0 && high <= 200 ? high : 0
  useEffect(() => onDraft({ id: mark?.id, kind, name: f.name.trim(), points: f.points, height }), [onDraft, mark?.id, kind, f.name, f.points, height])
  useEffect(() => () => onDraft(undefined), [onDraft])

  const save = async (another: boolean) => {
    // Half typed over, so the place kept isn't the one in the boxes.
    if (typed) {
      const [right, toward] = [typedNumber(typed.right), typedNumber(typed.toward)]
      if (right === null || toward === null || !Number.isFinite(right) || !Number.isFinite(toward)) return refuse('Say how far it is from the middle in metres both ways, such as 4.5, or tap the plan.')
    }
    if (!f.points.length) return refuse(MARK_NOT_PLACED)
    // A point typed on from the last and left there is the same point.
    const points = f.points.filter((p, i) => i === 0 || String(p) !== String(f.points[i - 1]))
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    const rigging = kind === 'rigging'
    const door = kind === 'door'
    // Changed without being moved, it's still where it was on the drawing it was marked on.
    const placed = !mark || JSON.stringify(mark.points) !== JSON.stringify(f.points)
    setBusy(true)
    const taken = await run(() =>
      client.mutate(
        'venueMark.save',
        {
          id: mark?.id ?? newId(),
          planId,
          kind,
          name: f.name,
          points,
          height: rigging ? typedNumber(f.height) : null,
          loadKg: rigging ? typedNumber(f.loadKg) : null,
          source: rigging ? f.source : '',
          supply: kind === 'power' ? f.supply : '',
          width: door ? typedNumber(f.width) : null,
          high: door ? typedNumber(f.high) : null,
          note: f.note,
          drawing: placed ? drawingOf(settings) : mark.drawing,
        },
        mark ? seen : undefined
      )
    )
    setBusy(false)
    if (taken) onDone(f.name.trim(), another ? { ...f, note: '' } : undefined)
  }
  return (
    <form
      className="grid-form venue-mark-form"
      aria-label={mark ? `Change ${mark.name}` : `Add a ${words.one}`}
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        void save(false)
      }}
    >
      <p className="wide venue-mark-ask">
        <b>{mark ? `Change ${mark.name}` : `Add a ${words.one}`}.</b> {mark ? (route ? 'Tap the plan to carry the route on.' : 'Tap the plan to move it.') : PLACED[kind]}
      </p>
      <label className="wide">
        Name <input value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={40} autoComplete="off" />
        <small>What the venue calls it, if it has a name for it.</small>
      </label>
      {kind === 'rigging' && (
        <>
          <label>
            Most it holds
            <UnitBox unit="kg">
              <input inputMode="numeric" value={f.loadKg} onChange={(e) => set({ loadKg: e.target.value })} aria-label="Most it holds, in kg" autoComplete="off" />
            </UnitBox>
          </label>
          <label>
            Height
            <UnitBox unit="m">
              <input inputMode="decimal" value={f.height} onChange={(e) => set({ height: e.target.value })} aria-label="Height over the floor, in metres" autoComplete="off" />
            </UnitBox>
          </label>
          <label className="wide">
            Where the load limit is from <input value={f.source} onChange={(e) => set({ source: e.target.value })} maxLength={120} placeholder="e.g. the house rigging plan, March 2026" autoComplete="off" />
            <small>Leave the load empty if you don't know it: the list then says it isn't known.</small>
          </label>
        </>
      )}
      {kind === 'power' && (
        <label className="wide">
          What it gives <input value={f.supply} onChange={(e) => set({ supply: e.target.value })} maxLength={80} placeholder="e.g. 63 A three-phase" autoComplete="off" />
        </label>
      )}
      {kind === 'door' && (
        <>
          <label>
            Opening, wide
            <UnitBox unit="m">
              <input inputMode="decimal" value={f.width} onChange={(e) => set({ width: e.target.value })} aria-label="Width of the opening, in metres" autoComplete="off" />
            </UnitBox>
          </label>
          <label>
            Opening, high
            <UnitBox unit="m">
              <input inputMode="decimal" value={f.high} onChange={(e) => set({ high: e.target.value })} aria-label="Height of the opening, in metres" autoComplete="off" />
            </UnitBox>
          </label>
        </>
      )}
      <label className="wide">
        Note <textarea rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} maxLength={500} placeholder={NOTE_LIKE[kind]} />
      </label>
      <fieldset className="wide venue-mark-place">
        <legend>{route && f.points.length ? `Point ${f.points.length} of the route, from the middle of the plan` : 'Where it is, from the middle of the plan'}</legend>
        <label>
          To the right, facing the stage
          <UnitBox unit="m">
            <input inputMode="text" value={shown.right} onChange={(e) => type({ ...shown, right: e.target.value })} aria-label="Metres to the right, facing the stage" autoComplete="off" />
          </UnitBox>
        </label>
        <label>
          Away from the stage
          <UnitBox unit="m">
            <input inputMode="text" value={shown.toward} onChange={(e) => type({ ...shown, toward: e.target.value })} aria-label="Metres away from the stage" autoComplete="off" />
          </UnitBox>
        </label>
        <small>A minus is to the left, or toward the stage. A tap on the plan fills these in.</small>
        {route && f.points.length > 0 && (
          <div className="actions">
            <button
              type="button"
              onClick={() => {
                setTyped(undefined)
                set({ points: [...f.points, f.points.at(-1)!] })
              }}
            >
              Type another point
            </button>
            <button
              type="button"
              onClick={() => {
                setTyped(undefined)
                set({ points: f.points.slice(0, -1) })
              }}
            >
              Take back the last point
            </button>
            <span className="muted">{plural(f.points.length, 'point')}</span>
          </div>
        )}
      </fieldset>
      <Refusal error={error} className="wide" />
      <div className="wide actions">
        <button type="submit" className="primary" disabled={busy} aria-busy={busy}>
          {mark ? 'Save changes' : `Save ${words.one}`}
        </button>
        {!mark && !route && (
          <button type="button" disabled={busy} onClick={() => void save(true)}>
            Save and add another
          </button>
        )}
        <button type="button" className="link quiet" onClick={() => onDone()}>
          Cancel
        </button>
      </div>
    </form>
  )
}

const NOTE_LIKE: Record<VenueMarkKind, string> = {
  rigging: 'e.g. needs a beam clamp, only with the house rigger',
  power: 'e.g. locked, ask the duty manager for the key',
  door: 'e.g. ramp outside, opens onto the dock',
  route: 'e.g. goods lift 2 m by 3 m, 1,500 kg',
}
