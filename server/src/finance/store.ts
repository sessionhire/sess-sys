import { tidyNeeds, tidyGradeRates } from '@sh/shared'
import { DEFAULT_CREW_PER_CAR, QUOTE_SETTINGS_ID, type ClientDiscount, type CostPaid, type DamageCharge, type DamageStatement, type Department, type JobBilling, type Package, type PackageItem, type ProductPrice, type Quote, type QuoteEmail, type QuoteSettings, type RateRule, type RolePrice } from '@sh/shared'
import { randomBytes } from 'node:crypto'
import type { Queryable } from '../db.ts'

/** Reading money's records back as the entities devices see (ADR 0042). */

type Row = Record<string, any>

const QUOTE = `id, project_id, version, status, lines, discount_pct, notes, made_at, saved_at,
  sent_on::text AS sent_on, answered_on::text AS answered_on, invoiced_on::text AS invoiced_on, invoice_ref, paid_on::text AS paid_on, number, valid_days, deposit_pct, agreed_cents, meals_provided, accommodation_provided, delivery_by, delivery_cents, delivery_trips, delivery_each_day, client_shows, travel_km, declined_why, declined_note,
  accept_token, accepted_name, accepted_at, accepted_ref, changes_name, changes_at, changes_note, changes_earlier, for_name, for_job, stands_for, stands_at,
  (SELECT u.name FROM users u WHERE u.id = quotes.stands_by) AS stands_by,
  (SELECT p.about FROM quote_pictures p WHERE p.quote_id = quotes.id) AS picture`

const toQuote = (r: Row): Quote => ({
  id: r.id,
  projectId: r.project_id,
  version: r.version,
  status: r.status,
  lines: r.lines,
  discountPct: Number(r.discount_pct),
  notes: r.notes,
  madeAt: new Date(r.made_at).toISOString(),
  savedAt: new Date(r.saved_at).toISOString(),
  sentOn: r.sent_on,
  answeredOn: r.answered_on,
  invoicedOn: r.invoiced_on,
  invoiceRef: r.invoice_ref,
  paidOn: r.paid_on,
  number: r.number ?? null,
  validDays: r.valid_days,
  depositPct: r.deposit_pct ?? null,
  agreedCents: r.agreed_cents === null || r.agreed_cents === undefined ? null : Number(r.agreed_cents),
  mealsProvided: r.meals_provided,
  travelKm: r.travel_km ?? null,
  // The crew's accommodation (ADR 0156), only once the job puts them up, so a device or a test that knows nothing of it sees the quote as before.
  ...(r.accommodation_provided ? { accommodationProvided: true } : {}),
  // Delivery and collection (ADR 0201), only once the office has picked, likewise.
  ...(r.delivery_by ? { deliveryBy: r.delivery_by } : {}),
  ...(r.delivery_cents !== null && r.delivery_cents !== undefined ? { deliveryCents: r.delivery_cents } : {}),
  ...(r.delivery_trips ? { deliveryTrips: r.delivery_trips } : {}),
  ...(r.delivery_each_day ? { deliveryEachDay: true } : {}),
  // What the client is shown (ADR 0295), only once chosen: a version from before it went with everything.
  ...(r.client_shows ? { clientShows: r.client_shows } : {}),
  declinedWhy: r.declined_why ?? null,
  declinedNote: r.declined_note ?? '',
  // Who it's for (ADR 0128), only once set, so a device or a test that knows nothing of it sees the quote as before.
  ...(r.for_name ? { forName: r.for_name } : {}),
  // The client's link and their online yes (ADR 0121), only once there is one, so a device or a test that knows nothing of them sees the quote as before.
  ...(r.accept_token ? { acceptToken: r.accept_token } : {}),
  ...(r.accepted_name ? { acceptedOnline: { name: r.accepted_name, at: new Date(r.accepted_at).toISOString(), ...(r.accepted_ref ? { ref: r.accepted_ref } : {}) } } : {}),
  ...(r.changes_name
    ? { changesAsked: { name: r.changes_name, at: new Date(r.changes_at).toISOString(), note: r.changes_note ?? '', ...(Array.isArray(r.changes_earlier) && r.changes_earlier.length ? { earlier: r.changes_earlier } : {}) } }
    : {}),
  // Its picture of the screens in the venue (ADR 0326), only where there is one, likewise.
  ...(r.picture ? { picture: r.picture } : {}),
  // The job it's for, and the office's word that it stands though the job has moved (ADR 0307), only once there is one, likewise.
  ...(r.for_job ? { forJob: r.for_job } : {}),
  ...(r.stands_for ? { stands: { for: r.stands_for, at: new Date(r.stands_at).toISOString(), by: r.stands_by ?? null } } : {}),
})

/** The version a client's link opens (ADR 0121), by its key. */
export async function quoteByToken(q: Queryable, token: string): Promise<Quote | undefined> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return undefined
  // A deleted version's link opens nothing (ADR 0135).
  const { rows } = await q.query(`SELECT ${QUOTE} FROM quotes WHERE accept_token = $1 AND deleted_at IS NULL`, [token])
  return rows[0] ? toQuote(rows[0]) : undefined
}

/** A new key for a client's link: 144 random bits, written as a link carries them. */
export const newAcceptToken = () => randomBytes(18).toString('base64url')

/** A version, unless it's been deleted (ADR 0135): then it's as if it weren't there, but to put it back. */
export async function getQuote(q: Queryable, id: string, lock = false, deleted = false): Promise<Quote | undefined> {
  const { rows } = await q.query(`SELECT ${QUOTE} FROM quotes WHERE id = $1${deleted ? '' : ' AND deleted_at IS NULL'}${lock ? ' FOR UPDATE' : ''}`, [id])
  return rows[0] ? toQuote(rows[0]) : undefined
}

/** A quote's picture (ADR 0326), as the JPEG it is. */
export async function getQuotePicture(q: Queryable, quoteId: string): Promise<Buffer | undefined> {
  const { rows } = await q.query<{ jpeg_base64: string }>('SELECT jpeg_base64 FROM quote_pictures WHERE quote_id = $1', [quoteId])
  return rows[0] ? Buffer.from(rows[0].jpeg_base64, 'base64') : undefined
}

/** Whether a version has been deleted (ADR 0135). */
export async function isDeleted(q: Queryable, id: string): Promise<boolean> {
  const { rows } = await q.query('SELECT 1 FROM quotes WHERE id = $1 AND deleted_at IS NOT NULL', [id])
  return rows.length > 0
}

/** A job's versions, newest first, leaving out any deleted. */
export async function quotesOf(q: Queryable, projectId: string): Promise<Quote[]> {
  const { rows } = await q.query(`SELECT ${QUOTE} FROM quotes WHERE project_id = $1 AND deleted_at IS NULL ORDER BY version DESC`, [projectId])
  return rows.map(toQuote)
}

/**
 * A job's highest version and its quote number, counting deleted ones (ADR 0135): a new version is numbered after a
 * deleted one, so putting that back never finds its number taken, and the job keeps its one quote number.
 */
export async function versionsEver(q: Queryable, projectId: string): Promise<{ top: number; number: number | null }> {
  const { rows } = await q.query<{ top: number | null; number: number | null }>('SELECT max(version) AS top, max(number) AS number FROM quotes WHERE project_id = $1', [projectId])
  return { top: Number(rows[0]?.top ?? 0), number: rows[0]?.number ?? null }
}

/** The emails that went with a version (ADR 0101), so they go and come back with it (ADR 0135). */
export async function emailsOf(q: Queryable, quoteId: string): Promise<string[]> {
  const { rows } = await q.query<{ id: string }>('SELECT id FROM quote_emails WHERE quote_id = $1 ORDER BY sent_at', [quoteId])
  return rows.map((r) => r.id)
}

export async function getProductPrice(q: Queryable, modelId: string): Promise<ProductPrice | undefined> {
  const { rows } = await q.query<{ model_id: string; day_cents: number; rate: RateRule | null; from_rms: boolean }>(
    'SELECT model_id, day_cents, rate, from_rms FROM product_prices WHERE model_id = $1',
    [modelId]
  )
  // The rule only once set, and where it came from only for Current RMS (ADR 0132), so a device or a test that knows
  // nothing of either sees the price as before.
  const r = rows[0]
  return r ? { id: r.model_id, dayCents: r.day_cents, ...(r.rate ? { rate: r.rate } : {}), ...(r.from_rms ? { fromRms: true } : {}) } : undefined
}

export async function getPackage(q: Queryable, id: string): Promise<Package | undefined> {
  const { rows } = await q.query<{ id: string; name: string; department: Department; day_cents: number; rate: RateRule; items: PackageItem[]; notes: string }>(
    'SELECT id, name, department, day_cents, rate, items, notes FROM packages WHERE id = $1',
    [id]
  )
  const r = rows[0]
  return r ? { id: r.id, name: r.name, department: r.department, dayCents: r.day_cents, rate: r.rate, items: r.items, notes: r.notes } : undefined
}

export async function getRolePrice(q: Queryable, id: string): Promise<RolePrice | undefined> {
  const { rows } = await q.query<{ id: string; role: string; day_cents: number | null; pay_cents: number | null; grade_needed: number | null; department: string | null; needs_certificates: string[] | null; by_grade: unknown }>(
    'SELECT id, role, day_cents, pay_cents, grade_needed, department, needs_certificates, by_grade FROM role_prices WHERE id = $1',
    [id]
  )
  const r = rows[0]
  if (!r) return undefined
  // Only what's set is sent (ADR 0235), so a role with a price alone is sent as it always was.
  const needsCertificates = tidyNeeds(r.needs_certificates)
  const byGrade = tidyGradeRates(r.by_grade)
  return {
    id: r.id,
    role: r.role,
    dayCents: r.day_cents,
    ...(r.pay_cents != null ? { payCents: r.pay_cents } : {}),
    ...(r.grade_needed != null ? { gradeNeeded: r.grade_needed } : {}),
    ...(r.department ? { department: r.department } : {}),
    ...(needsCertificates.length ? { needsCertificates } : {}),
    ...(Object.keys(byGrade).length ? { byGrade } : {}),
  }
}

export async function getClientDiscount(q: Queryable, clientId: string): Promise<ClientDiscount | undefined> {
  const { rows } = await q.query<{ client_id: string; pct: string }>('SELECT client_id, pct FROM client_discounts WHERE client_id = $1', [clientId])
  return rows[0] ? { id: rows[0].client_id, pct: Number(rows[0].pct) } : undefined
}

export async function getCostPaid(q: Queryable, timesheetId: string): Promise<CostPaid | undefined> {
  const { rows } = await q.query<{ timesheet_id: string; paid_on: string }>('SELECT timesheet_id, paid_on::text AS paid_on FROM cost_payments WHERE timesheet_id = $1', [timesheetId])
  return rows[0] ? { id: rows[0].timesheet_id, paidOn: rows[0].paid_on } : undefined
}

/** What a damage statement's line asks the client for (ADR 0252), if the office has said. */
export async function getDamageCharge(q: Queryable, faultId: string): Promise<DamageCharge | undefined> {
  const { rows } = await q.query<{ fault_id: string; ask: DamageCharge['ask']; cents: number | null }>('SELECT fault_id, ask, cents FROM damage_charges WHERE fault_id = $1', [faultId])
  return rows[0] ? { id: rows[0].fault_id, ask: rows[0].ask, cents: rows[0].cents } : undefined
}

/** The office's choices for each of these faults' lines, by fault. */
export async function damageChargesFor(q: Queryable, faultIds: readonly string[]): Promise<Map<string, DamageCharge>> {
  if (!faultIds.length) return new Map()
  const { rows } = await q.query<{ fault_id: string; ask: DamageCharge['ask']; cents: number | null }>('SELECT fault_id, ask, cents FROM damage_charges WHERE fault_id = ANY($1::text[])', [[...faultIds]])
  return new Map(rows.map((r) => [r.fault_id, { id: r.fault_id, ask: r.ask, cents: r.cents }]))
}

/** A job's damage statement, where the office has set something on it (ADR 0252, step 2): whether VAT is added. */
export async function getDamageStatement(q: Queryable, projectId: string): Promise<DamageStatement | undefined> {
  const { rows } = await q.query<{
    project_id: string
    vat: boolean
    emailed_at: Date | null
    emailed_to: string[] | null
    by: string | null
    sent_otherwise_at: Date | null
    sent_by: string | null
  }>(
    `SELECT s.project_id, s.vat, s.emailed_at, s.emailed_to, u.name AS by, s.sent_otherwise_at, o.name AS sent_by
       FROM damage_statements s LEFT JOIN users u ON u.id = s.emailed_by LEFT JOIN users o ON o.id = s.sent_otherwise_by WHERE s.project_id = $1`,
    [projectId],
  )
  const r = rows[0]
  if (!r) return undefined
  return {
    id: r.project_id,
    vat: r.vat,
    ...(r.emailed_at ? { emailed: { at: new Date(r.emailed_at).toISOString(), to: r.emailed_to ?? [], by: r.by } } : {}),
    ...(r.sent_otherwise_at ? { sentOtherwise: { at: new Date(r.sent_otherwise_at).toISOString(), by: r.sent_by } } : {}),
  }
}

/** What the office said of a job's billing (ADR 0306), if anything. */
export async function getJobBilling(q: Queryable, projectId: string): Promise<JobBilling | undefined> {
  return (await jobBillingFor(q, [projectId])).get(projectId)
}

/** The same of several jobs, by job. */
export async function jobBillingFor(q: Queryable, projectIds: readonly string[]): Promise<Map<string, JobBilling>> {
  if (!projectIds.length) return new Map()
  const { rows } = await q.query<{ project_id: string; how: JobBilling['how']; said_at: Date; by: string | null }>(
    'SELECT b.project_id, b.how, b.said_at, u.name AS by FROM job_billing b LEFT JOIN users u ON u.id = b.said_by WHERE b.project_id = ANY($1::text[])',
    [[...projectIds]]
  )
  return new Map(rows.map((r) => [r.project_id, { id: r.project_id, how: r.how, at: new Date(r.said_at).toISOString(), by: r.by }]))
}

/** The day each of these timesheets was paid, where the office has said (audit, 5 November 2026, finding 65). */
export async function paidOnFor(q: Queryable, timesheetIds: readonly string[]): Promise<Map<string, string>> {
  if (!timesheetIds.length) return new Map()
  const { rows } = await q.query<{ timesheet_id: string; paid_on: string }>('SELECT timesheet_id, paid_on::text AS paid_on FROM cost_payments WHERE timesheet_id = ANY($1::text[])', [
    [...timesheetIds],
  ])
  return new Map(rows.map((r) => [r.timesheet_id, r.paid_on]))
}

/** What every printed quote says (ADR 0084), once anything about it is saved or a number given. */
export async function getQuoteSettings(q: Queryable): Promise<QuoteSettings | undefined> {
  const { rows } = await q.query<Row>(
    `SELECT id, next_number, terms, bank, travel_from_km, fuel_cents_per_litre, litres_per_100_km, per_diem_cents, fuel_set_on::text AS fuel_set_on, fuel_auto, fuel_month, crew_per_car, stay_from_km, room_cents, email_quotes, email_damage, quote_cc, accept_online, own_kit_cost_pct, reduced_day_pct, margin_target_pct::float8 AS margin_target_pct, delivery_cents_per_km, delivery_base_cents, delivery_base_km
     FROM quote_settings WHERE id = $1`,
    [QUOTE_SETTINGS_ID]
  )
  const r = rows[0]
  if (!r) return undefined
  // Sending quotes by email (ADR 0101) only once it's on, so a device or a test that knows nothing of it sees the settings as before.
  const settings: QuoteSettings = { id: r.id, nextNumber: r.next_number, terms: r.terms, bank: r.bank, ...(r.email_quotes ? { emailQuotes: true } : {}), ...(r.email_damage ? { emailDamage: true } : {}), ...(r.quote_cc?.length ? { quoteCc: r.quote_cc } : {}), ...(r.accept_online ? { acceptOnline: true } : {}), ...(r.own_kit_cost_pct !== null && r.own_kit_cost_pct !== undefined ? { ownKitCostPct: r.own_kit_cost_pct } : {}),
    // Travel and warehouse days' share (ADR 0174), only once set, so a device or a test that knows nothing of it sees the settings as before.
    ...(r.reduced_day_pct !== null && r.reduced_day_pct !== undefined ? { reducedDayPct: r.reduced_day_pct } : {}),
    ...(r.margin_target_pct !== null && r.margin_target_pct !== undefined ? { marginTargetPct: r.margin_target_pct } : {}),
    // A dry hire's delivery a km (ADR 0183), only once set, likewise.
    ...(r.delivery_cents_per_km !== null && r.delivery_cents_per_km !== undefined ? { deliveryCentsPerKm: r.delivery_cents_per_km } : {}),
    ...(r.delivery_base_cents !== null && r.delivery_base_cents !== undefined ? { deliveryBaseCents: r.delivery_base_cents } : {}),
    ...(r.delivery_base_km !== null && r.delivery_base_km !== undefined ? { deliveryBaseKm: r.delivery_base_km } : {}),
  }
  // Travel and subsistence (ADR 0086) once they've been set, which sets them all: until then each takes its default.
  if (r.travel_from_km === null) return settings
  const n = (v: unknown) => (v === null ? null : Number(v))
  return {
    ...settings,
    travelFromKm: r.travel_from_km,
    fuelCentsPerLitre: n(r.fuel_cents_per_litre),
    litresPer100Km: Number(r.litres_per_100_km),
    perDiemCents: r.per_diem_cents,
    fuelSetOn: r.fuel_set_on,
    fuelAuto: r.fuel_auto,
    fuelMonth: r.fuel_month,
    crewPerCar: r.crew_per_car ?? DEFAULT_CREW_PER_CAR,
    // Accommodation (ADR 0156), only once set, so a device or a test that knows nothing of it sees the settings as before.
    ...(r.stay_from_km !== null && r.stay_from_km !== undefined ? { stayFromKm: r.stay_from_km } : {}),
    ...(r.room_cents !== null && r.room_cents !== undefined ? { roomCents: r.room_cents } : {}),
  }
}

/** The highest quote number given so far, or 0: a deleted version's too, so no number is given twice (ADR 0135). */
export async function highestNumber(q: Queryable): Promise<number> {
  const { rows } = await q.query<{ n: number | null }>('SELECT max(number) AS n FROM quotes')
  return Number(rows[0]?.n ?? 0)
}

// A quote emailed to the client (ADR 0101): the record every device sees, and the PDF that went, kept here.

const QUOTE_EMAIL = `e.id, e.quote_id, e.project_id, e.version, e.number, e.sent_at, e.from_address, e.to_addresses, e.subject, e.copy_to, e.cc_addresses, e.in_sent_at, e.thread_id, e.bounced_at, e.bounced_to, e.bounce_why, e.delayed_at, e.delayed_to, e.replies, e.replied_at, e.replied_from, coalesce(u.name, '') AS by`
const toQuoteEmail = (r: Row): QuoteEmail => ({
  id: r.id,
  quoteId: r.quote_id,
  projectId: r.project_id,
  version: r.version,
  number: r.number ?? null,
  at: new Date(r.sent_at).toISOString(),
  by: r.by,
  from: r.from_address,
  to: r.to_addresses,
  subject: r.subject,
  copyTo: r.copy_to ?? null,
  cc: r.cc_addresses ?? [],
  inSentAt: r.in_sent_at ? new Date(r.in_sent_at).toISOString() : null,
  threadId: r.thread_id ?? null,
  bounced: r.bounced_at ? { at: new Date(r.bounced_at).toISOString(), to: r.bounced_to ?? [], why: r.bounce_why ?? '' } : null,
  delayed: r.delayed_at && !r.bounced_at ? { at: new Date(r.delayed_at).toISOString(), to: r.delayed_to ?? [] } : null,
  replies: r.replies ?? 0,
  reply: r.replied_at ? { at: new Date(r.replied_at).toISOString(), from: r.replied_from ?? '' } : null,
})

export async function getQuoteEmail(q: Queryable, id: string): Promise<QuoteEmail | undefined> {
  const { rows } = await q.query<Row>(`SELECT ${QUOTE_EMAIL} FROM quote_emails e LEFT JOIN users u ON u.id = e.sent_by WHERE e.id = $1`, [id])
  return rows[0] ? toQuoteEmail(rows[0]) : undefined
}

/** The email one press of Send made (ADR 0171), by the press's key, for that quote. */
export async function getQuoteEmailByKey(q: Queryable, quoteId: string, key: string): Promise<QuoteEmail | undefined> {
  const { rows } = await q.query<Row>(`SELECT ${QUOTE_EMAIL} FROM quote_emails e LEFT JOIN users u ON u.id = e.sent_by WHERE e.send_key = $1 AND e.quote_id = $2`, [key, quoteId])
  return rows[0] ? toQuoteEmail(rows[0]) : undefined
}

/** The PDF that went in an email, with what to call the file. */
export async function getQuoteEmailPdf(q: Queryable, id: string): Promise<{ bytes: Buffer; version: number; number: number | null; projectId: string } | undefined> {
  const { rows } = await q.query<Row>('SELECT pdf_base64, version, number, project_id FROM quote_emails WHERE id = $1', [id])
  const r = rows[0]
  return r ? { bytes: Buffer.from(r.pdf_base64, 'base64'), version: r.version, number: r.number ?? null, projectId: r.project_id } : undefined
}
