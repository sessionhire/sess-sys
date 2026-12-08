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

/**
 * The kit itself (ADR 0255), the third step of sub-hire: for each product on an order, how many came in to our warehouse
 * from the supplier, went out with the job, came back from it, and went back to the supplier, and of those how many went
 * back damaged, with a note for anything short or damaged. Counts, not numbered items: their kit carries their labels.
 */
export const SUBHIRE_STAGES = ['in', 'out', 'back', 'returned'] as const
export type SubhireStage = (typeof SUBHIRE_STAGES)[number]
export const SUBHIRE_GOT_NOTE_LENGTH = 500

const count = (what: string) => whole(0, MAX_QTY, what)
export const subhireGot = z.object({
  modelId: id,
  in: count('How many came in'),
  out: count('How many went out'),
  back: count('How many came back'),
  returned: count('How many went back to them'),
  damaged: count('How many went back damaged'),
  note: text(SUBHIRE_GOT_NOTE_LENGTH, 'The note'),
})
export type SubhireGot = z.infer<typeof subhireGot>

export const subhireOrder = z.object({
  id,
  /**
   * The job it's for; null for a sub-hire over several shows (ADR 0258), made from Stock › Sub-hire, whose kit counts as
   * ours from the day it comes in to the day it goes back, so it always has both days.
   */
  projectId: id.nullable(),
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
  /** The kit itself, product by product, once any of it has come in (ADR 0255). */
  got: z.array(subhireGot),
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

/** A sub-hire for several shows says when its kit is ours (ADR 0258). */
export const LONG_NEEDS_DAYS = 'A sub-hire for several shows needs the day it comes in and the day it goes back.'

const datesInOrder = [
  (o: { inDay?: string | null; backDay?: string | null }) => !o.inDay || !o.backDay || o.inDay <= o.backDay,
  { message: 'The kit goes back on or after the day it comes in.' },
] as const

export const subhireCommandSchemas = {
  /** A new order, not sent yet. The server gives it its number. */
  'subhireOrder.create': z
    .object({
      id,
      /** Null for a sub-hire over several shows (ADR 0258). */
      projectId: id.nullable(),
      supplier: subhireOrder.shape.supplier,
      delivery: z.enum(SUBHIRE_DELIVERY),
      inDay: day.nullable(),
      backDay: day.nullable(),
      lines: z.array(lineIn).min(1, 'An order needs something on it.').max(SUBHIRE_LINES, `Up to ${SUBHIRE_LINES} lines on an order.`),
      notes: subhireOrder.shape.notes,
    })
    .refine(...datesInOrder)
    .refine((o) => o.projectId !== null || (!!o.inDay && !!o.backDay), { message: LONG_NEEDS_DAYS }),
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
  /**
   * The kit counted at one stage (ADR 0255): how many of each product named have come in, gone out with the job, come back,
   * or gone back to the supplier, all told, not how many more. Going back to them also says how many were damaged and a note.
   */
  'subhireOrder.count': z.object({
    id,
    stage: z.enum(SUBHIRE_STAGES),
    lines: z
      .array(
        z.object({
          modelId: id,
          qty: count('How many'),
          damaged: count('How many are damaged').optional(),
          note: text(SUBHIRE_GOT_NOTE_LENGTH, 'The note').optional(),
        }),
      )
      .min(1)
      .max(SUBHIRE_LINES),
  }),
} as const

/** Nothing counted yet for a product. */
export const noneGot = (modelId: string): SubhireGot => ({ modelId, in: 0, out: 0, back: 0, returned: 0, damaged: 0, note: '' })

/**
 * The counts after one is said (ADR 0255), on the phone as on the server, or why it can't be: never more out than came
 * in, more back than went out, or more back to them than came in. `name` says a product as a person knows it.
 */
export function countAfter(
  order: Pick<SubhireOrder, 'lines' | 'got' | 'status' | 'number'> & { projectId?: string | null },
  a: { stage: SubhireStage; lines: readonly { modelId: string; qty: number; damaged?: number; note?: string }[] },
  name: (modelId: string) => string,
): { got: SubhireGot[] } | { reason: string } {
  if (order.status === 'cancelled') return { reason: `${orderNumber(order.number)} was cancelled, so there's nothing to count on it.` }
  // A sub-hire over several shows is ours for its days (ADR 0258): it goes out and comes back on each job's own pick list.
  if (order.projectId === null && (a.stage === 'out' || a.stage === 'back'))
    return { reason: `The kit on ${orderNumber(order.number)} goes out and comes back with each job's own kit, on its pick list.` }
  const got = new Map(order.got.map((g) => [g.modelId, { ...g }]))
  const on = new Set([...order.lines.map((l) => l.modelId), ...got.keys()])
  for (const l of a.lines) {
    if (!on.has(l.modelId)) return { reason: `${name(l.modelId)} isn't on ${orderNumber(order.number)}.` }
    const g = got.get(l.modelId) ?? noneGot(l.modelId)
    const n = l.qty
    const say = (k: number) => k.toLocaleString('en-IE')
    if (a.stage === 'in') {
      if (n < g.out) return { reason: `${say(g.out)} × ${name(l.modelId)} went out with the job, so at least ${say(g.out)} came in.` }
      if (n < g.returned) return { reason: `${say(g.returned)} × ${name(l.modelId)} went back to them, so at least ${say(g.returned)} came in.` }
      g.in = n
    } else if (a.stage === 'out') {
      if (n > g.in)
        return {
          reason: g.in ? `Only ${say(g.in)} × ${name(l.modelId)} came in from them.` : `${name(l.modelId)} hasn't come in from them yet. Book it in first.`,
        }
      if (n < g.back) return { reason: `${say(g.back)} × ${name(l.modelId)} came back from the job, so at least ${say(g.back)} went out.` }
      g.out = n
    } else if (a.stage === 'back') {
      if (n > g.out) return { reason: `Only ${say(g.out)} × ${name(l.modelId)} went out with the job.` }
      g.back = n
    } else {
      if (n > g.in) return { reason: `Only ${say(g.in)} × ${name(l.modelId)} came in from them.` }
      const damaged = l.damaged ?? g.damaged
      if (damaged > n) return { reason: `Only ${say(n)} × ${name(l.modelId)} are going back, so no more than ${say(n)} are damaged.` }
      g.returned = n
      g.damaged = damaged
      if (l.note !== undefined) g.note = l.note
    }
    got.set(l.modelId, g)
  }
  // In the order's own order, then anything counted that's no longer on it.
  const order_ = [...order.lines.map((l) => l.modelId), ...[...got.keys()].filter((k) => !order.lines.some((l) => l.modelId === k))]
  return { got: order_.map((k) => got.get(k)).filter((g): g is SubhireGot => !!g) }
}

/** Where an order's kit is, all told: what was ordered, and how many came in, went out, came back and went back to them. */
export function gotTotals(order: Pick<SubhireOrder, 'lines' | 'got'>) {
  const t = { ordered: 0, in: 0, out: 0, back: 0, returned: 0, damaged: 0, short: 0 }
  for (const l of order.lines) t.ordered += l.qty
  for (const g of order.got) {
    t.in += g.in
    t.out += g.out
    t.back += g.back
    t.returned += g.returned
    t.damaged += g.damaged
  }
  // Fewer came in than ordered, product by product.
  for (const l of order.lines) t.short += Math.max(0, l.qty - (order.got.find((g) => g.modelId === l.modelId)?.in ?? 0))
  return t
}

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

/**
 * A sub-hire over several shows (ADR 0258): its kit is ours from the day it comes in to the day it goes back, once it's
 * gone to them and until it's all gone back. How many of each product: what came in less what went back, once any of it
 * has come in; what was ordered until then. Nothing while it isn't sent yet, or once cancelled.
 */
export interface HiredIn {
  orderId: string
  number: number | null
  supplier: string
  modelId: string
  qty: number
  start: string
  end: string
}

export function hiredIn(order: Pick<SubhireOrder, 'id' | 'projectId' | 'status' | 'number' | 'supplier' | 'inDay' | 'backDay' | 'lines' | 'got'>): HiredIn[] {
  if (order.projectId !== null || !order.inDay || !order.backDay) return []
  if (order.status !== 'ordered' && order.status !== 'confirmed') return []
  const got = new Map((order.got ?? []).map((g) => [g.modelId, g]))
  const out: HiredIn[] = []
  for (const modelId of new Set([...order.lines.map((l) => l.modelId), ...got.keys()])) {
    const g = got.get(modelId)
    const qty = g && g.in > 0 ? Math.max(0, g.in - g.returned) : (order.lines.find((l) => l.modelId === modelId)?.qty ?? 0)
    if (qty > 0) out.push({ orderId: order.id, number: order.number, supplier: order.supplier, modelId, qty, start: order.inDay, end: order.backDay })
  }
  return out
}
