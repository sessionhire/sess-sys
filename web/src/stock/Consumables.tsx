import {
  addDays,
  CONSUMABLE_USE_DAYS,
  DEPARTMENT_LABELS,
  nameWithLength,
  newId,
  plural,
  runningLow,
  toOrder,
  type JobView,
  type ModelView,
  type View,
} from '@sh/shared'
import { useState, type FormEvent } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { Heading } from '../Icon.tsx'
import { Top } from '../jobs/common.tsx'
import { useAccess } from '../role.ts'
import { SearchField } from '../SearchField.tsx'
import { StatusPill, Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { useToday } from '../view.ts'
import { StockViews } from '../Views.tsx'
import { SavedLine } from './common.tsx'
import { onHand } from './consumablesLow.ts'

/**
 * Consumables (ADR 0285): counted kit used up on jobs, such as gaffer tape, batteries and haze fluid. One job each:
 * - Stock › Consumables (#stock/consumables): see what is running low before a job finds out, and get more on the
 *   purchase list in one press. Running low is amber, as someone has a call to make; the rest is quiet.
 * - A product's Used up on jobs card: mark a counted product as one, with the level to order more at.
 * - A job's Used up on this job card: once its kit is back, what went out and didn't come back is what it used, settled
 *   in one press (Default Effect: the amount offered is what didn't come back), so it comes off the stock instead of
 *   staying out late with the job.
 * Nothing here contacts anyone.
 */

/** Take what a job used off the stock where most of it is kept, then settle it on the job: two changes, in that order. */
export async function settleUsed(view: View, projectId: string, m: ModelView, qty: number) {
  let left = qty
  for (const s of [...m.counted].sort((a, b) => b.qty - a.qty || a.id.localeCompare(b.id))) {
    if (left <= 0) break
    const take = Math.min(left, s.qty)
    if (take <= 0) continue
    left -= take
    await client.mutate('stock.set', { modelId: m.id, placeId: s.placeId, caseId: s.caseId, qty: s.qty - take })
  }
  await client.mutate('consumable.used', { id: newId(), projectId, modelId: m.id, qty })
}

export function ConsumablesScreen({ view }: { view: View }) {
  const today = useToday()
  const access = useAccess()
  const [find, setFind] = useState('')
  const since = addDays(today, -CONSUMABLE_USE_DAYS)
  const models = new Map(view.warehouse.models.map((m) => [m.id, m]))
  const rows = view.consumables.all
    .flatMap((c) => {
      const m = models.get(c.id)
      if (!m || m.mergedInto) return []
      const have = onHand(view, m)
      const used = view.consumables.usedSince(m.id, since)
      return [{ c, m, have, used, low: runningLow(c, have), order: toOrder(c, have, used) }]
    })
    .sort((a, b) => Number(b.low) - Number(a.low) || a.m.name.localeCompare(b.m.name))
  const words = find.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = rows.filter((r) => words.every((w) => `${nameWithLength(r.m)} ${DEPARTMENT_LABELS[r.m.department]} ${r.m.category}`.toLowerCase().includes(w)))
  const low = rows.filter((r) => r.low).length
  return (
    <div className="app warehouse consumables">
      <Top view={view} title="Stock" views={<StockViews view={view} current="consumables" />} heading="Consumables" />
      <section className="card plain" aria-label="Consumables">
        <p className="hint">
          {rows.length === 0
            ? 'Nothing is marked as used up on jobs yet. Open a counted product, such as gaffer tape or batteries, and mark it on its Items tab.'
            : `${plural(rows.length, 'product')} used up on jobs${low ? `, ${low} running low` : ''}. What goes out with a job and doesn't come back is settled on the job as used, and comes off the stock.`}
        </p>
        {rows.length > 0 && (
          <SearchField
            className="search"
            type="search"
            placeholder="Product or department"
            value={find}
            onChange={(e) => setFind(e.target.value)}
            aria-label="Find a product"
          />
        )}
        {rows.length > 0 && shown.length === 0 && <p className="empty">No product matches.</p>}
        <ul className="consumables-list">
          {shown.map((r) => (
            <ConsumableRow key={r.c.id} view={view} {...r} mayAsk={access.can('stock')} />
          ))}
        </ul>
      </section>
    </div>
  )
}

function ConsumableRow({
  view,
  c,
  m,
  have,
  used,
  low,
  order,
  mayAsk,
}: {
  view: View
  c: View['consumables']['all'][number]
  m: ModelView
  have: number
  used: number
  low: boolean
  order: number
  mayAsk: boolean
}) {
  const access = useAccess()
  const { run, error } = useAct()
  const name = nameWithLength(m)
  const asking = view.purchases.all.find(
    (p) => (p.status === 'asked' || p.status === 'agreed' || p.status === 'ordered') && p.title.trim().toLowerCase() === name.trim().toLowerCase(),
  )
  const ask = () =>
    void run(() =>
      client.mutate('purchase.ask', {
        id: newId(),
        title: name,
        details: `${order}, from Consumables: ${have} left, ${used} used in the last ${CONSUMABLE_USE_DAYS} days, order more at ${c.reorderAt}.`,
        link: '',
        department: m.department === 'other' ? null : m.department,
        by: access.personId ?? null,
      }),
    )
  return (
    <li className="consumable-row">
      <div className="head">
        <a href={`#stock/product/${encodeURIComponent(m.id)}`}>
          <b>{name}</b>
        </a>{' '}
        {low && <StatusPill tone="pending">Running low</StatusPill>}
        <Pending pending={c.pending} />
      </div>
      <p>
        {have.toLocaleString('en-IE')} in stock · {used.toLocaleString('en-IE')} used in the last {CONSUMABLE_USE_DAYS} days ·{' '}
        {c.reorderAt === null ? 'no level to order more at' : `order more at ${c.reorderAt.toLocaleString('en-IE')}`}
      </p>
      {low && mayAsk && (
        <div className="actions">
          {asking ? (
            <a href={`#stock/buy/${encodeURIComponent(asking.id)}`}>On the purchase list</a>
          ) : order > 0 ? (
            <button type="button" onClick={ask}>
              Ask to buy {order.toLocaleString('en-IE')}
            </button>
          ) : null}
        </div>
      )}
      <Refusal error={error} />
    </li>
  )
}

/** A product's Used up on jobs: for counted kit, whoever runs the stock marks it, with the level to order more at. */
export function ConsumableCard({ view, m }: { view: View; m: ModelView }) {
  const mayChange = useAccess().can('stock')
  const c = view.consumables.of(m.id)
  const { f, set: put, overtaken, seen, sent } = useBoxes('consumable.set', { reorderAt: c?.reorderAt == null ? '' : String(c.reorderAt) })
  const level = f.reorderAt
  const [saved, setSaved] = useState('')
  const { run, error, refuse } = useAct()
  if (m.tracking !== 'bulk' || (!c && !mayChange)) return null
  const set = (used: boolean, e?: FormEvent) => {
    e?.preventDefault()
    const n = level.trim() === '' ? null : Number(level)
    if (n !== null && (!Number.isInteger(n) || n < 0)) return void refuse('The level to order more at is a whole number, or left empty for none.')
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    void run(() => client.mutate('consumable.set', { modelId: m.id, used, reorderAt: used ? n : null }, seen)).then((ok) => {
      if (!ok) return
      sent()
      setSaved(used ? (c ? 'Saved.' : 'Marked as used up on jobs.') : 'Marked as kit that comes back.')
    })
  }
  return (
    <section className="card consumable-card" aria-label="Used up on jobs">
      <Heading icon="count">Used up on jobs</Heading>
      {!c ? (
        <>
          <p className="hint">For tape, batteries, fluid and the like: what goes out with a job and doesn't come back is settled as used, not left out late.</p>
          {mayChange && (
            <div className="actions">
              <button type="button" className="secondary" onClick={() => set(true)}>
                Mark as used up on jobs
              </button>
            </div>
          )}
        </>
      ) : (
        <form onSubmit={(e) => set(true, e)}>
          <p className="hint">
            Used up on jobs.{' '}
            {view.consumables.usedSince(m.id, '0000-01-01') > 0 && `${view.consumables.usedSince(m.id, '0000-01-01').toLocaleString('en-IE')} used so far. `}
            Stock › Consumables shows it as running low at the level below.
          </p>
          {mayChange ? (
            <>
              <label>
                Order more at
                <input type="number" inputMode="numeric" min={0} value={level} onChange={(e) => put({ reorderAt: e.target.value })} placeholder="None" />
              </label>
              <div className="actions">
                <button type="submit" className="secondary">
                  Save level
                </button>
                <button type="button" className="link quiet" onClick={() => set(false)}>
                  It comes back
                </button>
              </div>
            </>
          ) : (
            <p>{c.reorderAt === null ? 'No level to order more at.' : `Order more at ${c.reorderAt}.`}</p>
          )}
        </form>
      )}
      <Refusal error={error} />
      <SavedLine text={saved} />
    </section>
  )
}

/** A job's Used up on this job: its consumables that went out and aren't back, once its days are over, settled in one press each. */
export function UsedUpCard({ view, job }: { view: View; job: JobView }) {
  const today = useToday()
  const mayStock = useAccess().can('stock')
  const pick = view.moves.pickList(job.id)
  const rows = (pick?.rows ?? []).filter((r) => r.model && view.consumables.of(r.modelId) && (r.counted > 0 || r.countedUsed > 0))
  const over = !!job.span && job.span.end < today
  if (!rows.length || (!over && !rows.some((r) => r.countedUsed > 0))) return null
  return (
    <section className="card used-up" aria-label="Used up on this job">
      <Heading icon="count">Used up on this job</Heading>
      <p className="hint">What went out and didn't come back is what the job used. Settled, it comes off the stock.</p>
      <ul className="used-up-list">
        {rows.map((r) => (
          <UsedUpRow key={r.modelId} view={view} job={job} r={r} mayStock={mayStock && over} />
        ))}
      </ul>
    </section>
  )
}

function UsedUpRow({
  view,
  job,
  r,
  mayStock,
}: {
  view: View
  job: JobView
  r: NonNullable<ReturnType<View['moves']['pickList']>>['rows'][number]
  mayStock: boolean
}) {
  const [qty, setQty] = useState(String(r.counted))
  const [saved, setSaved] = useState('')
  const { run, error, refuse } = useAct()
  const m = r.model as ModelView
  const out = r.counted + r.countedBack + r.countedMissing + r.countedUsed
  const settle = (e: FormEvent) => {
    e.preventDefault()
    const n = Number(qty)
    if (!Number.isInteger(n) || n < 1 || n > r.counted) return void refuse(`Say how many were used: from 1 to ${r.counted}.`)
    void run(() => settleUsed(view, job.id, m, n)).then((ok) => {
      if (ok) setSaved(`${n} settled as used.`)
    })
  }
  return (
    <li className="used-up-row">
      <p>
        <b>{nameWithLength(m)}</b>
        <span className="muted">
          {' '}
          {out} went out{r.countedBack ? `, ${r.countedBack} back` : ''}
          {r.countedUsed ? `, ${r.countedUsed} used` : ''}
        </span>
      </p>
      {r.counted > 0 && mayStock && (
        <form className="used-up-form" onSubmit={settle}>
          <label>
            Used
            <input type="number" inputMode="numeric" min={1} max={r.counted} value={qty} onChange={(e) => setQty(e.target.value)} />
          </label>
          <button type="submit">Settle {Number(qty) > 0 ? Number(qty) : ''} used</button>
        </form>
      )}
      <Refusal error={error} />
      <SavedLine text={saved} />
    </li>
  )
}
