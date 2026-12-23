import {
  BILLED_FROM,
  BILLING_HOWS,
  BILLING_LABELS,
  byLongestOver,
  dayLabel,
  dsTiming,
  irishToday,
  jobsToBill,
  letterDay,
  listHeading,
  money,
  quoteStanding,
  STANDING_HEADINGS,
  UNBILLED_WORDS,
  type BillingHow,
  type JobToBill,
  type JobView,
  type UnbilledWhy,
  type View,
} from '@sh/shared'
import { useEffect, useRef, useState } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { ShowAll } from '../Fold.tsx'
import { Heading, Icon } from '../Icon.tsx'
import { WAITING_TO_SYNC } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { useToday } from '../view.ts'

/**
 * Billing a job that has ended (ADR 0306): the office's last step, and the one nothing else in the app asks for. Money lists
 * every job that went ahead, is over and has no invoice marked; the job's Quote tab asks it of that one job. Either is answered
 * in one press, which is done at once and taken back where it was made.
 */

/** A row of Ended, not billed: a job still to bill, or one answered here since the screen opened, kept in its place. */
type BillRow = JobToBill & { said?: BillingHow }

export interface ToBill {
  rows: BillRow[]
  /** How many are still to bill: what the heading and Home's count say. */
  due: number
  /** Said just before a row is answered, so the row is kept as its job leaves the list. */
  answering: (jobId: string) => void
}

/**
 * The jobs still to bill, with those answered here where they were until the screen is left. They're answered one after another
 * down the list: a row that went with its answer would put the next job's buttons under the same thumb, and the press after it
 * would be about a job nobody had read.
 */
export function useToBill(view: View): ToBill {
  const today = useToday()
  const [here, setHere] = useState<ReadonlySet<string>>(() => new Set())
  const due: BillRow[] = jobsToBill(view, today)
  const said = view.jobs.jobs.flatMap((job): BillRow[] => {
    const at = here.has(job.id) ? view.money.billing(job, today) : undefined
    return at?.state === 'said' ? [{ job, quote: quoteStanding(view.money.quotesOf(job.id)), why: 'none', days: 0, said: at.how }] : []
  })
  return { rows: [...due, ...said].sort(byLongestOver), due: due.length, answering: (id) => setHere((was) => (was.has(id) ? was : new Set(was).add(id))) }
}

/** Money › To follow up's jobs that ended and aren't billed, the longest over first, whatever became of their quotes. */
export function EndedNotBilled({ view, toBill, limit }: { view: View; toBill: ToBill; limit: number }) {
  if (!toBill.rows.length) return null
  return (
    <div className="follow-group">
      <h3 className="group">{listHeading(STANDING_HEADINGS['not-billed'], toBill.due)}</h3>
      <p className="hint">Jobs quoted from {letterDay(BILLED_FROM)} that are over, with no invoice marked. Open one to mark its quote invoiced, or say here why it has none.</p>
      <ShowAll items={toBill.rows} limit={limit} what="jobs" name="follow not billed">
        {(shown) => (
          <ul className="plain">
            {shown.map((r) => (
              <Row key={r.job.id} r={r} view={view} onSay={() => toBill.answering(r.job.id)} />
            ))}
          </ul>
        )}
      </ShowAll>
    </div>
  )
}

function Row({ r, view, onSay }: { r: BillRow; view: View; onSay: () => void }) {
  const today = useToday()
  const { job, quote, said } = r
  const about = [job.client?.name, quote && `version ${quote.version}`, quote && money(quote.totals.net)].filter(Boolean).join(' · ')
  return (
    <li className="row">
      <div>
        <a href={`#jobs/${encodeURIComponent(job.id)}/quote`}>{job.name}</a>
        <p>
          {about && (
            <>
              {about}
              <br />
            </>
          )}
          {said && <Icon name="done" />}
          {said ? BILLING_LABELS[said] : UNBILLED_WORDS[r.why]}
          {job.span && ` · ended ${dayLabel(job.span.end, today)}`}
          {view.money.billingPending(job.id) && ` · ${WAITING_TO_SYNC.toLowerCase()}`}
        </p>
      </div>
      <SayBilling job={job} said={said} back="Undo" onSay={onSay} />
    </li>
  )
}

/**
 * Why a job has no invoice here, in one press; or, once said, the way back in the same place. The buttons go with the press, so
 * the focus goes to what took their place, and a second press sooner than a decision could be is not taken: a double-click, or a
 * bounce on a touch screen, would land on the way back and undo what the first had just done.
 */
function SayBilling({ job, said, back, onSay }: { job: JobView; said: BillingHow | undefined; /** What taking it back is called. */ back: string; onSay?: () => void }) {
  const { run, error } = useAct()
  const next = useRef<HTMLButtonElement>(null)
  const pressed = useRef<number | undefined>(undefined)
  const moves = useRef(false)
  useEffect(() => {
    if (!moves.current) return
    moves.current = false
    next.current?.focus()
  }, [said])
  const say = (how: BillingHow | null) => {
    const now = performance.now()
    if (pressed.current !== undefined && now - pressed.current < dsTiming.settle) return
    pressed.current = now
    moves.current = true
    onSay?.()
    void run(() => client.mutate('billing.said', { projectId: job.id, how })).then((ok) => {
      if (!ok) moves.current = false
    })
  }
  return (
    <div className="say-billing">
      <div className="actions">
        {said ? (
          <button type="button" ref={next} onClick={() => say(null)} aria-label={`${back}: ${job.name}, ${BILLING_LABELS[said].toLowerCase()}`}>
            {back}
          </button>
        ) : (
          BILLING_HOWS.map((how, i) => (
            <button key={how} type="button" ref={i === 0 ? next : undefined} onClick={() => say(how)} aria-label={`${BILLING_LABELS[how]}: ${job.name}`}>
              {BILLING_LABELS[how]}
            </button>
          ))
        )}
      </div>
      <Refusal error={error} />
    </div>
  )
}

/** What's left to do on the Quote tab before the job is billed, by what became of its quote. */
const TO_DO: Record<UnbilledWhy, (ended: string) => string> = {
  accepted: (ended) => `The client said yes, and the job ended ${ended}. Mark it invoiced under What happened, or say why it has no invoice.`,
  sent: (ended) => `The job ended ${ended} with no answer recorded to its quote. Record the client's answer and the invoice under What happened, or say why it has no invoice.`,
  draft: (ended) => `The job ended ${ended} and its quote never went to the client. Send it and mark it invoiced, or say why it has no invoice.`,
  none: (ended) => `The job ended ${ended} with no quote. Make one and mark it invoiced, or say why it has no invoice.`,
}

/**
 * The same on the job's own Quote tab, above the quote: over, with no invoice, and what that leaves to do; or what was said of
 * it, by whom, what that changes, and the way back, which is here for good once Money's list has let the job go.
 */
export function BillingCard({ job, view }: { job: JobView; view: View }) {
  const today = useToday()
  const at = view.money.billing(job, today)
  if (at.state !== 'due' && at.state !== 'said') return null
  const title = at.state === 'due' ? 'Not billed yet' : BILLING_LABELS[at.how]
  const quoted = view.money.quotesOf(job.id).length > 0
  return (
    <section className="card billing-card" aria-label={title}>
      <Heading icon="document">{title}</Heading>
      {at.state === 'due' ? (
        <p>{TO_DO[at.why](dayLabel(at.since, today))}</p>
      ) : (
        <p>
          Marked{at.by ? ` by ${at.by}` : ''} on {dayLabel(irishToday(new Date(at.at)), today)}
          {view.money.billingPending(job.id) ? `, ${WAITING_TO_SYNC.toLowerCase()}` : ''}.
          {quoted && (at.how === 'elsewhere' ? " Its quote isn't counted as owed on Money." : " Its quote isn't counted on Money.")}
        </p>
      )}
      <SayBilling job={job} said={at.state === 'said' ? at.how : undefined} back="Take it back" />
    </section>
  )
}
