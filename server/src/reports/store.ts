import type { AppReport, AppReports, ShotType } from '@sh/shared'
import type { Queryable } from '../db.ts'

/** The most settled ones the office's list goes back to. */
const SETTLED_SHOWN = 100

const FIELDS = `r.id, r.kind, r.what, r.state, r.sent_at, ARRAY(SELECT s.id FROM app_report_shots s WHERE s.report_id = r.id ORDER BY s.place) AS shots`
type Row = Pick<AppReport, 'id' | 'kind' | 'what' | 'state' | 'shots'> & { sent_at: Date | string }
const toReport = (r: Row): AppReport => ({ id: r.id, kind: r.kind, what: r.what, state: r.state, shots: r.shots, sentAt: new Date(r.sent_at).toISOString() })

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

/** Where one screenshot of a report is kept, and what it is, for the server alone. */
export async function shotOf(q: Queryable, report: string, shot: string): Promise<{ key: string; type: ShotType } | undefined> {
  const { rows } = await q.query<{ key: string; type: ShotType }>('SELECT file_key AS key, file_type AS type FROM app_report_shots WHERE id = $1 AND report_id = $2', [shot, report])
  return rows[0]
}

/** The files of a person's screenshots, on the list of files to delete: they're being erased (ADR 0027), and a screen of theirs can show anything. */
export async function queueShotsOf(q: Queryable, personId: string) {
  await q.query(
    `INSERT INTO document_files_to_delete (key, since, after)
       SELECT s.file_key, now(), now() FROM app_report_shots s JOIN app_reports r ON r.id = s.report_id WHERE r.person_id = $1
     ON CONFLICT (key) DO UPDATE SET after = now()`,
    [personId]
  )
}
