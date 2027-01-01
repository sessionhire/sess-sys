import {
  CLIENT_DOCUMENTS_REFUSAL,
  DOCUMENTS_REFUSAL,
  readsAttachmentOf,
  readsDocumentOf,
  cleanText,
  DOCUMENT_KINDS,
  DOCUMENT_TITLES,
  documentDetails,
  documentFileName,
  FILE_HEAD_BYTES,
  FILE_TOO_BIG,
  FILE_TYPES,
  fileTypeOf,
  FILES_WAIT,
  FILES_WAIT_LINK,
  isDay,
  MAX_FILE_BYTES,
  MAX_PLAN_BYTES,
  MAX_SIGHT_BYTES,
  NOT_A_SIGHT,
  SIGHT_TOO_BIG,
  sightKindOf,
  venueSightDetails,
  mostBytesOf,
  NOT_A_PLAN_3D,
  PLAN_3D,
  type PlanVersion,
  venueCorrection,
  NO_FILE,
  WEB_FILE,
  type DocumentStorage,
  type FileType,
  type Person,
  attachmentDetails,
  attachmentFileTypeOf,
  itemCertificateDetails,
  readsVehicleDocumentOf,
  VEHICLE_DOCUMENTS_REFUSAL,
  vehicleDocumentDetails,
  vehicleName,
  type VehicleDocument,
} from '@sh/shared'
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { REFUSED, renderGone } from '../crew/page.ts'
import { getPerson, personByToken } from '../crew/store.ts'
import { ownPagePath } from '../http.ts'
import type { Db } from '../db.ts'
import { describeDevice } from '../devices.ts'
import { Refused } from '../kernel.ts'
import { readingOf } from '../reading.ts'
import { linkSend, officeFile, type Who } from './actions.ts'
import { FileGone, FileLocked, NotKept, type DocumentFiles } from './files.ts'
import { NotAForm, readForm } from './form.ts'
import { renderNoFile } from './page.ts'
import { renderNoSheet, sheetFor } from '../crew/sheet.ts'
import { renderVenuePlan, VENUE_PAGE_POLICY } from '../crew/venue-page.ts'
import { crewPlan, planForCrew } from './crew-plan.ts'
import { layoutOf } from './venue-layout.ts'
import { marksOf } from './venue-marks.ts'
import { getSight, sightFile, sightKeyOf, sightsOf } from './venue-sights.ts'
import { fileKeyOf, getDocument } from './store.ts'
import { corrected } from './venue-feed.ts'
import { isGlb, saysItsVenue } from './venue-file.ts'
import { attachmentFile, attachmentFileKeyOf, correctedPlanFile, getAttachment, ownerName, planVersions, putPlanBack } from './attachments.ts'
import { getVehicleDocument, getVehicleFault, paperFileKeyOf, vehicleDocumentFile } from '../vehicles/papers.ts'
import { asOneFile } from '../vehicles/photos-pdf.ts'
import { getVehicle } from '../vehicles/store.ts'
import { certificateItemName, getItemCertificate, itemCertificateFile, itemCertificateFileKeyOf } from '../stock/certificates.ts'

/**
 * Documents' files (ADR 0029), read and written only through the server:
 * the office with its session (the /api routes are under sign-in like the
 * rest), and a freelancer through their own link, which finds only their
 * own. The app sends a file as the request's whole body; the link page has
 * no script, so its form posts multipart. Both take up to 10 MB and a
 * little over for the form, above the 5 MB the rest of the server takes,
 * and check what the file is by its first bytes.
 */

/** Room for the form round a 10 MB file, so a file just under it isn't turned away for its wrapping. */
const ROUTE_LIMIT = MAX_FILE_BYTES + 256 * 1024
/** And for a building in 3D, which can be four times that (ADR 0334). */
const PLAN_ROUTE_LIMIT = MAX_PLAN_BYTES + 256 * 1024

/**
 * The link page's form is read up to 40 MB and then refused over 10 MB in words (audit, 5 November 2026, finding 14).
 * Turned away before it is read, a phone's 11 MB photo ended in the browser's "connection reset" page instead, since a
 * browser that is still sending drops an answer that comes early. Only a real link gets this far (onRequest below).
 */
const LINK_ROUTE_LIMIT = 40 * 1024 * 1024 + 256 * 1024

/** What the link page says after a post, by code, as its other forms do (crew/links.ts). */
type Said = 'doc-sent' | 'doc-no-file' | 'doc-too-big' | 'doc-web-page' | 'doc-not-a-file' | 'doc-not-on' | 'doc-not-yours' | 'doc-not-kept' | 'check-the-dates' | 'try-again'

type OfficeReq = FastifyRequest<{ Params: { id: string }; Querystring: { client?: string; seen?: string; personId?: string; kind?: string; title?: string; expires?: string } }>
type AttachmentReq = FastifyRequest<{ Params: { id: string }; Querystring: { client?: string; seen?: string; owner?: string; ownerId?: string; kind?: string; title?: string; link?: string; crew?: string; name?: string } }>
type CertificateReq = FastifyRequest<{
  Params: { id: string }
  Querystring: { client?: string; seen?: string; kind?: string; title?: string; day?: string; expires?: string; link?: string; assets?: string }
}>
type VehicleDocumentReq = FastifyRequest<{
  Params: { id: string }
  Querystring: { client?: string; seen?: string; vehicleId?: string; kind?: string; title?: string; link?: string; shown?: string; runsOut?: string }
}>
type LinkReq = FastifyRequest<{ Params: { token: string; id?: string } }>

/** Who's sending a file from the app, and how far their copy had read when they opened the form it came with (seen.ts). */
const whoFrom = (req: OfficeReq | AttachmentReq | CertificateReq | VehicleDocumentReq): Who => ({
  clientId: req.query.client,
  userId: req.user?.id,
  device: describeDevice(req.headers['user-agent']),
  seen: /^\d{1,15}$/.test(req.query.seen ?? '') ? Number(req.query.seen) : undefined,
})

/**
 * A file on its way out: downloaded, never shown in the page that asked,
 * as the type its bytes say it is, with nothing a browser could guess
 * from, and its name made safe ("Pádraig Kenny - IPAF card.pdf", and the
 * same without the fada for browsers that want plain letters). Should a
 * browser show it anyway, the policy lets it load and run nothing, as if
 * from another site: a PDF or a photo can carry a web page after its
 * first bytes.
 */
function sendFile(reply: FastifyReply, data: Buffer, type: FileType, called: string) {
  // A model kept as itself (ADR 0334) is a GLB by name too, so whatever opens one opens it.
  const model = type === 'venue' && isGlb(data)
  const name = model ? called.replace(/\.venue\.json$/, '.glb') : called
  const plain = name.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\x20-\x7e]|["\\]/g, '_')
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  return reply
    .type(model ? 'model/gltf-binary' : FILE_TYPES[type].mime)
    .header('content-disposition', `attachment; filename="${plain}"; filename*=UTF-8''${encoded}`)
    .header('x-content-type-options', 'nosniff')
    .header('content-security-policy', "default-src 'none'; sandbox; frame-ancestors 'none'")
    .header('cache-control', 'no-store')
    .send(data)
}

export function registerDocumentRoutes(app: FastifyInstance, { db, files, onChange }: { db: Db; files: DocumentFiles; onChange: () => void }) {
  // In a scope of their own, so only these routes take a file's bytes as they are, or a form with a file.
  void app.register(async (scope) => {
    const asBytes = { parseAs: 'buffer' as const, bodyLimit: ROUTE_LIMIT }
    scope.addContentTypeParser('application/octet-stream', asBytes, (_req, body, done) => done(null, body))
    scope.addContentTypeParser('multipart/form-data', asBytes, (_req, body, done) => done(null, body))

    /** Whether files can be kept, for the person's card and the reminders' messages. */
    scope.get('/api/documents/storage', async (_req, reply): Promise<DocumentStorage> => {
      reply.header('cache-control', 'no-store')
      return files.status()
    })

    /** The office puts a file on a document, with its details: added when new, replaced when it had one. */
    scope.post('/api/documents/:id/file', { bodyLimit: ROUTE_LIMIT, config: { needs: 'crew' } }, async (req: OfficeReq, reply) => {
      if (!files.on) return reply.code(409).send({ error: FILES_WAIT })
      const body = req.body
      if (!Buffer.isBuffer(body) || body.length === 0) return reply.code(400).send({ error: NO_FILE })
      if (body.length > MAX_FILE_BYTES) return reply.code(413).send({ error: FILE_TOO_BIG })
      const found = fileTypeOf(body.subarray(0, FILE_HEAD_BYTES))
      if ('refused' in found) return reply.code(415).send({ error: found.refused })
      const q = req.query
      const details = documentDetails.safeParse({ id: req.params.id, personId: q.personId, kind: q.kind, title: q.title, expires: q.expires || null })
      if (!details.success) return reply.code(400).send({ error: details.error.issues[0]?.message ?? 'Check the details and try again.' })
      try {
        await officeFile(db, files, details.data, body, found.type, whoFrom(req))
      } catch (err) {
        if (err instanceof Refused) return reply.code(409).send({ error: err.reason.message })
        if (err instanceof NotKept) return reply.code(502).send({ error: err.message })
        throw err
      }
      onChange()
      return { ok: true }
    })

    scope.get('/api/documents/:id/file', async (req: OfficeReq, reply) => {
      const doc = await getDocument(db, req.params.id)
      if (!doc) return reply.code(404).send({ error: 'That document is no longer there.' })
      // Someone else's certificate or insurance is for the office, directors and heads (ADR 0062), as the feed sends it.
      if (!readsDocumentOf(await readingOf(db.reads, req.role, req.reader ?? {}), doc)) return reply.code(403).send({ error: DOCUMENTS_REFUSAL })
      const key = await fileKeyOf(db, doc.id)
      if (!key || !doc.file) return reply.code(404).send({ error: "There's no file for this document yet." })
      if (!files.on) return reply.code(409).send({ error: "The file is in the storage bucket, which isn't set up on this server." })
      try {
        return sendFile(reply, await files.read(key), doc.file.type, documentFileName((await getPerson(db, doc.personId))?.name ?? '', doc.title, doc.file.type))
      } catch (err) {
        if (err instanceof FileGone) return reply.code(404).send({ error: err.message })
        if (err instanceof FileLocked) return reply.code(409).send({ error: err.message })
        throw err
      }
    })

    /** The office puts a file on a venue's, client's or job's document (ADRs 0032, 0196), with its details, as for a person's. */
    scope.post('/api/attachments/:id/file', { bodyLimit: PLAN_ROUTE_LIMIT, config: { needs: 'jobs' } }, async (req: AttachmentReq, reply) => {
      if (!files.on) return reply.code(409).send({ error: FILES_WAIT_LINK })
      const body = req.body
      if (!Buffer.isBuffer(body) || body.length === 0) return reply.code(400).send({ error: NO_FILE })
      const q = req.query
      const { most, tooBig } = mostBytesOf(q.kind)
      if (body.length > most) return reply.code(413).send({ error: tooBig })
      const found = attachmentFileTypeOf(q.kind, body.subarray(0, FILE_HEAD_BYTES), { owner: q.owner, name: q.name })
      if ('refused' in found) return reply.code(415).send({ error: found.refused })
      // A model that doesn't say which venue it is came some other way than the app, which writes that in.
      if (isGlb(body) && !saysItsVenue(body)) return reply.code(415).send({ error: NOT_A_PLAN_3D })
      const details = attachmentDetails.safeParse({ id: req.params.id, owner: q.owner, ownerId: q.ownerId, kind: q.kind, title: q.title, link: q.link || null, ...(q.crew === undefined ? {} : { crew: q.crew === '1' }) })
      if (!details.success) return reply.code(400).send({ error: details.error.issues[0]?.message ?? 'Check the details and try again.' })
      try {
        await attachmentFile(db, files, details.data, body, found.type, whoFrom(req))
      } catch (err) {
        if (err instanceof Refused) return reply.code(409).send({ error: err.reason.message })
        if (err instanceof NotKept) return reply.code(502).send({ error: err.message })
        throw err
      }
      onChange()
      return { ok: true }
    })

    scope.get('/api/attachments/:id/file', async (req: AttachmentReq, reply) => {
      const doc = await getAttachment(db, req.params.id)
      if (!doc) return reply.code(404).send({ error: 'That document is no longer there.' })
      // A client's is for roles with jobs or money, as the feed sends it (audit, 20 October 2026, finding 39); a venue's for everyone.
      const reading = await readingOf(db.reads, req.role, req.reader ?? {})
      if (!readsAttachmentOf(reading, doc)) return reply.code(403).send({ error: CLIENT_DOCUMENTS_REFUSAL })
      const key = await attachmentFileKeyOf(db, doc.id)
      if (!key || !doc.file) return reply.code(404).send({ error: "There's no file for this document." })
      if (!files.on) return reply.code(409).send({ error: "The file is in the storage bucket, which isn't set up on this server." })
      try {
        const kept = await files.read(key)
        // Staff crew get a venue's 3D plan as it's drawn, as on a call sheet (ADR 0330).
        const data = doc.file.type === 'venue' && !readsAttachmentOf(reading, { ...doc, crew: false }) ? planForCrew(kept) : kept
        return sendFile(reply, data, doc.file.type, documentFileName((await ownerName(db, doc.owner, doc.ownerId)) ?? '', doc.title, doc.file.type))
      } catch (err) {
        if (err instanceof FileGone) return reply.code(404).send({ error: err.message })
        if (err instanceof FileLocked) return reply.code(409).send({ error: err.message })
        throw err
      }
    })

    /** A 360 photo or a scan of how a venue looks, put on its 3D plan (ADR 0337), its details sent as the address's. */
    scope.post('/api/venue-sights/:id/file', { bodyLimit: MAX_SIGHT_BYTES + 256 * 1024, config: { needs: 'jobs' } }, async (req: FastifyRequest<{ Params: { id: string }; Querystring: { client?: string; details?: string } }>, reply) => {
      if (!files.on) return reply.code(409).send({ error: FILES_WAIT_LINK })
      const body = req.body
      if (!Buffer.isBuffer(body) || body.length === 0) return reply.code(400).send({ error: NO_FILE })
      if (body.length > MAX_SIGHT_BYTES) return reply.code(413).send({ error: SIGHT_TOO_BIG })
      let said: unknown
      try {
        said = JSON.parse(req.query.details ?? '')
      } catch {
        said = undefined
      }
      const details = venueSightDetails.safeParse({ ...(said as object), id: req.params.id })
      if (!details.success) return reply.code(400).send({ error: details.error.issues[0]?.message ?? 'Check the details and try again.' })
      if (sightKindOf(body.subarray(0, FILE_HEAD_BYTES)) !== details.data.kind) return reply.code(415).send({ error: NOT_A_SIGHT })
      try {
        await sightFile(db, files, details.data, body, whoFrom(req as unknown as AttachmentReq))
      } catch (err) {
        if (err instanceof Refused) return reply.code(409).send({ error: err.reason.message })
        if (err instanceof NotKept) return reply.code(502).send({ error: err.message })
        throw err
      }
      onChange()
      return { ok: true }
    })

    const sendSight = async (reply: FastifyReply, id: string, planId?: string) => {
      const sight = await getSight(db, id)
      const key = sight && (!planId || sight.planId === planId) ? await sightKeyOf(db, id) : undefined
      if (!sight || !key) return reply.code(404).send({ error: "That isn't there any more." })
      if (!files.on) return reply.code(409).send({ error: "The file is in the storage bucket, which isn't set up on this server." })
      try {
        const data = await files.read(key)
        return reply
          .type(sight.kind === 'photo' ? 'image/jpeg' : 'application/octet-stream')
          .header('x-content-type-options', 'nosniff')
          .header('content-security-policy', "default-src 'none'; sandbox; frame-ancestors 'none'")
          .header('cache-control', 'no-store')
          .send(data)
      } catch (err) {
        if (err instanceof FileGone) return reply.code(404).send({ error: err.message })
        if (err instanceof FileLocked) return reply.code(409).send({ error: err.message })
        throw err
      }
    }
    // Read by whoever reads the plan it's on.
    scope.get('/api/venue-sights/:id/file', async (req: AttachmentReq, reply) => {
      const sight = await getSight(db, req.params.id)
      const plan = sight && (await getAttachment(db, sight.planId))
      if (!plan) return reply.code(404).send({ error: "That isn't there any more." })
      if (!readsAttachmentOf(await readingOf(db.reads, req.role, req.reader ?? {}), plan)) return reply.code(403).send({ error: CLIENT_DOCUMENTS_REFUSAL })
      return sendSight(reply, req.params.id)
    })

    /** A 3D plan's earlier files, for going back to one (ADR 0334). */
    scope.get('/api/attachments/:id/versions', { config: { needs: 'jobs' } }, async (req: AttachmentReq, reply): Promise<{ versions: PlanVersion[] }> => {
      reply.header('cache-control', 'no-store')
      return { versions: await planVersions(db.reads, req.params.id) }
    })
    scope.post('/api/attachments/:id/versions/:version/use', { config: { needs: 'jobs' } }, async (req: FastifyRequest<{ Params: { id: string; version: string }; Querystring: { client?: string } }>, reply) => {
      try {
        await putPlanBack(db, req.params.id, req.params.version, whoFrom(req as unknown as AttachmentReq))
      } catch (err) {
        if (err instanceof Refused) return reply.code(409).send({ error: err.reason.message })
        throw err
      }
      onChange()
      return { ok: true }
    })

    /** A 3D plan's size or which way up it is, put right on its page (ADR 0334), as another app does through its link. */
    scope.post('/api/attachments/:id/settings', { config: { needs: 'jobs' } }, async (req: AttachmentReq, reply) => {
      const sent = venueCorrection.safeParse(req.body)
      if (!sent.success) return reply.code(400).send({ error: "That size couldn't be read, so nothing was saved. Check it and try again." })
      if (!files.on) return reply.code(409).send({ error: FILES_WAIT_LINK })
      const doc = await getAttachment(db, req.params.id)
      const key = doc?.kind === PLAN_3D ? await attachmentFileKeyOf(db, doc.id) : null
      if (!doc?.file || !key) return reply.code(404).send({ error: 'That plan is no longer there.' })
      const changed = 'Someone has changed this plan since you opened it, so nothing was saved. Close it and see it in 3D again first.'
      if (doc.file.at !== sent.data.updated) return reply.code(409).send({ error: changed })
      try {
        const next = corrected(await files.read(key), sent.data.venue)
        if (next === 'another') return reply.code(409).send({ error: changed })
        if (next !== 'same') await correctedPlanFile(db, files, { id: doc.id, owner: doc.owner, ownerId: doc.ownerId, title: doc.title }, key, next, changed, whoFrom(req))
      } catch (err) {
        if (err instanceof FileGone) return reply.code(404).send({ error: err.message })
        if (err instanceof FileLocked || err instanceof Refused) return reply.code(409).send({ error: err instanceof Refused ? err.reason.message : err.message })
        if (err instanceof NotKept) return reply.code(502).send({ error: err.message })
        throw err
      }
      onChange()
      return { ok: true }
    })

    /**
     * A file put on an item's certificate (ADR 0094), with its details, as
     * for a venue's document. The items it covers come comma-separated and
     * are added to the ones it has: a round too long for one address sends
     * the rest with the details afterwards.
     */
    scope.post('/api/item-certificates/:id/file', { bodyLimit: ROUTE_LIMIT, config: { needs: 'stock' } }, async (req: CertificateReq, reply) => {
      if (!files.on) return reply.code(409).send({ error: FILES_WAIT_LINK })
      const body = req.body
      if (!Buffer.isBuffer(body) || body.length === 0) return reply.code(400).send({ error: NO_FILE })
      if (body.length > MAX_FILE_BYTES) return reply.code(413).send({ error: FILE_TOO_BIG })
      const found = fileTypeOf(body.subarray(0, FILE_HEAD_BYTES))
      if ('refused' in found) return reply.code(415).send({ error: found.refused })
      const q = req.query
      const details = itemCertificateDetails.safeParse({
        id: req.params.id,
        kind: q.kind,
        title: q.title,
        day: q.day,
        expires: q.expires || null,
        assetIds: (q.assets ?? '').split(',').filter(Boolean),
        link: q.link || null,
      })
      if (!details.success) return reply.code(400).send({ error: details.error.issues[0]?.message ?? 'Check the details and try again.' })
      try {
        await itemCertificateFile(db, files, details.data, body, found.type, whoFrom(req))
      } catch (err) {
        if (err instanceof Refused) return reply.code(409).send({ error: err.reason.message })
        if (err instanceof NotKept) return reply.code(502).send({ error: err.message })
        throw err
      }
      onChange()
      return { ok: true }
    })

    scope.get('/api/item-certificates/:id/file', async (req: CertificateReq, reply) => {
      const cert = await getItemCertificate(db, req.params.id)
      if (!cert) return reply.code(404).send({ error: 'That certificate is no longer there.' })
      const key = await itemCertificateFileKeyOf(db, cert.id)
      if (!key || !cert.file) return reply.code(404).send({ error: "There's no file for this certificate." })
      if (!files.on) return reply.code(409).send({ error: "The file is in the storage bucket, which isn't set up on this server." })
      try {
        return sendFile(reply, await files.read(key), cert.file.type, documentFileName(await certificateItemName(db, cert), cert.title, cert.file.type))
      } catch (err) {
        if (err instanceof FileGone) return reply.code(404).send({ error: err.message })
        if (err instanceof FileLocked) return reply.code(409).send({ error: err.message })
        throw err
      }
    })

    /**
     * A file put on a vehicle's document (ADR 0353), with its details, as for a venue's. A photo of it becomes a PDF, as one
     * sent from the vehicle's page does, so they all open the same way.
     */
    scope.post('/api/vehicle-documents/:id/file', { bodyLimit: ROUTE_LIMIT, config: { needs: 'stock' } }, async (req: VehicleDocumentReq, reply) => {
      if (!files.on) return reply.code(409).send({ error: FILES_WAIT_LINK })
      const body = req.body
      if (!Buffer.isBuffer(body) || body.length === 0) return reply.code(400).send({ error: NO_FILE })
      if (body.length > MAX_FILE_BYTES) return reply.code(413).send({ error: FILE_TOO_BIG })
      const q = req.query
      const details = vehicleDocumentDetails.safeParse({
        id: req.params.id,
        vehicleId: q.vehicleId,
        kind: q.kind,
        title: q.title,
        link: q.link || null,
        shown: q.shown === 'yes',
        runsOut: q.runsOut || undefined,
      })
      if (!details.success) return reply.code(400).send({ error: details.error.issues[0]?.message ?? 'Check the details and try again.' })
      const file = await asOneFile([body], details.data.title)
      if ('refused' in file) return reply.code(415).send({ error: file.refused })
      try {
        await vehicleDocumentFile(db, files, details.data, file.data, file.type, whoFrom(req))
      } catch (err) {
        if (err instanceof Refused) return reply.code(409).send({ error: err.reason.message })
        if (err instanceof NotKept) return reply.code(502).send({ error: err.message })
        throw err
      }
      onChange()
      return { ok: true }
    })

    /** A vehicle's document, or the photos of a fault on one, as a file. */
    const vehicleFile = async (reply: FastifyReply, table: 'vehicle_documents' | 'vehicle_faults', of: { id: string; vehicleId: string; title: string; file: VehicleDocument['file'] }) => {
      const key = await paperFileKeyOf(db, table, of.id)
      if (!key || !of.file) return reply.code(404).send({ error: "There's no file for this one." })
      if (!files.on) return reply.code(409).send({ error: "The file is in the storage bucket, which isn't set up on this server." })
      const v = await getVehicle(db, of.vehicleId)
      try {
        return sendFile(reply, await files.read(key), of.file.type, documentFileName(v ? vehicleName(v) : '', of.title, of.file.type))
      } catch (err) {
        if (err instanceof FileGone) return reply.code(404).send({ error: err.message })
        if (err instanceof FileLocked) return reply.code(409).send({ error: err.message })
        throw err
      }
    }
    scope.get('/api/vehicle-documents/:id/file', async (req: VehicleDocumentReq, reply) => {
      const doc = await getVehicleDocument(db, req.params.id)
      if (!doc) return reply.code(404).send({ error: 'That document is no longer there.' })
      if (!readsVehicleDocumentOf(await readingOf(db.reads, req.role, req.reader ?? {}), doc)) return reply.code(403).send({ error: VEHICLE_DOCUMENTS_REFUSAL })
      return vehicleFile(reply, 'vehicle_documents', doc)
    })
    scope.get('/api/vehicle-faults/:id/file', async (req: VehicleDocumentReq, reply) => {
      const fault = await getVehicleFault(db, req.params.id)
      if (!fault) return reply.code(404).send({ error: 'That fault is no longer there.' })
      return vehicleFile(reply, 'vehicle_faults', { ...fault, title: 'Photos of a fault' })
    })

    const noStore = (reply: FastifyReply) => reply.header('cache-control', 'no-store').header('x-robots-tag', 'noindex')
    /**
     * Back to the page, the message in their documents, and a refused renewal's form open again under its card (o). A
     * refusal lands on what it's about, the field or its line, as the page's other forms' do; the thanks, on the section.
     */
    const backTo = (reply: FastifyReply, token: string, said: Said, renews?: string | null) =>
      reply.redirect(`/f/${encodeURIComponent(token)}?${new URLSearchParams({ m: said, s: 'documents', ...(renews ? { o: renews } : {}) })}#${said === 'doc-sent' ? 'documents' : REFUSED}`, 303)

    /** Whose link a form is being sent on, found before its body is read. */
    const sender = new WeakMap<FastifyRequest, Person>()

    /**
     * A freelancer sends a document from their link, new or a renewal of
     * one of theirs, for the office to check. A form too big for the route
     * comes back to the page saying so, as any other refusal does.
     */
    scope.post(
      '/f/:token/documents',
      {
        bodyLimit: LINK_ROUTE_LIMIT,
        // The link is looked up before the body is read, so a made-up link, or one with nowhere to keep files, never has
        // a file read into the server's memory for it: anyone can post to an address.
        onRequest: async (req: LinkReq, reply) => {
          const person = await personByToken(db, req.params.token)
          if (!person) return reply.code(404).type('text/html').send(renderGone())
          if (!files.on) return backTo(reply, person.linkToken, 'doc-not-on')
          sender.set(req, person)
        },
        errorHandler: (err: FastifyError, req: LinkReq, reply) => {
          if (err.code === 'FST_ERR_CTP_BODY_TOO_LARGE') return backTo(reply, req.params.token, 'doc-too-big')
          throw err
        },
      },
      async (req: LinkReq, reply) => {
        const person = sender.get(req)!
        const back = (said: Said) => backTo(reply, person.linkToken, said)
        let form
        try {
          form = readForm(req.body as Buffer, req.headers['content-type'])
        } catch (err) {
          if (err instanceof NotAForm) return back('try-again')
          throw err
        }
        const renews = form.fields.renews?.trim() || null
        // The page only ever sends one of the app's ids; anything else is no document of theirs.
        if (renews && !/^[\w-]{1,64}$/.test(renews)) return back('doc-not-yours')
        const again = (said: Said) => backTo(reply, person.linkToken, said, renews)
        const file = form.file
        if (!file?.length) return again('doc-no-file')
        if (file.length > MAX_FILE_BYTES) return again('doc-too-big')
        const found = fileTypeOf(file.subarray(0, FILE_HEAD_BYTES))
        if ('refused' in found) return again(found.refused === WEB_FILE ? 'doc-web-page' : 'doc-not-a-file')
        // A renewal is the kind of the one it renews, whatever the form says.
        const kind = DOCUMENT_KINDS.find((k) => k === form.fields.kind) ?? (renews ? 'other' : undefined)
        if (!kind) return back('try-again')
        // Control characters become spaces: the database takes no NUL, and none belongs in a title. Cleaned again once
        // cut to length, which can leave half an emoji at the end (shared/src/plain.ts).
        const title = cleanText((form.fields.title ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 100)).trim() || DOCUMENT_TITLES[kind] || 'Document'
        const expires = (form.fields.expires ?? '').trim()
        if (expires && !isDay(expires)) return again('check-the-dates')
        try {
          await linkSend(db, files, person, { kind, title, expires: expires || null, renews }, file, found.type, describeDevice(req.headers['user-agent']))
        } catch (err) {
          if (err instanceof Refused) return back(err.reason.code === 'not-found' ? 'doc-not-yours' : 'try-again')
          if (err instanceof NotKept) return again('doc-not-kept')
          throw err
        }
        onChange()
        return back('doc-sent')
      }
    )

    /**
     * A document for the crew on their call sheet (ADR 0196): only one on the sheet as they'd see it now, so one made
     * office-only, a call they've left, or a job that's off is "not found", as one that doesn't exist.
     */
    scope.get('/f/:token/sheet/:call/documents/:id', async (req: FastifyRequest<{ Params: { token: string; call: string; id: string } }>, reply) => {
      noStore(reply)
      const person = await personByToken(db, req.params.token)
      if (!person) return reply.code(404).type('text/html').send(renderGone())
      const base = ownPagePath(req, person.linkToken)
      const sheet = await sheetFor(db, person.id, req.params.call)
      // A 3D plan is drawn on a page of its own (below), not given as a file.
      const shown = sheet?.documents?.find((d) => d.id === req.params.id && d.file && d.file.type !== 'venue')
      const doc = shown ? await getAttachment(db, shown.id) : undefined
      const key = doc ? await attachmentFileKeyOf(db, doc.id) : null
      if (!doc || !doc.file || !key) return reply.code(404).type('text/html').send(renderNoFile(base, "There's no file here: it isn't on your call sheet now, or it has gone."))
      if (!files.on) return reply.code(404).type('text/html').send(renderNoFile(base, "Files can't be opened here just now. Ask the office for a copy."))
      try {
        return sendFile(reply, await files.read(key), doc.file.type, documentFileName((await ownerName(db, doc.owner, doc.ownerId)) ?? '', doc.title, doc.file.type))
      } catch (err) {
        if (err instanceof FileGone || err instanceof FileLocked) return reply.code(404).type('text/html').send(renderNoFile(base, "This file can't be opened just now. Ask the office for a copy."))
        throw err
      }
    })

    /** The 3D plan of a call sheet's venue, while it's on that person's sheet (ADR 0330). */
    const planOnSheet = async (personId: string, callId: string, planId: string) => {
      const sheet = await sheetFor(db, personId, callId)
      const plan = sheet?.documents?.find((d) => d.id === planId && d.file?.type === 'venue')
      return sheet && plan ? { sheet, plan } : undefined
    }

    /** What the job of a call has laid out in one of its rooms (ADR 0335). */
    const laidOutFor = async (callId: string, planId: string) => {
      const { rows } = await db.query<{ project_id: string | null }>('SELECT project_id FROM crew_calls WHERE id = $1', [callId])
      return rows[0]?.project_id ? layoutOf(db, rows[0].project_id, planId) : []
    }

    // The venue in 3D for the crew (ADR 0330): the page, what's marked in words, and then what it draws, asked for by the page.
    scope.get('/f/:token/sheet/:call/venue/:id', async (req: FastifyRequest<{ Params: { token: string; call: string; id: string } }>, reply) => {
      noStore(reply)
      const person = await personByToken(db, req.params.token)
      if (!person) return reply.code(404).type('text/html').send(renderGone())
      const base = ownPagePath(req, person.linkToken)
      const on = await planOnSheet(person.id, req.params.call, req.params.id)
      if (!on) return reply.code(404).type('text/html').send(renderNoSheet(base, 'call sheet', "There's no 3D plan here for you: you may not be booked on it any more, or the office has taken it off."))
      return reply
        .type('text/html')
        .header('content-security-policy', VENUE_PAGE_POLICY)
        .send(renderVenuePlan(on.sheet.venue?.name ?? 'The venue', on.plan, await marksOf(db, on.plan.id), await laidOutFor(req.params.call, on.plan.id), await sightsOf(db, on.plan.id), base, req.params.call))
    })
    scope.get('/f/:token/sheet/:call/venue/:id/drawing', async (req: FastifyRequest<{ Params: { token: string; call: string; id: string } }>, reply) => {
      noStore(reply)
      const person = await personByToken(db, req.params.token)
      const on = person && (await planOnSheet(person.id, req.params.call, req.params.id))
      const key = on ? await attachmentFileKeyOf(db, on.plan.id) : null
      if (!on || !key) return reply.code(404).send({ error: "There's no 3D plan here for you: you may not be booked on it any more, or the office has taken it off." })
      const cannot = "The 3D drawing can't be opened just now. Ask the office about it."
      if (!files.on) return reply.code(409).send({ error: cannot })
      try {
        return reply.send(crewPlan(await files.read(key), await marksOf(db, on.plan.id), await laidOutFor(req.params.call, on.plan.id), await sightsOf(db, on.plan.id)))
      } catch (err) {
        if (err instanceof FileGone || err instanceof FileLocked) return reply.code(409).send({ error: cannot })
        throw err
      }
    })

    // The building itself, when it's a model: as it's kept, not written out in the drawing above (ADR 0334).
    scope.get('/f/:token/sheet/:call/venue/:id/model', async (req: FastifyRequest<{ Params: { token: string; call: string; id: string } }>, reply) => {
      noStore(reply)
      const person = await personByToken(db, req.params.token)
      const on = person && (await planOnSheet(person.id, req.params.call, req.params.id))
      const key = on ? await attachmentFileKeyOf(db, on.plan.id) : null
      if (!key || !files.on) return reply.code(404).send({ error: "There's no 3D plan here for you." })
      try {
        const file = await files.read(key)
        if (!isGlb(file)) return reply.code(404).send({ error: "There's no 3D plan here for you." })
        return reply.type('model/gltf-binary').send(planForCrew(file))
      } catch (err) {
        if (err instanceof FileGone || err instanceof FileLocked) return reply.code(409).send({ error: "The 3D drawing can't be opened just now. Ask the office about it." })
        throw err
      }
    })

    // What it looks like (ADR 0337), for whoever has the plan on their call sheet.
    scope.get('/f/:token/sheet/:call/venue/:id/sight/:sight', async (req: FastifyRequest<{ Params: { token: string; call: string; id: string; sight: string } }>, reply) => {
      noStore(reply)
      const person = await personByToken(db, req.params.token)
      const on = person && (await planOnSheet(person.id, req.params.call, req.params.id))
      if (!on) return reply.code(404).send({ error: "There's no 3D plan here for you." })
      return sendSight(reply, req.params.sight, on.plan.id)
    })

    /** One of their own documents' files; anyone else's is "not found", as one that doesn't exist. */
    scope.get('/f/:token/documents/:id', async (req: LinkReq, reply) => {
      noStore(reply)
      const person = await personByToken(db, req.params.token)
      if (!person) return reply.code(404).type('text/html').send(renderGone())
      const base = ownPagePath(req, person.linkToken)
      const doc = await getDocument(db, req.params.id ?? '')
      const key = doc?.personId === person.id ? await fileKeyOf(db, doc.id) : null
      if (!doc || doc.personId !== person.id || !key || !doc.file) return reply.code(404).type('text/html').send(renderNoFile(base, "There's no file here: it isn't one of yours, or it has gone."))
      if (!files.on) return reply.code(404).type('text/html').send(renderNoFile(base, "Files can't be opened here just now. Ask the office for a copy."))
      try {
        return sendFile(reply, await files.read(key), doc.file.type, documentFileName(person.name, doc.title, doc.file.type))
      } catch (err) {
        if (err instanceof FileGone) return reply.code(404).type('text/html').send(renderNoFile(base, "This file isn't in the storage any more. Send it again from your page."))
        if (err instanceof FileLocked) return reply.code(409).type('text/html').send(renderNoFile(base, "This file can't be opened just now. Ask the office for a copy."))
        throw err
      }
    })
  })
}
