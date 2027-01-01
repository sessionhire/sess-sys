import { PLAN_3D, STOPPED, VENUE_FEED_NAME_MAX, VENUE_FEED_PATH, venueCorrection, type VenueCorrection, type VenueFeed, type VenueFeedLink, type VenueFeedLinks, type VenueFeedMade, type VenueLayoutFeed } from '@sh/shared'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { Db, Queryable } from '../db.ts'
import { publicOrigin } from '../http.ts'
import { Refused } from '../kernel.ts'
import { correctedPlanFile } from './attachments.ts'
import { crewPlan } from './crew-plan.ts'
import { layoutOf } from './venue-layout.ts'
import { marksOf } from './venue-marks.ts'
import { asJson, isGlb, settingsOf, withSettings } from './venue-file.ts'
import { FileGone, FileLocked, NotKept, type DocumentFiles } from './files.ts'

/**
 * The venue feed (ADR 0314): venues' 3D plans for the apps that draw them. Those have no sign-in and are open to
 * anyone, so the way in is a private link, one for each place it's used, which a director makes and turns off in Admin.
 * It gives a venue's name and its plans: no address, contact, notes or jobs. One made to also gives what's marked on a plan
 * and what jobs lay out in it, with those jobs' names (ADR 0335). A link made to may also put a plan's settings
 * right (ADR 0323): its size, which way up it is, its middle and its layers, never its drawing or anything else.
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

/** The jobs going ahead with something laid out in each plan, the latest first. */
async function jobsLaidOut(q: Queryable): Promise<Map<string, { id: string; name: string; start: string | null }[]>> {
  const { rows } = await q.query<{ plan_id: string; id: string; name: string; start: string | null }>(
    `SELECT DISTINCT i.plan_id, p.id, p.name, (SELECT min(ph.start_day)::text FROM phases ph WHERE ph.project_id = p.id) AS start
       FROM venue_layout_items i JOIN projects p ON p.id = i.project_id
      WHERE p.status <> ALL($1::text[])
      ORDER BY start DESC NULLS LAST, p.name, p.id`,
    [[...STOPPED]]
  )
  const by = new Map<string, { id: string; name: string; start: string | null }[]>()
  for (const { plan_id, ...job } of rows) by.set(plan_id, [...(by.get(plan_id) ?? []), job])
  return by
}

async function linksOf(q: Queryable): Promise<VenueFeedLink[]> {
  const { rows } = await q.query<{ id: string; name: string; made_at: string; last_used: string | null; may_save: boolean; may_read_jobs: boolean }>(
    'SELECT id, name, made_at, last_used, may_save, may_read_jobs FROM venue_feed_links ORDER BY made_at, id'
  )
  return rows.map((r) => ({ id: r.id, name: r.name, madeAt: iso(r.made_at), maySave: r.may_save, mayReadJobs: r.may_read_jobs, lastUsed: r.last_used ? iso(r.last_used) : null }))
}

export function registerVenueFeed(app: FastifyInstance, { db, files }: { db: Db; files: DocumentFiles }) {
  app.get('/api/venue-feed-links', { config: { needs: 'company' } }, async (_req, reply): Promise<VenueFeedLinks> => {
    reply.header('cache-control', 'no-store')
    return { links: await linksOf(db.reads) }
  })

  app.post<{ Body: { name?: unknown; maySave?: unknown; mayReadJobs?: unknown } | undefined }>('/api/venue-feed-links', { config: { needs: 'company' } }, async (req, reply): Promise<VenueFeedMade | void> => {
    reply.header('cache-control', 'no-store')
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
    if (!name) return reply.code(400).send({ error: 'Say where the link will be used, so you know which one to turn off.' })
    if (name.length > VENUE_FEED_NAME_MAX) return reply.code(400).send({ error: `Keep the name to ${VENUE_FEED_NAME_MAX} letters.` })
    const code = randomBytes(24).toString('base64url')
    await db.query('INSERT INTO venue_feed_links (id, name, code_hash, may_save, may_read_jobs) VALUES ($1, $2, $3, $4, $5)', [randomUUID(), name, hashOf(code), req.body?.maySave === true, req.body?.mayReadJobs === true])
    return { address: `${publicOrigin(req)}${VENUE_FEED_PATH}/${code}`, links: await linksOf(db) }
  })

  app.post<{ Params: { id: string } }>('/api/venue-feed-links/:id/stop', { config: { needs: 'company' } }, async (req, reply): Promise<VenueFeedLinks> => {
    reply.header('cache-control', 'no-store')
    await db.query('DELETE FROM venue_feed_links WHERE id = $1', [req.params.id])
    return { links: await linksOf(db) }
  })

  /** The link the code in the address is, if it's still on; noted as used. */
  const letIn = async (code: string): Promise<{ name: string; maySave: boolean; mayReadJobs: boolean } | undefined> => {
    if (!/^[\w-]{32}$/.test(code)) return undefined
    const { rows } = await db.query<{ id: string; name: string; may_save: boolean; may_read_jobs: boolean; stale: boolean }>(
      `SELECT id, name, may_save, may_read_jobs, (last_used IS NULL OR last_used < now() - interval '${USED_EVERY}') AS stale FROM venue_feed_links WHERE code_hash = $1`,
      [hashOf(code)]
    )
    if (rows[0]?.stale) await db.query('UPDATE venue_feed_links SET last_used = now() WHERE id = $1', [rows[0].id])
    return rows[0] && { name: rows[0].name, maySave: rows[0].may_save, mayReadJobs: rows[0].may_read_jobs }
  }
  // Before anything else, so a refusal can be read by the app that asked, and said in its words.
  const open = async (_req: FastifyRequest, reply: FastifyReply) => {
    reply.header('access-control-allow-origin', '*').header('cache-control', 'no-store')
  }

  app.get<{ Params: { code: string } }>(`${VENUE_FEED_PATH}/:code`, { onRequest: open, config: { rateLimit: FEED_LIMIT } }, async (req, reply): Promise<VenueFeed | void> => {
    const link = await letIn(req.params.code)
    if (!link) return reply.code(404).send({ error: NOT_A_LINK })
    const { rows } = await db.reads.query<{ id: string; venue: string; title: string; file_bytes: number; file_at: string }>(
      `SELECT a.id, v.name AS venue, a.title, a.file_bytes, a.file_at
         FROM attachments a JOIN venues v ON v.id = a.venue_id
        WHERE a.kind = $1 AND a.file_key IS NOT NULL
        ORDER BY lower(v.name), lower(a.title), a.id`,
      [PLAN_3D]
    )
    const jobs = link.mayReadJobs ? await jobsLaidOut(db.reads) : undefined
    return {
      format: 'letissier/venue-feed',
      version: 1,
      from: 'Session Hire',
      canSave: link.maySave,
      venues: rows.map((r) => ({ id: r.id, venue: r.venue, title: r.title, bytes: r.file_bytes, updated: iso(r.file_at), ...(jobs ? { jobs: jobs.get(r.id) ?? [] } : {}) })),
    }
  })

  // What's marked on a plan, and one job's layout in it (ADR 0335), for a link made to read them.
  app.get<{ Params: { code: string; id: string }; Querystring: { job?: string } }>(`${VENUE_FEED_PATH}/:code/:id/layout`, { onRequest: open, config: { rateLimit: FEED_LIMIT } }, async (req, reply): Promise<VenueLayoutFeed | void> => {
    const link = await letIn(req.params.code)
    if (!link) return reply.code(404).send({ error: NOT_A_LINK })
    if (!link.mayReadJobs) return reply.code(403).send({ error: "That link reads plans only. A director can make one that also reads what's marked and laid out, in Session Hire under Admin, Connections." })
    const { rows } = await db.reads.query<{ file_key: string }>('SELECT file_key FROM attachments WHERE id = $1 AND kind = $2 AND venue_id IS NOT NULL AND file_key IS NOT NULL', [req.params.id, PLAN_3D])
    if (!rows[0]) return reply.code(404).send({ error: 'That plan is no longer there.' })
    if (!files.on) return reply.code(409).send({ error: "The plans are in the storage bucket, which isn't set up on this server." })
    const wanted = typeof req.query.job === 'string' ? (await jobsLaidOut(db.reads)).get(req.params.id)?.find((j) => j.id === req.query.job) : undefined
    if (req.query.job && !wanted) return reply.code(404).send({ error: 'That job has nothing laid out here any more.' })
    try {
      const marks = await marksOf(db.reads, req.params.id)
      const plan = crewPlan(await files.read(rows[0].file_key), marks, wanted ? await layoutOf(db.reads, wanted.id, req.params.id) : [])
      return {
        format: 'letissier/venue-layout',
        version: 1,
        job: wanted ? { id: wanted.id, name: wanted.name } : null,
        items: plan.layout,
        marks: marks.map(({ kind, name, height, loadKg, supply, width, high, note }, i) => ({ kind, name, at: plan.marks[i]!.at, height, loadKg, supply, width, high, note })),
        moved: !!plan.moved,
      }
    } catch (err) {
      if (err instanceof FileGone) return reply.code(404).send({ error: err.message })
      if (err instanceof FileLocked) return reply.code(409).send({ error: err.message })
      throw err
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
      const file = await files.read(rows[0].file_key)
      // A model goes as the GLB it's kept as to an app that says it can take one; to one made before that, as it always did.
      const asItIs = isGlb(file) && /model\/gltf-binary/.test(req.headers.accept ?? '')
      return reply
        .header('vary', 'accept')
        .type(asItIs ? 'model/gltf-binary' : 'application/json')
        .send(asItIs ? file : asJson(file))
    } catch (err) {
      if (err instanceof FileGone) return reply.code(404).send({ error: err.message })
      if (err instanceof FileLocked) return reply.code(409).send({ error: err.message })
      throw err
    }
  })

  // A browser asks first whether another site may send JSON here.
  app.options(`${VENUE_FEED_PATH}/:code/:id`, { onRequest: open, config: { rateLimit: FEED_LIMIT } }, async (_req, reply) =>
    reply.header('access-control-allow-methods', 'GET, POST').header('access-control-allow-headers', 'content-type').header('access-control-max-age', '600').code(204).send()
  )

  // Another app's page sends this, with the link's own code and nothing this browser holds for us (ADR 0358).
  app.post<{ Params: { code: string; id: string } }>(`${VENUE_FEED_PATH}/:code/:id`, { onRequest: open, config: { rateLimit: FEED_LIMIT, anySite: true } }, async (req, reply): Promise<{ updated: string } | void> => {
    const link = await letIn(req.params.code)
    if (!link) return reply.code(404).send({ error: NOT_A_LINK })
    if (!link.maySave) return reply.code(403).send({ error: "That link can only read. A director can make one that may save corrections, in Session Hire under Admin, Connections." })
    const sent = venueCorrection.safeParse(req.body)
    if (!sent.success) return reply.code(400).send({ error: "Those corrections couldn't be read, so nothing was saved. Update the app and try again." })
    if (!files.on) return reply.code(409).send({ error: "The plans are in the storage bucket, which isn't set up on this server." })
    const { rows } = await db.query<{ venue_id: string; title: string; file_key: string; file_at: string }>(
      'SELECT venue_id, title, file_key, file_at FROM attachments WHERE id = $1 AND kind = $2 AND venue_id IS NOT NULL AND file_key IS NOT NULL',
      [req.params.id, PLAN_3D]
    )
    const plan = rows[0]
    if (!plan) return reply.code(404).send({ error: 'That plan is no longer there.' })
    if (iso(plan.file_at) !== sent.data.updated) return reply.code(409).send({ error: CHANGED_SINCE })
    try {
      const next = corrected(await files.read(plan.file_key), sent.data.venue)
      if (next === 'another') return reply.code(409).send({ error: CHANGED_SINCE })
      if (next === 'same') return { updated: sent.data.updated }
      const details = { id: req.params.id, owner: 'venue', ownerId: plan.venue_id, title: plan.title, app: link.name }
      return { updated: await correctedPlanFile(db, files, details, plan.file_key, next, CHANGED_SINCE) }
    } catch (err) {
      if (err instanceof FileGone) return reply.code(404).send({ error: err.message })
      if (err instanceof FileLocked || err instanceof Refused) return reply.code(409).send({ error: err.message })
      if (err instanceof NotKept) return reply.code(502).send({ error: err.message })
      throw err
    }
  })
}

export const CHANGED_SINCE = 'Someone has changed this plan in Session Hire since you opened it. Nothing was saved. Open it from the library again to see theirs, then make your corrections.'

/** The venue file with its settings put right and everything else as it was; or that it's another drawing, or right already. */
export function corrected(file: Buffer, to: VenueCorrection['venue']): Buffer | 'another' | 'same' {
  const was = settingsOf(file)
  if (was.id !== to.id) return 'another'
  const layers = new Map(to.layers.map((l) => [l.name, l]))
  const venue = {
    ...was,
    metresPerUnit: to.metresPerUnit,
    origin: to.origin,
    zUp: to.zUp,
    // The drawing's own layers, each with what was sent for it: none is added or lost.
    layers: (was.layers ?? []).map((l) => ({ ...l, ...layers.get(l.name) })),
  }
  return JSON.stringify(venue) === JSON.stringify(was) ? 'same' : withSettings(file, venue)
}
