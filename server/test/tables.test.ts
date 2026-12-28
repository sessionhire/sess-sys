import {
  RACE_AFTER_FIRST_MS,
  RACE_COUNT_MS,
  RACE_LIMIT_MS,
  RACE_SAYS_MS,
  SEAT_HELD_MS,
  TABLE_CODE,
  TABLE_SEATS,
  type TableHeard,
  type TableSaid,
} from '@sh/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MOST_TABLES, Tables, type Wire } from '../src/achievements/tables.ts'

/** A device at the far end: what it was told, newest last, and whether it was closed. */
function device() {
  const heard: TableHeard[] = []
  const wire: Wire & { closed: boolean } = { closed: false, send: (text) => void heard.push(JSON.parse(text)), close: () => void (wire.closed = true) }
  const table = () => heard.filter((h): h is TableSaid => h.t === 'table').at(-1)!
  return { wire, heard, table }
}
const key = (n: number) => `device-key-number-${n}`

describe('a table for a hidden game (ADR 0339)', () => {
  let tables: Tables
  beforeEach(() => {
    vi.useFakeTimers()
    tables = new Tables()
  })
  afterEach(() => {
    tables.shut()
    vi.useRealTimers()
  })

  /** Two people at a new table, the first its host. */
  const two = () => {
    const [a, b] = [device(), device()]
    tables.sit(a.wire, { name: 'Aoife B.', key: key(1) })
    const code = a.table().code
    tables.sit(b.wire, { name: 'Cian M.', key: key(2), code })
    return { a, b, code }
  }
  const tell = (d: ReturnType<typeof device>, told: object) => tables.hear(d.wire, JSON.stringify(told))

  it('opens with a four-letter code and seats whoever comes with it', () => {
    // Proves: opening gives a code of the table's letters; joining with it seats a second person; both are told the same table, each their own seat.
    const { a, b, code } = two()
    expect(code).toMatch(TABLE_CODE)
    expect(a.table()).toMatchObject({
      you: 1,
      host: 1,
      state: 'lobby',
      seats: [
        { n: 1, name: 'Aoife B.', here: true },
        { n: 2, name: 'Cian M.', here: true },
      ],
    })
    expect(b.table()).toMatchObject({ you: 2, host: 1 })
  })

  it('turns down a code no table has, a seventh person, and a table too many', () => {
    // Proves: each refusal says why to that device alone and closes it, and changes nothing for anyone seated.
    const stranger = device()
    tables.sit(stranger.wire, { name: 'X', key: key(9), code: 'ZZZZ' })
    expect(stranger.heard).toEqual([{ t: 'no', why: 'gone' }])
    expect(stranger.wire.closed).toBe(true)

    const { code } = two()
    for (let n = 3; n <= TABLE_SEATS; n++) tables.sit(device().wire, { name: `P${n}`, key: key(n), code })
    const seventh = device()
    tables.sit(seventh.wire, { name: 'Late', key: key(7), code })
    expect(seventh.heard).toEqual([{ t: 'no', why: 'full' }])

    for (let n = tables.open; n < MOST_TABLES; n++) tables.sit(device().wire, { name: 'Host', key: key(100 + n) })
    const over = device()
    tables.sit(over.wire, { name: 'Host', key: key(999) })
    expect(over.heard).toEqual([{ t: 'no', why: 'busy' }])
    expect(tables.open).toBe(MOST_TABLES)
  })

  it('lets only the host start, and only with someone to race', () => {
    // Proves: a guest's Start is ignored; a host alone can't start; the host with company gets a count-in with a venue everyone is given.
    const alone = device()
    tables.sit(alone.wire, { name: 'Solo', key: key(50) })
    tell(alone, { t: 'start' })
    expect(alone.table().state).toBe('lobby')

    const { a, b } = two()
    tell(b, { t: 'start' })
    expect(a.table().state).toBe('lobby')
    tell(a, { t: 'start' })
    expect(a.table()).toMatchObject({ state: 'count', race: { no: 1, level: 1, startsIn: RACE_COUNT_MS } })
    expect(b.table().race!.seed).toBe(a.table().race!.seed)
    vi.advanceTimersByTime(RACE_COUNT_MS)
    expect(b.table().state).toBe('race')
  })

  it('passes on where each runner is, and times them by its own clock', () => {
    // Proves: a position reaches the others on the next tick and isn't sent again unmoved; the first on stage gives the rest twenty
    // seconds; places are by time, the winner's win is counted, and a "done" too soon to be true is ignored.
    const { a, b } = two()
    tell(a, { t: 'start' })
    vi.advanceTimersByTime(RACE_COUNT_MS)
    tell(a, { t: 'done' })
    expect(a.table().state).toBe('race')

    tell(a, { t: 'at', x: 12.345, y: 9, f: 3 })
    vi.advanceTimersByTime(RACE_SAYS_MS)
    expect(b.heard.at(-1)).toEqual({ t: 'at', a: [[1, 12.35, 9, 3]] })
    const told = b.heard.length
    vi.advanceTimersByTime(RACE_SAYS_MS * 4)
    expect(b.heard).toHaveLength(told)

    vi.advanceTimersByTime(20_000)
    tell(b, { t: 'done' })
    expect(a.table()).toMatchObject({ state: 'race', race: { endsIn: RACE_AFTER_FIRST_MS } })
    vi.advanceTimersByTime(3_000)
    tell(a, { t: 'done' })
    const over = a.table()
    expect(over.state).toBe('result')
    expect(over.places).toEqual([
      { n: 2, ms: RACE_SAYS_MS * 5 + 20_000, metres: 0 },
      { n: 1, ms: RACE_SAYS_MS * 5 + 23_000, metres: 12 },
    ])
    expect(over.seats.map((s) => s.wins)).toEqual([0, 1])
  })

  it('opens the doors on whoever is still running, placed by how far they got', () => {
    // Proves: with nobody on stage the race ends at its limit; the one who got furthest is first and wins, wherever a fall left them; the next race is a harder venue.
    const { a, b } = two()
    tell(a, { t: 'start' })
    vi.advanceTimersByTime(RACE_COUNT_MS)
    tell(a, { t: 'at', x: 30, y: 9, f: 1 })
    tell(b, { t: 'at', x: 44.4, y: 9, f: 1 })
    // A fall takes b back to a lamp: their place is how far they got.
    tell(b, { t: 'at', x: 20, y: 9, f: 1 })
    vi.advanceTimersByTime(RACE_LIMIT_MS)
    expect(a.table().places).toEqual([
      { n: 2, metres: 44 },
      { n: 1, metres: 30 },
    ])
    expect(a.table().seats.map((s) => s.wins)).toEqual([0, 1])
    tell(a, { t: 'start' })
    expect(a.table()).toMatchObject({ state: 'count', race: { no: 2, level: 2 } })
  })

  it('holds a seat for a device that dropped off, and gives it back to the same key', () => {
    // Proves: a closed connection shows as away and keeps its seat and wins; the same key sits back in it; a minute away gives it up,
    // the next person becomes host, and the table shuts with its last seat.
    const { a, b, code } = two()
    tables.gone(a.wire)
    expect(b.table()).toMatchObject({
      host: 2,
      seats: [
        { n: 1, here: false },
        { n: 2, here: true },
      ],
    })
    const back = device()
    tables.sit(back.wire, { name: 'Aoife B.', key: key(1), code })
    expect(back.table()).toMatchObject({ you: 1, host: 1, seats: [{ n: 1, here: true }, { n: 2 }] })

    tables.gone(back.wire)
    vi.advanceTimersByTime(SEAT_HELD_MS)
    expect(b.table().seats).toMatchObject([{ n: 2, name: 'Cian M.' }])
    tell(b, { t: 'leave' })
    expect(tables.open).toBe(0)
  })

  it("ends a race nobody is left running, and ignores what isn't a table's message", () => {
    // Proves: junk and a flood change nothing; when the only runner still going drops off, the race is called.
    const { a, b } = two()
    tables.hear(a.wire, 'not json')
    tell(a, { t: 'at', x: 'far', y: 0, f: 0 })
    tell(a, { t: 'start' })
    vi.advanceTimersByTime(RACE_COUNT_MS + 6_000)
    for (let i = 0; i < 100; i++) tell(a, { t: 'at', x: i, y: 9, f: 1 })
    vi.advanceTimersByTime(RACE_SAYS_MS)
    expect((b.heard.at(-1) as { a: number[][] }).a[0]![1]).toBeLessThan(30)
    vi.advanceTimersByTime(1_000)
    tell(a, { t: 'done' })
    tables.gone(b.wire)
    expect(a.table().state).toBe('result')
    expect(a.table().places![0]).toMatchObject({ n: 1 })
  })
})
