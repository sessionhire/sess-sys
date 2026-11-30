import { describe, expect, it } from 'vitest'
import { finishFill, finishFillWords, finishReading } from '../src/finish-lookup.ts'

const product = (more: Record<string, unknown> = {}) =>
  ({
    id: 'p',
    name: 'Midas DL32',
    category: 'Stage boxes',
    aliases: [],
    photo: null,
    weightKg: null,
    powerW: null,
    lengthM: null,
    rackMount: false,
    units: null,
    depthMm: null,
    valueCents: null,
    total: 0,
    tracking: 'serialised',
    ...more,
  }) as never

const reading = (more: Record<string, unknown> = {}) =>
  finishReading.parse({
    known: true,
    weightKg: 7.62,
    powerW: 150,
    rackUnits: 3,
    depthMm: 320,
    valueEuro: 2899,
    sure: 'sure',
    said: 'From Midas’s data sheet.',
    sources: [{ title: 'Midas', url: 'https://www.midasconsoles.com/product.html?modelCode=P0BBO' }],
    ...more,
  })

describe('Claude filling in what a product on To finish is missing (ADR 0230)', () => {
  it('fills only what is empty, power only where it is a gap, and a rack size only for rack kit', () => {
    expect(finishFill(product(), reading())).toEqual({ weightKg: 7.6, powerW: 150, valueCents: 289_900 })
    expect(finishFill(product({ rackMount: true }), reading())).toEqual({ weightKg: 7.6, powerW: 150, units: 3, depthMm: 320, valueCents: 289_900 })
    // A cable draws nothing, so its power is never asked for.
    expect(finishFill(product({ lengthM: 10 }), reading())).toEqual({ weightKg: 7.6, valueCents: 289_900 })
    // What's on the product already stands.
    expect(finishFill(product({ weightKg: 8, valueCents: 100_00 }), reading())).toEqual({ powerW: 150 })
  })

  it('fills nothing when Claude could not tell what the product is, and drops figures out of range', () => {
    expect(finishFill(product(), reading({ known: false }))).toEqual({})
    expect(finishFill(product(), reading({ weightKg: -3, powerW: 'lots', valueEuro: null }))).toEqual({})
    expect(reading({ sure: 'certain', sources: [{ title: 'x', url: 'http://not-safe' }] })).toMatchObject({ sure: 'guess', sources: [] })
  })

  it('says a fill in a few words', () => {
    expect(finishFillWords({ weightKg: 7.6, powerW: 150, valueCents: 289_900 })).toBe('7.6 kg, 150 W at most and €2,899 new')
    expect(finishFillWords({ units: 2 })).toBe('2 U high')
  })
})
