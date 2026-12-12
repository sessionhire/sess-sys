import { CONSUMABLE_NOT_COUNTED, CONSUMABLE_NOT_ONE } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { company, m, ok } from './company.ts'

/**
 * Consumables (ADR 0285): a counted product is marked as used up on jobs, with a level to order more at; what a job used
 * of it is settled, and is then no longer out with the job. Numbered kit can't be one.
 */

async function push(app: Awaited<ReturnType<typeof company>>['app'], ...mutations: ReturnType<typeof m>[]) {
  const res = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations } })
  return res.json().results as { status: string; reason?: { message: string } }[]
}

async function latest(app: Awaited<ReturnType<typeof company>>['app'], entity: string, id: string) {
  const res = await app.inject({ url: '/api/sync/pull?after=0' })
  const changes = (res.json().changes as { entity: string; id: string; op: string; data: unknown }[]).filter((c) => c.entity === entity && c.id === id)
  return changes.at(-1)
}

describe('consumables', () => {
  it('are counted kit marked as used up, settled on the job they went out with', async () => {
    const { app, db } = await company()
    await ok(app, m('consumable.set', { modelId: 'xlr', used: true, reorderAt: 10 }))
    expect((await latest(app, 'consumable', 'xlr'))?.data).toMatchObject({ id: 'xlr', reorderAt: 10 })
    await ok(
      app,
      m('move.record', { id: 'out', projectId: 'gala', direction: 'out', assetId: null, modelId: 'xlr', qty: 6, at: new Date().toISOString() }),
      m('move.record', { id: 'back', projectId: 'gala', direction: 'in', assetId: null, modelId: 'xlr', qty: 2, at: new Date().toISOString() }),
    )
    await ok(app, m('consumable.used', { id: 'u1', projectId: 'gala', modelId: 'xlr', qty: 4 }))
    expect((await latest(app, 'consumableUse', 'u1'))?.data).toMatchObject({ projectId: 'gala', modelId: 'xlr', qty: 4, by: null })
    // Sent again, it's the same settling.
    await ok(app, m('consumable.used', { id: 'u1', projectId: 'gala', modelId: 'xlr', qty: 4 }))
    const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM consumable_uses')
    expect(rows[0]!.n).toBe(1)
    // Back to ordinary kit.
    await ok(app, m('consumable.set', { modelId: 'xlr', used: false, reorderAt: null }))
    expect((await latest(app, 'consumable', 'xlr'))?.op).toBe('delete')
  })

  it("aren't numbered kit, and only a consumable is settled as used", async () => {
    const { app } = await company()
    expect(await push(app, m('consumable.set', { modelId: 'y10p', used: true, reorderAt: null }))).toMatchObject([
      { status: 'rejected', reason: { message: CONSUMABLE_NOT_COUNTED } },
    ])
    expect(await push(app, m('consumable.used', { id: 'u2', projectId: 'gala', modelId: 'xlr', qty: 1 }))).toMatchObject([
      { status: 'rejected', reason: { message: CONSUMABLE_NOT_ONE } },
    ])
  })
})
