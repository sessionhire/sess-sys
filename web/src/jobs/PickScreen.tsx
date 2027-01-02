import {
  CODE_EXAMPLE,
  hireHandover,
  mayTickStep,
  mapLink,
  oneLine,
  telHref,
  dayLabel,
  irishToday,
  orderNumber,
  daysBetween,
  DEPARTMENT_LABELS,
  DEPARTMENTS,
  holdOf,
  itemByCode,
  kitOf,
  MAX_QTY,
  newId,
  normaliseNumber,
  plural,
  RETIRED_LABELS,
  spanLabel,
  STATUS_LABELS,
  vehicleName,
  type AssetView,
  type Department,
  type Direction,
  type MoveSaid,
  type FaultView,
  type JobView,
  type PickList,
  type PickRow,
  type View,
  NOT_YOURS,
  shownName,
  STOPPED,
  ADDED_AT_PICK,
  kgWords,
  runNamed,
  vanFitWords,
  worstRun,
  irishClock,
  shortOf,
} from '@sh/shared'
import { useEffect, useRef, useState, type FocusEvent, type FormEvent, type ReactNode } from 'react'
import { useMoreEdges } from '../more.tsx'
import { inApp, keepScreenOn } from '../native.ts'
import { glideTo } from '../glide.ts'
import { useScanKeys } from '../scanKeys.ts'
import { act, Refusal, useAct } from '../act.tsx'
import { ClockOff } from '../ClockOff.tsx'
import { Empty } from '../Empty.tsx'
import { mistakeLabel } from '../stock/common.tsx'
import { closeFault, faultState, reportFault, ReportFault, usableFault } from '../stock/Faults.tsx'
import { dueText } from '../stock/Inspections.tsx'
import { ItemRow, itemWaiting } from '../stock/ItemRow.tsx'
import { CameraScanner, primeSound } from '../stock/Scanner.tsx'
import { BandShut, ScanBar, useScanBand } from '../stock/ScanBar.tsx'
import { useAccess } from '../role.ts'
import { useMe } from '../crew/Leave.tsx'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { useToday } from '../view.ts'
import { JobStatusPill, Top } from './common.tsx'
import { JobPosition } from './JobPosition.tsx'
import { PickDock } from './NextDock.tsx'
import { PageAction, usePhone } from '../foot.tsx'
import { Icon } from '../Icon.tsx'
import { More } from '../MoreMenu.tsx'
import { JOBS } from '../Up.tsx'
import { useUnderTop } from '../useUnderTop.ts'
import { HiredIn } from './Subhire.tsx'
import { departmentOfRow, heldText, notInStockList, rowDone, rowSplitAndNotes, walk } from './pickRows.ts'
import { PrintPickList } from './PickSheet.tsx'
import { jobLoad, jobVanRuns, loadKg } from './Load.tsx'
import { useCelebrateWhen } from '../celebrate.ts'
import { Fold } from '../Fold.tsx'
import { AddKit } from './Kit.tsx'
import { SearchField } from '../SearchField.tsx'

/**
 * A job's pick list (ADR 0017): what its kit needs from Session Hire's
 * own, where to find it, and what's out. Going out, each item scanned is
 * recorded as out with the job; coming back, as back in. A scan is never
 * refused: when it doesn't match the plan, the answer says so, and it's
 * kept. Worked out on this phone from the scans it has, so it works with
 * no signal. Coming back, kit that's damaged or missing is reported here
 * (ADR 0018), and a missing item scanned is marked found.
 */

type Tone = 'ok' | 'warn' | 'quiet'
interface Said {
  tone: Tone
  text: string
  /** Changes each time, so the same answer twice still reads as new. */
  at: number
  /** The item that just came back, so damage to it can be reported. */
  back?: AssetView
  /** Takes back what was just recorded, by recording the opposite (ADR 0072): nothing is deleted. */
  undo?: Undo
  /** Found because the case it's kept in was reported missing and is marked found with it: it may have been taken out of that case. */
  outOf?: OutOfCase
  /** What it's about, so it says "Waiting to sync" while what was recorded is still only on this phone (UX sweep, 6 November 2026, move 3). */
  about?: About
  /** The product whose row a scan counted on, for the list to follow it there. */
  row?: string
  /** The product that went out though the kit hasn't got it: the answer offers to put it on the kit. */
  add?: string
}
/** An item, by id, or a product counted for a job. */
type About = string | { projectId: string; modelId: string }
interface OutOfCase {
  item: AssetView
  holder: AssetView
  fault: FaultView
}
/** What to record to take a scan or a count back, and what to say once it's done. */
interface Undo {
  run: () => Promise<unknown>
  said: string
}

/** "SH-000123 d&b Y10P". */
const itemName = (a: AssetView) => [a.number || 'An item', shownName(a.model)].filter(Boolean).join(' ')
const rowName = (r: PickRow) => shownName(r.model) ?? 'A product since removed'

/** Everything in a case, however deep. */
function inside(c: AssetView, seen = new Set<string>()): number {
  let n = 0
  for (const x of c.items) {
    if (seen.has(x.id)) continue
    seen.add(x.id)
    n += 1 + inside(x, seen)
  }
  return n
}

/** Whether what an answer reports is still only on this phone: the item's scan or report, or the count and what was reported of it. */
function answerWaiting(view: View, about: About | undefined): boolean {
  if (about === undefined) return false
  if (typeof about === 'string') return itemWaiting(view, about)
  return view.moves.countWaiting(about.projectId, about.modelId) || view.faults.ofJob(about.projectId).some((f) => f.pending && !f.assetId && f.modelId === about.modelId)
}

/** Whether anything a row counts is still only on this phone: a scan or report of one of its items, or a count of it and what was reported of that. */
const rowWaiting = (view: View, row: PickRow, projectId: string) =>
  [row.items, row.backItems, row.missingItems].some((items) => items.some((a) => itemWaiting(view, a.id))) || answerWaiting(view, { projectId, modelId: row.modelId })

/**
 * A scan or count, by its own id, so an Undo can name what it takes back: then neither counts as kit that went out or came back
 * (audit, 5 November 2026, finding 8), and the history keeps both.
 */
const record = (
  projectId: string,
  direction: Direction,
  what: { assetId: string; modelId: string } | { modelId: string; qty: number },
  { id = newId(), undoes, said }: { id?: string; undoes?: string; said?: MoveSaid } = {}
) => client.mutate('move.record', { id, projectId, direction, assetId: null, qty: 1, ...what, at: new Date().toISOString(), undoes: undoes ?? null, ...(said ? { said } : {}) })

export function PickScreen({ view, id }: { view: View; id: string }) {
  const job = view.jobs.jobs.find((j) => j.id === id)
  if (!job)
    return (
      <div className="app jobs warehouse pick">
        <Top view={view} up={{ steps: [JOBS] }} />
        <section className="card">
          <p className="empty">This job isn't on this device. It may still be on its way: check again once it says “Up to date”.</p>
        </section>
      </div>
    )
  return <Pick key={job.id} view={view} job={job} />
}

function Pick({ view, job }: { view: View; job: JobView }) {
  const today = useToday()
  const over = !!job.span && job.span.end < today
  const pick = view.moves.pickList(job.id)!
  // Coming back is there once something has gone out (ADR 0140, part 6): before that there's only the one way, going out. A job
  // whose days have begun has it too, whatever was scanned (ADR 0296): kit that left without a scan is checked back against the
  // job's kit, where before it wasn't on any list to check.
  const begun = !!job.span && job.span.start <= today
  const wentOut =
    pick.rows.some((r) => r.out > 0 || r.back > 0 || r.missing > 0 || r.stayed > 0) ||
    (begun && pick.need > 0) ||
    view.subhire.job(job.id).suppliers.some((s) => (s.order?.totals.out ?? 0) > 0)
  const [chosen, setMode] = useState<Direction>(over ? 'in' : 'out')
  const mode: Direction = wentOut ? chosen : 'out'
  const [camera, setCamera] = useState(false)
  const [typed, setTyped] = useState('')
  const [said, setSaid] = useState<Said>()
  // Scans that weren't recorded stay, said together, until someone dismisses them: the next scan doesn't wipe them.
  const [failed, setFailed] = useState<string[]>([])
  const field = useRef<HTMLInputElement>(null)
  // Sending kit out and back is stock's (audit finding 9): a role without it reads the list, and can still report damage or a loss.
  const access = useAccess()
  const mayMove = access.can('stock')
  // Kit the quote missed, put on by whoever picks it (Colly, 3 December 2026): those who may change a job's kit, while it's going out.
  const mayAdd = access.can('kit') && !STOPPED.includes(job.status)
  const dock = useUnderTop(mayMove)
  // On a phone, whoever sends kit out gets the pick bar in the foot (ADR 0272): Scan, the answer to the last scan with Undo, Add
  // kit and More. The scan box then keeps out of the way at the top until a number is typed by hand or the camera is on.
  const bar = usePhone() && mayMove
  const [typing, setTyping] = useState(false)
  const [cameraFailed, setCameraFailed] = useState(false)
  const [addAsked, setAddAsked] = useState(0)
  /** The answer (by its time) whose item damage is being reported from the bar. */
  const [damageAt, setDamageAt] = useState<number>()
  const printRef = useRef<() => void>(undefined)
  const say: Say = (tone, text, more) => setSaid({ tone, text, at: Date.now(), ...more })
  useWakeLock(mayMove)
  // A scanner's first read goes to the scan field (audit, 20 October 2026, finding 98).
  useScanKeys(mayMove)

  // A label or a maker's serial, read by the camera or typed by a scanner.
  // What's looked up before anything is recorded comes from the view on screen;
  // only the count after a scan is recorded needs the device's latest.
  const onCode = async (code: string) => {
    const w = view.warehouse
    const n = normaliseNumber(code)
    // An old tag from before Session Hire's labels works too (ADR 0026).
    const a = itemByCode(w, code)
    // A label from a run not stuck on anything yet says so; any other number is most likely a slip of the finger, as the Stock
    // search reads it (audit, 20 October 2026, finding 94).
    if (!a)
      return say(
        'warn',
        n && view.labels.runOf(n) ? `${n} isn't on anything yet. Put it on an item in the Stock tab first.` : `Nothing has the number ${n || code.trim()}. Check the label.`
      )
    const name = itemName(a)
    // Never stock, so nothing to scan out or back (audit finding 19).
    if (a.retiredReason === 'mistake') return say('warn', `${mistakeLabel(a)} Nothing was recorded.`)
    const was = view.moves.outOf(a.id)
    const other = was && was.projectId !== job.id ? (view.jobs.jobs.find((j) => j.id === was.projectId)?.name ?? 'another job') : undefined
    const notes: string[] = []
    if (a.status === 'retired') notes.push(`It's marked as ${a.retiredReason ? RETIRED_LABELS[a.retiredReason].toLowerCase() : 'retired'}.`)
    // Scanned, so it isn't missing any more; damaged, and it shouldn't go out.
    const fault = view.faults.stopping(a.id)
    const found = fault?.kind === 'missing'
    if (found) await act(() => closeFault(fault, 'found'))
    // Missing because the case it's kept in is: that case is marked found with it, as a sealed case is (ADR 0018), and saying
    // so offers the other answer, that it was taken out of that case (audit, 20 October 2026, finding 102).
    const holder = found && fault.assetId && fault.assetId !== a.id ? w.assets.get(fault.assetId) : undefined
    // Every answer from here is about the item scanned.
    const answer: Say = (tone, text, more) => say(tone, text, { ...more, about: a.id, row: a.modelId, ...(holder && fault ? { outOf: { item: a, holder, fault } } : {}) })
    if (holder) notes.push(`${holder.number || 'The case'}, the case it's kept in, was reported missing; it's marked found since this was in it.`)
    else if (found) notes.push("It was reported missing, so it's marked found.")
    else if (fault && mode === 'out') notes.push(`It's reported ${faultState(fault).toLowerCase()}${fault.note ? `: ${fault.note}` : ''}. Check it before it goes.`)
    // Damaged but fit to go out: it can go, and whoever picks it hears what's wrong, written for this moment (audit, 5 November 2026, finding 15).
    const usable = !fault && mode === 'out' ? usableFault(view.faults, a.id) : undefined
    if (usable) notes.push(`Reported damaged but fit to go${usable.note.trim() ? `: ${usable.note.trim()}` : ''}. Pick another if it matters for this job.`)
    // Failed or overdue its PAT or examination (ADR 0020): it shouldn't go.
    const check = mode === 'out' ? view.inspections.blocks(a.id) : undefined
    if (check) notes.push(`${dueText(check)}. Test it before it goes.`)

    if (mode === 'out') {
      if (was && !other) return answer(holder ? 'warn' : 'quiet', `${name} is already out with ${job.name}${was.inCase ? `, in ${was.inCase.number}` : ''}.`)
      const moved = newId()
      await act(() => record(job.id, 'out', { assetId: a.id, modelId: a.modelId }, { id: moved }))
      const row = client.view().moves.pickList(job.id)?.rows.find((r) => r.modelId === a.modelId)
      const contents = a.model?.isCase ? inside(a) : 0
      const withIt = contents ? `, with ${plural(contents, 'item')} in it` : ''
      let text = `${name} out${withIt}.`
      if (row && row.need > 0) text = row.out > row.need ? `${name} out${withIt}: ${row.out} out, and ${job.name} needs ${row.need}.` : `${name}: ${row.out} of ${row.need} out${withIt}.`
      if (other) notes.push(`It was out with ${other}; now it's out with ${job.name}.`)
      if (row && row.lines.length === 0 && !a.model?.isCase)
        // What to do about it is the buttons beside the answer, where there's one to add it; said in words where there isn't.
        notes.push(mayAdd ? `It isn't on the kit for ${job.name}.` : `It isn't on the kit for ${job.name}. Scan it back in if it isn't going.`)
      // Out with another job before: undoing puts it back out with that one, as it was.
      const undo: Undo = was
        ? { run: () => record(was.projectId, 'out', { assetId: a.id, modelId: a.modelId }, { undoes: moved }), said: `${name} is out with ${other} again, as it was.` }
        : { run: () => record(job.id, 'in', { assetId: a.id, modelId: a.modelId }, { undoes: moved }), said: `${name} isn't out: it's back in stock.` }
      const offKit = row && row.lines.length === 0 && !a.model?.isCase
      return answer(notes.length || (row && row.out > row.need && row.need > 0) ? 'warn' : 'ok', [text, ...notes].join(' '), { undo, add: offKit ? a.modelId : undefined })
    }

    if (!was) {
      // On the job's kit and never scanned out (ADR 0296): scanned as it comes back, it went with the job all the same.
      const due = pick.rows.find((r) => r.modelId === a.modelId)
      if (!due || due.unanswered === 0) return answer(found ? 'warn' : 'quiet', [`${name} isn't out, so there's nothing to bring back.`, ...notes].join(' '))
      const [went, came] = [newId(), newId()]
      await act(async () => {
        await record(job.id, 'out', { assetId: a.id, modelId: a.modelId }, { id: went, said: 'went' })
        await record(job.id, 'in', { assetId: a.id, modelId: a.modelId }, { id: came })
      })
      const undo: Undo = {
        run: async () => {
          await record(job.id, 'out', { assetId: a.id, modelId: a.modelId }, { undoes: came })
          await record(job.id, 'in', { assetId: a.id, modelId: a.modelId }, { undoes: went })
        },
        said: `${name} isn't recorded as out or back.`,
      }
      if (client.view().inspections.blocks(a.id)?.state === 'back') notes.push('It needs a function test before it goes out again.')
      return answer(notes.length ? 'warn' : 'ok', [`${name} back. It was never scanned out, so it's taken as gone with ${job.name}.`, ...notes].join(' '), { back: a, undo })
    }
    const moved = newId()
    await act(() => record(was.projectId, 'in', { assetId: a.id, modelId: a.modelId }, { id: moved }))
    const row = client.view().moves.pickList(job.id)?.rows.find((r) => r.modelId === a.modelId)
    let text = `${name} back.`
    if (!other && row) text = `${name} back: ${row.back} of ${row.back + row.out} back.`
    if (other) notes.push(`It went out with ${other}, not ${job.name}, so it's back from there.`)
    const undo: Undo = { run: () => record(was.projectId, 'out', { assetId: a.id, modelId: a.modelId }, { undoes: moved }), said: `${name} is out with ${other ?? job.name} again.` }
    const tone = notes.length ? 'warn' : 'ok'
    // Its product needs a function test after every job (ADR 0244): said, as what happens next, not as something wrong.
    if (client.view().inspections.blocks(a.id)?.state === 'back') notes.push("It needs a function test before it goes out again.")
    return answer(tone, [text, ...notes].join(' '), { back: a, undo })
  }

  const read = (code: string) => void onCode(code).catch((err: Error) => setFailed((f) => [...f, `${code.trim()}: ${err.message}`]))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const code = typed.trim()
    if (!code) return
    setTyped('')
    read(code)
  }

  const rows = pick.rows
  // Going out, the kit and anything out that isn't on it; coming back, whatever went out, and what's on the kit and was never
  // scanned or counted out (ADR 0296), so every line of the job's kit gets an answer.
  const inMode = mode === 'in' ? rows.filter((r) => r.out > 0 || r.back > 0 || r.missing > 0 || r.unanswered > 0 || r.stayed > 0) : rows.filter((r) => r.lines.length > 0 || r.out > 0)
  // Their part of it (ADR 0072): a head of department starts on their own department's kit, and the choice is kept on the phone.
  const parts = DEPARTMENTS.filter((d) => inMode.some((r) => departmentOfRow(r) === d))
  const me = access.personId ? view.crew.people.find((p) => p.id === access.personId) : undefined
  const mine = me?.department ? kitOf(me.department) : undefined
  const [prefs, setPrefs] = usePickPrefs()
  const wanted = prefs.part ?? mine ?? 'all'
  const part: Department | 'all' = parts.length > 1 && wanted !== 'all' && parts.includes(wanted) ? wanted : 'all'
  // The switcher scrolls sideways on a narrow phone: the edge with more past it fades, as every Views row's does (more.tsx).
  const partsRow = useRef<HTMLDivElement>(null)
  useMoreEdges(partsRow, parts.length)
  const shown = part === 'all' ? inMode : inMode.filter((r) => departmentOfRow(r) === part)
  const byPlace = mode === 'out' && prefs.order === 'place'
  const total = totalLine(pick, shown, mode, part)
  // The whole list out, or all of it back, while this screen is open: sparks from the line that says so (ADR 0229). The whole
  // job's kit out is the big one; a department's part, or everything back, a small one.
  useCelebrateWhen(total.done, '.pick .pick-total', `${job.id}:${mode}:${part}`, mode === 'out' && part === 'all' ? 'big' : 'small')
  // Picking under way, the list opens on the first thing still to pick (ADR 0140, part 6), marked, in the middle of the screen so
  // the scan box docked above doesn't cover it; a list not started opens at its top, where Before you start is.
  useEffect(() => {
    if (mode !== 'out') return
    const done = shown.filter((r) => rowDone(r, 'out')).length
    if (!done || done === shown.length) return
    const first = document.querySelector<HTMLElement>('.pick-list .pick-row:not(.done)')
    if (first) glideTo(first, { block: 'center', mark: first })
  }, [])

  const reportingDamage = !!said?.back && mode === 'in' && damageAt === said.at
  const boxOut = camera || typing || reportingDamage
  // The bar's presses bring the page to the box at the top, where the camera, the field or the damage form has opened.
  // On a phone's browser the camera is a band held under the top bar (ADR 0273), as the phone apps hold theirs at the top of the
  // screen: the list moves under it, and nothing has to be scrolled to. The apps' own band needs no box in the page at all.
  const band = bar && camera && !reportingDamage && !inApp()
  const hidden = bar && (camera && inApp() ? !typing && !reportingDamage : !boxOut)
  useEffect(() => {
    if (!bar || !boxOut || !dock.current) return
    if (typing && !reportingDamage) field.current?.focus({ preventScroll: band })
    if (band || hidden || (typing && !camera && !reportingDamage)) return
    glideTo(dock.current)
  }, [bar, camera, typing, reportingDamage])
  // The band opens down from the top bar and closes back into it (ADR 0276), and the page keeps clear of it.
  const shut = useScanBand(band, dock)
  const shutting = shut.shutting && hidden
  // The list follows the scan: the row the scanned item counts on comes into view, only as far as it takes, marked, and its
  // count shows for a moment that it took. A row that has just folded away under what's done is left there.
  useEffect(() => {
    if (!said?.row) return
    const frame = requestAnimationFrame(() => {
      const row = [...document.querySelectorAll<HTMLElement>('.pick-list .pick-row')].find((r) => r.dataset.model === said.row)
      if (!row || !row.getClientRects().length) return
      glideTo(row, { block: 'nearest', mark: row })
      const count = row.querySelector<HTMLElement>('.count')
      if (!count) return
      count.classList.remove('ticked')
      void count.offsetWidth
      count.classList.add('ticked')
    })
    return () => cancelAnimationFrame(frame)
  }, [said?.at])
  // Scanned out though the kit hasn't got it: the answer offers to put it on, beside its Undo, for as long as that's still so.
  const offKit = said?.add && mode === 'out' && mayAdd ? pick.rows.find((r) => r.modelId === said.add && r.lines.length === 0 && r.out > 0) : undefined
  const answer = said && (
    <div className="said-row">
      {/* While what it says is still only on this phone, the answer says so too (UX sweep, 6 November 2026, move 3). */}
      <div className={`said ${said.tone}`}>
        <p key={said.at} role="status" aria-label="Last scan">
          {said.text}
        </p>
        <Pending pending={answerWaiting(view, said.about)} />
      </div>
      {/* In the bar, damage to the item just back is one press beside Undo; its form opens in the box at the top. */}
      {bar && said.back && mode === 'in' && !reportingDamage && (
        <button type="button" onClick={() => setDamageAt(said.at)}>
          Report damage<span className="sr-only"> to {said.back.number || 'it'}</span>
        </button>
      )}
      {offKit && <AddToKit row={offKit} job={job} say={say} />}
      {said.undo && <UndoButton undo={said.undo} about={said.about} say={say} />}
      {said.outOf && <NotInCase key={`out-of-${said.at}`} {...said.outOf} say={say} />}
    </div>
  )
  const scansFailed = failed.length > 0 && (
    <div className="alert scan-failed" role="alert">
      <p>{failed.length === 1 ? "1 scan wasn't recorded. Scan it again:" : `${failed.length} scans weren't recorded. Scan them again:`}</p>
      <ul>
        {failed.map((f, i) => (
          <li key={i}>{f}</li>
        ))}
      </ul>
      <button type="button" onClick={() => setFailed([])}>
        Dismiss
      </button>
    </div>
  )
  const switchCamera = () => {
    if (!camera) primeSound()
    setCamera(!camera)
  }
  // The camera couldn't be turned on: its message says to type the number in the field above, so under the bar the number box
  // comes out over it with the cursor in it, as More's Type a number brings it, where it otherwise waits out of sight (audit,
  // 1 January 2027).
  const cameraProblem = (failed: boolean) => {
    setCameraFailed(failed)
    if (failed && bar) setTyping(true)
  }

  return (
    <div className="app jobs warehouse pick" data-bar={bar ? '' : undefined}>
      {/* The job's name heads its pick list, as it heads the job and its quote (Move 11 of the sweep of 6 November 2026). */}
      <Top
        view={view}
        up={{ steps: [JOBS, { href: `#jobs/${job.id}`, label: job.name }], here: 'Pick list' }}
        heading={job.name}
        // The count is the card's below, said once: the head keeps only the stage and when (review of 11 November 2026, finding 15).
        badge={job.status === 'confirmed' && !job.pending ? <JobPosition job={job} view={view} compact /> : <JobStatusPill status={job.status} pending={job.pending} />}
        sub={
          <p>
            Pick list · {job.span ? spanLabel(job.span) : 'No dates yet'}
            {holdOf(job.status) !== 'held' && ` · ${STATUS_LABELS[job.status]}, not confirmed, but its kit can still go out.`}
          </p>
        }
      />

      <section className="card" aria-label="Scanning">
        {/* On a phone the way is said in the bar, on its Scan, and changed from its More. */}
        {wentOut && !bar && (
          <div className="filters" role="group" aria-label="Going out or coming back">
            <button type="button" aria-pressed={mode === 'out'} onClick={() => setMode('out')}>
              Going out
            </button>
            <button type="button" aria-pressed={mode === 'in'} onClick={() => setMode('in')}>
              Coming back
            </button>
          </div>
        )}
        <p className={`pick-total${total.done ? ' done' : ''}`}>{total.text}</p>
        {mode === 'in' && <LoadOutSaid view={view} job={job} pick={pick} />}
        {mode === 'in' && <FinishCheckBack view={view} job={job} pick={pick} over={over} />}
        {mode === 'out' && <VansLoaded view={view} job={job} pick={pick} />}
        {mode === 'out' && <Brief view={view} job={job} today={today} short={bar} />}
        {!mayMove && <p className="hint">{NOT_YOURS.scanning}</p>}
        <ClockOff view={view} />
        {/* The job page's dock, in the floor's words (Move 8 of the sweep of 6 November 2026): in the foot on a phone. */}
        {bar ? (
          <PageAction>
            <PickBar
              mode={mode}
              pick={pick}
              // On its days with kit still to go, it's due out, as the job's own Next says it (ADR 0140, part 6).
              due={job.span && job.span.start <= today ? (job.span.start === today ? 'Due out today' : `Due out since ${dayLabel(job.span.start)}`) : undefined}
              camera={camera}
              cameraFailed={cameraFailed}
              onScan={switchCamera}
              onAdd={mode === 'out' && mayAdd ? () => setAddAsked((n) => n + 1) : undefined}
              more={[
                // The box stays out until it is put away: closing it when the field lost focus moved the list under the finger that was
                // on its way to a row.
                { key: 'type', label: typing ? 'Put the number box away' : 'Type a number', onChoose: () => setTyping(!typing) },
                inMode.length > 0 && { key: 'print', label: mode === 'out' ? 'Print to pick by hand' : 'Print to check back by hand', onChoose: () => printRef.current?.() },
                mode === 'out' &&
                  rows.length > 0 && { key: 'order', label: byPlace ? 'List by department' : "List by where it's kept", onChoose: () => setPrefs({ order: byPlace ? 'department' : 'place' }) },
                wentOut && { key: 'way', label: mode === 'out' ? 'Coming back' : 'Going out', onChoose: () => setMode(mode === 'out' ? 'in' : 'out') },
                { key: 'job', label: 'Open the job', onChoose: () => (location.hash = `#jobs/${encodeURIComponent(job.id)}`) },
              ]}
            >
              {scansFailed}
              {answer}
            </PickBar>
          </PageAction>
        ) : (
          <PageAction>
            <PickDock job={job} view={view} />
          </PageAction>
        )}
      </section>

      {/* The scan box stays under the top bar while the list scrolls (audit, 20 October 2026, finding 5), as Jobs' week headings
          do; not while the camera is on, which would cover the list. */}
      {mayMove && (
        <section className={`card scan-dock${bar ? (shutting ? ` ${shut.className}` : hidden ? ' away' : band ? ` ${shut.className} band${typing ? ' typing' : ''}` : '') : camera ? '' : ' docked'}`} aria-label="Scan" ref={dock}>
          <form className="scan-row" onSubmit={submit}>
            <SearchField
              ref={field}
              type="search"
              enterKeyHint="go"
              autoComplete="off"
              // An example that fits at phone width, where a sentence was cut short (audit, 20 October 2026, finding 95).
              placeholder={CODE_EXAMPLE}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              // Under the bar the box comes out for a number typed by hand, and goes again when the field is left empty; a scanner's
              // read (scanKeys.ts, which marks the field) is taken where the box is, out of sight.
              onFocus={(e) => bar && e.target.inputMode !== 'none' && setTyping(true)}
              
              aria-label="Number or serial"
            />
            {/* With a number typed, the button enters it, as the Enter key does (user flows of 13 November 2026, finding 9): typing one and
                pressing Scan opened the camera and left the number unread. With the box empty it's the camera's switch, which on a
                phone is the bar's. */}
            {typed.trim() ? (
              <button type="submit">Enter</button>
            ) : (
              !bar && (
                <button type="button" aria-pressed={camera} onClick={switchCamera}>
                  Scan
                </button>
              )
            )}
          </form>
          {camera && <CameraScanner onRead={read} onStop={() => setCamera(false)} small onProblem={cameraProblem} />}
          {shutting && <BandShut />}
          {!bar && answer}
          {!bar && scansFailed}
          {reportingDamage && said?.back && (
            <ReportFault
              kind="damaged"
              asset={said.back}
              model={said.back.model}
              projectId={job.id}
              onDone={() => setDamageAt(undefined)}
              onReported={({ usable }) => say('warn', damagedText(said.back!.number || itemName(said.back!), usable), { about: said.back!.id })}
            />
          )}
          {!bar && said?.back && mode === 'in' && <DamageTo key={`damage-${said.at}`} a={said.back} job={job} say={say} />}
        </section>
      )}

      <section className="card pick-list" aria-label="Kit">
        <h2>{mode === 'out' ? 'Kit to go out' : 'Kit coming back'}</h2>
        {/* Whose kit, as the app's Views buttons, each saying how much of it is left (ADR 0275): one press, where the choice in a
            list was two and hid the counts until it was opened. */}
        {parts.length > 1 && rows.length > 0 && (
          <div className="views pick-parts more-edges" role="group" aria-label="Whose kit" ref={partsRow}>
            {(['all', ...parts] as const).map((d) => {
              const left = inMode.filter((r) => (d === 'all' || departmentOfRow(r) === d) && !rowDone(r, mode)).length
              return (
                <button key={d} type="button" aria-pressed={part === d} onClick={() => setPrefs({ part: d })}>
                  {d === 'all' ? 'All' : DEPARTMENT_LABELS[d]}
                  <span className="views-count">
                    {' '}
                    {left ? left.toLocaleString('en-IE') : 'done'}
                    {left > 0 && <span className="sr-only"> left</span>}
                  </span>
                </button>
              )
            })}
          </div>
        )}
        {/* The order to walk it in. On a phone it's under the bar's More, with the other things chosen once a pick. */}
        {!bar && mode === 'out' && rows.length > 0 && (
          <label className="show-by">
            Order
            <select value={byPlace ? 'place' : 'department'} onChange={(e) => setPrefs({ order: e.target.value === 'place' ? 'place' : 'department' })}>
              <option value="department">By department</option>
              <option value="place">By where it's kept</option>
            </select>
          </label>
        )}
        {/* On paper, for picking or checking back by hand (Colly, 24 November 2026): what's shown, in the order shown. */}
        {inMode.length > 0 && <PrintPickList view={view} job={job} pick={pick} rows={shown} mode={mode} part={part} byPlace={byPlace} today={today} pressRef={bar ? printRef : undefined} />}
        {rows.length === 0 && (
          <Empty>
            Add the job's kit on <a href={`#jobs/${job.id}/kit`}>its page</a>.
          </Empty>
        )}
        {mode === 'in' && rows.length > 0 && inMode.length === 0 && <Empty>Kit shows here once it has gone out with this job.</Empty>}
        {(() => {
          const row = (r: PickRow) => <Row key={r.modelId} view={view} row={r} job={job} mode={mode} say={say} mayMove={mayMove} mayAdd={mayAdd} />
          // What's done folds under one line, which says when anything in it is still only on this phone.
          const doneLine = (done: PickRow[], of: number) => (
            <summary>
              {done.length === of ? `All ${done.length.toLocaleString('en-IE')} done` : `${done.length.toLocaleString('en-IE')} done`}
              <Pending pending={done.some((r) => rowWaiting(view, r, job.id))} />
            </summary>
          )
          if (byPlace) {
            // A walk round the warehouse: what's left, under the place most of it is kept; what's done, folded at the end.
            const done = shown.filter((r) => rowDone(r, mode))
            return (
              <>
                {walk(shown.filter((r) => !rowDone(r, mode))).map(([where, here]) => (
                  <div className="kit-group" key={where}>
                    <h3 className="group">{where}</h3>
                    {here.map(row)}
                  </div>
                ))}
                {done.length > 0 && (
                  <details className="pick-done">
                    {doneLine(done, shown.length)}
                    {done.map(row)}
                  </details>
                )}
              </>
            )
          }
          const byDepartment = new Map<Department | 'extra', PickRow[]>()
          for (const r of shown) {
            const d = r.lines.length === 0 ? 'extra' : departmentOfRow(r)
            byDepartment.set(d, [...(byDepartment.get(d) ?? []), r])
          }
          const groups: [Department | 'extra', string][] = [...DEPARTMENTS.map((d) => [d, DEPARTMENT_LABELS[d]] as [Department, string]), ['extra', 'Not on the kit']]
          return groups
            .filter(([d]) => byDepartment.has(d))
            .map(([d, label]) => {
              const here = byDepartment.get(d)!
              // What's still to do first, and what's done folded under it (audit, 20 October 2026, finding 5).
              const done = here.filter((r) => rowDone(r, mode))
              return (
                <div className="kit-group" key={d}>
                  <h3 className="group">{label}</h3>
                  {here.filter((r) => !rowDone(r, mode)).map(row)}
                  {done.length > 0 && (
                    <details className="pick-done">
                      {doneLine(done, here.length)}
                      {done.map(row)}
                    </details>
                  )}
                </div>
              )
            })
        })()}
        {/* A supplier's kit, booked in at our warehouse, goes out with ours and comes back with it (ADR 0255). */}
        <HiredIn view={view} jobId={job.id} mode={mode} say={say} mayMove={mayMove} />
        {mode === 'out' && mayAdd && (
          <Fold label="Add kit" className="pick-add" opened={addAsked || undefined}>
            <AddKit job={job} view={view} lines={view.kit.byJob.get(job.id) ?? []} atPick />
          </Fold>
        )}
      </section>
    </div>
  )
}

/**
 * The phone's pick bar (ADR 0272): Next, on a job's pick list, for whoever sends its kit out. Over the buttons, the answer to the
 * last scan or count with its Undo, or with nothing answered yet which way the kit is going and how far along. Then Scan, the one
 * filled button, which says the way too (Scan out, Scan back) and stops the camera while it's on; Add kit while it's going out;
 * and More for what's rare. A thin line along its top edge is how much of the job is out, or back.
 */
function PickBar({
  mode,
  pick,
  due,
  camera,
  cameraFailed,
  onScan,
  onAdd,
  more,
  children,
}: {
  mode: Direction
  pick: PickList
  due?: string
  camera: boolean
  cameraFailed?: boolean
  onScan: () => void
  onAdd?: () => void
  more: Parameters<typeof More>[0]['items']
  /** What wasn't recorded, and the answer to the last scan. */
  children?: ReactNode
}) {
  const n = (x: number) => x.toLocaleString('en-IE')
  const went = pick.back + pick.stillOut + pick.missing
  const [part, figure] =
    mode === 'out'
      ? pick.need
        ? [Math.min(1, pick.out / pick.need), pick.out >= pick.need ? `All ${n(pick.need)} out: ready to load` : `${n(pick.out)} of ${n(pick.need)} out`]
        : [0, 'Nothing on the kit yet']
      : went || pick.unanswered
        ? [
            pick.back / (went + pick.unanswered),
            pick.stillOut || pick.missing || pick.unanswered
              ? [`${n(pick.back)} back`, pick.stillOut ? `${n(pick.stillOut)} still out` : '', pick.unanswered ? `${n(pick.unanswered)} never scanned out` : ''].filter(Boolean).join(', ')
              : `All ${n(pick.back)} back`,
          ]
        : [0, 'Nothing has gone out yet']
  return (
    <ScanBar
      className="pick-bar"
      scanLabel={mode === 'out' ? 'Scan out' : 'Scan back'}
      camera={camera}
      cameraFailed={cameraFailed}
      onScan={onScan}
      line={part}
      state={
        <>
          <span className="way">{mode === 'out' ? (due && pick.out < pick.need ? due : 'Going out') : 'Coming back'}</span>
          <b>{figure}</b>
        </>
      }
      actions={
        onAdd && (
          <button type="button" onClick={onAdd}>
            <Icon name="add" />
            <span>Add kit</span>
          </button>
        )
      }
      more={more}
    >
      {children}
    </ScanBar>
  )
}

const PREFS = 'sh.pick'
interface Prefs {
  /** Whose kit: a department, or all of it. */
  part?: Department | 'all'
  /** Going out, the list by department (the kit's own order) or by where it's kept. */
  order?: 'department' | 'place'
}

/** How this phone last read pick lists (ADR 0072): kept for every job, as the person picking is the same from job to job. */
function usePickPrefs(): [Prefs, (change: Prefs) => void] {
  const [prefs, setPrefs] = useState<Prefs>(() => {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS) ?? 'null') as Prefs | null
      return {
        ...(p?.part && (p.part === 'all' || (DEPARTMENTS as readonly string[]).includes(p.part)) ? { part: p.part } : {}),
        ...(p?.order === 'place' || p?.order === 'department' ? { order: p.order } : {}),
      }
    } catch {
      // Nothing kept, or storage is blocked: start from who they are.
      return {}
    }
  })
  const change = (c: Prefs) => {
    const next = { ...prefs, ...c }
    setPrefs(next)
    try {
      localStorage.setItem(PREFS, JSON.stringify(next))
    } catch {
      // Private browsing can refuse storage; the choice lasts this visit.
    }
  }
  return [prefs, change]
}

/** The line under the title: how far along, for the part shown and, when that's one department, for the whole job. */
function totalLine(pick: PickList, shown: PickRow[], mode: Direction, part: Department | 'all'): { text: string; done: boolean } {
  const n = (x: number) => x.toLocaleString('en-IE')
  if (mode === 'out') {
    if (!pick.need) return { text: 'Nothing on the kit to go out yet.', done: false }
    // What went out that isn't on the kit (the contents of its cases, or added on the day) is said beside it, so going out and
    // coming back count the same things (user flows of 13 November 2026, finding 10): coming back counts all of it.
    const extra = pick.stillOut + pick.back + pick.missing - pick.rows.filter((r) => r.lines.length > 0).reduce((t, r) => t + r.out + r.back + r.missing, 0)
    const more = extra > 0 ? ` ${n(extra)} more went with ${extra === 1 ? 'it' : 'them'}, in cases or added.` : ''
    const whole = pick.out >= pick.need ? `All ${n(pick.need)} out: ready to load.${more}` : `${n(pick.out)} of ${n(pick.need)} out${more ? `.${more}` : ''}`
    if (part === 'all') return { text: whole, done: pick.out >= pick.need }
    const kit = shown.filter((r) => r.lines.length > 0)
    const need = kit.reduce((t, r) => t + r.need, 0)
    const out = kit.reduce((t, r) => t + Math.min(r.out, r.need), 0)
    const mine = out >= need ? `${DEPARTMENT_LABELS[part]}: all ${n(need)} out` : `${DEPARTMENT_LABELS[part]}: ${n(out)} of ${n(need)} out`
    return { text: pick.out >= pick.need ? `${mine}. ${whole}` : `${mine} · ${n(pick.out)} of ${n(pick.need)} in all`, done: out >= need }
  }
  const sum = (rows: PickRow[]) =>
    rows.reduce((t, r) => ({ back: t.back + r.back, out: t.out + r.out, missing: t.missing + r.missing, unanswered: t.unanswered + r.unanswered }), { back: 0, out: 0, missing: 0, unanswered: 0 })
  const t = part === 'all' ? { back: pick.back, out: pick.stillOut, missing: pick.missing, unanswered: pick.unanswered } : sum(shown)
  if (!t.back && !t.out && !t.missing && !t.unanswered) return { text: 'Nothing has gone out yet.', done: false }
  // What's on the kit and was never counted out is said with the rest (ADR 0296): it's still to check.
  const text = `${n(t.back)} back, ${n(t.out)} still out${t.missing ? `, ${n(t.missing)} missing` : ''}${t.unanswered ? `, ${n(t.unanswered)} never scanned out` : ''}`
  return { text: part === 'all' ? text : `${DEPARTMENT_LABELS[part]}: ${text}`, done: t.out === 0 && t.missing === 0 && t.unanswered === 0 }
}

/**
 * What the person picking needs before they start, when they didn't plan
 * it (ADR 0072): when the kit is first needed and where, and the vans it
 * goes in. The kit's own notes are on its rows.
 */
function Brief({ view, job, today, short }: { view: View; job: JobView; today: string; short?: boolean }) {
  // On a phone the brief is its first line, when and where, with the rest a press away (ADR 0275): it's read once, before
  // starting, and stood between the count and the first thing to pick every time after.
  const [all, setAll] = useState(false)
  const next = job.phases.find((p) => p.end >= today)
  if (!next) return null
  const days = daysBetween(today, next.start)
  const when = next.start < today ? 'On now' : days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days.toLocaleString('en-IE')} days`
  // Each van and driver once, with the phases it's booked for: one van for the load in and the load out was said twice (audit,
  // 5 November 2026, finding 92).
  const vans = new Map<string, { said: string; phases: string[] }>()
  for (const b of view.vehicles.ofJob(job.id).filter((b) => b.end >= today)) {
    const said = `${b.vehicle ? vehicleName(b.vehicle) : 'a vehicle since removed'}${b.driver ? `, ${b.driver.name} driving` : ''}`
    const van = vans.get(said) ?? { said, phases: [] }
    if (b.phase && !van.phases.includes(b.phase.name)) van.phases.push(b.phase.name)
    vans.set(said, van)
  }
  const hire = hireHandover(job)
  const where = oneLine(job.hire?.address)
  const who = job.client?.contacts[0]
  // What it all weighs, against the vans still to go (ADR 0251, step 3): the warehouse loads the van from this screen.
  const load = jobLoad(view, job.id)
  const runs = load && load.kg > 0 ? jobVanRuns(view, job.id, today) : []
  const run = worstRun(runs)
  const named = run && load ? runNamed(run, runs, load, today) : undefined
  const loadWords = load && (
    <>
      <b>Load</b>: {load.kg > 0 ? `${loadKg(load).replace(/^At least/, 'at least')}` : 'no weights on the stock list yet'}
      {load.missing > 0 && load.kg > 0 ? `, ${plural(load.missing, 'thing')} not weighed` : ''}
      {run && run.fit.kind !== 'unknown'
        ? run.fit.kind === 'over'
          ? `. ${vanFitWords(run.fit, run.load, named)}`
          : `, ${kgWords(run.fit.byKg)} under the payload${named ? ` on ${named.days}${named.travels ? `, when ${named.travels} travels` : ''}` : ''}`
        : ''}
    </>
  )
  return (
    <ul className="pick-brief" aria-label="Before you start" data-short={short && !all ? '' : undefined}>
      {hire && job.span ? (
        // A dry hire says how it's handed over, to whom and when it's due back (user flows of 24 November 2026, gap 2): the
        // job's page said it, and the pick list, which is what the warehouse has open, did not.
        <>
          <li>
            <b>{job.span.start < today ? 'Went' : when}</b>: {hire.out}, {dayLabel(job.span.start)}
            {hire.delivered ? (
              where && (
                <>
                  {' '}
                  to {where}{' '}
                  <a className="muted" href={mapLink({ name: '', address: where, pin: job.hire?.pin ?? null })} target="_blank" rel="noreferrer">
                    (map)
                  </a>
                </>
              )
            ) : (
              <>
                {job.client && ` · ${job.client.name}`}
                {who && `, ${who.name}`}
                {who?.phone && (
                  <>
                    {' '}
                    <a href={telHref(who.phone)}>{who.phone}</a>
                  </>
                )}
              </>
            )}
          </li>
          <li>
            <b>Due back</b>: {hire.back}, {dayLabel(job.span.end)}
          </li>
        </>
      ) : (
        <li>
          <b>{when}</b>: {next.name}, {dayLabel(next.start)}
          {next.venue && ` at ${next.venue.name}`}
        </li>
      )}
      {vans.size > 0 && (
        <li>
          <b>Going in</b>:{' '}
          {[...vans.values()].map((v) => (vans.size > 1 && v.phases.length ? `${v.said} (${v.phases.join(', ')})` : v.said)).join('; ')}
        </li>
      )}
      {load && <li>{loadWords}</li>}
      {short && (!!hire || vans.size > 0 || !!load) && (
        <li className="brief-more">
          <span>
            <button type="button" className="link" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? 'Less' : `More: ${[hire && 'due back', vans.size > 0 && 'vans', load && 'load'].filter(Boolean).join(', ')}`}
            </button>
          </span>
        </li>
      )}
    </ul>
  )
}

/** Keeps the phone's screen on while kit is being picked, so it isn't unlocked again with gloves on between scans. */
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on) return
    const lock = (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock
    let held: { release(): Promise<void> } | undefined
    let sleep: (() => void) | undefined
    let gone = false
    const take = () => {
      if (!lock || document.visibilityState !== 'visible') return
      // Refused (low battery, or a browser that asks): the screen sleeps as it always did.
      lock.request('screen').then((l) => (gone ? void l.release() : (held = l)), () => undefined)
    }
    // Inside the iPhone or Android app the app keeps the screen on itself (Android's web view can't); a browser is asked.
    void keepScreenOn().then((off) => {
      if (off) return gone ? off() : void (sleep = off)
      if (gone || !lock) return
      // The lock goes when the page is hidden; take it again on coming back.
      document.addEventListener('visibilitychange', take)
      take()
    })
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', take)
      void held?.release().catch(() => undefined)
      sleep?.()
    }
  }, [on])
}

/** Takes back the last scan or count, by recording the opposite: what was recorded stays in the history. */
/**
 * The numbers scanned out for a row. More than two fold to one line, how many and which, opened for each one's Not going
 * (ADR 0275): twenty scanned speakers were ten lines of numbers between one row's count and the next row.
 */
function Scanned({ fold, numbers, pending, children }: { fold: boolean; numbers: string[]; pending: boolean; children: ReactNode }) {
  if (!fold) return <>{children}</>
  return (
    <details className="scanned">
      <summary>
        <b>{numbers.length.toLocaleString('en-IE')} scanned</b> <span className="scanned-which">{numbers.join(', ')}</span>
        <Pending pending={pending} />
      </summary>
      {children}
    </details>
  )
}

/**
 * Puts kit that went out without being on the job's kit onto it, as many as are out, for the whole job, marked as added at
 * the pick list so the office sees it (Colly, 3 December 2026). Its answer has an Undo, which takes the line off again.
 */
function putOnKit(job: JobView, row: PickRow, say: Say) {
  const id = newId()
  const name = rowName(row)
  return {
    run: () => client.mutate('kit.add', { id, projectId: job.id, phaseId: null, modelId: row.modelId, qty: Math.min(MAX_QTY, row.out), subhireQty: 0, supplier: '', notes: ADDED_AT_PICK }),
    said: () =>
      say('ok', `${row.out.toLocaleString('en-IE')} × ${name} on the kit for ${job.name} now.`, {
        row: row.modelId,
        undo: { run: () => client.mutate('kit.remove', { id }), said: `${name} is off the kit for ${job.name} again.` },
      }),
  }
}

/** "Add to the kit", beside the answer to a scan of something the kit hasn't got. */
function AddToKit({ row, job, say }: { row: PickRow; job: JobView; say: Say }) {
  const { run, error } = useAct()
  return (
    <>
      <button
        type="button"
        onClick={() => {
          const put = putOnKit(job, row, say)
          void run(put.run).then((ok) => ok && put.said())
        }}
      >
        Add to the kit
      </button>
      <Refusal error={error} />
    </>
  )
}

function UndoButton({ undo, about, say }: { undo: Undo; about: About | undefined; say: Say }) {
  const { run, error } = useAct()
  return (
    <>
      <button type="button" className="undo" onClick={() => void run(undo.run).then((ok) => ok && say('quiet', `Undone: ${undo.said}`, { about }))}>
        Undo
      </button>
      <Refusal error={error} />
    </>
  )
}

/**
 * The item scanned was in a case reported missing, so the case was marked found with it; this says it had been taken out of
 * the case instead (audit, 20 October 2026, finding 102): it comes out of the case, and the case is reported missing again,
 * with the same note.
 */
function NotInCase({ item, holder, fault, say }: OutOfCase & { say: Say }) {
  const { run, error } = useAct()
  const number = holder.number || 'the case'
  const separate = async () => {
    await client.mutate('asset.move', { id: item.id, placeId: null, caseId: null })
    await reportFault({ kind: 'missing', assetId: holder.id, modelId: holder.modelId, qty: 1, projectId: fault.projectId, usable: false, note: fault.note })
  }
  return (
    <>
      <button
        type="button"
        onClick={() => void run(separate).then((ok) => ok && say('warn', `${item.number || 'It'} is out of ${number}, and ${number} is reported missing again.`, { about: item.id }))}
      >
        It's not in {number} any more
      </button>
      <Refusal error={error} />
    </>
  )
}

/**
 * Coming back: report damage to an item. Under the scan line, to the item just scanned: once it's reported, the scan line says
 * so and the button goes (audit, 20 October 2026, finding 42). Beside an item's row, which names it, it says only what it does.
 */
function DamageTo({ a, job, say, beside = false }: { a: AssetView; job: JobView; say: Say; beside?: boolean }) {
  const [open, setOpen] = useState(false)
  if (!open) {
    const button = (
      <button type="button" onClick={() => setOpen(true)}>
        Report damage{beside ? <span className="sr-only"> to {a.number || 'it'}</span> : ` to ${a.number || 'it'}`}
      </button>
    )
    return beside ? button : <div className="actions">{button}</div>
  }
  return (
    <ReportFault
      kind="damaged"
      asset={a}
      model={a.model}
      projectId={job.id}
      onDone={() => setOpen(false)}
      onReported={({ usable }) => say('warn', damagedText(a.number || itemName(a), usable), { about: a.id })}
    />
  )
}

/** "SH-000013 reported damaged: can't go out until it's fixed." */
const damagedText = (what: string, usable: boolean, many = false) =>
  `${what} reported damaged: ${usable ? `${many ? 'they' : 'it'} can still go out.` : `can't go out until ${many ? "they're" : "it's"} fixed.`}`

/** What a scan or a tap on the list did, said in the scan line at the top, where the eye already goes. */
type Say = (tone: Tone, text: string, more?: { back?: AssetView; undo?: Undo; outOf?: OutOfCase; about?: About; row?: string; add?: string }) => void

/** Coming back, a row's count: "3 back, 2 still out, 1 missing, 4 never scanned out", "All 6 back", or "Didn't go". */
function backWords(row: PickRow): string {
  const n = (x: number) => x.toLocaleString('en-IE')
  const open = [row.out ? `${n(row.out)} still out` : '', row.missing ? `${n(row.missing)} missing` : '', row.unanswered ? `${n(row.unanswered)} never scanned out` : ''].filter(Boolean)
  const stayed = row.stayed ? `${n(row.stayed)} didn't go` : ''
  if (open.length) return [row.back ? `${n(row.back)} back` : '', ...open, stayed].filter(Boolean).join(', ')
  if (!row.back) return row.stayed ? (row.stayed >= row.need ? "Didn't go" : stayed) : 'Nothing out'
  return [`All ${n(row.back)} back`, stayed].filter(Boolean).join(', ')
}

function Row({ view, row, job, mode, say, mayMove, mayAdd }: { view: View; row: PickRow; job: JobView; mode: Direction; say: Say; mayMove: boolean; mayAdd: boolean }) {
  const name = rowName(row)
  const today = useToday()
  const extra = row.lines.length === 0
  const missing = row.missing ? `, ${row.missing} missing` : ''
  const count =
    mode === 'out'
      ? extra
        ? `${row.out} out`
        : `${row.out} of ${row.need} out`
      : backWords(row)
  const done = rowDone(row, mode)
  const [damage, setDamage] = useState(false)
  const { run, error } = useAct()
  // Coming back, a count only where something counted went out (audit, 5 November 2026, finding 92).
  // Going out, kit not in the stock list yet is counted out too: until the first stock count much of it isn't labelled or
  // counted, and a pick list that can't take it off the shelf doesn't work (Colly, Kormac, 2 December 2026).
  // Kit hired in over several shows (ADR 0258) is ours for its days: it goes out with ours, counted, as it has their labels.
  const span = job.span
  const theirs = span ? (view.kit.hiredIn.get(row.modelId) ?? []).filter((h) => h.start <= span.end && h.end >= span.start) : []
  const countable =
    mode === 'in'
      ? row.counted > 0 || row.countedBack > 0
      : row.model?.tracking === 'bulk' ||
        (row.model?.countedTotal ?? 0) > 0 ||
        row.counted > 0 ||
        row.countedBack > 0 ||
        theirs.length > 0 ||
        (!extra && notInStockList(row))
  const lostCounted = view.faults.ofModel(row.modelId).reduce((t, f) => t + (f.open && f.kind === 'missing' && !f.assetId && !f.projectId ? f.qty : 0), 0)
  const { split: lines, notes: allNotes } = rowSplitAndNotes(row)
  // Kit put on at the pick list is tagged as that, with why, and can come off again here while the list is going out (Colly,
  // 10 December 2026): before, only the office could take it off, on the job's page.
  const atPick = row.lines.filter((l) => l.notes.trim().startsWith(ADDED_AT_PICK))
  const notes = allNotes.filter((n) => !n.includes(ADDED_AT_PICK))
  const takeOff = () => {
    // With no other line for it, what was scanned out for it isn't going either: each number goes back in stock, as Not going
    // does. What was counted out stays on the row to be counted back, since a count has no one scan to take back.
    const sendBack = atPick.length === row.lines.length && mayMove ? row.items.filter((a) => !client.view().moves.outOf(a.id)?.inCase) : []
    const back = sendBack.map((a) => ({ a, moved: newId(), undoes: client.view().moves.outOf(a.id)?.projectId === job.id ? client.view().moves.outOf(a.id)?.moveId : undefined }))
    const left = atPick.length === row.lines.length ? row.out - back.length : 0
    void run(async () => {
      for (const l of atPick) await client.mutate('kit.remove', { id: l.id })
      for (const b of back) await record(job.id, 'in', { assetId: b.a.id, modelId: b.a.modelId }, { id: b.moved, undoes: b.undoes })
    }).then(
      (ok) =>
        ok &&
        say(
          left ? 'warn' : 'ok',
          [
            `${name} is off the kit for ${job.name}.`,
            back.length ? `${plural(back.length, 'item')} scanned out for it ${back.length === 1 ? 'is' : 'are'} back in stock.` : '',
            left ? `${left.toLocaleString('en-IE')} still out with the job: count or scan ${left === 1 ? 'it' : 'them'} back if ${left === 1 ? "it isn't" : "they aren't"} going.` : '',
          ]
            .filter(Boolean)
            .join(' '),
          {
            row: row.modelId,
            undo: {
              run: async () => {
                for (const l of atPick)
                  await client.mutate('kit.add', { id: newId(), projectId: job.id, phaseId: l.phaseId, modelId: l.modelId, qty: l.qty, subhireQty: l.subhireQty, supplier: l.supplier, notes: l.notes, under: l.under ?? null, package: l.package ?? '' })
                for (const b of back) await record(job.id, 'out', { assetId: b.a.id, modelId: b.a.modelId }, { undoes: b.moved })
              },
              said: `${name} is on the kit for ${job.name} again.`,
            },
          }
        )
    )
  }
  return (
    <article className={`pick-row${done ? ' done' : ''}`} aria-label={name} data-model={row.modelId}>
      <header>
        <div>
          <b>{name}</b>
          {lines && <p>{lines}</p>}
        </div>
        {/* Under the count, while anything it counts is still only on this phone, so a scan whose item has folded out of sight
            says so where the count changed (UX sweep, 6 November 2026, move 3). */}
        <div className="tally">
          <span className="count">{count}</span>
          <Pending pending={rowWaiting(view, row, job.id)} />
        </div>
      </header>
      {notes.map((n, i) => (
        <p className="pick-note" key={i}>
          <b>Note</b> {n}
        </p>
      ))}
      {atPick.map((l) => {
        const why = l.notes.trim().slice(ADDED_AT_PICK.length).replace(/^[:,]\s*/, '')
        return (
          <p className="pick-note at-pick" key={l.id}>
            <b>{ADDED_AT_PICK}</b> {[row.lines.length > 1 ? `${l.qty.toLocaleString('en-IE')} of them` : '', why].filter(Boolean).join(': ')}
          </p>
        )
      })}
      {atPick.length > 0 && mode === 'out' && mayAdd && (
        <p className="pick-note take-off">
          <button type="button" className="link" onClick={takeOff}>
            Take off the kit<span className="sr-only">: {name}</span>
          </button>
        </p>
      )}
      {theirs.map((h) => (
        <p className="pick-note hired-in" key={h.orderId}>
          <span className="hired-tag">{h.supplier}'s</span> Up to {h.qty.toLocaleString('en-IE')} of these are hired in from {h.supplier} on{' '}
          {orderNumber(h.number)}, back to them {dayLabel(h.end, today)}. Count theirs {mode === 'out' ? 'out' : 'back'} with ours.
        </p>
      ))}
      {extra && (
        <p className={`kit-state ${row.model?.isCase ? 'quiet' : 'warn'}`}>
          {row.model?.isCase ? "A case: what's in it counts on its own rows." : `Not on the kit for ${job.name}.`}
        </p>
      )}
      {/* Scanned out though the kit hadn't got it: one press puts as many as went on the kit, for the whole job, so the list and what
          the office sees agree (Colly, 3 December 2026). */}
      {extra && !row.model?.isCase && mode === 'out' && mayAdd && row.out > 0 && (
        <div className="actions">
          <button
            type="button"
           
            onClick={() => {
              const put = putOnKit(job, row, say)
              void run(put.run).then((ok) => ok && put.said())
            }}
          >
            Add {row.out > 1 ? `the ${row.out}` : 'it'} to the kit
          </button>
        </div>
      )}
      {mode === 'out' && !extra && row.out < row.need && row.from.length > 0 && (
        <ul className="from" aria-label="Where to find them">
          {/* One line a place with how many are there; the numbers folded under it (audit, 20 October 2026, finding 5): every
              number of every item in stock made a 300-line pick list 56,000 px long on a phone. */}
          {row.from.map((f) => (
            <li key={f.where}>
              <b>{f.where}</b>
              {`: ${(f.items.length + f.counted).toLocaleString('en-IE')} here`}
              {f.items.length > 0 && (
                <details>
                  <summary>{f.items.length === 1 ? 'Its number' : `The ${f.items.length.toLocaleString('en-IE')} numbers`}</summary>
                  {/* Each number kept whole on its line, so it never breaks at its hyphen (audit, 20 October 2026, finding 41). */}
                  <p>
                    {f.items.map((a, i) => (
                      <span key={a.id}>
                        {i > 0 && ', '}
                        <span className="number">{a.number || 'no number yet'}</span>
                        {usableFault(view.faults, a.id) && <small className="fit-to-go"> (damaged, fit to go)</small>}
                      </span>
                    ))}
                  </p>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {/* Counted kit reported missing stays in its place's count until it's found or written off (ADR 0018), so the place still says
          it's there: said under it, so nobody looks for what a picker already couldn't find (ADR 0301). */}
      {mode === 'out' && !extra && row.out < row.need && lostCounted > 0 && (
        <p className="kit-state warn lost-counted">
          {lostCounted.toLocaleString('en-IE')} of these {lostCounted === 1 ? 'is' : 'are'} reported missing, so fewer are on the shelf than it says.
        </p>
      )}
      {mode === 'out' && !extra && row.out < row.need && row.from.length === 0 && theirs.length === 0 && (
        <p className="kit-state warn">
          {row.held.length
            ? `None fit to go out: ${row.held.map(heldText).join('; ')}. Subhire them on the job's page, or sort them out on Repairs or Testing.`
            : notInStockList(row)
              ? "Not in the stock list yet. Count them out below as they go, or subhire them on the job's page."
              : "None in the stock list that aren't out. Count them out below if they're on the shelf, or subhire them on the job's page."}
        </p>
      )}
      {row.items.length > 0 && (
        <Scanned fold={mode === 'out' && row.items.length > 2} numbers={row.items.map((x) => x.number || 'no number yet')} pending={row.items.some((x) => itemWaiting(view, x.id))}>
        <ul className={`${mode === 'out' ? 'numbers' : 'item-list'} out-items`} aria-label={mode === 'out' ? 'Out' : 'Still out'}>
          {row.items.map((a) => {
            // Apart and at least 44 px wide, so a gloved tap for Back doesn't land on Missing; Missing is the quieter of the two, and
            // happens at once with Undo beside its answer (audit, 20 October 2026, finding 40).
            const back = mayMove && (
              <button type="button" className="link" onClick={() => {
                  // Not going, before the job has left, takes the scan out back: it never went, so it isn't counted as back either.
                  const out = client.view().moves.outOf(a.id)
                  const notGoing = mode === 'out' && out?.projectId === job.id && !out.inCase ? out.moveId : undefined
                  const moved = newId()
                  void run(() => record(job.id, 'in', { assetId: a.id, modelId: a.modelId }, { id: moved, undoes: notGoing })).then(
                    (ok) =>
                      ok &&
                      say('ok', mode === 'out' ? `${a.number || name} isn't going: it's back in stock.` : `${a.number || name} back.`, {
                        about: a.id,
                        // Brought back from the list offers damage as a scan does (audit, 5 November 2026, finding 33).
                        back: mode === 'in' ? a : undefined,
                        undo: { run: () => record(job.id, 'out', { assetId: a.id, modelId: a.modelId }, { undoes: moved }), said: `${a.number || name} is out with ${job.name} again.` },
                      })
                  )
                }}
              >
                {mode === 'out' ? 'Not going' : 'Back'}
              </button>
            )
            return (
              <li key={a.id}>
                {/* Going out, its number; coming back, the one item row (UX sweep, 6 November 2026, move 3), saying where it goes back
                    to and what's wrong with it. Either way it says when its scan is still only on this phone. */}
                {mode === 'out' ? (
                  <>
                    <a href={`#stock/item/${a.id}`}>{a.number || 'no number yet'}</a>
                    <Pending pending={itemWaiting(view, a.id)} />
                    {back}
                  </>
                ) : (
                  <>
                    <ItemRow view={view} a={a} product={false} job={job.id} />
                    {/* Coming back, Back is as wide as Missing beside it, the two 16 px apart, so neither is the smaller target (UX
                        sweep, 6 November 2026, move 8). */}
                    <span className="back-or-missing">
                      {back}
                      <button
                        type="button"
                        className="link quiet"
                        onClick={() => {
                          const id = newId()
                          void run(() => reportFault({ id, kind: 'missing', assetId: a.id, modelId: a.modelId, qty: 1, projectId: job.id, usable: false, note: '' })).then(
                            (ok) =>
                              ok &&
                              say('warn', `${a.number || name} marked missing. Scan it when it turns up and it's marked found.`, {
                                about: a.id,
                                // Taken back as the opposite (ADR 0072): the report closed as found, and the item out with the job again.
                                undo: {
                                  run: async () => {
                                    await client.mutate('fault.close', { id, outcome: 'found', at: new Date().toISOString() })
                                    await record(job.id, 'out', { assetId: a.id, modelId: a.modelId })
                                  },
                                  said: `${a.number || name} isn't missing: it's out with ${job.name} again.`,
                                },
                              })
                          )
                        }}
                      >
                        Missing
                      </button>
                    </span>
                  </>
                )}
              </li>
            )
          })}
        </ul>
        </Scanned>
      )}
      <Refusal error={error} />
      {/* Each says Missing in the bad flag, on the one item row. */}
      {mode === 'in' && row.missingItems.length > 0 && (
        <ul className="item-list" aria-label="Missing">
          {row.missingItems.map((a) => (
            <li key={a.id}>
              <ItemRow view={view} a={a} product={false} job={job.id} />
            </li>
          ))}
        </ul>
      )}
      {/* Damage found a few cases later is reported here, against any number already back, not only the last scan (audit, 5 November 2026, finding 33). */}
      {mode === 'in' && mayMove && row.backItems.length > 0 && (
        <details className="back-items">
          <summary>
            Back ({row.backItems.length.toLocaleString('en-IE')}): report damage
          </summary>
          <ul className="item-list back-damage">
            {row.backItems.map((a) => (
              <li key={a.id}>
                <ItemRow view={view} a={a} product={false} job={job.id} />
                <DamageTo a={a} job={job} say={say} beside />
              </li>
            ))}
          </ul>
        </details>
      )}
      {countable && mayMove && <Count row={row} job={job} mode={mode} say={say} />}
      {mode === 'in' && mayMove && row.unanswered > 0 && <NotCounted row={row} job={job} say={say} />}
      {mode === 'in' && countable && row.countedBack > 0 && !damage && (
        <button type="button" className="link" onClick={() => setDamage(true)}>
          Report damage to counted {name}
        </button>
      )}
      {damage && (
        <ReportFault
          kind="damaged"
          model={row.model}
          projectId={job.id}
          most={row.countedBack}
          onDone={() => setDamage(false)}
          onReported={({ usable, qty }) => say('warn', damagedText(`${qty.toLocaleString('en-IE')} × ${name}`, usable, qty > 1), { about: { projectId: job.id, modelId: row.modelId } })}
        />
      )}
    </article>
  )
}

/**
 * Coming back, kit on the job's list that was never scanned or counted out (ADR 0296): where before it wasn't on the list to
 * check at all. Each gets one of three answers, for all of them or for the number typed: back (it went all the same, and is
 * here), didn't go (it never left, so it's neither out nor back), or missing (it went, and isn't here: on Repairs, as any
 * missing kit). A labelled item is better scanned, which says which one; this is for what has no label, or no time.
 */
/**
 * What whoever ran the day said of the van at the load-out (ADR 0302), over the check back: who checked it against the
 * job's list, when, and what wasn't on it. So kit found gone here is known to have been lost before the van left the
 * venue, or after it. Nothing shows until a check is made: most jobs have none.
 */
function LoadOutSaid({ view, job, pick }: { view: View; job: JobView; pick: PickList }) {
  const said = view.loadOuts.of(job.id)
  if (!said) return null
  const who = said.by ? view.crew.people.find((p) => p.id === said.by)?.name : undefined
  const at = new Date(said.savedAt)
  const short = shortOf(said)
  const name = (modelId: string) => pick.rows.find((r) => r.modelId === modelId)?.model?.name ?? view.warehouse.models.find((m) => m.id === modelId)?.name ?? 'a product'
  return (
    <p className={`kit-state ${short ? 'warn' : 'ok'} load-out-said`}>
      Van checked at the load-out{who ? ` by ${who}` : ''}, {dayLabel(irishToday(at))} at {irishClock(at)}:{' '}
      {short
        ? `${short.toLocaleString('en-IE')} of ${plural(said.pieces, 'piece')} ${short === 1 ? "wasn't" : "weren't"} on it (${said.short.map((s) => `${s.qty} × ${name(s.modelId)}`).join(', ')}). ${short === 1 ? "It's" : "They're"} on Repairs as missing from this job.`
        : `all ${plural(said.pieces, 'piece')} on our list ${said.pieces === 1 ? 'was' : 'were'} on it.`}
    </p>
  )
}

/**
 * The end of a check back (ADR 0298): once every line is answered, one press that says the kit was checked in, by whom and when.
 * Until then it says how much is still to answer, so nobody takes a list gone quiet for a check back done; after, it says who
 * finished it, and they can reopen it. It is the job's Back in task, ticked with a name, so the job page and the lists follow.
 */
function FinishCheckBack({ view, job, pick, over }: { view: View; job: JobView; pick: PickList; over: boolean }) {
  const access = useAccess()
  const { me } = useMe(view)
  const { run, error } = useAct()
  const back = view.steps.of(job.id)?.steps.find((s) => s.key === 'back')
  if (!back || back.skipped) return null
  const n = (x: number) => x.toLocaleString('en-IE')
  const set = (done: boolean) => void run(() => client.mutate('jobStep.set', { projectId: job.id, step: 'back', done, by: me?.id ?? null }))
  // Offered to whoever the press will work for (ADR 0355): the warehouse and everyone above, and staff crew whose task it is.
  const may = access.can('steps') && mayTickStep(access.role, 'back', !!access.personId && back.ownerId === access.personId)
  const open = pick.stillOut + pick.unanswered
  if (back.ticked)
    return (
      <div className="check-back-end" data-state="done">
        <p className="kit-state ok">
          <Pending pending={back.pending} />
          Checked back in{back.ticked.by ? ` by ${back.ticked.by.name}` : ''}, {dayLabel(irishToday(new Date(back.ticked.at)))}.
          {open > 0 && ` ${n(open)} still to answer.`}
        </p>
        {may && (
          <button type="button" className="link" onClick={() => set(false)}>
            Reopen the check back
          </button>
        )}
        <Refusal error={error} />
      </div>
    )
  // What the app took as done itself has nothing to finish.
  if (back.done) return null
  if (!back.facts.toFinish) {
    if (!over || open <= 0) return null
    // Whoever loaded said what the van left without (ADR 0300): the likeliest answer for kit never counted out.
    const prep = view.steps.of(job.id)?.steps.find((s) => s.key === 'prep')
    const left = prep?.ticked && prep.facts.notLoaded ? ` The van was loaded without ${n(prep.facts.notLoaded)} of the pick list${prep.ticked.by ? `, ${prep.ticked.by.name} said` : ''}.` : ''
    return (
      <p className="kit-state quiet check-back-end">
        {n(open)} still to answer before the check back can be finished.{left}
      </p>
    )
  }
  return (
    <div className="check-back-end">
      <p className="kit-state ok">
        Every line is answered{pick.missing ? `, with ${n(pick.missing)} missing` : ''}. Finishing says you checked this kit back in.
      </p>
      {may ? (
        <button type="button" className="primary" onClick={() => set(true)}>
          Finish check back
        </button>
      ) : (
        <p className="hint">Whoever has this job's tasks finishes it.</p>
      )}
      <Refusal error={error} />
    </div>
  )
}

/**
 * The end of a load (ADR 0300): the pick list has no last step of its own, so a load part counted looks the same as one still
 * being picked. One press says the van's loaded, with a name and the day. With lines not counted out it names them first, so
 * what stayed behind is said by whoever loaded and not found out at the check back.
 */
/** How many lines a load's gaps name before the rest are left to the list itself. */
const GAPS_SHOWN = 6

function VansLoaded({ view, job, pick }: { view: View; job: JobView; pick: PickList }) {
  const access = useAccess()
  const { me } = useMe(view)
  const { run, error } = useAct()
  const prep = view.steps.of(job.id)?.steps.find((s) => s.key === 'prep')
  if (!prep || !prep.facts.of) return null
  const n = (x: number) => x.toLocaleString('en-IE')
  const set = (done: boolean) => void run(() => client.mutate('jobStep.set', { projectId: job.id, step: 'prep', done, by: me?.id ?? null }))
  // Offered to whoever the press will work for (ADR 0355): the warehouse and everyone above, and staff crew whose task it is.
  const may = access.can('steps') && mayTickStep(access.role, 'prep', !!access.personId && prep.ownerId === access.personId)
  // What the job needs and hasn't had counted out, by product: the lines the van would leave without.
  const gaps = pick.rows.filter((r) => r.lines.length > 0 && r.out + r.back + r.missing < r.need).map((r) => ({ id: r.modelId, name: rowName(r), short: r.need - (r.out + r.back + r.missing) }))
  const short = gaps.reduce((t, g) => t + g.short, 0)
  const list = gaps.length > 0 && (
    <ul className="load-gaps">
      {gaps.slice(0, GAPS_SHOWN).map((g) => (
        <li key={g.id}>
          {n(g.short)} × {g.name}
        </li>
      ))}
      {gaps.length > GAPS_SHOWN && <li>and {n(gaps.length - GAPS_SHOWN)} more {gaps.length - GAPS_SHOWN === 1 ? 'line' : 'lines'}, each marked on the list below</li>}
    </ul>
  )
  if (prep.ticked)
    return (
      <div className="check-back-end" data-state="done">
        <p className={`kit-state ${short ? 'quiet' : 'ok'}`}>
          <Pending pending={prep.pending} />
          Van loaded{prep.ticked.by ? ` by ${prep.ticked.by.name}` : ''}, {dayLabel(irishToday(new Date(prep.ticked.at)))}
          {short ? `, without ${n(short)} of the pick list:` : '.'}
        </p>
        {list}
        {may && (
          <button type="button" className="link" onClick={() => set(false)}>
            Reopen the load
          </button>
        )}
        <Refusal error={error} />
      </div>
    )
  // Nothing counted out yet is a pick not started, with nothing to close.
  const went = pick.stillOut + pick.back + pick.missing
  if (!went) return null
  if (!may) return short ? null : <p className="hint check-back-end">Whoever has this job's tasks says the van's loaded.</p>
  return (
    <div className="check-back-end">
      <p className={`kit-state ${short ? 'quiet' : 'ok'}`}>
        {short ? `${n(short)} not counted out. Count ${short === 1 ? 'it' : 'them'} out, or say the van's loaded without ${short === 1 ? 'it' : 'them'}:` : "Everything is counted out. Saying the van's loaded puts your name to the load."}
      </p>
      {list}
      <button type="button" className={short ? undefined : 'primary'} onClick={() => set(true)}>
        {short ? `Van's loaded without ${short === 1 ? 'it' : `these ${n(short)}`}` : "Van's loaded"}
      </button>
      <Refusal error={error} />
    </div>
  )
}

function NotCounted({ row, job, say }: { row: PickRow; job: JobView; say: Say }) {
  const name = rowName(row)
  const [qty, setQty] = useState('')
  const { run, error, refuse } = useAct()
  const all = row.unanswered
  const typed = Number(qty)
  const n = qty.trim() ? typed : all
  const many = `${n.toLocaleString('en-IE')} × ${name}`
  const about = { projectId: job.id, modelId: row.modelId }
  const go = (what: 'back' | 'stayed' | 'missing') => {
    if (!Number.isInteger(n) || n < 1) return refuse('How many? A whole number, please.')
    if (n > all) return refuse(`Only ${all.toLocaleString('en-IE')} ${all === 1 ? 'was' : 'were'} never scanned out.`)
    const [went, came] = [newId(), newId()]
    void run(async () => {
      if (what === 'stayed') return void (await record(job.id, 'in', { modelId: row.modelId, qty: n }, { id: came, said: 'stayed' }))
      await record(job.id, 'out', { modelId: row.modelId, qty: n }, { id: went, said: 'went' })
      if (what === 'back') await record(job.id, 'in', { modelId: row.modelId, qty: n }, { id: came })
      else await reportFault({ kind: 'missing', assetId: null, modelId: row.modelId, qty: n, projectId: job.id, usable: false, note: 'Never scanned out; missing at the check back.' })
    }).then((ok) => {
      if (!ok) return
      setQty('')
      // Missing has no Undo here, as a count marked missing has none: found, it's closed on Repairs and counts as back.
      if (what === 'missing') return say('warn', `${many} marked missing. ${n === 1 ? "It's" : "They're"} on Repairs, to be found or written off.`, { about })
      if (what === 'stayed')
        return say('ok', `${many} didn't go: not out, and not back.`, {
          about,
          undo: { run: () => record(job.id, 'out', { modelId: row.modelId, qty: n }, { undoes: came }), said: `${many} never scanned out again.` },
        })
      say('ok', `${many} back.`, {
        about,
        undo: {
          run: async () => {
            await record(job.id, 'out', { modelId: row.modelId, qty: n }, { undoes: came })
            await record(job.id, 'in', { modelId: row.modelId, qty: n }, { undoes: went })
          },
          said: `${many} never scanned out again.`,
        },
      })
    })
  }
  const label = n.toLocaleString('en-IE')
  const ok = Number.isInteger(n) && n >= 1
  return (
    <form className="count-row not-counted" onSubmit={(e) => (e.preventDefault(), go('back'))} aria-label={`Never scanned out: ${name}`}>
      <p className="kit-state warn">
        {all.toLocaleString('en-IE')} on the kit {all === 1 ? 'was' : 'were'} never scanned out. {all === 1 ? 'Is it' : 'Are they'} back?
      </p>
      <button type="submit" className="all">
        {ok ? (n === all && all > 1 ? `Count back all ${label}` : `Count back ${label}`) : 'Count back'}
      </button>
      <button type="button" onClick={() => go('stayed')}>
        {ok ? `${label} didn't go` : "Didn't go"}
      </button>
      <button type="button" className="link" onClick={() => go('missing')}>
        {ok ? `${label} missing` : 'Missing'}
      </button>
      {all > 1 && (
        <input
          type="number"
          inputMode="numeric"
          enterKeyHint="done"
          min={1}
          max={all}
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          aria-label={`How many of ${name}, if not all ${all.toLocaleString('en-IE')}`}
          placeholder={`All ${all.toLocaleString('en-IE')}, or how many`}
        />
      )}
      <Refusal error={error} />
    </form>
  )
}

/** Counted kit, and numbered products not labelled yet: how many go out, or come back. */
function Count({ row, job, mode, say }: { row: PickRow; job: JobView; mode: Direction; say: Say }) {
  const name = rowName(row)
  const [qty, setQty] = useState('')
  // How many is a number typed in place, saved as the field is left (Colly, 13 November 2026): no button to open it first, and
  // no second press to send it. Enter leaves the field too. Undo on the toast takes back a slip.
  const missingRef = useRef<HTMLButtonElement>(null)
  const { run, error, refuse } = useAct()
  // Can't find it (ADR 0301): the stock list says they're on the shelf and the picker can't find them. A loss in the warehouse,
  // so it isn't put on the job: it goes on Repairs to be found or written off, and comes off what's free for any job.
  const lose = () => {
    const n = qty.trim() ? Number(qty) : cantFind
    if (!Number.isInteger(n) || n < 1) return refuse('How many? A whole number, please.')
    if (n > findable)
      return refuse(
        findable > 0
          ? `The stock list has ${findable.toLocaleString('en-IE')} on the shelf that ${findable === 1 ? "isn't" : "aren't"} reported already, so that's the most that can be missing from it.`
          : `All ${onShelf.toLocaleString('en-IE')} on the shelf ${onShelf === 1 ? 'is' : 'are'} reported already.`,
      )
    const id = newId()
    void run(() => reportFault({ id, kind: 'missing', assetId: null, modelId: row.modelId, qty: n, projectId: null, usable: false, note: `Couldn't be found on the shelf, picking for ${job.name}.` })).then((ok) => {
      if (!ok) return
      setQty('')
      const many = `${n.toLocaleString('en-IE')} × ${name}`
      // One press reports every one the job still needs, so it's taken back in one (audit of 1 January 2027, finding 25): the
      // report is closed as found, which puts them back on what's free for jobs, as the opposite is how a slip is undone (ADR 0072).
      const undo: Undo = {
        run: () => client.mutate('fault.close', { id, outcome: 'found', at: new Date().toISOString() }),
        said: `${many} ${n === 1 ? "isn't" : "aren't"} reported missing: back on what's free for jobs.`,
      }
      say('warn', `${many} can't be found. ${n === 1 ? "It's" : "They're"} on Repairs, to be found or written off, and off what's free for jobs.`, { undo, about: { projectId: job.id, modelId: row.modelId } })
    })
  }
  const go = (what: Direction | 'missing', all?: number) => {
    const n = all ?? Number(qty)
    if (!Number.isInteger(n) || n < 1 || n > MAX_QTY) return refuse('How many? A whole number, please.')
    const moved = newId()
    void run(() =>
      what === 'missing'
        ? reportFault({ id: moved, kind: 'missing', assetId: null, modelId: row.modelId, qty: n, projectId: job.id, usable: false, note: '' })
        : record(job.id, what, { modelId: row.modelId, qty: n }, { id: moved })
    ).then((ok) => {
      if (!ok) return
      setQty('')
      const many = `${n.toLocaleString('en-IE')} × ${name}`
      const about = { projectId: job.id, modelId: row.modelId }
      if (what === 'missing')
        return say('warn', `${many} marked missing.`, {
          about,
          // Taken back as a numbered item's is (ADR 0072): the report is closed as found, and a count that names it as what it
          // undoes puts the kit out with the job again, so it reads as neither missing nor back.
          undo: {
            run: async () => {
              await client.mutate('fault.close', { id: moved, outcome: 'found', at: new Date().toISOString() })
              await record(job.id, 'out', { modelId: row.modelId, qty: n }, { undoes: moved })
            },
            said: `${many} ${n === 1 ? "isn't" : "aren't"} missing: out with ${job.name} again.`,
          },
        })
      const undo: Undo = { run: () => record(job.id, what === 'out' ? 'in' : 'out', { modelId: row.modelId, qty: n }, { undoes: moved }), said: what === 'out' ? `${many} not counted out.` : `${many} not counted back.` }
      say('ok', what === 'out' ? `${many} counted out.` : `${many} counted back.`, { undo, about })
    })
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const field = document.activeElement
    if (field instanceof HTMLInputElement && e.currentTarget.contains(field)) field.blur()
  }
  // Leaving the field saves what's in it, unless the press that took the focus is Missing, which takes the number itself.
  const leave = (e: FocusEvent<HTMLInputElement>) => {
    if (!qty.trim() || (missingRef.current && e.relatedTarget === missingRef.current)) return
    go(mode)
  }
  const label = mode === 'out' ? 'Count out' : 'Count back'
  // The rest in one tap, with gloves on (ADR 0072): going out, what the kit still needs and is counted on the shelves; coming back, all counted out.
  // A product not in the stock list yet (none numbered, none counted): the rest the kit needs, as they're on the shelf all the same.
  const onShelf = row.from.reduce((n, f) => n + f.counted, 0)
  const unlisted = notInStockList(row)
  const left = Math.max(0, row.need - row.out)
  const rest = mode === 'out' ? (row.lines.length ? (unlisted ? left : Math.min(left, onShelf)) : 0) : row.counted
  // What the job still needs that the stock list says is on the shelf: the most a picker can fail to find. What is reported
  // missing or unfit already isn't offered again, so a second press can't report more than the shelf holds (finding 25).
  const findable = Math.max(0, onShelf - row.unusableCounted)
  const cantFind = mode === 'out' && row.lines.length ? Math.min(left, findable) : 0
  return (
    <form className="count-row" onSubmit={submit} aria-label={`${label} ${name}`}>
      <p>
        {mode === 'out'
          ? row.counted
            ? `${row.counted.toLocaleString('en-IE')} counted out`
            : row.model?.tracking === 'bulk'
              ? 'Counted, not numbered'
              : row.model?.items.length
                ? 'Some not labelled yet'
                : 'Not labelled yet'
          : row.counted
            ? `${row.counted.toLocaleString('en-IE')} counted out, ${row.countedBack.toLocaleString('en-IE')} back`
            : `${row.countedBack.toLocaleString('en-IE')} counted back`}
        {mode === 'in' && row.countedMissing > 0 && `, ${row.countedMissing.toLocaleString('en-IE')} missing`}
      </p>
      {rest > 0 && (
        <button type="button" className="all" onClick={() => go(mode, rest)}>
          {mode === 'out' ? (rest > 1 ? `Count out ${rest.toLocaleString('en-IE')}` : 'Count out 1') : rest > 1 ? `Count back all ${rest.toLocaleString('en-IE')}` : 'Count back 1'}
        </button>
      )}
      <input
        type="number"
        inputMode="numeric"
        enterKeyHint="done"
        min={1}
        max={MAX_QTY}
        value={qty}
        onChange={(e) => setQty(e.target.value)}
        onBlur={leave}
        aria-label={`How many to ${label.toLowerCase()}`}
        placeholder="How many"
      />
      {/* The quiet one of the pair sits at the far end of a line of its own, twice the row's gap under Count out, so a gloved
          miss for one isn't the other (the design system's row actions; finding 25). */}
      {mode === 'in' && row.counted > 0 && (
        <button type="button" ref={missingRef} className="link quiet apart" onClick={() => go('missing')}>
          Missing
        </button>
      )}
      {cantFind > 0 && (
        <button type="button" ref={missingRef} className="link quiet apart" onClick={lose}>
          Can't find {cantFind === 1 ? 'it' : 'them'}
          <span className="sr-only">: {name}</span>
        </button>
      )}
      <Refusal error={error} />
    </form>
  )
}
