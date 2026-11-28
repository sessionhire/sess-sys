import { describe, expect, it } from 'vitest'
import type { Mutation } from '../src/commands.ts'
import { model, type Model } from '../src/stock.ts'
import { warehouseView } from '../src/sync/stock-view.ts'

/**
 * A product kept by an older version of the app, as a device reads it. A product's record holds what the app knew of
 * products the day it was last saved, so every fact added since is missing from it; the view gives each what a product
 * made today starts with, and nothing that reads a product has to tell "none" from "never asked". One left out of it, a
 * cable's length, read on the product's page as a length to print: the page of every cable kept before lengths went
 * blank (28 November 2026). So the view is held to the product's own schema here, whatever is added to it next.
 */

const table = <T extends { id: string }>(rows: readonly T[]): Record<string, T> => Object.fromEntries(rows.map((r) => [r.id, r]))

/** Only what a product had to have in the first stock list. */
const FIRST = { id: 'lead', name: 'IEC lead', department: 'power', category: 'Cables', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }
/** What a list brought in before lengths were asked for holds of one, named as a stock list has it: a panel with its size in its name. */
const BROUGHT_IN = {
  id: 'panel',
  name: 'Gloshine LS 4.8 led 1m x 0.5m led panel',
  notes: '',
  isCase: false,
  mistake: false,
  category: 'Video equipment',
  tracking: 'bulk',
  patMonths: null,
  codeNumber: 242,
  department: 'video',
  valueCents: null,
  liftingMonths: null,
}

/** Of what a product made today from the same record would hold, what the view reads. */
function asRead(read: Model, kept: object) {
  const today = model.parse(kept) as Record<string, unknown>
  return { reads: Object.fromEntries(Object.keys(today).map((k) => [k, (read as unknown as Record<string, unknown>)[k]])), today }
}

describe('a product kept by an older version of the app', () => {
  it('reads every fact added since as a product made today starts with it', () => {
    for (const kept of [FIRST, BROUGHT_IN]) {
      const [read] = warehouseView({ model: table([kept as unknown as Model]) }, [], 0).models
      const { reads, today } = asRead(read!, kept)
      expect(reads).toStrictEqual(today)
    }
  })

  it('has no length, rather than a length that is missing', () => {
    // What the product's page goes by: null is "Not given", anything else is printed as a length.
    const w = warehouseView({ model: table([FIRST, BROUGHT_IN] as unknown as Model[]) }, [], 0)
    expect(w.models.map((m) => [m.id, m.lengthM])).toEqual([
      ['panel', null],
      ['lead', null],
    ])
  })

  it('reads one still waiting to be sent the same way', () => {
    // A new product on its way to the server is read by the same rules as one kept.
    const waiting: Mutation = { id: 'w1', name: 'model.create', args: FIRST as unknown as Mutation['args'], createdAt: '2026-11-28T16:00:00.000Z' }
    const [read] = warehouseView({}, [waiting], 0).models
    const { reads, today } = asRead(read!, FIRST)
    expect(reads).toStrictEqual(today)
    expect(read!.pending).toBe(true)
  })
})
