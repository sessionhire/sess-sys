/**
 * A 3D view that a phone moves on the whole screen (ADR 0331). On the page a finger both scrolls and turns, so a view there
 * did both at once. So with a finger the one on the page is still, a swipe over it scrolls as anywhere, and a tap opens it
 * over everything, where every drag is the view's. With a mouse nothing changes: it's turned where it is.
 *
 * It's the same drawing moved into a dialog and back, not a second one. No React in it, as the page crew open from their call
 * sheet has none (venuePage.ts).
 */

export interface WholeScreen {
  /** What's drawn goes in here: it's this that moves. */
  holder: HTMLElement
  /** Whether a press on it moves it: always with a mouse, and with a finger only on the whole screen. */
  live: () => boolean
  /** Tools for it: under it on a phone's whole screen, where a press is its own, and otherwise in its corner. */
  tools: (el: HTMLElement) => void
  /** What it's called, what's said under it on the whole screen, which look it has, and whether a tap on the page is for something else. */
  set: (to: { label?: string; say?: string; look?: string | undefined; tapIsTaken?: boolean }) => void
  dispose: () => void
}

/** How near the left edge the iPhone takes a drag as going back. */
const EDGE = 24

export function wholeScreen(
  el: HTMLElement,
  { title, looks, onLook, onTurn }: { title: string; looks: readonly (readonly [string, string])[]; onLook: (look: string) => void; /** It has gone to the whole screen, or back. */ onTurn: () => void }
): WholeScreen {
  const finger = matchMedia('(pointer: coarse)').matches
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') => {
    const made = document.createElement(tag)
    made.className = className
    made.textContent = text
    if (made instanceof HTMLButtonElement) made.type = 'button'
    return made
  }
  const holder = make('div', 'whole-holder')
  holder.setAttribute('role', 'img')
  el.append(holder)

  const dialog = make('dialog', 'photo-viewer whole-screen')
  dialog.setAttribute('aria-label', title)
  const bar = make('div', 'photo-viewer-bar')
  const close = make('button', '', 'Close')
  close.autofocus = true
  bar.append(make('span', '', title), close)
  const foot = make('div', 'whole-foot')
  const say = make('p', 'hint small')
  // What's said changes with a press on the drawing, as when a seat is asked for its figure, so it's read out.
  say.setAttribute('aria-live', 'polite')
  // Two kinds of button were drawn alike, in rows that broke where their words did, so nothing said which went together (design
  // review, 27 December 2026). Each kind has its heading, and looks its part: where it's looked from is one choice, in one track.
  const part = (heading: string, of: HTMLElement) => {
    const made = make('div', 'whole-part')
    const words = make('span', 'whole-part-word', heading)
    // The group under it has that name, or a better one.
    words.setAttribute('aria-hidden', 'true')
    made.append(words, of)
    foot.append(made)
  }
  const group = make('div', 'whole-looks')
  group.setAttribute('role', 'group')
  group.setAttribute('aria-label', 'Look from')
  const buttons = looks.map(([key, words]) => {
    // Under "Look from", "From the audience" is "Audience", so the track is one line on a small phone. Its whole name is still its name.
    const short = words.replace(/^(From|At) (the |an |a )?/, '')
    const b = make('button', '', short.charAt(0).toUpperCase() + short.slice(1))
    b.setAttribute('aria-label', words)
    b.addEventListener('click', () => onLook(key))
    group.append(b)
    return [key, b] as const
  })
  foot.append(say)
  part('Look from', group)
  dialog.append(bar, foot)

  const opener = make('button', 'whole-open', 'Open full screen')
  let tapIsTaken = false
  const open = () => {
    if (dialog.open) return
    bar.after(holder)
    dialog.showModal()
    onTurn()
  }
  const back = () => {
    el.prepend(holder)
    // Opened by a tap on the drawing, there was nothing for the browser to go back to.
    opener.focus({ preventScroll: true })
    onTurn()
  }
  const shut = () => dialog.close()
  const tap = () => {
    if (!dialog.open && !tapIsTaken) open()
  }
  // A drag in from the edge turns it, rather than leaving the page.
  const edge = (e: TouchEvent) => {
    if (dialog.open && e.touches[0]!.clientX < EDGE) e.preventDefault()
  }
  if (finger) {
    el.append(opener, dialog)
    opener.addEventListener('click', open)
    holder.addEventListener('click', tap)
    holder.addEventListener('touchstart', edge, { passive: false })
    close.addEventListener('click', shut)
    dialog.addEventListener('close', back)
    // The phone's own back goes to another screen, and this goes with the one it was over.
    addEventListener('hashchange', shut)
  }
  return {
    holder,
    live: () => !finger || dialog.open,
    tools: (tools) => (finger ? part('Tools', tools) : el.append(tools)),
    set(to) {
      if (to.label !== undefined) holder.setAttribute('aria-label', to.label)
      if (to.say !== undefined) say.textContent = to.say
      if ('look' in to) for (const [key, b] of buttons) b.setAttribute('aria-pressed', String(key === to.look))
      if (to.tapIsTaken !== undefined) tapIsTaken = to.tapIsTaken
    },
    dispose() {
      removeEventListener('hashchange', shut)
      dialog.removeEventListener('close', back)
      dialog.close()
      for (const part of [holder, opener, dialog]) part.remove()
    },
  }
}

/** What a finger does there, in words. */
export const FINGERS = 'Drag to turn it. Two fingers move it along and zoom.'
