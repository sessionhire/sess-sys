import { supplierKey, type SubhireGot, type SubhireOrder, type SubhireOrderCost, type Supplier } from '@sh/shared'
import type { Queryable } from '../db.ts'
import { emit, type Ctx } from '../kernel.ts'

/** Reading suppliers back as devices see them (ADR 0253). */

const SUPPLIER = `id, name, contacts, address, website, hires, notes, notice_days`

type Row = Record<string, any>

export const toSupplier = (r: Row): Supplier => ({
  id: r.id,
  name: r.name,
  contacts: r.contacts ?? [],
  address: r.address,
  website: r.website,
  hires: r.hires,
  notes: r.notes,
  noticeDays: r.notice_days ?? null,
})

export async function getSupplier(q: Queryable, id: string, lock = false) {
  const { rows } = await q.query(`SELECT ${SUPPLIER} FROM suppliers WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id])
  return rows[0] ? toSupplier(rows[0]) : undefined
}

/** Another supplier with this name, however it's spelled in case and spaces. */
export async function supplierNamed(q: Queryable, name: string, notId: string) {
  const { rows } = await q.query(`SELECT ${SUPPLIER} FROM suppliers WHERE id <> $2 AND lower(regexp_replace(btrim(name), '\\s+', ' ', 'g')) = $1 ORDER BY id`, [
    supplierKey(name),
    notId,
  ])
  return rows[0] ? toSupplier(rows[0]) : undefined
}

const ORDER = `id, project_id, supplier, number, status, delivery, in_day::text, back_day::text, lines, supplier_ref, notes, got`

/** An order's line as kept: with what was agreed for it, which devices are sent apart. */
export interface KeptLine {
  modelId: string
  qty: number
  cents: number | null
}

export const toOrder = (r: Row): SubhireOrder & { kept: KeptLine[] } => ({
  id: r.id,
  projectId: r.project_id,
  supplier: r.supplier,
  number: r.number,
  status: r.status,
  delivery: r.delivery,
  inDay: r.in_day ?? null,
  backDay: r.back_day ?? null,
  lines: (r.lines as KeptLine[]).map((l) => ({ modelId: l.modelId, qty: l.qty })),
  supplierRef: r.supplier_ref,
  notes: r.notes,
  got: (r.got ?? []) as SubhireGot[],
  kept: r.lines as KeptLine[],
})

export async function getOrder(q: Queryable, id: string, lock = false) {
  const { rows } = await q.query(`SELECT ${ORDER} FROM subhire_orders WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id])
  return rows[0] ? toOrder(rows[0]) : undefined
}

/** The order and, apart, what was agreed for it, to the change feed. */
export async function emitOrder(ctx: Ctx, id: string) {
  const o = await getOrder(ctx.tx, id)
  if (!o) return
  const { kept, ...order } = o
  await emit(ctx, 'subhireOrder', id, order)
  await emit(ctx, 'subhireOrderCost', id, { id, lines: kept.map((l) => ({ modelId: l.modelId, cents: l.cents })) } satisfies SubhireOrderCost)
}

/** Products combined (ADR 0231): an order's lines for the ones combined are the kept one's, one line with their numbers and prices added. */
export async function moveOrderLines(ctx: Ctx, into: string, ids: readonly string[]) {
  const { rows } = await ctx.tx.query<{ id: string; lines: KeptLine[]; got: SubhireGot[] }>(
    `SELECT id, lines, got FROM subhire_orders
      WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(lines) l WHERE l->>'modelId' = ANY($1::text[]))
         OR EXISTS (SELECT 1 FROM jsonb_array_elements(got) g WHERE g->>'modelId' = ANY($1::text[]))
      ORDER BY id`,
    [ids],
  )
  for (const r of rows) {
    const out: KeptLine[] = []
    for (const l of r.lines) {
      const modelId = ids.includes(l.modelId) ? into : l.modelId
      const same = out.find((o) => o.modelId === modelId)
      if (!same) out.push({ ...l, modelId })
      else {
        same.qty += l.qty
        same.cents = same.cents === null || l.cents === null ? null : same.cents + l.cents
      }
    }
    // What was counted of them, added up the same way, the notes kept one after the other.
    const got: SubhireGot[] = []
    for (const g of r.got ?? []) {
      const modelId = ids.includes(g.modelId) ? into : g.modelId
      const same = got.find((o) => o.modelId === modelId)
      if (!same) got.push({ ...g, modelId })
      else {
        for (const k of ['in', 'out', 'back', 'returned', 'damaged'] as const) same[k] += g[k]
        same.note = [same.note, g.note].filter(Boolean).join(' ')
      }
    }
    await ctx.tx.query('UPDATE subhire_orders SET lines = $2, got = $3 WHERE id = $1', [r.id, JSON.stringify(out), JSON.stringify(got)])
    await emitOrder(ctx, r.id)
  }
}
