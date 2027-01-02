import {
  MemoryStorage,
  newId,
  SyncClient,
  type Asset,
  type CommandInput,
  type CommandName,
  type Model,
  type Movement,
  type MutationResult,
  type PickList,
  type ProjectStatus,
  type PullResponse,
  type PushRequest,
  type PushResponse,
  type Transport,
  kitToCheckBackIn,
} from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { pgliteDb } from '../src/db.ts'
import { readHistory } from '../src/history.ts'

/**
 * Kit out and back (ADR 0017): every scan is kept, whatever the plan says,
 * and each device works out what's out with which job from the scans in
 * the order they happened, a case taking what's in it along; each job's
 * pick list says what's still to go and where to find it.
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

async function send<N extends CommandName>(app: FastifyInstance, name: N, args: CommandInput<N>): Promise<MutationResult> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/sync/push',
    payload: { clientId: 'office-laptop', mutations: [{ id: newId(), name, args, createdAt: new Date().toISOString() }] },
  })
  return res.json().results[0]
}

async function ok<N extends CommandName>(app: FastifyInstance, name: N, args: CommandInput<N>) {
  const r = await send(app, name, args)
  expect(r, `${name} ${JSON.stringify(args)}`).toMatchObject({ status: 'applied' })
  return r
}

async function refused<N extends CommandName>(app: FastifyInstance, name: N, args: CommandInput<N>) {
  const r = await send(app, name, args)
  expect(r.status, `${name} ${JSON.stringify(args)}`).toBe('rejected')
  return r.status === 'rejected' ? r.reason.message : ''
}

async function records(app: FastifyInstance) {
  const res = await app.inject({ method: 'GET', url: '/api/sync/pull?after=0' })
  const moves = new Map<string, Movement>()
  const items = new Map<string, Asset>()
  for (const c of (res.json() as PullResponse).changes) {
    if (c.entity === 'movement') moves.set(c.id, c.data as Movement)
    if (c.entity === 'asset') items.set(c.id, c.data as Asset)
  }
  return { moves, items }
}

const product = (name: string, extra: Partial<Model> = {}): CommandInput<'model.create'> => ({
  id: newId(),
  name,
  department: 'audio',
  category: '',
  tracking: 'serialised',
  isCase: false,
  valueCents: null,
  notes: '',
  ...extra,
})

async function job(app: FastifyInstance, name: string, status: ProjectStatus, start: string, end: string) {
  const id = newId()
  await ok(app, 'project.create', { id, name, clientId: null, venueId: null, status, notes: '' })
  await ok(app, 'phase.add', { id: newId(), projectId: id, name: 'Show', start, end, venueId: null, notes: '' })
  return id
}

const kit = (projectId: string, modelId: string, qty: number, extra: Partial<CommandInput<'kit.add'>> = {}): CommandInput<'kit.add'> => ({
  id: newId(),
  projectId,
  phaseId: null,
  modelId,
  qty,
  subhireQty: 0,
  supplier: '',
  notes: '',
  ...extra,
})

/**
 * Two bays: four d&b Y10P in Bay A3 and two more in an amp rack in Bay A4
 * with its two amps, and 20 × XLR 10 m counted in Bay C.
 */
async function warehouse() {
  const s = await server()
  const bayA3 = { id: newId(), name: 'Bay A3', notes: '' }
  const bayA4 = { id: newId(), name: 'Bay A4', notes: '' }
  const bayC = { id: newId(), name: 'Bay C', notes: '' }
  for (const p of [bayA3, bayA4, bayC]) await ok(s.app, 'place.upsert', p)
  const y10p = product('d&b Y10P')
  const amp = product('d&b D80')
  const rack = product('Amp rack', { isCase: true, category: 'Cases' })
  const xlr = product('XLR 10 m', { tracking: 'bulk', category: 'Cables' })
  for (const p of [y10p, amp, rack, xlr]) await ok(s.app, 'model.create', p)
  const add = async (modelId: string, where: { placeId: string | null; caseId: string | null }) => {
    const id = newId()
    await ok(s.app, 'asset.add', { id, modelId, number: null, serial: '', ...where, notes: '', fromCount: false })
    return id
  }
  const speakers = [] as string[]
  for (let i = 0; i < 4; i++) speakers.push(await add(y10p.id, { placeId: bayA3.id, caseId: null }))
  const rackId = await add(rack.id, { placeId: bayA4.id, caseId: null })
  const amps = [await add(amp.id, { placeId: null, caseId: rackId }), await add(amp.id, { placeId: null, caseId: rackId })]
  await ok(s.app, 'stock.set', { modelId: xlr.id, placeId: bayC.id, caseId: null, qty: 20 })
  const { items } = await records(s.app)
  const number = (id: string) => items.get(id)!.number
  return { ...s, bayC, y10p, amp, rack, xlr, speakers, rackId, amps, number }
}

/** A phone in the warehouse on 1 October 2026, which can lose its signal. */
async function device(app: FastifyInstance, day = '2026-10-01') {
  const signal = { on: true }
  const transport: Transport = {
    async push(req: PushRequest): Promise<PushResponse> {
      if (!signal.on) throw new Error('offline')
      // Its clock is stopped on `day`, so its screens read that day. It doesn't say when it sent, as an older version of
      // the app doesn't: said, every time in its changes would be taken for a wrong clock's and moved (device-time.ts).
      const { sentAt: _stopped, ...sent } = req
      return (await app.inject({ method: 'POST', url: '/api/sync/push', payload: sent })).json()
    },
    async pull(after: number): Promise<PullResponse> {
      if (!signal.on) throw new Error('offline')
      return (await app.inject({ method: 'GET', url: `/api/sync/pull?after=${after}` })).json()
    },
  }
  const client = await new SyncClient({ storage: new MemoryStorage(), transport, now: () => new Date(`${day}T09:00:00Z`) }).open()
  await client.sync()
  return { client, signal }
}

const scan = (
  projectId: string,
  direction: 'out' | 'in',
  what: { assetId: string; modelId: string } | { modelId: string; qty: number },
  at = new Date().toISOString()
): CommandInput<'move.record'> => ({ id: newId(), projectId, direction, assetId: null, qty: 1, ...what, at })

/** A pick list's rows as [product, needed, out, back]. */
const rows = (p: PickList | undefined) => p?.rows.map((r) => [r.model?.name, r.need, r.out, r.back])

describe('scans', () => {
  it('are kept whatever the plan says, with the product the item has, and sent twice are kept once', async () => {
    const { app, y10p, amp, xlr, speakers } = await warehouse()
    const quote = await job(app, 'Fuel', 'quoted', '2026-10-06', '2026-10-06')
    // Not on the kit, the job only a quote, and the phone thinking it's an amp: kept, as a speaker.
    const first = scan(quote, 'out', { assetId: speakers[0]!, modelId: amp.id }, '2026-10-01T10:15:00+01:00')
    await ok(app, 'move.record', first)
    await ok(app, 'move.record', scan(quote, 'out', { modelId: xlr.id, qty: 12 }))
    // Retired, and scanned back in: kept.
    await ok(app, 'asset.retire', { id: speakers[1]!, reason: 'lost', note: '' })
    await ok(app, 'move.record', scan(quote, 'in', { assetId: speakers[1]!, modelId: y10p.id }))

    const res = await app.inject({
      method: 'POST',
      url: '/api/sync/push',
      payload: { clientId: 'phone', mutations: [{ id: newId(), name: 'move.record', args: first, createdAt: new Date().toISOString() }] },
    })
    expect(res.json().results[0]).toMatchObject({ status: 'applied' })

    const { moves } = await records(app)
    expect(moves.size).toBe(3)
    expect(moves.get(first.id)).toEqual({ ...first, modelId: y10p.id, at: '2026-10-01T09:15:00.000Z', undoes: null, said: null })
  })

  it('are turned down only when the job, the item or the product was never saved', async () => {
    const { app, y10p, xlr, speakers } = await warehouse()
    const nissan = await job(app, 'Nissan', 'confirmed', '2026-10-06', '2026-10-06')
    expect(await refused(app, 'move.record', scan(newId(), 'out', { assetId: speakers[0]!, modelId: y10p.id }))).toMatch(
      /scanned out for a job that was never saved/
    )
    expect(await refused(app, 'move.record', scan(nissan, 'in', { assetId: newId(), modelId: y10p.id }))).toMatch(
      /An item scanned back in was never added to the stock list/
    )
    expect(await refused(app, 'move.record', scan(nissan, 'out', { modelId: newId(), qty: 2 }))).toMatch(/no longer in the stock list/)
    expect(await refused(app, 'move.record', { ...scan(nissan, 'out', { assetId: speakers[0]!, modelId: y10p.id }), qty: 2 })).toBe(
      'A numbered item is scanned one at a time.'
    )
    expect(await refused(app, 'move.record', { ...scan(nissan, 'out', { modelId: xlr.id, qty: 1 }), at: 'Tuesday' })).toMatch(/datetime/i)
  })

  it('keep a counted product in the stock list, and are described in the history', async () => {
    const { app, db, bayC, y10p, xlr, speakers, number } = await warehouse()
    const nissan = await job(app, 'Nissan', 'confirmed', '2026-10-06', '2026-10-06')
    await ok(app, 'move.record', scan(nissan, 'out', { assetId: speakers[0]!, modelId: y10p.id }))
    await ok(app, 'move.record', scan(nissan, 'out', { modelId: xlr.id, qty: 12 }))
    await ok(app, 'move.record', scan(nissan, 'in', { modelId: xlr.id, qty: 12 }))
    await ok(app, 'move.record', scan(nissan, 'in', { assetId: speakers[0]!, modelId: y10p.id }))
    await ok(app, 'stock.set', { modelId: xlr.id, placeId: bayC.id, caseId: null, qty: 0 })
    expect(await refused(app, 'model.remove', { id: xlr.id })).toBe("XLR 10 m has been out on jobs, which is kept for the record, so it can't be removed.")

    const { entries } = await readHistory(db)
    expect(entries.map((e) => e.what).filter((w) => /out to|back in from/.test(w))).toEqual([
      `Scanned ${number(speakers[0]!)} (d&b Y10P) back in from Nissan`,
      'Counted 12 × XLR 10 m back in from Nissan',
      'Counted 12 × XLR 10 m out to Nissan',
      `Scanned ${number(speakers[0]!)} (d&b Y10P) out to Nissan`,
    ])
  })
})

describe('a case out with a job', () => {
  it("takes nothing in until it's scanned back, unless what goes in is out with the same job (audit, 20 October 2026, finding 103)", async () => {
    const { app, y10p, rack, speakers, rackId, number } = await warehouse()
    const nissan = await job(app, 'Nissan', 'confirmed', '2026-09-20', '2026-09-21')
    await ok(app, 'move.record', scan(nissan, 'out', { assetId: rackId, modelId: rack.id }))
    // A speaker on the shelf would be out with Nissan without a scan.
    expect(await refused(app, 'asset.move', { id: speakers[0]!, placeId: null, caseId: rackId })).toBe(`${number(rackId)} is out with Nissan; scan it back first.`)
    expect(await refused(app, 'asset.add', { id: newId(), modelId: y10p.id, number: null, serial: '', placeId: null, caseId: rackId, notes: '', fromCount: false })).toBe(
      `${number(rackId)} is out with Nissan; scan it back first.`
    )
    // One out with Nissan too goes in, as on site.
    await ok(app, 'move.record', scan(nissan, 'out', { assetId: speakers[1]!, modelId: y10p.id }))
    await ok(app, 'asset.move', { id: speakers[1]!, placeId: null, caseId: rackId })
    // Scanned back, the rack takes the speaker from the shelf.
    await ok(app, 'move.record', scan(nissan, 'in', { assetId: rackId, modelId: rack.id }))
    await ok(app, 'asset.move', { id: speakers[0]!, placeId: null, caseId: rackId })
  })
})

describe('what a device shows', () => {
  it("a job's pick list: what it needs, where to find it, and what's out, a case taking what's in it along", async () => {
    const { app, y10p, amp, rack, xlr, speakers, rackId, amps, number } = await warehouse()
    const nissan = await job(app, 'Nissan', 'confirmed', '2026-10-06', '2026-10-08')
    // Six speakers, two of them subhired; the two amps; 12 cables; 8 more cables for the show from PRG.
    await ok(app, 'kit.add', kit(nissan, y10p.id, 6, { subhireQty: 2, supplier: 'PRG' }))
    await ok(app, 'kit.add', kit(nissan, amp.id, 2))
    await ok(app, 'kit.add', kit(nissan, xlr.id, 12))
    await ok(app, 'kit.add', kit(nissan, xlr.id, 8, { subhireQty: 8, notes: 'show' }))

    const phone = await device(app)
    let pick = phone.client.view().moves.pickList(nissan)!
    expect(rows(pick)).toEqual([
      ['d&b D80', 2, 0, 0],
      ['d&b Y10P', 4, 0, 0],
      ['XLR 10 m', 12, 0, 0],
    ])
    expect(pick).toMatchObject({ need: 18, out: 0, stillOut: 0 })
    // Where to find them: the speakers in Bay A3, the amps in their rack in Bay A4, the cables counted in Bay C.
    expect(pick.rows.map((r) => r.from.map((f) => [f.where, f.items.map((a) => a.number), f.counted]))).toEqual([
      [[`Bay A4, in ${number(rackId)}`, amps.map(number), 0]],
      [['Bay A3', speakers.map(number), 0]],
      [['Bay C', [], 20]],
    ])

    // Out with no signal: two speakers, the rack with the amps in it, and 12 cables.
    phone.signal.on = false
    for (const id of speakers.slice(0, 2)) await phone.client.mutate('move.record', scan(nissan, 'out', { assetId: id, modelId: y10p.id }))
    await phone.client.mutate('move.record', scan(nissan, 'out', { assetId: rackId, modelId: rack.id }))
    await phone.client.mutate('move.record', scan(nissan, 'out', { modelId: xlr.id, qty: 12 }))
    pick = phone.client.view().moves.pickList(nissan)!
    expect(rows(pick)).toEqual([
      ['d&b D80', 2, 2, 0],
      ['d&b Y10P', 4, 2, 0],
      ['XLR 10 m', 12, 12, 0],
      // The rack isn't on the kit: what's in it is.
      ['Amp rack', 0, 1, 0],
    ])
    expect(pick).toMatchObject({ need: 18, out: 16, stillOut: 17 })
    expect(pick.rows[0]!.from).toEqual([])
    expect(pick.rows[1]!.from.map((f) => [f.where, f.items.map((a) => a.number)])).toEqual([['Bay A3', speakers.slice(2).map(number)]])
    expect(phone.client.view().moves.outOf(amps[0]!)).toMatchObject({ projectId: nissan, inCase: { id: rackId } })
    expect(phone.client.view().moves.outOf(speakers[0]!)).toMatchObject({ projectId: nissan, inCase: undefined })
    expect(phone.client.view().moves.outOf(speakers[2]!)).toBeUndefined()

    // Synced, and another device sees the same.
    phone.signal.on = true
    await phone.client.sync()
    const office = await device(app)
    expect(rows(office.client.view().moves.pickList(nissan))).toEqual(rows(pick))

    // Back: an amp taken out of the rack on site comes back on its own; the rack, and the rest in it, after.
    await ok(app, 'move.record', scan(nissan, 'in', { assetId: amps[1]!, modelId: amp.id }))
    await office.client.sync()
    expect(rows(office.client.view().moves.pickList(nissan))![0]).toEqual(['d&b D80', 2, 1, 1])
    await ok(app, 'move.record', scan(nissan, 'in', { assetId: rackId, modelId: rack.id }))
    await ok(app, 'move.record', scan(nissan, 'in', { modelId: xlr.id, qty: 10 }))
    await ok(app, 'move.record', scan(nissan, 'in', { assetId: speakers[0]!, modelId: y10p.id }))
    await office.client.sync()
    pick = office.client.view().moves.pickList(nissan)!
    expect(rows(pick)).toEqual([
      ['d&b D80', 2, 0, 2],
      ['d&b Y10P', 4, 1, 1],
      ['XLR 10 m', 12, 2, 10],
      ['Amp rack', 0, 0, 1],
    ])
    expect(pick).toMatchObject({ stillOut: 3, back: 14 })
    expect(pick.rows[1]!.items.map((a) => a.number)).toEqual([number(speakers[1]!)])
  })

  it('goes by when scans happened, not when they synced, and a job can take an item still out with another', async () => {
    const { app, y10p, speakers } = await warehouse()
    const nissan = await job(app, 'Nissan', 'confirmed', '2026-10-06', '2026-10-06')
    const fuel = await job(app, 'Fuel', 'confirmed', '2026-10-09', '2026-10-09')
    const phone = await device(app)
    const van = await device(app)
    // Scanned out at 10:00 on a phone with no signal, and back in at 11:00 on one with.
    phone.signal.on = false
    await phone.client.mutate('move.record', scan(nissan, 'out', { assetId: speakers[0]!, modelId: y10p.id }, '2026-10-06T10:00:00.000Z'))
    await van.client.mutate('move.record', scan(nissan, 'in', { assetId: speakers[0]!, modelId: y10p.id }, '2026-10-06T11:00:00.000Z'))
    phone.signal.on = true
    await van.client.sync()
    await phone.client.sync()
    await van.client.sync()
    for (const d of [phone, van]) {
      expect(d.client.view().moves.outOf(speakers[0]!)).toBeUndefined()
      expect(rows(d.client.view().moves.pickList(nissan))).toEqual([['d&b Y10P', 0, 0, 1]])
    }
    // Out with Nissan, then scanned out for Fuel: it's out with Fuel now, and Nissan counts it as gone from it.
    await ok(app, 'move.record', scan(nissan, 'out', { assetId: speakers[1]!, modelId: y10p.id }, '2026-10-06T12:00:00.000Z'))
    await ok(app, 'move.record', scan(fuel, 'out', { assetId: speakers[1]!, modelId: y10p.id }, '2026-10-08T12:00:00.000Z'))
    await van.client.sync()
    expect(van.client.view().moves.outOf(speakers[1]!)).toMatchObject({ projectId: fuel, since: '2026-10-08T12:00:00.000Z' })
    expect(rows(van.client.view().moves.pickList(nissan))).toEqual([['d&b Y10P', 0, 0, 2]])
    expect(rows(van.client.view().moves.pickList(fuel))).toEqual([['d&b Y10P', 0, 1, 0]])
  })

  // Still out is latest over first, so the job just back is at the top and January's are under Show all (audit, 20 October 2026, finding 99).
  it('lists jobs going out in the next two weeks, and jobs over with kit still out', async () => {
    const { app, y10p, xlr, speakers } = await warehouse()
    const on = await job(app, 'On now', 'confirmed', '2026-09-30', '2026-10-02')
    const soon = await job(app, 'Soon', 'confirmed', '2026-10-14', '2026-10-14')
    const quote = await job(app, 'A quote', 'quoted', '2026-10-03', '2026-10-03')
    const far = await job(app, 'Later', 'confirmed', '2026-10-15', '2026-10-15')
    const over = await job(app, 'Over', 'confirmed', '2026-09-20', '2026-09-21')
    const allBack = await job(app, 'All back', 'confirmed', '2026-09-22', '2026-09-22')
    const earlier = await job(app, 'Earlier', 'confirmed', '2026-09-10', '2026-09-11')
    for (const id of [on, soon, quote, far, over, allBack, earlier]) await ok(app, 'kit.add', kit(id, y10p.id, 1))
    await ok(app, 'kit.add', kit(on, xlr.id, 4))
    await ok(app, 'move.record', scan(on, 'out', { assetId: speakers[0]!, modelId: y10p.id }))
    await ok(app, 'move.record', scan(over, 'out', { modelId: xlr.id, qty: 3 }))
    await ok(app, 'move.record', scan(earlier, 'out', { modelId: xlr.id, qty: 2 }))
    await ok(app, 'move.record', scan(allBack, 'out', { assetId: speakers[1]!, modelId: y10p.id }))
    await ok(app, 'move.record', scan(allBack, 'in', { assetId: speakers[1]!, modelId: y10p.id }))

    const office = await device(app)
    const moves = office.client.view().moves
    expect(moves.soon.map((p) => [p.job.name, p.need, p.out])).toEqual([
      ['On now', 5, 1],
      ['Soon', 1, 0],
    ])
    expect(moves.stillOut.map((p) => [p.job.name, p.stillOut])).toEqual([
      ['Over', 3],
      ['Earlier', 2],
    ])
  })

  it('stops counting an item retired while it was out as out with its job, so the job leaves Coming back', async () => {
    // Proves: an item lost on site and retired doesn't keep a job over on the still-out list for good (audit, 20 October 2026, finding 44).
    const { app, y10p, speakers } = await warehouse()
    const over = await job(app, 'Over', 'confirmed', '2026-09-20', '2026-09-21')
    await ok(app, 'kit.add', kit(over, y10p.id, 2))
    await ok(app, 'move.record', scan(over, 'out', { assetId: speakers[0]!, modelId: y10p.id }))
    await ok(app, 'move.record', scan(over, 'out', { assetId: speakers[1]!, modelId: y10p.id }))
    await ok(app, 'move.record', scan(over, 'in', { assetId: speakers[1]!, modelId: y10p.id }))
    await ok(app, 'asset.retire', { id: speakers[0]!, reason: 'lost', note: 'Left at the venue' })
    const office = await device(app)
    const moves = office.client.view().moves
    expect(moves.outOf(speakers[0]!)).toBeUndefined()
    expect(moves.stillOut).toEqual([])
    // Neither out nor back: the one that came back is still back.
    expect(rows(moves.pickList(over))).toEqual([['d&b Y10P', 2, 0, 1]])
  })
})

describe('an Undo', () => {
  it("takes back the scan or count it names: neither is kit that went out or came back, and the history keeps both (audit, 5 November 2026, finding 8)", async () => {
    // Proves: Undo after a scan out or a count out leaves the pick list as it was, with nothing counted as back and the job not
    // under way; Not going does the same for an item scanned out by mistake; a real scan back still counts as back.
    const { app, db, y10p, xlr, speakers, number } = await warehouse()
    const gig = await job(app, 'Gig', 'confirmed', '2026-10-08', '2026-10-09')
    await ok(app, 'kit.add', kit(gig, y10p.id, 2))
    await ok(app, 'kit.add', kit(gig, xlr.id, 16))
    const out = scan(gig, 'out', { assetId: speakers[0]!, modelId: y10p.id })
    await ok(app, 'move.record', out)
    await ok(app, 'move.record', { ...scan(gig, 'in', { assetId: speakers[0]!, modelId: y10p.id }), undoes: out.id })
    const counted = scan(gig, 'out', { modelId: xlr.id, qty: 16 })
    await ok(app, 'move.record', counted)
    await ok(app, 'move.record', { ...scan(gig, 'in', { modelId: xlr.id, qty: 16 }), undoes: counted.id })
    const office = await device(app)
    let moves = office.client.view().moves
    expect(rows(moves.pickList(gig))).toEqual([
      ['d&b Y10P', 2, 0, 0],
      ['XLR 10 m', 16, 0, 0],
    ])
    expect(moves.outOf(speakers[0]!)).toBeUndefined()
    // Nothing went out, so the job is still being planned.
    expect(office.client.view().steps.of(gig)?.stage?.key).toBe('planning')

    // Out for real, then back for real: that counts.
    const real = scan(gig, 'out', { assetId: speakers[1]!, modelId: y10p.id })
    await ok(app, 'move.record', real)
    await office.client.sync()
    moves = office.client.view().moves
    expect(moves.outOf(speakers[1]!)?.moveId).toBe(real.id)
    await ok(app, 'move.record', scan(gig, 'in', { assetId: speakers[1]!, modelId: y10p.id }))
    await office.client.sync()
    expect(rows(office.client.view().moves.pickList(gig))).toEqual([
      ['d&b Y10P', 2, 0, 1],
      ['XLR 10 m', 16, 0, 0],
    ])
    const { entries } = await readHistory(db)
    expect(entries.map((e) => e.what).filter((w) => w.startsWith('Undid'))).toEqual([
      'Undid a count of 16 × XLR 10 m on Gig',
      `Undid a scan of ${number(speakers[0]!)} (d&b Y10P) on Gig`,
    ])
  })
})

describe('kit on the job that was never scanned out (ADR 0296)', () => {
  it('is still to answer at the check back: back, missing, or it stayed, and the Back in task waits for each', async () => {
    const { app, y10p, xlr, speakers } = await warehouse()
    const gig = await job(app, 'Harbour Stage', 'confirmed', '2026-09-28', '2026-09-29')
    await ok(app, 'kit.add', kit(gig, xlr.id, 12))
    await ok(app, 'kit.add', kit(gig, y10p.id, 2))
    // Two cables were counted out and back; the other ten, and both speakers, left without a scan.
    await ok(app, 'move.record', scan(gig, 'out', { modelId: xlr.id, qty: 2 }, '2026-09-27T10:00:00Z'))
    await ok(app, 'move.record', scan(gig, 'in', { modelId: xlr.id, qty: 2 }, '2026-09-30T10:00:00Z'))
    const { client } = await device(app)
    const list = () => client.view().moves.pickList(gig)!
    const cables = () => list().rows.find((r) => r.modelId === xlr.id)!
    expect([cables().back, cables().unanswered, list().unanswered]).toEqual([2, 10, 12])
    // Everything scanned is back, and the job isn't done: twelve on its kit have no answer.
    const backTask = () => client.view().steps.of(gig)!.steps.find((s) => s.key === 'back')!
    expect([backTask().done, backTask().hint]).toEqual([false, "12 never scanned out: check they're back"])

    // Six came back, three never left, one is gone.
    const went = { ...scan(gig, 'out', { modelId: xlr.id, qty: 7 }), said: 'went' as const }
    await ok(app, 'move.record', went)
    await ok(app, 'move.record', scan(gig, 'in', { modelId: xlr.id, qty: 6 }))
    const stayed = { ...scan(gig, 'in', { modelId: xlr.id, qty: 3 }), said: 'stayed' as const }
    await ok(app, 'move.record', stayed)
    await ok(app, 'fault.report', { id: newId(), at: new Date().toISOString(), kind: 'missing', assetId: null, modelId: xlr.id, qty: 1, projectId: gig, usable: false, note: '' })
    // A speaker scanned as it comes back went all the same; the other is said to have stayed.
    await ok(app, 'move.record', { ...scan(gig, 'out', { assetId: speakers[0]!, modelId: y10p.id }, '2026-10-01T08:00:00Z'), said: 'went' })
    await ok(app, 'move.record', scan(gig, 'in', { assetId: speakers[0]!, modelId: y10p.id }, '2026-10-01T08:00:01Z'))
    await ok(app, 'move.record', { ...scan(gig, 'in', { modelId: y10p.id, qty: 1 }), said: 'stayed' })
    await client.sync()
    expect([cables().back, cables().missing, cables().stayed, cables().out, cables().unanswered]).toEqual([8, 1, 3, 0, 0])
    const y = list().rows.find((r) => r.modelId === y10p.id)!
    expect([y.back, y.stayed, y.unanswered]).toEqual([1, 1, 0])
    expect(list().unanswered).toBe(0)
    expect([backTask().done, backTask().hint]).toEqual([false, 'All back but 1 missing: finish the check back'])
    // What stayed was never away: a stock count takes none of it as out with a job.
    expect(client.view().moves.countedOut(xlr.id)).toBe(0)

    // Taken back with Undo, it's unanswered again.
    await ok(app, 'move.record', { ...scan(gig, 'out', { modelId: xlr.id, qty: 3 }), undoes: stayed.id })
    await client.sync()
    expect([cables().stayed, cables().unanswered]).toEqual([0, 3])

    const { moves } = await records(app)
    expect([moves.get(went.id)!.said, moves.get(stayed.id)!.said]).toEqual(['went', 'stayed'])
  })

  it('is finished by a person (ADR 0298): all answered waits for Finish check back, and the job is not taken as done until then', async () => {
    const { app, xlr } = await warehouse()
    const gig = await job(app, 'Quay Sessions', 'confirmed', '2026-12-15', '2026-12-16')
    await ok(app, 'kit.add', kit(gig, xlr.id, 4))
    await ok(app, 'move.record', scan(gig, 'out', { modelId: xlr.id, qty: 4 }, '2026-12-14T10:00:00Z'))
    await ok(app, 'move.record', scan(gig, 'in', { modelId: xlr.id, qty: 4 }, '2026-12-17T10:00:00Z'))
    // A month on, nobody has said the kit was checked in: the job is still in Back, and on the list of kit to check back in.
    const { client } = await device(app, '2027-01-20')
    const steps = () => client.view().steps.of(gig)!
    const backTask = () => steps().steps.find((s) => s.key === 'back')!
    expect([backTask().done, backTask().hint, backTask().facts.toFinish]).toEqual([false, 'All back: finish the check back', true])
    expect(steps().finished).toBe(false)
    const toCheck = () => kitToCheckBackIn(client.view().jobs, client.view().steps, client.view().moves, '2027-01-20')
    expect(toCheck().map((k) => k.said)).toEqual(['All 4 answered: finish the check back'])

    await ok(app, 'jobStep.set', { projectId: gig, step: 'back', done: true, by: null })
    await client.sync()
    expect([backTask().done, !!backTask().ticked]).toEqual([true, true])
    expect(toCheck()).toEqual([])
  })

  it("is loaded when a person says so (ADR 0300): a load part counted is closed with what it left without", async () => {
    const { app, xlr } = await warehouse()
    const gig = await job(app, 'Canal Stage', 'confirmed', '2026-12-15', '2026-12-16')
    await ok(app, 'kit.add', kit(gig, xlr.id, 10))
    await ok(app, 'move.record', scan(gig, 'out', { modelId: xlr.id, qty: 6 }, '2026-12-14T10:00:00Z'))
    const { client } = await device(app, '2026-12-14')
    const prep = () => client.view().steps.of(gig)!.steps.find((s) => s.key === 'prep')!
    // Part counted, it reads as still being picked: nothing says whether the van has gone.
    expect([prep().done, prep().hint, prep().facts.loaded]).toEqual([false, '6 of 10 out', undefined])

    await ok(app, 'jobStep.set', { projectId: gig, step: 'prep', done: true, by: null })
    await client.sync()
    expect([prep().done, prep().facts.loaded, prep().facts.notLoaded]).toEqual([true, true, 4])
    // The rest counted out afterwards closes the gap, and the load stays said.
    await ok(app, 'move.record', scan(gig, 'out', { modelId: xlr.id, qty: 4 }, '2026-12-14T11:00:00Z'))
    await client.sync()
    expect([prep().done, prep().facts.loaded, prep().facts.notLoaded]).toEqual([true, true, undefined])
    // Reopened, a full count is still done by the records, with nobody's name on it.
    await ok(app, 'jobStep.set', { projectId: gig, step: 'prep', done: false, by: null })
    await client.sync()
    expect([prep().done, !!prep().ticked, prep().facts.loaded]).toEqual([true, false, undefined])
  })

  it("keeps the two apart: only kit going out is said to have gone, and only a count is said to have stayed", async () => {
    const { app, y10p, xlr, speakers } = await warehouse()
    const gig = await job(app, 'Harbour Stage', 'confirmed', '2026-09-28', '2026-09-29')
    expect(await refused(app, 'move.record', { ...scan(gig, 'in', { modelId: xlr.id, qty: 1 }), said: 'went' })).toContain('recorded as out')
    expect(await refused(app, 'move.record', { ...scan(gig, 'out', { modelId: xlr.id, qty: 1 }), said: 'stayed' })).toContain("didn't go")
    expect(await refused(app, 'move.record', { ...scan(gig, 'in', { assetId: speakers[0]!, modelId: y10p.id }), said: 'stayed' })).toContain("didn't go")
  })
})
