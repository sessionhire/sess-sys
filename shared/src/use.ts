import { z } from 'zod'

/**
 * How the app is used (ADR 0215): the screens people open, kept so the
 * paths they really take can be set beside the ones the app was drawn for.
 * What is kept of a screen is its shape, never which job, person or
 * product it showed.
 */

/** A visit ends when nothing has been opened for this long; the next screen starts a new one. */
export const VISIT_IDLE_MS = 30 * 60_000
/** How long each screen opened is kept; after that only the day's counts stay. */
export const USE_KEPT_DAYS = 90
/** The most screens a device sends at once, and keeps while it has no signal. */
export const USE_BATCH = 200

const WORD = /^[a-z]+(-[a-z]+)*$/
const DAY = /^\d{4}-\d{2}(-\d{2})?$/

/**
 * An address in the app as its shape: "#jobs/0mi3x…/crew" is "#jobs/:id/crew".
 * Each part that is a plain word (a place, a tab) stays; a day or a month
 * becomes ":day"; anything else, which is a record's own id, becomes ":id".
 * So nothing of a job, a person or a product is in it.
 */
export function screenShape(hash: string): string {
  const parts = hash.replace(/^#/, '').split('?')[0]!.split('/').filter(Boolean).slice(0, 8)
  if (!parts.length) return '#home'
  return `#${parts
    .map((p, i) => {
      let part = p
      try {
        part = decodeURIComponent(p)
      } catch {
        // An address that isn't well formed is still a record's, not a place.
      }
      if (DAY.test(part)) return ':day'
      // The first part is always a place; later, a word of up to 24 letters is a tab or a page, and anything longer is taken for an id.
      return WORD.test(part) && (i === 0 || part.length <= 24) ? part.slice(0, 24) : ':id'
    })
    .join('/')}`
}

/** A shape as the server takes it: only what screenShape makes. */
const shape = z
  .string()
  .max(160)
  .regex(/^#(:id|:day|[a-z]+(-[a-z]+)*)(\/(:id|:day|[a-z]+(-[a-z]+)*)){0,7}$/)

/** What a device sends: the screens opened since it last sent, each with how long ago it was opened. */
export const useReport = z.object({
  visit: z.string().regex(/^[a-z0-9]{8,40}$/),
  desk: z.boolean(),
  version: z.string().max(20),
  screens: z
    .array(
      z.object({
        screen: shape,
        /** Milliseconds before this was sent that the screen was opened; the server's clock does the rest. */
        ago: z.number().int().min(0),
        /** The visit it was part of, when not the one sending. */
        visit: z
          .string()
          .regex(/^[a-z0-9]{8,40}$/)
          .optional(),
      })
    )
    .min(1)
    .max(USE_BATCH),
})
export type UseReport = z.infer<typeof useReport>

/**
 * Said by a device on its live connection (ADR 0318): the screen it has
 * open, by its shape, and whether it's being looked at (a tab behind
 * another, or a phone app in the background, isn't). `null` is nothing to
 * say: signed out, or the record turned off. Held in the server's memory
 * while the connection is up and never written down.
 */
export const hereMessage = z.object({
  type: z.literal('here'),
  screen: shape.nullable(),
  desk: z.boolean(),
  looking: z.boolean(),
  /** Milliseconds since the screen was opened. */
  ago: z.number().int().min(0),
})
export type HereMessage = z.infer<typeof hereMessage>

/** How far back "Used it lately" on Admin › Use goes. */
export const LATELY_MINUTES = 60
/** How often the live part of Admin › Use reads again, while it's on screen. */
export const USE_NOW_EVERY_MS = 5_000

/** One device's screen, as it stands. */
export interface UseHere {
  screen: string
  desk: boolean
  looking: boolean
  /** How long ago it was opened. */
  minutes: number
}

/** Who is in the app this minute and on which screen (ADR 0318), for directors. */
export interface UseNow {
  /** Whether screens are recorded; nobody is shown while they aren't. */
  on: boolean
  /** Each member of staff with the app open, by name; the screens being looked at first. */
  here: { key: string; name: string; you: boolean; places: UseHere[] }[]
  /** Staff who used it in the last hour and don't have it open now, and freelancers who opened their own page (ADR 0324), the latest first, with the last screen each opened. */
  lately: { key: string; name: string; you: boolean; screen: string; minutes: number }[]
  /** Pages opened from a link in the last hour with nobody to them. */
  pages: { screen: string; opens: number }[]
}

/** What the directors' card is told: whether screens are recorded, how many are kept, from how many staff, and since when. */
export interface UseStatus {
  on: boolean
  screens: number
  people: number
  since: string | null
  keptDays: number
}

/** The stretches the Use pages look back over, in days; the longest is as long as a screen is kept. */
export const USE_RANGES = [7, 30, USE_KEPT_DAYS] as const
export type UseRange = (typeof USE_RANGES)[number]

/** Admin › Use (ADR 0216): who used the app, which screens, over the last so many days. For directors. */
export interface UseSummary {
  days: number
  /** Each day in the stretch, oldest first: how many staff opened the app, and how many screens between them. */
  byDay: { day: string; people: number; opens: number }[]
  /** The same by week, each from its Monday, oldest first: for a stretch too long to read a day at a time. */
  byWeek: { week: string; people: number; opens: number }[]
  /** Each member of staff who opened anything, the most first. The name is the account's, as the history says it. */
  people: { userId: string | null; name: string; opens: number; visits: number; days: number; lastAt: string }[]
  /** Each freelancer who opened their own page, the most first (ADR 0324). Pages opened before their names were kept aren't here. */
  freelancers: { personId: string; name: string; opens: number; days: number; lastAt: string }[]
  /** Each screen staff opened, the most first. */
  screens: { screen: string; opens: number; people: number }[]
  /** The server's own pages (freelancers' links, clients' quotes, the Apply page), each with how many freelancers are known among those who opened it. */
  pages: { screen: string; who: 'link' | 'client' | 'public'; opens: number; people: number }[]
}

/** Where people were before a screen and where they went after it, within a visit. */
export interface UseAround {
  screen: string
  /** Times it was opened in the stretch. */
  opens: number
  /** The screen before, the most first; `null` is a visit that started here. */
  before: { screen: string | null; count: number }[]
  /** The screen after, the most first; `null` is a visit that ended here. */
  after: { screen: string | null; count: number }[]
}

const AREA_WORDS: Record<string, string> = { home: 'Home', jobs: 'Jobs', stock: 'Stock', crew: 'Crew', menu: 'Menu', admin: 'Admin', me: 'You', history: 'History', notifications: 'Notifications' }
const ONE_OF: Record<string, string> = { jobs: 'a job', stock: 'a product', crew: 'a person', person: 'a person', people: 'a person', clients: 'a client', venues: 'a venue', vehicles: 'a vehicle', racks: 'a rack', places: 'a place', quotes: 'a quote', 'current-rms': 'a past quote', item: 'an item', count: 'a count' }
const SERVER_PAGES: [RegExp, string][] = [
  [/^\/f\/:token/, 'A freelancer’s page'],
  [/^\/q\/:token/, 'A client’s quote page'],
  [/^\/join/, 'The Apply page'],
  [/^\/privacy/, 'The privacy page'],
  [/^\/link/, 'The lost link page'],
]
const sentence = (word: string) => (word ? word[0]!.toUpperCase() + word.slice(1).replace(/-/g, ' ') : word)
/**
 * A page under a freelancer's or a client's link whose address isn't what the app calls it (audit of 1 January 2027: a call
 * sheet read "Sheet", the venue in 3D "Sheet, Venue, Drawing", the client's 3D view "3d" and the bugs and ideas page "App").
 * By what follows the link, with whichever one it is written `:id`. The fetches a 3D page makes for its own drawing and
 * pictures aren't counted as pages any more (server/src/use/routes.ts); the ones counted before that are named here until
 * they're 90 days old.
 */
const SERVER_TAILS: Record<string, readonly string[]> = {
  'sheet/:id': ['Call sheet'],
  'sheet/:id/wiring': ['Call sheet', 'Wiring'],
  'sheet/:id/venue/:id': ['Call sheet', 'The venue in 3D'],
  'sheet/:id/venue/:id/drawing': ['Call sheet', 'The venue in 3D', 'its drawing'],
  'sheet/:id/venue/:id/model': ['Call sheet', 'The venue in 3D', 'its model'],
  'sheet/:id/venue/:id/sight/:id': ['Call sheet', 'The venue in 3D', 'a photo or scan'],
  '3d': ['The screen in 3D'],
  '3d/drawing': ['The screen in 3D', 'its drawing'],
  '3d/model': ['The screen in 3D', 'its model'],
  picture: ['The picture of the screen'],
  pdf: ['The quote as a PDF'],
  app: ['Report a bug or idea'],
  data: ['Everything we hold on them'],
}

/**
 * A screen's shape in words: "#jobs/:id/crew" is "Jobs › a job › Crew", and
 * the server's "/f/:token/sheet/:id" is "A freelancer’s page › Call sheet". The
 * shape itself stays the key; this is only how it's said. Beside their name,
 * a freelancer's page is "Their own page".
 */
export function screenWords(shape: string, theirs = false): string {
  const sent = shape.startsWith('sent ')
  const path = sent ? shape.slice(5) : shape
  if (path.startsWith('/')) {
    const page = SERVER_PAGES.find(([re]) => re.test(path))
    const after = path
      .split('/')
      .filter(Boolean)
      .slice(page && /^\/[fq]\//.test(path) ? 2 : 1)
    const rest = (page && SERVER_TAILS[after.map((p) => (p.startsWith(':') ? ':id' : p)).join('/')]) || after.filter((p) => !p.startsWith(':')).map(sentence)
    return [theirs && path.startsWith('/f/') ? 'Their own page' : (page?.[1] ?? path), ...rest, ...(sent ? ['sent'] : [])].join(' › ')
  }
  const parts = path.replace(/^#/, '').split('/').filter(Boolean)
  return parts.map((p, i) => (p === ':id' ? (ONE_OF[parts[i - 1] ?? ''] ?? 'one of them') : p === ':day' ? 'a day' : i === 0 ? (AREA_WORDS[p] ?? sentence(p)) : sentence(p))).join(' › ') || 'Home'
}
