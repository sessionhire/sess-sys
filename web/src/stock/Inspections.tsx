import {
  CODE_EXAMPLE,
  CERTIFIED_KINDS,
  INSPECTION_KINDS,
  INSPECTION_LABELS,
  INSPECTION_NAMES,
  INSPECTION_SHORT,
  testedProduct,
  itemByCode,
  newId,
  normaliseNumber,
  type AssetView,
  type Due,
  type InspectionKind,
  type InspectionView,
  type View,
  STANDING_HEADINGS,
  listHeading,
  shownName,
} from '@sh/shared'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useScanKeys } from '../scanKeys.ts'
import { act, Refusal, useAct } from '../act.tsx'
import { Top } from '../jobs/common.tsx'
import { useAccess } from '../role.ts'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { useToday } from '../view.ts'
import { dateLabel, mistakeLabel, numberLabel, ScanMisses, useScanMisses } from './common.tsx'
import { CameraScanner, primeSound } from './Scanner.tsx'
import { StockViews } from '../Views.tsx'
import { Fold, ShowAll } from '../Fold.tsx'
import { Split } from '../Split.tsx'
import { Heading } from '../Icon.tsx'
import { inKitOf, Narrowed, useMyKitDepartment, useNarrowed } from '../Narrowed.tsx'
import { CertificateForm, OpenCertificate } from './Certificates.tsx'
import { SearchField } from '../SearchField.tsx'

/**
 * Inspections (ADR 0020): the electrical test (PAT), the thorough
 * examination of lifting gear, and the function test (ADR 0243). A product says how often its items need
 * each; each one done is recorded on the item's page, or a batch at a
 * time by scanning (#stock/testing), where each pass is held for a few
 * seconds with Undo before it's recorded (audit finding 17), and the
 * Stock tab lists what's failed, overdue or due soon. Failed or overdue
 * kit can't go out. Each test's certificate (ADR 0094) is kept beside it:
 * opened from the test's line, added there, or for a whole round from the
 * testing screen.
 */


/** "PAT overdue since 2 Oct 2026", "Function test failed on 1 Sep 2026", "PAT due 2 Oct 2026"; a day the stock list gave says so, as no test here set it. */
export function dueText(d: Due): string {
  const what = INSPECTION_NAMES[d.kind]
  const listed = d.fromList ? ', as the stock list says' : ''
  switch (d.state) {
    case 'failed':
      return `${what} failed on ${dateLabel(d.last!.day)}`
    case 'overdue':
      return `${what} overdue since ${dateLabel(d.due!)}${listed}`
    case 'unrecorded':
      return `${what} not recorded yet`
    case 'back':
      return `${what} needed since it came back on ${dateLabel(d.due!)}`
    default:
      // Needed only after every job (ADR 0244): no day it falls due.
      if (!d.due) return `${what} passed on ${dateLabel(d.last!.day)}`
      return `${what} due ${dateLabel(d.due!)}${listed}`
  }
}

/** "Every 6 months", "After every job", "Every 6 months and after every job". */
function howOften(d: Due): string {
  const months = d.months && `Every ${d.months === 1 ? 'month' : `${d.months} months`}`
  if (!d.afterJob) return months || ''
  return months ? `${months} and after every job` : 'After every job'
}

const TESTER_KEY = 'sh.tester'
function savedTester(): string {
  try {
    return localStorage.getItem(TESTER_KEY) ?? ''
  } catch {
    return ''
  }
}
function saveTester(by: string) {
  try {
    localStorage.setItem(TESTER_KEY, by)
  } catch {
    // Private browsing: typed again next time.
  }
}

/** When it was done: now for today, else noon that day. */
const whenDone = (day: string, today: string) => (day === today ? new Date().toISOString() : `${day}T12:00:00.000Z`)

/** One test as a change; whoever asks for it runs it through act(). */
const record = (a: { assetId: string; kind: InspectionKind; passed: boolean; day: string; today: string; by: string; note: string }) =>
  client.mutate('inspection.record', {
    id: newId(),
    assetId: a.assetId,
    kind: a.kind,
    passed: a.passed,
    at: whenDone(a.day, a.today),
    by: a.by,
    note: a.note,
  })

/** An item's inspections: where it stands on each its product needs, the record, and recording one. */
export function InspectionsCard({ view, a }: { view: View; a: AssetView }) {
  const dues = view.inspections.dueOf(a.id)
  const done = view.inspections.ofAsset(a.id)
  const [open, setOpen] = useState(false)
  // Recording a test is stock's (audit finding 9): a role without it reads what's due and done.
  const mayRecord = useAccess().can('stock')
  if (dues.length === 0 && done.length === 0) return null
  const kinds = dues.length ? dues.map((d) => d.kind) : [...INSPECTION_KINDS]
  return (
    <section className="card inspections" aria-label="Inspections">
      <Heading icon="inspection">Inspections</Heading>
      {dues.length === 0 && (
        <p className="hint">
          {shownName(a.model) ?? 'Its product'} doesn't say how often its items need testing. Set it with Change details on{' '}
          {a.model ? <a href={`#stock/product/${a.model.id}`}>its page</a> : 'its page'}.
        </p>
      )}
      {dues.length > 0 && (
        <ul className="due-list">
          {dues.map((d) => (
            <li key={d.kind} className={`due ${d.state}`}>
              <b>{dueText(d)}</b>
              <span>
                {d.state === 'failed' || d.state === 'overdue'
                  ? "Can't go out until it passes."
                  : d.state === 'back'
                    ? `Back from ${view.jobs.jobs.find((j) => j.id === d.backFrom?.projectId)?.name ?? 'a job'}: it can't go out again until it passes.`
                    : d.state === 'unrecorded'
                      ? d.afterJob && !d.months
                        ? 'Needed each time it comes back from a job.'
                        : 'Record the last one, if it was done on paper.'
                      : d.fromList
                        ? `None recorded here yet; then every ${d.months === 1 ? 'month' : `${d.months} months`}.`
                        : `${howOften(d)}; last passed ${dateLabel(d.last!.day)}${!CERTIFIED_KINDS.includes(d.kind) ? '' : d.certificate ? ', certificate kept' : ', no certificate kept yet'}.`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {a.status === 'active' &&
        mayRecord &&
        (open ? (
          <RecordOne a={a} kinds={kinds} onDone={() => setOpen(false)} />
        ) : (
          <div className="actions">
            <button type="button" onClick={() => setOpen(true)}>
              Record a test
            </button>
          </div>
        ))}
      {done.length > 0 && (
        <details open={done.length <= 3}>
          <summary>{done.length === 1 ? 'One recorded' : `${done.length} recorded`}</summary>
          <ul className="item-list">
            {done.map((i) => (
              <TestLine key={i.id} view={view} a={a} i={i} mayAdd={mayRecord && a.status === 'active'} />
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

/** One test: what and when, by whom, its certificate to open, or adding it. */
function TestLine({ view, a, i, mayAdd }: { view: View; a: AssetView; i: InspectionView; mayAdd: boolean }) {
  const cert = view.inspections.certificateFor(i)
  const [adding, setAdding] = useState(false)
  const name = `${INSPECTION_LABELS[i.kind]} on ${dateLabel(i.day)}`
  // A function test is our own check, with no certificate to keep (ADR 0243).
  const certKind = i.kind === 'function' ? undefined : i.kind
  return (
    <li className="inspection">
      <div>
        <b>
          {INSPECTION_LABELS[i.kind]}: {i.passed ? 'passed' : 'failed'}
        </b>
        <p>
          {dateLabel(i.day)}
          {i.by && ` · ${i.by}`}
          {i.note && ` · ${i.note}`}
          {cert && ` · ${cert.title}`}
        </p>
      </div>
      <Pending pending={i.pending} />
      <div className="actions">
        {cert ? (
          <OpenCertificate view={view} a={a} c={cert} what={`the certificate for the ${name}`} />
        ) : (
          // A pass is what a certificate is asked for; a fail's report goes on the Certificates card if there is one.
          mayAdd &&
          i.passed &&
          certKind &&
          !adding && (
            <button type="button" className="link" onClick={() => setAdding(true)} aria-label={`Add the certificate for the ${name}`}>
              Add certificate
            </button>
          )
        )}
      </div>
      {adding && !cert && certKind && (
        <CertificateForm a={a} kind={certKind} day={i.day} label={`Add the certificate for the ${name}`} onDone={() => setAdding(false)} />
      )}
    </li>
  )
}

/** What a note might say, for a pass and for a fail. */
const NOTE_IDEAS: Record<InspectionKind, [string, string]> = {
  pat: ['e.g. Earth 0.08 Ω', 'e.g. Earth fault on the IEC inlet'],
  lifting: ['e.g. Chain and hooks checked, no wear', 'e.g. Chain stretched past its limit'],
  function: ['e.g. All channels pass audio', 'e.g. Left channel crackles'],
}

function RecordOne({ a, kinds, onDone }: { a: AssetView; kinds: InspectionKind[]; onDone: () => void }) {
  const [kind, setKind] = useState<InspectionKind>(kinds[0]!)
  // No result to start with: one left as it was would record a pass for kit that failed, and it would go out.
  const [passed, setPassed] = useState<boolean>()
  const today = useToday()
  const [day, setDay] = useState(today)
  const [by, setBy] = useState(savedTester)
  const [note, setNote] = useState('')
  const { run, error, refuse } = useAct()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (passed === undefined) return refuse('Did it pass or fail?')
    if (!day || day > today) return refuse('When was it done? Today or a day before.')
    saveTester(by.trim())
    void run(() => record({ assetId: a.id, kind, passed, day, today, by: by.trim(), note: note.trim() })).then((ok) => ok && onDone())
  }
  return (
    <form className="grid-form" onSubmit={submit} aria-label={`Record a test of ${numberLabel(a)}`}>
      {kinds.length > 1 && (
        <fieldset className="wide reasons">
          <legend>Which</legend>
          {kinds.map((k) => (
            <label key={k} className="tick">
              <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />
              <span>{INSPECTION_LABELS[k]}</span>
            </label>
          ))}
        </fieldset>
      )}
      <fieldset className="wide reasons">
        <legend>Result</legend>
        <label className="tick">
          <input type="radio" name="result" checked={passed === true} onChange={() => setPassed(true)} />
          <span>Passed</span>
        </label>
        <label className="tick">
          <input type="radio" name="result" checked={passed === false} onChange={() => setPassed(false)} />
          <span>Failed</span>
        </label>
      </fieldset>
      <label>
        When <input type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} />
      </label>
      <label>
        By <input value={by} onChange={(e) => setBy(e.target.value)} placeholder="Who tested it" maxLength={200} />
      </label>
      <label className="wide">
        Note{' '}
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={NOTE_IDEAS[kind][passed === false ? 1 : 0]}
          maxLength={2000}
        />
      </label>
      <Refusal error={error} className="wide" />
      <div className="actions wide">
        <button type="submit" className="primary">
          {/* The result is said on the button, so what's recorded is read back as it's pressed. */}
          Record {kind === 'lifting' ? 'examination' : INSPECTION_SHORT[kind]}
          {passed !== undefined && `: ${passed ? 'passed' : 'failed'}`}
        </button>
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/**
 * The Stock tab's list of what's failed, overdue or due in the next 30 days, and what's not recorded yet: ten of each until
 * Show all, anything just tested here kept in view (audit, 20 October 2026, finding 96).
 */
export function InspectionsDue({ view, recent }: { view: View; recent?: ReadonlySet<string> }) {
  // Opened from a count on Home, the kit it counted, a department's or everyone's (audit, 20 October 2026, finding 4); from
  // anywhere else, a head's own kit, as Stock's row counts it (Move 3 of the sweep of 6 November 2026).
  const [department, widen] = useNarrowed('#stock/testing', useMyKitDepartment())
  const attention = view.inspections.attention.filter((d) => inKitOf(department)(d.asset.model))
  const unrecorded = view.inspections.unrecorded.filter((d) => inKitOf(department)(d.asset.model))
  const needed = view.warehouse.models.some(testedProduct)
  const stopped = attention.filter((d) => d.state !== 'soon')
  const soon = attention.filter((d) => d.state === 'soon')
  const keep = (d: Due) => !!recent?.has(d.asset.id)
  const row = (d: Due) => (
    <li key={`${d.asset.id}-${d.kind}`}>
      <a className="job-row" href={`#stock/item/${d.asset.id}`}>
        <div>
          <b>
            {numberLabel(d.asset)} {shownName(d.asset.model)}
          </b>
          <p>{dueText(d)}</p>
        </div>
      </a>
    </li>
  )
  const certsDue = view.inspections.certificatesDue.filter((c) => inKitOf(department)(c.asset.model))
  const uncertified = view.inspections.uncertified.filter((d) => inKitOf(department)(d.asset.model))
  return (
    <section className="card inspections-due" aria-label="Inspections due">
      <div data-egg-taps="rig">
        <Heading icon="inspection">Inspections due</Heading>
      </div>
      <Narrowed department={department} onWiden={widen} kit />
      {stopped.length === 0 && soon.length === 0 && certsDue.length === 0 && (
        // Said rather than left blank, so the page isn't one card on the right of nothing (polish, 9 November 2026).
        <p className="empty">{needed ? 'Nothing failed, overdue or due in the next 30 days.' : 'No product has a testing round set yet. Give a product PAT, thorough examination or function test months, and what is due shows here.'}</p>
      )}
      {stopped.length > 0 && (
        <>
          <h3 className="group">{listHeading(STANDING_HEADINGS['cant-go'], stopped.length)}</h3>
          <ShowAll items={stopped} limit={10} what="items" keep={keep}>
            {(shown) => <ul className="job-list">{shown.map(row)}</ul>}
          </ShowAll>
        </>
      )}
      {soon.length > 0 && (
        <>
          <h3 className="group">{listHeading(STANDING_HEADINGS['tests-soon'], soon.length)}</h3>
          <ShowAll items={soon} limit={10} what="items" keep={keep}>
            {(shown) => <ul className="job-list">{shown.map(row)}</ul>}
          </ShowAll>
        </>
      )}
      {certsDue.length > 0 && (
        <>
          <h3 className="group">Certificates running out</h3>
          <ul className="job-list">
            {certsDue.map((c) => (
              <li key={`${c.asset.id}-${c.certificate.id}`}>
                <a className="job-row" href={`#stock/item/${c.asset.id}`}>
                  <div>
                    <b>
                      {numberLabel(c.asset)} {shownName(c.asset.model)}
                    </b>
                    <p>
                      {c.certificate.title} {c.state === 'expired' ? 'ran out on' : 'runs out'} {dateLabel(c.certificate.expires!)}
                    </p>
                  </div>
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
      {/* Housekeeping, kit that can still go out: a count each, folded, opening to the products to open (audit, 5 November 2026, finding 36). */}
      <ProductsFold
        items={uncertified.map((d) => d.asset)}
        title="No certificate for the last test"
        hint="They can still go out. Add a certificate from an item's page, or for a whole round from Test a batch."
      />
      <ProductsFold items={unrecorded.map((d) => d.asset)} title="Last test not recorded" hint="They can still go out. Record their last test when you have it." />
    </section>
  )
}

/**
 * The certificate for the round just tested (ADR 0094): one file or link
 * for every item that passed here, of the kind and on the day being
 * tested, as the tester's report covers them all. A fail is left off; its
 * own report goes on its page.
 */
function RoundCertificate({ view, done, kind, day }: { view: View; done: { a: AssetView; passed: boolean; kind: InspectionKind; day: string }[]; kind: InspectionKind; day: string }) {
  // The last result for each item counts: one passed then marked failed is left off.
  const last = new Map<string, boolean>()
  for (const d of [...done].reverse()) if (d.kind === kind && d.day === day) last.set(d.a.id, d.passed)
  const passed = [...last].filter(([, ok]) => ok).map(([id]) => id)
  const without = passed.filter((id) => !view.inspections.certificateFor({ assetId: id, kind, day }))
  // A function test is our own check, with no certificate (ADR 0243).
  if (passed.length === 0 || kind === 'function') return null
  const what = kind === 'pat' ? 'PAT certificate' : 'report of thorough examination'
  if (without.length === 0) return <p className="hint">Each one that passed here has its {what}.</p>
  return (
    <Fold label={`Add the ${what} for ${without.length === 1 ? 'the one' : `these ${without.length}`} passed`}>
      <CertificateForm kind={kind} day={day} assetIds={without} label={`Add the ${what} for the round`} />
    </Fold>
  )
}

interface Said {
  tone: 'ok' | 'warn' | 'quiet'
  text: string
  at: number
  /** The item and record just made, with who tested it and when, so it can be marked failed instead. */
  last?: { a: AssetView; kind: InspectionKind; by: string; day: string; today: string }
}

/** How long a pass is held with Undo before it's recorded: time to see the wrong label was read. */
export const HOLD_MS = 5000

/** A pass read but not recorded yet, with the tester and day as they were when it was read. */
interface Held {
  a: AssetView
  kind: InspectionKind
  by: string
  day: string
  /** The day it was read on, which says whether `day` means now, however long the screen has been open. */
  today: string
  /** When it's recorded, unless undone first. */
  until: number
}

/** "SH-000123 d&b Y10P". */
const itemName = (a: AssetView) => [numberLabel(a), shownName(a.model)].filter(Boolean).join(' ')

/**
 * Testing a batch: scan each item as it passes. Each pass sits at the top
 * for five seconds with Undo, then goes through the normal command path,
 * so it queues with no signal like any other change; a second read while
 * one is held records the first at once. Mark the last one failed if it
 * didn't pass.
 */
export function TestingScreen({ view }: { view: View }) {
  const [kind, setKind] = useState<InspectionKind>('pat')
  const [by, setBy] = useState(savedTester)
  const tester = useRef<HTMLInputElement>(null)
  const today = useToday()
  const [day, setDay] = useState(today)
  const [typed, setTyped] = useState('')
  const [camera, setCamera] = useState(false)
  // A scanner's first read goes to the scan field (audit, 20 October 2026, finding 98).
  useScanKeys()
  const [said, setSaid] = useState<Said>()
  const [done, setDone] = useState<{ a: AssetView; passed: boolean; at: number; kind: InspectionKind; day: string }[]>([])
  const [held, setHeld] = useState<Held>()
  const [now, setNow] = useState(() => Date.now())
  // The one held as of the latest read, for a read or a timer that lands before the next render.
  const heldRef = useRef<Held>(undefined)
  const say = (tone: Said['tone'], text: string, last?: Said['last']) => setSaid({ tone, text, at: Date.now(), last })
  // What wasn't recorded is said, and kept in a list until dismissed: the next read replaces the line at once (design rule 2).
  const { misses, add, dismiss } = useScanMisses()
  const missed = (text: string) => {
    add(text)
    say('warn', text)
  }

  const hold = (h: Held) => {
    heldRef.current = h
    // The clock only ticks while one is held, so it's set now, or the first count would be from the last hold.
    setNow(Date.now())
    setHeld(h)
  }
  /** The held pass taken off hold, so whatever happens to it next happens once. */
  const take = (): Held | undefined => {
    const h = heldRef.current
    heldRef.current = undefined
    if (h) setHeld(undefined)
    return h
  }

  /** A pass taken off hold, recorded. */
  const commit = async (h: Held) => {
    const name = itemName(h.a)
    try {
      await act(() => record({ assetId: h.a.id, kind: h.kind, passed: true, day: h.day, today: h.today, by: h.by, note: '' }))
    } catch (err) {
      return missed(`${name}: not recorded. ${(err as Error).message}`)
    }
    setDone((d) => [{ a: h.a, passed: true, at: Date.now(), kind: h.kind, day: h.day }, ...d])
    const due = client
      .view()
      .inspections.dueOf(h.a.id)
      .find((d) => d.kind === h.kind)
    const last = { a: h.a, kind: h.kind, by: h.by, day: h.day, today: h.today }
    if (!due)
      return say('warn', `${name}: passed. Its product doesn't say how often it needs one, so it's never due; set it on the product's page.`, last)
    return say('ok', `${name}: passed, next due ${dateLabel(due.due!)}.`, last)
  }

  // Counting down while one is held, and recorded when its time is up, unless it's been undone or recorded since.
  useEffect(() => {
    if (!held) return
    const timer = setTimeout(
      () => {
        if (heldRef.current === held) void commit(take()!)
      },
      Math.max(0, held.until - Date.now()),
    )
    const tick = setInterval(() => setNow(Date.now()), 250)
    return () => {
      clearTimeout(timer)
      clearInterval(tick)
    }
  }, [held])

  // Leaving the screen, or the phone locking, records the one held at once: only Undo drops a pass.
  useEffect(() => {
    const recordNow = () => {
      const h = take()
      if (h) void commit(h)
    }
    const hidden = () => document.visibilityState === 'hidden' && recordNow()
    document.addEventListener('visibilitychange', hidden)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      recordNow()
    }
  }, [])

  const onCode = async (code: string) => {
    const w = client.view().warehouse
    const n = normaliseNumber(code)
    // An old tag from before Session Hire's labels works too (ADR 0026).
    const a = itemByCode(w, code)
    if (!a) return missed(n ? `${n} isn't on anything yet.` : `Nothing has the code ${code.trim()}.`)
    const name = itemName(a)
    if (a.retiredReason === 'mistake') return missed(`${mistakeLabel(a)} Nothing was recorded.`)
    if (a.status !== 'active') return missed(`${name} is retired, so it wasn't recorded. Bring it back first if it's still here.`)
    // Each record says who tested it, as the register an inspector asks for (ADR 0020; audit, 5 November 2026, finding 73).
    if (!by.trim()) {
      tester.current?.focus()
      return missed(`${name} wasn't recorded: type who's testing first, then scan it again.`)
    }
    saveTester(by.trim())
    // The same label again while it's held: still held, not passed twice.
    if (heldRef.current?.a.id === a.id) return
    // Only one is ever held: a new read takes the last one as passed.
    const before = take()
    hold({ a, kind, by: by.trim(), day, today, until: Date.now() + HOLD_MS })
    if (before) await commit(before)
  }
  const read = (code: string) => void onCode(code).catch((err: Error) => missed(err.message))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const code = typed.trim()
    if (!code) return
    setTyped('')
    read(code)
  }
  const undo = () => {
    const h = take()
    if (h) say('quiet', `${itemName(h.a)}: dropped, nothing recorded.`)
  }
  /** A fail recorded for the last item read, by the tester and on the day it was read as, whether it was held or recorded as passed. */
  const failed = (last: NonNullable<Said['last']>) =>
    void act(() => record({ assetId: last.a.id, kind: last.kind, passed: false, day: last.day, today: last.today, by: last.by, note: '' })).then(
      () => {
        setDone((d) => [{ a: last.a, passed: false, at: Date.now(), kind: last.kind, day: last.day }, ...d])
        say('warn', `${itemName(last.a)}: failed. It can't go out until it passes. Report what's wrong on its page.`)
      },
      (err: Error) => missed(`${itemName(last.a)}: the fail wasn't recorded. ${err.message}`),
    )
  // Failed while held: the fail is recorded in place of the pass.
  const failedHeld = () => {
    const h = take()
    if (h) failed(h)
  }
  const left = held ? Math.max(1, Math.ceil((held.until - now) / 1000)) : 0
  // Testing a batch is stock's (audit finding 9): a role without it sees what's due.
  const mayTest = useAccess().can('stock')

  return (
    <div className="app warehouse pick">
      <Top view={view} title="Stock" views={<StockViews view={view} current="testing" />} heading="Testing" />
      <Split
        side={
          mayTest && (
            <section className="card" aria-label="Test a batch">
              <h2>Test a batch</h2>
              <p className="hint">
                Say who's testing, then scan each item as it passes. Each pass waits five seconds with Undo, then it's recorded, with no signal too.
                If one fails, press It failed. A shared phone keeps the last name: change it if that isn't you.
              </p>
              {held && (
                <div className="held" role="status" aria-label="Held">
                  <p>
                    <b>Passed: {numberLabel(held.a)}</b>
                    {/* Not read out every second; the help line says how long. */}
                    <span aria-hidden="true"> · recorded in {left} s</span>
                  </p>
                  <div className="actions">
                    <button type="button" onClick={undo}>
                      Undo
                    </button>
                    <button type="button" onClick={failedHeld}>
                      It failed
                    </button>
                  </div>
                </div>
              )}
              <div className="filters" role="group" aria-label="Which test">
                {INSPECTION_KINDS.map((k) => (
                  <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>
                    {INSPECTION_NAMES[k]}
                  </button>
                ))}
              </div>
              <div className="grid-form">
                <label>
                  Who's testing <input ref={tester} value={by} onChange={(e) => setBy(e.target.value)} placeholder="Your name" maxLength={200} required />
                </label>
                <label>
                  When <input type="date" value={day} max={today} onChange={(e) => setDay(e.target.value || today)} />
                </label>
              </div>
              <form className="scan-row" onSubmit={submit}>
                <SearchField
                  type="search"
                  enterKeyHint="go"
                  autoComplete="off"
                  placeholder={CODE_EXAMPLE}
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  aria-label="Number or serial"
                />
                <button
                  type="button"
                  aria-pressed={camera}
                  onClick={() => {
                    if (!camera) primeSound()
                    setCamera(!camera)
                  }}
                >
                  Scan
                </button>
              </form>
              {camera && <CameraScanner onRead={read} onStop={() => setCamera(false)} small />}
              {said && (
                <p key={said.at} className={`said ${said.tone}`} role="status" aria-label="Last scan">
                  {said.text}
                </p>
              )}
              <ScanMisses misses={misses} onDismiss={dismiss} />
              {said?.last && !held && (
                <div className="actions">
                  <button type="button" onClick={() => failed(said.last!)}>
                    It failed
                  </button>
                </div>
              )}
            </section>
          )
        }
      >
        {done.length > 0 && (
          <section className="card" aria-label="Tested">
            <h2>Tested here: {done.length}</h2>
            <ul className="numbers">
              {done.map((d) => (
                <li key={`${d.at}-${d.a.id}-${d.passed}`}>
                  <a href={`#stock/item/${d.a.id}`} className={d.passed ? '' : 'failed'}>
                    {numberLabel(d.a)}
                    {d.passed ? '' : ' failed'}
                  </a>
                </li>
              ))}
            </ul>
            {mayTest && <RoundCertificate view={view} done={done} kind={kind} day={day} />}
          </section>
        )}
        <InspectionsDue view={view} recent={new Set(done.map((d) => d.a.id))} />
      </Split>
    </div>
  )
}

/** Items that need housekeeping, by product: "Last test not recorded (61)", opening to each product with how many, linked to its page. */
function ProductsFold({ items, title, hint }: { items: readonly AssetView[]; title: string; hint: string }) {
  if (!items.length) return null
  const byModel = new Map<string, { id: string; name: string; n: number }>()
  for (const a of items) {
    const was = byModel.get(a.modelId)
    if (was) was.n++
    else byModel.set(a.modelId, { id: a.modelId, name: shownName(a.model) ?? 'A product', n: 1 })
  }
  const products = [...byModel.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
  return (
    <details className="products-fold">
      <summary>
        {title} ({items.length.toLocaleString('en-IE')})
      </summary>
      <p className="hint">{hint}</p>
      <ShowAll items={products} limit={20} what="products" name={title}>
        {(shown) => (
          <ul className="plain products-list">
            {shown.map((m) => (
              <li key={m.id}>
                <a href={`#stock/product/${encodeURIComponent(m.id)}`}>
                  {m.n.toLocaleString('en-IE')} × {m.name}
                </a>
              </li>
            ))}
          </ul>
        )}
      </ShowAll>
    </details>
  )
}
