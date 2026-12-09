import { describe, expect, it } from 'vitest'
import { keptProductOf, mergedProduct, mergeProductsRefusal, sameProducts } from '../src/merge-products.ts'

/**
 * Products that look like one typed in twice (ADR 0231), with names as the
 * live stock list writes them (30 November 2026): pairs that are one
 * product are offered, and models that differ by a number never are.
 */

let n = 0
const p = (name: string, over: { lengthM?: number | null; notSame?: string[]; mistake?: boolean } = {}) => ({ id: `p${++n}`, name, mistake: false, ...over })
const names = (found: ReturnType<typeof sameProducts<ReturnType<typeof p>>>) => found.map((f) => f.products.map((x) => x.name).sort().join(' = ')).sort()

describe('products that might be the same', () => {
  it('offers names that say the same model, however they are written', () => {
    const found = sameProducts([
      p('PIONEER RMX1000'),
      p('Pioneer RMX 1000'),
      p('EV EVERSE 12'),
      p('EV EVERSE 12in'),
      p('D&B D80'),
      p('D&B D80 Amplifier'),
      p('Djm 900 nxs 2'),
      p('Pioneer DJ DJM-900NXS2'),
      p('A&H XONE 92'),
      p('XONE 92 mixer'),
      p('D&B J Series J SUB'),
      p('D&B J sub'),
      p('xlr 3 pin', { lengthM: 3 }),
      p('XLR 3-pin microphone cable', { lengthM: 3 }),
    ])
    expect(names(found)).toEqual([
      'A&H XONE 92 = XONE 92 mixer',
      'D&B D80 = D&B D80 Amplifier',
      'D&B J Series J SUB = D&B J sub',
      'Djm 900 nxs 2 = Pioneer DJ DJM-900NXS2',
      'EV EVERSE 12 = EV EVERSE 12in',
      'PIONEER RMX1000 = Pioneer RMX 1000',
      'XLR 3-pin microphone cable = xlr 3 pin',
    ])
    // The ones whose words are all the same come first.
    expect(found[0]!.sure).toBe(true)
  })

  it('never offers models that differ by a number, a word or a length', () => {
    const found = sameProducts([
      p('Shure SM57'),
      p('Shure SM58'),
      p('D&B D20 Amplifier'),
      p('D&B D80 Amplifier'),
      p('1/2 tonne Cm motor'),
      p('1 Tonne CM motor'),
      p('12 way Veam to female XLR'),
      p('12 way Veam to male XLR'),
      p('Novastar MX30'),
      p('Novastar MX40'),
      p('XLR', { lengthM: 5 }),
      p('XLR', { lengthM: 10 }),
      p('Fan'),
      p('16a Soca Fan out'),
      p('Laptop'),
      p('HP Pavilion Laptop 14-dv0003sa'),
      p('D&B D12'),
      p('D&B J series J12'),
      p('Shure Beta 58A'),
      p('Shure SLX-Beta 58 Stick-Belt Pack & Headset'),
      p('NL4 cable', { lengthM: 20 }),
      p('Neutrik NL4 Speakon cable', { lengthM: 20 }),
      p('D&B Q7 speaker'),
      p('D&B Q7 Fly Brackets'),
    ])
    expect(names(found)).toEqual([])
  })

  it('leaves out a pair said not to be the same, and products out of the list', () => {
    const sm58 = p('Shure SM58')
    const axient = p('Shure Axient SM58 H/H', { notSame: [sm58.id] })
    expect(sameProducts([sm58, axient])).toEqual([])
    expect(sameProducts([p('Pioneer RMX 1000'), p('PIONEER RMX1000', { mistake: true })])).toEqual([])
  })
})

describe('combining them', () => {
  it('keeps the one most used, and fills in what it lacks from the other', () => {
    const a = { id: 'a', name: 'Pioneer RMX 1000', category: '', valueCents: null as number | null, weightKg: 4.2, aliases: ['RMX'], notes: '' }
    const b = { id: 'b', name: 'PIONEER RMX1000', category: 'DJ', valueCents: 90000, weightKg: 5, aliases: ['rmx', 'Remix 1000'], notes: 'Bought 2019' }
    expect(keptProductOf([a, b], (m) => (m.id === 'b' ? 3 : 1)).id).toBe('b')
    expect(mergedProduct(a, [b])).toEqual({
      id: 'a',
      name: 'Pioneer RMX 1000',
      category: 'DJ',
      valueCents: 90000,
      // Its own stands where it has one.
      weightKg: 4.2,
      aliases: ['RMX', 'PIONEER RMX1000', 'Remix 1000'],
      notes: 'Bought 2019',
    })
  })

  it('keeps the detail picked from either, even none, side by side', () => {
    const a = { id: 'a', name: 'Pioneer RMX 1000', category: 'Mixers', valueCents: 80000 as number | null, weightKg: 4.2 as number | null, aliases: [], notes: '' }
    const b = { id: 'b', name: 'PIONEER RMX1000', category: 'DJ', valueCents: 90000 as number | null, weightKg: null as number | null, aliases: [], notes: '' }
    // Proves: a pick of the other's takes its value over the kept one's own, and a pick of the kept one's none stays none.
    expect(mergedProduct(a, [b], { category: 'b', valueCents: 'a' })).toMatchObject({ category: 'DJ', valueCents: 80000, weightKg: 4.2 })
    expect(mergedProduct(b, [a], { weightKg: 'b' }).weightKg).toBeNull()
    // Proves: a detail not picked is filled in as before.
    expect(mergedProduct(b, [a]).weightKg).toBe(4.2)
  })

  it('takes a name with a comma in among the other names without it, as other names are typed split at commas', () => {
    expect(mergedProduct<{ id: string; name: string; aliases?: string[] }>({ id: 'a', name: 'Active DI box' }, [{ id: 'b', name: 'DI box, active' }]).aliases).toEqual(['DI box active'])
  })

  it('says why two can’t be combined', () => {
    expect(mergeProductsRefusal({ id: 'a', name: 'XLR', mistake: false, lengthM: 5 }, [{ id: 'b', name: 'XLR cable', mistake: false, lengthM: null }])).toBe(
      'XLR cable is without a length and XLR is 5 m long. Cables of different lengths stay apart; give them the same length first if they really are one.'
    )
    expect(mergeProductsRefusal({ id: 'a', name: 'Old desk', mistake: true }, [{ id: 'b', name: 'Desk', mistake: false }])).toBe("Old desk is out of the stock list already, so it can't be combined with anything.")
    expect(mergeProductsRefusal({ id: 'a', name: 'Desk', mistake: false }, [{ id: 'b', name: 'Desk 2', mistake: false }])).toBeUndefined()
  })

  it('combines one with no colour and one with a colour, and keeps two colours apart (Colly, 9 December 2026)', () => {
    const black = { id: 'a', name: '20k Projector', colour: 'Black', mistake: false }
    const none = { id: 'b', name: 'Panasonic PT-RQ25K', colour: null, mistake: false }
    // Proves: a colour nobody gave yet doesn't stop a combine, either way round.
    expect(mergeProductsRefusal(black, [none])).toBeUndefined()
    expect(mergeProductsRefusal(none, [black])).toBeUndefined()
    // Proves: two real colours still stay apart, also when the kept one has none, and a colour in a name counts.
    expect(mergeProductsRefusal(none, [black, { id: 'c', name: 'Projector White', mistake: false }])).toBe(
      'Projector White is white and 20k Projector is black. Different colours stay apart; give them the same colour first if they really are one.'
    )
    // Proves: the kept one takes the colour unless the none is picked, and a colour in the other's name is read.
    expect(mergedProduct({ ...none, aliases: [] }, [{ ...black, aliases: [] }]).colour).toBe('Black')
    expect(mergedProduct({ ...none, aliases: [] }, [{ ...black, aliases: [] }], { colour: 'b' }).colour).toBeNull()
    expect(mergedProduct({ ...none, aliases: [] }, [{ id: 'd', name: 'Pipe & Drape Black', colour: null, mistake: false, aliases: [] }]).colour).toBe('Black')
    expect(mergedProduct({ ...black, aliases: [] }, [{ ...none, aliases: [] }]).colour).toBe('Black')
  })

  it('offers a pair where only one has a colour, never two colours', () => {
    const found = sameProducts([p('Pipe & Drape'), p('Pipe & Drape Black'), p('Pipe & Drape White')])
    expect(names(found)).toEqual(['Pipe & Drape = Pipe & Drape Black', 'Pipe & Drape = Pipe & Drape White'])
  })
})
