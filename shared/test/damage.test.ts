import { describe, expect, it } from 'vitest'
import { damageFileName, damageOf, damageState, type DamageFault } from '../src/index.ts'

/** Damage and loss on a job (ADR 0252). */
const fault = (f: Partial<DamageFault> & Pick<DamageFault, 'id'>): DamageFault => ({
  kind: 'damaged',
  assetId: null,
  number: null,
  name: 'XLR 10 m',
  qty: 1,
  note: '',
  outcome: null,
  at: '2026-12-05T18:00:00.000Z',
  valueCents: null,
  ...f,
})

describe('damage and loss on a job', () => {
  it('is nothing when nothing came back wrong', () => {
    expect(damageOf([])).toBeUndefined()
    // Reports that turned out wrong aren't the client's to hear about.
    expect(damageOf([fault({ id: 'a', outcome: 'not-faulty' }), fault({ id: 'b', kind: 'missing', outcome: 'found' })])).toBeUndefined()
  })

  it('lists damage then what is missing, each with its value times how many, and counts those with no value apart', () => {
    const d = damageOf([
      fault({ id: 'm', kind: 'missing', qty: 3, valueCents: 1_500, at: '2026-12-05T18:01:00.000Z', note: 'Not in the van' }),
      fault({
        id: 's',
        assetId: 'x',
        number: 'AUD-0123-004',
        name: 'd&b Y10P',
        note: ' Blown driver ',
        valueCents: 150_000,
        outcome: 'fixed',
        at: '2026-12-05T18:02:00.000Z',
      }),
      fault({ id: 'c', qty: 2, note: 'Cut near the plug', at: '2026-12-05T18:03:00.000Z' }),
    ])!
    expect(d.lines.map((l) => [l.what, l.state, l.valueOfOneCents, l.valueCents, l.note])).toEqual([
      ['AUD-0123-004 d&b Y10P', 'Damaged, repaired', 150_000, 150_000, 'Blown driver'],
      ['XLR 10 m', 'Damaged', null, null, 'Cut near the plug'],
      ['XLR 10 m', 'Not returned', 1_500, 4_500, 'Not in the van'],
    ])
    expect(d.valuedCents).toBe(154_500)
    expect(d.unvalued).toBe(1)
  })

  it('counts an item reported missing twice as one loss', () => {
    const d = damageOf([
      fault({ id: 'a', kind: 'missing', assetId: 'x', number: 'SH-000001', name: 'Shure SM58', valueCents: 10_000, at: '2026-12-05T18:00:00.000Z' }),
      fault({ id: 'b', kind: 'missing', assetId: 'x', number: 'SH-000001', name: 'Shure SM58', valueCents: 10_000, at: '2026-12-05T18:00:05.000Z' }),
    ])!
    expect(d.lines).toHaveLength(1)
    expect(d.valuedCents).toBe(10_000)
  })

  it('says where each stands in the client’s words', () => {
    expect(damageState('damaged', null)).toBe('Damaged')
    expect(damageState('damaged', 'written-off')).toBe('Damaged beyond repair')
    expect(damageState('missing', null)).toBe('Not returned')
    expect(damageState('missing', 'written-off')).toBe('Lost')
  })

  it('names the file in characters every system takes', () => {
    expect(damageFileName('Nissan launch / Dublin')).toBe('Damage and loss - Nissan launch Dublin.pdf')
    expect(damageFileName('Céilí')).toBe('Damage and loss - Ceili.pdf')
  })
})
