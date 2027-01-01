import { describe, expect, it } from 'vitest'
import { addArgsOf, blankDraft } from '../src/new-products.ts'
import { numberTyped } from '../src/typed-number.ts'

/**
 * A number that isn't money, as typed (ADR 0353): a comma with three digits after it splits thousands, as the app writes
 * them and as a price box reads them; any other comma is a decimal point (audit, 1 January 2027, finding 4).
 */
describe('a number as typed', () => {
  it('reads a comma before three digits as thousands', () => {
    expect(['1,000', '2,000', '10,000', '12,500', '100,000', '1,250,000', ' 1,000 '].map(numberTyped)).toEqual([1000, 2000, 10_000, 12_500, 100_000, 1_250_000, 1000])
    expect(numberTyped('1,250.5')).toBe(1250.5)
    expect(numberTyped('-1,000')).toBe(-1000)
  })

  it('reads any other comma as a decimal point, and a dot always', () => {
    expect(['1,5', '12,5', '7,25', '0,125', '0,5', '1.5', '1.250', '1000', '12'].map(numberTyped)).toEqual([1.5, 12.5, 7.25, 0.125, 0.5, 1.5, 1.25, 1000, 12])
  })

  it('is not a number for anything else', () => {
    for (const t of ['1,000,5', '1,00,000', '1,2,3', '1.000,5', 'ten', '1,000 kg', '12x']) expect(numberTyped(t), t).toBeNaN()
  })

  it('makes a new product with the power and weight typed, not a thousandth of them', () => {
    const made = addArgsOf({ ...blankDraft(), name: 'Arri T2 2 kW fresnel', power: '2,000', weight: '1,200', depth: '1,000' }, 'p1')
    expect(made.reason).toBeUndefined()
    expect(made.args).toMatchObject({ powerW: 2000, weightKg: 1200, depthMm: 1000 })
    expect(addArgsOf({ ...blankDraft(), name: 'Sennheiser e935', weight: '0,35' }, 'p2').args).toMatchObject({ weightKg: 0.4 })
  })
})
