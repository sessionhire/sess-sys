import { nameWithLength } from './cable-colours.ts'
import { parseCsv } from './csv.ts'
import { mergeProductsRefusal } from './merge-products.ts'
import { DEPARTMENT_LABELS, DEPARTMENTS, plural, productCode, type Department, type Model } from './stock.ts'

/**
 * Stock changes from a list (ADR 0340): a sheet of decisions about products
 * already in the stock list, made away from the app: which is part of which,
 * which were never stock, which have a label each and which are counted, and
 * whose department each is. It's read and matched here so Admin can show
 * every change before any is made.
 *
 * Combining and taking out can't be undone, so a row is matched by the
 * product's number and its name together: a number alone is a slip of a digit
 * away from another product, and a name alone may be two of them.
 */

export type StockChangeKind = 'combine' | 'remove' | 'own' | 'counted' | 'department'

export interface StockChangeRow {
  /** Its row in the sheet, so the office can find it. */
  row: number
  number: string
  name: string
  change: string
  /** For a combine, the product it becomes part of. */
  intoNumber: string
  /** For a combine, that product's name; for a department, the department. */
  into: string
}

/** What the plan needs to know of a product: its record, and its numbered items and counted kit. */
export type StockChangeModel = Pick<Model, 'id' | 'name' | 'mistake' | 'tracking' | 'isCase' | 'isRack' | 'department'> &
  Partial<Pick<Model, 'codeNumber' | 'lengthM' | 'colour' | 'aliases' | 'mergedInto'>> & {
    /** Its numbered items in use. */
    items: number
    /** How many are counted, everywhere. */
    counted: number
  }

export interface StockChange {
  /** Names the change however many times the list is read: its kind and the product. */
  key: string
  row: number
  kind: StockChangeKind
  modelId: string
  /** The product as the stock list writes it. */
  name: string
  /** What happens, in words, after its name. */
  says: string
  intoId?: string
  department?: Department
  /** Counted from now on, and marked as a case today, which a counted product can't be. */
  notACase?: boolean
}

export interface StockChangesPlan {
  /** In the order they're made: combined first, then taken out, then how each is kept. */
  changes: StockChange[]
  /** Rows the stock list already has as they say. */
  same: number
  /** Rows that can't be done, each with why. Nothing is guessed. */
  refused: { row: number; name: string; reason: string }[]
}

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

const COLUMNS = {
  number: /^(product )?(number|no\.?|code)$/i,
  name: /^(product|name|product name)$/i,
  change: /^change$/i,
  intoNumber: /^into (number|no\.?|code)$/i,
  into: /^(into|to)$/i,
} as const

/** The sheet's columns and what its Change column can say, as the card says them before a sheet is chosen (audit of 1 January 2027: they were only said once a sheet was refused). */
export const STOCK_CHANGE_COLUMNS = ['Number', 'Product', 'Change', 'Into number', 'Into'] as const
export const STOCK_CHANGE_WORDS = ['Combine into', 'Take out', 'Own label', 'Counted', 'Department'] as const
/** A sheet to fill in: the columns, and nothing under them. */
export const STOCK_CHANGES_EMPTY = `${STOCK_CHANGE_COLUMNS.join(',')}\r\n`

/** The rows of a sheet with columns called Number, Product, Change, Into number and Into: a CSV file, or rows copied out of a spreadsheet, which come split by tabs. */
export function readStockChanges(text: string): { rows: StockChangeRow[]; problem?: undefined } | { rows?: undefined; problem: string } {
  if (text.includes('\uFFFD')) return { problem: "The file's letters didn't come through: save it from the spreadsheet as CSV UTF-8 and try again." }
  if (!text.trim()) return { problem: 'Nothing to read in that file.' }
  const firstLine = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .find((l) => l.trim())!
  const count = (re: RegExp) => (firstLine.match(re) ?? []).length
  const [tabs, semicolons, commas] = [count(/\t/g), count(/;/g), count(/,/g)]
  const records =
    tabs > semicolons && tabs > commas
      ? text
          .replace(/^\uFEFF/, '')
          .split(/\r?\n/)
          .map((l) => l.split('\t'))
      : parseCsv(text, semicolons > commas ? ';' : ',')
  const headAt = records.findIndex((r) => r.some((c) => c.trim()))
  const head = records[headAt]!.map((c) => c.trim())
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, re]) => [k, head.findIndex((h) => re.test(h))])) as Record<keyof typeof COLUMNS, number>
  if (at.number < 0 || at.name < 0 || at.change < 0)
    return { problem: 'The sheet needs columns called Number, Product and Change, and Into number and Into for products to combine or move.' }
  const rows = records.flatMap((cells, i): StockChangeRow[] => {
    if (i <= headAt || !cells.some((c) => c.trim())) return []
    const cell = (k: keyof typeof COLUMNS) => (at[k] < 0 ? '' : (cells[at[k]] ?? '').trim())
    return [{ row: i + 1, number: cell('number'), name: cell('name'), change: cell('change'), intoNumber: cell('intoNumber'), into: cell('into') }]
  })
  return rows.length ? { rows } : { problem: 'The sheet has column names but no rows under them.' }
}

const KINDS: Record<string, StockChangeKind> = {
  'combine into': 'combine',
  'take out': 'remove',
  'own label': 'own',
  counted: 'counted',
  department: 'department',
}
const ORDER: readonly StockChangeKind[] = ['combine', 'remove', 'department', 'own', 'counted']

/**
 * What the list would change on the stock list as it is now. `models` has
 * every product, those out of the list among them, so a row done already is
 * told from one that was never here; `held` says why a product can't be
 * taken out (on a job's kit, still out, in a rack's layout), if anything.
 */
export function stockChangesPlan(
  rows: readonly StockChangeRow[],
  models: readonly StockChangeModel[],
  held: (id: string) => string | undefined = () => undefined,
): StockChangesPlan {
  const byNumber = new Map(models.flatMap((m) => (m.codeNumber ? [[m.codeNumber, m] as const] : [])))
  const byId = new Map(models.map((m) => [m.id, m]))
  const plan: StockChangesPlan = { changes: [], same: 0, refused: [] }

  /** The product a number and a name both mean, or why there's none. */
  const find = (number: string, name: string): StockChangeModel | string => {
    if (!/^\d{1,4}$/.test(number) || !name) return "It needs both the product's number and its name."
    const m = byNumber.get(Number(number))
    if (!m) return `No product has the number ${number.padStart(4, '0')}.`
    if (![m.name, nameWithLength(m), ...(m.aliases ?? [])].some((n) => key(n) === key(name)))
      return `${productCode(m)} is ${nameWithLength(m)} here, not ${name}. Its name or number has changed since the list was made.`
    return m
  }

  // Read first, so a row about a product another row takes away is seen whichever comes first.
  const read: { r: StockChangeRow; m: StockChangeModel; kind: StockChangeKind; into?: StockChangeModel; department?: Department }[] = []
  for (const r of rows) {
    const refuse = (reason: string) => void plan.refused.push({ row: r.row, name: r.name || r.number, reason })
    const kind = KINDS[key(r.change)]
    if (!kind) {
      refuse(`“${r.change}” isn't a change. It can be Combine into, Take out, Own label, Counted or Department.`)
      continue
    }
    const m = find(r.number, r.name)
    if (typeof m === 'string') {
      refuse(m)
      continue
    }
    if (kind === 'combine') {
      const into = find(r.intoNumber, r.into)
      if (typeof into === 'string') refuse(`What to combine it into: ${into}`)
      else read.push({ r, m, kind, into })
    } else if (kind === 'department') {
      const department = DEPARTMENTS.find((d) => key(DEPARTMENT_LABELS[d]) === key(r.into))
      if (department) read.push({ r, m, kind, department })
      else refuse(`“${r.into}” isn't a department.`)
    } else read.push({ r, m, kind })
  }

  // One answer for each product: taken away once, or kept one way and in one department.
  const slot = (x: { kind: StockChangeKind }) => (x.kind === 'combine' || x.kind === 'remove' ? 'goes' : x.kind === 'department' ? 'department' : 'kept')
  const goes = new Map<string, number>()
  for (const x of read) if (slot(x) === 'goes' && !goes.has(x.m.id)) goes.set(x.m.id, x.r.row)
  const seen = new Map<string, number>()

  for (const { r, m, kind, into, department } of read) {
    const name = nameWithLength(m)
    const refuse = (reason: string) => void plan.refused.push({ row: r.row, name, reason })
    const at = `${slot({ kind })}:${m.id}`
    const before = seen.get(at)
    if (before !== undefined) {
      refuse(`Row ${before} already says what to do with it.`)
      continue
    }
    seen.set(at, r.row)
    if (slot({ kind }) !== 'goes' && goes.has(m.id)) {
      refuse(`Row ${goes.get(m.id)} takes it out of the list.`)
      continue
    }
    const add = (says: string, more: Partial<StockChange> = {}) =>
      void plan.changes.push({ key: `${kind}:${m.id}`, row: r.row, kind, modelId: m.id, name, says, ...more })

    if (kind === 'combine') {
      if (m.mergedInto && m.mergedInto === into!.id) plan.same++
      else if (goes.has(into!.id)) refuse(`Row ${goes.get(into!.id)} takes ${nameWithLength(into!)} out of the list.`)
      else {
        const why =
          mergeProductsRefusal(into!, [m]) ??
          (m.items && into!.tracking === 'bulk'
            ? `It has numbered items and ${nameWithLength(into!)} is counted. Combine them the other way round.`
            : undefined)
        if (why) refuse(why)
        else add(`becomes part of ${nameWithLength(into!)}`, { intoId: into!.id })
      }
      continue
    }
    if (kind === 'remove') {
      const why = m.mistake ? undefined : held(m.id)
      if (m.mistake) plan.same++
      else if (why) refuse(why)
      else
        add(
          m.items
            ? `comes out of the list, with its ${plural(m.items, 'numbered item')}`
            : m.counted
              ? `comes out of the list, with the ${m.counted.toLocaleString('en-IE')} counted`
              : 'comes out of the list',
        )
      continue
    }
    if (m.mistake) {
      const kept = m.mergedInto && byId.get(m.mergedInto)
      refuse(kept ? `It's part of ${nameWithLength(kept)} now.` : 'It is out of the stock list already.')
      continue
    }
    if (kind === 'department') {
      if (m.department === department) plan.same++
      else add(`${DEPARTMENT_LABELS[m.department]} → ${DEPARTMENT_LABELS[department!]}`, { department })
      continue
    }
    if ((kind === 'own') === (m.tracking === 'serialised')) {
      plan.same++
      continue
    }
    if (kind === 'own') add('a label on each')
    else if (m.items) refuse(`It has ${plural(m.items, 'numbered item')}, so it can't be counted only. Retire them first.`)
    else if (m.isRack) refuse("It is a rack, which has its own number, so it can't be counted.")
    else add(m.isCase ? 'counted, and no longer marked as a case' : 'counted', m.isCase ? { notACase: true } : {})
  }
  plan.changes.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.row - b.row)
  plan.refused.sort((a, b) => a.row - b.row)
  return plan
}
