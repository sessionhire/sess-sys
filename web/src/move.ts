/**
 * A press that goes deeper, or back out, slides the screen across on a
 * phone (audit of 3 December 2026, U9; the design system's forward and
 * reverse, navigation.md "Motion between views"): into a job, a client, a
 * product, the new screen comes in from the end across the whole width,
 * over the old one, and the way back slides it off again, so which way you
 * went is seen as well as read. The whole width, not the system's large
 * offset, which on a phone was over before the eye caught it (ADR 0242,
 * amended). It is over inside the system's ceiling for a transition
 * (`--ds-duration-slow`), and under reduced motion nothing travels: the
 * screens fade.
 *
 * Only a press on a link in the screen itself moves it. The bar's places
 * are side by side, not deeper, so they change at once as before; so does
 * the browser's own Back, which a phone already draws its own way; and so
 * does a desk, where the places and the list stay put. A jump within a
 * screen still glides up or down (glide.ts), so the two are told apart by
 * the way they travel.
 *
 * The browser draws it (a view transition): it keeps a picture of the old
 * screen, lets the address change and the new screen draw, and then moves
 * between the two, so nothing in the page itself is ever out of its place
 * and a quick hand lands on the new screen. A browser without it changes
 * the screen at once.
 */

export type Move = 'forward' | 'back'

/** How far down an address is: #jobs is 1, a job 2, its pick list 3. */
const depth = (hash: string) => hash.replace(/^#/, '').split('/').filter(Boolean).length

/** Which way a move from one address to another goes: deeper is forward, back out is back, side by side is neither. */
export function moveBetween(from: string, to: string): Move | undefined {
  const a = depth(from || '#home')
  const b = depth(to)
  return b > a ? 'forward' : b < a ? 'back' : undefined
}

interface Transition {
  finished: Promise<void>
  ready: Promise<void>
  updateCallbackDone: Promise<void>
}
type Starts = { startViewTransition?: (update: () => Promise<void> | void) => Transition }

/** A phone, as the shell's own split says it (Shell.tsx): below it the places are a bar and a screen replaces the last. */
const PHONE = '(max-width: 899.98px)'

/** Whether a move would be drawn here: a phone, a browser that can, and a page in view. */
export const movesDrawn = () => typeof (document as Starts).startViewTransition === 'function' && matchMedia(PHONE).matches && document.visibilityState === 'visible'

/** How long the new screen is waited for before the move goes ahead with whatever is drawn. */
const WAIT_MS = 400

let drawn: (() => void) | undefined
let turn = 0

/**
 * Said by the shell as the new screen lands in the page: the move can start. The browser holds its frames back while it
 * waits, so this can't be left to the next frame; the title's focus and the page's place (Shell.tsx, places.ts) follow in
 * the first frame after, before the new picture is taken.
 */
export function screenDrawn() {
  drawn?.()
  drawn = undefined
}

/**
 * Changes the screen with a move: `go` is what changes the address. Where a
 * move isn't drawn, `go` runs at once and that is all. Where it is, `go` runs
 * a moment later, and not at all if the address has changed by then.
 */
export function moveTo(dir: Move, go: () => void) {
  if (!movesDrawn()) return go()
  const root = document.documentElement
  const mine = ++turn
  root.dataset.move = dir
  const settled = new Promise<void>((done) => {
    drawn = done
    setTimeout(done, WAIT_MS)
  })
  const end = () => {
    if (turn === mine) delete root.dataset.move
  }
  const from = location.href
  try {
    const t = (document as Starts).startViewTransition!(() => {
      // The browser calls this a frame or more after the press, once it has its picture of the old screen. If the
      // address changed in between (a second press, a place in the bar, Back), that later move stands and this one is dropped.
      if (location.href !== from) return
      go()
      return settled
    })
    // A move cut short (another press, the page hidden) is not a fault: the screen has changed all the same.
    t.finished.then(end, end)
    t.ready.catch(() => {})
    t.updateCallbackDone.catch(() => {})
  } catch {
    end()
    go()
  }
}

/** A plain press on a link in the screen to another address of the app's, that nothing else has taken. */
function pressedLink(e: MouseEvent): string | undefined {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href^="#"]') : null
  if (!a || a.target || a.hasAttribute('download') || !a.closest('main')) return
  // A step along the same screen (the planner's weeks) and a choice kept in the address change what's shown, not the screen.
  if (a.closest('.steps, [aria-pressed], [role="tab"]')) return
  return a.getAttribute('href') ?? undefined
}

/** Starts drawing moves; called once, as the app starts. */
export function watchMoves() {
  // On the document, so the app's own handlers on the link have had their say first.
  document.addEventListener('click', (e) => {
    const to = pressedLink(e)
    if (!to || to === location.hash) return
    const dir = moveBetween(location.hash, to)
    if (!dir || !movesDrawn()) return
    e.preventDefault()
    moveTo(dir, () => {
      location.hash = to
    })
  })
}
