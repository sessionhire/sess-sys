import { APPLICANT_EMAIL_NEWS_DAYS, APPLICATIONS_MOST, AV_ROLES, hasPaymentDetails, newId, NO_PAYMENT_DETAILS, quotedCrewRole, readApplyForm, rolesInUse, type ApplicantEmailNotGone, type Application, type ApplyForm } from '@sh/shared'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Queryable } from '../db.ts'
import type { FastifyInstance, FastifyReply } from 'fastify'
import type { Db } from '../db.ts'
import { APPLICATION_IN_ACTION } from '../history-words.ts'
import { emit, serverChange } from '../kernel.ts'
import { clientAddress, Knocks, SIGN_IN_LIMIT, tooMany } from '../http.ts'
import { officeFor } from '../office/store.ts'
import { renderJoin, type JoinState } from './page.ts'
import { openPayment, sealPayment } from '../crew/payment.ts'
import { asksPpsn, emailsApplicants, getApplication, takesApplications } from './store.ts'

/**
 * The public Apply page (ADR 0190), at /join: no sign-in and no link, so anyone can open it, which is why it keeps out
 * what isn't a person. A field no person sees that a bot fills, a form sent back faster than anyone could fill it, a
 * limit on how often one address can send, and a ceiling on how many can wait at once. A bot caught is shown the same
 * thank-you page as a person, so it learns nothing. One email is one application: sent again, the newer replaces it.
 */

/** Fewer seconds than this between opening the page and sending it is a bot: nobody types ten fields that fast. */
export const FASTEST_SECONDS = 4
/**
 * How many one address can send in an hour: plenty for a family sharing wifi, too few to fill the list. Counted by the
 * route itself (ADR 0388): only a form that was kept, or caught as a bot's, counts, so fixing a field costs nothing, and
 * the one too many gets the form back as typed with how long to wait.
 */
export const JOIN_LIMIT = { max: 10, timeWindow: 60 * 60_000 }
/** How long a page stays good to send from. One left open longer is drawn again as typed, to be sent once more. */
export const OPEN_FOR_HOURS = 24
export const OPEN_TOO_LONG = 'This page had been open a while, so we’ve started it again with what you typed. Check it over and press Send once more.'

const field = (b: URLSearchParams | undefined, name: string, max: number) => String(b?.get?.(name) ?? '').slice(0, max)

export function registerJoin(app: FastifyInstance, db: Db, opts: { now?: () => number; onChange?: () => void; paymentKey?: string } = {}) {
  const now = opts.now ?? (() => Date.now())
  /**
   * The time a page was opened goes out with the server's mark on it and is read back only with that mark (ADR 0388), so
   * the time the form took is the server's own reckoning. The key is made as the server starts: a page opened before a
   * restart is one left open too long, and is drawn again as typed.
   */
  const key = randomBytes(32)
  const mark = (at: string) => createHmac('sha256', key).update(at).digest('base64url')
  const stamp = (at: number) => `${Math.round(at)}.${mark(String(Math.round(at)))}`
  const opened = (t: string): number | undefined => {
    const [at = '', sig = ''] = t.split('.')
    const want = Buffer.from(mark(at))
    const got = Buffer.from(sig)
    if (!/^\d{1,16}$/.test(at) || got.length !== want.length || !timingSafeEqual(got, want)) return undefined
    const time = Number(at)
    return time <= now() && now() - time <= OPEN_FOR_HOURS * 3_600_000 ? time : undefined
  }
  const sends = new Knocks(JOIN_LIMIT.max, JOIN_LIMIT.timeWindow, now)

  /**
   * The emails to people who applied that haven't gone, lately (user flows of 24 November 2026, gap 7), for Crew ›
   * Applications to say so: given up on, or still waiting on the mailbox. Never an address: those are cleared.
   */
  app.get('/api/applications/emails', { config: { needs: 'crew' } }, async (_req, reply): Promise<{ notGone: ApplicantEmailNotGone[] }> => {
    reply.header('cache-control', 'no-store')
    const { rows } = await db.reads.query<{ id: string; kind: 'taken' | 'declined'; state: string; problem: string | null; made_at: Date; person_id: string | null; name: string | null }>(
      `SELECT e.id, e.kind, e.state, e.problem, e.made_at, p.id AS person_id, p.name
         FROM applicant_emails e LEFT JOIN people p ON p.id = e.person_id AND NOT p.archived
        WHERE (e.state = 'failed' OR (e.state = 'queued' AND e.tries > 0)) AND e.made_at > now() - make_interval(days => $1::int)
        ORDER BY e.made_at DESC LIMIT 50`,
      [APPLICANT_EMAIL_NEWS_DAYS]
    )
    return {
      notGone: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        state: r.state === 'failed' ? 'failed' : 'waiting',
        person: r.person_id && r.name ? { id: r.person_id, name: r.name } : null,
        problem: r.problem ?? 'It didn’t go.',
        madeAt: new Date(r.made_at).toISOString(),
      })),
    }
  })
  const noStore = (reply: FastifyReply) => reply.header('cache-control', 'no-store').header('x-robots-tag', 'noindex')
  const page = async (reply: FastifyReply, state: JoinState, more: Omit<Parameters<typeof renderJoin>[0], 'state' | 'office'> = {}, code = 200) =>
    noStore(reply)
      .code(code)
      .type('text/html')
      .send(renderJoin({ state, office: await officeFor(db.reads), issued: stamp(now()), roles: state === 'ask' ? await rolesForApplicants(db.reads) : [], payment: !!opts.paymentKey, ppsn: await asksPpsn(db.reads), emails: await emailsApplicants(db.reads), ...more }))

  app.get('/join', async (_req, reply) => page(reply, (await takesApplications(db.reads)) ? 'ask' : 'off'))

  app.post<{ Body: URLSearchParams }>('/join', { config: { rateLimit: SIGN_IN_LIMIT } }, async (req, reply) => {
    if (!(await takesApplications(db.reads))) return page(reply, 'off')
    const b = req.body
    const from = clientAddress(req)
    const t = field(b, 't', 80)
    const issued = opened(t)
    // A bot: the hidden field filled, or sent back sooner than a person could. Shown the thanks a person gets, and counted.
    if (field(b, 'website', 200).trim() || (issued !== undefined && now() - issued < FASTEST_SECONDS * 1000)) {
      sends.add(from)
      return page(reply, 'thanks')
    }
    const ppsn = await asksPpsn(db.reads)
    const typed: ApplyForm = {
      firstName: field(b, 'firstName', 200),
      lastName: field(b, 'lastName', 200),
      email: field(b, 'email', 300),
      phone: field(b, 'phone', 60),
      country: field(b, 'country', 6),
      skills: field(b, 'skills', 700),
      rate: field(b, 'rate', 20),
      tradesAs: field(b, 'tradesAs', 20),
      basedIn: field(b, 'basedIn', 200),
      about: field(b, 'about', 4000),
      // Asked only while the server can lock them (ADR 0193): without its key, none are read.
      // A PPS number only where the company uses them with Revenue (ADR 0193).
      ppsn: opts.paymentKey && ppsn ? field(b, 'ppsn', 40) : '',
      vatNumber: opts.paymentKey ? field(b, 'vatNumber', 40) : '',
      accountName: opts.paymentKey ? field(b, 'accountName', 200) : '',
      iban: opts.paymentKey ? field(b, 'iban', 60) : '',
      bic: opts.paymentKey ? field(b, 'bic', 30) : '',
      agree: field(b, 'agree', 10) === 'yes',
    }
    // No time from a page of ours, or one from long ago: drawn again as typed, to be sent once more. Its new time is
    // already old enough, so pressing Send straight away isn't taken for a bot; nothing of theirs is lost either way.
    if (issued === undefined) return page(reply, 'ask', { typed, said: OPEN_TOO_LONG, issued: stamp(now() - FASTEST_SECONDS * 1000) }, 422)
    // One too many from here this hour: the form as typed, and how long the wait really is.
    const wait = sends.wait(from)
    if (wait) return page(reply.header('retry-after', wait), 'ask', { typed, said: tooMany(wait), issued: t }, 429)
    const read = readApplyForm(typed)
    // Drawn again with what they typed, and the time it was first opened, so fixing a field isn't taken for a bot.
    if (!read.ok) return page(reply, 'ask', { typed, errors: read.errors, issued: t }, 422)
    const a = read.application
    // One email is one application: the id of the one already in, if there is one, which this replaces.
    const { rows: was } = await db.reads.query<{ id: string; payment_sealed: string | null; phone: string }>('SELECT id, payment_sealed, phone FROM applications WHERE lower(email) = $1', [a.email])
    const again = was[0]?.id
    if (!again) {
      const { rows } = await db.reads.query<{ n: string }>('SELECT count(*) AS n FROM applications')
      if (Number(rows[0]?.n ?? 0) >= APPLICATIONS_MOST) return page(reply, 'full')
    }
    const id = again ?? newId()
    // Payment details locked before they're kept (ADR 0193), and never in what devices are sent.
    const sealed = opts.paymentKey && hasPaymentDetails(read.payment) ? sealPayment(opts.paymentKey, read.payment) : null
    // Sent again with other payment details than the ones it replaces (user flows of 24 November 2026, gap 9): only the
    // email has to match for one to replace another, so the card says so and the office rings before paying. Ones that
    // can't be unlocked to compare count as different, and none is a value like any other (ADR 0360): details added to
    // one that had none, or taken off one that had some, are a change too.
    const before = !was[0]?.payment_sealed ? NO_PAYMENT_DETAILS : opts.paymentKey ? openPayment(opts.paymentKey, was[0].payment_sealed) : undefined
    const differs = !!again && (!before || (['ppsn', 'vatNumber', 'accountName', 'iban', 'bic'] as const).some((f) => (before[f] ?? '') !== (read.payment[f] ?? '')))
    // The mobile too (ADR 0360): the card then says the number on it may not be the one to ring.
    const digits = (s: string) => s.replace(/\D/g, '')
    const phoneDiffers = !!again && digits(was[0]!.phone ?? '') !== digits(a.phone)
    await keepApplication(db, a, id, !!again, sealed, differs, phoneDiffers)
    sends.add(from)
    // The office's devices hear of it at once.
    opts.onChange?.()
    return reply.redirect('/join/thanks', 303)
  })

  app.get('/join/thanks', async (_req, reply) => page(reply, 'thanks'))
}

/**
 * An application kept, or the one with its email replaced: in the history as the server's own change, by nobody signed
 * in, with only the id kept there.
 */
export async function keepApplication(
  db: Db,
  a: Omit<Application, 'id' | 'appliedAt'>,
  id: string,
  again = false,
  paymentSealed: string | null = null,
  paymentDiffers = false,
  phoneDiffers = false
) {
  await serverChange(db, { name: APPLICATION_IN_ACTION, args: { id, ...(again ? { again: true } : {}) } }, async (ctx) => {
    const { rows } = await ctx.tx.query<{ id: string }>(
      `INSERT INTO applications (id, first_name, last_name, email, phone, department, skills, day_rate_cents, trades_as, based_in, about, payment_sealed, applied_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now())
       ON CONFLICT (lower(email)) DO UPDATE SET first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name, email = EXCLUDED.email, phone = EXCLUDED.phone,
         department = EXCLUDED.department, skills = EXCLUDED.skills, day_rate_cents = EXCLUDED.day_rate_cents, trades_as = EXCLUDED.trades_as,
         based_in = EXCLUDED.based_in, about = EXCLUDED.about, payment_sealed = EXCLUDED.payment_sealed, applied_at = now(),
         first_applied_at = COALESCE(applications.first_applied_at, applications.applied_at), payment_changed = applications.payment_changed OR $13,
         phone_changed = applications.phone_changed OR $14
       RETURNING id`,
      [id, a.firstName, a.lastName, a.email, a.phone, a.department, JSON.stringify(a.skills), a.dayRateCents, a.tradesAs, a.basedIn, a.about, paymentSealed, paymentDiffers, phoneDiffers]
    )
    const got = await getApplication(ctx.tx, rows[0]!.id)
    if (got) await emit(ctx, 'application', got.id, got)
  })
}

/**
 * The roles the Apply page offers as someone types (Colly, 23 November 2026): those on the price list, the crew lines
 * quoted most in Current RMS (quotedCrewRole keeps a person's work and leaves out travel, delivery and fees), then the
 * trade's usual ones (AV_ROLES), each spelt once, as the office spells it. Names only: no rate, and no person's name.
 */
export async function rolesForApplicants(q: Queryable): Promise<string[]> {
  const priced = (await q.query<{ role: string }>('SELECT role FROM role_prices')).rows.map((r) => r.role)
  const quoted = (
    await q.query<{ name: string }>(
      `SELECT name FROM rms_lines WHERE (lower(transaction_type) = 'service' OR lower(item_type) = 'service') AND name <> ''
       GROUP BY name ORDER BY count(*) DESC, name LIMIT 300`
    )
  ).rows
    .map((r) => quotedCrewRole(r.name))
    .filter((r): r is string => !!r)
    .slice(0, 40)
  return rolesInUse({ priced: [...priced, ...quoted], standard: AV_ROLES })
    .map((r) => r.name)
    .slice(0, 150)
}
