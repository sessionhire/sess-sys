import { dayLabel, daysLabel, eachDay } from './crew-days.ts'
import { shortHash } from './draft-merge.ts'
import { byWhen, HANDOVER_LABELS, jobSpan, kindOf, oneLine, spanLabel, venueLabel, type Client, type Handover, type HireTerms, type PaymentTerms, type ProjectKind, type Venue } from './jobs.ts'
import { daysBy, daysWord, quoteContact, type Quote, type QuoteLine } from './quotes.ts'
import { workDays } from './sync/quote-plan.ts'

/**
 * The job a version of a quote is for (ADR 0307). A quote's lines and prices stay as they went to the client, but its days,
 * venue and client were read from the job each time it was drawn: a quote sent for two days showed five at the two-day price,
 * ready to accept, once the job grew. So a version keeps the job it's for: what the client is shown of it, and what the app
 * holds against the job as it is now, to say that it has moved and which of a draft's lines still have the old days.
 */
export interface QuotedJob {
  name: string
  kind: ProjectKind
  /** Its phases' days, in the order they happen. */
  phases: { id: string; start: string; end: string }[]
  /** The days each of its kit lines and open crew calls was for, by id, as a quote's line built from one starts with them. */
  days?: Record<string, number>
  venue?: { id: string; name: string; address: string }
  /** The client as the quote prints them; the contact's name alone, as their email and phone are read when it's sent. */
  client?: { id: string; name: string; address?: string; contact?: string; paymentTerms?: PaymentTerms }
  /** A dry hire's handover (ADR 0183), without its place on the map. */
  hire?: Omit<HireTerms, 'pin'>
}

/** A job's records as a quote reads them: the same on the server and on a device, so the two never take it differently. */
export interface JobForQuote {
  name: string
  kind?: ProjectKind
  hire?: HireTerms | null
  phases: readonly { id: string; start: string; end: string }[]
  venue?: Pick<Venue, 'id' | 'name' | 'address'> | undefined
  client?: Pick<Client, 'id' | 'name' | 'address' | 'contacts' | 'paymentTerms'> | undefined
  /** Its crew calls and kit lines, for the days each of a quote's lines follows; left out where only the job itself is compared. */
  calls?: readonly { id: string; start: string; end: string; status: string }[]
  kit?: readonly { id: string; phaseId: string | null }[]
}

const long = (s: { start: string; end: string }) => Math.max(1, eachDay(s.start, s.end).length)

/** The job as a quote started or sent now is for it. `forName`: who at the client the quote says it's for. */
export function quotedJob(job: JobForQuote, forName?: string): QuotedJob {
  const phases = [...job.phases].sort(byWhen).map(({ id, start, end }) => ({ id, start, end }))
  const span = jobSpan(phases)
  const whole = span ? long(span) : 1
  const each = new Map(phases.map((p) => [p.id, long(p)]))
  const days = Object.fromEntries([
    // Kit for the whole job is out from its first day to its last; kit for a phase, for its days.
    ...(job.kit ?? []).map((k) => [k.id, k.phaseId ? (each.get(k.phaseId) ?? 1) : whole] as const),
    ...(job.calls ?? []).filter((c) => c.status === 'open').map((c) => [c.id, long(c)] as const),
  ])
  const { venue, client, hire } = job
  const contact = client && quoteContact(client.contacts, forName)?.name.trim()
  const pays = client?.paymentTerms
  return {
    name: job.name,
    kind: kindOf(job),
    phases,
    ...(Object.keys(days).length ? { days } : {}),
    ...(venue ? { venue: { id: venue.id, name: venue.name, address: venue.address } } : {}),
    ...(client
      ? {
          client: {
            id: client.id,
            name: client.name,
            ...(client.address?.trim() ? { address: client.address } : {}),
            ...(contact ? { contact } : {}),
            ...(pays !== null && pays !== undefined ? { paymentTerms: pays } : {}),
          },
        }
      : {}),
    ...(hire
      ? {
          hire: {
            handover: hire.handover,
            ...(hire.outTime ? { outTime: hire.outTime } : {}),
            ...(hire.backTime ? { backTime: hire.backTime } : {}),
            ...(hire.address?.trim() ? { address: hire.address } : {}),
          },
        }
      : {}),
  }
}

/** The days it works, each once, in order. */
const daysOf = (j: QuotedJob): string[] => [...new Set(j.phases.flatMap((p) => eachDay(p.start, p.end)))].sort()

// What the app says of a version that has gone: the job has moved since.

/** What of a job a client was quoted for that can move under a version they have. */
export const MOVE_KINDS = ['days', 'venue', 'client', 'handover'] as const
export type MoveKind = (typeof MOVE_KINDS)[number]

/** How many days a line is for: those it's out, for one charged by a rule that isn't day by day. */
export const daysOut = (l: Pick<QuoteLine, 'days' | 'rate' | 'out'>): number => (l.rate && l.rate !== 'daily' ? (l.out ?? l.days) : l.days)
/** A line charged by the day, as the job's days change what it comes to: not one charged once, words, or one the quote works out. */
const byTheDay = (l: QuoteLine) => (l.per ?? 'day') === 'day' && !l.words && !l.extra
/** How a dry hire gets to the client: collected until the office says it's delivered, as its quote prints it (ADR 0183). */
const handedOver = (j: QuotedJob): { handover: Handover; address?: string } | undefined => (j.kind === 'hire' ? (j.hire ?? { handover: 'collection' }) : undefined)
/** Where it's delivered to, however it's spaced or in capitals; nothing for a collection. */
const deliveredAt = (h: { handover: Handover; address?: string } | undefined) => (h?.handover === 'delivery' ? oneLine(h.address).replace(/\s+/g, ' ').toLowerCase() : '')

/**
 * What of the job is no longer as a version was sent for it: its days, its venue, its client, or how a dry hire gets there.
 * Something filled in since, a venue on a job that had none, isn't a move, and nor is a spelling put right: the venue and
 * the client are known by their records, and the job's name isn't what the client is charged for. A version sent before the
 * job had days is held to the days it charges, so dates that come in at what was priced say nothing.
 */
export function jobMoves(q: Pick<Quote, 'lines'>, was: QuotedJob, now: QuotedJob): MoveKind[] {
  const [had, has] = [daysOf(was), daysOf(now)]
  const priced = Math.max(0, ...q.lines.filter(byTheDay).map(daysOut))
  const [sent, goes] = [handedOver(was), handedOver(now)]
  const moved: Record<MoveKind, boolean> = {
    days: had.length ? had.join() !== has.join() : priced > 0 && has.length > 0 && has.length !== priced,
    venue: !!was.venue && was.venue.id !== now.venue?.id,
    client: !!was.client && was.client.id !== now.client?.id,
    handover: !!sent && !!goes && (sent.handover !== goes.handover || (!!deliveredAt(sent) && deliveredAt(sent) !== deliveredAt(goes))),
  }
  return MOVE_KINDS.filter((k) => moved[k])
}

/**
 * A job as it's compared, in a few letters: what the office says a version stands for (`quote.stands`), so that it's asked
 * again once the job moves again, and not when a phase is split or a name is put right.
 */
export const jobMark = (j: QuotedJob): string =>
  shortHash(JSON.stringify([daysOf(j), j.venue?.id ?? null, j.client?.id ?? null, handedOver(j)?.handover ?? null, deliveredAt(handedOver(j))]))

export const MOVE_LABELS: Record<MoveKind, string> = { days: 'Days', venue: 'Venue', client: 'Client', handover: 'Delivery' }

/** The job's days as the office reads them: "Sat 3 Jan", "Sat 3 Jan to Wed 7 Jan (5 days)"; far from `today`, their year said once. */
export function jobDaysWords(j: Pick<QuotedJob, 'phases'>, today?: string): string {
  const span = jobSpan(j.phases)
  if (!span) return 'No dates'
  const year = yearOf(span.start) === yearOf(span.end) && dayLabel(span.end, today) !== dayLabel(span.end) ? ` ${yearOf(span.end)}` : undefined
  const label = year === undefined ? spanLabel(span, today) : `${spanLabel(span)}${year}`
  return span.start === span.end ? label : `${label} (${daysWord(workDays(j))})`
}
const yearOf = (day: string | undefined) => day?.slice(0, 4)

const wordsFor: Record<MoveKind, (j: QuotedJob, today?: string) => string> = {
  days: jobDaysWords,
  venue: (j) => j.venue?.name ?? 'No venue',
  client: (j) => j.client?.name ?? 'No client',
  handover: (j) => {
    const h = handedOver(j)
    return deliveredAt(h) ? `${HANDOVER_LABELS.delivery} to ${oneLine(h!.address)}` : HANDOVER_LABELS[h?.handover ?? 'collection']
  },
}

/** Each thing that moved in words, as the version was sent and as the job is now. */
export function moveWords(kinds: readonly MoveKind[], was: QuotedJob, now: QuotedJob, today?: string): { kind: MoveKind; label: string; was: string; now: string }[] {
  // The year is on the days it has now, and on those it had only where that isn't the same one.
  const oneYear = yearOf(jobSpan(was.phases)?.end) === yearOf(jobSpan(now.phases)?.end)
  return kinds.map((kind) => {
    const [a, b] = [wordsFor[kind](was, oneYear ? undefined : today), wordsFor[kind](now, today)]
    const label = MOVE_LABELS[kind]
    // The two would read alike: the same first and last day but not the same ones between, or two venues of one name.
    if (kind === 'days' && jobDaysWords(was) === jobDaysWords(now)) return { kind, label, was: daysLabel(daysOf(was), today), now: daysLabel(daysOf(now), today) }
    if (a === b && kind === 'venue' && was.venue && now.venue) return { kind, label, was: venueLabel(was.venue), now: venueLabel(now.venue) }
    return { kind, label, was: a, now: b }
  })
}

// What the app says of a draft: which of its lines still have the days the job had.

/**
 * The days a line follows: those of the kit line or crew call it was built from, else the days the job works (ADR 0126).
 * Undefined for one the job didn't have, or no longer has, which `changesFromJob` says instead.
 */
const followed = (j: QuotedJob, l: Pick<QuoteLine, 'kind' | 'ref'>): number | undefined => (l.ref && l.kind !== 'other' ? j.days?.[l.ref] : workDays(j))

export interface LineBehind {
  line: QuoteLine
  /** The days it has, and the days the job has for it now. */
  was: number
  now: number
}

/**
 * A quote's lines against the days of the job it's for and of the job now. One is behind when it had the job's days and the
 * job has others for it now; one whose days the office set by hand is its own, and is only counted (`byHand`), as is said
 * beside the way to update the rest. The kit under a package or a rack follows the line it's under, and isn't counted apart.
 */
export function linesBehind(lines: readonly QuoteLine[], was: QuotedJob | undefined, now: QuotedJob): { behind: LineBehind[]; byHand: number } {
  const behind: LineBehind[] = []
  let byHand = 0
  if (!was) return { behind, byHand }
  const byId = new Map(lines.map((l) => [l.id, l]))
  for (const line of lines) {
    if (!byTheDay(line)) continue
    const lead = (line.under && byId.get(line.under)) || line
    const [before, after] = [followed(was, lead), followed(now, lead)]
    const has = daysOut(line)
    if (before === undefined || after === undefined || before === after || has === after) continue
    if (has === before) behind.push({ line, was: has, now: after })
    else if (lead === line) byHand++
  }
  return { behind, byHand }
}

/** Lines named one by one, up to this many alike; more are the first two and how many more. */
const NAMED = 3

/**
 * The lines behind, those alike as one, for a card to list: "Robe Spiider and 37 more: 5 days on the job, 2 on the quote". The
 * kit under a package or a rack goes with the line it's under, and is only named where that one isn't behind itself.
 */
export function behindRows(behind: readonly LineBehind[]): { key: string; words: string; ids: string[] }[] {
  const ids = new Set(behind.map((b) => b.line.id))
  const alike = new Map<string, LineBehind[]>()
  for (const b of behind) {
    if (b.line.under && ids.has(b.line.under)) continue
    const key = `${b.was}>${b.now}`
    alike.set(key, [...(alike.get(key) ?? []), b])
  }
  return [...alike].flatMap(([key, rows]) => {
    const than = `${daysWord(rows[0]!.now)} on the job, ${rows[0]!.was} on the quote`
    if (rows.length <= NAMED) return rows.map((b) => ({ key: b.line.id, words: `${b.line.what}: ${than}`, ids: [b.line.id] }))
    return [{ key, words: `${rows[0]!.line.what}, ${rows[1]!.line.what} and ${rows.length - 2} more: ${than}`, ids: rows.map((b) => b.line.id) }]
  })
}

/**
 * The job a draft is for once it's saved with these lines: the job as it is now, unless a line still has the days it had
 * before. So a draft nobody has brought up to the job goes on saying so, and one whose days were put right by hand, or by
 * Update the quote, stops, on every device.
 */
export function jobForDraft(lines: readonly QuoteLine[], was: QuotedJob | undefined, now: QuotedJob): QuotedJob {
  if (!was || !linesBehind(lines, was, now).behind.length) return now
  // Kit and crew the job has had since come with the days they have, so a line built from one is known by them later.
  return { ...was, days: { ...now.days, ...was.days } }
}

/** A line given these days, charged for them by its own rule. */
export const withDaysOf = <L extends Pick<QuoteLine, 'days' | 'rate' | 'out'>>(line: L, days: number): L => ({ ...line, ...daysBy(line.rate, days) })

// The page the client is given.

/** The job as a quote's page prints it. */
export interface PrintedJob {
  name: string
  kind?: ProjectKind
  span: { start: string; end: string } | undefined
  venue: Pick<Venue, 'name' | 'address'> | undefined
  client: Pick<Client, 'name' | 'address' | 'contacts' | 'paymentTerms'> | undefined
  hire?: HireTerms | null
}

/** The job a version is for, as its page prints it. */
export const printedJob = (j: QuotedJob): PrintedJob => ({
  name: j.name,
  kind: j.kind,
  span: jobSpan(j.phases),
  venue: j.venue,
  client: j.client && {
    name: j.client.name,
    ...(j.client.address ? { address: j.client.address } : {}),
    contacts: j.client.contact ? [{ name: j.client.contact, role: '', email: null, phone: null }] : [],
    ...(j.client.paymentTerms !== undefined ? { paymentTerms: j.client.paymentTerms } : {}),
  },
  ...(j.hire ? { hire: j.hire } : {}),
})
