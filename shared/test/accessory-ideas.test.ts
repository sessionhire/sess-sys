import { describe, expect, it } from 'vitest'
import { accessoryIdeas, type RmsAccessoryLine } from '../src/index.ts'

/** Accessories suggested from Current RMS's past quotes (ADR 0245, step 3). */
describe('accessories the past quotes suggest', () => {
  const models = [
    { id: 'yp10', name: 'D&B YP10', aliases: ['D&B YP10 & YP Bracket'], listId: '62' },
    { id: 'stand', name: 'K&M Speaker Stand' },
    { id: 'pole', name: 'K&M Sub Pole Stand' },
    { id: 'split', name: 'VDC 72 Way Split' },
    { id: 'veam', name: '24 way Veam to male XLR' },
  ]
  const line = (opportunityId: number, product: string, productQty: number, accessory: string, qty: number, unitCents = 0, productId: number | null = null): RmsAccessoryLine => ({
    opportunityId,
    productId,
    product,
    productQty,
    accessoryId: null,
    accessory,
    qty,
    unitCents,
  })
  const lines = [
    // Stands under the speakers on three quotes, one each on two of them; found by the speaker's id there and its other name.
    line(1, 'YP10 (old name)', 4, 'K&M Speaker Stand', 4, 0, 62),
    line(2, 'D&B YP10 & YP Bracket', 2, 'K&M Speaker Stand', 2, 500),
    line(3, 'd&b yp10', 4, 'k&m speaker  stand', 2),
    // A pole once: how one job happened to be written.
    line(1, 'D&B YP10', 4, 'K&M Sub Pole Stand', 2),
    // Six looms with each split, charged, on both of the split's two quotes.
    line(4, 'VDC 72 Way Split', 1, '24 way Veam to male XLR', 6, 1500),
    line(5, 'VDC 72 Way Split', 1, '24 way Veam to male XLR', 6, 1500),
    // Nothing on the stock list by these names.
    line(4, 'VDC 72 Way Split', 1, 'Gaffer tape', 1),
    line(5, 'VDC 72 Way Split', 1, 'Gaffer tape', 1),
    line(6, 'Crew', 1, 'K&M Speaker Stand', 2),
    line(7, 'Crew', 1, 'K&M Speaker Stand', 2),
  ]
  const counts = [
    { productId: 62, product: 'YP10 (old name)', quotes: 30 },
    { productId: null, product: 'D&B YP10', quotes: 10 },
    { productId: null, product: 'VDC 72 Way Split', quotes: 2 },
  ]
  it('offers each pair seen on two quotes or more, with how many for each one and how often', () => {
    expect(accessoryIdeas(lines, counts, models)).toEqual([
      { of: 'yp10', modelId: 'stand', qty: 1, offered: true, charged: false, quotes: 3, outOf: 40 },
      { of: 'split', modelId: 'veam', qty: 6, offered: false, charged: true, quotes: 2, outOf: 2 },
    ])
  })
  it('leaves out what the product already has and what the office dropped', () => {
    const has = models.map((m) => (m.id === 'yp10' ? { ...m, accessories: [{ modelId: 'stand' }] } : m))
    expect(accessoryIdeas(lines, counts, has).map((i) => i.of)).toEqual(['split'])
    expect(accessoryIdeas(lines, counts, models, [{ of: 'split', modelId: 'veam' }]).map((i) => i.of)).toEqual(['yp10'])
  })
  it('has nothing to say with no history', () => {
    expect(accessoryIdeas([], [], models)).toEqual([])
  })
})
