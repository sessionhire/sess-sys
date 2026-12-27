import { describe, expect, it } from 'vitest'
import type { Mutation } from '../src/commands.ts'
import { venueSightsView } from '../src/sync/venue-sights-view.ts'
import { nextSightName, sightKindOf, sightsInWords, SPLAT_HEAD, type VenueSight } from '../src/venue-sights.ts'
import { bestWays, WAY_WORDS } from '../src/venue-ways.ts'

/** What a venue looks like, and which way of getting it into 3D is right (ADR 0337). */

const sight = (s: Partial<VenueSight> = {}): VenueSight => ({ id: 'a', planId: 'p', kind: 'photo', name: 'Spot 1', at: [0, 0], up: 1.6, turn: 0, size: 1, note: '', drawing: 'd', bytes: 9, fileAt: '2026-12-27T03:00:00Z', ...s })
const sent = (name: string, args: object, appliedSeq?: number) => ({ id: name, seq: 1, name, args, createdAt: '', ...(appliedSeq ? { appliedSeq } : {}) }) as unknown as Mutation & { appliedSeq?: number }

describe('what a venue looks like', () => {
  it("shows this device's own changes before they're sent", () => {
    const of = (...outbox: (Mutation & { appliedSeq?: number })[]) => venueSightsView({ venueSight: { a: sight(), b: sight({ id: 'b', name: 'Spot 10' }), c: sight({ id: 'c', name: 'Spot 2' }), d: sight({ id: 'd', kind: 'scan', name: 'As it looks' }) } }, outbox, 5).of('p')
    expect(of().map((s) => s.name)).toEqual(['Spot 1', 'Spot 2', 'Spot 10', 'As it looks'])
    expect(of(sent('venueSight.save', { id: 'a', name: 'Bar' }))[0]).toMatchObject({ name: 'Bar', kind: 'photo', pending: true })
    expect(of(sent('venueSight.save', { id: 'a', name: 'Bar' }, 4))[0]).toMatchObject({ name: 'Spot 1', pending: false })
    expect(of(sent('venueSight.remove', { id: 'a' }))).toHaveLength(3)
    expect(of(sent('attachment.remove', { id: 'p' }))).toEqual([])
    expect(venueSightsView({}, [], 0).of('p')).toEqual([])
  })

  it('is named, counted and told apart', () => {
    expect(nextSightName('photo', [])).toBe('Spot 1')
    expect(nextSightName('photo', [sight({ name: 'Spot 4' }), sight({ name: 'Bar' })])).toBe('Spot 5')
    expect(nextSightName('scan', [])).toBe('As it looks')
    expect(nextSightName('scan', [sight({ kind: 'scan', name: 'As it looks' })])).toBe('As it looks 2')
    expect(sightsInWords([sight(), sight(), sight({ kind: 'scan' })])).toBe('360 photos from 2 spots and a scan of how it looks')
    expect(sightKindOf(new Uint8Array([0xff, 0xd8, 0xff]))).toBe('photo')
    expect(sightKindOf(new TextEncoder().encode(`${SPLAT_HEAD}rest`))).toBe('scan')
    expect(sightKindOf(new TextEncoder().encode('ply'))).toBeUndefined()
  })
})

describe('which way is best', () => {
  const pro = { rooms: true, shape: true }
  it('goes by what there is, the space and what it is for', () => {
    expect(bestWays({ have: 'nothing', space: 'rooms', want: 'place' }, pro).best.way).toBe('rooms')
    expect(bestWays({ have: 'nothing', space: 'hall', want: 'place' }, pro).best.way).toBe('shape')
    expect(bestWays({ have: 'drawing', space: 'hall', want: 'place' }, pro).best.way).toBe('drawing')
    expect(bestWays({ have: 'scan', space: 'hall', want: 'place' }, pro).best.way).toBe('model')
    const look = bestWays({ have: 'nothing', space: 'hall', want: 'look' }, pro)
    // The scan lies over a plan, so the plan is said first.
    expect([look.best.way, look.also[0]!.way]).toEqual(['look', 'shape'])
    expect(look.also[0]!.why).toContain('Do this first')
  })
  it("doesn't send someone to a scan their phone can't do, and says each way once", () => {
    const none = { rooms: false, shape: false }
    for (const have of ['drawing', 'scan', 'nothing'] as const)
      for (const space of ['rooms', 'hall'] as const)
        for (const want of ['place', 'look'] as const) {
          const { best, also } = bestWays({ have, space, want }, none)
          const ways = [best, ...also].map((w) => w.way)
          expect(new Set(ways).size, `${have} ${space} ${want}`).toBe(ways.length)
          expect(ways).not.toContain('rooms')
          expect(ways).not.toContain('shape')
          for (const w of ways) expect(WAY_WORDS[w].not).toBeTruthy()
        }
  })
})
