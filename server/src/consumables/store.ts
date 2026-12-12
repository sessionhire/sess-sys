import type { Consumable, ConsumableUse } from '@sh/shared'
import type { Queryable } from '../db.ts'

/** Reading consumables back as devices see them (ADR 0285). */

type Row = Record<string, any>

export async function getConsumable(q: Queryable, modelId: string): Promise<Consumable | undefined> {
  const { rows } = await q.query<Row>('SELECT model_id, reorder_at, set_at FROM consumables WHERE model_id = $1', [modelId])
  const r = rows[0]
  return r ? { id: r.model_id, reorderAt: r.reorder_at ?? null, setAt: new Date(r.set_at).toISOString() } : undefined
}

export async function getConsumableUse(q: Queryable, id: string): Promise<ConsumableUse | undefined> {
  const { rows } = await q.query<Row>('SELECT id, project_id, model_id, qty, by_person, at FROM consumable_uses WHERE id = $1', [id])
  const r = rows[0]
  return r ? { id: r.id, projectId: r.project_id, modelId: r.model_id, qty: r.qty, by: r.by_person ?? null, at: new Date(r.at).toISOString() } : undefined
}
