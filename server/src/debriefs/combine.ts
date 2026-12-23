import { DEBRIEF_QUESTIONS, type DebriefKey } from '@sh/shared'
import { emit, emitRemoved, type Ctx } from '../kernel.ts'
import { debriefBy, getDebrief } from './store.ts'

/**
 * Debriefs (ADR 0257) when two people are made one, or two jobs (ADR 0305): each goes to the one kept. Somebody writes one
 * of a job, so where that leaves two by the same person of the same job, they are one debrief with what each said, the one
 * already there first; nothing is cut, however long the two come to together.
 */
export async function moveDebriefs(ctx: Ctx, by: 'project_id' | 'by_person', into: string, from: readonly string[]) {
  const { rows } = await ctx.tx.query<{ id: string }>(`SELECT id FROM debriefs WHERE ${by} = ANY($1::text[]) ORDER BY saved_at, id`, [from])
  for (const { id } of rows) {
    const d = (await getDebrief(ctx.tx, id, true))!
    const [job, who] = by === 'project_id' ? [into, d.by] : [d.jobId, into]
    const kept = who ? await debriefBy(ctx.tx, job, who) : undefined
    if (!kept) {
      await ctx.tx.query(`UPDATE debriefs SET ${by} = $2 WHERE id = $1`, [id, into])
      await emit(ctx, 'debrief', id, await getDebrief(ctx.tx, id))
      continue
    }
    const both = (k: DebriefKey) => [...new Set([kept[k].trim(), d[k].trim()].filter(Boolean))].join('\n\n')
    await ctx.tx.query('UPDATE debriefs k SET wrong = $3, unused = $4, venue = $5, saved_at = greatest(k.saved_at, d.saved_at) FROM debriefs d WHERE k.id = $1 AND d.id = $2', [
      kept.id,
      id,
      ...DEBRIEF_QUESTIONS.map((q) => both(q.key)),
    ])
    await ctx.tx.query('DELETE FROM debriefs WHERE id = $1', [id])
    await emitRemoved(ctx, 'debrief', id)
    await emit(ctx, 'debrief', kept.id, await getDebrief(ctx.tx, kept.id))
  }
}
