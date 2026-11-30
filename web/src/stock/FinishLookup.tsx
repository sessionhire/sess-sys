import {
  FINISH_LOOKUP_ABOUT_CENTS,
  FINISH_LOOKUPS_AT_ONCE,
  finishFill,
  finishFillWords,
  plural,
  SURE_WORDS,
  type FinishLookup,
  type FinishLookupStatus,
  type FinishReading,
  type ModelView,
} from '@sh/shared'
import { useSyncExternalStore } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { Heading } from '../Icon.tsx'
import { getJson, postJson, useAsked, type Loaded } from '../jobs/rms.ts'
import { client } from '../sync.ts'

/**
 * Claude fills in what a product on To finish is missing (ADR 0230): it looks
 * the make and model up on the web for the weight, the most it draws, its
 * rack size and what one costs new. What it finds is suggested on the
 * product's row, said in words as Claude's, with how sure it is and where it
 * came from; the sure ones come ticked, and one press takes what's ticked.
 * Only empty boxes are filled. The look-ups are kept while the app is open,
 * so moving to a product's page and back doesn't lose them.
 */

/** Claude searches the web: a minute and a half for one, at most. */
const LOOKUP_WAITS_MS = 150_000
const dollars = (c: number) => `$${(c / 100).toFixed(2)}`

type Look = { state: 'asking' } | { state: 'ready'; reading: FinishReading } | { state: 'failed'; error: string } | { state: 'taken' }
type Store = {
  looks: Record<string, Look>
  /** Ticks a person changed; otherwise a suggestion is ticked when Claude is sure. */
  ticks: Record<string, boolean>
  going: boolean
  stopping: boolean
  done: number
  total: number
  cents: number
}
let store: Store = { looks: {}, ticks: {}, going: false, stopping: false, done: 0, total: 0, cents: 0 }
const listeners = new Set<() => void>()
const change = (next: Partial<Store>) => {
  store = { ...store, ...next }
  listeners.forEach((l) => l())
}
const useStore = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => store,
  )

const setLook = (id: string, look: Look) => change({ looks: { ...store.looks, [id]: look } })

/** Looks one product up; true when it's worth asking for the next (Claude is on and within its limit). */
async function lookUp(id: string): Promise<boolean> {
  setLook(id, { state: 'asking' })
  const l = await postJson<FinishLookup>('/api/stock/finish/look-up', { modelId: id }, LOOKUP_WAITS_MS)
  if (l.state === 'ready') {
    setLook(id, { state: 'ready', reading: l.data.reading })
    change({ cents: store.cents + l.data.cents })
    return true
  }
  setLook(id, { state: 'failed', error: l.state === 'gone' ? l.error : 'Claude didn’t answer in time, or there’s no signal.' })
  // Turned off, or the month's limit spent: no use asking again.
  return !(l.state === 'gone' && /turned off|limit|set up/.test(l.error))
}

async function lookUpAll(ids: string[]) {
  change({ going: true, stopping: false, done: 0, total: ids.length, cents: 0 })
  let next = 0
  const one = async () => {
    while (next < ids.length && !store.stopping) {
      const id = ids[next++]!
      const goOn = await lookUp(id)
      change({ done: store.done + 1 })
      if (!goOn) change({ stopping: true })
    }
  }
  await Promise.all(Array.from({ length: FINISH_LOOKUPS_AT_ONCE }, one))
  change({ going: false, stopping: false })
}

/** What Claude would fill in on a product now, and whether it's ticked; undefined when it has nothing to suggest. */
function suggestionOf(s: Store, m: ModelView) {
  const look = s.looks[m.id]
  if (look?.state !== 'ready') return undefined
  const fill = finishFill(m, look.reading)
  if (!Object.keys(fill).length) return undefined
  return { fill, reading: look.reading, ticked: s.ticks[m.id] ?? look.reading.sure === 'sure' }
}

/** Whether Claude can be asked now, and what's left of the month, asked again after each run. */
export function useFinishStatus(on = true): Loaded<FinishLookupStatus> {
  const s = useStore()
  return useAsked(on, `finish-look-up-${s.going}`, () => getJson<FinishLookupStatus>('/api/stock/finish/look-up'))
}

/** Fills in what Claude found on one product, and marks its suggestion taken. */
async function fillIn(m: ModelView, fill: ReturnType<typeof finishFill>) {
  await client.mutate('model.fill', { id: m.id, ...fill })
  setLook(m.id, { state: 'taken' })
}

/** The card above To finish's list: look every product up at once, see how far along, and take every ticked suggestion. */
export function FinishLookupCard({ list, status }: { list: ModelView[]; status: Loaded<FinishLookupStatus> }) {
  const s = useStore()
  const ok = status.state === 'ready' ? status.data : undefined
  const { run, error } = useAct()
  // Products not looked up yet, or that couldn't be: the ones already suggested for aren't asked again.
  const toAsk = list.filter((m) => !s.looks[m.id] || ['failed', 'taken'].includes(s.looks[m.id]!.state))
  const about = toAsk.length * FINISH_LOOKUP_ABOUT_CENTS
  const ticked = list.flatMap((m) => {
    const g = suggestionOf(s, m)
    return g?.ticked ? [{ m, fill: g.fill }] : []
  })
  const suggested = list.filter((m) => suggestionOf(s, m)).length

  const take = () =>
    void run(async () => {
      // One fill a product, as on its page, so each is in its history.
      for (const { m, fill } of ticked) await fillIn(m, fill)
    })

  return (
    <section className="card finish-look-up" aria-labelledby="finish-look-up-title">
      <Heading icon="search" id="finish-look-up-title">
        Fill in with Claude
      </Heading>
      <p className="hint">
        Claude looks each product up on the web, the maker’s page first, for its weight, the most it draws, its rack size and what one costs new. What it finds
        is suggested on each product for you to tick, and only what’s empty is filled in. A photo, labels and a count still need the kit in hand.
      </p>
      {ok && !ok.ok && <p className="hint">Claude can’t look products up just now: {ok.why}</p>}
      {status.state === 'offline' && <p className="hint">Needs signal to ask Claude.</p>}

      {s.going ? (
        <div className="row" role="status">
          <progress max={s.total || 1} value={s.done} aria-label="Products looked up" />
          <span>
            {s.done} of {s.total} looked up{s.stopping ? ', stopping…' : ''}
          </span>
          <button type="button" className="secondary" onClick={() => change({ stopping: true })} disabled={s.stopping}>
            Stop
          </button>
        </div>
      ) : (
        toAsk.length > 0 &&
        ok?.ok && (
          <>
            <p className="hint">
              About {dollars(about)} of Claude’s monthly limit{ok ? ` (${dollars(ok.leftCents)} left this month)` : ''}. Keep the app open while it looks.
              {ok && about > ok.leftCents ? ' That’s more than is left, so it will stop part way.' : ''}
            </p>
            <div className="row">
              <button type="button" className="primary" onClick={() => void lookUpAll(toAsk.map((m) => m.id))}>
                {toAsk.length === list.length ? `Look up all ${plural(toAsk.length, 'product')}` : `Look up the other ${plural(toAsk.length, 'product')}`}
              </button>
            </div>
          </>
        )
      )}

      {suggested > 0 && (
        <div className="row">
          <button type="button" className="primary" disabled={!ticked.length} onClick={take}>
            {ticked.length ? `Fill in ${plural(ticked.length, 'ticked product')}` : 'Nothing ticked'}
          </button>
          <span className="hint">The sure ones come ticked.</span>
        </div>
      )}
      {!s.going && s.cents > 0 && <p className="hint">The look-ups cost {dollars(s.cents)}.</p>}
      <Refusal error={error} />
    </section>
  )
}

/**
 * Claude's suggestion for one product, on its row in To finish or on its page: a Look it up button before it's asked, a
 * busy line while it is, and then what it found, ticked on the list or with its own Fill in on the page.
 */
export function FinishSuggestion({ m, on, canAsk }: { m: ModelView; on: 'list' | 'page'; canAsk: boolean }) {
  const s = useStore()
  const { run, error } = useAct()
  const look = s.looks[m.id]
  const g = suggestionOf(s, m)

  if (look?.state === 'taken')
    return (
      <p className="hint" role="status">
        Filled in from what Claude found.
      </p>
    )
  if (!look) {
    // The card above the list says why Claude can't be asked; until it can, there's no button.
    if (!canAsk) return null
    return (
      <button type="button" className="secondary finish-ask" onClick={() => void lookUp(m.id)} aria-label={on === 'list' ? `Look ${m.name} up with Claude` : undefined}>
        Look it up with Claude
      </button>
    )
  }
  if (look.state === 'asking')
    return (
      <p className="hint finish-asking" role="status" aria-busy="true">
        Claude is looking it up…
      </p>
    )
  if (look.state === 'failed')
    return (
      <p className="hint">
        Claude couldn’t look it up: {look.error}{' '}
        <button type="button" className="link" onClick={() => void lookUp(m.id)}>
          Try again
        </button>
      </p>
    )
  if (!g) return <p className="hint by-claude">Claude found nothing to fill in{look.reading.said ? `: ${look.reading.said}` : '.'}</p>

  const words = finishFillWords(g.fill)
  const why = (
    <>
      {SURE_WORDS[g.reading.sure]}. {g.reading.said}{' '}
      {g.reading.sources.map((x, i) => (
        <span key={x.url}>
          {i > 0 && ' · '}
          <a href={x.url} target="_blank" rel="noopener noreferrer">
            {x.title || 'Source'}
          </a>
        </span>
      ))}
    </>
  )
  if (on === 'list')
    return (
      <label className="tick finish-suggested">
        <input type="checkbox" checked={g.ticked} onChange={(e) => change({ ticks: { ...s.ticks, [m.id]: e.target.checked } })} />
        <span>
          <span className="by-claude">Suggested by Claude:</span> <b>{words}</b>
          <small>{why}</small>
        </span>
      </label>
    )
  return (
    <div className="finish-suggested">
      <p>
        <span className="by-claude">Suggested by Claude:</span> <b>{words}</b>
      </p>
      <p className="hint">{why}</p>
      <button type="button" className="primary" onClick={() => void run(() => fillIn(m, g.fill))}>
        Fill these in
      </button>
      <Refusal error={error} />
    </div>
  )
}
