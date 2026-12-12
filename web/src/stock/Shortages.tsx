import {
  dayLabel,
  listed,
  plural,
  shortages,
  SHORTAGE_FILTERS,
  SHORTAGE_GROUP_LABELS,
  SHORTAGE_GROUPS,
  SHORTAGE_SORTS,
  SHORT_NOTICE_DAYS,
  SHORT_WEEKS,
  type Shortage,
  type ShortageWeek,
  type View,
} from '@sh/shared'
import { useMemo, useState } from 'react'
import { plain, wordsOf } from '../crew/People.tsx'
import { Empty } from '../Empty.tsx'
import { ShowAll } from '../Fold.tsx'
import { JobStatusPill, Top } from '../jobs/common.tsx'
import { ListTools, useListChoices } from '../ListTools.tsx'
import { SearchField } from '../SearchField.tsx'
import { StatusPill } from '../StatusPill.tsx'
import { useToday } from '../view.ts'
import { StockViews } from '../Views.tsx'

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
  const all = useMemo(() => shortages(view.kit, today), [view.kit, today])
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
              Confirmed jobs and quotes sent, from today on, with what's already hired in taken off. Order by is {NOTICE_WORDS} before the first day it's short.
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
                <Rows rows={rows} today={today} name={`shortages-${g}`} />
              </div>
            )
          })
        ) : (
          <Rows rows={shown} today={today} name="shortages" />
        )}
      </section>
    </div>
  )
}

function Rows({ rows, today, name }: { rows: readonly Shortage[]; today: string; name: string }) {
  return (
    <ShowAll items={rows} limit={20} what="products" name={name}>
      {(list) => (
        <ul className="shortage-list">
          {list.map((s) => (
            <li key={s.modelId}>
              <ShortageRow s={s} today={today} />
            </li>
          ))}
        </ul>
      )}
    </ShowAll>
  )
}

function ShortageRow({ s, today }: { s: Shortage; today: string }) {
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
