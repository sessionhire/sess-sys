import { newId, type CommandInput, type CommandName, type Model, type Mutation, type MutationResult } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { pgliteDb } from '../src/db.ts'
import { readHistory } from '../src/history.ts'

/**
 * Renaming a product category (ADR 0265): "Pipe & Drpae" put right on every
 * product in it at once, however each wrote it, and a category renamed to
 * another's name made one with it.
 */

let cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn()
  cleanup = []
})

const m = <N extends CommandName>(name: N, args: CommandInput<N>): Mutation => ({ id: newId(), name, args, createdAt: new Date().toISOString() }) as Mutation
const product = (id: string, name: string, category: string, department: Model['department'] = 'staging') =>
  m('model.create', { id, name, department, category, tracking: 'bulk', isCase: false, valueCents: null, notes: '' })

async function send(app: FastifyInstance, ...mutations: Mutation[]): Promise<MutationResult[]> {
  const res = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations } })
  return res.json().results
}
async function ok(app: FastifyInstance, ...mutations: Mutation[]) {
  for (const r of await send(app, ...mutations)) expect(r, JSON.stringify(r)).toMatchObject({ status: 'applied' })
}

async function company() {
  const db = await pgliteDb()
  const app = await buildApp({ db })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  await ok(
    app,
    product('black', 'Pipe & Drape Black', 'Pipe & Drpae'),
    product('white', 'Pipe & Drape White', 'pipe & drpae '),
    product('bases', 'Drape bases', 'Pipe & Drape'),
    product('sm58', 'Shure SM58', 'Microphones', 'audio'),
  )
  const latest = async (id: string) => {
    const changes = (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes as { entity: string; id: string; data: Model }[]
    return changes.filter((c) => c.entity === 'model' && c.id === id).at(-1)?.data
  }
  const changesAfter = async (after: number) => (await app.inject({ url: `/api/sync/pull?after=${after}` })).json().changes as { entity: string; id: string }[]
  return { app, db, latest, changesAfter }
}

describe('renaming a product category', () => {
  it('puts the typo right on every product in it, however each wrote it, and leaves the rest', async () => {
    const { app, latest } = await company()
    await ok(app, m('category.rename', { from: 'Pipe & Drpae', to: 'Pipe and drape' }))
    // Proves: "pipe & drpae " is the same category as "Pipe & Drpae", so both are renamed.
    expect((await latest('black'))?.category).toBe('Pipe and drape')
    expect((await latest('white'))?.category).toBe('Pipe and drape')
    // Proves: another category, however alike, is left as it is.
    expect((await latest('bases'))?.category).toBe('Pipe & Drape')
    expect((await latest('sm58'))?.category).toBe('Microphones')
  })

  it("makes two one when it's renamed to the other's name, and sends only the products that changed", async () => {
    const { app, latest, changesAfter } = await company()
    const before = (await app.inject({ url: '/api/sync/pull?after=0' })).json().cursor as number
    await ok(app, m('category.rename', { from: 'Pipe & Drpae', to: 'Pipe & Drape' }))
    expect((await latest('black'))?.category).toBe('Pipe & Drape')
    expect((await latest('white'))?.category).toBe('Pipe & Drape')
    // Proves: the product already in Pipe & Drape isn't sent again.
    expect(
      (await changesAfter(before))
        .filter((c) => c.entity === 'model')
        .map((c) => c.id)
        .sort(),
    ).toEqual(['black', 'white'])
  })

  it('writes a category the same way on all its products', async () => {
    const { app, latest } = await company()
    await ok(app, m('category.rename', { from: 'pipe & drpae', to: 'Pipe & Drpae' }))
    expect((await latest('white'))?.category).toBe('Pipe & Drpae')
  })

  it("says so when there's nothing in it any more, and reads as words in the history", async () => {
    const { app, db } = await company()
    await ok(app, m('category.rename', { from: 'Pipe & Drpae', to: 'Pipe & Drape' }))
    const [again] = await send(app, m('category.rename', { from: 'Pipe & Drpae', to: 'Drapes' }))
    expect(again!.status).toBe('rejected')
    expect(again!.status === 'rejected' && again!.reason.message).toMatch(/No product is in Pipe & Drpae any more/)
    const [blank] = await send(app, m('category.rename', { from: 'Pipe & Drape', to: '  ' }))
    expect(blank!.status).toBe('rejected')
    const history = await readHistory(db, {})
    expect(history.entries.map((h) => h.what)).toContain('Renamed the product category Pipe & Drpae to Pipe & Drape')
  })
})
