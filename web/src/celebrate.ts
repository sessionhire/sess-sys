import { sparks } from '@sh/shared'
import { useEffect, useRef } from 'react'

/**
 * Where the last press was, so the sparks for a booking can start at the button that made it (23 November 2026) when
 * nothing else says it. A press by keyboard starts them from the button that had the focus.
 */
let pressed: { x: number; y: number; at: number } | undefined
if (typeof document !== 'undefined')
  document.addEventListener(
    'pointerdown',
    (e) => {
      pressed = { x: e.clientX, y: e.clientY, at: Date.now() }
    },
    { capture: true, passive: true }
  )

/** How long the panel that says what was done takes to glide into view (the system's slow duration, and a frame). */
const SETTLED_MS = 280

function centre(r: DOMRect) {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

const onScreen = (r: DOMRect) => r.height > 0 && r.bottom > 0 && r.top < window.innerHeight

/**
 * Where the sparks start: over the words that say what was done ("Ciarán Walsh is booked"), in the panel a confirm
 * opens and glides to, once it's there; or else where Confirm was pressed.
 */
function from(): { x: number; y: number } {
  const heading = document.querySelector('.card.share h2')
  if (heading) {
    const words = document.createRange()
    words.selectNodeContents(heading)
    const r = words.getBoundingClientRect()
    if (onScreen(r)) return centre(r)
  }
  if (pressed && Date.now() - pressed.at < 15_000) return pressed
  const focused = document.activeElement
  if (focused instanceof HTMLElement && focused !== document.body) return centre(focused.getBoundingClientRect())
  return { x: window.innerWidth / 2, y: window.innerHeight / 3 }
}

/**
 * A small burst once the office's Confirm or Agree on someone's yes is kept: the person is booked. The freelancer's
 * own page has the larger one when they say yes (server/src/crew/page.ts).
 */
export function celebrateBooked(): void {
  window.setTimeout(() => {
    const at = from()
    pressed = undefined
    sparks(at.x, at.y, 'small')
  }, SETTLED_MS)
}

/**
 * The end of a real chunk of work (ADR 0229, Colly 30 November 2026): a pick list all out, all of it back, a stock count
 * finished, To finish emptied. Sparks from the words that say so (the first element `at` names on screen), or where the
 * last press was. Nothing with less motion: the words already say it.
 */
export function celebrateDone(at: string, size: 'big' | 'small' = 'small'): void {
  window.setTimeout(() => {
    const el = document.querySelector(at)
    let point: { x: number; y: number } | undefined
    if (el) {
      const r = el.getBoundingClientRect()
      if (onScreen(r)) point = centre(r)
    }
    point ??= pressed && Date.now() - pressed.at < 15_000 ? pressed : { x: window.innerWidth / 2, y: window.innerHeight / 3 }
    pressed = undefined
    sparks(point.x, point.y, size)
  }, SETTLED_MS)
}

/**
 * Sparks once when `done` turns true while the screen is open: never for a list that was already done when it opened,
 * and again only after it stopped being done. `key` is what's being looked at (the job and its direction, say): a
 * different one starts afresh.
 */
export function useCelebrateWhen(done: boolean, at: string, key: string, size: 'big' | 'small' = 'small'): void {
  const was = useRef<{ key: string; done: boolean } | undefined>(undefined)
  useEffect(() => {
    const before = was.current
    was.current = { key, done }
    if (before && before.key === key && !before.done && done) celebrateDone(at, size)
  }, [done, key, at, size])
}
