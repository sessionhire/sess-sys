import { describe, expect, it } from 'vitest'
import { keptTyping, keptTypingsOf, TYPING_KEPT_FORMS, TYPING_KEPT_MS, withKeptTyping } from '../src/kept-typing.ts'

/**
 * Typing kept on the device (audit of 1 January 2027, finding 24): whose it is, how long it's kept, and what goes as
 * more is written.
 */
const NOW = Date.UTC(2027, 0, 2, 12)

describe('typing kept on the device', () => {
  it('comes back for the person who typed it, in the form they typed it in', () => {
    // Proves (finding 24): a job's details typed and not saved were gone after Back or the page loading again. Kept,
    // they come back to the same form for the same person.
    const all = withKeptTyping({}, 'job:gala', { name: { typed: 'Winter Gala 2027', was: 'Winter Gala' } }, 'aoife', NOW)
    expect(keptTyping(all, 'job:gala', 'aoife', NOW + 60_000)).toEqual({
      who: 'aoife',
      at: NOW,
      typed: { name: { typed: 'Winter Gala 2027', was: 'Winter Gala' } },
    })
    expect(keptTyping(all, 'job:other', 'aoife', NOW)).toBeUndefined()
  })

  it('is not shown to the next person to sign in on the device, and goes when they type', () => {
    const all = withKeptTyping({}, 'person:new', { firstName: 'Niamh' }, 'aoife', NOW)
    expect(keptTyping(all, 'person:new', 'brian', NOW)).toBeUndefined()
    const after = withKeptTyping(all, 'job:new', { name: 'Site visit' }, 'brian', NOW + 1_000)
    expect(Object.keys(after)).toEqual(['job:new'])
  })

  it('is kept for a day and no longer', () => {
    const all = withKeptTyping({}, 'job:gala', 'x', 'aoife', NOW)
    expect(keptTyping(all, 'job:gala', 'aoife', NOW + TYPING_KEPT_MS - 1)).toBeDefined()
    expect(keptTyping(all, 'job:gala', 'aoife', NOW + TYPING_KEPT_MS)).toBeUndefined()
    // A clock put back doesn't keep it for ever.
    expect(keptTyping(all, 'job:gala', 'aoife', NOW - 3_600_000)).toBeUndefined()
    expect(withKeptTyping(all, 'job:new', 'y', 'aoife', NOW + TYPING_KEPT_MS)).toEqual({ 'job:new': { who: 'aoife', at: NOW + TYPING_KEPT_MS, typed: 'y' } })
  })

  it('is let go once the form is saved or cancelled, leaving the others', () => {
    let all = withKeptTyping({}, 'job:gala', 'x', 'aoife', NOW)
    all = withKeptTyping(all, 'product:mixer', 'y', 'aoife', NOW + 1)
    all = withKeptTyping(all, 'job:gala', undefined, 'aoife', NOW + 2)
    expect(Object.keys(all)).toEqual(['product:mixer'])
  })

  it('keeps only the latest forms', () => {
    let all = {}
    for (let i = 0; i < TYPING_KEPT_FORMS + 5; i++) all = withKeptTyping(all, `job:${i}`, i, 'aoife', NOW + i)
    expect(Object.keys(all)).toHaveLength(TYPING_KEPT_FORMS)
    expect(keptTyping(all, 'job:0', 'aoife', NOW + 100)).toBeUndefined()
    expect(keptTyping(all, `job:${TYPING_KEPT_FORMS + 4}`, 'aoife', NOW + 100)).toBeDefined()
  })

  it('reads anything else on the device as nothing kept', () => {
    expect(keptTypingsOf(null)).toEqual({})
    expect(keptTypingsOf('not json')).toEqual({})
    expect(keptTypingsOf('[1,2]')).toEqual({})
    expect(keptTypingsOf(JSON.stringify({ a: { who: 'aoife', at: NOW, typed: 1 }, b: { at: 'yesterday' }, c: null }))).toEqual({
      a: { who: 'aoife', at: NOW, typed: 1 },
    })
  })
})
