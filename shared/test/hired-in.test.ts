import { describe, expect, it } from 'vitest'
import { buyOrHire, hiredInSums } from '../src/hired-in.ts'

/** Buy or hire (ADR 0283): what we hire in, product by product, and whether buying would pay. */

const TODAY = '2026-12-12'

describe('what we hired in', () => {
  it('counts a job once a product, keeps the most pieces, adds every price, and splits off the last twelve months', () => {
    const sums = hiredInSums(
      [
        { modelId: 'm', job: 'a', on: '2026-06-01', qty: 4 },
        { modelId: 'm', job: 'a', on: '2026-06-01', qty: 4, paidCents: 30_000 },
        { modelId: 'm', job: 'b', on: '2026-09-01', qty: 2, paidCents: null },
        { modelId: 'm', job: 'rms:9', on: '2024-03-01', qty: 6, chargedCents: 90_000 },
        { modelId: 'm', job: 'c', on: '2027-01-10', qty: 8 },
      ],
      TODAY,
    )
    expect(sums.products).toEqual([
      { modelId: 'm', jobs: 3, units: 12, last: '2026-09-01', year: { jobs: 2, units: 6, peak: 4, chargedCents: 0, paidCents: 30_000, restCents: 0, unpriced: 1 } },
    ])
    expect(sums.since).toBe('2024-03-01')
  })
})

describe('the advice', () => {
  const year = (y: Partial<{ jobs: number; peak: number; chargedCents: number; paidCents: number; restCents: number }>) => ({
    year: { jobs: 0, units: 0, peak: 0, chargedCents: 0, paidCents: 0, unpriced: 0, ...y },
  })

  it('says buy when what we paid in a year would pay for them within twelve months', () => {
    expect(buyOrHire(year({ jobs: 3, peak: 4, paidCents: 200_000 }), { valueCents: 40_000 })).toMatchObject({
      advice: 'buy',
      buy: 4,
      buyCents: 160_000,
      months: 10,
      basis: 'paid',
    })
  })

  it("only weighs it up when it's from what clients were charged, which is the most it can have cost", () => {
    expect(buyOrHire(year({ jobs: 3, peak: 4, chargedCents: 200_000 }), { valueCents: 40_000 })).toMatchObject({
      advice: 'weigh',
      months: 10,
      basis: 'charged',
    })
  })

  it('weighs up kit hired in often, keeps hiring in what pays back slowly, and asks for a value it lacks', () => {
    expect(buyOrHire(year({ jobs: 6, peak: 1, paidCents: 1_000 }), { valueCents: 500_000 }).advice).toBe('weigh')
    expect(buyOrHire(year({ jobs: 2, peak: 1, paidCents: 10_000 }), { valueCents: 500_000 })).toMatchObject({ advice: 'hire', months: 600 })
    expect(buyOrHire(year({ jobs: 2, peak: 1, paidCents: 10_000 }), { valueCents: null }).advice).toBe('value')
  })

  it('counts hires with no agreed price beside the ones that have one (audit of 22 December 2026, finding 13)', () => {
    // Four hires charged to clients at €500 each, then one order at an agreed €50: still €2,050 a year, not €50.
    const hires = [1, 2, 3, 4].map((n) => ({ modelId: 'm', job: `rms:${n}`, on: `2026-0${n + 1}-01`, qty: 1, chargedCents: 50_000 }))
    const before = hiredInSums(hires, TODAY).products[0]!
    expect(buyOrHire(before, { valueCents: 300_000 })).toMatchObject({ advice: 'weigh', yearCents: 200_000, basis: 'charged' })
    const after = hiredInSums([...hires, { modelId: 'm', job: 'j', on: '2026-11-01', qty: 1, paidCents: 5_000 }], TODAY).products[0]!
    expect(after.year).toMatchObject({ paidCents: 5_000, chargedCents: 200_000, restCents: 200_000 })
    expect(buyOrHire(after, { valueCents: 300_000 })).toMatchObject({ advice: 'weigh', yearCents: 205_000, paidCents: 5_000, basis: 'both' })
    // Worth buying is only ever said on what we know we paid.
    expect(buyOrHire(year({ jobs: 3, peak: 1, paidCents: 100_000, restCents: 100_000 }), { valueCents: 100_000 })).toMatchObject({ advice: 'weigh', basis: 'both', months: 6 })
  })

  it('counts what is short ahead in how many to buy', () => {
    expect(buyOrHire(undefined, { valueCents: 10_000, short: 3 })).toMatchObject({ buy: 3, buyCents: 30_000, months: undefined, advice: 'hire' })
  })
})
