import { describe, expect, it } from 'vitest'
import { finishGaps, toFinish } from '../src/to-finish.ts'

const product = (more: Record<string, unknown> = {}) =>
  ({
    id: 'p',
    name: 'Midas DL32',
    photo: null,
    weightKg: null,
    powerW: null,
    lengthM: null,
    rackMount: false,
    units: null,
    depthMm: null,
    total: 0,
    tracking: 'serialised',
    toFinish: { by: '' },
    mistake: false,
    codeNumber: 1,
    ...more,
  }) as never

describe('what the warehouse has to finish (ADR 0223)', () => {
  it('lists what a product lacks, and nothing a cable or plain kit has no need of', () => {
    expect(finishGaps(product())).toEqual(['photo', 'weight', 'power', 'stock'])
    expect(finishGaps(product({ lengthM: 10 }))).toEqual(['photo', 'weight', 'stock'])
    expect(finishGaps(product({ rackMount: true, units: 2 }))).toEqual(['photo', 'weight', 'power', 'size', 'stock'])
    expect(finishGaps(product({ photo: { at: 'x' }, weightKg: 7.6, powerW: 0, total: 1 }))).toEqual([])
  })

  it('drops a product off the list once nothing is missing, or once it is finished', () => {
    const done = product({ id: 'd', photo: { at: 'x' }, weightKg: 1, powerW: 0, total: 3 })
    const finished = product({ id: 'f', toFinish: undefined })
    const waiting = product({ id: 'w' })
    expect(toFinish([done, finished, waiting]).map((m: { id: string }) => m.id)).toEqual(['w'])
  })
})
