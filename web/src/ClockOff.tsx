import type { View } from '@sh/shared'
import { transport } from './sync.ts'
import { thisDevice } from './thisDevice.ts'

/** A clock nearer right than this isn't worth a line: nobody scans the same item out and back inside three minutes on two devices. */
const WORTH_SAYING_MS = 3 * 60_000

/** How far off, as someone would say it: "12 minutes", "3 hours", "2 days". */
function span(ms: number): string {
  const minutes = Math.round(ms / 60_000)
  if (minutes < 90) return `${minutes} minutes`
  const hours = Math.round(minutes / 60)
  return hours < 36 ? `${hours} hours` : `${Math.round(hours / 24)} days`
}

/** What to say of a clock `ahead` milliseconds ahead of the server's (behind, below zero), or nothing when it's near enough right or not known. */
export function clockWords(ahead: number | undefined, device: string): string | undefined {
  if (ahead === undefined || Math.abs(ahead) < WORTH_SAYING_MS) return undefined
  return `The clock on ${device} is ${span(Math.abs(ahead))} ${ahead > 0 ? 'fast' : 'slow'}. Scans are still kept at the right time, by Session Hire’s clock. Set the date and time to automatic in Settings to put it right.`
}

/**
 * Said where kit is scanned, when this device's clock is well off the server's (audit, 1 January 2027). The server puts
 * each scan on its own clock (device-time.ts), so nothing is lost; but until a scan has gone up, this device orders it by
 * the time it read, and a list that says an item is out when the person has just scanned it back wants a reason.
 * Drawn again with the view, which changes whenever the server has answered.
 */
export function ClockOff({ view: _view }: { view: View }) {
  const words = clockWords(transport.clockAhead, thisDevice())
  return words ? (
    <p className="hint" role="status">
      {words}
    </p>
  ) : null
}
