import { describe, expect, it } from 'vitest'
import { commandSchemas, damageFileName, damageOf, damageState, damageSums, defaultAsk, type DamageFault } from '../src/index.ts'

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

  it('charges lost kit at its value by default, leaves damage to decide, and takes the office’s choice for each line', () => {
    expect(defaultAsk('missing', null)).toBe('value')
    expect(defaultAsk('damaged', 'written-off')).toBe('value')
    expect(defaultAsk('damaged', null)).toBeNull()
    const faults = [
      fault({ id: 'lost', kind: 'missing', qty: 3, valueCents: 1_500 }),
      fault({ id: 'cut', qty: 2, valueCents: 1_500, at: '2026-12-05T18:01:00.000Z' }),
      fault({ id: 'spk', assetId: 'x', number: 'AUD-0123-004', name: 'd&b Y10P', valueCents: 150_000, at: '2026-12-05T18:02:00.000Z' }),
      fault({ id: 'mic', kind: 'missing', assetId: 'y', number: 'AUD-0201-002', name: 'Shure ULXD2', valueCents: null, at: '2026-12-05T18:03:00.000Z' }),
    ]
    const before = damageOf(faults)!
    expect(before.lines.map((l) => [l.faultId, l.ask, l.askedCents])).toEqual([
      ['cut', null, null],
      ['spk', null, null],
      ['lost', 'value', 4_500],
      // Lost, at a value the stock list doesn't have: nothing to charge yet.
      ['mic', 'value', null],
    ])
    expect([before.askedCents, before.undecided, before.unpriced]).toEqual([4_500, 2, 1])

    const after = damageOf(
      faults.map((f) =>
        f.id === 'spk'
          ? { ...f, charge: { ask: 'amount' as const, cents: 18_000 } }
          : f.id === 'cut'
            ? { ...f, charge: { ask: 'none' as const, cents: null } }
            : f,
      ),
    )!
    expect(after.lines.map((l) => [l.faultId, l.ask, l.chosen, l.askedCents])).toEqual([
      ['cut', 'none', true, 0],
      ['spk', 'amount', true, 18_000],
      ['lost', 'value', false, 4_500],
      ['mic', 'value', false, null],
    ])
    expect([after.askedCents, after.undecided]).toEqual([22_500, 0])
  })

  it('asks for the amount when the charge is an amount', () => {
    const check = commandSchemas['damage.charge']
    expect(check.safeParse({ id: 'f', ask: 'amount', cents: null }).success).toBe(false)
    expect(check.safeParse({ id: 'f', ask: 'amount', cents: 18_000 }).success).toBe(true)
    expect(check.safeParse({ id: 'f', ask: null, cents: null }).success).toBe(true)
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

  it('adds VAT at the standard rate only when it is turned on', () => {
    expect(damageSums(18_050, false)).toEqual({ net: 18_050, vat: 0, gross: 18_050 })
    // 23% of €180.50 is €41.515, to the cent €41.52.
    expect(damageSums(18_050, true)).toEqual({ net: 18_050, vat: 4_152, gross: 22_202 })
    expect(commandSchemas['damage.vat'].safeParse({ projectId: 'job', on: true }).success).toBe(true)
    expect(commandSchemas['damage.vat'].safeParse({ projectId: 'job' }).success).toBe(false)
  })
})
