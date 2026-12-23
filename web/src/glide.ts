/**
 * A jump to a part of the screen already open glides there, so it reads as
 * the same page moving rather than a new one arriving (Colly, 7 November
 * 2026): a part on "On this screen", a job's Next, a check on the Status
 * page. A move to another screen still starts it at its place at once, as
 * places.ts does, so the two can be told apart by how they move.
 *
 * The page travels the whole way, eased on the system's standard curve, so
 * it's never seen to jump (Colly, 9 December 2026: before, a part more than
 * three quarters of a screen away was jumped to most of the way first, to
 * keep within the design system's 240ms for a transition, and that jump was
 * what was seen). A short hop takes `--ds-duration-slow`; a longer one
 * takes longer, up to twice that for two and a quarter screens or more, so
 * a long way isn't a blur and a short one isn't a wait. A hand on the page
 * (a wheel, a touch, a key, a press) stops it where it is. Under reduced
 * motion nothing travels: the page is put there at once.
 *
 * What was landed on is marked for a moment by a short line in the accent,
 * the app's "you are here", down its left edge, as a bullet sits beside
 * what it marks: so the eye finds it at the end of the glide, without a
 * box round it to read past (Colly, 9 December 2026). It's a colour that
 * fades, not movement, so it stays under reduced motion, where it's the
 * only sign of the jump.
 */

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** What stays at the top (the bar and the strip of parts) as the page's own scroll padding says it (app.css). */
const heldTop = () => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0

/** What stays at the foot (a phone's tabs), as the page's scroll padding says it too. */
const heldFoot = () => parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 0

/** Whether all of `el` is on the screen, clear of what stays at its top and its foot. */
export function inView(el: HTMLElement): boolean {
  const box = el.getBoundingClientRect()
  return box.top >= heldTop() && box.bottom <= innerHeight - heldFoot()
}

type Block = 'start' | 'center' | 'nearest'

/**
 * The page's place that brings `el` under what's held at the top, to the middle of what's left of the screen, or, for
 * 'nearest', only as far as it takes to have it all in view: no way at all when it already is.
 */
function placeFor(el: HTMLElement, block: Block): number {
  const box = el.getBoundingClientRect()
  const top = box.top + scrollY
  const held = heldTop()
  let y = top - held
  if (block === 'center') y = top - held - (innerHeight - held - box.height) / 2
  else if (block === 'nearest') {
    const foot = heldFoot()
    const low = scrollY + innerHeight - foot
    // In view: all of it, or as much of it as the screen holds.
    const seen = (top >= scrollY + held && top + box.height <= low) || (top <= scrollY + held && top + box.height >= low)
    // In view: no way to go. Above what's seen, or taller than it: its top comes under the bar. Below: its foot comes up clear of the tabs.
    if (seen) y = scrollY
    else if (top >= scrollY + held && box.height <= innerHeight - held - foot) y = top + box.height - (innerHeight - foot)
  }
  return Math.round(Math.min(Math.max(0, y), document.documentElement.scrollHeight - innerHeight))
}

/**
 * A box that scrolls by itself and holds `el` (a sheet over the page, a list with its own scroll): the window can't bring
 * what's in it into view, so the browser does, as smoothly as it's allowed to.
 */
function ownScroller(el: HTMLElement): HTMLElement | undefined {
  for (let up = el.parentElement; up && up !== document.body && up !== document.documentElement; up = up.parentElement) {
    const flow = getComputedStyle(up).overflowY
    if ((flow === 'auto' || flow === 'scroll') && up.scrollHeight > up.clientHeight + 1) return up
  }
}

/** The design system's standard curve, cubic-bezier(0.2, 0, 0, 1), solved for progress at time t (0..1). */
function standard(t: number): number {
  const [x1, y1, x2, y2] = [0.2, 0, 0, 1]
  const bez = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
  let lo = 0
  let hi = 1
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2
    if (bez(x1, x2, mid) < t) lo = mid
    else hi = mid
  }
  return bez(y1, y2, (lo + hi) / 2)
}

/**
 * The system's slow step in milliseconds. Safari gives the token back as ".24s" where Chrome gives "240ms": read as a number alone,
 * Safari's was a quarter of a millisecond, and the whole glide happened in one frame (Colly's iPhone, 7 November 2026).
 */
export function durationMs(): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--ds-duration-slow').trim()
  const n = parseFloat(raw)
  if (!n || n < 0) return 240
  return /ms$/i.test(raw) ? n : n * 1000
}

/**
 * How long a glide of `far` pixels takes: the slow step up to three quarters of a screen, then longer with the distance, to
 * twice the slow step at two and a quarter screens and beyond.
 */
export function lengthFor(far: number): number {
  const screens = Math.abs(far) / Math.max(1, innerHeight)
  return Math.round(durationMs() * Math.min(2, Math.max(1, 1 + (screens - 0.75) / 1.5)))
}

let stopLast: (() => void) | undefined
let lastMark: (() => void) | undefined

/**
 * Marks a part as just landed on: a short bar of light down its left side that fades by itself (app.css, .landed-mark). The
 * bar is a thing of the page's own, laid beside the part, not a style on the part: so it's drawn the same beside a card, a
 * heading, a row or a button, whatever each already draws at its own edges, and takes no room from any of them. It sits in
 * the space to the part's left, as a bullet hangs, clear of a card's edge so it isn't read as the card's border (Colly,
 * 9 December 2026).
 */
export function markLanded(el: HTMLElement) {
  lastMark?.()
  const mark = document.createElement('i')
  mark.className = 'landed-mark'
  mark.setAttribute('aria-hidden', 'true')
  const px = (v: string) => parseFloat(v) || 0
  let frame = 0
  const place = () => {
    if (!el.isConnected) return done()
    const box = el.getBoundingClientRect()
    const look = getComputedStyle(el)
    const wide = mark.offsetWidth
    const gap = px(getComputedStyle(mark).getPropertyValue('--landed-gap'))
    const boxed = px(look.borderLeftWidth) > 0 || !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(look.backgroundColor)
    // Beside a card the line stops short of its corners; beside a heading it runs the heading's own height.
    const inset = boxed ? Math.min(box.height / 4, Math.max(px(look.borderTopLeftRadius), gap)) : 0
    // Clear of the part's own edge, so it's never read as the card's border: in the space to its left, kept on the screen.
    const left = Math.max(gap / 2, box.left - gap - wide)
    mark.style.left = `${Math.round(left + scrollX)}px`
    mark.style.top = `${Math.round(box.top + scrollY + inset)}px`
    mark.style.height = `${Math.max(0, Math.round(box.height - 2 * inset))}px`
    // Kept to the part while it's shown: what's above it may still be filling in.
    frame = requestAnimationFrame(place)
  }
  const done = () => {
    cancelAnimationFrame(frame)
    mark.remove()
    if (lastMark === done) lastMark = undefined
  }
  lastMark = done
  document.body.append(mark)
  mark.addEventListener('animationend', done, { once: true })
  place()
}

export interface GlideOptions {
  /**
   * Where the part comes to: its top under the bar (the default), the middle of the screen, as a field does, or only as far
   * as brings it all into view ('nearest'), as a panel opening where the press was does: a nudge, and none when it's in view.
   */
  block?: Block
  /** What takes the focus, without the browser scrolling for it: a heading takes it without joining the Tab order. */
  focus?: HTMLElement
  /** What's marked as landed on; none for a form opening in place, which is its own sign. */
  mark?: HTMLElement
}

/**
 * Glides the page to `el`, on the screen already open. The focus is given
 * once the page has arrived, not before: Safari on an iPhone scrolls to
 * what takes the focus whatever it's asked, which put the page at the part
 * before the glide could start, so nothing was seen to move.
 */
export function glideTo(el: HTMLElement, { block = 'start', focus, mark }: GlideOptions = {}) {
  stopLast?.()
  if (mark) markLanded(mark)
  // Where the focus is as the glide sets off: gone somewhere else by the time it arrives (a field tapped, the next thing typed
  // in), a person has put it there, and it's left with them.
  const had = document.activeElement
  const take = () => {
    if (!focus || (document.activeElement !== had && document.activeElement !== document.body)) return
    if (!focus.matches('a[href], button, input, select, textarea, [tabindex]')) focus.tabIndex = -1
    focus.focus({ preventScroll: true })
  }
  const box = ownScroller(el)
  if (box) {
    el.scrollIntoView({ block, behavior: reduced() ? 'auto' : 'smooth' })
    return take()
  }
  const from = scrollY
  const to = placeFor(el, block)
  if (Math.abs(to - from) < 2) return take()
  if (reduced()) {
    scrollTo(0, to)
    return take()
  }
  const length = lengthFor(to - from)
  let began = 0
  let frame = 0
  const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const
  const stop = () => {
    cancelAnimationFrame(frame)
    for (const e of events) removeEventListener(e, stop)
    if (stopLast === stop) stopLast = undefined
  }
  for (const e of events) addEventListener(e, stop, { passive: true })
  stopLast = stop
  const step = (now: number) => {
    began ||= now
    const t = Math.min(1, (now - began) / length)
    // Found again each frame: a long list's rows take their own height as they're drawn near the screen, moving the part.
    // A nudge keeps the end it set out for: found again, a page part-way there would call itself near enough.
    const end = block === 'nearest' ? to : placeFor(el, block)
    scrollTo(0, Math.round(from + (end - from) * standard(t)))
    if (t < 1) frame = requestAnimationFrame(step)
    else {
      stop()
      // Arrived: the focus goes with the eye. A hand that stopped the glide keeps the page where it put it, and the focus stays.
      take()
    }
  }
  frame = requestAnimationFrame(step)
}
