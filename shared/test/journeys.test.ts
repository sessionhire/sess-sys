import { describe, expect, it } from 'vitest'
import { actionWords, JOURNEYS, journeysSeen, visitsOf, walkJourney, type UseEvent } from '../src/index.ts'

/**
 * The journeys the app expects, read against what a visit did (ADR 0218).
 */

const crew = JOURNEYS.find((j) => j.key === 'crew')!
const MIN = 60_000
const screen = (at: number, what: string): UseEvent => ({ at: at * MIN, kind: 'screen', what })
const did = (at: number, what: string): UseEvent => ({ at: at * MIN, kind: 'did', what })

describe('expected journeys', () => {
  it('each has a first step that is a screen, steps with something to match, and a key of its own', () => {
    expect(new Set(JOURNEYS.map((j) => j.key)).size).toBe(JOURNEYS.length)
    for (const j of JOURNEYS) {
      expect(j.steps.length, j.key).toBeGreaterThan(1)
      expect(j.steps[0]!.screens?.length, j.key).toBeGreaterThan(0)
      for (const s of j.steps) expect((s.screens?.length ?? 0) + (s.did?.length ?? 0), `${j.key}: ${s.label}`).toBeGreaterThan(0)
    }
  })

  it('walks a visit that did it as drawn to the end, and says how long it took', () => {
    expect(walkJourney(crew, [screen(0, '#jobs'), screen(1, '#jobs/:id/crew'), did(3, 'call.create'), did(4, 'offer.send'), screen(5, '#jobs')])).toEqual({ reached: 2, took: 3 * MIN, aside: [] })
  })

  it('says where a visit stopped, what it opened next, and what it opened on the way', () => {
    // Added a role, went to the person's page and the job's kit, never offered.
    expect(walkJourney(crew, [screen(0, '#jobs/:id/crew'), did(1, 'call.create'), screen(2, '#crew/person/:id'), screen(3, '#jobs/:id/kit')])).toEqual({ reached: 1, took: MIN, next: '#crew/person/:id', aside: ['#crew/person/:id', '#jobs/:id/kit'] })
    // Opened the tab and left the app.
    expect(walkJourney(crew, [screen(0, '#jobs/:id/crew')])).toMatchObject({ reached: 0, next: null })
    // A step done before the one it follows doesn't count: the offer was of a role already there.
    expect(walkJourney(crew, [screen(0, '#jobs/:id/crew'), did(1, 'offer.send')])).toMatchObject({ reached: 0 })
    // Never opened the tab: not this journey.
    expect(walkJourney(crew, [screen(0, '#jobs'), did(1, 'call.create')])).toBeUndefined()
  })

  it('takes a screen with a star as it and everything below it, and nothing beside it', () => {
    const job = JOURNEYS.find((j) => j.key === 'new-job')!
    expect(walkJourney(job, [screen(0, '#jobs/plan/week'), did(1, 'project.create'), screen(2, '#jobs/:id/quote')])).toMatchObject({ reached: 2 })
    expect(walkJourney(job, [screen(0, '#jobs'), did(1, 'project.create'), screen(2, '#jobs/money')])).toMatchObject({ reached: 1, next: '#jobs/money' })
  })

  it('counts visits a step at a time, with the stops and the middle time', () => {
    const seen = journeysSeen(
      [
        [screen(0, '#jobs/:id/crew'), did(1, 'call.create'), did(2, 'offer.send')],
        [screen(0, '#jobs/:id/crew'), did(2, 'call.create'), screen(3, '#crew/people'), did(6, 'offer.send')],
        [screen(0, '#jobs/:id/crew'), did(1, 'call.create'), screen(2, '#crew/people')],
        [screen(0, '#jobs/:id/crew'), screen(1, '#jobs/:id/kit')],
        [screen(0, '#stock')],
      ],
      [crew]
    )[0]!
    expect(seen.steps.map((s) => s.reached)).toEqual([4, 3, 2])
    expect(seen.minutes).toBe(2)
    expect(seen.stops).toEqual([
      { step: 0, count: 1, next: [{ screen: '#jobs/:id/kit', count: 1 }] },
      { step: 1, count: 1, next: [{ screen: '#crew/people', count: 1 }] },
    ])
    expect(seen.aside).toEqual([
      { screen: '#crew/people', count: 2 },
      { screen: '#jobs/:id/kit', count: 1 },
    ])
  })

  it('puts an action in the visit of the last screen its device opened, when that was within a visit’s time', () => {
    const visits = visitsOf(
      [
        { at: 0, visit: 'a', client: 'phone', screen: '#jobs' },
        { at: 5 * MIN, visit: 'a', client: 'phone', screen: '#jobs/:id/crew' },
        { at: 6 * MIN, visit: 'b', client: 'desk', screen: '#stock' },
      ],
      [
        { at: 7 * MIN, client: 'phone', name: 'call.create' },
        { at: 5 * MIN, client: 'phone', name: 'project.create' },
        { at: 50 * MIN, client: 'phone', name: 'offer.send' },
        { at: 7 * MIN, client: 'someone-elses', name: 'kit.add' },
      ]
    )
    expect(visits.get('a')!.map((e) => e.what)).toEqual(['#jobs', '#jobs/:id/crew', 'project.create', 'call.create'])
    expect(visits.get('b')!.map((e) => e.what)).toEqual(['#stock'])
  })

  it('says an action in words', () => {
    expect(actionWords('offer.send')).toBe('Offer: send')
    expect(actionWords('move.record:out')).toBe('Move: record out')
    expect(actionWords('kit.fromNotes')).toBe('Kit: from notes')
  })
})
