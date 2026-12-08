import { z } from 'zod'
import { day } from './day.ts'
import { needed, text, whole } from './plain.ts'
import { MAX_QTY } from './stock.ts'
import { SUPPLIER_NAME_LENGTH } from './suppliers.ts'

/**
 * Orders to suppliers (ADR 0254), the second step of sub-hire: for a job,
 * one order to each supplier we hire kit in from, made from the job's kit
 * lines that are subhired from them. Each has a number the server gives,
 * the day the kit reaches our warehouse and the day it goes back, whether
 * they deliver it or we collect it, what and how many, and where it's at:
 * not sent yet, ordered, confirmed by them, or cancelled. It prints as a
 * PDF on our letterhead for the office to send; the app sends nothing.
 *
 * What we agreed to pay for each line is money (ADR 0042), so it travels
 * apart from the order, as `subhireOrderCost` (one record an order, the
 * same id), which only devices that are sent money get. Whoever changes a
 * job's kit makes and changes orders; only those who see money say prices.
 */

export const SUBHIRE_STATUSES = ['draft', 'ordered', 'confirmed', 'cancelled'] as const
export type SubhireStatus = (typeof SUBHIRE_STATUSES)[number]

export const SUBHIRE_STATUS_LABELS: Record<SubhireStatus, string> = {
  draft: 'Not sent yet',
  ordered: 'Ordered',
  confirmed: 'Confirmed',
  cancelled: 'Cancelled',
}

/** How the kit gets to our warehouse and back. */
export const SUBHIRE_DELIVERY = ['deliver', 'collect'] as const
export type SubhireDelivery = (typeof SUBHIRE_DELIVERY)[number]

export const SUBHIRE_DELIVERY_LABELS: Record<SubhireDelivery, string> = {
  deliver: 'They deliver to us and collect',
  collect: 'We collect and bring back',
}

export const SUBHIRE_NOTES_LENGTH = 2000
export const SUBHIRE_REF_LENGTH = 100
export const SUBHIRE_LINES = 200
/** A price agreed for a line: up to a million euro, in cents. */
export const SUBHIRE_MAX_CENTS = 100_000_000

const id = z.string().min(1).max(64)

export const subhireOrderLine = z.object({
  modelId: id,
  qty: whole(1, MAX_QTY, 'How many'),
})
export type SubhireOrderLine = z.infer<typeof subhireOrderLine>

export const subhireOrder = z.object({
  id,
  projectId: id,
  /** The supplier, by name, as a job's kit names them (ADR 0253). */
  supplier: needed(SUPPLIER_NAME_LENGTH, 'The supplier', 'The supplier'),
  /** Given by the server as the order is made; null on a device until then. */
  number: z.number().int().positive().nullable(),
  status: z.enum(SUBHIRE_STATUSES),
  delivery: z.enum(SUBHIRE_DELIVERY),
  /** The day the kit reaches our warehouse; null until it's said. */
  inDay: day.nullable(),
  /** The day it goes back to them; null until it's said. */
  backDay: day.nullable(),
  lines: z.array(subhireOrderLine).min(1, 'An order needs something on it.').max(SUBHIRE_LINES, `Up to ${SUBHIRE_LINES} lines on an order.`),
  /** Their number for it, once they confirm. */
  supplierRef: text(SUBHIRE_REF_LENGTH, 'Their reference'),
  /** For the supplier, printed on the order. */
  notes: text(SUBHIRE_NOTES_LENGTH, 'The notes'),
})
export type SubhireOrder = z.infer<typeof subhireOrder>

/** What we agreed to pay for each line of an order, for the whole hire, in cents; null for not agreed yet. */
export const subhireOrderCost = z.object({
  id,
  lines: z.array(z.object({ modelId: id, cents: whole(0, SUBHIRE_MAX_CENTS, 'The price').nullable() })),
})
export type SubhireOrderCost = z.infer<typeof subhireOrderCost>

export interface SubhireEntities {
  subhireOrder: SubhireOrder
  subhireOrderCost: SubhireOrderCost
}
export const SUBHIRE_ENTITY_NAMES = ['subhireOrder', 'subhireOrderCost'] as const
/** The entities only devices sent money are sent. */
export const SUBHIRE_MONEY_ENTITY_NAMES = ['subhireOrderCost'] as const

/** A line as a change gives it: a price only from those who see money; left out, the price stays as it was. */
const lineIn = subhireOrderLine.extend({ cents: whole(0, SUBHIRE_MAX_CENTS, 'The price').nullable().optional() })

const datesInOrder = [
  (o: { inDay?: string | null; backDay?: string | null }) => !o.inDay || !o.backDay || o.inDay <= o.backDay,
  { message: 'The kit goes back on or after the day it comes in.' },
] as const

export const subhireCommandSchemas = {
  /** A new order, not sent yet. The server gives it its number. */
  'subhireOrder.create': z
    .object({
      id,
      projectId: id,
      supplier: subhireOrder.shape.supplier,
      delivery: z.enum(SUBHIRE_DELIVERY),
      inDay: day.nullable(),
      backDay: day.nullable(),
      lines: z.array(lineIn).min(1, 'An order needs something on it.').max(SUBHIRE_LINES, `Up to ${SUBHIRE_LINES} lines on an order.`),
      notes: subhireOrder.shape.notes,
    })
    .refine(...datesInOrder),
  /** Only what's named changes. */
  'subhireOrder.update': z
    .object({
      id,
      supplier: subhireOrder.shape.supplier.optional(),
      status: z.enum(SUBHIRE_STATUSES).optional(),
      delivery: z.enum(SUBHIRE_DELIVERY).optional(),
      inDay: day.nullable().optional(),
      backDay: day.nullable().optional(),
      lines: z.array(lineIn).min(1, 'An order needs something on it.').max(SUBHIRE_LINES, `Up to ${SUBHIRE_LINES} lines on an order.`).optional(),
      supplierRef: subhireOrder.shape.supplierRef.optional(),
      notes: subhireOrder.shape.notes.optional(),
    })
    .refine(...datesInOrder),
  /** An order not sent yet, taken away. One sent is cancelled instead, so its number stays told. */
  'subhireOrder.remove': z.object({ id }),
} as const

/** "PO 0007": an order's number as it's printed; "New order" before it has one. */
export const orderNumber = (n: number | null | undefined) => (n ? `PO ${String(n).padStart(4, '0')}` : 'New order')

/** "PO 0007 Murt Hire.pdf", safe as a file name. */
export const orderFileName = (n: number | null | undefined, supplier: string) =>
  `${orderNumber(n)} ${supplier}`
    .replace(/[^\p{L}\p{N} ._-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim() + '.pdf'

/** What a job's kit subhires from each supplier, by product: the lines an order to them should hold. */
export function subhireWanted(
  lines: readonly { modelId: string; subhireQty: number; supplier: string }[],
  key: (name: string) => string,
): Map<string, { supplier: string; lines: Map<string, number> }> {
  const out = new Map<string, { supplier: string; lines: Map<string, number> }>()
  for (const l of lines) {
    if (l.subhireQty <= 0) continue
    const k = key(l.supplier)
    const s = out.get(k) ?? { supplier: l.supplier.trim().replace(/\s+/g, ' '), lines: new Map<string, number>() }
    s.lines.set(l.modelId, (s.lines.get(l.modelId) ?? 0) + l.subhireQty)
    out.set(k, s)
  }
  return out
}
