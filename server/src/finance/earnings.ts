import { irishToday, productEarned, productEarnings, productFinder, quoteHires, rmsDay, rmsHires, type Earnings, type Hire, type HireJob, type ProductEarnings, type QuoteLine, type RmsHireLine } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import type { Db, Queryable } from '../db.ts'

/**
 * What each product has earned from hire (ADR 0249), for whoever sees money: worked out when asked from the quotes
 * accepted here and the server's copy of Current RMS's orders (ADR 0078), which stays on the server. Only a product's
 * id and its sums leave here; the device has its name, its value and how many there are.
 *
 * Only jobs that have started count: an order for next month hasn't earned anything yet. A job that was cancelled or
 * lost here doesn't, whatever its quote said. A job with a quote accepted here and an order linked to it in Current
 * RMS (ADR 0092) is counted once, by the quote here.
 */

type Row = Record<string, any>

/** Every hire counted, with what couldn't be placed, and each job's name for the one product's page. */
async function hiresCounted(q: Queryable, today: string): Promise<{ hires: Hire[]; unplacedCents: number; jobs: Map<string, HireJob> }> {
  const [models, gone, quotes, matches, lines] = await Promise.all([
    q.query<Row>('SELECT id, name, aliases, length_m::float8 AS length_m, colour FROM models WHERE NOT mistake'),
    q.query<Row>('SELECT id, merged_into FROM models WHERE mistake AND merged_into IS NOT NULL'),
    // The last version accepted of each job's quote.
    q.query<Row>(
      `SELECT DISTINCT ON (q.project_id) q.project_id, q.lines, q.discount_pct::float8 AS discount_pct, q.agreed_cents, p.name,
              (SELECT name FROM clients WHERE id = p.client_id) AS client,
              (SELECT to_char(min(start_day), 'YYYY-MM-DD') FROM phases WHERE project_id = q.project_id) AS first_day,
              (SELECT to_char(max(end_day), 'YYYY-MM-DD') FROM phases WHERE project_id = q.project_id) AS last_day
         FROM quotes q JOIN projects p ON p.id = q.project_id
        WHERE q.status = 'accepted' AND p.status NOT IN ('cancelled', 'lost')
        ORDER BY q.project_id, q.version DESC`
    ),
    q.query<Row>('SELECT opportunity_id, project_id FROM rms_matches'),
    // What went ahead there is an order not cancelled (shared/src/rms-history.ts). Hire lines only, of our own kit.
    q.query<Row>(
      `SELECT l.opportunity_id, l.name, l.total_cents, l.quantity::float8 AS quantity, o.net_cents, o.undiscounted_cents, o.starts_at, o.ends_at, o.subject, o.client, o.number
         FROM rms_lines l JOIN rms_opportunities o ON o.id = l.opportunity_id
        WHERE lower(o.state) = 'order' AND lower(o.status) NOT IN ('lost', 'dead', 'cancelled')
          AND l.kind IN ('Principal', 'Accessory') AND l.transaction_type = 'Rental' AND NOT l.sub_rent`
    ),
  ])

  // A product combined into another (ADR 0231) earned for the one it became.
  const into = new Map<string, string>(gone.rows.map((r) => [r.id, r.merged_into]))
  const listed = new Set<string>(models.rows.map((r) => r.id))
  const now = (id: string) => {
    for (let i = 0; i < 10 && !listed.has(id) && into.has(id); i++) id = into.get(id)!
    return id
  }

  const hires: Hire[] = []
  const jobs = new Map<string, HireJob>()
  let unplacedCents = 0
  const here = new Set<string>()
  for (const r of quotes.rows) {
    // Counted here whenever it starts, so its order there is never counted as well.
    here.add(r.project_id)
    if (r.first_day && r.first_day > today) continue
    jobs.set(r.project_id, { job: r.project_id, name: r.name, client: r.client ?? '', on: r.first_day ?? null, projectId: r.project_id })
    const found = quoteHires({ projectId: r.project_id, lines: r.lines as QuoteLine[], discountPct: Number(r.discount_pct), agreedCents: r.agreed_cents === null ? null : Number(r.agreed_cents) }, r.first_day ?? null, r.last_day ?? null)
    for (const h of found.hires) {
      const modelId = now(h.modelId)
      if (listed.has(modelId)) hires.push({ ...h, modelId })
      else unplacedCents += h.cents
    }
    unplacedCents += found.unplacedCents
  }

  const linkedHere = new Set<number>(matches.rows.filter((m) => here.has(m.project_id)).map((m) => m.opportunity_id))
  const past: RmsHireLine[] = []
  for (const r of lines.rows) {
    if (linkedHere.has(r.opportunity_id)) continue
    const on = rmsDay(r.starts_at ? new Date(r.starts_at).toISOString() : null) ?? null
    if (on && on > today) continue
    if (!jobs.has(`rms:${r.opportunity_id}`)) jobs.set(`rms:${r.opportunity_id}`, { job: `rms:${r.opportunity_id}`, name: r.subject, client: r.client, on, rmsId: r.opportunity_id, number: r.number })
    past.push({ opportunityId: r.opportunity_id, name: r.name, totalCents: Number(r.total_cents), netCents: Number(r.net_cents), undiscountedCents: Number(r.undiscounted_cents), on, qty: Number(r.quantity), until: rmsDay(r.ends_at ? new Date(r.ends_at).toISOString() : null) ?? null })
  }
  const find = productFinder(models.rows.map((r) => ({ id: r.id, name: r.name, aliases: r.aliases ?? [], lengthM: r.length_m, colour: r.colour })))
  const there = rmsHires(past, find)
  hires.push(...there.hires)
  unplacedCents += there.unplacedCents

  return { hires, unplacedCents: Math.round(unplacedCents), jobs }
}

export async function earnings(q: Queryable, today = irishToday()): Promise<Earnings> {
  const { hires, unplacedCents } = await hiresCounted(q, today)
  const days = hires.map((h) => h.on).filter((d): d is string => !!d)
  return {
    products: productEarnings(hires, today),
    since: days.length ? days.reduce((a, b) => (a < b ? a : b)) : null,
    jobs: new Set(hires.map((h) => h.job)).size,
    unplacedCents,
    today,
  }
}

/** One product's: what it earned, year by year, and the jobs it was on, latest first. */
export async function earningsOf(q: Queryable, modelId: string, today = irishToday()): Promise<ProductEarnings> {
  const { hires, jobs } = await hiresCounted(q, today)
  return productEarned(
    hires.filter((h) => h.modelId === modelId),
    jobs,
    modelId,
    today
  )
}

export function registerEarningsRoutes(app: FastifyInstance, { db }: { db: Db }) {
  app.get('/api/earnings', { config: { needs: 'money' } }, async (_req, reply): Promise<Earnings> => {
    reply.header('cache-control', 'no-store')
    return earnings(db.reads)
  })

  app.get<{ Params: { id: string } }>('/api/earnings/:id', { config: { needs: 'money' } }, async (req, reply): Promise<ProductEarnings> => {
    reply.header('cache-control', 'no-store')
    return earningsOf(db.reads, req.params.id.slice(0, 64))
  })
}
