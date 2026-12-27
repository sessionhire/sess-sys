import { describe, expect, it } from 'vitest'
import { commandSchemas, type Mutation } from '../src/commands.ts'
import { venueLayoutView } from '../src/sync/venue-layout-view.ts'
import { onPlan, type PlanSettings } from '../src/venue-marks.ts'
import { laidOut, layoutFacts, nextLayoutName, roomsOf, type LayoutItem } from '../src/venue-layout.ts'

/** A job laid out in its venue's rooms (ADR 0335): places, words, which rooms, and what a device sees before it's sent. */

const HALL: PlanSettings = { id: 'hall', kind: 'plan', metresPerUnit: 0.001, origin: [20_000, 12_000], zUp: false }
const item = (i: Partial<LayoutItem> = {}): LayoutItem => ({
  id: 'i1', projectId: 'j1', planId: 'main', kind: 'screen', name: 'Screen', at: onPlan(HALL, { right: 2, toward: -5 }), up: 1.2, turn: 0, width: 6, height: 3.5, depth: 0.1,
  hung: false, weightKg: null, hangsFrom: [], cols: 12, rows: 7, lineId: null, note: '', drawing: 'hall', ...i,
})
const sent = (name: string, args: object, appliedSeq?: number) => ({ id: name, seq: 1, name, args, createdAt: '', ...(appliedSeq ? { appliedSeq } : {}) }) as unknown as Mutation & { appliedSeq?: number }

describe("a job's layout", () => {
  it('keeps its place on the drawing when the drawing is put to its right size, and its own size as it really is', () => {
    expect(laidOut(HALL, item())).toMatchObject({ x: 2, z: -5, up: 1.2, w: 6, h: 3.5 })
    expect(laidOut({ ...HALL, metresPerUnit: 0.002 }, item())).toMatchObject({ x: 4, z: -10, w: 6, h: 3.5 })
  })

  it("says what's hung and what isn't known of it", () => {
    expect(layoutFacts(item({ hung: true, up: 4, weightKg: 1420 }))).toEqual(['6 m by 3.5 m', 'hung, 4 m up', '1,420 kg'])
    expect(layoutFacts(item({ hung: true, up: 4 }))).toContain('weight not known')
    expect(layoutFacts(item({ up: 0 }))).toEqual(['6 m by 3.5 m'])
    expect(nextLayoutName('truss', [{ name: 'Truss' }, { name: 'Truss 4' }])).toBe('Truss 5')
    expect(commandSchemas['layoutItem.save'].safeParse(item({ name: ' ' })).success).toBe(false)
    expect(commandSchemas['layoutItem.save'].safeParse(item({ width: 0 })).success).toBe(false)
  })

  it('is in the rooms said, or in any of them until one is', () => {
    const plans = [{ id: 'main' }, { id: 'balcony' }]
    expect(roomsOf(plans, [])).toEqual({ rooms: plans, others: [] })
    expect(roomsOf(plans, [{ planId: 'balcony' }])).toEqual({ rooms: [plans[1]], others: [plans[0]] })
    // Said of another venue's room, it says nothing of these.
    expect(roomsOf(plans, [{ planId: 'elsewhere' }]).rooms).toEqual(plans)
  })

  it("shows what's waiting to be sent, and goes with its room", () => {
    const entities = { layoutItem: { i1: item() }, jobRoom: { r1: { id: 'r1', projectId: 'j1', planId: 'balcony' } } }
    const v = venueLayoutView(entities, [sent('layoutItem.save', item({ id: 'i2', name: 'Truss', kind: 'truss' })), sent('jobRoom.remove', { id: 'r1', projectId: 'j1' })], 0)
    expect(v.of('j1').map((i) => [i.name, i.pending])).toEqual([['Screen', false], ['Truss', true]])
    // Something in it puts the job in the room, whatever's said.
    expect(v.rooms('j1')).toEqual([{ planId: 'main' }])
    expect(v.jobsIn('main')).toEqual([{ projectId: 'j1', items: 2 }])
    const gone = venueLayoutView(entities, [sent('attachment.remove', { id: 'main' })], 0)
    expect(gone.of('j1')).toEqual([])
    expect(gone.rooms('j1')).toEqual([{ id: 'r1', planId: 'balcony' }])
    // One the server has already sent back isn't laid over what came after it.
    expect(venueLayoutView(entities, [sent('layoutItem.remove', { id: 'i1', projectId: 'j1' }, 3)], 5).of('j1')).toHaveLength(1)
  })
})
