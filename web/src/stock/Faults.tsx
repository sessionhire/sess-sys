import { ShowAll } from '../Fold.tsx'
import {
  DEPARTMENT_LABELS,
  DEPARTMENTS,
  MAX_QTY,
  newId,
  OUTCOME_LABELS,
  OUTCOMES_FOR,
  type AssetView,
  type CommandInput,
  type Department,
  type FaultKind,
  type FaultOutcome,
  type FaultsView,
  type FaultView,
  type Model,
  type View,
  STANDING_HEADINGS,
  listHeading,
  shownName,
  worthToReplace,
} from '@sh/shared'
import { useState, type FormEvent, type ReactNode } from 'react'
import { PillGroup, ViewFilter } from '../ListTools.tsx'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { when } from '../format.ts'
import { Empty } from '../Empty.tsx'
import { useAccess } from '../role.ts'
import { Pending, StatusPill } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { numberLabel } from './common.tsx'
import { Heading } from '../Icon.tsx'
import { inKitOf, Narrowed, useMyKitDepartment, useNarrowed } from '../Narrowed.tsx'
import { useUnderTop } from '../useUnderTop.ts'
import { useToday } from '../view.ts'
import { FaultPhotos } from './FaultPhotos.tsx'

/**
 * Faults and missing kit (ADR 0018): reporting damage or kit that's
 * missing, on an item's page, a product's (for counted kit), or the pick
 * list as kit comes back; and the repair list, where each one is fixed,
 * found, found not faulty, or written off, and what's wrong, the repair
 * notes and whether it can go out meanwhile are changed. Kit that can't
 * go out comes off what's free for jobs until then.
 */

/** "SH-000123 d&b Y10P", or "3 × XLR 10 m". */
export function faultWhat(f: FaultView): string {
  if (f.assetId) return [f.asset ? numberLabel(f.asset) : 'An item', shownName(f.model)].filter(Boolean).join(' ')
  return `${f.qty.toLocaleString('en-IE')} × ${shownName(f.model) ?? 'a product since removed'}`
}

/** "Damaged, can't go out", "Damaged, fit to go out", or "Missing". */
export function faultState(f: FaultView): string {
  if (f.kind === 'missing') return 'Missing'
  return f.usable ? 'Damaged, fit to go out' : "Damaged, can't go out"
}

/** An open report of an item damaged but fit to go out, if it has one. */
export const usableFault = (faults: FaultsView, assetId: string) => faults.ofAsset(assetId).find((f) => f.open && f.kind === 'damaged' && f.usable)

/** Closes a fault, and with an item's missing report the others like it (audit, 20 October 2026, finding 45); run through act(). */
export async function closeFault(f: FaultView, outcome: FaultOutcome) {
  const at = new Date().toISOString()
  for (const id of [f.id, ...f.alike]) await client.mutate('fault.close', { id, outcome, at })
}

/** One report as a change; whoever asks for it runs it through act(). */
export const reportFault = (args: Omit<CommandInput<'fault.report'>, 'id' | 'at'> & { id?: string }) =>
  client.mutate('fault.report', { id: newId(), at: new Date().toISOString(), ...args })

/** Report an item, or some counted kit, damaged or missing. */
export function ReportFault({
  kind,
  asset,
  model,
  projectId = null,
  most,
  onDone,
  onReported,
}: {
  kind: FaultKind
  asset?: AssetView
  model: Model | undefined
  projectId?: string | null
  /** For counted kit: the most there could be. */
  most?: number
  onDone: () => void
  /** Once it's reported, before onDone: what was reported, for whoever opened the form to say so. */
  onReported?: (what: { usable: boolean; qty: number }) => void
}) {
  const [qty, setQty] = useState(most === 1 ? '1' : '')
  const [note, setNote] = useState('')
  const [usable, setUsable] = useState(false)
  const { run, error, refuse } = useAct()
  const name = asset ? numberLabel(asset) : (model?.name ?? 'It')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const n = asset ? 1 : Number(qty)
    if (!asset && (!Number.isInteger(n) || n < 1 || n > MAX_QTY)) return refuse('How many? A whole number, please.')
    if (kind === 'damaged' && !note.trim()) return refuse("Say what's wrong, for whoever repairs it.")
    const modelId = asset?.modelId ?? model?.id
    if (!modelId) return refuse('That product is no longer in the stock list.')
    void run(() => reportFault({ kind, assetId: asset?.id ?? null, modelId, qty: n, projectId, usable: kind === 'damaged' && usable, note: note.trim() })).then((ok) => {
      if (!ok) return
      onReported?.({ usable: kind === 'damaged' && usable, qty: n })
      onDone()
    })
  }
  return (
    <form className="grid-form fault-form" onSubmit={submit} aria-label={`Report ${name} ${kind}`}>
      <p className="hint wide">
        {kind === 'missing'
          ? "It comes off what's free for jobs until it's found."
          : "Unless it can still go out, it comes off what's free for jobs until it's fixed."}
      </p>
      {!asset && (
        <label>
          How many
          <input type="number" inputMode="numeric" min={1} max={MAX_QTY} value={qty} onChange={(e) => setQty(e.target.value)} autoFocus />
        </label>
      )}
      <label className="wide">
        {kind === 'missing' ? 'Where it was last seen' : "What's wrong"}
        <textarea
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={2000}
          placeholder={kind === 'missing' ? 'e.g. Not in the van after the Point' : 'e.g. Rattles at high level; grille dented'}
          autoFocus={!!asset}
        />
      </label>
      {kind === 'damaged' && (
        <label className="tick wide">
          <input type="checkbox" checked={usable} onChange={(e) => setUsable(e.target.checked)} />
          <span>It can still go out</span>
        </label>
      )}
      <Refusal error={error} className="wide" />
      <div className="actions wide">
        <button type="submit" className="primary">
          {kind === 'missing' ? 'Report missing' : 'Report damage'}
        </button>
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/** Buttons to report damage or missing kit, and the form for whichever is chosen. */
export function ReportButtons({
  asset,
  model,
  projectId,
  most,
  kinds = ['damaged', 'missing'],
}: {
  asset?: AssetView
  model: Model | undefined
  projectId?: string | null
  most?: number
  /** What can be reported: an item already missing isn't reported missing again (ADR 0030). */
  kinds?: readonly FaultKind[]
}) {
  const [kind, setKind] = useState<FaultKind>()
  return (
    <>
      <div className="actions">
        {kinds.map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(kind === k ? undefined : k)}>
            {k === 'damaged' ? 'Report damage' : 'Report missing'}
          </button>
        ))}
      </div>
      {kind && <ReportFault key={kind} kind={kind} asset={asset} model={model} projectId={projectId} most={most} onDone={() => setKind(undefined)} />}
    </>
  )
}

/** An item's or a product's faults: the open ones, with what to do about them, then the rest. */
export function FaultsCard({ faults, children, title = 'Faults' }: { faults: FaultView[]; children?: ReactNode; title?: string }) {
  const open = faults.filter((f) => f.open && !f.merged)
  const closed = faults.filter((f) => !f.open)
  return (
    <section className="card faults" aria-label={title}>
      <h2>{title}</h2>
      {faults.length === 0 && <Empty />}
      {open.length > 0 && (
        <ul className="fault-list">
          {open.map((f) => (
            <FaultItem key={f.id} f={f} />
          ))}
        </ul>
      )}
      {children}
      {closed.length > 0 && (
        <details>
          <summary>{closed.length === 1 ? 'One before' : `${closed.length} before`}</summary>
          <ul className="fault-list">
            {closed.map((f) => (
              <FaultItem key={f.id} f={f} />
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

/** A fault's state in a word: can't go out, fit to go out, or how it ended. */
function FaultPill({ f }: { f: FaultView }) {
  if (!f.open) return <StatusPill tone="cancelled">{f.outcome ? OUTCOME_LABELS[f.outcome] : 'Closed'}</StatusPill>
  return f.stops ? <StatusPill tone="bad">Can't go out</StatusPill> : <StatusPill tone="pending">Fit to go out</StatusPill>
}

/** Each way of closing a fault, as a button: a verb, where OUTCOME_LABELS says how it ended. */
const CLOSE_LABELS: Record<FaultOutcome, string> = { fixed: 'Mark fixed', 'not-faulty': 'Mark not faulty', found: 'Mark found', 'written-off': 'Write off' }

function FaultItem({ f, linked = false }: { f: FaultView; linked?: boolean }) {
  const [editing, setEditing] = useState(false)
  // On the repair list, one quiet Sort it out a fault, opening the ways to close it, where four buttons each made 25 faults
  // 95 buttons long (audit, 20 October 2026, finding 93); on the item's own page they're all there.
  const [sorting, setSorting] = useState(!linked)
  // Closing a fault can't be undone (there's no reopening one), so each way of closing it asks first, in place.
  const [closing, setClosing] = useState<FaultOutcome>()
  const { run, error } = useAct()
  // Anyone can report one; sorting it out is stock's (audit finding 9).
  const maySort = useAccess().can('stock')
  const closeAs = (outcome: FaultOutcome) => {
    setClosing(undefined)
    void run(() => closeFault(f, outcome))
  }
  const what = faultWhat(f)
  const they = f.assetId ? 'It' : 'They'
  const effect = f.assetId ? `It's retired as ${f.kind === 'missing' ? 'lost' : 'scrapped'}` : "They're taken off the count"
  /** The question before each way of closing it: what happens to the kit, in words. */
  const asks: Record<FaultOutcome, { question: string; yes: string }> = {
    fixed: { question: `Mark ${what} fixed? ${they} can go out on jobs again.`, yes: 'Mark it fixed' },
    'not-faulty': { question: `Mark ${what} not faulty? ${they} can go out on jobs again.`, yes: 'Mark it not faulty' },
    found: { question: `Mark ${what} found? ${they} can go out on jobs again.`, yes: 'Mark it found' },
    'written-off': { question: `Write off ${what}? ${effect}, and it's kept in the history.`, yes: 'Write it off' },
  }
  const href = f.assetId ? `#stock/item/${f.assetId}` : `#stock/product/${f.modelId}`
  return (
    <li className={`fault ${f.open ? (f.stops ? 'stops' : 'usable') : 'closed'}`} aria-label={faultWhat(f)}>
      <header>
        <div>
          {linked ? (
            <a href={href}>
              <b>{faultWhat(f)}</b>
            </a>
          ) : (
            <b>{f.assetId ? (f.kind === 'missing' ? 'Missing' : 'Damaged') : faultWhat(f)}</b>
          )}
          <p>
            {linked && `${faultState(f)} · `}
            {f.job ? (
              <>
                {f.kind === 'missing' ? 'From ' : 'Back from '}
                <a href={`#jobs/${f.job.id}/pick`}>{f.job.name}</a>,{' '}
              </>
            ) : (
              ''
            )}
            reported {when(f.at)}
            {/* What a loss costs, where it's decided (ADR 0299): found, or written off. */}
            {f.open && f.kind === 'missing' && worthToReplace(f.model?.valueCents, f.qty) && ` · ${worthToReplace(f.model?.valueCents, f.qty)}`}
            {!f.open && f.outcome && (linked ? ` · ${OUTCOME_LABELS[f.outcome]}${f.closedAt ? ` ${when(f.closedAt)}` : ''}` : f.closedAt ? ` · closed ${when(f.closedAt)}` : '')}
          </p>
        </div>
        {/* Away from the Repairs list's state groups, the state is a pill in words as well as the stripe's colour (Move 11 of the
            sweep of 6 November 2026). */}
        {f.pending ? <Pending pending /> : !linked && <FaultPill f={f} />}
      </header>
      {f.note && !editing && <p className="notes">{f.note}</p>}
      {f.repair && !editing && (
        <p className="repair">
          <b>Repair notes:</b> {f.repair}
        </p>
      )}
      {/* Damage or loss on a job is photographed for the client's statement (ADR 0252, step 2). */}
      {f.job && !editing && <FaultPhotos faultId={f.id} jobId={f.job.id} what={faultWhat(f)} />}
      {!maySort ? null : editing ? (
        <EditFault f={f} onDone={() => setEditing(false)} />
      ) : closing ? (
        <Confirm question={asks[closing].question} yes={asks[closing].yes} loss={closing === 'written-off'} onYes={() => closeAs(closing)} onNo={() => setClosing(undefined)} />
      ) : (
        f.open &&
        (!sorting ? (
          <button type="button" className="link sort-out" onClick={() => setSorting(true)}>
            Sort it out
          </button>
        ) : (
          <div className="actions">
            {OUTCOMES_FOR[f.kind].map((o) => (
              <button key={o} type="button" onClick={() => setClosing(o)}>
                {CLOSE_LABELS[o]}
              </button>
            ))}
            <button type="button" onClick={() => setEditing(true)}>
              Change details
            </button>
          </div>
        ))
      )}
      <Refusal error={error} />
    </li>
  )
}

/** Only what changed is sent: what's wrong (or where it was last seen), the repair notes, and whether it can go out. */
function EditFault({ f, onDone }: { f: FaultView; onDone: () => void }) {
  const { f: typed, set, overtaken, seen } = useBoxes('fault.update', { note: f.note, repair: f.repair, usable: f.usable })
  const { note, repair, usable } = typed
  const { run, error, refuse } = useAct()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const changes: CommandInput<'fault.update'> = { id: f.id }
    if (note.trim() !== f.note) changes.note = note.trim()
    if (repair.trim() !== f.repair) changes.repair = repair.trim()
    if (usable !== f.usable) changes.usable = usable
    if (f.kind === 'damaged' && changes.note === '') return refuse("Say what's wrong, for whoever repairs it.")
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    if (Object.keys(changes).length === 1) return onDone()
    void run(() => client.mutate('fault.update', changes, seen)).then((ok) => ok && onDone())
  }
  return (
    <form className="grid-form" onSubmit={submit}>
      <label className="wide">
        {f.kind === 'missing' ? 'Where it was last seen' : "What's wrong"}
        <textarea rows={2} value={note} onChange={(e) => set({ note: e.target.value })} maxLength={2000} autoFocus />
      </label>
      <label className="wide">
        Repair notes
        <textarea rows={3} value={repair} onChange={(e) => set({ repair: e.target.value })} maxLength={4000} placeholder="e.g. Sent to d&b for a new driver, €180" />
      </label>
      {f.kind === 'damaged' && (
        <label className="tick wide">
          <input type="checkbox" checked={usable} onChange={(e) => set({ usable: e.target.checked })} />
          <span>It can still go out</span>
        </label>
      )}
      <Refusal error={error} className="wide" />
      <div className="actions wide">
        <button type="submit" className="primary">
          Save
        </button>
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/**
 * The Stock tab's repair list: every open fault, by kind, what can't go out first and then oldest first, under a heading
 * that stays in view, and narrowed to a department as the catalogue is (audit, 20 October 2026, finding 93): before a
 * load-out it's what can't go out that's wanted. Drawn only while something is open: the page says when nothing is.
 */
/**
 * What has been lost this year (ADR 0301): missing kit written off since January, said once under Repairs. Not narrowed to a
 * department's: it's the company's figure. Kit with no value is counted in the pieces and not guessed at in the money.
 */
export function LostThisYear({ view }: { view: View }) {
  const year = useToday().slice(0, 4)
  const lost = view.faults.all.filter((f) => f.kind === 'missing' && f.outcome === 'written-off' && (f.closedAt ?? '').slice(0, 4) === year)
  const pieces = lost.reduce((t, f) => t + f.qty, 0)
  const cents = lost.reduce((t, f) => t + (f.model?.valueCents ?? 0) * f.qty, 0)
  if (!pieces) return null
  return (
    <p className="hint lost-year">
      {`Lost in ${year}: ${pieces.toLocaleString('en-IE')} ${pieces === 1 ? 'piece' : 'pieces'} written off as missing${cents > 0 ? `, ${worthToReplace(cents, 1)}` : ''}.`}
    </p>
  )
}

export function RepairList({ view }: { view: View }) {
  // Opened from a count on Home, the kit it counted, a department's or everyone's (audit, 20 October 2026, finding 4); from
  // anywhere else, a head's own kit, as Stock's row counts it (Move 3 of the sweep of 6 November 2026).
  const [narrowed, widen] = useNarrowed('#stock/repairs', useMyKitDepartment())
  const [department, setDepartment] = useState<Department | 'all'>('all')
  const card = useUnderTop<HTMLElement>(true)
  const inNarrowed = view.faults.open.filter((f) => inKitOf(narrowed)(f.model))
  const departmentOf = (f: FaultView): Department => f.model?.department ?? 'other'
  const present = DEPARTMENTS.filter((d) => inNarrowed.some((f) => departmentOf(f) === d))
  const chosen = department !== 'all' && present.includes(department) ? department : 'all'
  const open = chosen === 'all' ? inNarrowed : inNarrowed.filter((f) => departmentOf(f) === chosen)
  const groups: [string, FaultView[]][] = [
    [STANDING_HEADINGS['damaged-stopped'], open.filter((f) => f.kind === 'damaged' && f.stops)],
    ['Damaged, fit to go out', open.filter((f) => f.kind === 'damaged' && !f.stops)],
    ['Missing', open.filter((f) => f.kind === 'missing')],
  ]
  // What everything missing would cost to replace (ADR 0299), said once over the group; kit with no value isn't guessed at.
  const missingCents = groups[2]![1].reduce((t, f) => t + (f.model?.valueCents ?? 0) * f.qty, 0)
  return (
    <section className="card faults repairs" aria-label="Repairs open" ref={card}>
      {/* One name for the list on Stock's row, Home's count, the page and the Menu, with Home's count (Move 3 of the sweep of 6 November 2026). */}
      <Heading icon="repair">{listHeading(STANDING_HEADINGS.faults, inNarrowed.length)}</Heading>
      <Narrowed department={narrowed} onWiden={widen} kit />
      {/* None of their department's while others wait: said, with the way to them, rather than no card at all. */}
      {inNarrowed.length === 0 ? (
        <p className="empty">None of this department's kit is waiting to be repaired or found.</p>
      ) : (
        <p className="hint">Kit that can't go out is taken off what's free for jobs until it's fixed or found.</p>
      )}
      {/* The departments in Filter, as the catalogue's are (audit of 3 December 2026, U1): eight pills were three rows of a phone
          over the first repair. One on shows as a chip that takes it off. */}
      {!narrowed && present.length > 1 && (
        <ViewFilter
          name="repairs"
          what="repairs"
          pills={
            <PillGroup label="Department">
              {present.map((d) => (
                <button key={d} type="button" aria-pressed={chosen === d} onClick={() => setDepartment(chosen === d ? 'all' : d)}>
                  {DEPARTMENT_LABELS[d]} ({inNarrowed.filter((f) => departmentOf(f) === d).length.toLocaleString('en-IE')})
                </button>
              ))}
            </PillGroup>
          }
          active={chosen === 'all' ? [] : [{ key: 'department', label: DEPARTMENT_LABELS[chosen], off: () => setDepartment('all') }]}
          onClear={() => setDepartment('all')}
        />
      )}
      {groups
        .filter(([, faults]) => faults.length > 0)
        .map(([title, faults]) => (
          <div className="repair-group" key={title}>
            <h3 className="group">{listHeading(title, faults.length)}</h3>
            {title === 'Missing' && missingCents > 0 && <p className="hint">{`In all, ${worthToReplace(missingCents, 1)}. Each is found or written off within a week of its report.`}</p>}
            {/* The first five of each kind, the rest a press away (audit of 3 December 2026, U7): the kit that can't go out
                comes first, so what stops a job is never behind the press. */}
            <ShowAll items={faults} limit={5} what="in this group" name={`repairs ${title}`}>
              {(rows) => (
                <ul className="fault-list">
                  {rows.map((f) => (
                    <FaultItem key={f.id} f={f} linked />
                  ))}
                </ul>
              )}
            </ShowAll>
          </div>
        ))}
      <LostThisYear view={view} />
    </section>
  )
}
