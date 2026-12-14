import { addDays, LOAD_OUT_DAYS_AFTER, stepId, type LoadOut, type LoadOutShort } from '@sh/shared'
import type { Queryable } from '../db.ts'

/** Reading jobs' load-out checks back as devices see them, and the list a check is made against (ADR 0302). */

type Row = Record<string, any>

const toLoadOut = (r: Row): LoadOut => ({
  id: r.id,
  jobId: r.project_id,
  by: r.by_person ?? null,
  pieces: r.pieces,
  short: (r.short ?? []) as LoadOutShort[],
  savedAt: new Date(r.saved_at).toISOString(),
})

export async function getLoadOut(q: Queryable, id: string): Promise<LoadOut | undefined> {
  const { rows } = await q.query('SELECT id, project_id, by_person, pieces, short, saved_at FROM load_outs WHERE id = $1', [id])
  return rows[0] ? toLoadOut(rows[0]) : undefined
}

export async function loadOutOf(q: Queryable, jobId: string): Promise<LoadOut | undefined> {
  const { rows } = await q.query('SELECT id, project_id, by_person, pieces, short, saved_at FROM load_outs WHERE project_id = $1', [jobId])
  return rows[0] ? toLoadOut(rows[0]) : undefined
}

/** A line of the list the van is checked against: a product, and how many of it the job has with it. */
export interface LoadOutLine {
  modelId: string
  name: string
  qty: number
  /** Whether it was counted onto the van, rather than taken from the kit list. */
  counted: boolean
}

/**
 * What a job has with it, a product a line, by name (ADR 0302). Where the pick list counted a product out, it's what
 * was counted out and isn't back; a product nobody counted is taken from the kit list, as most jobs' kit still is.
 * Once the van was closed as loaded (ADR 0300) with some of it counted, a line that was never counted didn't go, and is
 * left off: the crew chief isn't asked for what the warehouse said stayed behind. Kit already reported missing from the
 * job isn't asked for again.
 */
export async function loadOutList(q: Queryable, jobId: string): Promise<LoadOutLine[]> {
  const { rows } = await q.query<{ model_id: string; name: string; kit: number; out: number; back: number; moved: boolean; missing: number }>(
    `WITH kit AS (SELECT model_id, sum(qty)::int AS n FROM kit_lines WHERE project_id = $1 GROUP BY model_id),
          mv AS (SELECT model_id,
                        coalesce(sum(qty) FILTER (WHERE direction = 'out'), 0)::int AS out,
                        coalesce(sum(qty) FILTER (WHERE direction = 'in'), 0)::int AS back
                   FROM movements WHERE project_id = $1 GROUP BY model_id),
          gone AS (SELECT model_id, sum(qty)::int AS n FROM faults WHERE project_id = $1 AND kind = 'missing' AND closed_at IS NULL GROUP BY model_id)
     SELECT m.id AS model_id, m.name, coalesce(kit.n, 0) AS kit, coalesce(mv.out, 0) AS out, coalesce(mv.back, 0) AS back, mv.model_id IS NOT NULL AS moved,
            coalesce(gone.n, 0) AS missing
       FROM models m LEFT JOIN kit ON kit.model_id = m.id LEFT JOIN mv ON mv.model_id = m.id LEFT JOIN gone ON gone.model_id = m.id
      WHERE kit.model_id IS NOT NULL OR mv.model_id IS NOT NULL
      ORDER BY lower(m.name), m.id`,
    [jobId],
  )
  const anyCounted = rows.some((r) => r.out > 0)
  const { rows: prep } = await q.query('SELECT 1 FROM job_steps WHERE id = $1 AND done_at IS NOT NULL', [stepId(jobId, 'prep')])
  const closed = anyCounted && prep.length > 0
  return rows
    .map((r) => {
      const counted = r.out > 0
      const went = counted ? r.out - r.back : r.moved || closed ? 0 : r.kit
      return { modelId: r.model_id, name: r.name, qty: Math.max(0, went - r.missing), counted }
    })
    .filter((l) => l.qty > 0)
}

/** The jobs a person is booked on: said yes to, or confirmed. */
async function bookedOn(q: Queryable, personId: string): Promise<string[]> {
  const { rows } = await q.query<{ project_id: string }>(
    'SELECT DISTINCT c.project_id FROM offers o JOIN crew_calls c ON c.id = o.call_id WHERE o.person_id = $1 AND o.status = ANY($2::text[]) AND c.project_id IS NOT NULL',
    [personId, ['accepted', 'confirmed']],
  )
  return rows.map((r) => r.project_id)
}

/** A job someone can check the load-out of on their link, with the check once it's made. */
export interface LinkLoadOutJob {
  id: string
  name: string
  span: { start: string; end: string }
  checked?: LoadOut
}

/**
 * The jobs whose load-out a person's link offers (ADR 0302): a gig or dry hire going ahead with kit, from its first day
 * until LOAD_OUT_DAYS_AFTER past its last, that they ran the day on (the contact on the day of one of its parts) or,
 * where the office named nobody to run it, that they're booked on. The one ending soonest first. Their page has read
 * their bookings already and gives the jobs, so it costs no second read of the offers.
 */
export async function loadOutsFor(q: Queryable, personId: string, today: string, booked?: readonly string[]): Promise<LinkLoadOutJob[]> {
  const { rows } = await q.query<{ id: string; name: string; start: string; end: string }>(
    `SELECT p.id, p.name, min(ph.start_day)::text AS start, max(ph.end_day)::text AS "end"
       FROM projects p JOIN phases ph ON ph.project_id = p.id
      WHERE p.status = 'confirmed' AND coalesce(p.kind, 'gig') IN ('gig', 'hire')
        AND (EXISTS (SELECT 1 FROM kit_lines k WHERE k.project_id = p.id) OR EXISTS (SELECT 1 FROM movements mv WHERE mv.project_id = p.id))
        AND (p.id IN (SELECT project_id FROM phases WHERE contact_id = $1)
             OR (NOT EXISTS (SELECT 1 FROM phases x WHERE x.project_id = p.id AND x.contact_id IS NOT NULL)
                 AND p.id = ANY($2::text[])))
      GROUP BY p.id, p.name
     HAVING min(ph.start_day) <= $3::date AND max(ph.end_day) >= $4::date
      ORDER BY max(ph.end_day), p.name`,
    [personId, booked ?? (await bookedOn(q, personId)), today, addDays(today, -LOAD_OUT_DAYS_AFTER)],
  )
  return Promise.all(
    rows.map(async (r) => {
      const checked = await loadOutOf(q, r.id)
      return { id: r.id, name: r.name, span: { start: r.start, end: r.end }, ...(checked ? { checked } : {}) }
    }),
  )
}

export async function loadOutFor(q: Queryable, personId: string, jobId: string, today: string): Promise<LinkLoadOutJob | undefined> {
  return (await loadOutsFor(q, personId, today)).find((j) => j.id === jobId)
}
