import { z } from 'zod'
import { MAX_QTY } from './stock.ts'

/**
 * A job's load-out check (ADR 0302): at the end of a job, whoever ran the day checks the van against what the job took,
 * line by line, before it leaves the venue. It is the one moment kit that's left behind can still be walked back for.
 * What isn't on the van is reported missing against the job (ADR 0018), so the warehouse and the office know before the
 * van is back; the check itself is kept, with who made it and when, so a check back that finds something gone can tell
 * a loss at the venue from one after it.
 *
 * One a job, made once: anything found or lost afterwards is said as any report is. Made on the person's own link;
 * nothing here contacts anyone.
 */

const id = z.string().min(1).max(64)

/** How long after a job's last day its load-out can still be checked: the van may leave the morning after. */
export const LOAD_OUT_DAYS_AFTER = 3

export interface LoadOutShort {
  modelId: string
  /** How many of them weren't on the van. */
  qty: number
}

export interface LoadOut {
  /** `<job>.loadout`: one a job. */
  id: string
  jobId: string
  /** Who checked the van, while they're in the app. */
  by: string | null
  /** How many pieces the list they checked against held. */
  pieces: number
  /** What wasn't on the van, a product each; empty when it all was. */
  short: LoadOutShort[]
  /** When it was made, as the server keeps it. */
  savedAt: string
}

export interface LoadOutEntities {
  loadOut: LoadOut
}
export const LOAD_OUT_ENTITY_NAMES = ['loadOut'] as const

export const loadOutId = (jobId: string) => `${jobId}.loadout`

export const loadOutCommandSchemas = {
  /**
   * The van checked at the end of a job: how many pieces the list held, and each product that came up short, with the id
   * its missing report takes (so the same check sent twice reports once).
   */
  'loadOut.check': z.object({
    jobId: id,
    /** Who checked: their own person, as a link gives it; signed in, the server goes by the account. */
    by: id.nullable().optional(),
    pieces: z.number().int().min(0).max(1_000_000),
    short: z
      .array(z.object({ modelId: id, qty: z.number().int().min(1).max(MAX_QTY), faultId: id }))
      .max(500)
      .refine((s) => new Set(s.map((x) => x.modelId)).size === s.length, { message: 'A product is short once.' }),
    at: z.string().datetime({ offset: true }),
  }),
} as const

export const LOAD_OUT_ALREADY = "This job's load-out is checked already. Anything else broken or missing: tell the warehouse."
export const LOAD_OUT_NOT_ON = "A load-out is checked on a job that's going ahead."

/** How many pieces a check found weren't on the van. */
export const shortOf = (l: { short: readonly { qty: number }[] }) => l.short.reduce((n, s) => n + s.qty, 0)

/** The note a missing report from a load-out check carries, so Repairs says where the loss was seen. */
export const loadOutNote = (job: string, who?: string | null) => `Not on the van at the load-out of ${job}${who ? `, ${who} said` : ''}.`
