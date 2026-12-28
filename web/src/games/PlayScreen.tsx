import { gameOf, tableCode } from '@sh/shared'
import { useEffect, useState } from 'react'
import { lazyPart } from '../lazyPart.tsx'
import { markFound } from './store.ts'

/**
 * A hidden game, open (#play/<game>, ADR 0232). The games' code comes down the first time one is opened and is kept on
 * the phone from then on (lazyPart.tsx), so nobody downloads them who never finds one. Opening one, by its hiding
 * place, by search or by a link someone passed on, notes it as found on this device. An address that names no game
 * goes to Trophies, where the ones found are listed. A guest is someone not signed in, sent from their own page
 * (server/src/crew/page.ts): the game plays, and nothing is said of Trophies or of the board a round ends with, which they don't have.
 */
const Arcade = lazyPart(() => import('./Arcade.tsx'))
/** Get to the gig raced at a table (#play/gig/race, and #play/gig/race/<code> to join one: ADR 0339). */
const Race = lazyPart(() => import('./Race.tsx'))

export function PlayScreen({ guest }: { guest?: boolean }) {
  const info = gameOf(location.hash.split('/')[1] ?? '')
  const [fresh, setFresh] = useState(false)
  useEffect(() => {
    if (!info) location.hash = '#me/trophies'
    else if (markFound(info.id)) setFresh(true)
  }, [info])
  if (!info) return null
  const [, , mode, code] = location.hash.split('/')
  if (info.id === 'gig' && mode === 'race')
    return (
      <Race
        key="race"
        info={info}
        guest={!!guest}
        code={tableCode(code ?? '')}
      waiting={
        <div className="app">
          <h1>{info.name}</h1>
          <p className="hint">Getting the game…</p>
        </div>
      }
      missing={
        <div className="app">
          <section className="card">
            <h1>{info.name}</h1>
            <p>This needs signal the first time it's opened. It'll be here when you have it.</p>
            <p>
              <a href="#home">Back to Home</a>
            </p>
          </section>
        </div>
      }
      />
    )
  return (
    <Arcade
      key={info.id}
      info={info}
      fresh={fresh && !guest}
      guest={!!guest}
      waiting={
        <div className="app">
          <h1>{info.name}</h1>
          <p className="hint">Getting the game…</p>
        </div>
      }
      missing={
        <div className="app">
          <section className="card">
            <h1>{info.name}</h1>
            <p>This needs signal the first time it's opened. It'll be here when you have it.</p>
            <p>
              <a href="#home">Back to Home</a>
            </p>
          </section>
        </div>
      }
    />
  )
}
