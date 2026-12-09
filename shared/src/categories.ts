import { z } from 'zod'
import type { ListFilter, ListSort } from './lists.ts'
import { needed } from './plain.ts'
import { DEPARTMENT_LABELS, DEPARTMENTS, type Department } from './stock.ts'

/**
 * Product categories (ADR 0265). A category is the words on each product,
 * not a list of its own: "Speakers" is whatever the products in it say.
 * Stock › Categories lists them, with how many products each holds and in
 * which departments, and renames one on every product in it at once, so a
 * typo is put right everywhere. A category is the same one however it's
 * capitalised, as the catalogue's filter already reads it, so renaming
 * "microphones" also puts "Microphones" and "MICROPHONES" right; renaming
 * one to another's name makes them one category.
 */

/** A category as it's matched: "Pipe & Drape " and "pipe & drape" are one. */
export const categoryKey = (c: string) => c.trim().toLowerCase()

type Categorised = { id: string; category: string; department: Department; mistake?: boolean }

/** One category on Stock › Categories. */
export interface CategoryRow {
  key: string
  /** As most of its products write it: where it's a tie, with a capital first, then the first in name order. */
  name: string
  /** Every way its products write it, most used first: more than one says it's written differently. */
  spellings: { name: string; count: number }[]
  /** Products in it, those added by mistake left out. */
  count: number
  /** The departments its products are in, in the departments' order. */
  departments: Department[]
}

/** Whether it starts with a capital, as a category reads best. */
const capital = (s: string) => /^\p{Lu}/u.test(s)

/** The categories in use, A to Z; products added by mistake don't count and products with none are left out. */
export function categoryRows(models: readonly Categorised[]): CategoryRow[] {
  const by = new Map<string, { spellings: Map<string, number>; count: number; departments: Set<Department> }>()
  for (const m of models) {
    if (m.mistake) continue
    const key = categoryKey(m.category)
    if (!key) continue
    const row = by.get(key) ?? { spellings: new Map(), count: 0, departments: new Set() }
    const said = m.category.trim()
    row.spellings.set(said, (row.spellings.get(said) ?? 0) + 1)
    row.count++
    row.departments.add(m.department)
    by.set(key, row)
  }
  return [...by.entries()]
    .map(([key, r]) => {
      const spellings = [...r.spellings.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || Number(capital(b.name)) - Number(capital(a.name)) || a.name.localeCompare(b.name))
      return { key, name: spellings[0]!.name, spellings, count: r.count, departments: DEPARTMENTS.filter((d) => r.departments.has(d)) }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'en-IE', { sensitivity: 'base' }))
}

/** "Audio, Lighting": the departments a category's products are in. */
export const departmentWords = (ds: readonly Department[]) => ds.map((d) => DEPARTMENT_LABELS[d]).join(', ')

/** The products a rename changes: every one in the category, however written, that doesn't already say it as it's being renamed. */
export const renamed = <T extends Pick<Categorised, 'category'>>(models: Iterable<T>, from: string, to: string): T[] =>
  [...models].filter((m) => categoryKey(m.category) === categoryKey(from) && m.category !== to)

/** Stock › Categories' orders: A to Z, or the fullest first, so the stray one with a single product is easy to spot from the other end. */
export const CATEGORY_SORTS: readonly ListSort<CategoryRow>[] = [
  { key: 'name', label: 'Name, A to Z', compare: (a, b) => a.name.localeCompare(b.name, 'en-IE', { sensitivity: 'base', numeric: true }) },
  { key: 'most', label: 'Most products first', compare: (a, b) => b.count - a.count },
  { key: 'fewest', label: 'Fewest products first', compare: (a, b) => a.count - b.count },
]

/** Its filter: the departments its products are in, of those any category is in. */
export function categoryFilters(rows: readonly CategoryRow[]): ListFilter<CategoryRow>[] {
  const used = DEPARTMENTS.filter((d) => rows.some((r) => r.departments.includes(d)))
  if (used.length < 2) return []
  return [
    {
      key: 'department',
      label: 'Department',
      any: 'Every department',
      options: used.map((d) => ({ key: d, label: DEPARTMENT_LABELS[d], test: (r) => r.departments.includes(d) })),
    },
  ]
}

export const categoryCommandSchemas = {
  /** Every product in the category `from`, however it's capitalised, put in `to`: a typo put right, or two categories made one. */
  'category.rename': z.object({
    from: needed(100, 'The category', 'The category to rename'),
    to: needed(100, 'The new name', 'A new name'),
  }),
}
