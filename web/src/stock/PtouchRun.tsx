import { findProducts, isCable, plural, ptouchTape, shownName, type ModelView, type PtouchDots } from '@sh/shared'
import { useMemo, useState } from 'react'
import { Heading } from '../Icon.tsx'
import { SearchField } from '../SearchField.tsx'
import { useView } from '../view.ts'
import { cableLabelFor, PtouchPreview, PtouchPrint, PtouchTapeFields, PTOUCH_MOST, ptouchDotsFor, ptouchSaved, useTypeReady } from './ptouch-parts.tsx'

/**
 * Several cables' heat-shrink labels in one run on a Brother P-touch
 * (ADR 0277, step 2), on Stock › Labels: find each cable, say how many labels
 * it takes (two for each cable, one at each end), and print them all in one
 * go, each cut off as it's done, in the order they were added. Cables come
 * first in what's found, as those are what the labels are for.
 */

interface Chosen {
  id: string
  count: string
}

/** How many of a cable's labels, or 0 when what's typed isn't a whole number from 1. */
const howMany = (count: string) => {
  const n = Number(count)
  return Number.isInteger(n) && n >= 1 ? n : 0
}

export function PtouchRun() {
  const view = useView()
  const models = view.warehouse.models
  const first = useMemo(ptouchSaved, [])
  const [tapeId, setTapeId] = useState(first.tape)
  const [flag, setFlag] = useState(first.flag)
  const tape = ptouchTape(tapeId)
  const ready = useTypeReady()
  const [typed, setTyped] = useState('')
  const [chosen, setChosen] = useState<Chosen[]>([])

  const byId = useMemo(() => new Map(models.map((m) => [m.id, m])), [models])
  const picked = chosen.flatMap((c) => {
    const m = byId.get(c.id)
    return m ? [{ m, count: c.count }] : []
  })
  const found = useMemo(() => {
    const taken = new Set(chosen.map((c) => c.id))
    const all = findProducts(models, typed).filter((f) => !taken.has(f.product.id))
    // Cables first, keeping the finder's order within each.
    return [...all.filter((f) => isCable(f.product)), ...all.filter((f) => !isCable(f.product))].slice(0, 6)
  }, [models, typed, chosen])

  const dotsOf = useMemo(() => {
    const cache = new Map<string, PtouchDots>()
    return (m: ModelView) => {
      if (!ready) return undefined
      let d = cache.get(m.id)
      if (!d) cache.set(m.id, (d = ptouchDotsFor(cableLabelFor(m, view.office.cableColours), tape, flag)))
      return d
    }
  }, [ready, tape, flag, view.office.cableColours])

  const total = picked.reduce((sum, p) => sum + howMany(p.count), 0)
  const tooMany = total > PTOUCH_MOST
  const add = (id: string) => {
    setChosen((c) => [...c, { id, count: '2' }])
    setTyped('')
  }
  const setCount = (id: string, count: string) => setChosen((c) => c.map((x) => (x.id === id ? { ...x, count } : x)))
  const remove = (id: string) => setChosen((c) => c.filter((x) => x.id !== id))
  const run = () => {
    if (!ready || tooMany) return undefined
    return picked.flatMap((p) => {
      const d = dotsOf(p.m)
      return d ? Array.from({ length: howMany(p.count) }, () => d) : []
    })
  }

  return (
    <section className="card ptouch-labels ptouch-run" aria-label="Heat-shrink labels for several cables">
      <Heading icon="label">Heat-shrink labels for several cables</Heading>
      <p className="hint">On a Brother P-touch: find each cable, say how many labels it takes, and print them all in one run, each cut off as it’s done.</p>
      <div className="grid-form">
        <PtouchTapeFields tape={tape} flag={flag} onTape={setTapeId} onFlag={setFlag} />
      </div>
      <SearchField
        className="search"
        type="search"
        placeholder="Find a cable, such as XLR 10 m"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        aria-label="Find a cable"
      />
      {found.length > 0 && (
        <ul className="ptouch-found" aria-label="Found">
          {found.map((f) => (
            <li key={f.product.id}>
              <span>
                {shownName(f.product)}
                {f.via && <small>{f.via}</small>}
              </span>
              <button type="button" onClick={() => add(f.product.id)} aria-label={`Add ${shownName(f.product)}`}>
                Add
              </button>
            </li>
          ))}
        </ul>
      )}
      {typed.trim() && found.length === 0 && <p className="hint">Nothing found by that.</p>}
      {picked.length > 0 && (
        <ul className="ptouch-chosen" aria-label="In the run">
          {picked.map(({ m, count }) => {
            const d = dotsOf(m)
            const name = shownName(m) ?? m.name
            return (
              <li key={m.id}>
                <div className="ptouch-chosen-head">
                  <b>{name}</b>
                  <label>
                    Labels
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={PTOUCH_MOST}
                      value={count}
                      onChange={(e) => setCount(m.id, e.target.value)}
                      aria-invalid={!howMany(count)}
                      aria-label={`Labels for ${name}`}
                    />
                  </label>
                  <button type="button" className="link quiet" onClick={() => remove(m.id)} aria-label={`Remove ${name}`}>
                    Remove
                  </button>
                </div>
                {d && <PtouchPreview dots={d} tape={tape} name={name} />}
              </li>
            )
          })}
        </ul>
      )}
      {picked.length > 0 && (
        <p className="hint" role="status">
          {tooMany
            ? `${plural(total, 'label')} is more than one run takes. Print up to ${PTOUCH_MOST} at a time.`
            : `${plural(total, 'label')} for ${plural(picked.length, 'cable')}. Two for a cable, one at each end.`}
        </p>
      )}
      <PtouchPrint count={tooMany || !ready ? 0 : total} tape={tape} onTape={setTapeId} labels={run} />
    </section>
  )
}
