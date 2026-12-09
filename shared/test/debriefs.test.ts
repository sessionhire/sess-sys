import { describe, expect, it } from 'vitest'
import { addDays, debriefAsked, debriefOpen, debriefsAtVenue, debriefsView, DEBRIEF_ASK_DAYS, lastTimeHere, wentToPlan, type Debrief, type DebriefJob, type Mutation } from '../src/index.ts'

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

describe('what was learnt (ADR 0257, step 2)', () => {
  const j = (id: string, end: number, clientId: string | null, venueId: string | null, phaseVenue: string | null = null): DebriefJob => ({
    id,
    name: id,
    clientId,
    venueId,
    phases: [{ venueId: phaseVenue }],
    span: { start: addDays(today, end - 1), end: addDays(today, end) },
  })
  const said = (id: string, jobId: string): Debrief => ({ id, jobId, by: null, wrong: '', unused: '', venue: `About ${jobId}`, savedAt: '2026-12-01T10:00:00.000Z' })
  const jobs = [j('old-vicar', -60, 'bw', 'vicar'), j('new-vicar', -10, 'other', 'vicar'), j('bw-elsewhere', -5, 'bw', 'helix'), j('phase-at-vicar', -20, 'x', null, 'vicar'), j('quiet', -3, 'bw', 'vicar'), j('far', -1, 'z', 'helix')]
  const view = debriefsView({ debrief: Object.fromEntries(['old-vicar', 'new-vicar', 'bw-elsewhere', 'phase-at-vicar', 'far'].map((id) => [`d-${id}`, said(`d-${id}`, id)])) }, [], 0)

  it("lists a venue's, its phases' too, latest first, leaving out jobs nobody said anything of", () => {
    expect(debriefsAtVenue(jobs, view, 'vicar').map((p) => p.job.id)).toEqual(['new-vicar', 'phase-at-vicar', 'old-vicar'])
  })

  it('gives a new quote the latest few at its venue or for its client, saying which, and never itself', () => {
    const quoting = j('gala', 30, 'bw', 'vicar')
    expect(lastTimeHere([...jobs, quoting], view, quoting).map((p) => [p.job.id, p.same])).toEqual([
      ['bw-elsewhere', 'client'],
      ['new-vicar', 'venue'],
      ['phase-at-vicar', 'venue'],
    ])
    expect(lastTimeHere(jobs, view, j('lone', 30, null, null))).toEqual([])
    expect(lastTimeHere(jobs, view, j('old-vicar', -60, 'bw', 'vicar'), 10).map((p) => p.job.id)).not.toContain('old-vicar')
  })
})
