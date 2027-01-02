import { DEPARTMENT_LABELS, DEPARTMENTS, plural, type View } from '@sh/shared'
import { useState } from 'react'
import { Heading } from '../Icon.tsx'
import { ShowAll } from '../Fold.tsx'
import { time } from './countWords.ts'
import { thisDevice } from '../thisDevice.ts'

/**
 * How far the stocktake has got (ADR 0177), on the Counting page: who's
 * counting where right now, on any phone, so two people don't take the same
 * bay; how many places have been counted; and how much of the numbered kit
 * has its label, by department. Worked out on each phone from what it
 * holds, so it needs no signal beyond what's synced.
 *
 * And the labels still needed (the labelling review, step 10): how many
 * numbered items have no label yet, how many labels are set aside for them
 * already, by department and by product, and how many rolls that comes to
 * once the person says how many labels are on a roll of theirs.
 */
const ROLL_KEY = 'sh.labels.roll'
/** How many labels a roll holds, as last typed on this device: stock differs, so nobody is told a number they didn't give. */
function savedRoll(): string {
  try {
    return localStorage.getItem(ROLL_KEY) ?? ''
  } catch {
    return ''
  }
}

/** How far the stocktake has got: see the note at the top of this file. */
export function Stocktake({ view, mine }: { view: View; mine: string | undefined }) {
  const w = view.warehouse
  const underWay = view.counts.underWay
  const places = w.places.length
  const counted = w.places.filter((p) => view.counts.of({ placeId: p.id }).length > 0).length
  // Numbered kit: items with their label, and those still counted without one.
  const numbered = w.models.filter((m) => m.tracking === 'serialised' && !m.isCase)
  const byDept = DEPARTMENTS.map((d) => {
    const ms = numbered.filter((m) => m.department === d)
    const labelled = ms.reduce((n, m) => n + m.items.length, 0)
    return { d, labelled, all: labelled + ms.reduce((n, m) => n + m.countedTotal, 0) }
  }).filter((x) => x.all > 0)
  // Labels still needed: those without one, less the product's own labels set aside and not on an item yet.
  const aside = new Map<string, number>()
  for (const r of view.labels.runs) if (r.modelId && r.used < r.count) aside.set(r.modelId, (aside.get(r.modelId) ?? 0) + r.count - r.used)
  const toLabel = numbered
    .filter((m) => m.countedTotal > 0)
    .map((m) => ({ m, need: m.countedTotal, ready: Math.min(m.countedTotal, aside.get(m.id) ?? 0) }))
    .sort((a, b) => b.need - a.need || a.m.name.localeCompare(b.m.name))
  const need = toLabel.reduce((n, x) => n + x.need, 0)
  const ready = toLabel.reduce((n, x) => n + x.ready, 0)
  const [roll, setRoll] = useState(savedRoll)
  const perRoll = /^\d{1,6}$/.test(roll.trim()) && Number(roll) > 0 ? Number(roll) : undefined
  const keepRoll = (text: string) => {
    setRoll(text)
    try {
      localStorage.setItem(ROLL_KEY, text.trim())
    } catch {
      // Kept for this page only.
    }
  }
  const labelled = byDept.reduce((n, x) => n + x.labelled, 0)
  const all = byDept.reduce((n, x) => n + x.all, 0)
  if (places === 0 && all === 0 && underWay.length === 0) return null
  return (
    <section className="card stocktake" aria-label="The stocktake">
      <Heading icon="count">The stocktake</Heading>
      <h3 className="group">Counting now</h3>
      {underWay.length === 0 ? (
        <p className="hint">Nobody is counting right now.</p>
      ) : (
        <ShowAll items={underWay} limit={8} what="counts under way">
          {(rows) => (
            <ul className="job-list under-way-list">
              {rows.map((u) => (
                <li key={u.id}>
                  <a className="job-row" href={u.placeId ? `#stock/place/${u.placeId}` : `#stock/item/${u.caseId}`}>
                    <div>
                      <b>{u.what}</b>
                      <p>
                        {u.id === mine ? `You, on ${thisDevice()}` : (u.person?.name ?? 'Someone not named')}, since {time(u.startedAt)}
                      </p>
                    </div>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </ShowAll>
      )}
      {places > 0 && (
        <div className="stocktake-line">
          <p>
            <b>{counted.toLocaleString('en-IE')}</b> of {plural(places, 'place')} counted at least once
          </p>
          <progress max={places} value={counted} aria-label="Places counted" />
        </div>
      )}
      {all > 0 && (
        <>
          <div className="stocktake-line">
            <p>
              <b>{labelled.toLocaleString('en-IE')}</b> of {all.toLocaleString('en-IE')} numbered items labelled
            </p>
            <progress max={all} value={labelled} aria-label="Numbered items labelled" />
          </div>
          {byDept.length > 1 && (
            <ul className="stocktake-depts">
              {byDept.map((x) => (
                <li key={x.d}>
                  <span>{DEPARTMENT_LABELS[x.d]}</span>
                  <span className="figure">
                    {x.labelled.toLocaleString('en-IE')} of {x.all.toLocaleString('en-IE')}
                    {x.all > x.labelled && `, ${(x.all - x.labelled).toLocaleString('en-IE')} to go`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {need > 0 && (
        <div className="labels-needed" role="group" aria-label="Labels still needed">
          <h3 className="group">Labels still needed</h3>
          <p>
            <b>{need.toLocaleString('en-IE')}</b> numbered {need === 1 ? 'item has' : 'items have'} no label yet.
            {ready > 0 &&
              ` ${plural(ready, 'label')} for them ${ready === 1 ? 'is' : 'are'} set aside already, so ${need - ready === 0 ? 'none are' : `${(need - ready).toLocaleString('en-IE')} ${need - ready === 1 ? 'is' : 'are'}`} still to make.`}
          </p>
          <label className="roll-field">
            <span>
              Labels on a roll <small>Kept on this device, to say how many rolls that is.</small>
            </span>
            <input type="text" inputMode="numeric" value={roll} onChange={(e) => keepRoll(e.target.value)} placeholder="e.g. 1000" autoComplete="off" maxLength={6} />
          </label>
          {perRoll !== undefined && need - ready > 0 && (
            <p role="status">
              That is {plural(Math.ceil((need - ready) / perRoll), 'roll')} of {perRoll.toLocaleString('en-IE')}
              {(need - ready) % perRoll ? `, with ${(perRoll - ((need - ready) % perRoll)).toLocaleString('en-IE')} labels over` : ''}. Spoilt labels and reprints are not counted in.
            </p>
          )}
          <details>
            <summary>By product ({toLabel.length.toLocaleString('en-IE')})</summary>
            <ShowAll items={toLabel} limit={12} what="products">
              {(rows) => (
                <ul className="stocktake-depts">
                  {rows.map((x) => (
                    <li key={x.m.id}>
                      <a href={`#stock/product/${x.m.id}`}>{x.m.name}</a>
                      <span className="figure">
                        {x.need.toLocaleString('en-IE')}
                        {x.ready > 0 && `, ${x.ready.toLocaleString('en-IE')} set aside`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </ShowAll>
          </details>
        </div>
      )}
    </section>
  )
}
