import { describe, expect, it } from 'vitest'
import type { PanelFacts } from '../src/index.ts'
import type { ScreenProduct } from '../src/led-screen.ts'
import type { WiringLine } from '../src/led-wiring.ts'
import { MOST_MAP_WIDE, pixelMapOf } from '../src/pixel-map.ts'

/** A quote's LED screens as a Pixel Map Maker project (ADR 0328), against a stock list named as a hire company's is. */

const product = (id: string, name: string, more: Partial<ScreenProduct> = {}): ScreenProduct => ({
  id,
  name,
  department: 'video',
  category: 'Video equipment',
  weightKg: null,
  powerW: null,
  lengthM: null,
  dryHire: false,
  ...more,
})
const HALF: PanelFacts = { widthMm: 500, heightMm: 500, pixelsW: 128, pixelsH: 128, card: 'A5s Plus' }
const models = [
  product('absen', 'Absen NT 3.9', { weightKg: 8.5, powerW: 147, panel: HALF }),
  product('deep', 'Absen Deep 3.9', { panel: { ...HALF, card: 'A10s Pro' } }),
  // As the live list has it: no size or pixels given yet.
  product('gloshine', 'Gloshine LS 4.8 led panel'),
  product('sized', 'Sized 4.8', { panel: { widthMm: 500, heightMm: 1000, pixelsW: null, pixelsH: null } }),
  product('mx30', 'Novastar MX30', { category: 'LED Processor' }),
  product('uhd', 'Novastar UHD Jnr', { category: 'LED Processor' }),
]
const screen = (id: string, more: Partial<NonNullable<WiringLine['screen']>> = {}, qty = 1): WiringLine => ({
  id,
  what: `Screen ${id}`,
  qty,
  screen: { panel: 'absen', cols: 16, rows: 7, stands: 'hung', ...more },
})
const under = (head: string, modelId: string): WiringLine => ({ id: `${head}-${modelId}`, what: modelId, qty: 1, modelId, under: head })
const read = (...of: Parameters<typeof pixelMapOf>) => JSON.parse(pixelMapOf(...of).text)

describe('a quote’s LED screens for Pixel Map Maker', () => {
  it('has the screen at its panels, its pixels and the size the quote counted', () => {
    const p = read('Gala', [screen('a'), under('a', 'mx30')], models)
    expect(p).toMatchObject({
      app: 'pixelmapmaker',
      version: 1,
      name: 'Gala',
      canvas: { width: 2048, height: 896 },
      processorId: 'novastar-mx30',
      cabling: { bitDepth: 8, refreshHz: 60, receivingCard: null, backupPorts: false },
      support: { mode: 'hanging' },
    })
    expect(p.layers).toHaveLength(1)
    expect(p.layers[0]).toMatchObject({ name: 'Screen a', cols: 16, rows: 7, x: 0, y: 0 })
    expect(p.layers[0].spec).toMatchObject({
      brand: 'Absen',
      model: 'NT 3.9',
      pixelPitch: 3.91,
      cabinet: { width: 500, height: 500, depth: null },
      resolution: { w: 128, h: 128 },
      weightKg: 8.5,
      power: { max: 147, avg: null },
      weightPerM2: 34,
      powerPerM2: 588,
    })
  })

  it('leaves out none of a layer’s fields, since that app fills in none', () => {
    const [layer] = read('Gala', [screen('a')], models).layers
    for (const field of [
      'id',
      'name',
      'spec',
      'cols',
      'rows',
      'x',
      'y',
      'visible',
      'locked',
      'color',
      'showNumbers',
      'showSignalFlow',
      'signalStart',
      'signalPath',
      'checkerAmount',
      'label',
      'logo',
      'logoScale',
      'logoOpacity',
    ])
      expect(layer, field).toHaveProperty(field)
  })

  it('lays several side by side, each its own, and starts another row before they pass what a browser draws', () => {
    const two = read('Gala', [screen('a', { cols: 4, rows: 6 }, 2), screen('b', { stands: 'ground' })], models)
    expect(two.layers.map((l: { name: string; x: number; y: number }) => [l.name, l.x, l.y])).toEqual([
      ['Screen a (1 of 2)', 0, 0],
      ['Screen a (2 of 2)', 512, 0],
      ['Screen b', 1024, 0],
    ])
    expect(new Set(two.layers.map((l: { id: string }) => l.id)).size).toBe(3)
    expect(two.canvas).toEqual({ width: 3072, height: 896 })
    // One hung and one stood: that app has the one setting for all, so it isn't said.
    expect(two).not.toHaveProperty('support')
    const many = read('Gala', [screen('a', {}, 9)], models)
    expect(many.canvas).toEqual({ width: MOST_MAP_WIDE, height: 1792 })
    expect(many.layers[8]).toMatchObject({ x: 0, y: 896 })
  })

  it('has only the line asked for', () => {
    expect(read('Gala', [screen('a'), screen('b')], models, 'b').layers.map((l: { name: string }) => l.name)).toEqual(['Screen b'])
  })

  it('carries the frame rate, colour, card and backup, and a processor that app has no figures for as a plain one', () => {
    const p = read('Gala', [screen('a', { panel: 'deep', hz: 50, bits: 10, backup: true }), under('a', 'uhd')], models)
    expect(p.processorId).toBe('generic-1g')
    expect(p.cabling).toEqual({ bitDepth: 10, refreshHz: 50, receivingCard: 'a10s-pro', backupPorts: true })
  })

  it('says which it left out, and why it can make nothing', () => {
    const some = pixelMapOf('Gala', [screen('a'), screen('b', { panel: 'sized' }), screen('c', { panel: 'gone' })], models)
    expect(some).toMatchObject({ screens: 1, without: ['Screen b', 'Screen c'] })
    expect(() => pixelMapOf('Gala', [screen('a', { panel: 'gloshine' })], models)).toThrow("The panel's size or pixels aren't on its product")
    expect(() => pixelMapOf('Gala', [screen('a', { cols: 400, rows: 40 })], models)).toThrow('That is 16,000 panels')
  })
})
