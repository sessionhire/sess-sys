import { describe, expect, it } from 'vitest'
import { foldProblems, quoteChanges, type Problem, type QuoteLine } from '../src/index.ts'

/** The list of changes that weren't done, as one entry a thing and with a quote's changes said (audit, 1 January 2027). */

const GONE = 'Version 1 has gone to the client, so it stays as it was. Start a new version to change it.'
const turnedDown = (id: string, name: string, args: Record<string, unknown>, message = GONE, minute = 0): Problem => ({
  mutation: { id, name, args, createdAt: `2027-01-02T10:${String(minute).padStart(2, '0')}:00Z` } as Problem['mutation'],
  reason: { code: 'conflict', message },
  at: `2027-01-02T10:30:00Z`,
})

describe('changes turned down, folded as a person reads them', () => {
  it('makes one entry of every save of the same quote turned down for the same reason', () => {
    const saves = Array.from({ length: 8 }, (_, i) => turnedDown(`m${i}`, 'quote.save', { id: 'q1', projectId: 'j1', notes: `typed ${i}` }, GONE, i))
    const [only, ...rest] = foldProblems(saves)
    expect(rest).toEqual([])
    // The last save is the one that holds everything typed; the first says when it began; all eight go when it is dismissed.
    expect(only!.newest.mutation.id).toBe('m7')
    expect(only!.oldest.mutation.id).toBe('m0')
    expect(only!.ids).toEqual(['m0', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'])
  })

  it('keeps apart another record, another change to the same record, and another reason', () => {
    const list = [
      turnedDown('a', 'quote.save', { id: 'q1' }),
      turnedDown('b', 'quote.save', { id: 'q2' }),
      turnedDown('c', 'quote.sent', { id: 'q1' }),
      turnedDown('d', 'quote.save', { id: 'q1' }, 'Somebody else changed this quote.'),
      turnedDown('e', 'quote.save', { id: 'q1' }),
    ]
    // Each sits where its newest change does: q1's first reason was turned down again last.
    expect(foldProblems(list).map((f) => f.ids)).toEqual([['b'], ['c'], ['d'], ['a', 'e']])
  })

  it('never folds changes with no record of their own: two votes are two', () => {
    const list = [turnedDown('a', 'purchase.vote', { requestId: 'r1', vote: true }), turnedDown('b', 'purchase.vote', { requestId: 'r1', vote: true })]
    expect(foldProblems(list).map((f) => f.ids)).toEqual([['a'], ['b']])
  })
})

const line = (id: string, what: string, more: Partial<QuoteLine> = {}): QuoteLine => ({ id, kind: 'kit', what, ref: null, group: 'Audio', qty: 1, days: 1, unitCents: 5_00, vat: '23', ...more }) as QuoteLine

describe('what a save of a quote would have changed', () => {
  const stands = {
    lines: [line('l1', 'Shure SM58', { qty: 4 }), line('l2', 'Van and driver', { per: 'once', unitCents: 150_00 }), line('l3', 'Crew travel', { extra: 'travel' as never, unitCents: 80_00 })],
    discountPct: 10,
    notes: 'Prices hold for 30 days.',
    validDays: 30,
    depositPct: null,
    agreedCents: null,
  }

  it('says the lines added, changed and taken off, and the figures, each with what it was', () => {
    const sent = {
      id: 'q1',
      lines: [line('l1', 'Shure SM58', { qty: 6 }), line('l4', 'd&b Y10P', { qty: 2, days: 3, unitCents: 45_00 }), line('l3', 'Crew travel', { extra: 'travel' as never, unitCents: 95_00 })],
      discountPct: 15,
      agreedCents: 2_000_00,
      depositPct: 25,
      validDays: 14,
      notes: 'Prices hold for 14 days.',
    }
    expect(quoteChanges(sent, stands)).toEqual([
      'Added d&b Y10P: 2 × €45.00 a day × 3 days',
      'Changed Shure SM58: 6 × €5.00 a day × 1 day (was 4 × €5.00 a day × 1 day)',
      'Took off Van and driver',
      'Discount 15% (was 10%)',
      'Agreed price €2,000.00 (was none)',
      'Deposit 25% (was none)',
      'Prices hold for 14 days (was 30 days)',
      'Notes:\nPrices hold for 14 days.',
    ])
  })

  it('says nothing for a save that changed nothing a person typed: a line moved, or one the quote works out', () => {
    const sent = { id: 'q1', lines: [stands.lines[1]!, stands.lines[0]!, { ...stands.lines[2]!, unitCents: 120_00 }], discountPct: 10, agreedCents: null, notes: stands.notes, validDays: 30, depositPct: null }
    expect(quoteChanges(sent, stands)).toEqual([])
  })

  it('names a renamed line by both names, and a changed VAT rate', () => {
    const sent = { lines: [line('l1', 'Shure SM58 (wired)', { qty: 4, vat: '13.5' }), stands.lines[1]!, stands.lines[2]!] }
    expect(quoteChanges(sent, stands)).toEqual(['Changed Shure SM58 (wired): 4 × €5.00 a day × 1 day, VAT 13.5% (was Shure SM58: 4 × €5.00 a day × 1 day, VAT 23%)'])
  })

  it('says a package once, not each thing in it', () => {
    const sent = { lines: [...stands.lines, line('p1', 'Vocal package', { unitCents: 60_00 }), line('p1a', 'Shure SM58', { under: 'p1', qty: 4 }), line('p1b', 'Mic stand', { under: 'p1', qty: 4 })] }
    expect(quoteChanges(sent, stands)).toEqual(['Added Vocal package: 1 × €60.00 a day × 1 day'])
    // Taken off again, the same: one line says it.
    expect(quoteChanges({ lines: stands.lines }, { ...stands, lines: sent.lines })).toEqual(['Took off Vocal package'])
  })

  it('lists every line as added when no quote stands, and counts past the first forty', () => {
    const many = Array.from({ length: 45 }, (_, i) => line(`n${i}`, `Thing ${i}`))
    const said = quoteChanges({ lines: many, discountPct: 0 }, undefined)
    expect(said).toHaveLength(41)
    expect(said[0]).toBe('Added Thing 0: 1 × €5.00 a day × 1 day')
    expect(said[40]).toBe('And 5 more.')
  })

  it('reads a save it cannot make sense of as having nothing to say', () => {
    expect(quoteChanges({ lines: 'none', notes: 7 }, stands)).toEqual([])
    expect(quoteChanges({}, undefined)).toEqual([])
  })
})
