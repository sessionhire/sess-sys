import {
  dayLabel,
  listed,
  plural,
  SHORTAGE_FILTERS,
  SHORTAGE_GROUP_LABELS,
  SHORTAGE_GROUPS,
  SHORTAGE_SORTS,
  SHORT_NOTICE_DAYS,
  SHORT_WEEKS,
  type Shortage,
  type ShortageWeek,
  type View,
  newId,
  orderNumber,
  SUBHIRE_NOTES_LENGTH,
} from '@sh/shared'
import { useEffect, useState, type FormEvent } from 'react'
import { act, Refusal, useAct } from '../act.tsx'
import { plain, wordsOf } from '../crew/People.tsx'
import { Empty } from '../Empty.tsx'
import { ShowAll } from '../Fold.tsx'
import { JobStatusPill, Top } from '../jobs/common.tsx'
import { ListTools, useListChoices } from '../ListTools.tsx'
import { SearchField } from '../SearchField.tsx'
import { useAccess } from '../role.ts'
import { StatusPill } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { useToday } from '../view.ts'
import { StockViews } from '../Views.tsx'
import { markShortagesSeen, useShortageNews } from './shortageNews.ts'
import { useShortages } from './shortages.ts'

/**
 * Stock › Shortages (#stock/shortages, ADR 0280): the shortage forecast. Each product that booked jobs need more of than
 * we have on some day from today on, with how many to hire in, the day to order it by and the weeks it's short, so kit
 * can be sub-hired in good time rather than found short the week of the job. Grouped by when to order: now, in the next
 * fortnight, later, and what only enquiries would make short. Each job on its short days goes to its Kit tab, where
 * it's hired in. Worked out on the device from the kit it already has.
 */
/** The notice a supplier needs, for the words: "a week". */
const NOTICE_WORDS = SHORT_NOTICE_DAYS === 7 ? 'a week' : plural(SHORT_NOTICE_DAYS, 'day')

export function ShortagesScreen({ view }: { view: View }) {
  const today = useToday()
  const [find, setFind] = useState('')
  const [choices, setChoices] = useListChoices('shortages')
  const all = useShortages(view, today)
  // Seeing the page is seeing what the bell warned of (ADR 0282).
  const news = useShortageNews()
  useEffect(() => markShortagesSeen(), [news.fresh])
  const words = wordsOf(find)
  const searched = words.length ? all.filter((s) => words.every((w) => plain([s.model?.name ?? '', ...s.jobs.map((j) => j.name)].join(' ')).includes(w))) : all
  const shown = listed(searched, SHORTAGE_FILTERS, SHORTAGE_SORTS, choices)
  const count = (g: Shortage['group']) => all.filter((s) => s.group === g).length
  const figure = [
    count('now') && `${count('now').toLocaleString('en-IE')} to order now`,
    count('soon') && `${count('soon').toLocaleString('en-IE')} in the next fortnight`,
    count('later') && `${count('later').toLocaleString('en-IE')} later`,
    count('pencilled') && `${count('pencilled').toLocaleString('en-IE')} only if enquiries go ahead`,
  ].filter(Boolean)
  // Grouped under when to order while that's the order asked for; one list otherwise, as the order says.
  const grouped = (choices.sort || 'order') === 'order'
  return (
    <div className="app warehouse shortages">
      <Top view={view} title="Stock" views={<StockViews view={view} current="shortages" />} heading="Shortages" />
      <section className="card plain" aria-label="Kit to hire in">
        {all.length === 0 ? (
          <Empty>
            Nothing is short. When booked jobs need more of a product than we have on the same days, it shows here with how many to hire in and the day to order
            it by.
          </Empty>
        ) : (
          <>
            <p className="shortage-figure">{figure.join(' · ')}</p>
            <p className="hint">
              Confirmed jobs and quotes sent, from today on, with what's already hired in taken off. Order by allows for the notice the supplier last used
              needs: {NOTICE_WORDS} unless their page says otherwise.
            </p>
            <SearchField
              className="search"
              type="search"
              placeholder="Product or job"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              aria-label="Find a shortage"
            />
            <ListTools
              name="shortages"
              items={searched}
              filters={SHORTAGE_FILTERS}
              sorts={SHORTAGE_SORTS}
              choices={choices}
              onChange={setChoices}
              shown={shown.length}
              what="products"
            />
          </>
        )}
        {all.length > 0 && shown.length === 0 && <p className="empty">Nothing here matches.</p>}
        {grouped ? (
          SHORTAGE_GROUPS.map((g) => {
            const rows = shown.filter((s) => s.group === g)
            if (rows.length === 0) return null
            return (
              <div key={g} className="shortage-group">
                <h3 className="group">
                  {SHORTAGE_GROUP_LABELS[g]} <span className="muted">{rows.length.toLocaleString('en-IE')}</span>
                </h3>
                <Rows rows={rows} today={today} name={`shortages-${g}`} view={view} />
              </div>
            )
          })
        ) : (
          <Rows rows={shown} today={today} name="shortages" view={view} />
        )}
      </section>
    </div>
  )
}

function Rows({ rows, today, name, view }: { rows: readonly Shortage[]; today: string; name: string; view: View }) {
  return (
    <ShowAll items={rows} limit={20} what="products" name={name}>
      {(list) => (
        <ul className="shortage-list">
          {list.map((s) => (
            <li key={s.modelId}>
              <ShortageRow s={s} today={today} view={view} />
            </li>
          ))}
        </ul>
      )}
    </ShowAll>
  )
}

function ShortageRow({ s, today, view }: { s: Shortage; today: string; view: View }) {
  const mayKit = useAccess().can('kit')
  const [hiring, setHiring] = useState(false)
  const name = s.model?.name ?? 'A product since removed'
  const pencilled = s.group === 'pencilled'
  const late = s.group === 'now' && s.orderBy < today
  const when = [
    pencilled ? `First ${dayLabel(s.first, today)}` : `Order by ${dayLabel(s.orderBy, today)}${late ? ', passed' : ''}`,
    !pencilled && `first short ${dayLabel(s.first, today)}`,
    !pencilled && s.days > 1 && `${plural(s.days, 'day')} in all`,
  ].filter(Boolean)
  const more = [
    `${s.owned.toLocaleString('en-IE')} of our own fit to go out`,
    s.hired > 0 && `${s.hired.toLocaleString('en-IE')} already sub-hired on these jobs`,
    !pencilled && s.ifPencilled > s.short && `${s.ifPencilled.toLocaleString('en-IE')} short if the enquiries go ahead too`,
  ].filter(Boolean)
  return (
    <div className="shortage-row">
      <div className="shortage-head">
        <div>
          <b>
            <a href={`#stock/product/${encodeURIComponent(s.modelId)}`}>{name}</a>
          </b>
          <p className={late ? 'late' : 'muted'}>{when.join(' · ')}</p>
        </div>
        <div className="side">
          <StatusPill tone={pencilled ? 'pending' : 'bad'}>
            {pencilled ? `${s.ifPencilled.toLocaleString('en-IE')} if they go ahead` : `Short ${s.short.toLocaleString('en-IE')}`}
          </StatusPill>
        </div>
      </div>
      <WeekStrip weeks={s.weeks} after={s.after} today={today} name={name} />
      <p className="muted shortage-more">{more.join(' · ')}</p>
      {s.drafts.map((d) => (
        <p key={d.id} className="shortage-draft">
          {d.qty.toLocaleString('en-IE')} on{' '}
          <a href={`#stock/subhire/${encodeURIComponent(d.id)}`}>
            {orderNumber(d.number)} from {d.supplier}
          </a>
          , not sent yet: they count once it's marked as ordered.
        </p>
      ))}
      {mayKit &&
        !pencilled &&
        s.cover.length > 0 &&
        (hiring ? (
          <HireIn s={s} view={view} today={today} onDone={() => setHiring(false)} />
        ) : (
          <div className="actions">
            <button type="button" onClick={() => setHiring(true)}>
              Hire {s.short.toLocaleString('en-IE')} in…
            </button>
          </div>
        ))}
      <details className="shortage-jobs">
        <summary>{plural(s.jobs.length, 'job')} on its short days</summary>
        <ul>
          {s.jobs.map((j) => (
            <li key={j.jobId}>
              <a href={`#jobs/${encodeURIComponent(j.jobId)}/kit`}>{j.name}</a>{' '}
              <span className="muted">
                · {j.qty.toLocaleString('en-IE')} from {dayLabel(j.day, today)}
              </span>{' '}
              {j.status && <JobStatusPill status={j.status} pending={false} />}
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}

/**
 * The weeks ahead, this one first, each a cell: amber with the number when it's short with the jobs that hold their kit,
 * the not-yet grey with the number when only enquiries would make it so, and quiet when there are enough (charts.md: short
 * is attention, not yet is pending, healthy is quiet). The words above it say the same, so the strip is for the eye.
 */
function WeekStrip({ weeks, after, today, name }: { weeks: readonly ShortageWeek[]; after: boolean; today: string; name: string }) {
  const label = (w: ShortageWeek) =>
    `Week of ${dayLabel(w.monday, today)}: ${w.short > 0 ? `short ${w.short}` : w.ifPencilled > 0 ? `${w.ifPencilled} short if the enquiries go ahead` : 'enough'}`
  return (
    <div
      className="week-strip"
      role="img"
      aria-label={`${name}, the next ${SHORT_WEEKS} weeks: ${weeks
        .filter((w) => w.short > 0 || w.ifPencilled > 0)
        .map(label)
        .join('; ')}`}
    >
      <ol aria-hidden="true">
        {weeks.map((w, i) => (
          <li key={w.monday} className={w.short > 0 ? 'short' : w.ifPencilled > 0 ? 'pencilled' : 'enough'} title={label(w)}>
            <span className="cell">{w.short > 0 ? w.short : w.ifPencilled > 0 ? w.ifPencilled : ''}</span>
            {i % 4 === 0 && <span className="tick">{i === 0 ? 'This week' : shortDate(w.monday)}</span>}
          </li>
        ))}
      </ol>
      {after && <span className="after muted">and later</span>}
    </div>
  )
}

/** "12 Oct": a week's Monday under its cell, short enough to fit. */
const shortDate = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-IE', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** Days apart, for whether one sub-hire over them all reads as one hire. */
const daysApart = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000)

/**
 * Hiring a shortage in (ADR 0281): who from, first who we last hired it from, and how: on each job's kit, as much as each
 * needs, the job booked to start last taking it first, so each job's order to the supplier follows from its Kit tab as
 * before; or, where several jobs share it, one sub-hire over all their days (ADR 0258), made as a draft and opened, to be
 * sent from there. Either is undone in a press: the kit by Undo, the draft by taking it away on its page.
 */
function HireIn({ s, view, today, onDone }: { s: Shortage; view: View; today: string; onDone: () => void }) {
  const [from, setFrom] = useState(s.supplier ?? '')
  // The jobs holding it on its short days: more than one, and one sub-hire over them all is offered.
  const jobs = s.jobs.filter((j) => j.hold === 'held').length
  const [how, setHow] = useState<'each' | 'one'>(jobs > 1 && daysApart(s.first, s.last) <= 14 ? 'one' : 'each')
  const { run, error, refuse } = useAct()
  const name = s.model?.name ?? 'A product'
  const lines = new Map(view.kit.lines.map((l) => [l.id, l]))
  const jobName = (id: string) => s.jobs.find((j) => j.jobId === id)?.name ?? 'a job'
  const each = s.cover.map((c) => `${c.add.toLocaleString('en-IE')} on ${jobName(c.jobId)}`).join(', ')
  const save = (e: FormEvent) => {
    e.preventDefault()
    const supplier = from.trim().replace(/\s+/g, ' ')
    if (!supplier) return refuse('Say who it comes from.')
    if (how === 'one') {
      const id = newId()
      const notes = `For the shortage of ${name} on ${s.jobs.map((j) => j.name).join(', ')}.`.slice(0, SUBHIRE_NOTES_LENGTH)
      void run(() =>
        client.mutate('subhireOrder.create', {
          id,
          projectId: null,
          supplier,
          delivery: 'deliver',
          inDay: s.first,
          backDay: s.last,
          lines: [{ modelId: s.modelId, qty: s.short }],
          notes,
        }),
      ).then((ok) => {
        if (!ok) return
        onDone()
        location.hash = `#stock/subhire/${encodeURIComponent(id)}`
      })
      return
    }
    // Each line as it was, so Undo puts it back. A line already subhired from someone else keeps them: what's added comes with it.
    const was = s.cover.map((c) => ({ c, l: lines.get(c.lineId) })).filter((x) => !!x.l)
    void run(async () => {
      for (const { c, l } of was) {
        const keep = l!.subhireQty > 0 && !!l!.supplier.trim()
        await client.mutate('kit.update', { id: l!.id, subhireQty: Math.min(l!.qty, l!.subhireQty + c.add), ...(keep ? {} : { supplier }) })
      }
    }).then((ok) => {
      if (!ok) return
      onDone()
      void import('../notices.ts').then(({ showToast }) =>
        showToast({
          id: `hire-in-${s.modelId}-${Date.now()}`,
          title: `${s.short.toLocaleString('en-IE')} × ${name} to hire in from ${supplier}`,
          body: `${each[0]!.toUpperCase()}${each.slice(1)}. Each job's Kit tab orders it.`,
          undo: () =>
            act(async () => {
              for (const { l } of was) await client.mutate('kit.update', { id: l!.id, subhireQty: l!.subhireQty, supplier: l!.supplier })
            }),
          undone: `${name} is back as it was on ${plural(was.length, 'job')}`,
        }),
      )
    })
  }
  return (
    <form className="grid-form hire-in" onSubmit={save} aria-label={`Hire ${name} in`}>
      <label className="wide">
        Who from
        <input value={from} onChange={(e) => setFrom(e.target.value)} list="shortage-supplier-names" required maxLength={200} autoFocus />
        <datalist id="shortage-supplier-names">
          {view.suppliers.names.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        {s.supplier && <small>Last hired from {s.supplier}.</small>}
      </label>
      {jobs > 1 ? (
        <fieldset className="choices wide">
          <legend>How</legend>
          <label className="signal">
            <input type="radio" name={`how-${s.modelId}`} checked={how === 'one'} onChange={() => setHow('one')} />
            <span>
              One sub-hire for the {jobs} jobs: {s.short.toLocaleString('en-IE')}{' '}
              {s.first === s.last ? `on ${dayLabel(s.first, today)}` : `from ${dayLabel(s.first, today)} to ${dayLabel(s.last, today)}`}
            </span>
          </label>
          <label className="signal">
            <input type="radio" name={`how-${s.modelId}`} checked={how === 'each'} onChange={() => setHow('each')} />
            <span>On the jobs' kit: {each}</span>
          </label>
        </fieldset>
      ) : (
        <p className="wide hint">
          On {jobName(s.cover[0]!.jobId)}'s kit: {s.cover[0]!.add.toLocaleString('en-IE')} subhired, ordered from its Kit tab.
        </p>
      )}
      {how === 'one' && jobs > 1 && (
        <p className="wide hint">Made as a draft and opened, to send from there. It counts as ours for its days once it's marked as ordered.</p>
      )}
      <Refusal error={error} className="wide" />
      <button type="submit" className="primary">
        {how === 'one' && jobs > 1 ? 'Make the sub-hire' : 'Hire them in'}
      </button>
      <button type="button" className="link quiet" onClick={onDone}>
        Cancel
      </button>
    </form>
  )
}

/**
 * On the Notifications list, for whoever runs the stock (ADR 0282): each product whose day to order by has come, and
 * each newly short on a job that holds its kit, the new ones marked as the list's are. Opening the list has seen them.
 */
export function ShortagesToOrder() {
  const looksAfterStock = useAccess().can('stock')
  const news = useShortageNews()
  // What was new as the list was opened stays marked while it's open, though opening it has seen them.
  const [asOpened] = useState(() => new Set(news.fresh.map((w) => w.key)))
  useEffect(() => markShortagesSeen(), [news.fresh])
  if (!looksAfterStock) return null
  const isNew = (key: string) => asOpened.has(key) || news.fresh.some((w) => w.key === key)
  // One row a product: the day to order by come first, then a job gone short; a product only short later, and seen, is on the page.
  const rows = [...new Set(news.warnings.map((w) => w.modelId))]
    .map((id) => news.warnings.filter((w) => w.modelId === id))
    .filter((ws) => ws.some((w) => w.kind === 'order' || isNew(w.key)))
  if (rows.length === 0) return null
  return (
    <section className="card attention shortages-to-order" aria-labelledby="shortages-to-order">
      <h2 id="shortages-to-order">Kit to hire in</h2>
      <p className="hint">
        Products that confirmed jobs and quotes sent need more of than we have: a job newly short shows once, and a day to order by come stays until it's
        ordered.
      </p>
      {rows.map((ws) => {
        const w = ws[0]!
        const fresh = ws.some((x) => isNew(x.key))
        return (
          <div className={fresh ? 'row problem new' : 'row problem'} key={w.modelId}>
            <div>
              <p>
                {fresh && (
                  <span className="new-mark">
                    <span className="dot" aria-hidden="true" />
                    New<span className="sr-only">: </span>
                  </span>
                )}
                <b>{w.title}</b>
              </p>
              <p>{w.body}</p>
            </div>
          </div>
        )
      })}
      <a className="button" href="#stock/shortages">
        Open Shortages
      </a>
    </section>
  )
}
