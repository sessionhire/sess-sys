import { describe, expect, it } from 'vitest'
import { otherColours, colourFromName, colourTidies, coloursToOffer, mergeProductsRefusal, model, nameWithLength, nameWithoutColour, productNameKey, sameProducts, tidyColour } from '../src/index.ts'

// A product's own colour (ADR 0247), with names as the live stock list wrote them on 7 December 2026.
describe("a product's colour", () => {
  it('tidies a colour as typed, and keeps none for blank', () => {
    expect(['black', ' Black ', 'BLACK'].map(tidyColour)).toEqual(['Black', 'Black', 'Black'])
    expect(tidyColour('matt black')).toBe('Matt black')
    expect(tidyColour('RAL')).toBe('RAL')
    expect([tidyColour(''), tidyColour('  '), tidyColour(null)]).toEqual([null, null, null])
    expect(model.shape.colour.parse(' white ')).toBe('White')
    expect(model.shape.colour.parse(undefined)).toBeNull()
    expect(model.shape.colour.safeParse('x'.repeat(31)).success).toBe(false)
  })

  it('reads the colour a name says, and the name without it', () => {
    expect(colourFromName('Pipe & Drape Black')).toBe('Black')
    expect(colourFromName('black a type truss')).toBe('Black')
    expect(colourFromName('Sennheiser e 609 Silver')).toBe('Silver')
    expect(colourFromName('ADJ Element H6 Pak Chrome')).toBe('Chrome')
    expect(colourFromName('Shure SM58')).toBeNull()
    expect(colourFromName('Credit card reader')).toBeNull()
    expect(nameWithoutColour('Pipe & Drape Black')).toBe('Pipe & Drape')
    expect(nameWithoutColour('black a type truss')).toBe('a type truss')
    expect(nameWithoutColour('DI box (blue rubber housing)')).toBe('DI box (rubber housing)')
    expect(nameWithoutColour('Black')).toBe('Black')
    expect(nameWithoutColour('Pipe & Drape Black', 'White')).toBe('Pipe & Drape Black')
  })

  it('shows the colour after the name and before the length, said once', () => {
    expect(nameWithLength({ name: 'Pipe & Drape', colour: 'Black', lengthM: 5 })).toBe('Pipe & Drape Black 5 m')
    expect(nameWithLength({ name: 'Pipe & Drape Black', colour: 'Black', lengthM: 5 })).toBe('Pipe & Drape Black 5 m')
    expect(nameWithLength({ name: 'Sennheiser e 609', colour: 'Silver' })).toBe('Sennheiser e 609 Silver')
    expect(nameWithLength({ name: 'Sennheiser e 609', colour: null })).toBe('Sennheiser e 609')
  })

  it('counts a name, a length and a colour as one product, whichever holds the colour', () => {
    expect(productNameKey({ name: 'Pipe & Drape Black', lengthM: 5 })).toBe(productNameKey({ name: 'pipe & drape', lengthM: 5, colour: 'Black' }))
    expect(productNameKey({ name: 'Pipe & Drape', lengthM: 5, colour: 'Black' })).not.toBe(productNameKey({ name: 'Pipe & Drape', lengthM: 5, colour: 'White' }))
    expect(productNameKey({ name: 'Pipe & Drape', lengthM: 5 })).not.toBe(productNameKey({ name: 'Pipe & Drape', lengthM: 5, colour: 'Black' }))
    expect(productNameKey({ name: 'Truss', colour: 'Grey' })).toBe(productNameKey({ name: 'Truss', colour: 'gray' }))
    // As before colours: a length is still a length.
    expect(productNameKey({ name: 'XLR 10m' })).toBe(productNameKey({ name: 'xlr', lengthM: 10 }))
  })

  it('offers the tidy for every name with a colour, bracketed ones not to start with', () => {
    const live = [
      { id: 'a', name: 'Pipe & Drape Black' },
      { id: 'b', name: 'black a type truss' },
      { id: 'c', name: 'DI box (blue rubber housing)' },
      { id: 'd', name: 'Sennheiser e 609 Silver', colour: 'Black' },
      { id: 'e', name: 'Shure SM58' },
    ]
    expect(colourTidies(live)).toEqual([
      { id: 'a', name: 'Pipe & Drape Black', to: 'Pipe & Drape', colour: 'Black', differs: false, bracketed: false },
      { id: 'b', name: 'black a type truss', to: 'a type truss', colour: 'Black', differs: false, bracketed: false },
      { id: 'c', name: 'DI box (blue rubber housing)', to: 'DI box (rubber housing)', colour: 'Blue', differs: false, bracketed: true },
      { id: 'd', name: 'Sennheiser e 609 Silver', to: 'Sennheiser e 609', colour: 'Silver', differs: true, bracketed: false },
    ])
  })

  it('offers the colours in use first, then the usual ones', () => {
    const offered = coloursToOffer([{ colour: 'Matt black' }, { colour: 'White' }, { colour: null }])
    expect(offered.slice(0, 3)).toEqual(['Matt black', 'White', 'Black'])
    expect(offered.filter((c) => c === 'White')).toHaveLength(1)
  })

  it('keeps different colours apart when combining products', () => {
    const black = { id: 'a', name: 'Pipe & Drape', colour: 'Black', mistake: false }
    const white = { id: 'b', name: 'Pipe & Drape', colour: 'White', mistake: false }
    const named = { id: 'c', name: 'Pipe & Drape Black', mistake: false }
    expect(mergeProductsRefusal(black, [white])).toMatch(/Different colours stay apart/)
    expect(mergeProductsRefusal(black, [named])).toBeUndefined()
    expect(sameProducts([black, white])).toEqual([])
  })

  it('finds the same thing in its other colours, of the same length', () => {
    const all = [
      { id: 'b5', name: 'Pipe & Drape', colour: 'Black', lengthM: 5 },
      { id: 'w5', name: 'Pipe & Drape White', lengthM: 5 },
      { id: 'b3', name: 'Pipe & Drape', colour: 'Black', lengthM: 3.5 },
      { id: 'r5', name: 'Pipe & Drape', colour: 'Red', lengthM: 5, mistake: true },
      { id: 'n5', name: 'Pipe & Drape', lengthM: 5 },
      { id: 'x', name: 'Pipe & Drape Base plate small' },
    ]
    expect(otherColours(all[0]!, all).map((m) => m.id)).toEqual(['n5', 'w5'])
    expect(otherColours(all[2]!, all)).toEqual([])
    expect(otherColours(all[1]!, all).map((m) => m.id)).toEqual(['n5', 'b5'])
  })
})
