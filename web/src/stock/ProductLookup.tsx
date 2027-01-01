import {
  FINISH_LOOKUP_ABOUT_CENTS,
  LOOKUP_SAID_LENGTH,
  lookupChange,
  lookupRows,
  manualWhere,
  plural,
  SURE_WORDS,
  type LookupRow,
  type ModelView,
  type ProductLookup as Looked,
  type ProductLookupReading,
  type View,
} from '@sh/shared'
import { useState, type FormEvent } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { postJson } from '../jobs/rms.ts'
import { client } from '../sync.ts'
import { useView } from '../view.ts'
import { dollars, LOOKUP_WAITS_MS, setLook, useFinishStatus, useLook, whyNot } from './FinishLookup.tsx'

/**
 * Claude looks one product up from its own page (ADR 0309), whether or not
 * it's on To finish: something can be typed to help it, and what it finds
 * comes back a line a thing, what's missing first and then what the list has
 * differently, now and found side by side. Nothing is saved until it's
 * ticked; a gap comes ticked when Claude is sure, a change never does.
 */
export function ProductLookup({ m, view, mayChange, onStay, onClose }: { m: ModelView; view: View; mayChange: boolean; onStay: () => void; onClose: (saved?: string) => void }) {
  const look = useLook(m.id)
  const [said, setSaid] = useState('')
  const status = useFinishStatus()
  const ok = status.state === 'ready' ? status.data : undefined

  const ask = async () => {
    setLook(m.id, { state: 'asking' })
    const l = await postJson<Looked>('/api/stock/product/look-up', { modelId: m.id, said }, LOOKUP_WAITS_MS)
    setLook(m.id, l.state === 'ready' ? { state: 'ready', reading: l.data.reading } : { state: 'failed', error: whyNot(l) })
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void ask()
  }
  // Back to the form, which stays open though there's no look-up now: it may have been opened by one made on To finish.
  const again = () => {
    onStay()
    setLook(m.id, undefined)
  }
  const close = (saved?: string) => {
    // Put away, so it doesn't open again with the page; saved, To finish says so too.
    setLook(m.id, saved ? { state: 'taken' } : undefined)
    onClose(saved)
  }

  return (
    <section className="product-lookup" aria-label="Look it up with Claude">
      <h3>Look it up with Claude</h3>
      {look?.state === 'asking' ? (
        <p role="status" aria-busy="true">
          Claude is looking it up. It can take a minute or so; you can leave this page and come back.
        </p>
      ) : look?.state === 'ready' ? (
        <Found m={m} view={view} reading={look.reading} mayChange={mayChange} onAgain={again} onClose={close} />
      ) : (
        <form className="grid-form" onSubmit={submit}>
          <p className="hint wide">
            Claude searches the web, the maker’s page first, for what’s missing{mayChange ? ', and checks what’s here against it' : ''}. You choose what to keep.
          </p>
          <label className="wide">
            <span>
              Anything to help it <span className="optional">(optional)</span>
            </span>
            <input value={said} maxLength={LOOKUP_SAID_LENGTH} onChange={(e) => setSaid(e.target.value)} placeholder="e.g. it’s the Mk2, or find its manual" autoComplete="off" />
          </label>
          {look?.state === 'failed' && <Refusal error={`Claude couldn’t look it up: ${look.error}`} className="wide" />}
          {ok && !ok.ok && <p className="hint wide">Claude can’t look products up just now: {ok.why}</p>}
          {status.state === 'offline' && <p className="hint wide">Needs signal to ask Claude.</p>}
          {ok?.ok && (
            <p className="hint wide">
              About {dollars(FINISH_LOOKUP_ABOUT_CENTS)} of Claude’s monthly limit ({dollars(ok.leftCents)} left for kit this month).
            </p>
          )}
          <div className="actions wide">
            <button type="submit" className="primary" disabled={!ok?.ok}>
              {look?.state === 'failed' ? 'Try again' : 'Look it up'}
            </button>
            <button type="button" className="link quiet" onClick={() => close()}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  )
}

/** What Claude found, to tick, with where it came from. */
function Found({
  m,
  view,
  reading,
  mayChange,
  onAgain,
  onClose,
}: {
  m: ModelView
  view: View
  reading: ProductLookupReading
  mayChange: boolean
  onAgain: () => void
  onClose: (saved?: string) => void
}) {
  const { seen } = useView()
  const { run, error } = useAct()
  /** Ticks a person changed; the rest are as they came. */
  const [ticks, setTicks] = useState<Partial<Record<LookupRow['key'], boolean>>>({})
  const rows = lookupRows(m, reading, mayChange, view.warehouse.models.filter((x) => x.id !== m.id))
  const ticked = rows.filter((r) => ticks[r.key] ?? r.ticked)

  const save = () =>
    void run(() => {
      const change = { id: m.id, ...lookupChange(ticked) }
      // Whoever runs the stock may change what's there; anyone else fills in only what's empty.
      return mayChange ? client.mutate('model.update', change, seen) : client.mutate('model.fill', change)
    }).then((ok) => ok && onClose(`Saved from what Claude found: ${ticked.map((r) => r.label.toLowerCase()).join(', ')}.`))

  return (
    <>
      {rows.length > 0 ? (
        <>
          <p className="by-claude">Suggested by Claude. {SURE_WORDS[reading.sure]}.</p>
          <ul className="found">
            {rows.map((r) => (
              <li key={r.key}>
                <label>
                  <input type="checkbox" checked={ticks[r.key] ?? r.ticked} onChange={(e) => setTicks({ ...ticks, [r.key]: e.target.checked })} />
                  <span>
                    {r.label}: <b>{r.key === 'manualLink' ? manualWhere(r.found) : r.found}</b>
                    <small>{r.now === null ? 'Missing now' : `${r.now} now`}</small>
                  </span>
                </label>
                {r.key === 'manualLink' && (
                  <a className="link see" href={r.found} target="_blank" rel="noopener noreferrer">
                    Open it to check
                  </a>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>{reading.known ? 'Claude found nothing to add or change.' : 'Claude couldn’t tell which product this is. Look again with its make and model.'}</p>
      )}
      {reading.said && <p>{reading.said}</p>}
      {reading.sources.length > 0 && (
        <p className="hint">
          From{' '}
          {reading.sources.map((x, i) => (
            <span key={x.url}>
              {i > 0 && ' · '}
              <a href={x.url} target="_blank" rel="noopener noreferrer">
                {x.title || 'a web page'}
              </a>
            </span>
          ))}
        </p>
      )}
      <Refusal error={error} />
      <div className="actions">
        {rows.length > 0 && (
          <button type="button" className="primary" disabled={!ticked.length} onClick={save}>
            {ticked.length ? `Save ${plural(ticked.length, 'detail')}` : 'Nothing ticked'}
          </button>
        )}
        <button type="button" onClick={onAgain}>
          Look again
        </button>
        <button type="button" className="link quiet" onClick={() => onClose()}>
          Close
        </button>
      </div>
    </>
  )
}
