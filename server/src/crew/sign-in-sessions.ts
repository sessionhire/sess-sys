import { createHash } from 'node:crypto'
import type { FastifyRequest } from 'fastify'
import type { Db, Queryable } from '../db.ts'
import { readCookie } from '../http.ts'
import { signsInCrew } from '../office/store.ts'

/**
 * The browsers freelancers are signed in on (ADR 0312). Apart from the pages
 * that sign them in (sign-in.ts), as the crew's commands and staff's own
 * sign-in read it, and the pages lead back to both.
 */

export const COOKIE = 'sh_crew'
export const sha = (s: string) => createHash('sha256').update(s).digest('hex')

/**
 * Whose sign-in a browser holds, if it still counts: not run out, signing in still on, and the address still on the
 * page of someone who is a freelancer and not archived. So correcting a wrong email, archiving them or making them
 * staff signs that browser out at once, as it does staff's from outside the company (ADR 0226).
 */
export async function sessionOf(q: Queryable, secret: string) {
  const { rows } = await q.query<{ person_id: string; link_token: string; email: string; stale: boolean }>(
    `SELECT s.person_id, p.link_token, s.email, s.last_seen_at < now() - interval '1 day' AS stale
       FROM crew_sessions s JOIN people p ON p.id = s.person_id
      WHERE s.id = $1 AND s.expires_at > now() AND p.kind = 'freelancer' AND NOT p.archived AND (lower(trim(p.email)) = s.email OR p.other_emails ? s.email)`,
    [sha(secret)]
  )
  return rows[0]
}

/** Whether signing in is offered, and whether this browser is signed in: for the app's own sign-in screen. */
export async function crewSignInFor(db: Db, req: FastifyRequest): Promise<'on' | 'in' | undefined> {
  if (!(await signsInCrew(db.reads))) return undefined
  const secret = readCookie(req, COOKIE)
  return secret && (await sessionOf(db.reads, secret)) ? 'in' : 'on'
}

/** The phones kept for one sign-in, or for all of someone's, forgotten with it (ADR 0345). */
export const forgetPhones = (q: Queryable, by: { session: string } | { person: string }) =>
  'session' in by ? q.query('DELETE FROM push_devices WHERE crew_session = $1', [by.session]) : q.query('DELETE FROM push_devices WHERE person_id = $1', [by.person])

/** Every browser of theirs signed out, and any code waiting: how many there were. */
export async function endCrewSignIns(q: Queryable, personId: string): Promise<number> {
  await q.query('DELETE FROM crew_sign_in_codes WHERE person_id = $1', [personId])
  await forgetPhones(q, { person: personId })
  return (await q.query('DELETE FROM crew_sessions WHERE person_id = $1 RETURNING id', [personId])).rows.length
}
