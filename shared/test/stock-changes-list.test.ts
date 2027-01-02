import { describe, expect, it } from 'vitest'
import {
  readStockChanges,
  STOCK_CHANGE_COLUMNS,
  STOCK_CHANGE_WORDS,
  STOCK_CHANGES_EMPTY,
  stockChangesPlan,
  type StockChangeModel,
} from '../src/stock-changes-list.ts'

/** Stock changes from a list (ADR 0340): a sheet of decisions, matched by number and name, with every change shown before any is made. */

const m = (codeNumber: number, name: string, more: Partial<StockChangeModel> = {}): StockChangeModel => ({
  id: `p${codeNumber}`,
  codeNumber,
  name,
  mistake: false,
  tracking: 'bulk',
  isCase: false,
  isRack: false,
  department: 'audio',
  items: 0,
  counted: 0,
  ...more,
})
const HEAD = 'Number,Product,Change,Into number,Into\n'
const plan = (lines: string, models: StockChangeModel[], held?: (id: string) => string | undefined) => {
  const read = readStockChanges(HEAD + lines)
  if (!read.rows) throw new Error(read.problem)
  return stockChangesPlan(read.rows, models, held)
}
const said = (p: ReturnType<typeof plan>) => p.changes.map((c) => `${c.name}: ${c.says}`)

describe('reading a sheet of stock changes', () => {
  it('finds its columns by name, split by commas or semicolons, and passes over blank lines', () => {
    const want = [{ row: 3, number: '0012', name: 'Desk', change: 'Counted', intoNumber: '', into: '' }]
    expect(readStockChanges('Number,Product,Change,Into number,Into\n\n0012,Desk,Counted,,\n').rows).toEqual(want)
    expect(readStockChanges('Number;Product;Change;Into number;Into\n\n0012;Desk;Counted;;\n').rows).toEqual(want)
    // Rows copied out of a spreadsheet and pasted come split by tabs, and a name with a comma in it stays one name.
    expect(readStockChanges('Number\tProduct\tChange\tInto number\tInto\n\n0012\tDesk\tCounted\t\t\n').rows).toEqual(want)
    expect(readStockChanges('Number\tProduct\tChange\n0012\tDesk, small\tTake out\n').rows).toEqual([
      { row: 2, number: '0012', name: 'Desk, small', change: 'Take out', intoNumber: '', into: '' },
    ])
  })

  it('says its columns and its Change words the way the sheet is read, and an empty sheet has the columns', () => {
    expect(readStockChanges(STOCK_CHANGES_EMPTY).problem).toMatch(/no rows/)
    const rows = STOCK_CHANGE_WORDS.map(
      (w, i) => `${i + 1},P${i + 1},${w},${w === 'Combine into' ? '9' : ''},${w === 'Combine into' ? 'P9' : w === 'Department' ? 'Lighting' : ''}`,
    ).join('\n')
    const p = plan(
      rows,
      [1, 2, 3, 4, 5, 9].map((n) => m(n, `P${n}`, n === 3 ? { tracking: 'bulk' } : n === 4 ? { tracking: 'serialised' } : {})),
    )
    // Not one of the five is refused as "isn't a change".
    expect(p.refused.filter((r) => /isn't a change/.test(r.reason))).toEqual([])
    expect(STOCK_CHANGE_COLUMNS.join(',')).toBe(HEAD.trim())
  })

  it('says what is wrong with a sheet it can’t read', () => {
    expect(readStockChanges('Product,Value\nDesk,100\n').problem).toMatch(/needs columns called Number, Product and Change/)
    expect(readStockChanges(HEAD).problem).toMatch(/no rows/)
    expect(readStockChanges(' ').problem).toBe('Nothing to read in that file.')
  })
})

describe('what the list would change', () => {
  it('combines first, then takes out, then sets how each is kept', () => {
    const models = [m(1, 'Par can'), m(2, 'Par', { counted: 4 }), m(3, 'TEST desk'), m(4, 'Amp'), m(5, 'Clamp', { tracking: 'serialised' })]
    const p = plan('4,Amp,Own label,,\n5,Clamp,Counted,,\n1,Par can,Department,,Lighting\n3,TEST desk,Take out,,\n2,Par,Combine into,1,Par can\n', models)
    expect(p.refused).toEqual([])
    expect(said(p)).toEqual([
      'Par: becomes part of Par can',
      'TEST desk: comes out of the list',
      'Par can: Audio → Lighting',
      'Amp: a label on each',
      'Clamp: counted',
    ])
    expect(p.changes[0]).toMatchObject({ modelId: 'p2', intoId: 'p1' })
  })

  it('leaves a row alone when the number and the name are not the same product', () => {
    const p = plan('1,Par,Take out,,\n9,Par can,Take out,,\n,Par can,Take out,,\n2,Par,Combine into,1,Par lamp\n', [m(1, 'Par can'), m(2, 'Par')])
    expect(p.changes).toEqual([])
    expect(p.refused.map((r) => r.reason)).toEqual([
      '0001 is Par can here, not Par. Its name or number has changed since the list was made.',
      'No product has the number 0009.',
      "It needs both the product's number and its name.",
      'What to combine it into: 0001 is Par can here, not Par lamp. Its name or number has changed since the list was made.',
    ])
  })

  it('takes a product by its name with its length, or another name it goes by', () => {
    const p = plan('1,NL4 5 m,Own label,,\n2,Old name,Own label,,\n', [m(1, 'NL4', { lengthM: 5 }), m(2, 'New name', { aliases: ['Old name'] })])
    expect(p.changes).toHaveLength(2)
  })

  it('is safe to choose again: what is done already is counted, not made twice', () => {
    const models = [
      m(1, 'Par can', { tracking: 'serialised', department: 'lighting' }),
      m(2, 'Par', { mistake: true, mergedInto: 'p1' }),
      m(3, 'TEST desk', { mistake: true }),
    ]
    const p = plan('2,Par,Combine into,1,Par can\n3,TEST desk,Take out,,\n1,Par can,Own label,,\n1,Par can,Department,,Lighting\n', models)
    expect(p).toEqual({ changes: [], same: 4, refused: [] })
  })

  it('says why a row can’t be done rather than sending it', () => {
    const models = [
      m(1, 'NL4', { lengthM: 5 }),
      m(2, 'Speakon', { lengthM: 10 }),
      m(3, 'K2', { tracking: 'serialised', items: 12 }),
      m(4, 'K2 speaker'),
      m(5, 'Rack', { tracking: 'serialised', isCase: true, isRack: true }),
      m(6, 'On a job'),
      m(7, 'Gone', { mistake: true, mergedInto: 'p4' }),
    ]
    const p = plan(
      '2,Speakon,Combine into,1,NL4\n3,K2,Combine into,4,K2 speaker\n3,K2,Counted,,\n5,Rack,Counted,,\n6,On a job,Take out,,\n7,Gone,Own label,,\n1,NL4,Paint it,,\n1,NL4,Department,,Catering\n',
      models,
      (id) => (id === 'p6' ? 'It is on the kit for Electric Picnic. Take it off first.' : undefined),
    )
    expect(p.changes).toEqual([])
    expect(p.refused.map((r) => r.reason)).toEqual([
      expect.stringMatching(/Cables of different lengths stay apart/),
      'It has numbered items and K2 speaker is counted. Combine them the other way round.',
      'Row 3 takes it out of the list.',
      "It is a rack, which has its own number, so it can't be counted.",
      'It is on the kit for Electric Picnic. Take it off first.',
      "It's part of K2 speaker now.",
      "“Paint it” isn't a change. It can be Combine into, Take out, Own label, Counted or Department.",
      "“Catering” isn't a department.",
    ])
  })

  it('takes one answer for a product, and none for one another row takes away', () => {
    const models = [m(1, 'Amp'), m(2, 'Amp 2'), m(3, 'Amp 3')]
    const p = plan('1,Amp,Own label,,\n1,Amp,Counted,,\n2,Amp 2,Own label,,\n2,Amp 2,Take out,,\n3,Amp 3,Combine into,2,Amp 2\n', models)
    expect(said(p)).toEqual(['Amp 2: comes out of the list', 'Amp: a label on each'])
    expect(p.refused.map((r) => r.reason)).toEqual([
      'Row 2 already says what to do with it.',
      'Row 5 takes it out of the list.',
      'Row 5 takes Amp 2 out of the list.',
    ])
  })

  it('counts a case only by no longer calling it one', () => {
    expect(plan('1,Drawer,Counted,,\n', [m(1, 'Drawer', { tracking: 'serialised', isCase: true })]).changes[0]).toMatchObject({
      says: 'counted, and no longer marked as a case',
      notACase: true,
    })
  })
})
