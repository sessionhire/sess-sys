import { screenWords, USE_NOW_EVERY_MS, type UseHere, type UseNow as Now } from '@sh/shared'
import { useEffect, useState } from 'react'
import { Heading } from './Icon.tsx'
import { getJson, type Loaded } from './jobs/rms.ts'

/**
 * The live part of Admin › Use (ADR 0318), for directors: who has the app
 * open this minute and on which screen, and who was in it in the last hour.
 * It reads again every few seconds while it's on screen, and says no more
 * than the kind of screen: never which job, and no total of anyone's time.
 */

/** Read now, then again a few seconds after each answer, for as long as the page is on screen. */
function useNow(): Loaded<Now> {
  const [loaded, setLoaded] = useState<Loaded<Now>>({ state: 'loading' })
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    // The round that's running: a page hidden and shown again starts a new one, and the old one's answer is let go.
    let round = 0
    const read = async (mine: number, soon: number) => {
      const answer = await getJson<Now>('/api/use/now')
      if (mine !== round) return
      setLoaded(answer)
      // Whoever is reading this has the app open, so nobody at all means this device's own connection is still coming up.
      const early = soon > 0 && answer.state === 'ready' && answer.data.on && answer.data.here.length === 0
      timer = setTimeout(() => void read(mine, early ? soon - 1 : 0), early ? 1_000 : USE_NOW_EVERY_MS)
    }
    const start = () => {
      clearTimeout(timer)
      round++
      if (document.visibilityState === 'visible') void read(round, 3)
    }
    start()
    document.addEventListener('visibilitychange', start)
    return () => {
      round = -1
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', start)
    }
  }, [])
  return loaded
}

const ago = (minutes: number) => (minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ago`)
const on = (p: UseHere) => (p.desk ? 'desk' : 'phone')
const you = (is: boolean) => is && <span className="muted"> (you)</span>

export function UseNow() {
  const loaded = useNow()
  const now = loaded.state === 'ready' ? loaded.data : undefined
  return (
    <section className="card" aria-label="In the app now">
      <Heading icon="people">In the app now</Heading>
      {loaded.state === 'loading' && (
        <p className="hint" role="status" aria-busy="true">
          Getting who’s in the app…
        </p>
      )}
      {loaded.state === 'offline' && <p className="hint">Needs signal: who’s in the app now is only known to the server.</p>}
      {loaded.state === 'gone' && (
        <p className="alert" role="alert">
          {loaded.error}
        </p>
      )}
      {now && !now.on && <p className="empty">The record is off, so nobody is shown. Turn it on at the foot of this page.</p>}
      {now?.on && (
        <>
          <p className="hint">Who has the app open and the screen they’re on. Reads again every {USE_NOW_EVERY_MS / 1000} seconds.</p>
          <div className="use-around">
            <div>
              <h3>Open now</h3>
              {now.here.length === 0 ? (
                <p className="empty">Nobody is showing yet. A device shows here once its live connection is up.</p>
              ) : (
                <ul className="use-rows">
                  {now.here.map((p) => {
                    // What's being looked at; only where nothing is, what's open behind something else.
                    const looking = p.places.filter((x) => x.looking)
                    return (
                      <li key={p.key}>
                        <span>
                          <b>{p.name}</b>
                          {you(p.you)}
                        </span>
                        {(looking.length ? looking : p.places.slice(0, 1)).map((x) => (
                          <span key={`${x.screen} ${x.desk}`}>
                            {screenWords(x.screen)}{' '}
                            <small className="hint">
                              {x.looking ? '' : 'in the background · '}
                              {on(x)} · opened {ago(x.minutes)}
                            </small>
                          </span>
                        ))}
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
            <div>
              <h3>Earlier in the last hour</h3>
              {now.lately.length === 0 && now.pages.length === 0 ? (
                <p className="empty">Nobody else.</p>
              ) : (
                <ul className="use-rows">
                  {now.lately.map((p) => (
                    <li key={p.key}>
                      <span>
                        <b>{p.name}</b>
                        {you(p.you)}
                      </span>
                      <span>
                        {screenWords(p.screen)} <small className="hint">opened {ago(p.minutes)}</small>
                      </span>
                    </li>
                  ))}
                  {now.pages.map((p) => (
                    <li key={p.screen}>
                      <span>
                        {screenWords(p.screen)} <small className="hint">{p.opens === 1 ? 'opened once' : `opened ${p.opens} times`} · no names kept</small>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  )
}
