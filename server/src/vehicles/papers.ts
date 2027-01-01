import {
  checkOfDocument,
  MAX_WAITING,
  VEHICLE_DOCUMENT_FILE_ACTION,
  VEHICLE_DOCUMENT_SENT_ACTION,
  VEHICLE_FAULT_SENT_ACTION,
  VEHICLE_PAGE_ACTION,
  vehicleDocumentTitle,
  vehiclePagePath,
  type CommandArgs,
  type FileType,
  type VehicleDocument,
  type VehicleDocumentDetails,
  type VehicleDocumentKind,
  type VehicleFault,
  type VehicleFaultReport,
  type VehiclePage,
} from '@sh/shared'
import type { Db, Queryable } from '../db.ts'
import { detailsToSave, recordArgs, withFile, type Who } from '../documents/actions.ts'
import type { DocumentFiles } from '../documents/files.ts'
import { claimFile, queueFile } from '../documents/store.ts'
import { emit, emitRemoved, Refused, serverChange, type Ctx } from '../kernel.ts'
import { getVehicle, toVehicle, VEHICLE } from './store.ts'

/**
 * A vehicle's documents and faults, and the page its QR code opens (ADR
 * 0353). Files are kept where every document's is (ADR 0029), on the same
 * list of files to delete. What's sent from the page waits, off the page,
 * until whoever looks after the vehicles saves it.
 */

const DOCUMENT = 'id, vehicle_id, kind, title, link, shown, sender, checked_at, added_at, file_type, file_bytes, file_at'
const FAULT = 'id, vehicle_id, note, safe, reporter, at, closed_at, repair, file_type, file_bytes, file_at'

type Row = Record<string, any>
const at = (v: unknown) => new Date(v as string).toISOString()
const fileOf = (r: Row) => (r.file_type ? { type: r.file_type, bytes: r.file_bytes, at: at(r.file_at) } : null)

const toDocument = (r: Row): VehicleDocument => ({
  id: r.id,
  vehicleId: r.vehicle_id,
  kind: r.kind,
  title: r.title,
  link: r.link ?? null,
  shown: r.shown,
  file: fileOf(r),
  sender: r.sender,
  checkedAt: r.checked_at ? at(r.checked_at) : null,
  addedAt: at(r.added_at),
})

const toFault = (r: Row): VehicleFault => ({
  id: r.id,
  vehicleId: r.vehicle_id,
  note: r.note,
  safe: r.safe,
  reporter: r.reporter,
  at: at(r.at),
  file: fileOf(r),
  closedAt: r.closed_at ? at(r.closed_at) : null,
  repair: r.repair,
})

export async function getVehicleDocument(q: Queryable, id: string): Promise<VehicleDocument | undefined> {
  const { rows } = await q.query(`SELECT ${DOCUMENT} FROM vehicle_documents WHERE id = $1`, [id])
  return rows[0] ? toDocument(rows[0]) : undefined
}

export async function getVehicleFault(q: Queryable, id: string): Promise<VehicleFault | undefined> {
  const { rows } = await q.query(`SELECT ${FAULT} FROM vehicle_faults WHERE id = $1`, [id])
  return rows[0] ? toFault(rows[0]) : undefined
}

/** What its page shows: the documents said to show in it, and the faults still open. */
export async function papersOnPage(q: Queryable, vehicleId: string): Promise<{ documents: VehicleDocument[]; faults: VehicleFault[] }> {
  const { rows: documents } = await q.query(`SELECT ${DOCUMENT} FROM vehicle_documents WHERE vehicle_id = $1 AND shown AND checked_at IS NOT NULL`, [vehicleId])
  const { rows: faults } = await q.query(`SELECT ${FAULT} FROM vehicle_faults WHERE vehicle_id = $1 AND closed_at IS NULL`, [vehicleId])
  return { documents: documents.map(toDocument), faults: faults.map(toFault) }
}

/** Where a document's or a fault's file is kept, for the server alone. */
export async function paperFileKeyOf(q: Queryable, table: 'vehicle_documents' | 'vehicle_faults', id: string): Promise<string | null> {
  const { rows } = await q.query<{ file_key: string | null }>(`SELECT file_key FROM ${table} WHERE id = $1`, [id])
  return rows[0]?.file_key ?? null
}

/** The vehicle a page's code opens, while it's still ours. */
export async function vehicleByCode(q: Queryable, code: string) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(code)) return undefined
  const { rows } = await q.query(`SELECT ${VEHICLE} FROM vehicles WHERE page_code = $1 AND NOT archived`, [code])
  return rows[0] ? toVehicle(rows[0]) : undefined
}

/** Every vehicle's page, for printing its QR code. Read when it's asked for, and never sent to devices with the vehicle. */
export async function vehiclePages(q: Queryable, origin: string): Promise<VehiclePage[]> {
  const { rows } = await q.query<{ id: string; page_code: string }>('SELECT id, page_code FROM vehicles WHERE NOT archived')
  return rows.map((r) => ({ vehicleId: r.id, url: `${origin}${vehiclePagePath(r.page_code)}` }))
}

/** A new code for a vehicle's page, which stops the QR code printed before it. */
export function newVehiclePage(db: Db, vehicleId: string, who: Who): Promise<void> {
  return serverChange(db, { name: VEHICLE_PAGE_ACTION, args: { vehicleId }, ...who }, async (ctx) => {
    await mustVehicle(ctx, vehicleId)
    await ctx.tx.query(`UPDATE vehicles SET page_code = replace(gen_random_uuid()::text, '-', '') WHERE id = $1`, [vehicleId])
  })
}

async function mustVehicle(ctx: Ctx, id: string) {
  const v = await getVehicle(ctx.tx, id, true)
  if (!v) throw new Refused({ code: 'not-found', message: 'That vehicle is no longer in the app.' })
  return v
}

const emitDocument = async (ctx: Ctx, id: string) => emit(ctx, 'vehicleDocument', id, await getVehicleDocument(ctx.tx, id))
const emitFault = async (ctx: Ctx, id: string) => emit(ctx, 'vehicleFault', id, await getVehicleFault(ctx.tx, id))

/**
 * A document's details, added or changed. Saving one that was sent from the vehicle's page is what checks it. With the day
 * it runs out, the vehicle's check of that kind moves on to it. With no file it needs a link, unless a file is coming in
 * the same change. Answers whether it was new.
 */
async function saveDetails(ctx: Ctx, d: VehicleDocumentDetails, fileComing: boolean): Promise<boolean> {
  const v = await mustVehicle(ctx, d.vehicleId)
  const was = await getVehicleDocument(ctx.tx, d.id)
  if (was && was.vehicleId !== d.vehicleId) throw new Refused({ code: 'invalid', message: 'That document is on another vehicle.' })
  if (!d.link && !fileComing && !was?.file) throw new Refused({ code: 'invalid', message: 'Add the link to it, or choose its file.' })
  await ctx.tx.query(
    `INSERT INTO vehicle_documents (id, vehicle_id, kind, title, link, shown, checked_at) VALUES ($1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (id) DO UPDATE SET kind = EXCLUDED.kind, title = EXCLUDED.title, link = EXCLUDED.link, shown = EXCLUDED.shown,
       checked_at = coalesce(vehicle_documents.checked_at, now())`,
    [d.id, d.vehicleId, d.kind, d.title.trim(), d.link, d.shown]
  )
  const check = checkOfDocument(d.kind)
  if (d.runsOut && check && v.checks[check]?.expires !== d.runsOut) {
    await ctx.tx.query('UPDATE vehicles SET checks = checks || $2::jsonb WHERE id = $1', [v.id, JSON.stringify({ [check]: { needed: true, expires: d.runsOut } })])
    await emit(ctx, 'vehicle', v.id, await getVehicle(ctx.tx, v.id))
  }
  return !was
}

/** Put a file on a document or a fault, and the one it had on the list of files to delete. Answers whether it had one. */
async function putFile(ctx: Ctx, table: 'vehicle_documents' | 'vehicle_faults', id: string, key: string, type: FileType, bytes: number): Promise<boolean> {
  const old = await paperFileKeyOf(ctx.tx, table, id)
  await claimFile(ctx.tx, key)
  await ctx.tx.query(`UPDATE ${table} SET file_key = $2, file_type = $3, file_bytes = $4, file_at = now() WHERE id = $1`, [id, key, type, bytes])
  if (old && old !== key) await queueFile(ctx.tx, old, true)
  return !!old
}

const addFault = (ctx: Ctx, f: VehicleFaultReport) =>
  ctx.tx.query('INSERT INTO vehicle_faults (id, vehicle_id, note, safe, reporter) VALUES ($1, $2, $3, $4, $5)', [f.id, f.vehicleId, f.note.trim(), f.safe, f.reporter.trim()])

type PaperCommand = 'vehicleDocument.save' | 'vehicleDocument.remove' | 'vehicleFault.report' | 'vehicleFault.close'
type Handler<N extends PaperCommand> = (ctx: Ctx, args: CommandArgs<N>) => Promise<void>

export const vehiclePaperHandlers: { [N in PaperCommand]: Handler<N> } = {
  async 'vehicleDocument.save'(ctx, a) {
    await saveDetails(ctx, a, false)
    await emitDocument(ctx, a.id)
  },

  async 'vehicleDocument.remove'(ctx, a) {
    // Removed once is removed: a second device's Remove finds nothing to do.
    if (!(await getVehicleDocument(ctx.tx, a.id))) return
    const key = await paperFileKeyOf(ctx.tx, 'vehicle_documents', a.id)
    if (key) await queueFile(ctx.tx, key, true)
    await ctx.tx.query('DELETE FROM vehicle_documents WHERE id = $1', [a.id])
    await emitRemoved(ctx, 'vehicleDocument', a.id)
  },

  async 'vehicleFault.report'(ctx, a) {
    // Sent twice by the same phone: it's there already.
    if (await getVehicleFault(ctx.tx, a.id)) return
    await mustVehicle(ctx, a.vehicleId)
    await addFault(ctx, a)
    await emitFault(ctx, a.id)
  },

  async 'vehicleFault.close'(ctx, a) {
    if (!(await getVehicleFault(ctx.tx, a.id))) throw new Refused({ code: 'not-found', message: 'That fault is no longer there.' })
    await ctx.tx.query('UPDATE vehicle_faults SET closed_at = CASE WHEN $2::boolean THEN coalesce(closed_at, now()) END, repair = $3 WHERE id = $1', [a.id, a.closed, a.repair.trim()])
    await emitFault(ctx, a.id)
  },
}

/** A file put on a document in the app: the document added with it when it's new, the file it had replaced. */
export function vehicleDocumentFile(db: Db, files: DocumentFiles, details: VehicleDocumentDetails, data: Buffer, type: FileType, who: Who) {
  const args = { ...details, type, bytes: data.length }
  return withFile(files, data, (key) =>
    serverChange(db, { name: VEHICLE_DOCUMENT_FILE_ACTION, args, ...who }, async (ctx) => {
      const added = await saveDetails(ctx, await detailsToSave(ctx, who, 'vehicleDocument.save', details), true)
      const replaced = await putFile(ctx, 'vehicle_documents', details.id, key, type, data.length)
      await emitDocument(ctx, details.id)
      await recordArgs(ctx, { ...args, added, replaced })
    })
  )
}

/** A vehicle with more waiting than anyone would send is turned away until some are dealt with: its page needs no sign-in. */
export const TOO_MANY_WAITING = 'A lot is waiting to be looked at for this vehicle already. Ring the office instead.'

async function room(ctx: Ctx, table: 'vehicle_documents' | 'vehicle_faults', vehicleId: string) {
  const { rows } = await ctx.tx.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM ${table} WHERE vehicle_id = $1 AND ${table === 'vehicle_documents' ? 'checked_at' : 'closed_at'} IS NULL`,
    [vehicleId]
  )
  if (rows[0]!.n >= MAX_WAITING) throw new Refused({ code: 'conflict', message: TOO_MANY_WAITING })
}

/** The same form, sent twice at once: the first of them kept it, and this one's file goes. */
class SentAlready extends Error {}
const once = async (send: Promise<unknown>) => {
  try {
    await send
  } catch (err) {
    if (!(err instanceof SentAlready)) throw err
  }
}

/** A document sent from the vehicle's page: kept, off the page, until it's checked. Sent twice, it's kept once. */
export async function sendVehicleDocument(
  db: Db,
  files: DocumentFiles,
  d: { id: string; vehicleId: string; kind: VehicleDocumentKind; sender: string },
  data: Buffer,
  type: FileType,
  device?: string
) {
  if (await getVehicleDocument(db, d.id)) return
  const send = withFile(files, data, (key) =>
    serverChange(db, { name: VEHICLE_DOCUMENT_SENT_ACTION, args: { ...d, type, bytes: data.length }, device }, async (ctx) => {
      if (await getVehicleDocument(ctx.tx, d.id)) throw new SentAlready()
      const v = await mustVehicle(ctx, d.vehicleId)
      await room(ctx, 'vehicle_documents', v.id)
      const title = vehicleDocumentTitle(d.kind, v.kind) || 'Document'
      await ctx.tx.query(`INSERT INTO vehicle_documents (id, vehicle_id, kind, title, shown, sender) VALUES ($1, $2, $3, $4, false, $5)`, [d.id, v.id, d.kind, title, d.sender])
      await putFile(ctx, 'vehicle_documents', d.id, key, type, data.length)
      await emitDocument(ctx, d.id)
    })
  )
  await once(send)
}

/** A fault logged on the vehicle's page, with its photos as one PDF when there are some. Sent twice, it's logged once. */
export async function sendVehicleFault(db: Db, files: DocumentFiles, f: VehicleFaultReport, photos: { data: Buffer; type: FileType } | undefined, device?: string) {
  if (await getVehicleFault(db, f.id)) return
  const change = (key?: string) =>
    serverChange(db, { name: VEHICLE_FAULT_SENT_ACTION, args: { ...f, photos: !!photos }, device }, async (ctx) => {
      if (await getVehicleFault(ctx.tx, f.id)) throw new SentAlready()
      await mustVehicle(ctx, f.vehicleId)
      await room(ctx, 'vehicle_faults', f.vehicleId)
      await addFault(ctx, f)
      if (key) await putFile(ctx, 'vehicle_faults', f.id, key, photos!.type, photos!.data.length)
      await emitFault(ctx, f.id)
    })
  await once(photos ? withFile(files, photos.data, change) : change())
}
