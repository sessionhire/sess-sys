/**
 * Back closes what is open over the page before it leaves the page (ADR 0379; the design system's navigation.md,
 * "Back closes things before it navigates"). A sheet, the search, a photo or a plan on the whole screen is a dialog
 * over the page, and the browser's Back, a phone's back gesture and the iPhone's swipe from the edge knew nothing of
 * it: they left the page, and whatever was typed in the sheet went with it (audit of 1 January 2027, finding 24).
 *
 * One place answers for all of them, so a new sheet needs nothing of its own. Whatever opens as a modal dialog is given
 * a step of its own in the browser's history, at the same address as the page it is over. Back from that step lands
 * on the page's step, and the dialog is closed as Escape would close it. A dialog closed any other way (its Close,
 * Escape, a press on the veil, a save) takes its step away again, by stepping back off it, so the next Back leaves the
 * page as it always did. A move to another address from inside a dialog closes it too: it was over the page that was
 * left.
 *
 * A step that is left behind with no dialog (the dialog moved the page on, or Back closed it and Forward comes to it
 * again) is passed over in the direction of travel, so it is never a press that does nothing.
 */

/** What a step of the browser's history says of this. */
interface Step {
  /** The step is a dialog's own. */
  overId?: string
  /** A dialog was opened over this step: its own is the next one on, and carries this as its `overId`. */
  under?: string
}

const stepOf = (state: unknown): Step => {
  const s = state !== null && typeof state === 'object' ? (state as Record<string, unknown>) : {}
  return { ...(typeof s.overId === 'string' ? { overId: s.overId } : {}), ...(typeof s.under === 'string' ? { under: s.under } : {}) }
}

/** The state of the step the browser is on, with whatever else keeps things there (places.ts keeps the page's place). */
const stateNow = (): Record<string, unknown> => (history.state !== null && typeof history.state === 'object' ? (history.state as Record<string, unknown>) : {})

/** The dialogs open over the page, the first opened first, each with the step that is its own. */
const open: { dialog: HTMLDialogElement; id: string }[] = []
/** The step the browser was last known to be on: where a move came from. */
let here: Step = {}
/** A step back of this file's own that hasn't landed yet: off which dialog's step, and a move to another address that got in first. */
let leaving: { id: string; slipped?: string } | undefined
let lost: ReturnType<typeof setTimeout> | undefined

const isModal = (d: HTMLDialogElement): boolean => {
  if (!d.open || !d.isConnected) return false
  try {
    return d.matches(':modal')
  } catch {
    // A browser from before :modal: every dialog here is opened as one.
    return true
  }
}

/** Closes a dialog as Escape would: it is asked, and one that says no stays. */
function shut(d: HTMLDialogElement) {
  if (!d.open) return
  const ask = (d as { requestClose?: () => void }).requestClose
  if (typeof ask === 'function') ask.call(d)
  else if (d.dispatchEvent(new Event('cancel', { cancelable: true }))) d.close()
}

/** Steps back off a dialog's step that has no dialog, to the step it was opened over. */
function stepBack(id: string) {
  leaving = { id }
  clearTimeout(lost)
  // Should the step back never land (a browser that dropped it), things are looked at afresh.
  lost = setTimeout(() => {
    leaving = undefined
    settle()
  }, 1000)
  history.back()
}

/** A dialog has opened: it is given a step of its own. */
function opened(dialog: HTMLDialogElement) {
  if (!isModal(dialog) || open.some((o) => o.dialog === dialog)) return
  // While a step back is on its way the browser is between two steps: this waits for it to land (moved).
  if (leaving) return
  const now = stepOf(history.state)
  if (now.overId !== undefined && !open.some((o) => o.id === now.overId)) {
    // Still on the step of a dialog that closed a moment ago (one sheet opening as another shuts): this one takes it over.
    open.push({ dialog, id: now.overId })
  } else {
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    // No address given, so both steps keep the page's: a reload on the dialog's step opens the page.
    history.replaceState({ ...stateNow(), under: id }, '')
    history.pushState({ ...stateNow(), overId: id }, '')
    open.push({ dialog, id })
  }
  here = stepOf(history.state)
  watchRemovals()
}

/** A dialog has gone, by its own Close, Escape, a save, or by leaving the page it was drawn in. */
function closed(dialog: HTMLDialogElement) {
  const i = open.findIndex((o) => o.dialog === dialog)
  if (i < 0) return
  open.splice(i, 1)
  watchRemovals()
  // Not at once: what closed it may be about to move to another address, or to open the next sheet on this step.
  setTimeout(tidy, 0)
}

/** On a dialog's step with no dialog open on it: back to the step it was over, so the next Back leaves the page. */
function tidy() {
  if (leaving) return
  const now = stepOf(history.state)
  if (now.overId === undefined || open.some((o) => o.id === now.overId)) return
  stepBack(now.overId)
}

/** What is open is set against what is known: a dialog that has gone is let go, and one with no step is given one. */
function settle() {
  for (const o of [...open]) if (!isModal(o.dialog)) closed(o.dialog)
  for (const d of Array.from(document.querySelectorAll('dialog'))) opened(d)
  tidy()
}

/** The browser is on another step: by Back or Forward, or by a move to another address. */
function moved() {
  const from = here
  const now = (here = stepOf(history.state))
  if (leaving) {
    const landed = now.under === leaving.id && now.overId !== leaving.id
    if (!landed) {
      // A move to another address got in before the step back landed, and the step back is about to undo it.
      if (now.overId !== leaving.id) leaving.slipped = location.hash
      return
    }
    const slipped = leaving.slipped
    leaving = undefined
    clearTimeout(lost)
    if (slipped !== undefined && slipped !== location.hash) {
      // Made again from here, where it was meant to start.
      location.hash = slipped
      return
    }
  }
  // What is open over a step further on than this one closes, the last opened first.
  const at = now.overId === undefined ? -1 : open.findIndex((o) => o.id === now.overId)
  for (const o of open.splice(at + 1).reverse()) shut(o.dialog)
  watchRemovals()
  if (now.overId !== undefined && at < 0) return passOver(now.overId, from)
  // One that said no to closing, or that opened while a step back was on its way, has no step now.
  settle()
}

/** A dialog's step with no dialog on it is never stopped on: the move carries on the way it was going. */
function passOver(id: string, from: Step) {
  // Forward from the page the dialog was over; any other way here is Back.
  const onward = from.under === id && from.overId !== id
  if (!onward) return stepBack(id)
  const can = (window as { navigation?: { canGoForward?: boolean } }).navigation?.canGoForward
  // Nothing came after it (Back closed the dialog, and this is Forward): the page stays as it is.
  if (can === false) return stepBack(id)
  history.forward()
  // A browser that can't say whether there is anything further on: if nothing moves, back to the page.
  if (can === undefined) setTimeout(tidy, 300)
}

let removals: MutationObserver | undefined
let watching = false

/** While something is open, its leaving the page without being closed is watched for (a screen taken down with its sheet up). */
function watchRemovals() {
  const want = open.length > 0
  if (want === watching) return
  watching = want
  if (!want) return removals?.disconnect()
  removals ??= new MutationObserver(() => {
    for (const o of [...open]) if (!o.dialog.isConnected) closed(o.dialog)
  })
  removals.observe(document.documentElement, { subtree: true, childList: true })
}

/**
 * Closes whatever is open over the page, the last opened first, and says whether anything was: the Android app's back
 * button asks this before it goes back a screen (native.ts).
 */
export function closeTop(): boolean {
  const top = open.at(-1)?.dialog ?? Array.from(document.querySelectorAll('dialog')).filter(isModal).at(-1)
  if (!top) return false
  shut(top)
  return true
}

/** Starts answering Back; called once, before the first screen is drawn. */
export function watchBack() {
  here = stepOf(history.state)
  addEventListener('popstate', moved)
  // A browser that says nothing of a move to another address until here.
  addEventListener('hashchange', () => {
    const now = stepOf(history.state)
    if (now.overId !== here.overId || now.under !== here.under) moved()
  })
  new MutationObserver((records) => {
    for (const r of records) {
      const d = r.target
      if (!(d instanceof HTMLDialogElement)) continue
      if (d.open) opened(d)
      else closed(d)
    }
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['open'] })
  // The page loaded on a dialog's step (a reload with a sheet up): nothing is open now, so back to the page's own.
  tidy()
}
