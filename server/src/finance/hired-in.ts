import {
  hiredInSums,
  irishToday,
  productFinder,
  quoteHiredIn,
  rmsDay,
  rmsHires,
  type HiredInSums,
  type HiredInHire,
  type QuoteLine,
  type RmsHireLine,
} from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import type { Db, Queryable } from '../db.ts'

/**
 * What we hired in, product by product (ADR 0283), for Stock › Buy or hire, for whoever sees money: worked out when
 * asked from Current RMS's orders (the hire lines it marks as sub-rent, with what the client was charged for them), the
 * jobs' kit hired in here with what their quotes charged for it (ADR 0370), and the orders to suppliers with what was
 * agreed for each line. Only a product's id and its sums leave here. A job here with an order linked to it in Current
 * RMS (ADR 0092) is counted once, by the job here.
 */

type Row = Record<string, any>

export async function hiredInNow(q: Queryable, today = irishToday()): Promise<HiredInSums> {
  const [models, gone, kit, orders, matches, lines, quotes] = await Promise.all([
    q.query<Row>('SELECT id, name, aliases, length_m::float8 AS length_m, colour FROM models WHERE NOT mistake'),
    q.query<Row>('SELECT id, merged_into FROM models WHERE mistake AND merged_into IS NOT NULL'),
    // The jobs' kit hired in, on confirmed jobs.
    q.query<Row>(
      `SELECT k.project_id, k.model_id, sum(k.subhire_qty)::int AS qty,
              (SELECT to_char(min(start_day), 'YYYY-MM-DD') FROM phases WHERE project_id = k.project_id) AS first_day
         FROM kit_lines k JOIN projects p ON p.id = k.project_id
        WHERE k.subhire_qty > 0 AND p.status = 'confirmed'
        GROUP BY k.project_id, k.model_id`,
    ),
    // The orders to suppliers not cancelled, with what was agreed for each line.
    q.query<Row>(
      `SELECT o.id, o.project_id, to_char(o.in_day, 'YYYY-MM-DD') AS in_day, o.lines,
              (SELECT to_char(min(start_day), 'YYYY-MM-DD') FROM phases WHERE project_id = o.project_id) AS first_day
         FROM subhire_orders o LEFT JOIN projects p ON p.id = o.project_id
        WHERE o.status <> 'cancelled' AND (p.id IS NULL OR p.status NOT IN ('cancelled', 'lost'))`,
    ),
    q.query<Row>('SELECT opportunity_id, project_id FROM rms_matches'),
    q.query<Row>(
      `SELECT l.opportunity_id, l.name, l.total_cents, l.quantity::float8 AS quantity, o.net_cents, o.undiscounted_cents, o.starts_at, o.ends_at
         FROM rms_lines l JOIN rms_opportunities o ON o.id = l.opportunity_id
        WHERE lower(o.state) = 'order' AND lower(o.status) NOT IN ('lost', 'dead', 'cancelled')
          AND l.kind IN ('Principal', 'Accessory') AND l.transaction_type = 'Rental' AND l.sub_rent`,
    ),
    // The last version accepted of each confirmed job's quote, for what the client was charged for kit hired in (ADR 0370).
    q.query<Row>(
      `SELECT DISTINCT ON (q.project_id) q.project_id, q.lines, q.discount_pct::float8 AS discount_pct, q.agreed_cents
         FROM quotes q JOIN projects p ON p.id = q.project_id
        WHERE q.status = 'accepted' AND p.status = 'confirmed'
        ORDER BY q.project_id, q.version DESC`,
    ),
  ])

  // A product combined into another (ADR 0231) was hired in as the one it became.
  const into = new Map<string, string>(gone.rows.map((r) => [r.id, r.merged_into]))
  const listed = new Set<string>(models.rows.map((r) => r.id))
  const now = (id: string) => {
    for (let i = 0; i < 10 && !listed.has(id) && into.has(id); i++) id = into.get(id)!
    return id
  }

  // What each job's quote charged for the part of each product it hired in: the most that hire can have cost.
  const charged = new Map<string, Map<string, number>>()
  for (const r of quotes.rows) {
    const byModel = new Map<string, number>()
    const found = quoteHiredIn({
      lines: r.lines as QuoteLine[],
      discountPct: Number(r.discount_pct),
      agreedCents: r.agreed_cents === null ? null : Number(r.agreed_cents),
    })
    for (const [id, cents] of found) byModel.set(now(id), (byModel.get(now(id)) ?? 0) + cents)
    charged.set(r.project_id, byModel)
  }

  const hires: HiredInHire[] = []
  const here = new Set<string>()
  for (const r of kit.rows) {
    here.add(r.project_id)
    const modelId = now(r.model_id)
    // A job's hire has no price agreed until an order to a supplier says one (ADR 0370): it is counted as not priced, with
    // what the client was charged for it. An order's price for the same job and product, below, takes its place.
    if (listed.has(modelId))
      hires.push({
        modelId,
        job: r.project_id,
        on: r.first_day ?? null,
        qty: Number(r.qty),
        paidCents: null,
        chargedCents: charged.get(r.project_id)?.get(modelId) ?? 0,
      })
  }
  for (const r of orders.rows) {
    if (r.project_id) here.add(r.project_id)
    const job = r.project_id ?? `order:${r.id}`
    for (const l of (r.lines ?? []) as { modelId: string; qty: number; cents: number | null }[]) {
      const modelId = now(l.modelId)
      if (!listed.has(modelId)) continue
      hires.push({ modelId, job, on: r.in_day ?? r.first_day ?? null, qty: Number(l.qty), paidCents: typeof l.cents === 'number' ? l.cents : null })
    }
  }

  const linkedHere = new Set<number>(matches.rows.filter((m) => here.has(m.project_id)).map((m) => m.opportunity_id))
  const past: RmsHireLine[] = []
  for (const r of lines.rows) {
    if (linkedHere.has(r.opportunity_id)) continue
    past.push({
      opportunityId: r.opportunity_id,
      name: r.name,
      totalCents: Number(r.total_cents),
      netCents: Number(r.net_cents),
      undiscountedCents: Number(r.undiscounted_cents),
      on: rmsDay(r.starts_at ? new Date(r.starts_at).toISOString() : null) ?? null,
      qty: Number(r.quantity),
      until: rmsDay(r.ends_at ? new Date(r.ends_at).toISOString() : null) ?? null,
    })
  }
  const find = productFinder(models.rows.map((r) => ({ id: r.id, name: r.name, aliases: r.aliases ?? [], lengthM: r.length_m, colour: r.colour })))
  for (const h of rmsHires(past, find).hires) hires.push({ modelId: h.modelId, job: h.job, on: h.on, qty: h.qty ?? 0, chargedCents: h.cents })

  return hiredInSums(hires, today)
}

export function registerHiredInRoutes(app: FastifyInstance, { db }: { db: Db }) {
  app.get('/api/hired-in', { config: { needs: 'money' } }, async (_req, reply): Promise<HiredInSums> => {
    reply.header('cache-control', 'no-store')
    return hiredInNow(db.reads)
  })
}
