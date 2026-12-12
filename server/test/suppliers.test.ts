import {
  blankSupplier,
  MemoryStorage,
  newId,
  SyncClient,
  type CommandInput,
  type CommandName,
  type KitLine,
  type Model,
  type MutationResult,
  type PullResponse,
  type PushRequest,
  type PushResponse,
  type Supplier,
  type Transport,
} from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { pgliteDb } from '../src/db.ts'
import { readHistory } from '../src/history.ts'

/**
 * Suppliers (ADR 0253): the details behind the names a job's kit gives for
 * what it hires in. One name, one supplier; renaming one renames it on
 * every job's kit and dry hire product; a name typed on a job with no
 * details is listed too, with the jobs it was used on.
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
}

async function refused<N extends CommandName>(app: FastifyInstance, name: N, args: CommandInput<N>) {
  const r = await send(app, name, args)
  expect(r.status, `${name} ${JSON.stringify(args)}`).toBe('rejected')
  return r.status === 'rejected' ? r.reason.message : ''
}

async function records<T>(app: FastifyInstance, entity: string): Promise<Map<string, T>> {
  const res = await app.inject({ method: 'GET', url: '/api/sync/pull?after=0' })
  const out = new Map<string, T>()
  for (const c of (res.json() as PullResponse).changes) {
    if (c.entity !== entity) continue
    if (c.op === 'delete') out.delete(c.id)
    else out.set(c.id, c.data as T)
  }
  return out
}

const product = (id: string, name: string, extra: Partial<Model> = {}): CommandInput<'model.create'> => ({
  id,
  name,
  department: 'lighting',
  category: '',
  tracking: 'bulk',
  isCase: false,
  valueCents: null,
  notes: '',
  ...extra,
})

async function jobWithKit(
  app: FastifyInstance,
  name: string,
  start: string,
  end: string,
  kit: { modelId: string; qty: number; subhireQty: number; supplier: string }[],
) {
  const id = newId()
  await ok(app, 'project.create', { id, name, clientId: null, venueId: null, status: 'confirmed', notes: '', prepDays: 0, returnDays: 0 })
  await ok(app, 'phase.add', { id: newId(), projectId: id, name: 'Show', start, end, venueId: null, notes: '' })
  const ids: string[] = []
  for (const k of kit) {
    const lineId = newId()
    ids.push(lineId)
    await ok(app, 'kit.add', { id: lineId, projectId: id, phaseId: null, notes: '', ...k })
  }
  return { id, lines: ids }
}

async function device(app: FastifyInstance) {
  const transport: Transport = {
    push: async (req: PushRequest): Promise<PushResponse> => (await app.inject({ method: 'POST', url: '/api/sync/push', payload: req })).json(),
    pull: async (after: number): Promise<PullResponse> => (await app.inject({ method: 'GET', url: `/api/sync/pull?after=${after}` })).json(),
  }
  const client = await new SyncClient({ storage: new MemoryStorage(), transport, now: () => new Date('2026-12-08T09:00:00Z') }).open()
  await client.sync()
  return client
}

const murt: Supplier = {
  id: 'murt',
  name: 'Murt Hire',
  contacts: [{ name: 'Ciarán Murphy', role: 'Hire desk', email: 'hire@murt.example', phone: '+353 87 123 4567' }],
  address: 'Unit 4\nBallymount\nDublin 12',
  website: 'murt.example',
  hires: 'Moving heads, hazers',
  notes: 'Collect before 4.',
}

describe('suppliers', () => {
  it('keeps a supplier with its details, its website made a web address', async () => {
    const { app } = await server()
    await ok(app, 'supplier.upsert', murt)
    // No notice said: the usual week (ADR 0281).
    expect((await records<Supplier>(app, 'supplier')).get('murt')).toEqual({ ...murt, website: 'https://murt.example', noticeDays: null })
    expect(await refused(app, 'supplier.upsert', { ...blankSupplier('x', 'Bad link'), website: 'not a site' })).toBe(
      "Their website isn't a web address, such as murthire.ie.",
    )
    expect(await refused(app, 'supplier.upsert', blankSupplier('y', '  '))).toBe("The supplier's name is needed.")
  })

  it('refuses a second supplier of the same name, however it is spelled', async () => {
    const { app } = await server()
    await ok(app, 'supplier.upsert', murt)
    expect(await refused(app, 'supplier.upsert', blankSupplier('again', '  murt   hire '))).toBe("There's already a supplier called Murt Hire.")
    // Saving itself again is not a second one.
    await ok(app, 'supplier.upsert', { ...murt, notes: 'Collect before 5.' })
  })

  it("keeps the days' notice a supplier needs, and an older app that leaves it out doesn't clear it", async () => {
    const { app } = await server()
    await ok(app, 'supplier.upsert', { ...murt, noticeDays: 14 })
    expect((await records<Supplier>(app, 'supplier')).get('murt')?.noticeDays).toBe(14)
    await ok(app, 'supplier.upsert', { ...murt, notes: 'Collect before 5.' })
    expect((await records<Supplier>(app, 'supplier')).get('murt')?.noticeDays).toBe(14)
    await ok(app, 'supplier.upsert', { ...murt, noticeDays: null })
    expect((await records<Supplier>(app, 'supplier')).get('murt')?.noticeDays).toBe(null)
    expect(await refused(app, 'supplier.upsert', { ...murt, noticeDays: 120 })).toBe("Up to 90 days' notice.")
  })

  it('renames it on every job and dry hire product that named it, however they spelled it', async () => {
    const { app, db } = await server()
    await ok(app, 'model.create', product('spiider', 'Robe Spiider'))
    await ok(app, 'model.create', product('hazer', 'MDG Atmosphere', { dryHire: true, supplier: 'murt' }))
    const gig = await jobWithKit(app, 'Kormac', '2026-12-12', '2026-12-12', [{ modelId: 'spiider', qty: 8, subhireQty: 4, supplier: 'Murt' }])
    const other = await jobWithKit(app, 'Other', '2026-12-20', '2026-12-20', [{ modelId: 'spiider', qty: 2, subhireQty: 2, supplier: 'Lightco' }])
    await ok(app, 'supplier.upsert', { ...murt, name: 'Murt' })
    await ok(app, 'supplier.upsert', murt)
    const lines = await records<KitLine>(app, 'kitLine')
    expect(lines.get(gig.lines[0]!)?.supplier).toBe('Murt Hire')
    expect(lines.get(other.lines[0]!)?.supplier).toBe('Lightco')
    expect((await records<Model>(app, 'model')).get('hazer')?.supplier).toBe('Murt Hire')
    const said = (await readHistory(db, {})).entries.filter((e) => e.command === 'supplier.upsert').map((e) => e.what)
    expect(said).toEqual(['Saved the supplier Murt Hire', 'Saved the supplier Murt'])
  })

  it('renames the jobs that named one with no details when its details are added under another spelling', async () => {
    const { app } = await server()
    await ok(app, 'model.create', product('spiider', 'Robe Spiider'))
    const gig = await jobWithKit(app, 'Kormac', '2026-12-12', '2026-12-12', [{ modelId: 'spiider', qty: 8, subhireQty: 4, supplier: 'murt' }])
    await ok(app, 'supplier.upsert', { ...murt, from: 'murt' })
    expect((await records<KitLine>(app, 'kitLine')).get(gig.lines[0]!)?.supplier).toBe('Murt Hire')
    expect((await records<Supplier>(app, 'supplier')).get('murt')).not.toHaveProperty('from')
  })

  it('takes a supplier off the list, leaving the name on the jobs that gave it', async () => {
    const { app } = await server()
    await ok(app, 'model.create', product('spiider', 'Robe Spiider'))
    const gig = await jobWithKit(app, 'Kormac', '2026-12-12', '2026-12-12', [{ modelId: 'spiider', qty: 8, subhireQty: 4, supplier: 'Murt Hire' }])
    await ok(app, 'supplier.upsert', murt)
    await ok(app, 'supplier.remove', { id: 'murt' })
    expect((await records<Supplier>(app, 'supplier')).has('murt')).toBe(false)
    expect((await records<KitLine>(app, 'kitLine')).get(gig.lines[0]!)?.supplier).toBe('Murt Hire')
    // Twice is the same.
    await ok(app, 'supplier.remove', { id: 'murt' })
  })

  it('lists every supplier on a device: those with details and names typed on jobs, with the jobs each was used for', async () => {
    const { app } = await server()
    await ok(app, 'model.create', product('spiider', 'Robe Spiider'))
    await ok(app, 'model.create', product('hazer', 'MDG Atmosphere', { dryHire: true, supplier: 'Smoke Co' }))
    await jobWithKit(app, 'Kormac', '2026-12-12', '2026-12-12', [{ modelId: 'spiider', qty: 8, subhireQty: 4, supplier: 'murt hire' }])
    await jobWithKit(app, 'Christmas party', '2026-12-19', '2026-12-20', [{ modelId: 'spiider', qty: 6, subhireQty: 6, supplier: 'Murt Hire ' }])
    // Our own kit names no supplier, and one named but not hired in isn't used.
    await jobWithKit(app, 'Ours', '2026-12-15', '2026-12-15', [{ modelId: 'spiider', qty: 2, subhireQty: 0, supplier: 'Lightco' }])
    await ok(app, 'supplier.upsert', murt)
    const client = await device(app)
    const { suppliers, named, names } = client.view().suppliers
    expect(names).toEqual(['Murt Hire', 'Smoke Co'])
    expect(suppliers.map((s) => [s.name, s.id, s.jobs.map((j) => [j.job.name, j.qty]), s.products.map((m) => m.name), s.lastUsed])).toEqual([
      [
        'Murt Hire',
        'murt',
        [
          ['Christmas party', 6],
          ['Kormac', 4],
        ],
        [],
        '2026-12-20',
      ],
      ['Smoke Co', undefined, [], ['MDG Atmosphere'], undefined],
    ])
    expect(named('MURT  hire')?.record?.contacts[0]?.name).toBe('Ciarán Murphy')

    // Changed on the device, it shows at once, waiting to go.
    await client.mutate('supplier.upsert', { ...blankSupplier('smoke', 'Smoke Co'), hires: 'Hazers' })
    expect(client.view().suppliers.named('smoke co')).toMatchObject({ id: 'smoke', record: { hires: 'Hazers' } })
  })
})
