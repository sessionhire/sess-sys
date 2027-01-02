import { describe, expect, it } from 'vitest'
import { commandSchemas } from '../src/commands.ts'
import { READS_EVERYTHING, readsVenueMarksOf } from '../src/reading.ts'
import { venueMarksView } from '../src/sync/venue-marks-view.ts'
import { drawingOf, layerOfferNote, layerOfferTaken, layerOfferWords, layersToMark, loadWords, markFacts, marksFromLayer, marksInWords, nextMarkName, noteForCrew, onFloor, onPlan, type LayerOffer, type PlanSettings, type VenueMark } from '../src/venue-marks.ts'

/** Marks on a venue's 3D plan (ADR 0325): their places on a drawing, their words, and what's refused. */

const HALL: PlanSettings = { id: 'hall', kind: 'plan', metresPerUnit: 0.001, origin: [20_000, 12_000], zUp: false }
const mark = (m: Partial<VenueMark> = {}): VenueMark => ({
  id: 'm1', planId: 'p1', kind: 'rigging', name: 'R1', points: [[0, 0]], height: null, loadKg: null, source: '', supply: '', width: null, high: null, note: '', drawing: 'hall', ...m,
})
const save = commandSchemas['venueMark.save']
const refusal = (m: Partial<VenueMark>) => save.safeParse(mark(m)).error?.issues[0]?.message

describe('where a mark is', () => {
  it('is on the same spot of the drawing when its size or its middle is put right', () => {
    // 5 m right of the middle and 3 m from the stage, on a plan in millimetres.
    const at = onPlan(HALL, { right: 5, toward: 3 })
    expect(at).toEqual([25_000, 9_000])
    expect(onFloor(HALL, at)).toEqual({ right: 5, toward: 3 })
    // Read as metres by mistake, then put right: the same corner of the drawing throughout.
    const wrong = { ...HALL, metresPerUnit: 1 }
    expect(onFloor(HALL, onPlan(wrong, onFloor(wrong, at)))).toEqual({ right: 5, toward: 3 })
    expect(onFloor({ ...HALL, origin: [0, 0] }, at)).toEqual({ right: 25, toward: -9 })
    expect(drawingOf(wrong)).toBe(drawingOf(HALL))
  })

  it("goes by a model's own middle, and has to be checked once the model is stood up", () => {
    const model: PlanSettings = { ...HALL, kind: 'model', metresPerUnit: 1 }
    expect(onFloor(model, onPlan(model, { right: 2, toward: -4 }))).toEqual({ right: 2, toward: -4 })
    expect(onPlan(model, { right: 2, toward: -4 })).toEqual([2, 4])
    expect(drawingOf({ ...model, zUp: true })).not.toBe(drawingOf(model))
  })
})

describe('what a mark says', () => {
  it("says a load limit that isn't known, rather than leaving it out", () => {
    expect(loadWords({ loadKg: null })).toBe('load limit not known')
    expect(markFacts(mark())).toEqual(['load limit not known', 'height not known'])
    expect(markFacts(mark({ loadKg: 1500, height: 7.5, source: 'the house plan' }))).toEqual(['holds up to 1,500 kg', '7.5 m up', 'from the house plan'])
    // A source with no figure is a source of nothing.
    expect(markFacts(mark({ source: 'the house plan' }))).not.toContain('from the house plan')
    expect(markFacts(mark({ kind: 'door', width: 3, high: 2.4 }))).toEqual(['3 m wide', '2.4 m high'])
    expect(markFacts(mark({ kind: 'power' }))).toEqual(['supply not known'])
  })

  it('counts them by kind, and names the next one after the highest', () => {
    const marks = [mark(), mark({ name: 'r7' }), mark({ name: 'Truss A' }), mark({ kind: 'door', name: 'D1' })]
    expect(marksInWords(marks)).toBe('3 rigging points, 1 door')
    expect(nextMarkName('rigging', marks)).toBe('R8')
    expect(nextMarkName('power', marks)).toBe('P1')
  })
})

describe('what is refused', () => {
  it('has a place, and only a route has more than one', () => {
    expect(refusal({})).toBeUndefined()
    expect(refusal({ points: [] })).toContain('Say where it is first')
    expect(refusal({ points: [[0, 0], [1, 1]] })).toContain('Only a route')
    expect(refusal({ kind: 'route' })).toContain('at least two points')
    expect(refusal({ kind: 'route', points: [[0, 0], [1, 1]] })).toBeUndefined()
  })

  it('takes no load, height or name that means nothing, in plain words', () => {
    for (const loadKg of [0, -5, 1.5, Number.NaN]) expect(refusal({ loadKg })).toContain('The most it holds, in kilos, is a whole number')
    for (const height of [-1, 201, Number.NaN]) expect(refusal({ height })).toBe('The height is a number of metres up to 200.')
    expect(refusal({ kind: 'door', width: 0 })).toBe('The width is a number of metres over 0, up to 100.')
    expect(refusal({ name: '  ' })).toBe('A name is needed.')
  })
})

describe('on a device', () => {
  it("lists a plan's marks by kind, then as a person counts, with its own changes over the server's", () => {
    const entities = { venueMark: { a: mark({ id: 'a', name: 'R10' }), b: mark({ id: 'b', name: 'R2' }), c: mark({ id: 'c', name: 'R1' }), d: mark({ id: 'd', planId: 'other' }) } }
    const change = (id: string, name: string, args: object, appliedSeq?: number) => ({ id, name, args, createdAt: '2026-12-26T00:00:00.000Z', ...(appliedSeq === undefined ? {} : { appliedSeq }) }) as never
    const view = venueMarksView(entities, [
      change('1', 'venueMark.save', mark({ id: 'e', kind: 'door', name: 'D1' })),
      change('2', 'venueMark.remove', { id: 'c', planId: 'p1' }),
      // Already in what the server sent.
      change('3', 'venueMark.remove', { id: 'a', planId: 'p1' }, 4),
    ], 5)
    expect(view.of('p1').map((m) => [m.name, m.pending])).toEqual([['R2', false], ['R10', false], ['D1', true]])
    expect(venueMarksView({}, [], 0).of('p1')).toEqual([])
    // A plan removed with no signal takes its marks with it, and leaves the other's.
    expect(venueMarksView(entities, [change('4', 'attachment.remove', { id: 'p1' })], 5).all.map((m) => m.id)).toEqual(['d'])
  })

  it("isn't sent to staff crew or freelancers, who aren't sent the plan", () => {
    expect(readsVenueMarksOf(READS_EVERYTHING, { crew: false })).toBe(true)
    expect(readsVenueMarksOf({ ...READS_EVERYTHING, clientDocuments: false }, { crew: false })).toBe(false)
    expect(readsVenueMarksOf({ ...READS_EVERYTHING, clientDocuments: false }, { crew: true })).toBe(true)
  })
})

describe("marks from a drawing's layers (point 9)", () => {
  // Six points on a layer of a plan in millimetres, and two sockets on another.
  const POINTS: LayerOffer = { layer: 'RIGGING POINTS', kind: 'rigging', at: [[2000, 6000], [6000, 6000], [10_000, 6000], [2000, 3000], [6000, 3000], [10_000, 3000]] }
  const SOCKETS: LayerOffer = { layer: 'WALL SOCKETS', kind: 'power', at: [[0, 0], [40_000, 0]] }

  it('makes one mark a symbol, named on from the ones there, saying nothing the drawing does not', () => {
    const made = marksFromLayer(POINTS, { planId: 'p1', drawing: 'hall' }, [mark({ name: 'R4' }), mark({ kind: 'door', name: 'D9' })], ['a', 'b', 'c', 'd', 'e', 'f'])
    expect(made.map((m) => m.name)).toEqual(['R5', 'R6', 'R7', 'R8', 'R9', 'R10'])
    expect(made.map((m) => m.points)).toEqual(POINTS.at.map((p) => [p]))
    expect(made.every((m) => m.loadKg === null && m.height === null && m.source === '' && m.drawing === 'hall' && m.planId === 'p1')).toBe(true)
    expect(made[0]!.note).toBe("From the drawing's layer RIGGING POINTS.")
    // That is the office's working note: crew aren't shown it, and are shown what's typed after it, or in its place (audit of 1 January 2027).
    expect(noteForCrew(made[0]!.note)).toBe('')
    expect(noteForCrew("From the drawing's layer RIG.1 POINTS. Above the bar, ask the house rigger.")).toBe('Above the bar, ask the house rigger.')
    expect(noteForCrew('Behind the curtain, left.')).toBe('Behind the curtain, left.')
    expect(markFacts(made[0]!)).toEqual(['load limit not known', 'height not known'])
    // Each is one the server takes as it is.
    for (const m of [...made, ...marksFromLayer(SOCKETS, { planId: 'p1', drawing: 'hall' }, [], ['x', 'y'])]) expect(save.safeParse(m).success).toBe(true)
    expect(markFacts(marksFromLayer(SOCKETS, { planId: 'p1', drawing: 'hall' }, [], ['x'])[0]!)).toEqual(['supply not known'])
  })

  it('is on offer until one of its symbols has a mark of its kind, and not again after', () => {
    expect(layersToMark([POINTS, SOCKETS], [], HALL)).toEqual([POINTS, SOCKETS])
    // A rigging point 30 cm from a symbol is that symbol's; a door there, or a rigging point 2 m off, is not.
    expect(layersToMark([POINTS, SOCKETS], [mark({ points: [[6300, 3000]] })], HALL)).toEqual([SOCKETS])
    expect(layersToMark([POINTS], [mark({ kind: 'door', points: [[6000, 3000]] }), mark({ points: [[8000, 3000]] })], HALL)).toEqual([POINTS])
    // All but one removed on purpose: it stays taken.
    expect(layersToMark([POINTS], [mark({ points: [[10_000, 3000]] })], HALL)).toEqual([])
    // The same half metre on a plan drawn in metres.
    expect(layersToMark([{ ...POINTS, at: [[2, 6]] }], [mark({ points: [[2.3, 6]] })], { metresPerUnit: 1 })).toEqual([])
  })

  it('is said in words, with what a drawing cannot say', () => {
    expect(layerOfferWords(POINTS)).toBe('Add 6 rigging points from RIGGING POINTS')
    expect(layerOfferWords({ ...SOCKETS, at: [[0, 0]] })).toBe('Add 1 power supply from WALL SOCKETS')
    expect(layerOfferNote(POINTS)).toBe('Its layer RIGGING POINTS has 6 symbols on it. Open the plan to add them as rigging points.')
    expect(layerOfferNote({ layer: 'A-DOOR', kind: 'door', at: [[0, 0]] })).toBe('Its layer A-DOOR has 1 symbol on it. Open the plan to add it as a door.')
    expect(layerOfferTaken(POINTS)).toBe('6 rigging points from RIGGING POINTS are on the plan. The drawing says where they are, not how high or what they hold: type those in as you learn them.')
    expect(layerOfferWords({ ...POINTS, layer: 'X'.repeat(80) })).toBe(`Add 6 rigging points from ${'X'.repeat(39)}…`)
  })
})
