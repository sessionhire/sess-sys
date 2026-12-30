import { PA_BOXES, upOrDown } from './pa-arrays.ts'
import { aimsClear, bandSaid, spread, type AimsClear, type AnglesFound, type Heard, type HeardBlock, type PlacedArray, type SeatBlock } from './pa-sound.ts'
import { SEATED_HEAD } from './seats.ts'
import type { SoundGroup, SoundOf } from './venue-checks.ts'

/**
 * What the seats hear from a job's line arrays, and the angles worked out for one (ADR 0344), in words. Every figure
 * the map on the plan shows is said here too, so it's read with no colour and no 3D. The sums are in pa-sound.ts.
 */

const and = (all: readonly string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`)
/** How far under the loudest seat, in whole dB. */
const under = (down: number) => Math.max(0, Math.round(-down))

/**
 * The map's steps, loudest first: how far under the loudest seat a place is. Three dB is about the least that's heard as
 * louder or quieter from one part of a room to another, and five steps of it reach the seats a PA hardly gets to.
 */
export const HEARD_STEP = 3
export const HEARD_STEPS = ['Within 3 dB of the loudest seat', '3 to 6 dB under it', '6 to 9 dB under', '9 to 12 dB under', 'More than 12 dB under'] as const
/** Which step a place is in: 0 for the loudest. */
export const heardStep = (down: number) => Math.min(HEARD_STEPS.length - 1, Math.max(0, Math.floor(-down / HEARD_STEP + 1e-9)))
/** Past the last step a seat is one the arrays hardly reach, and it's said. */
const HARDLY = HEARD_STEP * (HEARD_STEPS.length - 1)

/** A band as its button names it: sound people read the figure, everyone else the word. */
export const bandNamed = (f: number) => `${f < 500 ? 'Low' : f < 2000 ? 'Middle' : 'High'}, ${bandSaid(f)}`

/**
 * What working an array's angles out came to, for whoever asked: the seats it was for and what it set, then anything
 * the boxes couldn't do. Nothing when no seats were in front of it.
 */
export function anglesSaid(found: AnglesFound, hung: boolean): string[] {
  const a = found.array
  if (!a) return []
  const [near, far] = [Math.round(found.near), Math.round(found.far)]
  const seats = near === far ? `the seats ${near} m in front of it` : `the seats from ${near} m to ${far} m in front of it`
  const aims = a.tilt === 0 ? 'level' : upOrDown(hung ? -a.tilt : a.tilt).toLowerCase()
  const joints = !PA_BOXES[a.box].angles || !a.splays.length ? '' : a.splays.length === 1 ? ` and the joint is set to ${a.splays[0]}°` : ` and the joints from the top are set to ${and(a.splays.map((s) => `${s}°`))}`
  const said = [`For ${seats}, the ${hung ? 'top' : 'bottom'} box aims ${aims}${joints}.`]
  const { forced } = found
  if (hung && forced) said.push('Its bottom box still aims at the floor in front of the first row. It may have more boxes than these seats need, or hang too low for them.')
  if (!hung && (forced === 'under' || forced === 'both')) said.push("Its bottom box aims under the front row's ears: no higher setting keeps its top box from playing over the last row.")
  if (!hung && (forced === 'over' || forced === 'both')) said.push('Even straight and at its lowest setting, its top box plays over the heads of the last row.')
  return said
}

/** A third of the way in, a third from the far side, or between. */
const third = (i: number, n: number) => (i < n / 3 ? 0 : i >= (2 * n) / 3 ? 2 : 1)
/** Where in its block a place is, as someone sitting in it has it: "at the back, on the left as you sit". Nothing for a block too small to have parts. */
export function partSaid(of: Pick<HeardBlock, 'nx' | 'nz'>, ix: number, iz: number): string {
  const rows = of.nz < 3 ? '' : ['at the front', 'in the middle rows', 'at the back'][third(iz, of.nz)]!
  const side = of.nx < 3 ? '' : ['on the left as you sit', '', 'on the right as you sit'][third(ix, of.nx)]!
  return [rows, side].filter(Boolean).join(', ')
}

/** One block of seats in one band. */
export interface HeardIn {
  id: string
  name: string
  /** In dB against the loudest seat there is: its loudest place and its quietest, 0 or under. */
  loud: number
  quiet: number
  /** How many dB apart all but its loudest and its quietest one in twenty are. */
  most: number
  /** How much of it is past the map's last step, 0 to 1. */
  hardly: number
  /** Its quietest place. */
  at: { ix: number; iz: number }
}

/** Each block of seats in one band, in the order they were asked. `band` counts the bands from 0. */
export function heardIn(heard: Heard, seats: readonly Pick<SeatBlock, 'id' | 'name'>[], band: number): HeardIn[] {
  return heard.blocks.map((b) => {
    const db = b.down[band] ?? []
    let at = 0
    for (let i = 1; i < db.length; i++) if (db[i]! < db[at]!) at = i
    return {
      id: b.id,
      name: seats.find((s) => s.id === b.id)?.name ?? '',
      loud: db.length ? db.reduce((a, c) => Math.max(a, c), -Infinity) : 0,
      quiet: db[at] ?? 0,
      most: Math.round(spread(db)),
      hardly: db.length ? db.filter((d) => d < -HARDLY).length / db.length : 0,
      at: { ix: at % b.nx, iz: Math.floor(at / b.nx) },
    }
  })
}

/** A block's line in the list, and a second line where some of it is hardly reached. */
export function blockSaid(b: HeardIn, of: Pick<HeardBlock, 'nx' | 'nz'>): { said: string; warn: string | null } {
  const [loud, quiet] = [under(b.loud), under(b.quiet)]
  const where = partSaid(of, b.at.ix, b.at.iz)
  const said =
    loud === quiet
      ? `${loud} dB under the loudest seat throughout.`
      : `${loud} to ${quiet} dB under the loudest seat${where ? `, quietest ${where}` : ''}. Nine in ten of its seats are within ${b.most} dB of each other.`
  const tenths = Math.round(b.hardly * 10)
  const share = b.hardly === 0 ? '' : tenths === 0 ? 'A few of its seats are' : tenths === 10 ? (b.hardly === 1 ? 'All of its seats are' : 'Nearly all of its seats are') : `About ${tenths} in 10 of its seats are`
  return { said, warn: share ? `${share} more than ${HARDLY} dB under the loudest seat.` : null }
}

/** All the seats together in one band. */
export function allSaid(heard: Heard, band: number): string {
  const even = heard.even[band]
  if (!even) return ''
  return `Over all the seats, nine in ten are within ${Math.round(even.most)} dB of each other and the quietest is ${Math.round(even.all)} dB under the loudest.`
}

/** The quietest place there is in one band, or none where there are no seats. */
export function quietestSeat(heard: Heard, band: number): { block: string; ix: number; iz: number } | null {
  let found: { block: string; ix: number; iz: number; down: number } | null = null
  for (const b of heard.blocks) {
    const db = b.down[band] ?? []
    for (let i = 0; i < db.length; i++) if (!found || db[i]! < found.down) found = { block: b.id, ix: i % b.nx, iz: Math.floor(i / b.nx), down: db[i]! }
  }
  return found && { block: found.block, ix: found.ix, iz: found.iz }
}

/** One place in a few words, for over it on the plan: "9 dB under", or "Loudest". */
export const pinSaid = (down: number) => (under(down) ? `${under(down)} dB under` : 'Loudest')

/** One place, said in full: where it is in its block, and every band. */
export function seatSaid(heard: Heard, seat: Pick<SeatBlock, 'name' | 'w' | 'd'>, block: HeardBlock, ix: number, iz: number): string {
  const back = ((iz + 0.5) / block.nz) * seat.d
  const across = ((ix + 0.5) / block.nx - 0.5) * seat.w
  const where = [
    iz === 0 ? 'at the front' : `${Math.round(back)} m back from the front`,
    Math.abs(across) < 0.25 ? 'in the middle' : `${Math.max(1, Math.round(Math.abs(across)))} m to the ${across < 0 ? 'left' : 'right'} of the middle as you sit`,
  ]
  const bands = heard.bands.map((f, i) => `${under(block.down[i]?.[iz * block.nx + ix] ?? 0)} dB at ${bandSaid(f)}`)
  return `${seat.name}, ${where.join(', ')}. Under the loudest seat by ${and(bands)}.`
}

/** The same figures as a table: a line for each strip of rows, front to back, and a column a band. A cell is its loudest place to its quietest. */
export interface HeardTable {
  caption: string
  head: string[]
  rows: { from: string; cells: string[] }[]
}
const metres = (n: number) => n.toLocaleString('en-IE', { maximumFractionDigits: 1 })
export function heardTable(heard: Heard, seat: Pick<SeatBlock, 'name' | 'd'>, block: HeardBlock, lines = 12): HeardTable {
  const per = Math.max(1, Math.ceil(block.nz / lines))
  const rows: HeardTable['rows'] = []
  for (let from = 0; from < block.nz; from += per) {
    const to = Math.min(block.nz, from + per)
    rows.push({
      from: `${metres((from / block.nz) * seat.d)} to ${metres((to / block.nz) * seat.d)} m`,
      cells: heard.bands.map((_, band) => {
        const db = (block.down[band] ?? []).slice(from * block.nx, to * block.nx)
        const [loud, quiet] = [under(db.reduce((a, c) => Math.max(a, c), -Infinity)), under(db.reduce((a, c) => Math.min(a, c), Infinity))]
        return loud === quiet ? String(loud) : `${loud} to ${quiet}`
      }),
    })
  }
  return { caption: `${seat.name}: dB under the loudest seat, by how far back from the front`, head: ['Back from the front', ...heard.bands.map(bandSaid)], rows }
}

/**
 * Arrays that aim clear of every seat in front of them, a line for each way of doing it. The seats are then even only
 * because none of them is played to, so it's said before the figures: placed straight and level, as an array is until
 * its angles are set, a hang high over the front rows reads as the evenest there is.
 */
export function aimsSaid(arrays: readonly PlacedArray[], seats: readonly SeatBlock[]): string[] {
  const by: Record<AimsClear, string[]> = { over: [], under: [], none: [] }
  for (const a of arrays) {
    const clear = aimsClear(a, seats)
    if (clear) by[clear].push(a.name)
  }
  const one = (names: readonly string[]) => names.length === 1
  const little = (names: readonly string[]) => `so these figures say little. Change ${one(names) ? 'it to aim it' : 'them to aim them'} at the seats.`
  return [
    ...(by.over.length ? [`${and(by.over)} ${one(by.over) ? 'aims' : 'aim'} over the heads of every seat in front of ${one(by.over) ? 'it' : 'them'}, ${little(by.over)}`] : []),
    ...(by.under.length ? [`${and(by.under)} ${one(by.under) ? 'aims' : 'aim'} at the floor in front of the first row, ${little(by.under)}`] : []),
    ...(by.none.length ? [`${and(by.none)} ${one(by.none) ? 'has' : 'have'} no seats in front of ${one(by.none) ? 'it' : 'them'}. Turn ${one(by.none) ? 'it' : 'them'} to face the seats, or move ${one(by.none) ? 'it' : 'them'}.`] : []),
  ]
}

/** Whose it is, said wherever one of its figures is read: over the check, by the map's key and on an array's form. */
export const HEARD_OURS = 'Our own sum, not yet compared with a real design.'
/** What the sum is, and so what it leaves out. */
export const HEARD_IS =
  "It is the sound straight from the boxes: nothing off a wall, a floor or a roof, nothing in the way, and no box measured. Subs aren't in it. It sets one seat against another, and doesn't say how loud anything is."

/** The rest of what's under it, which turns on what the layout has. */
export function heardNotes(sound: Pick<SoundOf, 'groups' | 'others' | 'moved'>, group: Pick<SoundGroup, 'arrays'>, step: number): string[] {
  const said = [`At ears ${SEATED_HEAD} m over each row's floor, a place every ${step === 1 ? 'metre' : `${step} m`}, in still air at 20 °C.`]
  if (group.arrays.length > 1) said.push(`The ${group.arrays.length} arrays are taken as playing the same thing at the same level.`)
  if (sound.groups.length > 1)
    said.push(`${and(sound.groups.map((g) => g.name))} are worked out apart: nothing here says how loud one family of boxes is against another, so they aren't added together.`)
  if (sound.others.length) said.push(`Not in it, as ${sound.others.length === 1 ? "it isn't a line array" : "they aren't line arrays"}: ${and(sound.others)}.`)
  if (sound.moved.length)
    said.push(`${and(sound.moved)} ${sound.moved.length === 1 ? 'was' : 'were'} put in on another drawing of the room, so may not be where ${sound.moved.length === 1 ? "it's" : "they're"} drawn.`)
  return said
}
