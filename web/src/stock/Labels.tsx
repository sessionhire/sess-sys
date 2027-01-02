import { keepText } from '../files.ts'
import {
  labelPayload,
  labelsCsv,
  MAX_RUN,
  newId,
  normaliseNumber,
  numberValue,
  itemCode,
  MAX_ITEM_NUMBER,
  plural,
  productCode,
  qrCode,
  readCode,
  runNumber,
  runNumbers,
  stockId,
  type LabelRunView,
  type LabelsView,
  type View,
  type WarehouseView,
} from '@sh/shared'
import { usePrintSheet } from '../printing.ts'
import { useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { when } from '../format.ts'
import { Empty } from '../Empty.tsx'
import { Top } from '../jobs/common.tsx'
import { useAccess } from '../role.ts'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { atLabel, findWhere, ProductChoices, productOfCode, useNewPlace, WhereChoices, whereNamed, whereProblem } from './common.tsx'
import { LABELS, STOCK } from '../Up.tsx'
import { StockViews } from '../Views.tsx'
import { labelledDuringCount } from './Counts.tsx'
import { Split } from '../Split.tsx'
import { useLabelLogo } from '../Picture.tsx'
import { useView } from '../view.ts'
import { wholeIn } from '../whole.ts'
import { ZebraPrint } from './ZebraPrint.tsx'
import { usePrinter } from './printer.ts'
import { PtouchRun } from './PtouchRun.tsx'

/**
 * Labels (ADR 0015). Numbers are set aside a run at a time (#stock/labels),
 * after a question saying how many, before their labels are printed, so
 * the next free number never lands on a label that isn't stuck on yet; a
 * run none of whose labels is on an item yet can be cancelled (audit
 * finding 19), which takes it off the list without ever giving its
 * numbers out again. A run prints here, or goes to a label maker as a
 * spreadsheet (#stock/labels/<id>); an item's own label prints from its
 * page; and a label from a run goes on an item when its number is scanned
 * or typed in the Stock search.
 */

/** How labels are laid out for the printer they go through. */
export const LAYOUTS = {
  kit: { name: 'Label printer, 57 × 32 mm', page: '57mm 32mm', perPage: 1 },
  wide: { name: 'Label printer, 50 × 25 mm', page: '50mm 25mm', perPage: 1 },
  long: { name: 'Label printer, 100 × 25 mm, bigger type', page: '100mm 25mm', perPage: 1 },
  square: { name: 'Label printer, 25 × 25 mm', page: '25mm 25mm', perPage: 1 },
  sheet: { name: 'A4 sheets of 65, 38 × 21 mm', page: 'A4', perPage: 65 },
} as const
export type Layout = keyof typeof LAYOUTS

/** The most labels printed here at once; a whole roll is a job for a label maker. */
export const MAX_PRINT = 500

const LAYOUT_KEY = 'sh.labels.layout'
/** The layout used last on this device, since it's usually the same printer. */
function savedLayout(): Layout {
  try {
    const saved = localStorage.getItem(LAYOUT_KEY)
    if (saved && saved in LAYOUTS) return saved as Layout
  } catch {
    // Storage blocked: the first layout, then.
  }
  return 'kit'
}

/** "SH-000101 to SH-000600", "SH-000101", or what it'll be until the server has set them aside. */
export const rangeLabel = (r: LabelRunView) =>
  !r.firstNumber ? 'Numbers when synced' : r.count === 1 ? r.firstNumber : `${r.firstNumber} to ${r.lastNumber}`

/** The same, breaking only between the numbers on a narrow screen. */
function Range({ r }: { r: LabelRunView }) {
  if (!r.firstNumber || r.count === 1) return <span className="nowrap">{rangeLabel(r)}</span>
  return (
    <>
      <span className="nowrap">{r.firstNumber}</span> to <span className="nowrap">{r.lastNumber}</span>
    </>
  )
}

/**
 * One label: the QR code, the number in large type, and whose it is: the
 * company's logo once there is one (ADR 0106), its name in words until
 * then; and on an item's own label, its product and stock code. A 25 mm
 * square has room for the logo and stock code on one line under a smaller
 * QR code, and no name or product.
 */
export function Label({ number, caption, code, logo, layout }: { number: string; caption?: string; code?: string; logo?: string; layout: Layout }) {
  const { size, path } = useMemo(() => qrCode(labelPayload(number)), [number])
  // The white space a scanner needs round the code, in modules; the label's own margin adds to it.
  const quiet = 2
  const side = size + quiet * 2
  return (
    <div className={`label ${layout}${layout === 'square' && (logo || code) ? ' with-foot' : ''}`}>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        className="qr"
        viewBox={`${-quiet} ${-quiet} ${side} ${side}`}
        shapeRendering="crispEdges"
        role="img"
        aria-label={`QR code for ${number}`}
      >
        <rect x={-quiet} y={-quiet} width={side} height={side} fill="#fff" />
        <path d={path} fill="#000" />
      </svg>
      <div className="words">
        {/* A code is longer than an SH- number (ADR 0195), so its type is a little smaller to fit the same label. */}
        <b className={number.length > 9 ? 'long-number' : undefined}>{number}</b>
        {layout === 'square' ? (
          // Room for one short line under the code: the logo and the stock code side by side.
          (logo || code) && (
            <span className="foot">
              {logo && <img className="logo" src={logo} alt="Session Hire" />}
              {code && <small className="code">{code}</small>}
            </span>
          )
        ) : (
          <>
            {logo ? <img className="logo" src={logo} alt="Session Hire" /> : <small>Session Hire</small>}
            {caption && <small className="caption">{caption}</small>}
            {code && <small className="code">{code}</small>}
          </>
        )}
      </div>
    </div>
  )
}

/**
 * Whether labels are printing, and the way to start: the print opens in the press itself, with the labels put on the page
 * first, and they come off it when it's done (printing.ts).
 */
export function usePrinting(printed?: () => void): [boolean, () => void] {
  const { printing, press } = usePrintSheet()
  return [!!printing, () => void press().then((ok) => ok && printed?.())]
}

/** What prints: the labels alone, a page the size given, with nothing else of the app on it. */
export function PrintSheet({ className, page, children }: { className: string; page: string; children: ReactNode }) {
  return createPortal(
    <div className={`print-sheet ${className}`}>
      <style>{`@page { size: ${page}; margin: 0; }`}</style>
      {children}
    </div>,
    document.body
  )
}

/**
 * Print labels on this device: a layout to suit the printer, the first few
 * at their real size, and all of them once Print is pressed. Only while
 * printing are they all on the page, and the printed page holds nothing
 * else.
 */
export function PrintLabels({
  numbers,
  caption,
  code,
  hold = false,
  other = false,
  onPrinted,
}: {
  numbers: readonly string[]
  caption?: string
  code?: string
  /** Not to be printed as it stands: something on the card has to be answered first. */
  hold?: boolean
  /** One of several ways on the page, and not the first: its button is a plain one, so the page keeps one filled button (ADR 0239). */
  other?: boolean
  /** The print was asked for, with these labels on the page. */
  onPrinted?: () => void
}) {
  const { office } = useView()
  const logo = useLabelLogo(office, { pure: office.logoBlackWhite })
  const [layout, setLayout] = useState<Layout>(savedLayout)
  const [printing, startPrint] = usePrinting(onPrinted)
  const choose = (l: Layout) => {
    setLayout(l)
    try {
      localStorage.setItem(LAYOUT_KEY, l)
    } catch {
      // Remembered for this page only.
    }
  }
  const { perPage, page } = LAYOUTS[layout]
  const pages: string[][] = []
  for (let i = 0; i < numbers.length; i += perPage) pages.push(numbers.slice(i, i + perPage))
  return (
    <div className="print-labels">
      <fieldset className="layouts">
        <legend>Printer</legend>
        {(Object.keys(LAYOUTS) as Layout[]).map((l) => (
          <label key={l} className="tick">
            <input type="radio" name="layout" checked={layout === l} onChange={() => choose(l)} />
            <span>{LAYOUTS[l].name}</span>
          </label>
        ))}
      </fieldset>
      <div className="preview" aria-label="Preview">
        {numbers.slice(0, 3).map((n) => (
          <Label key={n} number={n} caption={caption} code={code} logo={logo} layout={layout} />
        ))}
      </div>
      <p className="hint">Print at actual size, not fitted to the page.</p>
      <button type="button" className={other ? undefined : 'primary'} disabled={numbers.length === 0 || hold} onClick={startPrint}>
        {`Print ${plural(numbers.length, 'label')}`}
      </button>
      {printing && (
        <PrintSheet className={layout} page={page}>
          {pages.map((p) => (
            <div key={p[0]} className="page">
              {p.map((n) => (
                <Label key={n} number={n} caption={caption} code={code} logo={logo} layout={layout} />
              ))}
            </div>
          ))}
        </PrintSheet>
      )}
    </div>
  )
}


/** Every run of numbers set aside, and setting more aside. */
export function LabelsScreen({ view }: { view: View }) {
  const runs = view.labels.runs
  // Setting numbers aside is stock's (audit finding 9); printing them is anyone's.
  const mayReserve = useAccess().can('stock')
  return (
    <div className="app warehouse">
      <Top view={view} title="Stock" views={<StockViews view={view} current="labels" />} heading="Labels" />
      <Split
        side={
          // Not for a role that can't set them aside (audit, 5 November 2026, finding 74).
          mayReserve && (
          <section className="card" aria-label="Set numbers aside">
            <h2>Set numbers aside</h2>
            <p className="hint">
              Numbers are set aside before their labels are printed, here or by a label maker, so no other item gets them. Once a label is stuck on,
              scan or type it in the Stock search to put it on its item.
            </p>
            <SetAside labels={view.labels} />
          </section>
          )
        }
      >
        <section className="card" aria-label="Set aside">
          <h2>Set aside</h2>
          {runs.length === 0 && <Empty />}
          <ul className="job-list">
            {runs.map((r) => (
              <li key={r.id}>
                <a className="job-row" href={`#stock/labels/${r.id}`}>
                  <div>
                    <b>
                      <Range r={r} />
                    </b>
                    <p>{[productOf(r, view.warehouse)?.name, r.name, `set aside ${when(r.createdAt)}`].filter(Boolean).join(' · ')}</p>
                  </div>
                  <div className="side">
                    <Pending pending={r.pending} />
                    <small>
                      {r.used.toLocaleString('en-IE')} of {r.count.toLocaleString('en-IE')} on items
                    </small>
                  </div>
                </a>
              </li>
            ))}
          </ul>
        </section>
        {/* Several cables' heat-shrink labels in one run on a Brother P-touch, printed from the apps (ADR 0277, step 2). */}
        {mayReserve && <PtouchRun />}
      </Split>
    </div>
  )
}

function SetAside({ labels }: { labels: LabelsView }) {
  const [f, setF] = useState({ count: '', name: '' })
  // The count, said back before anything is set aside: a slip of a zero is 10,000 labels.
  const [asking, setAsking] = useState<number>()
  const { run, error, refuse } = useAct()
  const [lastId, setLastId] = useState('')
  const last = labels.runs.find((r) => r.id === lastId)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const count = Number(f.count)
    if (!Number.isInteger(count) || count < 1 || count > MAX_RUN) return refuse(`How many labels? From 1 to ${MAX_RUN.toLocaleString('en-IE')} at a time.`)
    setAsking(count)
  }
  const reserve = (count: number) => {
    setAsking(undefined)
    const id = newId()
    // A refusal brings what was typed back, unless the next run has been typed since.
    const cleared = { count: '', name: '' }
    setF(cleared)
    void run(() => client.mutate('labels.reserve', { id, count, name: f.name.trim(), notes: '' })).then((ok) => {
      if (ok) setLastId(id)
      else setF((now) => (now === cleared ? f : now))
    })
  }
  return (
    <form className="grid-form" onSubmit={submit} aria-label="Set numbers aside">
      <label>
        How many labels
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_RUN}
          value={f.count}
          onChange={(e) => setF({ ...f, count: e.target.value })}
          required
          disabled={asking !== undefined}
        />
      </label>
      <label>
        What for{' '}
        <input
          value={f.name}
          onChange={(e) => setF({ ...f, name: e.target.value })}
          placeholder="e.g. Label World roll"
          maxLength={200}
          disabled={asking !== undefined}
        />
      </label>
      <Refusal error={error} className="wide" />
      {last && !error && (
        <p className="added wide" role="status">
          {last.firstNumber ? (
            <>
              Set aside{' '}
              <a href={`#stock/labels/${last.id}`}>
                <Range r={last} />
              </a>
              .
            </>
          ) : (
            'Set aside. The numbers come from the server when it syncs.'
          )}
        </p>
      )}
      {asking !== undefined ? (
        <Confirm
          className="wide"
          // One verb for the one action, and what cancelling can't undo (audit, 20 October 2026, finding 101; ADR 0015).
          question={`Set aside ${plural(asking, 'number')}? Nothing else gets them. The numbers stay used even if the run is cancelled later.`}
          yes="Set them aside"
          no="Not yet"
          onYes={() => reserve(asking)}
          onNo={() => setAsking(undefined)}
        />
      ) : (
        // Plain, as every list's add is: the red fill is for the one next thing (UX sweep, 6 November 2026, move 1).
        <button type="submit" className="wide">
          Set numbers aside
        </button>
      )}
    </form>
  )
}

/** One run: what it's for, how far it's got, printing it here, and the spreadsheet for a label maker. */
export function RunScreen({ view, id }: { view: View; id: string }) {
  const r = view.labels.runs.find((x) => x.id === id)
  if (!r)
    return (
      <div className="app warehouse">
        <Top view={view} title="Stock" up={{ steps: [STOCK, LABELS] }} />
        <section className="card">
          <p className="empty">These labels aren't on the list. They were cancelled, or they're still on their way: check again once it says “Up to date”.</p>
        </section>
      </div>
    )
  return (
    <div className="app warehouse">
      <Top view={view} title="Stock" up={{ steps: [STOCK, LABELS] }} />
      <RunSummary r={r} product={productOf(r, view.warehouse)} />
      {r.firstNumber ? (
        <>
          <ZebraRun r={r} caption={productOf(r, view.warehouse)?.name} />
          <PrintRun r={r} caption={productOf(r, view.warehouse)?.name} />
          <ForLabelMaker r={r} />
        </>
      ) : (
        <section className="card">
          <p className="empty">The numbers come from the server, so these print once they've synced.</p>
        </section>
      )}
    </div>
  )
}

function RunSummary({ r, product }: { r: LabelRunView; product?: WarehouseView['models'][number] }) {
  const [editing, setEditing] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const { run, error } = useAct()
  const mayChange = useAccess().can('stock')
  const cancel = () => {
    setCancelling(false)
    void run(() => client.mutate('labels.cancel', { id: r.id })).then((ok) => {
      if (ok) location.hash = '#stock/labels'
    })
  }
  return (
    <section className="card">
      <header className="title">
        <h1 className="number">
          <Range r={r} />
        </h1>
        <Pending pending={r.pending} />
      </header>
      <dl className="facts">
        {product && (
          <div className="wide">
            <dt>Product</dt>
            <dd>
              <a href={`#stock/product/${product.id}/items`}>{product.name}</a>
            </dd>
          </div>
        )}
        <div>
          <dt>How many</dt>
          <dd>{r.count.toLocaleString('en-IE')}</dd>
        </div>
        <div>
          <dt>Printed</dt>
          <dd>{r.printed === 0 ? 'None yet' : r.printed >= r.count ? (r.count === 1 ? 'Yes' : `All ${r.count.toLocaleString('en-IE')}`) : `${r.printed.toLocaleString('en-IE')}, as far as ${runNumber(r, r.printed - 1)}`}</dd>
        </div>
        <div>
          <dt>On items</dt>
          <dd>{r.used === 0 ? 'None yet' : `${r.used.toLocaleString('en-IE')} so far`}</dd>
        </div>
        <div className="wide">
          <dt>What for</dt>
          <dd>{r.name || 'Not said'}</dd>
        </div>
        <div className="wide">
          <dt>Set aside</dt>
          <dd>{when(r.createdAt)}</dd>
        </div>
      </dl>
      {r.notes && <p className="notes">{r.notes}</p>}
      <Refusal error={error} />
      {!mayChange ? null : editing ? (
        <EditRun r={r} onDone={() => setEditing(false)} />
      ) : cancelling ? (
        <Confirm
          question={`Cancel the run ${rangeLabel(r)}? It comes off the list, and its ${r.count === 1 ? 'number is' : `${plural(r.count, 'number')} are`} never given out again.`}
          yes="Cancel the run"
          loss
          no="Keep it"
          onYes={cancel}
          onNo={() => setCancelling(false)}
        />
      ) : (
        <div className="actions">
          <button type="button" onClick={() => setEditing(true)}>
            Change details
          </button>
          {r.used === 0 && r.firstNumber && (
            <button type="button" className="link danger" onClick={() => setCancelling(true)}>
              Cancel the run
            </button>
          )}
        </div>
      )}
    </section>
  )
}

function EditRun({ r, onDone }: { r: LabelRunView; onDone: () => void }) {
  const { f, setF, overtaken, seen } = useBoxes('labels.update', { name: r.name, notes: r.notes })
  const { run, error, refuse } = useAct()
  const save = (e: FormEvent) => {
    e.preventDefault()
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    const name = f.name.trim()
    const notes = f.notes.trim()
    const changes = { ...(name !== r.name ? { name } : {}), ...(notes !== r.notes ? { notes } : {}) }
    if (Object.keys(changes).length === 0) return onDone()
    void run(() => client.mutate('labels.update', { id: r.id, ...changes }, seen)).then((ok) => ok && onDone())
  }
  return (
    <form className="grid-form" onSubmit={save}>
      <label className="wide">
        What for <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={200} />
      </label>
      <label className="wide">
        Notes <textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} maxLength={2000} />
      </label>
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

/** Where a run's next print starts, and how many: after what's printed already, or the whole run once all of it is. */
const nextToPrint = (r: LabelRunView, max: number) => {
  const at = r.printed > 0 && r.printed < r.count ? r.printed : 0
  return { from: r.firstNumber ? runNumber(r, at) : '', count: String(Math.min(r.count - at, max)) }
}

/**
 * Which of a run's numbers to print: from any of them, how many, and what's
 * wrong with that, if anything. It opens on the first label not printed yet
 * (ADR 0279), and moves on as labels are printed. A number printed already
 * is printed again only once the person says it replaces a spoilt label
 * (`hold` until then): two labels with one number, on two items, is the one
 * mistake labelling can't take back. `printed` tells the run how far a print
 * got, counted from the first label asked for.
 */
function useRunRange(r: LabelRunView, max: number, tooMany: string) {
  const [from, setFrom] = useState(() => nextToPrint(r, max).from)
  const [count, setCount] = useState(() => nextToPrint(r, max).count)
  const [again, setAgain] = useState(false)
  // Printed further, here or on another phone: on to the next ones.
  const [seen, setSeen] = useState(r.printed)
  if (seen !== r.printed) {
    setSeen(r.printed)
    const next = nextToPrint(r, max)
    setFrom(next.from)
    setCount(next.count)
    setAgain(false)
  }
  const start = normaliseNumber(from)
  const code = start ? readCode(start) : undefined
  // A product's run counts in its item numbers, "0123-004" being 4 (ADR 0195); SH- numbers in their own.
  const offset = !start ? -1 : r.prefix ? (code?.prefix === r.prefix ? code.item - r.first! : -1) : code ? -1 : numberValue(start) - r.first!
  const n = Number(count)
  const problem =
    offset < 0 || offset >= r.count
      ? `From one of these: ${rangeLabel(r)}.`
      : !Number.isInteger(n) || n < 1
        ? 'How many to print?'
        : n > max
          ? tooMany
          : offset + n > r.count
            ? `Only ${r.count - offset} from ${start} to ${r.lastNumber}.`
            : ''
  const numbers = problem ? [] : runNumbers(r, offset, offset + n)
  // Those of them printed already: the first `r.printed` of the run.
  const twice = problem ? 0 : Math.max(0, Math.min(offset + n, r.printed) - offset)
  const hold = twice > 0 && !again
  const { run } = useAct()
  const printed = (labels: number) => {
    if (problem || labels < 1 || offset + labels <= r.printed) return
    void run(() => client.mutate('labels.printed', { id: r.id, upTo: offset + labels }))
  }
  const fields = (
    <div className="grid-form run-range">
      <label>
        From <input value={from} onChange={(e) => setFrom(e.target.value)} autoComplete="off" autoCapitalize="characters" />
      </label>
      <label>
        How many <input type="number" inputMode="numeric" min={1} max={max} value={count} onChange={(e) => setCount(e.target.value)} />
      </label>
      {problem && <p className="alert wide">{problem}</p>}
      {twice > 0 && (
        <div className="wide printed-already">
          <p className="warn-line">
            {twice === numbers.length
              ? twice === 1
                ? `${numbers[0]} has been printed already.`
                : `${numbers[0]} to ${numbers[twice - 1]} have been printed already.`
              : `${plural(twice, 'label')} of these, ${numbers[0]}${twice > 1 ? ` to ${numbers[twice - 1]}` : ''}, ${twice === 1 ? 'has' : 'have'} been printed already.`}{' '}
            Two labels with one number must never go on two items.
          </p>
          <label className="tick">
            <input type="checkbox" checked={again} onChange={(e) => setAgain(e.target.checked)} />
            <span>Print {twice === 1 ? 'it' : 'them'} again, to replace {twice === 1 ? 'a label' : 'labels'} that spoilt</span>
          </label>
        </div>
      )}
    </div>
  )
  return { numbers, fields, hold, printed }
}

/** Some or all of a run on the Zebra label printer (ADR 0178): the whole run at once if need be. */
function ZebraRun({ r, caption, auto = false }: { r: LabelRunView; caption?: string; auto?: boolean }) {
  const { numbers, fields, hold, printed } = useRunRange(r, r.count, '')
  const labels = numbers.map((number) => ({ number, caption }))
  const file = `session-hire-labels-${numbers[0] ?? r.firstNumber}-to-${numbers.at(-1) ?? r.lastNumber}`
  // On a product's own card, straight after its codes were set aside to be printed: no card of its own, and sent by itself.
  if (auto)
    return (
      <div className="print-at-once" role="group" aria-label="On the label printer">
        {r.printed > 0 && fields}
        <ZebraPrint labels={labels} file={file} hold={hold} onSent={printed} auto={r.printed === 0} />
      </div>
    )
  return (
    <section className="card" aria-label="On the label printer">
      <h2>On the label printer</h2>
      <p className="hint">The warehouse label printer: the whole run in one go if you like, as the printer itself draws them.</p>
      {fields}
      <ZebraPrint labels={labels} file={file} hold={hold} onSent={printed} />
    </section>
  )
}

/** Some or all of a run, up to 500 at a time, from any of its numbers, through the browser. */
function PrintRun({ r, caption }: { r: LabelRunView; caption?: string }) {
  const { numbers, fields, hold, printed } = useRunRange(r, MAX_PRINT, `Up to ${MAX_PRINT} at a time here. A whole roll goes on the label printer, or to a label maker.`)
  return (
    <section className="card" aria-label="On another printer">
      <h2>On another printer</h2>
      <p className="hint">Another label printer, or A4 sheets of labels in an office printer, through this device's print dialog.</p>
      {fields}
      <PrintLabels numbers={numbers} caption={caption} hold={hold} other onPrinted={() => printed(numbers.length)} />
    </section>
  )
}

/** The whole run as a spreadsheet, made on this device. */
function ForLabelMaker({ r }: { r: LabelRunView }) {
  const { run } = useAct()
  const download = () => {
    void keepText(`session-hire-labels-${r.firstNumber}-to-${r.lastNumber}.csv`, labelsCsv(runNumbers(r)))
    // A label maker makes the whole run from it: all of it counts as printed from here on.
    if (r.printed < r.count) void run(() => client.mutate('labels.printed', { id: r.id, upTo: r.count }))
  }
  return (
    <section className="card" aria-label="For a label maker">
      <h2>For a label maker</h2>
      <p className="hint">
        A spreadsheet of all {plural(r.count, 'label')}, a row each: the number to print under the QR code, and what the QR code holds. Label makers
        print rolls and metal tags from one, and so does a label printer's own software.
      </p>
      <button type="button" onClick={download}>
        Download the spreadsheet
      </button>
    </section>
  )
}

/** What labelling remembers between labels: the product and where, since it goes a shelf at a time. */
export interface ClaimMemory {
  product: string
  where: string
}

/**
 * A label that isn't on anything yet, scanned or typed in the Stock search:
 * say which product it's on and where that's kept, and it becomes that
 * product's item with this number, one of those counted there if some are.
 */
export function ClaimLabel({
  number,
  view,
  memory,
  productField,
  onClaimed,
}: {
  number: string
  view: View
  memory: RefObject<ClaimMemory>
  productField: RefObject<HTMLInputElement | null>
  onClaimed: (id: string) => void
}) {
  const w = view.warehouse
  const [f, setF] = useState(memory.current)
  const [fromCount, setFromCount] = useState(true)
  // The maker's serial, if it's worth having (ADR 0175): never carried over to the next label.
  const [serial, setSerial] = useState('')
  const { run: tryTo, error, refuse } = useAct()
  const { ask, question, asking } = useNewPlace(w)
  const run = view.labels.runOf(number)
  // A code names its product (ADR 0195), so nobody has to.
  const coded = readCode(number)
  const owner = coded && productOfCode(number, w)
  const m = owner || findProduct(f.product, w)
  const known = findWhere(f.where, w)
  const countedThere = m && known ? (m.counted.find((s) => s.id === stockId(m.id, known))?.qty ?? 0) : 0
  const beyond = !coded && !run && view.labels.next && numberValue(number) >= numberValue(view.labels.next)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!m) return refuse(f.product.trim() ? `No product is called ${f.product.trim()}. Add it on the Stock tab first.` : 'Which product is it on?')
    if (m.tracking !== 'serialised') return refuse(`${m.name} is counted, not numbered. Change it to numbered to label them one by one.`)
    const problem = whereProblem(f.where, w)
    if (problem) return refuse(problem)
    const id = newId()
    const one = countedThere > 0 && fromCount
    // A code's product isn't carried over: it's what was typed that the next label without a code needs.
    memory.current = { product: owner ? f.product : m.name, where: f.where }
    const go = () =>
      void tryTo(async () => {
        const where = (await whereNamed(f.where, w)) ?? { placeId: null, caseId: null }
        await client.mutate('asset.add', { id, modelId: m.id, number, serial: serial.trim(), ...where, notes: '', fromCount: one })
        labelledDuringCount({ assetId: id, modelId: m.id, fromCount: one }, where)
      }).then((ok) => ok && onClaimed(id))
    if (!ask(f.where, go)) go()
  }

  return (
    <form className="grid-form claim" onSubmit={submit} aria-label={`Put ${number} on an item`}>
      <h3 className="wide">{number} isn't on anything yet</h3>
      <p className="hint wide">
        {owner
          ? `A label for ${owner.name}. Where is it kept?`
          : coded
            ? `No product's codes start ${coded.prefix}, so check the label. Which product is it on?`
            : run
              ? `It's one of the labels set aside ${when(run.createdAt)}${run.name ? ` for ${run.name}` : ''}. Which product is it on?`
              : beyond
                ? `No label with ${number} has been printed here or given out yet, so check the label. Which product is it on?`
                : 'Which product is it on?'}
      </p>
      {!owner && (
        <label>
          Product{' '}
          <input
            ref={productField}
            list="product-names"
            value={f.product}
            onChange={(e) => setF({ ...f, product: e.target.value })}
            onFocus={(e) => e.target.select()}
            placeholder="e.g. d&b Y10P"
            autoComplete="off"
            required
            disabled={asking}
          />
        </label>
      )}
      <label>
        Where it's kept{' '}
        {/* With no product to ask, the scan's Enter lands here, so a second Enter puts it on (ADR 0195). */}
        <input
          ref={owner ? productField : undefined}
          list="where-choices"
          value={f.where}
          onChange={(e) => setF({ ...f, where: e.target.value })}
          placeholder="A place, or a case's number"
          disabled={asking}
        />
      </label>
      {countedThere > 0 && known && (
        <label className="wide tick">
          <input type="checkbox" checked={fromCount} onChange={(e) => setFromCount(e.target.checked)} />
          <span>
            One of the {countedThere.toLocaleString('en-IE')} counted {atLabel(known, w)}, not labelled until now
          </span>
        </label>
      )}
      <Refusal error={error} className="wide" />
      {question ?? (
        <button type="submit" className="primary wide">
          {/* The product named, as it's carried over from the last label: a shelf of something else shows here before it's pressed. */}
          Put {number} on {m ? `a ${m.name}` : 'it'}
        </button>
      )}
      {/* Below the button, so the scan-and-press of a shelf stays in reach (ADR 0175). */}
      <label className="wide">
        Maker's serial <small>If it has one worth keeping, before the button above. A scanner can read it in here.</small>
        <input value={serial} onChange={(e) => setSerial(e.target.value)} autoComplete="off" maxLength={100} disabled={asking} />
      </label>
      <ProductChoices w={w} />
      <WhereChoices w={w} />
    </form>
  )
}

/** The product a run of codes is for (ADR 0195); none for SH- numbers. */
const productOf = (r: LabelRunView, w: WarehouseView) => (r.modelId ? w.models.find((m) => m.id === r.modelId) : undefined)

/**
 * A product's own labels (ADR 0195): its next codes, set aside so no other
 * item gets them and then printed from their run, as many as are still
 * without a label to start with. Those set aside before are listed, with
 * how many are on items.
 */
export function ProductLabels({ m, view }: { m: WarehouseView['models'][number]; view: View }) {
  const prefix = productCode(m)
  const runs = view.labels.runs.filter((r) => r.modelId === m.id)
  const [count, setCount] = useState(String(Math.min(Math.max(1, m.countedTotal), MAX_ITEM_NUMBER)))
  const [asking, setAsking] = useState<number>()
  const { run, error, refuse } = useAct()
  const [lastId, setLastId] = useState('')
  const last = runs.find((r) => r.id === lastId)
  // With the label printer connected, one press sets the codes aside and prints them (the labelling review, step 5).
  const { printer } = usePrinter()
  const mayPrint = useAccess().can('stock')
  const atOnce = !!printer?.on && printer.paired && printer.connected && mayPrint
  // Whether the codes being asked about, or just set aside, are to be printed without another press.
  const [printing, setPrinting] = useState(false)
  if (!prefix) return null
  const typed = wholeIn(count, 1, MAX_ITEM_NUMBER)
  // As many as the product has items, or a handful, is nobody's slip: more than that is said back first.
  const plenty = Math.max(m.total, 10)
  const reserve = (n: number, print: boolean) => {
    setAsking(undefined)
    setPrinting(print)
    const id = newId()
    void run(() => client.mutate('labels.reserve', { id, count: n, name: '', notes: '', modelId: m.id })).then((ok) => ok && setLastId(id))
  }
  const start = (print: boolean) => {
    if (typed === undefined) return refuse(`How many labels? From 1 to ${MAX_ITEM_NUMBER} at a time.`)
    if (print && typed <= plenty) return reserve(typed, true)
    setPrinting(print)
    setAsking(typed)
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    start(atOnce)
  }
  return (
    <section className="card" aria-label="Labels">
      <h2>Labels</h2>
      <p className="hint">
        Its codes start {prefix}, then the item's own number: {itemCode(prefix, 1)}, {itemCode(prefix, 2)} and on. {atOnce ? 'Printing sets them aside' : 'Set some aside to print them'}, so no other
        item gets them, then scan each as it goes on.
      </p>
      {runs.length > 0 && (
        <ul className="job-list">
          {runs.map((r) => (
            <li key={r.id}>
              <a className="job-row" href={`#stock/labels/${r.id}`}>
                <div>
                  <b>
                    <Range r={r} />
                  </b>
                  <p>{`set aside ${when(r.createdAt)}`}</p>
                </div>
                <div className="side">
                  <Pending pending={r.pending} />
                  <small>
                    {r.used.toLocaleString('en-IE')} of {r.count.toLocaleString('en-IE')} on items
                  </small>
                </div>
              </a>
            </li>
          ))}
        </ul>
      )}
      <form className="grid-form" onSubmit={submit} aria-label="Set codes aside">
        <label>
          How many labels
          <input type="text" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} disabled={asking !== undefined || (!!last && printing && !error)} />
        </label>
        <Refusal error={error} className="wide" />
        {last && !error && (
          <p className="added wide" role="status">
            {last.firstNumber ? (
              <>
                Set aside{' '}
                <a href={`#stock/labels/${last.id}`}>
                  <Range r={last} />
                </a>
                {printing ? '.' : '. Open them to print.'}
              </>
            ) : printing ? (
              'Set aside. They print when the codes come from the server.'
            ) : (
              'Set aside. The codes come from the server when it syncs.'
            )}
          </p>
        )}
        {asking !== undefined ? (
          <Confirm
            className="wide"
            question={
              printing
                ? `Set aside and print ${plural(asking, 'code')} for ${m.name}? Nothing else gets them.`
                : `Set aside ${plural(asking, 'code')} for ${m.name}? Nothing else gets them, even if they're never printed.`
            }
            yes={printing ? `Print ${plural(asking, 'label')}` : 'Set them aside'}
            no="Not yet"
            onYes={() => reserve(asking, printing)}
            onNo={() => setAsking(undefined)}
          />
        ) : last && printing && !error ? (
          // Just printed: the button that made them is gone, so a second press can't make the same labels again under new codes.
          <button
            type="button"
            className="link quiet wide"
            onClick={() => {
              setLastId('')
              setPrinting(false)
            }}
          >
            Set aside more codes
          </button>
        ) : atOnce ? (
          <div className="wide actions">
            <button type="submit" className="primary">
              {typed === undefined ? 'Print labels' : `Print ${plural(typed, 'label')}`}
            </button>
            <button type="button" className="link quiet" onClick={() => start(false)}>
              Set aside without printing
            </button>
          </div>
        ) : (
          <button type="submit" className="wide">
            Set codes aside
          </button>
        )}
      </form>
      {/* After the form, not in it: the printer's part has a form of its own in the phone app. */}
      {last?.firstNumber && printing && !error && <ZebraRun key={last.id} r={last} caption={m.name} auto />}
    </section>
  )
}

/**
 * On a count, the labels for those of a numbered product counted there
 * without one (the labelling review, step 8): the number the person typed is
 * how many, so one press sets that many of the product's codes aside and
 * sends them to the label printer, and nobody leaves the count to make them.
 * Labels set aside for the product and not on items yet count towards it, so
 * a second press, a reload or a label stuck on never prints the same shelf
 * twice. Nothing here shows what the record holds: the count stays blind.
 */
export function CountLabels({ m, view, need }: { m: WarehouseView['models'][number]; view: View; need: number }) {
  const prefix = productCode(m)
  const runs = view.labels.runs.filter((r) => r.modelId === m.id)
  const [asking, setAsking] = useState<number>()
  const [lastId, setLastId] = useState('')
  const { run, error } = useAct()
  const { printer } = usePrinter()
  const mayPrint = useAccess().can('stock')
  if (!prefix || m.tracking !== 'serialised' || !mayPrint) return null
  const atOnce = !!printer?.on && printer.paired && printer.connected
  const last = runs.find((r) => r.id === lastId)
  // Set aside for this product and not on an item yet: printed and waiting to be stuck on, or still to print.
  const waiting = runs.filter((r) => r.used < r.count)
  const spare = waiting.reduce((n, r) => n + r.count - r.used, 0)
  const more = Math.min(need - spare, MAX_ITEM_NUMBER)
  const reserve = (n: number) => {
    setAsking(undefined)
    const id = newId()
    setLastId(id)
    void run(() => client.mutate('labels.reserve', { id, count: n, name: '', notes: '', modelId: m.id })).then((ok) => ok || setLastId(''))
  }
  // As many as the product has, or a handful, is nobody's slip: more than that is said back first, as on the product's page.
  const start = (n: number) => (n <= Math.max(m.total, 10) ? reserve(n) : setAsking(n))
  if (need < 1 && !lastId) return null
  return (
    <div className="count-labels" role="group" aria-label={`Labels for ${m.name}`}>
      <Refusal error={error} />
      {lastId && !error ? (
        <>
          <p className="added" role="status">
            {last?.firstNumber ? (
              <>
                Set aside{' '}
                <a href={`#stock/labels/${last.id}`}>
                  <Range r={last} />
                </a>
                . Stick each on and scan it.
              </>
            ) : (
              'Set aside. They print when the codes come from the server.'
            )}
          </p>
          {last?.firstNumber && <ZebraRun key={last.id} r={last} caption={m.name} auto />}
        </>
      ) : (
        <>
          {spare > 0 && (
            <p className="hint">
              {plural(spare, 'label')} set aside for it {spare === 1 ? "isn't" : "aren't"} on {spare === 1 ? 'an item' : 'items'} yet.{' '}
              <a href={`#stock/labels/${waiting[0]!.id}`}>Open {spare === 1 ? 'it' : waiting.length === 1 ? 'them' : 'the first of them'}</a>
            </p>
          )}
          {asking !== undefined ? (
            <Confirm
              question={`Set aside${atOnce ? ' and print' : ''} ${plural(asking, 'code')} for ${m.name}? Nothing else gets them.`}
              yes={atOnce ? `Print ${plural(asking, 'label')}` : 'Set them aside'}
              no="Not yet"
              onYes={() => reserve(asking)}
              onNo={() => setAsking(undefined)}
            />
          ) : (
            more > 0 && (
              <button type="button" onClick={() => start(more)}>
                {atOnce ? 'Print' : 'Set aside'} {spare > 0 ? `${more.toLocaleString('en-IE')} more ${more === 1 ? 'label' : 'labels'}` : plural(more, 'label')}
                {atOnce ? '' : ' to print'}
              </button>
            )
          )}
        </>
      )}
    </div>
  )
}

const findProduct = (name: string, w: WarehouseView) => w.models.find((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase())
