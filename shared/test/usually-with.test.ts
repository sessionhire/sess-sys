import { describe, expect, it } from 'vitest'
import { usuallyWith } from '../src/index.ts'

/** What usually goes with a product, from the app's own quotes (ADR 0245, step 4). */
describe('what usually goes with a product', () => {
  const kit = (modelId: string, qty: number, more: { id?: string; under?: string; accessory?: number } = {}) => ({ kind: 'kit', modelId, qty, ...more })
  const quotes = [
    { lines: [kit('y10', 4), kit('d20', 2), kit('stand', 4), kit('desk', 1)] },
    { lines: [kit('y10', 2), kit('d20', 1), kit('stand', 2)] },
    { lines: [kit('y10', 8), kit('d20', 4), kit('mic', 6)] },
    { lines: [kit('y10', 2), kit('d20', 2), kit('stand', 2), { kind: 'crew', modelId: null, qty: 1 }] },
    { lines: [kit('desk', 1), kit('mic', 4)] },
  ]
  it('names what was on most of its quotes, with how many for each one', () => {
    expect(usuallyWith(quotes, 'y10')).toEqual([
      { modelId: 'd20', qty: 1, quotes: 4, outOf: 4 },
      { modelId: 'stand', qty: 1, quotes: 3, outOf: 4 },
    ])
  })
  it('says nothing of a product on too few quotes to go by', () => {
    expect(usuallyWith(quotes, 'desk')).toEqual([])
    expect(usuallyWith(quotes.slice(0, 3), 'y10')).toEqual([])
    expect(usuallyWith([], 'y10')).toEqual([])
  })
  it("leaves out its own accessories under its line, which its list already says", () => {
    const withAccessory = quotes.map((q, i) => ({ lines: [...q.lines.map((l) => (l.modelId === 'y10' ? { ...l, id: `h${i}` } : l)), kit('cover', 1, { under: `h${i}`, accessory: 1 })] }))
    expect(usuallyWith(withAccessory, 'y10').map((u) => u.modelId)).toEqual(['d20', 'stand'])
  })
})
