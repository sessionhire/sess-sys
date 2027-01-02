import {
  changeAsks,
  pictureStands,
  lastTimeHere,
  clientShowsOf,
  bouncedEmail,
  acceptPath,
  dayLabel,
  daysWord,
  reducedCharge,
  linesFor,
  MAX_LINES,
  money,
  moveWords,
  jobMoves,
  newId,
  pctWord,
  printedJob,
  QUOTE_STATUS_LABELS,
  type JobMoney,
  type JobView,
  type QuoteLine,
  type QuoteTotals,
  type QuoteView,
  type View,
  depositCents,
  validUntil,
  versionChanges,
  lineCostOf,
  ownKitUncosted,
  quoteMargin,
  suggestionLine,
  workDays,
  plural,
} from '@sh/shared'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Refusal, useAct } from '../act.tsx'
import { Empty } from '../Empty.tsx'
import { Heading } from '../Icon.tsx'
import { client } from '../sync.ts'
import { useToday } from '../view.ts'
import { inApp } from '../native.ts'
import { usePrintSheet } from '../printing.ts'
import { serverUrl } from '../server.ts'
import { QuotePill } from './QuoteStatus.tsx'
import { MarginWords } from './QuoteLine.tsx'
import { ClientTurnsField, QuotePictureFigure } from './QuotePicture.tsx'
import { useQuotePicture } from './quotePicture.ts'
import { Lines, QuoteSheet, QuoteSheetPage, Totals } from './QuoteSheet.tsx'
import { BillingCard } from './Billing.tsx'
import { InCurrentRms, NewVersion, nextRecord, Records } from './QuoteRecords.tsx'
import { SinceSent } from './QuoteMoved.tsx'
import { Draft } from './QuoteDraft.tsx'
import { FromPastGig } from './PastJobs.tsx'
import { addKitFromQuote, kitToAdd } from './Kit.tsx'
import { DeleteQuote } from './QuoteDelete.tsx'
import { PastDebriefsList } from './Debrief.tsx'
import { Emails, quoteEmailForm, SendQuote } from './QuoteEmail.tsx'
import { hasKept } from '../typed.ts'
import { useEmailAgainAsked } from './quoteSend.ts'
import { useQuotesByEmail } from '../MailboxCard.tsx'

export { InStep, QuotePill } from './QuoteStatus.tsx'

/**
 * A job's quote (ADR 0042), #jobs/<id>/quote, for the office and directors:
 * built from the job's kit and crew at the price list, every line open to
 * change while it's a draft, then kept as it went once it's gone to the
 * client, with a new version for any change after. It prints as an A4 page
 * to save as a PDF, as the call sheet does, and once the office has turned
 * it on it goes to the client by email from the operations mailbox with
 * that page attached (ADR 0101). The client's answer, the invoice and the
 * payment are records the office keeps here of what happened outside it.
 */

/** "€1,250.00 before VAT": what a quote is talked about as. */
const netWords = (t: QuoteTotals) => `${money(t.net)} before VAT`

function MarginLine({ jm }: { jm: JobMoney & { margin: number } }) {
  const { margin, hires, hiresAtQuoteCost: fromQuote, hiresUnpriced: unpriced, hiresUnordered: unordered } = jm
  const costs = jm.costs + jm.toCome
  const agreed = hires - fromQuote
  return (
    <p className={`margin-line${margin < 0 ? ' bad' : ''}`}>
      {/* What's left once the freelancers booked or approved so far are paid, as Money counts it; not the quote's own
          expected margin, which is worked from its lines' costs, so the two are named apart (audit, 5 November 2026, finding 24). */}
      {/* Sub-hire too, from the prices agreed on its orders (audit of 22 December 2026, finding 14), and said when one has none yet.
          Kit hired in with no price agreed is taken off at what this quote says it costs us, and said when it has no cost (ADR 0370). */}
      Left after freelancers{hires > 0 || unpriced > 0 || unordered > 0 ? ' and sub-hire' : ''} so far: <b>{money(margin)}</b>
      {(costs > 0 || hires > 0) && (
        <span className="muted">
          {' '}
          (
          {[
            costs > 0 && `${money(costs)} of freelancers booked or approved`,
            agreed > 0 && `${money(agreed)} agreed with suppliers`,
            fromQuote > 0 && `${money(fromQuote)} of kit hired in at this quote's own cost, with no price agreed yet`,
          ]
            .filter(Boolean)
            .join(', ')}
          )
        </span>
      )}
      {unpriced > 0 && <span className="muted"> {plural(unpriced, 'sub-hire line')} with no price agreed yet.</span>}
      {unordered > 0 && (
        <span className="muted">
          {' '}
          {plural(unordered, 'product')} hired in with no order or cost yet, so {unordered === 1 ? "it isn't" : "they aren't"} taken off.
        </span>
      )}
    </p>
  )
}

/**
 * The job's Quote tab (ADR 0140, part 4): the quote itself, worked on as the job's Quoting stage, under the job's own head and
 * Next, rather than on a page of its own with a head and a Next repeated. #jobs/<id>/quote opens it.
 */
export function QuotePart({ view, job }: { view: View; job: JobView }) {
  const jobId = job.id
  const m = view.money
  const versions = m.quotesOf(jobId)
  const [picked, setPicked] = useState<string>()
  // Printed in the press itself, or by the iPhone app's own print (Colly, 9 December 2026: on an iPhone it spun and never printed).
  const sheet = usePrintSheet()
  const printing = !!sheet.printing
  // The email box opens again on a version whose email was left part written (ADR 0380).
  const [composing, setComposing] = useState<string | undefined>(() => versions.find((v) => hasKept(quoteEmailForm(v.id)))?.id)
  // The versions printed here since the page opened: one sent today and not printed yet keeps Print as its one red press
  // (audit of the quote flow, 8 November 2026, finding 14), since getting it to the client comes before their answer.
  const [printed, setPrinted] = useState<ReadonlySet<string>>(() => new Set())
  const shownId = useRef<string | undefined>(undefined)
  // The file a browser offers to save the PDF as is the tab's title: the quote's, as the emailed PDF is named, while it prints (ADR 0139).
  const fileName = useRef('')
  const keptTitle = useRef<string | undefined>(undefined)
  const printQuote = () => {
    const id = shownId.current
    keptTitle.current ??= document.title
    if (fileName.current) document.title = fileName.current
    const done = () => {
      if (keptTitle.current !== undefined) document.title = keptTitle.current
      keptTitle.current = undefined
      if (id) setPrinted((was) => new Set(was).add(id))
    }
    addEventListener('afterprint', done, { once: true })
    void sheet.press().then((ok) => {
      if (!inApp()) return
      removeEventListener('afterprint', done)
      if (ok) return done()
      if (keptTitle.current !== undefined) document.title = keptTitle.current
      keptTitle.current = undefined
      // A copy of the app that can't print yet: the quote's PDF, as the server makes it, which the app opens to print or share.
      if (id) open(serverUrl(`/api/quotes/${encodeURIComponent(id)}/pdf`), '_blank')
    })
  }
  const today = useToday()
  // Send by email only while the mailbox can send (audit, 5 November 2026, finding 49).
  const byEmail = useQuotesByEmail(m)

  const q = versions.find((v) => v.id === picked) ?? m.draftOf(jobId) ?? m.currentOf(jobId) ?? versions[0]
  const current = m.currentOf(jobId)
  // The shown version's last email bounced (ADR 0172): sending it again, to the addresses put right, is the press.
  const bounced = q ? bouncedEmail(q.emails) : undefined
  // Next's "Fix address and resend" (ADR 0172): the email opens on the current version, at the addresses it went to.
  const againAsked = useEmailAgainAsked(jobId)
  useEffect(() => {
    if (!againAsked || !current) return
    setPicked(current.id)
    setComposing(current.id)
  }, [againAsked])
  const settled = versions.some((v) => v.invoicedOn)
  const jm = m.job(jobId)
  // The quote's one filled red is what to record next on the current version, under What happened (nextRecord). Sending or printing
  // any version takes the red only once there's nothing left to record (UX sweep, 6 November 2026, move 1).
  // Once the job is past Quoting (ADR 0140), its own Next is here too, so the quote isn't a page that ends: the job's next step (the
  // crew, the kit, the pick) holds the one red, and the invoice and payment records wait plain until the work is done.
  const jobNext = view.steps.of(job.id)?.current
  const onTheJob = !!jobNext && jobNext.key !== 'quote' && jobNext.key !== 'confirmed'
  // The job has moved since the version that counts went (ADR 0307): amending it, or leaving it as it is, comes before anything to
  // record or send, as each of those would be of the job as it was.
  const moved = !!current?.moved && !current.moved.stands
  const toSend = !moved && !!q && q.status === 'sent' && q.id === current?.id && q.sentOn === today && !q.emails.length && !byEmail && !printed.has(q.id)
  const billing = m.billing(job, today)
  const next = current ? nextRecord(current, job, billing) : undefined
  const recording = !moved && !toSend && next !== undefined && !(onTheJob && (next === 'invoice' || next === 'paid'))
  // Sending and printing take the red only when nothing else holds it: not a record to make, nor the job's own Next.
  const plainSend = moved || recording || onTheJob
  shownId.current = q?.id
  // Printed for the job it went for, once it has gone (ADR 0307), as the PDF and the client's page are.
  // The picture of its screens in the venue (ADR 0326), while it's of them where the page says it's for. Here before Print is pressed.
  const pictured = q && pictureStands(q, (q.status !== 'draft' && q.forJob ? q.forJob.venue : job.venue)?.id)
  const { src: picture } = useQuotePicture(pictured ? q : undefined)
  const printedFor = q && q.status !== 'draft' && q.forJob ? printedJob(q.forJob) : job
  fileName.current = q ? `${q.number && q.status !== 'draft' && !q.numberPending ? `Quote ${q.number}` : 'Draft quote'} - ${printedFor.name}` : ''

  return (
    // Under the job's own head, Next and stage line (ADR 0140, part 4): the version's own card says which it is and where it stands.
    <div className="quote-screen job-quote">
      {(versions.length > 1 || (q && !q.latest) || (jm && jm.margin !== null && q?.id === current?.id)) && (
      <section className="card plain quote-versions">
        {versions.length > 1 && (
          <div className="filters" role="group" aria-label="Versions">
            {versions.map((v) => (
              <button key={v.id} type="button" aria-pressed={v.id === q?.id} onClick={() => setPicked(v.id)}>
                Version {v.version} · {v.paidOn ? 'Paid' : v.invoicedOn ? 'Invoiced' : QUOTE_STATUS_LABELS[v.status]}
              </button>
            ))}
          </div>
        )}
        {q && !q.latest && <p className="hint">An older version, kept as it went to the client. The newest is version {versions[0]!.version}.</p>}
        {jm && jm.margin !== null && q?.id === current?.id && <MarginLine jm={{ ...jm, margin: jm.margin }} />}
      </section>
      )}

      {/* Over with nothing to say it was billed (ADR 0306): first, whichever version is picked, as it's of the job. */}
      <BillingCard job={job} view={view} />

      {/* What the job has done since the version that counts went: above it, as it's what to do about it. */}
      {q?.latest && q.id === current?.id && !settled && <SinceSent q={q} view={view} plain={onTheJob} onMade={setPicked} />}

      {q && <SinceBefore q={q} versions={versions} view={view} />}

      {/* What crews said last time at this venue or for this client (ADR 0257, step 2), while the quote is being made. */}
      {(!q || q.status === 'draft') && <LastTimeHere view={view} job={job} />}

      {!q ? (
        <FirstQuote view={view} job={job} plain={onTheJob} />
      ) : q.status === 'draft' ? (
        <Draft key={q.id} q={q} view={view} job={job} onPrint={printQuote} />
      ) : (
        <>
          <section className="card" aria-label={`Version ${q.version}`}>
            <header className="title">
              <h2>Version {q.version}</h2>
              <QuotePill q={q} />
            </header>
            <p className="quote-facts">
              {q.number ? `Quote ${q.number}${q.numberPending ? " (once it's saved)" : ''}` : 'Sent before quotes had numbers'} · Valid until {dayLabel(validUntil(q, today))}
              {q.depositPct ? ` · A deposit of ${pctWord(q.depositPct)}, ${money(depositCents(q.totals.gross, q.depositPct))}` : ''}
            </p>
            <Lines lines={q.lines} />
            <Totals totals={q.totals} agreed={q.agreedCents != null} lines={q.lines} />
            {/* The office sees every line; the client was shown less when the draft said so (ADR 0295). */}
            {clientShowsOf(q) !== 'prices' && (
              <p className="hint">{clientShowsOf(q) === 'totals' ? 'The client is shown each group’s total, not the lines.' : 'The client is shown the lines without their price each.'}</p>
            )}
            {/* What a quote makes (ADR 0089) is seen by all who see quotes: the office and directors, the only ones shown this tab. */}
            <p className="quote-margin">
              <MarginWords label="Expected margin" margin={quoteMargin(q.totals.net, q.lines.map((l) => lineCostOf(l, l.kind === 'crew' ? m.bookedRate(job.id, l) : undefined, m.quoting.ownKitCostPct)), ownKitUncosted(q.lines, m.quoting.ownKitCostPct))} />
              <small> From the quote's own costs. Not printed.</small>
            </p>
            {q.notes && <p className="notes">{q.notes}</p>}
            {pictured && <QuotePictureFigure q={q} />}
            {pictured && <ClientTurnsField q={q} gone />}
            <Emails emails={q.emails} />
            <ChangesAsked q={q} />
            <ClientLink q={q} on={!!m.quoting.acceptOnline} />
            {composing === q.id ? (
              <SendQuote q={q} onSent={() => setComposing(undefined)} onCancel={() => setComposing(undefined)} {...(bounced ? { after: bounced } : {})} />
            ) : (
              <div className="actions">
                {byEmail && q.latest && (
                  <button type="button" className={(plainSend || q.emails.length) && !(bounced && !moved) ? undefined : 'primary'} onClick={() => setComposing(q.id)}>
                    {bounced ? 'Fix address and resend' : q.emails.length ? 'Send again' : 'Email quote'}
                  </button>
                )}
                <button type="button" className={plainSend || (byEmail && q.latest && !q.emails.length) ? undefined : 'primary'} onClick={printQuote}>
                  Print or save PDF
                </button>
                {q.latest && !settled && <NewVersion q={q} onMade={setPicked} />}
              </div>
            )}
            {settled && q.latest && <p className="hint">It's invoiced, so it can't be amended.</p>}
          </section>
          {q.id === current?.id && <Records q={q} job={job} billing={billing} canEmail={byEmail} quiet={toSend || moved || (onTheJob && (next === 'invoice' || next === 'paid'))} />}
        </>
      )}

      {/* At the foot, away from everything done every day: an admin's alone, and hard on purpose (ADR 0135). */}
      {q && <DeleteQuote q={q} job={job} versions={versions} onDeleted={() => setPicked(undefined)} />}

      <InCurrentRms jobId={job.id} />

      {printing &&
        q &&
        createPortal(
          <div className="print-sheet quote-sheet">
            <QuoteSheetPage q={q} />
            <QuoteSheet q={q} job={printedFor} office={view.office} quoting={m.quoting} picture={picture} />
          </div>,
          document.body
        )}
    </div>
  )
}

/**
 * What the client asked to change on their link (user flows of 14 December 2026, finding 5), in their words, on the
 * version they asked it of. The answer is a new version: once one has gone, this one says it was asked, and no more.
 */
function ChangesAsked({ q }: { q: QuoteView }) {
  // Every request on this version, oldest first (ADR 0375): a second one adds to the first.
  const asks = changeAsks(q)
  if (!asks.length) return null
  const when = (iso: string) => {
    const at = new Date(iso)
    return `${dayLabel(at.toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' }))} at ${at.toLocaleTimeString('en-IE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Dublin' })}`
  }
  const open = q.latest && q.status === 'sent'
  const next = open ? '. Amend the quote and send them the new version.' : '.'
  return (
    <div className={open ? 'warn-line changes-asked' : 'hint changes-asked'}>
      {asks.length === 1 ? (
        <>
          <p>
            <b>{asks[0]!.name}</b> asked for changes on their link, {when(asks[0]!.at)}
            {next}
          </p>
          <p className="changes-note">{asks[0]!.note}</p>
        </>
      ) : (
        <>
          <p>
            The client asked for changes on their link {asks.length} times{next}
          </p>
          <ol className="changes-asks">
            {asks.map((a) => (
              <li key={a.at}>
                <p>
                  <b>{a.name}</b>, {when(a.at)}
                </p>
                <p className="changes-note">{a.note}</p>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  )
}

/**
 * The client's link (ADR 0121): while the office takes answers online, a version with the client has it to copy, for a
 * quote sent another way than the email that carries it. An accept there is said here, with the name typed and when,
 * whether or not it's still on.
 */
function ClientLink({ q, on }: { q: QuoteView; on: boolean }) {
  const [copied, setCopied] = useState(false)
  if (q.acceptedOnline) {
    const at = new Date(q.acceptedOnline.at)
    const day = at.toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })
    return (
      <p className="accepted-online">
        Accepted online by <b>{q.acceptedOnline.name}</b>, {dayLabel(day)} at {at.toLocaleTimeString('en-IE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Dublin' })}.
        {/* Their own reference, typed with their yes (user flows of 24 November 2026, gap 13): what their accounts want on the invoice. */}
        {q.acceptedOnline.ref && (
          <>
            {' '}
            Their reference: <b>{q.acceptedOnline.ref}</b>.
          </>
        )}
      </p>
    )
  }
  if (!on || !q.acceptToken || !q.latest || q.status !== 'sent') return null
  const link = `${location.origin}${acceptPath(q.acceptToken)}`
  return (
    <div className="client-link">
      <p className="hint">The client can accept this version online, with their name and a tick, at its own link. An emailed quote carries it.</p>
      <div className="actions">
        <button type="button" onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true))}>
          {copied ? 'Copied' : "Copy client link"}
        </button>
        <a className="button quiet" href={link} target="_blank" rel="noreferrer">
          Open it as they see it
        </a>
      </div>
    </div>
  )
}

/** What changed since the version before (ADR 0084), so the office can tell the client in a sentence. */
function SinceBefore({ q, versions, view }: { q: QuoteView; versions: QuoteView[]; view: View }) {
  const today = useToday()
  const before = versions.find((v) => v.version < q.version)
  if (!before) return null
  const c = versionChanges(before, q)
  // The job each is for (ADR 0307): a draft's is the job as it is, which is how it would go.
  const forJob = q.status === 'draft' ? view.money.jobNow(q.projectId, q.forName) : q.forJob
  const moved = before.forJob && forJob ? moveWords(jobMoves(before, before.forJob, forJob), before.forJob, forJob, today) : []
  const gross = q.totals.gross - before.totals.gross
  const terms = (l: QuoteLine) => (l.per === 'once' ? `${l.qty} at ${money(l.unitCents)} once` : `${l.qty} for ${daysWord(l.days)} at ${money(l.unitCents)} a day`)
  const none = moved.length + c.added.length + c.removed.length + c.changed.length === 0 && !c.discount && !c.agreed
  return (
    <section className="card version-changes" aria-label={`What changed since version ${before.version}`}>
      <h2>What changed since version {before.version}</h2>
      {none ? (
        <p>No changes yet: still {money(q.totals.gross)}, the same as version {before.version}.</p>
      ) : (
        <>
          <ul>
            {moved.map((w) => (
              <li key={w.kind}>
                {w.label}: {w.now}, was {w.was}
              </li>
            ))}
            {c.added.map((l) => (
              <li key={l.id}>
                Added {l.what}: {terms(l)}
              </li>
            ))}
            {c.removed.map((l) => (
              <li key={l.id}>Took off {l.what}</li>
            ))}
            {c.changed.map(({ line, was }) => (
              <li key={line.id}>
                {line.what}: {terms(line)}, was {terms(was)}
              </li>
            ))}
            {c.agreed && (
              <li>
                {c.agreed.now === null ? `No price agreed, was ${money(c.agreed.was!)}` : c.agreed.was === null ? `Price agreed at ${money(c.agreed.now)} before VAT` : `Price agreed ${money(c.agreed.now)}, was ${money(c.agreed.was)}`}
              </li>
            )}
            {c.discount && (
              <li>
                Discount {pctWord(c.discount.now)}, was {pctWord(c.discount.was)}
              </li>
            )}
          </ul>
          <p>
            The total is <b>{money(q.totals.gross)}</b>,{' '}
            {gross === 0 ? 'the same as before' : `${money(Math.abs(gross))} ${gross > 0 ? 'more' : 'less'} than version ${before.version}'s ${money(before.totals.gross)}`}.
          </p>
        </>
      )}
    </section>
  )
}

/** With no quote yet: one built from the job, which the office then changes. */
function FirstQuote({ view, job, plain }: { view: View; job: JobView; plain?: boolean }) {
  const m = view.money
  const today = useToday()
  const { run, error } = useAct()
  const source = m.sourceOf(job.id)
  const unpriced = source.kit.filter((k) => m.productPrice(k.modelId) === undefined).length
  const discount = m.discountOf(job.clientId)
  const build = (withLines: boolean) => {
    const lines = withLines ? linesFor(source.kit, source.crew, { product: m.productPrice, role: m.rolePrice, crew: (c) => reducedCharge(c.phase, m.rolePrice(c.role, c.grade), m.quoting), rate: m.productRate }, newId) : []
    void run(() => client.mutate('quote.save', { id: newId(), projectId: job.id, lines: lines.slice(0, MAX_LINES), discountPct: discount ?? 0, notes: '' }))
  }
  return (
    <section className="card" aria-label="Make a quote">
      <h2>Make a quote</h2>
      {source.kit.length + source.crew.length === 0 ? (
        // Where to add them, from here (audit, 5 November 2026, finding 16): a quote is built from the job's kit and crew.
        <Empty>
          The job has no kit or crew yet, so a quote would start empty. <a href={`#jobs/${encodeURIComponent(job.id)}/kit`}>Add the kit</a> or{' '}
          <a href={`#jobs/${encodeURIComponent(job.id)}/crew`}>add crew</a> first, or start one empty and type the lines.
        </Empty>
      ) : (
        <p>
          {source.kit.length} kit line{source.kit.length === 1 ? '' : 's'} and {source.crew.length} crew call{source.crew.length === 1 ? '' : 's'}, each for the days
          it's out or worked, at the price list's day prices
          {discount ? `, with ${job.client?.name}'s ${pctWord(discount)} off` : ''}. You can change any of it before it goes.
        </p>
      )}
      {unpriced > 0 && (
        <p className="warn-line">
          {unpriced} product{unpriced === 1 ? " has" : 's have'} no day price yet, so {unpriced === 1 ? 'it goes' : 'they go'} in at nothing to price. Set prices on the{' '}
          <a href="#jobs/money/prices">price list</a> for next time.
        </p>
      )}
      <Refusal error={error} />
      <div className="actions">
        {source.kit.length + source.crew.length > 0 && (
          // Plain once the job is past Quoting: its own Next, in the head, holds the page's one red (ADR 0140, part 4).
          <button type="button" className={plain ? undefined : 'primary'} onClick={() => build(true)}>
            Build from job
          </button>
        )}
        <button type="button" onClick={() => build(false)}>
          Start one empty
        </button>
      </div>
      {/* Or from a past gig like this one (Colly, 27 November 2026), its kit going on the job's kit list too, as New quote's does (ADR 0102). */}
      <FromPastGig
        view={view}
        job={job}
        days={workDays(job)}
        today={today}
        adding={(words) => `Start quote with ${words}`}
        onAdd={async (picked) => {
          const lines = picked.map((x) => suggestionLine(x.s, newId())).slice(0, MAX_LINES)
          const saved = await client.mutate('quote.save', { id: newId(), projectId: job.id, lines, discountPct: discount ?? 0, notes: '' })
          await addKitFromQuote(job.id, kitToAdd(view, lines, job.id), saved.id)
        }}
      />
    </section>
  )
}

/**
 * Last time here (ADR 0257, step 2): before the kit and crew are priced, what the crews said after the latest jobs at
 * this venue or for this client: what went wrong, what went out and wasn't used, and about the venue. Nothing to say,
 * no card. Read-only: each job's own page is where it's changed.
 */
function LastTimeHere({ view, job }: { view: View; job: JobView }) {
  const past = lastTimeHere(view.jobs.jobs, view.debriefs, job)
  if (!past.length) return null
  return (
    <section className="card debrief last-time" aria-label="Last time here">
      <Heading icon="history">Last time here</Heading>
      <p className="hint">What the crew said after the latest jobs {job.venueId || job.phases.some((p) => p.venueId) ? 'at this venue or ' : ''}for this client. Worth a look before the kit goes on.</p>
      <PastDebriefsList view={view} past={past} />
    </section>
  )
}
