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

/** What the directors' card is told: whether screens are recorded, how many are kept, from how many staff, and since when. */
export interface UseStatus {
  on: boolean
  screens: number
  people: number
  since: string | null
  keptDays: number
}
