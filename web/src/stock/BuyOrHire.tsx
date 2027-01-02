import {
  BUY_OR_HIRE_FILTERS,
  BUY_OR_HIRE_SORTS,
  buyOrHire,
  DEPARTMENT_LABELS,
  HIRE_ADVICE_LABELS,
  listed,
  monthWords,
  nameWithLength,
  newId,
  plural,
  wholeEuros,
  type BuyOrHireRow,
  type HiredInSums,
  type View,
} from '@sh/shared'
import { useMemo, useState } from 'react'
import { useAct, Refusal } from '../act.tsx'
import { ShowAll } from '../Fold.tsx'
import { getJson, useAsked } from '../jobs/rms.ts'
import { Top } from '../jobs/common.tsx'
import { ListTools, useListChoices } from '../ListTools.tsx'
import { useAccess } from '../role.ts'
import { SearchField } from '../SearchField.tsx'
import { StatusPill } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { useToday } from '../view.ts'
import { StockViews } from '../Views.tsx'
import { useShortages } from './shortages.ts'

/**
 * Stock › Buy or hire (#stock/buy-or-hire, ADR 0283): each product we hire in, or will need to, with how often and
 * what it cost, beside what buying enough of our own would cost, and plain advice: worth buying, worth weighing up,
 * keep hiring in, or say its value so it can be compared. One press puts it on the purchase list (ADR 0077), where
 * it's agreed and bought as anything else is. Money, so for whoever sees money; the sums are asked of the server,
 * whose copy of Current RMS it is, so it needs signal.
 */
export function BuyOrHireScreen({ view }: { view: View }) {
  const mayMoney = useAccess().can('money')
  return (
    <div className="app warehouse buy-or-hire">
      <Top view={view} title="Stock" views={<StockViews view={view} current="buy-or-hire" />} heading="Buy or hire" />
      {mayMoney ? (
        <BuyOrHireCard view={view} />
      ) : (
        <section className="card">
          <p className="empty">What kit costs to hire in is money, so it's for the office and directors. A director can change your role on the Crew tab.</p>
        </section>
      )}
    </div>
  )
}

/** "4 hires have no price agreed yet": orders not priced, and kit hired in on a job with no order to a supplier (ADR 0370). */
const noPrice = (n: number) => `${plural(n, 'hire')} ${n === 1 ? 'has' : 'have'} no price agreed yet`
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function BuyOrHireCard({ view }: { view: View }) {
  const today = useToday()
  const asked = useAsked<HiredInSums>(true, 'hired-in', () => getJson('/api/hired-in'))
  const short = useShortages(view, today)
  const [find, setFind] = useState('')
  const [choices, setChoices] = useListChoices('buy-or-hire')
  const data = asked.state === 'ready' ? asked.data : undefined
  const rows = useMemo(() => {
    const hired = new Map((data?.products ?? []).map((p) => [p.modelId, p]))
    const shortOf = new Map(short.filter((s) => s.short > 0).map((s) => [s.modelId, s]))
    const ids = new Set([...[...hired.values()].filter((p) => p.year.jobs > 0).map((p) => p.modelId), ...shortOf.keys()])
    const models = new Map(view.warehouse.models.map((m) => [m.id, m]))
    const out: BuyOrHireRow[] = []
    for (const id of ids) {
      const m = models.get(id)
      if (!m) continue
      const s = shortOf.get(id)
      const h = hired.get(id)
      out.push({
        modelId: id,
        name: nameWithLength(m),
        department: m.department,
        hired: h,
        short: s?.short ?? 0,
        shortJobs: s?.jobs.filter((j) => j.hold === 'held').length ?? 0,
        owned: m.total,
        advised: buyOrHire(h, { valueCents: m.valueCents, short: s?.short ?? 0 }),
      })
    }
    return out
  }, [data, short, view.warehouse])
  const words = find.toLowerCase().split(/\s+/).filter(Boolean)
  const searched = rows.filter((r) =>
    words.every((w) => `${r.name} ${r.department ? DEPARTMENT_LABELS[r.department as keyof typeof DEPARTMENT_LABELS] : ''}`.toLowerCase().includes(w)),
  )
  const shown = listed(searched, BUY_OR_HIRE_FILTERS, BUY_OR_HIRE_SORTS, choices)
  const count = (a: string) => rows.filter((r) => r.advised.advice === a).length
  return (
    <section className="card plain" aria-label="What we hire in" aria-busy={asked.state === 'loading'}>
      {asked.state === 'loading' && <p className="hint">Adding it up…</p>}
      {asked.state === 'offline' && <p className="hint">What we hired in is added up on the server, so it needs signal. Try again when you have it.</p>}
      {asked.state === 'gone' && <p className="alert">{asked.error}</p>}
      {data && (
        <>
          <p className="hint">
            {rows.length === 0
              ? 'Nothing was hired in during the last 12 months, and nothing booked is short.'
              : `${plural(rows.length, 'product')} hired in during the last 12 months or short ahead${count('buy') ? `: ${count('buy')} worth buying` : ''}${count('weigh') ? `${count('buy') ? ',' : ':'} ${count('weigh')} worth weighing up` : ''}.`}{' '}
            Buying pays for itself when a year of hiring it in costs more than its replacement value. Without the app's own orders to suppliers, what clients
            were charged for the kit hired in is used{data.since ? ` (back to ${monthWords(data.since)})` : ''}: we paid less, so that payback is the best case.
          </p>
          {rows.length > 0 && (
            <>
              <SearchField
                className="search"
                type="search"
                placeholder="Product or department"
                value={find}
                onChange={(e) => setFind(e.target.value)}
                aria-label="Find a product"
              />
              <ListTools
                name="buy-or-hire"
                items={searched}
                filters={BUY_OR_HIRE_FILTERS}
                sorts={BUY_OR_HIRE_SORTS}
                choices={choices}
                onChange={setChoices}
                shown={shown.length}
                what="products"
              />
              {shown.length === 0 && <p className="empty">No product matches.</p>}
              <ShowAll items={shown} limit={20} what="products" name="buy-or-hire">
                {(some) => (
                  <ul className="buy-or-hire-list">
                    {some.map((r) => (
                      <BuyOrHireItem key={r.modelId} r={r} view={view} />
                    ))}
                  </ul>
                )}
              </ShowAll>
            </>
          )}
        </>
      )}
    </section>
  )
}

// Amber where someone has a call to make, quiet where nothing needs doing, grey where it can't be said (StatusPill).
const TONE = { buy: 'pending', weigh: 'pending', hire: 'confirmed', value: 'cancelled' } as const

function BuyOrHireItem({ r, view }: { r: BuyOrHireRow; view: View }) {
  const a = r.advised
  const y = r.hired?.year
  const asking = view.purchases.all.find(
    (p) => (p.status === 'asked' || p.status === 'agreed' || p.status === 'ordered') && p.title.trim().toLowerCase() === r.name.trim().toLowerCase(),
  )
  const { run, error } = useAct()
  const mayAsk = useAccess()
  const ask = () => {
    const id = newId()
    const why = [
      y && y.jobs > 0 && `hired in for ${plural(y.jobs, 'job')} in the last 12 months, up to ${y.peak} at once`,
      r.short > 0 && `short ${r.short} ahead`,
      a.months !== undefined && `would pay for itself in ${a.basis === 'paid' ? 'about ' : 'at best '}${plural(a.months, 'month')}`,
    ]
      .filter(Boolean)
      .join('; ')
    void run(() =>
      client.mutate('purchase.ask', {
        id,
        title: r.name,
        details: `${a.buy}, from Buy or hire: ${why}.`,
        link: '',
        department: (r.department as never) ?? null,
        by: mayAsk.personId ?? null,
      }),
    )
  }
  return (
    <li className="buy-or-hire-row">
      <div className="head">
        <a href={`#stock/product/${encodeURIComponent(r.modelId)}`}>
          <b>{r.name}</b>
        </a>{' '}
        <StatusPill tone={TONE[a.advice]}>{HIRE_ADVICE_LABELS[a.advice]}</StatusPill>
      </div>
      <p>
        {y && y.jobs > 0
          ? `Hired in for ${plural(y.jobs, 'job')} in the last 12 months, up to ${y.peak} at once.`
          : r.hired && r.hired.jobs > 0
            ? `Not hired in during the last 12 months; ${plural(r.hired.jobs, 'job')} before that.`
            : 'Not hired in before.'}{' '}
        {r.owned === 0 ? 'None of our own.' : `We have ${r.owned} of our own.`}
      </p>
      {a.basis && (
        <p>
          {a.basis === 'paid'
            ? `${wholeEuros(a.yearCents)} paid to suppliers for it in the last 12 months${y && y.unpriced ? `, and ${noPrice(y.unpriced)}` : ''}.`
            : a.basis === 'both'
              ? `${wholeEuros(a.paidCents)} paid to suppliers for it in the last 12 months, and ${wholeEuros(a.yearCents - a.paidCents)} charged to clients for the hires with no price agreed: what we paid for those was less${y && y.unpriced ? `. ${capital(noPrice(y.unpriced))}` : ''}.`
              : `${wholeEuros(a.yearCents)} charged to clients for it hired in, in the last 12 months: what we paid was less.`}
        </p>
      )}
      {!a.basis && y && y.unpriced > 0 && (
        <p>
          {capital(noPrice(y.unpriced))}, and no quote charged for {y.unpriced === 1 ? 'it' : 'them'}, so what hiring it in cost isn't known.
        </p>
      )}
      {r.short > 0 && (
        <p>
          <a href="#stock/shortages">
            Short {r.short} ahead, on {plural(r.shortJobs, 'job')}
          </a>
        </p>
      )}
      <p className="verdict">
        {a.buyCents === undefined
          ? `No replacement value: set one on the product to compare buying ${a.buy}.`
          : `${a.buy} to buy would cost ${wholeEuros(a.buyCents)}${a.months !== undefined ? `, paid back in ${a.basis === 'paid' ? 'about' : 'at best'} ${plural(a.months, 'month')}` : ''}.`}
      </p>
      <div className="actions">
        {asking ? (
          <a href={`#stock/buy/${encodeURIComponent(asking.id)}`}>On the purchase list</a>
        ) : (
          <button type="button" className="secondary" onClick={ask}>
            Ask to buy {a.buy}
          </button>
        )}
      </div>
      <Refusal error={error} />
    </li>
  )
}
