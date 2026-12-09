import { accessoryIdeas, type AccessoryIdea, type RmsAccessoryLine, type RmsProductCount } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import type { Db, Queryable } from '../db.ts'

/**
 * Accessories suggested from Current RMS's past quotes (ADR 0245, step 3), for whoever runs the stock: which product
 * went out under which, read from the server's copy of the quotes (ADR 0078) and matched to the stock list as it is
 * now. No price leaves here, only that a line was charged. Accepting one is the product's own list changing, by the
 * device as any change is; dropping one is kept here, so it isn't suggested again.
 */

type Row = Record<string, any>
const isId = (x: unknown): x is string => typeof x === 'string' && x.length >= 1 && x.length <= 64

/** What the past quotes suggest now, for every product. */
export async function suggestedAccessories(q: Queryable): Promise<AccessoryIdea[]> {
  const [lines, counts, models, dropped] = await Promise.all([
    // An accessory's path is its product's with one more step: "0001-0002-0001" is under "0001-0002".
    q.query<Row>(
      `SELECT a.opportunity_id, p.item_id AS product_id, p.name AS product, p.quantity::float8 AS product_qty,
              a.item_id AS accessory_id, a.name AS accessory, a.quantity::float8 AS qty, a.unit_cents
         FROM rms_lines a JOIN rms_lines p ON p.opportunity_id = a.opportunity_id AND p.path = regexp_replace(a.path, '-[^-]*$', '')
        WHERE a.kind = 'Accessory' AND a.item_type = 'Product' AND p.item_type = 'Product' AND a.path LIKE '%-%'`
    ),
    q.query<Row>(
      `SELECT item_id AS product_id, name AS product, count(DISTINCT opportunity_id)::int AS quotes
         FROM rms_lines WHERE kind = 'Principal' AND item_type = 'Product' GROUP BY item_id, name`
    ),
    q.query<Row>('SELECT id, name, aliases, list_id, rack_part, accessories FROM models WHERE NOT mistake'),
    q.query<Row>('SELECT model_id, accessory_id FROM rms_accessories_dropped'),
  ])
  return accessoryIdeas(
    lines.rows.map(
      (r): RmsAccessoryLine => ({
        opportunityId: r.opportunity_id,
        productId: r.product_id,
        product: r.product,
        productQty: Number(r.product_qty),
        accessoryId: r.accessory_id,
        accessory: r.accessory,
        qty: Number(r.qty),
        unitCents: Number(r.unit_cents),
      })
    ),
    counts.rows.map((r): RmsProductCount => ({ productId: r.product_id, product: r.product, quotes: r.quotes })),
    models.rows.map((r) => ({ id: r.id, name: r.name, aliases: r.aliases ?? [], ...(r.list_id ? { listId: r.list_id } : {}), rackPart: r.rack_part, accessories: r.accessories ?? [] })),
    dropped.rows.map((r) => ({ of: r.model_id, modelId: r.accessory_id }))
  )
}

export function registerRmsAccessoryRoutes(app: FastifyInstance, { db }: { db: Db }) {
  app.get('/api/rms/accessories', { config: { needs: 'stock' } }, async (_req, reply): Promise<{ ideas: AccessoryIdea[] }> => {
    reply.header('cache-control', 'no-store')
    return { ideas: await suggestedAccessories(db.reads) }
  })

  // Not an accessory of that product, or one after all: the office's word, kept here. Nothing in Current RMS changes.
  app.post<{ Body: { of?: unknown; modelId?: unknown; dropped?: unknown } }>('/api/rms/accessories/dropped', { config: { needs: 'stock' } }, async (req, reply) => {
    const { of, modelId, dropped } = req.body ?? {}
    if (!isId(of) || !isId(modelId) || typeof dropped !== 'boolean') return reply.code(400).send({ error: 'Which accessory, of which product?' })
    if (dropped)
      await db.query('INSERT INTO rms_accessories_dropped (model_id, accessory_id, set_by) VALUES ($1, $2, $3) ON CONFLICT (model_id, accessory_id) DO NOTHING', [of, modelId, req.user?.email ?? ''])
    else await db.query('DELETE FROM rms_accessories_dropped WHERE model_id = $1 AND accessory_id = $2', [of, modelId])
    return { dropped }
  })
}
