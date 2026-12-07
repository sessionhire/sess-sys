import { describe, expect, it } from 'vitest'
import { productEarned, productEarnings, productFinder, quoteHires, rmsHires, timesItsValue, timesWords, yearBefore, type HireJob, type QuoteLine } from '../src/index.ts'

/** What each product has earned from hire (ADR 0249). */
describe('what each product has earned', () => {
  it('adds hires up by product, with the last twelve months and the jobs counted once', () => {
    const earned = productEarnings(
      [
        { modelId: 'desk', job: 'rms:1', on: '2023-05-01', cents: 10_000 },
        { modelId: 'desk', job: 'rms:2', on: '2026-03-01', cents: 4_000.4 },
        // Two lines of one job are one job.
        { modelId: 'desk', job: 'rms:2', on: '2026-03-01', cents: 1_000.4 },
        { modelId: 'mic', job: 'job-a', on: null, cents: 500 },
        // A year ago to the day is outside the twelve months; the day after is in.
        { modelId: 'amp', job: 'rms:3', on: '2025-12-07', cents: 700 },
        { modelId: 'amp', job: 'rms:4', on: '2025-12-08', cents: 300 },
      ],
      '2026-12-07'
    )
    expect(earned).toEqual([
      { modelId: 'desk', earnedCents: 15_001, yearCents: 5_001, jobs: 2, firstOn: '2023-05-01', lastOn: '2026-03-01' },
      { modelId: 'amp', earnedCents: 1_000, yearCents: 300, jobs: 2, firstOn: '2025-12-07', lastOn: '2025-12-08' },
      { modelId: 'mic', earnedCents: 500, yearCents: 0, jobs: 1, firstOn: null, lastOn: null },
    ])
    expect(yearBefore('2026-12-07')).toBe('2025-12-07')
  })

  it('sets what it earned beside what all of it would cost to replace', () => {
    expect(timesItsValue(300_000, 50_000, 2)).toBe(3)
    expect(timesItsValue(300_000, null, 2)).toBeNull()
    expect(timesItsValue(300_000, 0, 2)).toBeNull()
    expect(timesItsValue(300_000, 50_000, 0)).toBeNull()
    expect(timesWords(3)).toBe('3 times')
    expect(timesWords(0.26)).toBe('0.3 times')
    expect(timesWords(12.4)).toBe('12 times')
  })

  it('finds a product by the name on a past quote, and never guesses between two lengths', () => {
    const find = productFinder([
      { id: 'yp10', name: 'D&B YP10', aliases: ['D&B YP10 & YP Bracket'] },
      { id: 'xlr5', name: 'XLR 3 pin', lengthM: 5, aliases: ['xlr 5m 3 pin'] },
      { id: 'xlr10', name: 'XLR 3 pin', lengthM: 10 },
      { id: 'drape', name: 'Pipe & Drape', colour: 'Black' },
    ])
    expect(find('d&b  yp10')).toBe('yp10')
    expect(find('D&B YP10 & YP Bracket')).toBe('yp10')
    expect(find('xlr 5m 3 pin')).toBe('xlr5')
    expect(find('XLR 3 pin 10 m')).toBe('xlr10')
    expect(find('XLR 3 pin')).toBeUndefined()
    expect(find('Pipe & Drape Black')).toBe('drape')
    expect(find('Gaffer tape')).toBeUndefined()
  })

  it('gives each line of an order its share of what the order came to', () => {
    const order = { opportunityId: 7, netCents: 80_000, undiscountedCents: 100_000, on: '2024-06-01' }
    const { hires, unplacedCents } = rmsHires(
      [
        { ...order, name: 'Desk', totalCents: 60_000 },
        { ...order, name: 'Staging, as discussed', totalCents: 40_000 },
        // An order with nothing to say what its lines came to is taken as written.
        { opportunityId: 8, name: 'Desk', totalCents: 5_000, netCents: 5_000, undiscountedCents: 0, on: null },
      ],
      (name) => (name === 'Desk' ? 'desk' : undefined)
    )
    expect(hires).toEqual([
      { modelId: 'desk', job: 'rms:7', on: '2024-06-01', cents: 48_000 },
      { modelId: 'desk', job: 'rms:8', on: null, cents: 5_000 },
    ])
    expect(unplacedCents).toBe(32_000)
  })

  it('reads a quote accepted here: its discount shared, hired-in kit left out, a package shared among its kit', () => {
    const line = (l: Partial<QuoteLine> & { id: string }): QuoteLine => ({ kind: 'kit', what: l.id, ref: null, group: 'Audio', qty: 1, days: 1, unitCents: 0, vat: '23', ...l })
    const { hires, unplacedCents } = quoteHires(
      {
        projectId: 'job-a',
        discountPct: 10,
        lines: [
          // Four desks for two days at €100, one of them hired in: three of ours earn.
          line({ id: 'desks', modelId: 'desk', qty: 4, days: 2, unitCents: 10_000, subhireQty: 1 }),
          // A package at €90 holding three mics and a stand, with nothing charged for each.
          line({ id: 'pack', packageId: 'p1', unitCents: 9_000 }),
          line({ id: 'mics', modelId: 'mic', qty: 3, under: 'pack' }),
          line({ id: 'stand', modelId: 'stand', qty: 1, under: 'pack' }),
          // Given at no charge: it went out, and earned nothing.
          line({ id: 'cable', modelId: 'cable', qty: 10, included: true }),
          // Typed in by hand, and crew, and a heading.
          line({ id: 'typed', unitCents: 5_000 }),
          line({ id: 'tech', kind: 'crew', group: 'Crew', unitCents: 30_000 }),
          line({ id: 'words', words: true, per: 'once' }),
        ],
      },
      '2026-11-20'
    )
    const at = { job: 'job-a', on: '2026-11-20' }
    expect(hires.map((h) => ({ ...h, cents: Math.round(h.cents) }))).toEqual([
      { modelId: 'desk', ...at, cents: 54_000 },
      { modelId: 'mic', ...at, cents: 6_075 },
      { modelId: 'stand', ...at, cents: 2_025 },
      { modelId: 'cable', ...at, cents: 0 },
    ])
    expect(unplacedCents).toBe(4_500)
  })

  it('shares an agreed price as it does a discount', () => {
    const { hires } = quoteHires(
      { projectId: 'job-b', discountPct: 0, agreedCents: 15_000, lines: [{ id: 'a', kind: 'kit', qty: 1, days: 1, unitCents: 20_000, vat: '23', modelId: 'desk' }] },
      null
    )
    expect(hires).toEqual([{ modelId: 'desk', job: 'job-b', on: null, cents: 15_000 }])
  })

  it("tells one product's own story: year by year, and the jobs it earned on, latest first", () => {
    const jobs = new Map<string, HireJob>([
      ['rms:1', { job: 'rms:1', name: 'Spring tour', client: 'Acme', on: '2024-03-10', rmsId: 1, number: '0101' }],
      ['gala', { job: 'gala', name: 'Gala', client: 'Bright', on: '2026-10-01', projectId: 'gala' }],
    ])
    const told = productEarned(
      [
        { modelId: 'desk', job: 'rms:1', on: '2024-03-10', cents: 40_000 },
        { modelId: 'desk', job: 'gala', on: '2026-10-01', cents: 10_000.4 },
        // Two lines of one job are one job, with what both came to.
        { modelId: 'desk', job: 'gala', on: '2026-10-01', cents: 8_000.4 },
        // A job nothing is known about still counts, last, and in no year.
        { modelId: 'desk', job: 'rms:9', on: null, cents: 500 },
      ],
      jobs,
      'desk',
      '2026-12-07'
    )
    expect(told.earned).toEqual({ modelId: 'desk', earnedCents: 58_501, yearCents: 18_001, jobs: 3, firstOn: '2024-03-10', lastOn: '2026-10-01' })
    expect(told.years).toEqual([
      { year: '2026', cents: 18_001, jobs: 1 },
      { year: '2024', cents: 40_000, jobs: 1 },
    ])
    expect(told.jobs).toEqual([
      { job: 'gala', name: 'Gala', client: 'Bright', on: '2026-10-01', projectId: 'gala', cents: 18_001 },
      { job: 'rms:1', name: 'Spring tour', client: 'Acme', on: '2024-03-10', rmsId: 1, number: '0101', cents: 40_000 },
      { job: 'rms:9', name: '', client: '', on: null, cents: 500 },
    ])
    // Never out: nothing earned, and nothing to list.
    expect(productEarned([], jobs, 'fog', '2026-12-07')).toEqual({ earned: { modelId: 'fog', earnedCents: 0, yearCents: 0, jobs: 0, firstOn: null, lastOn: null }, years: [], jobs: [], today: '2026-12-07' })
  })
})
