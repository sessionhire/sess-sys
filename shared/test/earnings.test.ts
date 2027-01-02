import { describe, expect, it } from 'vitest'
import { daysInYearTo, daysWithin, earningsCsv, percentWords, productEarned, productEarnings, productFinder, quoteHiredIn, quoteHires, rmsHires, shareOut, timesItsValue, timesWords, yearBefore, type HireJob, type QuoteLine } from '../src/index.ts'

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
      { modelId: 'desk', earnedCents: 15_001, yearCents: 5_001, jobs: 2, firstOn: '2023-05-01', lastOn: '2026-03-01', outDays: 0 },
      { modelId: 'amp', earnedCents: 1_000, yearCents: 300, jobs: 2, firstOn: '2025-12-07', lastOn: '2025-12-08', outDays: 0 },
      { modelId: 'mic', earnedCents: 500, yearCents: 0, jobs: 1, firstOn: null, lastOn: null, outDays: 0 },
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

  it('says what a quote charged for the part of each product it hired in, the most that hire can have cost (ADR 0370)', () => {
    const line = (l: Partial<QuoteLine> & { id: string }): QuoteLine => ({ kind: 'kit', what: l.id, ref: null, group: 'Audio', qty: 1, days: 1, unitCents: 0, vat: '23', ...l })
    const charged = quoteHiredIn({
      discountPct: 10,
      lines: [
        // Four desks for two days at €100, one of them hired in: a quarter of the line, less the discount.
        line({ id: 'desks', modelId: 'desk', qty: 4, days: 2, unitCents: 10_000, subhireQty: 1 }),
        // All ours: nothing hired in.
        line({ id: 'amps', modelId: 'amp', qty: 2, unitCents: 4_000 }),
        // A package at €90 of three mics and a stand, the stand hired in: its quarter of the package.
        line({ id: 'pack', packageId: 'p1', unitCents: 9_000 }),
        line({ id: 'mics', modelId: 'mic', qty: 3, under: 'pack' }),
        line({ id: 'stand', modelId: 'stand', qty: 1, under: 'pack', subhireQty: 1 }),
        // More said to be hired in than are on the line counts the line once, not more.
        line({ id: 'haze', modelId: 'hazer', qty: 1, unitCents: 6_000, subhireQty: 3 }),
        // Typed in by hand: no product to count it for.
        line({ id: 'typed', unitCents: 5_000, subhireQty: 1 }),
      ],
    })
    expect([...charged].map(([id, cents]) => [id, Math.round(cents)])).toEqual([
      ['desk', 18_000],
      ['stand', 2_025],
      ['hazer', 5_400],
    ])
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
    expect(told.earned).toEqual({ modelId: 'desk', earnedCents: 58_501, yearCents: 18_001, jobs: 3, firstOn: '2024-03-10', lastOn: '2026-10-01', outDays: 0 })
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
    expect(productEarned([], jobs, 'fog', '2026-12-07')).toEqual({ earned: { modelId: 'fog', earnedCents: 0, yearCents: 0, jobs: 0, firstOn: null, lastOn: null, outDays: 0 }, years: [], jobs: [], today: '2026-12-07' })
  })

  it('counts days out in the last twelve months, one for each one of it for each day of a job', () => {
    // The twelve months to 7 December 2026 start on 8 December 2025.
    expect(daysWithin('2026-03-01', '2026-03-03', '2025-12-07', '2026-12-07')).toBe(3)
    expect(daysWithin('2025-12-01', '2025-12-10', '2025-12-07', '2026-12-07')).toBe(3)
    expect(daysWithin('2026-12-06', '2026-12-20', '2025-12-07', '2026-12-07')).toBe(2)
    expect(daysWithin('2024-01-01', '2024-01-05', '2025-12-07', '2026-12-07')).toBe(0)
    // A last day before the first is taken as the one day.
    expect(daysWithin('2026-03-01', '2026-02-01', '2025-12-07', '2026-12-07')).toBe(1)
    expect(daysInYearTo('2026-12-07')).toBe(365)
    expect(daysInYearTo('2024-12-07')).toBe(366)

    const [desk] = productEarnings(
      [
        // Four out for three days, then two for a day with no last day said; and a job before the twelve months.
        { modelId: 'desk', job: 'a', on: '2026-03-01', until: '2026-03-03', qty: 4, cents: 100 },
        { modelId: 'desk', job: 'b', on: '2026-06-01', qty: 2, cents: 100 },
        { modelId: 'desk', job: 'c', on: '2024-06-01', until: '2024-06-30', qty: 9, cents: 100 },
        // Nothing said of how many: no days counted.
        { modelId: 'desk', job: 'd', on: '2026-07-01', cents: 100 },
      ],
      '2026-12-07'
    )
    expect(desk!.outDays).toBe(14)
    // Against the four there are: 14 of 1,460 days.
    expect(shareOut(14, 4, '2026-12-07')).toBeCloseTo(14 / 1460)
    expect(shareOut(14, 0, '2026-12-07')).toBeNull()
    // More out than is counted is all of it, not more.
    expect(shareOut(5000, 4, '2026-12-07')).toBe(1)
    expect([percentWords(0), percentWords(0.004), percentWords(0.126), percentWords(1)]).toEqual(['0%', 'under 1%', '13%', '100%'])
  })

  it('says how many went and to when, for hires read from an order and from a quote here', () => {
    const order = { opportunityId: 7, netCents: 100, undiscountedCents: 100, on: '2026-03-01' }
    expect(rmsHires([{ ...order, name: 'Desk', totalCents: 100, qty: 4, until: '2026-03-03' }], () => 'desk').hires).toEqual([{ modelId: 'desk', job: 'rms:7', on: '2026-03-01', cents: 100, qty: 4, until: '2026-03-03' }])
    const { hires } = quoteHires(
      { projectId: 'job', discountPct: 0, lines: [{ id: 'a', kind: 'kit', qty: 4, days: 2, unitCents: 100, vat: '23', modelId: 'desk', subhireQty: 1 }] },
      '2026-03-01',
      '2026-03-03'
    )
    // One of the four was hired in: three of ours were out.
    expect(hires).toEqual([{ modelId: 'desk', job: 'job', on: '2026-03-01', cents: 600, qty: 3, until: '2026-03-03' }])
  })

  it('writes the list as a spreadsheet, blank where there is nothing to say', () => {
    const text = earningsCsv(
      [
        { name: 'Desk, "big"', department: 'Audio', category: 'Sound', owned: 2, valueCents: 200_000, earned: { modelId: 'desk', earnedCents: 36_000, yearCents: 36_000, jobs: 1, firstOn: '2026-10-28', lastOn: '2026-10-28', outDays: 4 } },
        { name: 'Mic', department: 'Audio', category: 'Sound', owned: 0, valueCents: null, earned: { modelId: 'mic', earnedCents: 4_500, yearCents: 0, jobs: 1, firstOn: null, lastOn: null, outDays: 0 } },
      ],
      '2026-12-07'
    )
    expect(text.replace('\uFEFF', '').split('\r\n')).toEqual([
      'Product,Department,Category,How many,Value of one,Value of all,Earned,"Earned, last 12 months",Times its value,Jobs,First out,Last out,"Days out, last 12 months",Days it could have been out,Share of the year out',
      '"Desk, ""big""",Audio,Sound,2,2000.00,4000.00,360.00,360.00,0.09,1,2026-10-28,2026-10-28,4,730,1%',
      'Mic,Audio,Sound,0,,,45.00,0.00,,1,,,0,,',
      '',
    ])
  })
})
