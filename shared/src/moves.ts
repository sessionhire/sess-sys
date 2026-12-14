import { z } from 'zod'
import { whole } from './plain.ts'
import { MAX_QTY } from './stock.ts'

/**
 * Scanning kit out to jobs and back in (ADR 0017). Each scan is a
 * movement: the job, out or back, the numbered item or the product and how
 * many, and when it happened on the phone. A scan records something that
 * already happened, so the server keeps it whatever the plan says; what's
 * out where is worked out on each device from the movements
 * (sync/pick-view.ts), ordered by when they happened.
 */

const id = z.string().min(1).max(64)

export const DIRECTIONS = ['out', 'in'] as const
export type Direction = (typeof DIRECTIONS)[number]

/**
 * What was said at the check back about kit on the job's list that was never scanned or counted out (ADR 0296):
 * - went: on a movement out, it went with the job all the same, said when it came back (or didn't);
 * - stayed: on a count back in, it never left the warehouse, so it's neither out nor back.
 */
export const MOVE_SAID = ['went', 'stayed'] as const
export type MoveSaid = (typeof MOVE_SAID)[number]

export interface Movement {
  id: string
  projectId: string
  direction: Direction
  /** The numbered item scanned; null for counted kit. A case takes what's in it along. */
  assetId: string | null
  /** The item's product, or the product counted. */
  modelId: string
  /** 1 for an item. */
  qty: number
  /** When it happened, by the phone's clock. */
  at: string
  /**
   * The movement this one takes back, for an Undo pressed beside a scan's answer (audit, 5 November 2026, finding 8): the history
   * keeps both, as ADR 0072 has it, and neither counts as kit that went out or came back.
   */
  undoes?: string | null
  /** Said at the check back of kit never scanned or counted out (ADR 0296); nothing for a scan or count made as it happened. */
  said?: MoveSaid | null
}

export interface MoveEntities {
  movement: Movement
}
export const MOVE_ENTITY_NAMES = ['movement'] as const

export const moveCommandSchemas = {
  /** Always kept, unless the job or the item was never saved. */
  'move.record': z
    .object({
      id,
      projectId: id,
      direction: z.enum(DIRECTIONS),
      assetId: id.nullable(),
      modelId: id,
      qty: whole(1, MAX_QTY, 'How many'),
      at: z.string().datetime({ offset: true }),
      undoes: id.nullable().optional(),
      said: z.enum(MOVE_SAID).nullable().optional(),
    })
    .refine((m) => m.assetId === null || m.qty === 1, { message: 'A numbered item is scanned one at a time.' })
    .refine((m) => m.said !== 'went' || m.direction === 'out', { message: 'Kit said to have gone with the job is recorded as out.' })
    .refine((m) => m.said !== 'stayed' || (m.direction === 'in' && m.assetId === null), { message: "Kit that didn't go is said by the product and how many." }),
} as const
