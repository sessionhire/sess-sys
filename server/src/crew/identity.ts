import { hasIdentityDetails, irishToday, maskIdentityDetails, NO_IDENTITY_DETAILS, readIdentityDetails, type IdentityDetails, type IdentityDetailsShown } from '@sh/shared'
import type { FastifyInstance, FastifyReply } from 'fastify'
import type { Db, Queryable } from '../db.ts'
import { describeDevice } from '../devices.ts'
import { IDENTITY_DETAILS_ACTION, IDENTITY_SEEN_ACTION } from '../history-words.ts'
import { serverChange } from '../kernel.ts'
import { changedSince, ChangedSince, IDENTITY_BOUND, openRecordWithKeys, sealRecord, type PaymentKeys } from './payment.ts'
import { getPerson } from './store.ts'

/**
 * Someone's date of birth and passport number (ADR 0228), kept as their payment details are (ADR 0193): locked with the
 * same key, never in the change feed, read by directors and the office, masked until a director asks for them in full,
 * which the history records. They go when the person is archived, combined into someone with their own, erased, or not
 * booked or asked for in a year (keeping.ts).
 */

export const sealIdentity = (secret: string, d: IdentityDetails) => sealRecord(secret, IDENTITY_BOUND, d)

export function openIdentityWithKeys(keys: PaymentKeys, sealed: string): { details: IdentityDetails; old: boolean } | undefined {
  const opened = openRecordWithKeys(keys, IDENTITY_BOUND, sealed)
  return opened && { details: { ...NO_IDENTITY_DETAILS, ...(opened.record as Partial<IdentityDetails>) }, old: opened.old }
}

/** Keeps someone's, or takes them off when there are none: in the same change as whatever gave them. */
export async function keepIdentity(tx: Queryable, personId: string, sealed: string | null, by: string) {
  if (!sealed) return void (await tx.query('DELETE FROM identity_details WHERE person_id = $1', [personId]))
  await tx.query(
    `INSERT INTO identity_details (person_id, sealed, changed_at, changed_by) VALUES ($1, $2, now(), $3)
     ON CONFLICT (person_id) DO UPDATE SET sealed = EXCLUDED.sealed, changed_at = now(), changed_by = EXCLUDED.changed_by`,
    [personId, sealed, by]
  )
}

const CANT_KEEP = "Passport numbers and dates of birth can't be kept on this copy of the app yet: it needs PAYMENT_DETAILS_KEY in the server's settings."

export function registerIdentityRoutes(app: FastifyInstance, db: Db, opts: { keys: PaymentKeys }) {
  const noStore = (reply: FastifyReply) => reply.header('cache-control', 'no-store')
  const id = (s: string) => s.slice(0, 64)

  app.get<{ Params: { id: string }; Querystring: { full?: string } }>(
    '/api/people/:id/identity',
    { config: { needs: 'money' } },
    async (req, reply): Promise<IdentityDetailsShown | void> => {
      noStore(reply)
      const personId = id(req.params.id)
      if (!(await getPerson(db.reads, personId))) return reply.code(404).send({ error: 'That person is no longer on the Crew tab.' })
      const { rows } = await db.reads.query<{ sealed: string; changed_at: Date; changed_by: string }>('SELECT sealed, changed_at, changed_by FROM identity_details WHERE person_id = $1', [personId])
      const row = rows[0]
      if (!row) return { kept: false, details: NO_IDENTITY_DETAILS, full: false }
      const opened = openIdentityWithKeys(opts.keys, row.sealed)
      if (!opened && !opts.keys.current) return reply.code(503).send({ error: CANT_KEEP })
      if (!opened) return reply.code(500).send({ error: "These can't be unlocked: the server's key has changed since they were given. Ask for them again." })
      if (opened.old && opts.keys.current)
        await db.query('UPDATE identity_details SET sealed = $2 WHERE person_id = $1 AND sealed = $3', [personId, sealIdentity(opts.keys.current, opened.details), row.sealed])
      const full = req.query.full === '1'
      // In full only for a director, as payment details are; with roles off, anyone signed in is one.
      if (full && req.role && req.role !== 'director') return reply.code(403).send({ error: 'Only a director can see these in full.' })
      if (full) await serverChange(db, { name: IDENTITY_SEEN_ACTION, args: { personId }, userId: req.user?.id, device: describeDevice(req.headers['user-agent']) }, async () => {})
      return { kept: true, details: full ? opened.details : maskIdentityDetails(opened.details), full, changedAt: row.changed_at.toISOString(), changedBy: row.changed_by }
    }
  )

  app.put<{ Params: { id: string } }>('/api/people/:id/identity', { config: { needs: 'money' } }, async (req, reply): Promise<IdentityDetailsShown | void> => {
    noStore(reply)
    const key = opts.keys.current
    if (!key) return reply.code(503).send({ error: CANT_KEEP })
    const personId = id(req.params.id)
    if (!(await getPerson(db.reads, personId))) return reply.code(404).send({ error: 'That person is no longer on the Crew tab.' })
    const body = (req.body ?? {}) as Record<string, unknown>
    const typed = { dateOfBirth: typeof body.dateOfBirth === 'string' ? body.dateOfBirth.slice(0, 40) : '', passport: typeof body.passport === 'string' ? body.passport.slice(0, 40) : '' }
    const read = readIdentityDetails(typed, irishToday())
    if (!read.ok) return reply.code(422).send({ error: Object.values(read.errors)[0], errors: read.errors })
    const gone = !hasIdentityDetails(read.details)
    if (gone && req.role && req.role !== 'director') return reply.code(403).send({ error: 'Only a director can take these off.' })
    const by = req.user?.name ?? 'The office'
    try {
      await serverChange(db, { name: IDENTITY_DETAILS_ACTION, args: { personId, ...(gone ? { gone: true } : {}) }, userId: req.user?.id, device: describeDevice(req.headers['user-agent']) }, async (ctx) => {
        await changedSince(ctx.tx, 'identity_details', personId, body.was)
        await keepIdentity(ctx.tx, personId, gone ? null : sealIdentity(key, read.details), by)
      })
    } catch (err) {
      if (err instanceof ChangedSince) return reply.code(409).send({ error: err.message, changedAt: err.changedAt })
      throw err
    }
    if (gone) return { kept: false, details: NO_IDENTITY_DETAILS, full: false }
    return { kept: true, details: maskIdentityDetails(read.details), full: false, changedAt: new Date().toISOString(), changedBy: by }
  })
}
