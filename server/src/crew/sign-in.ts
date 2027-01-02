import { randomBytes, randomInt } from 'node:crypto'
import type { CrewSignIns } from '@sh/shared'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { Db, Queryable } from '../db.ts'
import { describeDevice } from '../devices.ts'
import { SIGNED_OUT_EVERYWHERE_ACTION } from '../history-words.ts'
import { clearCookie, clientAddress, fromAnotherSite, Knocks, OWN_PAGE_TOKEN, publicOrigin, readCookie, setCookie, SIGN_IN_LIMIT } from '../http.ts'
import { serverChange } from '../kernel.ts'
import { signsInCrew } from '../office/store.ts'
import { CODE_TRIES, CODES_A_DAY, sendFromMailbox, type LinkMail } from './link-check.ts'
import { renderSignIn, type SignInState } from './sign-in-page.ts'
import { COOKIE, crewSignInFor, endCrewSignIns, forgetPhones, sessionOf, sha } from './sign-in-sessions.ts'
import { getPerson, HAS_EMAIL } from './store.ts'

/**
 * Freelancers sign in with a code (ADR 0312): they give the email the
 * office has for them, a six-digit code goes to it, and this browser is
 * theirs until they sign out. It opens their own page and nothing
 * else, at /f/me: the page their private link opens (ADR 0002), drawn by the
 * same routes, with the link itself never shown. It is not a staff session
 * and no /api route takes it. Their link goes on working beside it.
 *
 * Off until the office turns it on (the "links" setting's `crewSignIn`), and
 * while it is off nothing is sent and nobody's sign-in counts.
 */

/** As long as a browser keeps a cookie, from the last day it was used, as staff's (ADR 0052). */
const SIGN_IN_DAYS = 400
const CODE_MINUTES = 15
/** A second code inside this isn't sent: the first is on its way. */
const RESEND_SECONDS = 60
/** Wrong codes one person's sign-in takes in a day before it waits for the next. */
export const WRONG_A_DAY = 10
/**
 * And everyone's together. Anyone can ask for a code to an address they know, so guessing a little at each of a hundred
 * people is the way round a limit on one; a normal day has a handful. Past this, codes stop for the day, and links,
 * which this never touches, go on opening.
 */
export const WRONG_A_DAY_ALL = 100
/**
 * And from one internet address, well under everyone's, so no one address's wrong codes add up to the pause for all
 * (ADR 0388). A venue's Wi-Fi is one address for a whole crew, and a crew's slips in a day are a handful.
 */
export const WRONG_A_DAY_FROM = 20
/** What sign-in's codes are counted under in link_code_events, where a link's are counted under its hash. */
const EVENTS = 'sign-in'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

declare module 'fastify' {
  interface FastifyRequest {
    /** On a request to /f/me: the address the freelancer signed in with. Null on a private link and everywhere else. */
    signedInAs: string | null
    /** The freelancer whose own page this is, when the browser has shown it's theirs: signed in with a code, or a phone that has opened their link before (ADR 0324). */
    pageOwner: string | null
  }
}

/** How many wrong codes were typed at sign-in in the last day, everyone's together: at WRONG_A_DAY_ALL it has paused itself. */
export async function wrongSignInCodes(q: Queryable): Promise<number> {
  const { rows } = await q.query<{ n: number }>(`SELECT count(*)::int AS n FROM link_code_events WHERE link_hash = $1 AND kind = 'wrong' AND at > now() - interval '24 hours'`, [EVENTS])
  return rows[0]!.n
}

/** The email that was typed, in small letters, or nothing if it isn't one. A mobile isn't, until codes can go to one. */
function readEmail(typed: string): string | undefined {
  const email = typed.trim().toLowerCase()
  return email.length <= 200 && EMAIL.test(email) ? email : undefined
}

/** The one freelancer whose email it is. Two people sharing it get nothing, and the office sorts it. Staff sign in with Google (ADR 0052). */
async function whose(q: Queryable, email: string): Promise<{ id: string; name: string; email: string } | undefined> {
  const { rows } = await q.query<{ id: string; name: string }>(
    `SELECT id, name FROM people WHERE kind = 'freelancer' AND NOT archived AND ${HAS_EMAIL('$1')} LIMIT 2`,
    [email]
  )
  return rows.length === 1 ? { ...rows[0]!, email } : undefined
}

/** A form posted from somewhere else, which could sign this browser in as someone else and have their details typed into it. */
const fromElsewhere = fromAnotherSite

type FormReq = FastifyRequest<{ Body: URLSearchParams }>

/**
 * Before the guards on /f/… (staff's Google, the link's check of a new phone), so each of them and every page after
 * sees the person's own link where the address says /f/me.
 */
export function registerCrewSignIn(app: FastifyInstance, db: Db, { mailbox }: { mailbox: () => LinkMail | undefined }) {
  app.decorateRequest('signedInAs', null)
  app.decorateRequest('pageOwner', null)

  const signInPage = async (reply: FastifyReply, state: SignInState, { who, code = 200 }: { who?: string; code?: number } = {}) =>
    reply
      .header('cache-control', 'no-store')
      .header('x-robots-tag', 'noindex')
      .code(code)
      .type('text/html')
      .send(renderSignIn({ state, who }))

  app.addHook('onRequest', async (req, reply) => {
    const path = req.url.split('?')[0]!
    if (path !== `/f/${OWN_PAGE_TOKEN}` && !path.startsWith(`/f/${OWN_PAGE_TOKEN}/`)) return
    const secret = readCookie(req, COOKIE)
    const session = secret && (await signsInCrew(db.reads)) ? await sessionOf(db.reads, secret) : undefined
    if (!session) {
      if (secret) clearCookie(req, reply, COOKIE)
      return reply.header('cache-control', 'no-store').redirect('/signin', 303)
    }
    // Used today: it lasts from today, and the cookie with it.
    if (session.stale) {
      await db.query(`UPDATE crew_sessions SET last_seen_at = now(), expires_at = now() + make_interval(days => $2::int) WHERE id = $1`, [sha(secret!), SIGN_IN_DAYS])
      setCookie(req, reply, COOKIE, secret!, { maxAge: SIGN_IN_DAYS * 86_400 })
    }
    const params = req.params as { token?: string }
    // An address under it that isn't a page: theirs, as a link's is.
    if (params.token === undefined) return reply.redirect(`/f/${OWN_PAGE_TOKEN}`, 303)
    params.token = session.link_token
    req.signedInAs = session.email
    req.pageOwner = session.person_id
  })

  // Where a page sends them next is written with their link, and theirs isn't shown: it stays at /f/me.
  app.addHook('onSend', async (req, reply) => {
    if (!req.signedInAs) return
    const to = reply.getHeader('location')
    const link = `/f/${(req.params as { token: string }).token}`
    if (typeof to === 'string' && to.startsWith(link)) reply.header('location', `/f/${OWN_PAGE_TOKEN}${to.slice(link.length)}`)
  })

  app.get<{ Querystring: { out?: string } }>('/signin', async (req, reply) => {
    const now = await crewSignInFor(db, req)
    if (now === 'in') return reply.header('cache-control', 'no-store').redirect(`/f/${OWN_PAGE_TOKEN}`, 303)
    return signInPage(reply, !now ? 'off' : req.query.out ? 'signed-out' : 'ask')
  })

  /** Wrong codes by the address they came from, in memory as the keyed doors' are: a restart forgets it. */
  const wrongFrom = new Knocks(WRONG_A_DAY_FROM, 86_400_000)

  /** How many wrong codes there have been in a day: this person's, and everyone's. */
  async function wrongToday(personId?: string): Promise<{ theirs: number; all: number }> {
    const { rows } = await db.reads.query<{ theirs: number; all: number }>(
      `SELECT (count(*) FILTER (WHERE person_id = $2))::int AS theirs, count(*)::int AS "all"
         FROM link_code_events WHERE link_hash = $1 AND kind = 'wrong' AND at > now() - interval '24 hours'`,
      [EVENTS, personId ?? '']
    )
    return rows[0]!
  }

  const note = async (personId: string, kind: 'sent' | 'wrong') => {
    await db.query(`DELETE FROM link_code_events WHERE at < now() - interval '2 days' AND link_hash = $1`, [EVENTS])
    await db.query(`INSERT INTO link_code_events (person_id, link_hash, kind) VALUES ($1, $2, $3)`, [personId, EVENTS, kind])
  }

  /** A new code to them, unless one has just gone or they've had the day's. The email goes after the page has answered. */
  async function sendCode(person: { id: string; name: string; email: string }) {
    if ((await wrongToday(person.id)).theirs >= WRONG_A_DAY) return
    const { rows: day } = await db.reads.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM link_code_events WHERE person_id = $1 AND link_hash = $2 AND kind = 'sent' AND at > now() - interval '24 hours'`,
      [person.id, EVENTS]
    )
    if (day[0]!.n >= CODES_A_DAY) return
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
    const hash = sha(`${person.id}:${code}`)
    // One statement, so two presses at once send one code.
    const { rows } = await db.query(
      `INSERT INTO crew_sign_in_codes (person_id, email, code_hash, sent_at, expires_at, tries) VALUES ($1, $2, $3, now(), now() + make_interval(mins => $4::int), 0)
       ON CONFLICT (person_id) DO UPDATE SET email = EXCLUDED.email, code_hash = EXCLUDED.code_hash, sent_at = now(), expires_at = EXCLUDED.expires_at, tries = 0
         WHERE crew_sign_in_codes.sent_at < now() - make_interval(secs => $5::int)
       RETURNING person_id`,
      [person.id, person.email, hash, CODE_MINUTES, RESEND_SECONDS]
    )
    if (!rows.length) return
    await note(person.id, 'sent')
    void sendFromMailbox(
      app,
      mailbox(),
      person.email,
      `Your Session Hire code: ${code}`,
      `Hi ${person.name.split(' ')[0]},\n\nYour code to sign in to your Session Hire page is:\n\n${code}\n\nIt works for ${CODE_MINUTES} minutes. Don't give it to anyone: we'll never ask you for it. If you didn't ask for it, you can ignore this email, and nobody can sign in without the code.\n\nSession Hire`
    )
      // Not sent: the code goes, so pressing Send again needn't wait out the minute.
      .then((sent) => (sent ? undefined : db.query('DELETE FROM crew_sign_in_codes WHERE person_id = $1 AND code_hash = $2', [person.id, hash])))
      .catch((err) => app.log.warn({ err }, "A freelancer's sign-in code could not be sent"))
  }

  app.post('/signin', { config: { rateLimit: SIGN_IN_LIMIT } }, async (req: FormReq, reply) => {
    if (!(await signsInCrew(db.reads))) return signInPage(reply, 'off')
    if (fromElsewhere(req)) return signInPage(reply, 'ask', { code: 403 })
    // Signed in already: a swipe back in the phone app can ask for this form again, and no second code should go (ADR 0315).
    if ((await crewSignInFor(db, req)) === 'in') return reply.header('cache-control', 'no-store').redirect(`/f/${OWN_PAGE_TOKEN}`, 303)
    const typed = String(req.body?.get?.('who') ?? '').slice(0, 200)
    const email = readEmail(typed)
    if (!email) return signInPage(reply, 'not-read', { who: typed, code: 422 })
    if ((await wrongToday()).all >= WRONG_A_DAY_ALL) return signInPage(reply, 'paused', { code: 503 })
    // Asked before anyone is looked up, so what it says is about the mailbox and never about them.
    const sender = await mailbox()
      ?.sender()
      .catch(() => undefined)
    if (!sender?.ok) return signInPage(reply, 'not-sent', { who: typed, code: 503 })
    const person = await whose(db.reads, email)
    if (person) await sendCode(person)
    // The same answer whoever it is, so the page tells nobody who works here.
    return signInPage(reply, 'sent', { who: typed })
  })

  app.post('/signin/code', { config: { rateLimit: SIGN_IN_LIMIT } }, async (req: FormReq, reply) => {
    if (!(await signsInCrew(db.reads))) return signInPage(reply, 'off')
    if (fromElsewhere(req)) return signInPage(reply, 'ask', { code: 403 })
    // Signed in already: a swipe back in the phone app can ask for this form again, and no second code should go (ADR 0315).
    if ((await crewSignInFor(db, req)) === 'in') return reply.header('cache-control', 'no-store').redirect(`/f/${OWN_PAGE_TOKEN}`, 303)
    const typed = String(req.body?.get?.('who') ?? '').slice(0, 200)
    const code = String(req.body?.get?.('code') ?? '').slice(0, 40).replace(/\D/g, '')
    const email = readEmail(typed)
    if (!email) return signInPage(reply, 'ask')
    const wrong = () => signInPage(reply, 'wrong', { who: typed, code: 422 })
    if ((await wrongToday()).all >= WRONG_A_DAY_ALL) return signInPage(reply, 'paused', { code: 503 })
    // One address's wrong codes stop that address first (ADR 0388). Counted here, before anything is looked at, and given
    // back unless the code turns out wrong, so codes sent together from one address are counted one by one.
    const from = clientAddress(req)
    const wait = wrongFrom.wait(from)
    if (wait) return signInPage(reply.header('retry-after', wait), 'stopped-here', { code: 429 })
    wrongFrom.add(from)
    let noted = false
    try {
      const person = await whose(db.reads, email)
      if (!person || code.length !== 6 || (await wrongToday(person.id)).theirs >= WRONG_A_DAY) return wrong()
      // The try is counted before it's looked at, so guesses sent all at once are counted one by one.
      const { rows } = await db.query<{ code_hash: string }>(
        `UPDATE crew_sign_in_codes SET tries = tries + 1 WHERE person_id = $1 AND tries < $2 AND expires_at > now() RETURNING code_hash`,
        [person.id, CODE_TRIES]
      )
      if (!rows.length) return wrong()
      const hash = sha(`${person.id}:${code}`)
      // Taken as it's used, so it signs one browser in.
      const { rows: used } = await db.query<{ email: string }>(`DELETE FROM crew_sign_in_codes WHERE person_id = $1 AND code_hash = $2 RETURNING email`, [person.id, hash])
      if (!used.length) {
        await note(person.id, 'wrong')
        noted = true
        const { theirs, all } = await wrongToday(person.id)
        if (theirs === WRONG_A_DAY) app.log.warn({ person: person.id }, "A freelancer's sign-in is locked for a day after too many wrong codes")
        if (all === WRONG_A_DAY_ALL) app.log.warn("Freelancers' sign-in is paused for a day after too many wrong codes")
        return wrong()
      }
      const secret = randomBytes(32).toString('base64url')
      await db.query('DELETE FROM crew_sessions WHERE expires_at < now()')
      await db.query('DELETE FROM push_devices WHERE crew_session IS NOT NULL AND crew_session NOT IN (SELECT id FROM crew_sessions)')
      await db.query(`INSERT INTO crew_sessions (id, person_id, email, device, expires_at) VALUES ($1, $2, $3, $4, now() + make_interval(days => $5::int))`, [
        sha(secret),
        person.id,
        used[0]!.email,
        (describeDevice(req.headers['user-agent']) ?? '').slice(0, 200),
        SIGN_IN_DAYS,
      ])
      setCookie(req, reply, COOKIE, secret, { maxAge: SIGN_IN_DAYS * 86_400 })
      return reply.header('cache-control', 'no-store').redirect(`/f/${OWN_PAGE_TOKEN}`, 303)
    } finally {
      if (!noted) wrongFrom.back(from)
    }
  })

  app.post('/signin/out', async (req, reply) => {
    const secret = readCookie(req, COOKIE)
    if (secret) {
      await db.query('DELETE FROM crew_sessions WHERE id = $1', [sha(secret)])
      await forgetPhones(db, { session: sha(secret) })
      // A live card on that phone goes with it (ADR 0346).
      void app.dayCards.kick()
    }
    clearCookie(req, reply, COOKIE)
    return reply.header('cache-control', 'no-store').redirect('/signin?out=1', 303)
  })
}

/** For the office, on a freelancer's page: where they're signed in, and signing them out of all of it. */
export function registerCrewSignIns(app: FastifyInstance, db: Db) {
  app.get<{ Params: { id: string } }>('/api/people/:id/crew-sign-ins', { config: { needs: 'crew' } }, async (req, reply): Promise<CrewSignIns> => {
    reply.header('cache-control', 'no-store')
    const { rows } = await db.reads.query<{ device: string; created_at: Date; last_seen_at: Date }>(
      `SELECT s.device, s.created_at, s.last_seen_at FROM crew_sessions s JOIN people p ON p.id = s.person_id
        WHERE s.person_id = $1 AND s.expires_at > now() AND p.kind = 'freelancer' AND NOT p.archived AND (lower(trim(p.email)) = s.email OR p.other_emails ? s.email)
        ORDER BY s.last_seen_at DESC, s.id`,
      [req.params.id.slice(0, 64)]
    )
    return { devices: rows.map((r) => ({ device: r.device, since: new Date(r.created_at).toISOString(), lastUsed: new Date(r.last_seen_at).toISOString() })) }
  })

  app.post<{ Params: { id: string } }>('/api/people/:id/crew-sign-out', { config: { needs: 'crew' } }, async (req, reply) => {
    const person = await getPerson(db.reads, req.params.id.slice(0, 64))
    if (!person) return reply.code(404).send({ error: 'That person is no longer on the Crew tab.' })
    const ended = await serverChange(
      db,
      { name: SIGNED_OUT_EVERYWHERE_ACTION, args: { personId: person.id }, userId: req.user?.id, device: describeDevice(req.headers['user-agent']) },
      async (ctx) => {
        const n = await endCrewSignIns(ctx.tx, person.id)
        await ctx.tx.query(`UPDATE mutations SET args = $2 WHERE id = $1`, [ctx.mutationId, JSON.stringify({ personId: person.id, count: n })])
        return n
      }
    )
    return { ended }
  })
}
