import { createHash, randomBytes } from 'node:crypto'
import type { DayCardFace } from '@sh/shared'
import type { Db } from '../db.ts'
import type { PushDevice, PushService } from './service.ts'

/**
 * The live card (ADR 0346): a call kept on the Lock Screen of a phone whose app can draw one, in place of the ordinary
 * notification day-cards.ts sends everywhere else. An iPhone starts one by its phone's own token, and hands back another
 * that changes that card alone; an Android phone takes its words and draws them. Each card on each phone is one row of
 * `live_cards` until it's taken down.
 *
 * A card that can't be put up or changed is never the end of it: the answer is "no", and the caller sends the ordinary
 * notification when there's something to say. So a card swiped away isn't put back, and a moved call still reaches them.
 */
export interface Shown {
  id: string
  face: DayCardFace
  open: string
  until: number
  at: string
  /** What to buzz with; without it the card changes quietly. */
  alert?: { title: string; body: string }
}

const hashOf = (key: string) => createHash('sha256').update(key).digest('hex')

export class LiveCards {
  constructor(
    private readonly db: Db,
    private readonly push: PushService,
  ) {}

  /** Up on this phone; false where it can't be, and an ordinary notification is the thing to send. */
  async start(d: PushDevice, card: Shown): Promise<boolean> {
    if (!d.live || d.platform === 'web') return false
    const key = randomBytes(24).toString('base64url')
    // Written down first: the iPhone hands back the card's own token within a moment of its being put up.
    await this.db.query(
      `INSERT INTO live_cards (card_id, token, platform, key_hash, live_token, until) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (card_id, token) DO UPDATE SET key_hash = EXCLUDED.key_hash, live_token = EXCLUDED.live_token, until = EXCLUDED.until`,
      [card.id, d.token, d.platform, hashOf(key), d.platform === 'android' ? d.token : null, new Date(card.until).toISOString()],
    )
    const r = await this.push.live(d.platform, d.platform === 'ios' ? d.live : d.token, { event: 'start', ...card, key })
    if (r.ok) return true
    await this.db.query('DELETE FROM live_cards WHERE card_id = $1 AND token = $2', [card.id, d.token])
    // Live Activities turned off for the app since, perhaps: it says so again the next time it's opened.
    if (r.gone && d.platform === 'ios') await this.db.query('UPDATE push_devices SET live = NULL WHERE token = $1', [d.token])
    return false
  }

  /** Changed on this phone; false where there's none to change: never put up, swiped away, or not yet able to be. */
  async change(d: PushDevice, card: Shown): Promise<boolean> {
    const { rows } = await this.db.query<{ live_token: string | null }>('SELECT live_token FROM live_cards WHERE card_id = $1 AND token = $2', [
      card.id,
      d.token,
    ])
    if (!rows[0] || d.platform === 'web') return false
    await this.db.query('UPDATE live_cards SET until = $3 WHERE card_id = $1 AND token = $2', [card.id, d.token, new Date(card.until).toISOString()])
    if (!rows[0].live_token) return false
    const r = await this.push.live(d.platform, rows[0].live_token, { event: 'update', ...card })
    if (r.gone) await this.db.query('DELETE FROM live_cards WHERE card_id = $1 AND token = $2', [card.id, d.token])
    return r.ok
  }

  /** The token that changes one card, from the iPhone it's on. Which card, or undefined when it's one already taken down. */
  async handedBack(key: string, liveToken: string): Promise<{ card: string; token: string } | undefined> {
    const { rows } = await this.db.query<{ card: string; token: string }>(
      `UPDATE live_cards SET live_token = $2 WHERE key_hash = $1 AND platform = 'ios' RETURNING card_id AS card, token`,
      [hashOf(key), liveToken],
    )
    return rows[0]
  }

  /** Over now, on every phone it's on. */
  async over(id: string, now: number) {
    await this.db.query('UPDATE live_cards SET until = least(until, $2::timestamptz) WHERE card_id = $1', [id, new Date(now).toISOString()])
  }

  /**
   * Takes down what's over, and any on a phone that's been signed out or forgotten. When the next one is over, if any is up.
   * Not tried twice: a phone that misses it takes the card down by itself (Android), or says it's out of date (iPhone).
   */
  async takeDown(now: number, all = false): Promise<number | undefined> {
    const { rows } = await this.db.query<{ card: string; platform: 'ios' | 'android'; live_token: string | null }>(
      `DELETE FROM live_cards l WHERE $2 OR l.until <= $1::timestamptz OR NOT EXISTS (SELECT 1 FROM push_devices d WHERE d.token = l.token)
        RETURNING l.card_id AS card, l.platform, l.live_token`,
      [new Date(now).toISOString(), all],
    )
    for (const r of rows) if (r.live_token) await this.push.live(r.platform, r.live_token, { event: 'end', id: r.card })
    const { rows: next } = await this.db.query<{ at: Date | string | null }>('SELECT min(until) AS at FROM live_cards')
    return next[0]?.at ? new Date(next[0].at).getTime() : undefined
  }
}
