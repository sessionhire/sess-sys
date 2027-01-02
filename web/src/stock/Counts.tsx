import {
  CODE_EXAMPLE,
  compareCount,
  countSummaryWords,
  dayLabel,
  holdsCount,
  itemByCode,
  mondayOf,
  newId,
  plural,
  readCode,
  RETIRED_LABELS,
  stockId,
  unknownCode,
  type CountDraft,
  type CountItem,
  type CountView,
  type View,
  type AssetView,
  type Where,
  STANDING_HEADINGS,
  listHeading,
  NOT_YOURS
} from '@sh/shared'
import { useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { useScanKeys } from '../scanKeys.ts'
import { act, Confirm, Refusal, useAct } from '../act.tsx'
import { useMe } from '../crew/Leave.tsx'
import { ShowAll } from '../Fold.tsx'
import { Top } from '../jobs/common.tsx'
import { useAccess } from '../role.ts'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { useToday } from '../view.ts'
import { CameraScanner, primeSound } from './Scanner.tsx'
import { Heading } from '../Icon.tsx'
import { STOCK } from '../Up.tsx'
import { StockViews } from '../Views.tsx'
import { itemName, jobName, keptWords, targetName, time } from './countWords.ts'
import { CountedKit, itemWords, Numbers } from './CountKit.tsx'
import { LabelOnCount, labelToPut, type Labelled } from './CountLabel.tsx'
import { productOfCode } from './common.tsx'
import { holdingPlace } from './countSource.ts'
import { Stocktake } from './Stocktake.tsx'
import { celebrateDone } from '../celebrate.ts'
import { SearchField } from '../SearchField.tsx'
import { thisDevice } from '../thisDevice.ts'

export { CountPage } from './CountPage.tsx'

/**
 * Stocktakes and rolling counts (ADR 0030): the Counts card on the Stock
 * tab with this week's places, counting a place or a case (#stock/count),
 * a count's page with the differences and their fixes (#stock/count/<id>),
 * and when a place or case was last counted. A count in progress is kept in
 * this phone's browser storage on every scan and number, so a reload or a
 * dropped signal loses nothing; Finish sends it as one command.
 */

const KEY = 'sh.count'

function readDraft(): CountDraft | undefined {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<CountDraft> | null
    if (!d || typeof d.id !== 'string' || typeof d.startedAt !== 'string' || !(d.placeId || d.caseId)) return undefined
    return {
      id: d.id,
      placeId: d.placeId ?? null,
      caseId: d.caseId ?? null,
      startedAt: d.startedAt,
      by: d.by ?? null,
      scanned: Array.isArray(d.scanned) ? d.scanned : [],
      unknown: Array.isArray(d.unknown) ? d.unknown : [],
      counted: d.counted && typeof d.counted === 'object' ? d.counted : {},
      added: Array.isArray(d.added) ? d.added : [],
      labelled: Array.isArray(d.labelled) ? d.labelled : [],
      labelAs: typeof d.labelAs === 'string' ? d.labelAs : undefined,
    }
  } catch {
    return undefined
  }
}

// The one count on this phone, here rather than in a screen, so the Counts card and the place's page hear of it at once.
let draft = readDraft()
/** Whether the last save reached the phone's storage; if not, a reload would lose the count, and the screen says so. */
let kept = true
const listeners = new Set<() => void>()

function saveDraft(next: CountDraft | undefined) {
  draft = next
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next))
    else localStorage.removeItem(KEY)
    kept = true
  } catch {
    kept = false
  }
  for (const fn of listeners) fn()
}

/**
 * A label put on from the Stock search while a count of where it's kept is
 * under way on this phone: found on that count, as if scanned there, so the
 * count never calls it not found (ADR 0175).
 */
export function labelledDuringCount(l: { assetId: string; modelId: string; fromCount: boolean }, where: { placeId: string | null; caseId: string | null }) {
  const d = draft
  if (!d || !(where.placeId ? d.placeId === where.placeId : !!where.caseId && d.caseId === where.caseId)) return
  if (d.scanned.includes(l.assetId)) return
  const counted = { ...d.counted }
  if ((counted[l.modelId] ?? 0) > 0) counted[l.modelId]! -= 1
  saveDraft({ ...d, scanned: [...d.scanned, l.assetId], labelled: [...(d.labelled ?? []), l.assetId], counted })
}

/** Signing out forgets a count in progress too, so whoever signs in next can't finish it as their own. */
export const forgetCountDraft = () => saveDraft(undefined)

// A second tab of the app on this phone counts the same count: each hears the other's scans, so neither writes over them.
try {
  addEventListener('storage', (e) => {
    if (e.key !== KEY && e.key !== null) return
    draft = readDraft()
    for (const fn of listeners) fn()
  })
} catch {
  // No window to listen on: one tab, nothing to hear.
}

function useDraft(): CountDraft | undefined {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    () => draft
  )
}

/**
 * Start counting a place or a case, or carry on with the count under way
 * here. One count at a time on a phone: starting another asks first, in
 * place, whether to carry on with that one or discard it.
 */
export function StartCount({ view, where, label, className }: { view: View; where: Where; label: string; className?: string }) {
  const d = useDraft()
  const { me } = useMe(view)
  const [asking, setAsking] = useState(false)
  // Someone else counting it already, said before a second count starts (ADR 0177).
  const [warned, setWarned] = useState(false)
  // Counting is stock's (audit finding 9): not offered to a role without it.
  const mayCount = useAccess().can('stock')
  const w = view.warehouse
  const same = d && d.placeId === where.placeId && d.caseId === where.caseId
  const others = view.counts.underWayAt(where).filter((u) => u.id !== d?.id)
  const start = () => {
    // The count under way here is discarded, for everyone else too.
    if (d) void act(() => client.mutate('count.end', { id: d.id })).catch(() => undefined)
    const next = { id: newId(), ...where, startedAt: new Date().toISOString(), by: me?.id ?? null, scanned: [], unknown: [], counted: {}, added: [] }
    saveDraft(next)
    // Said to every phone, so nobody else counts it unknowing; with no signal, it goes once there is.
    void act(() => client.mutate('count.begin', { id: next.id, ...where, by: next.by, startedAt: next.startedAt })).catch(() => undefined)
    location.hash = '#stock/count'
  }
  if (!mayCount) return null
  if (asking && d && !same) {
    const other = targetName(w, d)
    return (
      <Confirm
        className="wide"
        question={`A count of ${other} is under way on ${thisDevice()}${d.scanned.length ? `, with ${plural(d.scanned.length, 'item')} scanned` : ''}. Discard it to count ${targetName(w, where)}?`}
        yes="Discard it and start"
        loss
        no={`Carry on with ${other}`}
        onYes={start}
        onNo={() => {
          setAsking(false)
          location.hash = '#stock/count'
        }}
      />
    )
  }
  if (warned && others.length > 0) {
    const o = others[0]!
    return (
      <Confirm
        className="wide"
        question={`${o.person?.name ?? 'Someone'} has been counting ${targetName(w, where)} since ${time(o.startedAt)}. Two counts of one place each put it right by what they found, so share it out by bay rather than both counting it. Count it as well?`}
        yes="Count it as well"
        no="Leave it to them"
        onYes={() => (setWarned(false), d && !same ? setAsking(true) : start())}
        onNo={() => setWarned(false)}
      />
    )
  }
  return (
    <button
      type="button"
      className={className}
      onClick={() => (same ? (location.hash = '#stock/count') : others.length > 0 ? setWarned(true) : d ? setAsking(true) : start())}
    >
      {same ? 'Keep counting' : label}
    </button>
  )
}

/** The Stock tab's Counts card: a count under way, this week's places, how far the quarter has got, and what's been counted this week. */
export function CountsCard({ view }: { view: View }) {
  const d = useDraft()
  const today = useToday()
  const week = view.counts.week
  const w = view.warehouse
  if (week.places === 0 && !d) return null
  // Places and cases alike: a case counted this week is on its page, and here.
  const monday = mondayOf(today)
  const thisWeek = view.counts.all.filter((c) => c.day >= monday)
  // Someone counting it now says so first (ADR 0177): it's taken.
  const dueWords = (x: { place: { id: string }; last: CountView | undefined }) => {
    const u = view.counts.underWayAt({ placeId: x.place.id })[0]
    if (u) return u.id === d?.id ? `Being counted on ${thisDevice()}` : `${u.person?.name ?? 'Someone'} is counting it, since ${time(u.startedAt)}`
    return x.last ? `Last counted ${dayLabel(x.last.day)} ${x.last.day.slice(0, 4)}` : 'Never counted'
  }
  const due = (x: { place: { id: string; name: string }; last: CountView | undefined }) => (
    <li key={x.place.id} className="count-due">
      <a className="count-link" href={`#stock/place/${x.place.id}`}>
        <div>
          <b>{x.place.name}</b>
          <p>{dueWords(x)}</p>
        </div>
      </a>
      <StartCount view={view} where={{ placeId: x.place.id, caseId: null }} label="Count" />
    </li>
  )
  return (
    <section className="card counts" aria-label="Counts">
      <Heading icon="count">Counts</Heading>
      {d && (
        <div className="under-way">
          <p>
            A count of <b>{targetName(w, d)}</b> is under way on {thisDevice()}{d.scanned.length ? `: ${plural(d.scanned.length, 'item')} scanned` : ''}.
          </p>
          <a className="button primary" href="#stock/count">
            Keep counting
          </a>
        </div>
      )}
      {week.places > 0 && (
        <p className="hint">
          {week.counted.toLocaleString('en-IE')} of {plural(week.places, 'place')} counted in the last 13 weeks. {plural(week.perWeek, 'place')} a week keeps
          each one within a quarter.
        </p>
      )}
      {week.due.length > 0 ? (
        <>
          <h3 className="group">{listHeading(STANDING_HEADINGS.counts, week.due.length)}</h3>
          {/* "places to count", not "places": the Places card below has its own "Show all 9 places". */}
          <ShowAll items={week.due} limit={5} what="places to count">
            {(rows) => <ul className="job-list">{rows.map(due)}</ul>}
          </ShowAll>
        </>
      ) : (
        week.places > 0 && (
          <>
            <p className="done-line">This week's counts are done.</p>
            {week.next && (
              <>
                <h3 className="group">Next, to get ahead</h3>
                <ul className="job-list">{due(week.next)}</ul>
              </>
            )}
          </>
        )
      )}
      {thisWeek.length > 0 && (
        <>
          <h3 className="group">Counted this week</h3>
          <CountList counts={thisWeek} />
        </>
      )}
    </section>
  )
}

/** Counts, newest first, each opening its page: the day and who, then what it found. */
function CountList({ counts, limit = 5, named = true }: { counts: readonly CountView[]; limit?: number; named?: boolean }) {
  return (
    <ShowAll items={counts} limit={limit} what="counts">
      {(rows) => (
        <ul className="job-list">
          {rows.map((c) => (
            <li key={c.id}>
              <a className="count-link" href={`#stock/count/${c.id}`}>
                <div>
                  <b>{named ? c.what : `${dayLabel(c.day)} ${c.day.slice(0, 4)}`}</b>
                  <p>
                    {[named && dayLabel(c.day), c.person?.name, countSummaryWords(c.summary)].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <div className="side">
                  <Pending pending={c.pending} />
                </div>
              </a>
            </li>
          ))}
        </ul>
      )}
    </ShowAll>
  )
}

/** On a place's page and a case's: when it was last counted and by whom, a way to count it, and its counts. */
export function CountsOf({ view, where }: { view: View; where: Where }) {
  const counts = view.counts.of(where)
  const last = counts[0]
  return (
    <section className="card counts" aria-label="Counts">
      <Heading icon="count">Counts</Heading>
      <p className="last-counted">
        {last
          ? `Last counted ${dayLabel(last.day)} ${last.day.slice(0, 4)}${last.person ? ` by ${last.person.name}` : ''}: ${countSummaryWords(last.summary)}.`
          : where.caseId
            ? "Never counted. Count what's in it when it's opened."
            : 'Never counted.'}
      </p>
      <StartCount view={view} where={where} label={where.caseId ? "Count what's in it" : 'Count this place'} />
      {counts.length > 0 && <CountList counts={counts} limit={3} named={false} />}
    </section>
  )
}

type Tone = 'ok' | 'warn' | 'quiet'

/**
 * A label that went on by its scan alone (ADR 0175, 12 December 2026), with
 * what taking it off again has to put back: the one that came off those
 * counted without a label, here or at the place it was all brought in at,
 * and the number typed on this count if it came down by one.
 */
interface ByScan extends Labelled {
  /** Where the one without a label came off, if one did. */
  from: Where | undefined
  /** Whether the number typed for those without a label here came down by one. */
  countedDown: boolean
}

/** #stock/count: the count under way on this phone, or a line saying there's none. */
export function CountScreen({ view }: { view: View }) {
  const d = useDraft()
  const mayCount = useAccess().can('stock')
  if (!d)
    return (
      <div className="app warehouse counting">
        <Top view={view} title="Stock" views={<StockViews view={view} current="count" />} heading="Counting" />
        <section className="card plain">
          {/* Only those who can count are told how to start one (audit, 5 November 2026, finding 74). */}
          <p className="empty">
            {mayCount
              ? `No count is under way on ${thisDevice()}. Start one from a place's page or a case's page, or from a place due below.`
              : `No count is under way on ${thisDevice()}. ${NOT_YOURS.counts}`}
          </p>
        </section>
        <Stocktake view={view} mine={undefined} />
        <CountsCard view={view} />
      </div>
    )
  return <Counting key={d.id} view={view} d={d} />
}

function Counting({ view, d }: { view: View; d: CountDraft }) {
  const w = view.warehouse
  const name = targetName(w, d)
  const known = d.placeId ? w.places.some((p) => p.id === d.placeId) : !!d.caseId && w.assets.has(d.caseId)
  const result = useMemo(() => compareCount(view, d), [view, d])
  const { me, signedIn, pick } = useMe(view)
  const [said, setSaid] = useState<{ tone: Tone; text: string; at: number; undo?: ByScan }>()
  // The maker's serial of the label that just went on by its scan, asked for only when wanted.
  const [serial, setSerial] = useState<string>()
  // Labels on their way onto an item: a second read of one before the screen redraws isn't a second item.
  const putting = useRef(new Set<string>())
  const [typed, setTyped] = useState('')
  const [camera, setCamera] = useState(false)
  // A label no item has, being put on its item here (ADR 0175).
  const [labelling, setLabelling] = useState<string>()
  // A scanner's first read goes to the scan field (audit, 20 October 2026, finding 98).
  useScanKeys()
  const [discarding, setDiscarding] = useState(false)
  const { run, error } = useAct()
  const say = (tone: Tone, text: string, undo?: ByScan) => (setSerial(undefined), setSaid({ tone, text, at: Date.now(), undo }))
  // The count as last saved, not as this render saw it: two labels read before the screen redraws both count.
  const latest = () => (draft?.id === d.id ? draft : d)
  const update = (change: Partial<CountDraft>) => saveDraft({ ...latest(), ...change })

  // A label, an old number or a maker's serial, read by the camera or typed by a scanner, as the Stock search reads it.
  const read = (code: string) => {
    const a = itemByCode(w, code)
    const was = latest()
    if (!a) {
      const shown = unknownCode(code)
      if (!shown) return
      // A Session Hire label not on anything yet is put on its item here, as the count goes (ADR 0175).
      const label = labelToPut(code)
      // A code names its product (ADR 0195), so the scan alone puts it on: no press, and an Undo beside what it says.
      const owner = label && readCode(label) ? productOfCode(label, w) : undefined
      if (label && owner?.tracking === 'serialised') return putOn(label, owner)
      if (!was.unknown.includes(shown)) update({ unknown: [...was.unknown, shown] })
      if (label) {
        // The form below says it all: no line above it repeating it.
        setSaid(undefined)
        return setLabelling(label)
      }
      return say('warn', `No item has ${shown}. It's noted on the count.`)
    }
    if (labelling) setLabelling(undefined)
    // One taken off again with Undo, scanned where it belongs: back on, as its first scan put it.
    if (a.status !== 'active' && a.retiredReason === 'mistake' && a.number && readCode(a.number) && a.model && !a.model.mistake && a.model.tracking === 'serialised')
      return putOn(a.number, a.model, a)
    const what = itemName(a)
    // A case's own label, read as it's opened, isn't something in it.
    if (holdsCount(w, d, a)) return say('quiet', a.id === d.caseId ? `${what} is the case being counted.` : `${what} holds the case being counted.`)
    if (was.scanned.includes(a.id)) return say('quiet', `${what} is counted already.`)
    const next = { ...was, scanned: [...was.scanned, a.id] }
    saveDraft(next)
    const now = compareCount(view, next)
    const item = now.items.find((i) => i.assetId === a.id)
    const tally = `${now.summary.found} of ${now.summary.expected} found.`
    switch (item?.said) {
      case 'found':
        return say('ok', `${what}: found. ${tally}`)
      case 'elsewhere':
        return say('warn', `${what}: ${keptWords(item, w)}. Move it here once you finish, or leave it.`)
      case 'in-case':
        return say('quiet', `${what}: ${keptWords(item, w)}, which is kept here. ${tally}`)
      case 'out':
        return say('warn', `${what}: recorded as out with ${jobName(view, item.projectId)}. Scan it back in on the job's pick list.`)
      case 'missing':
        return say('warn', `${what}: reported missing. Mark it found once you finish.`)
      default:
        return say(
          'warn',
          a.retiredReason === 'mistake'
            ? `${what} was added by mistake.`
            : `${what}: marked as ${a.retiredReason ? RETIRED_LABELS[a.retiredReason].toLowerCase() : 'retired'}. Bring it back once you finish.`
        )
    }
  }
  const here: Where = { placeId: d.placeId, caseId: d.caseId }
  const unlabelledAt = (modelId: string, at: Where) => view.warehouse.models.find((m) => m.id === modelId)?.counted.find((s) => s.id === stockId(modelId, at))?.qty ?? 0
  /**
   * A label whose code names its product, put on by its scan (the labelling review, step 9): the item is made here, one
   * of those counted without a label until now, and found. `back` is one taken off with Undo and scanned again.
   */
  const putOn = (number: string, m: { id: string; name: string }, back?: AssetView) => {
    if (putting.current.has(number)) return
    putting.current.add(number)
    const unlabelledHere = unlabelledAt(m.id, here)
    // None here without a label: one comes off the place it was all brought in at, never counted yet (ADR 0176).
    const source = unlabelledHere === 0 && here.placeId ? holdingPlace(view, m.id, here) : undefined
    const from: Where | undefined = unlabelledHere > 0 ? here : source ? { placeId: source.placeId, caseId: null } : undefined
    const id = back?.id ?? newId()
    void act(async () => {
      if (back) {
        await client.mutate('asset.reinstate', { id })
        await client.mutate('asset.move', { id, ...here })
        if (from) await client.mutate('stock.set', { modelId: m.id, ...from, qty: Math.max(0, unlabelledAt(m.id, from) - 1) })
      } else {
        if (source) await client.mutate('stock.move', { modelId: m.id, fromPlaceId: source.placeId, fromCaseId: null, toPlaceId: here.placeId, toCaseId: null, qty: 1 })
        await client.mutate('asset.add', { id, modelId: m.id, number, serial: '', ...here, notes: '', fromCount: !!from })
      }
    })
      .then(
        () => labelled({ assetId: id, modelId: m.id, number, fromCount: !!from }, { from }),
        (e: unknown) => say('warn', `${number} couldn't be put on a ${m.name}: ${e instanceof Error ? e.message : 'try again'}`)
      )
      .finally(() => putting.current.delete(number))
  }
  /** Undo of a label that went on by its scan: the item is marked as added by mistake, and what it came off is put back. */
  const takeOff = (l: ByScan) => {
    const name = w.models.find((m) => m.id === l.modelId)?.name ?? 'its item'
    void act(async () => {
      await client.mutate('asset.retire', { id: l.assetId, reason: 'mistake', note: '' })
      if (l.from) await client.mutate('stock.set', { modelId: l.modelId, ...l.from, qty: unlabelledAt(l.modelId, l.from) + 1 })
    }).then(
      () => {
        const was = latest()
        const counted = { ...was.counted }
        if (l.countedDown) counted[l.modelId] = (counted[l.modelId] ?? 0) + 1
        saveDraft({ ...was, scanned: was.scanned.filter((x) => x !== l.assetId), labelled: (was.labelled ?? []).filter((x) => x !== l.assetId), counted })
        say('quiet', `${l.number} is off the ${name} again. Scan it where it belongs and it goes back on.`)
      },
      (e: unknown) => say('warn', `${l.number} couldn't be taken off: ${e instanceof Error ? e.message : 'try again'}`)
    )
  }
  const keepSerial = (e: FormEvent, l: ByScan) => {
    e.preventDefault()
    const text = (serial ?? '').trim()
    if (!text) return setSerial(undefined)
    void act(() => client.mutate('asset.update', { id: l.assetId, serial: text })).then(
      () => say('ok', `${l.number}: maker's serial ${text} kept. Scan the next label.`),
      (err: unknown) => say('warn', `The serial couldn't be kept: ${err instanceof Error ? err.message : 'try again'}`)
    )
  }
  /** A label put on here: found, off the unlabelled count it came from, and the product offered for the next. */
  const labelled = (l: Labelled, byScan?: { from: Where | undefined }) => {
    const was = latest()
    const counted = { ...was.counted }
    // A number typed for those without a label here counted this one too: it has a label now, so it's one fewer.
    const countedDown = (counted[l.modelId] ?? 0) > 0
    if (countedDown) counted[l.modelId]! -= 1
    saveDraft({
      ...was,
      scanned: was.scanned.includes(l.assetId) ? was.scanned : [...was.scanned, l.assetId],
      unknown: was.unknown.filter((c) => c !== l.number),
      labelled: [...(was.labelled ?? []), l.assetId],
      labelAs: l.modelId,
      counted,
    })
    setLabelling(undefined)
    const name = w.models.find((m) => m.id === l.modelId)?.name ?? 'its item'
    say('ok', `${l.number} is on a ${name} now, and found. Scan the next label.`, byScan && { ...l, from: byScan.from, countedDown })
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const code = typed.trim()
    if (!code) return
    setTyped('')
    read(code)
  }

  const finish = () => {
    const now = latest()
    const by = signedIn ? (me?.id ?? null) : now.by
    const args = { id: now.id, startedAt: now.startedAt, finishedAt: new Date().toISOString(), by, ...compareCount(view, now) }
    void run(() => client.mutate('count.record', args)).then((ok) => {
      if (!ok) return
      saveDraft(undefined)
      location.hash = `#stock/count/${d.id}`
      // A place or case counted: sparks over its count's page as it opens (ADR 0229).
      celebrateDone('.app h1')
    })
  }

  const toFind = result.items.filter((i) => i.said === 'not-found' || i.said === 'repair')
  const found = result.items.filter((i) => i.said === 'found' || i.said === 'in-case')
  const extra = result.items.filter((i) => i.scanned && i.said !== 'found' && i.said !== 'in-case')
  const away = (said: CountItem['said']) => result.items.filter((i) => !i.scanned && i.said === said).length
  const awayWords = [away('out') && `${away('out')} out with jobs`, away('missing') && `${away('missing')} reported missing`].filter(Boolean)
  const recorded = (d.placeId ? w.places.find((p) => p.id === d.placeId)?.counted : w.assets.get(d.caseId ?? '')?.counted) ?? []
  const products = [...new Set([...recorded.map((s) => s.modelId), ...d.added])]

  return (
    <div className="app warehouse counting">
      <Top view={view} title="Stock" up={{ steps: [STOCK, { href: d.placeId ? `#stock/place/${d.placeId}` : `#stock/item/${d.caseId}`, label: name }], here: 'Counting' }} heading={`Counting ${name}`} />
      <section className="card" aria-label="Scanning">
        <p className="hint">
          Started {time(d.startedAt)}. Kept on {thisDevice()} until you finish, with or without signal.
          {!kept && ' This phone isn’t keeping it: its storage is full or blocked, so a reload would lose it.'}
        </p>
        {!known && <p className="warn-line">{d.placeId ? 'That place' : 'That case'} isn't on {thisDevice()}. It may still be on its way, or it was removed.</p>}
        <Who view={view} d={d} signedIn={signedIn} me={me?.name} onPick={(id) => (update({ by: id || null }), id && pick(id))} />
        <p className="count-tally">
          {result.summary.expected ? `${result.summary.found} of ${result.summary.expected} found` : 'No numbered items expected'}
        </p>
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
        {/* A label that went on by its scan alone: taken off again in one press until the next scan, and its maker's serial if it's worth having. */}
        {said?.undo &&
          (serial === undefined ? (
            <div className="actions by-scan">
              <button type="button" onClick={() => takeOff(said.undo!)}>
                Undo
              </button>
              <button type="button" className="link quiet" onClick={() => setSerial('')}>
                Add its maker's serial
              </button>
            </div>
          ) : (
            <form className="scan-row by-scan" onSubmit={(e) => keepSerial(e, said.undo!)} aria-label={`Maker's serial of ${said.undo.number}`}>
              <input value={serial} onChange={(e) => setSerial(e.target.value)} aria-label="Maker's serial" autoComplete="off" maxLength={100} enterKeyHint="done" autoFocus />
              <button type="submit">Keep</button>
            </form>
          ))}
        {labelling && (
          <LabelOnCount
            key={labelling}
            view={view}
            number={labelling}
            where={{ placeId: d.placeId, caseId: d.caseId }}
            product={d.labelAs}
            onLabelled={labelled}
            onClose={() => setLabelling(undefined)}
          />
        )}
        {(d.labelled?.length ?? 0) > 0 && <p className="hint">{plural(d.labelled!.length, 'label')} put on during this count.</p>}
        {toFind.length > 0 && <Numbers title={`Still to find (${toFind.length.toLocaleString('en-IE')})`} items={toFind} view={view} each="to find" />}
        {extra.length + d.unknown.length > 0 && (
          <div className="group">
            <h3 className="group">Not as recorded ({extra.length + d.unknown.length})</h3>
            <ul className="said-list">
              {extra.map((i) => (
                <li key={i.assetId}>
                  <b>{itemName(w.assets.get(i.assetId))}</b> {itemWords(view, i)}
                </li>
              ))}
              {d.unknown.map((code) => (
                <li key={code}>
                  <b>{code}</b> No item has this number.{' '}
                  {/* Only a label from a run set aside: the list keeps digits read as a number, which may have been a maker's serial. */}
                  {view.labels.runOf(code) && labelling !== code && (
                    <button type="button" className="link" onClick={() => setLabelling(code)}>
                      Put it on its item
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {found.length > 0 && (
          <details>
            <summary>Found ({found.length.toLocaleString('en-IE')})</summary>
            <Numbers items={found} view={view} each="found" />
          </details>
        )}
        {awayWords.length > 0 && <p className="hint">Not expected on the shelf: {awayWords.join(', ')}.</p>}
      </section>

      <CountedKit view={view} d={d} products={products} onChange={(counted) => update({ counted })} onAdd={(id) => update({ added: [...latest().added, id] })} />

      {/* Finish in reach while scrolling through what's still to find, in the bar kit from the notes uses (ADR 0067; audit,
          20 October 2026, finding 43): a full bay's 1,080 numbers put it forty screens down. */}
      {!discarding && (
        <div className="finish-bar">
          <Refusal error={error} />
          <button type="button" className="primary big" onClick={finish} disabled={!known}>
            Finish the count
          </button>
        </div>
      )}
      <section className="card finish">
        {discarding ? (
          <Confirm
            question={`Discard the count of ${name}? What was scanned and typed goes, and nothing is recorded.`}
            yes="Discard it"
            loss
            no="Keep counting"
            onYes={() => {
              saveDraft(undefined)
              // No longer under way, for everyone (ADR 0177).
              void act(() => client.mutate('count.end', { id: d.id })).catch(() => undefined)
              location.hash = d.placeId ? `#stock/place/${d.placeId}` : `#stock/item/${d.caseId}`
            }}
            onNo={() => setDiscarding(false)}
          />
        ) : (
          <>
            <p className="hint">Finishing compares it with the record and keeps it. What's different is put right afterwards, one tap each.</p>
            <button type="button" className="link danger" onClick={() => setDiscarding(true)}>
              Discard this count
            </button>
          </>
        )}
      </section>
    </div>
  )
}

/** Who's counting: the signed-in person, or picked from the staff while sign-in is off, as the Leave screen does. */
function Who({ view, d, signedIn, me, onPick }: { view: View; d: CountDraft; signedIn: boolean; me: string | undefined; onPick: (id: string) => void }) {
  if (signedIn) return <p className="hint">{me ? `Counted by ${me}.` : "Your account isn't matched to anyone on the Crew tab, so the count won't say who did it."}</p>
  return (
    <label className="field">
      Who's counting
      <select value={d.by ?? ''} onChange={(e) => onPick(e.target.value)}>
        <option value="">Not said</option>
        {view.leave.staff.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  )
}
