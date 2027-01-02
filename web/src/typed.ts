import { keptTyping, keptTypingsOf, withKeptTyping, type KeptTypings } from '@sh/shared'
import { useEffect, useRef, useState } from 'react'
import { currentAuth } from './auth.ts'

/**
 * What's typed in a form and not saved yet is kept on this device (ADR 0380; audit of 1 January 2027, finding 24), so
 * Back, a stray press on the bar at the foot, or the phone loading the page again doesn't lose it: the form opens as it
 * was left, says so, and offers to start again. Kept for a day, for the person who typed it (shared/src/kept-typing.ts),
 * and let go when the form is saved or cancelled, and when they sign out (ended.ts). A form is named by what it changes:
 * `job:<id>`, `person:<id>`, `product:<id>`, `job:new`, `quote-email:<quote>`, `screen:<quote>`.
 */

/** This app's own localStorage key. */
const KEY = 'sh.typed'

let all: KeptTypings = {}
try {
  all = keptTypingsOf(localStorage.getItem(KEY))
} catch {
  // Storage that's off keeps it for as long as the page stays loaded.
}

const who = () => {
  const auth = currentAuth()
  return auth.status === 'signed-in' ? auth.user.id : ''
}

function write(next: KeptTypings) {
  all = next
  try {
    if (Object.keys(next).length) localStorage.setItem(KEY, JSON.stringify(next))
    else localStorage.removeItem(KEY)
  } catch {
    // As above; a phone out of storage keeps it for the page's life.
  }
}

/** What was typed in this form and left unsaved, with when. */
export function keptOf<T>(form: string | undefined): { typed: T; at: number } | undefined {
  const k = form === undefined ? undefined : keptTyping(all, form, who(), Date.now())
  return k && { typed: k.typed as T, at: k.at }
}

/** Whether this form was left with something typed: it opens again as it was. */
export const hasKept = (form: string | undefined): boolean => !!keptOf(form)

/** Keeps what's typed in a form, or lets it go once there's nothing unsaved in it. */
export function keepTyped(form: string, typed: unknown) {
  if (typed === undefined && !(form in all)) return
  write(withKeptTyping(all, form, typed, who(), Date.now()))
}

/** Signing out lets go of all of it, so whoever signs in next doesn't open a form on someone else's words. */
export const forgetTyped = () => write({})

// Another tab of the app typing: this one reads what it kept, so a form opened here afterwards has it.
try {
  addEventListener('storage', (e) => {
    if (e.key === KEY || e.key === null) all = keptTypingsOf(e.key === null ? null : e.newValue)
  })
} catch {
  // No window events where this is loaded for a test.
}

/**
 * A form's boxes, kept as they're typed: as `useState`, but starting from what was left in this form if anything was,
 * and keeping each change. `nothing` says when the boxes hold nothing worth keeping (a new form still blank), so a form
 * only looked at isn't kept. Without a form's name it is plain state.
 */
export function useTyped<T>(form: string | undefined, start: () => T, nothing: (typed: T) => boolean, tidy: (left: T) => T = (left) => left) {
  // What was left, less whatever of it no longer stands (`tidy`): with nothing left of it, the form opens as new.
  const [left] = useState(() => {
    const kept = keptOf<T>(form)
    const typed = kept && tidy(kept.typed)
    if (kept && form !== undefined && nothing(typed as T)) keepTyped(form, undefined)
    return kept && !nothing(typed as T) ? { typed: typed as T, at: kept.at } : undefined
  })
  const [typed, setTyped] = useState<T>(() => (left ? left.typed : start()))
  // Whether the form opened on what was left, until they start again or it's let go.
  const [back, setBack] = useState(!!left)
  const first = useRef(true)
  useEffect(() => {
    // As it opens nothing has been typed: what was left keeps the time it was left at.
    if (first.current) return void (first.current = false)
    if (form !== undefined) keepTyped(form, nothing(typed) ? undefined : typed)
  }, [form, typed])
  return {
    typed,
    setTyped,
    /** Opened as it was left. */
    back,
    /** When it was left, for a form that says so. */
    leftAt: back ? left?.at : undefined,
    /** Saved, cancelled or started again: nothing is kept, and the boxes are as `to` says. */
    letGo: (to: T = start()) => {
      setBack(false)
      setTyped(to)
      if (form !== undefined) keepTyped(form, undefined)
    },
  }
}
