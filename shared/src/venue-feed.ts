/**
 * The venue feed (ADR 0313): the 3D plans on venues' pages, for Pixel Map Maker, Throw Calc and whatever else opens a
 * venue file, read with a private link made in Admin.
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
  venues: { id: string; venue: string; title: string; bytes: number; updated: string }[]
}
