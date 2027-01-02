import { describe, expect, it } from 'vitest'
import { ENTITY_NAMES } from '../src/model.ts'
import { MONEY_ENTITY_NAMES } from '../src/quotes.ts'
import { isKnownEntity, READ_BY } from '../src/read-by.ts'

describe('who is sent each kind of record (ADR 0388)', () => {
  it('says so for every kind, and for nothing that isn’t one', () => {
    expect(Object.keys(READ_BY).sort()).toEqual([...ENTITY_NAMES].sort())
  })

  it('calls money what the feed holds back as money, and nothing else', () => {
    const money = Object.entries(READ_BY)
      .filter(([, who]) => who === 'money')
      .map(([kind]) => kind)
    expect(money.sort()).toEqual([...MONEY_ENTITY_NAMES].sort())
  })

  it('knows a kind by its own name only', () => {
    expect(isKnownEntity('person')).toBe(true)
    for (const not of ['', 'toString', 'constructor', '__proto__', 'Person', 'somethingNew']) expect(isKnownEntity(not), not).toBe(false)
  })
})
