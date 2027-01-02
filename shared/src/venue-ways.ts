/**
 * Which way of getting a venue into 3D is right (ADR 0337): the iPhone's own room scan, its scan of the shape of a place, a
 * scan of how it looks, 360 photos, a scan from another app or the venue's own drawing. Each is good at one thing and poor at
 * another, so the app asks three things and says which, why, and what it won't do.
 */

export const WAYS_IN = ['drawing', 'rooms', 'shape', 'model', 'look', 'photos'] as const
export type WayIn = (typeof WAYS_IN)[number]

export interface WayWords {
  title: string
  /** What to do, in a sentence or two. */
  how: string
  good: string
  /** What it's not to be used for. */
  not: string
}

export const WAY_WORDS: Record<WayIn, WayWords> = {
  drawing: {
    title: "The venue's own drawing",
    how: 'Ask the venue for a DWG or DXF of the room, and add that file.',
    good: 'The surest sizes, at any size of building, and often with the rigging and power drawn on it.',
    not: "It can be older than the building. Check one length on site before relying on it.",
  },
  rooms: {
    title: 'Scan the rooms',
    how: 'On an iPhone Pro, in this app: walk round each room with the phone held up, and finish one before going to the next.',
    good: 'Clean walls at their real size, with doors, windows and furniture each as a layer. Doors are marked with their width and height.',
    not: 'For rooms, not halls: up to about 9 m by 9 m each, and about 180 m² together. It leaves out stages, truss, curved ceilings and anything over about 5 m away.',
  },
  shape: {
    title: 'Scan the shape',
    how: 'On an iPhone Pro, in this app: walk slowly past everything that matters, within about 5 m of it.',
    good: 'Whatever is really there: stages, steps, balconies, pillars, low beams and sloping floors.',
    not: 'It has no colour, edges are a few centimetres soft, and a long walk drifts. Check the longest length with a tape.',
  },
  model: {
    title: 'A scan or model from another app',
    how: 'Export it as a GLB (Polycam and Scaniverse both can), and add that file.',
    good: 'The shape and its colours together, from any phone the app runs on.',
    not: 'A phone without lidar guesses the size: put it right with one length you know.',
  },
  look: {
    title: 'Scan how it looks',
    how: 'Scan it as a splat in Scaniverse, export it as PLY or SPZ, then open the 3D plan here and choose Add a scan of how it looks.',
    good: 'As real as standing there: light, materials, sightlines and clutter. Best for showing a client or crew who have never been.',
    not: "It isn't solid, so nothing is measured from it or placed on it. It lies over a plan, so the plan comes first.",
  },
  photos: {
    title: '360 photos',
    how: 'With a 360 camera on a stand, take one from each spot that matters, then open the 3D plan here and choose Add a 360 photo.',
    good: 'The quickest: a few minutes for a whole building, sharp enough to read a socket or a sign.',
    not: 'Only from where the camera stood, and with no sizes.',
  },
}

export interface WaysAsked {
  /** What there is already. */
  have: 'drawing' | 'scan' | 'nothing'
  /** The space: rooms within the room scan's reach, or anything larger, open or stepped. */
  space: 'rooms' | 'hall'
  /** What it's wanted for. */
  want: 'place' | 'look'
}
/** What this phone can do itself. */
export interface PhoneScans {
  rooms: boolean
  shape: boolean
}

export interface WayPicked {
  way: WayIn
  why: string
}

/** The one to use, then what to add to it or use instead, best first. */
export function bestWays({ have, space, want }: WaysAsked, phone: PhoneScans | undefined): { best: WayPicked; also: WayPicked[] } {
  const look: WayPicked[] = [
    { way: 'look', why: 'Lies over the plan, for showing people what it is really like.' },
    { way: 'photos', why: 'Quicker, and enough when only a few spots matter.' },
  ]
  const byShape: WayPicked = phone?.shape === false ? { way: 'model', why: "This phone can't scan the shape itself, so use one that can, or a scanning app." } : { way: 'shape', why: 'A hall, a stage or a balcony is past what the room scan takes in.' }
  const base: WayPicked =
    have === 'drawing'
      ? { way: 'drawing', why: 'It has the surest sizes, so everything else goes over it.' }
      : have === 'scan'
        ? { way: 'model', why: "It's made already, and it has the room's real shape." }
        : space === 'rooms'
          ? phone?.rooms === false
            ? { way: 'model', why: "This phone can't scan rooms itself, so use one that can, or a scanning app." }
            : { way: 'rooms', why: 'It gives clean walls at their real size in a few minutes.' }
          : byShape
  const surer: WayPicked[] = have === 'drawing' ? [] : [{ way: 'drawing', why: space === 'hall' ? 'For a large hall, and before anything is hung, their drawing is surer than any phone. Ask for it as well.' : 'Worth asking for as well: it may have the power and rigging on it.' }]
  if (want === 'look')
    // How it looks lies over a plan, so the plan is still the first thing in.
    return { best: look[0]!, also: [{ way: base.way, why: `Do this first, for it to lie over. ${base.why}` }, look[1]!] }
  const filling: WayPicked[] = have === 'drawing' ? [{ ...byShape, why: "Adds what a drawing leaves out: what's been built or changed since." }] : have === 'nothing' && space === 'rooms' ? [{ ...byShape, why: 'Use this for a room with a stage, steps or a sloping floor.' }] : []
  return { best: base, also: [...filling.filter((f) => f.way !== base.way), ...surer, look[0]!] }
}
