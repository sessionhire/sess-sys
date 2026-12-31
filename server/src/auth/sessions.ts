import { createHash, randomBytes } from 'node:crypto'
import { asStartScreen, newId, type StaffUser } from '@sh/shared'
import type { Queryable } from '../db.ts'
import type { Identity } from './google.ts'

/**
 * A session lasts this long after the device was last used: 400 days, the
 * longest a browser will keep a cookie (Chrome caps every cookie there),
 * renewed on each day of use. So staff stay signed in until they sign out,
 * their account is switched off, or a device goes unused for over a year
 * (ADR 0052). It used to be 60 days.
 */
export const SESSION_DAYS = 400

const hash = (token: string) => createHash('sha256').update(token).digest('hex')

/**
 * Add or refresh a staff account from what Google says about it. `outside`
 * says it came in as staff on Crew rather than by the company's Workspace
 * (ADR 0226), which its sessions are then held to.
 */
export async function upsertUser(db: Queryable, id: Identity, outside = false): Promise<{ id: string; disabled: boolean }> {
  const { rows } = await db.query<{ id: string; disabled: boolean }>(
    `INSERT INTO users (id, google_sub, email, name, picture, outside) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (google_sub) DO UPDATE
       SET email = EXCLUDED.email, name = EXCLUDED.name, picture = EXCLUDED.picture, outside = EXCLUDED.outside, last_sign_in_at = now()
     RETURNING id, disabled`,
    [newId(), id.subject, id.email, id.name, id.picture ?? null, outside]
  )
  return rows[0]!
}

/** Start a session; the returned secret goes in the cookie and nowhere else. */
export async function createSession(db: Queryable, userId: string, userAgent: string): Promise<string> {
  const token = randomBytes(32).toString('base64url')
  await db.query("DELETE FROM sessions WHERE expires_at < now() - interval '30 days'")
  await db.query('INSERT INTO sessions (id, user_id, expires_at, user_agent) VALUES ($1, $2, now() + make_interval(days => $3::int), $4)', [
    hash(token),
    userId,
    SESSION_DAYS,
    userAgent,
  ])
  return token
}

/**
 * Whether someone on Crew is staff, not archived, with the account's address: what lets an account in from outside the
 * company's Workspace (ADR 0226), at sign-in and on every request after. `address` is SQL for the lower-cased address.
 */
export const ON_CREW_AS_STAFF = (address: string) =>
  `EXISTS (SELECT 1 FROM people p WHERE p.kind = 'staff' AND NOT p.archived AND (lower(trim(p.email)) = ${address} OR p.other_emails ? ${address}))`

/** Whether someone on Crew is staff with this address (ADR 0226). */
export async function staffOnCrew(db: Queryable, email: string): Promise<boolean> {
  const wanted = email.trim().toLowerCase()
  if (!wanted) return false
  const { rows } = await db.query<{ yes: boolean }>(`SELECT ${ON_CREW_AS_STAFF('$1')} AS yes`, [wanted])
  return rows[0]?.yes === true
}

/**
 * Who a session cookie belongs to: nobody if it is unknown, expired, or
 * the account has been switched off. An account let in as staff on Crew
 * (ADR 0226) is nobody once nobody on Crew is staff with its address. Once a day of use, the expiry moves
 * forward and `renewed` says the cookie should be sent again to match.
 */
/** The address a browser is signed in to the app with, for a look that changes nothing: the sign-in isn't renewed by it. */
export async function sessionEmail(q: Queryable, token: string): Promise<string | undefined> {
  const { rows } = await q.query<{ email: string }>(`SELECT u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = $1 AND s.expires_at > now() AND NOT u.disabled`, [hash(token)])
  return rows[0]?.email
}

export async function sessionUser(db: Queryable, token: string): Promise<{ user: StaffUser; renewed: boolean } | undefined> {
  const { rows } = await db.query<{ id: string; email: string; name: string; picture: string | null; start: string | null; stale: boolean }>(
    `SELECT u.id, u.email, u.name, u.picture, u.start_screen AS start, s.last_seen_at < now() - interval '1 day' AS stale
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = $1 AND s.expires_at > now() AND NOT u.disabled AND (NOT u.outside OR ${ON_CREW_AS_STAFF('lower(u.email)')})`,
    [hash(token)]
  )
  const r = rows[0]
  if (!r) return undefined
  if (r.stale) {
    await db.query('UPDATE sessions SET last_seen_at = now(), expires_at = now() + make_interval(days => $2::int) WHERE id = $1', [hash(token), SESSION_DAYS])
  }
  const start = asStartScreen(r.start)
  return { user: { id: r.id, email: r.email, name: r.name, ...(r.picture ? { picture: r.picture } : {}), ...(start ? { start } : {}) }, renewed: r.stale }
}

/** The screen the app opens on for this person (ADR 0122); Home, or anything not on the list, clears it back to the default. */
export async function setStartScreen(db: Queryable, userId: string, start: unknown) {
  await db.query('UPDATE users SET start_screen = $2 WHERE id = $1', [userId, asStartScreen(start) ?? null])
}

export async function endSession(db: Queryable, token: string) {
  await db.query('DELETE FROM sessions WHERE id = $1', [hash(token)])
}

/**
 * End every sign-in of the accounts with these addresses, on purpose (ADR 0350): each is remembered as ended, so the
 * device it was on is told so when it next asks. Says how many there were.
 */
export async function endSessionsOf(q: Queryable, emails: readonly string[]): Promise<number> {
  await q.query(`DELETE FROM ended_sessions WHERE ended_at < now() - make_interval(days => $1::int)`, [SESSION_DAYS])
  const { rows } = await q.query<{ n: string }>(
    `WITH gone AS (DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE lower(email) = ANY($1::text[])) RETURNING id),
          kept AS (INSERT INTO ended_sessions (id) SELECT id FROM gone ON CONFLICT (id) DO NOTHING)
     SELECT count(*) AS n FROM gone`,
    [emails]
  )
  return Number(rows[0]?.n ?? 0)
}

/**
 * Whether the sign-in this cookie was for was ended on purpose (ADR 0350): someone ended it, or its account was switched
 * off or is no longer staff on Crew. One that ran out, or that the person signed out of themselves, wasn't.
 */
export async function sessionEnded(q: Queryable, token: string): Promise<boolean> {
  const { rows } = await q.query<{ ended: boolean }>(
    `SELECT (EXISTS (SELECT 1 FROM ended_sessions WHERE id = $1)
          OR EXISTS (SELECT 1 FROM sessions s JOIN users u ON u.id = s.user_id
                     WHERE s.id = $1 AND s.expires_at > now() AND (u.disabled OR (u.outside AND NOT ${ON_CREW_AS_STAFF('lower(u.email)')})))) AS ended`,
    [hash(token)]
  )
  return rows[0]?.ended === true
}
