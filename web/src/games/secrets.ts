import { isGameId, type GameId } from '@sh/shared'

/**
 * Where the hidden games are (ADR 0232). Each sits behind something on a screen everyone sees that already has a job
 * of its own, marked there with one of two attributes naming the game:
 *
 *   data-egg-taps="focus"    five presses within two and a half seconds
 *   data-egg-hold="ringout"  held for a second and a half
 *
 * One pair of listeners on the page finds them, so the screens carry a mark and nothing else. The press that opens a
 * game doesn't also do the control's own job: the fifth tap is swallowed (four turns of the theme leave it as it was),
 * and so is the click that ends a hold. A keyboard reaches the tapped ones with Enter, and every game by typing its
 * name into search.
 */
const TAPS = 5
const WITHIN_MS = 2500
const HOLD_MS = 1500
/** How far a finger may drift during a hold before it's a scroll or a drag. */
const DRIFT_PX = 12

/** The address a game was opened from, for its Back: only set by moves made inside the app. */
let from: string | undefined
export const cameFrom = () => from

const marked = (target: EventTarget | null, attr: string): { el: Element; game: GameId } | undefined => {
  const el = target instanceof Element ? target.closest(`[${attr}]`) : null
  const game = el?.getAttribute(attr) ?? ''
  return el && isGameId(game) ? { el, game } : undefined
}

/** Opens a game where the person is. */
export function openGame(id: GameId) {
  location.hash = `#play/${id}`
}

/** Starts listening for the hidden presses, once the person is in. Returns the way to stop. */
export function watchSecrets(): () => void {
  let taps: { el: Element; at: number[] } | undefined
  let hold: { el: Element; game: GameId; x: number; y: number; timer: ReturnType<typeof setTimeout> } | undefined
  /** A hold has just opened a game and the finger is still down: the click its release makes isn't the control's. */
  let held = false
  let swallowUntil = 0

  const click = (e: MouseEvent) => {
    if (Date.now() < swallowUntil) {
      swallowUntil = 0
      e.preventDefault()
      e.stopPropagation()
      return
    }
    const hit = marked(e.target, 'data-egg-taps')
    if (!hit) {
      taps = undefined
      return
    }
    const now = Date.now()
    const at = (taps?.el === hit.el ? taps.at : []).filter((t) => now - t < WITHIN_MS)
    at.push(now)
    taps = { el: hit.el, at }
    if (at.length < TAPS) return
    taps = undefined
    e.preventDefault()
    e.stopPropagation()
    openGame(hit.game)
  }

  const drop = () => {
    if (hold) clearTimeout(hold.timer)
    hold = undefined
  }
  const down = (e: PointerEvent) => {
    drop()
    if (e.button !== 0) return
    const hit = marked(e.target, 'data-egg-hold')
    if (!hit) return
    hold = {
      ...hit,
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        const was = hold
        hold = undefined
        if (!was) return
        held = true
        openGame(was.game)
      }, HOLD_MS),
    }
  }
  const up = () => {
    drop()
    // The click comes straight after the release, if it comes at all (the game is over the control by now).
    if (held) swallowUntil = Date.now() + 80
    held = false
  }
  const move = (e: PointerEvent) => {
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > DRIFT_PX) drop()
  }
  // A long press on a phone asks for the link's or the text's menu: not while it's one of these being held.
  const menu = (e: Event) => {
    if ((hold || held || Date.now() < swallowUntil) && marked(e.target, 'data-egg-hold')) e.preventDefault()
  }
  const moved = (e: HashChangeEvent) => {
    const hashOf = (url: string) => url.slice(url.indexOf('#') < 0 ? url.length : url.indexOf('#'))
    if (hashOf(e.newURL).startsWith('#play/') && !hashOf(e.oldURL).startsWith('#play/')) from = hashOf(e.oldURL) || '#home'
  }

  document.addEventListener('click', click, true)
  document.addEventListener('pointerdown', down, true)
  document.addEventListener('pointermove', move, true)
  document.addEventListener('pointerup', up, true)
  document.addEventListener('pointercancel', up, true)
  document.addEventListener('contextmenu', menu, true)
  addEventListener('hashchange', moved)
  return () => {
    drop()
    document.removeEventListener('click', click, true)
    document.removeEventListener('pointerdown', down, true)
    document.removeEventListener('pointermove', move, true)
    document.removeEventListener('pointerup', up, true)
    document.removeEventListener('pointercancel', up, true)
    document.removeEventListener('contextmenu', menu, true)
    removeEventListener('hashchange', moved)
  }
}
