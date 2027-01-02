import { csvText, eventWords, irishToday, JOURNEY_ACTIONS, journeysSeen, LATELY_MINUTES, USE_KEPT_DAYS, USE_RANGES, USE_SETTING_ID, useReport, visitsOf, type UseAround, type UseEvent, type UseJourneys, type UseNow, type UseRange, type UseStatus, type UseSummary } from '@sh/shared'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { SESSION_COOKIE } from '../auth/routes.ts'
import { sessionEmail } from '../auth/sessions.ts'
import { HAS_EMAIL } from '../crew/store.ts'
import type { Db, Queryable } from '../db.ts'
import { readCookie } from '../http.ts'
import { Here } from './here.ts'

/**
 * Taking in the screens people open (ADR 0215). The app sends them a few
 * at a time; the server's own pages (a freelancer's link, a client's
 * quote, the Apply page) are counted as they're served: a freelancer's by
 * who they are (ADR 0324), the rest with nobody to them. Nothing here is sent anywhere: it stays in the app's database.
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
  // Not what a page fetches for itself: a 3D page's drawing, model, photos and scans were each counted as a page of their own,
  // so one look at a venue in 3D showed as two or three (audit of 1 January 2027).
  if (/\/(?:drawing|model|sight\/:sight|picture)$/.test(route)) return undefined
  if (route.startsWith('/f/:token')) return /calendar\.ics$|data\.json$|\/played$|\/score$|\/board$|\/table$|\/documents|\/photos\/|\/code/.test(route) ? undefined : 'link'
  if (route.startsWith('/q/:token')) return 'client'
  if (route === '/join' || route === '/join/thanks' || route === '/privacy' || route === '/link' || route === '/signin') return 'public'
  return undefined
}

/**
 * The freelancer to put a page of theirs down to (ADR 0324): only where the
 * browser has shown it's theirs, so a message app's look at the link for its
 * preview is nobody's. Nor is it theirs in a browser someone else is signed
 * in to the app on, as when the office opens a link to see what they see.
 */
async function freelancerOn(q: Queryable, req: FastifyRequest): Promise<string | null> {
  if (!req.pageOwner) return null
  const staff = readCookie(req, SESSION_COOKIE)
  const email = staff && (await sessionEmail(q, staff))
  if (!email) return req.pageOwner
  const { rows } = await q.query(`SELECT 1 FROM people WHERE id = $2 AND ${HAS_EMAIL('$1')}`, [email.trim().toLowerCase(), req.pageOwner])
  return rows.length ? req.pageOwner : null
}

export function registerUse(app: FastifyInstance, db: Db, options: { now?: () => Date; here?: Here } = {}) {
  const here = options.here ?? new Here()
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

  // Admin › Use (ADR 0216), for directors: who used the app and which screens, over the last so many days.
  app.get<{ Querystring: { days?: string } }>('/api/use/summary', { config: { needs: 'company' } }, async (req, reply): Promise<UseSummary> => {
    reply.header('cache-control', 'no-store')
    return useSummary(db.reads, rangeOf(req.query.days), now())
  })

  // Who is in the app this minute and on which screen (ADR 0318). Read every few seconds while a director has it on screen.
  app.get('/api/use/now', { config: { needs: 'company' } }, async (req, reply): Promise<UseNow> => {
    reply.header('cache-control', 'no-store')
    if (!(await recordsUse(db.reads))) return { on: false, here: [], lately: [], pages: [] }
    return useNow(db.reads, here, req.user?.id, now())
  })

  // Where people were before a screen and where they went after, within a visit.
  app.get<{ Querystring: { days?: string; screen?: string } }>('/api/use/around', { config: { needs: 'company' } }, async (req, reply): Promise<UseAround | void> => {
    reply.header('cache-control', 'no-store')
    const screen = String(req.query.screen ?? '')
    if (!screen || screen.length > 160) return reply.code(400).send({ error: 'Which screen?' })
    return useAround(db.reads, screen, rangeOf(req.query.days), now())
  })

  // The journeys the app expects, set beside what visits did (ADR 0218). Counts of visits; nobody is named.
  app.get<{ Querystring: { days?: string } }>('/api/use/journeys', { config: { needs: 'company' } }, async (req, reply): Promise<UseJourneys> => {
    reply.header('cache-control', 'no-store')
    const days = rangeOf(req.query.days)
    const visits = await useVisits(db.reads, days, now(), JOURNEY_ACTIONS)
    return { days, visits: visits.size, journeys: journeysSeen([...visits.values()].map((v) => v.events)) }
  })

  // Every visit's path, a row a screen or a thing done, for a spreadsheet: the source to look into when a journey reads oddly.
  app.get<{ Querystring: { days?: string } }>('/api/use/paths.csv', { config: { needs: 'company' } }, async (req, reply) => {
    const days = rangeOf(req.query.days)
    const visits = await useVisits(db.reads, days, now())
    const ordered = [...visits].sort((a, b) => a[1].events[0]!.at - b[1].events[0]!.at)
    const body = ordered.flatMap(([visit, v], n) =>
      v.events.map((e, i) => [String(n + 1), visit, String(i + 1), new Date(e.at).toISOString(), e.kind === 'screen' ? 'Screen' : 'Done', e.what, eventWords(e), v.name, v.role, v.desk ? 'Desk' : 'Phone', v.version])
    )
    return reply
      .header('cache-control', 'no-store')
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="paths-last-${days}-days-${irishToday(now())}.csv"`)
      .send(csvText(['Visit', 'Visit id', 'Step', 'When (UTC)', 'Kind', 'What', 'In words', 'Who', 'Role', 'On', 'Version'], body))
  })

  // The server's own pages: counted once answered, when they answered with a page or took what was sent.
  app.addHook('onResponse', async (req, reply) => {
    const who = serverPage(req.routeOptions.url)
    if (!who || reply.statusCode >= 400 || (req.method !== 'GET' && req.method !== 'POST')) return
    try {
      if (!(await recordsUse(db.reads))) return
      await db.query(`INSERT INTO use_screens (at, who, person_id, screen) VALUES ($1, $2, $3, $4)`, [
        now().toISOString(),
        who,
        who === 'link' ? await freelancerOn(db.reads, req) : null,
        `${req.method === 'POST' ? 'sent ' : ''}${req.routeOptions.url}`,
      ])
      tidy()
    } catch (err) {
      req.log.warn({ err }, 'Could not record a page opened')
    }
  })
}

/** The stretch asked for, when it is one the pages offer; a month otherwise. */
function rangeOf(asked: string | undefined): UseRange {
  const n = Number(asked)
  return USE_RANGES.find((r) => r === n) ?? 30
}

/** A day as Ireland has it, which is how the office counts them. */
const IRISH_DAY = `(at AT TIME ZONE 'Europe/Dublin')::date`
/** The stretch: the last `$2` days in Ireland, today among them, as a condition on `at` with now as `$1`. */
const IN_RANGE = `${IRISH_DAY} > ($1::timestamptz AT TIME ZONE 'Europe/Dublin')::date - $2::int`

/** Who has the app open now, from their live connections, and who used it in the last hour, from the record. */
export async function useNow(q: Queryable, here: Here, you: string | undefined, now = new Date()): Promise<UseNow> {
  const people = here.people()
  const ids = people.flatMap((p) => p.userId ?? [])
  const { rows: users } = ids.length ? await q.query<{ id: string; name: string }>(`SELECT id, name FROM users WHERE id = ANY($1::text[])`, [ids]) : { rows: [] }
  const names = new Map(users.map((u) => [u.id, u.name]))
  const since = [now.toISOString(), LATELY_MINUTES]
  // Only accounts: with sign-in off there's nobody to say has left.
  const { rows: lately } = await q.query<{ user_id: string; name: string; screen: string; minutes: number }>(
    `SELECT * FROM (
       SELECT DISTINCT ON (s.user_id) s.user_id, u.name, s.screen, greatest(0, floor(extract(epoch FROM $1::timestamptz - s.at) / 60))::int AS minutes
         FROM use_screens s JOIN users u ON u.id = s.user_id
        WHERE s.who = 'staff' AND s.at > $1::timestamptz - make_interval(mins => $2::int) ORDER BY s.user_id, s.at DESC, s.id DESC
     ) latest ORDER BY minutes, name`,
    since
  )
  // Freelancers on their own pages (ADR 0324). A page is asked for and then it's theirs to read, so there's no telling who still has one open.
  const { rows: freelancers } = await q.query<{ person_id: string; name: string; screen: string; minutes: number }>(
    `SELECT * FROM (
       SELECT DISTINCT ON (s.person_id) s.person_id, p.name, s.screen, greatest(0, floor(extract(epoch FROM $1::timestamptz - s.at) / 60))::int AS minutes
         FROM use_screens s JOIN people p ON p.id = s.person_id
        WHERE s.who = 'link' AND s.at > $1::timestamptz - make_interval(mins => $2::int) ORDER BY s.person_id, s.at DESC, s.id DESC
     ) latest`,
    since
  )
  const { rows: pages } = await q.query<{ screen: string; opens: number }>(
    `SELECT screen, count(*)::int AS opens FROM use_screens WHERE who <> 'staff' AND person_id IS NULL AND at > $1::timestamptz - make_interval(mins => $2::int) GROUP BY screen ORDER BY opens DESC, screen LIMIT 20`,
    since
  )
  return {
    on: true,
    here: people
      // An account that's gone (someone erased, their tab still open) is nobody.
      .filter((p) => p.userId === null || names.has(p.userId))
      .map((p, i) => ({ key: p.userId ?? `open-${i}`, name: p.userId === null ? 'Not signed in' : names.get(p.userId)!, you: !!you && p.userId === you, places: p.places }))
      .sort((a, b) => Number(b.places[0]!.looking) - Number(a.places[0]!.looking) || a.name.localeCompare(b.name)),
    lately: [
      ...lately.filter((l) => !ids.includes(l.user_id)).map((l) => ({ key: l.user_id, name: l.name, you: l.user_id === you, screen: l.screen, minutes: l.minutes })),
      ...freelancers.map((f) => ({ key: `person-${f.person_id}`, name: f.name, you: false, screen: f.screen, minutes: f.minutes })),
    ].sort((a, b) => a.minutes - b.minutes || a.name.localeCompare(b.name)),
    pages,
  }
}

export async function useSummary(q: Queryable, days: UseRange, now = new Date()): Promise<UseSummary> {
  const range = [now.toISOString(), days]
  const { rows: counted } = await q.query<{ day: string; people: number; opens: number }>(
    `SELECT ${IRISH_DAY}::text AS day, count(DISTINCT coalesce(user_id, client_id, visit))::int AS people, count(*)::int AS opens
       FROM use_screens WHERE who = 'staff' AND ${IN_RANGE} GROUP BY 1`,
    range
  )
  const by = new Map(counted.map((r) => [r.day, r]))
  const today = irishToday(now)
  const byDay = Array.from({ length: days }, (_, i) => {
    const day = new Date(Date.parse(`${today}T12:00:00Z`) - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10)
    return { day, people: by.get(day)?.people ?? 0, opens: by.get(day)?.opens ?? 0 }
  })
  // By week from its Monday; a person who came on three days of a week is one that week, which the days can't be added up to say.
  const { rows: weeks } = await q.query<{ week: string; people: number; opens: number }>(
    `SELECT date_trunc('week', at AT TIME ZONE 'Europe/Dublin')::date::text AS week, count(DISTINCT coalesce(user_id, client_id, visit))::int AS people, count(*)::int AS opens
       FROM use_screens WHERE who = 'staff' AND ${IN_RANGE} GROUP BY 1`,
    range
  )
  const inWeek = new Map(weeks.map((r) => [r.week, r]))
  const monday = (day: string) => {
    const at = new Date(`${day}T12:00:00Z`)
    return new Date(at.getTime() - ((at.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10)
  }
  const byWeek = [...new Set(byDay.map((d) => monday(d.day)))].map((week) => ({ week, people: inWeek.get(week)?.people ?? 0, opens: inWeek.get(week)?.opens ?? 0 }))
  const { rows: people } = await q.query<{ user_id: string | null; name: string | null; opens: number; visits: number; days: number; last_at: string }>(
    `SELECT s.user_id, u.name, count(*)::int AS opens, count(DISTINCT s.visit)::int AS visits, count(DISTINCT ${IRISH_DAY.replace('at', 's.at')})::int AS days, max(s.at)::text AS last_at
       FROM use_screens s LEFT JOIN users u ON u.id = s.user_id
      WHERE s.who = 'staff' AND ${IN_RANGE.replace('(at', '(s.at')} GROUP BY s.user_id, u.name ORDER BY opens DESC, u.name`,
    range
  )
  const { rows: screens } = await q.query<{ screen: string; opens: number; people: number }>(
    `SELECT screen, count(*)::int AS opens, count(DISTINCT coalesce(user_id, client_id, visit))::int AS people
       FROM use_screens WHERE who = 'staff' AND ${IN_RANGE} GROUP BY screen ORDER BY opens DESC, screen LIMIT 200`,
    range
  )
  // What they sent from a page isn't another page opened.
  const { rows: freelancers } = await q.query<{ person_id: string; name: string; opens: number; days: number; last_at: string }>(
    `SELECT s.person_id, p.name, (count(*) FILTER (WHERE s.screen NOT LIKE 'sent %'))::int AS opens, count(DISTINCT ${IRISH_DAY.replace('at', 's.at')})::int AS days, max(s.at)::text AS last_at
       FROM use_screens s JOIN people p ON p.id = s.person_id
      WHERE s.who = 'link' AND ${IN_RANGE.replace('(at', '(s.at')} GROUP BY s.person_id, p.name ORDER BY opens DESC, p.name`,
    range
  )
  const { rows: pages } = await q.query<{ screen: string; who: 'link' | 'client' | 'public'; opens: number; people: number }>(
    `SELECT screen, who, count(*)::int AS opens, count(DISTINCT person_id)::int AS people FROM use_screens WHERE who <> 'staff' AND ${IN_RANGE} GROUP BY screen, who ORDER BY opens DESC, screen LIMIT 100`,
    range
  )
  return {
    days,
    byDay,
    byWeek,
    // Sign-in off, or a copy on a passcode, has nobody to name.
    people: people.map((p) => ({ userId: p.user_id, name: p.name ?? 'Not signed in', opens: p.opens, visits: p.visits, days: p.days, lastAt: new Date(p.last_at).toISOString() })),
    freelancers: freelancers.map((f) => ({ personId: f.person_id, name: f.name, opens: f.opens, days: f.days, lastAt: new Date(f.last_at).toISOString() })),
    screens,
    pages,
  }
}

export async function useAround(q: Queryable, screen: string, days: UseRange, now = new Date()): Promise<UseAround> {
  // Each screen beside the ones before and after it in its visit; the stretch is cut after, so a visit over midnight keeps its order.
  const { rows } = await q.query<{ side: 'before' | 'after'; screen: string | null; count: number }>(
    `WITH steps AS (
       SELECT at, screen, lag(screen) OVER w AS before, lead(screen) OVER w AS after
         FROM use_screens WHERE who = 'staff' AND visit IS NOT NULL AND at > $1::timestamptz - make_interval(days => $2::int + 1)
       WINDOW w AS (PARTITION BY visit ORDER BY at, id)
     ), here AS (SELECT * FROM steps WHERE screen = $3 AND ${IN_RANGE})
     SELECT 'before' AS side, before AS screen, count(*)::int AS count FROM here GROUP BY before
     UNION ALL SELECT 'after', after, count(*)::int FROM here GROUP BY after
     ORDER BY 3 DESC, 2 NULLS LAST`,
    [now.toISOString(), days, screen]
  )
  const side = (s: 'before' | 'after') => rows.filter((r) => r.side === s).map((r) => ({ screen: r.screen, count: r.count }))
  const before = side('before')
  return { screen, opens: before.reduce((n, r) => n + r.count, 0), before, after: side('after') }
}

/** A visit by staff: who and on what, and what happened in it, in order. */
interface Visit {
  name: string
  role: string
  desk: boolean
  version: string
  events: UseEvent[]
}

/**
 * Each staff visit in the stretch with the history's actions placed among
 * its screens (visitsOf). `only` keeps the read of the history to the
 * actions asked about; without it every action kept is placed. An action
 * is put at the time its device said it happened, unless that is after it
 * arrived or more than a week before, when the arrival is believed.
 */
export async function useVisits(q: Queryable, days: UseRange, now = new Date(), only?: readonly string[]): Promise<Map<string, Visit>> {
  const range = [now.toISOString(), days]
  const { rows: screens } = await q.query<{ at: string; visit: string; client_id: string | null; screen: string; name: string | null; role: string | null; desk: boolean | null; version: string | null }>(
    `SELECT s.at::text, s.visit, s.client_id, s.screen, u.name, s.role, s.desk, s.version
       FROM use_screens s LEFT JOIN users u ON u.id = s.user_id
      WHERE s.who = 'staff' AND s.visit IS NOT NULL AND ${IN_RANGE.replace('(at', '(s.at')} ORDER BY s.at, s.id`,
    range
  )
  const { rows: actions } = await q.query<{ at: string; client_id: string; name: string }>(
    `SELECT CASE WHEN created_at <= received_at AND created_at > received_at - interval '7 days' THEN created_at ELSE received_at END::text AS at, client_id,
            CASE WHEN name = 'move.record' THEN name || ':' || coalesce(args->>'direction', '') ELSE name END AS name
       FROM mutations
      WHERE status = 'applied' AND received_at > $1::timestamptz - make_interval(days => $2::int + 1) AND ($3::text[] IS NULL OR name = ANY($3::text[]))`,
    [...range, only ? [...new Set(only.map((n) => n.split(':')[0]!))] : null]
  )
  const events = visitsOf(
    screens.map((s) => ({ at: Date.parse(s.at), visit: s.visit, client: s.client_id, screen: s.screen })),
    actions.map((a) => ({ at: Date.parse(a.at), client: a.client_id, name: a.name }))
  )
  const visits = new Map<string, Visit>()
  for (const s of screens) if (!visits.has(s.visit)) visits.set(s.visit, { name: s.name ?? 'Not signed in', role: s.role ?? '', desk: s.desk ?? false, version: s.version ?? '', events: events.get(s.visit)! })
  return visits
}
