import { z } from 'zod'
import { kgWords } from './load.ts'
import { needed, text, whole, wrongType } from './plain.ts'

/**
 * Marks on a venue's 3D plan (ADR 0325): where its rigging points are and what each holds, its power, its doors and the
 * way in, marked once and there for every later job. Each is a record of its own on the plan, never part of the venue
 * file, so the drawing can be put right or replaced without losing them, and they're read with no signal.
 *
 * A mark's place is kept in the drawing's own units, on its floor, so a plan put to its right size carries its marks
 * with it. Heights, widths and loads are the real ones, in metres and kilos, however the plan is drawn. `drawing` says
 * which drawing it was marked on: on another, its place is to be checked.
 *
 * What a point holds is only ever what someone typed. Nothing here works one out, and one not known is said as that.
 */

export const VENUE_MARK_KINDS = ['rigging', 'power', 'door', 'route'] as const
export type VenueMarkKind = (typeof VENUE_MARK_KINDS)[number]

/** Each kind in words: one of them, several, and the letter a new one's name starts with. */
export const VENUE_MARK_WORDS: Record<VenueMarkKind, { one: string; many: string; heading: string; letter: string }> = {
  rigging: { one: 'rigging point', many: 'rigging points', heading: 'Rigging points', letter: 'R' },
  power: { one: 'power supply', many: 'power supplies', heading: 'Power', letter: 'P' },
  door: { one: 'door', many: 'doors', heading: 'Doors', letter: 'D' },
  route: { one: 'load-in route', many: 'load-in routes', heading: 'Load-in routes', letter: 'L' },
}

/** By kind, then name as a person counts: R2 before R10. Ends on the id, so two devices agree. */
export const byKindAndName = (a: VenueMark, b: VenueMark) =>
  VENUE_MARK_KINDS.indexOf(a.kind) - VENUE_MARK_KINDS.indexOf(b.kind) || a.name.localeCompare(b.name, 'en-IE', { numeric: true }) || a.id.localeCompare(b.id)

/** A place on the plan's floor, in the drawing's own units: across it, then up the page. */
export type PlanPoint = [number, number]

export interface VenueMark {
  id: string
  /** The 3D plan it's on: a venue's document (ADR 0311). */
  planId: string
  kind: VenueMarkKind
  /** What it's called there: "R1", or the venue's own name for it. */
  name: string
  /** Where it is; a route's points in order, from the way in. */
  points: PlanPoint[]
  /** A rigging point's height over the plan's floor, in metres; null when not known. */
  height: number | null
  /** The most a rigging point holds, in kilos, as the venue gives it; null when not known. */
  loadKg: number | null
  /** Where that figure is from: "House rigging plan, March 2026". */
  source: string
  /** What a power supply gives: "63 A three-phase". */
  supply: string
  /** A door's opening, in metres. */
  width: number | null
  high: number | null
  note: string
  /** The drawing it was marked on (`drawingOf`). */
  drawing: string
}

export interface VenueMarkEntities {
  venueMark: VenueMark
}
export const VENUE_MARK_ENTITY_NAMES = ['venueMark'] as const

const id = z.string().min(1).max(64)
const coordinate = z.number().min(-1e12).max(1e12)
const metres = (min: number, max: number, what: string) => {
  const said = `${what} is a number of metres${min > 0 ? ' over 0,' : ''} up to ${max}.`
  return z.number(wrongType(said)).min(min, said).max(max, said).nullable()
}

export const MOST_POINTS = 100
export const MOST_LOAD_KG = 100_000
export const MARK_NOT_PLACED = 'Say where it is first: tap the plan, or type how far it is from the middle.'
export const ROUTE_TOO_SHORT = 'A route needs at least two points: tap where it starts, then each turn, then where it ends.'
export const NOT_ON_A_PLAN = "That 3D plan isn't there any more."

export const venueMarkCommandSchemas = {
  /** A mark added, or changed in full. */
  'venueMark.save': z
    .object({
      id,
      planId: id,
      kind: z.enum(VENUE_MARK_KINDS),
      name: needed(40, 'The name', 'A name'),
      points: z.array(z.tuple([coordinate, coordinate])).min(1, MARK_NOT_PLACED).max(MOST_POINTS, `A route can have up to ${MOST_POINTS} points.`),
      height: metres(0, 200, 'The height'),
      loadKg: whole(1, MOST_LOAD_KG, 'The most it holds, in kilos,').nullable(),
      source: text(120, 'Where the figure is from'),
      supply: text(80, 'What it gives'),
      width: metres(0.01, 100, 'The width'),
      high: metres(0.01, 100, 'The height of the opening'),
      note: text(500, 'The note'),
      drawing: z.string().min(1).max(300),
    })
    .refine((m) => m.kind !== 'route' || m.points.length > 1, { message: ROUTE_TOO_SHORT, path: ['points'] })
    .refine((m) => m.kind === 'route' || m.points.length === 1, { message: 'Only a route has more than one place.', path: ['points'] }),
  /** Taken off the plan it's named with, which is what the history says it by. */
  'venueMark.remove': z.object({ id, planId: id }),
} as const

/** What of a plan's settings its marks need: the venue file's own (web/src/venue/types.ts). */
export interface PlanSettings {
  id: string
  kind: 'plan' | 'model'
  metresPerUnit: number
  origin: [number, number]
  zUp: boolean
}

/** Which drawing a plan is, and for a model which way up: what a mark's place depends on, and a new size doesn't change. */
export const drawingOf = (p: Pick<PlanSettings, 'id' | 'kind' | 'zUp'>) => `${p.id.slice(0, 200)}${p.kind === 'model' && p.zUp ? ':upright' : ''}`

/** A model is drawn round its own middle, whatever its file says its origin is. */
const middleOf = (p: PlanSettings): PlanPoint => (p.kind === 'model' ? [0, 0] : p.origin)

/** Metres from the middle of the plan as it's seen: to the audience's right, and toward the audience. */
export interface OnFloor {
  right: number
  toward: number
}
export function onFloor(p: PlanSettings, [x, y]: PlanPoint): OnFloor {
  const [ox, oy] = middleOf(p)
  return { right: (x - ox) * p.metresPerUnit, toward: -(y - oy) * p.metresPerUnit }
}
export function onPlan(p: PlanSettings, { right, toward }: OnFloor): PlanPoint {
  const [ox, oy] = middleOf(p)
  return [right / p.metresPerUnit + ox, -toward / p.metresPerUnit + oy]
}

/** A name for a new mark: the kind's letter and one more than the highest there, so a name isn't used again for another. */
export function nextMarkName(kind: VenueMarkKind, marks: readonly Pick<VenueMark, 'kind' | 'name'>[]): string {
  const { letter } = VENUE_MARK_WORDS[kind]
  const used = marks.flatMap((m) => (m.kind === kind ? [Number(new RegExp(`^${letter}(\\d{1,6})$`, 'i').exec(m.name.trim())?.[1] ?? 0)] : []))
  return `${letter}${Math.max(0, ...used) + 1}`
}

/**
 * What a drawing's layer offers as marks (ADR 0325, point 9): a layer named for rigging points, power or doors, and where each
 * symbol on it is, in the drawing's own units. Found by the shared venue code (`marksOnLayers`). It is a place and no more.
 */
export interface LayerOffer {
  layer: string
  kind: Exclude<VenueMarkKind, 'route'>
  at: PlanPoint[]
}

/** Metres: a mark this near a symbol is that symbol's mark. */
const SAME_PLACE = 0.5

/**
 * The layers still on offer: those with no mark of their kind on any of their symbols. Once one has, the layer has been taken up
 * or marked by hand, so it isn't offered again, and a mark removed on purpose doesn't bring the offer back.
 */
export function layersToMark(offers: readonly LayerOffer[], marks: readonly Pick<VenueMark, 'kind' | 'points'>[], settings: Pick<PlanSettings, 'metresPerUnit'>): LayerOffer[] {
  const near = SAME_PLACE / settings.metresPerUnit
  return offers.filter((o) => !marks.some((m) => m.kind === o.kind && m.points.some(([x, y]) => o.at.some(([ox, oy]) => Math.hypot(x - ox, y - oy) <= near))))
}

/** A layer's name as it's said in a line: short enough to read, and never the whole of a very long one. */
const layerName = (layer: string) => (layer.trim().length > 40 ? `${layer.trim().slice(0, 39)}…` : layer.trim())
const countOf = (o: LayerOffer) => `${o.at.length} ${o.at.length === 1 ? VENUE_MARK_WORDS[o.kind].one : VENUE_MARK_WORDS[o.kind].many}`

/** The button that takes an offer up. */
export const layerOfferWords = (o: LayerOffer) => `Add ${countOf(o)} from ${layerName(o.layer)}`
/** Said where a drawing has just been added, of each layer on offer. */
export const layerOfferNote = (o: LayerOffer) => `Its layer ${layerName(o.layer)} has ${o.at.length === 1 ? '1 symbol' : `${o.at.length} symbols`} on it. Open the plan to add ${o.at.length === 1 ? 'it as a' : 'them as'} ${o.at.length === 1 ? VENUE_MARK_WORDS[o.kind].one : VENUE_MARK_WORDS[o.kind].many}.`
/** Said once they're on, with what a drawing can't say of them. */
const NOT_SAID: Record<LayerOffer['kind'], string> = {
  rigging: 'The drawing says where they are, not how high or what they hold: type those in as you learn them.',
  power: "The drawing says where they are, not what they give: type that in as you learn it.",
  door: 'The drawing says where they are, not how wide they open: type that in as you learn it.',
}
export const layerOfferTaken = (o: LayerOffer) => `${countOf(o)} from ${layerName(o.layer)} ${o.at.length === 1 ? 'is' : 'are'} on the plan. ${NOT_SAID[o.kind]}`

/**
 * A mark's note as crew read it. One taken from a drawing's layer starts with which layer it came from: the office's working
 * note, which says nothing to someone standing at a rigging point (audit of 1 January 2027). That sentence is left off for
 * them, and anything typed after it is kept.
 */
export const noteForCrew = (note: string) => note.trim().replace(/^From the drawing's layer [^\n]*?\.(?:\s+|$)/, '')

/** The marks an offer makes: named on from the ones there, each where its symbol is, with nothing said that the drawing doesn't. */
export function marksFromLayer(o: LayerOffer, plan: { planId: string; drawing: string }, marks: readonly Pick<VenueMark, 'kind' | 'name'>[], ids: readonly string[]): VenueMark[] {
  const named = [...marks]
  return o.at.slice(0, ids.length).map((at, i) => {
    const name = nextMarkName(o.kind, named)
    named.push({ kind: o.kind, name })
    return { id: ids[i]!, planId: plan.planId, kind: o.kind, name, points: [at], height: null, loadKg: null, source: '', supply: '', width: null, high: null, note: `From the drawing's layer ${o.layer.trim().slice(0, 200)}.`, drawing: plan.drawing }
  })
}

const metresWords = (n: number) => `${n.toLocaleString('en-IE', { maximumFractionDigits: 2 })} m`

/** What a rigging point holds, in words; one not known is said, never left out. */
export const loadWords = (m: Pick<VenueMark, 'loadKg'>) => (m.loadKg === null ? 'load limit not known' : `holds up to ${kgWords(m.loadKg)}`)

/** What there is to know of a mark, in words, its note apart. */
export function markFacts(m: VenueMark): string[] {
  const said = (() => {
    switch (m.kind) {
      case 'rigging':
        return [loadWords(m), m.height === null ? 'height not known' : `${metresWords(m.height)} up`, m.loadKg !== null && m.source && `from ${m.source}`]
      case 'power':
        return [m.supply || 'supply not known']
      case 'door':
        return [m.width !== null && `${metresWords(m.width)} wide`, m.high !== null && `${metresWords(m.high)} high`]
      case 'route':
        return []
    }
  })()
  return said.filter((s): s is string => !!s)
}

/** "4 rigging points, 1 door": what's marked, kind by kind. */
export const marksInWords = (marks: readonly Pick<VenueMark, 'kind'>[]) =>
  VENUE_MARK_KINDS.flatMap((k) => {
    const n = marks.filter((m) => m.kind === k).length
    return n ? [`${n} ${n === 1 ? VENUE_MARK_WORDS[k].one : VENUE_MARK_WORDS[k].many}`] : []
  }).join(', ')

/** Said wherever load limits are read, and to crew most of all (ADR 0330). */
export const LOADS_AS_TYPED = 'Load limits are as they were typed in here. Check them with the venue before anything is hung.'

/** That the drawing isn't the one these were marked on, of all a plan's marks. */
export const drawingChanged = (moved: readonly Pick<VenueMark, 'name'>[], marks: readonly unknown[]) =>
  `The drawing has changed since ${moved.length === marks.length ? 'these were' : `${moved.map((m) => m.name).join(', ')} ${moved.length === 1 ? 'was' : 'were'}`} marked.`
export const MAY_BE_MOVED = 'They may not be where they are shown: ask before relying on one.'
