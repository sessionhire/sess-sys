import { noPaperReason, TIMESHEET_PAPER_ACTION, type FileType, type TimesheetPaperDetails } from '@sh/shared'
import { emitTimesheet, getTimesheet, isPaid } from '../crew/timesheets.ts'
import type { Db, Queryable } from '../db.ts'
import { refuseIfErased } from '../erasure/handlers.ts'
import { Refused, serverChange } from '../kernel.ts'
import { withFile, type Who } from './actions.ts'
import type { DocumentFiles } from './files.ts'
import { claimFile, queueFile } from './store.ts'

/**
 * Receipts and the freelancer's invoice, with a booking's timesheet (ADR
 * 0390): each a file in the storage, kept as documents' files are (ADR
 * 0029) and on the same list of files to delete. They travel as part of
 * the timesheet, so whoever isn't sent its amounts isn't sent them.
 */

/** Where a paper's file is kept and which timesheet it's with, for the server alone. */
export async function paperFile(
  q: Queryable,
  id: string,
): Promise<{ key: string; type: FileType; offerId: string; kind: 'receipt' | 'invoice'; number: string } | undefined> {
  const { rows } = await q.query<{ file_key: string; file_type: FileType; timesheet_id: string; kind: 'receipt' | 'invoice'; number: string }>(
    'SELECT file_key, file_type, timesheet_id, kind, number FROM timesheet_papers WHERE id = $1',
    [id],
  )
  const r = rows[0]
  return r && { key: r.file_key, type: r.file_type, offerId: r.timesheet_id, kind: r.kind, number: r.number }
}

/**
 * A receipt or an invoice put with a timesheet. The same one sent twice
 * (an id already used on it) is there once. A new invoice takes the place
 * of the one before, whose file goes, until the timesheet is paid.
 */
export function addTimesheetPaper(db: Db, files: DocumentFiles, paper: TimesheetPaperDetails, type: FileType, data: Buffer, who: Who) {
  const invoice = paper.kind === 'invoice'
  const args = {
    id: paper.offerId,
    paper: paper.id,
    kind: paper.kind,
    type,
    bytes: data.length,
    ...(invoice ? { number: paper.number, cents: paper.cents } : {}),
  }
  return withFile(files, data, (key) =>
    serverChange(db, { name: TIMESHEET_PAPER_ACTION, args, ...who }, async (ctx) => {
      await refuseIfErased(ctx.tx, TIMESHEET_PAPER_ACTION, args)
      const t = await getTimesheet(ctx.tx, paper.offerId)
      if (await paperFile(ctx.tx, paper.id)) throw new Refused({ code: 'conflict', message: 'That one is already with the timesheet.' })
      const why = noPaperReason(paper.kind, t, await isPaid(ctx.tx, paper.offerId))
      if (why) throw new Refused({ code: 'invalid', message: why })
      let replaced = false
      if (invoice) {
        const { rows } = await ctx.tx.query<{ file_key: string }>(
          `DELETE FROM timesheet_papers WHERE timesheet_id = $1 AND kind = 'invoice' RETURNING file_key`,
          [paper.offerId],
        )
        for (const r of rows) await queueFile(ctx.tx, r.file_key, true)
        replaced = rows.length > 0
      }
      await claimFile(ctx.tx, key)
      await ctx.tx.query(
        `INSERT INTO timesheet_papers (id, timesheet_id, kind, file_key, file_type, file_bytes, added_at, sent_via, number, cents)
         VALUES ($1, $2, $3, $4, $5, $6, clock_timestamp(), $7, $8, $9)`,
        [
          paper.id,
          paper.offerId,
          paper.kind,
          key,
          type,
          data.length,
          ctx.via === 'link' ? 'link' : 'app',
          invoice ? paper.number : '',
          invoice ? paper.cents : null,
        ],
      )
      if (replaced) await ctx.tx.query('UPDATE mutations SET args = $2 WHERE id = $1', [ctx.mutationId, JSON.stringify({ ...args, replaced })])
      await emitTimesheet(ctx, paper.offerId)
    }),
  )
}
