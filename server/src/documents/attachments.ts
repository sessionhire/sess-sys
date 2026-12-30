import { ARRAYCALC_KIND, ATTACHMENT_FILE_ACTION, isArrayCalc, CREW_BY_DEFAULT, type Attachment, type AttachmentDetails, type AttachmentOwner, type CommandArgs, type FileType, newId, PLAN_3D, PLAN_3D_KIND, PLAN_VERSIONS_KEPT, type PlanVersion, roomsOf, VENUE_CORRECTED_ACTION, VENUE_PUT_BACK_ACTION } from '@sh/shared'
import type { Db, Queryable } from '../db.ts'
import { emit, emitRemoved, Refused, serverChange, type Ctx } from '../kernel.ts'
import { getClient, getProject, getVenue } from '../projects/store.ts'
import { detailsToSave, recordArgs, withFile, type Who } from './actions.ts'
import type { DocumentFiles } from './files.ts'
import { claimFile, queueFile } from './store.ts'
import { jobRoomPlans, removeLayoutsIn, sendLayoutsIn } from './venue-layout.ts'
import { removeMarksOf, sendMarksOf } from './venue-marks.ts'
import { removeSightsOf, sendSightsOf } from './venue-sights.ts'

/**
 * Documents kept on venues, clients (ADR 0032) and jobs (ADR 0196): a venue's tech spec or
 * floor plan, a client's contract or purchase order, a job's stage plot, each a file, a link,
 * or both. Files go where people's documents' files go (ADR 0029), on the
 * same list of files to delete, so everything that list promises holds
 * for them too. One table, with a column for each owner and exactly one
 * of them set, so the database itself keeps every one on something real.
 */

const DOC = `id, venue_id, client_id, project_id, kind, title, link, crew, file_type, file_bytes, file_at, added_at`

type Row = Record<string, any>
const at = (v: unknown) => new Date(v as string).toISOString()

const toAttachment = (r: Row): Attachment => ({
  id: r.id,
  owner: r.venue_id ? 'venue' : r.project_id ? 'job' : 'client',
  ownerId: r.venue_id ?? r.project_id ?? r.client_id,
  kind: r.kind,
  title: r.title,
  link: r.link ?? null,
  file: r.file_type ? { type: r.file_type, bytes: r.file_bytes, at: at(r.file_at) } : null,
  crew: !!r.crew,
  addedAt: at(r.added_at),
})

export async function getAttachment(q: Queryable, id: string) {
  const { rows } = await q.query(`SELECT ${DOC} FROM attachments WHERE id = $1`, [id])
  return rows[0] ? toAttachment(rows[0]) : undefined
}

/** Where its file is kept, for the server alone. */
export async function attachmentFileKeyOf(q: Queryable, id: string): Promise<string | null> {
  const { rows } = await q.query<{ file_key: string | null }>(`SELECT file_key FROM attachments WHERE id = $1`, [id])
  return rows[0]?.file_key ?? null
}

/** The venue's, client's or job's name, for a download's name. */
export async function ownerName(q: Queryable, owner: AttachmentOwner, ownerId: string): Promise<string | undefined> {
  return (owner === 'venue' ? await getVenue(q, ownerId) : owner === 'job' ? await getProject(q, ownerId) : await getClient(q, ownerId))?.name
}

/**
 * The documents for the crew on a call sheet (ADR 0196): the job's and the venue's, the job's first, each by kind and
 * title as the office lists them. Only those marked for the crew.
 */
export async function crewAttachments(q: Queryable, projectId: string | null, venueId: string | null): Promise<Attachment[]> {
  if (!projectId && !venueId) return []
  const { rows } = await q.query(`SELECT ${DOC} FROM attachments WHERE crew AND (project_id = $1 OR venue_id = $2)`, [projectId, venueId])
  const found: Attachment[] = rows.map(toAttachment)
  if (!projectId) return found
  // Of the venue's rooms, only the ones the job is in, once it says (ADR 0335).
  const { others } = roomsOf(found.filter((d) => d.kind === PLAN_3D), await jobRoomPlans(q, projectId))
  return found.filter((d) => !others.includes(d))
}

const emitAttachment = async (ctx: Ctx, id: string) => emit(ctx, 'attachment', id, await getAttachment(ctx.tx, id))

/**
 * Its details, added or changed. With no file it needs a link, as there
 * would be nothing to open; with a file coming in the same change, it
 * doesn't. A file it has already stays. Answers whether it was new.
 */
async function saveDetails(ctx: Ctx, a: AttachmentDetails, fileComing: boolean): Promise<{ added: boolean }> {
  if (!(await ownerName(ctx.tx, a.owner, a.ownerId))) throw new Refused({ code: 'not-found', message: `That ${a.owner} is no longer there.` })
  const was = await getAttachment(ctx.tx, a.id)
  // The id is the device's to choose, so one already used for something else's would write over it.
  if (was && (was.owner !== a.owner || was.ownerId !== a.ownerId)) throw new Refused({ code: 'conflict', message: `That document is another ${was.owner}'s.` })
  if (!a.link && !fileComing && !was?.file) throw new Refused({ code: 'invalid', message: 'Add the link to it, or choose its file.' })
  // A 3D plan is its file, and only it has one of that type (ADR 0311).
  if (was && (was.kind === PLAN_3D) !== (a.kind === PLAN_3D)) throw new Refused({ code: 'invalid', message: PLAN_3D_KIND })
  if (a.kind === PLAN_3D && !fileComing && !was?.file) throw new Refused({ code: 'invalid', message: 'Choose the file of the building.' })
  // An ArrayCalc file is only ever a job's rigging plot (ADR 0342); one with another file coming can become anything.
  if (isArrayCalc(was?.file?.type) && !fileComing && a.kind !== 'rigging') throw new Refused({ code: 'invalid', message: ARRAYCALC_KIND })
  // A change saved before there was a choice keeps what it had, or what the owner's start as (ADR 0196).
  const crew = a.owner !== 'client' && (a.crew ?? was?.crew ?? CREW_BY_DEFAULT[a.owner])
  await ctx.tx.query(
    `INSERT INTO attachments (id, venue_id, client_id, project_id, kind, title, link, crew, added_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
     ON CONFLICT (id) DO UPDATE SET kind = EXCLUDED.kind, title = EXCLUDED.title, link = EXCLUDED.link, crew = EXCLUDED.crew`,
    [a.id, a.owner === 'venue' ? a.ownerId : null, a.owner === 'client' ? a.ownerId : null, a.owner === 'job' ? a.ownerId : null, a.kind, a.title, a.link, crew]
  )
  if (was?.kind === PLAN_3D && was.crew !== crew) {
    await sendMarksOf(ctx, a.id)
    await sendLayoutsIn(ctx, a.id)
    await sendSightsOf(ctx, a.id)
  }
  return { added: !was }
}

/** A 3D plan's file as it is now, put by among its earlier ones before another takes its place (ADR 0334). The oldest past those kept go. */
async function putBy(ctx: Ctx, id: string, why: PlanVersion['why']) {
  await ctx.tx.query(
    `INSERT INTO venue_plan_versions (id, plan_id, file_key, file_bytes, file_at, why)
       SELECT $2, id, file_key, file_bytes, file_at, $3 FROM attachments WHERE id = $1 AND file_key IS NOT NULL`,
    [id, newId(), why]
  )
  const { rows } = await ctx.tx.query<{ file_key: string }>(
    `DELETE FROM venue_plan_versions WHERE id IN (SELECT id FROM venue_plan_versions WHERE plan_id = $1 ORDER BY left_at DESC, id DESC OFFSET ${PLAN_VERSIONS_KEPT}) RETURNING file_key`,
    [id]
  )
  for (const r of rows) await queueFile(ctx.tx, r.file_key, true)
}

/** One gone, its file on the list of files to delete, in the same change. */
async function removeAttachment(ctx: Ctx, id: string) {
  const key = await attachmentFileKeyOf(ctx.tx, id)
  if (key) await queueFile(ctx.tx, key, true)
  const { rows } = await ctx.tx.query<{ file_key: string }>('DELETE FROM venue_plan_versions WHERE plan_id = $1 RETURNING file_key', [id])
  for (const r of rows) await queueFile(ctx.tx, r.file_key, true)
  await removeMarksOf(ctx, id)
  await removeLayoutsIn(ctx, id)
  await removeSightsOf(ctx, id)
  await ctx.tx.query('DELETE FROM attachments WHERE id = $1', [id])
  await emitRemoved(ctx, 'attachment', id)
}

type AttachmentCommand = 'attachment.save' | 'attachment.remove'
type Handler<N extends AttachmentCommand> = (ctx: Ctx, args: CommandArgs<N>) => Promise<void>

export const attachmentHandlers: { [N in AttachmentCommand]: Handler<N> } = {
  async 'attachment.save'(ctx, a) {
    await saveDetails(ctx, a, false)
    await emitAttachment(ctx, a.id)
  },

  async 'attachment.remove'(ctx, a) {
    // Removed once is removed: a second device's Remove finds nothing to do.
    if (await getAttachment(ctx.tx, a.id)) await removeAttachment(ctx, a.id)
  },
}

/**
 * The office puts a file on a venue's or client's document from its page:
 * the document added with it when it's new, its details changed when they
 * differ, the file it had replaced and put on the list of files to delete.
 */
export function attachmentFile(db: Db, files: DocumentFiles, details: AttachmentDetails, data: Buffer, type: FileType, who: Who) {
  const args = { ...details, type, bytes: data.length }
  return withFile(files, data, (key) =>
    serverChange(db, { name: ATTACHMENT_FILE_ACTION, args, ...who }, async (ctx) => {
      const { added } = await saveDetails(ctx, await detailsToSave(ctx, who, 'attachment.save', details), true)
      const old = await attachmentFileKeyOf(ctx.tx, details.id)
      await claimFile(ctx.tx, key)
      if (old && details.kind === PLAN_3D) await putBy(ctx, details.id, 'new-file')
      await ctx.tx.query(`UPDATE attachments SET file_key = $2, file_type = $3, file_bytes = $4, file_at = now() WHERE id = $1`, [details.id, key, type, data.length])
      if (old && old !== key && details.kind !== PLAN_3D) await queueFile(ctx.tx, old, true)
      await emitAttachment(ctx, details.id)
      await recordArgs(ctx, { ...args, added, replaced: !!old })
    })
  )
}

/**
 * A venue's 3D plan put right (ADR 0323), through a venue feed link, whose name is `app`, or on its page (ADR 0334): the
 * file with its new settings in place of the one they were made against, which must still be the one there. Answers
 * when, as the feed gives it.
 */
export function correctedPlanFile(db: Db, files: DocumentFiles, details: { id: string; owner: string; ownerId: string; title: string; app?: string }, from: string, data: Buffer, changed: string, who: Who = {}): Promise<string> {
  return withFile(files, data, (key) =>
    serverChange(db, { name: VENUE_CORRECTED_ACTION, args: details, ...who }, async (ctx) => {
      if ((await attachmentFileKeyOf(ctx.tx, details.id)) !== from) throw new Refused({ code: 'conflict', message: changed })
      await claimFile(ctx.tx, key)
      await putBy(ctx, details.id, 'corrected')
      const { rows } = await ctx.tx.query<{ file_at: string }>('UPDATE attachments SET file_key = $2, file_bytes = $3, file_at = now() WHERE id = $1 RETURNING file_at', [details.id, key, data.length])
      await emitAttachment(ctx, details.id)
      return at(rows[0]!.file_at)
    })
  )
}

/** A 3D plan's earlier files, the last to go first. */
export async function planVersions(q: Queryable, id: string): Promise<PlanVersion[]> {
  const { rows } = await q.query<{ id: string; file_bytes: number; file_at: string; left_at: string; why: PlanVersion['why'] }>('SELECT id, file_bytes, file_at, left_at, why FROM venue_plan_versions WHERE plan_id = $1 ORDER BY left_at DESC, id DESC', [id])
  return rows.map((r) => ({ id: r.id, bytes: r.file_bytes, at: at(r.file_at), leftAt: at(r.left_at), why: r.why }))
}

/** Back to one of its earlier files, the one there now put by in turn, so this can be undone the same way. */
export function putPlanBack(db: Db, id: string, version: string, who: Who): Promise<void> {
  return serverChange(db, { name: VENUE_PUT_BACK_ACTION, args: { id }, ...who }, async (ctx) => {
    const { rows } = await ctx.tx.query<{ file_key: string; file_bytes: number; file_at: string }>('DELETE FROM venue_plan_versions WHERE id = $1 AND plan_id = $2 RETURNING file_key, file_bytes, file_at', [version, id])
    const was = await getAttachment(ctx.tx, id)
    if (!rows[0] || !was) throw new Refused({ code: 'not-found', message: 'That earlier plan is no longer kept.' })
    await putBy(ctx, id, 'put-back')
    // Its time is now, since it's a change to the plan: other devices and apps go by it to know theirs is old.
    await ctx.tx.query('UPDATE attachments SET file_key = $2, file_bytes = $3, file_at = now() WHERE id = $1', [id, rows[0].file_key, rows[0].file_bytes])
    await emitAttachment(ctx, id)
    await recordArgs(ctx, { id, owner: was.owner, ownerId: was.ownerId, title: was.title, from: at(rows[0].file_at) })
  })
}
