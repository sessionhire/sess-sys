import { z } from 'zod'
import { text, whole } from './plain.ts'
import { MAX_QTY } from './stock.ts'

/**
 * Kit on jobs (ADR 0014): how many of each product a job needs, for the
 * whole job or for one of its phases, and how many of those are hired in
 * from another company. The architecture calls a line of a job's kit an
 * equipment line; the code calls it a kit line.
 *
 * Nothing is refused for being short. What's free and what's short is
 * worked out on each device from the jobs, their phases, these lines and
 * the stock list (sync/kit-view.ts), and shown until someone sorts it out.
 */

const id = z.string().min(1).max(64)
const qty = whole(1, MAX_QTY, 'How many')
const subhireQty = whole(0, MAX_QTY, 'How many are subhired')

export const kitLine = z.object({
  id,
  projectId: id,
  /** Null: the whole job, from its first day to its last. */
  phaseId: id.nullable(),
  modelId: id,
  qty,
  /** How many of them are hired in from another company rather than taken from Session Hire's own. */
  subhireQty,
  /** Who they're hired from, as typed. */
  supplier: text(200, 'The supplier'),
  /** Such as "spares" or "for the side stage". */
  notes: text(500, 'The note'),
  /**
   * What it came with, for the list to show it under (ADR 0309): the kit line of the product it's an accessory of, or the
   * name of the package it was added from. Neither for kit added on its own, nor on lines from before.
   */
  under: id.nullable().optional(),
  package: text(200, "The package's name").optional(),
})
export type KitLine = z.infer<typeof kitLine>

/**
 * The note on kit the warehouse put on the job from its pick list (Colly, 3 December 2026): kit the office's quote missed,
 * noticed by whoever picks it. It starts the line's note, with why after it, so the office can tell it from their own.
 */
export const ADDED_AT_PICK = 'Added at the pick list'

/** The note for kit added at the pick list, with why if one was typed. */
export function addedAtPickNote(why: string): string {
  const w = why.trim()
  return (w ? `${ADDED_AT_PICK}: ${w}` : ADDED_AT_PICK).slice(0, 500)
}

/**
 * The office's answer to kit added at the pick list that isn't for the client to pay for (spares, a cable): said in its
 * note, as "From the quote" is, so it's read the same on every device and in the History, and the quote stops offering it.
 */
export const NOT_CHARGED = 'not charged'

/** Why kit was added at the pick list ('' when nobody said); undefined for kit that wasn't, or that the office said isn't charged. */
export function atPickWhy(notes: string): string | undefined {
  const n = notes.trim()
  if (!n.startsWith(ADDED_AT_PICK) || notCharged(n)) return undefined
  return n.slice(ADDED_AT_PICK.length).replace(/^:\s*/, '').trim()
}

/** Kit the office said isn't for the quote. */
export const notCharged = (notes: string) => notes.trim().startsWith(`${ADDED_AT_PICK}, ${NOT_CHARGED}`)

/** The note of kit added at the pick list once the office says it isn't charged: "Added at the pick list, not charged: spares". */
export function notChargedNote(notes: string): string {
  const why = atPickWhy(notes) ?? ''
  return (why ? `${ADDED_AT_PICK}, ${NOT_CHARGED}: ${why}` : `${ADDED_AT_PICK}, ${NOT_CHARGED}`).slice(0, 500)
}

export interface KitEntities {
  kitLine: KitLine
}
export const KIT_ENTITY_NAMES = ['kitLine'] as const

const subhireFits = [
  (l: { qty?: number; subhireQty?: number }) => l.qty === undefined || l.subhireQty === undefined || l.subhireQty <= l.qty,
  { message: "More can't be subhired than the job needs." },
] as const
const somethingToChange = [
  (u: Record<string, unknown>) => Object.keys(u).some((k) => k !== 'id' && u[k] !== undefined),
  { message: 'Nothing to change.' },
] as const

export const kitCommandSchemas = {
  'kit.add': kitLine.refine(...subhireFits),
  /**
   * Only the fields the person changed, as for jobs. How many and how many
   * are subhired are checked on the server as the line will be, since
   * someone else may have changed the other.
   */
  'kit.update': z
    .object({
      id,
      phaseId: kitLine.shape.phaseId.optional(),
      modelId: id.optional(),
      qty: qty.optional(),
      subhireQty: subhireQty.optional(),
      supplier: kitLine.shape.supplier.optional(),
      notes: kitLine.shape.notes.optional(),
      under: kitLine.shape.under,
      package: kitLine.shape.package,
    })
    .refine(...somethingToChange)
    .refine(...subhireFits),
  'kit.remove': z.object({ id }),
} as const
