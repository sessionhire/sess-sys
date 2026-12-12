import { costAfter, countAfter, gotTotals, LONG_NEEDS_DAYS, orderNumber, roleSeesMoney, supplierKey, type CommandArgs, type CommandName } from '@sh/shared'
import { emit, emitRemoved, Refused, type Ctx } from '../kernel.ts'
import { getProject } from '../projects/store.ts'
import { getKitLine } from '../stock/kit.ts'
import { getModel } from '../stock/store.ts'
import { emitOrder, getOrder, getSupplier, supplierNamed } from './store.ts'

/**
 * Suppliers (ADR 0253). One name, one supplier: a second of the same name
 * is refused, saying which. Renaming one renames it wherever a job's kit or
 * a dry hire product names it by the old name, so the jobs it was used on
 * stay with it. Taking one off the list takes only its details: the jobs
 * that name it keep the name. Nothing here contacts anyone.
 */

type SupplierCommand = Extract<CommandName, `supplier.${string}`>
type Handler<N extends SupplierCommand> = (ctx: Ctx, args: CommandArgs<N>) => Promise<void>

/** Every way the old name is written (" murt", "Murt"), as kit lines and products keep it. */
async function renameEverywhere(ctx: Ctx, from: string, to: string) {
  const key = supplierKey(from)
  const { rows: lines } = await ctx.tx.query<{ id: string; supplier: string }>(`SELECT id, supplier FROM kit_lines WHERE supplier <> '' ORDER BY id`)
  for (const l of lines.filter((l) => supplierKey(l.supplier) === key && l.supplier !== to)) {
    await ctx.tx.query('UPDATE kit_lines SET supplier = $2 WHERE id = $1', [l.id, to])
    await emit(ctx, 'kitLine', l.id, await getKitLine(ctx.tx, l.id))
  }
  const { rows: models } = await ctx.tx.query<{ id: string; supplier: string }>(`SELECT id, supplier FROM models WHERE supplier <> '' ORDER BY id`)
  for (const m of models.filter((m) => supplierKey(m.supplier) === key && m.supplier !== to)) {
    await ctx.tx.query('UPDATE models SET supplier = $2 WHERE id = $1', [m.id, to])
    await emit(ctx, 'model', m.id, await getModel(ctx.tx, m.id))
  }
}

export const supplierHandlers: { [N in SupplierCommand]: Handler<N> } = {
  async 'supplier.upsert'(ctx, a) {
    const name = a.name.trim().replace(/\s+/g, ' ')
    const other = await supplierNamed(ctx.tx, name, a.id)
    if (other) throw new Refused({ code: 'conflict', message: `There's already a supplier called ${other.name}.` })
    const before = await getSupplier(ctx.tx, a.id, true)
    await ctx.tx.query(
      `INSERT INTO suppliers (id, name, contacts, address, website, hires, notes, notice_days) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO UPDATE SET name = $2, contacts = $3, address = $4, website = $5, hires = $6, notes = $7, notice_days = $8`,
      // An older app leaves the notice out: what was there stays.
      [a.id, name, JSON.stringify(a.contacts), a.address.trim(), a.website, a.hires.trim(), a.notes.trim(), a.noticeDays === undefined ? (before?.noticeDays ?? null) : a.noticeDays],
    )
    const was = before?.name ?? a.from?.trim()
    if (was && was !== name) await renameEverywhere(ctx, was, name)
    await emit(ctx, 'supplier', a.id, await getSupplier(ctx.tx, a.id))
  },

  async 'supplier.remove'(ctx, a) {
    if (!(await getSupplier(ctx.tx, a.id))) return
    await ctx.tx.query('DELETE FROM suppliers WHERE id = $1', [a.id])
    await emitRemoved(ctx, 'supplier', a.id)
  },
}

/**
 * Orders to suppliers (ADR 0254). One standing order a supplier a job: a
 * second while one stands is refused, saying which. The server numbers an
 * order as it's made, after the highest number given, so a number is never
 * given twice, not even one cancelled or taken away. What was agreed for a
 * line is said only by those who see money; a change from anyone else keeps
 * the prices each product had. An order not sent yet can be taken away; one
 * sent is cancelled, so its number stays told. Nothing here contacts anyone.
 */

type OrderCommand = Extract<CommandName, `subhireOrder.${string}`>
type OrderHandler<N extends OrderCommand> = (ctx: Ctx, args: CommandArgs<N>) => Promise<void>

const tidy = (name: string) => name.trim().replace(/\s+/g, ' ')

async function linesFit(ctx: Ctx, lines: readonly { modelId: string; cents?: number | null }[]) {
  if (!roleSeesMoney(ctx.role) && lines.some((l) => l.cents !== undefined))
    throw new Refused({ code: 'forbidden', message: "Only those who see money can say what we're paying for sub-hire." })
  if (new Set(lines.map((l) => l.modelId)).size !== lines.length) throw new Refused({ code: 'invalid', message: 'Each product goes on an order once.' })
  const { rows } = await ctx.tx.query<{ id: string }>('SELECT id FROM models WHERE id = ANY($1::text[])', [lines.map((l) => l.modelId)])
  if (rows.length !== lines.length) throw new Refused({ code: 'not-found', message: "Something on the order isn't one of our products any more." })
}

/** The order that stands for this job to this supplier, other than this one. */
async function standing(ctx: Ctx, projectId: string, supplier: string, notId: string) {
  const { rows } = await ctx.tx.query<{ id: string; supplier: string; number: number }>(
    `SELECT id, supplier, number FROM subhire_orders WHERE project_id = $1 AND id <> $2 AND status <> 'cancelled' ORDER BY number`,
    [projectId, notId],
  )
  const other = rows.find((r) => supplierKey(r.supplier) === supplierKey(supplier))
  if (other) throw new Refused({ code: 'conflict', message: `This job already has ${orderNumber(other.number)} to ${other.supplier}. Change that one instead.` })
}

export const orderHandlers: { [N in OrderCommand]: OrderHandler<N> } = {
  async 'subhireOrder.create'(ctx, a) {
    if (await getOrder(ctx.tx, a.id)) return
    // A sub-hire over several shows (ADR 0258) is for no one job, so any number of them can stand to one supplier.
    if (a.projectId !== null && !(await getProject(ctx.tx, a.projectId))) throw new Refused({ code: 'not-found', message: "That job isn't here any more." })
    if (a.projectId === null && (!a.inDay || !a.backDay)) throw new Refused({ code: 'invalid', message: LONG_NEEDS_DAYS })
    const supplier = tidy(a.supplier)
    await linesFit(ctx, a.lines)
    if (a.projectId !== null) await standing(ctx, a.projectId, supplier, a.id)
    const { rows } = await ctx.tx.query<{ last: number }>(
      `INSERT INTO subhire_numbers (id, last) VALUES ('order', 1) ON CONFLICT (id) DO UPDATE SET last = subhire_numbers.last + 1 RETURNING last`,
    )
    const number = rows[0]!.last
    await ctx.tx.query(
      `INSERT INTO subhire_orders (id, project_id, supplier, number, status, delivery, in_day, back_day, lines, notes)
       VALUES ($1, $2, $3, $4, 'draft', $5, $6, $7, $8, $9)`,
      [a.id, a.projectId, supplier, number, a.delivery, a.inDay, a.backDay, JSON.stringify(costAfter(a.lines, undefined).map((c, i) => ({ modelId: c.modelId, qty: a.lines[i]!.qty, cents: c.cents }))), a.notes.trim()],
    )
    await emitOrder(ctx, a.id)
  },

  async 'subhireOrder.update'(ctx, a) {
    const o = await getOrder(ctx.tx, a.id, true)
    if (!o) throw new Refused({ code: 'not-found', message: "That order isn't here any more." })
    if (o.status === 'cancelled' && Object.keys(a).some((k) => k !== 'id' && a[k as keyof typeof a] !== undefined))
      throw new Refused({ code: 'conflict', message: `${orderNumber(o.number)} was cancelled. Make a new order instead.` })
    // Their kit is with us: it goes back to them before the order can be cancelled (ADR 0255).
    const t = gotTotals(o)
    if (a.status === 'cancelled' && o.status !== 'cancelled' && t.in > t.returned)
      throw new Refused({
        code: 'conflict',
        message: `${(t.in - t.returned).toLocaleString('en-IE')} of ${o.supplier}'s kit on ${orderNumber(o.number)} hasn't gone back to them yet. Send it back before cancelling.`,
      })
    const supplier = a.supplier !== undefined ? tidy(a.supplier) : o.supplier
    if (o.projectId !== null && a.supplier !== undefined && supplierKey(supplier) !== supplierKey(o.supplier)) await standing(ctx, o.projectId, supplier, o.id)
    const inDay = a.inDay !== undefined ? a.inDay : o.inDay
    const backDay = a.backDay !== undefined ? a.backDay : o.backDay
    if (o.projectId === null && (!inDay || !backDay)) throw new Refused({ code: 'invalid', message: LONG_NEEDS_DAYS })
    if (inDay && backDay && inDay > backDay) throw new Refused({ code: 'invalid', message: 'The kit goes back on or after the day it comes in.' })
    let kept = o.kept
    if (a.lines) {
      await linesFit(ctx, a.lines)
      const before = { id: o.id, lines: o.kept.map((l) => ({ modelId: l.modelId, cents: l.cents })) }
      kept = costAfter(a.lines, before).map((c, i) => ({ modelId: c.modelId, qty: a.lines![i]!.qty, cents: c.cents }))
    }
    await ctx.tx.query(
      `UPDATE subhire_orders SET supplier = $2, status = $3, delivery = $4, in_day = $5, back_day = $6, lines = $7, supplier_ref = $8, notes = $9 WHERE id = $1`,
      [
        o.id,
        supplier,
        a.status ?? o.status,
        a.delivery ?? o.delivery,
        inDay,
        backDay,
        JSON.stringify(kept),
        a.supplierRef !== undefined ? a.supplierRef.trim() : o.supplierRef,
        a.notes !== undefined ? a.notes.trim() : o.notes,
      ],
    )
    await emitOrder(ctx, o.id)
  },

  async 'subhireOrder.remove'(ctx, a) {
    const o = await getOrder(ctx.tx, a.id, true)
    if (!o) return
    if (o.status !== 'draft') throw new Refused({ code: 'conflict', message: `${orderNumber(o.number)} has gone to ${o.supplier}, so cancel it instead.` })
    if (gotTotals(o).in > 0) throw new Refused({ code: 'conflict', message: `Kit on ${orderNumber(o.number)} has come in, so it can't be taken away.` })
    await ctx.tx.query('DELETE FROM subhire_orders WHERE id = $1', [o.id])
    await emitRemoved(ctx, 'subhireOrder', o.id)
    await emitRemoved(ctx, 'subhireOrderCost', o.id)
  },

  /** The kit counted at one stage (ADR 0255): all told, so saying it twice changes nothing. */
  async 'subhireOrder.count'(ctx, a) {
    const o = await getOrder(ctx.tx, a.id, true)
    if (!o) throw new Refused({ code: 'not-found', message: "That order isn't here any more." })
    const { rows } = await ctx.tx.query<{ id: string; name: string }>('SELECT id, name FROM models WHERE id = ANY($1::text[])', [a.lines.map((l) => l.modelId)])
    const names = new Map(rows.map((r) => [r.id, r.name]))
    const after = countAfter(o, a, (id) => names.get(id) ?? 'A product since removed')
    if ('reason' in after) throw new Refused({ code: 'conflict', message: after.reason })
    await ctx.tx.query('UPDATE subhire_orders SET got = $2 WHERE id = $1', [o.id, JSON.stringify(after.got)])
    await emitOrder(ctx, o.id)
  },
}
