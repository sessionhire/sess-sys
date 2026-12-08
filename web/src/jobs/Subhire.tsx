import {
  dayLabel,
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
  type JobSupplier,
  type JobView,
  type OrderView,
  type SubhireDelivery,
  type View,
} from '@sh/shared'
import { useState, type FormEvent } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { GetFile } from '../GetFile.tsx'
import { Heading } from '../Icon.tsx'
import { More } from '../MoreMenu.tsx'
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

function FromSupplier({ job, s, mayKit }: { job: JobView; s: JobSupplier; mayKit: boolean }) {
  const today = useToday()
  const o = s.order
  const [form, setForm] = useState<'make' | 'change' | 'confirm' | undefined>()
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

      {!mayKit ? null : form === 'make' || form === 'change' ? (
        <OrderForm job={job} s={s} order={form === 'change' ? o : undefined} onDone={() => setForm(undefined)} />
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
            <button type="button" className="primary" onClick={() => setForm('confirm')}>
              Mark as confirmed
            </button>
          )}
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

/** A new order from what the kit needs from them, or a change to one: the days, how it gets here, how many and, for whoever sees money, the prices. */
function OrderForm({ job, s, order, onDone }: { job: JobView; s: JobSupplier; order: OrderView | undefined; onDone: () => void }) {
  const seesMoney = useAccess().can('money')
  const { run, error, refuse } = useAct()
  const [delivery, setDelivery] = useState<SubhireDelivery>(order?.delivery ?? 'deliver')
  const [inDay, setInDay] = useState(order ? (order.inDay ?? '') : (s.span?.start ?? ''))
  const [backDay, setBackDay] = useState(order ? (order.backDay ?? '') : (s.span?.end ?? ''))
  const [notes, setNotes] = useState(order?.notes ?? '')
  const euro = (c: number | null | undefined) => (typeof c === 'number' ? (c / 100).toFixed(2).replace(/\.00$/, '') : '')
  const [lines, setLines] = useState<LineText[]>(
    order
      ? order.lines.map((l) => ({ modelId: l.modelId, name: l.model?.name ?? 'A product since removed', qty: String(l.qty), price: euro(l.cents) }))
      : s.wanted.map((w) => ({ modelId: w.modelId, name: w.model?.name ?? 'A product since removed', qty: String(w.qty), price: '' })),
  )
  const setLine = (i: number, l: Partial<LineText>) => setLines(lines.map((x, j) => (j === i ? { ...x, ...l } : x)))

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
    if (out.length === 0) return refuse('An order needs something on it.')
    if (inDay && backDay && inDay > backDay) return refuse('The kit goes back on or after the day it comes in.')
    const days = { inDay: inDay || null, backDay: backDay || null }
    void run(() =>
      order
        ? client.mutate('subhireOrder.update', { id: order.id, delivery, ...days, lines: out, notes })
        : client.mutate('subhireOrder.create', { id: newId(), projectId: job.id, supplier: s.name, delivery, ...days, lines: out, notes }),
    ).then((ok) => ok && onDone())
  }

  return (
    <form className="grid-form subhire-form" onSubmit={save} aria-label={order ? `Change ${orderNumber(order.number)}` : `Order from ${s.name}`}>
      <fieldset className="choices wide">
        <legend>How it gets here</legend>
        {SUBHIRE_DELIVERY.map((d) => (
          <label className="signal" key={d}>
            <input type="radio" name={`delivery-${s.key}`} checked={delivery === d} onChange={() => setDelivery(d)} />
            <span>{SUBHIRE_DELIVERY_LABELS[d]}</span>
          </label>
        ))}
      </fieldset>
      <label>
        In at our warehouse
        <input type="date" value={inDay} onChange={(e) => setInDay(e.target.value)} />
      </label>
      <label>
        Back to them
        <input type="date" value={backDay} min={inDay || undefined} onChange={(e) => setBackDay(e.target.value)} />
      </label>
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
          </div>
        ))}
      </fieldset>
      <label className="wide">
        Notes for them
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Printed on the order, such as where to deliver to" />
      </label>
      <Refusal error={error} className="wide" />
      <button type="submit" className="primary">
        {order ? 'Save the order' : 'Make the order'}
      </button>
      <button type="button" className="link quiet" onClick={onDone}>
        Cancel
      </button>
    </form>
  )
}

/** Confirmed by them, with their reference if they gave one. */
function ConfirmForm({ order, onDone }: { order: OrderView; onDone: () => void }) {
  const [ref, setRef] = useState(order.supplierRef)
  const { run, error } = useAct()
  const save = (e: FormEvent) => {
    e.preventDefault()
    void run(() => client.mutate('subhireOrder.update', { id: order.id, status: 'confirmed', supplierRef: ref })).then((ok) => ok && onDone())
  }
  return (
    <form className="grid-form" onSubmit={save} aria-label={`Confirm ${orderNumber(order.number)}`}>
      <label className="wide">
        Their reference (optional)
        <input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="From their confirmation" />
      </label>
      <Refusal error={error} className="wide" />
      <button type="submit" className="primary">
        Mark as confirmed
      </button>
      <button type="button" className="link quiet" onClick={onDone}>
        Cancel
      </button>
    </form>
  )
}
