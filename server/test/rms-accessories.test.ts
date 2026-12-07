import { newId, type AccessoryIdea, type CommandInput, type CommandName, type Mutation } from '@sh/shared'
import { afterEach, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { pgliteDb } from '../src/db.ts'

/**
 * Accessories suggested from Current RMS's past quotes (ADR 0245, step 3), from the server's copy: which product went
 * out under which, matched to the stock list; less what a product already has and what the office dropped.
 */

let cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn()
  cleanup = []
})

const m = <N extends CommandName>(name: N, args: CommandInput<N>): Mutation => ({ id: newId(), name, args, createdAt: new Date().toISOString() }) as Mutation

it('suggests what went out under a product on past quotes, until it is added or dropped', async () => {
  const db = await pgliteDb()
  const app = await buildApp({ db })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  const push = async (...mutations: Mutation[]) => {
    const res = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations } })
    expect(res.json().results.map((r: { status: string }) => r.status)).toEqual(mutations.map(() => 'applied'))
  }
  const bulk = { department: 'audio', category: 'Sound', tracking: 'bulk', isCase: false, valueCents: null, notes: '' } as const
  await push(
    m('model.create', { id: 'yp10', name: 'D&B YP10', ...bulk, aliases: ['D&B YP10 & YP Bracket'] }),
    m('model.create', { id: 'stand', name: 'K&M Speaker Stand', ...bulk }),
    m('model.create', { id: 'pole', name: 'K&M Sub Pole Stand', ...bulk })
  )
  let line = 0
  const quote = async (id: number, speakers: number, under: [string, number, number][]) => {
    await db.query(`INSERT INTO rms_opportunities (id, number, subject) VALUES ($1, $2, 'A show')`, [id, String(id)])
    const add = (path: string, kind: string, type: string, name: string, qty: number, unit = 0) =>
      db.query(`INSERT INTO rms_lines (id, opportunity_id, path, kind, item_type, name, quantity, unit_cents) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, [++line, id, path, kind, type, name, qty, unit])
    await add('0001', 'Group', '', 'Audio', 0)
    await add('0001-0001', 'Principal', 'Product', 'D&B YP10 & YP Bracket', speakers, 4000)
    for (const [i, [name, qty, unit]] of under.entries()) await add(`0001-0001-000${i + 1}`, 'Accessory', 'Product', name, qty, unit)
  }
  await quote(1, 4, [['K&M Speaker Stand', 4, 0], ['K&M Sub Pole Stand', 2, 500]])
  await quote(2, 2, [['K&M Speaker Stand', 2, 0], ['Gaffer tape', 1, 0]])
  await quote(3, 2, [['K&M Sub Pole Stand', 1, 500]])
  await quote(4, 2, [])

  const ask = async () => ((await app.inject({ url: '/api/rms/accessories' })).json() as { ideas: AccessoryIdea[] }).ideas
  expect(await ask()).toEqual([
    { of: 'yp10', modelId: 'stand', qty: 1, offered: false, charged: false, quotes: 2, outOf: 4 },
    { of: 'yp10', modelId: 'pole', qty: 1, offered: false, charged: true, quotes: 2, outOf: 4 },
  ])

  // Added to the speaker's list, the stand is suggested no more; the pole dropped, neither is it, until it's brought back.
  await push(m('model.update', { id: 'yp10', accessories: [{ modelId: 'stand', qty: 1, offered: false, charged: false }] }))
  expect((await ask()).map((i) => i.modelId)).toEqual(['pole'])
  const drop = (dropped: unknown) => app.inject({ method: 'POST', url: '/api/rms/accessories/dropped', payload: { of: 'yp10', modelId: 'pole', dropped } })
  expect((await drop(true)).json()).toEqual({ dropped: true })
  expect((await drop(true)).statusCode).toBe(200)
  expect(await ask()).toEqual([])
  expect((await drop(false)).json()).toEqual({ dropped: false })
  expect((await ask()).map((i) => i.modelId)).toEqual(['pole'])
  expect((await drop('yes')).statusCode).toBe(400)
})
