import { describe, expect, it } from 'vitest'
import { commandSchemas, type Mutation } from '../src/commands.ts'
import { venueLayoutView } from '../src/sync/venue-layout-view.ts'
import { onPlan, type PlanSettings } from '../src/venue-marks.ts'
import type { SpeakerArray } from '../src/pa-arrays.ts'
import { arraysToPlace, hangingWeight, laidOut, layoutFacts, nextLayoutName, ONLY_A_SCREEN, ONLY_A_SPEAKER, ONLY_SEATS_RISE, riseOf, roomsOf, sizeOf, type LayoutItem } from '../src/venue-layout.ts'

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

  it("says a screen's panels are the least it weighs, and never all of it (ADR 0368)", () => {
    const screen = (i: Partial<LayoutItem> = {}) => item({ hung: true, up: 4, panelsKg: 672, ...i })
    expect(layoutFacts(screen())).toEqual(['6 m by 3.5 m', 'hung, 4 m up', 'at least 672 kg, its panels alone'])
    expect(layoutFacts(screen({ weightKg: 672 }))).toContain('at least 672 kg, its panels alone')
    expect(layoutFacts(screen({ weightKg: 760 }))).toEqual(['6 m by 3.5 m', 'hung, 4 m up', '760 kg'])
    // Standing too: what holds it up isn't in its panels.
    expect(layoutFacts(screen({ hung: false, up: 0 }))).toEqual(['6 m by 3.5 m', 'at least 672 kg, its panels alone'])
    expect(hangingWeight(screen())).toEqual({ kg: 672, panelsAlone: true })
    expect(hangingWeight(screen({ panelsKg: null }))).toEqual({ kg: null, panelsAlone: false })
    // Only a screen has panels, and the figure is whole kilos.
    const save = commandSchemas['layoutItem.save']
    expect(save.safeParse(screen()).success).toBe(true)
    expect(save.safeParse(item({ kind: 'truss', cols: null, rows: null, panelsKg: 672 })).error?.issues[0]?.message).toBe(ONLY_A_SCREEN)
    expect(save.safeParse(screen({ panelsKg: 0 })).success).toBe(false)
    // While a save waits to be sent, one that says nothing of the panels leaves them as they were.
    const { panelsKg: _, ...older } = screen({ weightKg: null, note: 'Upstage' })
    expect(venueLayoutView({ layoutItem: { i1: screen() } }, [sent('layoutItem.save', older)], 0).of('j1')[0]).toMatchObject({ note: 'Upstage', panelsKg: 672, pending: true })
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

/** A speaker that is a line array (ADR 0343): its size is its boxes', and only what its maker allows is kept. */
describe('a block of seats that rises towards the back', () => {
  const seats = item({ kind: 'seats', name: 'Stalls', width: 20, height: 0.9, depth: 27, up: 0, cols: null, rows: null })
  it('says so, is drawn up to its back row, and is flat until someone says', () => {
    expect(layoutFacts(seats)).toEqual(['20 m by 27 m'])
    expect(layoutFacts({ ...seats, rise: 0 })).toEqual(['20 m by 27 m'])
    expect(layoutFacts({ ...seats, rise: 5.4 })).toEqual(['20 m by 27 m, the back row 5.4 m higher than the front'])
    expect(laidOut(HALL, seats)).toMatchObject({ h: 0.9 })
    expect(laidOut(HALL, seats)).not.toHaveProperty('rise')
    // What's drawn says the rise, and is as high as the top of its back row.
    expect(laidOut(HALL, { ...seats, rise: 5.4 })).toMatchObject({ rise: 5.4, h: expect.closeTo(6.3, 9), w: 20, d: 27, up: 0 })
    expect(riseOf({ ...seats, rise: 5.4 })).toBe(5.4)
    // Kept with anything else, by an app that didn't know better, it's nothing.
    expect(riseOf(item({ rise: 2 }))).toBe(0)
    expect(laidOut(HALL, item({ rise: 2 }))).toMatchObject({ h: 3.5 })
  })

  it('is a number of metres, and only a block of seats has one', () => {
    const save = commandSchemas['layoutItem.save']
    expect(save.safeParse({ ...seats, rise: 5.4 }).success).toBe(true)
    expect(save.safeParse({ ...seats, rise: 0 }).success).toBe(true)
    // Left out by an app from before seats could rise.
    expect(save.safeParse(seats).data).not.toHaveProperty('rise')
    expect(save.safeParse({ ...seats, rise: -1 }).error?.issues[0]?.message).toBe('How much higher the back row is is a number of metres up to 50.')
    expect(save.safeParse({ ...seats, rise: 51 }).success).toBe(false)
    expect(save.safeParse({ ...seats, rise: 'steep' }).success).toBe(false)
    expect(save.safeParse(item({ rise: 2 })).error?.issues[0]?.message).toBe(ONLY_SEATS_RISE)
    // Nothing is no rise, whatever it's on.
    expect(save.safeParse(item({ rise: 0 })).success).toBe(true)
  })

  it('is left as it was, while it waits, by a save that says nothing of it', () => {
    const kept = { layoutItem: { i1: { ...seats, rise: 5.4 } } }
    const { rise: _, ...before } = { ...seats, rise: 0, name: 'Stalls, moved' }
    expect(venueLayoutView(kept, [sent('layoutItem.save', before)], 0).of('j1')[0]).toMatchObject({ name: 'Stalls, moved', rise: 5.4, pending: true })
    expect(venueLayoutView(kept, [sent('layoutItem.save', { ...seats, rise: 1 })], 0).of('j1')[0]!.rise).toBe(1)
    expect(venueLayoutView(kept, [sent('layoutItem.save', { ...seats, rise: 0 })], 0).of('j1')[0]!.rise).toBe(0)
    // Made something else, it has none.
    expect(venueLayoutView(kept, [sent('layoutItem.save', { ...before, kind: 'deck' })], 0).of('j1')[0]!.rise).toBe(0)
  })
})

describe('a speaker that is a line array', () => {
  const j = (more: Partial<SpeakerArray> = {}): SpeakerArray => ({ box: 'J', boxes: ['J8', 'J8', 'J8', 'J12'], splays: [0, 0, 0], tilt: 0, ...more })
  // Typed sizes that are wrong on purpose: an array's own are what count.
  const hang = (more: Partial<LayoutItem> = {}) => item({ kind: 'speaker', name: 'Left hang', hung: true, up: 5, width: 9, height: 9, depth: 9, cols: null, rows: null, array: j(), ...more })
  const save = (i: object) => commandSchemas['layoutItem.save'].safeParse(i)
  const said = (i: object) => {
    const r = save(i)
    return r.success ? [] : r.error.issues.map((x) => x.message)
  }

  it('is the size its boxes make it, whatever was typed, and is drawn a cabinet at a time', () => {
    // Four J cabinets straight down: 4 × 0.36 m, as wide and as deep as one.
    const o = laidOut(HALL, hang())
    expect(o.w).toBeCloseTo(1.1, 9)
    expect(o.h).toBeCloseTo(1.44, 9)
    expect(o.d).toBeCloseTo(0.57, 9)
    expect(sizeOf(hang())).toEqual({ width: o.w, height: o.h, depth: o.d })
    // The frame it hangs from, then each box from the top down.
    expect(o.parts!.map((p) => !!p.frame)).toEqual([true, false, false, false, false])
    expect(o.parts!.slice(1).map((p) => p.up)).toEqual([1.26, 0.9, 0.54, 0.18].map((n) => expect.closeTo(n, 9)))
    // Stood on the ground it has no frame over it.
    expect(laidOut(HALL, hang({ hung: false, up: 0 })).parts).toHaveLength(4)
    // Anything else is as typed and has no cabinets, and so is an array kept on what isn't a speaker.
    expect(laidOut(HALL, item()).parts).toBeUndefined()
    expect(laidOut(HALL, item({ array: j() }))).toMatchObject({ w: 6, h: 3.5 })
    expect(laidOut(HALL, item({ array: j() })).parts).toBeUndefined()
  })

  it('says its boxes to everyone, and how they are set only to whoever lays it out', () => {
    // Hung, the height typed is its top's: its lowest point is 5 m up, and it is 1.44 m top to bottom.
    expect(layoutFacts(hang())).toEqual(['3 J8 and 1 J12', '1.1 m wide, 1.44 m high, 0.57 m deep', 'hung, top 6.44 m up', 'weight not known'])
    expect(layoutFacts(hang({ weightKg: 305, array: j({ splays: [0, 1, 2], tilt: 2 }) }), { angles: true })).toEqual([
      '3 J8 and 1 J12',
      'top box aims 2° down',
      'angles from the top 0, 1, 2°',
      expect.stringMatching(/^1\.1 m wide, 1\.\d+ m high, 0\.\d+ m deep$/),
      expect.stringMatching(/^hung, top 6\.\d+ m up, lowest point 5 m up$/),
      '305 kg',
    ])
    expect(layoutFacts(hang({ hung: false, up: 0, array: j({ tilt: 3 }) }), { angles: true })).toEqual(
      expect.arrayContaining(['bottom box aims 3° up', 'angles from the top 0, 0, 0°']),
    )
    // A page crew read keeps to the boxes.
    expect(layoutFacts(hang({ array: j({ splays: [0, 1, 2], tilt: 2 }) })).join(' ')).not.toMatch(/aims|angle/)
  })

  it('is kept only as its maker says it can be', () => {
    expect(said(hang())).toEqual([])
    expect(said(hang({ array: null }))).toEqual([])
    // An app from before there were arrays says nothing of one.
    const { array: _, ...before } = hang()
    expect(save(before).success).toBe(true)
    expect(said(hang({ kind: 'truss' }))).toEqual([ONLY_A_SPEAKER])
    // A joint sets to what the box has, and there is one between each two boxes.
    expect(said(hang({ array: j({ splays: [0, 9, 0] }) }))).toEqual(["A J8 joint doesn't set to 9°. It sets to 0 to 7° in whole degrees."])
    expect(said(hang({ array: j({ splays: [0, 0] }) }))).toEqual(['4 boxes have 3 joints between them, and 2 angles were given.'])
    expect(said(hang({ array: j({ boxes: ['J8', 'V8'], splays: [0] }) }))).toEqual(["V8 isn't one of J8 or J12."])
    // More may hang than may stand: seven J are an array in the air and not a stack on the ground.
    const seven = j({ boxes: Array<string>(7).fill('J8'), splays: Array<number>(6).fill(0) })
    expect(said(hang({ array: seven }))).toEqual([])
    expect(said(hang({ hung: false, array: seven }))).toEqual(['Up to 6 J8 or J12 stand in a stack on the J Flying frame. Hang it, or take some out.'])
    // A stack's bottom box sits at what its frame sets to.
    expect(said(hang({ hung: false, array: j({ tilt: 3 }) }))).toEqual([])
    expect(said(hang({ hung: false, array: j({ tilt: 2 }) }))).toEqual(['On the J Flying frame the bottom box sits 3° down, level or 3° up.'])
    expect(said(hang({ array: j({ tilt: 60 }) }))).toEqual(['How far it tilts is a number of degrees, from 45 down to 45 up.'])
  })

  it('is left as it was, while it waits, by a save that says nothing of it', () => {
    const entities = { layoutItem: { i1: hang() } }
    const { array: _, ...before } = hang({ name: 'Stage left' })
    const after = (args: object) => venueLayoutView(entities, [sent('layoutItem.save', args)], 0).of('j1')[0]!
    expect(after(before)).toMatchObject({ name: 'Stage left', array: j(), pending: true })
    expect(after({ ...before, array: null }).array).toBeNull()
    // No longer a speaker, it has no boxes.
    expect(after({ ...before, kind: 'other' }).array).toBeNull()
    expect(after(item({ id: 'i9' })).array ?? null).toBeNull()
  })

  it("offers the quote's boxes that aren't placed yet, by the names the stock list gives them", () => {
    const array = (boxes: string[], box: SpeakerArray['box'] = 'J') => ({ kind: 'speaker' as const, array: { box, boxes, splays: [], tilt: 0 } })
    const quote = [
      { name: 'D&B J series J 8', qty: 12 },
      { name: 'D&B J series J12', qty: 4 },
      // Named for the family and not one of its boxes.
      { name: 'D&B J-SUB', qty: 6 },
      { name: 'D&B J Flying frame', qty: 2 },
      { name: 'Shure SM58', qty: 8 },
    ]
    // A left and a right: the first starts as one side, J8 over J12.
    expect(arraysToPlace(quote, [])).toEqual([
      {
        box: 'J',
        left: '12 J8 and 4 J12',
        others: false,
        start: [...Array<string>(6).fill('J8'), 'J12', 'J12'],
        why: "It starts as half of the quote's 12 J8 and 4 J12, as one side of a left and a right. Change how many if that isn't it.",
      },
    ])
    // With one side up, the rest is the other.
    const side = array([...Array<string>(6).fill('J8'), 'J12', 'J12'])
    expect(arraysToPlace(quote, [side])).toEqual([{ box: 'J', left: '6 J8 and 2 J12', others: true, start: [...Array<string>(6).fill('J8'), 'J12', 'J12'], why: '' }])
    expect(arraysToPlace(quote, [side, side])).toEqual([])
    // More placed than quoted asks for nothing, and one placed as the other kind still comes off the count.
    expect(arraysToPlace(quote, [side, side, side])).toEqual([])
    expect(arraysToPlace([{ name: 'D&B J series J 8', qty: 4 }], [array(['J12', 'J12', 'J12'])])).toMatchObject([{ left: '1 J8', others: true, start: ['J8'] }])
    // Another family's array, or something that isn't a speaker, takes none of them.
    expect(arraysToPlace(quote, [array(['V8', 'V8'], 'V'), { ...side, kind: 'truss' }])[0]).toMatchObject({ left: '12 J8 and 4 J12', others: false })
    // An odd count isn't halved, and one box is one box.
    expect(arraysToPlace([{ name: 'D&B Y8', qty: 5 }], [])).toMatchObject([{ box: 'Y', left: '5 Y8', start: Array<string>(5).fill('Y8'), why: '' }])
    // No more than may hang in one array.
    expect(arraysToPlace([{ name: 'D&B V Series V8', qty: 60 }], [])).toMatchObject([
      { box: 'V', start: Array<string>(24).fill('V8'), why: "It starts with 24, the most that hang in one array here, of the quote's 60 V8." },
    ])
    // A name that doesn't say which of the family it is.
    expect(arraysToPlace([{ name: "L'acoustics a10 Speaker", qty: 6 }], [])).toEqual([
      {
        box: 'A10',
        left: '6 A10',
        others: false,
        start: ['A10 Focus', 'A10 Focus', 'A10 Focus'],
        why: "It starts as half of the quote's 6 A10, as one side of a left and a right. Change how many if that isn't it. The quote doesn't say which are A10 Focus and which A10 Wide: set that here.",
      },
    ])
    expect(arraysToPlace([{ name: "L'acoustics a10 Speaker", qty: 6 }], [array(['A10 Wide', 'A10 Focus', 'A10 Focus'], 'A10')])).toMatchObject([{ left: '3 A10', others: true }])
    expect(arraysToPlace([], [side])).toEqual([])
  })
})
