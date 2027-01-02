import { z } from 'zod'
import { kgWords } from './load.ts'
import { speakerArray } from './pa-array-schema.ts'
import { arrayFacts, arrayShape, boxSaid, limitFaults, mostBoxes, PA_BOXES, paBoxesIn, type ArrayPart, type PaBoxKey, type SpeakerArray } from './pa-arrays.ts'
import { needed, text, whole, wrongType } from './plain.ts'
import { onFloor, type PlanPoint, type PlanSettings } from './venue-marks.ts'

/**
 * A job laid out in its venue (ADR 0335): which of the venue's rooms it's in, and what goes where there: screens, stage
 * decks, truss, speakers, projectors, the control position and the seats. A venue's marks (ADR 0325) are the building's own
 * and there for every job; this is one job's, and goes with it.
 *
 * Each thing is a record of its own, so two people laying the same job out don't undo each other. Its place is kept as a
 * mark's is, in the drawing's own units with which drawing it was put on, so a plan put to its right size carries it too.
 * How high, how big and how heavy it is are the real ones, in metres and kilos.
 *
 * A room or a level is a 3D plan of the venue with its own name, marks and size (ADR 0311); a job says which it's in.
 */

export const LAYOUT_KINDS = ['screen', 'deck', 'truss', 'speaker', 'projector', 'control', 'seats', 'other'] as const
export type LayoutKind = (typeof LAYOUT_KINDS)[number]

interface KindWords {
  one: string
  heading: string
  /** The size it starts at: across, up and front to back, in metres. */
  size: [number, number, number]
  /** Whether it's as likely hung as stood. */
  hangs: boolean
}
export const LAYOUT_WORDS: Record<LayoutKind, KindWords> = {
  screen: { one: 'screen', heading: 'Screens', size: [4, 2.25, 0.1], hangs: true },
  deck: { one: 'stage deck', heading: 'Stage', size: [6, 0.6, 4], hangs: false },
  truss: { one: 'truss', heading: 'Truss', size: [10, 0.29, 0.29], hangs: true },
  speaker: { one: 'speaker', heading: 'Sound', size: [0.6, 1.8, 0.7], hangs: true },
  projector: { one: 'projector', heading: 'Projectors', size: [0.6, 0.3, 0.8], hangs: true },
  control: { one: 'control position', heading: 'Control', size: [3, 1.1, 2], hangs: false },
  seats: { one: 'block of seats', heading: 'Seats', size: [8, 0.9, 6], hangs: false },
  other: { one: 'something else', heading: 'Everything else', size: [1, 1, 1], hangs: true },
}

export interface LayoutItem {
  id: string
  projectId: string
  /** The room it's in: a venue's 3D plan. */
  planId: string
  kind: LayoutKind
  name: string
  /** Where the middle of it is on the floor, in the drawing's own units. */
  at: PlanPoint
  /** Its bottom edge over the plan's floor, in metres. */
  up: number
  /** Turned from facing the audience, in degrees, anticlockwise from above. */
  turn: number
  /** In metres: across, up, and front to back. */
  width: number
  height: number
  depth: number
  hung: boolean
  /** All of it, with what hangs with it, in kilos; null when not known. */
  weightKg: number | null
  /** The rigging points it hangs from: marks on the same plan. */
  hangsFrom: string[]
  /** An LED screen's panels, and the quote's line it is; null for anything else. */
  cols: number | null
  rows: number | null
  lineId: string | null
  note: string
  /** The drawing it was put on (`drawingOf`). */
  drawing: string
  /**
   * A speaker that is a line array (ADR 0343): its boxes and the angles between them. Its size is then the array's own,
   * whatever `width`, `height` and `depth` say, `up` is its lowest point, and a hung one's weight starts from its boxes and
   * frame. Null, or missing on one from before there were any, for everything else.
   */
  array?: SpeakerArray | null
  /**
   * A block of seats that rises towards the back (ADR 0347): how much higher its back row is than its front one, in
   * metres. Its front row is the edge nearest the stage until it's turned, and `up` is that row's floor. Nothing, or
   * missing on one from before seats could rise, for a flat floor and for everything else.
   */
  rise?: number
  /**
   * What an LED screen's panels weigh by themselves, in kilos, as their product had it when the screen was placed from
   * the quote (ADR 0368). Kept so a hung screen with no weight typed, or one typed at no more than this, is never read
   * as all that hangs: see `hangingWeight`. Nothing, or missing on one from before this, for everything else.
   */
  panelsKg?: number | null
}

/** That a job is in one of its venue's rooms. */
export interface JobRoom {
  id: string
  projectId: string
  planId: string
}

export interface VenueLayoutEntities {
  layoutItem: LayoutItem
  jobRoom: JobRoom
}
export const VENUE_LAYOUT_ENTITY_NAMES = ['layoutItem', 'jobRoom'] as const

const id = z.string().min(1).max(64)
const coordinate = z.number().min(-1e12).max(1e12)
const metres = (min: number, max: number, what: string) => {
  const said = `${what} is a number of metres${min > 0 ? ' over 0,' : ''} up to ${max}.`
  return z.number(wrongType(said)).min(min, said).max(max, said)
}
/** The most things one job may have in its rooms, which is far more than a show has and few enough to draw. */
export const MOST_LAID_OUT = 400
export const ITEM_NOT_PLACED = 'Say where it goes first: tap the plan, or type how far it is from the middle.'
export const ONLY_A_SPEAKER = 'Only a speaker can be an array of boxes.'
export const ONLY_SEATS_RISE = 'Only a block of seats rises towards the back.'
export const ONLY_A_SCREEN = 'Only an LED screen has panels.'
/** The most a block's back row can be over its front one, in metres: more than the top tier of a stadium. */
export const MOST_RISE = 50

export const venueLayoutCommandSchemas = {
  /** Something put in a job's layout, or changed in full. */
  'layoutItem.save': z
    .object({
      id,
      projectId: id,
      planId: id,
      kind: z.enum(LAYOUT_KINDS),
      name: needed(60, 'The name', 'A name'),
      at: z.tuple([coordinate, coordinate]),
      up: metres(-20, 200, 'How far off the floor it is'),
      turn: z
        .number(wrongType('How far it’s turned is a number of degrees.'))
        .min(-360, 'How far it’s turned is up to 360°.')
        .max(360, 'How far it’s turned is up to 360°.'),
      width: metres(0.01, 300, 'How wide it is'),
      height: metres(0.01, 100, 'How high it is'),
      depth: metres(0.01, 300, 'How deep it is'),
      hung: z.boolean(),
      weightKg: whole(1, 100_000, 'Its weight, in kilos,').nullable(),
      hangsFrom: z.array(id).max(40, 'Something can hang from up to 40 points.'),
      cols: whole(1, 500, 'Panels across').nullable(),
      rows: whole(1, 500, 'Panels down').nullable(),
      lineId: id.nullable(),
      note: text(500, 'The note'),
      drawing: z.string().min(1).max(300),
      // Left out by an app from before there were arrays, whose save leaves it as it was.
      array: speakerArray.nullable().optional(),
      // The same of one from before seats could rise.
      rise: metres(0, MOST_RISE, 'How much higher the back row is').optional(),
      // The same of one from before a screen kept what its panels weigh.
      panelsKg: whole(1, 100_000, 'What its panels weigh, in kilos,').nullable().optional(),
    })
    .superRefine((i, ctx) => {
      if (i.rise && i.kind !== 'seats') ctx.addIssue({ code: 'custom', path: ['rise'], message: ONLY_SEATS_RISE })
      if (i.panelsKg && i.kind !== 'screen') ctx.addIssue({ code: 'custom', path: ['panelsKg'], message: ONLY_A_SCREEN })
      if (!i.array) return
      if (i.kind !== 'speaker') return ctx.addIssue({ code: 'custom', path: ['array'], message: ONLY_A_SPEAKER })
      for (const message of limitFaults(i.array, i.hung)) ctx.addIssue({ code: 'custom', path: ['array'], message })
    }),
  'layoutItem.remove': z.object({ id, projectId: id }),
  /** A job is in this room, or isn't. */
  'jobRoom.add': z.object({ id, projectId: id, planId: id }),
  'jobRoom.remove': z.object({ id, projectId: id }),
} as const

/** By kind, then name as a person counts. Ends on the id, so two devices agree. */
export const byLayoutKind = (a: LayoutItem, b: LayoutItem) =>
  LAYOUT_KINDS.indexOf(a.kind) - LAYOUT_KINDS.indexOf(b.kind) || a.name.localeCompare(b.name, 'en-IE', { numeric: true }) || a.id.localeCompare(b.id)

/** The rooms a job is in, of its venue's: the ones it says and any it has something in. Said of none, it could be in any of them. */
export function roomsOf<P extends { id: string }>(plans: readonly P[], inRooms: readonly { planId: string }[]): { rooms: P[]; others: P[] } {
  const ids = new Set(inRooms.map((r) => r.planId))
  const rooms = plans.filter((p) => ids.has(p.id))
  return rooms.length ? { rooms, others: plans.filter((p) => !ids.has(p.id)) } : { rooms: [...plans], others: [] }
}

const metresWords = (n: number) => `${n.toLocaleString('en-IE', { maximumFractionDigits: 2 })} m`

/** A thing's array, when it's a speaker with one. Kept with anything else, by an app from before there were any, it's nothing. */
export const arrayOf = (i: Pick<LayoutItem, 'kind' | 'array'>): SpeakerArray | null => (i.kind === 'speaker' ? (i.array ?? null) : null)

/** How much higher a block of seats' back row is than its front one. Kept with anything else, it's nothing. */
export const riseOf = (i: Pick<LayoutItem, 'kind'> & Pick<Partial<LayoutItem>, 'rise'>): number => (i.kind === 'seats' ? (i.rise ?? 0) : 0)

/** What a screen's panels weigh by themselves, where that was known when it was placed. Kept with anything else, it's nothing. */
export const panelsOf = (i: Pick<LayoutItem, 'kind'> & Pick<Partial<LayoutItem>, 'panelsKg'>): number | null => (i.kind === 'screen' ? (i.panelsKg ?? null) : null)

/**
 * What a thing is counted at (ADR 0368). A screen's panels are never taken for all of it: with no weight typed it is
 * counted at its panels, and one typed at no more than its panels is counted as typed, both as "at least"
 * (`panelsAlone`), since the bars, truss and motors can't be in it. Anything else is as typed, or not known.
 */
export function hangingWeight(i: Pick<LayoutItem, 'kind' | 'weightKg'> & Pick<Partial<LayoutItem>, 'panelsKg'>): { kg: number | null; panelsAlone: boolean } {
  const panels = panelsOf(i)
  if (panels === null) return { kg: i.weightKg, panelsAlone: false }
  if (i.weightKg === null) return { kg: panels, panelsAlone: true }
  return { kg: i.weightKg, panelsAlone: i.weightKg <= panels }
}
/** Said beside a weight that is a screen's panels and nothing more. */
export const PANELS_ALONE = 'its panels alone'

/** How big something is, in metres: its array's own size where it has one, or as typed. */
export function sizeOf(i: Pick<LayoutItem, 'kind' | 'width' | 'height' | 'depth' | 'hung' | 'array'>): { width: number; height: number; depth: number } {
  const array = arrayOf(i)
  if (!array) return { width: i.width, height: i.height, depth: i.depth }
  const { w, h, d } = arrayShape(array, i.hung)
  return { width: w, height: h, depth: d }
}

/**
 * "6 m by 3.5 m · hung, 4 m up · 420 kg". An array says its boxes first; `angles` adds what each is set to, which is for
 * whoever lays it out and not for a page crew read (ADR 0338: the app says nothing to them of angles).
 */
export function layoutFacts(item: Pick<LayoutItem, 'kind' | 'width' | 'height' | 'depth' | 'up' | 'hung' | 'weightKg'> & Pick<Partial<LayoutItem>, 'array' | 'rise' | 'panelsKg'>, { angles = false } = {}): string[] {
  const array = arrayOf(item)
  const i = { ...item, ...sizeOf(item) }
  const said = array ? arrayFacts(array, i.hung) : []
  const size =
    i.kind === 'screen'
      ? `${metresWords(i.width)} by ${metresWords(i.height)}`
      : i.kind === 'truss'
        ? `${metresWords(i.width)} long`
        : i.kind === 'deck'
          ? `${metresWords(i.width)} by ${metresWords(i.depth)}, ${metresWords(i.height)} high`
          : i.kind === 'seats'
            ? `${metresWords(i.width)} by ${metresWords(i.depth)}${riseOf(item) > 0.005 ? `, the back row ${metresWords(riseOf(item))} higher than the front` : ''}`
            : `${metresWords(i.width)} wide, ${metresWords(i.height)} high, ${metresWords(i.depth)} deep`
  // A hung array is given by its top, which is what's typed; where its lowest point comes is worked out, so it's said with the angles.
  const top = array && i.hung ? i.up + arrayShape(array, true).top : null
  const stands =
    top !== null
      ? `hung, top ${metresWords(top)} up${angles ? `, lowest point ${metresWords(i.up)} up` : ''}`
      : i.hung
        ? `hung, ${metresWords(i.up)} up`
        : i.up > 0.005
          ? `${metresWords(i.up)} off the floor`
          : ''
  // A screen at its panels' weight says so: all of it is more (ADR 0368).
  const hangs = hangingWeight(item)
  const weight = hangs.kg === null ? (i.hung ? 'weight not known' : '') : hangs.panelsAlone ? `at least ${kgWords(hangs.kg)}, ${PANELS_ALONE}` : kgWords(hangs.kg)
  return [...(angles ? said : said.slice(0, 1)), size, stands, weight].filter(Boolean)
}

/** "2 screens, 1 truss": what's laid out, for a line. */
export const layoutInWords = (items: readonly Pick<LayoutItem, 'kind'>[]) => (items.length === 1 ? '1 thing' : `${items.length} things`)

/** A name for a new one: "Screen", then "Screen 2". */
export function nextLayoutName(kind: LayoutKind, items: readonly Pick<LayoutItem, 'name'>[]): string {
  const { one } = LAYOUT_WORDS[kind]
  const base = kind === 'seats' ? 'Seats' : kind === 'other' ? '' : one.charAt(0).toUpperCase() + one.slice(1)
  if (!base) return ''
  const used = items.flatMap((i) => (i.name === base ? [1] : [Number(new RegExp(`^${base} (\\d{1,6})$`, 'i').exec(i.name.trim())?.[1] ?? 0)]))
  const n = Math.max(0, ...used) + 1
  return n === 1 ? base : `${base} ${n}`
}

/** One thing as it's drawn, in metres from the plan's middle: `x` to the audience's right, `z` toward the audience, `up` off the floor. */
export interface LaidOut extends Pick<LayoutItem, 'kind' | 'name' | 'up' | 'turn' | 'hung' | 'weightKg' | 'cols' | 'rows' | 'note'> {
  x: number
  z: number
  w: number
  h: number
  d: number
  /** An array's cabinets, each where it is within the whole: what's drawn in place of a plain stack. */
  parts?: ArrayPart[]
  /** How much higher a block of seats' back row is than its front one, where it rises. `h` is then to the top of the back row. */
  rise?: number
}
export function laidOut(settings: PlanSettings, i: Omit<LayoutItem, 'id' | 'projectId' | 'planId'>): LaidOut {
  const { right, toward } = onFloor(settings, i.at)
  const array = arrayOf(i)
  const shape = array && arrayShape(array, i.hung)
  const rise = riseOf(i)
  return {
    kind: i.kind,
    name: i.name,
    x: right,
    z: toward,
    up: i.up,
    turn: i.turn,
    w: shape ? shape.w : i.width,
    h: shape ? shape.h : i.height + rise,
    d: shape ? shape.d : i.depth,
    hung: i.hung,
    weightKg: i.weightKg,
    cols: i.cols,
    rows: i.rows,
    note: i.note,
    ...(shape ? { parts: shape.parts } : {}),
    ...(rise ? { rise } : {}),
  }
}

/** Line array boxes on a job's quote that aren't in an array yet, one family at a time (ADR 0343). */
export interface OfferedArray {
  box: PaBoxKey
  /** Those not placed, as they're said on the button: "12 J8 and 4 J12". */
  left: string
  /** Whether some of the quote's are placed already, so these are the others. */
  others: boolean
  /** What the form starts with, from the top down, and why that many when it isn't all of them. */
  start: string[]
  why: string
}

const and = (all: readonly string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`)

/**
 * The line array boxes among a quote's kit that aren't in an array yet, a family at a time: from its kit by name and what
 * the job has placed in any of the venue's rooms. A quote's boxes are mostly a left and a right, so the first array of a
 * family starts as half of them where they halve; after that it's whatever is left.
 */
export function arraysToPlace(lines: readonly { name: string; qty: number }[], placed: readonly Pick<LayoutItem, 'kind' | 'array'>[]): OfferedArray[] {
  return paBoxesIn(lines).flatMap((quoted): OfferedArray[] => {
    const { versions } = PA_BOXES[quoted.box]
    const inArrays = new Map<string, number>()
    for (const i of placed) for (const b of arrayOf(i)?.box === quoted.box ? arrayOf(i)!.boxes : []) inArrays.set(b, (inArrays.get(b) ?? 0) + 1)
    const any = [...inArrays.values()].reduce((n, c) => n + c, 0)
    const asked = (name: string) => quoted.counts.find(([v]) => v === name)?.[1] ?? 0
    // By its own kind first. One placed as a kind the quote has fewer of comes off those it doesn't name, then off the rest.
    const left = versions.map((v) => Math.max(0, asked(v.name) - (inArrays.get(v.name) ?? 0)))
    let over = versions.reduce((n, v) => n + Math.max(0, (inArrays.get(v.name) ?? 0) - asked(v.name)), 0)
    const unsaid = Math.max(0, quoted.unsaid - over)
    over = Math.max(0, over - quoted.unsaid)
    for (let i = left.length - 1; i >= 0 && over > 0; i--) {
      const off = Math.min(left[i]!, over)
      left[i]! -= off
      over -= off
    }
    const total = left.reduce((n, c) => n + c, 0) + unsaid
    if (!total) return []
    const all = and([...versions.flatMap((v, i) => (left[i] ? [`${left[i]} ${v.name}`] : [])), ...(unsaid ? [`${unsaid} ${boxSaid(quoted.box)}`] : [])])
    // One side of two: only of a quote none of which is placed, and only where every kind halves.
    const halves = !any && total > 1 && [...left, unsaid].every((c) => c % 2 === 0)
    const share = (c: number) => (halves ? c / 2 : c)
    // Boxes the quote doesn't name start as the family's first. It starts hung, so it's held to what may hang in one array.
    const most = mostBoxes(quoted.box, true)
    const start = versions.flatMap((v, i) => Array<string>(share(left[i]!) + (i ? 0 : share(unsaid))).fill(v.name)).slice(0, most)
    const why = [
      start.length < share(total)
        ? `It starts with ${start.length}, the most that hang in one array here, of the quote's ${all}.`
        : halves
          ? `It starts as half of the quote's ${all}, as one side of a left and a right. Change how many if that isn't it.`
          : '',
      unsaid && versions[1] ? `The quote doesn't say which are ${versions.map((v) => v.name).join(' and which ')}: set that here.` : '',
    ]
      .filter(Boolean)
      .join(' ')
    return [{ box: quoted.box, left: all, others: any > 0, start, why }]
  })
}

