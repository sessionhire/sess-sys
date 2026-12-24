import { z } from 'zod'

/**
 * The venue feed (ADR 0314): the 3D plans on venues' pages, for Pixel Map Maker, Throw Calc and whatever else opens a
 * venue file, read with a private link made in Admin. A link that's allowed to also saves corrections to a plan's settings
 * (ADR 0323).
 */

/** Where the feed is, before the code in the link. */
export const VENUE_FEED_PATH = '/venue-feed'
export const VENUE_FEED_NAME_MAX = 60

/** One private link, as Admin lists it. Its code is never among this. */
export interface VenueFeedLink {
  id: string
  /** Where it's used, as whoever made it called it. */
  name: string
  madeAt: string
  /** Whether it may save corrections, or only reads. */
  maySave: boolean
  lastUsed: string | null
}
export interface VenueFeedLinks {
  links: VenueFeedLink[]
}
/** A link just made: the only time its address is given. */
export interface VenueFeedMade extends VenueFeedLinks {
  address: string
}

/** What a link answers with. Another app reads this, so what is here stays, and a new version is a new number. */
export interface VenueFeed {
  format: 'letissier/venue-feed'
  version: 1
  from: string
  /** Whether this link may save corrections to a plan, as `VenueCorrection`. */
  canSave: boolean
  venues: { id: string; venue: string; title: string; bytes: number; updated: string }[]
}

/** What the server records a plan put right through a link as: not a command, as nobody signed in did it. */
export const VENUE_CORRECTED_ACTION = 'venuePlan.corrected'

const number = (min: number, max: number) => z.number().min(min).max(max)

/**
 * A plan's settings put right in another app: its size, which way up it is, its middle and what its layers are. The
 * limits are the venue file's own (web/src/venue/file.ts). Nothing else sent is kept.
 */
export const venueCorrection = z.object({
  /** The list's `updated` for the plan as it was opened, so a newer correction isn't lost. */
  updated: z.string().max(40),
  venue: z.object({
    id: z.string().min(1).max(200),
    metresPerUnit: number(1e-6, 1e4),
    origin: z.tuple([number(-1e12, 1e12), number(-1e12, 1e12)]),
    zUp: z.boolean(),
    layers: z.array(z.object({ name: z.string(), use: z.enum(['lines', 'walls', 'platform', 'hidden']), height: number(0.01, 200) })).max(20_000),
  }),
})
export type VenueCorrection = z.infer<typeof venueCorrection>
