/**
 * The hidden games (ADR 0232, and five more in ADR 0313): sixteen small games about the work, each behind a control somewhere in the app that does
 * something else too, so nobody meets one by accident. What they are and how to play, here; the games themselves are
 * web/src/games, fetched the first time one is opened. Which ones a person has found stays on the device, with its
 * best scores; the server keeps one number a game for each account, its best, for the board a round ends with
 * (ADR 0237).
 */
import type { BoardRow } from './achievements.ts'
import type { Role } from './roles.ts'

export const GAME_IDS = ['van', 'patch', 'wrap', 'loadout', 'focus', 'ringout', 'hilo', 'truss', 'spot', 'backin', 'mix', 'gig', 'drive', 'forklift', 'rig', 'run'] as const
export type GameId = (typeof GAME_IDS)[number]

export interface GameInfo {
  id: GameId
  name: string
  /** One line on what it is, for the shelf of games found. */
  blurb: string
  /** Three lines read before Start. */
  how: readonly [string, string, string]
  /** What the keyboard does, or that it takes a pointer. */
  keys: string
  /** The scores at which a round reads as Local crew, Crew chief and Production manager. */
  ranks: readonly [number, number, number]
}

export const GAMES: readonly GameInfo[] = [
  {
    id: 'van',
    name: 'Van pack',
    blurb: 'Fit the cases into the van floor. Send it full for a bigger score.',
    how: [
      'Drag a case from the tray into the van. Tap a case in the tray to turn it.',
      'Send the van when you like. 80% full scores ×1.5, 90% ×2, a full van ×3 and 5 extra seconds.',
      'You have 90 seconds for as many vans as you can send.',
    ],
    keys: 'Space sends the van.',
    ranks: [400, 900, 1500],
  },
  {
    id: 'patch',
    name: 'Patch it',
    blurb: 'Memorise the patch sheet, then cable every channel before doors.',
    how: [
      'The sheet shows which channel each instrument goes to, then hides.',
      'Drag from the instrument to its channel on the stage box, or tap one then the other.',
      'A wrong patch costs 3 seconds. So does a peek. Each round adds a channel.',
    ],
    keys: 'A channel’s number patches the instrument, up and down arrows choose it, 0 peeks.',
    ranks: [100, 220, 380],
  },
  {
    id: 'wrap',
    name: 'Cable wrap',
    blurb: 'Over, under, over, under. Keep the rhythm as the hand speeds up.',
    how: [
      'Tap OVER or UNDER as the dot passes the green mark at the top.',
      'Always alternate. Dead on the mark scores most and builds a streak.',
      'After ten loops the hints stop. Three kinks and the cable is a mess.',
    ],
    keys: 'Left arrow is over, right arrow is under.',
    ranks: [200, 500, 900],
  },
  {
    id: 'loadout',
    name: 'Load-out rush',
    blurb: 'Cases come off stage. Send each one to its own department’s dolly.',
    how: [
      'The ringed case is next. Tap the dolly it belongs on.',
      'Circle is Audio, triangle is Lights, rectangle is Video.',
      'Five on a dolly rolls it away for a bonus. Later on the dollies swap places.',
    ],
    keys: 'Left, down and right arrows, or 1, 2 and 3.',
    ranks: [150, 350, 600],
  },
  {
    id: 'focus',
    name: 'Focus',
    blurb: 'Stop the sweeping beam dead on the performer’s mark.',
    how: [
      'The moving head sweeps the stage. Tap anywhere to lock it.',
      'The closer to the centre of the mark, the more you score.',
      'Each cue is faster with a smaller mark. Three misses is a blackout.',
    ],
    keys: 'Space locks the beam.',
    ranks: [100, 250, 450],
  },
  {
    id: 'ringout',
    name: 'Ring out',
    blurb: 'Catch the frequency that is taking off before the room hears it.',
    how: [
      'One band starts climbing. Tap it to pull it down. With sound on you can hear it coming.',
      'Leave it later for more points, but if it reaches the top it squeals.',
      'Cutting a band that is not ringing costs 10 points.',
    ],
    keys: 'Keys 1 to 8 for the eight bands.',
    ranks: [150, 350, 600],
  },
  {
    id: 'hilo',
    name: 'Higher or lower',
    blurb: 'Which bit of kit weighs more? Answer before the clock runs out.',
    how: [
      'The top one shows its weight. Say if the next one is heavier or lighter.',
      'A streak scores more each time. The clock gets shorter as you go.',
      'Three wrong and you are off the scale. The weights are the ones on the stock list.',
    ],
    keys: 'Up arrow is heavier, down arrow is lighter.',
    ranks: [80, 250, 500],
  },
  {
    id: 'truss',
    name: 'Truss span',
    blurb: 'Bridge the span exactly with the lengths left on the rack.',
    how: [
      'Tap lengths on the rack to build across the gap. Tap a piece again to take it back.',
      'Hit the span exactly. Using the fewest pieces possible scores 30 more.',
      'Each span adds 6 seconds, then fewer as you go. Later spans need more pieces.',
    ],
    keys: 'Keys 1 to 9 for the lengths on the rack, Backspace takes the last one off.',
    ranks: [100, 220, 380],
  },
  {
    id: 'spot',
    name: 'Follow spot',
    blurb: 'Keep the spot on a singer who will not stand still.',
    how: [
      'Drag anywhere to steer the spot. The lamp is heavy and lags behind your hand.',
      'Staying on the singer builds a multiplier up to ×3. Losing them drains the crowd.',
      'The singer gets faster and the spot gets tighter. It ends when the crowd runs out.',
    ],
    keys: 'Arrow keys steer the spot.',
    ranks: [150, 400, 800],
  },
  {
    id: 'backin',
    name: 'Back it in',
    blurb: 'Reverse the van onto the dock without touching a cone.',
    how: [
      'The van reverses by itself. Hold the left or right side of the screen to steer its back end.',
      'Stop square and centred in the bay for the most points.',
      'Bays get tighter and the van faster. Touch a cone, a pallet or the wall and you lose a life.',
    ],
    keys: 'Left and right arrows steer.',
    ranks: [80, 200, 350],
  },
  {
    id: 'mix',
    name: 'Hold the mix',
    blurb: 'Ride four faders so every meter stays in the green.',
    how: [
      'Each channel drifts louder and quieter by itself. Drag its fader to keep the meter between the green lines.',
      'All channels in the green scores double. Any channel out drains the mix.',
      'You start with two channels. Bass and drums join in.',
    ],
    keys: 'Two fingers work. Keys 1 to 4 choose a fader, up and down arrows move it.',
    ranks: [200, 500, 900],
  },
  {
    id: 'gig',
    name: 'Get to the gig',
    blurb: 'Run and jump from the loading dock to the stage before doors.',
    how: [
      'Run and jump over cases, gaps and spilt drinks to reach the stage. Hold jump for longer to go higher.',
      'Pick up the missing kit on the way. Land on a runaway dolly to stop it, but keep out of its way.',
      'A pub, a theatre, an arena, then a festival field. Three falls, or doors opening, end it.',
    ],
    keys: 'Left and right arrows run, up arrow or Space jumps.',
    ranks: [400, 1000, 2000],
  },
  {
    id: 'drive',
    name: 'Night drive',
    blurb: 'Drive the van home with the kit still where you put it.',
    how: [
      'Hold the left or right of the screen to steer. The van keeps getting faster.',
      'Miss the potholes, sheep, cones and other cars. A close shave with a car scores 15.',
      'Every bang, the verge and hard braking shift the load. When it has all shifted, the drive is over.',
    ],
    keys: 'Left and right arrows steer, down arrow brakes.',
    ranks: [300, 700, 1300],
  },
  {
    id: 'forklift',
    name: 'Forklift',
    blurb: 'Pick up each case and put it away on the rack, level and in time.',
    how: [
      'Drag anywhere to drive. Drive into the case that is lit to pick it up, then to the bay that is lit.',
      'At the bay the forks go up and down by themselves. Tap when the case is level with the lit shelf.',
      'Mind the people walking through. Filling the rack scores 100.',
    ],
    keys: 'Arrow keys drive, Space sets the case down.',
    ranks: [200, 450, 800],
  },
  {
    id: 'rig',
    name: 'Fly the rig',
    blurb: 'Run every chain motor at once and keep the truss level all the way up.',
    how: [
      'Tap a motor to start or stop it. The wide button starts or stops them all.',
      'No two run at the same speed: stop the ones that get ahead and let the others catch up.',
      'Stop them all on the green line to fly it. Too far out of level and the rig is stopped: three of those end it.',
    ],
    keys: 'Keys 1 to 4 for the motors, Space for all of them.',
    ranks: [200, 500, 900],
  },
  {
    id: 'run',
    name: 'Cable run',
    blurb: 'One cable, every light, and only so many metres on the drum.',
    how: [
      'Drag from the distro across the floor, through every light. Drag back to take cable up.',
      'It can’t cross itself or the set. It crosses a walkway only at a cable ramp.',
      'Each metre left on the drum scores 4. Each floor adds time, then less as you go.',
    ],
    keys: 'Arrow keys lay the cable, Backspace takes a metre up, 0 starts the floor again.',
    ranks: [150, 350, 600],
  },
]

export const isGameId = (id: string): id is GameId => (GAME_IDS as readonly string[]).includes(id)
export const gameOf = (id: string): GameInfo | undefined => GAMES.find((g) => g.id === id)

/** How a round reads, lowest first. */
export const GAME_RANKS = ['Work experience', 'Local crew', 'Crew chief', 'Production manager'] as const

/** The rank a score reaches, the next one and the score it takes, and how far along the way it is (0 to 1). */
export function gameRank(score: number, ranks: readonly number[]): { name: string; next?: { name: string; at: number }; share: number } {
  const reached = ranks.filter((at) => score >= at).length
  const name = GAME_RANKS[Math.min(reached, GAME_RANKS.length - 1)]!
  const at = ranks[reached]
  if (at === undefined) return { name, share: 1 }
  const from = reached ? ranks[reached - 1]! : 0
  return { name, next: { name: GAME_RANKS[reached + 1]!, at }, share: Math.max(0, Math.min(1, (score - from) / (at - from))) }
}

/** Words typed into search that open a game: its whole name, or the one word for the three that hide there. */
const SEARCH_WORDS: Readonly<Record<string, GameId>> = { patch: 'patch', truss: 'truss', motor: 'rig' }

/** The game a search is for, when what's typed is exactly its name ("follow spot") or its hiding word; nothing for anything looser. */
export function gameFromSearch(typed: string): GameInfo | undefined {
  const q = typed.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!q) return undefined
  return GAMES.find((g) => g.name.toLowerCase() === q) ?? gameOf(SEARCH_WORDS[q] ?? '')
}

/** The games found, as kept on the device (a JSON list of ids), in the order of GAMES; anything else reads as none. */
export function foundGames(kept: string | null): GameId[] {
  if (!kept) return []
  try {
    const list: unknown = JSON.parse(kept)
    if (!Array.isArray(list)) return []
    return GAME_IDS.filter((id) => list.includes(id))
  } catch {
    return []
  }
}

/** Best scores as kept on the device (a JSON object of id to score); anything that isn't a game's whole number is dropped. */
export function bestScores(kept: string | null): Partial<Record<GameId, number>> {
  const out: Partial<Record<GameId, number>> = {}
  if (!kept) return out
  try {
    const map: unknown = JSON.parse(kept)
    if (!map || typeof map !== 'object') return out
    for (const id of GAME_IDS) {
      const n = (map as Record<string, unknown>)[id]
      if (typeof n === 'number' && Number.isFinite(n) && n > 0) out[id] = Math.round(n)
    }
  } catch {
    // Nothing kept that reads.
  }
  return out
}

/** The first person to play a hidden game (ADR 0320), as Admin › Use tells directors. */
export interface FirstToPlay {
  /** Nobody yet, or who started a round first, with the role they had. */
  first: { name: string; role: Role; game: GameId; at: string } | null
}

/** Whose play counts as the first (ADR 0320): not the office's, a director's or a system admin's, who act as directors. */
export const FIRST_COUNTS: readonly Role[] = ['head', 'warehouse', 'crew', 'freelancer']

/**
 * A game's leaderboard (ADR 0237): the five best scores at it, each person's best once, and your own place. Shown on
 * the card a round ends with and nowhere else. It follows the Crew leaderboard's two switches: a director's, for
 * everyone, and your own.
 */
export interface GameBoard {
  game: GameId
  /** A director can turn every board off. */
  on: boolean
  /** You asked to be left off the boards: you see everyone else. */
  off: boolean
  top: BoardRow[]
  /** Your own row when you're on the board and not in its top five. */
  mine?: BoardRow
}

/** No round of any game scores near this: a number past it isn't a score. */
export const GAME_SCORE_MAX = 100_000

/** One thing to weigh in Higher or lower. */
export interface Weighed {
  name: string
  kg: number
}

/** Rough weights for when the stock list hasn't enough of its own: said to be examples where they're used. */
export const EXAMPLE_WEIGHTS: readonly Weighed[] = [
  ['Vocal mic', 0.3],
  ['DI box', 0.5],
  ['10 m mic cable', 0.7],
  ['Laptop stand', 2],
  ['Mic stand', 3],
  ['LED par can', 4],
  ['50 cm mirror ball', 6],
  ['LED wall panel', 8],
  ['Smoke machine', 9],
  ['2 m truss length', 11],
  ['Wireless rack', 14],
  ['Wedge monitor', 16],
  ['Truss base plate', 18],
  ['12-inch speaker', 20],
  ['Moving head', 23],
  ['20 m multicore', 26],
  ['Followspot', 29],
  ['One-tonne hoist', 32],
  ['Stage deck, 2 × 1 m', 37],
  ['Mixing desk in its case', 42],
  ['18-inch sub', 48],
  ['Full cable trunk', 58],
].map(([name, kg]) => ({ name: name as string, kg: kg as number }))

/** Fewer products with a weight than this and the game can't ask enough different questions. */
export const WEIGHED_ENOUGH = 8

/**
 * What Higher or lower asks about: the stock list's own products that have a weight, one of each name, when there are
 * enough that differ; otherwise the examples, and `real` says which. Two things within a fifth of each other are never
 * asked against one another (the game picks), so enough means enough different weights too.
 */
export function weighable(models: readonly { name: string; weightKg: number | null; lengthM?: number | null; archived?: boolean }[]): { kit: Weighed[]; real: boolean } {
  const seen = new Set<string>()
  const kit: Weighed[] = []
  for (const m of models) {
    if (m.archived || m.weightKg === null || !(m.weightKg > 0)) continue
    const name = m.lengthM ? `${m.name} ${m.lengthM} m` : m.name
    const key = name.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    kit.push({ name: name.trim(), kg: m.weightKg })
  }
  // Enough to ask about: each needs at least three others a fifth heavier or lighter, or the game runs out of pairs.
  const apart = (a: Weighed, b: Weighed) => Math.max(a.kg, b.kg) / Math.min(a.kg, b.kg) >= 1.2
  const askable = kit.filter((a) => kit.filter((b) => apart(a, b)).length >= 3)
  return askable.length >= WEIGHED_ENOUGH ? { kit: askable, real: true } : { kit: [...EXAMPLE_WEIGHTS], real: false }
}

/** Truss lengths on the rack, in half metres: 0.5, 1, 2 and 3 m. */
export const TRUSS_LENGTHS = [1, 2, 4, 6] as const

/**
 * One span to bridge in Truss span: the gap, the lengths on the rack (longest first, a way across among them and three
 * that aren't needed), and the fewest pieces that do it. All in half metres. `rnd` gives numbers from 0 up to 1.
 */
export function trussRound(round: number, rnd: () => number = Math.random): { target: number; stock: number[]; par: number } {
  const from = <T>(list: readonly T[]) => list[Math.min(list.length - 1, Math.floor(rnd() * list.length))]!
  const pieces = Math.min(3 + Math.floor(round / 2), 6)
  const way = Array.from({ length: pieces }, () => from([1, 2, 2, 4, 4, 6, 6]))
  const target = way.reduce((a, b) => a + b, 0)
  const stock = [...way, from(TRUSS_LENGTHS), from(TRUSS_LENGTHS), from([2, 4, 6])].sort((a, b) => b - a)
  return { target, stock, par: fewestPieces(stock, target) }
}

/** The fewest of these lengths that add up to the span exactly; more than there are if none do. */
export function fewestPieces(stock: readonly number[], target: number): number {
  let best = stock.length + 1
  for (let pick = 1; pick < 1 << stock.length; pick++) {
    let sum = 0
    let count = 0
    for (let i = 0; i < stock.length; i++) {
      if (pick & (1 << i)) {
        sum += stock[i]!
        count++
      }
    }
    if (sum === target && count < best) best = count
  }
  return best
}

/** A floor to cable in Cable run: squares are numbered along each row, from the top left. */
export interface CableFloor {
  cols: number
  rows: number
  /** Where the cable starts. */
  from: number
  lights: number[]
  /** The set: nothing goes through it. */
  set: number[]
  /** A row the audience walks along, crossed only at its ramps (which are squares of it); none on the first floors. */
  walkway?: number
  ramps: number[]
  /** Metres on the drum: a square each. */
  cable: number
  /** One way of doing it with that much, from the distro to the last light. */
  way: number[]
}

/**
 * A floor for a round, which can always be done with the cable given: the way through its lights is found first, light by
 * light by the shortest path that doesn't cross what's laid, and the set goes only where that way doesn't.
 */
export function cableFloor(round: number, rnd: () => number = Math.random): CableFloor {
  const cols = Math.min(7, 5 + Math.floor((round - 1) / 3))
  const rows = Math.min(8, 6 + Math.floor((round - 1) / 2))
  const count = Math.min(6, 1 + Math.ceil(round / 2) + (round > 1 ? 1 : 0))
  const at = (n: number) => Math.min(n - 1, Math.floor(rnd() * n))
  const mixed = (list: number[]) => list.map((v) => [rnd(), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v)
  const all = Array.from({ length: cols * rows }, (_, i) => i)
  const next = (i: number) => [i % cols ? i - 1 : -1, i % cols < cols - 1 ? i + 1 : -1, i - cols, i + cols].filter((j) => j >= 0 && j < cols * rows)
  for (;;) {
    const from = (rows - 1) * cols + at(cols)
    const walkway = round > 2 ? 2 + at(rows - 4) : undefined
    const lies = (i: number) => walkway !== undefined && Math.floor(i / cols) === walkway
    const way = [from]
    const lights: number[] = []
    const taken = new Set(way)
    while (lights.length < count) {
      const here = way[way.length - 1]!
      const free = all.filter((i) => !taken.has(i) && !lies(i) && !next(here).includes(i))
      const to = free[at(free.length)]
      if (to === undefined) break
      // The shortest path to it, over a walkway only straight across.
      const came = new Map<number, number>([[here, here]])
      const queue = [here]
      for (let q = 0; q < queue.length && !came.has(to); q++) {
        const i = queue[q]!
        for (const j of mixed(next(i))) {
          if (came.has(j) || taken.has(j) || ((lies(i) || lies(j)) && j % cols !== i % cols)) continue
          came.set(j, i)
          queue.push(j)
        }
      }
      if (!came.has(to)) break
      const leg: number[] = []
      for (let i = to; i !== here; i = came.get(i)!) leg.unshift(i)
      way.push(...leg)
      leg.forEach((i) => taken.add(i))
      lights.push(to)
    }
    if (lights.length < count) continue
    const set = mixed(all.filter((i) => !taken.has(i) && !lies(i))).slice(0, Math.min(3 + round, Math.floor(cols * rows * 0.22)))
    return { cols, rows, from, lights, set, walkway, ramps: way.filter(lies), cable: way.length - 1, way }
  }
}

/** Whether cable can be laid from one square to the one beside it, as far as the floor goes: not the cable itself. */
export function cableGoes(f: CableFloor, from: number, to: number): boolean {
  if (to < 0 || to >= f.cols * f.rows || f.set.includes(to)) return false
  const across = Math.floor(from / f.cols) === Math.floor(to / f.cols)
  if (Math.abs(from - to) !== (across ? 1 : f.cols)) return false
  const walked = (i: number) => Math.floor(i / f.cols) === f.walkway
  if (walked(to) && !f.ramps.includes(to)) return false
  return !(across && walked(to))
}
