import { newId, stockId, type CommandInput, type CommandName, type KitLine, type Model, type Mutation, type MutationResult, type Package, type ProductPrice, type Quote, type QuoteLine, type Stock } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { pgliteDb } from '../src/db.ts'
import { readHistory } from '../src/history.ts'

/**
 * Combining products typed in twice (ADR 0231): "Pioneer RMX 1000" and
 * "PIONEER RMX1000" are one product again, with every count, job, quote,
 * package and price, the other's name among its other names, and a phone
 * still offline counting the old one counting the one kept.
 */

let cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn()
  cleanup = []
})

const m = <N extends CommandName>(name: N, args: CommandInput<N>): Mutation => ({ id: newId(), name, args, createdAt: new Date().toISOString() }) as Mutation

async function send(app: FastifyInstance, ...mutations: Mutation[]): Promise<MutationResult[]> {
  const res = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations } })
  return res.json().results
}
async function ok(app: FastifyInstance, ...mutations: Mutation[]) {
  for (const r of await send(app, ...mutations)) expect(r, JSON.stringify(r)).toMatchObject({ status: 'applied' })
}
async function refused(app: FastifyInstance, mutation: Mutation) {
  const [r] = await send(app, mutation)
  expect(r!.status).toBe('rejected')
  return r!.status === 'rejected' ? r!.reason.message : ''
}

const product = (id: string, name: string, over: Partial<CommandInput<'model.create'>> = {}) =>
  m('model.create', { id, name, department: 'audio', category: '', tracking: 'bulk', isCase: false, valueCents: null, notes: '', ...over })
const line = (l: Partial<QuoteLine> = {}): QuoteLine => ({ id: newId(), kind: 'kit', what: 'RMX 1000', ref: null, group: 'Audio', qty: 1, days: 1, unitCents: 4000, vat: '23', ...l })

async function company() {
  const db = await pgliteDb()
  const app = await buildApp({ db })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  await ok(
    app,
    m('client.upsert', { id: 'bw', name: 'Brightwater Events', contacts: [], notes: '' }),
    m('project.create', { id: 'gala', name: 'Autumn Gala', clientId: 'bw', venueId: null, status: 'confirmed', notes: '' }),
    m('place.upsert', { id: 'warehouse', name: 'Warehouse', notes: '' }),
    m('place.upsert', { id: 'van', name: 'Van', notes: '' }),
    product('rmx', 'Pioneer RMX 1000', { category: 'DJ', aliases: ['RMX'] }),
    product('rmx2', 'PIONEER RMX1000', { valueCents: 90000, notes: 'Bought 2019' }),
    m('stock.set', { modelId: 'rmx', placeId: 'warehouse', caseId: null, qty: 3 }),
    m('stock.set', { modelId: 'rmx2', placeId: 'warehouse', caseId: null, qty: 2 }),
    m('stock.set', { modelId: 'rmx2', placeId: 'van', caseId: null, qty: 1 }),
    m('kit.add', { id: 'k1', projectId: 'gala', phaseId: null, modelId: 'rmx', qty: 1, subhireQty: 0, supplier: '', notes: '' }),
    m('kit.add', { id: 'k2', projectId: 'gala', phaseId: null, modelId: 'rmx2', qty: 2, subhireQty: 0, supplier: '', notes: '' }),
    m('price.product', { modelId: 'rmx', dayCents: 4000 }),
    m('price.product', { modelId: 'rmx2', dayCents: 3000 }),
    m('package.save', { id: 'dj', name: 'DJ package', department: 'audio', dayCents: 20000, rate: 'daily', items: [{ modelId: 'rmx', qty: 1 }, { modelId: 'rmx2', qty: 1 }], notes: '' }),
    m('quote.save', { id: 'v1', projectId: 'gala', lines: [line({ id: 'l1', modelId: 'rmx2', what: 'PIONEER RMX1000' })], discountPct: 0, notes: '' })
  )
  const changes = async () => (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes as { entity: string; id: string; op: string; data: unknown }[]
  const latest = async <T>(entity: string, id: string): Promise<T | undefined> => {
    const last = (await changes()).filter((c) => c.entity === entity && c.id === id).at(-1)
    return last?.op === 'delete' ? undefined : (last?.data as T)
  }
  return { app, db, latest, changes }
}

describe('combining products typed in twice', () => {
  it('makes one product of two, with both their counts, jobs, quotes, packages and names', async () => {
    const { app, db, latest } = await company()
    await ok(app, m('model.merge', { id: 'rmx', from: ['rmx2'] }))

    // Proves: what was counted in the same place is added up, and what was counted elsewhere comes along.
    expect((await latest<Stock>('stock', stockId('rmx', { placeId: 'warehouse', caseId: null })))?.qty).toBe(5)
    expect((await latest<Stock>('stock', stockId('rmx', { placeId: 'van', caseId: null })))?.qty).toBe(1)
    expect(await latest('stock', stockId('rmx2', { placeId: 'warehouse', caseId: null }))).toBeUndefined()
    // Proves: kit on a job is the kept one's, each line as it was, so a quote tied to either still is.
    expect((await latest<KitLine>('kitLine', 'k2'))?.modelId).toBe('rmx')
    expect((await latest<KitLine>('kitLine', 'k2'))?.qty).toBe(2)
    // Proves: a package with both has the kept one once, both counted.
    expect((await latest<Package>('package', 'dj'))?.items).toEqual([{ modelId: 'rmx', qty: 2 }])
    // Proves: a quote's line is the kept one's, and still says what it said.
    const quote = (await latest<Quote>('quote', 'v1'))!
    expect(quote.lines[0]).toMatchObject({ modelId: 'rmx', what: 'PIONEER RMX1000' })
    // Proves: the kept one's price stands, and the other's goes.
    expect((await latest<ProductPrice>('productPrice', 'rmx'))?.dayCents).toBe(4000)
    expect(await latest('productPrice', 'rmx2')).toBeUndefined()

    const kept = (await latest<Model>('model', 'rmx'))!
    // Proves: the other's name is one it goes by now, and what the kept one lacked is filled in from the other.
    expect(kept.aliases).toEqual(['RMX', 'PIONEER RMX1000'])
    expect(kept).toMatchObject({ category: 'DJ', valueCents: 90000, notes: 'Bought 2019', mistake: false })
    expect(kept.mergedInto).toBeUndefined()
    // Proves: the other keeps its row, out of every list, saying which it is now, so the history still reads it.
    expect(await latest<Model>('model', 'rmx2')).toMatchObject({ name: 'PIONEER RMX1000', mistake: true, mergedInto: 'rmx' })
    const { rows } = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM models WHERE id = 'rmx2'")
    expect(rows[0]!.n).toBe(1)

    const history = await readHistory(db, {})
    expect(history.entries.map((e) => e.what)).toContain('Made PIONEER RMX1000 part of Pioneer RMX 1000, as one product')
  })

  it("counts a phone's count of the old product, sent after combining, as the kept one's", async () => {
    const { app, latest } = await company()
    await ok(app, m('model.merge', { id: 'rmx', from: ['rmx2'] }))
    // Proves: a phone offline since sends the old id, and the count lands on the one kept.
    await ok(app, m('stock.set', { modelId: 'rmx2', placeId: 'van', caseId: null, qty: 4 }))
    expect((await latest<Stock>('stock', stockId('rmx', { placeId: 'van', caseId: null })))?.qty).toBe(4)
    await ok(app, m('kit.add', { id: 'k3', projectId: 'gala', phaseId: null, modelId: 'rmx2', qty: 1, subhireQty: 0, supplier: '', notes: '' }))
    expect((await latest<KitLine>('kitLine', 'k3'))?.modelId).toBe('rmx')
    // Proves: a change to the old product itself is turned down, saying where it went, rather than renaming the kept one.
    expect(await refused(app, m('model.update', { id: 'rmx2', name: 'RMX' }))).toBe('PIONEER RMX1000 is now part of Pioneer RMX 1000, so make the change there.')
  })

  it("makes the kept one the accessory wherever the other was, and gives it the other's accessories when it has none (ADR 0245)", async () => {
    const { app, latest } = await company()
    await ok(app, product('deck', 'CDJ 3000'), product('case', 'RMX flight case'), product('psu', 'RMX power supply'))
    // The deck goes out with either of the two; only the one to be combined away has accessories of its own.
    await ok(app, m('model.update', { id: 'deck', accessories: [{ modelId: 'rmx2', qty: 1 }, { modelId: 'rmx', qty: 2 }] }))
    await ok(app, m('model.update', { id: 'rmx2', accessories: [{ modelId: 'case', qty: 1 }, { modelId: 'rmx', qty: 1 }, { modelId: 'psu', qty: 1, charged: true }] }))
    await ok(app, m('model.merge', { id: 'rmx', from: ['rmx2'] }))
    // Proves: named once, the first kept, so nothing goes out twice.
    expect((await latest<Model>('model', 'deck'))?.accessories).toEqual([{ modelId: 'rmx', qty: 1, offered: false, charged: false }])
    // Proves: the kept one takes the other's, never itself.
    expect((await latest<Model>('model', 'rmx'))?.accessories).toEqual([
      { modelId: 'case', qty: 1, offered: false, charged: false },
      { modelId: 'psu', qty: 1, offered: false, charged: true },
    ])
    expect((await latest<Model>('model', 'rmx2'))?.accessories).toBeUndefined()
  })

  it('brings the price along when the kept one had none', async () => {
    const { app, latest } = await company()
    await ok(app, product('dj9', 'Djm 900 nxs 2'), product('dj9b', 'Pioneer DJ DJM-900NXS2'), m('price.product', { modelId: 'dj9b', dayCents: 6500 }))
    await ok(app, m('model.merge', { id: 'dj9', from: ['dj9b'] }))
    expect((await latest<ProductPrice>('productPrice', 'dj9'))?.dayCents).toBe(6500)
    expect(await latest('productPrice', 'dj9b')).toBeUndefined()
  })

  it('keeps the details and price picked side by side, from either', async () => {
    const { app, latest } = await company()
    await ok(app, m('model.merge', { id: 'rmx', from: ['rmx2'], keep: { price: 'rmx2', category: 'rmx2', valueCents: 'rmx' } }))
    // Proves: the other's price a day is kept over the kept one's own, and the other's is gone.
    expect((await latest<ProductPrice>('productPrice', 'rmx'))?.dayCents).toBe(3000)
    expect(await latest('productPrice', 'rmx2')).toBeUndefined()
    // Proves: each detail is the one picked as it is, the other's empty category over its own and its own empty value.
    expect(await latest<Model>('model', 'rmx')).toMatchObject({ category: '', valueCents: null })
  })

  it('combines one with no colour into one in a colour, the kept one taking the colour, but not into a twin (Colly, 9 December 2026)', async () => {
    const { app, latest } = await company()
    await ok(app, product('pj', '20k Projector', { colour: 'Black' }), product('pt', 'Panasonic PT-RQ25K'))
    await ok(app, m('model.merge', { id: 'pt', from: ['pj'] }))
    // Proves: a product with no colour isn't a different colour, and the kept one is now black.
    expect(await latest<Model>('model', 'pt')).toMatchObject({ name: 'Panasonic PT-RQ25K', colour: 'Black' })
    // Proves: taking a colour can't make it a twin of one still in the list.
    await ok(app, product('d1', 'Drape', { colour: 'Black' }), product('d2', 'Drape'), product('d3', 'Drape curtain', { colour: 'Black' }))
    expect(await refused(app, m('model.merge', { id: 'd2', from: ['d3'] }))).toBe("There's already a product called Drape Black. Combine that one in too, or keep Drape's colour.")
  })

  it('refuses details picked from a product not being combined', async () => {
    const { app } = await company()
    await ok(app, product('other', 'Other'))
    expect(await refused(app, m('model.merge', { id: 'rmx', from: ['rmx2'], keep: { category: 'other' } }))).toBe('Keep details only from the products being combined.')
  })

  it("won't combine cables of different lengths, or numbered items onto a counted product", async () => {
    const { app, db } = await company()
    await ok(app, product('xlr5', 'XLR', { lengthM: 5 }), product('xlr10', 'XLR cable', { lengthM: 10 }))
    expect(await refused(app, m('model.merge', { id: 'xlr5', from: ['xlr10'] }))).toBe(
      'XLR cable is 10 m long and XLR is 5 m long. Cables of different lengths stay apart; give them the same length first if they really are one.'
    )
    await ok(app, product('d80', 'D&B D80 Amplifier', { tracking: 'serialised' }), product('d80b', 'D&B D80'))
    await ok(app, m('asset.add', { id: 'amp1', modelId: 'd80', number: null, serial: '', placeId: 'warehouse', caseId: null, notes: '', fromCount: false }))
    expect(await refused(app, m('model.merge', { id: 'd80b', from: ['d80'] }))).toBe('D&B D80 Amplifier has numbered items and D&B D80 is counted, so keep D&B D80 Amplifier: its items keep their labels.')
    // The other way round is fine: its items keep their labels on the one kept.
    await ok(app, m('model.merge', { id: 'd80', from: ['d80b'] }))
    const { rows } = await db.query<{ model_id: string }>("SELECT model_id FROM assets WHERE id = 'amp1'")
    expect(rows[0]!.model_id).toBe('d80')
  })

  it('remembers two products that are not the same, each of the other', async () => {
    const { app, latest } = await company()
    await ok(app, product('sm58', 'Shure SM58'), product('ax58', 'Shure Axient SM58 H/H'))
    await ok(app, m('model.notSame', { id: 'sm58', other: 'ax58' }))
    expect((await latest<Model>('model', 'sm58'))?.notSame).toEqual(['ax58'])
    expect((await latest<Model>('model', 'ax58'))?.notSame).toEqual(['sm58'])
  })

  it('brings every photo along, the kept one keeping its cover, up to 12 in all', async () => {
    const { app, db, latest } = await company()
    const cover = (id: string, key: string, at: string) =>
      db.query("UPDATE models SET photo_key = $2, photo_type = 'jpeg', photo_bytes = 10, photo_at = $3 WHERE id = $1", [id, key, at])
    const more = (model: string, n: number, from: number) =>
      Promise.all(
        Array.from({ length: n }, (_, i) =>
          db.query("INSERT INTO model_photos (id, model_id, photo_key, photo_type, photo_bytes, photo_at) VALUES ($1, $2, $3, 'jpeg', 10, $4)", [
            `${model}-p${i}`,
            model,
            `${model}-k${i}`,
            new Date(Date.UTC(2026, 10, 1, 0, from + i)).toISOString(),
          ])
        )
      )
    await cover('rmx', 'rmx-cover', '2026-11-01T00:00:00Z')
    await more('rmx', 4, 0)
    await cover('rmx2', 'rmx2-cover', '2026-11-02T00:00:00Z')
    await more('rmx2', 8, 10)
    await ok(app, m('model.merge', { id: 'rmx', from: ['rmx2'] }))

    // Proves: the kept one's cover stands, and the other's photos come along, oldest first, until it holds 12.
    const kept = (await latest<Model>('model', 'rmx'))!
    expect(kept.photo).toBeDefined()
    expect(kept.morePhotos).toHaveLength(11)
    const { rows } = await db.query<{ photo_key: string }>("SELECT photo_key FROM model_photos WHERE model_id = 'rmx' ORDER BY photo_at, photo_key")
    expect(rows.map((r) => r.photo_key)).toEqual([...[0, 1, 2, 3].map((i) => `rmx-k${i}`), ...[0, 1, 2, 3, 4, 5, 6].map((i) => `rmx2-k${i}`)])
    const { rows: cov } = await db.query<{ photo_key: string | null }>("SELECT photo_key FROM models WHERE id IN ('rmx', 'rmx2') ORDER BY id")
    expect(cov.map((r) => r.photo_key)).toEqual(['rmx-cover', null])
    // Proves: what didn't fit is gone, not left on the product out of the list.
    const { rows: left } = await db.query("SELECT 1 FROM model_photos WHERE model_id = 'rmx2'")
    expect(left).toHaveLength(0)
  })

  it('makes the newest of the others\' covers the cover when the kept one has none', async () => {
    const { app, db, latest } = await company()
    await db.query("UPDATE models SET photo_key = 'rmx2-cover', photo_type = 'jpeg', photo_bytes = 10, photo_at = now() WHERE id = 'rmx2'")
    await ok(app, m('model.merge', { id: 'rmx', from: ['rmx2'] }))
    expect((await latest<Model>('model', 'rmx'))?.photo).toBeDefined()
    expect((await latest<Model>('model', 'rmx2'))?.photo).toBeUndefined()
  })
})
