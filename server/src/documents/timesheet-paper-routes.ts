import {
  documentFileName,
  FILE_HEAD_BYTES,
  FILE_TOO_BIG,
  PAPERS_WAIT,
  fileTypeOf,
  MAX_FILE_BYTES,
  newId,
  NO_FILE,
  parseEuro,
  RATES_REFUSAL,
  readsRatesIn,
  RECEIPTS_AT_ONCE,
  timesheetPaperDetails,
  WEB_FILE,
  type CrewCall,
  type FileType,
  type Offer,
  type Person,
  type TimesheetPaperKind,
} from '@sh/shared'
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { renderGone } from '../crew/page.ts'
import type { PaperSaid } from '../crew/links.ts'
import { getCall, getOffer, getPerson, personByToken } from '../crew/store.ts'
import { getTimesheet } from '../crew/timesheets.ts'
import { applyMutation } from '../commands.ts'
import type { Db } from '../db.ts'
import { describeDevice } from '../devices.ts'
import { ownPagePath } from '../http.ts'
import { Refused } from '../kernel.ts'
import { usesTimesheets } from '../office/store.ts'
import { readingOf } from '../reading.ts'
import { FileGone, FileLocked, NotKept, type DocumentFiles } from './files.ts'
import { NotAForm, readForm } from './form.ts'
import { renderNoFile } from './page.ts'
import { sendFile } from './send-file.ts'
import { addTimesheetPaper, paperFile } from './timesheet-papers.ts'

/**
 * Receipts and invoices with timesheets (ADR 0390), written and read only
 * through the server: a freelancer's through their own link, whose page has
 * no script and posts a form with the files, and the office's from the app.
 * Each file is checked by its first bytes to be a PDF or a photo. Read back
 * by whoever reads the timesheet's amounts, and by whose timesheet it is.
 */

const ROUTE_LIMIT = MAX_FILE_BYTES + 256 * 1024
/** Read up to this from the link and then refused in words: turned away sooner, a phone shows its own "connection reset" (audit, 5 November 2026, finding 14). */
const LINK_ROUTE_LIMIT = 52 * 1024 * 1024

type LinkReq = FastifyRequest<{ Params: { token: string; id: string; paper: string }; Querystring: { kind?: string } }>
type AppReq = FastifyRequest<{ Params: { id: string }; Querystring: { client?: string; offerId?: string; kind?: string; number?: string; cents?: string } }>

const nameOf = (person: Person | undefined, call: CrewCall | undefined, p: { kind: string; number: string }, type: FileType) =>
  documentFileName(
    person?.name ?? '',
    [p.kind === 'invoice' ? `Invoice${p.number ? ` ${p.number}` : ''}` : 'Receipt', call?.project].filter(Boolean).join(', '),
    type,
  )

export function registerTimesheetPaperRoutes(app: FastifyInstance, { db, files, onChange }: { db: Db; files: DocumentFiles; onChange: () => void }) {
  const noStore = (reply: FastifyReply) => reply.header('cache-control', 'no-store').header('x-robots-tag', 'noindex')
  /** Back to the timesheet, the message in the part of the page it's about. */
  const backTo = (reply: FastifyReply, token: string, offerId: string, m: PaperSaid, kind: TimesheetPaperKind, typed: Record<string, string> = {}) =>
    reply.redirect(`/f/${encodeURIComponent(token)}/timesheet/${encodeURIComponent(offerId)}?${new URLSearchParams({ m, s: kind, ...typed })}#${kind}`, 303)
  /** Which of the page's two forms it is, in its address, so a send refused before it is read is said in its own part too. */
  const kindOf = (req: LinkReq): TimesheetPaperKind => (req.query.kind === 'invoice' ? 'invoice' : 'receipt')

  /** Their own booking, with its call. */
  async function bookingOf(person: Person, offerId: string): Promise<{ offer: Offer; call: CrewCall } | undefined> {
    const offer = await getOffer(db, offerId)
    const call = offer && offer.personId === person.id ? await getCall(db, offer.callId) : undefined
    return offer && call ? { offer, call } : undefined
  }

  /** Whose link a form is being sent on, found before its body is read. */
  const sender = new WeakMap<FastifyRequest, Person>()

  void app.register(async (scope) => {
    scope.addContentTypeParser('multipart/form-data', { parseAs: 'buffer', bodyLimit: LINK_ROUTE_LIMIT }, (_req, body, done) => done(null, body))
    scope.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: ROUTE_LIMIT }, (_req, body, done) => done(null, body))

    scope.post(
      '/f/:token/timesheet/:id/papers',
      {
        bodyLimit: LINK_ROUTE_LIMIT,
        // The link and the booking are looked up before the body is read, so a made-up one never has files read into memory for it.
        onRequest: async (req: LinkReq, reply) => {
          const person = await personByToken(db, req.params.token)
          if (!person) return reply.code(404).type('text/html').send(renderGone())
          if (!(await usesTimesheets(db)) || !(await bookingOf(person, req.params.id))) return reply.redirect(`/f/${person.linkToken}`, 303)
          if (!files.on) return backTo(reply, person.linkToken, req.params.id, 'doc-not-on', kindOf(req))
          sender.set(req, person)
        },
        errorHandler: (err: FastifyError, req: LinkReq, reply) => {
          if (err.code === 'FST_ERR_CTP_BODY_TOO_LARGE') return backTo(reply, req.params.token, req.params.id, 'papers-too-big', kindOf(req))
          throw err
        },
      },
      async (req: LinkReq, reply) => {
        const person = sender.get(req)!
        let form
        try {
          // Room for one more than go at once, so too many is said rather than some left behind.
          form = readForm(req.body as Buffer, req.headers['content-type'], RECEIPTS_AT_ONCE + 1)
        } catch (err) {
          // More files than are read for is the one way the page's own form goes wrong.
          if (err instanceof NotAForm) return backTo(reply, person.linkToken, req.params.id, 'papers-too-many', kindOf(req))
          throw err
        }
        const kind = kindOf(req)
        // A refusal keeps what was typed beside the file, which a browser never lets a page put back.
        const typed: Record<string, string> =
          kind === 'invoice' ? { number: (form.fields.number ?? '').slice(0, 60), total: (form.fields.total ?? '').slice(0, 20) } : {}
        const back = (m: PaperSaid) => backTo(reply, person.linkToken, req.params.id, m, kind, m === 'invoice-sent' ? {} : typed)
        const sent = form.files.filter((f) => f.length > 0)
        if (!sent.length) return back('doc-no-file')
        if (sent.length > (kind === 'invoice' ? 1 : RECEIPTS_AT_ONCE)) return back('papers-too-many')
        // The page gives the form an id of its own, so the same form sent twice puts each paper there once.
        const given = form.fields.id ?? ''
        if (!/^[\w-]{8,40}$/.test(given)) return back('try-again')
        // Checked together before any is kept: one that isn't a receipt is said, and nothing is half sent.
        const types: FileType[] = []
        for (const f of sent) {
          if (f.length > MAX_FILE_BYTES) return back('doc-too-big')
          const found = fileTypeOf(f.subarray(0, FILE_HEAD_BYTES))
          if ('refused' in found) return back(found.refused === WEB_FILE ? 'doc-web-page' : 'doc-not-a-file')
          types.push(found.type)
        }
        const total = kind === 'invoice' ? parseEuro(form.fields.total ?? '') : undefined
        if (total && !total.cents) return back('invoice-total')
        for (const [i, file] of sent.entries()) {
          const details = timesheetPaperDetails.safeParse({
            id: `${given}-${i}`,
            offerId: req.params.id,
            kind,
            number: (form.fields.number ?? '').slice(0, 60),
            cents: total?.cents ?? null,
          })
          if (!details.success) return back('invoice-total')
          try {
            await addTimesheetPaper(db, files, details.data, types[i]!, file, { link: person.id, device: describeDevice(req.headers['user-agent']) })
            onChange()
          } catch (err) {
            // Sent twice: the first send has it.
            if (err instanceof Refused && err.reason.code === 'conflict') continue
            if (err instanceof Refused) return back('paper-not-now')
            if (err instanceof NotKept) return back(i ? 'papers-some' : 'doc-not-kept')
            throw err
          }
        }
        return back(kind === 'invoice' ? 'invoice-sent' : 'receipts-sent')
      },
    )

    /** Take one off: a plain form, as the page has no script. */
    scope.post('/f/:token/timesheet/:id/papers/:paper/remove', async (req: LinkReq, reply) => {
      const person = await personByToken(db, req.params.token)
      if (!person) return reply.code(404).type('text/html').send(renderGone())
      const paper = (await bookingOf(person, req.params.id)) && (await paperFile(db, req.params.paper))
      if (!paper || paper.offerId !== req.params.id) return backTo(reply, person.linkToken, req.params.id, 'paper-removed', 'receipt')
      const result = await applyMutation(
        db,
        `link:${person.id}`,
        { id: newId(), name: 'timesheet.paperRemove', args: { id: req.params.id, paper: req.params.paper }, createdAt: new Date().toISOString() },
        { via: 'link', device: describeDevice(req.headers['user-agent']) },
      )
      if (result.status !== 'applied') return backTo(reply, person.linkToken, req.params.id, 'paper-stays', paper.kind)
      onChange()
      return backTo(reply, person.linkToken, req.params.id, 'paper-removed', paper.kind)
    })

    scope.get('/f/:token/timesheet/:id/papers/:paper', async (req: LinkReq, reply) => {
      noStore(reply)
      const person = await personByToken(db, req.params.token)
      if (!person) return reply.code(404).type('text/html').send(renderGone())
      const base = ownPagePath(req, person.linkToken)
      const nothing = (text: string) => reply.code(404).type('text/html').send(renderNoFile(base, text))
      const booking = await bookingOf(person, req.params.id)
      const paper = booking && (await paperFile(db, req.params.paper))
      if (!booking || !paper || paper.offerId !== booking.offer.id) return nothing("There's no file here: it isn't one of yours, or it has gone.")
      if (!files.on) return nothing("Files can't be opened here just now. Ask the office for a copy.")
      try {
        return sendFile(reply, await files.read(paper.key), paper.type, nameOf(person, booking.call, paper, paper.type))
      } catch (err) {
        if (err instanceof FileGone || err instanceof FileLocked) return nothing("This file can't be opened just now. Ask the office for a copy.")
        throw err
      }
    })

    /** The office puts one with a timesheet, sent to it some other way. */
    scope.post('/api/timesheet-papers/:id/file', { bodyLimit: ROUTE_LIMIT, config: { needs: 'crew' } }, async (req: AppReq, reply) => {
      if (!files.on) return reply.code(409).send({ error: PAPERS_WAIT })
      const body = req.body
      if (!Buffer.isBuffer(body) || body.length === 0) return reply.code(400).send({ error: NO_FILE })
      if (body.length > MAX_FILE_BYTES) return reply.code(413).send({ error: FILE_TOO_BIG })
      const found = fileTypeOf(body.subarray(0, FILE_HEAD_BYTES))
      if ('refused' in found) return reply.code(415).send({ error: found.refused })
      const q = req.query
      const details = timesheetPaperDetails.safeParse({
        id: req.params.id,
        offerId: q.offerId,
        kind: q.kind,
        number: q.number ?? '',
        cents: q.cents ? Number(q.cents) : null,
      })
      if (!details.success) return reply.code(400).send({ error: details.error.issues[0]?.message ?? 'Check the details and try again.' })
      if (!(await reads(req, details.data.offerId))) return reply.code(403).send({ error: RATES_REFUSAL })
      try {
        await addTimesheetPaper(db, files, details.data, found.type, body, {
          clientId: q.client,
          userId: req.user?.id,
          device: describeDevice(req.headers['user-agent']),
        })
      } catch (err) {
        if (err instanceof Refused) return reply.code(409).send({ error: err.reason.message })
        if (err instanceof NotKept) return reply.code(502).send({ error: err.message })
        throw err
      }
      onChange()
      return { ok: true }
    })

    scope.get('/api/timesheet-papers/:id/file', async (req: AppReq, reply) => {
      noStore(reply)
      const paper = await paperFile(db, req.params.id)
      const offer = paper && (await getOffer(db, paper.offerId))
      if (!paper || !offer || !(await getTimesheet(db, paper.offerId))) return reply.code(404).send({ error: 'That receipt or invoice is no longer there.' })
      if (!(await reads(req, paper.offerId))) return reply.code(403).send({ error: RATES_REFUSAL })
      if (!files.on) return reply.code(409).send({ error: "The file is in the storage bucket, which isn't set up on this server." })
      try {
        return sendFile(
          reply,
          await files.read(paper.key),
          paper.type,
          nameOf(await getPerson(db, offer.personId), await getCall(db, offer.callId), paper, paper.type),
        )
      } catch (err) {
        if (err instanceof FileGone) return reply.code(404).send({ error: err.message })
        if (err instanceof FileLocked) return reply.code(409).send({ error: err.message })
        throw err
      }
    })
  })

  /** Whether this reader is sent the timesheet's amounts, as the feed has it: its department's rates, or their own booking. */
  async function reads(req: FastifyRequest, offerId: string): Promise<boolean> {
    const reading = await readingOf(db.reads, req.role, req.reader ?? {})
    const offer = await getOffer(db, offerId)
    const call = offer && (await getCall(db, offer.callId))
    return !!offer && (offer.personId === reading.personId || readsRatesIn(reading, call?.department))
  }
}
