import { debriefAsked, type Debrief, type ProjectKind, type ProjectStatus } from '@sh/shared'
import type { LinkDebriefJob } from '../crew/debrief-page.ts'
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

/**
 * The jobs a person ran the day on, the contact on the day of one of its parts, that their own link offers a debrief of
 * (ADR 0257, step 3): a gig or dry hire going ahead, from its last day until DEBRIEF_ASK_DAYS after, with theirs if
 * written. Latest first.
 */
export async function ranTheDayOn(q: Queryable, personId: string, today: string): Promise<LinkDebriefJob[]> {
  const { rows } = await q.query<{ id: string; name: string; status: ProjectStatus; kind: ProjectKind; start: string; end: string }>(
    `SELECT p.id, p.name, p.status, p.kind, min(ph.start_day)::text AS start, max(ph.end_day)::text AS "end"
       FROM projects p JOIN phases ph ON ph.project_id = p.id
      WHERE p.id IN (SELECT project_id FROM phases WHERE contact_id = $1)
      GROUP BY p.id, p.name, p.status, p.kind`,
    [personId],
  )
  const jobs = rows
    .map((r) => ({ id: r.id, name: r.name, status: r.status, kind: r.kind, span: { start: r.start, end: r.end } }))
    .filter((j) => debriefAsked(j, today))
    .sort((a, b) => b.span.end.localeCompare(a.span.end))
  return Promise.all(
    jobs.map(async (j) => {
      const mine = await debriefBy(q, j.id, personId)
      return { id: j.id, name: j.name, span: j.span, ...(mine ? { mine } : {}) }
    }),
  )
}

/** One of those, by its id: undefined when it isn't theirs to answer now. */
export async function ranTheDayOnJob(q: Queryable, personId: string, jobId: string, today: string): Promise<LinkDebriefJob | undefined> {
  return (await ranTheDayOn(q, personId, today)).find((j) => j.id === jobId)
}
