import { cleanText, documentFileName, FILE_TYPES, irishToday, VEHICLE_DOCUMENT_KINDS, VEHICLE_PHOTOS_AT_ONCE, vehicleDocumentTitle, vehicleFaultReport, vehicleName, vehiclePagePath, type Vehicle } from '@sh/shared'
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { Db } from '../db.ts'
import { describeDevice } from '../devices.ts'
import { FileGone, FileLocked, NotKept, type DocumentFiles } from '../documents/files.ts'
import { NotAForm, readForm } from '../documents/form.ts'
import { publicOrigin } from '../http.ts'
import { Refused } from '../kernel.ts'
import { officeFor } from '../office/store.ts'
import { renderNoVehicle, renderVehicle, type VehicleForm, type VehiclePageData } from './page.ts'
import { getVehicleDocument, newVehiclePage, paperFileKeyOf, papersOnPage, sendVehicleDocument, sendVehicleFault, vehicleByCode, vehiclePages } from './papers.ts'
import { asOneFile } from './photos-pdf.ts'

/**
 * The page a vehicle's QR code opens (ADR 0353), and the codes themselves
 * for whoever prints them. The code is all it takes to open the page, so
 * it shows only what's said to show in the vehicle, and what's sent from
 * it waits for the office. Forms work with no script.
 */

/** Ten photos as a phone takes them, from a page whose script didn't run. */
const ROUTE_LIMIT = 40 * 1024 * 1024
/** More than anyone with a vehicle and a pile of receipts sends, and few enough that a script can't fill the storage. */
const SEND_LIMIT = { max: 20, timeWindow: '10 minutes' }

type Req = FastifyRequest<{ Params: { code: string; id?: string }; Querystring: { m?: string } }>
type Flash = NonNullable<VehiclePageData['flash']>

const SAID: Record<string, Flash> = {
  'document-sent': { ok: true, text: 'Sent, thank you. The office will check it and file it.' },
  'fault-logged': { ok: true, text: 'Logged, thank you. The office has it.' },
  'not-safe': { ok: true, text: "Logged. Don't drive it: ring the office now, and they'll sort another way." },
  'too-big': { ok: false, text: 'That was too much to send in one go. Send fewer photos, or smaller ones.' },
  'try-again': { ok: false, text: "That didn't send. Try again." },
}

export function registerVehiclePages(app: FastifyInstance, { db, files, onChange }: { db: Db; files: DocumentFiles; onChange: () => void }) {
  const noStore = (reply: FastifyReply) => reply.header('cache-control', 'no-store').header('x-robots-tag', 'noindex')
  const gone = async (reply: FastifyReply, text?: string) => noStore(reply).code(404).type('text/html').send(renderNoVehicle(await officeFor(db), text))

  const page = async (code: string, v: Vehicle, more: Pick<VehiclePageData, 'flash' | 'kept'> = {}) =>
    renderVehicle({ base: vehiclePagePath(code), vehicle: v, ...(await papersOnPage(db, v.id)), today: irishToday(), files: files.on, office: await officeFor(db), ...more })

  app.get('/v/:code', async (req: Req, reply) => {
    const v = await vehicleByCode(db, req.params.code)
    if (!v) return gone(reply)
    const m = req.query.m ?? ''
    return noStore(reply)
      .type('text/html')
      .send(await page(req.params.code, v, Object.hasOwn(SAID, m) ? { flash: SAID[m] } : {}))
  })

  /** A document shown in the vehicle, opened in the browser: someone at the side of the road has to show it, not find it among downloads. */
  app.get('/v/:code/documents/:id', async (req: Req, reply) => {
    const v = await vehicleByCode(db, req.params.code)
    if (!v) return gone(reply)
    const doc = await getVehicleDocument(db, req.params.id!)
    if (!doc || doc.vehicleId !== v.id || !doc.shown || !doc.checkedAt || !doc.file) return gone(reply, "That document isn't kept in this vehicle any more. Go back and open the page again, or ring the office.")
    const key = await paperFileKeyOf(db, 'vehicle_documents', doc.id)
    const cannot = "That file can't be opened just now. Ring the office for a copy."
    if (!key || !files.on) return gone(reply, cannot)
    try {
      const data = await files.read(key)
      const name = documentFileName(vehicleName(v), doc.title, doc.file.type)
      const plain = name.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\x20-\x7e]|["\\]/g, '_')
      return noStore(reply)
        .type(FILE_TYPES[doc.file.type].mime)
        .header('content-disposition', `inline; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`)
        // A PDF viewer won't open in a sandbox, so it's the type, sent as what its bytes say and never guessed at, that keeps it from being a page.
        .header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'")
        .send(data)
    } catch (err) {
      if (err instanceof FileGone || err instanceof FileLocked) return gone(reply, cannot)
      throw err
    }
  })

  /** Whose page a form is being sent from, found before its body is read, so a made-up code never has photos read into the server's memory. */
  const from = new WeakMap<FastifyRequest, Vehicle>()

  void app.register(async (scope) => {
    scope.addContentTypeParser('multipart/form-data', { parseAs: 'buffer', bodyLimit: ROUTE_LIMIT }, (_req, body, done) => done(null, body))
    const back = (reply: FastifyReply, code: string, m: string) => noStore(reply).redirect(`${vehiclePagePath(encodeURIComponent(code))}?m=${m}`, 303)
    const options = {
      bodyLimit: ROUTE_LIMIT,
      config: { rateLimit: SEND_LIMIT },
      onRequest: async (req: FastifyRequest, reply: FastifyReply) => {
        const v = await vehicleByCode(db, (req as Req).params.code)
        if (!v) return gone(reply)
        from.set(req, v)
      },
      errorHandler: (err: FastifyError, req: FastifyRequest, reply: FastifyReply) => {
        if (err.code === 'FST_ERR_CTP_BODY_TOO_LARGE') return back(reply, (req as Req).params.code, 'too-big')
        throw err
      },
    }

    /** One of the page's forms, read and sent on; a refusal draws the page again with what was typed. */
    const sends = (form: VehicleForm, send: (v: Vehicle, fields: Record<string, string>, sent: Buffer[], device: string | undefined) => Promise<{ refused: string; field?: Flash['field'] } | { said: string }>) => async (req: FastifyRequest, reply: FastifyReply) => {
      const v = from.get(req)!
      const code = (req as Req).params.code
      let fields: Record<string, string>
      let sent: Buffer[]
      try {
        // Two fields for files, and one over what's taken, so too many is said rather than some quietly left out.
        const read = readForm(req.body as Buffer, req.headers['content-type'], VEHICLE_PHOTOS_AT_ONCE + 3)
        fields = read.fields
        sent = read.files.filter((f) => f.length > 0)
      } catch (err) {
        if (err instanceof NotAForm) return back(reply, code, 'try-again')
        throw err
      }
      // The page gives each form an id of its own, so the same one sent twice is kept once.
      if (!/^[\w-]{8,40}$/.test(fields.id ?? '')) return back(reply, code, 'try-again')
      const refuse = async (text: string, field?: Flash['field']) =>
        noStore(reply).code(422).type('text/html').send(await page(code, v, { flash: { ok: false, text, form, field }, kept: { ...fields } }))
      if (!(fields.sender ?? '').trim()) return refuse('Your name is needed, so the office knows who to ask.', 'sender')
      if (sent.length > VEHICLE_PHOTOS_AT_ONCE) return refuse(`Send up to ${VEHICLE_PHOTOS_AT_ONCE} photos at a time.`, 'file')
      try {
        const did = await send(v, fields, sent, describeDevice(req.headers['user-agent']))
        if ('refused' in did) return refuse(did.refused, did.field)
        onChange()
        return back(reply, code, did.said)
      } catch (err) {
        if (err instanceof Refused) return refuse(err.reason.message ?? SAID['try-again']!.text)
        if (err instanceof NotKept) return refuse("The photos couldn't be kept just now. Try again in a minute.", 'file')
        throw err
      }
    }

    const nameOf = (fields: Record<string, string>) => cleanText(fields.sender!.replace(/\s+/g, ' ')).trim().slice(0, 100)

    scope.post(
      '/v/:code/documents',
      options,
      sends('document', async (v, fields, sent, device) => {
        const kind = VEHICLE_DOCUMENT_KINDS.find((k) => k === fields.kind)
        if (!kind) return { refused: 'Choose what the document is.' }
        if (!files.on) return { refused: "Documents can't be sent here yet. Give it to the office." }
        if (!sent.length) return { refused: 'Take a photo of it, or choose the file.', field: 'file' }
        const file = await asOneFile(sent, vehicleDocumentTitle(kind, v.kind) || 'Document')
        if ('refused' in file) return { refused: file.refused, field: 'file' }
        await sendVehicleDocument(db, files, { id: fields.id!, vehicleId: v.id, kind, sender: nameOf(fields) }, file.data, file.type, device)
        return { said: 'document-sent' }
      })
    )

    scope.post(
      '/v/:code/faults',
      options,
      sends('fault', async (v, fields, sent, device) => {
        if (fields.safe !== 'yes' && fields.safe !== 'no') return { refused: "Say whether it's safe to drive." }
        const report = vehicleFaultReport.safeParse({ id: fields.id, vehicleId: v.id, note: fields.note ?? '', safe: fields.safe === 'yes', reporter: nameOf(fields) })
        if (!report.success) return { refused: report.error.issues[0]?.message ?? 'Say what is wrong.', field: 'note' }
        const photos = sent.length && files.on ? await asOneFile(sent, `${v.name}: a fault`) : undefined
        if (photos && 'refused' in photos) return { refused: photos.refused, field: 'file' }
        await sendVehicleFault(db, files, report.data, photos, device)
        return { said: report.data.safe ? 'fault-logged' : 'not-safe' }
      })
    )
  })

  // For whoever prints the codes: each vehicle's page, and a new code when one has got out.
  app.get('/api/vehicle-pages', { config: { needs: 'stock' } }, async (req, reply) => {
    reply.header('cache-control', 'no-store')
    return { pages: await vehiclePages(db, publicOrigin(req)) }
  })

  app.post('/api/vehicles/:id/new-page', { config: { needs: 'stock' } }, async (req: FastifyRequest<{ Params: { id: string } }>, reply) => {
    try {
      await newVehiclePage(db, req.params.id, { userId: req.user?.id, device: describeDevice(req.headers['user-agent']) })
    } catch (err) {
      if (err instanceof Refused) return reply.code(404).send({ error: err.reason.message })
      throw err
    }
    return { pages: await vehiclePages(db, publicOrigin(req)) }
  })
}
