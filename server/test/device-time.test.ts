import { commandSchemas, newId, type CommandInput, type CommandName, type MutationResult } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { pgliteDb } from '../src/db.ts'
import { CHOSEN_TIMES, CLOCK_SLACK_MS, clockBehind, DEVICE_TIMES, onServerClock } from '../src/device-time.ts'

/**
 * A phone with the wrong time (audit, 1 January 2027). Whether an item is out is decided by whichever scan is latest,
 * and each scan carried the time on the phone that made it, kept as sent: a phone an hour fast made a scan that no
 * later check-in could follow, and one an hour slow made a scan that never counted. A push says when the phone sent it,
 * by the same clock, so the server knows how far that clock is off and keeps each time on its own; and it keeps none
 * later than its own now, whatever it is told.
 */

let cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn()
  cleanup = []
})

async function server() {
  const db = await pgliteDb()
  const app = await buildApp({ db })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  return { app, db }
}

/** A push from a device whose clock reads `clock` as it sends; no clock, and it doesn't say when it sent, as an older app doesn't. */
async function push<N extends CommandName>(app: FastifyInstance, name: N, args: CommandInput<N>, clock?: Date): Promise<MutationResult> {
  const at = (clock ?? new Date()).toISOString()
  const res = await app.inject({
    method: 'POST',
    url: '/api/sync/push',
    payload: { clientId: 'phone', mutations: [{ id: newId(), name, args, createdAt: at }], ...(clock ? { sentAt: at } : {}) },
  })
  const result = res.json().results[0] as MutationResult
  expect(result, `${name} ${JSON.stringify(args)}`).toMatchObject({ status: 'applied' })
  return result
}

const HOUR = 3_600_000

describe('every time a change carries', () => {
  /** The names of the boxes in a command's rules that hold a moment, as the rules themselves say it. */
  function moments(schema: unknown, path: string[] = []): string[] {
    const def = (schema as { def?: { type?: string; shape?: Record<string, unknown>; innerType?: unknown; element?: unknown; in?: unknown; options?: unknown[]; checks?: { _zod?: { def?: { format?: string } } }[]; format?: string } })?.def
    if (!def) return []
    if (def.type === 'object') return Object.entries(def.shape ?? {}).flatMap(([key, inner]) => moments(inner, [...path, key]))
    if (def.type === 'optional' || def.type === 'nullable' || def.type === 'default' || def.type === 'prefault' || def.type === 'readonly' || def.type === 'nonoptional' || def.type === 'catch') return moments(def.innerType, path)
    if (def.type === 'pipe') return moments(def.in, path)
    if (def.type === 'array') return moments(def.element, [...path, '[]'])
    if (def.type === 'union') return (def.options ?? []).flatMap((o) => moments(o, path))
    const isMoment = def.format === 'datetime' || (def.checks ?? []).some((c) => c._zod?.def?.format === 'datetime')
    return def.type === 'string' && isMoment ? [path.join('.')] : []
  }

  it('is listed as read off the device’s clock or chosen by a person, so a new one can’t be kept as sent unnoticed', () => {
    const found: Record<string, string[]> = {}
    for (const [name, schema] of Object.entries(commandSchemas)) {
      const keys = [...new Set(moments(schema))].sort()
      if (keys.length) found[name] = keys
    }
    const listed: Record<string, string[]> = {}
    for (const list of [DEVICE_TIMES, CHOSEN_TIMES]) for (const [name, keys] of Object.entries(list)) listed[name] = [...(listed[name] ?? []), ...keys!].sort()
    expect(found).toEqual(listed)
    // The search does find them: a scan's time is one.
    expect(found['move.record']).toEqual(['at'])
  })
})

describe('how far off a clock is', () => {
  it('is nothing for a push that doesn’t say when it was sent, or was sent within two minutes of arriving', () => {
    const now = Date.parse('2027-01-02T10:00:00Z')
    expect(clockBehind(undefined, now)).toBe(0)
    expect(clockBehind('not a time', now)).toBe(0)
    expect(clockBehind(new Date(now - 20_000).toISOString(), now)).toBe(0)
    expect(clockBehind(new Date(now + CLOCK_SLACK_MS).toISOString(), now)).toBe(0)
    expect(clockBehind(new Date(now - HOUR).toISOString(), now)).toBe(HOUR)
    expect(clockBehind(new Date(now + HOUR).toISOString(), now)).toBe(-HOUR)
  })

  it('moves the times a device read by it, keeps none later than now, and leaves a day a person chose where it is', () => {
    const now = Date.parse('2027-01-02T10:00:00Z')
    const at = '2027-01-02T08:30:00.000Z'
    // An hour slow: it read 08:30 at what was 09:30.
    expect(onServerClock('move.record', { id: 'm', at }, HOUR, now)).toEqual({ id: 'm', at: '2027-01-02T09:30:00.000Z' })
    // Right, so as it was: the very same arguments.
    const same = { id: 'm', at }
    expect(onServerClock('move.record', same, 0, now)).toBe(same)
    // Later than now with nothing to say how far off the clock is: now.
    expect(onServerClock('fault.report', { at: '2027-01-02T11:00:00.000Z' }, 0, now)).toEqual({ at: '2027-01-02T10:00:00.000Z' })
    expect(onServerClock('count.record', { startedAt: '2027-01-02T10:40:00.000Z', finishedAt: '2027-01-02T10:55:00.000Z' }, -HOUR, now)).toEqual({ startedAt: '2027-01-02T09:40:00.000Z', finishedAt: '2027-01-02T09:55:00.000Z' })
    // A test recorded for a day gone by is that day's noon, whatever the clock; for today on a fast clock, now.
    expect(onServerClock('inspection.record', { at: '2026-12-20T12:00:00.000Z' }, HOUR, now)).toEqual({ at: '2026-12-20T12:00:00.000Z' })
    expect(onServerClock('inspection.record', { at: '2027-01-02T11:00:00.000Z' }, -HOUR, now)).toEqual({ at: '2027-01-02T10:00:00.000Z' })
    // A change with no time of its own is untouched.
    const other = { id: 'p', name: 'Bay 1' }
    expect(onServerClock('place.upsert', other, HOUR, now)).toBe(other)
  })
})

describe('scans from a phone with the wrong time', () => {
  async function stock(app: FastifyInstance) {
    const model = newId()
    await push(app, 'model.create', { id: model, name: 'd&b Y10P', department: 'audio', category: '', tracking: 'serialised', isCase: false, valueCents: null, notes: '' })
    const item = newId()
    await push(app, 'asset.add', { id: item, modelId: model, number: null, serial: '', placeId: null, caseId: null, notes: '', fromCount: false })
    const job = newId()
    await push(app, 'project.create', { id: job, name: 'Nissan', clientId: null, venueId: null, status: 'confirmed', notes: '' })
    const scan = (direction: 'out' | 'in', at: Date): CommandInput<'move.record'> => ({ id: newId(), projectId: job, direction, assetId: item, modelId: model, qty: 1, at: at.toISOString() })
    return { item, job, scan }
  }
  const kept = async (db: Awaited<ReturnType<typeof pgliteDb>>) =>
    (await db.query<{ direction: string; at: Date }>('SELECT direction, at FROM movements ORDER BY at, id')).rows.map((r) => ({ direction: r.direction, at: new Date(r.at).getTime() }))

  it('an hour fast: its scan out is kept at the real time, so the check-in after it counts', async () => {
    const { app, db } = await server()
    const { scan } = await stock(app)
    const fast = new Date(Date.now() + HOUR)
    const before = Date.now()
    await push(app, 'move.record', scan('out', fast), fast)
    // Back in ten minutes later, on a phone that's right. Kept as sent, the scan out read 50 minutes after it.
    await push(app, 'move.record', scan('in', new Date()), new Date())
    const rows = await kept(db)
    expect(rows.map((r) => r.direction)).toEqual(['out', 'in'])
    expect(rows[0]!.at).toBeGreaterThanOrEqual(before - 1000)
    expect(rows[0]!.at).toBeLessThanOrEqual(Date.now())
  })

  it('a day slow: scans made through a morning with no signal keep their order and their gaps, on the real day', async () => {
    const { app, db } = await server()
    const { scan } = await stock(app)
    // A phone that's right scanned it in two hours ago.
    const twoHoursAgo = new Date(Date.now() - 2 * HOUR)
    await push(app, 'move.record', scan('in', twoHoursAgo), new Date())
    // The slow phone scanned it out an hour ago by the real clock, and sends it now.
    const slowNow = new Date(Date.now() - 24 * HOUR)
    await push(app, 'move.record', scan('out', new Date(slowNow.getTime() - HOUR)), slowNow)
    const rows = await kept(db)
    // Kept as sent, the scan out read a day before the scan in, and the item read as in the warehouse.
    expect(rows.map((r) => r.direction)).toEqual(['in', 'out'])
    expect(Math.abs(rows[1]!.at - (Date.now() - HOUR))).toBeLessThan(10_000)
  })

  it('a phone that doesn’t say when it sent is taken at its word, but never for a time that hasn’t come', async () => {
    const { app, db } = await server()
    const { scan } = await stock(app)
    const past = new Date('2026-10-06T10:00:00.000Z')
    await push(app, 'move.record', scan('out', past))
    await push(app, 'move.record', scan('in', new Date(Date.now() + 3 * HOUR)))
    const rows = await kept(db)
    expect(rows[0]).toEqual({ direction: 'out', at: past.getTime() })
    expect(rows[1]!.direction).toBe('in')
    expect(rows[1]!.at).toBeLessThanOrEqual(Date.now())
  })
})
