import {
  irishToday,
  matchOpportunities,
  MAX_LINES,
  money,
  newId,
  plural,
  rmsDay,
  rmsDepth,
  rmsJobDraft,
  rmsOutcome,
  rmsSuggestions,
  spanLabel,
  STATUS_LABELS,
  STOPPED,
  suggestionLine,
  type JobView,
  type RmsClientStats,
  type RmsLine,
  type RmsMatches,
  type RmsMatchRow,
  type RmsOffered,
  type RmsOpportunity,
  type RmsOpportunityPage,
  type RmsOpportunityWithLines,
  type View,
} from '@sh/shared'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { AdminWords } from '../AdminWords.tsx'
import { Empty } from '../Empty.tsx'
import { STILL_ARRIVING } from '../home/copying.ts'
import { useAccess } from '../role.ts'
import { client } from '../sync.ts'
import { JOBS, MONEY, type Step } from '../Up.tsx'
import { pricingOf, Suggestions, takingWords } from './Claude.tsx'
import { ClientField, clientNamed, NewOrNear, Top, VenueField, venueNamed } from './common.tsx'
import { addKitFromQuote, kitToAdd } from './Kit.tsx'
import { NotYours } from './Money.tsx'
import { clientWords, getJson, postJson, useAsked, type Loaded } from './rms.ts'
import { glideTo } from '../glide.ts'
import { SearchField } from '../SearchField.tsx'

/**
 * Past quotes from Current RMS (ADR 0078), #jobs/money/current-rms, for
 * the office and directors: every opportunity read from Current RMS,
 * newest first, found by number, subject, client or venue, and each one's
 * lines as Current RMS had them. Read only: the server keeps the copy and
 * answers from it, since it is too big and too private to go on every
 * phone, so it needs signal. Each can be linked to the job it was for
 * (ADR 0092), and how each client's quotes went is in a card of its own.
 */

const PAST: Step = { href: '#jobs/money/current-rms', label: 'Past quotes', up: 'All past quotes' }

const dayOf = (at: string | null) => (at ? new Date(at).toLocaleDateString('en-IE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Dublin' }) : '')
const span = (o: Pick<RmsOpportunity, 'startsAt' | 'endsAt'>) => {
  const a = dayOf(o.startsAt)
  const b = dayOf(o.endsAt)
  return a && b && a !== b ? `${a} to ${b}` : a
}
const stateWords = (o: Pick<RmsOpportunity, 'state' | 'status'>) => [o.state, o.status].filter(Boolean).join(', ')

export function PastQuotesScreen({ view }: { view: View }) {
  const [search, setSearch] = useState('')
  const [asked, setAsked] = useState('')
  const [page, setPage] = useState(1)
  const [loaded, setLoaded] = useState<Loaded<RmsOpportunityPage>>({ state: 'loading' })
  const can = useAccess().can('money')

  // Asked a moment after typing stops, so each letter isn't a request.
  useEffect(() => {
    const t = setTimeout(() => {
      setAsked(search.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(t)
  }, [search])
  useEffect(() => {
    if (!can) return
    let live = true
    void getJson<RmsOpportunityPage>(`/api/rms/opportunities?q=${encodeURIComponent(asked)}&page=${page}`).then((l) => live && setLoaded(l))
    return () => {
      live = false
    }
  }, [asked, page, can])

  if (!can) return <NotYours view={view} here="Past quotes" />
  return (
    <div className="app crew jobs money past-quotes">
      <Top view={view} up={{ steps: [JOBS, MONEY], here: 'Past quotes' }} />
      <section className="card">
        <h1>Past quotes from Current RMS</h1>
        <p className="hint">
          Every opportunity read from Current RMS, as it was there: quotes, orders, lost and dead ones. Read only. To read them again, go to{' '}
          <a href="#admin/connections">Admin › Connections</a>.
        </p>
        <SearchField className="search" type="search" placeholder="Find by number, job, client or venue" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Find a past quote" />
        <p>
          <a href="#jobs/money/current-rms/match">Match them to our jobs ›</a>
        </p>
      </section>
      <section className="card" aria-label="Past quotes" aria-busy={loaded.state === 'loading'}>
        {loaded.state === 'loading' && <p className="hint">Looking…</p>}
        {loaded.state === 'offline' && <p className="hint">Past quotes are kept on the server, so they need signal. Try again when you have it.</p>}
        {loaded.state === 'gone' && <p className="alert">{loaded.error}</p>}
        {loaded.state === 'ready' && (
          <>
            {loaded.data.total === 0 ? (
              asked ? (
                <Empty>{`No past quote matches “${asked}”.`}</Empty>
              ) : (
                <p className="empty">
                  Nothing has been read from Current RMS yet. It's brought in under <a href="#admin/connections">Admin › Connections</a>, once Current RMS is
                  connected there.
                </p>
              )
            ) : (
              <p className="hint">
                {plural(loaded.data.total, 'past quote')}
                {asked ? ` matching “${asked}”` : ''}, newest first.
              </p>
            )}
            <ul className="job-list">
              {loaded.data.opportunities.map((o) => (
                <li key={o.id}>
                  <a className="job-row" href={`#jobs/money/current-rms/${o.id}`}>
                    <div>
                      <b>{o.subject || o.number}</b>
                      <p>{[o.number, o.client, span(o)].filter(Boolean).join(' · ')}</p>
                      <p className="hint">{stateWords(o)}</p>
                    </div>
                    <div className="side">
                      {money(o.netCents)}
                      <span aria-hidden="true"> ›</span>
                    </div>
                  </a>
                </li>
              ))}
            </ul>
            {loaded.data.total > 50 && (
              <div className="row">
                <button type="button" className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>
                  Newer
                </button>
                <span className="hint">
                  Page {page} of {Math.ceil(loaded.data.total / 50)}
                </span>
                <button type="button" className="secondary" disabled={page * 50 >= loaded.data.total} onClick={() => setPage(page + 1)}>
                  Older
                </button>
              </div>
            )}
          </>
        )}
      </section>
      <ByClient />
    </div>
  )
}

const CLIENTS_SHOWN = 12

/** How each client's quotes went in Current RMS (ADR 0092): how many went ahead, the usual discount, and when last. */
function ByClient() {
  const loaded = useAsked<RmsClientStats[]>(true, 'clients', () => getJson('/api/rms/clients'))
  const [all, setAll] = useState(false)
  if (loaded.state !== 'ready' || loaded.data.length === 0) return null
  const shown = all ? loaded.data : loaded.data.slice(0, CLIENTS_SHOWN)
  return (
    <section className="card" aria-label="By client">
      <h2>By client</h2>
      <p className="hint">
        Went ahead means it became an order that wasn't cancelled. A quote whose days are past with no order didn't. Ones still to come aren't counted either way. The
        discount is off what the lines came to, on those that went ahead.
      </p>
      <ul className="job-list">
        {shown.map((c) => (
          <li key={c.client} className="job-row">
            <div>
              <b>{c.client}</b>
              <p className="hint">{clientWords(c)}</p>
            </div>
            <div className="side">{plural(c.quotes, 'quote')}</div>
          </li>
        ))}
      </ul>
      {!all && loaded.data.length > CLIENTS_SHOWN && (
        <button type="button" className="link quiet" onClick={() => setAll(true)}>
          Show all {loaded.data.length} clients
        </button>
      )}
    </section>
  )
}

function LineRow({ l }: { l: RmsLine }) {
  const depth = rmsDepth(l.path)
  if (l.kind === 'Group') {
    return (
      <li className="rms-group" style={{ paddingInlineStart: `${depth}rem` }}>
        <b>{l.name}</b>
      </li>
    )
  }
  const detail = [
    `${l.quantity.toLocaleString('en-IE')} × ${money(l.priceCents)}${l.period ? ` (${l.period.toLowerCase()})` : ''}`,
    l.chargeableDays != null ? `${l.chargeableDays.toLocaleString('en-IE')} chargeable day${l.chargeableDays === 1 ? '' : 's'}` : '',
    l.discountPct ? `${l.discountPct.toLocaleString('en-IE')}% off` : '',
    l.rateDefinition,
    l.subRent ? 'subhired' : '',
  ].filter(Boolean)
  return (
    <li className="job-row" style={{ paddingInlineStart: `${depth}rem` }}>
      <div>
        <span>{l.name}</span>
        <p className="hint">
          {[l.kind === 'Accessory' ? 'Accessory' : l.transaction, ...detail].filter(Boolean).join(' · ')}
        </p>
      </div>
      <div className="side">{money(l.totalCents)}</div>
    </li>
  )
}

/**
 * The job here a past quote is for: the one it's linked to, or else the one it most looks like (ADR 0103), from its
 * days, client and name, as Match to jobs finds them. A job that's stopped isn't offered.
 */
export function jobFor(o: RmsOpportunity, linked: { id: string } | null, jobs: readonly JobView[]): { job: JobView; linked: boolean } | undefined {
  const byId = (id: string) => jobs.find((j) => j.id === id)
  const was = linked && byId(linked.id)
  if (was) return { job: was, linked: true }
  const going = jobs.filter((j) => j.span && !STOPPED.includes(j.status))
  const [m] = matchOpportunities(
    [{ id: o.id, subject: o.subject, client: o.client, startsAt: o.startsAt, endsAt: o.endsAt }],
    going.map((j) => ({ id: j.id, name: j.name, client: j.client?.name ?? '', start: j.span!.start, end: j.span!.end }))
  )
  const job = m?.projectId ? byId(m.projectId) : undefined
  return job && { job, linked: false }
}

export function PastQuoteScreen({ view, id: asked }: { view: View; id: string }) {
  const can = useAccess().can('money')
  // #jobs/money/current-rms/<id>/job opens it with the job being made (ADR 0102), as the Quotes page's "Make a job" does;
  // …/onto with its lines being put on the quote of the job it's for (ADR 0103), as the job's own quote page offers.
  const id = asked.replace(/\/(job|onto)$/, '')
  const [doing, setDoing] = useState<'job' | 'onto' | undefined>(asked.endsWith('/job') ? 'job' : asked.endsWith('/onto') ? 'onto' : undefined)
  useEffect(() => setDoing(asked.endsWith('/job') ? 'job' : asked.endsWith('/onto') ? 'onto' : undefined), [asked])
  const asked_ = useAsked<RmsOpportunityWithLines>(can, id, () => getJson(`/api/rms/opportunities/${encodeURIComponent(id)}`))
  // Days corrected on this page (ADR 0138) show at once, without asking for the whole quote again.
  const [days, setDays] = useState<{ id: string } & Pick<RmsOpportunity, 'startsAt' | 'endsAt' | 'corrected'>>()
  const loaded: Loaded<RmsOpportunityWithLines> =
    asked_.state === 'ready' && days?.id === id ? { ...asked_, data: { ...asked_.data, opportunity: { ...asked_.data.opportunity, ...days, id: asked_.data.opportunity.id } } } : asked_
  const ready = loaded.state === 'ready' ? loaded.data : undefined
  const forJob = useMemo(() => ready && jobFor(ready.opportunity, ready.job ?? null, view.jobs.jobs), [ready, view.jobs.jobs])

  if (!can) return <NotYours view={view} here="Past quote" />
  const o = loaded.state === 'ready' ? loaded.data.opportunity : undefined
  const here = o ? o.subject || o.number : 'Past quote'
  return (
    <div className="app crew jobs money past-quote">
      <Top view={view} up={{ steps: [JOBS, MONEY, PAST], here }} />
      {loaded.state === 'loading' && (
        <section className="card">
          <p className="hint">Looking…</p>
        </section>
      )}
      {loaded.state === 'offline' && (
        <section className="card">
          <p className="hint">Past quotes are kept on the server, so they need signal. Try again when you have it.</p>
        </section>
      )}
      {loaded.state === 'gone' && (
        <section className="card">
          <p className="alert">{loaded.error}</p>
        </section>
      )}
      {loaded.state === 'ready' && o && (
        <>
          <section className="card">
            <h1>{here}</h1>
            <p>{[o.number, o.client, o.venue].filter(Boolean).join(' · ')}</p>
            <p className="hint">
              {[stateWords(o), span(o), o.chargeableDays != null ? `${o.chargeableDays.toLocaleString('en-IE')} chargeable days` : ''].filter(Boolean).join(' · ')}
            </p>
            <Days o={o} onDays={(d) => setDays({ id, ...d })} />
            <p>
              {loaded.data.job ? (
                <>
                  For <a href={`#jobs/${encodeURIComponent(loaded.data.job.id)}`}>{loaded.data.job.name}</a>.{' '}
                </>
              ) : (
                'Not linked to one of our jobs. '
              )}
              <a href="#jobs/money/current-rms/match">Match to jobs</a>
            </p>
            {!doing && (
              // The job it's for first, when there is one here (ADR 0103): a second job would be the same job twice.
              <div className="actions">
                {forJob && (
                  <button type="button" className="primary" onClick={() => setDoing('onto')}>
                    Put it on {forJob.job.name}'s quote
                  </button>
                )}
                <button type="button" className={forJob ? undefined : 'primary'} onClick={() => setDoing('job')}>
                  {forJob ? 'New job from this' : 'Make job from this'}
                </button>
              </div>
            )}
            {!loaded.data.job && rmsOutcome(o, irishToday()) === 'open' && <SetAside id={o.id} aside={!!loaded.data.aside} />}
            <dl className="facts money-facts">
              <div>
                <dt>Before VAT</dt>
                <dd>{money(o.netCents)}</dd>
              </div>
              <div>
                <dt>VAT</dt>
                <dd>{money(o.taxCents)}</dd>
              </div>
              <div>
                <dt>With VAT</dt>
                <dd>{money(o.grossCents)}</dd>
              </div>
            </dl>
            <p className="hint">
              {[
                o.rentalCents ? `Hire ${money(o.rentalCents)}` : '',
                o.saleCents ? `Sales ${money(o.saleCents)}` : '',
                o.serviceCents ? `Services ${money(o.serviceCents)}` : '',
                o.surchargeCents ? `Surcharges ${money(o.surchargeCents)}` : '',
                o.discountCategory ? `Client discount: ${o.discountCategory}` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </section>
          <section className="card" aria-label="Lines">
            <h2>Lines</h2>
            {loaded.data.lines.length === 0 ? (
              <Empty>No lines were read for this one.</Empty>
            ) : (
              <ul className="job-list rms-lines">
                {loaded.data.lines.map((l) => (
                  <LineRow key={l.id} l={l} />
                ))}
              </ul>
            )}
            <p className="hint">Prices before VAT, as Current RMS worked them out.</p>
          </section>
          {/* Each form reads the stock list, the price list and the jobs here once, as it opens, so what's chosen on it stays while
              the copy syncs. Opened before this device's copy has arrived (the link, on a device new to the app) it read nothing:
              every line as written, no job it's for. So it opens once the copy is in, and says so meanwhile as Home does. */}
          {doing && view.copying ? (
            <section className="card" aria-label={doing === 'job' ? 'Make a job from this' : "Put it on a job's quote"}>
              <h2>{doing === 'job' ? 'Make a job from this' : "Put it on a job's quote"}</h2>
              <p className="empty">{STILL_ARRIVING}</p>
            </section>
          ) : (
            <>
              {doing === 'job' && <MakeJob view={view} past={loaded.data} forJob={forJob} onOnto={() => setDoing('onto')} onCancel={() => setDoing(undefined)} />}
              {doing === 'onto' && <OntoJob view={view} past={loaded.data} first={forJob?.job} onCancel={() => setDoing(undefined)} />}
            </>
          )}
        </>
      )}
    </div>
  )
}

/**
 * An open quote with no job here is on the master calendar as a potential (ADR 0134). Current RMS's statuses can't be
 * trusted, so the office says when one isn't going ahead, which takes it off; it can go back on. Current RMS is left as
 * it was.
 */
/**
 * The days a past quote is for, corrected here when Current RMS has them wrong (ADR 0138): its first and last day, kept
 * when Current RMS is read again, and in the history as the person's. Current RMS itself isn't changed, and going back
 * to its days is a press. Its show days are said when Current RMS has them and they aren't the days shown.
 */
function Days({ o, onDays }: { o: RmsOpportunity; onDays: (d: Pick<RmsOpportunity, 'startsAt' | 'endsAt' | 'corrected'>) => void }) {
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState('')
  const first = rmsDay(o.startsAt) ?? ''
  const last = rmsDay(o.endsAt ?? o.startsAt) ?? first
  const show = o.showStartsAt ? span({ startsAt: o.showStartsAt, endsAt: o.showEndsAt ?? o.showStartsAt }) : ''
  const send = async (body: { start: string | null; end?: string }) => {
    setBusy(true)
    const l = await postJson<{ startsAt: string | null; endsAt: string | null; corrected: boolean }>(`/api/rms/opportunities/${o.id}/dates`, body)
    setBusy(false)
    if (l.state === 'ready') {
      onDays({ startsAt: l.data.startsAt, endsAt: l.data.endsAt, corrected: l.data.corrected ? (o.corrected ?? { startsAt: o.startsAt, endsAt: o.endsAt }) : null })
      setOpen(false)
      setSaid(l.data.corrected ? 'Days corrected here.' : 'Back to the days Current RMS gives.')
    } else setSaid(l.state === 'gone' ? l.error : 'Not saved: this needs signal. Try again when you have it.')
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (from && to && to >= from) void send({ start: from, end: to })
  }
  return (
    <div className="rms-days">
      {o.corrected && (
        <p className="hint">
          Days corrected here. Current RMS has {span({ startsAt: o.corrected.startsAt, endsAt: o.corrected.endsAt }) || 'no days'}.
        </p>
      )}
      {show && show !== span(o) && <p className="hint">Show days in Current RMS: {show}.</p>}
      {open ? (
        <form className="actions" onSubmit={save}>
          <label>
            First day <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} required />
          </label>
          <label>
            Last day <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} required />
          </label>
          <button type="submit" className="primary" disabled={busy || !from || !to || to < from}>
            Save the days
          </button>
          <button type="button" className="link quiet" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <div className="actions">
          <button
            type="button"
            onClick={() => {
              setFrom(first)
              setTo(last)
              setSaid('')
              setOpen(true)
            }}
          >
            Correct the days
          </button>
          {o.corrected && (
            <button type="button" disabled={busy} onClick={() => void send({ start: null })}>
              Use Current RMS’s days
            </button>
          )}
        </div>
      )}
      <p className="hint" role="status">
        {said}
      </p>
    </div>
  )
}

function SetAside({ id, aside: was }: { id: number; aside: boolean }) {
  const [aside, setAside] = useState(was)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState('')
  useEffect(() => setAside(was), [was])
  const set = async (to: boolean) => {
    setBusy(true)
    const l = await postJson<{ aside: boolean }>(`/api/rms/opportunities/${id}/aside`, { aside: to })
    setBusy(false)
    if (l.state === 'ready') {
      setAside(l.data.aside)
      setSaid(l.data.aside ? 'Off the calendar.' : 'Back on the calendar.')
    } else setSaid(l.state === 'gone' ? l.error : 'Not saved: this needs signal. Try again when you have it.')
  }
  return (
    <div className="rms-aside">
      <p className="hint">
        {aside
          ? 'Not going ahead, so it’s off the calendar. Current RMS still has it as it was.'
          : 'Still open, so it’s on the calendar as a potential job. If it isn’t going ahead, take it off.'}
      </p>
      <div className="actions">
        <button type="button" disabled={busy} onClick={() => void set(!aside)}>
          {aside ? 'Put back on calendar' : 'Not going ahead'}
        </button>
      </div>
      <p className="hint" role="status">
        {said}
      </p>
    </div>
  )
}

/**
 * A job made from a past quote (ADR 0102): the job as Current RMS had it, made here as an enquiry or a confirmed job
 * with its days as one Show, and its first draft quote with the lines ticked, each matched to the stock list where it's
 * plainly the same product and charged as it was there. Nothing is made until the office presses it, and nothing in
 * Current RMS changes. A past quote not linked to a job yet is linked to this one, so the quote shows what was charged.
 */
function MakeJob({
  view,
  past,
  forJob,
  onOnto,
  onCancel,
}: {
  view: View
  past: RmsOpportunityWithLines
  /** The job here it looks like it's for, offered first so it isn't made twice (ADR 0103). */
  forJob: { job: JobView; linked: boolean } | undefined
  onOnto: () => void
  onCancel: () => void
}) {
  const o = past.opportunity
  const { clients, venues } = view.jobs
  const today = irishToday()
  const first = useMemo(() => rmsJobDraft(o, past.lines, clients.map((c) => c.name), today), [o, past.lines, clients, today])
  const [f, setF] = useState(first)
  const [agree, setAgree] = useState(first.agreedCents !== null)
  const pricing = pricingOf(view)
  // Matched once, when the form opens, so the choices made on each line stay as the stock list syncs. The form isn't opened
  // until this device's copy has arrived (PastQuoteScreen), so there's a stock list to match against.
  const [lines, setLines] = useState<RmsOffered[]>(() => rmsSuggestions(past.lines, pricing))
  const { run, error } = useAct()
  // Brought into view as it opens, below the past quote's lines: glided to, as it opened on this page (glide.ts).
  const here = useRef<HTMLElement>(null)
  useEffect(() => {
    if (here.current) glideTo(here.current)
  }, [])
  const taking = lines.filter((x) => x.take)
  const matched = taking.filter((x) => x.s.modelId).length
  const kit = taking.filter((x) => x.s.kind === 'kit').length
  const left = lines.length - taking.length
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!f.name.trim()) return
    const id = newId()
    void run(async () => {
      const clientId = await clientNamed(f.client, clients)
      const venueId = await venueNamed(f.venue, venues)
      const notes = `Made from ${o.number ? `quote ${o.number}` : 'a quote'} in Current RMS.`
      await client.mutate('project.create', { id, name: f.name.trim(), clientId, venueId, status: f.status, kind: 'gig', notes })
      await client.mutate('phase.add', { id: newId(), projectId: id, name: 'Show', start: f.start, end: f.end < f.start ? f.start : f.end, venueId: null, notes: '' })
      const quoteLines = taking.map((x) => suggestionLine(x.s, newId()))
      const saved = await client.mutate('quote.save', {
        id: newId(),
        projectId: id,
        lines: quoteLines,
        discountPct: 0,
        notes: '',
        ...(agree && f.agreedCents !== null ? { agreedCents: f.agreedCents } : {}),
      })
      // The kit quoted goes on the job's kit list too, to change there as any kit is.
      await addKitFromQuote(id, kitToAdd(view, quoteLines, id), saved.id)
      // Linked once the job is on the server, so the quote shows what Current RMS charged; Match to jobs can do it after if not.
      if (!past.job) {
        await client.sync().catch(() => undefined)
        await postJson('/api/rms/matches', { links: [{ opportunityId: o.id, projectId: id }] })
      }
      // The job page, on its quote, so the steps say what's next for it (ADR 0103): the draft is a press away.
    }).then((ok) => ok && (location.hash = `#jobs/${encodeURIComponent(id)}/quote`))
  }
  return (
    <section className="card" aria-label="Make a job from this" ref={here}>
      <h2>Make a job from this</h2>
      {forJob && (
        <div className="warn-line">
          <p>
            {forJob.linked ? 'This quote is for' : 'This looks like'} <a href={`#jobs/${encodeURIComponent(forJob.job.id)}`}>{forJob.job.name}</a>
            {forJob.job.span ? `, ${spanLabel(forJob.job.span)}` : ''}, which is already a job here. Making another makes the same job twice.
          </p>
          <button type="button" onClick={onOnto}>
            Put it on {forJob.job.name}'s quote instead
          </button>
        </div>
      )}
      <p className="hint">
        The job and a draft quote, as Current RMS had them. Check each before you make it.
        {f.end < today && ' The days are past: change them for a job still to come.'}
      </p>
      <form className="grid-form new-quote" onSubmit={submit}>
        <label className="wide">
          What's the job? <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
        </label>
        <ClientField jobs={view.jobs} optional value={f.client} onChange={(client) => setF((now) => ({ ...now, client }))} />
        <NewOrNear value={f.client} names={clients} what="client" onPick={(n) => setF({ ...f, client: n })} />
        <VenueField jobs={view.jobs} optional value={f.venue} onChange={(venue) => setF((now) => ({ ...now, venue }))} />
        <NewOrNear value={f.venue} names={venues} what="venue" onPick={(n) => setF({ ...f, venue: n })} />
        <div className="pair">
          <label>
            From <input type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value, end: f.end < e.target.value ? e.target.value : f.end })} required />
          </label>
          <label>
            To <input type="date" value={f.end} min={f.start} onChange={(e) => setF({ ...f, end: e.target.value })} required />
          </label>
        </div>
        <label>
          Make it
          <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as 'enquiry' | 'confirmed' })}>
            <option value="enquiry">{STATUS_LABELS.enquiry}</option>
            <option value="confirmed">{STATUS_LABELS.confirmed}</option>
          </select>
        </label>
        {lines.length > 0 ? (
          <section className="wide" aria-label="Lines for the quote">
            <h3>Lines for the quote</h3>
            <p className="hint">
              {matched} of {plural(kit, 'kit line')} found in the stock list; the rest go on as written. Each is charged as it was in
              Current RMS: the same price, rate, days and discount.
              {left > 0 && ` ${left} charged nothing there ${left === 1 ? 'is' : 'are'} left unticked.`}
            </p>
            <Suggestions view={view} items={lines} onChange={(next) => setLines(next as RmsOffered[])} />
          </section>
        ) : (
          <p className="hint wide">No lines were read for this one, so the quote starts empty.</p>
        )}
        {f.agreedCents !== null && (
          <label className="wide tick">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> Agree the same total, {money(f.agreedCents)} before VAT, as was agreed in Current RMS
          </label>
        )}
        <p className="hint wide">
          Added to Jobs as {f.status === 'confirmed' ? 'a confirmed job' : 'an enquiry'}, with the quote as a draft to change and send, and the kit from the stock list on the
          job's kit list. Nothing changes in Current RMS.
        </p>
        <Refusal error={error} className="wide" />
        <div className="actions wide">
          <button type="submit" className="primary">
            {taking.length ? `Make job with ${takingWords(lines)}` : 'Make job'}
          </button>
          <button type="button" className="link quiet" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  )
}

/**
 * A past quote's lines put on the quote of a job already here (ADR 0103): the job it's for (linked, or the one it looks
 * like), or another picked by name; the same lines and charges as making a job from it. A draft being put together
 * gets them after its own lines; a job with no draft gets one, the next version. Nothing in Current RMS changes, and
 * a past quote not linked to the job yet is linked to it.
 */
function OntoJob({ view, past, first, onCancel }: { view: View; past: RmsOpportunityWithLines; first: JobView | undefined; onCancel: () => void }) {
  const o = past.opportunity
  const jobs = view.jobs.jobs
  const [jobId, setJobId] = useState(first?.id ?? '')
  const [typed, setTyped] = useState('')
  const job = jobs.find((j) => j.id === jobId)
  const pricing = pricingOf(view)
  const [lines, setLines] = useState<RmsOffered[]>(() => rmsSuggestions(past.lines, pricing))
  const agreedCents = useMemo(() => rmsJobDraft(o, past.lines, [], irishToday()).agreedCents, [o, past.lines])
  const draft = job ? view.money.draftOf(job.id) : undefined
  const [agree, setAgree] = useState(agreedCents !== null)
  const { run, error } = useAct()
  const here = useRef<HTMLElement>(null)
  useEffect(() => {
    if (here.current) glideTo(here.current)
  }, [])
  const taking = lines.filter((x) => x.take)
  // A job picked by its name, as the client and venue fields do; the list is the jobs still going ahead or pencilled in.
  const pick = (name: string) => {
    setTyped(name)
    const found = jobs.find((j) => j.name.toLowerCase() === name.trim().toLowerCase() && !STOPPED.includes(j.status))
    if (found) setJobId(found.id)
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!job) return
    void run(async () => {
      const adding = taking.map((x) => suggestionLine(x.s, newId()))
      const agreed = agree && agreedCents !== null && !draft?.lines.length ? { agreedCents } : {}
      if (draft)
        await client.mutate('quote.save', {
          id: draft.id,
          projectId: job.id,
          lines: [...draft.lines, ...adding].slice(0, MAX_LINES),
          discountPct: draft.discountPct,
          notes: draft.notes,
          ...agreed,
        })
      else await client.mutate('quote.save', { id: newId(), projectId: job.id, lines: adding.slice(0, MAX_LINES), discountPct: 0, notes: '', ...agreed })
      if (past.job?.id !== job.id) {
        await client.sync().catch(() => undefined)
        await postJson('/api/rms/matches', { links: [{ opportunityId: o.id, projectId: job.id }] })
      }
    }).then((ok) => ok && (location.hash = `#jobs/${encodeURIComponent(job.id)}/quote`))
  }
  return (
    <section className="card" aria-label="Put it on a job's quote" ref={here}>
      <h2>Put it on {job ? `${job.name}'s` : "a job's"} quote</h2>
      <form className="grid-form new-quote" onSubmit={submit}>
        <label className="wide">
          The job
          <input list="onto-job-names" value={typed || job?.name || ''} onChange={(e) => pick(e.target.value)} placeholder="Type the job's name" required />
        </label>
        <p className="hint wide">
          {job
            ? [job.client?.name, job.span ? spanLabel(job.span) : 'No dates yet', STATUS_LABELS[job.status]].filter(Boolean).join(' · ') +
              (draft ? `. Its draft has ${plural(draft.lines.length, 'line')}; these go after them.` : '. It has no draft, so these start one.')
            : 'Pick the job this quote is for.'}
        </p>
        {lines.length > 0 ? (
          <section className="wide" aria-label="Lines for the quote">
            <h3>Lines for the quote</h3>
            <p className="hint">Each is charged as it was in Current RMS: the same price, rate, days and discount.</p>
            <Suggestions view={view} items={lines} onChange={(next) => setLines(next as RmsOffered[])} />
          </section>
        ) : (
          <p className="hint wide">No lines were read for this one.</p>
        )}
        {agreedCents !== null && !draft?.lines.length && (
          <label className="wide tick">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> Agree the same total, {money(agreedCents)} before VAT, as was agreed in Current RMS
          </label>
        )}
        <Refusal error={error} className="wide" />
        <div className="actions wide">
          <button type="submit" className="primary" disabled={!job || !taking.length}>
            {taking.length ? `Add ${takingWords(lines)} to quote` : 'Tick lines to add'}
          </button>
          <button type="button" className="link quiet" onClick={onCancel}>
            Cancel
          </button>
        </div>
        <datalist id="onto-job-names">
          {jobs
            .filter((j) => !STOPPED.includes(j.status))
            .map((j) => (
              <option key={j.id} value={j.name} />
            ))}
        </datalist>
      </form>
    </section>
  )
}

type Showing = 'check' | 'linked' | 'none'
const SHOWING_LABELS: Record<Showing, string> = { check: 'To check', linked: 'Linked', none: 'No job found' }
const MATCH_PAGE = 50
const daysOf = (j: { start: string; end: string }) => span({ startsAt: `${j.start}T12:00:00Z`, endsAt: `${j.end}T12:00:00Z` })

/**
 * Matching past quotes to our jobs (ADR 0092), #jobs/money/current-rms/match: each opportunity's likeliest job, from
 * the days, the client and the words of its name, for the office to link with a press, all the sure ones at once.
 * Linking only records which job it was for here; nothing in Current RMS or on the job changes, and Unlink takes it off.
 */
export function MatchScreen({ view }: { view: View }) {
  const can = useAccess().can('money')
  const [again, setAgain] = useState(0)
  const loaded = useAsked<RmsMatches>(can, 'matches', () => getJson('/api/rms/matches'), again)
  const [showing, setShowing] = useState<Showing>('check')
  const [shown, setShown] = useState(MATCH_PAGE)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState('')

  if (!can) return <NotYours view={view} here="Match to jobs" />
  const rows = loaded.state === 'ready' ? loaded.data.rows : []
  const of = (r: RmsMatchRow): Showing => (r.linked ? 'linked' : r.suggested.candidates.length ? 'check' : 'none')
  const counts = { check: 0, linked: 0, none: 0 }
  for (const r of rows) counts[of(r)]++
  const sure = rows.filter((r) => !r.linked && r.suggested.sure && r.suggested.projectId)
  const list = rows.filter((r) => of(r) === showing)

  const link = async (links: { opportunityId: number; projectId: string | null }[], done: string) => {
    setBusy(true)
    const l = await postJson<{ linked: number }>('/api/rms/matches', { links })
    setBusy(false)
    setSaid(l.state === 'ready' ? done : l.state === 'gone' ? l.error : 'Not saved: linking needs signal. Try again when you have it.')
    setAgain((n) => n + 1)
  }

  return (
    <div className="app crew jobs money past-quotes rms-match">
      <Top view={view} up={{ steps: [JOBS, MONEY, PAST], here: 'Match to jobs' }} />
      <section className="card">
        <h1>Match past quotes to our jobs</h1>
        <p className="hint">
          Each past quote from Current RMS beside the job of ours it looks like, from its days, its client and its name. Link the ones that are right, and the job's
          quote shows what was quoted and charged before. Nothing changes in Current RMS or on the job.
        </p>
        {loaded.state === 'ready' && (
          <>
            {/* Nothing to count before anything is read: said once, rather than three noughts (audit, 5 November 2026, finding 82). */}
            {counts.linked + counts.check + counts.none > 0 ? (
              <p>
                {counts.linked} linked, {counts.check} to check, {counts.none} with no job of ours on those days.
              </p>
            ) : (
              <p className="empty">
                No past quotes to match yet. They're brought in under <a href="#admin/connections">Admin › Connections</a>.
              </p>
            )}
            {sure.length > 0 && (
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => void link(sure.map((r) => ({ opportunityId: r.opportunity.id, projectId: r.suggested.projectId })), `Linked ${plural(sure.length, 'sure one')}.`)}
              >
                Link the {plural(sure.length, 'sure one')}
              </button>
            )}
            {sure.length > 0 && <p className="hint">Sure means the same days and the client or most of the name, with no other job close. Each one can be unlinked after.</p>}
          </>
        )}
        {said && (
          <p className="hint" role="status">
            {said}
          </p>
        )}
      </section>
      <section className="card" aria-label="Past quotes to match" aria-busy={loaded.state === 'loading'}>
        {loaded.state === 'loading' && <p className="hint">Looking…</p>}
        {loaded.state === 'offline' && <p className="hint">Past quotes are kept on the server, so they need signal. Try again when you have it.</p>}
        {loaded.state === 'gone' && <p className="alert">{loaded.error}</p>}
        {loaded.state === 'ready' && (
          <>
            <div className="filters" role="group" aria-label="Showing">
              {(['check', 'linked', 'none'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={showing === k}
                  onClick={() => {
                    setShowing(k)
                    setShown(MATCH_PAGE)
                  }}
                >
                  {SHOWING_LABELS[k]} · {counts[k]}
                </button>
              ))}
            </div>
            {list.length === 0 ? (
              <Empty>
                {rows.length === 0
                  ? <AdminWords>Nothing has been read from Current RMS yet. Bring it in from Admin › Connections.</AdminWords>
                  : showing === 'check'
                    ? 'Nothing left to check.'
                    : showing === 'linked'
                      ? 'None linked yet.'
                      : 'Every past quote has a job of ours on its days.'}
              </Empty>
            ) : (
              <ul className="job-list">
                {list.slice(0, shown).map((r) => (
                  <MatchRow key={r.opportunity.id} r={r} jobs={loaded.data.jobs} busy={busy} onLink={link} />
                ))}
              </ul>
            )}
            {list.length > shown && (
              <button type="button" className="link quiet" onClick={() => setShown(shown + MATCH_PAGE)}>
                Show {Math.min(MATCH_PAGE, list.length - shown)} more of {list.length}
              </button>
            )}
          </>
        )}
      </section>
    </div>
  )
}

function MatchRow({ r, jobs, busy, onLink }: { r: RmsMatchRow; jobs: RmsMatches['jobs']; busy: boolean; onLink: (links: { opportunityId: number; projectId: string | null }[], done: string) => Promise<void> }) {
  const o = r.opportunity
  const [pick, setPick] = useState(r.suggested.projectId ?? r.suggested.candidates[0]?.projectId ?? '')
  const linked = r.linked ? jobs[r.linked] : undefined
  const name = o.subject || o.number
  return (
    <li className="job-row match-row">
      <div>
        <a href={`#jobs/money/current-rms/${o.id}`}>
          <b>{name}</b>
        </a>
        <p>{[o.number, o.client, span(o)].filter(Boolean).join(' · ')}</p>
        <p className="hint">
          {stateWords(o)} · {money(o.netCents)}
        </p>
        {r.linked ? (
          <p>
            For <a href={`#jobs/${encodeURIComponent(r.linked)}`}>{linked?.name ?? 'a job'}</a>
            {linked ? ` · ${daysOf(linked)}` : ''}{' '}
            <button type="button" className="link quiet" disabled={busy} onClick={() => void onLink([{ opportunityId: o.id, projectId: null }], `Unlinked ${name}.`)}>
              Unlink
            </button>
          </p>
        ) : r.suggested.candidates.length > 0 ? (
          <div className="row">
            <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label={`Job for ${name}`}>
              {r.suggested.candidates.map((c) => {
                const j = jobs[c.projectId]
                return (
                  <option key={c.projectId} value={c.projectId}>
                    {j ? [j.name, j.client, daysOf(j)].filter(Boolean).join(' · ') : c.projectId}
                  </option>
                )
              })}
            </select>
            <button type="button" className="secondary" disabled={busy || !pick} onClick={() => void onLink([{ opportunityId: o.id, projectId: pick }], `Linked ${name}.`)}>
              Link
            </button>
            {r.suggested.sure && pick === r.suggested.projectId && <span className="hint">Sure</span>}
          </div>
        ) : (
          <p className="hint">No job of ours on those days.</p>
        )}
      </div>
    </li>
  )
}
