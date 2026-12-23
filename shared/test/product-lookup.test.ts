import { describe, expect, it } from 'vitest'
import { lookupChange, lookupGaps, lookupRows, productLookupReading } from '../src/product-lookup.ts'

const product = (more: Record<string, unknown> = {}) =>
  ({ name: 'Shure SM58', category: '', aliases: [], weightKg: null, powerW: null, lengthM: null, rackMount: false, units: null, depthMm: null, valueCents: null, dryHire: false, manualLink: '', ...more }) as never

const reading = (more: Record<string, unknown> = {}) =>
  productLookupReading.parse({
    known: true, weightKg: 0.3, powerW: 0, rackUnits: null, depthMm: null, valueEuro: 105, sure: 'sure', said: '', sources: [],
    category: 'Microphones', otherNames: ['58'], manualUrl: 'https://www.shure.com/sm58.pdf', ...more,
  })
const keys = (rows: { key: string }[]) => rows.map((r) => r.key)

describe('looking one product up from its page (ADR 0309)', () => {
  it('offers every gap, ticked when sure, but never the names or the manual', () => {
    const rows = lookupRows(product(), reading(), true)
    expect(keys(rows)).toEqual(['category', 'weightKg', 'powerW', 'valueCents', 'aliases', 'manualLink'])
    expect(keys(rows.filter((r) => r.ticked))).toEqual(['category', 'weightKg', 'powerW', 'valueCents'])
    expect(lookupChange(rows)).toEqual({ category: 'Microphones', weightKg: 0.3, powerW: 0, valueCents: 10_500, aliases: ['58'], manualLink: 'https://www.shure.com/sm58.pdf' })
    expect(lookupRows(product(), reading({ sure: 'likely' }), true).some((r) => r.ticked)).toBe(false)
  })

  it('shows what differs after the gaps, never ticked, and only to whoever may change it', () => {
    const m = product({ category: 'Mics', weightKg: 0.5, valueCents: 8_000, aliases: ['Fifty-eight'], manualLink: 'https://a.ie/x' })
    const rows = lookupRows(m, reading(), true)
    expect(rows.map((r) => [r.key, r.now, r.ticked])).toEqual([['powerW', null, true], ['weightKg', '0.5 kg', false], ['valueCents', '€80', false]])
    expect(keys(lookupRows(m, reading(), false))).toEqual(['powerW'])
  })

  it('leaves out what is the same, a price that hardly moved, power on a cable and rack size off a rack', () => {
    expect(keys(lookupRows(product({ category: 'Mics', weightKg: 0.3, valueCents: 10_200, lengthM: 5, aliases: ['58'], manualLink: 'https://a.ie/x' }), reading({ rackUnits: 1, depthMm: 200 }), true))).toEqual([])
    expect(keys(lookupRows(product({ rackMount: true }), reading({ rackUnits: 1, depthMm: 200 }), true))).toContain('units')
    expect(lookupRows(product(), reading({ known: false }), true)).toEqual([])
  })

  it("doesn't suggest a name another product goes by, or a manual that isn't a web page", () => {
    expect(keys(lookupRows(product(), reading({ manualUrl: 'javascript:alert(1)' }), true, [{ name: 'Beta 58', aliases: ['58'] }]))).toEqual(['category', 'weightKg', 'powerW', 'valueCents'])
  })

  it('knows when there is a gap left to fill', () => {
    expect(lookupGaps(product())).toBe(true)
    expect(lookupGaps(product({ category: 'Mics', weightKg: 1, powerW: 0, valueCents: 1, aliases: ['58'] }))).toBe(false)
  })
})
