import { describe, expect, it } from 'vitest'
import { addedAtPickNote, atPickWhy, notCharged, notChargedNote } from '../src/index.ts'

/** Kit added at the pick list (Colly, 3 December 2026): said in its note, and the office's "not charged" said there too. */
describe('kit added at the pick list', () => {
  it('reads why from the note, until the office says it is not charged', () => {
    expect(addedAtPickNote('  spares ')).toBe('Added at the pick list: spares')
    expect(addedAtPickNote('')).toBe('Added at the pick list')
    expect(atPickWhy('Added at the pick list: spares')).toBe('spares')
    expect(atPickWhy('Added at the pick list')).toBe('')
    expect(atPickWhy('From the quote')).toBeUndefined()
    expect(notChargedNote('Added at the pick list: spares')).toBe('Added at the pick list, not charged: spares')
    expect(notChargedNote('Added at the pick list')).toBe('Added at the pick list, not charged')
    expect(notCharged(notChargedNote('Added at the pick list: spares'))).toBe(true)
    expect(atPickWhy(notChargedNote('Added at the pick list: spares'))).toBeUndefined()
  })
})
