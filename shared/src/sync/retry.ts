/**
 * Sync now, and keep trying while it fails, backing off to once every 30
 * seconds (ADR 0001). Asked again while a sync is running, it's that same
 * sync, as `SyncClient.sync` has it, so it gets one answer and leaves one
 * retry, however many asked. A retry each would stack: a few "back online"
 * events while a slow round failed kept a phone on a poor signal trying
 * every few seconds for ten minutes, not every 30.
 *
 * `back` is for the signal coming back: a sync now, and the backing off
 * starts again from the beginning. What a spell with no signal built up
 * says nothing about the signal there is now, and the first try as it
 * returns often fails all the same (a phone says it's back a moment before
 * it is any use). Left to carry on, that one failure kept "No signal"
 * showing for the 8 to 30 seconds the spell had stretched the wait to; now
 * the next try is two seconds on, then four, as after any first failure.
 */
export function keepSyncing(
  sync: () => Promise<void>,
  options: {
    /** Whether this device syncs at all just now: another tab of the app may be doing it. */
    may: () => boolean
    /** A failure that trying again won't fix, such as being signed out: dealt with here, and no retry. */
    stop: (err: unknown) => boolean
  }
): { soon: () => void; back: () => void; pause: () => void } {
  let failures = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let asked: Promise<void> | undefined
  const soon = () => {
    clearTimeout(timer)
    if (!options.may()) return
    const running = sync()
    if (running === asked) return
    asked = running
    running.then(
      () => {
        failures = 0
      },
      (err: unknown) => {
        if (options.stop(err)) return
        failures++
        timer = setTimeout(soon, Math.min(30_000, 1000 * 2 ** failures))
      }
    )
  }
  const back = () => {
    failures = 0
    soon()
  }
  return { soon, back, pause: () => clearTimeout(timer) }
}
