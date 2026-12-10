import {
  addDays,
  dayLabel,
  listed,
  LONG_NAME,
  money,
  orderNumber,
  plural,
  subhireRows,
  subhireSpend,
  SUBHIRE_PHASE_LABELS,
  SUBHIRE_ROW_FILTERS,
  SUBHIRE_ROW_SORTS,
  type JobSupplier,
  type OrderView,
  type SubhireRow,
  type View,
} from '@sh/shared'
import { useMemo, useState } from 'react'
import { plain, wordsOf } from '../crew/People.tsx'
import { Empty } from '../Empty.tsx'
import { Fold, ShowAll } from '../Fold.tsx'
import { Heading } from '../Icon.tsx'
import { Page, Top } from '../jobs/common.tsx'
import { FromSupplier, OrderForm } from '../jobs/Subhire.tsx'
import { ListTools, useListChoices } from '../ListTools.tsx'
import { useAccess } from '../role.ts'
import { StatusPill, type PillTone } from '../StatusPill.tsx'
import { STOCK, SUBHIRE } from '../Up.tsx'
import { useToday } from '../view.ts'
import { StockViews } from '../Views.tsx'
import { SearchField } from '../SearchField.tsx'

/**
 * Stock › Sub-hire (#stock/subhire, ADR 0256), the fourth step of sub-hire: every job's hire from every supplier in one
 * list, by where it's at (to order, to confirm, due in, with us, out with the job, due back to them, done), the soonest
 * due first and what's late said in words, each going to the job's Kit tab where it's done. Whoever sees money also sees
 * what we agreed to pay each supplier over the last twelve months. Worked out on the device from what it has.
 */
export function SubhireOverviewScreen({ view }: { view: View }) {
  const today = useToday()
  const seesMoney = useAccess().can('money')
  const mayKit = useAccess().can('kit')
  const [find, setFind] = useState('')
  const [choices, setChoices] = useListChoices('subhire', { phase: 'open' })
  const all = useMemo(() => subhireRows(view.subhire, view.jobs, today), [view.subhire, view.jobs, today])
  const words = wordsOf(find)
  const searched = words.length
    ? all.filter((r) =>
        words.every((w) =>
          plain(
            [r.s.name, r.job?.name ?? LONG_NAME, r.s.order ? orderNumber(r.s.order.number) : '', ...r.s.wanted.map((x) => x.model?.name ?? '')].join(' '),
          ).includes(w),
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
      <Top
        view={view}
        title="Stock"
        views={<StockViews view={view} current="subhire" />}
        heading="Sub-hire"
        add={mayKit ? { key: 'subhire', label: 'New sub-hire' } : undefined}
      />
      <section className="card plain" aria-label="Everything hired in">
        {mayKit && (
          <Fold label="New sub-hire" from="subhire">
            <div className="subhire">
              <p className="hint">For kit hired in over several shows, not for one job. Kit for one job is ordered from its Kit tab.</p>
              <OrderForm
                job={undefined}
                s={undefined}
                order={undefined}
                view={view}
                onDone={() => undefined}
                onMade={(id) => (location.hash = `#stock/subhire/${encodeURIComponent(id)}`)}
              />
            </div>
          </Fold>
        )}
        {all.length === 0 ? (
          <Empty>
            Kit subhired on a job, with who from, shows here, from ordering it to sending it back. New sub-hire, at the top, is for kit hired in over several
            shows.
          </Empty>
        ) : (
          <>
            <p className="subhire-figure">
              {figure.length ? figure.join(' · ') : 'Nothing hired in needs doing.'}
              {late > 0 && <b className="late"> · {plural(late, 'late')}</b>}
            </p>
            <SearchField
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
                <li key={r.job ? `${r.job.id}:${r.s.key}` : (r.s.order?.id ?? r.s.key)}>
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
    <a className="job-row" href={r.job ? `#jobs/${encodeURIComponent(r.job.id)}/kit` : `#stock/subhire/${encodeURIComponent(o!.id)}`}>
      <div>
        <b>
          {r.s.name}
          {o && <span className="muted"> · {orderNumber(o.number)}</span>}
        </b>
        <p>
          {r.job?.name ?? LONG_NAME} · {what}
        </p>
        {(r.due || kit.length > 0) && (
          <p className={r.late ? 'late' : 'muted'}>
            {[
              r.due &&
                `${r.job ? DUE_WORDS[r.phase] : r.phase === 'order' || r.phase === 'confirm' || r.phase === 'in' ? 'In' : 'Back'} ${dayLabel(r.due, today)}${r.late ? ', late' : ''}`,
              ...kit,
            ]
              .filter(Boolean)
              .join(' · ')}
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

/**
 * A sub-hire over several shows (#stock/subhire/<id>, ADR 0258): ordered, confirmed, booked in and sent back here, as a
 * job's is on its Kit tab, with the jobs in its days that have its products on their kit, where its kit goes out with ours.
 */
export function LongSubhireScreen({ view, id }: { view: View; id: string }) {
  const today = useToday()
  const mayKit = useAccess().can('kit')
  const o = view.subhire.of(id)
  const up = { steps: [STOCK, SUBHIRE], here: o ? orderNumber(o.number) : undefined }
  if (!o)
    return (
      <Page view={view} title="Stock" className="warehouse" up={up}>
        <section className="card">
          <p className="empty">This sub-hire isn't on this device. It may still be on its way: check again once it says “Up to date”.</p>
        </section>
      </Page>
    )
  if (o.projectId)
    return (
      <Page view={view} title="Stock" className="warehouse" up={up}>
        <section className="card">
          <p className="empty">
            {orderNumber(o.number)} is for one job: <a href={`#jobs/${encodeURIComponent(o.projectId)}/kit`}>{o.job?.name ?? 'open its Kit tab'}</a>.
          </p>
        </section>
      </Page>
    )
  const s: JobSupplier = {
    key: o.id,
    name: o.from?.name ?? o.supplier,
    from: o.from,
    wanted: o.lines.map((l) => ({ modelId: l.modelId, model: l.model, qty: l.qty })),
    order: o,
    cancelled: [],
    differs: [],
    span: o.inDay && o.backDay ? { start: o.inDay, end: o.backDay } : undefined,
  }
  return (
    <Page
      view={view}
      title="Stock"
      className="warehouse"
      up={up}
      heading={`${orderNumber(o.number)} · ${s.name}`}
      sub={<p>For several shows{o.inDay && o.backDay ? ` · ours from ${dayLabel(o.inDay, today)} to ${dayLabel(o.backDay, today)}` : ''}</p>}
    >
      <section className="card subhire" aria-label="The sub-hire">
        <FromSupplier job={undefined} s={s} mayKit={mayKit} view={view} />
      </section>
      <JobsInItsDays view={view} o={o} />
    </Page>
  )
}

/** The jobs in its days with its products on their kit: where its kit goes, picked with ours. */
function JobsInItsDays({ view, o }: { view: View; o: OrderView }) {
  const today = useToday()
  const byJob = new Map<string, { name: string; start: string | undefined; what: Map<string, number> }>()
  for (const l of view.kit.lines) {
    if (!l.job || l.hold === 'none' || !l.hiredIn.some((h) => h.orderId === o.id)) continue
    const j = byJob.get(l.projectId) ?? { name: l.job.name, start: l.job.span?.start, what: new Map<string, number>() }
    const name = l.model?.name ?? 'A product'
    j.what.set(name, (j.what.get(name) ?? 0) + l.own)
    byJob.set(l.projectId, j)
  }
  const jobs = [...byJob].sort(([, a], [, b]) => (a.start ?? '').localeCompare(b.start ?? '') || a.name.localeCompare(b.name))
  return (
    <section className="card" aria-label="Jobs in its days">
      <Heading icon="calendar">Jobs in its days</Heading>
      {o.status === 'draft' && <p className="hint">Its kit counts as ours once it's marked as ordered.</p>}
      {jobs.length === 0 ? (
        <p className="empty">No job in its days has its products on the kit yet.</p>
      ) : (
        <ul className="job-list">
          {jobs.map(([id, j]) => (
            <li key={id}>
              <a className="job-row" href={`#jobs/${encodeURIComponent(id)}/kit`}>
                <div>
                  <b>{j.name}</b>
                  <p>
                    {[j.start && dayLabel(j.start, today), [...j.what].map(([name, qty]) => `${qty.toLocaleString('en-IE')} × ${name}`).join(', ')]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
