import type { AppReport, AppReports } from '@sh/shared'
import type { Queryable } from '../db.ts'

/** The most settled ones the office's list goes back to. */
const SETTLED_SHOWN = 100

const FIELDS = `r.id, r.kind, r.what, r.state, r.sent_at`
type Row = Pick<AppReport, 'id' | 'kind' | 'what' | 'state'> & { sent_at: Date | string }
const toReport = (r: Row): AppReport => ({ id: r.id, kind: r.kind, what: r.what, state: r.state, sentAt: new Date(r.sent_at).toISOString() })

/** What one person sent, newest first, for their own page. */
export async function reportsBy(q: Queryable, personId: string): Promise<AppReport[]> {
  const { rows } = await q.query<Row>(`SELECT ${FIELDS} FROM app_reports r WHERE r.person_id = $1 ORDER BY r.sent_at DESC, r.id`, [personId])
  return rows.map(toReport)
}

/** Every open one, newest first, then the latest settled. */
export async function allReports(q: Queryable): Promise<AppReports> {
  const { rows } = await q.query<Row & { device: string | null; person_id: string | null; name: string | null }>(
    `SELECT * FROM (
       SELECT ${FIELDS}, r.device, r.person_id, p.name, r.settled_at, row_number() OVER (PARTITION BY r.state = 'open' ORDER BY r.settled_at DESC NULLS LAST, r.sent_at DESC) AS n
         FROM app_reports r LEFT JOIN people p ON p.id = r.person_id
     ) l WHERE l.state = 'open' OR l.n <= $1
     ORDER BY l.state = 'open' DESC, l.n`,
    [SETTLED_SHOWN]
  )
  return { reports: rows.map((r) => ({ ...toReport(r), device: r.device, from: r.person_id ? { id: r.person_id, name: r.name ?? 'Someone' } : null })) }
}
