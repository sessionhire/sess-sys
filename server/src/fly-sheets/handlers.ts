import {
  contentOf,
  FLY_GONE,
  FLY_MOVED_ON,
  FLY_NO_NAME,
  FLY_SAME,
  FLY_TOO_MANY,
  asIssued,
  issuedRows,
  MOST_FLY_SHEETS,
  neededToIssue,
  takesTick,
  type CommandArgs,
} from '@sh/shared'
import { getPerson, personByEmail } from '../crew/store.ts'
import { emit, emitRemoved, Refused, type Ctx } from '../kernel.ts'
import { getProject } from '../projects/store.ts'
import { getFlySheet, keepOpened } from './store.ts'

/**
 * Jobs' fly sheets (ADR 0390). What's typed is the office's until it's issued, by someone with a name, of exactly what
 * they checked. Ticks and opens come from the app or a person's own link, which has checked whose it is. Nothing here
 * contacts anyone.
 */

type FlySheetCommand = 'flySheet.save' | 'flySheet.issue' | 'flySheet.remove' | 'flySheet.tick' | 'flySheet.open'
type Handler<N extends FlySheetCommand> = (ctx: Ctx, args: CommandArgs<N>) => Promise<void>

/** Whoever is doing it: the signed-in account's person, or, on a link or with sign-in off, whoever that names. */
async function whoever(ctx: Ctx, named: string | null | undefined): Promise<string | null> {
  if (ctx.user) return (await personByEmail(ctx.tx, ctx.user.email))?.id ?? null
  return named ? ((await getPerson(ctx.tx, named))?.id ?? null) : null
}

const gone = () => new Refused({ code: 'not-found', message: FLY_GONE })

export const flySheetHandlers: { [N in FlySheetCommand]: Handler<N> } = {
  async 'flySheet.save'(ctx, a) {
    // Held, so two sheets added at once are counted one after the other, and a job being removed takes this with it.
    if (!(await getProject(ctx.tx, a.jobId, true))) throw new Refused({ code: 'not-found', message: 'That job no longer exists.' })
    const was = await getFlySheet(ctx.tx, a.id)
    // Its job may have been made part of another since the device last heard; the sheet stays with the one it's on.
    if (!was) {
      const { rows } = await ctx.tx.query<{ n: number }>('SELECT count(*)::int AS n FROM fly_sheets WHERE project_id = $1', [a.jobId])
      if (rows[0]!.n >= MOST_FLY_SHEETS) throw new Refused({ code: 'conflict', message: FLY_TOO_MANY })
    }
    await ctx.tx.query(
      `INSERT INTO fly_sheets (id, project_id, content) VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (id) DO UPDATE SET content = $3::jsonb, rev = fly_sheets.rev + 1`,
      [a.id, a.jobId, JSON.stringify(contentOf(a))]
    )
    await emit(ctx, 'flySheet', a.id, await getFlySheet(ctx.tx, a.id))
  },

  async 'flySheet.issue'(ctx, a) {
    const s = await getFlySheet(ctx.tx, a.id)
    if (!s) throw gone()
    if (s.rev !== a.rev) throw new Refused({ code: 'conflict', message: FLY_MOVED_ON })
    if (asIssued(s)) throw new Refused({ code: 'conflict', message: FLY_SAME })
    const missing = neededToIssue(s)
    if (missing.length) throw new Refused({ code: 'invalid', message: `It can't be issued without ${missing.join(' and ')}.` })
    const by = await whoever(ctx, a.by)
    if (!by) throw new Refused({ code: 'forbidden', message: FLY_NO_NAME })
    const { version, rows, changes } = issuedRows(s, s.issued)
    await ctx.tx.query('UPDATE fly_sheets SET issued = $2::jsonb, issued_version = $3, issued_at = now(), issued_by = $4 WHERE id = $1', [
      a.id,
      JSON.stringify({ sheet: contentOf(s), rows, changes }),
      version,
      by,
    ])
    await emit(ctx, 'flySheet', a.id, await getFlySheet(ctx.tx, a.id))
  },

  async 'flySheet.remove'(ctx, a) {
    // Removed once is removed: a second device's Remove finds nothing to do.
    const { rows } = await ctx.tx.query('DELETE FROM fly_sheets WHERE id = $1 RETURNING id', [a.id])
    if (rows.length) await emitRemoved(ctx, 'flySheet', a.id)
  },

  async 'flySheet.tick'(ctx, a) {
    const s = await getFlySheet(ctx.tx, a.id)
    if (!s?.issued) throw gone()
    // One made on a line that has changed since, or older than what's there, says nothing now: kept out without a word, as
    // the phone that sent it is told what the sheet says now.
    if (!takesTick(s.issued, s.ticks.find((t) => t.row === a.row), a)) return
    await ctx.tx.query(
      `INSERT INTO fly_sheet_ticks (sheet_id, line, ticked, version, by_person, at) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (sheet_id, line) DO UPDATE SET ticked = $3, version = $4, by_person = $5, at = $6`,
      [a.id, a.row, a.on, a.version, await whoever(ctx, a.by), a.at]
    )
    await emit(ctx, 'flySheet', a.id, await getFlySheet(ctx.tx, a.id))
  },

  async 'flySheet.open'(ctx, a) {
    const s = await getFlySheet(ctx.tx, a.id)
    if (!s?.issued) throw gone()
    const by = await whoever(ctx, a.by)
    if (!by) return
    if (await keepOpened(ctx.tx, a.id, by, Math.min(a.version, s.issued.version), a.at)) await emit(ctx, 'flySheet', a.id, await getFlySheet(ctx.tx, a.id))
  },
}
