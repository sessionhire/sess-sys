import { useEffect, useState } from 'react'
import { registerSW } from 'virtual:pwa-register'

/**
 * A deploy while the app is open. The new version is fetched in the
 * background and then waits: the page that's open keeps the files it was
 * built with until someone taps Reload, so a screen opened later (the
 * camera's QR reader, say) still loads. A tab left open asks whether
 * there's anything new once an hour, and whenever it comes back to the
 * front. Should a file still be missing, the page starts again on the new
 * version rather than sitting broken: the new version takes the page over
 * first, as Load new version has it do, because a page only reloaded comes
 * back on the version it was on (audit, 1 January 2027). A page that hasn't
 * heard of a new version yet looks for one there and then, and the bar
 * offers it once it's down.
 */

const RELOADED = 'sh.reloadedAt'
/** Set as the page starts again on its own, read once as it comes back, so the bar can say why. */
const RESTARTED = 'sh.restarted'
/** The version this tab was on as it went to load the new one, read once as it comes back, so a toast can say what changed. */
const LOADED_FROM = 'sh.loadedFrom'
const listeners = new Set<(ready: boolean) => void>()
let ready = false
let reload: (() => Promise<void>) | undefined
let restarted = false
/** The version the page was on as it started again on its own, so the bar only says "the new version" when it is one. */
let restartedFrom: string | null = null
let registered: ServiceWorkerRegistration | undefined
/**
 * The changelog's version this page is on, told by the bar as it's drawn. Not imported from the shared code here:
 * this file is in the page's first script, and the shared code there would make its schemas before noEval.ts runs.
 */
let running: string | undefined
const remember = () => {
  try {
    if (running) sessionStorage.setItem(LOADED_FROM, running)
  } catch {
    // Storage blocked: the new version loads all the same, without saying what changed.
  }
}

/** Load the version that's waiting: it takes the page over and reloads it. Should it not (an older browser, say), start again anyway. */
function loadNew() {
  remember()
  void reload?.()
  setTimeout(() => location.reload(), 2000)
}

export function watchForUpdates() {
  // The page started again on its own a moment ago: say so, once.
  try {
    restarted = sessionStorage.getItem(RESTARTED) !== null
    sessionStorage.removeItem(RESTARTED)
    // Left where it is: the toast that says what changed reads it too (takeLoadedFrom).
    restartedFrom = sessionStorage.getItem(LOADED_FROM)
  } catch {
    // Storage blocked: nothing to say it by.
  }
  const update = registerSW({
    onNeedRefresh() {
      ready = true
      for (const fn of listeners) fn(true)
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return
      registered = registration
      // Browsers look for a new version on a page load, which a tab left open never does: so once an hour, and each time
      // the page comes back to the front (a phone picked up, a laptop tab clicked), not more than once a minute.
      let looked = 0
      const look = () => {
        if (Date.now() - looked < 60_000) return
        looked = Date.now()
        registration.update().catch(() => {})
      }
      setInterval(look, 60 * 60 * 1000)
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && look())
      addEventListener('focus', look)
    },
  })
  reload = () => update(true)

  addEventListener('vite:preloadError', (event) => {
    // With no signal the file isn't gone, only out of reach: a reload would lose the page for nothing.
    if (!navigator.onLine) return
    // A file this page was built with has gone, most likely because a new version replaced it. While this version's
    // worker is in charge, a reload alone brings this version back, with the same file still missing, under a bar
    // saying it was the new one. So until a new version is down and waiting there is nothing to start again on: the
    // part says it didn't come, as it would with no signal, and the page looks for a new version now rather than within
    // the hour, so the bar offers it in a few seconds.
    if (!ready) return void registered?.update().catch(() => undefined)
    // One is waiting, most likely because the bar wasn't answered: it is loaded as the button loads it. Not twice in a
    // minute, so a build that really is missing a file doesn't reload for ever.
    let last = 0
    try {
      last = Number(sessionStorage.getItem(RELOADED)) || 0
    } catch {
      // Storage blocked: reload anyway.
    }
    if (Date.now() - last < 60_000) return
    event.preventDefault()
    try {
      sessionStorage.setItem(RELOADED, String(Date.now()))
      sessionStorage.setItem(RESTARTED, '1')
    } catch {
      // Storage blocked: nothing to remember the reload by, but reload anyway.
    }
    loadNew()
  })
}

function useUpdateReady() {
  const [state, setState] = useState(ready)
  useEffect(() => {
    listeners.add(setState)
    setState(ready)
    return () => void listeners.delete(setState)
  }, [])
  return state
}

/**
 * One line at the top until they reload; the page below moves down so it
 * hides nothing. `unkept` is how many changes waiting to sync a reload
 * would lose, because this browser keeps nothing between reloads: said
 * before they press. And when the page started again on its own, the same
 * line says so until it's dismissed.
 */
export function UpdateBar({ unkept = 0, version }: { unkept?: number; version: string }) {
  running = version
  const ready = useUpdateReady()
  // Only when it is one: a page that came back on the version it left has nothing new to claim, and the part that
  // wouldn't load says so in its own place.
  const [said, setSaid] = useState(restarted && restartedFrom !== null && restartedFrom !== version)
  if (!ready && said)
    return (
      <div className="update">
        <span role="status">Started again on the new version: the old one's files had gone.</span>
        <button
          type="button"
          onClick={() => {
            restarted = false
            setSaid(false)
          }}
        >
          Dismiss
        </button>
      </div>
    )
  if (!ready) return null
  return (
    <div className="update">
      {/* A status, so a screen reader is told a reload waits, not only shown it (audit, 20 October 2026, finding 60b). */}
      <span role="status">
        A new version is ready.
        {unkept > 0 &&
          ` ${unkept === 1 ? "1 change hasn't" : `${unkept} changes haven't`} synced yet, and this browser keeps nothing over a reload, so loading it now loses ${unkept === 1 ? 'it' : 'them'}. It can wait until ${unkept === 1 ? "it's" : "they've"} gone.`}
      </span>
      <button type="button" className="primary" onClick={loadNew}>
        Load new version
      </button>
    </div>
  )
}

let told = false

/** The version this tab was on before it loaded this one, once, as the page comes back; null after, or when it wasn't loaded that way. */
export function takeLoadedFrom(): string | null {
  if (told) return null
  told = true
  try {
    const from = sessionStorage.getItem(LOADED_FROM)
    sessionStorage.removeItem(LOADED_FROM)
    return from
  } catch {
    return null
  }
}
