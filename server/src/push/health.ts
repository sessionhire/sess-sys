import type { Db, Queryable } from '../db.ts'
import type { LiveCard, Platform, PushDevice, PushMessage, PushResult, PushService } from './service.ts'

/**
 * How sending to phones is going, by each way of sending (ADR 0363). Apple's, Google's or the web's service turning the
 * app down (a key that has expired or been taken away, the service itself in trouble) used to be written on the one
 * notification it happened to and nowhere else. Now every answer is counted as it comes: a send that works ends the run
 * of failures, one that fails for any reason but the phone's own adds to it with what was said. Admin › Status reads it,
 * and a run of failures goes to the directors' bell.
 *
 * A phone that has gone (the app removed, the browser unsubscribed) is the phone's own and isn't counted, and neither is
 * a way of sending that was never given its key.
 */

/** This many in a row with none working between is a stop, not a blip. */
export const PUSH_FAILS = 3

export interface PushHealth {
  platform: Platform
  /** Sends failed in a row since the last that worked. */
  failures: number
  okAt: string | null
  failedAt: string | null
  problem: string | null
}

export async function readPushHealth(q: Queryable): Promise<PushHealth[]> {
  const { rows } = await q.query<{ platform: Platform; failures: number; ok_at: Date | null; failed_at: Date | null; problem: string | null }>(
    'SELECT platform, failures, ok_at, failed_at, problem FROM push_health ORDER BY platform',
  )
  return rows.map((r) => ({
    platform: r.platform,
    failures: Number(r.failures),
    okAt: r.ok_at ? new Date(r.ok_at).toISOString() : null,
    failedAt: r.failed_at ? new Date(r.failed_at).toISOString() : null,
    problem: r.problem,
  }))
}

/** Whether a failed send was the service's doing, so worth trying again, and not the phone's own. */
export const serviceFailed = (r: PushResult) => !r.ok && !r.gone

/** The push services, with each answer counted as it comes. */
export class WatchedPush implements PushService {
  constructor(
    private readonly inner: PushService,
    private readonly db: Db,
    private readonly options: { log?: { warn: (o: object, msg: string) => void }; report?: (err: unknown) => void } = {},
  ) {}

  get configured() {
    return this.inner.configured
  }

  get ready() {
    return this.inner.ready
  }

  async send(device: PushDevice, message: PushMessage): Promise<PushResult> {
    const r = await this.inner.send(device, message)
    await this.note(device.platform, r)
    return r
  }

  async live(platform: Platform, token: string, card: LiveCard): Promise<PushResult> {
    const r = await this.inner.live(platform, token, card)
    await this.note(platform, r)
    return r
  }

  /** Never in the way of the send itself: a count that can't be kept is only logged. */
  private async note(platform: Platform, r: PushResult): Promise<void> {
    if (!this.inner.ready[platform] || (!r.ok && r.gone)) return
    try {
      if (r.ok) {
        // Written only when it is news: the end of a run of failures, or the first that worked this hour.
        await this.db.query(
          `INSERT INTO push_health (platform, failures, ok_at) VALUES ($1, 0, now())
           ON CONFLICT (platform) DO UPDATE SET failures = 0, ok_at = now()
             WHERE push_health.failures > 0 OR push_health.ok_at IS NULL OR push_health.ok_at < now() - interval '1 hour'`,
          [platform],
        )
        return
      }
      const problem = (r.problem ?? 'No reason given').slice(0, 300)
      const { rows } = await this.db.query<{ failures: number }>(
        `INSERT INTO push_health (platform, failures, failed_at, problem) VALUES ($1, 1, now(), $2)
         ON CONFLICT (platform) DO UPDATE SET failures = push_health.failures + 1, failed_at = now(), problem = EXCLUDED.problem
         RETURNING failures`,
        [platform, problem],
      )
      this.options.log?.warn({ platform, problem, inARow: Number(rows[0]?.failures ?? 1) }, 'A phone notification could not be sent')
      // Reported once, as the run becomes a stop.
      if (Number(rows[0]?.failures) === PUSH_FAILS) this.options.report?.(new Error(`Phone notifications are failing (${platform}): ${problem}`))
    } catch (err) {
      this.options.log?.warn({ err: err instanceof Error ? err.message : String(err) }, 'How a phone notification went could not be kept')
    }
  }
}
