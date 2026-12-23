import { venueLabel, type Client, type Phase, type Project, type Venue } from '@sh/shared'
import type { Queryable } from '../db.ts'

/** Reading job rows back as the records devices see. */

const CLIENT = `id, name, contacts, notes, address, payment_terms`
const VENUE = `id, name, address, notes, lat, lng, contact`
/**
 * How long the job's quote holds (ADR 0194), from its newest version sent that's still in the app: with the client, the day
 * its prices run to and the day its kit is held to, twice as far; turned down, or only ever sent and taken back, an empty
 * hold that holds nothing; said yes to, or never sent, none. Worked out each time it's read, so it's never out of step
 * with the quotes: whatever changes a quote's standing sends the job again (finance/handlers.ts, `jobAgain`).
 */
const QUOTE_HOLD = `(SELECT CASE
    WHEN q.deleted_at IS NULL AND q.status = 'sent' AND q.sent_on IS NOT NULL
      THEN jsonb_build_object('validUntil', (q.sent_on + q.valid_days)::text, 'heldUntil', (q.sent_on + 2 * q.valid_days)::text)
    WHEN q.deleted_at IS NULL AND q.status = 'accepted' THEN NULL
    ELSE '{}'::jsonb END
   FROM quotes q WHERE q.project_id = projects.id AND q.status <> 'draft'
  ORDER BY (q.deleted_at IS NULL) DESC, q.version DESC LIMIT 1) AS quote_hold`
const PROJECT = `id, name, client_id, venue_id, status, kind, notes, office_notes, source_calendar, prep_days, return_days, hire, cabled, made_on::text AS made_on, ${QUOTE_HOLD}`
const PHASE = `id, project_id, name, start_day::text, end_day::text, venue_id, notes, contact_id, local_crew`

type Row = Record<string, any>

export const toClient = (r: Row): Client => ({
  id: r.id,
  name: r.name,
  contacts: r.contacts,
  notes: r.notes,
  // Only once set, so a device or a test that knows nothing of it sees the client as before.
  ...(r.address ? { address: r.address } : {}),
  ...(r.payment_terms ? { paymentTerms: r.payment_terms === 'before' ? 'before' : Number(r.payment_terms) } : {}),
})
/** Payment terms as the column keeps them (ADR 0119). */
export const paymentTermsColumn = (t: Client['paymentTerms']) => (t === null || t === undefined ? null : String(t))
export const toVenue = (r: Row): Venue => ({
  id: r.id,
  name: r.name,
  address: r.address,
  notes: r.notes,
  pin: r.lat === null || r.lat === undefined ? null : { lat: Number(r.lat), lng: Number(r.lng) },
  // Only once set, as a client's address.
  ...(r.contact ? { contact: r.contact } : {}),
})
export const toProject = (r: Row): Project => ({
  id: r.id,
  name: r.name,
  clientId: r.client_id,
  venueId: r.venue_id,
  status: r.status,
  kind: r.kind ?? 'gig',
  notes: r.notes,
  // Only once there are some (ADR 0151), as a client's address: a job with none reads as it did before.
  ...(r.office_notes ? { officeNotes: r.office_notes } : {}),
  prepDays: r.prep_days,
  returnDays: r.return_days,
  ...(r.source_calendar ? { sourceCalendar: r.source_calendar } : {}),
  // Only on a dry hire that has one (ADR 0183), so other jobs read as before.
  ...(r.hire ? { hire: r.hire } : {}),
  // Only where the office has a way of its own for a screen (ADR 0217), so other jobs read as before.
  ...(r.cabled?.length ? { cabled: r.cabled } : {}),
  // Only on a job with a quote sent (ADR 0194), so others read as before.
  ...(r.quote_hold ? { quoteHold: r.quote_hold } : {}),
  // Not on a job from before it was kept (ADR 0306).
  ...(r.made_on ? { madeOn: r.made_on } : {}),
})
export const toPhase = (r: Row): Phase => ({
  id: r.id,
  projectId: r.project_id,
  name: r.name,
  start: r.start_day,
  end: r.end_day,
  venueId: r.venue_id,
  notes: r.notes,
  contactId: r.contact_id ?? null,
  localCrew: r.local_crew ?? 0,
})

export async function getClient(q: Queryable, id: string) {
  const { rows } = await q.query(`SELECT ${CLIENT} FROM clients WHERE id = $1`, [id])
  return rows[0] ? toClient(rows[0]) : undefined
}
export async function getVenue(q: Queryable, id: string) {
  const { rows } = await q.query(`SELECT ${VENUE} FROM venues WHERE id = $1`, [id])
  return rows[0] ? toVenue(rows[0]) : undefined
}
/** Several venues at once, in the order asked for. */
export async function getVenues(q: Queryable, ids: readonly string[]) {
  if (ids.length === 0) return []
  const { rows } = await q.query(`SELECT ${VENUE} FROM venues WHERE id = ANY($1::text[])`, [ids])
  return sortByIds(rows.map(toVenue), ids)
}
export async function getProject(q: Queryable, id: string, lock = false) {
  const { rows } = await q.query(`SELECT ${PROJECT} FROM projects WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id])
  return rows[0] ? toProject(rows[0]) : undefined
}
/** Several jobs at once, in the order asked for; ones that don't exist are left out. */
export async function getProjects(q: Queryable, ids: readonly string[]) {
  if (ids.length === 0) return []
  const { rows } = await q.query(`SELECT ${PROJECT} FROM projects WHERE id = ANY($1::text[])`, [ids])
  return sortByIds(rows.map(toProject), ids)
}
export async function getPhase(q: Queryable, id: string) {
  const { rows } = await q.query(`SELECT ${PHASE} FROM phases WHERE id = $1`, [id])
  return rows[0] ? toPhase(rows[0]) : undefined
}

/** Several phases at once, in the order asked for. */
export async function getPhases(q: Queryable, ids: readonly string[]) {
  if (ids.length === 0) return []
  const { rows } = await q.query(`SELECT ${PHASE} FROM phases WHERE id = ANY($1::text[])`, [ids])
  return sortByIds(rows.map(toPhase), ids)
}

/** Rows back in the order their ids were asked for. */
export function sortByIds<T extends { id: string }>(rows: T[], ids: readonly string[]): T[] {
  const at = new Map(ids.map((id, i) => [id, i]))
  return rows.sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0))
}

/**
 * The names a crew call carries for its job (ADR 0007): the job's name, the
 * phase's when it is for one, and the venue's (the phase's own, or else the
 * job's) when there is one. Undefined fields are left as the call has them.
 */
export async function namesForCall(q: Queryable, projectId: string, phaseId: string | null) {
  const { rows } = await q.query<Row>(
    `SELECT p.name AS project, ph.name AS phase, v.name AS venue_name, v.address AS venue_address
       FROM projects p
       LEFT JOIN phases ph ON ph.id = $2 AND ph.project_id = p.id
       LEFT JOIN venues v ON v.id = coalesce(ph.venue_id, p.venue_id)
      WHERE p.id = $1`,
    [projectId, phaseId]
  )
  const r = rows[0]
  if (!r) return undefined
  return {
    project: r.project as string,
    phase: phaseId && r.phase !== null ? (r.phase as string) : undefined,
    venue: r.venue_name !== null ? venueLabel({ name: r.venue_name, address: r.venue_address }) : undefined,
  }
}
