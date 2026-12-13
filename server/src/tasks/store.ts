import type { Task, TaskKind, TaskRaised } from '@sh/shared'
import type { Queryable } from '../db.ts'

/** Reading the to-do list's kept tasks back as devices see them (ADR 0286). */

const stamp = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS ${col}`
const COLS = `id, kind, raised, thread_id, opens, answer, minutes, title, note, project_id, owner_id, to_char(due_on, 'YYYY-MM-DD') AS due_on, to_char(plan_on, 'YYYY-MM-DD') AS plan_on, repeat, to_char(last_done_on, 'YYYY-MM-DD') AS last_done_on, to_char(last_due_on, 'YYYY-MM-DD') AS last_due_on, first, ${stamp('done_at')}, done_by, ${stamp('dismissed_at')}, dismissed_by, made_by, ${stamp('made_at')}`

type Row = Record<string, any>

const toTask = (r: Row): Task => ({
  id: r.id,
  kind: r.kind as TaskKind,
  raised: (r.raised as TaskRaised | null) ?? null,
  threadId: r.thread_id ?? null,
  opens: r.opens ?? null,
  answer: r.answer ?? '',
  minutes: r.minutes ?? null,
  title: r.title,
  note: r.note,
  jobId: r.project_id ?? null,
  ownerId: r.owner_id ?? null,
  dueOn: r.due_on ?? null,
  planOn: r.plan_on ?? null,
  repeat: r.repeat ?? null,
  lastDoneOn: r.last_done_on ?? null,
  lastDueOn: r.last_due_on ?? null,
  first: r.first,
  doneAt: r.done_at ?? null,
  doneBy: r.done_by ?? null,
  dismissedAt: r.dismissed_at ?? null,
  dismissedBy: r.dismissed_by ?? null,
  madeBy: r.made_by ?? null,
  madeAt: r.made_at,
})

export async function getTask(q: Queryable, id: string, lock = false): Promise<Task | undefined> {
  const { rows } = await q.query(`SELECT ${COLS} FROM tasks WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id])
  return rows[0] ? toTask(rows[0]) : undefined
}
