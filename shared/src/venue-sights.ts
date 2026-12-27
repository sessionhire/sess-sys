import { z } from 'zod'
import { needed, text, wrongType } from './plain.ts'
import type { PlanPoint } from './venue-marks.ts'

/**
 * What a venue looks like, kept on its 3D plan (ADR 0337): 360 photos, each taken from one spot, and scans of how it
 * looks (Gaussian splats). Each is a file with its place on the plan. They're to look at: nothing is measured from them,
 * and the plan stays what kit is placed in.
 *
 * A place is kept as a mark's is (ADR 0325), in the drawing's own units with which drawing it was put on.
 */

export const VENUE_SIGHT_KINDS = ['photo', 'scan'] as const
export type VenueSightKind = (typeof VENUE_SIGHT_KINDS)[number]
export const VENUE_SIGHT_WORDS: Record<VenueSightKind, { one: string; many: string; heading: string; name: string }> = {
  photo: { one: '360 photo', many: '360 photos', heading: 'Look round from', name: 'Spot' },
  scan: { one: 'scan of how it looks', many: 'scans of how it looks', heading: 'As it looks', name: 'As it looks' },
}

export interface VenueSight {
  id: string
  /** The 3D plan it's on. */
  planId: string
  kind: VenueSightKind
  name: string
  /** Where a photo was taken from, or a scan's own middle. */
  at: PlanPoint
  /** How far over the plan's floor, in metres: the camera, or a scan's own floor. */
  up: number
  /** Degrees anticlockwise from above: from the middle of a photo facing the stage, or a scan as it came. */
  turn: number
  /** How many times bigger than its file a scan is; a photo has none. */
  size: number
  note: string
  /** The drawing it was put on (`drawingOf`). */
  drawing: string
  bytes: number
  /** When its file was put there. */
  fileAt: string
}

export interface VenueSightEntities {
  venueSight: VenueSight
}
export const VENUE_SIGHT_ENTITY_NAMES = ['venueSight'] as const

const id = z.string().min(1).max(64)
const coordinate = z.number().min(-1e12).max(1e12)
const number = (min: number, max: number, what: string) => z.number(wrongType(what)).min(min, what).max(max, what)

const fields = {
  id,
  planId: id,
  name: needed(60, 'The name', 'A name'),
  at: z.tuple([coordinate, coordinate]),
  up: number(-50, 200, 'How far off the floor is a number of metres, up to 200.'),
  turn: number(-360, 360, 'The turn is a number of degrees, up to 360.'),
  size: number(0.001, 1000, 'The size is a number, such as 1 or 1.05.'),
  note: text(500, 'The note'),
  drawing: z.string().min(1).max(300),
}

/** A new one, which comes with its file. */
export const venueSightDetails = z.object({ ...fields, kind: z.enum(VENUE_SIGHT_KINDS) })
export type VenueSightDetails = z.infer<typeof venueSightDetails>

export const venueSightCommandSchemas = {
  /** Its name and place changed. Its file and what it is never are: another is added instead. */
  'venueSight.save': z.object(fields),
  'venueSight.remove': z.object({ id, planId: id }),
} as const

/** What the server records one added as: not a command, as it carries the file. */
export const VENUE_SIGHT_FILE_ACTION = 'venueSight.file'
/** A plan's can each be large, and are all asked for one by one. */
export const MOST_SIGHTS = 60
export const MAX_SIGHT_BYTES = 24 * 1024 * 1024
export const SIGHT_TOO_BIG = 'That comes to more than 24 MB, the most one of these can be.'
export const NOT_A_SIGHT = "That isn't a 360 photo or a scan this app made ready. Add it from the plan in 3D."

/** How a scan made ready by the app starts (web/src/jobs/splat.ts). A photo is a JPEG. */
export const SPLAT_HEAD = 'SHSPLAT1'
export function sightKindOf(head: Uint8Array): VenueSightKind | undefined {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'photo'
  return String.fromCharCode(...head.subarray(0, SPLAT_HEAD.length)) === SPLAT_HEAD ? 'scan' : undefined
}

export const bySight = (a: Pick<VenueSight, 'kind' | 'name' | 'id'>, b: Pick<VenueSight, 'kind' | 'name' | 'id'>) =>
  VENUE_SIGHT_KINDS.indexOf(a.kind) - VENUE_SIGHT_KINDS.indexOf(b.kind) || a.name.localeCompare(b.name, 'en-IE', { numeric: true }) || a.id.localeCompare(b.id)

/** "3 360 photos" reads badly, so the count is a word where it runs into one. */
export const sightsInWords = (all: readonly Pick<VenueSight, 'kind'>[]) =>
  VENUE_SIGHT_KINDS.flatMap((k) => {
    const n = all.filter((s) => s.kind === k).length
    return n ? [n === 1 ? `a ${VENUE_SIGHT_WORDS[k].one}` : k === 'photo' ? `360 photos from ${n} spots` : `${n} ${VENUE_SIGHT_WORDS[k].many}`] : []
  }).join(' and ')

/** The next name: "Spot 3" after "Spot 2". */
export function nextSightName(kind: VenueSightKind, all: readonly Pick<VenueSight, 'kind' | 'name'>[]): string {
  const { name } = VENUE_SIGHT_WORDS[kind]
  const used = all.filter((s) => s.kind === kind)
  if (kind === 'scan' && !used.length) return name
  const highest = Math.max(0, ...used.map((s) => Number(new RegExp(`^${name}(?: (\\d{1,6}))?$`, 'i').exec(s.name.trim())?.[1] ?? 0)), kind === 'scan' ? 1 : 0)
  return `${name} ${highest + 1}`
}

/** Said wherever one is looked at. */
export const SIGHT_IS_TO_LOOK_AT = 'This is how it looked when it was taken. Measure from the plan, not from this.'
