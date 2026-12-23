import { PLAN_3D, VENUE_FEED_NAME_MAX, VENUE_FEED_PATH, type VenueFeed, type VenueFeedLink, type VenueFeedLinks, type VenueFeedMade } from '@sh/shared'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { Db, Queryable } from '../db.ts'
import { publicOrigin } from '../http.ts'
import { FileGone, FileLocked, type DocumentFiles } from './files.ts'

/**
 * The venue feed (ADR 0313): venues' 3D plans for the apps that draw them. Those have no sign-in and are open to
 * anyone, so the way in is a private link, one for each place it's used, which a director makes and turns off in Admin.
 * It only reads, and gives a venue's name and its plans: no address, contact, notes or jobs.
 *
 * Any site may ask, since the code in the link is what lets it in, not where it asks from: no cookie is looked at, so a
 * page without a link gets nothing from someone who happens to be signed in here.
 */

/** Enough for an office opening venues from one address, and few enough that nobody can hammer the storage. */
const FEED_LIMIT = { max: 120, timeWindow: 60_000 }
/** How stale "last used" may get before it's written again. */
const USED_EVERY = '1 hour'

const NOT_A_LINK = 'That link is not one of ours, or has been turned off. Ask for a new one.'

/** The code is 24 random bytes, past guessing, so a plain hash keeps it, and finds it. */
const hashOf = (code: string) => createHash('sha256').update(code).digest('hex')
const iso = (v: unknown) => new Date(v as string).toISOString()

async function linksOf(q: Queryable): Promise<VenueFeedLink[]> {
  const { rows } = await q.query<{ id: string; name: string; made_at: string; last_used: string | null }>(
    'SELECT id, name, made_at, last_used FROM venue_feed_links ORDER BY made_at, id'
  )
  return rows.map((r) => ({ id: r.id, name: r.name, madeAt: iso(r.made_at), lastUsed: r.last_used ? iso(r.last_used) : null }))
}

export function registerVenueFeed(app: FastifyInstance, { db, files }: { db: Db; files: DocumentFiles }) {
  app.get('/api/venue-feed-links', { config: { needs: 'company' } }, async (_req, reply): Promise<VenueFeedLinks> => {
    reply.header('cache-control', 'no-store')
    return { links: await linksOf(db.reads) }
  })

  app.post<{ Body: { name?: unknown } | undefined }>('/api/venue-feed-links', { config: { needs: 'company' } }, async (req, reply): Promise<VenueFeedMade | void> => {
    reply.header('cache-control', 'no-store')
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
    if (!name) return reply.code(400).send({ error: 'Say where the link will be used, so you know which one to turn off.' })
    if (name.length > VENUE_FEED_NAME_MAX) return reply.code(400).send({ error: `Keep the name to ${VENUE_FEED_NAME_MAX} letters.` })
    const code = randomBytes(24).toString('base64url')
    await db.query('INSERT INTO venue_feed_links (id, name, code_hash) VALUES ($1, $2, $3)', [randomUUID(), name, hashOf(code)])
    return { address: `${publicOrigin(req)}${VENUE_FEED_PATH}/${code}`, links: await linksOf(db) }
  })

  app.post<{ Params: { id: string } }>('/api/venue-feed-links/:id/stop', { config: { needs: 'company' } }, async (req, reply): Promise<VenueFeedLinks> => {
    reply.header('cache-control', 'no-store')
    await db.query('DELETE FROM venue_feed_links WHERE id = $1', [req.params.id])
    return { links: await linksOf(db) }
  })

  /** Whether the code in the address is a link that's still on; noted as used. */
  const letIn = async (code: string): Promise<boolean> => {
    if (!/^[\w-]{32}$/.test(code)) return false
    const { rows } = await db.query<{ id: string; stale: boolean }>(
      `SELECT id, (last_used IS NULL OR last_used < now() - interval '${USED_EVERY}') AS stale FROM venue_feed_links WHERE code_hash = $1`,
      [hashOf(code)]
    )
    if (rows[0]?.stale) await db.query('UPDATE venue_feed_links SET last_used = now() WHERE id = $1', [rows[0].id])
    return !!rows[0]
  }
  // Before anything else, so a refusal can be read by the app that asked, and said in its words.
  const open = async (_req: FastifyRequest, reply: FastifyReply) => {
    reply.header('access-control-allow-origin', '*').header('cache-control', 'no-store')
  }

  app.get<{ Params: { code: string } }>(`${VENUE_FEED_PATH}/:code`, { onRequest: open, config: { rateLimit: FEED_LIMIT } }, async (req, reply): Promise<VenueFeed | void> => {
    if (!(await letIn(req.params.code))) return reply.code(404).send({ error: NOT_A_LINK })
    const { rows } = await db.reads.query<{ id: string; venue: string; title: string; file_bytes: number; file_at: string }>(
      `SELECT a.id, v.name AS venue, a.title, a.file_bytes, a.file_at
         FROM attachments a JOIN venues v ON v.id = a.venue_id
        WHERE a.kind = $1 AND a.file_key IS NOT NULL
        ORDER BY lower(v.name), lower(a.title), a.id`,
      [PLAN_3D]
    )
    return {
      format: 'letissier/venue-feed',
      version: 1,
      from: 'Session Hire',
      venues: rows.map((r) => ({ id: r.id, venue: r.venue, title: r.title, bytes: r.file_bytes, updated: iso(r.file_at) })),
    }
  })

  app.get<{ Params: { code: string; id: string } }>(`${VENUE_FEED_PATH}/:code/:id`, { onRequest: open, config: { rateLimit: FEED_LIMIT } }, async (req, reply) => {
    if (!(await letIn(req.params.code))) return reply.code(404).send({ error: NOT_A_LINK })
    // Only a venue's 3D plan: any other document's id finds nothing here.
    const { rows } = await db.reads.query<{ file_key: string }>('SELECT file_key FROM attachments WHERE id = $1 AND kind = $2 AND venue_id IS NOT NULL AND file_key IS NOT NULL', [
      req.params.id,
      PLAN_3D,
    ])
    if (!rows[0]) return reply.code(404).send({ error: 'That plan is no longer there.' })
    if (!files.on) return reply.code(409).send({ error: "The plans are in the storage bucket, which isn't set up on this server." })
    try {
      return reply.type('application/json').send(await files.read(rows[0].file_key))
    } catch (err) {
      if (err instanceof FileGone) return reply.code(404).send({ error: err.message })
      if (err instanceof FileLocked) return reply.code(409).send({ error: err.message })
      throw err
    }
  })
}
