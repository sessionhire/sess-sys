import type { Department } from '../stock.ts'
import { DEPARTMENTS } from '../stock.ts'

/**
 * What on a job's kit list goes under what (ADR 0310): a product's accessories under the product they came with, and a
 * package's kit under the package's name. Only for showing the list: each line is still kit of its own, checked, picked
 * and changed on its own.
 */

interface SetLine {
  id: string
  modelId: string
  under?: string | null
  package?: string
}

/** The line a line came with, where that's still on the list and isn't itself under another. */
function headOf<L extends SetLine>(l: L, byId: ReadonlyMap<string, L>): L | undefined {
  const head = l.under && l.under !== l.id ? byId.get(l.under) : undefined
  return head && !head.under ? head : undefined
}

/**
 * Which set each line is in, in words two devices agree on: a package by its name, a product by its id, '' for a line on
 * its own. The quote's lines are put in sets by the same words (`kitFromQuote`), since a new version has new line ids.
 */
export const packageSet = (name: string) => `package:${name.trim().toLowerCase()}`
export const productSet = (modelId: string) => `product:${modelId}`
export function setsOf<L extends SetLine>(kit: readonly L[]): Map<L, string> {
  const byId = new Map(kit.map((l) => [l.id, l]))
  return new Map(
    kit.map((l) => {
      const head = headOf(l, byId)
      const name = l.package || head?.package
      return [l, name ? packageSet(name) : head ? productSet(head.modelId) : '']
    })
  )
}

/** One thing at the kit list's top level: a product with its accessories under it, or a package's name with its kit under it. */
export interface KitBlock<L> {
  key: string
  /** The product's own line; undefined for a package, which is a name and no kit of its own. */
  head: L | undefined
  /** The package's name; '' for a product. */
  package: string
  under: L[]
  department: Department
}

type Shown = SetLine & { phaseId: string | null; model?: { name: string; department: Department } | undefined }

const byName = new Intl.Collator('en-IE', { sensitivity: 'base' })

/**
 * A job's kit lines as its list shows them. A package sits with the department most of its lines are in, by its name among
 * the products there, and holds all its kit whatever department each is in; the same package for two phases is two. A line
 * whose product was taken off is on its own again.
 */
export function kitBlocks<L extends Shown>(lines: readonly L[]): KitBlock<L>[] {
  const byId = new Map(lines.map((l) => [l.id, l]))
  const blocks = new Map<string, KitBlock<L>>()
  for (const l of lines) {
    const head = headOf(l, byId)
    const name = l.package || head?.package || ''
    const key = name ? `${packageSet(name)} ${(l.package ? l : head!).phaseId ?? ''}` : (head ?? l).id
    let b = blocks.get(key)
    if (!b) blocks.set(key, (b = { key, head: name ? undefined : (head ?? l), package: name, under: [], department: (head ?? l).model?.department ?? 'other' }))
    if (name || head) b.under.push(l)
  }
  const out = [...blocks.values()]
  for (const b of out) if (b.package) b.department = mostly(b.under)
  const title = (b: KitBlock<L>) => b.package || b.head?.model?.name || ''
  // Lines come in the list's own order, so blocks of one name (a product for two phases) stay as they came.
  return out.sort((a, b) => DEPARTMENTS.indexOf(a.department) - DEPARTMENTS.indexOf(b.department) || byName.compare(title(a), title(b)))
}

/** The department most of a package's lines are in; the first of them, in the list's order, when two are level. */
function mostly(lines: readonly Shown[]): Department {
  const n = new Map<Department, number>()
  for (const l of lines) n.set(l.model?.department ?? 'other', (n.get(l.model?.department ?? 'other') ?? 0) + 1)
  return DEPARTMENTS.reduce((best, d) => ((n.get(d) ?? 0) > (n.get(best) ?? 0) ? d : best), DEPARTMENTS[0]!)
}
