import type { SubhireOrder, SubhireOrderCost } from '../subhire.ts'
import { billingOf, billingSettled, quoteStanding, type Billing, type JobBilling, type UnbilledWhy } from '../billing.ts'
import type { DamageCharge, DamageStatement } from '../damage.ts'
import type { CommandArgs, Mutation } from '../commands.ts'
import { daysBetween, eachDay, tidyDepartment, tidyNeeds, tradesAs, type CertificateKind } from '../crew.ts'
import { isGrade, type Grade } from '../grades.ts'
import { irishToday } from '../day.ts'
import { STOPPED } from '../jobs.ts'
import { readsMoney } from '../reading.ts'
import { DEFAULT_CREW_PER_CAR } from '../travel.ts'
import {
  amount,
  csvText,
  DEFAULT_VALID_DAYS,
  FIRST_CLIENT_SHOWS,
  deleteTyped,
  QUOTE_SETTINGS_ID,
  moneyMonth,
  quoteTotals,
  roleKey,
  roleHasDefaults,
  gradeRatesWith,
  payAtGrade,
  priceAtGrade,
  tidyGradeRates,
  type GradeRates,
  VAT_LABELS,
  VAT_RATES,
  vatPeriodOf,
  type ClientDiscount,
  type CostPaid,
  type CrewToQuote,
  type KitToQuote,
  type Package,
  type ProductPrice,
  PRODUCT_RULE,
  type Quote,
  type QuoteEmail,
  type QuoteEntities,
  type QuoteSettings,
  type RateRule,
  type QuoteTotals,
  type RolePrice,
  type VatRate,
  validUntil,
} from '../quotes.ts'
import { mergeDraft } from '../draft-merge.ts'
import { jobForDraft, jobMark, jobMoves, moveWords, quotedJob, type MoveKind, type QuotedJob } from '../quoted-job.ts'
import { atPickWhy, notCharged } from '../kit.ts'
import { DEPARTMENT_LABELS } from '../stock.ts'
import { invoiceOf, timesheetTotal } from '../timesheets.ts'
import type { View } from './client-types.ts'
import type { CrewView } from './crew-view.ts'
import type { JobsView, JobView } from './jobs-view.ts'
import type { KitView } from './kit-view.ts'
import type { TimesheetRow, TimesheetsView } from './timesheets-view.ts'
import { ordersOf } from './subhire-view.ts'

/**
 * Money on a device (ADR 0042): the price list, each job's quotes and the
 * one that counts, and what the director looks at: by month, what's
 * quoted, confirmed and invoiced; who still owes; what's owed to
 * freelancers; and each job's margin. Worked out from what the device
 * holds, with this person's own waiting changes laid over it, so it works
 * with no signal. A role that can't see money is sent none of it, so for
 * it all of this is empty.
 */

export interface QuoteView extends Quote {
  pending: boolean
  /**
   * Its number is this device's guess, made with no signal, until the server gives it (audit of the quote flow,
   * 8 November 2026, finding 20): another device's quote sent first takes it, and this one gets the next.
   */
  numberPending?: true
  totals: QuoteTotals
  /** The job's newest version. An older one is kept to read, as it went to the client. */
  latest: boolean
  /** The emails it went to the client in (ADR 0101), newest first; none for one sent another way. */
  emails: QuoteEmail[]
  /**
   * The job has moved since this version went (ADR 0307), on the version that counts: with the client or said yes to, not
   * invoiced, and with no draft over it, as that's the answer to it.
   */
  moved?: Moved
}

/** How a job stands now against the version of its quote that went (ADR 0307). */
export interface Moved {
  /** What of it: its days, its venue, its client, how a dry hire gets there. */
  what: MoveKind[]
  /** The job as it is, and its mark, which is what the office says the version stands for. */
  now: QuotedJob
  mark: string
  /** The office has said the version stands for the job as it is now. */
  stands: boolean
}

/** What moved under a version, each in words: "Days: Sat 3 Jan to Wed 7 Jan (5 days), was Sat 3 Jan". */
export const movedLines = (q: Pick<QuoteView, 'forJob' | 'moved'>, today?: string): string[] =>
  q.forJob && q.moved ? moveWords(q.moved.what, q.forJob, q.moved.now, today).map((w) => `${w.label}: ${w.now}, was ${w.was}`) : []

/** A freelancer's approved timesheet as a cost, and whether they've been paid. */
export interface CostRow {
  row: TimesheetRow
  cents: number
  /** The day the office marked it paid. */
  paidOn: string | undefined
  pending: boolean
}

export interface JobMoney {
  job: JobView
  /** The quote that counts: the invoiced one, or else the newest that isn't a draft. */
  current: QuoteView | undefined
  /** Its net, before VAT; nothing for a quote turned down. */
  quoted: number
  /** Freelancers' approved timesheets on the job. */
  costs: number
  /** Freelancers booked on it whose timesheets aren't approved yet, at their booked days and rate. */
  toCome: number
  /**
   * What kit hired in for it costs (ADR 0254; audit of 22 December 2026, finding 14): every priced line of its orders to
   * suppliers that aren't cancelled, and, for kit with no price agreed yet, what the quote says it costs us (ADR 0370).
   * A job that lost money on hiring in showed a good margin without it.
   */
  hires: number
  /**
   * Of `hires`, what isn't agreed with a supplier yet (ADR 0370): the quote's own "Costs us" for kit hired in that has no
   * order, or an order with no price. It stands in until a supplier's price replaces it, and is said as from the quote.
   */
  hiresAtQuoteCost: number
  /** Lines on those orders with no price agreed yet and no cost on the quote, which the margin can't count. */
  hiresUnpriced: number
  /** Products hired in on the job's kit with no order to a supplier and no cost on the quote, which the margin can't count either (ADR 0370). */
  hiresUnordered: number
  /** What's left of the quote once freelancers and suppliers are paid: quoted less costs, those to come and hires. Null with no quote. */
  margin: number | null
  /**
   * Why the quote that counts is set aside, so it counts nowhere: not quoted, owed or in the margin. The job is cancelled or
   * lost (audit, 20 October 2026, finding 30), or the office said there's nothing to charge for it (ADR 0306). Once it's
   * invoiced, a cancellation fee say, it counts.
   */
  setAside: 'stopped' | 'nothing' | undefined
}

export interface MonthMoney {
  key: string
  label: string
  /** Quotes sent, accepted or invoiced, net, by the month the job starts. */
  quoted: number
  /** Of those, the ones the client accepted. */
  confirmed: number
  /** Of those, the ones invoiced. */
  invoiced: number
  /** Freelancers' approved timesheets, by the month of their last day. */
  costs: number
  /**
   * What was lost, net, by the month the job starts (Move 10 of the sweep of 6 November 2026): quotes turned down, and the
   * quote on a job marked lost that wasn't invoiced. Never in Quoted. A job whose dates passed with no answer isn't in it until
   * someone marks it lost: Money names those apart.
   */
  lost: number
}

export interface OwedBy {
  client: string
  clientId: string | null
  /** Accepted, not paid: VAT included, as the invoice asks. */
  cents: number
  /** Of that, what's been invoiced: the rest isn't asked for yet (audit finding 29). */
  invoiced: number
  quotes: { job: JobView; quote: QuoteView }[]
}

/** What a call for a role starts with, as far as it's set (ADR 0235). */
export interface RoleDefaults {
  payCents?: number
  gradeNeeded?: Grade
  department?: string
  needsCertificates: CertificateKind[]
  /** Grades with a price or a day rate of their own (ADR 0236). */
  byGrade: GradeRates
}

export interface MoneyView {
  /** A job's versions, newest first. */
  quotesOf(jobId: string): QuoteView[]
  /** The job's draft, if it has one being put together. */
  draftOf(jobId: string): QuoteView | undefined
  currentOf(jobId: string): QuoteView | undefined
  quote(id: string): QuoteView | undefined
  /** A product's day price, a role's, a client's discount: undefined for none set. */
  productPrice(modelId: string): number | undefined
  /** A product's rate rule: since ADR 0222 the one every product is charged by, a week as three days and a month as eight. */
  productRate(modelId: string): RateRule | undefined
  /** A role's price for a day; with a grade, that grade's own where it has one (ADR 0236). */
  rolePrice(role: string, grade?: number | null): number | undefined
  /** The day rate a role's crew are asked for at; with a grade, that grade's own where it has one. */
  rolePay(role: string, grade?: number | null): number | undefined
  discountOf(clientId: string | null | undefined): number | undefined
  /** The packages on the price list (ADR 0087), by name, each marked while this device's change is on its way. */
  packages: (Package & { pending: boolean })[]
  package(id: string): (Package & { pending: boolean }) | undefined
  /** Whether this device's own change to a price is still on its way. */
  pricePending(kind: 'product' | 'role' | 'client', key: string): boolean
  /** Every role with a price, and every role crew have been asked for, by name. */
  roles: { role: string; cents: number | undefined; booked: number | undefined }[]
  /** What a call for a role starts with (ADR 0235): what's set for it, each left out until it is. */
  roleDefaults(role: string): RoleDefaults
  /**
   * The day rate a crew line's crew are booked at (ADR 0089): its crew call's, with those holding a place at their own rate (ADR 0167), else the rate anyone's been booked at
   * for its role; undefined when nobody has.
   */
  bookedRate(jobId: string, line: { ref: string | null; what: string }): number | undefined
  /** A job's kit and crew, as a new quote is built from them. */
  sourceOf(jobId: string): { kit: KitToQuote[]; crew: CrewToQuote[] }
  /** The job as a quote sent now would be for it (ADR 0307), with the days of each of its kit lines and crew calls. */
  jobNow(jobId: string, forName?: string): QuotedJob | undefined
  /** Each job with a quote or a freelancer's cost, soonest first. */
  jobs: JobMoney[]
  job(jobId: string): JobMoney | undefined
  months: MonthMoney[]
  /** Clients with accepted quotes not paid, most owed first. A job cancelled or lost counts only once invoiced. */
  owed: OwedBy[]
  /**
   * The jobs left out of what's owed as their accepted quote is billed outside the app (ADR 0306): quoted before it took the
   * billing over, or marked billed elsewhere. Whether those are paid is for the accounts to say.
   */
  billedOutside: JobMoney[]
  /** Where a job's billing stands (ADR 0306), a job with no quote's too. */
  billing(job: JobView, today: string): Billing
  /** What the office said of it is still on its way from this device. */
  billingPending(jobId: string): boolean
  /** Approved timesheets not marked paid, oldest first. */
  costsOwed: CostRow[]
  /** Paid lately, newest first. */
  costsPaid: CostRow[]
  /** What a damage statement's line asks the client for (ADR 0252), where the office has said, by its fault; marked while on its way. */
  damageCharge(faultId: string): (DamageCharge & { pending?: boolean }) | undefined
  /** A job's damage statement, where the office has set something on it (whether VAT is added); marked while on its way. */
  damageStatement(projectId: string): (DamageStatement & { pending?: boolean }) | undefined
  /** Anything to show at all: a quote, a price or a cost. */
  any: boolean
  /** What every printed quote says (ADR 0084): the next number, the terms, the bank details. */
  quoting: QuoteSettings & { pending: boolean }
  /** The number the next quote sent will get, as the server will give it, unless another device's goes first. */
  nextNumber: number
}

type Tables = { [E in keyof QuoteEntities]: Record<string, QuoteEntities[E]> }

export function moneyView(
  entities: Partial<Tables> & { subhireOrder?: Record<string, SubhireOrder>; subhireOrderCost?: Record<string, SubhireOrderCost> },
  outbox: readonly (Mutation & { appliedSeq?: number })[],
  cursor: number,
  jobs: JobsView,
  crew: CrewView,
  kit: KitView,
  timesheets: TimesheetsView
): MoneyView {
  // Snapshots saved before money, and a role sent none of it, have no tables for it.
  const quotes = new Map<string, Quote & { pending: boolean }>(Object.values(entities.quote ?? {}).map((q) => [q.id, { ...q, pending: false }]))
  const products = new Map<string, ProductPrice & { pending?: boolean }>(Object.values(entities.productPrice ?? {}).map((p) => [p.id, p]))
  const roles = new Map<string, RolePrice & { pending?: boolean }>(Object.values(entities.rolePrice ?? {}).map((r) => [r.id, r]))
  const discounts = new Map<string, ClientDiscount & { pending?: boolean }>(Object.values(entities.clientDiscount ?? {}).map((d) => [d.id, d]))
  const packages = new Map<string, Package & { pending: boolean }>(Object.values(entities.package ?? {}).map((p) => [p.id, { ...p, pending: false }]))
  const paid = new Map<string, CostPaid & { pending?: boolean }>(Object.values(entities.costPaid ?? {}).map((c) => [c.id, c]))
  const charges = new Map<string, DamageCharge & { pending?: boolean }>(Object.values(entities.damageCharge ?? {}).map((c) => [c.id, c]))
  const statements = new Map<string, DamageStatement & { pending?: boolean }>(Object.values(entities.damageStatement ?? {}).map((s) => [s.id, s]))
  const billings = new Map<string, JobBilling>(Object.values(entities.jobBilling ?? {}).map((b) => [b.id, b]))
  const billingsWaiting = new Set<string>()
  // The emails each quote went in (ADR 0101), newest first; the server alone makes them, so none is ever waiting here.
  const emails = new Map<string, QuoteEmail[]>()
  for (const e of Object.values(entities.quoteEmail ?? {}).sort((x, y) => y.at.localeCompare(x.at) || y.id.localeCompare(x.id))) {
    const list = emails.get(e.quoteId) ?? []
    list.push(e)
    emails.set(e.quoteId, list)
  }
  let quoting: QuoteSettings & { pending: boolean } = {
    ...{ id: QUOTE_SETTINGS_ID, nextNumber: null, terms: '', bank: '' },
    ...entities.quoteSettings?.[QUOTE_SETTINGS_ID],
    pending: false,
  }
  const gone = { product: new Set<string>(), role: new Set<string>(), client: new Set<string>(), cost: new Set<string>() }

  // The number a quote going out now will have, worked out as the server does (ADR 0084): an earlier version's, or the
  // next, which moves on. Another device's quote sent first can take it, and then the server's number is shown once it's in.
  const unsure = new Set<string>()
  const numberOf = (q: Quote) => {
    const had = q.number ?? [...quotes.values()].find((v) => v.projectId === q.projectId && v.number && !unsure.has(v.id))?.number
    if (had) return had
    // A number already guessed for another version of this job's quote is the same guess.
    const guessed = [...quotes.values()].find((v) => v.projectId === q.projectId && v.number && unsure.has(v.id))?.number
    unsure.add(q.id)
    if (guessed) return guessed
    const n = Math.max(quoting.nextNumber ?? 1, Math.max(0, ...[...quotes.values()].map((v) => v.number ?? 0)) + 1)
    quoting = { ...quoting, nextNumber: n + 1, pending: true }
    return n
  }

  // The job as a quote saved or sent now is for it (ADR 0307), as the server will read it.
  const jobsById = new Map(jobs.jobs.map((j) => [j.id, j]))
  const jobNow = (id: string, forName?: string): QuotedJob | undefined => {
    const job = jobsById.get(id)
    return job && quotedJob({ ...job, kit: kit.byJob.get(id) ?? [] }, forName)
  }
  const goesFor = (q: Quote): Pick<Quote, 'forJob'> => {
    const forJob = jobNow(q.projectId, q.forName)
    return forJob ? { forJob } : {}
  }

  for (const m of outbox) {
    if (m.appliedSeq !== undefined && m.appliedSeq <= cursor) continue
    switch (m.name) {
      case 'quote.save': {
        const said = m.args as CommandArgs<'quote.save'>
        const was = quotes.get(said.id)
        if (was && was.status !== 'draft') break
        // As the server takes in what changed elsewhere since the save's base (ADR 0113).
        const a = was && said.base ? mergeDraft(was, said, said.base).save : said
        if (!was && [...quotes.values()].some((q) => q.projectId === a.projectId && q.status === 'draft')) break
        const versions = [...quotes.values()].filter((q) => q.projectId === a.projectId)
        const version = was?.version ?? Math.max(0, ...versions.map((q) => q.version)) + 1
        const before = was ?? versions.sort((x, y) => y.version - x.version)[0]
        const shows = was ? was.clientShows : (before?.clientShows ?? FIRST_CLIENT_SHOWS)
        const forName = a.forName !== undefined ? a.forName : (was?.forName ?? before?.forName ?? '')
        const job = jobNow(was?.projectId ?? a.projectId, forName)
        // As the server takes in what changed elsewhere since the save's base (ADR 0113).
        quotes.set(a.id, {
          id: a.id,
          projectId: was?.projectId ?? a.projectId,
          version,
          status: 'draft',
          lines: a.lines,
          discountPct: a.discountPct,
          notes: a.notes,
          madeAt: was?.madeAt ?? m.createdAt,
          savedAt: m.createdAt,
          sentOn: null,
          answeredOn: null,
          invoicedOn: null,
          invoiceRef: '',
          paidOn: null,
          // Kept from the draft, or the version before, when the save doesn't say them, as the server does.
          number: was?.number ?? null,
          validDays: a.validDays ?? before?.validDays ?? DEFAULT_VALID_DAYS,
          depositPct: a.depositPct !== undefined ? a.depositPct : (before?.depositPct ?? null),
          agreedCents: a.agreedCents !== undefined ? a.agreedCents : (was?.agreedCents ?? null),
          mealsProvided: a.mealsProvided ?? before?.mealsProvided ?? false,
          travelKm: a.travelKm !== undefined ? a.travelKm : (before?.travelKm ?? null),
          ...((a.accommodationProvided ?? before?.accommodationProvided) ? { accommodationProvided: true } : {}),
          ...((a.deliveryBy !== undefined ? a.deliveryBy : before?.deliveryBy) ? { deliveryBy: (a.deliveryBy !== undefined ? a.deliveryBy : before?.deliveryBy)! } : {}),
          ...((a.deliveryTrips !== undefined ? a.deliveryTrips : before?.deliveryTrips) ? { deliveryTrips: (a.deliveryTrips !== undefined ? a.deliveryTrips : before?.deliveryTrips)! } : {}),
          ...((a.deliveryEachDay ?? before?.deliveryEachDay) ? { deliveryEachDay: true } : {}),
          ...((a.deliveryCents !== undefined ? a.deliveryCents : before?.deliveryCents) != null ? { deliveryCents: (a.deliveryCents !== undefined ? a.deliveryCents : before?.deliveryCents)! } : {}),
          forName,
          // What the client is shown (ADR 0295): the draft's own, else as the version before, else each group's total alone.
          ...(shows ? { clientShows: shows } : {}),
          // Its picture of the screens in the venue (ADR 0326): the draft's own, else a copy of the version before's.
          ...(before?.picture ? { picture: before.picture } : {}),
          // The job its lines are for (ADR 0307), as the server settles it on every save.
          ...(job ? { forJob: jobForDraft(a.lines, before?.forJob, job) } : {}),
          pending: true,
        })
        break
      }
      case 'quote.sent': {
        const a = m.args as CommandArgs<'quote.sent'>
        const was = quotes.get(a.id)
        if (was?.status === 'draft') quotes.set(a.id, { ...was, status: 'sent', sentOn: a.on, number: numberOf(was), ...goesFor(was), pending: true })
        break
      }
      case 'quote.stands': {
        const a = m.args as CommandArgs<'quote.stands'>
        const was = quotes.get(a.id)
        if (!was || was.status === 'draft' || (was.stands?.for ?? null) === a.for) break
        const { stands: _, ...rest } = was
        quotes.set(a.id, { ...rest, ...(a.for ? { stands: { for: a.for, at: m.createdAt, by: null } } : {}), pending: true })
        break
      }
      case 'quote.shows': {
        const a = m.args as CommandArgs<'quote.shows'>
        const was = quotes.get(a.id)
        if (was?.status === 'draft') quotes.set(a.id, { ...was, clientShows: a.shows, pending: true })
        break
      }
      case 'quote.answer': {
        const a = m.args as CommandArgs<'quote.answer'>
        const was = quotes.get(a.id)
        if (!was || was.invoicedOn) break
        if (a.answer === 'none') quotes.set(a.id, { ...was, status: was.status === 'draft' ? 'draft' : 'sent', answeredOn: null, declinedWhy: null, declinedNote: '', pending: true })
        else
          quotes.set(a.id, {
            ...was,
            status: a.answer,
            answeredOn: a.on,
            sentOn: was.sentOn ?? a.on,
            number: was.status === 'draft' ? numberOf(was) : (was.number ?? null),
            // Answered straight from a draft, it went all the same, so it keeps the job as if marked sent.
            ...(was.status === 'draft' ? goesFor(was) : {}),
            declinedWhy: a.answer === 'declined' ? (a.why ?? null) : null,
            declinedNote: a.answer === 'declined' ? (a.note ?? '').trim() : '',
            pending: true,
          })
        break
      }
      // Gone from this device at once (ADR 0135); putting one back waits for the server, which has it.
      case 'quote.delete': {
        const a = m.args as CommandArgs<'quote.delete'>
        const was = quotes.get(a.id)
        if (was && deleteTyped(was, a.typed)) quotes.delete(a.id)
        break
      }
      // An amendment dropped (ADR 0173): gone at once; the server refuses it for a version that went, or a job's only one.
      case 'quote.drop': {
        const a = m.args as CommandArgs<'quote.drop'>
        if (quotes.get(a.id)?.status === 'draft') quotes.delete(a.id)
        break
      }
      case 'quote.invoiced': {
        const a = m.args as CommandArgs<'quote.invoiced'>
        const was = quotes.get(a.id)
        if (was?.status === 'accepted' && !(a.on === null && was.paidOn)) quotes.set(a.id, { ...was, invoicedOn: a.on, invoiceRef: a.on ? a.ref : '', pending: true })
        break
      }
      case 'quote.paid': {
        const a = m.args as CommandArgs<'quote.paid'>
        const was = quotes.get(a.id)
        if (was?.invoicedOn) quotes.set(a.id, { ...was, paidOn: a.on, pending: true })
        break
      }
      case 'price.product': {
        const a = m.args as CommandArgs<'price.product'>
        if (a.dayCents === null) products.delete(a.modelId)
        else {
          // Every product by the one rule, as the server sets it (ADR 0222).
          products.set(a.modelId, { id: a.modelId, dayCents: a.dayCents, rate: PRODUCT_RULE, pending: true })
        }
        gone.product.add(a.modelId)
        break
      }
      case 'package.save': {
        const a = m.args as CommandArgs<'package.save'>
        packages.set(a.id, { ...a, name: a.name.trim(), notes: a.notes.trim(), pending: true })
        break
      }
      case 'package.remove': {
        const a = m.args as CommandArgs<'package.remove'>
        packages.delete(a.id)
        break
      }
      case 'price.role': {
        const a = m.args as CommandArgs<'price.role'>
        const key = roleKey(a.role)
        const next = { ...roles.get(key), id: key, role: a.role.trim().replace(/\s+/g, ' '), dayCents: a.dayCents, pending: true }
        // With nothing else set for the role (ADR 0235), no price is no record.
        if (roleHasDefaults(next)) roles.set(key, next)
        else roles.delete(key)
        gone.role.add(key)
        break
      }
      case 'role.defaults': {
        const a = m.args as CommandArgs<'role.defaults'>
        const key = roleKey(a.role)
        const was = roles.get(key)
        const next = {
          dayCents: null,
          ...was,
          id: key,
          role: was?.role ?? a.role.trim().replace(/\s+/g, ' '),
          ...(a.payCents !== undefined ? { payCents: a.payCents } : {}),
          ...(a.gradeNeeded !== undefined ? { gradeNeeded: a.gradeNeeded } : {}),
          ...(a.department !== undefined ? { department: a.department ? tidyDepartment(a.department) : null } : {}),
          ...(a.needsCertificates !== undefined ? { needsCertificates: tidyNeeds(a.needsCertificates) } : {}),
          ...(a.grades !== undefined ? { byGrade: gradeRatesWith(was?.byGrade, a.grades) } : {}),
          pending: true,
        }
        if (roleHasDefaults(next)) roles.set(key, next)
        else roles.delete(key)
        gone.role.add(key)
        break
      }
      case 'price.client': {
        const a = m.args as CommandArgs<'price.client'>
        if (a.pct === null) discounts.delete(a.clientId)
        else discounts.set(a.clientId, { id: a.clientId, pct: a.pct, pending: true })
        gone.client.add(a.clientId)
        break
      }
      case 'quoting.update': {
        const a = m.args as CommandArgs<'quoting.update'>
        quoting = { ...quoting, id: QUOTE_SETTINGS_ID, nextNumber: a.nextNumber, terms: a.terms, bank: a.bank, pending: true }
        break
      }
      case 'quoting.email': {
        const a = m.args as CommandArgs<'quoting.email'>
        quoting = { ...quoting, emailQuotes: a.on, pending: true }
        break
      }
      case 'quoting.quoteCc': {
        const a = m.args as CommandArgs<'quoting.quoteCc'>
        // Left out when none, as the server sends it.
        const { quoteCc: _was, ...rest } = quoting
        quoting = { ...rest, ...(a.people.length ? { quoteCc: [...new Set(a.people)] } : {}), pending: true }
        break
      }
      case 'quoting.delivery': {
        const a = m.args as CommandArgs<'quoting.delivery'>
        quoting = { ...quoting, deliveryCentsPerKm: a.centsPerKm, pending: true }
        if (a.baseCents !== undefined) quoting.deliveryBaseCents = a.baseCents
        if (a.baseKm !== undefined) quoting.deliveryBaseKm = a.baseKm
        // Taken off reads as never set, as the server gives it.
        if (a.centsPerKm === null) delete quoting.deliveryCentsPerKm
        if (a.baseCents === null) delete quoting.deliveryBaseCents
        if (a.baseKm === null) delete quoting.deliveryBaseKm
        break
      }
      case 'quoting.ownKit': {
        const a = m.args as CommandArgs<'quoting.ownKit'>
        quoting = { ...quoting, ownKitCostPct: a.costPct, pending: true }
        break
      }
      case 'quoting.marginTarget': {
        const a = m.args as CommandArgs<'quoting.marginTarget'>
        quoting = { ...quoting, marginTargetPct: a.pct, pending: true }
        break
      }
      case 'quoting.reducedDays': {
        const a = m.args as CommandArgs<'quoting.reducedDays'>
        quoting = { ...quoting, reducedDayPct: a.pct, pending: true }
        break
      }
      case 'quoting.damageEmail': {
        const a = m.args as CommandArgs<'quoting.damageEmail'>
        quoting = { ...quoting, emailDamage: a.on, pending: true }
        break
      }
      case 'quoting.online': {
        const a = m.args as CommandArgs<'quoting.online'>
        quoting = { ...quoting, acceptOnline: a.on, pending: true }
        break
      }
      case 'quoting.travel': {
        const a = m.args as CommandArgs<'quoting.travel'>
        // The day the fuel price was set moves only when the price does, as on the server.
        const same = a.fuelCentsPerLitre === (quoting.fuelCentsPerLitre ?? null)
        const fuelSetOn = same ? (quoting.fuelSetOn ?? null) : a.on
        const fuelMonth = a.fuelMonth !== undefined ? a.fuelMonth : same ? (quoting.fuelMonth ?? null) : null
        quoting = {
          ...quoting,
          id: QUOTE_SETTINGS_ID,
          travelFromKm: a.travelFromKm,
          fuelCentsPerLitre: a.fuelCentsPerLitre,
          litresPer100Km: a.litresPer100Km,
          perDiemCents: a.perDiemCents,
          fuelSetOn,
          fuelAuto: a.fuelAuto ?? quoting.fuelAuto ?? true,
          fuelMonth,
          crewPerCar: a.crewPerCar ?? quoting.crewPerCar ?? DEFAULT_CREW_PER_CAR,
          ...(a.stayFromKm !== undefined ? { stayFromKm: a.stayFromKm } : {}),
          ...(a.roomCents !== undefined && a.roomCents !== null ? { roomCents: a.roomCents } : {}),
          pending: true,
        }
        // A room price taken off reads as never set, as the server gives it (ADR 0156).
        if (a.roomCents === null) delete quoting.roomCents
        break
      }
      case 'cost.paid': {
        const a = m.args as CommandArgs<'cost.paid'>
        if (a.on === null) paid.delete(a.id)
        else paid.set(a.id, { id: a.id, paidOn: a.on, pending: true })
        gone.cost.add(a.id)
        break
      }
      case 'damage.charge': {
        const a = m.args as CommandArgs<'damage.charge'>
        if (a.ask === null) charges.delete(a.id)
        else charges.set(a.id, { id: a.id, ask: a.ask, cents: a.ask === 'amount' ? a.cents : null, pending: true })
        break
      }
      case 'damage.vat': {
        const a = m.args as CommandArgs<'damage.vat'>
        statements.set(a.projectId, { ...statements.get(a.projectId), id: a.projectId, vat: a.on, pending: true })
        break
      }
      case 'damage.sentOtherwise': {
        const a = m.args as CommandArgs<'damage.sentOtherwise'>
        const was = statements.get(a.projectId)
        statements.set(a.projectId, { vat: false, ...was, id: a.projectId, sentOtherwise: a.on ? (was?.sentOtherwise ?? { at: m.createdAt, by: null }) : null, pending: true })
        break
      }
      case 'billing.said': {
        const a = m.args as CommandArgs<'billing.said'>
        if (a.how === null) billings.delete(a.projectId)
        // Said the same again, it stays as it was first said, as the server keeps it.
        else if (billings.get(a.projectId)?.how !== a.how) billings.set(a.projectId, { id: a.projectId, how: a.how, at: m.createdAt, by: null })
        billingsWaiting.add(a.projectId)
        break
      }
    }
  }

  // Each job's versions, newest first, with their sums.
  const byJob = new Map<string, QuoteView[]>()
  for (const q of quotes.values()) {
    const list = byJob.get(q.projectId) ?? []
    list.push({ ...q, totals: quoteTotals(q), latest: false, emails: emails.get(q.id) ?? [], ...(unsure.has(q.id) && q.pending ? { numberPending: true as const } : {}) })
    byJob.set(q.projectId, list)
  }
  const views = new Map<string, QuoteView>()
  for (const list of byJob.values()) {
    list.sort((a, b) => b.version - a.version || a.id.localeCompare(b.id))
    list[0]!.latest = true
    for (const q of list) views.set(q.id, q)
  }
  const currentOf = (jobId: string) => {
    const list = byJob.get(jobId) ?? []
    return list.find((q) => q.invoicedOn) ?? list.find((q) => q.status !== 'draft')
  }

  // Whether each job has moved since the version that counts went (ADR 0307). Not for one that's invoiced, turned down, on a
  // job that isn't going ahead or that the office said is billed elsewhere, nor while a new version is being made.
  for (const [id, list] of byJob) {
    const job = jobsById.get(id)
    const q = currentOf(id)
    if (!job || !q?.forJob || q.invoicedOn || q.status === 'declined' || STOPPED.includes(job.status) || billings.has(id) || list.some((v) => v.status === 'draft')) continue
    const now = quotedJob(job)
    const what = jobMoves(q, q.forJob, now)
    if (!what.length) continue
    const mark = jobMark(now)
    q.moved = { what, now, mark, stands: q.stands?.for === mark }
  }

  // Freelancers' costs, from their approved timesheets.
  const costOf = (row: TimesheetRow): CostRow => {
    const p = paid.get(row.offer.id)
    return { row, cents: row.total.total, paidOn: p?.paidOn, pending: !!p?.pending || gone.cost.has(row.offer.id) }
  }
  const approved = timesheets.approved.map(costOf)
  const lastDay = (r: TimesheetRow) => [...(r.timesheet?.days ?? r.offer.days)].sort().at(-1) ?? r.call.end

  // What each job's orders to suppliers come to (ADR 0254), from the prices this device was sent and the changes still
  // waiting to go: an order that stands, a line still on it. So an order made a moment ago is in the margin at once.
  const hired = new Map<string, { cents: number; priced: Set<string>; unpriced: string[] }>()
  const standing = ordersOf(entities, outbox, cursor, true)
  for (const o of standing.orders.values()) {
    if (!o.projectId || o.status === 'cancelled') continue
    const h = hired.get(o.projectId) ?? { cents: 0, priced: new Set<string>(), unpriced: [] }
    const prices = new Map((standing.costs.get(o.id)?.lines ?? []).map((l) => [l.modelId, l.cents]))
    for (const l of o.lines) {
      const cents = prices.get(l.modelId)
      if (typeof cents === 'number') {
        h.cents += cents
        h.priced.add(l.modelId)
      } else h.unpriced.push(l.modelId)
    }
    hired.set(o.projectId, h)
  }

  // Each job's margin: the quote that counts, less what freelancers are paid and are still to be, and what suppliers are.
  const jobMoney = new Map<string, JobMoney>()
  const people = new Map(crew.people.map((p) => [p.id, p]))
  for (const job of jobs.jobs) {
    const current = currentOf(job.id)
    let costs = 0
    let toCome = 0
    for (const call of job.calls) {
      for (const o of call.offers) {
        const row = timesheets.row(o.id)
        if (row?.state === 'approved') costs += row.total.total
        else if (call.status === 'open' && o.status === 'confirmed' && people.get(o.personId)?.kind === 'freelancer')
          toCome += (row?.timesheet ? row.total : timesheetTotal({ days: o.days, dayRateCents: o.dayRateCents, extras: [] })).total
      }
    }
    // Kit hired in with no price agreed yet (ADR 0370): the quote's own "Costs us" for it stands in, once a product, until
    // a supplier's price replaces it. Where the quote says no cost either, it is counted, so the margin never reads as if
    // the hire were free. A job that isn't going ahead owes only what was agreed.
    const ordered = hired.get(job.id)
    const quoteCost = new Map<string, number>()
    for (const l of current?.lines ?? []) {
      if (l.kind === 'kit' && l.modelId && l.subhireQty && l.costCents !== undefined) quoteCost.set(l.modelId, (quoteCost.get(l.modelId) ?? 0) + l.costCents)
    }
    let hiresAtQuoteCost = 0
    let hiresUnpriced = 0
    let hiresUnordered = 0
    const goingAhead = !STOPPED.includes(job.status)
    const counted = new Set(ordered?.priced)
    for (const modelId of ordered?.unpriced ?? []) {
      const cents = !goingAhead || ordered!.priced.has(modelId) ? undefined : quoteCost.get(modelId)
      if (cents === undefined) hiresUnpriced++
      else if (!counted.has(modelId)) hiresAtQuoteCost += cents
      counted.add(modelId)
    }
    if (goingAhead) {
      for (const l of kit.byJob.get(job.id) ?? []) {
        if (l.subhireQty <= 0 || counted.has(l.modelId)) continue
        counted.add(l.modelId)
        const cents = quoteCost.get(l.modelId)
        if (cents === undefined) hiresUnordered++
        else hiresAtQuoteCost += cents
      }
    }
    const hires = (ordered?.cents ?? 0) + hiresAtQuoteCost
    if (!current && !costs && !toCome && !hires && !byJob.has(job.id)) continue
    // A stopped job's quote counts nowhere until it's invoiced, here as in the months and who owes (finding 30), and nor does
    // one there's nothing to charge for (ADR 0306).
    const setAside = !current || current.invoicedOn ? undefined : STOPPED.includes(job.status) ? 'stopped' : billings.get(job.id)?.how === 'nothing' ? 'nothing' : undefined
    const counts = !!current && current.status !== 'declined' && !setAside
    const quoted = counts ? current.totals.net : 0
    jobMoney.set(job.id, { job, current, quoted, costs, toCome, hires, hiresAtQuoteCost, hiresUnpriced, hiresUnordered, margin: counts ? quoted - costs - toCome - hires : null, setAside })
  }
  const jobList = [...jobMoney.values()].sort((a, b) => (a.job.span?.start ?? '9999').localeCompare(b.job.span?.start ?? '9999') || a.job.name.localeCompare(b.job.name))

  // By month: quotes by the month their job starts, costs by the month of the last day worked.
  const months = new Map<string, MonthMoney>()
  const monthFor = (d: string) => {
    const { key, label } = moneyMonth(d)
    let m = months.get(key)
    if (!m) months.set(key, (m = { key, label, quoted: 0, confirmed: 0, invoiced: 0, costs: 0, lost: 0 }))
    return m
  }
  for (const jm of jobList) {
    const q = jm.current
    const lost = !!q && (q.status === 'declined' || (jm.job.status === 'lost' && !q.invoicedOn))
    if (q && lost) monthFor(jm.job.span?.start ?? q.sentOn ?? irishToday(new Date(q.madeAt))).lost += q.totals.net
    if (!q || q.status === 'declined' || jm.setAside) continue
    const m = monthFor(jm.job.span?.start ?? q.sentOn ?? irishToday(new Date(q.madeAt)))
    m.quoted += q.totals.net
    if (q.status === 'accepted') m.confirmed += q.totals.net
    if (q.invoicedOn) m.invoiced += q.totals.net
  }
  for (const c of approved) monthFor(lastDay(c.row)).costs += c.cents

  // Who owes: accepted quotes not yet paid, VAT and all, and of that what's invoiced.
  const owed = new Map<string, OwedBy>()
  const billedOutside: JobMoney[] = []
  for (const jm of jobList) {
    const q = jm.current
    if (!q || q.status !== 'accepted' || q.paidOn || jm.setAside) continue
    // Billed somewhere else, it's owed there: the app would never hear it was paid (ADR 0306).
    const at = billingSettled(jm.job, byJob.get(jm.job.id) ?? [], billings.get(jm.job.id))?.state
    if (at === 'before' || at === 'said') {
      billedOutside.push(jm)
      continue
    }
    const key = jm.job.client?.id ?? ''
    let o = owed.get(key)
    if (!o) owed.set(key, (o = { client: jm.job.client?.name ?? 'No client', clientId: jm.job.client?.id ?? null, cents: 0, invoiced: 0, quotes: [] }))
    o.cents += q.totals.gross
    if (q.invoicedOn) o.invoiced += q.totals.gross
    o.quotes.push({ job: jm.job, quote: q })
  }

  // Who's been asked for, so a role can be priced before anyone is booked at it.
  const roleList = new Map<string, { role: string; cents: number | undefined; booked: number | undefined }>()
  for (const r of roles.values()) roleList.set(r.id, { role: r.role, cents: r.dayCents ?? undefined, booked: undefined })
  for (const c of crew.calls) {
    const key = roleKey(c.role)
    const known = roleList.get(key)
    if (known) known.booked ??= c.dayRateCents ?? undefined
    else roleList.set(key, { role: c.role.trim(), cents: undefined, booked: c.dayRateCents ?? undefined })
  }

  const sourceOf = (jobId: string) => {
    const job = jobs.jobs.find((j) => j.id === jobId)
    if (!job) return { kit: [], crew: [] }
    const span = (s: { start: string; end: string } | undefined) => (s ? eachDay(s.start, s.end).length : 1)
    return {
      // Kit the office said isn't charged isn't for the quote (Colly, 3 December 2026).
      kit: (kit.byJob.get(jobId) ?? []).filter((l) => !notCharged(l.notes)).map(
        (l): KitToQuote => ({
          id: l.id,
          modelId: l.modelId,
          name: l.model?.name ?? 'A product',
          group: DEPARTMENT_LABELS[l.model?.department ?? 'other'],
          ...(l.phase ? { phase: l.phase.name } : {}),
          qty: l.qty,
          days: span(l.span),
          ...(l.subhireQty ? { subhireQty: l.subhireQty, supplier: l.supplier } : {}),
          ...(atPickWhy(l.notes) !== undefined ? { atPick: atPickWhy(l.notes) } : {}),
        })
      ),
      crew: job.calls
        .filter((c) => c.status === 'open')
        .map(
          (c): CrewToQuote => ({
            id: c.id,
            role: c.role,
            grade: c.gradeNeeded ?? null,
            ...(c.phase ? { phase: c.phase } : {}),
            needed: c.needed,
            days: c.days.length || 1,
            bookedCents: c.dayRateCents,
          })
        ),
    }
  }

  return {
    quotesOf: (jobId) => byJob.get(jobId) ?? [],
    draftOf: (jobId) => (byJob.get(jobId) ?? []).find((q) => q.status === 'draft'),
    currentOf,
    quote: (id) => views.get(id),
    productPrice: (modelId) => products.get(modelId)?.dayCents,
    // Every product by the one rule (ADR 0222), whatever an older price's rule was.
    productRate: () => PRODUCT_RULE,
    packages: [...packages.values()].sort((a, b) => a.name.localeCompare(b.name, 'en-IE')),
    package: (id) => packages.get(id),
    rolePrice: (role, grade) => priceAtGrade(roles.get(roleKey(role)), grade),
    rolePay: (role, grade) => payAtGrade(roles.get(roleKey(role)), grade),
    roleDefaults: (role) => {
      const r = roles.get(roleKey(role))
      return {
        ...(r?.payCents != null ? { payCents: r.payCents } : {}),
        ...(isGrade(r?.gradeNeeded) && r.gradeNeeded >= 2 ? { gradeNeeded: r.gradeNeeded } : {}),
        ...(r?.department ? { department: r.department } : {}),
        needsCertificates: tidyNeeds(r?.needsCertificates),
        byGrade: tidyGradeRates(r?.byGrade),
      }
    },
    discountOf: (clientId) => (clientId ? discounts.get(clientId)?.pct : undefined),
    pricePending: (kind, key) => (kind === 'product' ? gone.product.has(key) : kind === 'role' ? gone.role.has(roleKey(key)) : gone.client.has(key)),
    roles: [...roleList.values()].sort((a, b) => a.role.localeCompare(b.role, 'en-IE')),
    sourceOf,
    jobNow,
    bookedRate: (jobId, line) => {
      const call = line.ref ? jobs.jobs.find((j) => j.id === jobId)?.calls.find((c) => c.id === line.ref) : undefined
      // Those holding a place on it at their own rates (ADR 0167), the places still open at the call's: one rate a day across
      // the call, so a crew line's cost comes to what they'll be paid.
      const held = call ? call.offers.filter((o) => (o.status === 'accepted' || o.status === 'confirmed') && o.dayRateCents !== null).slice(0, call.needed) : []
      if (call && held.length && (held.length >= call.needed || call.dayRateCents != null)) {
        const open = call.needed - held.length
        return Math.round((held.reduce((n, o) => n + o.dayRateCents!, 0) + open * (call.dayRateCents ?? 0)) / call.needed)
      }
      if (call?.dayRateCents != null) return call.dayRateCents
      // "Audio tech (Show)": the role, without the phase it's for.
      const role = (w: string) => roleList.get(roleKey(w))?.booked
      // Nobody asked for it at a rate yet: what its crew are usually asked for at (ADR 0235).
      const usual = (w: string) => payAtGrade(roles.get(roleKey(w)), call?.gradeNeeded)
      // Read without a pattern: a pattern that starts at any space is slow on a long run of them.
      const at = line.what.endsWith(')') ? line.what.lastIndexOf('(') : -1
      const bare = at >= 0 && !line.what.slice(at + 1, -1).includes(')') ? line.what.slice(0, at).trimEnd() : line.what
      return role(line.what) ?? role(bare) ?? usual(line.what) ?? usual(bare)
    },
    jobs: jobList,
    job: (jobId) => jobMoney.get(jobId),
    months: [...months.values()].sort((a, b) => a.key.localeCompare(b.key)),
    owed: [...owed.values()].sort((a, b) => b.cents - a.cents || a.client.localeCompare(b.client)),
    billedOutside,
    billing: (job, today) => billingOf(job, byJob.get(job.id) ?? [], billings.get(job.id), today),
    billingPending: (jobId) => billingsWaiting.has(jobId),
    costsOwed: approved.filter((c) => !c.paidOn).sort((a, b) => (a.row.timesheet?.approvedAt ?? '').localeCompare(b.row.timesheet?.approvedAt ?? '')),
    costsPaid: approved.filter((c) => c.paidOn).sort((a, b) => b.paidOn!.localeCompare(a.paidOn!)),
    damageCharge: (faultId) => charges.get(faultId),
    damageStatement: (projectId) => statements.get(projectId),
    any: quotes.size > 0 || products.size > 0 || packages.size > 0 || roles.size > 0 || approved.length > 0,
    quoting,
    nextNumber: Math.max(quoting.nextNumber ?? 1, Math.max(0, ...[...quotes.values()].map((q) => q.number ?? 0)) + 1),
  }
}

// Quotes to follow up (ADR 0081): what's waiting on the office, so nothing quoted is forgotten.

/** A quote sent this many days ago with no answer is worth a call to the client. */
export const CHASE_AFTER_DAYS = 7

export interface QuoteToFollow {
  job: JobView
  quote: QuoteView
  /** Days since it was last saved (a draft), sent (waiting) or answered (out of step). */
  days: number
  /**
   * Sent and waiting, the last day its prices held when that day has passed (research/quoting.md, feature 4): the
   * quote's valid-until, which nothing acted on before.
   */
  ranOut?: string
  /** A draft, the day the client wants it by (the job's Quote sent task's due day), if one was set (audit of the quote flow, finding 7). */
  wanted?: string
}

export interface QuotesToFollow {
  /**
   * Being put together, not sent yet, for a job still to come: by the day each is wanted (ADR 0127; audit of the quote
   * flow, 8 November 2026, finding 7), then by the job's first day, those with neither last.
   */
  drafts: QuoteToFollow[]
  /** Of those, the ones wanted today or a day already passed: what to send first. Quotes leads with them, Home counts them. */
  due: QuoteToFollow[]
  /**
   * Not sent, for a job whose days are over: nothing to send now, kept apart so it doesn't crowd the ones that are. One whose
   * billing is asked about, or has been answered, is there instead (`jobsToBill`).
   */
  overDrafts: QuoteToFollow[]
  /** Sent, with no answer yet, for a job still to come: the longest waiting first. */
  waiting: QuoteToFollow[]
  /**
   * Of those waiting, the ones sent a week or more ago (`CHASE_AFTER_DAYS`): worth a call to the client, the longest
   * waiting first. Quotes marks them, Notifications lists them and Home counts them, each from this one list (Move 10 of
   * the sweep of 6 November 2026).
   */
  chase: QuoteToFollow[]
  /** Sent, with no answer, and the job's dates have passed (ADR 0109): not a call to make, a job to mark lost. The most recent first. */
  passed: QuoteToFollow[]
  /** Answered, but the job doesn't say so yet: accepted and not confirmed, or turned down and not marked lost. */
  outOfStep: (QuoteToFollow & { want: 'confirmed' | 'lost' })[]
  /**
   * The job has moved since the version went, sent or accepted, and nobody has said the version stands (ADR 0307): it's
   * amended or left as it is before the client is rung or the job is put in step, so it's in no other group. The soonest job
   * first. A job that's over isn't here: what's left of it is its bill.
   */
  moved: QuoteToFollow[]
}

/** A job that went ahead, is over, and nobody has said was billed (ADR 0306). */
export interface JobToBill {
  job: JobView
  /** The version that stands; none on a job never quoted here. */
  quote: QuoteView | undefined
  why: UnbilledWhy
  /** Days since its last day. */
  days: number
}

/**
 * Every job that's over and not billed (ADR 0306), the longest over first: the office's last step, and the one nothing else in
 * the app asks for. Read from all the jobs, as one with no quote has no money to its name. None for a reader who isn't sent
 * money, whose device has no quotes and would say every job was done for nothing.
 */
export function jobsToBill(view: Pick<View, 'jobs' | 'money' | 'reading'>, today: string): JobToBill[] {
  if (!readsMoney(view.reading)) return []
  return view.jobs.jobs
    .flatMap((job): JobToBill[] => {
      const at = view.money.billing(job, today)
      return at.state === 'due' ? [{ job, quote: quoteStanding(view.money.quotesOf(job.id)), why: at.why, days: Math.max(0, daysBetween(at.since, today)) }] : []
    })
    .sort(byLongestOver)
}
/** The longest over first, then by name: a job put away while the list is open goes back to the place it had. */
export const byLongestOver = (a: Pick<JobToBill, 'job'>, b: Pick<JobToBill, 'job'>) =>
  (a.job.span?.end ?? '').localeCompare(b.job.span?.end ?? '') || a.job.name.localeCompare(b.job.name, 'en-IE') || a.job.id.localeCompare(b.job.id)

export function quotesToFollow(m: Pick<MoneyView, 'jobs' | 'draftOf' | 'billing'>, today: string, wantedBy?: (jobId: string) => string | null | undefined): QuotesToFollow {
  const out: QuotesToFollow = { drafts: [], due: [], overDrafts: [], waiting: [], chase: [], passed: [], outOfStep: [], moved: [] }
  const since = (d: string | null | undefined) => (d ? Math.max(0, daysBetween(d, today)) : 0)
  for (const { job, current } of m.jobs) {
    const stopped = STOPPED.includes(job.status)
    const over = !!job.span && job.span.end < today
    const draft = m.draftOf(job.id)
    if (draft && !stopped) {
      const wanted = wantedBy?.(job.id) ?? undefined
      const row = { job, quote: draft, days: since(irishToday(new Date(draft.savedAt))), ...(wanted ? { wanted } : {}) }
      if (!over) out.drafts.push(row)
      // Asked about, or answered, by its billing (ADR 0306): one job isn't two things to do.
      else if (!['due', 'said'].includes(m.billing(job, today).state)) out.overDrafts.push(row)
    }
    if (!current) continue
    if (current.moved && !current.moved.stands && !over) {
      out.moved.push({ job, quote: current, days: since(current.answeredOn ?? current.sentOn) })
      continue
    }
    // A job that went ahead and is over isn't a client to ring for a yes: what's left of it is its bill (ADR 0306).
    if (current.status === 'sent' && !stopped && !draft && !(over && job.status === 'confirmed')) {
      const held = current.sentOn ? validUntil(current, today) : undefined
      ;(over ? out.passed : out.waiting).push({
        job,
        quote: current,
        days: since(current.sentOn),
        ...(held && held < today ? { ranOut: held } : {}),
      })
    }
    if (current.status === 'accepted' && !stopped && job.status !== 'confirmed') out.outOfStep.push({ job, quote: current, days: since(current.answeredOn), want: 'confirmed' })
    if (current.status === 'declined' && !stopped && !draft) out.outOfStep.push({ job, quote: current, days: since(current.answeredOn), want: 'lost' })
  }
  const longest = (a: QuoteToFollow, b: QuoteToFollow) => b.days - a.days || a.job.name.localeCompare(b.job.name, 'en-IE')
  // The day wanted first, then the job's first day, then those with neither; the longest untouched breaks a tie.
  const soonest = (a: QuoteToFollow, b: QuoteToFollow) =>
    (a.wanted ?? a.job.span?.start ?? '9999').localeCompare(b.wanted ?? b.job.span?.start ?? '9999') || longest(a, b)
  out.drafts.sort(soonest)
  out.due = out.drafts.filter((d) => d.wanted !== undefined && d.wanted <= today)
  out.overDrafts.sort(longest)
  out.waiting.sort(longest)
  out.chase = out.waiting.filter((w) => w.days >= CHASE_AFTER_DAYS)
  out.passed.sort((a, b) => a.days - b.days || a.job.name.localeCompare(b.job.name, 'en-IE'))
  out.outOfStep.sort(longest)
  out.moved.sort(soonest)
  return out
}

/** Jobs whose margin is below zero, the most lost first, for the sentence above Margin by job and on Home (audit finding 31). */
export function belowZero(jobs: readonly JobMoney[]): JobMoney[] {
  return jobs.filter((j) => j.margin !== null && j.margin < 0).sort((a, b) => a.margin! - b.margin! || a.job.name.localeCompare(b.job.name, 'en-IE'))
}

/**
 * Margin by job under the month each job starts (audit finding 31), in the order a director asks about them: this month,
 * then the months coming, soonest first, then those gone, the latest first. A job with no dates goes in this month.
 */
export function marginsByMonth(jobs: readonly JobMoney[], today: string): { key: string; label: string; jobs: JobMoney[] }[] {
  const now = moneyMonth(today).key
  const months = new Map<string, { key: string; label: string; jobs: JobMoney[] }>()
  for (const j of jobs) {
    if (!j.current && j.costs <= 0 && !(j.hires > 0)) continue
    const month = moneyMonth(j.job.span?.start ?? today)
    let m = months.get(month.key)
    if (!m) months.set(month.key, (m = { ...month, jobs: [] }))
    m.jobs.push(j)
  }
  // Coming months by their key; those gone after them, the latest first.
  const order = (key: string) => (key >= now ? Number(key.replace('-', '')) : 2_000_000 - Number(key.replace('-', '')))
  return [...months.values()].sort((a, b) => order(a.key) - order(b.key))
}

// Every quote in one list (ADR 0088), for the Quotes page: a job's latest, found by its job, client, venue or number.

/** What the Quotes page can narrow to. An invoiced or paid quote is accepted. */
export type QuoteShow = 'all' | 'draft' | 'sent' | 'accepted' | 'declined'
export const QUOTE_SHOWS: [QuoteShow, string][] = [
  ['all', 'All'],
  ['draft', 'Not sent'],
  ['sent', 'Sent'],
  ['accepted', 'Accepted'],
  ['declined', 'Turned down'],
]

export interface QuoteRow {
  job: JobView
  /** The version being put together if there is one, or else the one that counts. */
  quote: QuoteView
  /** The one that counts, when a newer version is being drafted over it. */
  behind: QuoteView | undefined
  /** The last day anything happened to it: saved, sent, answered, invoiced or paid. */
  changed: string
}

/** Each job's quote, the last changed first. */
export function quoteRows(m: Pick<MoneyView, 'jobs' | 'draftOf'>): QuoteRow[] {
  const rows: QuoteRow[] = []
  for (const { job, current } of m.jobs) {
    const draft = m.draftOf(job.id)
    const quote = draft ?? current
    if (!quote) continue
    const days = [draft, current].flatMap((q) => (q ? [irishToday(new Date(q.savedAt)), q.sentOn, q.answeredOn, q.invoicedOn, q.paidOn] : []))
    const changed = days.filter((d): d is string => !!d).sort().at(-1) ?? ''
    rows.push({ job, quote, behind: draft && current ? current : undefined, changed })
  }
  return rows.sort((a, b) => b.changed.localeCompare(a.changed) || a.job.name.localeCompare(b.job.name, 'en-IE'))
}

/** Whether a row is one of those shown, and has every word typed somewhere in its job's name, client, venue, number or invoice. */
export function quoteRowShown(r: QuoteRow, show: QuoteShow, search: string): boolean {
  if (show !== 'all' && r.quote.status !== show) return false
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const q = r.behind ?? r.quote
  const text = [r.job.name, r.job.client?.name, r.job.venue?.name, q.number ? String(q.number) : '', q.invoiceRef].filter(Boolean).join(' ').toLowerCase()
  return words.every((w) => text.includes(w))
}

// The accountant's files (ADR 0042): made on the device from what it holds, for a period.

export interface Period {
  start: string
  end: string
  label: string
}

/** Invoiced quotes in a period, by the day of the invoice: one row for each VAT rate on it. */
export function invoiceRows(money: MoneyView, period: Period) {
  const rows: { date: string; invoice: string; client: string; job: string; version: number; rate: VatRate; net: number; vat: number; gross: number; paidOn: string }[] = []
  for (const jm of money.jobs) {
    const q = jm.current
    if (!q?.invoicedOn || q.invoicedOn < period.start || q.invoicedOn > period.end) continue
    for (const r of q.totals.rates)
      rows.push({ date: q.invoicedOn, invoice: q.invoiceRef, client: jm.job.client?.name ?? '', job: jm.job.name, version: q.version, rate: r.rate, net: r.net, vat: r.vat, gross: r.gross, paidOn: q.paidOn ?? '' })
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.invoice.localeCompare(b.invoice) || a.job.localeCompare(b.job))
}

export function invoicesCsv(money: MoneyView, period: Period): string {
  return csvText(
    ['Invoice date', 'Invoice number', 'Client', 'Job', 'Quote version', 'VAT rate', 'Net (EUR)', 'VAT (EUR)', 'Gross (EUR)', 'Paid on'],
    invoiceRows(money, period).map((r) => [r.date, r.invoice, r.client, r.job, String(r.version), VAT_LABELS[r.rate], amount(r.net), amount(r.vat), amount(r.gross), r.paidOn])
  )
}

/** Sales by Revenue's two-month VAT period and by rate, with a total for each period. */
export function vatSummaryCsv(money: MoneyView, period: Period): string {
  const sums = new Map<string, { label: string; rate: VatRate; net: number; vat: number; gross: number }>()
  for (const r of invoiceRows(money, period)) {
    const p = vatPeriodOf(r.date)
    const key = `${p.key} ${r.rate}`
    const s = sums.get(key) ?? { label: p.label, rate: r.rate, net: 0, vat: 0, gross: 0 }
    s.net += r.net
    s.vat += r.vat
    s.gross += r.gross
    sums.set(key, s)
  }
  const rows: string[][] = []
  // Each period in turn, its rates as a quote lists them: 23% first.
  const keys = [...sums.keys()].sort((a, b) => a.slice(0, 7).localeCompare(b.slice(0, 7)) || VAT_RATES.indexOf(sums.get(a)!.rate) - VAT_RATES.indexOf(sums.get(b)!.rate))
  for (const [i, key] of keys.entries()) {
    const s = sums.get(key)!
    rows.push([s.label, VAT_LABELS[s.rate], amount(s.net), amount(s.vat), amount(s.gross)])
    const next = keys[i + 1]
    if (!next || next.slice(0, 7) !== key.slice(0, 7)) {
      const all = keys.filter((k) => k.startsWith(key.slice(0, 7))).map((k) => sums.get(k)!)
      rows.push([`${s.label} in all`, '', amount(all.reduce((t, x) => t + x.net, 0)), amount(all.reduce((t, x) => t + x.vat, 0)), amount(all.reduce((t, x) => t + x.gross, 0))])
    }
  }
  return csvText(['VAT period', 'VAT rate', 'Net (EUR)', 'VAT (EUR)', 'Gross (EUR)'], rows)
}

/**
 * Freelancers' approved timesheets in a period, by the day each was
 * approved, with who they trade as: what they invoice the office for, before
 * any VAT a registered freelancer adds on their own invoice.
 */
export function costsCsv(money: MoneyView, period: Period): string {
  const all = [...money.costsOwed, ...money.costsPaid]
    .map((c) => ({ c, on: c.row.timesheet?.approvedAt ? irishToday(new Date(c.row.timesheet.approvedAt)) : '' }))
    .filter(({ on }) => on >= period.start && on <= period.end)
    .sort((a, b) => a.on.localeCompare(b.on) || (a.c.row.person?.name ?? '').localeCompare(b.c.row.person?.name ?? ''))
  return csvText(
    ['Approved on', 'Freelancer', 'Trading as', 'VAT number', 'Job', 'Role', 'Days', 'Day rate (EUR)', 'Fees (EUR)', 'Extras (EUR)', 'Total (EUR)', 'Paid on', 'Invoice number', 'Invoice before VAT (EUR)'],
    all.map(({ c, on }) => {
      const t = c.row.timesheet
      const p = c.row.person
      const invoice = invoiceOf(t)
      return [
        on,
        p?.name ?? '',
        p?.company ? (tradesAs(p) === 'sole-trader' ? 'Sole trader' : p.company.name) : '',
        p?.company?.vatNumber ?? '',
        c.row.call.project,
        c.row.call.role,
        String(t?.days.length ?? 0),
        t?.dayRateCents === null || t?.dayRateCents === undefined ? '' : amount(t.dayRateCents),
        amount(c.row.total.fees),
        amount(c.row.total.extras),
        amount(c.row.total.total),
        c.paidOn ?? '',
        invoice?.number ?? '',
        invoice?.cents === undefined ? '' : amount(invoice.cents),
      ]
    })
  )
}
