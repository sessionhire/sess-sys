import { supplierKey, type CommandArgs, type CommandName } from '@sh/shared'
import { emit, emitRemoved, Refused, type Ctx } from '../kernel.ts'
import { getKitLine } from '../stock/kit.ts'
import { getModel } from '../stock/store.ts'
import { getSupplier, supplierNamed } from './store.ts'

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
      `INSERT INTO suppliers (id, name, contacts, address, website, hires, notes) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO UPDATE SET name = $2, contacts = $3, address = $4, website = $5, hires = $6, notes = $7`,
      [a.id, name, JSON.stringify(a.contacts), a.address.trim(), a.website, a.hires.trim(), a.notes.trim()],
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
