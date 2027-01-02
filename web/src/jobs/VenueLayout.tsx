import {
  anglesSaid,
  arrayOf,
  arrayShape,
  arrayWeight,
  boxesInWords,
  byLayoutKind,
  drawingChanged,
  drawingOf,
  flownWords,
  HEARD_OURS,
  ITEM_NOT_PLACED,
  kgWords,
  LAYOUT_KINDS,
  LAYOUT_WORDS,
  laidOut,
  layoutFacts,
  lowerCount,
  MAY_BE_MOVED,
  MOST_RISE,
  mostBoxes,
  newId,
  nextLayoutName,
  onFloor,
  onPlan,
  PA_BOX_KEYS,
  PA_BOXES,
  panelsOf,
  plural,
  resized,
  riseOf,
  sideOf,
  sideSaid,
  soundOf,
  stackWords,
  straightArray,
  upOrDown,
  weightWords,
  type LaidOut,
  type LayoutItem,
  type LayoutItemView,
  type LayoutKind,
  type OfferedArray,
  type OnFloor,
  type PaBoxKey,
  type PaSideKey,
  type PlanPoint,
  type PlanSettings,
  type SpeakerArray,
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
import { anglesWorkedOut } from './venueSound.ts'

/**
 * A job laid out in one of its venue's rooms (ADR 0335): its screens, stage, truss, sound, projectors, control and seats, each
 * put there by a tap on the plan or by typing how far from its middle, as a mark is (VenueMarks.tsx). The list says all of it in
 * words, so it's read with no signal and no 3D. An LED screen on the job's quote is offered with its size, so it isn't typed
 * twice; the last job laid out here can be copied, as the next one is often much the same.
 *
 * A speaker can be a line array (ADR 0343): which box, how many, hung or stood on the ground, and the angle at each joint.
 * Only what its maker's papers allow is offered, and what they weren't read for is said as not known. The quote's line array
 * boxes are offered to place, as its screens are.
 *
 * Its angles can be worked out from the seats in front of it, and a block of seats can rise towards the back (ADR 0347).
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
  /** The quote's line array boxes that aren't in an array yet. */
  arrays: readonly OfferedArray[]
  /** Other jobs laid out in this room, the newest first. */
  others: readonly { id: string; name: string; items: readonly LayoutItemView[] }[]
}

/** The one being put in or changed, as the drawing shows it. */
export interface LayoutDraft {
  id: string | undefined
  item: LaidOut
}

const typedNumber = (s: string) => (s.trim() ? numberTyped(s) : null)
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
        <p>{capital([...layoutFacts(i, { angles: true }), from.length ? `from ${from.join(', ')}` : ''].filter(Boolean).join(' · '))}</p>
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
  layout: { jobId, items, mayLay, screens, arrays, others },
  planId,
  settings,
  marks,
  tapped,
  under,
  onDraft,
  hidden = false,
}: {
  layout: JobLayout
  planId: string
  settings: PlanSettings
  marks: readonly VenueMarkView[]
  tapped: RefObject<((at: OnFloor) => void) | undefined>
  /** The height of what's under something standing there: the floor, a stage in the plan, or a deck of this job's. */
  under: (at: OnFloor, size: { w: number; h: number }, turn: number, but: string | undefined) => number
  onDraft: (draft: LayoutDraft | undefined) => void
  /** Out of sight while something else is being placed on the plan, with what's typed in it kept. */
  hidden?: boolean
}) {
  // Each time the form opens it's a new one, so nothing typed for one thing is left in the next.
  const [form, setForm] = useState<{ n: number; kind: LayoutKind; item?: LayoutItemView; screen?: OfferedScreen; offered?: OfferedArray; like?: Boxes }>()
  const [said, setSaid] = useState('')
  const [copying, setCopying] = useState(false)
  const { run, error } = useAct()
  const list = useRef<HTMLDivElement>(null)
  const open = (kind: LayoutKind, more: { item?: LayoutItemView; screen?: OfferedScreen; offered?: OfferedArray; like?: Boxes } = {}) => {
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
    <section className="card venue-marks venue-layout" aria-label="This job in the room" hidden={hidden}>
      <h2>This job in the room</h2>
      {form && (
        <LayoutForm
          key={form.n}
          jobId={jobId}
          planId={planId}
          settings={settings}
          kind={form.kind}
          items={items}
          item={editing ?? form.item}
          screen={form.screen}
          offered={form.offered}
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
        {!form && mayLay && (screens.length > 0 || arrays.length > 0 || (items.length === 0 && last)) && (
          <div className="actions">
            {screens.map((s) => (
              <button key={s.key} type="button" className="primary" onClick={() => open('screen', { screen: s })}>
                Place the quote's {shownNumber(s.width)} by {shownNumber(s.height)} m screen
              </button>
            ))}
            {arrays.map((a) => (
              <button key={a.box} type="button" className="primary" onClick={() => open('speaker', { offered: a })}>
                Place the quote's {a.others ? 'other ' : ''}
                {a.left}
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
    </section>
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
  /** A speaker that is a line array; null for one sized by hand, and for anything else. */
  array: SpeakerArray | null
  /** How much higher a block of seats' back row is than its front one. */
  rise: string
}

/** To the millimetre: what an array's size and height are kept to, as they're worked out and not typed. */
const fine = (n: number) => String(Math.round(n * 1000) / 1000)
/** How many boxes a new array starts with: a usual hang or stack, within what its maker allows. */
const startCount = (box: PaBoxKey, hung: boolean) => Math.min(mostBoxes(box, hung), box === 'A10' ? 3 : hung ? 8 : 4)
/** Where a hung array's top starts: on a half metre, with its lowest point clear of people's heads. */
const startTop = (high: number) => Math.max(6, Math.ceil((3 + high) * 2) / 2)
/** What the weight box starts at: the boxes and the frame. Left empty where the frame's weight isn't known, so a sum that is short isn't taken for all of it. */
/**
 * Under a screen's weight box (ADR 0368): what its panels weigh, which is said and never put in the box, and what the
 * rigging check makes of a box left empty or filled with no more than that.
 */
export function panelsHint(panels: number, typed: number | null, hung: boolean): string {
  const alone = `Its panels alone weigh ${kgWords(panels)}, from their product.`
  if (!hung) return alone
  if (typed !== null && typed <= panels) return `${alone} That is no more than the panels, so the rigging check counts it as “at least”. Type all that hangs: panels, bars, truss and motors.`
  if (typed !== null) return alone
  return `${alone} Type all that hangs: panels, bars, truss and motors. Left empty, the rigging check counts the panels and says “at least”.`
}

const sumOf = (a: SpeakerArray, hung: boolean) => {
  const { kg, frameKnown } = arrayWeight(a, hung)
  return frameKnown ? String(Math.ceil(kg - 1e-9)) : ''
}
const MAKERS = ['d&b audiotechnik', 'L-Acoustics'] as const
const DEGREES = 'A number of degrees, such as 2 or -1.5, up to 45 either way.'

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
  items,
  item,
  screen,
  offered,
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
  /** Everything the job has in this room, for the seats an array plays to. */
  items: readonly LayoutItemView[]
  item: LayoutItemView | undefined
  screen: OfferedScreen | undefined
  offered: OfferedArray | undefined
  like: Boxes | undefined
  name: string
  points: readonly VenueMarkView[]
  tapped: RefObject<((at: OnFloor) => void) | undefined>
  under: (at: OnFloor, size: { w: number; h: number }, turn: number, but: string | undefined) => number
  onDraft: (draft: LayoutDraft | undefined) => void
  onDone: (saved?: string, another?: Boxes) => void
}) {
  const words = LAYOUT_WORDS[kind]
  // The same words as a mark's form beside it ends on: "Save rigging point" there, "Save screen" here (audit of 1 January 2027).
  const saveWords = kind === 'other' ? 'Save it' : `Save ${words.one}`
  const [start] = useState<Boxes>(() => {
    const [w, h, d] = words.size
    const p = screen?.place
    // The quote's boxes start as an array that hangs, which is how most go up.
    const array = offered ? straightArray(offered.box, offered.start) : null
    const shape = array && arrayShape(array, true)
    const hung = screen ? screen.hung : kind === 'truss' || !!array
    return {
      up: p ? shownNumber(p.up) : shape ? fine(startTop(shape.h) - shape.top) : hung ? '4' : '0',
      turn: p ? shownNumber(p.turn) : kind === 'projector' ? '180' : '0',
      width: screen ? String(screen.width) : shape ? fine(shape.w) : String(w),
      height: screen ? String(screen.height) : shape ? fine(shape.h) : String(h),
      depth: shape ? fine(shape.d) : String(d),
      hung,
      // A screen's box starts empty: its panels' weight is said beside it, and isn't all that hangs (ADR 0368).
      weightKg: array ? sumOf(array, true) : '',
      hangsFrom: [],
      note: '',
      array,
      rise: '0',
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
          array: arrayOf(item),
          rise: shownNumber(riseOf(item)),
        }
      : start,
    {
      says: {
        at: () => 'somewhere else on the plan',
        hung: (v) => (v ? 'hung' : 'standing'),
        array: (v) => (v ? boxesInWords(v) : 'a speaker sized by hand'),
        rise: (v) => (typedNumber(v) ? `${v} m` : 'flat'),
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
  // The same of an array's two numbers, its top and how far it tilts, which are worked into its record rather than kept as typed.
  const [topTyped, setTopTyped] = useState<string>()
  const [tiltTyped, setTiltTyped] = useState<string>()
  // An array's angles worked out from the seats (ADR 0347): what that came to, and the array as it was, to put back.
  const [working, setWorking] = useState(false)
  const [worked, setWorked] = useState<{ said: string[]; was?: SpeakerArray }>()
  const workButton = useRef<HTMLButtonElement>(null)
  const stopWork = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => stopWork.current?.(), [])
  const [busy, setBusy] = useState(false)
  const { run, error, refuse } = useAct()
  const at = f.at && onFloor(settings, f.at)
  const shown = typed ?? { right: at ? shownNumber(at.right) : '', toward: at ? shownNumber(at.toward) : '' }
  const n = (s: string, or: number) => {
    const v = typedNumber(s)
    return v !== null && Number.isFinite(v) ? v : or
  }
  const array = kind === 'speaker' ? f.array : null
  const shape = array && arrayShape(array, f.hung)
  // An array is the size its boxes make it; anything else is as typed.
  const [w, h, d] = shape ? [shape.w, shape.h, shape.d] : [n(f.width, words.size[0]), n(f.height, words.size[1]), n(f.depth, words.size[2])]
  const [up, turn] = [n(f.up, 0), n(f.turn, 0)]
  const rise = kind === 'seats' ? Math.min(MOST_RISE, Math.max(0, n(f.rise, 0))) : 0
  const onFloorAt = (size: { w: number; h: number }) => (at ? shownNumber(under(at, size, turn, item?.id)) : '0')
  /**
   * An array changed: its size follows its boxes, a hung one's top stays where it is as they come and go, and the weight
   * keeps to the sum of them until someone types their own.
   */
  const reshape = (next: SpeakerArray, hung = f.hung) => {
    const s = arrayShape(next, hung)
    const top = f.hung ? up + (shape ? shape.top : h) : startTop(s.h)
    const summed = !f.weightKg.trim() || (!!array && f.weightKg === sumOf(array, f.hung))
    setTopTyped(undefined)
    set({
      array: next,
      hung,
      width: fine(s.w),
      height: fine(s.h),
      depth: fine(s.d),
      // Put down from a hang, it's on whatever is there; already standing, it stays at the height it was given.
      up: hung ? fine(top - s.top) : f.hung ? onFloorAt(s) : f.up,
      ...(summed ? { weightKg: sumOf(next, hung) } : {}),
    })
  }
  const pick = (box: PaBoxKey | '') => {
    setTiltTyped(undefined)
    if (!box) return set({ array: null })
    // A new one hangs, as most do; one already here stays hung or standing as it was.
    const hung = array || item ? f.hung : true
    const count = Math.min(mostBoxes(box, hung), array ? array.boxes.length : startCount(box, hung))
    reshape(resized(straightArray(box, [PA_BOXES[box].versions[0].name]), count, 0), hung)
  }
  const tilted = (said: string) => {
    setTiltTyped(said)
    refuse('')
    const v = typedNumber(said)
    if (array && v !== null && Number.isFinite(v) && Math.abs(v) <= 45) reshape({ ...array, tilt: v })
  }
  const topSet = (said: string) => {
    refuse('')
    const v = typedNumber(said)
    if (shape && v !== null && Number.isFinite(v)) set({ up: fine(v - shape.top) })
    setTopTyped(said)
  }

  // What the angles are worked out from. What was said of them goes once any of it changes, and an answer to a question
  // that has changed since it was asked is dropped.
  const asked = JSON.stringify([array, f.hung, f.at, up, turn, f.weightKg])
  const latest = useRef(asked)
  latest.current = asked
  const keepSaid = useRef(false)
  useEffect(() => {
    if (keepSaid.current) keepSaid.current = false
    else setWorked(undefined)
  }, [asked])
  const workOut = async () => {
    if (working || !array) return
    refuse('')
    if (!at) return setWorked({ said: ['Tap the plan where it goes first: its angles depend on where it is and where the seats are.'] })
    const { seats } = soundOf(
      settings,
      items.filter((i) => i.id !== item?.id),
    )
    if (!seats.length) return setWorked({ said: ['Put the seats in first: its angles are worked out from where they are.'] })
    const key = asked
    setWorked(undefined)
    setWorking(true)
    const { answer, stop } = anglesWorkedOut({ array: { id: item?.id ?? '', name: f.name, array, hung: f.hung, x: at.right, z: at.toward, up, turn }, seats })
    stopWork.current = stop
    const found = await answer.catch(() => undefined)
    stopWork.current = undefined
    setWorking(false)
    if (!found) return setWorked({ said: ["That couldn't be worked out here. Set its angles by hand."] })
    if (latest.current !== key) return setWorked({ said: ['It was changed while that was being worked out, so nothing was set. Press again.'] })
    if (!found.array) return setWorked({ said: ['None of the seats are in front of it. Turn it to face them, or move it.'] })
    const same = found.array.tilt === array.tilt && String(found.array.splays) === String(array.splays)
    if (!same) {
      setTiltTyped(undefined)
      keepSaid.current = true
      reshape(found.array)
    }
    setWorked({
      said: [...anglesSaid(found, f.hung), same ? 'That is how it is set already.' : `Set here, and not saved until you press ${item ? 'Save changes' : saveWords}.`],
      ...(same ? {} : { was: array }),
    })
  }
  const putBack = () => {
    if (!worked?.was) return
    setTiltTyped(undefined)
    keepSaid.current = true
    reshape(worked.was)
    setWorked({ said: ['Its angles are as they were.'] })
    // The button that was pressed goes with what it offered.
    workButton.current?.focus()
  }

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
        array,
        rise,
      }),
    })
  }, [onDraft, item?.id, kind, f.name, place, up, turn, w, h, d, f.hung, cols, rows, JSON.stringify(array), rise])
  useEffect(() => () => onDraft(undefined), [onDraft])

  // What the screen's panels weigh alone: as kept with one already placed, or from the quote's panels for a new one.
  const panels = item ? panelsOf(item) : screen?.weightKg ? Math.max(1, Math.ceil(screen.weightKg)) : null

  const save = async (another: boolean) => {
    if (typed) {
      const [right, toward] = [typedNumber(typed.right), typedNumber(typed.toward)]
      if (right === null || toward === null || !Number.isFinite(right) || !Number.isFinite(toward))
        return refuse('Say how far it is from the middle in metres both ways, such as 4.5, or tap the plan.')
    }
    if (!f.at) return refuse(ITEM_NOT_PLACED)
    const numeric = (said: string | undefined, most: number) => said === undefined || (typedNumber(said) !== null && Math.abs(typedNumber(said)!) <= most)
    if (array && !numeric(tiltTyped, 45)) return refuse(`How far it tilts isn't a number this can use. ${DEGREES}`)
    if (array && f.hung && !numeric(topTyped, 200)) return refuse('Say how far its top is off the floor in metres, such as 7.5.')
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
      // An array's size is its boxes', whatever the boxes it was opened with said.
      width: shape ? Number(fine(shape.w)) : num(f.width),
      height: shape ? Number(fine(shape.h)) : num(f.height),
      depth: shape ? Number(fine(shape.d)) : num(f.depth),
      hung: f.hung,
      weightKg: typedNumber(f.weightKg),
      hangsFrom: f.hung ? f.hangsFrom.filter((id) => points.some((p) => p.id === id)) : [],
      // Another size is other panels, and not the quote's screen.
      cols: sized ? cols : null,
      rows: sized ? rows : null,
      lineId: sized ? (item ? item.lineId : (screen?.lineId ?? null)) : null,
      panelsKg: sized ? panels : null,
      note: f.note,
      drawing: placed ? drawingOf(settings) : item.drawing,
      array,
      // An empty box is a flat floor.
      rise: kind === 'seats' ? (typedNumber(f.rise) ?? 0) : 0,
    }
    setBusy(true)
    const taken = await run(() => client.mutate('layoutItem.save', next, item ? seen : undefined))
    setBusy(false)
    if (taken) onDone(f.name.trim(), another ? { ...f, note: '' } : undefined)
  }
  const flat = kind === 'seats'
  const tooManyToStand = !!array && f.hung && array.boxes.length > mostBoxes(array.box, false)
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
          {item
            ? `Change ${item.name}`
            : screen
              ? `The quote's screen`
              : offered
                ? `The quote's ${PA_BOXES[offered.box].name}`
                : kind === 'other'
                  ? 'Add something else'
                  : `Add ${flat ? 'seats' : `a ${words.one}`}`}
          .
        </b>{' '}
        {item || f.at ? 'Tap the plan to move it.' : PLACED[kind]}
        {offered?.why ? ` ${offered.why}` : ''}
      </p>
      <label className="wide">
        Name <input value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={60} autoComplete="off" />
      </label>
      {kind === 'speaker' && (
        <label className="wide">
          What it is
          <select value={array?.box ?? ''} onChange={(e) => pick(e.target.value as PaBoxKey | '')} aria-label="What it is">
            <option value="">A speaker or a stack, sized by hand</option>
            {MAKERS.map((maker) => (
              <optgroup key={maker} label={`A line array of ${maker}`}>
                {PA_BOX_KEYS.filter((k) => PA_BOXES[k].maker === maker).map((k) => (
                  <option key={k} value={k}>
                    {PA_BOXES[k].name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      )}
      {!array && (
        <div className="wide layout-size">
          {size('width', kind === 'truss' ? 'Length' : 'Wide', kind === 'truss' ? 'How long it is' : 'How wide it is')}
          {!flat && size('height', kind === 'truss' ? 'Section' : 'High', kind === 'truss' ? 'How deep its section is' : 'How high it is')}
          {kind !== 'screen' && kind !== 'truss' && size('depth', 'Deep', 'How deep it is, front to back')}
        </div>
      )}
      {flat && (
        <label className="wide">
          Back row higher than the front row by
          <UnitBox unit="m">
            <input
              inputMode="decimal"
              value={f.rise}
              onChange={(e) => set({ rise: e.target.value })}
              aria-label="How much higher the back row is than the front row, in metres"
              autoComplete="off"
            />
          </UnitBox>
          <small>Leave it at 0 for a flat floor. The rows step up evenly from the front row, which is the edge nearest the stage and turns with the block.</small>
        </label>
      )}
      {words.hangs && (
        <div className="wide layout-choice">
          <label className="tick">
            <input
              type="checkbox"
              checked={f.hung}
              // More boxes than may stand in a stack can't be put down until some come out.
              disabled={tooManyToStand}
              aria-describedby={array ? 'layout-hangs-hint' : undefined}
              onChange={(e) => {
                const hung = e.target.checked
                setTiltTyped(undefined)
                // An array's tilt is its top box's when it hangs and its bottom box's when it stands, so it starts level again.
                if (array) return reshape({ ...array, tilt: 0 }, hung)
                // Put down, it's on whatever is there; hung, it starts at a height that clears heads.
                set({ hung, up: hung ? (up > 2 ? f.up : '4') : onFloorAt({ w, h }) })
              }}
            />
            <span>It hangs</span>
          </label>
          {array && (
            <small id="layout-hangs-hint">
              {f.hung ? flownWords(array.box) : stackWords(array.box)}
              {tooManyToStand ? ` To stand it on the ground instead, take some out first: ${stackWords(array.box).replace(/^Up/, 'up')}` : ''}
            </small>
          )}
        </div>
      )}
      {array && shape && (
        <ArrayBoxes
          array={array}
          hung={f.hung}
          tilt={tiltTyped ?? String(array.tilt)}
          onTilt={tilted}
          onChange={(next) => {
            setTiltTyped(undefined)
            reshape(next)
          }}
        />
      )}
      {array && shape && (
        <div className="wide layout-worked">
          {/* Still pressable while it works, so the focus isn't dropped: a second press does nothing. */}
          <button ref={workButton} type="button" onClick={() => void workOut()} aria-disabled={working} aria-busy={working} aria-describedby="layout-worked-hint">
            {PA_BOXES[array.box].angles ? 'Work out the angles' : 'Work out its tilt'}
          </button>
          <small id="layout-worked-hint">{`From the seats in front of it, so they hear it as evenly as these boxes can manage. ${HEARD_OURS}`}</small>
          <div aria-live="polite" className={working || worked ? 'added' : undefined}>
            {working ? <p>Working it out…</p> : worked?.said.map((line) => <p key={line}>{line}</p>)}
            {!working && worked?.was && (
              <button type="button" className="link" onClick={putBack}>
                Put them back as they were
              </button>
            )}
          </div>
        </div>
      )}
      {array && shape && (
        <p className="wide hint">
          {`${f.hung ? 'As it hangs' : 'As it stands'} it is ${shownNumber(shape.w)} m wide, ${shownNumber(shape.h)} m top to bottom and ${shownNumber(shape.d)} m front to back.`}
          {f.hung ? ` Its lowest point is ${shownNumber(up)} m off the floor.` : ''}
        </p>
      )}
      <div className="wide layout-size">
        {array && shape && f.hung ? (
          <label>
            Top of the top box, off the floor
            <UnitBox unit="m">
              <input
                inputMode="text"
                value={topTyped ?? shownNumber(up + shape.top)}
                onChange={(e) => topSet(e.target.value)}
                aria-label="Top of the top box, off the floor, in metres"
                autoComplete="off"
              />
            </UnitBox>
          </label>
        ) : (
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
        )}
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
          {panels !== null ? (
            <small>{panelsHint(panels, typedNumber(f.weightKg), f.hung)}</small>
          ) : array ? (
            <small>{weightWords(array, f.hung)}</small>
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
          {item ? 'Save changes' : saveWords}
        </button>
        {!item && !screen && (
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

/**
 * A line array's own boxes (ADR 0343): how many, which of the family, how far it tilts, how wide they're set to cover where
 * they can be set (ADR 0347), and the angle at each joint. Every choice is one its maker's papers give, so nothing has to
 * be turned down after it's picked; where they weren't read, the box takes a number and says so.
 */
function ArrayBoxes({
  array,
  hung,
  tilt,
  onTilt,
  onChange,
}: {
  array: SpeakerArray
  hung: boolean
  /** The tilt as it's typed, which may not be a number yet. */
  tilt: string
  onTilt: (said: string) => void
  onChange: (next: SpeakerArray) => void
}) {
  const box = PA_BOXES[array.box]
  const [first, second] = box.versions
  const count = array.boxes.length
  const most = mostBoxes(array.box, hung)
  const base = hung ? null : (box.stack?.base ?? null)
  const counts = (to: number) => Array.from({ length: to }, (_, i) => i + 1)
  return (
    <>
      <div className="wide layout-size">
        <label>
          Boxes
          <select value={count} onChange={(e) => onChange(resized(array, Number(e.target.value), Math.min(lowerCount(array), Number(e.target.value))))} aria-label="Boxes">
            {/* One already over what's allowed, kept from before, is still shown as it is. */}
            {counts(Math.max(most, count)).map((n) => (
              <option key={n} value={n} disabled={n > most}>
                {n}
              </option>
            ))}
          </select>
        </label>
        {second && (
          <label>
            {`Of them, ${second.name} at the bottom`}
            <select value={lowerCount(array)} onChange={(e) => onChange(resized(array, count, Number(e.target.value)))} aria-label={`Of them, ${second.name} at the bottom`}>
              {[0, ...counts(count)].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? 'None' : n === count ? 'All' : n}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {base ? (
        <fieldset className="wide layout-choice">
          <legend>Bottom box aims</legend>
          <div className="layout-track">
            {base.map((t) => (
              <button key={t} type="button" aria-pressed={array.tilt === t} onClick={() => onChange({ ...array, tilt: t })}>
                {upOrDown(t)}
              </button>
            ))}
          </div>
          <small>{`What ${box.stack!.on} sets it to.`}</small>
        </fieldset>
      ) : (
        <label className="wide">
          {hung ? 'Top box aims down by' : 'Bottom box aims up by'}
          <UnitBox unit="°">
            <input
              inputMode="text"
              value={tilt}
              onChange={(e) => onTilt(e.target.value)}
              aria-label={hung ? 'Top box aims down by, in degrees' : 'Bottom box aims up by, in degrees'}
              autoComplete="off"
            />
          </UnitBox>
          <small>{hung ? 'A minus aims it up.' : "A minus aims it down. What its frame sets to isn't known here, so check it can."}</small>
        </label>
      )}
      {box.sides && (
        <label className="wide">
          Covers side to side
          <select value={sideOf(array) ?? box.sides[0]} onChange={(e) => onChange({ ...array, side: e.target.value as PaSideKey })} aria-label="Covers side to side">
            {box.sides.map((key) => (
              <option key={key} value={key}>
                {sideSaid(key)}
              </option>
            ))}
          </select>
          <small>How its boxes are set. Every box in the array is taken as set the same.</small>
        </label>
      )}
      {box.angles ? (
        count > 1 && (
          <fieldset className="wide layout-joints">
            <legend>Angle at each joint, from the top</legend>
            {array.splays.map((angle, i) => (
              <label key={i}>
                {`${i + 1} to ${i + 2}`}
                <select
                  value={angle}
                  onChange={(e) => onChange({ ...array, splays: array.splays.map((was, k) => (k === i ? Number(e.target.value) : was)) })}
                  aria-label={`Joint ${i + 1} to ${i + 2}, from the top`}
                >
                  {box.angles!.map((a) => (
                    <option key={a} value={a}>
                      {`${a}°`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </fieldset>
        )
      ) : (
        <p className="wide hint">{`Each box sets its own angle to the next: ${first.name} covers ${first.arc}°${second ? ` and ${second.name} ${second.arc}°` : ''} up and down.`}</p>
      )}
    </>
  )
}
