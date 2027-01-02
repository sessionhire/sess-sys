import {
  dayLabel,
  LONG_NEEDS_DAYS,
  money,
  newId,
  orderFileName,
  orderNumber,
  parseEuro,
  plural,
  SUBHIRE_DELIVERY,
  SUBHIRE_DELIVERY_LABELS,
  SUBHIRE_STATUS_LABELS,
  type CommandInput,
  type OrderLineView,
  type SubhireStage,
  type JobSupplier,
  type JobView,
  type OrderView,
  type SubhireDelivery,
  type View,
} from '@sh/shared'
import { useState, type FormEvent } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { GetFile } from '../GetFile.tsx'
import { Heading } from '../Icon.tsx'
import { More } from '../MoreMenu.tsx'
import { ProductPicker } from '../ProductPicker.tsx'
import { useAccess } from '../role.ts'
import { serverUrl } from '../server.ts'
import { StatusPill, type PillTone } from '../StatusPill.tsx'
import { supplierHref } from '../stock/Suppliers.tsx'
import { client } from '../sync.ts'
import { UnitBox } from '../UnitBox.tsx'
import { useToday } from '../view.ts'

/**
 * Sub-hire on a job's Kit tab (ADR 0254): for each supplier the job's kit
 * hires from, what it needs from them and the order to them, made from the
 * kit in one press, moved on as it's sent and confirmed, and printed as a
 * PDF on the letterhead for the office to send. Where the kit changes after
 * the order was made, it says what differs and puts the order right in one
 * press. Whoever sees money says what was agreed for each line; others see
 * the order without prices. The app sends nothing to the supplier.
 */
export function SubhireCard({ job, view }: { job: JobView; view: View }) {
  const { suppliers, unnamed } = view.subhire.job(job.id)
  const mayKit = useAccess().can('kit')
  if (suppliers.length === 0 && unnamed.length === 0) return null
  const toOrder = suppliers.filter((s) => !s.order && s.wanted.length > 0).length
  return (
    <section className="card subhire" aria-label="Sub-hire">
      <Heading icon="company">Sub-hire</Heading>
      <p className="subhire-figure">
        {toOrder
          ? `${plural(toOrder, 'supplier')} still to order from.`
          : suppliers.length
            ? 'Everything hired in is on an order.'
            : 'Nothing hired in has a supplier yet.'}
      </p>
      {unnamed.length > 0 && (
        <p className="hint">
          {unnamed.map((l) => `${l.subhireQty.toLocaleString('en-IE')} × ${l.model?.name ?? 'a product'}`).join(', ')} {unnamed.length === 1 ? 'is' : 'are'}{' '}
          subhired with no supplier named. Say who from on the line to order {unnamed.length === 1 ? 'it' : 'them'}.
        </p>
      )}
      <ul className="subhire-suppliers">
        {suppliers.map((s) => (
          <li key={s.key}>
            <FromSupplier job={job} s={s} mayKit={mayKit} />
          </li>
        ))}
      </ul>
    </section>
  )
}

const TONES: Record<OrderView['status'], PillTone> = { draft: 'pending', ordered: 'pending', confirmed: 'confirmed', cancelled: 'cancelled' }

/** One supplier's hire: on a job's Kit tab, or on a sub-hire over several shows' own page (ADR 0258), where `job` is undefined. */
export function FromSupplier({ job, s, mayKit, view }: { job: JobView | undefined; s: JobSupplier; mayKit: boolean; view?: View }) {
  const today = useToday()
  const o = s.order
  const mayStock = useAccess().can('stock')
  const [form, setForm] = useState<'make' | 'change' | 'confirm' | 'in' | 'returned' | undefined>()
  const [asking, setAsking] = useState<'remove' | 'cancel' | undefined>()
  const { run, error } = useAct()
  const what = (o ? o.lines.map((l) => ({ qty: l.qty, name: l.model?.name })) : s.wanted.map((w) => ({ qty: w.qty, name: w.model?.name })))
    .map((l) => `${l.qty.toLocaleString('en-IE')} × ${l.name ?? 'a product since removed'}`)
    .join(', ')
  const days =
    o && (o.inDay || o.backDay) ? `In ${o.inDay ? dayLabel(o.inDay, today) : 'to agree'}, back ${o.backDay ? dayLabel(o.backDay, today) : 'to agree'}` : ''
  const set = (changes: Omit<CommandInput<'subhireOrder.update'>, 'id'>) => o && run(() => client.mutate('subhireOrder.update', { id: o.id, ...changes }))
  const matchKit = () => set({ lines: s.wanted.map((w) => ({ modelId: w.modelId, qty: w.qty })) })

  return (
    <article className="subhire-supplier" aria-label={s.name}>
      <div className="subhire-head">
        <h3>
          <a href={supplierHref(s.from ?? { id: undefined, name: s.name })}>{s.name}</a>
        </h3>
        {o ? (
          <StatusPill tone={TONES[o.status]} pending={o.pending}>
            {orderNumber(o.number)} · {SUBHIRE_STATUS_LABELS[o.status]}
          </StatusPill>
        ) : (
          s.wanted.length > 0 && <StatusPill tone="pending">To order</StatusPill>
        )}
      </div>
      <p className="subhire-what">{what || 'Nothing on the kit from them any more.'}</p>
      {o && (
        <p className="muted">
          {[
            days,
            SUBHIRE_DELIVERY_LABELS[o.delivery],
            o.supplierRef && `their reference ${o.supplierRef}`,
            o.priced && (o.totalCents !== undefined ? money(o.totalCents) : 'prices to agree'),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      {o && s.differs.length > 0 && (
        <div className="alert subhire-differs" role="status">
          <p>
            The kit and the order differ:{' '}
            {s.differs
              .map((d) => `${d.model?.name ?? 'a product'}, ${d.kit.toLocaleString('en-IE')} on the kit and ${d.ordered.toLocaleString('en-IE')} on the order`)
              .join('; ')}
            .{o.status !== 'draft' && ' Send them the order again once it matches.'}
          </p>
          {mayKit && s.wanted.length > 0 && (
            <button type="button" onClick={matchKit}>
              Make the order match the kit
            </button>
          )}
        </div>
      )}
      {s.cancelled.length > 0 && <p className="hint">{s.cancelled.map((c) => orderNumber(c.number)).join(', ')} cancelled.</p>}
      {o && <KitWhere order={o} />}

      {form === 'in' && o ? (
        <CountForm order={o} stage="in" onDone={() => setForm(undefined)} />
      ) : form === 'returned' && o ? (
        <CountForm order={o} stage="returned" onDone={() => setForm(undefined)} />
      ) : !mayKit && !mayStock ? null : !mayKit ? (
        o && <StockActions order={o} setForm={setForm} />
      ) : form === 'make' || form === 'change' ? (
        <OrderForm job={job} s={s} view={view} order={form === 'change' ? o : undefined} onDone={() => setForm(undefined)} />
      ) : form === 'confirm' && o ? (
        <ConfirmForm order={o} onDone={() => setForm(undefined)} />
      ) : asking && o ? (
        <Confirm
          question={asking === 'remove' ? `Take away ${orderNumber(o.number)}?` : `Cancel ${orderNumber(o.number)} to ${s.name}?`}
          yes={asking === 'remove' ? 'Take it away' : 'Cancel the order'}
          no={asking === 'remove' ? 'Keep it' : 'Keep the order'}
          loss
          onYes={() => {
            setAsking(undefined)
            void (asking === 'remove' ? run(() => client.mutate('subhireOrder.remove', { id: o.id })) : set({ status: 'cancelled' }))
          }}
          onNo={() => setAsking(undefined)}
        >
          <p>
            {asking === 'remove'
              ? "It hasn't gone to them, so nothing is lost. Its number isn't given again."
              : 'Tell them yourself: the app sends nothing. The kit stays subhired from them, so a new order can be made.'}
          </p>
        </Confirm>
      ) : (
        <div className="actions">
          {!o && s.wanted.length > 0 && (
            <button type="button" className="primary" onClick={() => setForm('make')}>
              Make the order
            </button>
          )}
          {o?.status === 'draft' && (
            <button type="button" className="primary" onClick={() => set({ status: 'ordered' })}>
              Mark as ordered
            </button>
          )}
          {o?.status === 'ordered' && (
            <button type="button" className={o.totals.in ? '' : 'primary'} onClick={() => setForm('confirm')}>
              Mark as confirmed
            </button>
          )}
          {o && mayStock && <StockActions order={o} setForm={setForm} bare />}
          {o &&
            (o.pending || o.number === null ? (
              <span className="hint">The PDF is ready once this has synced.</span>
            ) : (
              <GetFile
                href={serverUrl(`/api/subhire/${encodeURIComponent(o.id)}/order.pdf?download=1`)}
                name={orderFileName(o.number, o.supplier)}
                label="Download the order"
                working="Getting the order…"
              />
            ))}
          {o && (
            <button type="button" onClick={() => setForm('change')}>
              Change
            </button>
          )}
          {o && (
            <More
              items={[
                ...(o.status === 'confirmed' ? [{ key: 'ordered', label: 'Mark as not confirmed', onChoose: () => void set({ status: 'ordered' }) }] : []),
                ...(o.status === 'ordered' ? [{ key: 'draft', label: 'Mark as not sent yet', onChoose: () => void set({ status: 'draft' }) }] : []),
                o.status === 'draft'
                  ? { key: 'remove', label: 'Take away…', loss: true, onChoose: () => setAsking('remove') }
                  : { key: 'cancel', label: 'Cancel the order…', loss: true, onChoose: () => setAsking('cancel') },
              ]}
            />
          )}
        </div>
      )}
      <Refusal error={error} />
    </article>
  )
}

interface LineText {
  modelId: string
  name: string
  qty: string
  price: string
}

interface OrderText {
  supplier: string
  delivery: SubhireDelivery
  inDay: string
  backDay: string
  notes: string
  lines: LineText[]
}

/**
 * A new order from what the kit needs from them, or a change to one: the days, how it gets here, how many and, for whoever
 * sees money, the prices. With no job, a sub-hire over several shows (ADR 0258): who from and what are said here, products
 * added one by one, and both days needed, as its kit counts as ours between them.
 */
export function OrderForm({
  job,
  s,
  order,
  view,
  onDone,
  onMade,
}: {
  job: JobView | undefined
  s: JobSupplier | undefined
  order: OrderView | undefined
  view?: View
  onDone: () => void
  onMade?: (id: string) => void
}) {
  const seesMoney = useAccess().can('money')
  const { run, error, refuse } = useAct()
  const long = !job
  const euro = (c: number | null | undefined) => (typeof c === 'number' ? (c / 100).toFixed(2).replace(/\.00$/, '') : '')
  const [blank] = useState(
    (): OrderText => ({
      supplier: s?.name ?? '',
      delivery: 'deliver',
      inDay: s?.span?.start ?? '',
      backDay: s?.span?.end ?? '',
      notes: '',
      lines: (s?.wanted ?? []).map((w) => ({ modelId: w.modelId, name: w.model?.name ?? 'A product since removed', qty: String(w.qty), price: '' })),
    }),
  )
  const { f, set, overtaken, seen } = useBoxes<OrderText>(
    'subhireOrder.update',
    order
      ? {
          supplier: order.supplier,
          delivery: order.delivery,
          inDay: order.inDay ?? '',
          backDay: order.backDay ?? '',
          notes: order.notes,
          lines: order.lines.map((l) => ({ modelId: l.modelId, name: l.model?.name ?? 'A product since removed', qty: String(l.qty), price: euro(l.cents) })),
        }
      : blank,
    { says: { delivery: (d) => `“${SUBHIRE_DELIVERY_LABELS[d]}”` } },
  )
  const { supplier, delivery, inDay, backDay, notes, lines } = f
  const setLines = (lines: LineText[]) => set({ lines })
  const setLine = (i: number, l: Partial<LineText>) => setLines(lines.map((x, j) => (j === i ? { ...x, ...l } : x)))
  const products = view?.warehouse.models ?? []
  const addLine = (modelId: string) => {
    if (lines.some((l) => l.modelId === modelId)) return
    const m = products.find((p) => p.id === modelId)
    setLines([...lines, { modelId, name: m?.name ?? 'A product', qty: '1', price: '' }])
  }

  const save = (e: FormEvent) => {
    e.preventDefault()
    const out: { modelId: string; qty: number; cents?: number | null }[] = []
    for (const l of lines) {
      const qty = Number(l.qty)
      if (!l.qty.trim() || qty === 0) continue
      if (!Number.isInteger(qty) || qty < 0) return refuse(`How many ${l.name} is a whole number.`)
      if (!seesMoney) {
        out.push({ modelId: l.modelId, qty })
        continue
      }
      const p = parseEuro(l.price)
      if ('reason' in p) return refuse(`${l.name}: ${p.reason}`)
      out.push({ modelId: l.modelId, qty, cents: p.cents })
    }
    const from = supplier.trim()
    if (long && !from) return refuse('Say who the kit is from.')
    if (out.length === 0) return refuse('An order needs something on it.')
    if (long && (!inDay || !backDay)) return refuse(LONG_NEEDS_DAYS)
    if (inDay && backDay && inDay > backDay) return refuse('The kit goes back on or after the day it comes in.')
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    const days = { inDay: inDay || null, backDay: backDay || null }
    const id = order?.id ?? newId()
    void run(() =>
      order
        ? client.mutate('subhireOrder.update', { id, delivery, ...days, lines: out, notes, ...(long && from !== order.supplier ? { supplier: from } : {}) }, seen)
        : client.mutate('subhireOrder.create', { id, projectId: job?.id ?? null, supplier: long ? from : s!.name, delivery, ...days, lines: out, notes }),
    ).then((ok) => {
      if (!ok) return
      if (!order && onMade) onMade(id)
      else onDone()
    })
  }

  return (
    <form
      className="grid-form subhire-form"
      onSubmit={save}
      aria-label={order ? `Change ${orderNumber(order.number)}` : long ? 'New sub-hire' : `Order from ${s!.name}`}
    >
      {long && (
        <label className="wide">
          Who from
          <input value={supplier} onChange={(e) => set({ supplier: e.target.value })} list="subhire-supplier-names" required maxLength={200} autoFocus={!order} />
          <datalist id="subhire-supplier-names">
            {(view?.suppliers.names ?? []).map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </label>
      )}
      <fieldset className="choices wide">
        <legend>How it gets here</legend>
        {SUBHIRE_DELIVERY.map((d) => (
          <label className="signal" key={d}>
            <input type="radio" name={`delivery-${order?.id ?? s?.key ?? 'new'}`} checked={delivery === d} onChange={() => set({ delivery: d })} />
            <span>{SUBHIRE_DELIVERY_LABELS[d]}</span>
          </label>
        ))}
      </fieldset>
      <label>
        In at our warehouse
        <input type="date" value={inDay} onChange={(e) => set({ inDay: e.target.value })} required={long} />
      </label>
      <label>
        Back to them
        <input type="date" value={backDay} min={inDay || undefined} onChange={(e) => set({ backDay: e.target.value })} required={long} />
      </label>
      {long && <p className="hint wide">Between these days its kit counts as ours: jobs in them can use it, and pick it with our own.</p>}
      <fieldset className="wide subhire-lines">
        <legend>What{seesMoney ? ', how many, and the price agreed for the whole hire' : ' and how many'}</legend>
        {lines.map((l, i) => (
          <div key={l.modelId} className="subhire-line">
            <span>{l.name}</span>
            <label>
              <span className="sr-only">How many {l.name}</span>
              <input inputMode="numeric" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} />
            </label>
            {seesMoney && (
              <label>
                <span className="sr-only">Price for {l.name}</span>
                <UnitBox unit="€" before>
                  <input inputMode="decimal" value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} placeholder="To agree" />
                </UnitBox>
              </label>
            )}
            {long && (
              <button type="button" className="link quiet" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label={`Remove ${l.name}`}>
                Remove
              </button>
            )}
          </div>
        ))}
        {long && <ProductPicker label={lines.length ? 'Add another product' : 'Add a product'} products={products} value="" onPick={addLine} />}
      </fieldset>
      <label className="wide">
        Notes for them
        <textarea value={notes} onChange={(e) => set({ notes: e.target.value })} rows={2} placeholder="Printed on the order, such as where to deliver to" />
      </label>
      <Refusal error={error} className="wide" />
      <div className="actions wide">
        <button type="submit" className="primary">
          {order ? 'Save the order' : long ? 'Make the sub-hire' : 'Make the order'}
        </button>
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/** Confirmed by them, with their reference if they gave one. */
function ConfirmForm({ order, onDone }: { order: OrderView; onDone: () => void }) {
  const { f, set, overtaken, seen } = useBoxes('subhireOrder.update', { supplierRef: order.supplierRef })
  const { run, error, refuse } = useAct()
  const save = (e: FormEvent) => {
    e.preventDefault()
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    void run(() => client.mutate('subhireOrder.update', { id: order.id, status: 'confirmed', supplierRef: f.supplierRef }, seen)).then((ok) => ok && onDone())
  }
  return (
    <form className="grid-form" onSubmit={save} aria-label={`Confirm ${orderNumber(order.number)}`}>
      <label className="wide">
        Their reference (optional)
        <input value={f.supplierRef} onChange={(e) => set({ supplierRef: e.target.value })} placeholder="From their confirmation" />
      </label>
      <Refusal error={error} className="wide" />
      <div className="actions wide">
        <button type="submit" className="primary">
          Mark as confirmed
        </button>
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/** Where an order's kit is (ADR 0255), all told, then anything short or damaged, product by product. */
function KitWhere({ order }: { order: OrderView }) {
  const t = order.totals
  if (t.in === 0 && t.out === 0) return null
  const n = (k: number) => k.toLocaleString('en-IE')
  const name = (l: OrderLineView) => l.model?.name ?? 'a product since removed'
  const all = [...order.lines, ...order.extra]
  const parts =
    t.returned >= t.in
      ? [`All ${n(t.in)} back to them`]
      : [
          `${n(t.in)} of ${n(t.ordered)} in`,
          t.out > 0 && `${n(t.out)} out with the job`,
          t.back > 0 && `${n(t.back)} back from it`,
          t.returned > 0 && `${n(t.returned)} back to them`,
        ]
  const short = order.lines.filter((l) => l.got.in < l.qty && l.got.in > 0)
  // Sent back to them with some never back from the job.
  const lost = all.filter((l) => l.got.returned > 0 && l.got.back < l.got.out)
  const damaged = all.filter((l) => l.got.damaged > 0 || l.got.note)
  return (
    <div className="subhire-kit">
      <p>
        <b>Their kit</b> {parts.filter(Boolean).join(' · ')}
        {order.pending && <span className="muted"> · waiting to sync</span>}
      </p>
      {short.length > 0 && <p className="hint">Short: {short.map((l) => `${n(l.qty - l.got.in)} × ${name(l)}`).join(', ')}.</p>}
      {lost.length > 0 && <p className="hint">Not back from the job: {lost.map((l) => `${n(l.got.out - l.got.back)} × ${name(l)}`).join(', ')}.</p>}
      {damaged.length > 0 && (
        <p className="hint">
          Back to them:{' '}
          {damaged
            .map((l) =>
              [l.got.damaged > 0 && `${n(l.got.damaged)} × ${name(l)} damaged`, l.got.note && `${l.got.damaged ? '' : `${name(l)}: `}${l.got.note}`]
                .filter(Boolean)
                .join(', '),
            )
            .join('; ')}
          .
        </p>
      )}
    </div>
  )
}

/** Booking their kit in, and sending it back to them: the warehouse's part, for whoever may change stock. */
function StockActions({ order, setForm, bare }: { order: OrderView; setForm: (f: 'in' | 'returned') => void; bare?: boolean }) {
  const t = order.totals
  if (order.status === 'cancelled' || order.pending || order.number === null) return null
  // The one next thing: booking in until it has come, then sending it back once it's back from the job.
  const bookIn = t.in < t.ordered && t.out === 0 && order.status !== 'draft'
  const sendBack = t.in > t.returned && t.out === t.back
  const buttons = (
    <>
      {t.in === 0 || bookIn ? (
        <button type="button" className={bookIn && order.status === 'confirmed' ? 'primary' : ''} onClick={() => setForm('in')}>
          Book in
        </button>
      ) : (
        t.returned < t.in && (
          <button type="button" onClick={() => setForm('in')}>
            Change what came in
          </button>
        )
      )}
      {t.in > 0 && t.returned < t.in && (
        <button type="button" className={sendBack && t.out > 0 ? 'primary' : ''} onClick={() => setForm('returned')}>
          Back to the supplier
        </button>
      )}
      {t.in > 0 && t.returned >= t.in && (
        <button type="button" className="link" onClick={() => setForm('returned')}>
          Change what went back
        </button>
      )}
    </>
  )
  return bare ? buttons : <div className="actions">{buttons}</div>
}

interface CountText {
  modelId: string
  name: string
  qty: string
  damaged: string
  note: string
  /** What the order says, or how many are with us, said beside the box. */
  of: number
}

/**
 * Their kit counted in from them, or back to them (ADR 0255): each product with how many, filled with what's expected, so
 * a delivery that's all there is one press. Going back, how many are damaged and a note for anything short or damaged.
 */
function CountForm({ order, stage, onDone }: { order: OrderView; stage: Extract<SubhireStage, 'in' | 'returned'>; onDone: () => void }) {
  const { run, error, refuse } = useAct()
  const back = stage === 'returned'
  const all = [...order.lines, ...order.extra]
  const { f, set, overtaken, seen } = useBoxes('subhireOrder.count', {
    lines: all.map((l): CountText => {
      const g = l.got
      // Going back: what came back from the job, and what never went out.
      const here = g.back + (g.in - g.out)
      const qty = back ? g.returned || here : g.in || l.qty
      return {
        modelId: l.modelId,
        name: l.model?.name ?? 'A product since removed',
        qty: String(qty),
        damaged: g.damaged ? String(g.damaged) : '',
        note: g.note,
        of: back ? g.in : l.qty,
      }
    }),
  })
  const { lines } = f
  const setLine = (i: number, l: Partial<CountText>) => set({ lines: lines.map((x, j) => (j === i ? { ...x, ...l } : x)) })
  const save = (e: FormEvent) => {
    e.preventDefault()
    const out: { modelId: string; qty: number; damaged?: number; note?: string }[] = []
    for (const l of lines) {
      const qty = Number(l.qty.trim() || '0')
      if (!Number.isInteger(qty) || qty < 0) return refuse(`How many ${l.name} is a whole number.`)
      if (!back) {
        out.push({ modelId: l.modelId, qty })
        continue
      }
      const damaged = Number(l.damaged.trim() || '0')
      if (!Number.isInteger(damaged) || damaged < 0) return refuse(`How many ${l.name} are damaged is a whole number.`)
      out.push({ modelId: l.modelId, qty, damaged, note: l.note })
    }
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    void run(() => client.mutate('subhireOrder.count', { id: order.id, stage, lines: out }, seen)).then((ok) => ok && onDone())
  }
  const which = `${orderNumber(order.number)} from ${order.supplier}`
  return (
    <form className="grid-form subhire-form subhire-count" onSubmit={save} aria-label={back ? `Back to ${order.supplier}` : `Book in ${which}`}>
      <fieldset className="wide subhire-lines">
        <legend>{back ? `What's going back to ${order.supplier}` : `What came in from ${order.supplier}`}</legend>
        {/* What each box is, said once above them, as the boxes themselves only have room for a number. */}
        <div className={`subhire-line head${back ? ' back' : ''}`} aria-hidden="true">
          <span />
          <small>{back ? 'Going back' : 'Came in'}</small>
          {back && <small>Damaged</small>}
        </div>
        {lines.map((l, i) => (
          <div key={l.modelId} className={`subhire-line${back ? ' back' : ''}`}>
            <span>
              {l.name}
              <small className="muted"> {back ? `${l.of.toLocaleString('en-IE')} came in` : `${l.of.toLocaleString('en-IE')} ordered`}</small>
            </span>
            <label>
              <span className="sr-only">How many {l.name}</span>
              <input inputMode="numeric" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} />
            </label>
            {back && (
              <>
                <label>
                  <span className="sr-only">How many {l.name} are damaged</span>
                  <input inputMode="numeric" value={l.damaged} onChange={(e) => setLine(i, { damaged: e.target.value })} placeholder="0" />
                </label>
                <label className="subhire-note">
                  <span className="sr-only">Note on {l.name}</span>
                  <input value={l.note} onChange={(e) => setLine(i, { note: e.target.value })} placeholder="Anything short or damaged" />
                </label>
              </>
            )}
          </div>
        ))}
      </fieldset>
      {back && <p className="hint wide">Tell them yourself about anything short or damaged: the app sends nothing.</p>}
      <Refusal error={error} className="wide" />
      <div className="actions wide">
        <button type="submit" className="primary">
          {back ? 'Back to the supplier' : 'Book in'}
        </button>
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}

type HiredSay = (tone: 'ok' | 'warn', text: string, more?: { undo?: { run: () => Promise<unknown>; said: string } }) => void

/**
 * Their kit on a job's pick list (ADR 0255), marked as the supplier's: once booked in, it goes out with ours and comes back
 * with it, counted in one press a product. What hasn't come in yet says so, and can be booked in from here.
 */
export function HiredIn({ view, jobId, mode, say, mayMove }: { view: View; jobId: string; mode: 'out' | 'in'; say: HiredSay; mayMove: boolean }) {
  const orders = view.subhire
    .job(jobId)
    .suppliers.map((s) => s.order)
    .filter((o): o is OrderView => !!o && o.status !== 'cancelled')
    .filter((o) => (mode === 'out' ? true : o.totals.out > 0))
  const [booking, setBooking] = useState<string>()
  const { run, error } = useAct()
  if (orders.length === 0) return null
  const n = (k: number) => k.toLocaleString('en-IE')
  const count = (o: OrderView, l: OrderLineView, to: number) => {
    const stage = mode === 'out' ? 'out' : 'back'
    const was = mode === 'out' ? l.got.out : l.got.back
    const name = l.model?.name ?? 'A product since removed'
    void run(() => client.mutate('subhireOrder.count', { id: o.id, stage, lines: [{ modelId: l.modelId, qty: to }] })).then((ok) => {
      if (!ok) return
      const many = `${n(Math.abs(to - was))} × ${name} from ${o.supplier}`
      say('ok', mode === 'out' ? `${many} counted out.` : `${many} counted back.`, {
        undo: {
          run: () => client.mutate('subhireOrder.count', { id: o.id, stage, lines: [{ modelId: l.modelId, qty: was }] }),
          said: mode === 'out' ? `${many} not counted out.` : `${many} not counted back.`,
        },
      })
    })
  }
  return (
    <div className="kit-group hired-in">
      {orders.map((o) => (
        <section key={o.id} aria-label={`Hired in from ${o.supplier}`}>
          <h3 className="group">
            Hired in from {o.supplier} <span className="muted">· {orderNumber(o.number)}</span>
          </h3>
          {booking === o.id ? (
            <CountForm order={o} stage="in" onDone={() => setBooking(undefined)} />
          ) : (
            mode === 'out' &&
            mayMove &&
            o.totals.in < o.totals.ordered &&
            o.totals.out === 0 &&
            !o.pending &&
            o.number !== null && (
              <div className="actions">
                <button type="button" onClick={() => setBooking(o.id)}>
                  {o.totals.in ? 'Change what came in' : 'Book in'}
                </button>
              </div>
            )
          )}
          {[...o.lines, ...o.extra].map((l) => {
            const g = l.got
            const name = l.model?.name ?? 'A product since removed'
            const left = mode === 'out' ? g.in - g.out : g.out - g.back
            const done = mode === 'out' ? g.in > 0 && left === 0 : left === 0
            const state =
              mode === 'out'
                ? g.in === 0
                  ? `Not in from ${o.supplier} yet`
                  : `${n(g.out)} of ${n(g.in)} out${g.in < l.qty ? `, ${n(l.qty - g.in)} short from them` : ''}`
                : `${n(g.back)} of ${n(g.out)} back`
            return (
              <article key={l.modelId} className={`pick-row hired${done ? ' done' : ''}`} aria-label={`${name} from ${o.supplier}`}>
                <header>
                  <div>
                    <b>{name}</b>
                    <p>
                      <span className="hired-tag">{o.supplier}'s</span> {state}
                    </p>
                  </div>
                  <div className="tally">
                    <span className="count">{mode === 'out' ? `${n(g.out)}/${n(Math.max(g.in, l.qty))}` : `${n(g.back)}/${n(g.out)}`}</span>
                  </div>
                </header>
                {mayMove && left > 0 && (
                  <div className="actions">
                    <button type="button" onClick={() => count(o, l, mode === 'out' ? g.in : g.out)}>
                      {mode === 'out' ? `Count out ${left > 1 ? n(left) : '1'}` : left > 1 ? `Count back all ${n(left)}` : 'Count back 1'}
                    </button>
                  </div>
                )}
              </article>
            )
          })}
        </section>
      ))}
      <Refusal error={error} />
    </div>
  )
}
