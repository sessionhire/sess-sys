import { describe, expect, it } from 'vitest'
import { asIssued, commandSchemas, issuedRows, neededToIssue, notGiven, otherSide, rowsOf, sheetForCrew, takesTick, ticksThatCount, toTick, type FlyContent, type FlyIssue, type FlySheet, type FlyTick } from '../src/index.ts'

const MAIN: FlyContent = {
  name: 'Main left', design: 'Plot v1', box: 'J', boxes: ['J8', 'J8', 'J12'], splays: [1, 3], frame: 'Hole 7', frameAngle: 2.5, top: 9.2, bottom: 4, weightKg: 245.5,
  points: [{ name: 'Front', loadKg: 140 }, { name: 'Rear', loadKg: null }], note: '',
}
const issue = (sheet: FlyContent, before: FlyIssue | null = null): FlyIssue => ({ ...issuedRows(sheet, before), at: '2027-01-02T10:00:00Z', by: 'aoife', sheet })
const tick = (row: string, version: number, over: Partial<FlyTick> = {}): FlyTick => ({ row, on: true, version, by: 'dara', at: '2027-01-02T12:00:00Z', ...over })
const row = (i: FlyIssue, key: string) => i.rows.find((r) => r.key === key)

describe('a fly sheet', () => {
  it('reads from the frame down, each box with the angle to the one above it, and says what was not given', () => {
    expect(rowsOf(MAIN).map((r) => [r.label, r.what, r.value])).toEqual([
      ['Frame angle', 'Hole 7', '2.5° down'],
      ['Box 1', 'J8', ''],
      ['Box 2', 'J8', '1°'],
      ['Box 3', 'J12', '3°'],
      ['Top height', '', '9.2 m'],
      ['Bottom height', '', '4 m'],
      ['Total weight', '', '245.5 kg'],
      ['Point 1', 'Front', '140 kg'],
      ['Point 2', 'Rear', null],
    ])
    expect(notGiven(MAIN)).toEqual(['point 2'])
    expect(toTick(issue(MAIN))).toBe(6)
  })

  it('has no angles to give for boxes that set their own', () => {
    const a10: FlyContent = { ...MAIN, box: 'A10', boxes: ['A10 Focus', 'A10 Wide'], splays: [] }
    expect(rowsOf(a10).slice(1, 3).map((r) => r.value)).toEqual(['', ''])
    expect(neededToIssue(a10)).toEqual([])
  })

  it('is not one to fly from without its design and every angle, and never takes an angle a box cannot set', () => {
    expect(neededToIssue({ ...MAIN, design: ' ', splays: [null, 3] })).toEqual(['which design it was typed from', 'the angle of box 2'])
    const save = (over: object) => commandSchemas['flySheet.save'].safeParse({ id: 'h', jobId: 'j', ...MAIN, ...over })
    expect(save({ splays: [null, null] }).success).toBe(true)
    expect(save({ splays: [1, 7.5] }).error?.issues[0]?.message).toBe("A J8 joint doesn't set to 7.5°. It sets to 0 to 7° in whole degrees.")
    expect(save({ splays: [1] }).success).toBe(false)
    expect(save({ boxes: ['J8', 'J8', 'V8'] }).success).toBe(false)
  })

  it('says what each new version changed, and keeps the version a line last changed in', () => {
    const one = issue(MAIN)
    const two = issue({ ...MAIN, splays: [1, 4], bottom: null }, one)
    expect(two).toMatchObject({ version: 2, changes: ['Box 3: 4°, was 3°', 'Bottom height: not given, was 4 m'] })
    expect(row(two, 'b3')).toMatchObject({ since: 2, was: '3°' })
    expect(row(two, 'b2')).toMatchObject({ since: 1 })
    const three = issue({ ...MAIN, design: 'Plot v3', splays: [1, 4], bottom: null, boxes: ['J8', 'J8', 'J8'] }, two)
    expect(three.changes).toEqual(['From Plot v3, was Plot v1', 'Box 3: J8, was J12'])
    expect(row(three, 'bottom')).toMatchObject({ since: 2, was: '4 m' })
  })

  it('undoes the line under a box that changed, as its joint is, and says what was added and taken out', () => {
    const one = issue(MAIN)
    const two = issue({ ...MAIN, boxes: ['J8', 'J12', 'J12'] }, one)
    expect(row(two, 'b2')).toMatchObject({ since: 2, was: 'J8' })
    expect(row(two, 'b3')).toMatchObject({ since: 2, was: 'under a J8' })
    const three = issue({ ...MAIN, boxes: ['J8', 'J12'], splays: [1], points: [...MAIN.points, { name: 'Steady', loadKg: 20 }] }, two)
    expect(three.changes).toEqual(['Point 3 added: Steady, 20 kg', 'Box 3 taken out'])
  })

  it('counts a tick only when it was made on what the line says now', () => {
    const one = issue(MAIN)
    const two = issue({ ...MAIN, splays: [1, 4] }, one)
    expect([...ticksThatCount(two, [tick('b2', 1), tick('b3', 1), tick('top', 2, { on: false }), tick('weight', 2)]).keys()]).toEqual(['b2'])
    // From a phone still on version 1: good for a line that is the same, and nothing for one that isn't.
    expect(takesTick(two, undefined, tick('b2', 1))).toBe(true)
    expect(takesTick(two, undefined, tick('b3', 1))).toBe(false)
    // An older press that arrives late doesn't undo a newer one, unless the newer one was on what the line said before.
    expect(takesTick(two, tick('b2', 2), tick('b2', 2, { on: false, at: '2027-01-02T11:00:00Z' }))).toBe(false)
    expect(takesTick(two, tick('b3', 1), tick('b3', 2, { at: '2027-01-02T11:00:00Z' }))).toBe(true)
    expect(takesTick(two, undefined, tick('p1', 2))).toBe(false)
    expect(takesTick(two, undefined, tick('b2', 3))).toBe(false)
  })

  it('is sent to crew as it was issued, and not at all before that', () => {
    const s: FlySheet = { id: 'h', jobId: 'j', ...MAIN, rev: 1, issued: null, ticks: [], opened: [{ personId: 'dara', version: 1, at: '2027-01-02T12:00:00Z' }] }
    expect(sheetForCrew(s)).toBeUndefined()
    const out: FlySheet = { ...s, issued: issue(MAIN) }
    expect(asIssued(out)).toBe(true)
    const typing: FlySheet = { ...out, name: 'Main R', splays: [1, 5] }
    expect(asIssued(typing)).toBe(false)
    expect(sheetForCrew(typing)).toMatchObject({ name: 'Main left', splays: [1, 3], opened: [] })
  })

  it('names the other side', () => {
    expect([otherSide('Main left'), otherSide('MAIN RIGHT'), otherSide('Right outfill'), otherSide('Centre')]).toEqual(['Main right', 'MAIN LEFT', 'Left outfill', 'Centre copy'])
  })
})
