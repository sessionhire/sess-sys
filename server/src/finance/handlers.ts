import { roleHasDefaults, tidyDepartment, tidyNeeds, gradeRatesWith } from '@sh/shared'
import { deleteTyped, deleteWord, FIRST_CLIENT_SHOWS, jobForDraft, mergeDraft, PRODUCT_RULE, QUOTE_SETTINGS_ID, rmsPricePlan, rmsPriceWrites, roleKey, type CommandArgs, type PriceHere, type Quote, type RateRule, type RmsProductPrice } from '@sh/shared'
import { emit, emitRemoved, Refused, type Ctx } from '../kernel.ts'
import { getTimesheet } from '../crew/timesheets.ts'
import { getClient, getProject } from '../projects/store.ts'
import { getModel } from '../stock/store.ts'
import { getFault } from '../stock/faults.ts'
import { emailsOf, getClientDiscount, getCostPaid, getDamageCharge, getDamageStatement, getJobBilling, getPackage, getProductPrice, getQuote, getQuoteEmail, getQuoteSettings, getRolePrice, highestNumber, isDeleted, newAcceptToken, quotesOf, versionsEver } from './store.ts'
import { giveQuotingToWhoStartedIt } from '../steps/handlers.ts'
import { jobAgain } from './hold.ts'
import { keepJob, quotedJobNow } from './quoted.ts'

/**
 * Light finance (ADR 0042). The rules, wherever a change comes from:
 *
 * - a job has one draft at a time, and a new version is numbered after the
 *   last; only a draft changes, so what went to the client stays readable;
 * - the client's answer goes on the job's newest version that isn't a
 *   draft (or the draft itself, accepted by phone before it was sent):
 *   an older one has been replaced;
 * - only an accepted quote is invoiced, and only an invoiced one paid;
 *   each is a record of what happened outside the app, so it can be taken
 *   back, in the opposite order;
 * - once a quote is invoiced, the job's quote is settled: no new version;
 * - an admin can delete a version (ADR 0135), which the server keeps, out of
 *   sight, so it can be put back as it was.
 *
 * Sending the same change twice, as a phone may, changes nothing.
 */

type FinanceCommand = 'quote.save' | 'quote.sent' | 'quote.shows' | 'quote.stands' | 'quote.delete' | 'quote.drop' | 'quoting.update' | 'quoting.travel' | 'quoting.email' | 'quoting.quoteCc' | 'quoting.online' | 'quoting.ownKit' | 'quoting.marginTarget' | 'quoting.delivery' | 'quoting.reducedDays' | 'quote.answer' | 'quote.invoiced' | 'quote.paid' | 'price.product' | 'price.rulesFromRms' | 'price.fromRms' | 'package.save' | 'package.remove' | 'price.role' | 'role.defaults' | 'price.client' | 'cost.paid' | 'damage.charge' | 'damage.vat' | 'damage.sentOtherwise' | 'quoting.damageEmail' | 'billing.said'
type Handler<N extends FinanceCommand> = (ctx: Ctx, args: CommandArgs<N>) => Promise<void>

/** A quote to the devices with nothing of its job's changed: its picture (ADR 0326). */
export const emitPicture = async (ctx: Ctx, id: string) => emit(ctx, 'quote', id, await getQuote(ctx.tx, id))

/** A quote to the devices, and its job when that changes how long the job's quote holds (ADR 0194). */
const emitQuote = async (ctx: Ctx, id: string) => {
  const q = await getQuote(ctx.tx, id)
  await emit(ctx, 'quote', id, q)
  if (q) await jobAgain(ctx, q.projectId)
}

async function quoteFor(ctx: Ctx, id: string): Promise<Quote> {
  const q = await getQuote(ctx.tx, id, true)
  if (!q) throw new Refused({ code: 'not-found', message: 'That quote is no longer here.' })
  return q
}

/**
 * The job a draft's lines are for (ADR 0307): the job as it is, unless some of them still have the days it had, when it stays
 * as it was, so the office is told on every device. `was`: the draft's until now, or the version's it's a copy of.
 */
async function draftIsFor(ctx: Ctx, q: Pick<Quote, 'id' | 'projectId' | 'lines' | 'forName'>, was: Quote['forJob']) {
  const now = await quotedJobNow(ctx.tx, q.projectId, q.forName)
  if (now) await keepJob(ctx.tx, q.id, jobForDraft(q.lines, was, now))
}

/** A version keeps the job as it goes to the client (ADR 0307), whatever the job does after. */
async function goesFor(ctx: Ctx, q: Quote) {
  const now = await quotedJobNow(ctx.tx, q.projectId, q.forName)
  if (now) await keepJob(ctx.tx, q.id, now)
}

/** Version 2 has been replaced by version 3: the client's answer, the invoice and the payment go on the one that counts. */
async function refuseIfReplaced(ctx: Ctx, q: Quote) {
  const versions = await quotesOf(ctx.tx, q.projectId)
  const current = versions.find((v) => v.invoicedOn) ?? versions.find((v) => v.status !== 'draft') ?? versions[0]
  if (current && current.id !== q.id && !(q.status === 'draft' && q.version > current.version))
    throw new Refused({ code: 'conflict', message: `Version ${q.version} has been replaced by version ${current.version}, so this goes on that one.` })
}

/**
 * Give a job's quote its number as a version first goes to the client (ADR 0084): the number an earlier version had,
 * or else the next one, which moves on by one. The settings row is locked, so two quotes sent at once get two numbers.
 */
export async function numberIt(ctx: Ctx, q: Quote) {
  if (q.number) return
  // A deleted version's number too (ADR 0135): it's still the job's.
  const had = (await versionsEver(ctx.tx, q.projectId)).number
  let n = had ?? 0
  if (!n) {
    await ctx.tx.query('INSERT INTO quote_settings (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [QUOTE_SETTINGS_ID])
    const { rows } = await ctx.tx.query<{ next_number: number | null }>('SELECT next_number FROM quote_settings WHERE id = $1 FOR UPDATE', [QUOTE_SETTINGS_ID])
    n = Math.max(rows[0]?.next_number ?? 1, (await highestNumber(ctx.tx)) + 1)
    await ctx.tx.query('UPDATE quote_settings SET next_number = $2 WHERE id = $1', [QUOTE_SETTINGS_ID, n + 1])
    await emit(ctx, 'quoteSettings', QUOTE_SETTINGS_ID, await getQuoteSettings(ctx.tx))
  }
  await ctx.tx.query('UPDATE quotes SET number = $2 WHERE id = $1', [q.id, n])
}

const settled = (q: Quote) =>
  q.status === 'accepted' ? `Version ${q.version} has been accepted` : q.status === 'declined' ? `Version ${q.version} was turned down` : `Version ${q.version} has gone to the client`

/** A role's record after a change (ADR 0235): sent on, or gone once nothing is set for the role. */
async function roleSaved(ctx: Ctx, key: string) {
  const now = await getRolePrice(ctx.tx, key)
  if (now && roleHasDefaults(now)) return emit(ctx, 'rolePrice', key, now)
  const { rows: gone } = await ctx.tx.query('DELETE FROM role_prices WHERE id = $1 RETURNING 1', [key])
  if (gone.length) await emitRemoved(ctx, 'rolePrice', key)
}

export const financeHandlers: { [N in FinanceCommand]: Handler<N> } = {
  async 'quote.save'(ctx, a) {
    // Kept trimmed, as the job's kit keeps its supplier (ADR 0089).
    a = { ...a, lines: a.lines.map((l) => (l.supplier === undefined ? l : { ...l, supplier: l.supplier.trim() })) }
    const job = await getProject(ctx.tx, a.projectId, true)
    if (!job) throw new Refused({ code: 'not-found', message: 'That job no longer exists.' })
    const was = await getQuote(ctx.tx, a.id, true)
    // A draft open on a phone while an admin deleted it (ADR 0135): the save doesn't bring it back.
    if (!was && (await isDeleted(ctx.tx, a.id))) throw new Refused({ code: 'conflict', message: 'This quote has been deleted. An admin can put it back from the history.' })
    if (was) {
      if (was.projectId !== a.projectId) throw new Refused({ code: 'invalid', message: 'That quote belongs to another job.' })
      if (was.status !== 'draft') throw new Refused({ code: 'conflict', message: `${settled(was)}, so it stays as it was. Start a new version to change it.` })
      // Two people on one draft (ADR 0113): what changed elsewhere since this save's base, and it didn't touch, stays.
      if (a.base) a = { ...a, ...mergeDraft(was, a, a.base).save }
      await ctx.tx.query(`UPDATE quotes SET lines = $2, discount_pct = $3, notes = $4, saved_at = now() WHERE id = $1`, [
        a.id,
        JSON.stringify(a.lines),
        a.discountPct,
        a.notes.trim(),
      ])
      // Left as they were by a save that doesn't say them, as one from an app older than them doesn't.
      if (a.validDays !== undefined) await ctx.tx.query('UPDATE quotes SET valid_days = $2 WHERE id = $1', [a.id, a.validDays])
      if (a.depositPct !== undefined) await ctx.tx.query('UPDATE quotes SET deposit_pct = $2 WHERE id = $1', [a.id, a.depositPct])
      if (a.agreedCents !== undefined) await ctx.tx.query('UPDATE quotes SET agreed_cents = $2 WHERE id = $1', [a.id, a.agreedCents])
      if (a.mealsProvided !== undefined) await ctx.tx.query('UPDATE quotes SET meals_provided = $2 WHERE id = $1', [a.id, a.mealsProvided])
      if (a.travelKm !== undefined) await ctx.tx.query('UPDATE quotes SET travel_km = $2 WHERE id = $1', [a.id, a.travelKm])
      if (a.accommodationProvided !== undefined) await ctx.tx.query('UPDATE quotes SET accommodation_provided = $2 WHERE id = $1', [a.id, a.accommodationProvided])
      if (a.deliveryBy !== undefined) await ctx.tx.query('UPDATE quotes SET delivery_by = $2 WHERE id = $1', [a.id, a.deliveryBy])
      if (a.deliveryCents !== undefined) await ctx.tx.query('UPDATE quotes SET delivery_cents = $2 WHERE id = $1', [a.id, a.deliveryCents])
      if (a.deliveryTrips !== undefined) await ctx.tx.query('UPDATE quotes SET delivery_trips = $2 WHERE id = $1', [a.id, a.deliveryTrips])
      if (a.deliveryEachDay !== undefined) await ctx.tx.query('UPDATE quotes SET delivery_each_day = $2 WHERE id = $1', [a.id, a.deliveryEachDay])
      if (a.forName !== undefined) await ctx.tx.query('UPDATE quotes SET for_name = $2 WHERE id = $1', [a.id, a.forName.trim()])
      await draftIsFor(ctx, { ...a, forName: a.forName ?? was.forName }, was.forJob)
      return emitQuote(ctx, a.id)
    }
    const versions = await quotesOf(ctx.tx, a.projectId)
    const invoiced = versions.find((v) => v.invoicedOn)
    if (invoiced) throw new Refused({ code: 'conflict', message: `Version ${invoiced.version} is invoiced, so the quote for ${job.name} is settled.` })
    const draft = versions.find((v) => v.status === 'draft')
    if (draft) throw new Refused({ code: 'conflict', message: `There's already a draft of this quote, version ${draft.version}: change that one.` })
    // A new version holds its prices as long as the one before, and asks the same deposit, unless it says otherwise.
    const before = versions[0]
    // Numbered after every version the job has had, a deleted one too (ADR 0135).
    const top = (await versionsEver(ctx.tx, a.projectId)).top
    await ctx.tx.query(
      `INSERT INTO quotes (id, project_id, version, status, lines, discount_pct, notes, valid_days, deposit_pct, agreed_cents, meals_provided, travel_km, accept_token, for_name, accommodation_provided, delivery_by, delivery_cents, delivery_trips, delivery_each_day, client_shows)
       VALUES ($1, $2, $3, 'draft', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
      [
        a.id,
        a.projectId,
        top + 1,
        JSON.stringify(a.lines),
        a.discountPct,
        a.notes.trim(),
        a.validDays ?? before?.validDays ?? 30,
        a.depositPct !== undefined ? a.depositPct : (before?.depositPct ?? null),
        // A price agreed is for the lines it was agreed on, so a new version starts without one unless it says.
        a.agreedCents ?? null,
        // The job's meals and the distance are the job's, so a new version keeps them unless it says.
        a.mealsProvided ?? before?.mealsProvided ?? false,
        a.travelKm !== undefined ? a.travelKm : (before?.travelKm ?? null),
        // The key to the client's link (ADR 0121): there from the start, answering only once the office turns it on.
        newAcceptToken(),
        // Who it's for (ADR 0128): a new version is for the same person unless it says.
        (a.forName ?? before?.forName ?? '').trim(),
        // Whether the job puts the crew up (ADR 0156) is the job's too.
        a.accommodationProvided ?? before?.accommodationProvided ?? false,
        // How it's delivered (ADR 0201), and a truck's price, are the job's too.
        a.deliveryBy !== undefined ? a.deliveryBy : (before?.deliveryBy ?? null),
        a.deliveryCents !== undefined ? a.deliveryCents : (before?.deliveryCents ?? null),
        a.deliveryTrips !== undefined ? a.deliveryTrips : (before?.deliveryTrips ?? null),
        // Delivered on each day of the job, or once, is the job's too.
        a.deliveryEachDay ?? before?.deliveryEachDay ?? false,
        // What the client is shown (ADR 0295): as the version before, or each group's total for a job's first quote.
        before?.clientShows ?? FIRST_CLIENT_SHOWS,
      ]
    )
    // The picture of its screens in the venue goes with it (ADR 0326): shown while it's still of them, and a copy, so the version that went keeps its own.
    if (before?.picture) await ctx.tx.query('INSERT INTO quote_pictures (quote_id, about, jpeg_base64) SELECT $1, about, jpeg_base64 FROM quote_pictures WHERE quote_id = $2', [a.id, before.id])
    // Amended from a version the job has moved under, its lines have that version's days until they're put right.
    await draftIsFor(ctx, { ...a, forName: a.forName ?? before?.forName }, before?.forJob)
    await emitQuote(ctx, a.id)
    // A job's first quote: whoever starts writing it has the Quoting stage, if nobody does yet.
    if (top === 0) await giveQuotingToWhoStartedIt(ctx, a.projectId)
  },

  async 'quote.sent'(ctx, a) {
    const q = await quoteFor(ctx, a.id)
    if (q.status !== 'draft') return
    if (q.lines.length === 0) throw new Refused({ code: 'invalid', message: 'This quote has no lines yet. Add what it is for first.' })
    // A version made before the client's link (ADR 0121), or by a way in that doesn't give one, gets its key as it goes.
    await ctx.tx.query(`UPDATE quotes SET status = 'sent', sent_on = $2, accept_token = coalesce(accept_token, $3) WHERE id = $1`, [a.id, a.on, newAcceptToken()])
    await goesFor(ctx, q)
    await numberIt(ctx, q)
    await emitQuote(ctx, a.id)
  },

  /** What the client is shown of a draft's lines (ADR 0295): chosen before it goes, so a version sent stays as it went. */
  async 'quote.shows'(ctx, a) {
    const q = await quoteFor(ctx, a.id)
    if (q.status !== 'draft') throw new Refused({ code: 'conflict', message: `Version ${q.version} has gone to the client, so it shows what it went with.` })
    if (q.clientShows === a.shows) return
    await ctx.tx.query('UPDATE quotes SET client_shows = $2 WHERE id = $1', [a.id, a.shows])
    await emitQuote(ctx, a.id)
  },

  /** The job has moved since a version went, and the version stands as it is (ADR 0307), for the job by its mark; or that's taken back. */
  async 'quote.stands'(ctx, a) {
    const q = await quoteFor(ctx, a.id)
    if (q.status === 'draft') throw new Refused({ code: 'conflict', message: `Version ${q.version} hasn't gone to the client yet, so it can still be changed to match the job.` })
    if ((q.stands?.for ?? null) === a.for) return
    await ctx.tx.query('UPDATE quotes SET stands_for = $2::text, stands_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END, stands_by = $3 WHERE id = $1', [
      a.id,
      a.for,
      a.for === null ? null : (ctx.user?.id ?? null),
    ])
    await emitQuote(ctx, a.id)
  },

  /** What every printed quote says (ADR 0084). The next number can't go back to one already given. */
  async 'quoting.update'(ctx, a) {
    if (a.nextNumber !== null) {
      const top = await highestNumber(ctx.tx)
      if (a.nextNumber <= top)
        throw new Refused({ code: 'conflict', message: `Quote ${top} has been given already, so the next number is ${top + 1} or more.` })
    }
    await ctx.tx.query(
      `INSERT INTO quote_settings (id, next_number, terms, bank) VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET next_number = EXCLUDED.next_number, terms = EXCLUDED.terms, bank = EXCLUDED.bank`,
      [QUOTE_SETTINGS_ID, a.nextNumber, a.terms.trim(), a.bank.trim()]
    )
    await emit(ctx, 'quoteSettings', QUOTE_SETTINGS_ID, await getQuoteSettings(ctx.tx))
  },

  /** How travel, subsistence and accommodation are charged (ADR 0086, ADR 0156). The day the fuel price was set moves only when it changes. */
  async 'quoting.travel'(ctx, a) {
    await ctx.tx.query(
      `INSERT INTO quote_settings (id, travel_from_km, fuel_cents_per_litre, litres_per_100_km, per_diem_cents, fuel_set_on)
       VALUES ($1, $2, $3, $4, $5, CASE WHEN $3::numeric IS NULL THEN NULL ELSE $6::date END)
       ON CONFLICT (id) DO UPDATE SET
         travel_from_km = EXCLUDED.travel_from_km,
         fuel_set_on = CASE WHEN quote_settings.fuel_cents_per_litre IS NOT DISTINCT FROM EXCLUDED.fuel_cents_per_litre THEN quote_settings.fuel_set_on ELSE $6::date END,
         fuel_cents_per_litre = EXCLUDED.fuel_cents_per_litre,
         litres_per_100_km = EXCLUDED.litres_per_100_km,
         per_diem_cents = EXCLUDED.per_diem_cents,
         fuel_month = CASE WHEN quote_settings.fuel_cents_per_litre IS NOT DISTINCT FROM EXCLUDED.fuel_cents_per_litre THEN quote_settings.fuel_month ELSE NULL END`,
      [QUOTE_SETTINGS_ID, a.travelFromKm, a.fuelCentsPerLitre, a.litresPer100Km, a.perDiemCents, a.on]
    )
    // A price typed in came from no survey; one read from the AA's says which (ADR 0086). Left as they were unless said.
    if (a.fuelMonth !== undefined) await ctx.tx.query('UPDATE quote_settings SET fuel_month = $2 WHERE id = $1', [QUOTE_SETTINGS_ID, a.fuelMonth])
    if (a.fuelAuto !== undefined) await ctx.tx.query('UPDATE quote_settings SET fuel_auto = $2 WHERE id = $1', [QUOTE_SETTINGS_ID, a.fuelAuto])
    if (a.crewPerCar !== undefined) await ctx.tx.query('UPDATE quote_settings SET crew_per_car = $2 WHERE id = $1', [QUOTE_SETTINGS_ID, a.crewPerCar])
    // The crew's accommodation (ADR 0156), left as it was by a save from an app older than it.
    if (a.stayFromKm !== undefined) await ctx.tx.query('UPDATE quote_settings SET stay_from_km = $2 WHERE id = $1', [QUOTE_SETTINGS_ID, a.stayFromKm])
    if (a.roomCents !== undefined) await ctx.tx.query('UPDATE quote_settings SET room_cents = $2 WHERE id = $1', [QUOTE_SETTINGS_ID, a.roomCents])
    await emit(ctx, 'quoteSettings', QUOTE_SETTINGS_ID, await getQuoteSettings(ctx.tx))
  },

  /** Whether quotes can be sent to the client by email from the operations mailbox (ADR 0101): off until the office says. */
  /** What own kit costs to run, as a share of its price (finding 19 of the quote flow audit): the margin's cost for it. */
  /** What a dry hire's delivery is charged a km from the warehouse (ADR 0183). */
  async 'quoting.delivery'(ctx, a) {
    // The set amount and its km are left as they were when an app from before them sends only the price a km.
    await ctx.tx.query(
      `INSERT INTO quote_settings (id, delivery_cents_per_km, delivery_base_cents, delivery_base_km) VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET delivery_cents_per_km = EXCLUDED.delivery_cents_per_km,
         delivery_base_cents = CASE WHEN $5::boolean THEN quote_settings.delivery_base_cents ELSE EXCLUDED.delivery_base_cents END,
         delivery_base_km = CASE WHEN $6::boolean THEN quote_settings.delivery_base_km ELSE EXCLUDED.delivery_base_km END`,
      [QUOTE_SETTINGS_ID, a.centsPerKm, a.baseCents ?? null, a.baseKm ?? null, a.baseCents === undefined, a.baseKm === undefined]
    )
    await emit(ctx, 'quoteSettings', QUOTE_SETTINGS_ID, await getQuoteSettings(ctx.tx))
  },

  async 'quoting.ownKit'(ctx, a) {
    await ctx.tx.query(`INSERT INTO quote_settings (id, own_kit_cost_pct) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET own_kit_cost_pct = EXCLUDED.own_kit_cost_pct`, [QUOTE_SETTINGS_ID, a.costPct])
    await emit(ctx, 'quoteSettings', QUOTE_SETTINGS_ID, await getQuoteSettings(ctx.tx))
  },

  /** What every product should make a day it's charged, as a share of what one cost to buy (ADR 0188). */
  async 'quoting.marginTarget'(ctx, a) {
    await ctx.tx.query(`INSERT INTO quote_settings (id, margin_target_pct) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET margin_target_pct = EXCLUDED.margin_target_pct`, [QUOTE_SETTINGS_ID, a.pct])
    await emit(ctx, 'quoteSettings', QUOTE_SETTINGS_ID, await getQuoteSettings(ctx.tx))
  },

  /** The share of a day rate a travel or warehouse day is paid and charged at (ADR 0174). */
  async 'quoting.reducedDays'(ctx, a) {
    await ctx.tx.query(`INSERT INTO quote_settings (id, reduced_day_pct) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET reduced_day_pct = EXCLUDED.reduced_day_pct`, [QUOTE_SETTINGS_ID, a.pct])
    await emit(ctx, 'quoteSettings', QUOTE_SETTINGS_ID, await getQuoteSettings(ctx.tx))
  },

  async 'quoting.email'(ctx, a) {
    await ctx.tx.query(`INSERT INTO quote_settings (id, email_quotes) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET email_quotes = EXCLUDED.email_quotes`, [QUOTE_SETTINGS_ID, a.on])
    await emit(ctx, 'quoteSettings', QUOTE_SETTINGS_ID, await getQuoteSettings(ctx.tx))
  },

  /** The staff copied in on every quote email (Colly, 14 December 2026), by their people records. */
  async 'quoting.quoteCc'(ctx, a) {
    await ctx.tx.query(`INSERT INTO quote_settings (id, quote_cc) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET quote_cc = EXCLUDED.quote_cc`, [QUOTE_SETTINGS_ID, [...new Set(a.people)]])
    await emit(ctx, 'quoteSettings', QUOTE_SETTINGS_ID, await getQuoteSettings(ctx.tx))
  },

  /** Whether damage statements can be emailed to clients from the operations mailbox (ADR 0252, step 3). */
  async 'quoting.damageEmail'(ctx, a) {
    await ctx.tx.query(`INSERT INTO quote_settings (id, email_damage) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET email_damage = EXCLUDED.email_damage`, [QUOTE_SETTINGS_ID, a.on])
    await emit(ctx, 'quoteSettings', QUOTE_SETTINGS_ID, await getQuoteSettings(ctx.tx))
  },

  /**
   * Whether a client can accept a quote on its own link (ADR 0121): off until the office says. Turned on, every version
   * out with a client that has no key yet is given one, so its link works when the office copies it.
   */
  async 'quoting.online'(ctx, a) {
    await ctx.tx.query(`INSERT INTO quote_settings (id, accept_online) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET accept_online = EXCLUDED.accept_online`, [QUOTE_SETTINGS_ID, a.on])
    await emit(ctx, 'quoteSettings', QUOTE_SETTINGS_ID, await getQuoteSettings(ctx.tx))
    if (!a.on) return
    const { rows } = await ctx.tx.query<{ id: string }>(`SELECT id FROM quotes WHERE status = 'sent' AND accept_token IS NULL AND deleted_at IS NULL`)
    for (const r of rows) {
      await ctx.tx.query('UPDATE quotes SET accept_token = $2 WHERE id = $1', [r.id, newAcceptToken()])
      await emitQuote(ctx, r.id)
    }
  },

  async 'quote.answer'(ctx, a) {
    const q = await quoteFor(ctx, a.id)
    if (q.invoicedOn) throw new Refused({ code: 'conflict', message: "This quote is invoiced, so the client's answer stays. Take the invoice back first." })
    if (a.answer === 'none') {
      if (q.status !== 'accepted' && q.status !== 'declined') return
      // A yes given online (ADR 0121) goes with it, so the link asks again.
      await ctx.tx.query(`UPDATE quotes SET status = 'sent', answered_on = NULL, declined_why = NULL, declined_note = '', accepted_name = NULL, accepted_at = NULL, accepted_ref = NULL WHERE id = $1`, [a.id])
      return emitQuote(ctx, a.id)
    }
    // Why it was turned down is kept with a "turned down" only, and a quick "no" says nothing of why.
    const why = a.answer === 'declined' ? (a.why ?? null) : null
    const note = a.answer === 'declined' ? (a.note ?? '').trim() : ''
    if (q.status === a.answer && q.answeredOn === a.on && (q.declinedWhy ?? null) === why && (q.declinedNote ?? '') === note) return
    await refuseIfReplaced(ctx, q)
    if (q.status === 'draft' && q.lines.length === 0) throw new Refused({ code: 'invalid', message: 'This quote has no lines yet. Add what it is for first.' })
    await ctx.tx.query(`UPDATE quotes SET status = $2, answered_on = $3, sent_on = coalesce(sent_on, $3), declined_why = $4, declined_note = $5,
       accepted_name = CASE WHEN $2 = 'accepted' THEN accepted_name END, accepted_at = CASE WHEN $2 = 'accepted' THEN accepted_at END,
       accepted_ref = CASE WHEN $2 = 'accepted' THEN accepted_ref END WHERE id = $1`, [
      a.id,
      a.answer,
      a.on,
      why,
      note,
    ])
    // Answered straight from a draft, it went to the client all the same, so it keeps the job and is numbered as if marked sent.
    if (q.status === 'draft') {
      await goesFor(ctx, q)
      await numberIt(ctx, q)
    }
    await emitQuote(ctx, a.id)
  },

  /**
   * Delete a version (ADR 0135): an admin's, once they've typed its number (or "delete", for one never sent), which is
   * checked here too, so nothing deletes one by a slip. It goes from every device with the emails that went with it, and
   * its link to the client stops; the server keeps it, out of sight, so it can be put back from the history.
   */
  async 'quote.delete'(ctx, a) {
    const q = await getQuote(ctx.tx, a.id, true)
    if (!q) {
      if (await isDeleted(ctx.tx, a.id)) return
      throw new Refused({ code: 'not-found', message: 'That quote is no longer here.' })
    }
    if (!deleteTyped(q, a.typed)) throw new Refused({ code: 'invalid', message: `Type ${deleteWord(q)} to delete version ${q.version} of this quote.` })
    await ctx.tx.query('UPDATE quotes SET deleted_at = now() WHERE id = $1', [a.id])
    for (const e of await emailsOf(ctx.tx, a.id)) await emitRemoved(ctx, 'quoteEmail', e)
    await emitRemoved(ctx, 'quote', a.id)
    // A sent version taken back holds no kit (ADR 0194).
    await jobAgain(ctx, q.projectId)
  },

  /**
   * Drop an amendment (ADR 0173): a draft made after a version went to the client, never sent itself. It's kept out of sight
   * as a deleted one is, so an admin can put it back from the history, and the version the client has is the quote again.
   */
  async 'quote.drop'(ctx, a) {
    const q = await getQuote(ctx.tx, a.id, true)
    if (!q) {
      if (await isDeleted(ctx.tx, a.id)) return
      throw new Refused({ code: 'not-found', message: 'That quote is no longer here.' })
    }
    if (q.status !== 'draft') throw new Refused({ code: 'conflict', message: `Version ${q.version} has gone to the client, so it stays.` })
    const before = (await quotesOf(ctx.tx, q.projectId)).find((v) => v.id !== q.id && v.status !== 'draft')
    if (!before) throw new Refused({ code: 'conflict', message: `Version ${q.version} is the job's only quote, so there's nothing to go back to. An admin can delete it.` })
    await ctx.tx.query('UPDATE quotes SET deleted_at = now() WHERE id = $1', [a.id])
    await emitRemoved(ctx, 'quote', a.id)
    await jobAgain(ctx, q.projectId)
  },

  async 'quote.invoiced'(ctx, a) {
    const q = await quoteFor(ctx, a.id)
    if (a.on === null) {
      if (!q.invoicedOn) return
      if (q.paidOn) throw new Refused({ code: 'conflict', message: 'This invoice is marked paid. Take the payment back first.' })
      await ctx.tx.query(`UPDATE quotes SET invoiced_on = NULL, invoice_ref = '' WHERE id = $1`, [a.id])
      return emitQuote(ctx, a.id)
    }
    if (q.status !== 'accepted') throw new Refused({ code: 'conflict', message: "Only a quote the client accepted is invoiced. Record their answer first." })
    if (q.invoicedOn === a.on && q.invoiceRef === a.ref.trim()) return
    await refuseIfReplaced(ctx, q)
    await ctx.tx.query(`UPDATE quotes SET invoiced_on = $2, invoice_ref = $3 WHERE id = $1`, [a.id, a.on, a.ref.trim()])
    await emitQuote(ctx, a.id)
  },

  async 'quote.paid'(ctx, a) {
    const q = await quoteFor(ctx, a.id)
    if (q.paidOn === a.on) return
    if (a.on !== null && !q.invoicedOn) throw new Refused({ code: 'conflict', message: 'Mark it invoiced first: a payment is for an invoice.' })
    await ctx.tx.query(`UPDATE quotes SET paid_on = $2 WHERE id = $1`, [a.id, a.on])
    await emitQuote(ctx, a.id)
  },

  async 'price.product'(ctx, a) {
    if (!(await getModel(ctx.tx, a.modelId))) throw new Refused({ code: 'not-found', message: 'That product is no longer in the stock list.' })
    if (a.dayCents === null) {
      const { rows: gone } = await ctx.tx.query('DELETE FROM product_prices WHERE model_id = $1 RETURNING 1', [a.modelId])
      if (gone.length) await emitRemoved(ctx, 'productPrice', a.modelId)
      return
    }
    // Set here by hand, so a fill-in from Current RMS keeps it (ADR 0132). A day price, by the one rule every product is
    // charged by (ADR 0222), whatever rule an older device sends.
    await ctx.tx.query(
      `INSERT INTO product_prices (model_id, day_cents, rate) VALUES ($1, $2, $3)
       ON CONFLICT (model_id) DO UPDATE SET day_cents = EXCLUDED.day_cents, rate = EXCLUDED.rate, from_rms = false`,
      [a.modelId, a.dayCents, PRODUCT_RULE]
    )
    await emit(ctx, 'productPrice', a.modelId, await getProductPrice(ctx.tx, a.modelId))
  },

  /**
   * Each priced product's rule from the quotes read from Current RMS (ADR 0085), until every product was charged by the
   * one rule (ADR 0222): an older device's press is turned down in words.
   */
  async 'price.rulesFromRms'() {
    throw new Refused({ code: 'conflict', message: 'Every product is charged by its day price now: a week as 3 days, a month as 8. Load the new version.' })
  },

  /**
   * The price list filled in from Current RMS's hire prices (ADR 0132), as Admin last read them, worked out the way the
   * preview showed it (rmsPricePlan): products with no price, and those whose price came from Current RMS before; one
   * set here by hand only when asked to. Each written is marked as from Current RMS. Replacement charges fill in the
   * replacement value of products with none (ADR 0197).
   */
  async 'price.fromRms'(ctx, a) {
    const { rows: rms } = await ctx.tx.query<{ id: number; name: string; price_cents: number | null; rate_definition: string; replacement_cents: number | null }>(
      'SELECT id, name, price_cents, rate_definition, replacement_cents FROM rms_products'
    )
    if (!rms.length) throw new Refused({ code: 'conflict', message: 'Read the prices from Current RMS first, under Admin.' })
    const { rows: models } = await ctx.tx.query<{ id: string; name: string; aliases: string[]; list_id: string; value_cents: number | null }>(
      'SELECT id, name, aliases, list_id, value_cents FROM models'
    )
    const { rows: had } = await ctx.tx.query<{ model_id: string; day_cents: number; rate: RateRule | null; from_rms: boolean }>(
      'SELECT model_id, day_cents, rate, from_rms FROM product_prices'
    )
    const prices = new Map<string, PriceHere>(had.map((p) => [p.model_id, { dayCents: p.day_cents, ...(p.rate ? { rate: p.rate } : {}), fromRms: p.from_rms }]))
    const plan = rmsPricePlan(
      rms.map((r): RmsProductPrice => ({ id: r.id, name: r.name, priceCents: r.price_cents, rateDefinition: r.rate_definition, replacementCents: r.replacement_cents })),
      models.map((m) => ({ id: m.id, name: m.name, aliases: m.aliases, listId: m.list_id, valueCents: m.value_cents })),
      (id) => prices.get(id)
    )
    for (const w of rmsPriceWrites(plan, a.overwrite)) {
      await ctx.tx.query(
        `INSERT INTO product_prices (model_id, day_cents, rate, from_rms) VALUES ($1, $2, $3, true)
         ON CONFLICT (model_id) DO UPDATE SET day_cents = EXCLUDED.day_cents, rate = EXCLUDED.rate, from_rms = true`,
        [w.modelId, w.dayCents, w.rate]
      )
      await emit(ctx, 'productPrice', w.modelId, await getProductPrice(ctx.tx, w.modelId))
    }
    // Replacement values (ADR 0197): only where a product has none, so one typed here is never changed.
    for (const v of plan.values.fill) {
      const { rows: set } = await ctx.tx.query('UPDATE models SET value_cents = $2 WHERE id = $1 AND (value_cents IS NULL OR value_cents = 0) RETURNING 1', [v.modelId, v.valueCents])
      if (set.length) await emit(ctx, 'model', v.modelId, await getModel(ctx.tx, v.modelId))
    }
  },

  async 'package.save'(ctx, a) {
    for (const i of a.items)
      if (!(await getModel(ctx.tx, i.modelId))) throw new Refused({ code: 'not-found', message: 'One of the products in the package is no longer in the stock list.' })
    await ctx.tx.query(
      `INSERT INTO packages (id, name, department, day_cents, rate, items, notes) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, department = EXCLUDED.department, day_cents = EXCLUDED.day_cents,
         rate = EXCLUDED.rate, items = EXCLUDED.items, notes = EXCLUDED.notes`,
      [a.id, a.name.trim(), a.department, a.dayCents, a.rate, JSON.stringify(a.items), a.notes.trim()]
    )
    await emit(ctx, 'package', a.id, await getPackage(ctx.tx, a.id))
  },

  async 'package.remove'(ctx, a) {
    const { rows } = await ctx.tx.query('DELETE FROM packages WHERE id = $1 RETURNING 1', [a.id])
    if (rows.length) await emitRemoved(ctx, 'package', a.id)
  },

  async 'price.role'(ctx, a) {
    const key = roleKey(a.role)
    if (a.dayCents === null) {
      // No price, and the record goes unless something else is set for the role (ADR 0235).
      await ctx.tx.query('UPDATE role_prices SET day_cents = NULL WHERE id = $1', [key])
      return roleSaved(ctx, key)
    }
    await ctx.tx.query(`INSERT INTO role_prices (id, role, day_cents) VALUES ($1, $2, $3) ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, day_cents = EXCLUDED.day_cents`, [
      key,
      a.role.trim().replace(/\s+/g, ' '),
      a.dayCents,
    ])
    await emit(ctx, 'rolePrice', key, await getRolePrice(ctx.tx, key))
  },

  async 'role.defaults'(ctx, a) {
    const key = roleKey(a.role)
    const was = await getRolePrice(ctx.tx, key)
    const next = {
      payCents: a.payCents !== undefined ? a.payCents : (was?.payCents ?? null),
      gradeNeeded: a.gradeNeeded !== undefined ? a.gradeNeeded : (was?.gradeNeeded ?? null),
      department: a.department !== undefined ? (a.department ? tidyDepartment(a.department) : null) : (was?.department ?? null),
      needsCertificates: a.needsCertificates !== undefined ? tidyNeeds(a.needsCertificates) : (was?.needsCertificates ?? []),
      byGrade: a.grades !== undefined ? gradeRatesWith(was?.byGrade, a.grades) : (was?.byGrade ?? {}),
    }
    // The role keeps the spelling it has; a new one is kept as typed.
    await ctx.tx.query(
      `INSERT INTO role_prices (id, role, day_cents, pay_cents, grade_needed, department, needs_certificates, by_grade) VALUES ($1, $2, NULL, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO UPDATE SET pay_cents = EXCLUDED.pay_cents, grade_needed = EXCLUDED.grade_needed, department = EXCLUDED.department, needs_certificates = EXCLUDED.needs_certificates, by_grade = EXCLUDED.by_grade`,
      [key, a.role.trim().replace(/\s+/g, ' '), next.payCents, next.gradeNeeded, next.department, JSON.stringify(next.needsCertificates), JSON.stringify(next.byGrade)]
    )
    await roleSaved(ctx, key)
  },

  async 'price.client'(ctx, a) {
    if (!(await getClient(ctx.tx, a.clientId))) throw new Refused({ code: 'not-found', message: 'That client no longer exists.' })
    if (a.pct === null) {
      const { rows: gone } = await ctx.tx.query('DELETE FROM client_discounts WHERE client_id = $1 RETURNING 1', [a.clientId])
      if (gone.length) await emitRemoved(ctx, 'clientDiscount', a.clientId)
      return
    }
    await ctx.tx.query(`INSERT INTO client_discounts (client_id, pct) VALUES ($1, $2) ON CONFLICT (client_id) DO UPDATE SET pct = EXCLUDED.pct`, [a.clientId, a.pct])
    await emit(ctx, 'clientDiscount', a.clientId, await getClientDiscount(ctx.tx, a.clientId))
  },

  async 'cost.paid'(ctx, a) {
    if (a.on === null) {
      const { rows: gone } = await ctx.tx.query('DELETE FROM cost_payments WHERE timesheet_id = $1 RETURNING 1', [a.id])
      if (gone.length) await emitRemoved(ctx, 'costPaid', a.id)
      return
    }
    const t = await getTimesheet(ctx.tx, a.id)
    if (t?.status !== 'approved') throw new Refused({ code: 'conflict', message: 'Only an approved timesheet is marked paid. Approve it first.' })
    if ((await getCostPaid(ctx.tx, a.id))?.paidOn === a.on) return
    await ctx.tx.query(`INSERT INTO cost_payments (timesheet_id, paid_on) VALUES ($1, $2) ON CONFLICT (timesheet_id) DO UPDATE SET paid_on = EXCLUDED.paid_on`, [a.id, a.on])
    await emit(ctx, 'costPaid', a.id, await getCostPaid(ctx.tx, a.id))
  },

  /** What a damage statement's line asks the client for (ADR 0252, step 2), kept by its fault's id; null goes back to the default. */
  async 'damage.charge'(ctx, a) {
    if (a.ask === null) {
      const { rows: gone } = await ctx.tx.query('DELETE FROM damage_charges WHERE fault_id = $1 RETURNING 1', [a.id])
      if (gone.length) await emitRemoved(ctx, 'damageCharge', a.id)
      return
    }
    if (!(await getFault(ctx.tx, a.id))) throw new Refused({ code: 'not-found', message: 'That damage or loss was never saved.' })
    const cents = a.ask === 'amount' ? a.cents : null
    const was = await getDamageCharge(ctx.tx, a.id)
    if (was && was.ask === a.ask && was.cents === cents) return
    await ctx.tx.query(
      `INSERT INTO damage_charges (fault_id, ask, cents) VALUES ($1, $2, $3) ON CONFLICT (fault_id) DO UPDATE SET ask = EXCLUDED.ask, cents = EXCLUDED.cents`,
      [a.id, a.ask, cents]
    )
    await emit(ctx, 'damageCharge', a.id, await getDamageCharge(ctx.tx, a.id))
  },

  /** Whether a job's damage statement adds VAT to its charges (ADR 0252, step 2). */
  async 'damage.vat'(ctx, a) {
    if (!(await getProject(ctx.tx, a.projectId))) throw new Refused({ code: 'not-found', message: 'That job was never saved.' })
    if ((await getDamageStatement(ctx.tx, a.projectId))?.vat === a.on) return
    await ctx.tx.query(`INSERT INTO damage_statements (project_id, vat) VALUES ($1, $2) ON CONFLICT (project_id) DO UPDATE SET vat = EXCLUDED.vat`, [a.projectId, a.on])
    await emit(ctx, 'damageStatement', a.projectId, await getDamageStatement(ctx.tx, a.projectId))
  },

  /** The statement went to the client from the office's own mail or by hand (user flows of 14 December 2026, finding 4). */
  async 'damage.sentOtherwise'(ctx, a) {
    if (!(await getProject(ctx.tx, a.projectId))) throw new Refused({ code: 'not-found', message: 'That job was never saved.' })
    if (!!(await getDamageStatement(ctx.tx, a.projectId))?.sentOtherwise === a.on) return
    await ctx.tx.query(
      `INSERT INTO damage_statements (project_id, sent_otherwise_at, sent_otherwise_by) VALUES ($1, CASE WHEN $2 THEN now() END, $3)
       ON CONFLICT (project_id) DO UPDATE SET sent_otherwise_at = EXCLUDED.sent_otherwise_at, sent_otherwise_by = EXCLUDED.sent_otherwise_by`,
      [a.projectId, a.on, a.on ? (ctx.user?.id ?? null) : null],
    )
    await emit(ctx, 'damageStatement', a.projectId, await getDamageStatement(ctx.tx, a.projectId))
  },

  /** What became of a job there's no invoice for here (ADR 0306), or null to take that back. Said the same again, it stays as it was first said. */
  async 'billing.said'(ctx, a) {
    if (a.how === null) {
      const { rows: gone } = await ctx.tx.query('DELETE FROM job_billing WHERE project_id = $1 RETURNING 1', [a.projectId])
      if (gone.length) await emitRemoved(ctx, 'jobBilling', a.projectId)
      return
    }
    if (!(await getProject(ctx.tx, a.projectId))) throw new Refused({ code: 'not-found', message: 'That job was never saved.' })
    if ((await getJobBilling(ctx.tx, a.projectId))?.how === a.how) return
    await ctx.tx.query(
      `INSERT INTO job_billing (project_id, how, said_by) VALUES ($1, $2, $3)
       ON CONFLICT (project_id) DO UPDATE SET how = EXCLUDED.how, said_at = now(), said_by = EXCLUDED.said_by`,
      [a.projectId, a.how, ctx.user?.id ?? null]
    )
    await emit(ctx, 'jobBilling', a.projectId, await getJobBilling(ctx.tx, a.projectId))
  },
}

/**
 * Put a deleted version back (ADR 0135), as it was, unless the job has a draft of its own since or is settled. A server
 * route (finance/email-routes.ts), not a command: no device has the version any more to show while it waits.
 */
export async function restoreQuote(ctx: Ctx, id: string): Promise<Quote> {
  const q = await getQuote(ctx.tx, id, true, true)
  if (!q) throw new Refused({ code: 'not-found', message: 'That quote is no longer here.' })
  if (!(await isDeleted(ctx.tx, id))) return q
  if (q.status === 'draft') {
    const versions = await quotesOf(ctx.tx, q.projectId)
    const draft = versions.find((v) => v.status === 'draft')
    if (draft) throw new Refused({ code: 'conflict', message: `Version ${draft.version} is the job's draft now, and a job has one at a time. Delete it or mark it sent first.` })
    const invoiced = versions.find((v) => v.invoicedOn)
    if (invoiced) throw new Refused({ code: 'conflict', message: `Version ${invoiced.version} is invoiced, so the job's quote is settled: a draft can't come back to it.` })
  }
  await ctx.tx.query('UPDATE quotes SET deleted_at = NULL WHERE id = $1', [id])
  await emitQuote(ctx, id)
  for (const e of await emailsOf(ctx.tx, id)) await emit(ctx, 'quoteEmail', e, await getQuoteEmail(ctx.tx, e))
  return q
}
