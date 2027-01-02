import type { CommandName } from '@sh/shared'

/**
 * The times a change carries that the sending device read off its own clock: when a scan was made, a fault reported or
 * put right, a test done, a count begun and finished, a load-out checked. Whether an item is out is decided by whichever
 * scan is latest, so a phone an hour fast made a scan no later check-in could follow, and one an hour slow made a scan
 * that never counted (audit, 1 January 2027).
 *
 * `device-time.test.ts` reads every command's rules and fails when one carries a time that isn't listed here.
 */
export const DEVICE_TIMES: Partial<Record<CommandName, readonly string[]>> = {
  'move.record': ['at'],
  'fault.report': ['at'],
  'fault.close': ['at'],
  'count.begin': ['startedAt'],
  'count.record': ['startedAt', 'finishedAt'],
  'loadOut.check': ['at'],
  'flySheet.tick': ['at'],
  'flySheet.open': ['at'],
}

/**
 * A time a person may have chosen rather than the device read: a test is recorded for today, which is now, or for a day
 * gone by, which is that day's noon. Moving it with the clock could move a day the person typed off a certificate, so
 * it is only never kept later than now.
 */
export const CHOSEN_TIMES: Partial<Record<CommandName, readonly string[]>> = {
  'inspection.record': ['at'],
}

/**
 * A device's clock within this of the server's is taken as right: a push takes a second or two to arrive, and a clock
 * set by the network is within a few seconds. Past it, the clock is wrong rather than the send slow.
 */
export const CLOCK_SLACK_MS = 2 * 60_000

/**
 * How far behind the server's clock the device's is, in milliseconds (negative: ahead), from when it says it sent a push
 * and when that arrived. Nothing for a push that doesn't say, as from a link, and for a clock near enough right.
 */
export function clockBehind(sentAt: string | undefined, received: number): number {
  const sent = sentAt === undefined ? NaN : Date.parse(sentAt)
  if (!Number.isFinite(sent)) return 0
  const behind = received - sent
  return Math.abs(behind) > CLOCK_SLACK_MS ? behind : 0
}

/**
 * A change's own times on the server's clock: each the device read is moved by how far its clock was off when it sent
 * them, and none is kept later than now, whatever the device says. The times of a phone that was right come through as
 * they were, and so does a change with none.
 */
export function onServerClock<T extends Record<string, unknown>>(name: CommandName, args: T, behind: number, now: number): T {
  let out = args
  const put = (keys: readonly string[] | undefined, move: number) => {
    for (const key of keys ?? []) {
      const said = args[key]
      const at = typeof said === 'string' ? Date.parse(said) : NaN
      if (!Number.isFinite(at)) continue
      const right = Math.min(at + move, now)
      if (right !== at) out = { ...out, [key]: new Date(right).toISOString() }
    }
  }
  put(DEVICE_TIMES[name], behind)
  put(CHOSEN_TIMES[name], 0)
  return out
}
