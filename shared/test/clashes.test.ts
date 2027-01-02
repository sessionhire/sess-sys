import { describe, expect, it } from 'vitest'
import { boxesOf, clashesIn, clashLine, nowTold, sameValue, stillTyped, touch, typedInto, type Touches } from '../src/index.ts'

const was = { name: 'Vicar Street', address: '58 Thomas St', notes: 'Load in from the lane' }
type Venue = typeof was
/** A form on the record with those boxes typed in, as a person does it: one after another. */
const typing = (record: Venue, ...typed: Partial<Venue>[]) => typed.reduce<Touches<Venue>>((t, some) => touch(record, t, { ...boxesOf(record, t), ...some }), {})

describe('a form, while somebody else changes the record under it', () => {
  it('follows them in a box left alone, and keeps what was typed in the rest', () => {
    const touches = typing(was, { notes: 'Load in from the lane. Mind the kerb' })
    const now = { ...was, address: '58–59 Thomas Street' }
    expect(boxesOf(now, touches)).toEqual({ name: 'Vicar Street', address: '58–59 Thomas Street', notes: 'Load in from the lane. Mind the kerb' })
    expect(clashesIn(touches, now)).toEqual([])
  })

  it('says which box they both changed, once', () => {
    let touches = typing(was, { name: 'Vicar St' }, { notes: 'Mine' })
    const now = { ...was, notes: 'Theirs' }
    expect(clashesIn(touches, now)).toEqual(['notes'])
    // Told of theirs, saving again goes ahead with what was typed.
    touches = nowTold(touches, ['notes'], now)
    expect(boxesOf(now, touches)).toEqual({ ...was, name: 'Vicar St', notes: 'Mine' })
    expect(clashesIn(touches, now)).toEqual([])
    // Typing on after being told isn't asked about again either.
    expect(clashesIn(touch(now, touches, { ...boxesOf(now, touches), notes: 'Mine, and more' }), now)).toEqual([])
    // Changed again since: that is news too, even back to what it was before either of them.
    expect(clashesIn(touches, { ...now, notes: 'Theirs, again' })).toEqual(['notes'])
    expect(clashesIn(touches, was)).toEqual(['notes'])
  })

  it('has no clash when they both typed the same, or when the other change was put back', () => {
    const touches = typing(was, { notes: 'Doors at 7' })
    expect(clashesIn(touches, { ...was, notes: 'Doors at 7 ' })).toEqual([])
    expect(clashesIn(touches, was)).toEqual([])
  })

  it('begins on what the box said when it was first typed in, not when the form opened', () => {
    // Their address had arrived before a word was typed in the box, so the person was looking at it.
    const theirs = { ...was, address: '58–59 Thomas Street' }
    const touches = touch(theirs, typing(was, { notes: 'Mine' }), { ...theirs, notes: 'Mine', address: '58–59 Thomas Street, D08' })
    expect(clashesIn(touches, theirs)).toEqual([])
  })

  it('leaves a box alone again once it says what the record does, but never while someone is part way through a word', () => {
    expect(typing(was, { notes: 'Load in' }, { notes: was.notes })).toEqual({})
    expect(boxesOf(was, typing(was, { name: 'Vicar Street ' })).name).toBe('Vicar Street ')
    // Typed back to what it said before somebody else changed it: still theirs to be told of, and not swapped under the cursor.
    const now = { ...was, notes: 'Theirs' }
    const touches = touch(now, typing(was, { notes: 'Mine' }), { ...was, notes: was.notes })
    expect(boxesOf(now, touches).notes).toBe(was.notes)
    expect(clashesIn(touches, now)).toEqual(['notes'])
  })

  it('reads a list or a record in one box by what is in it', () => {
    const record = { skills: ['Audio'], hire: { how: 'delivery', on: null as string | null } }
    expect(touch(record, {}, { skills: ['Audio'], hire: { how: 'delivery', on: null } })).toEqual({})
    const touches = touch(record, {}, { ...record, skills: ['Audio', 'Rigging'] })
    expect(clashesIn(touches, { ...record, skills: ['Audio', 'Lighting'] })).toEqual(['skills'])
  })
})

describe('typing kept from before, as the form opens on it again', () => {
  it('keeps the boxes that still differ, with what the record said as the typing began', () => {
    // Proves (audit of 1 January 2027, finding 24): typing kept on the device and read back (as text, so through JSON)
    // opens in the form it was typed in, and a box somebody else changed meanwhile is still said first.
    const left = JSON.parse(JSON.stringify(typing(was, { name: 'Vicar St', notes: 'Use the lane' }))) as Touches<Venue>
    const now = { ...was, notes: 'Load in from Vicar Street' }
    const touches = stillTyped(now, left)
    expect(boxesOf(now, touches)).toEqual({ name: 'Vicar St', address: '58 Thomas St', notes: 'Use the lane' })
    expect(clashesIn(touches, now)).toEqual(['notes'])
  })

  it('lets a box follow the record again once the record says the same, and drops one the form no longer has', () => {
    const left = { ...typing(was, { name: 'Vicar St', notes: 'Use the lane' }), capacity: { typed: '1,500', was: '' } } as Touches<Venue>
    const saved = { ...was, name: 'Vicar St' }
    expect(Object.keys(stillTyped(saved, left))).toEqual(['notes'])
    expect(stillTyped({ ...saved, notes: 'Use the lane' }, left)).toEqual({})
    // Anything on the device that isn't typing is nothing typed.
    expect(stillTyped(was, { name: 'Vicar St' } as unknown as Touches<Venue>)).toEqual({})
  })
})

describe('whether two values are the same', () => {
  it('reads nothing said alike, however it is kept', () => {
    for (const nothing of [undefined, null, '', '  ', [], {}, { name: '', phone: null }]) expect(sameValue(nothing, undefined)).toBe(true)
    // Off and none are said.
    expect(sameValue(false, undefined)).toBe(false)
    expect(sameValue(0, null)).toBe(false)
  })

  it('reads a record alike whatever order its keys are in, and a list by its order', () => {
    expect(sameValue({ a: 1, b: { c: 'x', d: null } }, { b: { c: 'x' }, a: 1 })).toBe(true)
    expect(sameValue(['a', 'b'], ['b', 'a'])).toBe(false)
  })
})

describe('what a form says when someone else changed it too', () => {
  it('says what they changed it to, and how to use yours', () => {
    expect(clashLine('venue.upsert', ['notes'], { ...was, notes: 'Load in from\nthe front' })).toBe(
      'Someone changed the notes to “Load in from the front” while you had this open. What you typed is still here: save again to use yours instead.',
    )
  })

  it('says a day as the app writes days, a time or an amount as the box has it, and nothing of an id', () => {
    const now = { start: '2027-03-05', callTime: '08:00', needed: '3', rate: '1,250.50', venueId: 'v1' }
    expect(clashLine('call.update', ['start'], now)).toMatch(/^Someone changed the first day to Fri 5 Mar( 2027)? while/)
    expect(clashLine('call.update', ['callTime'], now)).toMatch(/^Someone changed the call time to 08:00 while/)
    expect(clashLine('call.update', ['needed'], now)).toMatch(/^Someone changed the number needed to 3 while/)
    // A box called something else on the form than in the command.
    expect(clashLine('call.update', ['rate'], now, { as: { rate: 'dayRateCents' } })).toMatch(/^Someone changed the rate to €1,250.50 while/)
    expect(clashLine('phase.update', ['venueId'], now)).toMatch(/^Someone changed the venue while/)
    // The form knows who that is.
    expect(clashLine('phase.update', ['venueId'], now, { says: { venueId: () => 'Vicar Street' } })).toMatch(/^Someone changed the venue to Vicar Street while/)
  })

  it('says one that was emptied, and more than one together', () => {
    const now = { name: 'Vicar Street Live', address: '', notes: 'x'.repeat(200) }
    expect(clashLine('venue.upsert', ['address'], now)).toMatch(/^Someone cleared the address while/)
    expect(clashLine('venue.upsert', ['name', 'address', 'notes'], now)).toMatch(/^Someone changed the name to “Vicar Street Live” and the notes to “x{60}…” and cleared the address while/)
  })
})

describe('what was typed into a change that was turned down', () => {
  it('gives back every piece under what its form calls it', () => {
    expect(typedInto('project.update', { id: 'p1', notes: 'Doors at 7', officeNotes: 'PO to come' })).toEqual([
      { label: 'Notes', text: 'Doors at 7' },
      { label: 'Office notes', text: 'PO to come' },
    ])
    expect(typedInto('call.update', { details: 'Black clothes' })).toEqual([{ label: 'Details for crew', text: 'Black clothes' }])
    expect(typedInto('purchase.update', { details: 'Six of them' })).toEqual([{ label: 'Details', text: 'Six of them' }])
    expect(typedInto('fault.report', { note: 'Screen cracked' })).toEqual([{ label: 'Note', text: 'Screen cracked' }])
    // Picked from a list, so there is nothing to copy.
    expect(typedInto('person.role', { role: 'office' })).toEqual([])
  })
})
