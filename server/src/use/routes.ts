import { USE_KEPT_DAYS, USE_SETTING_ID, useReport, type UseStatus } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import type { Db, Queryable } from '../db.ts'

/**
 * Taking in the screens people open (ADR 0215). The app sends them a few
 * at a time; the server's own pages (a freelancer's link, a client's
 * quote, the Apply page) are counted as they're served, with nobody to
 * them. Nothing here is sent anywhere: it stays in the app's database.
 */

/** Whether screens are recorded; they are unless a director said not. */
export async function recordsUse(q: Queryable): Promise<boolean> {
  const { rows } = await q.query<{ no_use_record: boolean | null }>(`SELECT no_use_record FROM settings WHERE id = $1`, [USE_SETTING_ID])
  return rows[0]?.no_use_record !== true
}

/** The furthest back a screen is believed: a phone a week without signal. Older, it's put at a week ago. */
const OLDEST_MS = 7 * 86_400_000
/** How often the old rows are looked for. */
const TIDY_EVERY_MS = 6 * 3_600_000

/**
 * Rows past their 90 days become counts for their day, and go. In one
 * transaction, so a row is never counted twice or lost uncounted.
 */
export async function tidyUse(db: Db, now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    const past = [now.toISOString(), USE_KEPT_DAYS]
    await tx.query(
      `INSERT INTO use_days (day, who, screen, opens)
       SELECT (at AT TIME ZONE 'Europe/Dublin')::date, who, screen, count(*)::int FROM use_screens
        WHERE at < $1::timestamptz - make_interval(days => $2::int) GROUP BY 1, 2, 3
       ON CONFLICT (day, who, screen) DO UPDATE SET opens = use_days.opens + EXCLUDED.opens`,
      past
    )
    await tx.query(`DELETE FROM use_screens WHERE at < $1::timestamptz - make_interval(days => $2::int)`, past)
  })
}

/** The server's own pages, by the route as the code names it (never the address, which holds a private link), and whose they are. */
function serverPage(route: string | undefined): 'link' | 'client' | 'public' | undefined {
  if (!route) return undefined
  if (route.startsWith('/f/:token')) return /calendar\.ics$|data\.json$|\/documents|\/photos\/|\/code/.test(route) ? undefined : 'link'
  if (route.startsWith('/q/:token')) return 'client'
  if (route === '/join' || route === '/join/thanks' || route === '/privacy' || route === '/link') return 'public'
  return undefined
}

export function registerUse(app: FastifyInstance, db: Db, options: { now?: () => Date } = {}) {
  const now = options.now ?? (() => new Date())
  let tidied = 0
  const tidy = () => {
    if (now().getTime() - tidied < TIDY_EVERY_MS) return
    tidied = now().getTime()
    void tidyUse(db, now()).catch((err) => app.log.warn({ err }, 'Could not tidy the record of screens opened'))
  }

  app.post<{ Querystring: { client?: string } }>('/api/use', async (req, reply) => {
    reply.header('cache-control', 'no-store')
    const body = useReport.safeParse(req.body)
    if (!body.success) return reply.code(400).send({ error: 'That isn’t a list of screens.' })
    if (!(await recordsUse(db.reads))) return { kept: 0 }
    const { visit, desk, version, screens } = body.data
    const client = typeof req.query.client === 'string' ? req.query.client.slice(0, 80) : null
    await db.query(
      `INSERT INTO use_screens (at, who, user_id, role, visit, client_id, screen, desk, version)
       SELECT $1::timestamptz - make_interval(secs => s.ago / 1000.0), 'staff', $2, $3, coalesce(s.visit, $4), $5, s.screen, $6, $7
         FROM jsonb_to_recordset($8::jsonb) AS s(screen text, ago double precision, visit text)`,
      [now().toISOString(), req.user?.id ?? null, req.role ?? null, visit, client, desk, version, JSON.stringify(screens.map((s) => ({ ...s, ago: Math.min(s.ago, OLDEST_MS) })))]
    )
    tidy()
    return { kept: screens.length }
  })

  // For the directors' card: whether anything is coming in.
  app.get('/api/use', { config: { needs: 'company' } }, async (_req, reply): Promise<UseStatus> => {
    reply.header('cache-control', 'no-store')
    const { rows } = await db.reads.query<{ screens: number; people: number; since: string | null }>(
      `SELECT count(*)::int AS screens, count(DISTINCT user_id)::int AS people, min(at)::text AS since FROM use_screens`
    )
    const r = rows[0]
    return { on: await recordsUse(db.reads), screens: r?.screens ?? 0, people: r?.people ?? 0, since: r?.since ? new Date(r.since).toISOString() : null, keptDays: USE_KEPT_DAYS }
  })

  // The server's own pages: counted once answered, when they answered with a page or took what was sent.
  app.addHook('onResponse', async (req, reply) => {
    const who = serverPage(req.routeOptions.url)
    if (!who || reply.statusCode >= 400 || (req.method !== 'GET' && req.method !== 'POST')) return
    try {
      if (!(await recordsUse(db.reads))) return
      await db.query(`INSERT INTO use_screens (at, who, screen) VALUES ($1, $2, $3)`, [now().toISOString(), who, `${req.method === 'POST' ? 'sent ' : ''}${req.routeOptions.url}`])
      tidy()
    } catch (err) {
      req.log.warn({ err }, 'Could not record a page opened')
    }
  })
}
