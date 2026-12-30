import { z } from 'zod'
import { wrongType } from './plain.ts'

/**
 * Line array boxes, and an array of them hung or stood on the ground (ADR 0343): what a speaker in a job's layout is made
 * of when it's a PA hang or a stack. Anything that needs to know a box, such as a fly sheet for the crew, reads it here.
 *
 * Every figure is the maker's own, from their published sheets, manuals and product pages as read on 30 December 2026,
 * and says where. One that wasn't read is null and is said as not known: never a guess, and never taken to mean there is
 * no limit. Nothing here is from the makers' own design software, which their terms keep closed.
 *
 * This is how big an array is, what it weighs and what its boxes can be set to. It isn't a rigging design: how many may
 * hang from what, and whether a set of angles is safe, is for the maker's software and a rigger to say.
 */

export const PA_BOX_KEYS = ['J', 'V', 'Y', 'Q1', 'T10', 'K2', 'K3', 'KARA2', 'A10'] as const
export type PaBoxKey = (typeof PA_BOX_KEYS)[number]

/**
 * How wide a box covers side to side where that's set on the box itself. `halves` are the angle either side of where it
 * aims at which it's 6 dB down, in degrees: to the left and to the right of someone standing in front, facing it.
 */
export const PA_SIDE_KEYS = ['110', '70', '90L', '90R'] as const
export type PaSideKey = (typeof PA_SIDE_KEYS)[number]
export const PA_SIDES: Record<PaSideKey, { said: string; wider?: 'left' | 'right'; halves: readonly [number, number] }> = {
  '110': { said: '110°', halves: [55, 55] },
  '70': { said: '70°', halves: [35, 35] },
  '90L': { said: '90°', wider: 'left', halves: [55, 35] },
  '90R': { said: '90°', wider: 'right', halves: [35, 55] },
}
/** A setting as a choice reads: "110°", "90°, wider to the left as you face it". */
export const sideSaid = (key: PaSideKey) => `${PA_SIDES[key].said}${PA_SIDES[key].wider ? `, wider to the ${PA_SIDES[key].wider} as you face it` : ''}`

/** One box of a family: the J8 and the J12 are the same cabinet, covering narrower and wider side to side. */
export interface PaVersion {
  /** As crew say it: "J8". */
  name: string
  /** Up its front, in metres. */
  h: number
  kg: number
  /** A constant curvature box: the angle one covers up and down, which is what sets the angle to the next box. */
  arc?: number
  /** How wide it covers side to side at 6 dB down, in degrees, where the cabinet fixes that: 80 for a J8. */
  wide?: number
}

export interface PaBox {
  maker: 'd&b audiotechnik' | 'L-Acoustics'
  /** The family in a list, after its maker's name: "J8 or J12". */
  name: string
  /** Across, and front to back, in metres. */
  w: number
  d: number
  /** The first is the one an array starts as, and the one at the top. */
  versions: readonly [PaVersion, ...PaVersion[]]
  /** What the joint between two boxes sets to, in degrees. Null where the boxes themselves set it. */
  angles: readonly number[] | null
  /** Hung: the most in one array, and how many may hang at any angles at all, where the maker's papers gave either. */
  flown: { most: number | null; any: number | null; from: string } | null
  /** Standing on the ground: the most the maker allows and on what, and what that sets the bottom box to, in degrees up. */
  stack: { most: number; on: string; base: readonly number[] | null; from: string; also?: string } | null
  /** The frame it hangs from, where its weight was read. */
  frame: { name: string; kg: number } | null
  /** Side to side, where that's set on each box and not fixed by the cabinet: what it sets to, first the one it's taken as until someone says. */
  sides?: readonly PaSideKey[]
  /** How low its maker says the side to side angle holds, in hertz, where they say. */
  holds?: number
  /** Where the size, the weight, the angles and how wide it covers were read. */
  from: string
}

const upTo = (max: number) => Array.from({ length: max + 1 }, (_, i) => i)
const L_ACOUSTICS = [0.25, 1, 2, 3, 4, 5, 7.5, 10]
const TILTS = [-7, -3.5, 0, 3.5, 7]
/** What L-Acoustics' boxes here set to side to side, from their product pages: wide, narrow, or wider to one side. */
const SET_ON_THE_BOX = PA_SIDE_KEYS

export const PA_BOXES: Record<PaBoxKey, PaBox> = {
  J: {
    maker: 'd&b audiotechnik',
    name: 'J8 or J12',
    w: 1.1,
    d: 0.57,
    versions: [
      { name: 'J8', h: 0.36, kg: 60, wide: 80 },
      { name: 'J12', h: 0.36, kg: 60, wide: 120 },
    ],
    angles: upTo(7),
    flown: { most: null, any: 10, from: "d&b's J-Series rigging manual 1.4, section 1.2" },
    stack: { most: 6, on: 'the J Flying frame', base: [-3, 0, 3], from: "d&b's J-Series rigging manual 1.4, section 4.4" },
    frame: { name: 'J Flying frame', kg: 65 },
    holds: 250,
    from: "d&b's J8 and J12 specification sheets and J-Series rigging manual",
  },
  V: {
    maker: 'd&b audiotechnik',
    name: 'V8 or V12',
    w: 0.7,
    d: 0.406,
    versions: [
      { name: 'V8', h: 0.31, kg: 34, wide: 80 },
      { name: 'V12', h: 0.31, kg: 34, wide: 120 },
    ],
    angles: upTo(14),
    flown: { most: 24, any: 10, from: "d&b's V-Series rigging manual 1.12, section 1.3" },
    stack: {
      most: 8,
      on: 'the V Flying frame',
      base: TILTS,
      from: "d&b's V-Series rigging manual 1.12, section 3.4.1",
      also: 'That counts any V-SUB under them.',
    },
    frame: { name: 'V Flying frame', kg: 25.4 },
    holds: 250,
    from: "d&b's V8 and V12 specification sheets and V-Series rigging manual",
  },
  Y: {
    maker: 'd&b audiotechnik',
    name: 'Y8 or Y12',
    w: 0.63,
    d: 0.375,
    versions: [
      { name: 'Y8', h: 0.257, kg: 20, wide: 80 },
      { name: 'Y12', h: 0.257, kg: 20, wide: 120 },
    ],
    angles: upTo(14),
    flown: { most: 24, any: 10, from: "d&b's Y-Series rigging manual 1.6" },
    stack: {
      most: 8,
      on: 'the Y Flying frame',
      base: TILTS,
      from: "d&b's Y-Series rigging manual 1.6, section 3.4.1",
      also: 'On the Y Base plate it is 3 on the ground, or 6 on a Y-SUB.',
    },
    frame: { name: 'Y Flying frame', kg: 19 },
    holds: 500,
    from: "d&b's Y8 and Y12 specification sheets and Y-Series rigging manual",
  },
  Q1: {
    maker: 'd&b audiotechnik',
    name: 'Q1',
    w: 0.58,
    d: 0.41,
    versions: [{ name: 'Q1', h: 0.308, kg: 22, wide: 75 }],
    // The manual gives 0 to 14°; that the steps are whole degrees is our reading of it.
    angles: upTo(14),
    flown: { most: 20, any: null, from: "d&b's TI 385" },
    stack: { most: 6, on: 'the Q Flying frame, upside down', base: null, from: "d&b's Q-Series rigging manual 1.2, section 2.8" },
    frame: null,
    holds: 400,
    from: "d&b's Q1 product page and manual",
  },
  T10: {
    maker: 'd&b audiotechnik',
    name: 'T10',
    w: 0.47,
    d: 0.3,
    versions: [{ name: 'T10', h: 0.197, kg: 11, wide: 105 }],
    angles: upTo(15),
    flown: { most: 20, any: null, from: "d&b's TI 385" },
    stack: { most: 6, on: 'the T-Series Base plate, on a sub', base: null, from: "d&b's TI 385 10.4, section 7" },
    frame: null,
    from: "d&b's T10 data sheet and manual",
  },
  K2: {
    maker: 'L-Acoustics',
    name: 'K2',
    w: 1.338,
    d: 0.4,
    versions: [{ name: 'K2', h: 0.354, kg: 56 }],
    angles: L_ACOUSTICS,
    flown: null,
    stack: null,
    frame: null,
    sides: SET_ON_THE_BOX,
    from: "L-Acoustics' K2 product page",
  },
  K3: {
    maker: 'L-Acoustics',
    name: 'K3',
    w: 0.95,
    d: 0.403,
    versions: [{ name: 'K3', h: 0.357, kg: 43 }],
    angles: L_ACOUSTICS,
    flown: null,
    stack: null,
    frame: null,
    sides: SET_ON_THE_BOX,
    from: "L-Acoustics' K3 product page",
  },
  KARA2: {
    maker: 'L-Acoustics',
    name: 'Kara II',
    w: 0.733,
    d: 0.5,
    versions: [{ name: 'Kara II', h: 0.252, kg: 26 }],
    angles: [0, ...L_ACOUSTICS.slice(1)],
    flown: { most: 24, any: null, from: "L-Acoustics' Kara II specification sheet" },
    // The sheet gives the angle bar and screw jacks "for up to 9 Kara II"; that this is the most in a stack is our reading of it.
    stack: {
      most: 9,
      on: 'M-BUMP and M-BAR with the angle bar and screw jacks',
      base: null,
      from: "L-Acoustics' Kara II specification sheet, as we read its rigging table",
    },
    frame: null,
    sides: SET_ON_THE_BOX,
    from: "L-Acoustics' Kara II product page",
  },
  A10: {
    maker: 'L-Acoustics',
    name: 'A10 Focus or Wide',
    w: 0.581,
    d: 0.367,
    versions: [
      { name: 'A10 Focus', h: 0.35, kg: 22, arc: 10 },
      { name: 'A10 Wide', h: 0.347, kg: 20, arc: 30 },
    ],
    // Each box is a slice of an arc. The angle from one to the next is taken as half of each one's own: our reading of
    // the product pages, not their rigging manual.
    angles: null,
    flown: null,
    stack: null,
    frame: null,
    sides: SET_ON_THE_BOX,
    from: "L-Acoustics' A10 Focus and A10 Wide product pages",
  },
}

/** The most boxes in one array here: more than anything hung in a room, and few enough to draw and to set by hand. */
export const MOST_IN_AN_ARRAY = 24

/**
 * An array as a job's layout keeps it. Whether it hangs is the speaker's own `hung`.
 * `tilt` is in degrees: hung, how far down the top box aims; standing, how far up the bottom box aims.
 */
export interface SpeakerArray {
  box: PaBoxKey
  /** Each box from the top down, by which of the family it is: "J8", "J12". */
  boxes: string[]
  /** The angle at each joint from the top down, in degrees: one fewer than the boxes. None where the boxes set it. */
  splays: number[]
  tilt: number
  /** How wide every box is set to cover side to side, for a box that's set; left out, it's the first its box has. */
  side?: PaSideKey
}

const degrees = (n: number) => `${n.toLocaleString('en-IE', { maximumFractionDigits: 2 })}°`
const some = (n: number) => n.toLocaleString('en-IE', { maximumFractionDigits: 2 })
const listed = (all: readonly string[], last = 'or') => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} ${last} ${all.at(-1)}`)

/** "0 to 7° in whole degrees", or each one where they aren't a run. */
export function anglesInWords(angles: readonly number[]): string {
  const run = angles.every((a, i) => a === i)
  return run ? `0 to ${degrees(angles.at(-1)!)} in whole degrees` : `${listed(angles.map(some))}°`
}

/** How far up the bottom box of a stack is set, as a choice reads: "3° down", "Level", "3° up". */
export const upOrDown = (tilt: number) => (tilt === 0 ? 'Level' : `${degrees(Math.abs(tilt))} ${tilt < 0 ? 'down' : 'up'}`)

/** The maker as crew say it. */
export const makerSaid = (key: PaBoxKey) => (PA_BOXES[key].maker === 'L-Acoustics' ? 'L-Acoustics' : 'd&b')
/** What is theirs: "d&b's", "L-Acoustics'". */
const makers = (key: PaBoxKey) => (PA_BOXES[key].maker === 'L-Acoustics' ? "L-Acoustics'" : "d&b's")

const versionOf = (key: PaBoxKey, name: string | undefined): PaVersion => PA_BOXES[key].versions.find((v) => v.name === name) ?? PA_BOXES[key].versions[0]
/** A box of the family when it isn't said which: "A10" of the Focus and the Wide. */
export const boxSaid = (key: PaBoxKey) => PA_BOXES[key].versions[0].name.replace(/ Focus$/, '')

/** What an array's boxes are set to side to side, where they're set: what was picked, or the first their box has. */
export const sideOf = (a: Pick<SpeakerArray, 'box' | 'side'>): PaSideKey | null => {
  const { sides } = PA_BOXES[a.box]
  return sides ? (a.side && sides.includes(a.side) ? a.side : sides[0]!) : null
}
/**
 * How wide one box of an array covers: the angle either side of where it aims at which it's 6 dB down, in degrees, to
 * the left and to the right of someone facing it. The cabinet's own where that fixes it, or what the array is set to.
 */
export function sideHalves(a: Pick<SpeakerArray, 'box' | 'side'>, name: string | undefined): readonly [number, number] {
  const { wide } = versionOf(a.box, name)
  if (wide) return [wide / 2, wide / 2]
  return PA_SIDES[sideOf(a) ?? '110'].halves
}

/** How many of each box, in the order they come from the top: [["J8", 6], ["J12", 2]]. */
export function boxCounts(a: Pick<SpeakerArray, 'boxes'>): [string, number][] {
  const n = new Map<string, number>()
  for (const b of a.boxes) n.set(b, (n.get(b) ?? 0) + 1)
  return [...n]
}
/** "6 J8 and 2 J12". */
export const boxesInWords = (a: Pick<SpeakerArray, 'boxes'>) =>
  listed(
    boxCounts(a).map(([name, n]) => `${n} ${name}`),
    'and',
  )

/** What the maker says of how many may stand in a stack, or that it wasn't read. */
export function stackWords(key: PaBoxKey): string {
  const { stack } = PA_BOXES[key]
  if (!stack) return `How many ${boxSaid(key)} may stand in a stack isn't known here: check ${makers(key)} manual first.`
  return `Up to ${stack.most} stand in a stack on ${stack.on}.${stack.also ? ` ${stack.also}` : ''}`
}
/**
 * The same of a hung array. How many may hang at a given set of angles is worked out from the load on each link, which
 * this doesn't do: it says the maker's own counts, and that the rest is for their software.
 */
export function flownWords(key: PaBoxKey): string {
  const { flown } = PA_BOXES[key]
  const theirs = `${makers(key)} software`
  if (flown?.most && flown.any)
    return `Up to ${flown.most} hang in one array, and up to ${flown.any} at any angles. Past ${flown.any}, whether these angles may hang is for ${theirs} to say.`
  if (flown?.any) return `Up to ${flown.any} hang at any angles. Past that, how many may hang and at what angles is for ${theirs} to say.`
  if (flown?.most) return `Up to ${flown.most} hang in one array. Whether these angles may hang is for ${theirs} to say.`
  return `How many may hang, and at what angles, isn't known here: it is for ${theirs} to say.`
}
/** The most this many could be here, hung or standing: the maker's figure where one was read, and never more than this draws. */
export const mostBoxes = (key: PaBoxKey, hung: boolean) =>
  Math.min(MOST_IN_AN_ARRAY, (hung ? PA_BOXES[key].flown?.most : PA_BOXES[key].stack?.most) ?? MOST_IN_AN_ARRAY)

/**
 * What stops an array being one the boxes can make, each in words; none when it can. A form doesn't offer what this
 * refuses; it's here for whatever doesn't use one.
 */
export function arrayFaults(a: SpeakerArray): string[] {
  const box = PA_BOXES[a.box]
  const said: string[] = []
  const stray = a.boxes.find((b) => !box.versions.some((v) => v.name === b))
  if (stray !== undefined) said.push(`${stray || 'That'} isn't one of ${box.name}.`)
  if (!box.angles) {
    if (a.splays.length) said.push(`${box.versions[0].name} boxes set their own angles, so none are given.`)
  } else {
    if (a.splays.length !== a.boxes.length - 1)
      said.push(`${a.boxes.length} boxes have ${a.boxes.length - 1} joints between them, and ${a.splays.length} angles were given.`)
    const off = a.splays.find((s) => !box.angles!.includes(s))
    if (off !== undefined) said.push(`A ${box.versions[0].name} joint doesn't set to ${degrees(off)}. It sets to ${anglesInWords(box.angles)}.`)
  }
  if (a.side !== undefined && !box.sides?.includes(a.side)) said.push(`How wide a ${boxSaid(a.box)} covers side to side is the cabinet's own: it isn't set.`)
  return said
}

/** The same of the maker's limits, which turn on whether it hangs: how many, and what a stack's frame sets its bottom box to. */
export function limitFaults(a: SpeakerArray, hung: boolean): string[] {
  const box = PA_BOXES[a.box]
  const said: string[] = []
  const most = hung ? box.flown?.most : box.stack?.most
  if (most != null && a.boxes.length > most)
    said.push(
      hung ? `Up to ${most} ${box.name} hang in one array.` : `Up to ${most} ${box.name} stand in a stack on ${box.stack!.on}. Hang it, or take some out.`,
    )
  const base = hung ? null : (box.stack?.base ?? null)
  if (base && !base.includes(a.tilt)) said.push(`On ${box.stack!.on} the bottom box sits ${listed(base.map((t) => upOrDown(t).toLowerCase()))}.`)
  return said
}

const TILT_SAID = 'How far it tilts is a number of degrees, from 45 down to 45 up.'
export const speakerArray = z
  .object({
    box: z.enum(PA_BOX_KEYS),
    boxes: z
      .array(z.string().max(20))
      .min(1, 'An array has at least one box.')
      .max(MOST_IN_AN_ARRAY, `An array can have up to ${MOST_IN_AN_ARRAY} boxes here.`),
    splays: z.array(z.number()).max(MOST_IN_AN_ARRAY - 1),
    tilt: z.number(wrongType(TILT_SAID)).min(-45, TILT_SAID).max(45, TILT_SAID),
    side: z.enum(PA_SIDE_KEYS, { message: 'Side to side, a box sets to 110°, 70°, or 90° wider to one side.' }).optional(),
  })
  .superRefine((a, ctx) => {
    for (const message of arrayFaults(a)) ctx.addIssue({ code: 'custom', message })
  })

/** An array of one family with every joint at its smallest angle: straight, which is where one starts. */
export function straightArray(key: PaBoxKey, boxes: readonly string[], tilt = 0): SpeakerArray {
  const { angles } = PA_BOXES[key]
  return { box: key, boxes: [...boxes], splays: angles ? Array.from({ length: Math.max(0, boxes.length - 1) }, () => angles[0]!) : [], tilt }
}

/** The same array with this many boxes, `lower` of them the family's second version at the bottom: joints are kept from the top, and new ones start at the smallest angle. */
export function resized(a: SpeakerArray, count: number, lower: number): SpeakerArray {
  const { versions, angles } = PA_BOXES[a.box]
  const n = Math.min(MOST_IN_AN_ARRAY, Math.max(1, Math.round(count)))
  const low = versions[1] ? Math.min(n, Math.max(0, Math.round(lower))) : 0
  const boxes = Array.from({ length: n }, (_, i) => (i < n - low ? versions[0].name : versions[1]!.name))
  return { ...a, boxes, splays: angles ? Array.from({ length: n - 1 }, (_, i) => a.splays[i] ?? angles[0]!) : [] }
}
/** How many of an array's boxes are the family's second version, which the form asks for as a number. */
export const lowerCount = (a: SpeakerArray) => a.boxes.filter((b) => b === PA_BOXES[a.box].versions[1]?.name).length

const rad = Math.PI / 180

/** One cabinet as it's drawn: the middle of its front, forward of the middle of the whole array and up from its lowest point. */
export interface ArrayPart {
  out: number
  up: number
  /** Degrees its nose is down. */
  tilt: number
  w: number
  h: number
  d: number
  /** How high its back is, where that's less than its front. */
  back?: number
  /** The frame it hangs from rather than a box. */
  frame?: true
}

/** One box as the sums need it: its top front edge, the same way, and where it aims. */
export interface ArrayBox {
  name: string
  out: number
  up: number
  /** Degrees below level. */
  aim: number
  h: number
  /** Degrees it covers up and down by itself, for a constant curvature box; 0 for any other. */
  arc: number
}

export interface ArrayShape {
  /** All its cabinets together, in metres: across, top to bottom as it hangs or stands, and front to back. */
  w: number
  h: number
  d: number
  /** How far its top box's top front edge is above its lowest point, which is what a hung one's height is given to. */
  top: number
  parts: ArrayPart[]
  boxes: ArrayBox[]
}

/** How thick the frame over a hung array is drawn. Its real size isn't something we have. */
const FRAME = 0.08

/**
 * Where every cabinet of an array is. Boxes hang with their front edges touching, each turned down by its joint more than
 * the one above. A stack is the same chain stood up: its bottom box aims up by the tilt, and each one above aims higher.
 */
export function arrayShape(a: SpeakerArray, hung: boolean): ArrayShape {
  const box = PA_BOXES[a.box]
  const versions = a.boxes.map((name) => versionOf(a.box, name))
  const joint = (i: number) => (box.angles ? (a.splays[i - 1] ?? box.angles[0]!) : ((versions[i - 1]!.arc ?? 0) + (versions[i]!.arc ?? 0)) / 2)
  let turned = 0
  for (let i = 1; i < versions.length; i++) turned += joint(i)
  let aim = hung ? a.tilt : -a.tilt - turned
  let [x, y] = [0, 0]
  const cabinets = versions.map((v, i) => {
    if (i) aim += joint(i)
    const [s, c] = [Math.sin(aim * rad), Math.cos(aim * rad)]
    // Drawn so that two boxes at their widest angle meet at the back, as the real cabinets are cut to.
    const lost = Math.min(v.h * 0.4, box.d * Math.tan(((v.arc ?? box.angles?.at(-1) ?? 0) / 2) * rad))
    const at = { v, x, y, aim, s, c, lost }
    x -= s * v.h
    y -= c * v.h
    return at
  })
  const corners = cabinets.flatMap(({ v, x, y, s, c, lost }) => [
    [x, y],
    [x - s * v.h, y - c * v.h],
    [x - c * box.d - s * lost, y + s * box.d - c * lost],
    [x - s * (v.h - lost) - c * box.d, y - c * (v.h - lost) + s * box.d],
  ])
  const [outs, ups] = [corners.map((p) => p[0]!), corners.map((p) => p[1]!)]
  const [back, front, low, high] = [Math.min(...outs), Math.max(...outs), Math.min(...ups), Math.max(...ups)]
  const mid = (back + front) / 2
  const parts: ArrayPart[] = cabinets.map(({ v, x, y, aim, s, c, lost }) => ({
    out: x - (s * v.h) / 2 - mid,
    up: y - (c * v.h) / 2 - low,
    tilt: aim,
    w: box.w,
    h: v.h,
    d: box.d,
    ...(lost > 1e-6 ? { back: v.h - 2 * lost } : {}),
  }))
  const first = cabinets[0]!
  if (hung)
    parts.unshift({
      out: first.x + (first.s * FRAME) / 2 - mid,
      up: first.y + (first.c * FRAME) / 2 - low,
      tilt: first.aim,
      w: box.w,
      h: FRAME,
      d: box.d,
      frame: true,
    })
  return {
    w: box.w,
    h: high - low,
    d: front - back,
    top: -low,
    parts,
    boxes: cabinets.map(({ v, x, y, aim }) => ({ name: v.name, out: x - mid, up: y - low, aim, h: v.h, arc: v.arc ?? 0 })),
  }
}

/** What an array weighs: its boxes, and the frame it hangs from where that's known. Cable, motors and shackles aren't in it. */
export function arrayWeight(a: SpeakerArray, hung: boolean): { kg: number; boxes: number; frame: PaBox['frame']; frameKnown: boolean } {
  const boxes = a.boxes.reduce((sum, name) => sum + versionOf(a.box, name).kg, 0)
  const frame = hung ? PA_BOXES[a.box].frame : null
  return { kg: boxes + (frame?.kg ?? 0), boxes, frame, frameKnown: !hung || !!frame }
}

const kilos = (n: number) => `${n.toLocaleString('en-IE', { maximumFractionDigits: 1 })} kg`

/** The weight said so that it can be checked: "6 J8 and 2 J12 at 60 kg and the J Flying frame at 65 kg come to 545 kg." */
export function weightWords(a: SpeakerArray, hung: boolean): string {
  const { kg, frame, frameKnown } = arrayWeight(a, hung)
  const each = new Map<number, string[]>()
  for (const [name, n] of boxCounts(a)) each.set(versionOf(a.box, name).kg, [...(each.get(versionOf(a.box, name).kg) ?? []), `${n} ${name}`])
  const boxes = listed(
    [...each].map(([one, names]) => `${listed(names, 'and')} at ${kilos(one)}${a.boxes.length > 1 && each.size === 1 ? ' each' : ''}`),
    'and',
  )
  const sum = `${boxes}${frame ? ` and the ${frame.name} at ${kilos(frame.kg)}` : ''} ${a.boxes.length > 1 || frame ? 'come' : 'comes'} to ${kilos(kg)}.`
  if (!hung) return `${sum} That is the boxes alone, without what they stand on.`
  return `${sum} ${frameKnown ? 'Add the cable, and the motor if it hangs with it.' : "The frame's weight isn't known here: add it, with the cable and the motor if it hangs with it."}`
}

/** An array in a line of the layout's list: its boxes first, then how it's set: "6 J8 and 2 J12", "top box aims 2° down", "angles from the top 0, 1, 1, 2, 3, 5, 7°". */
export function arrayFacts(a: SpeakerArray, hung: boolean): string[] {
  const { angles } = PA_BOXES[a.box]
  const aims = hung
    ? `top box aims ${a.tilt === 0 ? 'level' : upOrDown(-a.tilt).toLowerCase()}`
    : `bottom box aims ${a.tilt === 0 ? 'level' : upOrDown(a.tilt).toLowerCase()}`
  const side = sideOf(a)
  return [
    boxesInWords(a),
    aims,
    angles && a.splays.length ? `${a.splays.length === 1 ? 'angle' : 'angles from the top'} ${a.splays.map(some).join(', ')}°` : '',
    side ? `set to ${PA_SIDES[side].said} side to side${PA_SIDES[side].wider ? `, wider to the ${PA_SIDES[side].wider} as you face it` : ''}` : '',
  ].filter(Boolean)
}

/** Words that name something used with a box rather than the box itself: its frame, a mount, a sub. */
const NOT_A_BOX =
  /\b(?:\w*frames?|\w*mounts?|brackets?|\w*plates?|adapt[eo]rs?|\w*bump\w*|bars?|cases?|covers?|doll(?:y|ies)|carts?|cables?|racks?|g?subs?|subwoofers?|amps?|amplifiers?)\b/i
const MAKERS: [RegExp, PaBox['maker']][] = [
  [/\bd\s*(?:&|and|\+)\s*b\b/i, 'd&b audiotechnik'],
  [/\bl['’\s-]*acoustics?\b/i, 'L-Acoustics'],
]
const NAMED: [RegExp, PaBoxKey, string | null][] = [
  [/\bj[\s-]?8\b/i, 'J', 'J8'],
  [/\bj[\s-]?12\b/i, 'J', 'J12'],
  [/\bv[\s-]?8\b/i, 'V', 'V8'],
  [/\bv[\s-]?12\b/i, 'V', 'V12'],
  [/\by[\s-]?8\b/i, 'Y', 'Y8'],
  [/\by[\s-]?12\b/i, 'Y', 'Y12'],
  [/\bq[\s-]?1\b/i, 'Q1', 'Q1'],
  [/\bt[\s-]?10\b/i, 'T10', 'T10'],
  [/\bk[\s-]?2\b/i, 'K2', 'K2'],
  [/\bk[\s-]?3\b/i, 'K3', 'K3'],
  [/\bkara[\s-]?(?:ii|2)\b/i, 'KARA2', 'Kara II'],
  [/\ba[\s-]?10\b.*\bfocus\b|\bfocus\b.*\ba[\s-]?10\b/i, 'A10', 'A10 Focus'],
  [/\ba[\s-]?10\b.*\bwide\b|\bwide\b.*\ba[\s-]?10\b/i, 'A10', 'A10 Wide'],
  [/\ba[\s-]?10\b/i, 'A10', null],
]

/**
 * A product's name read as a line array box: "D&B J series J 8" is a J8. Its maker has to be in the name, and anything
 * named for a box that isn't one (its frame, a laser mount, its sub) is nothing. `version` is null where the name doesn't
 * say which of the family it is.
 */
export function paBoxNamed(name: string): { box: PaBoxKey; version: string | null } | null {
  if (NOT_A_BOX.test(name)) return null
  const maker = MAKERS.find(([said]) => said.test(name))?.[1]
  if (!maker) return null
  const found = NAMED.find(([said, key]) => PA_BOXES[key].maker === maker && said.test(name))
  return found ? { box: found[1], version: found[2] } : null
}

/** A list of kit's line array boxes, family by family: how many of each version, and how many whose name doesn't say which. */
export interface PaBoxesListed {
  box: PaBoxKey
  /** By version name, in the family's own order; `unsaid` are boxes whose name doesn't say which they are. */
  counts: [string, number][]
  unsaid: number
}
export function paBoxesIn(lines: readonly { name: string; qty: number }[]): PaBoxesListed[] {
  const by = new Map<PaBoxKey, { counts: Map<string, number>; unsaid: number }>()
  for (const l of lines) {
    const found = paBoxNamed(l.name)
    const qty = Math.max(0, Math.round(l.qty))
    if (!found || !qty) continue
    const of = by.get(found.box) ?? { counts: new Map<string, number>(), unsaid: 0 }
    if (found.version) of.counts.set(found.version, (of.counts.get(found.version) ?? 0) + qty)
    else of.unsaid += qty
    by.set(found.box, of)
  }
  return PA_BOX_KEYS.flatMap((box) => {
    const of = by.get(box)
    return of
      ? [
          {
            box,
            counts: PA_BOXES[box].versions.flatMap((v): [string, number][] => (of.counts.get(v.name) ? [[v.name, of.counts.get(v.name)!]] : [])),
            unsaid: of.unsaid,
          },
        ]
      : []
  })
}
