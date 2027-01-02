import { z } from 'zod'
import { HOLDING, type OfferStatus } from './crew.ts'
import { kgWords } from './load.ts'
import { MOST_IN_AN_ARRAY, PA_BOX_KEYS, PA_BOXES, anglesInWords, boxSaid, makerSaid, type PaBoxKey } from './pa-arrays.ts'
import { needed, text, wrongType } from './plain.ts'

/**
 * A job's fly sheets (ADR 0390): what the crew flying a PA hang work from, one a hang, as "Main left". Every box from the
 * top down with the angle it's set to, the frame, how high it goes and the points it hangs from, typed in from the design
 * the maker's own software made (ArrayCalc, Soundvision) and checked against it by whoever issues it.
 *
 * Nothing here is worked out. An angle, a load or a height is what the design says, as someone typed it; one that wasn't
 * given is said as not given, and never filled in from our own array calculator. A tick says a line has been done, so two
 * people on a hang know where they are; it isn't a sign-off, and the sheet says who still checks the hang.
 *
 * What's being typed is the office's until it's issued, with a name on it. Issued again it's the next version: each line
 * that changed says what it was, and a tick made before the change no longer counts.
 */

export interface FlyPoint {
  /** What it's called on the design: "Front", "L1". */
  name: string
  /** What the design puts on it, in kilos; null when not given. */
  loadKg: number | null
}

/** What a sheet says, as it's typed in. */
export interface FlyContent {
  /** Which hang: "Main left". */
  name: string
  /** The design it was typed from: "Rigging plot v3, 30 December". */
  design: string
  box: PaBoxKey
  /** Each box from the top down, by which of the family it is: "J8". */
  boxes: string[]
  /** The angle at each joint from the top down; null where not typed yet. None where the boxes set it themselves. */
  splays: (number | null)[]
  /** Which frame, and the hole or pin it hangs by. */
  frame: string
  /** How far the frame is tipped down at the front, in degrees; up is less than 0. */
  frameAngle: number | null
  /** How high the top and the bottom of the hang go, in metres, as the design measures them. */
  top: number | null
  bottom: number | null
  /** All of it, as the design has it. */
  weightKg: number | null
  points: FlyPoint[]
  note: string
}

/** One line of a sheet. */
export interface FlyRow {
  /** Which line it is, whatever it says: "frame", "b4", "top". */
  key: string
  /** "Box 4". */
  label: string
  /** What's there: "J8". */
  what: string
  /** The number it's set to, with its unit; null where the design's wasn't given. Empty where there's none to give. */
  value: string | null
  /** Whether it's something done and ticked, rather than read. */
  tick: boolean
  /** The version it last changed in: 1 for one that never has. */
  since: number
  /** What it said before that. */
  was?: string
}

/** A sheet as it was issued: what the crew see. */
export interface FlyIssue {
  version: number
  at: string
  /** Who checked it against the design and issued it. */
  by: string | null
  sheet: FlyContent
  rows: FlyRow[]
  /** What this version changed from the one before, a line each. */
  changes: string[]
}

/** That a line was ticked, or the tick taken off: the latest said of it. */
export interface FlyTick {
  row: string
  on: boolean
  /** The version in front of whoever ticked it. */
  version: number
  by: string | null
  at: string
}
/** The latest version someone has opened. */
export interface FlyOpened {
  personId: string
  version: number
  at: string
}

export interface FlySheet extends FlyContent {
  id: string
  jobId: string
  /** How many times what's typed has been saved, so that what's issued is what was checked. */
  rev: number
  issued: FlyIssue | null
  ticks: FlyTick[]
  opened: FlyOpened[]
}

export interface FlySheetEntities {
  flySheet: FlySheet
}
export const FLY_SHEET_ENTITY_NAMES = ['flySheet'] as const

const id = z.string().min(1).max(64)
const number = (min: number, max: number, said: string) => z.number(wrongType(said)).min(min, said).max(max, said).nullable()
const at = z.string().datetime({ offset: true })

export const MOST_FLY_POINTS = 12
export const MOST_FLY_SHEETS = 24
const content = {
  name: needed(60, 'The name', 'A name'),
  design: text(200, 'The design it is from'),
  box: z.enum(PA_BOX_KEYS),
  boxes: z
    .array(z.string().max(20))
    .min(1, 'A hang has at least one box.')
    .max(MOST_IN_AN_ARRAY, `A hang can have up to ${MOST_IN_AN_ARRAY} boxes here.`),
  splays: z.array(z.number(wrongType('An angle is a number of degrees.')).nullable()).max(MOST_IN_AN_ARRAY - 1),
  frame: text(120, 'The frame'),
  frameAngle: number(-45, 45, 'The frame angle is a number of degrees, up to 45 either way.'),
  top: number(-50, 200, 'The top height is a number of metres up to 200.'),
  bottom: number(-50, 200, 'The bottom height is a number of metres up to 200.'),
  weightKg: number(0.1, 100_000, 'The total weight is a number of kilos up to 100,000.'),
  points: z
    .array(z.object({ name: needed(40, "A point's name", 'A name for each point'), loadKg: number(0, 100_000, 'The load on a point is a number of kilos up to 100,000.') }))
    .max(MOST_FLY_POINTS, `A hang can have up to ${MOST_FLY_POINTS} points.`),
  note: text(1000, 'The note'),
}

export const flySheetCommandSchemas = {
  /** What a sheet says, new or changed in full. Crew see none of it until it's issued. */
  'flySheet.save': z.object({ id, jobId: id, ...content }).superRefine((s, ctx) => {
    for (const message of flyFaults(s)) ctx.addIssue({ code: 'custom', message })
  }),
  /** The sheet put in front of the crew, by someone who has checked it against the design. `rev` is what they checked. */
  'flySheet.issue': z.object({
    id,
    rev: z.number().int().min(1),
    checked: z.literal(true, { message: 'Say that every number has been checked against the design first.' }),
    /** Who is issuing it, with sign-in off; signed in, the server goes by the account. */
    by: id.nullable().optional(),
  }),
  'flySheet.remove': z.object({ id }),
  /** A line ticked as done, or the tick taken off. */
  'flySheet.tick': z.object({ id, row: z.string().min(1).max(20), on: z.boolean(), version: z.number().int().min(1), by: id.nullable().optional(), at }),
  /** That someone has the version in front of them. */
  'flySheet.open': z.object({ id, version: z.number().int().min(1), by: id.nullable().optional(), at }),
} as const

export const FLY_GONE = "That fly sheet isn't there any more."
export const FLY_MOVED_ON = 'Someone changed this sheet since you checked it. Look at it again, then issue it.'
export const FLY_NO_NAME = "A fly sheet goes out with a name on it, and you aren't on the Crew tab yet. Add yourself there first."
export const FLY_SAME = 'Nothing has changed since it was last issued.'
export const FLY_TOO_MANY = `A job can have up to ${MOST_FLY_SHEETS} fly sheets.`
/** Said on every sheet, wherever it's read. */
export const FLY_NOT_A_SIGN_OFF = "Ticks show what's done, so nobody does it twice. They don't sign the hang off: whoever is responsible for the rigging still checks it before it goes up."

const degrees = (n: number) => `${n.toLocaleString('en-IE', { maximumFractionDigits: 2 })}°`
const metres = (n: number) => `${n.toLocaleString('en-IE', { maximumFractionDigits: 2 })} m`
const kilos = (n: number) => (Number.isInteger(n) ? kgWords(n) : `${n.toLocaleString('en-IE', { maximumFractionDigits: 1 })} kg`)
/** "2.5° down", "Level", "1° up": a frame's angle with the way it's tipped always said, as software differs on the sign. */
export const frameAngleSaid = (n: number) => (n === 0 ? 'Level' : `${degrees(Math.abs(n))} ${n > 0 ? 'down' : 'up'}`)

/** What stops a hang being one its boxes can make, each in words. */
export function flyFaults(s: Pick<FlyContent, 'box' | 'boxes' | 'splays'>): string[] {
  const box = PA_BOXES[s.box]
  const said: string[] = []
  const stray = s.boxes.find((b) => !box.versions.some((v) => v.name === b))
  if (stray !== undefined) said.push(`${stray || 'That'} isn't one of ${box.name}.`)
  if (!box.angles) {
    if (s.splays.length) said.push(`${boxSaid(s.box)} boxes set their own angles, so none are given.`)
    return said
  }
  if (s.splays.length !== s.boxes.length - 1) said.push(`${s.boxes.length} boxes have ${s.boxes.length - 1} joints between them, and ${s.splays.length} angles were given.`)
  const off = s.splays.find((a) => a !== null && !box.angles!.includes(a))
  if (off != null) said.push(`A ${boxSaid(s.box)} joint doesn't set to ${degrees(off)}. It sets to ${anglesInWords(box.angles)}.`)
  return said
}

/** What a sheet can't be issued without, in words: without these it isn't one to fly from. */
export function neededToIssue(s: FlyContent): string[] {
  const empty = s.splays.flatMap((a, i) => (a === null ? [i + 2] : []))
  return [
    ...(s.design.trim() ? [] : ['which design it was typed from']),
    ...(empty.length ? [`the angle of ${empty.length === 1 ? 'box' : 'boxes'} ${empty.join(', ')}`] : []),
  ]
}
/** What the design gives that hasn't been typed: crew read each as not given, so it's said to whoever issues it. */
export function notGiven(s: FlyContent): string[] {
  return rowsOf(s).flatMap((r) => (r.value === null && !/^b\d/.test(r.key) ? [r.label.toLowerCase()] : []))
}
export const NOT_GIVEN = 'Not given'

type Said = Pick<FlyRow, 'key' | 'label' | 'what' | 'value' | 'tick'>
/** A sheet's lines, in the order a hang is built: what it's from, the frame, each box from the top down, how high, and its points. */
export function rowsOf(s: FlyContent): Said[] {
  const sets = !!PA_BOXES[s.box].angles
  return [
    { key: 'frame', label: 'Frame angle', what: s.frame.trim(), value: s.frameAngle === null ? null : frameAngleSaid(s.frameAngle), tick: true },
    ...s.boxes.map((name, i): Said => {
      const a = s.splays[i - 1]
      return { key: `b${i + 1}`, label: `Box ${i + 1}`, what: name, value: i === 0 || !sets ? '' : a == null ? null : degrees(a), tick: true }
    }),
    { key: 'top', label: 'Top height', what: '', value: s.top === null ? null : metres(s.top), tick: true },
    { key: 'bottom', label: 'Bottom height', what: '', value: s.bottom === null ? null : metres(s.bottom), tick: true },
    { key: 'weight', label: 'Total weight', what: '', value: s.weightKg === null ? null : kilos(s.weightKg), tick: false },
    ...s.points.map((p, i): Said => ({ key: `p${i + 1}`, label: `Point ${i + 1}`, what: p.name, value: p.loadKg === null ? null : kilos(p.loadKg), tick: false })),
  ]
}

/** What a line said, and only as much of it as differs from what it says now. */
function wasSaid(old: Said, now: Said): string {
  const value = old.value === null ? NOT_GIVEN.toLowerCase() : old.value
  if (old.what === now.what) return value
  return old.value === now.value ? old.what || 'nothing' : [old.what, value].filter(Boolean).join(', ')
}
const nowSaid = (now: Said, old: Said): string => wasSaid(now, old)

/** The lines of the version being issued, each with when it last changed and what it was, and what changed since the last. */
export function issuedRows(s: FlyContent, before: Pick<FlyIssue, 'version' | 'sheet' | 'rows'> | null): { version: number; rows: FlyRow[]; changes: string[] } {
  const now = rowsOf(s)
  if (!before) return { version: 1, rows: now.map((r) => ({ ...r, since: 1 })), changes: [] }
  const version = before.version + 1
  const old = new Map(before.rows.map((r) => [r.key, r]))
  const changes: string[] = []
  if (before.sheet.name !== s.name) changes.push(`Called ${s.name}, was ${before.sheet.name}`)
  if (before.sheet.design !== s.design) changes.push(`From ${s.design}, was ${before.sheet.design}`)
  const rows = now.map((r): FlyRow => {
    const b = old.get(r.key)
    if (!b) {
      changes.push(`${r.label} added${r.what || r.value ? `: ${[r.what, r.value].filter(Boolean).join(', ')}` : ''}`)
      return { ...r, since: version, was: 'not there' }
    }
    if (b.what === r.what && b.value === r.value) {
      // The joint is undone to change the box above it, so a tick on this one no longer stands, whatever it says.
      const n = Number(/^b(\d+)$/.exec(r.key)?.[1] ?? 0)
      const [over, wasOver] = [s.boxes[n - 2], before.sheet.boxes[n - 2]]
      if (n > 1 && over !== wasOver) return { ...r, since: version, was: `under a ${wasOver}` }
      return { ...r, since: b.since, ...(b.was === undefined ? {} : { was: b.was }) }
    }
    changes.push(`${r.label}: ${nowSaid(r, b)}, was ${wasSaid(b, r)}`)
    return { ...r, since: version, was: wasSaid(b, r) }
  })
  for (const b of before.rows) if (!now.some((r) => r.key === b.key)) changes.push(`${b.label} taken out`)
  if (before.sheet.note !== s.note) changes.push('The note')
  return { version, rows, changes }
}

/** What a sheet says, apart from everything else known of it. */
export const contentOf = (s: FlyContent): FlyContent => ({
  name: s.name,
  design: s.design,
  box: s.box,
  boxes: s.boxes,
  splays: s.splays,
  frame: s.frame,
  frameAngle: s.frameAngle,
  top: s.top,
  bottom: s.bottom,
  weightKg: s.weightKg,
  points: s.points.map((p) => ({ name: p.name, loadKg: p.loadKg })),
  note: s.note,
})
/** Whether what's typed is what the crew have: false while there's something to issue. */
export const asIssued = (s: FlySheet) => !!s.issued && JSON.stringify(contentOf(s)) === JSON.stringify(contentOf(s.issued.sheet))

/** The ticks that count, by line: on, and made since the line last changed. */
export function ticksThatCount(issue: Pick<FlyIssue, 'rows'>, ticks: readonly FlyTick[]): Map<string, FlyTick> {
  const since = new Map(issue.rows.map((r) => [r.key, r.tick ? r.since : Infinity]))
  return new Map(ticks.flatMap((t) => (t.on && t.version >= (since.get(t.row) ?? Infinity) ? [[t.row, t]] : [])))
}
/** Whether a tick is to be kept: on a line that's there, made on what it says now, and no older than the one there. */
export function takesTick(issue: FlyIssue, had: FlyTick | undefined, t: Omit<FlyTick, 'by'>): boolean {
  const row = issue.rows.find((r) => r.key === t.row)
  return !!row?.tick && t.version >= row.since && t.version <= issue.version && !(had && had.version >= row.since && Date.parse(had.at) > Date.parse(t.at))
}
export const toTick = (issue: Pick<FlyIssue, 'rows'>) => issue.rows.filter((r) => r.tick).length

/** The same hang for the other side, to be named, checked and issued on its own. */
export const copied = (s: FlyContent, name: string): FlyContent => ({ ...contentOf(s), name })
/** "Main left" to "Main right", or the name with "copy" where it doesn't say a side. */
export function otherSide(name: string): string {
  const swap: Record<string, string> = { left: 'right', right: 'left' }
  const swapped = name.replace(/\b(left|right)\b/gi, (w) => {
    const to = swap[w.toLowerCase()]!
    return w === w.toUpperCase() ? to.toUpperCase() : w[0] === w[0]!.toUpperCase() ? to[0]!.toUpperCase() + to.slice(1) : to
  })
  return swapped === name ? `${name.slice(0, 55)} copy` : swapped
}

/** A sheet as someone who doesn't read what's still being typed is sent it: what was issued, or nothing. */
export const sheetForCrew = (s: FlySheet): FlySheet | undefined => (s.issued ? { ...s, ...contentOf(s.issued.sheet), rev: 0, opened: [] } : undefined)

/**
 * Who a job's fly sheets are for, of the people booked on it: those on its audio calls, or everyone where no call says audio.
 * Each once, in the order they were asked.
 */
export function flyReaders(calls: readonly { status: string; department?: string | null | undefined; offers: readonly { personId: string; status: string }[] }[]): string[] {
  const open = calls.filter((c) => c.status === 'open')
  const audio = open.filter((c) => c.department === 'audio')
  return [...new Set((audio.length ? audio : open).flatMap((c) => c.offers.flatMap((o) => (HOLDING.includes(o.status as OfferStatus) ? [o.personId] : []))))]
}
/** Of them, who hasn't had the version that's out in front of them. */
export const notOpened = (s: Pick<FlySheet, 'issued' | 'opened'>, readers: readonly string[]): string[] =>
  s.issued ? readers.filter((id) => !s.opened.some((o) => o.personId === id && o.version >= s.issued!.version)) : []

/** The newest rigging plot on a job, by when its file last changed: what a sheet is typed from, and what may have moved on since. */
export function newestPlot<T extends { kind: string; title: string; addedAt?: string; file: { at: string } | null }>(docs: readonly T[]): { plot: T; at: string } | undefined {
  return docs
    .flatMap((plot) => (plot.kind === 'rigging' && (plot.file?.at ?? plot.addedAt) ? [{ plot, at: (plot.file?.at ?? plot.addedAt)! }] : []))
    .sort((a, b) => b.at.localeCompare(a.at))[0]
}

/** "12 d&b J8 and J12": the boxes in a few words. */
export const hangInWords = (s: Pick<FlyContent, 'box' | 'boxes'>) => `${s.boxes.length} ${makerSaid(s.box)} ${[...new Set(s.boxes)].join(' and ')}`

/** By name as a person counts, ending on the id so two devices agree. */
export const bySheetName = (a: FlySheet, b: FlySheet) => a.name.localeCompare(b.name, 'en-IE', { numeric: true }) || a.id.localeCompare(b.id)
