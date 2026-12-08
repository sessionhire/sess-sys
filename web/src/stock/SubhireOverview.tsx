import {
  addDays,
  dayLabel,
  listed,
  money,
  orderNumber,
  plural,
  subhireRows,
  subhireSpend,
  SUBHIRE_PHASE_LABELS,
  SUBHIRE_ROW_FILTERS,
  SUBHIRE_ROW_SORTS,
  type SubhireRow,
  type View,
} from '@sh/shared'
import { useMemo, useState } from 'react'
import { plain, wordsOf } from '../crew/People.tsx'
import { Empty } from '../Empty.tsx'
import { ShowAll } from '../Fold.tsx'
import { Heading } from '../Icon.tsx'
import { Top } from '../jobs/common.tsx'
import { ListTools, useListChoices } from '../ListTools.tsx'
import { useAccess } from '../role.ts'
import { StatusPill, type PillTone } from '../StatusPill.tsx'
import { useToday } from '../view.ts'
import { StockViews } from '../Views.tsx'

/**
 * Stock › Sub-hire (#stock/subhire, ADR 0256), the fourth step of sub-hire: every job's hire from every supplier in one
 * list, by where it's at (to order, to confirm, due in, with us, out with the job, due back to them, done), the soonest
 * due first and what's late said in words, each going to the job's Kit tab where it's done. Whoever sees money also sees
 * what we agreed to pay each supplier over the last twelve months. Worked out on the device from what it has.
 */
export function SubhireOverviewScreen({ view }: { view: View }) {
  const today = useToday()
  const seesMoney = useAccess().can('money')
  const [find, setFind] = useState('')
  const [choices, setChoices] = useListChoices('subhire', { phase: 'open' })
  const all = useMemo(() => subhireRows(view.subhire, view.jobs, today), [view.subhire, view.jobs, today])
  const words = wordsOf(find)
  const searched = words.length
    ? all.filter((r) =>
        words.every((w) =>
          plain([r.s.name, r.job.name, r.s.order ? orderNumber(r.s.order.number) : '', ...r.s.wanted.map((x) => x.model?.name ?? '')].join(' ')).includes(w),
        ),
      )
    : all
  const shown = listed(searched, SUBHIRE_ROW_FILTERS, SUBHIRE_ROW_SORTS, choices)
  const open = all.filter((r) => r.phase !== 'done')
  const late = open.filter((r) => r.late).length
  const count = (p: SubhireRow['phase']) => open.filter((r) => r.phase === p).length
  const figure = [
    count('order') && `${count('order').toLocaleString('en-IE')} to order`,
    count('confirm') && `${count('confirm').toLocaleString('en-IE')} to confirm`,
    count('in') && `${count('in').toLocaleString('en-IE')} due in`,
    count('here') && `${count('here').toLocaleString('en-IE')} with us`,
    count('out') && `${count('out').toLocaleString('en-IE')} out`,
    count('back') && `${count('back').toLocaleString('en-IE')} due back`,
  ].filter(Boolean)
  return (
    <div className="app warehouse subhire-overview">
      <Top view={view} title="Stock" views={<StockViews view={view} current="subhire" />} heading="Sub-hire" />
      <section className="card plain" aria-label="Everything hired in">
        {all.length === 0 ? (
          <Empty>Kit subhired on a job, with who from, shows here, from ordering it to sending it back.</Empty>
        ) : (
          <>
            <p className="subhire-figure">
              {figure.length ? figure.join(' · ') : 'Nothing hired in needs doing.'}
              {late > 0 && <b className="late"> · {plural(late, 'late')}</b>}
            </p>
            <input
              className="search"
              type="search"
              placeholder="Supplier, job, PO or product"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              aria-label="Find a sub-hire"
            />
            <ListTools
              name="subhire"
              items={searched}
              filters={SUBHIRE_ROW_FILTERS}
              sorts={SUBHIRE_ROW_SORTS}
              choices={choices}
              onChange={setChoices}
              shown={shown.length}
              what="sub-hires"
            />
          </>
        )}
        {all.length > 0 && shown.length === 0 && <p className="empty">Nothing here matches.</p>}
        <ShowAll items={shown} limit={30} what="sub-hires" name="subhire">
          {(rows) => (
            <ul className="job-list">
              {rows.map((r) => (
                <li key={`${r.job.id}:${r.s.key}`}>
                  <OverviewRow r={r} today={today} />
                </li>
              ))}
            </ul>
          )}
        </ShowAll>
      </section>
      {seesMoney && <Spend view={view} today={today} />}
    </div>
  )
}

const TONES: Record<SubhireRow['phase'], PillTone> = {
  order: 'pending',
  confirm: 'pending',
  in: 'pending',
  here: 'confirmed',
  out: 'confirmed',
  back: 'pending',
  done: 'cancelled',
}

/** When it's due, said for the phase: "In Mon 14 Dec", "Back Wed 16 Dec". */
const DUE_WORDS: Record<SubhireRow['phase'], string> = {
  order: 'Job starts',
  confirm: 'In',
  in: 'In',
  here: 'Goes out',
  out: 'Job ends',
  back: 'Back',
  done: 'Back',
}

function OverviewRow({ r, today }: { r: SubhireRow; today: string }) {
  const o = r.s.order
  const lines = o ? o.lines.map((l) => ({ qty: l.qty, name: l.model?.name })) : r.s.wanted.map((w) => ({ qty: w.qty, name: w.model?.name }))
  const what = lines.map((l) => `${l.qty.toLocaleString('en-IE')} × ${l.name ?? 'a product since removed'}`).join(', ')
  const t = o?.totals
  const kit =
    t && (t.in > 0 || t.out > 0)
      ? [t.in < t.ordered && `${(t.ordered - t.in).toLocaleString('en-IE')} short`, t.damaged > 0 && `${t.damaged.toLocaleString('en-IE')} damaged`].filter(
          Boolean,
        )
      : []
  return (
    <a className="job-row" href={`#jobs/${encodeURIComponent(r.job.id)}/kit`}>
      <div>
        <b>
          {r.s.name}
          {o && <span className="muted"> · {orderNumber(o.number)}</span>}
        </b>
        <p>
          {r.job.name} · {what}
        </p>
        {(r.due || kit.length > 0) && (
          <p className={r.late ? 'late' : 'muted'}>
            {[r.due && `${DUE_WORDS[r.phase]} ${dayLabel(r.due, today)}${r.late ? ', late' : ''}`, ...kit].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>
      <div className="side">
        <StatusPill tone={r.late ? 'bad' : TONES[r.phase]} pending={!!o?.pending}>
          {SUBHIRE_PHASE_LABELS[r.phase]}
        </StatusPill>
      </div>
    </a>
  )
}

/** What we agreed to pay each supplier for kit coming in over the last twelve months and from here on, for whoever sees money. */
function Spend({ view, today }: { view: View; today: string }) {
  const spend = subhireSpend(view.subhire, addDays(today, -365))
  if (spend.length === 0) return null
  return (
    <section className="card subhire-spend" aria-label="Spend with each supplier">
      <Heading icon="company">Spend with each supplier</Heading>
      <p className="hint">Agreed on orders, kit in from twelve months ago on. Cancelled orders left out.</p>
      <ul className="spend-list">
        {spend.map((s) => (
          <li key={s.name}>
            <span>
              <b>{s.name}</b> <span className="muted">{plural(s.orders, 'order')}</span>
              {s.unpriced > 0 && <span className="muted"> · {plural(s.unpriced, 'line')} with no price yet</span>}
            </span>
            <span className="amount">{money(s.cents)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
