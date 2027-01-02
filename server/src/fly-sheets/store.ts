import { bySheetName, contentOf, sheetForCrew, type FlyContent, type FlyIssue, type FlySheet } from '@sh/shared'
import type { Queryable } from '../db.ts'
import { emit, type Ctx } from '../kernel.ts'

/** Reading jobs' fly sheets back as devices see them (ADR 0390). */

type Row = Record<string, any>
const iso = (d: unknown) => new Date(d as string).toISOString()

/** What's kept of an issue beside its version, who and when, which are columns of their own. */
type KeptIssue = Pick<FlyIssue, 'sheet' | 'rows' | 'changes'>

const READ = `SELECT s.id, s.project_id, s.content, s.rev, s.issued, s.issued_version, s.issued_at, s.issued_by,
    coalesce((SELECT jsonb_agg(jsonb_build_object('row', t.line, 'on', t.ticked, 'version', t.version, 'by', t.by_person, 'at', t.at) ORDER BY t.line) FROM fly_sheet_ticks t WHERE t.sheet_id = s.id), '[]') AS ticks,
    coalesce((SELECT jsonb_agg(jsonb_build_object('personId', o.person_id, 'version', o.version, 'at', o.at) ORDER BY o.person_id) FROM fly_sheet_opened o WHERE o.sheet_id = s.id), '[]') AS opened
  FROM fly_sheets s`

const toSheet = (r: Row): FlySheet => ({
  id: r.id,
  jobId: r.project_id,
  ...contentOf(r.content as FlyContent),
  rev: r.rev,
  issued: r.issued ? { version: r.issued_version, at: iso(r.issued_at), by: r.issued_by ?? null, ...(r.issued as KeptIssue) } : null,
  ticks: (r.ticks as Row[]).map((t) => ({ row: t.row, on: t.on, version: t.version, by: t.by ?? null, at: iso(t.at) })),
  opened: (r.opened as Row[]).map((o) => ({ personId: o.personId, version: o.version, at: iso(o.at) })),
})

export async function getFlySheet(q: Queryable, id: string): Promise<FlySheet | undefined> {
  const { rows } = await q.query(`${READ} WHERE s.id = $1`, [id])
  return rows[0] ? toSheet(rows[0]) : undefined
}

/** A job's fly sheets the crew have, as they were issued, by name, with who has opened them for the server's own pages. */
export async function issuedSheetsOf(q: Queryable, jobId: string): Promise<FlySheet[]> {
  const { rows } = await q.query(`${READ} WHERE s.project_id = $1 AND s.issued IS NOT NULL`, [jobId])
  return rows
    .map(toSheet)
    .flatMap((s) => {
      const issued = sheetForCrew(s)
      return issued ? { ...issued, opened: s.opened } : []
    })
    .sort(bySheetName)
}

/**
 * Who issued, ticked and opened, when people brought in twice are made one (ADR 0055). Someone can have opened a sheet as
 * both of them: the later version stands.
 */
export async function moveFlySheetPeople(ctx: Ctx, into: string, from: readonly string[]) {
  const { tx } = ctx
  const ids = new Set<string>()
  const note = (rows: { id: string }[]) => rows.forEach((r) => ids.add(r.id))
  note((await tx.query<{ id: string }>('UPDATE fly_sheets SET issued_by = $1 WHERE issued_by = ANY($2::text[]) RETURNING id', [into, from])).rows)
  note((await tx.query<{ id: string }>('UPDATE fly_sheet_ticks SET by_person = $1 WHERE by_person = ANY($2::text[]) RETURNING sheet_id AS id', [into, from])).rows)
  const { rows: opened } = await tx.query<{ id: string; version: number; at: string }>(
    'DELETE FROM fly_sheet_opened WHERE person_id = ANY($1::text[]) RETURNING sheet_id AS id, version, at::text AS at',
    [from]
  )
  note(opened)
  for (const o of opened) await keepOpened(tx, o.id, into, o.version, o.at)
  for (const id of [...ids].sort()) await emit(ctx, 'flySheet', id, await getFlySheet(tx, id))
}

/** That someone has opened a version: the latest one they have, and when they first had it. */
export async function keepOpened(q: Queryable, sheetId: string, personId: string, version: number, at: string): Promise<boolean> {
  const { rows } = await q.query(
    `INSERT INTO fly_sheet_opened (sheet_id, person_id, version, at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (sheet_id, person_id) DO UPDATE SET version = $3, at = $4 WHERE fly_sheet_opened.version < $3 RETURNING sheet_id`,
    [sheetId, personId, version, at]
  )
  return rows.length > 0
}
