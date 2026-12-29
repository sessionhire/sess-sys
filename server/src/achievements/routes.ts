import {
  ACHIEVEMENTS,
  BOARD_PERIODS,
  BOARD_TOP,
  boardName,
  irishToday,
  JOB_PHOTO_ADD_ACTION,
  NO_COUNTS,
  periodStart,
  hasEmail,
  personForEmail,
  rank,
  scoreOf,
  STAT_KEYS,
  type AchievementsMe,
  type Board,
  type BoardPeriod,
  type LeaderBoard,
  type RolePerson,
  type StatCounts,
} from '@sh/shared'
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
export function accountOf(req: FastifyRequest, signIn: boolean): string | undefined {
  if (req.user) return req.user.id
  return signIn ? undefined : ''
}

/** Whose work is read: one account, nobody named (no sign-in), or every account. */
type Whose = { account: string } | { everyone: true }

/**
 * The counts from the history, an account a row, from a day on (or since
 * the start). Each change counts once, and only where it changed something.
 */
async function historyCounts(q: Queryable, whose: Whose, since: string | null): Promise<Map<string | null, Omit<StatCounts, 'gigs'>>> {
  const who = 'everyone' in whose ? "user_id IS NOT NULL AND $1::text = '*'" : whose.account === '' ? "user_id IS NULL AND $1::text = ''" : 'user_id = $1'
  const { rows } = await q.query<Omit<StatCounts, 'gigs'> & { user_id: string | null }>(
    `WITH mine AS (
       SELECT user_id, name, args FROM mutations m
        WHERE ${who} AND status = 'applied'
          AND ($3::date IS NULL OR received_at >= ($3::date::timestamp AT TIME ZONE 'Europe/Dublin'))
          -- Only what changed something: a product marked finished twice, or a count sent again, is once.
          AND EXISTS (SELECT 1 FROM changes c WHERE c.mutation_id = m.id)
          AND name IN ('move.record', 'count.record', 'labels.reserve', 'model.finished', 'inspection.record', 'fault.report', 'fault.close', $2)
     ),
     -- A scan taken back with Undo beside it counts neither way.
     undone AS (SELECT args->>'undoes' AS id FROM mine WHERE name = 'move.record' AND coalesce(args->>'undoes', '') <> ''),
     counted AS (
       SELECT user_id, name, args->>'direction' AS direction,
         CASE name
           WHEN 'move.record' THEN (args->>'qty')::int
           WHEN 'labels.reserve' THEN (args->>'count')::int
           WHEN 'count.record' THEN
             (SELECT count(*) FROM jsonb_array_elements(args->'items') i WHERE i->>'scanned' = 'true')::int
             + coalesce((SELECT sum((p->>'counted')::int) FROM jsonb_array_elements(args->'products') p WHERE jsonb_typeof(p->'counted') = 'number'), 0)::int
           ELSE 1
         END AS n
       FROM mine
       WHERE name <> 'move.record' OR (coalesce(args->>'undoes', '') = '' AND coalesce(args->>'said', '') = '' AND args->>'id' NOT IN (SELECT id FROM undone))
     )
     SELECT user_id,
       coalesce(sum(n) FILTER (WHERE name = 'move.record' AND direction = 'out'), 0)::int AS picked,
       coalesce(sum(n) FILTER (WHERE name = 'move.record' AND direction = 'in'), 0)::int AS returned,
       coalesce(sum(n) FILTER (WHERE name = 'count.record'), 0)::int AS counted,
       coalesce(sum(n) FILTER (WHERE name = 'labels.reserve'), 0)::int AS labels,
       count(*) FILTER (WHERE name = 'model.finished')::int AS finished,
       count(*) FILTER (WHERE name = 'inspection.record')::int AS tested,
       count(*) FILTER (WHERE name = 'fault.report')::int AS faults,
       count(*) FILTER (WHERE name = 'fault.close')::int AS fixed,
       count(*) FILTER (WHERE name = $2)::int AS photos
     FROM counted GROUP BY user_id`,
    ['everyone' in whose ? '*' : whose.account, JOB_PHOTO_ADD_ACTION, since]
  )
  return new Map(rows.map(({ user_id, ...counts }) => [user_id, counts]))
}

/** Gigs worked by each person: jobs they were booked on whose call is over, ended from a day on (or ever). */
async function gigCounts(q: Queryable, people: readonly string[] | null, today: string, since: string | null): Promise<Map<string, number>> {
  const { rows } = await q.query<{ person_id: string; gigs: number }>(
    `SELECT o.person_id, count(DISTINCT c.project)::int AS gigs FROM offers o JOIN crew_calls c ON c.id = o.call_id
      WHERE ($1::text[] IS NULL OR o.person_id = ANY($1::text[])) AND o.status = 'confirmed' AND c.status = 'open'
        AND c.end_day < $2::date AND ($3::date IS NULL OR c.end_day >= $3::date)
      GROUP BY o.person_id`,
    [people, today, since]
  )
  return new Map(rows.map((r) => [r.person_id, r.gigs]))
}

export async function countsOf(q: Queryable, account: string, personId: string | null, today = irishToday()): Promise<StatCounts> {
  const [history, gigs] = await Promise.all([
    historyCounts(q, { account }, null),
    personId ? gigCounts(q, [personId], today, null) : Promise.resolve(new Map<string, number>()),
  ])
  return { ...NO_COUNTS, ...[...history.values()][0], gigs: personId ? (gigs.get(personId) ?? 0) : 0 }
}

/** Everyone on the board: accounts not disabled or left off, with the person each is on the Crew tab, if any. */
export async function boardPeople(q: Queryable): Promise<{ id: string; name: string; personId: string | null }[]> {
  const [users, people] = await Promise.all([
    q.query<{ id: string; email: string; name: string }>(`SELECT id, email, name FROM users WHERE NOT disabled AND off_board IS NOT TRUE`),
    q.query<RolePerson & { name: string }>(`SELECT id, kind, email, other_emails AS "otherEmails", archived, role, name FROM people`),
  ])
  return users.rows.flatMap((u) => {
    const person = personForEmail(people.rows, u.email)
    // Someone archived on the Crew tab is off the board.
    if (!person && people.rows.some((p) => p.archived && hasEmail(p, u.email.trim().toLowerCase()))) return []
    return [{ id: u.id, name: person?.name ?? u.name, personId: person?.id ?? null }]
  })
}

/** The whole board for a period, with this account's own rows. */
export async function leaderBoard(q: Queryable, me: string | null, period: BoardPeriod, today = irishToday()): Promise<Omit<LeaderBoard, 'on' | 'off'>> {
  const since = periodStart(period, today)
  const everyone = await boardPeople(q)
  const [history, gigs] = await Promise.all([
    historyCounts(q, { everyone: true }, since),
    gigCounts(q, everyone.flatMap((p) => (p.personId ? [p.personId] : [])), today, since),
  ])
  const counts = everyone.map((p) => ({
    ...p,
    counts: { ...NO_COUNTS, ...history.get(p.id), gigs: p.personId ? (gigs.get(p.personId) ?? 0) : 0 } as StatCounts,
  }))
  const board = (stat: Board['stat'], countOf: (c: StatCounts) => number): Board => {
    const ranked = rank(counts.map((p) => ({ name: boardName(p.name), count: countOf(p.counts), me: p.id === me })).sort((a, b) => a.name.localeCompare(b.name)))
    const top = ranked.filter((r) => r.place <= BOARD_TOP).slice(0, BOARD_TOP + 2)
    const mine = ranked.find((r) => r.me)
    return { stat, top, ...(mine && !top.includes(mine) ? { mine } : {}) }
  }
  // All time, a board of scores: what every tier reached adds up to.
  const score = period === 'all' ? [board('score', scoreOf)] : []
  return { period, boards: [...score, ...STAT_KEYS.map((k) => board(k, (c) => c[k]))] }
}

/** Whether a director turned the board off. */
export async function boardOff(q: Queryable): Promise<boolean> {
  const { rows } = await q.query<{ off: boolean }>(`SELECT off FROM achievements_board WHERE id = 'board'`)
  return rows[0]?.off === true
}

const KEYS = new Set(ACHIEVEMENTS.map((a) => a.key))
const seenBody = z.object({ keys: z.array(z.string().max(40)).max(ACHIEVEMENTS.length) })
const offBody = z.object({ off: z.boolean() })
const onBody = z.object({ on: z.boolean() })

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

  // The leaderboard (ADR 0227): everyone who signs in sees it.
  app.get<{ Querystring: { period?: string } }>('/api/achievements/board', async (req, reply): Promise<LeaderBoard | void> => {
    reply.header('cache-control', 'no-store')
    const account = accountOf(req, options.signIn)
    if (account === undefined) return reply.code(401).send({ error: 'Sign in first.' })
    const period: BoardPeriod = (BOARD_PERIODS as readonly string[]).includes(req.query.period ?? '') ? (req.query.period as BoardPeriod) : 'month'
    const off = account ? (await db.reads.query<{ off: boolean | null }>(`SELECT off_board AS off FROM users WHERE id = $1`, [account])).rows[0]?.off === true : false
    if (await boardOff(db.reads)) return { period, on: false, off, boards: [] }
    return { ...(await leaderBoard(db.reads, account || null, period, today())), on: true, off }
  })

  // Leave the board, or come back on it: your own choice, kept with your account.
  app.post('/api/achievements/board/me', async (req, reply) => {
    reply.header('cache-control', 'no-store')
    if (!req.user) return reply.code(options.signIn ? 401 : 400).send({ error: options.signIn ? 'Sign in first.' : 'With sign-in off, there is nobody to leave the board.' })
    const body = offBody.safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'Say whether to leave the board.' })
    await db.query(`UPDATE users SET off_board = $2 WHERE id = $1`, [req.user.id, body.data.off || null])
    // Left from a game on their own page (ADR 0341), they come back here too.
    if (!body.data.off && req.reader?.personId) await db.query(`DELETE FROM people_off_board WHERE person_id = $1`, [req.reader.personId])
    return { off: body.data.off }
  })

  // A director turns the whole board on or off; each person's trophies stay theirs either way.
  app.post('/api/achievements/board/setting', { config: { needs: 'company' } }, async (req, reply) => {
    reply.header('cache-control', 'no-store')
    const body = onBody.safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'Say whether the board is on.' })
    await db.query(`INSERT INTO achievements_board (id, off) VALUES ('board', $1) ON CONFLICT (id) DO UPDATE SET off = EXCLUDED.off`, [!body.data.on])
    return { on: body.data.on }
  })
}
