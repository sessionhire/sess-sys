import { BILLED_FROM, BILLING_LABELS, dayLabel, irishToday, letterDay, money, rmsDay, newId, withNewIds, QUOTE_STATUS_LABELS, STOPPED, TURN_DOWN_LABELS, TURN_DOWN_NOTE_LENGTH, TURN_DOWN_REASONS, validUntil, type Billing, type JobView, type QuoteView, type TurnDownReason } from '@sh/shared'
import { useState } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { promptFor, useTellHere } from '../crew/Messages.tsx'
import { useReach } from '../crew/reach.tsx'
import { useAccess } from '../role.ts'
import { client } from '../sync.ts'
import { useToday } from '../view.ts'
import { clientWords, getJson, useAsked, type RmsJob } from './rms.ts'
import { InStep } from './QuoteStatus.tsx'
import { confirmQuestion, holdingTheDay } from './jobStatus.ts'
import { pastDay } from './QuoteLine.tsx'

/**
 * Around a quote that's gone (ADR 0042, ADR 0092): its job's past quotes in
 * Current RMS, amending it as a new version, and the office's records of the client's
 * answer, the invoice and the payment.
 */

/** The job's past quotes in Current RMS, once linked (ADR 0092), and how its client's quotes went there. Needs signal; shows nothing without it. */
export function InCurrentRms({ jobId }: { jobId: string }) {
  const loaded = useAsked<RmsJob>(useAccess().can('money'), jobId, () => getJson(`/api/rms/jobs/${encodeURIComponent(jobId)}`))
  if (loaded.state !== 'ready' || (!loaded.data.opportunities.length && !loaded.data.client)) return null
  const { opportunities, client } = loaded.data
  return (
    <section className="card" aria-label="In Current RMS">
      <h2>In Current RMS</h2>
      {client && (
        <p>
          {client.client}: {clientWords(client)}.
        </p>
      )}
      {opportunities.length ? (
        <ul className="job-list">
          {opportunities.map((o) => (
            <li key={o.id}>
              <a className="job-row" href={`#jobs/money/current-rms/${o.id}`}>
                <div>
                  <b>{o.subject || o.number}</b>
                  <p className="hint">{[o.number, [o.state, o.status].filter(Boolean).join(', '), o.startsAt ? pastDay(rmsDay(o.startsAt)!) : ''].filter(Boolean).join(' · ')}</p>
                </div>
                <div className="side">
                  {money(o.netCents)}
                  <span aria-hidden="true"> ›</span>
                </div>
              </a>
              {/* Its lines onto this job's quote, charged as they were there (ADR 0103). */}
              <a href={`#jobs/money/current-rms/${o.id}/onto`}>Put its lines on this quote</a>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

/**
 * Amend a quote (ADR 0173): a copy of a version that's gone, as the next draft, to change and send again. The one way a new
 * version is made, from the quote's own card or the client's answer on the Confirmed task; the id it's made with is given back.
 */
export async function amendQuote(q: QuoteView): Promise<string> {
  const id = newId()
  await client.mutate('quote.save', { id, projectId: q.projectId, lines: withNewIds(q.lines, newId), discountPct: q.discountPct, agreedCents: q.agreedCents ?? null, notes: q.notes })
  return id
}

/** The quote's own Amend quote, on a version that's gone. */
export function NewVersion({ q, onMade, primary }: { q: QuoteView; onMade: (id: string) => void; primary?: boolean }) {
  const { run, error } = useAct()
  const make = () => {
    let id = ''
    void run(async () => {
      id = await amendQuote(q)
    }).then((ok) => ok && onMade(id))
  }
  return (
    <>
      <button type="button" className={primary ? 'primary' : undefined} onClick={make}>
        Amend quote
      </button>
      <Refusal error={error} />
    </>
  )
}

/**
 * An amendment's line under its heading (ADR 0173): which version the client has, that it stays the quote until this one goes,
 * and Discard changes, which asks first and takes the draft away, so a slip on Amend quote is put right by the office itself.
 */
export function Amending({ q, versions, onDropped }: { q: QuoteView; versions: readonly QuoteView[]; onDropped?: () => void }) {
  const [asking, setAsking] = useState(false)
  const { run, error } = useAct()
  const before = q.status === 'draft' ? versions.find((v) => v.id !== q.id && v.status !== 'draft') : undefined
  if (!before) return null
  const drop = () => {
    setAsking(false)
    void run(() => client.mutate('quote.drop', { id: q.id })).then((ok) => ok && onDropped?.())
  }
  return (
    <div className="amending">
      <p className="hint">
        Changes to version {before.version}. The client still has version {before.version}, and it counts until you send this one.
      </p>
      {asking ? (
        <Confirm question={`Discard version ${q.version}? The client keeps version ${before.version} as it is.`} yes="Discard changes" loss no="Keep editing" onYes={drop} onNo={() => setAsking(false)} />
      ) : (
        <button type="button" className="link danger" onClick={() => setAsking(true)}>
          Discard changes
        </button>
      )}
      <Refusal error={error} />
    </div>
  )
}

/** What the office records next on a job's current quote: the client's answer, the job put in step with it, the invoice, the payment. */
export type NextRecord = 'answer' | 'confirm' | 'lost' | 'invoice' | 'paid'

/** Billed outside the app (ADR 0306): quoted before it took the billing over, or the office said there's no invoice to come here. */
const billedOutside = (b: Billing) => b.state === 'before' || b.state === 'said'

/**
 * What's next to record on the job's current quote under What happened, in the order it happens, or undefined once nothing is
 * left: the client's answer; then the job put in step with it (ADR 0081), confirmed or lost, with confirming before the invoice,
 * as the job's Next dock then says Confirm the job (ADR 0109); then the invoice, unless it's billed outside the app; then the
 * payment. The one place that says it: Records draws it as the quote's one filled red, except losing the job, a loss, which
 * stays plain; and the quote page keeps sending and printing plain until nothing is left (UX sweep, 6 November 2026, move 1).
 */
export function nextRecord(q: QuoteView, job: JobView, billing: Billing): NextRecord | undefined {
  const stopped = STOPPED.includes(job.status)
  if (q.status === 'sent') return 'answer'
  if (q.status === 'accepted' && !stopped && job.status !== 'confirmed') return 'confirm'
  if (q.status === 'declined' && !stopped) return 'lost'
  if (q.status === 'accepted' && !q.invoicedOn) return billedOutside(billing) ? undefined : 'invoice'
  if (q.invoicedOn && !q.paidOn) return 'paid'
  return undefined
}

/** The office's records of what happened outside the app: the client's answer, the invoice, the payment. */
export function Records({ q, job, billing, canEmail, quiet }: { q: QuoteView; job: JobView; billing: Billing; canEmail: boolean; /** Draws nothing red: the PDF to send comes first. */ quiet?: boolean }) {
  const today = useToday()
  const [on, setOn] = useState(today)
  const [ref, setRef] = useState('')
  const [undo, setUndo] = useState<'answer' | 'invoice' | 'paid'>()
  // Turned down: why, asked in place before it's recorded (research/quoting.md, feature 5). Optional: Record it with none picked.
  const [why, setWhy] = useState<{ reason: TurnDownReason | null; note: string }>()
  const { run, error } = useAct()
  const next = nextRecord(q, job, billing)
  // A yes on a job still being sold confirms it in the same press (ADR 0140, part 4).
  const confirms = !STOPPED.includes(job.status) && job.status !== 'confirmed'
  const primaryIfNext = (record: NextRecord) => (next === record && !quiet ? 'primary' : undefined)
  const go = (fn: () => Promise<unknown>) => void run(fn).then((ok) => ok && setUndo(undefined))
  // Confirming a job its crew were asked to hold the day for reaches them, so it's asked first and who was told is said after
  // (ADR 0168), on the job's page, as this card's buttons go with the yes.
  const reach = useReach()
  const tell = useTellHere()
  const holding = confirms ? holdingTheDay(job, today) : []
  const confirmAsk = confirmQuestion(reach, job, holding)
  const [askingYes, setAskingYes] = useState(false)
  const accept = () => {
    setAskingYes(false)
    void run(async () => {
      await client.mutate('quote.answer', { id: q.id, answer: 'accepted', on: on || today })
      if (confirms) await client.mutate('project.update', { id: job.id, status: 'confirmed' })
    }).then((ok) => {
      if (!ok) return
      setUndo(undefined)
      if (holding.length) tell?.(promptFor('job-confirmed', holding))
    })
  }
  const when = (
    <label>
      On
      <input type="date" value={on} max={irishToday()} onChange={(e) => setOn(e.target.value)} />
    </label>
  )
  return (
    <section className="card" aria-label="What happened">
      <h2>What happened</h2>
      <dl className="facts">
        <div>
          <dt>Sent</dt>
          <dd>{q.sentOn ? `${dayLabel(q.sentOn)}${q.emails.length ? ', by email' : ''}` : 'Not yet'}</dd>
        </div>
        <div>
          <dt>Client's answer</dt>
          <dd>
            {q.answeredOn ? `${QUOTE_STATUS_LABELS[q.status]}, ${dayLabel(q.answeredOn)}` : 'Not yet'}
            {q.status === 'declined' && q.declinedWhy && `: ${TURN_DOWN_LABELS[q.declinedWhy].toLowerCase()}`}
            {q.status === 'declined' && q.declinedNote && <span className="why-note">{q.declinedNote}</span>}
          </dd>
        </div>
        {q.status === 'accepted' && (
          <div>
            <dt>Invoiced</dt>
            <dd>
              {q.invoicedOn
                ? `${dayLabel(q.invoicedOn)}${q.invoiceRef ? `, ${q.invoiceRef}` : ''}`
                : billing.state === 'said'
                  ? BILLING_LABELS[billing.how]
                  : billing.state === 'before'
                    ? `Not here: quoted before ${letterDay(BILLED_FROM)}`
                    : 'Not yet'}
            </dd>
          </div>
        )}
        {q.invoicedOn && (
          <div>
            <dt>Paid</dt>
            <dd>{q.paidOn ? dayLabel(q.paidOn) : `Not yet: ${money(q.totals.gross)} owed`}</dd>
          </div>
        )}
      </dl>
      <Refusal error={error} />
      {next === 'confirm' && <InStep job={job} want="confirmed" />}
      {next === 'lost' && <InStep job={job} want="lost" />}
      {/* Accepting after the prices ran out (research/quoting.md, feature 4) is allowed, with a word first: they may not stand. */}
      {q.status === 'sent' && q.sentOn && validUntil(q, today) < today && (
        <p className="warn-line">Its prices held until {dayLabel(validUntil(q, today))}. If the client accepts now, check they still stand, or amend the quote.</p>
      )}
      {q.status === 'sent' && confirms && (
        <p className="hint">Their yes confirms the job: it goes on the jobs calendar and its kit is held.</p>
      )}
      {q.status === 'sent' && (
        <div className="quote-send">
          {when}
          {/* The client's yes is the moment the job is confirmed (ADR 0140, part 4): one press records it and confirms the job, as the
              Confirmed task's own Yes does, rather than a second "Confirm job" to find after it. A job already confirmed, or
              one stopped, just takes the answer. */}
          {askingYes && confirmAsk ? (
            <Confirm question={confirmAsk} yes="Confirm job" no="Keep it as it is" onYes={accept} onNo={() => setAskingYes(false)} />
          ) : (
            <>
              <button type="button" className={primaryIfNext('answer')} disabled={confirms && job.pending} onClick={() => (confirmAsk ? setAskingYes(true) : accept())}>
                {confirms ? 'Client accepted: confirm job' : 'Client accepted'}
              </button>
              <button type="button" aria-expanded={!!why} onClick={() => setWhy(why ? undefined : { reason: null, note: '' })}>
                Client turned it down
              </button>
            </>
          )}
        </div>
      )}
      {q.status === 'sent' && why && (
        <fieldset className="turn-down">
          <legend>Why did they say no?</legend>
          <div className="choices">
            {TURN_DOWN_REASONS.map((r) => (
              <label key={r} className="choice">
                <input type="radio" name={`why-${q.id}`} checked={why.reason === r} onChange={() => setWhy({ ...why, reason: r })} />
                {TURN_DOWN_LABELS[r]}
              </label>
            ))}
          </div>
          <label className="field">
            Anything more <span className="optional">(optional)</span>
            <input value={why.note} onChange={(e) => setWhy({ ...why, note: e.target.value })} maxLength={TURN_DOWN_NOTE_LENGTH} placeholder="Went with a cheaper PA" />
          </label>
          <div className="actions">
            <button
              type="button"
              onClick={() =>
                go(() =>
                  client.mutate('quote.answer', {
                    id: q.id,
                    answer: 'declined',
                    on: on || today,
                    ...(why.reason ? { why: why.reason } : {}),
                    ...(why.note.trim() ? { note: why.note.trim() } : {}),
                  }).then(() => setWhy(undefined))
                )
              }
            >
              Record it as turned down
            </button>
            <button type="button" className="link quiet" onClick={() => setWhy(undefined)}>
              Cancel
            </button>
          </div>
          <p className="hint">Why helps price the next one. Leave it if they didn't say.</p>
        </fieldset>
      )}
      {/* Once somebody has said why it has no invoice, the card above holds that and the way back, so it isn't asked for here. */}
      {q.status === 'accepted' && !q.invoicedOn && billing.state === 'before' && <p className="hint">It's billed outside the app. Marking it invoiced keeps the record here too.</p>}
      {q.status === 'accepted' && !q.invoicedOn && billing.state !== 'said' && (
        <div className="quote-send">
          {when}
          <label>
            Invoice number
            <input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={60} placeholder="SH-1043" />
          </label>
          <button type="button" className={primaryIfNext('invoice')} onClick={() => go(() => client.mutate('quote.invoiced', { id: q.id, on: on || today, ref }))}>
            Mark invoiced
          </button>
        </div>
      )}
      {q.invoicedOn && !q.paidOn && (
        <div className="quote-send">
          {when}
          <button type="button" className={primaryIfNext('paid')} onClick={() => go(() => client.mutate('quote.paid', { id: q.id, on: on || today }))}>
            Mark paid
          </button>
        </div>
      )}
      {/* Taken back in the opposite order: the payment, then the invoice, then the answer. */}
      {(() => {
        const last = q.paidOn ? 'paid' : q.invoicedOn ? 'invoice' : q.answeredOn ? 'answer' : undefined
        if (!last) return null
        const words: [string, string] = { paid: ['Take the payment back', 'Take the payment back? The quote shows as owed again.'], invoice: ['Take the invoice back', 'Take the invoice back? It comes off the accountant’s files.'], answer: ["Take the client's answer back", "Take the client's answer back? The quote shows as sent, waiting on them."] }[last] as [string, string]
        return undo === last ? (
          <Confirm
            question={words[1]}
            yes={words[0]}
            onNo={() => setUndo(undefined)}
            onYes={() =>
              go(() =>
                last === 'paid'
                  ? client.mutate('quote.paid', { id: q.id, on: null })
                  : last === 'invoice'
                    ? client.mutate('quote.invoiced', { id: q.id, on: null, ref: '' })
                    : client.mutate('quote.answer', { id: q.id, answer: 'none', on: today })
              )
            }
          />
        ) : (
          <button type="button" className="link" onClick={() => setUndo(last)}>
            {words[0]}
          </button>
        )
      })()}
      <p className="hint">
        {canEmail
          ? "The quote itself goes by email from the operations mailbox; the rest here is the office's record of what happened outside the app."
          : "These are the office's records of what happened: the app sends nothing to the client."}
      </p>
    </section>
  )
}
