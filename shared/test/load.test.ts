import { describe, expect, it } from 'vitest'
import { kgWords, loadOf, runNamed, vanFit, vanFitWords, vanRuns, worstRun, type OneWeighs } from '../src/index.ts'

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

  it('says nothing with no van, and adds the payloads of the vans it is given, each once', () => {
    expect(vanFit({ kg: 500 }, [])).toBeUndefined()
    expect(vanFit({ kg: 500 }, [big])).toMatchObject({ kind: 'fits', payloadKg: 1200, byKg: 700 })
    const fit = vanFit({ kg: 2500 }, [big, luton, { ...big, days: ['2026-12-11'] }])!
    expect(fit).toMatchObject({ kind: 'over', payloadKg: 2200, byKg: 300 })
    expect(vanFitWords(fit, { missing: 0 })).toBe('Over by 300 kg: Big Van and The Luton carry 2,200 kg between them.')
    expect(vanFitWords(fit, { missing: 4 })).toBe('Over by 300 kg before the kit with no weight: Big Van and The Luton carry 2,200 kg between them.')
  })

  it('says when the load fits, and that unweighed kit is still to count', () => {
    const fit = vanFit({ kg: 180 }, [big])!
    expect(vanFitWords(fit, { missing: 0 })).toBe('Big Van carries 1,200 kg: 1,020 kg to spare.')
    expect(vanFitWords(fit, { missing: 6 })).toBe('Big Van carries 1,200 kg: 1,020 kg to spare so far, with the kit that has no weight still to count.')
  })

  it("can't set it against a van with no payload", () => {
    const fit = vanFit({ kg: 180 }, [big, van('small', 'Small Van', null, [])])!
    expect(fit.kind).toBe('unknown')
    expect(vanFitWords(fit, { missing: 0 })).toBe("Small Van has no payload given, so the load can't be set against them.")
  })
})

/** Vans booked on different days are never added together (ADR 0369). */
describe('the load against the vans, day by day', () => {
  const van = (vehicleId: string, name: string, payloadKg: number | null, days: string[]) => ({ vehicleId, name, payloadKg, days })
  const heavy: Record<string, OneWeighs> = {
    pa: { name: 'PA', kg: 100, missing: 0 },
    deck: { name: 'Staging', kg: 50, missing: 0 },
    drape: { name: 'Drape', kg: 0, missing: 1 },
  }
  const w = (id: string) => heavy[id]
  const job = span('2027-01-11', '2027-01-15')
  const one = van('s1', 'Sprinter 1', 1000, ['2027-01-11'])
  const two = van('s2', 'Sprinter 2', 1000, ['2027-01-15'])
  const words = (lines: Parameters<typeof vanRuns>[0], booked: Parameters<typeof vanRuns>[2], today = '2027-01-02') => {
    const load = loadOf(lines, w)!
    const runs = vanRuns(lines, w, booked)
    return runs.map((r) => vanFitWords(r.fit, r.load, runNamed(r, runs, load, today)))
  }

  it('sets a van for the way out and another for the way back each against the whole load, not the two added together', () => {
    const kit = [{ modelId: 'pa', qty: 18, span: job }]
    expect(words(kit, [one, two])).toEqual([
      'Over by 800 kg on Mon 11 Jan: Sprinter 1 carries 1,000 kg.',
      'Over by 800 kg on Fri 15 Jan: Sprinter 2 carries 1,000 kg.',
    ])
    // Booked together, they share it, and no day needs naming.
    const both = [van('s1', 'Sprinter 1', 1000, ['2027-01-11', '2027-01-15']), van('s2', 'Sprinter 2', 1000, ['2027-01-11', '2027-01-15'])]
    expect(words(kit, both)).toEqual(['Sprinter 1 and Sprinter 2 carry 2,000 kg between them: 200 kg to spare.'])
    // One van for the whole job is one run, said as it always was.
    expect(words(kit, [van('s1', 'Sprinter 1', 1000, ['2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15'])])).toEqual([
      'Over by 800 kg: Sprinter 1 carries 1,000 kg.',
    ])
  })

  it("says something when the day the most kit is out has no van: a phase's kit rides with the nearest vans before and after", () => {
    // The show's kit is out on the 13th only; the vans are booked for the load in and the load out.
    const kit = [
      { modelId: 'deck', qty: 4, span: job },
      { modelId: 'pa', qty: 6, span: span('2027-01-13', '2027-01-13') },
    ]
    expect(loadOf(kit, w)).toMatchObject({ kg: 800, day: '2027-01-13' })
    expect(words(kit, [one, two])).toEqual([
      'Sprinter 1 carries 1,000 kg: 200 kg to spare on Mon 11 Jan.',
      'Sprinter 2 carries 1,000 kg: 200 kg to spare on Fri 15 Jan.',
    ])
    // A third van booked for the show day takes the show's kit there and back, and the others carry the rest.
    const runs = vanRuns(kit, w, [one, two, van('s3', 'Sprinter 3', 500, ['2027-01-13'])])
    expect(runs.map((r) => [r.days, r.load.kg, r.fit.kind])).toEqual([
      [['2027-01-11'], 200, 'fits'],
      [['2027-01-13'], 600, 'over'],
      [['2027-01-15'], 200, 'fits'],
    ])
    expect(vanFitWords(worstRun(runs)!.fit, worstRun(runs)!.load, runNamed(worstRun(runs)!, runs, { kg: 800, missing: 0 }, '2027-01-02'))).toBe(
      'Over by 100 kg on Wed 13 Jan, when 600 kg travels: Sprinter 3 carries 500 kg.',
    )
  })

  it('adds up kit that is never out together when the vans booked mean it rides together, and says what travels', () => {
    const kit = [
      { modelId: 'pa', qty: 13, span: span('2027-01-11', '2027-01-12') },
      { modelId: 'pa', qty: 10, span: span('2027-01-14', '2027-01-15') },
    ]
    expect(loadOf(kit, w)).toMatchObject({ kg: 1300, day: '2027-01-11' })
    expect(words(kit, [van('big', 'Big Van', 2000, ['2027-01-11'])])).toEqual([
      'Over by 300 kg on Mon 11 Jan, when 2,300 kg travels: Big Van carries 2,000 kg.',
    ])
    // Booked for every day, it carries each lot on its own days: four runs, two and two alike.
    const every = van('big', 'Big Van', 2000, ['2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15'])
    expect(words(kit, [every])).toEqual([
      'Big Van carries 2,000 kg: 700 kg to spare on Mon 11 Jan and Tue 12 Jan.',
      'Big Van carries 2,000 kg: 1,000 kg to spare on Thu 14 Jan and Fri 15 Jan, when 1,000 kg travels.',
    ])
  })

  it('takes a van booked the day before, or the day after, as the one that carries it', () => {
    const kit = [{ modelId: 'pa', qty: 18, span: span('2027-01-12', '2027-01-14') }]
    expect(words(kit, [one, two])).toEqual([
      'Over by 800 kg on Mon 11 Jan: Sprinter 1 carries 1,000 kg.',
      'Over by 800 kg on Fri 15 Jan: Sprinter 2 carries 1,000 kg.',
    ])
    // Only one van, booked in the middle: it carries it both ways.
    expect(words(kit, [van('s1', 'Sprinter 1', 1000, ['2027-01-13'])])).toEqual(['Over by 800 kg: Sprinter 1 carries 1,000 kg.'])
  })

  it('counts a line with no days on every run, and kit with no weight as still to come', () => {
    const kit = [
      { modelId: 'pa', qty: 4, span: undefined },
      { modelId: 'drape', qty: 3, span: undefined },
    ]
    expect(words(kit, [one, two])).toEqual([
      'Sprinter 1 carries 1,000 kg: 600 kg to spare on Mon 11 Jan so far, with the kit that has no weight still to count.',
      'Sprinter 2 carries 1,000 kg: 600 kg to spare on Fri 15 Jan so far, with the kit that has no weight still to count.',
    ])
    expect(words([{ modelId: 'pa', qty: 12, span: undefined }, kit[1]!], [one, two])[0]).toBe(
      'Over by 200 kg on Mon 11 Jan, before the kit with no weight: Sprinter 1 carries 1,000 kg.',
    )
    // Nothing weighed, nothing to set against; no van, nothing to say.
    expect(vanRuns([kit[1]!], w, [one])).toEqual([])
    expect(vanRuns(kit, w, [])).toEqual([])
  })

  it('names a van with no payload on its own day, and picks the run that most wants looking at', () => {
    const kit = [{ modelId: 'pa', qty: 5, span: job }]
    const runs = vanRuns(kit, w, [one, van('s2', 'Sprinter 2', null, ['2027-01-15']), van('s3', 'Sprinter 3', 400, ['2027-01-13'])])
    // The van booked mid-job carries nothing by the days, so it has no run.
    expect(runs.map((r) => [r.days[0], r.fit.kind])).toEqual([
      ['2027-01-11', 'fits'],
      ['2027-01-15', 'unknown'],
    ])
    expect(worstRun(runs)!.days).toEqual(['2027-01-15'])
    expect(vanFitWords(runs[1]!.fit, runs[1]!.load, runNamed(runs[1]!, runs, { kg: 500, missing: 0 }))).toBe(
      "Sprinter 2 has no payload given, so the load on Fri 15 Jan can't be set against it.",
    )
    expect(worstRun([])).toBeUndefined()
    // A date in another year says its year, as everywhere.
    expect(runNamed(runs[0]!, runs, { kg: 500, missing: 0 }, '2026-06-01')).toEqual({ days: 'Mon 11 Jan 2027', travels: undefined })
  })
})
