import { describe, expect, it } from 'vitest'
import { accessoriesOf, accessoriesWith, commandSchemas, lineMark, type QuoteLine } from '../src/index.ts'

/** A product's accessories (ADR 0245): what the list may hold, and which of them a quote can still add. */
describe("a product's accessories", () => {
  const update = commandSchemas['model.update']
  const stand = { modelId: 'stand', qty: 1 }
  it('takes a list, each included and always coming unless said', () => {
    const read = update.parse({ id: 'y10p', accessories: [stand, { modelId: 'nl4', qty: 2, offered: true, charged: true }] })
    expect(read.accessories).toEqual([
      { modelId: 'stand', qty: 1, offered: false, charged: false },
      { modelId: 'nl4', qty: 2, offered: true, charged: true },
    ])
    expect(update.parse({ id: 'y10p', accessories: [] }).accessories).toEqual([])
  })
  it('turns down a product as its own accessory, one twice, and none or too many of one', () => {
    const why = (accessories: unknown) => update.safeParse({ id: 'y10p', accessories }).error?.issues[0]?.message
    expect(why([{ modelId: 'y10p', qty: 1 }])).toBe("A product can't be its own accessory.")
    expect(why([stand, stand])).toBe('Each accessory once: change how many go with it.')
    expect(why([{ modelId: 'stand', qty: 0 }])).toBe('How many go with each one is a whole number from 1 to 1,000.')
    expect(why(Array.from({ length: 21 }, (_, i) => ({ modelId: `m${i}`, qty: 1 })))).toBe('Up to 20 accessories, please.')
  })
  it('passes over an accessory that has left the stock list', () => {
    const models = [{ id: 'y10p' }, { id: 'stand' }]
    const m = { id: 'y10p', accessories: [{ ...stand, offered: false, charged: false }, { modelId: 'gone', qty: 1, offered: false, charged: false }] }
    expect(accessoriesOf(m, models).map((a) => a.model.id)).toEqual(['stand'])
    expect(accessoriesOf({ id: 'stand' }, models)).toEqual([])
    expect(accessoriesOf(undefined, models)).toEqual([])
  })
  it('tells a line that is an accessory from one that is not, and one made before there were any reads as it did', () => {
    const l: QuoteLine = { id: 'a', kind: 'kit', what: 'Stand', ref: null, group: 'Audio', qty: 4, days: 1, unitCents: 0, vat: '23', modelId: 'stand', under: 'speaker' }
    expect(lineMark({ ...l, accessory: 1 })).not.toBe(lineMark(l))
    expect(lineMark({ ...l, accessory: 1 })).not.toBe(lineMark({ ...l, accessory: 2 }))
  })
})

describe('what a set of products brings with it', () => {
  const a = (modelId: string, qty: number, more: { offered?: boolean; charged?: boolean } = {}) => ({ modelId, qty, offered: false, charged: false, ...more })
  const models = [
    { id: 'y10p', accessories: [a('stand', 1), a('nl4', 2, { charged: true }), a('cover', 1, { offered: true })] },
    { id: 'sub', accessories: [a('nl4', 1), a('gone', 1)] },
    { id: 'stand' },
    { id: 'nl4' },
    { id: 'cover' },
  ]
  it('adds up the ones that always come, each product once, charged if any charges it', () => {
    expect(accessoriesWith([{ modelId: 'y10p', qty: 2 }, { modelId: 'sub', qty: 3 }], models)).toEqual([
      { modelId: 'stand', qty: 2, charged: false },
      { modelId: 'nl4', qty: 7, charged: true },
    ])
  })
  it('leaves out what the set already holds, and has nothing to say of products with none', () => {
    expect(accessoriesWith([{ modelId: 'y10p', qty: 1 }, { modelId: 'stand', qty: 4 }], models)).toEqual([{ modelId: 'nl4', qty: 2, charged: true }])
    expect(accessoriesWith([{ modelId: 'stand', qty: 1 }, { modelId: 'left', qty: 1 }], models)).toEqual([])
  })
})
