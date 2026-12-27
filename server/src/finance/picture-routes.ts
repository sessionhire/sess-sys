import { CLIENT_TURNS, FILE_HEAD_BYTES, fileTypeOf, MAX_PICTURE_BYTES, quotePictureOf, screensMark, type QuotePicture } from '@sh/shared'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { Db } from '../db.ts'
import { describeDevice } from '../devices.ts'
import { attachmentFileKeyOf, getAttachment } from '../documents/attachments.ts'
import type { DocumentFiles } from '../documents/files.ts'
import { jpegSize } from '../documents/jpeg.ts'
import { QUOTE_PICTURE_ACTION } from '../history-words.ts'
import { Refused, serverChange, type Ctx } from '../kernel.ts'
import { placedIn } from './client-room.ts'
import { getProject } from '../projects/store.ts'
import { emitPicture } from './handlers.ts'
import { getQuote, getQuotePicture } from './store.ts'

/**
 * A picture of a quote's LED screens in the venue's 3D plan (ADR 0326): made on the office's device, where the plan is
 * drawn, and kept here with the draft it's put on. Only a draft's is changed: a version that has gone keeps what the client
 * was shown. It's put on as the screens and the venue are at that moment, so the client is never shown it once either has
 * changed (`pictureStands`).
 */

/** A picture's route: the file as base64, and what it's of. */
const ROUTE_LIMIT = Math.ceil((MAX_PICTURE_BYTES * 4) / 3) + 64 * 1024

const NOT_A_PICTURE = "That picture didn't come through. Try again, or reload the app if it keeps happening."

export const sendPicture = (reply: FastifyReply, data: Buffer) =>
  reply
    .type('image/jpeg')
    .header('content-disposition', 'inline')
    .header('x-content-type-options', 'nosniff')
    .header('content-security-policy', "default-src 'none'; sandbox; frame-ancestors 'none'")
    .header('cache-control', 'no-store')
    .send(data)

type Req = FastifyRequest<{ Params: { id: string }; Querystring: { client?: string } }>

export function registerQuotePictureRoutes(app: FastifyInstance, { db, files, onChange }: { db: Db; files: DocumentFiles; onChange: () => void }) {
  const by = (req: Req) => ({
    clientId: typeof req.query.client === 'string' ? req.query.client.slice(0, 64) : undefined,
    userId: req.user?.id,
    device: describeDevice(req.headers['user-agent']),
  })
  /** The draft, held: a version that has gone is refused. */
  const draft = async (ctx: Ctx, id: string) => {
    const q = await getQuote(ctx.tx, id, true)
    if (!q) throw new Refused({ code: 'not-found', message: 'That quote is no longer here.' })
    if (q.status !== 'draft') throw new Refused({ code: 'conflict', message: 'That version has gone to the client, so its picture stays as it was. Start a new version to change it.' })
    return q
  }
  const refused = (reply: FastifyReply, err: unknown) => {
    if (err instanceof Refused) return reply.code(err.reason.code === 'not-found' ? 404 : 409).send({ error: err.reason.message })
    throw err
  }

  app.post('/api/quotes/:id/picture', { bodyLimit: ROUTE_LIMIT, config: { needs: 'money' } }, async (req: Req, reply) => {
    const body = (req.body ?? {}) as { of?: unknown; jpeg?: unknown }
    const of = quotePictureOf.safeParse(body.of)
    const bytes = typeof body.jpeg === 'string' ? Buffer.from(body.jpeg, 'base64') : undefined
    if (!of.success || !bytes?.length) return reply.code(400).send({ error: NOT_A_PICTURE })
    if (bytes.length > MAX_PICTURE_BYTES) return reply.code(413).send({ error: 'That picture is too big to go on a quote.' })
    const type = fileTypeOf(bytes.subarray(0, FILE_HEAD_BYTES))
    const size = jpegSize(bytes)
    if ('refused' in type || type.type !== 'jpeg' || !size) return reply.code(415).send({ error: NOT_A_PICTURE })
    const id = req.params.id.slice(0, 64)
    // Read first, for the history to name the venue.
    const plan = await getAttachment(db.reads, of.data.plan)
    const { rows } = plan ? await db.reads.query<{ name: string }>('SELECT name FROM venues WHERE id = $1', [plan.ownerId]) : { rows: [] }
    const venue = rows[0]?.name
    // Which drawing they were placed in, so the client is never shown them in another (ADR 0336). Without its file, the room just isn't shown.
    const key = plan ? await attachmentFileKeyOf(db.reads, plan.id) : null
    const placed = key && files.on ? await files.read(key).then(placedIn, () => undefined) : undefined
    if (!plan || plan.owner !== 'venue' || plan.kind !== 'plan-3d' || !venue) return reply.code(404).send({ error: 'That 3D plan is no longer on the venue’s page.' })
    try {
      await serverChange(db, { name: QUOTE_PICTURE_ACTION, args: { id, venue }, ...by(req) }, async (ctx) => {
        const q = await draft(ctx, id)
        const job = await getProject(ctx.tx, q.projectId)
        if (job?.venueId !== plan.ownerId) throw new Refused({ code: 'conflict', message: `The job isn’t at ${venue} any more, so the picture isn’t of where it’s for.` })
        if (of.data.mark !== screensMark(q.lines)) throw new Refused({ code: 'conflict', message: 'The quote’s screens aren’t the ones in the picture. Wait for the quote to say Saved, then try again.' })
        const about: QuotePicture = { ...of.data, venueId: plan.ownerId, venue, ...size, at: new Date().toISOString(), ...(placed ? { placedIn: placed } : {}) }
        await ctx.tx.query('INSERT INTO quote_pictures (quote_id, about, jpeg_base64) VALUES ($1, $2, $3) ON CONFLICT (quote_id) DO UPDATE SET about = excluded.about, jpeg_base64 = excluded.jpeg_base64', [
          id,
          JSON.stringify(about),
          bytes.toString('base64'),
        ])
        await emitPicture(ctx, id)
      })
    } catch (err) {
      return refused(reply, err)
    }
    onChange()
    return { ok: true }
  })

  /** What the client can turn in 3D (ADR 0336). Changed on a version that has gone too: it's who can see the venue, not what was quoted. */
  app.post('/api/quotes/:id/picture/turns', { config: { needs: 'money' } }, async (req: Req, reply) => {
    const id = req.params.id.slice(0, 64)
    const turns = CLIENT_TURNS.find((t) => t === (req.body as { turns?: unknown } | null)?.turns)
    if (!turns) return reply.code(400).send({ error: 'Pick what the client can turn.' })
    try {
      await serverChange(db, { name: QUOTE_PICTURE_ACTION, args: { id, turns }, ...by(req) }, async (ctx) => {
        const { rows } = await ctx.tx.query(`UPDATE quote_pictures SET about = about || jsonb_build_object('turns', $2::text) WHERE quote_id = $1 RETURNING quote_id`, [id, turns])
        if (!rows.length) throw new Refused({ code: 'not-found', message: 'There is no picture on that quote any more.' })
        await emitPicture(ctx, id)
      })
    } catch (err) {
      return refused(reply, err)
    }
    onChange()
    return { ok: true }
  })

  app.delete('/api/quotes/:id/picture', { config: { needs: 'money' } }, async (req: Req, reply) => {
    const id = req.params.id.slice(0, 64)
    try {
      await serverChange(db, { name: QUOTE_PICTURE_ACTION, args: { id, off: true }, ...by(req) }, async (ctx) => {
        await draft(ctx, id)
        await ctx.tx.query('DELETE FROM quote_pictures WHERE quote_id = $1', [id])
        await emitPicture(ctx, id)
      })
    } catch (err) {
      return refused(reply, err)
    }
    onChange()
    return { ok: true }
  })

  app.get('/api/quotes/:id/picture', { config: { needs: 'money' } }, async (req: Req, reply) => {
    const id = req.params.id.slice(0, 64)
    const picture = (await getQuote(db.reads, id)) && (await getQuotePicture(db.reads, id))
    if (!picture) return reply.code(404).header('cache-control', 'no-store').send({ error: 'There is no picture on that quote.' })
    return sendPicture(reply, picture)
  })
}
