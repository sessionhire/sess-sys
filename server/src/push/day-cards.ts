import {
  DAY_CARD_SAMPLE,
  dayCard,
  dayCardBackWords,
  dayCardDue,
  dayCardEnds,
  dayCardFace,
  dayCardMoved,
  dayCardOffWords,
  dayCardWords,
  callTimeOn,
  irishMoment,
  irishToday,
  jobOnHold,
  PUSH_SETTING_ID,
  siteTimeId,
  STOPPED,
  type DayBooking,
  type DayCard,
  type DayCardFace,
  type DayCardOff,
  type ProjectStatus,
} from '@sh/shared'
import type { Db, Queryable } from '../db.ts'
import { signsInCrew } from '../office/store.ts'
import { serviceFailed } from './health.ts'
import { LiveCards } from './live-cards.ts'
import { phonesOf, sendToPhones } from './sender.ts'
import type { PushDevice, PushService } from './service.ts'

/**
 * Today's job on the phone of everyone booked, freelancers too (ADR 0345): two hours before a call, when and where it
 * is and what's next, once for each day of a booking. If the office then moves the call or the place, one more says so;
 * if the job or their place on it goes, one says that. Nothing else, and nothing for an offer or a held day.
 *
 * A phone whose app can draw a live card (ADR 0346) is shown one instead, the same words at the same times (live-cards.ts):
 * it also turns to when they got there and what's next without a sound, and is taken down once it's over.
 *
 * Only while the office has its own switch on (Admin › Connections), which is apart from the one for work given to
 * staff. Nothing is written down while it's off, or for someone with no phone to send to, so neither piles up.
 *
 * Nothing polls: each change, and one timer for the next thing due, is all that wakes it, so the database is left to
 * sleep between.
 */

/**
 * A change goes once it has stood this long, so a time typed wrong and put right buzzes nobody twice, and a job stopped
 * and brought back with Undo (ADR 0220) says nothing.
 */
export const CARD_SETTLE_MS = 45_000
/** With nothing due sooner it looks again after this long: inside the days ahead that a look covers. */
const LOOK_AGAIN_MS = 20 * 3_600_000
const DAY_MS = 86_400_000
/** A call that reached no phone through the service's own trouble is told again after this long, each time (ADR 0363). */
const RETRY_MS = [5 * 60_000, 15 * 60_000, 3_600_000]
/** A live card that says it's off stays this long. */
const OFF_FOR_MS = 3_600_000
/** And one sent as a test. */
const TEST_FOR_MS = 10 * 60_000

/** Whether the office has these on (ADR 0345); off unless said. */
export async function sendsDayCards(q: Queryable): Promise<boolean> {
  const { rows } = await q.query<{ day_cards: boolean | null }>(`SELECT day_cards FROM settings WHERE id = $1`, [PUSH_SETTING_ID])
  return rows[0]?.day_cards === true
}

/** A phone or browser, and where tapping what it's sent goes: a freelancer's own page, or the staff app. */
type CardDevice = PushDevice & { crew: boolean }

/**
 * Everywhere a person's call can be shown: the apps and browsers of their staff account, and the ones they're signed in
 * to their own page on (ADR 0312), while that sign-in still counts as it does for the page itself (sessionOf).
 */
export async function cardDevicesOf(q: Queryable, person: string): Promise<CardDevice[]> {
  const staff = (await phonesOf(q, person)).map((d) => ({ ...d, crew: false }))
  if (!(await signsInCrew(q))) return staff
  const { rows } = await q.query<{ token: string; platform: PushDevice['platform']; web_keys: PushDevice['keys']; live: string | null }>(
    `SELECT d.token, d.platform, d.web_keys, d.live FROM push_devices d JOIN crew_sessions s ON s.id = d.crew_session JOIN people p ON p.id = s.person_id
      WHERE s.person_id = $1 AND s.expires_at > now() AND p.kind = 'freelancer' AND NOT p.archived AND (lower(trim(p.email)) = s.email OR p.other_emails ? s.email)`,
    [person],
  )
  return [...staff, ...rows.map((r) => ({ token: r.token, platform: r.platform, keys: r.web_keys, live: r.live, crew: true }))]
}

type Row = {
  offer: string
  person: string
  status: string
  days: string[]
  call: string
  call_status: string
  call_time: string | null
  call_times: Record<string, string> | null
  project: string | null
  project_status: ProjectStatus | null
  job: string
  part: string
  role: string
  venue: string
  lat: number | null
  lng: number | null
  finish_time: string | null
}

const BOOKINGS = `
  SELECT o.id AS offer, o.person_id AS person, o.status, o.days, c.id AS call, c.status AS call_status, c.call_time, c.call_times, c.finish_time, c.role, v.lat, v.lng,
         c.project_id AS project, p.status AS project_status, coalesce(p.name, c.project) AS job, coalesce(ph.name, c.phase) AS part,
         coalesce(v.name, c.venue, '') AS venue
    FROM offers o JOIN crew_calls c ON c.id = o.call_id JOIN people w ON w.id = o.person_id
    LEFT JOIN projects p ON p.id = c.project_id LEFT JOIN phases ph ON ph.id = c.phase_id
    LEFT JOIN venues v ON v.id = coalesce(ph.venue_id, p.venue_id)`

/** Theirs for certain: the office has confirmed them, and the client has said yes to the job (ADR 0150). */
const booked = (r: Row) =>
  r.status === 'confirmed' && r.call_status === 'open' && !(r.project_status && (jobOnHold(r.project_status) || STOPPED.includes(r.project_status)))

const bookingOn = (r: Row, day: string): DayBooking => ({
  offerId: r.offer,
  callId: r.call,
  day,
  time: callTimeOn({ callTime: r.call_time, callTimes: r.call_times }, day),
  job: r.job,
  part: r.part ?? '',
  role: r.role,
  venue: r.venue,
  pin: r.lat === null || r.lng === null ? '' : `${Number(r.lat)},${Number(r.lng)}`,
  finish: r.finish_time,
})

type Kept = { id: string; offer_id: string; person_id: string; day: string; card: DayCard }

export interface DayCardsOptions {
  now?: () => Date
  log?: { warn: (o: object, msg: string) => void }
  report?: (err: unknown) => void
  settleMs?: number
}

export class DayCards {
  private running: Promise<void> | undefined
  private again = false
  private stopped = false
  private wake: NodeJS.Timeout | undefined
  private readonly now: () => Date
  private readonly settleMs: number
  private readonly live: LiveCards
  /** A change to a card seen but not told yet, and since when. A restart only starts the wait again. */
  private readonly settling = new Map<string, { what: string; since: number }>()

  constructor(
    private readonly db: Db,
    private readonly push: PushService,
    private readonly options: DayCardsOptions = {},
  ) {
    this.now = options.now ?? (() => new Date())
    this.live = new LiveCards(db, push)
    this.settleMs = options.settleMs ?? CARD_SETTLE_MS
  }

  /** Something changed, or the time has come: send what's due. A kick while it looks goes round once more after. */
  kick(): Promise<void> {
    if (this.stopped || !this.push.configured) return Promise.resolve()
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = (async () => {
      do {
        this.again = false
        try {
          await this.round()
        } catch (err) {
          if (this.stopped) return
          this.options.log?.warn({ err: err instanceof Error ? err.message : String(err) }, 'Calls could not be sent to phones')
          this.options.report?.(err)
          // The timer that would have woken it may be the one that failed.
          this.wakeIn(5 * 60_000)
        }
      } while (this.again && !this.stopped)
    })().finally(() => (this.running = undefined))
    return this.running
  }

  stop() {
    this.stopped = true
    clearTimeout(this.wake)
    this.wake = undefined
  }

  private wakeIn(ms: number) {
    clearTimeout(this.wake)
    if (this.stopped) return
    this.wake = setTimeout(() => void this.kick(), Math.max(ms, 500))
    this.wake.unref()
  }

  private async round() {
    const now = this.now().getTime()
    if (!(await sendsDayCards(this.db))) {
      clearTimeout(this.wake)
      // Turned off: nothing is left on anyone's Lock Screen that nothing would put right. A test runs its few minutes.
      await this.db.query(`UPDATE live_cards SET until = $1 WHERE until > $1 AND card_id NOT LIKE 'test.%'`, [new Date(now).toISOString()])
      const next = await this.live.takeDown(now)
      if (next) this.wakeIn(next - now + 100)
      return
    }
    /** The moments something is next to be done. */
    const next: number[] = [now + LOOK_AGAIN_MS]

    const { rows: up } = await this.db.query<Kept & { retry_at: Date | string | null }>(
      `SELECT id, offer_id, person_id, to_char(day, 'YYYY-MM-DD') AS day, card, retry_at FROM day_cards WHERE state = 'up' ORDER BY id`,
    )
    for (const kept of up) {
      const at = await this.follow(kept, now)
      if (at) next.push(at)
      // Still up, and it reached no phone through the service's own trouble: told again when that's due.
      const again = at && kept.retry_at ? await this.retry(kept, new Date(kept.retry_at).getTime(), now) : undefined
      if (again) next.push(again)
    }

    // One that said it's off, with its day not over: put back, it's told again (audit of 1 January 2027).
    const { rows: off } = await this.db.query<Kept>(
      `SELECT id, offer_id, person_id, to_char(day, 'YYYY-MM-DD') AS day, card FROM day_cards WHERE state = 'off' AND day >= $1::date - 1 ORDER BY id`,
      [irishToday(new Date(now))],
    )
    for (const kept of off) {
      const at = await this.backOn(kept, now)
      if (at) next.push(at)
    }

    const down = await this.live.takeDown(now)
    if (down) next.push(down)

    // Every booking with a call from now to the day after tomorrow: a call just after midnight is due the evening before.
    const today = irishToday(new Date(now))
    const last = irishToday(new Date(now + 2 * DAY_MS))
    const { rows } = await this.db.query<Row & { dealt: string[] | null; here: string[] | null }>(
      `${BOOKINGS.replace(
        'SELECT',
        `SELECT (SELECT array_agg(k.id) FROM day_cards k WHERE k.offer_id = o.id) AS dealt,
              (SELECT array_agg(t.id) FROM site_times t WHERE t.offer_id = o.id AND t.arrived IS NOT NULL) AS here,`,
      )}
        WHERE o.status = 'confirmed' AND c.status = 'open' AND NOT w.archived AND c.start_day <= $2 AND c.end_day >= $1 ORDER BY o.id`,
      [today, last],
    )
    for (const r of rows.filter(booked))
      for (const day of r.days.filter((d) => d >= today && d <= last)) {
        const b = bookingOn(r, day)
        const id = siteTimeId(r.offer, day)
        if (!b.time || r.dealt?.includes(id) || r.here?.includes(id) || now >= irishMoment(day, b.time)) continue
        const due = dayCardDue(b, b.time)
        if (due > now) next.push(due)
        else if (await this.start(id, r.person, { ...b, time: b.time }, now)) next.push(dayCardEnds(day, b.time, null))
      }
    this.wakeIn(Math.min(...next) - now + 100)
  }

  /** Everything they're booked on from this day on, for what's next. */
  private async ahead(person: string, from: string): Promise<DayBooking[]> {
    const { rows } = await this.db.query<Row>(`${BOOKINGS} WHERE o.person_id = $1 AND o.status = 'confirmed' AND c.status = 'open' AND c.end_day >= $2`, [
      person,
      from,
    ])
    return rows.filter(booked).flatMap((r) => r.days.filter((d) => d >= from).map((d) => bookingOn(r, d)))
  }

  /** The card goes up: written down first, so two servers never both send it. Whether it did. */
  private async start(id: string, person: string, b: DayBooking & { time: string }, now: number): Promise<boolean> {
    const devices = await cardDevicesOf(this.db, person)
    // Nothing to send to, so nothing kept: a phone they turn it on with before the call is still sent it.
    if (!devices.some((d) => this.push.ready[d.platform])) return false
    const card = dayCard(b, await this.ahead(person, b.day), now)
    const claimed = await this.db.query(
      `INSERT INTO day_cards (id, offer_id, person_id, day, state, card) VALUES ($1, $2, $3, $4, 'up', $5) ON CONFLICT (id) DO NOTHING RETURNING id`,
      [id, b.offerId, person, b.day, JSON.stringify(card)],
    )
    if (claimed.rows.length)
      await this.tell(id, devices, {
        live: 'start',
        face: dayCardFace(card),
        words: dayCardWords(card),
        until: dayCardEnds(b.day, b.time, null),
        to: await this.openOf(b.offerId),
      })
    return true
  }

  /** A card that's up: over, off, moved, or as it was. When to look at it again, while it's still up. */
  private async follow(kept: Kept, now: number): Promise<number | undefined> {
    const { rows } = await this.db.query<Row & { arrived: string | null }>(
      `${BOOKINGS.replace('SELECT', 'SELECT (SELECT t.arrived FROM site_times t WHERE t.id = $2) AS arrived,')} WHERE o.id = $1`,
      [kept.offer_id, kept.id],
    )
    const r = rows[0]
    const over = async () => {
      this.settling.delete(kept.id)
      await this.db.query(`UPDATE day_cards SET state = 'over', changed_at = now() WHERE id = $1 AND state = 'up'`, [kept.id])
      await this.live.over(kept.id, now)
      return undefined
    }
    // Combined with another booking or erased, or their own Can't make it, which they gave: nothing to tell them.
    if (!r || r.status === 'pulled-out' || r.status === 'declined') return over()
    const b = bookingOn(r, kept.day)
    const time = b.time ?? kept.card.call
    if (now >= dayCardEnds(kept.day, time, r.arrived)) return over()
    if (r.status === 'accepted') return over()

    if (!booked(r) || !r.days.includes(kept.day)) {
      // Past its call there is nobody to turn back.
      if (r.arrived || now >= irishMoment(kept.day, kept.card.call)) return over()
      // The job itself, or a call that isn't part of one: a role dropped from a job still going ahead is only theirs. A job
      // back to waiting on the client's yes is neither: they're still on it, and it isn't booked until the client says so.
      const theirs = r.status === 'confirmed' && r.call_status === 'open' && r.days.includes(kept.day)
      const why: DayCardOff = (r.project_status ? STOPPED.includes(r.project_status) : r.call_status !== 'open')
        ? 'job'
        : theirs && r.project_status && jobOnHold(r.project_status)
          ? 'hold'
          : 'booking'
      const ready = this.settled(kept.id, `off ${why}`, now)
      if (ready > now) return ready
      const { rows: mine } = await this.db.query(`UPDATE day_cards SET state = 'off', changed_at = now() WHERE id = $1 AND state = 'up' RETURNING id`, [
        kept.id,
      ])
      const until = dayCardEnds(kept.day, kept.card.call, null)
      if (mine.length)
        await this.tell(kept.id, await cardDevicesOf(this.db, kept.person_id), {
          live: 'change',
          face: dayCardFace(kept.card, { off: why }),
          words: dayCardOffWords(kept.card, why),
          until,
          liveUntil: Math.min(until, now + OFF_FOR_MS),
        })
      return undefined
    }

    const card = dayCard({ ...b, time }, await this.ahead(kept.person_id, kept.day), now, r.arrived)
    const said = JSON.stringify(card)
    const again = dayCardEnds(kept.day, time, r.arrived)
    if (said === JSON.stringify(sameOrder(kept.card))) {
      this.settling.delete(kept.id)
      return again
    }
    const ready = this.settled(kept.id, said, now)
    if (ready > now) return Math.min(ready, again)
    const { rows: mine } = await this.db.query(
      `UPDATE day_cards SET card = $2, changed_at = now() WHERE id = $1 AND state = 'up' AND card = $3::jsonb RETURNING id`,
      [kept.id, said, JSON.stringify(kept.card)],
    )
    if (mine.length)
      await this.tell(kept.id, await cardDevicesOf(this.db, kept.person_id), {
        live: 'change',
        face: dayCardFace(card, { was: kept.card }),
        // Already there: when and where are behind them.
        ...(!r.arrived && dayCardMoved(kept.card, card) ? { words: dayCardWords(card, kept.card) } : {}),
        until: again,
        to: await this.openOf(kept.offer_id),
      })
    return again
  }

  /**
   * A card that said it's off, whose job or place on it has been put back with the call still ahead: told that it's on
   * again, with the call as it now stands, once that has stood as long as any other change. Before, a card once off was
   * finished for the day, so a job stopped by mistake and put back an hour later sent nobody their call (audit of
   * 1 January 2027). The Undo straight after a stop never got this far: the "off" itself waits out the same time. When to
   * look again, while it's waiting to be told.
   */
  private async backOn(kept: Kept, now: number): Promise<number | undefined> {
    const { rows } = await this.db.query<Row & { arrived: string | null }>(
      `${BOOKINGS.replace('SELECT', 'SELECT (SELECT t.arrived FROM site_times t WHERE t.id = $2) AS arrived,')} WHERE o.id = $1`,
      [kept.offer_id, kept.id],
    )
    const r = rows[0]
    const b = r && booked(r) && r.days.includes(kept.day) ? bookingOn(r, kept.day) : undefined
    const time = b?.time
    // Still off, or nothing left to bring anyone in for: a call with no time, one that has passed, or someone already there.
    if (!b || !time || r!.arrived || now >= irishMoment(kept.day, time)) {
      this.settling.delete(kept.id)
      return undefined
    }
    const ready = this.settled(kept.id, 'back on', now)
    if (ready > now) return ready
    const card = dayCard({ ...b, time }, await this.ahead(kept.person_id, kept.day), now)
    const { rows: mine } = await this.db.query(
      `UPDATE day_cards SET state = 'up', card = $2, changed_at = now() WHERE id = $1 AND state = 'off' RETURNING id`,
      [kept.id, JSON.stringify(card)],
    )
    const until = dayCardEnds(kept.day, time, null)
    if (mine.length)
      await this.tell(kept.id, await cardDevicesOf(this.db, kept.person_id), {
        live: 'back',
        face: dayCardFace(card),
        words: dayCardBackWords(card),
        until,
        to: await this.openOf(kept.offer_id),
      })
    return until
  }

  /**
   * A call that reached no phone because Apple's, Google's or the browser's service failed (ADR 0363), and not because the
   * phone has gone: told again while the call is still ahead, further apart each time. Taken by one server at a time. When
   * it's next due, if it still hasn't got through.
   */
  private async retry(kept: Kept, due: number, now: number): Promise<number | undefined> {
    if (due > now) return due
    const { rows } = await this.db.query<{ card: DayCard }>(
      `UPDATE day_cards SET retry_at = NULL WHERE id = $1 AND state = 'up' AND phones = 0 AND retry_at IS NOT NULL RETURNING card`,
      [kept.id],
    )
    const card = rows[0]?.card
    // Past its call there is nobody to bring in.
    if (!card || now >= irishMoment(kept.day, card.call)) return undefined
    await this.tell(kept.id, await cardDevicesOf(this.db, kept.person_id), {
      live: 'start',
      face: dayCardFace(card),
      words: dayCardWords(card),
      until: dayCardEnds(kept.day, card.call, null),
      to: await this.openOf(kept.offer_id),
    })
    const { rows: after } = await this.db.query<{ retry_at: Date | string | null }>('SELECT retry_at FROM day_cards WHERE id = $1', [kept.id])
    return after[0]?.retry_at ? new Date(after[0].retry_at).getTime() : undefined
  }

  /** When a change seen will have stood long enough to tell: now, once it has. */
  private settled(id: string, what: string, now: number): number {
    const seen = this.settling.get(id)
    if (seen?.what !== what) this.settling.set(id, { what, since: now })
    const ready = (seen?.what === what ? seen.since : now) + this.settleMs
    if (ready <= now) this.settling.delete(id)
    return ready
  }

  /** Where tapping it goes: their call sheet on their own page, or the job in the staff app. */
  private async openOf(offer: string): Promise<{ call: string; project: string | null }> {
    const { rows } = await this.db.query<{ call: string; project: string | null }>(
      'SELECT c.id AS call, c.project_id AS project FROM offers o JOIN crew_calls c ON c.id = o.call_id WHERE o.id = $1',
      [offer],
    )
    return rows[0]!
  }

  /**
   * To each of their phones and browsers: on the live card where there's one, or else as an ordinary notification when
   * there are words to say. One the service says is gone is forgotten, and how it went is kept with the card.
   */
  private async tell(id: string, devices: readonly CardDevice[], what: Telling) {
    let sent = 0
    let problem: string | undefined
    /** The service failed for one of them, which another try may get past; a phone that has gone is not that. */
    let trouble = false
    const at = irishClock(this.now())
    for (const d of devices) {
      const open = d.crew ? (what.to ? `/f/me/sheet/${encodeURIComponent(what.to.call)}` : '/f/me') : what.to?.project ? `#jobs/${what.to.project}` : '#home'
      const shown = { id, face: what.face, open, until: what.liveUntil ?? what.until, at, ...(what.words ? { alert: what.words } : {}) }
      // Back on: the card that says it's off is changed where it's still up, and put up afresh where it has been taken down.
      const live = what.live === 'back' ? (await this.live.change(d, shown)) || (await this.live.start(d, shown)) : await this.live[what.live](d, shown)
      if (live) {
        sent++
        continue
      }
      if (!what.words) continue
      const r = await this.push.send(d, { ...what.words, open, group: `day-${id}`, channel: 'calls', until: what.until })
      if (r.ok) sent++
      else problem = r.problem
      if (serviceFailed(r)) trouble = true
      if (r.gone) await this.db.query('DELETE FROM push_devices WHERE token = $1', [d.token])
    }
    if (!what.words) return
    // None got it, and the service was why (ADR 0363): due again in five minutes, then a quarter of an hour, then each hour.
    const again = sent === 0 && trouble
    const { rows } = await this.db.query<{ tries: number }>(
      'UPDATE day_cards SET phones = $2, problem = $3, tries = tries + $4, retry_at = NULL WHERE id = $1 RETURNING tries',
      [id, sent, sent ? null : (problem ?? 'No phone or browser to send it to'), again ? 1 : 0],
    )
    if (again && rows[0])
      await this.db.query('UPDATE day_cards SET retry_at = $2 WHERE id = $1', [
        id,
        new Date(this.now().getTime() + RETRY_MS[Math.min(Number(rows[0].tries) - 1, RETRY_MS.length - 1)]!).toISOString(),
      ])
  }

  /**
   * An iPhone's own token for a card it has just put up (ADR 0346). Anything that changed before it came is put on the card
   * now. False for a card that's over: the app takes it down.
   */
  async handedBack(key: string, liveToken: string): Promise<boolean> {
    const found = await this.live.handedBack(key, liveToken)
    if (!found) return false
    const { rows } = await this.db.query<Kept & { arrived: string | null; state: string }>(
      `SELECT k.id, k.offer_id, k.person_id, to_char(k.day, 'YYYY-MM-DD') AS day, k.card, k.state, (SELECT t.arrived FROM site_times t WHERE t.id = k.id) AS arrived FROM day_cards k WHERE k.id = $1 AND k.state = 'up' AND k.changed_at > k.sent_at`,
      [found.card],
    )
    const kept = rows[0]
    const device = kept && (await cardDevicesOf(this.db, kept.person_id)).find((d) => d.token === found.token)
    if (kept && device)
      await this.tell(kept.id, [device], {
        live: 'change',
        face: dayCardFace(kept.card),
        until: dayCardEnds(kept.day, kept.card.call, kept.card.here),
        to: await this.openOf(kept.offer_id),
      })
    return true
  }

  /** "Send me a test": to these phones alone, as a call would come, live where it can be, gone in ten minutes. */
  async tryOut(devices: readonly PushDevice[]): Promise<{ sent: number; problem?: string }> {
    const now = this.now()
    const id = `test.${now.getTime()}`
    const rest: PushDevice[] = []
    let live = 0
    for (const d of devices) {
      if (
        await this.live.start(d, {
          id,
          face: dayCardFace(DAY_CARD_SAMPLE),
          open: '#notifications',
          until: now.getTime() + TEST_FOR_MS,
          at: irishClock(now),
          alert: dayCardWords(DAY_CARD_SAMPLE),
        })
      )
        live++
      else rest.push(d)
    }
    const { sent, problem } = await sendToPhones(this.db, this.push, rest, {
      ...dayCardWords(DAY_CARD_SAMPLE),
      open: '#notifications',
      group: 'test',
      channel: 'calls',
    })
    // So that it's taken down again.
    if (live) void this.kick()
    return { sent: sent + live, ...(sent + live === 0 && problem ? { problem } : {}) }
  }
}

/** What to tell someone's phones about a card. */
interface Telling {
  live: 'start' | 'change' | 'back'
  face: DayCardFace
  /** Without words there's no news in it: a live card is put right quietly, and nothing else is sent. */
  words?: { title: string; body: string }
  until: number
  /** When a live card is over, where that's sooner. */
  liveUntil?: number
  to?: { call: string; project: string | null }
}

const irishClock = (at: Date) => at.toLocaleTimeString('en-IE', { timeZone: 'Europe/Dublin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** The database gives a card's parts back in its own order. */
const sameOrder = (c: DayCard): DayCard => ({
  job: c.job,
  part: c.part,
  call: c.call,
  venue: c.venue,
  next: c.next,
  ...(c.pin ? { pin: c.pin } : {}),
  ...(c.here ? { here: c.here } : {}),
  ...(c.finish ? { finish: c.finish } : {}),
})
