import { describe, expect, it } from 'vitest'
import { kgWords, loadOf, vanFit, vanFitWords, type OneWeighs } from '../src/index.ts'

/** A job's load weight (ADR 0251). */
const products: Record<string, OneWeighs> = {
  amp: { name: 'Lab Gruppen PLM', kg: 12.5, missing: 0 },
  sub: { name: 'D&B B22', kg: 65, missing: 0 },
  stand: { name: 'Speaker stand', kg: 0, missing: 1 },
  // A rack: its case and the kit weighed in it come to 40 kg, and two things in it have no weight.
  rack: { name: 'Amp rack A', kg: 40, missing: 2 },
}
const weighs = (id: string) => products[id]
const span = (start: string, end: string) => ({ start, end })

describe('the load weight of a job', () => {
  it('adds each weight times how many, and counts the things with no weight apart', () => {
    const load = loadOf(
      [
        { modelId: 'amp', qty: 4, span: span('2026-12-10', '2026-12-12') },
        { modelId: 'sub', qty: 2, span: span('2026-12-10', '2026-12-12') },
        { modelId: 'stand', qty: 6, span: span('2026-12-10', '2026-12-12') },
        { modelId: 'rack', qty: 2, span: span('2026-12-10', '2026-12-12') },
      ],
      weighs,
    )
    expect(load).toEqual({
      kg: 50 + 130 + 80,
      missing: 6 + 4,
      things: 14,
      day: undefined,
      unweighed: [
        { modelId: 'stand', name: 'Speaker stand', qty: 6, missing: 6 },
        { modelId: 'rack', name: 'Amp rack A', qty: 2, missing: 4 },
      ],
    })
  })

  it('weighs the day the most kit is out when phases have kit of their own', () => {
    const load = loadOf(
      [
        // The whole job's kit, every day.
        { modelId: 'amp', qty: 2, span: span('2026-12-10', '2026-12-13') },
        // The first phase's subs, then a second phase's stands: never out together.
        { modelId: 'sub', qty: 2, span: span('2026-12-10', '2026-12-11') },
        { modelId: 'stand', qty: 4, span: span('2026-12-12', '2026-12-13') },
      ],
      weighs,
    )!
    expect(load.kg).toBe(25 + 130)
    expect(load.missing).toBe(0)
    expect(load.day).toBe('2026-12-10')
  })

  it('counts kit with no days on every day, and leaves out products since removed', () => {
    const load = loadOf(
      [
        { modelId: 'amp', qty: 1, span: undefined },
        { modelId: 'gone', qty: 3, span: span('2026-12-10', '2026-12-10') },
      ],
      weighs,
    )!
    expect(load).toMatchObject({ kg: 13, things: 1, missing: 0, day: undefined })
    expect(loadOf([{ modelId: 'gone', qty: 1, span: undefined }], weighs)).toBeUndefined()
    expect(loadOf([], weighs)).toBeUndefined()
  })

  it('says it in kilos', () => {
    expect(kgWords(1240)).toBe('1,240 kg')
  })
})

describe('the load against the vans booked', () => {
  const van = (vehicleId: string, name: string, payloadKg: number | null, days: string[]) => ({ vehicleId, name, payloadKg, days })
  const big = van('big', 'Big Van', 1200, ['2026-12-10', '2026-12-11'])
  const luton = van('luton', 'The Luton', 1000, ['2026-12-11'])

  it('says nothing with no van booked, and only counts the vans out on the heaviest day', () => {
    expect(vanFit({ kg: 500, day: undefined }, [])).toBeUndefined()
    expect(vanFit({ kg: 500, day: '2026-12-10' }, [luton])).toBeUndefined()
    expect(vanFit({ kg: 500, day: '2026-12-10' }, [big, luton])).toMatchObject({ kind: 'fits', payloadKg: 1200, byKg: 700 })
  })

  it('adds the payloads of the vans on the day, each once', () => {
    const fit = vanFit({ kg: 2500, day: '2026-12-11' }, [big, luton, { ...big, days: ['2026-12-11'] }])!
    expect(fit).toMatchObject({ kind: 'over', payloadKg: 2200, byKg: 300 })
    expect(vanFitWords(fit, { missing: 0 })).toBe('Over by 300 kg: Big Van and The Luton carry 2,200 kg between them.')
    expect(vanFitWords(fit, { missing: 4 })).toBe('Over by 300 kg before the kit with no weight: Big Van and The Luton carry 2,200 kg between them.')
  })

  it('says when the load fits, and that unweighed kit is still to count', () => {
    const fit = vanFit({ kg: 180, day: undefined }, [big])!
    expect(vanFitWords(fit, { missing: 0 })).toBe('Big Van carries 1,200 kg: 1,020 kg to spare.')
    expect(vanFitWords(fit, { missing: 6 })).toBe('Big Van carries 1,200 kg: 1,020 kg to spare so far, with the kit that has no weight still to count.')
  })

  it("can't set it against a van with no payload", () => {
    const fit = vanFit({ kg: 180, day: undefined }, [big, van('small', 'Small Van', null, [])])!
    expect(fit.kind).toBe('unknown')
    expect(vanFitWords(fit, { missing: 0 })).toBe("Small Van has no payload given, so the load can't be set against them.")
  })
})
