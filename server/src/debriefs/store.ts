import type { Debrief } from '@sh/shared'
import type { Queryable } from '../db.ts'

/** Reading jobs' debriefs back as devices see them (ADR 0257). */

const COLS = `id, project_id, by_person, wrong, unused, venue, saved_at`

type Row = Record<string, any>

const toDebrief = (r: Row): Debrief => ({
  id: r.id,
  jobId: r.project_id,
  by: r.by_person ?? null,
  wrong: r.wrong,
  unused: r.unused,
  venue: r.venue,
  savedAt: new Date(r.saved_at).toISOString(),
})

export async function getDebrief(q: Queryable, id: string, lock = false): Promise<Debrief | undefined> {
  const { rows } = await q.query(`SELECT ${COLS} FROM debriefs WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id])
  return rows[0] ? toDebrief(rows[0]) : undefined
}

/** The one this person wrote of a job, if they have. */
export async function debriefBy(q: Queryable, jobId: string, personId: string): Promise<Debrief | undefined> {
  const { rows } = await q.query(`SELECT ${COLS} FROM debriefs WHERE project_id = $1 AND by_person = $2`, [jobId, personId])
  return rows[0] ? toDebrief(rows[0]) : undefined
}
