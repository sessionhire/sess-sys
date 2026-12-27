import {
  byLayoutKind,
  drawingChanged,
  drawingOf,
  ITEM_NOT_PLACED,
  LAYOUT_KINDS,
  LAYOUT_WORDS,
  laidOut,
  layoutFacts,
  MAY_BE_MOVED,
  newId,
  nextLayoutName,
  onFloor,
  onPlan,
  plural,
  type LaidOut,
  type LayoutItem,
  type LayoutItemView,
  type LayoutKind,
  type OnFloor,
  type PlanPoint,
  type PlanSettings,
  type VenueMarkView,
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
 * A job laid out in one of its venue's rooms (ADR 0335): its screens, stage, truss, sound, projectors, control and seats, each
 * put there by a tap on the plan or by typing how far from its middle, as a mark is (VenueMarks.tsx). The list says all of it in
 * words, so it's read with no signal and no 3D. An LED screen on the job's quote is offered with its size, so it isn't typed
 * twice; the last job laid out here can be copied, as the next one is often much the same.
 */

/** A screen on the job's quote, to put in. */
export interface OfferedScreen {
  key: string
  lineId: string
  name: string
  width: number
  height: number
  cols: number
  rows: number
  hung: boolean
  weightKg: number | null
  /** Where the picture on the quote has it. */
  place?: { x: number; z: number; up: number; turn: number } | undefined
}

export interface JobLayout {
  jobId: string
  items: readonly LayoutItemView[]
  mayLay: boolean
  /** The quote's LED screens that aren't in the layout yet. */
  screens: readonly OfferedScreen[]
  /** Other jobs laid out in this room, the newest first. */
  others: readonly { id: string; name: string; items: readonly LayoutItemView[] }[]
}

/** The one being put in or changed, as the drawing shows it. */
export interface LayoutDraft {
  id: string | undefined
  item: LaidOut
}

const typedNumber = (s: string) => (s.trim() ? Number(s.trim().replace(',', '.')) : null)
const shownNumber = (n: number | null) => (n === null ? '' : String(Math.round(n * 100) / 100 || 0))
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** What's laid out, in words, kind by kind. */
export function LayoutList({
  items,
  marks,
  onChange,
}: {
  items: readonly LayoutItemView[]
  marks: readonly VenueMarkView[]
  onChange?: ((i: LayoutItemView) => void) | undefined
}) {
  return LAYOUT_KINDS.map((kind) => {
    const these = items.filter((i) => i.kind === kind)
    if (!these.length) return null
    const { heading } = LAYOUT_WORDS[kind]
    return (
      <div key={kind} className="venue-marks-kind">
        <h3 className="group">{heading}</h3>
        <ShowAll items={these} limit={8} what={heading.toLowerCase()}>
          {(shown) => (
            <ul>
              {shown.map((i) => (
                <LayoutRow key={i.id} item={i} marks={marks} onChange={onChange} />
              ))}
            </ul>
          )}
        </ShowAll>
      </div>
    )
  })
}

function LayoutRow({
  item: i,
  marks,
  onChange,
}: {
  item: LayoutItemView
  marks: readonly VenueMarkView[]
  onChange?: ((i: LayoutItemView) => void) | undefined
}) {
  const [removing, setRemoving] = useState(false)
  const { run, error } = useAct()
  const from = marks.filter((m) => i.hangsFrom.includes(m.id)).map((m) => m.name)
  return (
    <li className="row">
      <div>
        <b>{i.name}</b>
        <p>{capital([...layoutFacts(i), from.length ? `from ${from.join(', ')}` : ''].filter(Boolean).join(' · '))}</p>
        {i.note && <p className="lines">{i.note}</p>}
      </div>
      <Pending pending={i.pending} />
      {!removing && onChange && (
        <div className="actions">
          <button type="button" className="link quiet" onClick={() => onChange(i)} aria-label={`Change ${i.name}`}>
            Change
          </button>
          <button type="button" className="link quiet" onClick={() => setRemoving(true)} aria-label={`Remove ${i.name}`}>
            Remove
          </button>
        </div>
      )}
      {removing && (
        <Confirm
          question={`Take ${i.name} out of the layout?`}
          yes="Remove it"
          loss
          onYes={() => {
            setRemoving(false)
            void run(() => client.mutate('layoutItem.remove', { id: i.id, projectId: i.projectId }))
          }}
          onNo={() => setRemoving(false)}
        />
      )}
      <Refusal error={error} />
    </li>
  )
}

/** Under the open plan on a job: the form while something is being put in, then what's laid out, and a button for each kind. */
export function VenueLayout({
  layout: { jobId, items, mayLay, screens, others },
  planId,
  settings,
  marks,
  tapped,
  under,
  onDraft,
}: {
  layout: JobLayout
  planId: string
  settings: PlanSettings
  marks: readonly VenueMarkView[]
  tapped: RefObject<((at: OnFloor) => void) | undefined>
  /** The height of what's under something standing there: the floor, a stage in the plan, or a deck of this job's. */
  under: (at: OnFloor, size: { w: number; h: number }, turn: number, but: string | undefined) => number
  onDraft: (draft: LayoutDraft | undefined) => void
}) {
  // Each time the form opens it's a new one, so nothing typed for one thing is left in the next.
  const [form, setForm] = useState<{ n: number; kind: LayoutKind; item?: LayoutItemView; screen?: OfferedScreen; like?: Boxes }>()
  const [said, setSaid] = useState('')
  const [copying, setCopying] = useState(false)
  const { run, error } = useAct()
  const list = useRef<HTMLDivElement>(null)
  const open = (kind: LayoutKind, more: { item?: LayoutItemView; screen?: OfferedScreen; like?: Boxes } = {}) => {
    setSaid('')
    setForm((was) => ({ n: (was?.n ?? 0) + 1, kind, ...more }))
  }
  const now = drawingOf(settings)
  const moved = items.filter((i) => i.drawing !== now)
  const editing = form?.item && items.find((i) => i.id === form.item!.id)
  const last = others[0]
  const copy = () => {
    if (!last) return
    setCopying(true)
    void run(async () => {
      for (const { pending: _, ...i } of last.items) await client.mutate('layoutItem.save', { ...i, id: newId(), projectId: jobId, lineId: null })
      setSaid(`${last.name}'s layout is on this job too. Change what's different.`)
    }).finally(() => setCopying(false))
  }
  return (
    <div className="venue-marks venue-layout">
      <h3>This job in the room</h3>
      {form && (
        <LayoutForm
          key={form.n}
          jobId={jobId}
          planId={planId}
          settings={settings}
          kind={form.kind}
          item={editing ?? form.item}
          screen={form.screen}
          like={form.like}
          name={form.screen ? form.screen.name : nextLayoutName(form.kind, items)}
          points={marks.filter((m) => m.kind === 'rigging')}
          tapped={tapped}
          under={under}
          onDraft={onDraft}
          onDone={(saved, another) => {
            if (another) open(form.kind, { like: another })
            else {
              setForm(undefined)
              // The form goes with the focus in it: to the list it came from, rather than lost.
              list.current?.focus({ preventScroll: true })
            }
            if (saved) setSaid(`${saved} is in the layout.`)
          }}
        />
      )}
      <div ref={list} tabIndex={-1} role="group" aria-label="This job's layout" className="venue-marks-list">
        <p aria-live="polite" className={said ? 'added' : undefined}>
          {said}
        </p>
        {!form && moved.length > 0 && !mayLay && <p className="warn-line">{`${drawingChanged(moved, items)} ${MAY_BE_MOVED}`}</p>}
        {!form && moved.length > 0 && mayLay && (
          <div className="warn-line">
            <p>{drawingChanged(moved, items)} Check each is still where it should be.</p>
            <button
              type="button"
              onClick={() =>
                void run(async () => {
                  for (const { pending: _, ...i } of moved) await client.mutate('layoutItem.save', { ...i, drawing: now })
                })
              }
            >
              {moved.length === 1 ? "It's in the right place" : "They're all in the right place"}
            </button>
          </div>
        )}
        <Refusal error={error} />
        {items.length === 0 && !form && (
          <Empty>
            {mayLay ? 'Nothing laid out yet. Put in what the job has, and the crew see where it all goes from their call sheet.' : 'Nothing laid out yet.'}
          </Empty>
        )}
        {!form && mayLay && (screens.length > 0 || (items.length === 0 && last)) && (
          <div className="actions">
            {screens.map((s) => (
              <button key={s.key} type="button" className="primary" onClick={() => open('screen', { screen: s })}>
                Place the quote's {shownNumber(s.width)} by {shownNumber(s.height)} m screen
              </button>
            ))}
            {items.length === 0 && last && (
              <button type="button" onClick={copy} disabled={copying} aria-busy={copying}>
                Copy {last.name}'s {plural(last.items.length, 'thing')}
              </button>
            )}
          </div>
        )}
        {!form && mayLay && (
          <div className="filters" role="group" aria-label="Put in the layout">
            {LAYOUT_KINDS.map((k) => (
              <button key={k} type="button" onClick={() => open(k)}>
                {k === 'other' ? 'Add something else' : k === 'seats' ? 'Add seats' : `Add a ${LAYOUT_WORDS[k].one}`}
              </button>
            ))}
          </div>
        )}
        <LayoutList items={[...items].sort(byLayoutKind)} marks={marks} onChange={mayLay && !form ? (i) => open(i.kind, { item: i }) : undefined} />
      </div>
    </div>
  )
}

/** The form's boxes, as text where they're typed. */
interface Boxes {
  name: string
  at: PlanPoint | null
  up: string
  turn: string
  width: string
  height: string
  depth: string
  hung: boolean
  weightKg: string
  hangsFrom: string[]
  note: string
}

const PLACED: Record<LayoutKind, string> = {
  screen: 'Tap the plan where its middle goes.',
  deck: 'Tap the plan where the middle of the stage goes.',
  truss: 'Tap the plan under the middle of it.',
  speaker: 'Tap the plan where it stands or hangs.',
  projector: 'Tap the plan where it goes. It points at the audience until you turn it.',
  control: 'Tap the plan where the desk goes.',
  seats: 'Tap the plan where the middle of the block goes.',
  other: 'Tap the plan where it goes.',
}

function LayoutForm({
  jobId,
  planId,
  settings,
  kind,
  item,
  screen,
  like,
  name,
  points,
  tapped,
  under,
  onDraft,
  onDone,
}: {
  jobId: string
  planId: string
  settings: PlanSettings
  kind: LayoutKind
  item: LayoutItemView | undefined
  screen: OfferedScreen | undefined
  like: Boxes | undefined
  name: string
  points: readonly VenueMarkView[]
  tapped: RefObject<((at: OnFloor) => void) | undefined>
  under: (at: OnFloor, size: { w: number; h: number }, turn: number, but: string | undefined) => number
  onDraft: (draft: LayoutDraft | undefined) => void
  onDone: (saved?: string, another?: Boxes) => void
}) {
  const words = LAYOUT_WORDS[kind]
  const [start] = useState<Boxes>(() => {
    const [w, h, d] = words.size
    const p = screen?.place
    const hung = screen ? screen.hung : kind === 'truss'
    return {
      up: p ? shownNumber(p.up) : hung ? '4' : '0',
      turn: p ? shownNumber(p.turn) : kind === 'projector' ? '180' : '0',
      width: screen ? String(screen.width) : String(w),
      height: screen ? String(screen.height) : String(h),
      depth: String(d),
      hung,
      weightKg: screen?.weightKg ? String(Math.round(screen.weightKg)) : '',
      hangsFrom: [],
      note: '',
      ...like,
      name,
      at: p ? onPlan(settings, { right: p.x, toward: p.z }) : null,
    }
  })
  const { f, set, overtaken, seen } = useBoxes<Boxes>(
    'layoutItem.save',
    item
      ? {
          name: item.name,
          at: item.at,
          up: shownNumber(item.up),
          turn: shownNumber(item.turn),
          width: String(item.width),
          height: String(item.height),
          depth: String(item.depth),
          hung: item.hung,
          weightKg: item.weightKg === null ? '' : String(item.weightKg),
          hangsFrom: item.hangsFrom,
          note: item.note,
        }
      : start,
    {
      says: {
        at: () => 'somewhere else on the plan',
        hung: (v) => (v ? 'hung' : 'standing'),
        hangsFrom: (v) =>
          points
            .filter((p) => v.includes(p.id))
            .map((p) => p.name)
            .join(', ') || 'none',
      },
    },
  )
  // What's in the two boxes of its place while they're typed in: "3." isn't a place yet.
  const [typed, setTyped] = useState<{ right: string; toward: string }>()
  const [busy, setBusy] = useState(false)
  const { run, error, refuse } = useAct()
  const at = f.at && onFloor(settings, f.at)
  const shown = typed ?? { right: at ? shownNumber(at.right) : '', toward: at ? shownNumber(at.toward) : '' }
  const n = (s: string, or: number) => {
    const v = typedNumber(s)
    return v !== null && Number.isFinite(v) ? v : or
  }
  const [w, h, d] = [n(f.width, words.size[0]), n(f.height, words.size[1]), n(f.depth, words.size[2])]
  const [up, turn] = [n(f.up, 0), n(f.turn, 0)]

  // Standing, it's on whatever is there; hung, it stays at the height it was given.
  const put = (to: OnFloor, more: Partial<Boxes> = {}) => {
    const hung = more.hung ?? f.hung
    set({ ...more, at: onPlan(settings, to), ...(hung ? {} : { up: shownNumber(under(to, { w, h }, turn, item?.id)) }) })
  }
  const type = (next: { right: string; toward: string }) => {
    setTyped(next)
    refuse('') // What it was refused for may be what's being put right.
    const [right, toward] = [typedNumber(next.right), typedNumber(next.toward)]
    if (right !== null && toward !== null && Number.isFinite(right) && Number.isFinite(toward)) put({ right, toward })
  }
  // The latest form each time, so a tap has what's been typed since.
  useEffect(() => {
    tapped.current = (to) => {
      setTyped(undefined)
      refuse('')
      put(to)
    }
    return () => {
      tapped.current = undefined
    }
  })
  const cols = item ? item.cols : (screen?.cols ?? null)
  const rows = item ? item.rows : (screen?.rows ?? null)
  const place = f.at ? f.at.join() : ''
  useEffect(() => {
    onDraft({
      id: item?.id,
      item: laidOut(settings, {
        kind,
        name: f.name.trim(),
        at: f.at ?? [NaN, NaN],
        up,
        turn,
        width: Math.min(300, Math.max(0.01, w)),
        height: Math.min(100, Math.max(0.01, h)),
        depth: Math.min(300, Math.max(0.01, d)),
        hung: f.hung,
        weightKg: null,
        hangsFrom: [],
        cols,
        rows,
        lineId: null,
        note: '',
        drawing: '',
      }),
    })
  }, [onDraft, item?.id, kind, f.name, place, up, turn, w, h, d, f.hung, cols, rows])
  useEffect(() => () => onDraft(undefined), [onDraft])

  const save = async (another: boolean) => {
    if (typed) {
      const [right, toward] = [typedNumber(typed.right), typedNumber(typed.toward)]
      if (right === null || toward === null || !Number.isFinite(right) || !Number.isFinite(toward))
        return refuse('Say how far it is from the middle in metres both ways, such as 4.5, or tap the plan.')
    }
    if (!f.at) return refuse(ITEM_NOT_PLACED)
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    // Changed without being moved, it's still where it was on the drawing it was put on.
    const placed = !item || String(item.at) !== String(f.at)
    const num = (s: string) => typedNumber(s) as number
    const sized = item ? item.width === w && item.height === h : !!screen && screen.width === w && screen.height === h
    const next: LayoutItem = {
      id: item?.id ?? newId(),
      projectId: jobId,
      planId,
      kind,
      name: f.name,
      at: f.at,
      up: num(f.up) ?? 0,
      turn: num(f.turn) ?? 0,
      width: num(f.width),
      height: num(f.height),
      depth: num(f.depth),
      hung: f.hung,
      weightKg: typedNumber(f.weightKg),
      hangsFrom: f.hung ? f.hangsFrom.filter((id) => points.some((p) => p.id === id)) : [],
      // Another size is other panels, and not the quote's screen.
      cols: sized ? cols : null,
      rows: sized ? rows : null,
      lineId: sized ? (item ? item.lineId : (screen?.lineId ?? null)) : null,
      note: f.note,
      drawing: placed ? drawingOf(settings) : item.drawing,
    }
    setBusy(true)
    const taken = await run(() => client.mutate('layoutItem.save', next, item ? seen : undefined))
    setBusy(false)
    if (taken) onDone(f.name.trim(), another ? { ...f, note: '' } : undefined)
  }
  const flat = kind === 'seats'
  const size = (key: 'width' | 'height' | 'depth', label: string, said: string) => (
    <label>
      {label}
      <UnitBox unit="m">
        <input inputMode="decimal" value={f[key]} onChange={(e) => set({ [key]: e.target.value })} aria-label={`${said}, in metres`} autoComplete="off" />
      </UnitBox>
    </label>
  )
  return (
    <form
      className="grid-form venue-mark-form"
      aria-label={item ? `Change ${item.name}` : `Add a ${words.one}`}
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        void save(false)
      }}
    >
      <p className="wide venue-mark-ask">
        <b>
          {item ? `Change ${item.name}` : screen ? `The quote's screen` : kind === 'other' ? 'Add something else' : `Add ${flat ? 'seats' : `a ${words.one}`}`}.
        </b>{' '}
        {item || f.at ? 'Tap the plan to move it.' : PLACED[kind]}
      </p>
      <label className="wide">
        Name <input value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={60} autoComplete="off" />
      </label>
      <div className="wide layout-size">
        {size('width', kind === 'truss' ? 'Length' : 'Wide', kind === 'truss' ? 'How long it is' : 'How wide it is')}
        {!flat && size('height', kind === 'truss' ? 'Section' : 'High', kind === 'truss' ? 'How deep its section is' : 'How high it is')}
        {kind !== 'screen' && kind !== 'truss' && size('depth', 'Deep', 'How deep it is, front to back')}
      </div>
      {words.hangs && (
        <label className="wide tick">
          <input
            type="checkbox"
            checked={f.hung}
            onChange={(e) => {
              const hung = e.target.checked
              // Put down, it's on whatever is there; hung, it starts at a height that clears heads.
              set({ hung, up: hung ? (up > 2 ? f.up : '4') : at ? shownNumber(under(at, { w, h }, turn, item?.id)) : '0' })
            }}
          />
          <span>It hangs</span>
        </label>
      )}
      <div className="wide layout-size">
        <label>
          {f.hung ? 'Bottom edge, off the floor' : 'Off the floor'}
          <UnitBox unit="m">
            <input
              inputMode="text"
              value={f.up}
              onChange={(e) => set({ up: e.target.value })}
              aria-label="Its bottom edge off the floor, in metres"
              autoComplete="off"
            />
          </UnitBox>
        </label>
        <label>
          Turned
          <UnitBox unit="°">
            <input
              inputMode="text"
              value={f.turn}
              onChange={(e) => set({ turn: e.target.value })}
              aria-label="Turned from facing the audience, in degrees"
              autoComplete="off"
            />
          </UnitBox>
        </label>
      </div>
      {!flat && (
        <label className="wide">
          Weight, with what hangs with it
          <UnitBox unit="kg">
            <input
              inputMode="numeric"
              value={f.weightKg}
              onChange={(e) => set({ weightKg: e.target.value })}
              aria-label="Its weight, in kg"
              autoComplete="off"
            />
          </UnitBox>
          {screen?.weightKg ? (
            <small>The panels alone, from their product. Add the bars, truss and motors.</small>
          ) : (
            f.hung && <small>Leave it empty if you don't know it: the list then says so.</small>
          )}
        </label>
      )}
      {f.hung && points.length > 0 && (
        <fieldset className="wide layout-points">
          <legend>Hangs from</legend>
          {points.map((p) => (
            <label key={p.id} className="tick">
              <input
                type="checkbox"
                checked={f.hangsFrom.includes(p.id)}
                onChange={(e) => set({ hangsFrom: e.target.checked ? [...f.hangsFrom, p.id] : f.hangsFrom.filter((x) => x !== p.id) })}
              />
              <span>{p.name}</span>
            </label>
          ))}
        </fieldset>
      )}
      <label className="wide">
        Note <textarea rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} maxLength={500} />
      </label>
      <fieldset className="wide venue-mark-place">
        <legend>Where its middle is, from the middle of the plan</legend>
        <label>
          To the right, facing the stage
          <UnitBox unit="m">
            <input
              inputMode="text"
              value={shown.right}
              onChange={(e) => type({ ...shown, right: e.target.value })}
              aria-label="Metres to the right, facing the stage"
              autoComplete="off"
            />
          </UnitBox>
        </label>
        <label>
          Away from the stage
          <UnitBox unit="m">
            <input
              inputMode="text"
              value={shown.toward}
              onChange={(e) => type({ ...shown, toward: e.target.value })}
              aria-label="Metres away from the stage"
              autoComplete="off"
            />
          </UnitBox>
        </label>
        <small>A minus is to the left, or toward the stage. A tap on the plan fills these in.</small>
      </fieldset>
      <Refusal error={error} className="wide" />
      <div className="wide actions">
        <button type="submit" className="primary" disabled={busy} aria-busy={busy}>
          {item ? 'Save changes' : 'Put it in'}
        </button>
        {!item && !screen && (
          <button type="button" disabled={busy} onClick={() => void save(true)}>
            Put it in and add another
          </button>
        )}
        <button type="button" className="link quiet" onClick={() => onDone()}>
          Cancel
        </button>
      </div>
    </form>
  )
}
