import {
  byName,
  DEPARTMENT_LABELS,
  DEPARTMENTS,
  daysInYearTo,
  earningsCsv,
  listed,
  monthWords,
  nameWithLength,
  nothingEarned,
  percentWords,
  plural,
  shareOut,
  timesItsValue,
  timesWords,
  wholeEuros,
  yearBefore,
  type Earnings,
  type ListFilter,
  type ListSort,
  type ModelView,
  type ProductEarned,
  type ProductEarnings,
  type View,
} from '@sh/shared'
import { useMemo, useState } from 'react'
import { ShowAll } from '../Fold.tsx'
import { Heading } from '../Icon.tsx'
import { getJson, useAsked } from '../jobs/rms.ts'
import { Top } from '../jobs/common.tsx'
import { ListTools, useListChoices } from '../ListTools.tsx'
import { productPhotoOf, Thumb } from '../Picture.tsx'
import { useAccess } from '../role.ts'
import { StockViews } from '../Views.tsx'
import { useWindowed } from '../windowed.ts'
import { kitIcon } from './kitIcon.ts'

/**
 * Stock › Earnings (#stock/earnings, ADR 0249): what each product has earned from hire, beside what it would cost to
 * replace, so whoever buys kit can see what pays its way and what sits on the shelf. The list is the catalogue's own,
 * every product, hired or not; the sums are asked of the server, whose copy of Current RMS's orders it is, so the page
 * needs signal. It's money, so it's for whoever sees money, as Packages is.
 *
 * Nothing here is coloured good or bad: a product that hasn't earned its value may be new, or kept for the one job a
 * year that needs it. The order and the filters do the pointing; the office does the judging.
 */

interface Row {
  model: ModelView
  earned: ProductEarned
  /** How many times over it has earned what all of it would cost to replace; null with no value or none counted. */
  times: number | null
  /** The part of the last twelve months it was out (step 3); null with none counted. */
  out: number | null
}

const name = (r: Row) => nameWithLength(r.model)
/** Something with nothing to compare goes last whichever way the list runs. */
const lastIfNone = <V,>(a: V | null, b: V | null, compare: (a: V, b: V) => number) => (a === null ? (b === null ? 0 : 1) : b === null ? -1 : compare(a, b))

const SORTS: readonly ListSort<Row>[] = [
  { key: 'most', label: 'Earned most first', compare: (a, b) => b.earned.earnedCents - a.earned.earnedCents || byName(name(a), name(b)) },
  { key: 'year', label: 'Earned most in the last 12 months', compare: (a, b) => b.earned.yearCents - a.earned.yearCents || byName(name(a), name(b)) },
  { key: 'times', label: 'Earned most against its value', compare: (a, b) => lastIfNone(a.times, b.times, (x, y) => y - x) || byName(name(a), name(b)) },
  { key: 'least', label: 'Earned least against its value', compare: (a, b) => lastIfNone(a.times, b.times, (x, y) => x - y) || byName(name(a), name(b)) },
  { key: 'out', label: 'Out most of the last 12 months', compare: (a, b) => lastIfNone(a.out, b.out, (x, y) => y - x) || byName(name(a), name(b)) },
  { key: 'in', label: 'Out least of the last 12 months', compare: (a, b) => lastIfNone(a.out, b.out, (x, y) => x - y) || byName(name(a), name(b)) },
  { key: 'idle', label: 'Longest since it last went out', compare: (a, b) => lastIfNone(a.earned.lastOn, b.earned.lastOn, (x, y) => x.localeCompare(y)) || byName(name(a), name(b)) },
  { key: 'name', label: 'Name, A to Z', compare: (a, b) => byName(name(a), name(b)) },
]

function filtersFor(rows: readonly Row[], today: string): ListFilter<Row>[] {
  const from = yearBefore(today)
  const recent = (r: Row) => !!r.earned.lastOn && r.earned.lastOn > from
  return [
    {
      key: 'department',
      label: 'Department',
      any: 'Any department',
      options: DEPARTMENTS.filter((d) => rows.some((r) => r.model.department === d)).map((d) => ({ key: d, label: DEPARTMENT_LABELS[d], test: (r: Row) => r.model.department === d })),
    },
    {
      key: 'out',
      label: 'Last went out',
      any: 'Any time, or never',
      options: [
        { key: 'recent', label: 'In the last 12 months', test: recent },
        { key: 'before', label: 'Not in the last 12 months', test: (r) => r.earned.jobs > 0 && !recent(r) },
        { key: 'never', label: 'Never, on any job counted', test: (r) => r.earned.jobs === 0 },
      ],
    },
    {
      key: 'value',
      label: 'Against its value',
      any: 'Any',
      options: [
        { key: 'over', label: 'Has earned its value', test: (r) => r.times !== null && r.times >= 1 },
        { key: 'under', label: 'Hasn’t earned its value yet', test: (r) => r.times !== null && r.times < 1 },
        { key: 'none', label: 'No value or none counted', test: (r) => r.times === null },
      ],
    },
  ]
}

export function EarningsScreen({ view }: { view: View }) {
  const mayMoney = useAccess().can('money')
  return (
    <div className="app warehouse earnings-page">
      <Top view={view} title="Stock" views={<StockViews view={view} current="earnings" />} heading="Earnings" />
      {mayMoney ? (
        <EarningsCard view={view} />
      ) : (
        <section className="card">
          <p className="empty">What kit earns is money, so it's for the office and directors. A director can change your role on the Crew tab.</p>
        </section>
      )}
    </div>
  )
}

function EarningsCard({ view }: { view: View }) {
  const asked = useAsked<Earnings>(true, 'earnings', () => getJson('/api/earnings'))
  const [find, setFind] = useState('')
  const [choices, setChoices] = useListChoices('earnings')
  const models = view.warehouse.models
  const data = asked.state === 'ready' ? asked.data : undefined
  const rows = useMemo(() => {
    const by = new Map((data?.products ?? []).map((p) => [p.modelId, p]))
    return models.map((model): Row => {
      const earned = by.get(model.id) ?? nothingEarned(model.id)
      return { model, earned, times: timesItsValue(earned.earnedCents, model.valueCents, model.total), out: data ? shareOut(earned.outDays, model.total, data.today) : null }
    })
  }, [data, models])
  const filters = useMemo(() => filtersFor(rows, data?.today ?? ''), [rows, data?.today])
  const words = find.toLowerCase().split(/\s+/).filter(Boolean)
  const searched = rows.filter((r) => {
    const text = `${name(r)} ${r.model.category} ${DEPARTMENT_LABELS[r.model.department]}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
  const shown = listed(searched, filters, SORTS, choices)
  const placed = (data?.products ?? []).reduce((n, p) => n + p.earnedCents, 0)
  return (
    <section className="card plain" aria-label="What each product has earned" aria-busy={asked.state === 'loading'}>
      {asked.state === 'loading' && <p className="hint">Adding it up…</p>}
      {asked.state === 'offline' && <p className="hint">Earnings are added up on the server, so they need signal. Try again when you have it.</p>}
      {asked.state === 'gone' && <p className="alert">{asked.error}</p>}
      {data && (
        <>
          <p className="hint earnings-sum">
            {data.jobs === 0 ? (
              'No job that went ahead has any of the stock list on it yet.'
            ) : (
              <>
                <b>{wholeEuros(placed)}</b> earned from hire on {plural(data.jobs, 'job')} that went ahead{data.since && `, since ${monthWords(data.since)}`}, before VAT and after discounts. Kit hired in isn't counted.
                {data.unplacedCents > 0 && ` Another ${wholeEuros(data.unplacedCents)} of hire was typed in by hand or under a name that isn't on the stock list, so it's against no product.`}
              </>
            )}
          </p>
          <input className="search" type="search" placeholder="Product, category or department" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a product" />
          <ListTools name="earnings" items={searched} filters={filters} sorts={SORTS} choices={choices} onChange={setChoices} shown={shown.length} what="products" />
          {models.length === 0 && <p className="empty">Nothing on the stock list yet.</p>}
          {models.length > 0 && shown.length === 0 && <p className="empty">No product matches.</p>}
          <ShowAll items={shown} limit={20} what="products" name="earnings">
            {(some) => <EarningRows rows={some} />}
          </ShowAll>
          {shown.length > 0 && (
            <div className="row">
              {/* The list as it stands, in its order and with its filters, for a spreadsheet (step 3). */}
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  download(
                    `session-hire-earnings-${data.today}.csv`,
                    earningsCsv(
                      shown.map((r) => ({ name: name(r), department: DEPARTMENT_LABELS[r.model.department], category: r.model.category, owned: r.model.total, valueCents: r.model.valueCents, earned: r.earned })),
                      data.today
                    )
                  )
                }
              >
                Download {shown.length === rows.length ? 'the list' : `these ${shown.length.toLocaleString('en-IE')}`} as a spreadsheet
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function EarningRows({ rows }: { rows: readonly Row[] }) {
  const win = useWindowed('earnings', rows, (r) => r.model.id, 64)
  return (
    <ul className="job-list windowed" ref={win.list} style={win.style}>
      {win.rows.map((r, i) => {
        const e = r.earned
        return (
          <li key={r.model.id} ref={win.row(r.model.id)} data-place={r.model.id} aria-setsize={rows.length} aria-posinset={win.start + i + 1}>
            <a className="job-row" href={`#stock/product/${r.model.id}`}>
              <Thumb icon={kitIcon(r.model)} src={productPhotoOf(r.model)} />
              <div>
                <b>{name(r)}</b>
                <p>
                  {e.jobs === 0
                    ? 'Not on any job counted'
                    : [plural(e.jobs, 'job'), e.lastOn && `last out ${monthWords(e.lastOn)}`, e.yearCents > 0 && `${wholeEuros(e.yearCents)} in the last 12 months`, r.out !== null && r.out > 0 && `out ${percentWords(r.out)} of them`]
                        .filter(Boolean)
                        .join(' · ')}
                </p>
              </div>
              <div className="side">
                <b className="earned">{wholeEuros(e.earnedCents)}</b>
                <small>{r.times !== null ? `${timesWords(r.times)} its value` : !r.model.valueCents ? 'No value set' : 'None counted'}</small>
              </div>
            </a>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * On a product's own page, under the jobs it's on (ADR 0249, step 2): what it has earned, year by year, and the jobs
 * it earned on, latest first. For whoever sees money; anyone else sees nothing here. Asked of the server, so with no
 * signal it says so.
 */
export function ProductEarningsCard({ m }: { m: ModelView }) {
  const mayMoney = useAccess().can('money')
  const asked = useAsked<ProductEarnings>(mayMoney, `earnings-${m.id}`, () => getJson(`/api/earnings/${encodeURIComponent(m.id)}`))
  if (!mayMoney) return null
  const data = asked.state === 'ready' ? asked.data : undefined
  const times = data ? timesItsValue(data.earned.earnedCents, m.valueCents, m.total) : null
  const out = data ? shareOut(data.earned.outDays, m.total, data.today) : null
  const row = (j: ProductEarnings['jobs'][number]) => (
    <li key={j.job}>
      <a className="job-row" href={j.projectId ? `#jobs/${encodeURIComponent(j.projectId)}` : `#jobs/money/current-rms/${j.rmsId}`}>
        <div>
          <b>{j.name || 'A job with no name'}</b>
          <p>{[j.client, j.on && monthWords(j.on), j.rmsId !== undefined && `Current RMS ${j.number ?? ''}`.trim()].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="side">
          <small>{wholeEuros(j.cents)}</small>
        </div>
      </a>
    </li>
  )
  return (
    <section className="card" aria-label="Earned" aria-busy={asked.state === 'loading'}>
      <Heading icon="trend">Earned</Heading>
      {asked.state === 'loading' && <p className="hint">Adding it up…</p>}
      {asked.state === 'offline' && <p className="hint">Earnings are added up on the server, so they need signal. Try again when you have it.</p>}
      {asked.state === 'gone' && <p className="alert">{asked.error}</p>}
      {data && data.jobs.length === 0 && <p className="empty">Not on any job that went ahead yet.</p>}
      {data && data.jobs.length > 0 && (
        <>
          <p className="hint">
            <b>{wholeEuros(data.earned.earnedCents)}</b> from hire on {plural(data.earned.jobs, 'job')}, before VAT and after discounts
            {times !== null ? `: ${timesWords(times)} what ${m.total === 1 ? 'it' : `all ${m.total.toLocaleString('en-IE')}`} would cost to replace.` : !m.valueCents ? '. It has no replacement value to set that beside.' : '. None are counted, so there is no value to set that beside.'}
          </p>
          {out !== null && (
            <p className="hint">
              In the last 12 months: out for {plural(data.earned.outDays, 'day')} of the {(m.total * daysInYearTo(data.today)).toLocaleString('en-IE')} {m.total === 1 ? 'it' : `all ${m.total.toLocaleString('en-IE')}`} could have been, {percentWords(out)}.
              {m.total > 1 && ' One out for one day is one day.'}
            </p>
          )}
          <dl className="facts money-facts" aria-label="Year by year">
            {data.years.map((y) => (
              <div key={y.year}>
                <dt>
                  {y.year} <small>· {plural(y.jobs, 'job')}</small>
                </dt>
                <dd>{wholeEuros(y.cents)}</dd>
              </div>
            ))}
          </dl>
          <ul className="job-list">{data.jobs.slice(0, 5).map(row)}</ul>
          {data.jobs.length > 5 && (
            <details>
              <summary>{data.jobs.length - 5} more</summary>
              <ul className="job-list">{data.jobs.slice(5).map(row)}</ul>
            </details>
          )}
        </>
      )}
    </section>
  )
}
