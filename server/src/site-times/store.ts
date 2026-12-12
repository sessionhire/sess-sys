import type { SiteTime } from '@sh/shared'
import type { Queryable } from '../db.ts'

/** Reading hours on site back as devices see them (ADR 0284): with the booking's person and job. */

type Row = Record<string, any>

const SELECT = `SELECT t.id, t.offer_id, to_char(t.day, 'YYYY-MM-DD') AS day, t.arrived, t."left", t.by_person, t.saved_at, o.person_id, c.project_id
  FROM site_times t JOIN offers o ON o.id = t.offer_id JOIN crew_calls c ON c.id = o.call_id`

const toSiteTime = (r: Row): SiteTime => ({
  id: r.id,
  offerId: r.offer_id,
  personId: r.person_id,
  jobId: r.project_id,
  day: r.day,
  arrived: r.arrived ?? null,
  left: r.left ?? null,
  by: r.by_person ?? null,
  savedAt: new Date(r.saved_at).toISOString(),
})

export async function getSiteTime(q: Queryable, id: string): Promise<SiteTime | undefined> {
  const { rows } = await q.query(`${SELECT} WHERE t.id = $1`, [id])
  return rows[0] ? toSiteTime(rows[0]) : undefined
}

/** A booking's days said so far. */
export async function siteTimesOf(q: Queryable, offerId: string): Promise<SiteTime[]> {
  const { rows } = await q.query(`${SELECT} WHERE t.offer_id = $1 ORDER BY t.day`, [offerId])
  return rows.map(toSiteTime)
}

/** A confirmed booking as hours on site need it: whose, which job, its days. */
export async function bookingForHours(
  q: Queryable,
  offerId: string,
): Promise<{ personId: string; jobId: string | null; days: string[]; status: string } | undefined> {
  const { rows } = await q.query<Row>(
    'SELECT o.person_id, o.status, o.days, c.project_id FROM offers o JOIN crew_calls c ON c.id = o.call_id WHERE o.id = $1',
    [offerId],
  )
  const r = rows[0]
  return r ? { personId: r.person_id, jobId: r.project_id ?? null, days: r.days as string[], status: r.status } : undefined
}
