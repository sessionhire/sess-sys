/**
 * Whether a job that's over has been billed (ADR 0306; audit of 22 December 2026, finding 3). From 1 January 2027 the app is
 * the only system for the jobs quoted in it (Colly, 23 December 2026), so nothing else would say that a finished one was never
 * invoiced. Money lists each, whatever became of its quote, and Home counts them, until it's invoiced here or somebody says it
 * was billed elsewhere or that there's nothing to charge.
 */
import { z } from 'zod'
import { irishToday } from './day.ts'
import { kindOf, STOPPED, type Project } from './jobs.ts'
import type { Quote } from './quotes.ts'

/**
 * The first day a job can be quoted on and have its billing followed here. Before it the app ran beside the system it takes
 * over from, which is where those jobs are billed: asked about here they'd be asked for twice.
 */
export const BILLED_FROM = '2027-01-01'

/** What the office can say of a job there's no invoice for in the app. */
export const BILLING_HOWS = ['elsewhere', 'nothing'] as const
export type BillingHow = (typeof BILLING_HOWS)[number]
export const BILLING_LABELS: Record<BillingHow, string> = { elsewhere: 'Billed elsewhere', nothing: 'Nothing to charge' }

/** What was said of a job's billing, kept by its job's id: money (ADR 0042), so only the roles that see money are sent it. */
export interface JobBilling {
  id: string
  how: BillingHow
  /** When, and by whom, as staff are named elsewhere; null where nobody was signed in. */
  at: string
  by: string | null
}

export const billingCommandSchemas = {
  /** There's no invoice for this job in the app, and why; or null, to take that back. */
  'billing.said': z.object({ projectId: z.string().min(1).max(64), how: z.enum(BILLING_HOWS).nullable() }),
} as const

/** What a job that's over has to go on: a quote the client said yes to, one they never answered, one that never went, or none. */
export type UnbilledWhy = 'accepted' | 'sent' | 'draft' | 'none'
export const UNBILLED_WORDS: Record<UnbilledWhy, string> = {
  accepted: 'Accepted, not invoiced',
  sent: 'Quote sent, no answer recorded',
  draft: 'Quote not sent',
  none: 'No quote',
}

/** Where a job's billing stands whatever the day. */
export type BillingSettled =
  /** Nothing to ask: it was called off or turned down, or it's an errand or a meeting nobody quoted, or one from before with nothing accepted. */
  | { state: 'none' }
  /** The client said yes, but to a quote from before the app took over, so it isn't billed here. */
  | { state: 'before' }
  /** The office said what became of it. */
  | { state: 'said'; how: BillingHow; at: string; by: string | null }
  | { state: 'invoiced'; on: string; paidOn: string | null }

/** Where a job's billing stands: never an amount, so it can be said in a job's own quiet lines (ADR 0042). */
export type Billing =
  | BillingSettled
  /** The client said yes, and the job is still to happen. */
  | { state: 'to-come' }
  /** It went ahead, it's over, and nobody has said it was billed. */
  | { state: 'due'; since: string; why: UnbilledWhy }

type BilledJob = Pick<Project, 'status' | 'kind' | 'madeOn' | 'sourceCalendar'> & { span?: { start: string; end: string } | undefined }
type BilledQuote = Pick<Quote, 'status' | 'sentOn' | 'madeAt' | 'invoicedOn' | 'paidOn'>
type Said = Omit<JobBilling, 'id'>

/** The version of a job's quote that stands, newest first: the last to go to the client, or the draft where none has, or where they turned the last one down. */
export function quoteStanding<Q extends Pick<Quote, 'status'>>(quotes: readonly Q[]): Q | undefined {
  const gone = quotes.find((q) => q.status !== 'draft')
  const draft = quotes[0]?.status === 'draft' ? quotes[0] : undefined
  return gone && !(gone.status === 'declined' && draft) ? gone : draft
}

/**
 * The day a job was quoted on: the day the version that stands went, or was started where none has. A job with no quote goes
 * by the day it was put in the app; nobody knows that of one from before the app kept it, and one brought in from a calendar
 * was arranged somewhere else, so neither has a day.
 */
export function quotedOn(job: Pick<Project, 'madeOn' | 'sourceCalendar'>, quote: Pick<Quote, 'sentOn' | 'madeAt'> | undefined): string | undefined {
  if (quote) return quote.sentOn ?? irishToday(new Date(quote.madeAt))
  return job.sourceCalendar ? undefined : job.madeOn
}

/** What's settled of a job's billing whatever the day, from its quotes, newest version first, and what the office said; nothing where it's followed here. */
export function billingSettled(job: BilledJob, quotes: readonly BilledQuote[], said: Said | undefined): BillingSettled | undefined {
  if (STOPPED.includes(job.status)) return { state: 'none' }
  const invoiced = quotes.find((q) => q.invoicedOn)
  if (invoiced) return { state: 'invoiced', on: invoiced.invoicedOn!, paidOn: invoiced.paidOn }
  if (said) return { state: 'said', how: said.how, at: said.at, by: said.by }
  const quote = quoteStanding(quotes)
  // Turned down, the job is there to be marked lost, which Money asks for in its own list.
  if (quote?.status === 'declined') return { state: 'none' }
  if (!quote && kindOf(job) !== 'gig' && kindOf(job) !== 'hire') return { state: 'none' }
  const on = quotedOn(job, quote)
  if (on === undefined || on < BILLED_FROM) return { state: quote?.status === 'accepted' ? 'before' : 'none' }
  return undefined
}

/**
 * Where a job's billing stands today. One that went ahead and is over is due whatever its quote came to, as each of those can
 * be a job nobody was charged for: the client's yes never written down, a quote never sent, or work with no quote at all.
 */
export function billingOf(job: BilledJob, quotes: readonly BilledQuote[], said: Said | undefined, today: string): Billing {
  const settled = billingSettled(job, quotes, said)
  if (settled) return settled
  const quote = quoteStanding(quotes)
  if (job.status === 'confirmed' && job.span && job.span.end < today) return { state: 'due', since: job.span.end, why: quote && quote.status !== 'declined' ? quote.status : 'none' }
  return { state: quote?.status === 'accepted' ? 'to-come' : 'none' }
}
