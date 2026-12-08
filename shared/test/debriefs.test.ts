import { describe, expect, it } from 'vitest'
import { addDays, debriefAsked, debriefOpen, debriefsView, DEBRIEF_ASK_DAYS, wentToPlan, type Debrief, type Mutation } from '../src/index.ts'

const today = '2026-12-08'
const job = (start: number, end: number, more: Partial<Parameters<typeof debriefOpen>[0]> = {}) => ({
  status: 'confirmed' as const,
  kind: 'gig' as const,
  span: { start: addDays(today, start), end: addDays(today, end) },
  ...more,
})

describe("a job's debrief (ADR 0257)", () => {
  it('opens on the first day of a gig or a hire going ahead, and is asked for from the last day for a month', () => {
    expect(debriefOpen(job(1, 2), today)).toBe(false)
    expect(debriefOpen(job(0, 2), today)).toBe(true)
    expect(debriefAsked(job(0, 2), today)).toBe(false)
    expect(debriefAsked(job(-2, 0), today)).toBe(true)
    expect(debriefAsked(job(-40, -DEBRIEF_ASK_DAYS), today)).toBe(true)
    expect(debriefAsked(job(-40, -DEBRIEF_ASK_DAYS - 1), today)).toBe(false)
    expect(debriefOpen(job(-3, -1, { kind: 'hire' }), today)).toBe(true)
    expect(debriefOpen(job(-3, -1, { kind: 'meeting' }), today)).toBe(false)
    expect(debriefOpen(job(-3, -1, { status: 'lost' }), today)).toBe(false)
    expect(debriefOpen({ status: 'confirmed', span: undefined }, today)).toBe(false)
    expect(wentToPlan({ wrong: '', unused: '', venue: '' })).toBe(true)
    expect(wentToPlan({ wrong: '', unused: 'A hazer', venue: '' })).toBe(false)
  })

  it('shows a save waiting as it will be kept: a new one last, a changed one where it was, still its writer’s', () => {
    const kept: Debrief = { id: 'd1', jobId: 'gala', by: 'sean', wrong: 'Hazer ran dry', unused: '', venue: '', savedAt: '2026-12-07T20:00:00.000Z' }
    const waiting: Mutation[] = [
      { id: 'm1', name: 'debrief.save', args: { id: 'd2', jobId: 'gala', by: 'aoife', wrong: '', unused: '', venue: 'Lift is out' }, createdAt: '' },
      { id: 'm2', name: 'debrief.save', args: { id: 'd1', jobId: 'gala', by: 'aoife', wrong: '', unused: '', venue: '' }, createdAt: '' },
    ]
    const view = debriefsView({ debrief: { d1: kept } }, waiting, 0)
    expect(view.of('gala').map((d) => [d.id, d.by, d.pending])).toEqual([
      ['d1', 'sean', true],
      ['d2', 'aoife', true],
    ])
    expect(view.mine('gala', 'aoife')?.venue).toBe('Lift is out')
    expect(view.mine('gala', undefined)).toBeUndefined()
    expect(view.of('picnic')).toEqual([])
  })
})
