import { ACHIEVEMENTS, irishToday, JOB_PHOTO_ADD_ACTION, NO_COUNTS, type AchievementsMe, type StatCounts } from '@sh/shared'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Db, Queryable } from '../db.ts'

/**
 * Achievements (ADR 0225): a person's counts, read from what the app keeps
 * already. The warehouse's work is read from the history, where each change
 * is kept with the account that made it, applied changes that changed
 * something only; a scan taken
 * back with Undo counts neither way. Gigs are the jobs a person was booked
 * on, once the call's last day is over.
 *
 * With no sign-in (a copy on a laptop, the tests), everything done with
 * nobody named is "you", so the app still shows what it would.
 */

/** The account a request counts for: its own, or `''` with no sign-in. Undefined when someone should be signed in and isn't. */
function accountOf(req: FastifyRequest, signIn: boolean): string | undefined {
  if (req.user) return req.user.id
  return signIn ? undefined : ''
}

export async function countsOf(q: Queryable, account: string, personId: string | null, today = irishToday()): Promise<StatCounts> {
  const who = account === '' ? "user_id IS NULL AND $1::text = ''" : 'user_id = $1'
  const { rows } = await q.query<Omit<StatCounts, 'gigs'>>(
    `WITH mine AS (
       SELECT name, args FROM mutations m
        WHERE ${who} AND status = 'applied'
          -- Only what changed something: a product marked finished twice, or a count sent again, is once.
          AND EXISTS (SELECT 1 FROM changes c WHERE c.mutation_id = m.id)
          AND name IN ('move.record', 'count.record', 'labels.reserve', 'model.finished', 'inspection.record', 'fault.report', 'fault.close', $2)
     ),
     undone AS (SELECT args->>'undoes' AS id FROM mine WHERE name = 'move.record' AND coalesce(args->>'undoes', '') <> ''),
     moves AS (
       SELECT args->>'direction' AS direction, (args->>'qty')::int AS qty FROM mine
        WHERE name = 'move.record' AND coalesce(args->>'undoes', '') = '' AND args->>'id' NOT IN (SELECT id FROM undone)
     )
     SELECT
       coalesce((SELECT sum(qty) FROM moves WHERE direction = 'out'), 0)::int AS picked,
       coalesce((SELECT sum(qty) FROM moves WHERE direction = 'in'), 0)::int AS returned,
       coalesce((SELECT sum(
          (SELECT count(*) FROM jsonb_array_elements(args->'items') i WHERE i->>'scanned' = 'true')
          + coalesce((SELECT sum((p->>'counted')::int) FROM jsonb_array_elements(args->'products') p WHERE jsonb_typeof(p->'counted') = 'number'), 0)
        ) FROM mine WHERE name = 'count.record'), 0)::int AS counted,
       coalesce((SELECT sum((args->>'count')::int) FROM mine WHERE name = 'labels.reserve'), 0)::int AS labels,
       (SELECT count(*) FROM mine WHERE name = 'model.finished')::int AS finished,
       (SELECT count(*) FROM mine WHERE name = 'inspection.record')::int AS tested,
       (SELECT count(*) FROM mine WHERE name = 'fault.report')::int AS faults,
       (SELECT count(*) FROM mine WHERE name = 'fault.close')::int AS fixed,
       (SELECT count(*) FROM mine WHERE name = $2)::int AS photos`,
    [account, JOB_PHOTO_ADD_ACTION]
  )
  let gigs = 0
  if (personId) {
    const booked = await q.query<{ gigs: number }>(
      `SELECT count(DISTINCT c.project)::int AS gigs FROM offers o JOIN crew_calls c ON c.id = o.call_id
        WHERE o.person_id = $1 AND o.status = 'confirmed' AND c.status = 'open' AND c.end_day < $2::date`,
      [personId, today]
    )
    gigs = booked.rows[0]?.gigs ?? 0
  }
  return { ...NO_COUNTS, ...rows[0], gigs }
}

const KEYS = new Set(ACHIEVEMENTS.map((a) => a.key))
const seenBody = z.object({ keys: z.array(z.string().max(40)).max(ACHIEVEMENTS.length) })

export function registerAchievements(app: FastifyInstance, db: Db, options: { signIn: boolean; today?: () => string }) {
  const today = options.today ?? (() => irishToday())

  app.get('/api/achievements', async (req, reply): Promise<AchievementsMe | void> => {
    reply.header('cache-control', 'no-store')
    const account = accountOf(req, options.signIn)
    if (account === undefined) return reply.code(401).send({ error: 'Sign in first.' })
    const [counts, seen] = await Promise.all([
      countsOf(db.reads, account, req.reader?.personId ?? null, today()),
      db.reads.query<{ key: string }>(`SELECT key FROM achievements_seen WHERE user_id = $1 ORDER BY key`, [account]),
    ])
    return { counts, seen: seen.rows.map((r) => r.key) }
  })

  // The pop-up was shown: never again, on any device.
  app.post('/api/achievements/seen', async (req, reply) => {
    reply.header('cache-control', 'no-store')
    const account = accountOf(req, options.signIn)
    if (account === undefined) return reply.code(401).send({ error: 'Sign in first.' })
    const body = seenBody.safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'That isn’t a list of achievements.' })
    const keys = body.data.keys.filter((k) => KEYS.has(k))
    if (keys.length)
      await db.query(
        `INSERT INTO achievements_seen (user_id, key) SELECT $1, k FROM unnest($2::text[]) AS k ON CONFLICT DO NOTHING`,
        [account, keys]
      )
    return { kept: keys.length }
  })
}
