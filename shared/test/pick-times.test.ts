import { describe, expect, it } from 'vitest'
import { learntPick, pickTimings } from '../src/pick-times.ts'
import { nextRepeat } from '../src/tasks.ts'

/**
 * What picks have really taken (ADR 0291), read from the times items were scanned out, and the next day a repeating task
 * comes round.
 */

const at = (minute: number, day = 1) => new Date(Date.UTC(2026, 9, day, 9, 0) + minute * 60_000).toISOString()
let n = 0
const scan = (projectId: string, modelId: string, minute: number, over: { direction?: 'out' | 'in'; undoes?: string; id?: string; day?: number } = {}) => ({
  id: over.id ?? `s${n++}`,
  projectId,
  direction: over.direction ?? ('out' as const),
  modelId,
  at: at(minute, over.day),
  undoes: over.undoes ?? null,
})

describe('what picks have taken', () => {
  it("times a pick by its scans, leaves out breaks and other days, and counts its different products", () => {
    const moves = [
      // Six products over twelve minutes, then a long lunch, then six more minutes the next sitting.
      ...['a', 'b', 'c', 'd', 'e', 'f'].map((m, i) => scan('gala', m, i * 2.4)),
      scan('gala', 'a', 12),
      scan('gala', 'g', 90),
      scan('gala', 'h', 96),
      // The next day isn't one long gap counted.
      scan('gala', 'i', 4, { day: 2 }),
      // Coming back in is not picking.
      scan('gala', 'a', 300, { direction: 'in' }),
    ]
    expect(pickTimings(moves)).toEqual([{ jobId: 'gala', minutes: 18, lines: 9, at: at(4, 2) }])
  })

  it('leaves out a scan taken back, and a pick too small or too quick to say anything', () => {
    const quick = ['a', 'b', 'c', 'd', 'e'].map((m, i) => scan('quick', m, i * 0.2))
    const small = [scan('small', 'a', 0), scan('small', 'b', 10)]
    const mistake = scan('fair', 'z', 30, { id: 'oops' })
    const fair = [...['a', 'b', 'c', 'd', 'e'].map((m, i) => scan('fair', m, i * 2)), mistake, scan('fair', 'z', 31, { undoes: 'oops' })]
    expect(pickTimings([...quick, ...small, ...fair])).toEqual([{ jobId: 'fair', minutes: 8, lines: 5, at: at(8) }])
  })

  it('says what a kit line takes from the middle of the latest picks, once there are three', () => {
    const t = (minutes: number, lines: number, i: number) => ({ jobId: `j${i}`, minutes, lines, at: at(-i) })
    expect(learntPick([t(20, 10, 0), t(40, 10, 1)])).toBeUndefined()
    // 2, 4 and 10 minutes a line: the middle one, so one slow pick doesn't move it.
    expect(learntPick([t(20, 10, 0), t(40, 10, 1), t(100, 10, 2)])).toEqual({ picks: 3, perLine: 4, suggest: 4 })
    expect(learntPick([t(5, 10, 0), t(5, 10, 1), t(4, 10, 2), t(6, 10, 3)])).toEqual({ picks: 4, perLine: 0.5, suggest: 1 })
    // Only the latest twelve.
    expect(learntPick(Array.from({ length: 20 }, (_, i) => t(i < 12 ? 30 : 90, 10, i)))).toEqual({ picks: 12, perLine: 3, suggest: 3 })
  })
})

describe('a task that comes round again', () => {
  it('keeps its rhythm from the day it was wanted, to the first day after the tick', () => {
    expect(nextRepeat('2026-10-19', 'week', '2026-10-19')).toBe('2026-10-26')
    // Done early: still next week's.
    expect(nextRepeat('2026-10-19', 'week', '2026-10-16')).toBe('2026-10-26')
    // Done late, into the week after: the Monday still to come, not one already gone.
    expect(nextRepeat('2026-10-19', 'week', '2026-10-28')).toBe('2026-11-02')
    expect(nextRepeat('2026-10-19', 'fortnight', '2026-10-20')).toBe('2026-11-02')
    expect(nextRepeat('2026-10-19', 'day', '2026-10-23')).toBe('2026-10-24')
  })
  it('counts from the tick with no day of its own, and ends a month on its last day', () => {
    expect(nextRepeat(null, 'week', '2026-10-20')).toBe('2026-10-27')
    expect(nextRepeat('2027-01-31', 'month', '2027-01-31')).toBe('2027-02-28')
    expect(nextRepeat('2026-12-15', 'month', '2026-12-15')).toBe('2027-01-15')
    // Left for years, it still lands after the tick.
    expect(nextRepeat('2020-01-01', 'day', '2026-10-20')).toBe('2026-10-21')
  })
})
