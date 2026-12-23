import { taskIdFor, taskIdPart, type Task } from '@sh/shared'
import { emit, emitRemoved, type Ctx } from '../kernel.ts'
import { getTask } from './store.ts'

/** Whether someone else has this task of a job kept, so the day another's was planned for isn't theirs to have. */
async function someoneElses(ctx: Ctx, was: string, now: string): Promise<boolean> {
  const { rows } = await ctx.tx.query<{ was: string | null; now: string | null }>(
    'SELECT (SELECT owner_id FROM job_steps WHERE id = substr($1, 6)) AS was, (SELECT owner_id FROM job_steps WHERE id = substr($2, 6)) AS now',
    [was, now],
  )
  return rows[0]!.now !== null && rows[0]!.now !== rows[0]!.was
}

/**
 * What the to-do list keeps about a task the app works out is kept under the task's own id, which says the job or the
 * person it's about (ADR 0286). Two of them made one (ADR 0305), the app works the task out for the one kept, so what was
 * said moves to that one's id: who has it and the day they mean to do it, how long it takes, and whether to do it first.
 * What was already said of the kept one's own stands, and only what it hasn't got is filled in.
 *
 * A person's tasks are the same tasks under another record of them (a certificate running out, a job to say how it went),
 * so one dismissed or said done stays so. A job's aren't: the job kept has its own days, crew and kit, and one dismissed
 * for a part of it could hide what the whole job still needs, so it's asked again.
 *
 * Before a job's own steps are made one (projects/merge.ts), as this reads who has each.
 */
export async function moveTaskIds(ctx: Ctx, about: 'job' | 'person', into: string, from: readonly string[]) {
  const { rows } = await ctx.tx.query<{ id: string }>(`SELECT id FROM tasks WHERE kind = 'auto' AND EXISTS (SELECT 1 FROM unnest($1::text[]) p WHERE strpos(id, p) > 0) ORDER BY id`, [
    from.map(taskIdPart),
  ])
  for (const { id } of rows) {
    const to = from.map((f) => taskIdFor(id, about, f, into)).find((x) => x !== undefined)
    if (!to) continue
    const was = (await getTask(ctx.tx, id, true))!
    const kept = await getTask(ctx.tx, to, true)
    if (!kept && about === 'person') {
      await ctx.tx.query('UPDATE tasks SET id = $2 WHERE id = $1', [id, to])
    } else {
      // Who has it and the day they mean to do it go together: a day planned for one person isn't another's.
      const theirs = kept && (kept.ownerId || kept.planOn) ? kept : id.startsWith('step.') && (await someoneElses(ctx, id, to)) ? { ownerId: null, planOn: null } : was
      const said: Pick<Task, 'ownerId' | 'planOn' | 'minutes' | 'first'> = { ownerId: theirs.ownerId, planOn: theirs.planOn, minutes: kept?.minutes ?? was.minutes, first: was.first || (kept?.first ?? false) }
      if (said.ownerId || said.planOn || said.minutes !== null || said.first)
        await ctx.tx.query(
          `INSERT INTO tasks (id, kind, owner_id, plan_on, minutes, first, made_by, made_at) SELECT $2, 'auto', $3, $4, $5, $6, made_by, made_at FROM tasks WHERE id = $1
           ON CONFLICT (id) DO UPDATE SET owner_id = $3, plan_on = $4, minutes = $5, first = $6`,
          [id, to, said.ownerId, said.planOn, said.minutes, said.first],
        )
      await ctx.tx.query('DELETE FROM tasks WHERE id = $1', [id])
    }
    await emitRemoved(ctx, 'task', id)
    const now = await getTask(ctx.tx, to)
    if (now && JSON.stringify(now) !== JSON.stringify(kept)) await emit(ctx, 'task', to, now)
  }
}
