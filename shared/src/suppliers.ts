import { z } from 'zod'
import { contact } from './jobs.ts'
import { needed, text } from './plain.ts'
import { cleanLink } from './purchases.ts'

/**
 * Suppliers (ADR 0253): the companies Session Hire hires kit in from when
 * its own isn't enough, or it has none (sub-hire), each with who to talk
 * to, where their warehouse is, what we usually hire from them and notes.
 *
 * A job's kit and a quote's lines name a supplier by its name, as they did
 * before there was a list (ADR 0014, 0089), so nothing kept there changes:
 * a supplier here is the details behind a name. A name typed on a job with
 * no details yet is still listed, so the list is every supplier we've
 * used, and filling one in is "Add details". Renaming one renames it on
 * every job's kit and every dry hire product that names it, so the two
 * never drift apart.
 *
 * Nothing here contacts a supplier: orders to them, and sending those,
 * come later and stay behind a switch until launch.
 */

export const SUPPLIER_NAME_LENGTH = 200
export const SUPPLIER_ADDRESS_LENGTH = 500
export const SUPPLIER_HIRES_LENGTH = 500
export const SUPPLIER_NOTES_LENGTH = 2000
export const SUPPLIER_LINK_LENGTH = 500
export const SUPPLIER_CONTACTS = 20
export const SUPPLIER_NOTICE_MAX = 90

const id = z.string().min(1).max(64)

const website = z
  .string()
  .transform((s) => cleanLink(s))
  .pipe(
    z
      .string()
      .max(SUPPLIER_LINK_LENGTH, `Their website can be up to ${SUPPLIER_LINK_LENGTH} characters.`)
      .refine((s) => s === '' || /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(s), "Their website isn't a web address, such as murthire.ie."),
  )

export const supplier = z.object({
  id,
  name: needed(SUPPLIER_NAME_LENGTH, "The supplier's name", "The supplier's name"),
  contacts: z.array(contact).max(SUPPLIER_CONTACTS, `Up to ${SUPPLIER_CONTACTS} contacts, please.`),
  /** Where their kit is collected from and goes back to: a line each, as on a letter. */
  address: text(SUPPLIER_ADDRESS_LENGTH, 'The address'),
  website,
  /** What we usually hire from them, in a few words: "Moving heads, hazers, LED wall". */
  hires: text(SUPPLIER_HIRES_LENGTH, 'What we hire from them'),
  notes: text(SUPPLIER_NOTES_LENGTH, 'The notes'),
  /**
   * How many days' notice they need to have kit ready (ADR 0281): the shortage forecast's day to order by is this many days
   * before the first short day. Null, or left out by an older app, for the usual week.
   */
  noticeDays: z.number().int('Days of notice are whole days.').min(0, "Days of notice can't be fewer than none.").max(SUPPLIER_NOTICE_MAX, `Up to ${SUPPLIER_NOTICE_MAX} days' notice.`).nullable().optional(),
})
export type Supplier = z.infer<typeof supplier>

export interface SupplierEntities {
  supplier: Supplier
}
export const SUPPLIER_ENTITY_NAMES = ['supplier'] as const

export const supplierCommandSchemas = {
  /**
   * A supplier, new or changed in full. `from` is the name jobs gave it before it had details, when they're added under
   * another spelling, so the jobs are renamed with it; a supplier with details is renamed from its own name.
   */
  'supplier.upsert': supplier.extend({ from: text(SUPPLIER_NAME_LENGTH, 'The name it had').optional() }),
  /** Its details taken off the list. A job's kit that names it keeps the name. */
  'supplier.remove': z.object({ id }),
} as const

/** The one spelling two names share when they're the same supplier: "murt " and "Murt" are one. */
export const supplierKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()

/** A blank supplier of this name, as "Add details" and "New supplier" start one. */
export const blankSupplier = (id: string, name: string): Supplier => ({ id, name: name.trim(), contacts: [], address: '', website: '', hires: '', notes: '', noticeDays: null })
