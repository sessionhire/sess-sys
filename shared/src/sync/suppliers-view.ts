import type { CommandArgs, Mutation } from '../commands.ts'
import { supplierKey, type Supplier, type SupplierEntities } from '../suppliers.ts'
import type { JobView } from './jobs-view.ts'
import type { KitLineView, KitView } from './kit-view.ts'
import type { ModelView, WarehouseView } from './stock-view.ts'

/**
 * Suppliers as a device sees them (ADR 0253): every supplier with details,
 * and every name a job's kit or a dry hire product gives that has none yet,
 * so the list is everyone we've hired from. Each with the jobs we hired
 * kit in from them for, newest first, and the dry hire products they hire us.
 */

/** A job we hired kit in for from a supplier, and what. */
export interface SupplierJob {
  job: JobView
  /** The job's kit lines with some hired in from them. */
  lines: KitLineView[]
  /** How many things, all told, hired in from them for it. */
  qty: number
}

export interface SupplierView {
  /** The record's id; undefined for a name used on jobs with no details yet. */
  id: string | undefined
  /** The one spelling shared by every way the name is typed. */
  key: string
  name: string
  /** Its details, when it has them. */
  record: (Supplier & { pending: boolean }) | undefined
  /** Jobs we hired kit in from them for, the latest first; jobs with no days yet last. */
  jobs: SupplierJob[]
  /** Dry hire products they hire us (ADR 0075). */
  products: ModelView[]
  /** The last day of the latest job we hired from them for, if any has days. */
  lastUsed: string | undefined
}

export interface SuppliersView {
  /** Every supplier, by name. */
  suppliers: SupplierView[]
  /** One by its record's id. */
  of(id: string): SupplierView | undefined
  /** One by its name, however it's spelled in case and spaces. */
  named(name: string): SupplierView | undefined
  /** Every supplier's name, by name: what a "From" box suggests. */
  names: string[]
}

type Tables = { [E in keyof SupplierEntities]: Record<string, SupplierEntities[E]> }

export function suppliersView(
  entities: Partial<Tables>,
  outbox: readonly (Mutation & { appliedSeq?: number })[],
  cursor: number,
  kit: KitView,
  warehouse: WarehouseView,
): SuppliersView {
  const records = new Map<string, Supplier & { pending: boolean }>()
  for (const s of Object.values(entities.supplier ?? {})) records.set(s.id, { ...s, pending: false })
  for (const m of outbox) {
    if (m.appliedSeq !== undefined && m.appliedSeq <= cursor) continue
    switch (m.name) {
      case 'supplier.upsert': {
        const a = m.args as CommandArgs<'supplier.upsert'>
        const { from: _from, ...kept } = a
        records.set(a.id, {
          ...kept,
          name: a.name.trim().replace(/\s+/g, ' '),
          address: a.address.trim(),
          hires: a.hires.trim(),
          notes: a.notes.trim(),
          pending: true,
        })
        break
      }
      case 'supplier.remove':
        records.delete((m.args as CommandArgs<'supplier.remove'>).id)
        break
    }
  }

  const byKey = new Map<string, SupplierView>()
  const blank = (name: string): SupplierView => ({
    id: undefined,
    key: supplierKey(name),
    name: name.trim().replace(/\s+/g, ' '),
    record: undefined,
    jobs: [],
    products: [],
    lastUsed: undefined,
  })
  // Records first, oldest id first, so two records of one name (made apart on two devices) show as the first.
  for (const r of [...records.values()].sort((a, b) => a.id.localeCompare(b.id))) {
    const key = supplierKey(r.name)
    if (!key || byKey.has(key)) continue
    byKey.set(key, { ...blank(r.name), id: r.id, record: r })
  }
  const named = (name: string) => {
    const key = supplierKey(name)
    if (!key) return undefined
    let s = byKey.get(key)
    if (!s) byKey.set(key, (s = blank(name)))
    return s
  }

  const jobs = new Map<string, Map<string, SupplierJob>>()
  for (const l of kit.lines) {
    if (!l.subhireQty || !l.job) continue
    const s = named(l.supplier)
    if (!s) continue
    const of = jobs.get(s.key) ?? new Map<string, SupplierJob>()
    jobs.set(s.key, of)
    const j = of.get(l.job.id) ?? { job: l.job, lines: [], qty: 0 }
    j.lines.push(l)
    j.qty += l.subhireQty
    of.set(l.job.id, j)
  }
  for (const m of warehouse.models) if (m.dryHire && m.supplier.trim()) named(m.supplier)!.products.push(m)

  const ends = (j: SupplierJob) => j.job.span?.end ?? ''
  for (const s of byKey.values()) {
    s.jobs = [...(jobs.get(s.key)?.values() ?? [])].sort((a, b) => ends(b).localeCompare(ends(a)) || a.job.name.localeCompare(b.job.name))
    s.lastUsed = s.jobs.find((j) => j.job.span)?.job.span?.end
    s.products.sort((a, b) => a.name.localeCompare(b.name))
  }

  const suppliers = [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, 'en-IE', { sensitivity: 'base' }))
  const ids = new Map(suppliers.filter((s) => s.id).map((s) => [s.id!, s]))
  // A second record of a name already listed is still found by its own id, as the first.
  for (const r of records.values()) if (!ids.has(r.id)) ids.set(r.id, byKey.get(supplierKey(r.name))!)
  return {
    suppliers,
    of: (id) => ids.get(id),
    named: (name) => byKey.get(supplierKey(name)),
    names: suppliers.map((s) => s.name),
  }
}
