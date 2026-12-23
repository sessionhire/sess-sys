import type { EntityName } from '@sh/shared'
import type { Queryable } from './db.ts'
import { emit, type Ctx } from './kernel.ts'

/**
 * Making two records of the same thing one (ADR 0305): two people who are one person (crew/merge.ts), or two jobs that are
 * one job (projects/merge.ts). Whatever names the one going names the one kept from then on, and devices are told of each
 * record as it moves. Each of the two lists every place its id is kept, and a test reads the database for one in no list
 * (server/test/combine-places.test.ts), so a table made later can't be forgotten: left out, it would stop the combining,
 * or lose what it holds.
 */

/** A table whose rows name a person or a job in a column, or in several, and nothing else has to change with it. */
export interface Place {
  table: string
  columns: readonly string[]
  /** How devices are told of a row that moved, by its id. Without it, devices never see these rows. */
  told?: (ctx: Ctx, id: string) => Promise<void>
}

/** Told by reading the record again. One that reads as nothing isn't sent: a deleted version of a quote moves too (ADR 0135). */
export const as = (entity: EntityName, read: (q: Queryable, id: string) => Promise<unknown>): Place['told'] => async (ctx, id) => {
  const record = await read(ctx.tx, id)
  if (record) await emit(ctx, entity, id, record)
}

/** Every row of these places that names one of `from` names `into`, and is told to devices once, however many of its columns did. */
export async function movePlaces(ctx: Ctx, places: readonly Place[], into: string, from: readonly string[]) {
  for (const p of places) {
    const set = p.columns.map((c) => `${c} = CASE WHEN ${c} = ANY($2::text[]) THEN $1::text ELSE ${c} END`).join(', ')
    const { rows } = await ctx.tx.query<{ id: string }>(`UPDATE ${p.table} SET ${set} WHERE ${p.columns.map((c) => `${c} = ANY($2::text[])`).join(' OR ')}${p.told ? ' RETURNING id' : ''}`, [into, from])
    if (p.told) for (const id of rows.map((r) => r.id).sort()) await p.told(ctx, id)
  }
}
