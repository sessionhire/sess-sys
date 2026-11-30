import {
  FILE_HEAD_BYTES,
  FILE_TOO_BIG,
  fileTypeOf,
  isPhotoType,
  LOGO_ACTIONS,
  LOGO_REFUSAL,
  LOGO_SETTING_ID,
  mayChangeLogo,
  MAX_FILE_BYTES,
  mayChangePhoto,
  mayChangeProductPhoto,
  mayAddProducts,
  NO_FILE,
  NOT_A_PHOTO,
  PHOTO_ACTIONS,
  PHOTO_REFUSAL,
  PHOTOS_WAIT,
  photoMime,
  PRODUCT_PHOTO_ACTIONS,
  PRODUCT_PHOTO_REFUSAL,
  PRODUCT_PHOTOS_FULL,
  PRODUCT_PHOTOS_MOST,
  readsPhotoOf,
  type PhotoType,
} from '@sh/shared'
import { randomUUID } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { getPerson } from '../crew/store.ts'
import { getModel } from '../stock/store.ts'
import { getSetting } from '../office/store.ts'
import type { Db, Queryable } from '../db.ts'
import { describeDevice } from '../devices.ts'
import { emit, Refused, serverChange } from '../kernel.ts'
import { readingOf } from '../reading.ts'
import { recordArgs, withFile, type Who } from './actions.ts'
import { FileGone, FileLocked, NotKept, type DocumentFiles } from './files.ts'
import { claimFile, queueFile } from './store.ts'

/**
 * A person's photo on their page (ADR 0065), kept as documents' files are
 * (ADR 0029): sent by the device as the request's whole body, already made
 * a small square JPEG there, and checked again here by its first bytes.
 * Put up and taken down by the person themselves or a role that changes
 * crew; read by everyone signed in who reads that person's details. The
 * photo is sent back to be shown, not downloaded, and its address changes
 * with each new one, so a browser keeps it for as long as it likes.
 *
 * A product's photo (ADR 0083) is kept and sent the same way, put up and
 * taken down by whoever changes stock, and read by everyone signed in.
 * The company's logo (ADR 0106) is too, on the "logo" setting, put up and
 * taken down by whoever changes settings.
 */

const ROUTE_LIMIT = MAX_FILE_BYTES + 256 * 1024

type Req = FastifyRequest<{ Params: { id: string }; Querystring: { client?: string } }>

/** Where a person's or product's photo is kept and what it is, for the server alone. */
async function photoOf(q: Queryable, id: string, table: 'people' | 'models' | 'settings' = 'people'): Promise<{ key: string; type: PhotoType } | undefined> {
  const { rows } = await q.query<{ photo_key: string | null; photo_type: PhotoType | null }>(`SELECT photo_key, photo_type FROM ${table} WHERE id = $1`, [id])
  return rows[0]?.photo_key ? { key: rows[0].photo_key, type: rows[0].photo_type! } : undefined
}

/**
 * The company's logo (ADR 0106) as its file, for the quote's PDF (ADR 0128): undefined while there's none, or while the
 * files can't be read, so the PDF says the company's name in words instead.
 */
export async function readLogo(q: Queryable, files: DocumentFiles): Promise<{ data: Buffer; type: PhotoType } | undefined> {
  if (!files.on) return undefined
  const photo = await photoOf(q, LOGO_SETTING_ID, 'settings')
  if (!photo) return undefined
  try {
    return { data: await files.read(photo.key), type: photo.type }
  } catch {
    return undefined
  }
}

/** The person whose photo is being changed, there and not erased. */
async function photoOwner(q: Queryable, id: string) {
  const person = await getPerson(q, id)
  if (!person) throw new Refused({ code: 'not-found', message: "That person isn't in the app any more." })
  const { rows } = await q.query('SELECT 1 FROM erasures WHERE person_id = $1', [id])
  if (rows.length) throw new Refused({ code: 'conflict', message: 'Their details were erased on request, so no photo can be put on their page.' })
  return person
}

/** A photo put on a person's page, in place of the one they had. */
export function putPhoto(db: Db, files: DocumentFiles, id: string, data: Buffer, type: PhotoType, who: Who) {
  const args = { id, type, bytes: data.length }
  return withFile(files, data, (key) =>
    serverChange(db, { name: PHOTO_ACTIONS.put, args, ...who }, async (ctx) => {
      await photoOwner(ctx.tx, id)
      const old = await photoOf(ctx.tx, id)
      await claimFile(ctx.tx, key)
      await ctx.tx.query('UPDATE people SET photo_key = $2, photo_type = $3, photo_bytes = $4, photo_at = now() WHERE id = $1', [id, key, type, data.length])
      if (old) await queueFile(ctx.tx, old.key, true)
      await emit(ctx, 'person', id, await getPerson(ctx.tx, id))
      await recordArgs(ctx, { ...args, replaced: !!old })
    })
  )
}

/** A person's photo taken down: their initials again, and the file on the list of files to delete. */
export function removePhoto(db: Db, id: string, who: Who) {
  return serverChange(db, { name: PHOTO_ACTIONS.remove, args: { id }, ...who }, async (ctx) => {
    if (!(await getPerson(ctx.tx, id))) throw new Refused({ code: 'not-found', message: "That person isn't in the app any more." })
    const old = await photoOf(ctx.tx, id)
    if (!old) return
    await queueFile(ctx.tx, old.key, true)
    await ctx.tx.query('UPDATE people SET photo_key = NULL, photo_type = NULL, photo_bytes = NULL, photo_at = NULL WHERE id = $1', [id])
    await emit(ctx, 'person', id, await getPerson(ctx.tx, id))
  })
}

const NO_PRODUCT = () => new Refused({ code: 'not-found', message: "That product isn't in the stock list any more." })

/** A photo put on a product (ADR 0083), in place of the one it had. */
export function putProductPhoto(db: Db, files: DocumentFiles, id: string, data: Buffer, type: PhotoType, who: Who, firstOnly = false) {
  const args = { id, type, bytes: data.length }
  return withFile(files, data, (key) =>
    serverChange(db, { name: PRODUCT_PHOTO_ACTIONS.put, args, ...who }, async (ctx) => {
      const m = await getModel(ctx.tx, id, true)
      if (!m) throw NO_PRODUCT()
      const old = await photoOf(ctx.tx, id, 'models')
      // Someone who adds products but doesn't run the stock (ADR 0203) gives a product its first photo, never another: one they've just
      // added, or one on the list without a photo, which then waits to be looked over (ADR 0219).
      if (firstOnly && old) throw new Refused({ code: 'forbidden', message: PRODUCT_PHOTO_REFUSAL })
      await claimFile(ctx.tx, key)
      await ctx.tx.query(`UPDATE models SET photo_key = $2, photo_type = $3, photo_bytes = $4, photo_at = now()${firstOnly ? ', to_check = true' : ''} WHERE id = $1`, [id, key, type, data.length])
      if (old) await queueFile(ctx.tx, old.key, true)
      await emit(ctx, 'model', id, await getModel(ctx.tx, id))
      await recordArgs(ctx, { ...args, replaced: !!old })
    })
  )
}

/**
 * A product's cover taken down: the oldest of its other photos (ADR 0233) becomes the cover, or, with none, its icon comes back. The file
 * goes on the list of files to delete.
 */
export function removeProductPhoto(db: Db, id: string, who: Who) {
  return serverChange(db, { name: PRODUCT_PHOTO_ACTIONS.remove, args: { id }, ...who }, async (ctx) => {
    if (!(await getModel(ctx.tx, id, true))) throw NO_PRODUCT()
    const old = await photoOf(ctx.tx, id, 'models')
    if (!old) return
    await queueFile(ctx.tx, old.key, true)
    const { rows } = await ctx.tx.query<MorePhoto>(`SELECT ${MORE} FROM model_photos WHERE model_id = $1 ORDER BY photo_at, id LIMIT 1`, [id])
    const next = rows[0]
    if (next) {
      await ctx.tx.query('DELETE FROM model_photos WHERE id = $1', [next.id])
      await ctx.tx.query('UPDATE models SET photo_key = $2, photo_type = $3, photo_bytes = $4, photo_at = $5 WHERE id = $1', [id, next.photo_key, next.photo_type, next.photo_bytes, next.photo_at])
    } else await ctx.tx.query('UPDATE models SET photo_key = NULL, photo_type = NULL, photo_bytes = NULL, photo_at = NULL WHERE id = $1', [id])
    await emit(ctx, 'model', id, await getModel(ctx.tx, id))
  })
}

/** One of a product's other photos (ADR 0233), as kept. */
type MorePhoto = { id: string; photo_key: string; photo_type: PhotoType; photo_bytes: number; photo_at: Date }
const MORE = 'id, photo_key, photo_type, photo_bytes, photo_at'

const NO_SUCH_PHOTO = () => new Refused({ code: 'not-found', message: "That photo isn't on the product any more." })

/**
 * Another photo put on a product (ADR 0233): its cover when it has none, else one after the cover, up to PRODUCT_PHOTOS_MOST in all.
 * Someone who adds products but doesn't run the stock (ADR 0203) adds one to a product without a photo, or to one still waiting to be
 * looked over, as one they've just added from several photos is; either way it then waits to be looked over.
 */
export function addProductPhoto(db: Db, files: DocumentFiles, id: string, data: Buffer, type: PhotoType, who: Who, notStock = false) {
  const args = { id, type, bytes: data.length }
  return withFile(files, data, (key) =>
    serverChange(db, { name: PRODUCT_PHOTO_ACTIONS.add, args, ...who }, async (ctx) => {
      const m = await getModel(ctx.tx, id, true)
      if (!m) throw NO_PRODUCT()
      if (notStock && m.photo && !m.toCheck) throw new Refused({ code: 'forbidden', message: PRODUCT_PHOTO_REFUSAL })
      await claimFile(ctx.tx, key)
      if (!m.photo) {
        await ctx.tx.query(`UPDATE models SET photo_key = $2, photo_type = $3, photo_bytes = $4, photo_at = now()${notStock ? ', to_check = true' : ''} WHERE id = $1`, [id, key, type, data.length])
      } else {
        if (1 + (m.morePhotos?.length ?? 0) >= PRODUCT_PHOTOS_MOST) throw new Refused({ code: 'conflict', message: PRODUCT_PHOTOS_FULL })
        // Put up a moment after the one before, even in the same transaction, so they keep the order they were added in.
        await ctx.tx.query(
          `INSERT INTO model_photos (id, model_id, photo_key, photo_type, photo_bytes, photo_at)
             VALUES ($1, $2, $3, $4, $5, greatest(clock_timestamp(), (SELECT max(photo_at) + interval '1 millisecond' FROM model_photos WHERE model_id = $2)))`,
          [randomUUID(), id, key, type, data.length]
        )
        if (notStock) await ctx.tx.query('UPDATE models SET to_check = true WHERE id = $1', [id])
      }
      await emit(ctx, 'model', id, await getModel(ctx.tx, id))
      await recordArgs(ctx, { ...args, cover: !m.photo })
    })
  )
}

/**
 * One of a product's other photos made its cover (ADR 0233): the cover it had goes back among the others, where its time puts it. Each
 * moved photo gets a new address, so a browser never shows one where the other was.
 */
export function makeProductCover(db: Db, id: string, photoId: string, who: Who) {
  return serverChange(db, { name: PRODUCT_PHOTO_ACTIONS.cover, args: { id, photoId }, ...who }, async (ctx) => {
    if (!(await getModel(ctx.tx, id, true))) throw NO_PRODUCT()
    const { rows } = await ctx.tx.query<MorePhoto>(`SELECT ${MORE} FROM model_photos WHERE id = $1 AND model_id = $2`, [photoId, id])
    const chosen = rows[0]
    if (!chosen) throw NO_SUCH_PHOTO()
    const { rows: was } = await ctx.tx.query<{ photo_key: string | null; photo_type: PhotoType; photo_bytes: number; photo_at: Date }>(
      'SELECT photo_key, photo_type, photo_bytes, photo_at FROM models WHERE id = $1',
      [id]
    )
    await ctx.tx.query('DELETE FROM model_photos WHERE id = $1', [photoId])
    const cover = was[0]
    if (cover?.photo_key)
      await ctx.tx.query('INSERT INTO model_photos (id, model_id, photo_key, photo_type, photo_bytes, photo_at) VALUES ($1, $2, $3, $4, $5, $6)', [
        randomUUID(),
        id,
        cover.photo_key,
        cover.photo_type,
        cover.photo_bytes,
        cover.photo_at,
      ])
    await ctx.tx.query('UPDATE models SET photo_key = $2, photo_type = $3, photo_bytes = $4, photo_at = $5 WHERE id = $1', [id, chosen.photo_key, chosen.photo_type, chosen.photo_bytes, chosen.photo_at])
    await emit(ctx, 'model', id, await getModel(ctx.tx, id))
  })
}

/** One of a product's other photos (ADR 0233) taken off; the cover stays. The file goes on the list of files to delete. */
export function dropProductPhoto(db: Db, id: string, photoId: string, who: Who) {
  return serverChange(db, { name: PRODUCT_PHOTO_ACTIONS.drop, args: { id, photoId }, ...who }, async (ctx) => {
    if (!(await getModel(ctx.tx, id, true))) throw NO_PRODUCT()
    const { rows } = await ctx.tx.query<{ photo_key: string }>('DELETE FROM model_photos WHERE id = $1 AND model_id = $2 RETURNING photo_key', [photoId, id])
    // Taken off already, on another device: it's off.
    if (!rows[0]) return
    await queueFile(ctx.tx, rows[0].photo_key, true)
    await emit(ctx, 'model', id, await getModel(ctx.tx, id))
  })
}

/** The company's logo put up (ADR 0106), in place of the one it had. */
export function putLogo(db: Db, files: DocumentFiles, data: Buffer, type: PhotoType, who: Who) {
  const args = { type, bytes: data.length }
  return withFile(files, data, (key) =>
    serverChange(db, { name: LOGO_ACTIONS.put, args, ...who }, async (ctx) => {
      const old = await photoOf(ctx.tx, LOGO_SETTING_ID, 'settings')
      await claimFile(ctx.tx, key)
      await ctx.tx.query(
        `INSERT INTO settings (id, photo_key, photo_type, photo_bytes, photo_at) VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (id) DO UPDATE SET photo_key = EXCLUDED.photo_key, photo_type = EXCLUDED.photo_type, photo_bytes = EXCLUDED.photo_bytes,
           photo_at = EXCLUDED.photo_at, updated_at = now()`,
        [LOGO_SETTING_ID, key, type, data.length]
      )
      if (old) await queueFile(ctx.tx, old.key, true)
      await emit(ctx, 'setting', LOGO_SETTING_ID, await getSetting(ctx.tx, LOGO_SETTING_ID))
      await recordArgs(ctx, { ...args, replaced: !!old })
    })
  )
}

/** The logo taken down: labels say the company's name in words again, and the file goes on the list to delete. */
export function removeLogo(db: Db, who: Who) {
  return serverChange(db, { name: LOGO_ACTIONS.remove, args: {}, ...who }, async (ctx) => {
    const old = await photoOf(ctx.tx, LOGO_SETTING_ID, 'settings')
    if (!old) return
    await queueFile(ctx.tx, old.key, true)
    await ctx.tx.query('UPDATE settings SET photo_key = NULL, photo_type = NULL, photo_bytes = NULL, photo_at = NULL, updated_at = now() WHERE id = $1', [LOGO_SETTING_ID])
    await emit(ctx, 'setting', LOGO_SETTING_ID, await getSetting(ctx.tx, LOGO_SETTING_ID))
  })
}

export function registerPhotoRoutes(app: FastifyInstance, { db, files, onChange }: { db: Db; files: DocumentFiles; onChange: () => void }) {
  void app.register(async (scope) => {
    scope.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: ROUTE_LIMIT }, (_req, body, done) => done(null, body))

    const who = (req: Req): Who => ({ clientId: req.query.client, userId: req.user?.id, device: describeDevice(req.headers['user-agent']) })

    /** Put up, taken down and sent back the same way for a person and a product; what differs is who, and where it's kept. */
    const routes = (o: {
      path: string
      table: 'people' | 'models' | 'settings'
      /** Whose it is: the id in the address, or the one record a fixed address is for. */
      idOf?: (req: Req) => string
      allowed: (req: Req) => boolean
      /** Who may take it down, when not whoever may put it up. */
      removable?: (req: Req) => boolean
      refusal: string
      reads: (req: Req) => Promise<boolean>
      put: (id: string, data: Buffer, type: PhotoType, who: Who, req: Req) => Promise<unknown>
      remove: (id: string, who: Who) => Promise<unknown>
    }) => {
      const idOf = o.idOf ?? ((req: Req) => req.params.id)
      scope.post(o.path, { bodyLimit: ROUTE_LIMIT }, async (req: Req, reply) => {
        if (!o.allowed(req)) return reply.code(403).send({ error: o.refusal })
        if (!files.on) return reply.code(409).send({ error: PHOTOS_WAIT })
        const body = req.body
        if (!Buffer.isBuffer(body) || body.length === 0) return reply.code(400).send({ error: NO_FILE })
        if (body.length > MAX_FILE_BYTES) return reply.code(413).send({ error: FILE_TOO_BIG })
        const found = fileTypeOf(body.subarray(0, FILE_HEAD_BYTES))
        if ('refused' in found || !isPhotoType(found.type)) return reply.code(415).send({ error: NOT_A_PHOTO })
        try {
          await o.put(idOf(req), body, found.type, who(req), req)
        } catch (err) {
          if (err instanceof Refused) return reply.code(err.reason.code === 'forbidden' ? 403 : 409).send({ error: err.reason.message })
          if (err instanceof NotKept) return reply.code(502).send({ error: err.message })
          throw err
        }
        onChange()
        return { ok: true }
      })

      scope.delete(o.path, async (req: Req, reply) => {
        if (!(o.removable ?? o.allowed)(req)) return reply.code(403).send({ error: o.refusal })
        try {
          await o.remove(idOf(req), who(req))
        } catch (err) {
          if (err instanceof Refused) return reply.code(409).send({ error: err.reason.message })
          throw err
        }
        onChange()
        return { ok: true }
      })

      scope.get(o.path, async (req: Req, reply: FastifyReply) => {
        const notHere = () => reply.code(404).header('cache-control', 'no-store').send({ error: 'There is no photo here.' })
        if (!(await o.reads(req))) return notHere()
        const photo = await photoOf(db.reads, idOf(req), o.table)
        if (!photo || !files.on) return notHere()
        let data: Buffer
        try {
          data = await files.read(photo.key)
        } catch (err) {
          if (err instanceof FileGone || err instanceof FileLocked) return notHere()
          throw err
        }
        // Shown in the page, as an image only: nothing a browser could guess from, and nothing it could run.
        return reply
          .type(photoMime(photo.type))
          .header('content-disposition', 'inline')
          .header('x-content-type-options', 'nosniff')
          .header('content-security-policy', "default-src 'none'; sandbox; frame-ancestors 'none'")
          .header('cache-control', 'private, max-age=31536000, immutable')
          .send(data)
      })
    }

    routes({
      path: '/api/people/:id/photo',
      table: 'people',
      allowed: (req) => mayChangePhoto(req.role, req.reader?.personId, req.params.id),
      refusal: PHOTO_REFUSAL,
      reads: async (req) => readsPhotoOf(await readingOf(db.reads, req.role, req.reader ?? {}), req.params.id),
      put: (id, data, type, w) => putPhoto(db, files, id, data, type, w),
      remove: (id, w) => removePhoto(db, id, w),
    })
    // A product's (ADR 0083): nobody's personal data, so whoever is signed in reads it.
    routes({
      path: '/api/models/:id/photo',
      table: 'models',
      // Anyone who adds products (ADR 0203) gives the first photo of one they've added; changing or taking one down is stock's.
      allowed: (req) => mayChangeProductPhoto(req.role) || mayAddProducts(req.role),
      removable: (req) => mayChangeProductPhoto(req.role),
      refusal: PRODUCT_PHOTO_REFUSAL,
      reads: async () => true,
      put: (id, data, type, w, req) => putProductPhoto(db, files, id, data, type, w, !mayChangeProductPhoto(req.role)),
      remove: (id, w) => removeProductPhoto(db, id, w),
    })
    // A product's other photos (ADR 0233): added one at a time, any made the cover, any taken off; read as the cover is.
    type MoreReq = FastifyRequest<{ Params: { id: string; photoId?: string }; Querystring: { client?: string } }>
    const refused = (reply: FastifyReply, err: unknown) => {
      if (err instanceof Refused) return reply.code(err.reason.code === 'forbidden' ? 403 : err.reason.code === 'not-found' ? 404 : 409).send({ error: err.reason.message })
      if (err instanceof NotKept) return reply.code(502).send({ error: err.message })
      throw err
    }
    scope.post('/api/models/:id/photos', { bodyLimit: ROUTE_LIMIT }, async (req: MoreReq, reply) => {
      if (!(mayChangeProductPhoto(req.role) || mayAddProducts(req.role))) return reply.code(403).send({ error: PRODUCT_PHOTO_REFUSAL })
      if (!files.on) return reply.code(409).send({ error: PHOTOS_WAIT })
      const body = req.body
      if (!Buffer.isBuffer(body) || body.length === 0) return reply.code(400).send({ error: NO_FILE })
      if (body.length > MAX_FILE_BYTES) return reply.code(413).send({ error: FILE_TOO_BIG })
      const found = fileTypeOf(body.subarray(0, FILE_HEAD_BYTES))
      if ('refused' in found || !isPhotoType(found.type)) return reply.code(415).send({ error: NOT_A_PHOTO })
      try {
        await addProductPhoto(db, files, req.params.id, body, found.type, who(req as Req), !mayChangeProductPhoto(req.role))
      } catch (err) {
        return refused(reply, err)
      }
      onChange()
      return { ok: true }
    })
    scope.post('/api/models/:id/photos/:photoId/cover', async (req: MoreReq, reply) => {
      if (!mayChangeProductPhoto(req.role)) return reply.code(403).send({ error: PRODUCT_PHOTO_REFUSAL })
      try {
        await makeProductCover(db, req.params.id, req.params.photoId!, who(req as Req))
      } catch (err) {
        return refused(reply, err)
      }
      onChange()
      return { ok: true }
    })
    scope.delete('/api/models/:id/photos/:photoId', async (req: MoreReq, reply) => {
      if (!mayChangeProductPhoto(req.role)) return reply.code(403).send({ error: PRODUCT_PHOTO_REFUSAL })
      try {
        await dropProductPhoto(db, req.params.id, req.params.photoId!, who(req as Req))
      } catch (err) {
        return refused(reply, err)
      }
      onChange()
      return { ok: true }
    })
    scope.get('/api/models/:id/photos/:photoId', async (req: MoreReq, reply: FastifyReply) => {
      const notHere = () => reply.code(404).header('cache-control', 'no-store').send({ error: 'There is no photo here.' })
      const { rows } = await db.reads.query<{ photo_key: string; photo_type: PhotoType }>('SELECT photo_key, photo_type FROM model_photos WHERE id = $1 AND model_id = $2', [
        req.params.photoId,
        req.params.id,
      ])
      if (!rows[0] || !files.on) return notHere()
      let data: Buffer
      try {
        data = await files.read(rows[0].photo_key)
      } catch (err) {
        if (err instanceof FileGone || err instanceof FileLocked) return notHere()
        throw err
      }
      return reply
        .type(photoMime(rows[0].photo_type))
        .header('content-disposition', 'inline')
        .header('x-content-type-options', 'nosniff')
        .header('content-security-policy', "default-src 'none'; sandbox; frame-ancestors 'none'")
        .header('cache-control', 'private, max-age=31536000, immutable')
        .send(data)
    })
    // The company's logo (ADR 0106): one, on the "logo" setting; everyone signed in reads it, as anyone prints labels.
    routes({
      path: '/api/settings/logo/photo',
      table: 'settings',
      idOf: () => LOGO_SETTING_ID,
      allowed: (req) => mayChangeLogo(req.role),
      refusal: LOGO_REFUSAL,
      reads: async () => true,
      put: (_id, data, type, w) => putLogo(db, files, data, type, w),
      remove: (_id, w) => removeLogo(db, w),
    })
  })
}
