import { supplierKey, type Supplier } from '@sh/shared'
import type { Queryable } from '../db.ts'

/** Reading suppliers back as devices see them (ADR 0253). */

const SUPPLIER = `id, name, contacts, address, website, hires, notes`

type Row = Record<string, any>

export const toSupplier = (r: Row): Supplier => ({
  id: r.id,
  name: r.name,
  contacts: r.contacts ?? [],
  address: r.address,
  website: r.website,
  hires: r.hires,
  notes: r.notes,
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
