import { anglesFor, heard, type AnglesAsk, type AnglesFound, type Heard, type HeardAsk } from '@sh/shared'

/**
 * The sums of what the seats hear (ADR 0347), done off the page where this browser can, so a big room doesn't hold the
 * app still while they're worked out. Where it can't, or that part hasn't come down, they're done here instead: the
 * same sums, and the same answer.
 */

type Asked = { kind: 'heard'; ask: HeardAsk } | { kind: 'angles'; ask: AnglesAsk }

/** `stop` gives up on an answer nobody is waiting for any more. */
function work<T>(asked: Asked, here: () => T): { answer: Promise<T>; stop: () => void } {
  let worker: Worker | undefined
  try {
    worker = new Worker(new URL('./venueSound.worker.ts', import.meta.url), { type: 'module', name: 'venue-sound' })
  } catch {
    // An old browser: here instead.
  }
  if (!worker) return { answer: Promise.resolve().then(here), stop: () => {} }
  const w = worker
  const answer = new Promise<T | undefined>((done) => {
    w.onmessage = (e: MessageEvent<{ got?: T }>) => done(e.data.got)
    // It never started: its code didn't come, or this browser can't run it.
    w.onerror = (e) => {
      e.preventDefault()
      done(undefined)
    }
    w.postMessage(asked)
  })
    .finally(() => w.terminate())
    .then((got) => got ?? here())
  return { answer, stop: () => w.terminate() }
}

/** What every seat hears, band by band. */
export const heardFor = (ask: HeardAsk) => work<Heard>({ kind: 'heard', ask }, () => heard(ask))
/** The angles that make an array as even as it gets over the seats in front of it. */
export const anglesWorkedOut = (ask: AnglesAsk) => work<AnglesFound>({ kind: 'angles', ask }, () => anglesFor(ask))
