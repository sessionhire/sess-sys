import {
  phoneShown,
  SHEET_WORDS,
  callSheet,
  sheetDocuments,
  fileLabel,
  linkLabel,
  callSheetText,
  HOLDING,
  irishToday,
  jobOnHold,
  lateDayWord,
  lateLine,
  sheetMessage,
  roadTimes,
  vanLine,
  vehicleName,
  type CallSheet,
  type CallView,
  type JobView,
  type PersonView,
  type PhaseView,
  type SheetInput,
  type SheetPerson,
  type View,
  shownName,
} from '@sh/shared'
import { useEffect, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { Refusal, useAct } from '../act.tsx'
import { linkFor, SharePanel } from '../crew/CrewScreen.tsx'
import { Empty } from '../Empty.tsx'
import { useAccess } from '../role.ts'
import { StatusPill, type PillTone } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { Top } from './common.tsx'
import { Heading } from '../Icon.tsx'
import { JOBS } from '../Up.tsx'
import { ShowPackCard } from './ShowPack.tsx'

/**
 * A phase's call sheet (ADR 0021), #jobs/<job>/sheet/<phase>, as the office
 * sees it: who's on and their numbers, who's still to answer, the contact
 * on the day, where, the running order, the kit and the client's contacts.
 * Everyone who has said yes gets their own on their private link, sent from
 * here. It's worked out from what's on this device, so it works with no
 * signal, and printing it prints only the sheet.
 */

export function sheetInput(view: View, job: JobView, phase: PhaseView): SheetInput {
  const people = new Map<string, SheetPerson>(view.crew.people.map((p) => [p.id, { id: p.id, name: p.name, phone: p.phone }]))
  const today = irishToday()
  return {
    // While the client hasn't said yes, the sheet opens by saying it's to hold the day (ADR 0150).
    job: { name: job.name, notes: job.notes, hold: jobOnHold(job.status) },
    client: job.client ? { name: job.client.name, contacts: job.client.contacts } : null,
    phase: { name: phase.name, start: phase.start, end: phase.end, notes: phase.notes },
    venue: phase.venue ?? null,
    contact: (phase.contactId && people.get(phase.contactId)) || null,
    calls: phase.calls,
    people,
    kit: (view.kit.byJob.get(job.id) ?? [])
      .filter((l) => l.phaseId === null || l.phaseId === phase.id)
      .map((l) => ({ department: l.model?.department ?? 'other', name: shownName(l.model) ?? 'A product', qty: l.qty, subhireQty: l.subhireQty, supplier: l.supplier })),
    // Who on it is running late (ADR 0028); one said the evening before, for tomorrow, says so.
    late: view.late.current
      .filter((l) => phase.calls.some((c) => c.id === l.callId))
      .map((l) => ({ personId: l.personId, line: l.day === today ? lateLine(l) : `${lateLine(l)} (${lateDayWord(l.day, today)})` })),
    // The job's documents for the crew and its venue's (ADR 0196), as crew see them on their sheet.
    documents: sheetDocuments([...view.attachments.of('job', job.id), ...(phase.venue ? view.attachments.of('venue', phase.venue.id) : [])]),
    // The vehicles on the phase or the whole job, and who drives (ADR 0047).
    vans: view.vehicles
      .ofJob(job.id)
      .filter((b) => b.phaseId === null || b.phaseId === phase.id)
      .map((b) => {
        // When it leaves and is back, as the Transport tab says it (user flows of 24 November 2026, gap 5).
        const times = roadTimes(b.road, b)
        return { name: b.vehicle ? vehicleName(b.vehicle) : 'A vehicle', start: b.start, end: b.end, driver: b.driver?.name ?? null, notes: b.notes, ...(times ? { times } : {}) }
      }),
  }
}

export function SheetScreen({ view, jobId, phaseId }: { view: View; jobId: string; phaseId: string }) {
  const job = view.jobs.jobs.find((j) => j.id === jobId)
  const phase = job?.phases.find((p) => p.id === phaseId)
  const [share, setShare] = useState<{ person: PersonView; call: CallView } | undefined>()
  const [copied, setCopied] = useState<'yes' | 'failed'>()
  // Print pressed, or the browser's own print (Ctrl+P, the menu), which gets the same one-page sheet rather than the screen
  // printed as it is (audit, 5 November 2026, finding 90).
  const [printing, setPrinting] = useState<false | 'button' | 'browser'>(false)
  // Sending crew their sheet is crew's to do (audit finding 9); anyone can print it or copy it.
  const mayTell = useAccess().can('crew')
  useEffect(() => {
    // Drawn before the browser takes its picture of the page.
    const before = () => flushSync(() => setPrinting((p) => p || 'browser'))
    addEventListener('beforeprint', before)
    return () => removeEventListener('beforeprint', before)
  }, [])
  useEffect(() => {
    if (!printing) return
    const done = () => setPrinting(false)
    addEventListener('afterprint', done)
    // Once the sheet is on the page; the browser's own print is already under way.
    const frame = printing === 'button' ? requestAnimationFrame(() => print()) : 0
    return () => {
      cancelAnimationFrame(frame)
      removeEventListener('afterprint', done)
    }
  }, [printing])

  if (!job || !phase)
    return (
      <div className="app crew jobs">
        <Top view={view} up={{ steps: job ? [JOBS, { href: `#jobs/${job.id}`, label: job.name }] : [JOBS] }} />
        <section className="card">
          <p className="empty">This phase isn't on this device. It may have been removed, or still be on its way: check again once it says “Up to date”.</p>
        </section>
      </div>
    )

  const sheet = callSheet(sheetInput(view, job, phase), 'office')
  // Said either way: a phone that won't copy says so and points at Print, rather than doing nothing. "Copied" goes after a few seconds, so a second copy answers too.
  const copy = () => {
    const done = (how: 'yes' | 'failed') => {
      setCopied(how)
      if (how === 'yes') setTimeout(() => setCopied(undefined), 4000)
    }
    if (!navigator.clipboard) return done('failed')
    void navigator.clipboard.writeText(callSheetText(sheet)).then(
      () => done('yes'),
      () => done('failed')
    )
  }
  const send = (call: CallView, personId: string) => {
    const person = view.crew.people.find((p) => p.id === personId)
    if (person) setShare({ person, call })
  }

  return (
    <div className="app crew jobs sheet-screen">
      <Top view={view} up={{ steps: [JOBS, { href: `#jobs/${job.id}`, label: job.name }], here: `Call sheet · ${phase.name}` }} />
      <section className="card">
        <p className="kicker">Call sheet</p>
        <h1>
          {job.name} <span className="muted">{phase.name}</span>
        </h1>
        <p>
          {sheet.when}
          {sheet.client && ` · for ${sheet.client.name}`}
        </p>
        {sheet.hold && <p className="warn-line">{sheet.hold}</p>}
        <div className="actions">
          <button type="button" className="primary" onClick={() => setPrinting('button')} disabled={!!printing}>
            Print
          </button>
          <button type="button" onClick={copy}>
            {copied === 'yes' ? 'Copied' : 'Copy for WhatsApp'}
          </button>
        </div>
        {copied === 'failed' && (
          <p className="alert" role="alert">
            This phone wouldn't copy it. Use Print, or send each person theirs from Crew below.
          </p>
        )}
        <p className="hint">
          Everyone who has said yes has their own on their private link: send it from Crew below. Theirs shows who else is on by name, and only the
          contact's number.
        </p>
      </section>

      <Contact view={view} phase={phase} sheet={sheet} />
      <Sheet sheet={sheet} calls={phase.calls} onSend={mayTell ? send : undefined} />
      <ShowPackCard view={view} job={job} phase={phase} />
      {share && (
        <SharePanel
          {...share}
          onClose={() => setShare(undefined)}
          message={(link) => ({ ...sheetMessage(share.person, sheet, `${link}/sheet/${share.call.id}`), what: 'call sheet' })}
        />
      )}

      {printing &&
        createPortal(
          <div className="print-sheet call-sheet">
            <style>{'@page { size: A4; margin: 14mm; }'}</style>
            <header>
              <p className="kicker">Session Hire · call sheet</p>
              <h1>
                {job.name}
                {sheet.phase && `: ${sheet.phase}`}
              </h1>
              <p>
                {sheet.when}
                {sheet.client && ` · for ${sheet.client.name}`}
              </p>
              {sheet.hold && (
                <p>
                  <b>{sheet.hold}</b>
                </p>
              )}
            </header>
            {sheet.contact && (
              <section>
                <h2>On the day</h2>
                <p>
                  Ring <b>{sheet.contact.name}</b>
                  {sheet.contact.phone && ` on ${sheet.contact.phone}`}
                </p>
              </section>
            )}
            <Sheet sheet={sheet} calls={phase.calls} print />
            <footer>The office's copy, with everyone's numbers: crew have their own on their private link.</footer>
          </div>,
          document.body
        )}
    </div>
  )
}

/** Who crew ring on the day: anyone in the app, people on the phase first. */
function Contact({ view, phase, sheet }: { view: View; phase: PhaseView; sheet: CallSheet }) {
  const on = new Set(phase.calls.flatMap((c) => (c.status === 'open' ? c.offers.filter((o) => HOLDING.includes(o.status)).map((o) => o.personId) : [])))
  const byName = (a: PersonView, b: PersonView) => a.name.localeCompare(b.name, 'en-IE')
  // Archived people aren't offered, unless they're the contact already, so the choice still shows who it is.
  const pickable = view.crew.people.filter((p) => !p.archived || p.id === phase.contactId)
  const onPhase = pickable.filter((p) => on.has(p.id)).sort(byName)
  const others = pickable.filter((p) => !on.has(p.id)).sort((a, b) => Number(b.kind === 'staff') - Number(a.kind === 'staff') || byName(a, b))
  const { run, error } = useAct()
  const choose = (id: string) => void run(() => client.mutate('phase.update', { id: phase.id, contactId: id || null }))
  // Choosing them is the job's (audit finding 9): a role without it is told who it is.
  const mayChoose = useAccess().can('jobs')
  return (
    <section className="card" aria-label="On the day">
      <h2>On the day</h2>
      <Refusal error={error} />
      {!mayChoose && <p>{sheet.contact ? `${sheet.contact.name}${sheet.contact.phone ? `, ${sheet.contact.phone}` : ''}` : 'Nobody yet.'}</p>}
      {mayChoose && (
        <label className="field">
          Contact on the day
          <select value={phase.contactId ?? ''} onChange={(e) => choose(e.target.value)}>
            <option value="">Nobody yet</option>
            {onPhase.length > 0 && (
              <optgroup label={`On ${phase.name}`}>
                {onPhase.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label={onPhase.length ? 'Everyone else' : 'Everyone'}>
              {others.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.kind === 'staff' ? ' (staff)' : ''}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
      )}
      {sheet.contact && !sheet.contact.phone && (
        <p className="warn-line">There's no number for {sheet.contact.name} yet: edit them on the Crew tab to add one, or crew won't know how to reach them.</p>
      )}
      <p className="hint">
        Their name and number go on everyone's call sheet for {phase.name}. On theirs, they see the crew's numbers and the kit too.
      </p>
    </section>
  )
}

const STATUS_PILL: Record<keyof typeof SHEET_WORDS, readonly [PillTone, string]> = { booked: [SHEET_WORDS.booked[1], SHEET_WORDS.booked[0]], 'to confirm': [SHEET_WORDS['to confirm'][1], SHEET_WORDS['to confirm'][0]], offered: [SHEET_WORDS.offered[1], SHEET_WORDS.offered[0]] }

function Sheet({ sheet, calls, onSend, print }: { sheet: CallSheet; calls: readonly CallView[]; onSend?: (call: CallView, personId: string) => void; print?: boolean }) {
  return (
    <>
      {sheet.venue && (
        <section className={print ? '' : 'card'} aria-label="Where">
          <Heading icon="venue">Where</Heading>
          <p>
            <b>{sheet.venue.name}</b>
            {sheet.venue.address && <span className="lines">{`\n${sheet.venue.address}`}</span>}
          </p>
          {!print && (
            <a href={sheet.venue.map} target="_blank" rel="noreferrer">
              Open the map
            </a>
          )}
          {sheet.venue.notes && <p className="lines">{sheet.venue.notes}</p>}
          {/* Who to ask for there (ADR 0119), with a number to press on a phone. */}
          {sheet.venue.contact && (
            <p>
              At the venue, ask for <b>{sheet.venue.contact.name}</b>
              {sheet.venue.contact.role && ` (${sheet.venue.contact.role})`}
              {sheet.venue.contact.phone && (
                <>
                  {' on '}
                  {print ? phoneShown(sheet.venue.contact.phone) : <a href={`tel:${sheet.venue.contact.phone.replace(/[^+\d]/g, '')}`}>{phoneShown(sheet.venue.contact.phone)}</a>}
                </>
              )}
              .
            </p>
          )}
        </section>
      )}

      <section className={print ? '' : 'card'} aria-label="Running order">
        <h2>{sheet.phase || 'Running order'}</h2>
        {sheet.notes.phase ? <p className="lines">{sheet.notes.phase}</p> : <p className="empty">No running order yet.</p>}
        {!print && <p className="hint">From the phase's notes, which go on the calendar too. Change them with the phase on the job's page.</p>}
        {sheet.notes.job && (
          <>
            <h3>About the job</h3>
            <p className="lines">{sheet.notes.job}</p>
          </>
        )}
      </section>

      {sheet.documents && (
        <section className={print ? '' : 'card'} aria-label="Documents">
          <Heading icon="document">Documents</Heading>
          <ul className="sheet-docs">
            {sheet.documents.map((d) => (
              <li key={d.id}>
                <b>{d.title}</b>
                <span className="muted"> {[d.kind, d.of === 'venue' && 'from the venue', d.file ? fileLabel(d.file) : d.link ? linkLabel(d.link) : 'a link'].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
          {!print && (
            <p className="hint">
              Each person opens them from their own call sheet. Add or change them on the job's Show pack tab, or the venue's page.
            </p>
          )}
        </section>
      )}

      <section className={print ? '' : 'card'} aria-label="Crew">
        <Heading icon="people">Crew</Heading>
        {sheet.calls.length === 0 && <Empty>Crew are added on the job's page.</Empty>}
        {sheet.calls.map((c) => (
          <article key={c.id} className="sheet-call">
            <header>
              <b>
                {c.callTime && `${c.callTime} · `}
                {c.role}
              </b>
              {c.department && <span className="muted"> {c.department}</span>}
              {c.days && <span className="muted"> {c.days}</span>}
              {c.needs && <span className="muted"> needs {c.needs}</span>}
              {!!c.toFind && (print ? <span className="muted"> · {c.toFind} to find</span> : <StatusPill tone="pending">{c.toFind} to find</StatusPill>)}
            </header>
            {c.details && <p className="lines muted">{c.details}</p>}
            <ul>
              {/* On paper, where there's no pill to say so, only who has said yes. */}
              {c.crew.filter((p) => !print || p.status !== 'offered').map((p) => {
                const call = calls.find((x) => x.id === c.id)
                return (
                  <li key={p.personId}>
                    <span>
                      {p.name}
                      {p.days && <span className="muted"> {p.days}</span>}
                    </span>
                    {p.phone && (print ? <span> · {phoneShown(p.phone)}</span> : <a href={`tel:${p.phone.replace(/[^\d+]/g, '')}`}>{phoneShown(p.phone)}</a>)}
                    {p.late && <span className="late-line">{p.late}</span>}
                    {print ? p.status === 'to confirm' && <span className="muted"> · to confirm</span> : <StatusPill tone={STATUS_PILL[p.status][0]}>{STATUS_PILL[p.status][1]}</StatusPill>}
                    {!print && onSend && call && p.status !== 'offered' && (
                      <button type="button" className="link" onClick={() => onSend(call, p.personId)} aria-label={`Send ${p.name} their call sheet`}>
                        Send
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          </article>
        ))}
      </section>

      {sheet.vans && (
        <section className={print ? '' : 'card'} aria-label="Vehicles">
          <Heading icon="van">Vehicles</Heading>
          <ul className="sheet-vans">
            {sheet.vans.map((v) => (
              <li key={`${v.name}${v.days ?? ''}`}>{vanLine(v)}</li>
            ))}
          </ul>
          {!print && <p className="hint">On everyone's sheet, so the crew know who's driving. Booked on the job's page.</p>}
        </section>
      )}

      {sheet.kit && sheet.kit.length > 0 && (
        <section className={print ? '' : 'card'} aria-label="Kit">
          <Heading icon="kit">Kit</Heading>
          {sheet.kit.map((d) => (
            <div key={d.department} className="sheet-kit">
              <h3 className="group">{d.department}</h3>
              <ul>
                {d.lines.map((l) => (
                  <li key={`${l.name}${l.note}`}>
                    {l.qty} × {l.name}
                    {l.note && <span className="muted"> {l.note}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {sheet.client?.contacts && sheet.client.contacts.length > 0 && (
        <section className={print ? '' : 'card'} aria-label="Client">
          <h2>{sheet.client.name}</h2>
          <ul className="sheet-contacts">
            {sheet.client.contacts.map((c) => (
              <li key={`${c.name}${c.role}`}>
                <b>{c.name}</b>
                {c.role && <span className="muted"> {c.role}</span>}
                {c.phone && (print ? <span> · {phoneShown(c.phone)}</span> : <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}> {phoneShown(c.phone)}</a>)}
                {c.email && <span className="muted"> · {c.email}</span>}
              </li>
            ))}
          </ul>
          {!print && <p className="hint">Only on the office's sheet.</p>}
        </section>
      )}
    </>
  )
}
