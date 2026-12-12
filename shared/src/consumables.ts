import { z } from 'zod'
import { whole } from './plain.ts'
import { MAX_QTY } from './stock.ts'

/**
 * Consumables (ADR 0285; gap A12 of the gap analysis of 6 December 2026): counted kit that is used up on jobs rather
 * than hired out and back, such as gaffer tape, batteries, haze fluid and gels. A product is marked as one, with the
 * number at which to order more. What goes out with a job and isn't scanned back is what the job used: settled on the
 * job in one press, it comes off the stock rather than staying out late, and Stock › Consumables shows what is running
 * low, with one press to the purchase list. Nothing here contacts anyone, and nothing is charged: what a job used is
 * kept for when invoicing comes.
 */

const id = z.string().min(1).max(64)

/** A product used up on jobs; its id is the product's. */
export interface Consumable {
  id: string
  /** Order more when the stock is at or below this; null for no level set. */
  reorderAt: number | null
  setAt: string
}

/** What a job used of one consumable, settled once its kit came back. */
export interface ConsumableUse {
  id: string
  projectId: string
  modelId: string
  qty: number
  /** Who settled it, while they're in the app. */
  by: string | null
  at: string
}

export interface ConsumableEntities {
  consumable: Consumable
  consumableUse: ConsumableUse
}
export const CONSUMABLE_ENTITY_NAMES = ['consumable', 'consumableUse'] as const

export const consumableCommandSchemas = {
  /** Mark a counted product as used up on jobs, with the level to order more at; `used: false` makes it ordinary kit again. */
  'consumable.set': z.object({ modelId: id, used: z.boolean(), reorderAt: whole(0, MAX_QTY, 'The level to order more at').nullable() }),
  /** What a job used of a consumable: off the stock, and no longer out with the job. */
  'consumable.used': z.object({ id, projectId: id, modelId: id, qty: whole(1, MAX_QTY, 'How many were used') }),
} as const

export const CONSUMABLE_NOT_COUNTED = 'Only counted kit is used up on jobs: numbered items each come back or are reported missing.'
export const CONSUMABLE_NOT_ONE = "That product isn't marked as used up on jobs."
export const CONSUMABLE_NO_JOB = "That job isn't here any more."

/** How far back "used lately" looks, in days. */
export const CONSUMABLE_USE_DAYS = 90

/** Whether a consumable is running low: at or below its level, when it has one. */
export const runningLow = (c: Pick<Consumable, 'reorderAt'>, onHand: number) => c.reorderAt !== null && onHand <= c.reorderAt

/**
 * How many to order: enough to be back over the level by as many as were used lately, at least one more than the
 * level, rounded up to a whole ten over ten.
 */
export function toOrder(c: Pick<Consumable, 'reorderAt'>, onHand: number, usedLately: number): number {
  const target = Math.max((c.reorderAt ?? 0) + 1, (c.reorderAt ?? 0) + usedLately)
  const n = Math.max(0, target - onHand)
  return n > 10 ? Math.ceil(n / 10) * 10 : n
}
