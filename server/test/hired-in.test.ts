import { newId, type CommandInput, type CommandName, type Mutation } from '@sh/shared'
import { afterEach, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { pgliteDb } from '../src/db.ts'
import { hiredInNow } from '../src/finance/hired-in.ts'

/** What we hired in (ADR 0283): Current RMS's sub-rent lines, the jobs' kit hired in here and the orders to suppliers, a job once. */

let cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn()
  cleanup = []
})

const m = <N extends CommandName>(name: N, args: CommandInput<N>): Mutation => ({ id: newId(), name, args, createdAt: new Date().toISOString() }) as Mutation

it('adds up what each product was hired in for, from Current RMS and from here, a job once', async () => {
  const db = await pgliteDb()
  const app = await buildApp({ db })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  const push = async (...mutations: Mutation[]) => {
    const res = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations } })
    expect(res.json().results.map((r: { status: string; reason?: { message: string } }) => r.reason?.message ?? r.status)).toEqual(
      mutations.map(() => 'applied'),
    )
  }
  const bulk = { department: 'lighting', category: 'Effects', tracking: 'bulk', isCase: false, valueCents: 50_000, notes: '' } as const
  const job = (id: string, status: 'confirmed' | 'enquiry', start: string) => [
    m('project.create', { id, name: id, clientId: null, venueId: null, status, notes: '', prepDays: 0, returnDays: 0 }),
    m('phase.add', { id: `${id}-p`, projectId: id, name: 'Show', start, end: start, venueId: null, notes: '' }),
  ]
  await push(
    m('model.create', { id: 'hazer', name: 'MDG ATMe', ...bulk }),
    ...job('gala', 'confirmed', '2026-10-01'),
    ...job('maybe', 'enquiry', '2026-11-01'),
    m('kit.add', { id: 'k1', projectId: 'gala', phaseId: null, modelId: 'hazer', qty: 3, subhireQty: 2, supplier: 'Lightco', notes: '' }),
    m('kit.add', { id: 'k2', projectId: 'maybe', phaseId: null, modelId: 'hazer', qty: 3, subhireQty: 3, supplier: 'Lightco', notes: '' }),
    m('subhireOrder.create', {
      id: 'po1',
      projectId: 'gala',
      supplier: 'Lightco',
      delivery: 'deliver',
      inDay: '2026-09-30',
      backDay: '2026-10-02',
      lines: [{ modelId: 'hazer', qty: 2, cents: 18_000 }],
      notes: '',
    }),
  )
  // Two orders in Current RMS with a hazer sub-rented: one last spring, one linked to the job here, so counted there.
  for (const [id, on] of [
    [1, '2026-04-01'],
    [2, '2026-10-01'],
  ] as const) {
    await db.query(
      `INSERT INTO rms_opportunities (id, number, subject, state, status, starts_at, net_cents, undiscounted_cents) VALUES ($1, $2, 'A show', 'Order', 'Active', $3, 9000, 10000)`,
      [id, String(id), `${on}T10:00:00Z`],
    )
    await db.query(
      `INSERT INTO rms_lines (id, opportunity_id, path, kind, transaction_type, item_type, name, quantity, total_cents, sub_rent) VALUES ($1, $1, '0001', 'Principal', 'Rental', 'Product', 'MDG ATMe', 2, 10000, true)`,
      [id],
    )
  }
  await db.query(`INSERT INTO rms_matches (opportunity_id, project_id) VALUES (2, 'gala')`)

  const sums = await hiredInNow(db, '2026-12-12')
  expect(sums.products).toEqual([
    { modelId: 'hazer', jobs: 2, units: 4, last: '2026-09-30', year: { jobs: 2, units: 4, peak: 2, chargedCents: 9000, paidCents: 18_000, restCents: 9000, unpriced: 0 } },
  ])

  // Money, so only for whoever sees it; open here, as sign-in is off.
  const res = await app.inject({ method: 'GET', url: '/api/hired-in' })
  expect(res.statusCode).toBe(200)
})
