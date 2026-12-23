import { describe, expect, it } from 'vitest'
import { FROM_THE_QUOTE, kitBlocks, kitFromQuote, kitToMatch, quoteLinesToFold, type Department } from '../src/index.ts'

/** What on a kit list goes under what (ADR 0309), and the quote's kit put there the same way. */

const line = (id: string, name: string, x: { under?: string; package?: string; department?: Department; phaseId?: string } = {}) => ({
  id,
  modelId: name,
  phaseId: x.phaseId ?? null,
  under: x.under ?? null,
  package: x.package ?? '',
  model: { name, department: x.department ?? ('video' as Department) },
})
const shown = (lines: ReturnType<typeof line>[]) => kitBlocks(lines).map((b) => [b.department, b.package || b.head!.modelId, b.under.map((l) => l.id)])

describe('kitBlocks', () => {
  it('puts a rack’s accessories under it, whatever department they are in, level with the other products', () => {
    expect(shown([line('p', 'Projector'), line('r', 'Video Rack 1'), line('m', 'MX40', { under: 'r' }), line('s', 'IEC strip', { under: 'r', department: 'power' })])).toEqual([
      ['video', 'Projector', []],
      ['video', 'Video Rack 1', ['m', 's']],
    ])
  })
  it('puts a package by its name among the products of the department most of its kit is in, one for each phase', () => {
    const audio = { department: 'audio' as const, package: 'Mic package' }
    expect(shown([line('a', 'Amp', { department: 'audio' }), line('d', 'DI', audio), line('m', 'SM58', audio), line('z', 'Zoom', { department: 'audio' }), line('s', 'Stand', { ...audio, department: 'other' }), line('x', 'SM58', { ...audio, phaseId: 'ph' })])).toEqual([
      ['audio', 'Amp', []],
      ['audio', 'Mic package', ['d', 'm', 's']],
      ['audio', 'Mic package', ['x']],
      ['audio', 'Zoom', []],
    ])
  })
  it('lists a line on its own once its product has gone, and never goes round in a circle', () => {
    expect(shown([line('m', 'MX40', { under: 'gone' }), line('a', 'A', { under: 'b' }), line('b', 'B', { under: 'a' })])).toEqual([
      ['video', 'A', []],
      ['video', 'B', []],
      ['video', 'MX40', []],
    ])
  })
})

const none = () => undefined
const quote = [
  { id: 'P', kind: 'kit', what: 'Mic package', packageId: 'pack', modelId: null, qty: 1 },
  { id: 'P1', kind: 'kit', what: 'SM58', modelId: 'sm58', qty: 4, under: 'P' },
  { id: 'R', kind: 'kit', what: 'Video Rack 1', modelId: 'rack', qty: 1 },
  { id: 'R1', kind: 'kit', what: 'MX40', modelId: 'mx40', qty: 1, under: 'R', accessory: 1 },
  { id: 'S', kind: 'kit', what: 'SM58', modelId: 'sm58', qty: 2 },
]
const kit = (id: string, modelId: string, qty: number, x: { under?: string; package?: string; notes?: string } = {}) => ({ id, modelId, qty, subhireQty: 0, phaseId: null, notes: x.notes ?? FROM_THE_QUOTE, under: x.under ?? null, package: x.package ?? '' })
const matched = [kit('1', 'sm58', 4, { package: 'Mic package' }), kit('2', 'rack', 1), kit('3', 'mx40', 1, { under: '2' }), kit('4', 'sm58', 2)]

describe('the quote’s kit on the kit list', () => {
  it('goes on under its package or its product, apart from the same product on its own', () => {
    expect(kitFromQuote(quote, none, [])).toEqual([
      { modelId: 'sm58', qty: 4, subhireQty: 0, supplier: '', package: 'Mic package' },
      { modelId: 'sm58', qty: 2, subhireQty: 0, supplier: '' },
      { modelId: 'rack', qty: 1, subhireQty: 0, supplier: '' },
      { modelId: 'mx40', qty: 1, subhireQty: 0, supplier: '', with: 'rack' },
    ])
  })
  it('is there already however it is listed, and matched once it changes nothing', () => {
    expect(kitFromQuote(quote, none, [kit('a', 'sm58', 6), kit('b', 'rack', 1), kit('c', 'mx40', 1)])).toEqual([])
    expect(kitToMatch(quote, none, matched)).toEqual({ add: [], change: [], remove: [] })
    expect(quoteLinesToFold(matched)).toEqual({ change: [], remove: [] })
  })
  it('comes off the package or the product the quote took it from', () => {
    expect(kitToMatch(quote.slice(0, 4), none, matched)).toEqual({ add: [], change: [], remove: ['4'] })
    expect(kitToMatch(quote.slice(2), none, matched)).toEqual({ add: [], change: [], remove: ['1'] })
    expect(kitToMatch(quote.map((l) => (l.id === 'P1' ? { ...l, qty: 6 } : l)), none, matched).change).toEqual([{ id: '1', qty: 6, subhireQty: 0 }])
  })
  it('moves with a package renamed on the quote, and under its product when it was listed flat; kit put on by hand stays', () => {
    const renamed = quote.slice(0, 2).map((l) => (l.id === 'P' ? { ...l, what: 'Band mics' } : l))
    expect(kitToMatch(renamed, none, [matched[0]!])).toEqual({ add: [], change: [{ id: '1', qty: 4, subhireQty: 0, to: { package: 'Band mics' } }], remove: [] })
    expect(kitToMatch(quote.slice(2, 4), none, [kit('2', 'rack', 1), kit('3', 'mx40', 1)]).change).toEqual([{ id: '3', qty: 1, subhireQty: 0, to: { with: 'rack' } }])
    expect(kitToMatch(quote.slice(2, 4), none, [kit('2', 'rack', 1), kit('3', 'mx40', 1, { notes: '' })]).change).toEqual([])
  })
})
