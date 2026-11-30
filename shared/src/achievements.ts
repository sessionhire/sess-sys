/**
 * Achievements (ADR 0225, Colly 30 November 2026): a trophy for the
 * everyday work done well and often, so picking, counting, labelling and
 * finishing products have a little joy in them. Each count has a ladder of
 * four tiers; reaching one unlocks it, once, with a pop-up and confetti,
 * and it stays on the person's trophy list on You.
 *
 * Everything is counted from what the app already keeps: the history of
 * who did what (each change a signed-in person makes is kept with their
 * account), and the gigs a person was booked on. Nothing new is recorded
 * about anyone to make it. Counts only, never how fast: speed in a
 * warehouse is how things get dropped.
 */

export const TIERS = ['bronze', 'silver', 'gold', 'platinum'] as const
export type Tier = (typeof TIERS)[number]
export const TIER_WORDS: Record<Tier, string> = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold', platinum: 'Platinum' }
/** What each tier adds to a person's score. */
export const TIER_POINTS: Record<Tier, number> = { bronze: 10, silver: 25, gold: 50, platinum: 100 }

export const STAT_KEYS = ['gigs', 'picked', 'returned', 'counted', 'labels', 'finished', 'tested', 'faults', 'fixed', 'photos'] as const
export type StatKey = (typeof STAT_KEYS)[number]
export type StatCounts = Record<StatKey, number>

export interface Stat {
  key: StatKey
  /** As a heading: "Items picked". */
  title: string
  /** One and many, after a number: "item picked", "items picked". */
  one: string
  many: string
  /** Where the work is done, for the trophy list's hint. */
  where: string
  /** The four tiers' targets, bronze to platinum, and their names. */
  steps: readonly [number, number, number, number]
  names: readonly [string, string, string, string]
}

export const STATS: readonly Stat[] = [
  {
    key: 'gigs',
    title: 'Gigs worked',
    one: 'gig worked',
    many: 'gigs worked',
    where: 'Booked on a job, once its last day is over.',
    steps: [1, 10, 50, 200],
    names: ['First gig', 'Regular', 'Road dog', 'Part of the furniture'],
  },
  {
    key: 'picked',
    title: 'Items picked',
    one: 'item picked',
    many: 'items picked',
    where: 'Scanned or ticked out to a job.',
    steps: [10, 100, 1000, 5000],
    names: ['Off the shelf', 'Packed and stacked', 'Thousand-item pick', 'Master of the loading bay'],
  },
  {
    key: 'returned',
    title: 'Items checked back in',
    one: 'item checked back in',
    many: 'items checked back in',
    where: 'Scanned or ticked back in from a job.',
    steps: [10, 100, 1000, 5000],
    names: ['Home again', 'Back on the shelf', 'Nothing left behind', 'Homing beacon'],
  },
  {
    key: 'counted',
    title: 'Items counted',
    one: 'item counted',
    many: 'items counted',
    where: 'In a stock count that was finished.',
    steps: [25, 250, 2500, 10000],
    names: ['Head count', 'Shelf by shelf', 'Every last cable', 'The census'],
  },
  {
    key: 'labels',
    title: 'Labels printed',
    one: 'label printed',
    many: 'labels printed',
    where: 'Labels set aside to print, for items or a product.',
    steps: [10, 100, 500, 2000],
    names: ['Stuck on', 'Label maker', 'Roll changer', 'Barcode baron'],
  },
  {
    key: 'finished',
    title: 'Products finished',
    one: 'product finished',
    many: 'products finished',
    where: 'Marked finished on Stock › To finish.',
    steps: [1, 10, 50, 200],
    names: ['Finishing touch', 'Loose ends', 'Catalogue keeper', 'The librarian'],
  },
  {
    key: 'tested',
    title: 'Safety tests',
    one: 'safety test',
    many: 'safety tests',
    where: 'A PAT test or check recorded on an item.',
    steps: [10, 100, 500, 2000],
    names: ['Safe pair of hands', 'Flying colours', 'Test bench regular', 'Live wire'],
  },
  {
    key: 'faults',
    title: 'Faults reported',
    one: 'fault reported',
    many: 'faults reported',
    where: 'Reported on an item, so it gets fixed.',
    steps: [1, 10, 50, 150],
    names: ['Spotted it', 'Keen eye', 'Fault finder', 'Nothing gets past you'],
  },
  {
    key: 'fixed',
    title: 'Faults closed',
    one: 'fault closed',
    many: 'faults closed',
    where: 'A fault closed, fixed or written off.',
    steps: [1, 10, 50, 150],
    names: ['Sorted', 'Handy', 'Workbench hero', 'The fixer'],
  },
  {
    key: 'photos',
    title: 'Job photos',
    one: 'job photo',
    many: 'job photos',
    where: 'Added to a job’s Photos tab.',
    steps: [1, 25, 100, 500],
    names: ['Snapshot', 'On the scene', 'Show photographer', 'The archive'],
  },
]

export const statOf = (key: StatKey): Stat => STATS.find((s) => s.key === key)!

export const NO_COUNTS: StatCounts = Object.fromEntries(STAT_KEYS.map((k) => [k, 0])) as StatCounts

export interface Achievement {
  /** "picked.gold": kept as seen under this. */
  key: string
  stat: StatKey
  tier: Tier
  name: string
  /** How many it takes. */
  target: number
  /** "Pick 1,000 items" in the words of what's counted. */
  says: string
}

const n = (x: number) => x.toLocaleString('en-IE')

/** Every achievement there is, count by count, bronze first. */
export const ACHIEVEMENTS: readonly Achievement[] = STATS.flatMap((s) =>
  TIERS.map((tier, i) => {
    const target = s.steps[i]!
    return { key: `${s.key}.${tier}`, stat: s.key, tier, name: s.names[i]!, target, says: `${n(target)} ${target === 1 ? s.one : s.many}` }
  })
)

export const achievementOf = (key: string): Achievement | undefined => ACHIEVEMENTS.find((a) => a.key === key)

/** The achievements these counts have reached. */
export const earnedBy = (counts: StatCounts): Achievement[] => ACHIEVEMENTS.filter((a) => (counts[a.stat] ?? 0) >= a.target)

/** The score: what every tier reached adds up to. */
export const scoreOf = (counts: StatCounts): number => earnedBy(counts).reduce((sum, a) => sum + TIER_POINTS[a.tier], 0)

/** The next one up on a count's ladder, or none once platinum is reached. */
export const nextFor = (stat: StatKey, count: number): Achievement | undefined => ACHIEVEMENTS.find((a) => a.stat === stat && count < a.target)

/** The highest tier reached on a count, if any. */
export const bestFor = (stat: StatKey, count: number): Achievement | undefined => [...ACHIEVEMENTS].reverse().find((a) => a.stat === stat && count >= a.target)

/** What GET /api/achievements gives: this person's counts and the achievements they've already been shown. */
export interface AchievementsMe {
  counts: StatCounts
  seen: string[]
}

/**
 * The achievements to pop up: reached and not yet seen. The highest tier of
 * each count only, since climbing two tiers at once is one moment, and the
 * rarer first.
 */
export function newlyEarned(counts: StatCounts, seen: readonly string[]): Achievement[] {
  const shown = new Set(seen)
  const fresh = earnedBy(counts).filter((a) => !shown.has(a.key))
  const top = new Map<StatKey, Achievement>()
  for (const a of fresh) top.set(a.stat, a) // bronze first, so the last kept is the highest
  return [...top.values()].sort((a, b) => TIERS.indexOf(b.tier) - TIERS.indexOf(a.tier))
}

/**
 * The leaderboard (ADR 0227, Colly 30 November 2026): for each count, the
 * five who did most in a period, and where you are. Everyone who signs in
 * sees it, and anyone can leave it from You. Only accounts are on it: a
 * freelancer without one has no way to leave, so isn't put on.
 */
export const BOARD_PERIODS = ['month', 'year', 'all'] as const
export type BoardPeriod = (typeof BOARD_PERIODS)[number]
export const BOARD_PERIOD_WORDS: Record<BoardPeriod, string> = { month: 'This month', year: 'This year', all: 'All time' }
/** How many each board names. */
export const BOARD_TOP = 5

export interface BoardRow {
  /** "Aoife B.": a first name and the family name's first letter. */
  name: string
  count: number
  /** 1 for the most; a tie shares a place. */
  place: number
  me: boolean
}

export interface Board {
  stat: StatKey | 'score'
  top: BoardRow[]
  /** Your own row when you're on the board and not in its top five; none with nothing to count. */
  mine?: BoardRow
}

export interface LeaderBoard {
  period: BoardPeriod
  /** A director can turn the whole board off. */
  on: boolean
  /** You asked to be left off it. */
  off: boolean
  boards: Board[]
}

/** The first day of a period, by the Irish calendar, or none for all time. */
export function periodStart(period: BoardPeriod, today: string): string | null {
  if (period === 'month') return `${today.slice(0, 7)}-01`
  if (period === 'year') return `${today.slice(0, 4)}-01-01`
  return null
}

/** "Aoife B." from "Aoife Byrne"; one word stays as it is. */
export function boardName(full: string): string {
  const words = full.trim().split(/\s+/).filter(Boolean)
  if (words.length < 2) return words[0] ?? 'Someone'
  return `${words[0]} ${words[words.length - 1]!.charAt(0).toLocaleUpperCase('en-IE')}.`
}

/** Places for counts, most first: a tie shares its place, and the next place skips (1, 1, 3). Nothing counted, no place. */
export function rank<T extends { count: number }>(rows: readonly T[]): (T & { place: number })[] {
  const sorted = rows.filter((r) => r.count > 0).sort((a, b) => b.count - a.count)
  return sorted.map((r) => ({ ...r, place: sorted.findIndex((s) => s.count === r.count) + 1 }))
}
