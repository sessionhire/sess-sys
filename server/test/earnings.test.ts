import { newId, type CommandInput, type CommandName, type Earnings, type Mutation, type ProductEarnings } from '@sh/shared'
import { afterEach, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { pgliteDb } from '../src/db.ts'
import { earnings, earningsOf } from '../src/finance/earnings.ts'

/**
 * What each product has earned from hire (ADR 0249): the quotes accepted here and Current RMS's orders, each job once,
 * only jobs that have started, kit hired in left out.
 */

let cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn()
  cleanup = []
})

const m = <N extends CommandName>(name: N, args: CommandInput<N>): Mutation => ({ id: newId(), name, args, createdAt: new Date().toISOString() }) as Mutation

it('adds up what each product earned, from the quotes here and the orders in Current RMS, each job once', async () => {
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
    m('model.create', { id: 'desk', name: 'Midas M32', ...bulk, aliases: ['Midas M32 Live'] }),
    m('model.create', { id: 'mic', name: 'Shure SM58', ...bulk }),
    m('model.create', { id: 'never', name: 'Fog machine', ...bulk })
  )

  let line = 0
  const order = async (id: number, on: string, net: number, undiscounted: number, lines: [string, number, { kind?: string; type?: string; sub?: boolean }?][], o: { state?: string; status?: string } = {}) => {
    await db.query(`INSERT INTO rms_opportunities (id, number, subject, state, status, starts_at, net_cents, undiscounted_cents) VALUES ($1, $2, 'A show', $3, $4, $5, $6, $7)`, [
      id,
      String(id),
      o.state ?? 'Order',
      o.status ?? 'Active',
      `${on}T10:00:00Z`,
      net,
      undiscounted,
    ])
    for (const [name, total, l] of lines)
      await db.query(`INSERT INTO rms_lines (id, opportunity_id, path, kind, transaction_type, item_type, name, quantity, total_cents, sub_rent) VALUES ($1, $2, $3, $4, $5, 'Product', $6, 1, $7, $8)`, [
        ++line,
        id,
        `000${line}`,
        l?.kind ?? 'Principal',
        l?.type ?? 'Rental',
        name,
        total,
        l?.sub ?? false,
      ])
  }
  // An order with a fifth off the whole: the desk by another name it goes by, a group's own total, a service, kit hired in, and a name not on the list.
  await order(1, '2024-03-10', 80_000, 100_000, [
    ['Midas M32 Live', 50_000],
    ['Audio', 100_000, { kind: 'Group' }],
    ['Sound engineer', 20_000, { type: 'Service' }],
    ['Shure SM58', 10_000, { sub: true }],
    ['Staging as discussed', 20_000],
  ])
  await order(2, '2026-06-01', 3_000, 3_000, [['shure sm58', 3_000]])
  // Four of them, back two days later: twelve days out (step 3).
  await db.query(`UPDATE rms_opportunities SET ends_at = '2026-06-03T18:00:00Z' WHERE id = 2`)
  await db.query(`UPDATE rms_lines SET quantity = 4 WHERE opportunity_id = 2`)
  // Not counted: a quote that never became an order, an order cancelled, and an order that hasn't started.
  await order(3, '2025-01-01', 9_000, 9_000, [['Midas M32', 9_000]], { state: 'Quotation', status: 'Provisional' })
  await order(4, '2025-02-01', 9_000, 9_000, [['Midas M32', 9_000]], { status: 'Cancelled' })
  await order(5, '2027-01-01', 9_000, 9_000, [['Midas M32', 9_000]])
  // Linked to a job with a quote accepted here: the quote here is what counts.
  await order(6, '2026-10-01', 7_000, 7_000, [['Midas M32', 7_000]])

  const job = async (id: string, status: string, day: string, quotes: [number, string, unknown[]][]) => {
    await db.query(`INSERT INTO projects (id, name, status) VALUES ($1, $1, $2)`, [id, status])
    await db.query(`INSERT INTO phases (id, project_id, name, start_day, end_day) VALUES ($1, $2, 'Show', $3, $3)`, [`${id}-show`, id, day])
    for (const [version, state, lines] of quotes)
      await db.query(`INSERT INTO quotes (id, project_id, version, status, lines, discount_pct) VALUES ($1, $2, $3, $4, $5, 10)`, [`${id}-v${version}`, id, version, state, JSON.stringify(lines)])
  }
  const kit = (id: string, modelId: string | null, unitCents: number) => ({ id, kind: 'kit', what: id, ref: null, group: 'Audio', qty: 1, days: 1, unitCents, vat: '23', modelId })
  // The last version accepted counts, at a tenth off; the one before it and a draft after don't.
  await job('gala', 'confirmed', '2026-10-01', [
    [1, 'accepted', [kit('a', 'desk', 99_000)]],
    [2, 'accepted', [kit('a', 'desk', 20_000), kit('b', null, 10_000)]],
    [3, 'draft', [kit('a', 'desk', 77_000)]],
  ])
  await db.query(`INSERT INTO rms_matches (opportunity_id, project_id) VALUES (6, 'gala')`)
  // A job called off, and one still to come.
  await job('off', 'cancelled', '2026-09-01', [[1, 'accepted', [kit('a', 'desk', 50_000)]]])
  await job('next', 'confirmed', '2027-02-01', [[1, 'accepted', [kit('a', 'desk', 50_000)]]])

  expect(await earnings(db.reads, '2026-12-07')).toEqual<Earnings>({
    products: [
      { modelId: 'desk', earnedCents: 58_000, yearCents: 18_000, jobs: 2, firstOn: '2024-03-10', lastOn: '2026-10-01', outDays: 1 },
      { modelId: 'mic', earnedCents: 3_000, yearCents: 3_000, jobs: 1, firstOn: '2026-06-01', lastOn: '2026-06-01', outDays: 12 },
    ],
    since: '2024-03-10',
    jobs: 3,
    unplacedCents: 25_000,
    today: '2026-12-07',
  })

  const res = await app.inject({ url: '/api/earnings' })
  expect(res.statusCode).toBe(200)
  expect((res.json() as Earnings).products.map((p) => p.modelId)).toEqual(['desk', 'mic'])

  // One product's own story (step 2): the jobs it earned on, latest first, each by its name and whose it was.
  const desk = await earningsOf(db.reads, 'desk', '2026-12-07')
  expect(desk.earned).toEqual({ modelId: 'desk', earnedCents: 58_000, yearCents: 18_000, jobs: 2, firstOn: '2024-03-10', lastOn: '2026-10-01', outDays: 1 })
  expect(desk.years).toEqual([
    { year: '2026', cents: 18_000, jobs: 1 },
    { year: '2024', cents: 40_000, jobs: 1 },
  ])
  expect(desk.jobs.map((j) => [j.job, j.name, j.on, j.cents, j.projectId, j.rmsId])).toEqual([
    ['gala', 'gala', '2026-10-01', 18_000, 'gala', undefined],
    ['rms:1', expect.any(String), '2024-03-10', 40_000, undefined, 1],
  ])
  const one = await app.inject({ url: '/api/earnings/mic' })
  expect(one.statusCode).toBe(200)
  expect((one.json() as ProductEarnings).jobs.map((j) => j.job)).toEqual(['rms:2'])
  // A product that has never been out, or isn't one, has nothing to tell.
  expect((await earningsOf(db.reads, 'nothing', '2026-12-07')).jobs).toEqual([])
})
