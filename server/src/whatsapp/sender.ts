import {
  bookedTemplateValues,
  callTimeTemplateValues,
  ENDED_WORDS,
  followUpTemplateValues,
  jobOnHold,
  LIVE,
  notNeededTemplateValues,
  offerTemplateValues,
  STOPPED,
  WHATSAPP_BOOKED_TEMPLATE,
  WHATSAPP_CALL_TIME_TEMPLATE,
  WHATSAPP_CANCELLED_TEMPLATE,
  WHATSAPP_CONFIRMED_TEMPLATE,
  WHATSAPP_NOT_NEEDED_TEMPLATE,
  WHATSAPP_OFFER_TEMPLATE,
} from '@sh/shared'
import type { Db, Queryable } from '../db.ts'
import { emit, serverChange } from '../kernel.ts'
import { getCall, getOffer, getPerson } from '../crew/store.ts'
import { getProject } from '../projects/store.ts'
import { whatsappSetting } from '../office/store.ts'
import { WhatsAppRefused, type TemplateComponent } from './api.ts'
import { reachOf, type WhatsApp } from './whatsapp.ts'

/**
 * Sends what's queued for WhatsApp (ADR 0125). An offer queues its message in the same change that makes it, so it
 * goes only if the offer was made; this sends it just after, as soon as anything changes and once a minute besides,
 * so the office never waits on Meta and a message queued while Meta was away goes when it's back.
 *
 * An offer made by Offer waits OFFER_WAIT_SECONDS first, so the office can undo a wrong pick (ADR 0162): its messages
 * stay queued until then, and the server wakes this as the wait ends (OfferWaits).
 *
 * Each message is taken under a row lock that another server skips, so two servers never send the same one. One
 * whose offer is no longer open, whose person turned WhatsApp off or whose number isn't the one queued any more, or
 * that waited a day, isn't sent: it's marked failed with why, and the office's own way (the link, the Send panel) stands.
 *
 * Three kinds go (ADR 0125, HOLD): the offer, saying HOLD while the client hasn't said yes; the follow-up when that
 * job is confirmed a while later; and the word that a job they were asked for or booked on is cancelled or lost. And
 * three more tell them what happens next (ADR 0154): that they're booked, that their call time moved, and that they're
 * no longer needed and why. Each is written as things stand when it goes, so a call time that moved twice says the last.
 */

const EVERY_MS = 60_000
/** A message Meta couldn't take for a passing reason is tried this many times in all. */
const TRIES = 5
/** After a passing problem, a message waits this long before it's tried again. */
const AGAIN_MS = 50_000
/** Older than this, an offer's message would be news nobody wants: it isn't sent. */
const STALE_MS = 24 * 60 * 60_000
/** The kinds of message this version sends: the offer, and what follows it (ADR 0125, ADR 0154). */
const KINDS: readonly string[] = ['offer', 'confirmed', 'cancelled', 'booked', 'call-time', 'not-needed']

interface Queued {
  id: string
  offer_id: string | null
  project_id: string | null
  person_id: string
  kind: string
  to_number: string
  made_at: Date
  tries: number
}

/** Why a message didn't go while WhatsApp is on in the app and not set up on the server, as its offer's row says it. */
export const NOT_SET_UP = "WhatsApp isn't set up yet, so nothing went. See Admin › Connections."

export interface SenderOptions {
  log?: { warn: (o: object, msg: string) => void }
  report?: (err: unknown) => void
  now?: () => Date
  /** A message went, or won't: its offer's row says so on devices. */
  onSent?: () => void
}

export class WhatsAppSender {
  private timer: NodeJS.Timeout | undefined
  private started = false
  private running: Promise<void> | undefined
  private again = false
  private readonly now: () => Date

  constructor(
    private readonly db: Db,
    private readonly whatsapp: WhatsApp,
    private readonly options: SenderOptions = {}
  ) {
    this.now = options.now ?? (() => new Date())
  }

  start() {
    // Started whether or not WhatsApp is set up: with it not, what's queued is said not to have gone (notSetUp).
    if (this.started) return
    this.started = true
    void this.kick()
  }

  stop() {
    this.started = false
    clearTimeout(this.timer)
    this.timer = undefined
  }

  /** Something changed: send what's queued. A kick while sending goes round once more after, so nothing waits a minute. */
  kick(): Promise<void> {
    if (!this.whatsapp.configured) return this.notSetUp().then(() => this.later())
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = (async () => {
      do {
        this.again = false
        try {
          for (let done = await this.sendOne(); done; done = await this.sendOne()) await this.show(done.offerId)
        } catch (err) {
          this.options.log?.warn({ err: err instanceof Error ? err.message : String(err) }, 'WhatsApp messages could not be sent')
          this.options.report?.(err)
        }
      } while (this.again)
      await this.later()
    })().finally(() => (this.running = undefined))
    return this.running
  }

  /**
   * With a message still queued (waiting out its offer's undo, or to be tried again after a passing problem), it looks
   * again in a minute. With none, nothing wakes this but a change, so the database is left to sleep when nobody is working
   * (ADR 0008). Before, it ran every minute for ever, an update each time while WhatsApp wasn't even set up (audit of
   * 1 January 2027).
   */
  private async later() {
    clearTimeout(this.timer)
    this.timer = undefined
    if (!this.started) return
    const waiting = await this.db.query(`SELECT 1 FROM whatsapp_messages WHERE state = 'queued' LIMIT 1`).then(
      (r) => r.rows.length > 0,
      () => true
    )
    if (!waiting || !this.started) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.kick(), EVERY_MS)
    this.timer.unref()
  }

  /**
   * WhatsApp is switched on in the app but not set up on the server (audit of 22 December 2026, finding 32): nothing can
   * go, so a message queued is said not to have gone once its offer's wait is over, with why. Left queued it read "Going
   * on WhatsApp." for ever, which hid that nothing had reached the person and that ringing them was the way. Nothing is
   * sent later either: by the time it is set up, an old offer's message would be stale news.
   */
  private async notSetUp(): Promise<void> {
    try {
      const { rows } = await this.db.query<{ offer_id: string | null }>(
        `UPDATE whatsapp_messages w SET state = 'failed', problem = $1, tried_at = $2
          WHERE state = 'queued'
            AND NOT EXISTS (SELECT 1 FROM offers o WHERE o.id = w.offer_id AND o.goes_at > now())
            AND NOT EXISTS (SELECT 1 FROM job_stops s WHERE s.project_id = w.project_id AND s.goes_at > now())
        RETURNING offer_id`,
        [NOT_SET_UP, this.now()]
      )
      for (const offerId of new Set(rows.map((r) => r.offer_id))) await this.show(offerId)
    } catch (err) {
      this.options.log?.warn({ err: err instanceof Error ? err.message : String(err) }, 'WhatsApp messages could not be marked as not sent')
      this.options.report?.(err)
    }
  }

  /** The offer's row as it now is, for devices: "sent on WhatsApp", or not and why. */
  private async show(offerId: string | null) {
    if (!offerId) return
    await serverChange(this.db, undefined, async (ctx) => {
      const o = await getOffer(ctx.tx, offerId)
      if (o) await emit(ctx, 'offer', o.id, o)
    })
    this.options.onSent?.()
  }

  /**
   * Takes the oldest queued message and sends it, or says why not, answering its offer to show. False when there's
   * none left to take, or when Meta is away and the rest wait.
   */
  private async sendOne(): Promise<false | { offerId: string | null }> {
    return this.db.transaction(async (tx) => {
      const { rows } = await tx.query<Queued>(
        `SELECT id, offer_id, project_id, person_id, kind, to_number, made_at, tries FROM whatsapp_messages w
         WHERE state = 'queued' AND (tried_at IS NULL OR tried_at < $1)
           -- An offer still waiting, so it can be undone (ADR 0162), sends nothing yet.
           AND NOT EXISTS (SELECT 1 FROM offers o WHERE o.id = w.offer_id AND o.goes_at > now())
           -- Nor a job just stopped from Cancel this job, so it can be undone (ADR 0220).
           AND NOT EXISTS (SELECT 1 FROM job_stops s WHERE s.project_id = w.project_id AND s.goes_at > now())
         ORDER BY made_at LIMIT 1 FOR UPDATE OF w SKIP LOCKED`,
        [new Date(this.now().getTime() - AGAIN_MS)]
      )
      const m = rows[0]
      if (!m) return false
      const fail = (problem: string) => tx.query(`UPDATE whatsapp_messages SET state = 'failed', problem = $2, tries = tries + 1, tried_at = $3 WHERE id = $1`, [m.id, problem, this.now()])
      const ready = await this.ready(tx, m)
      if (typeof ready === 'string') {
        await fail(ready)
        return { offerId: m.offer_id }
      }
      try {
        const wamid = await this.whatsapp.api!.sendTemplate(m.to_number, ready.template, ready.components)
        await tx.query(`UPDATE whatsapp_messages SET state = 'sent', wamid = $2, sent_at = $3, problem = NULL, tries = tries + 1, tried_at = $3, hold = $4 WHERE id = $1`, [
          m.id,
          wamid,
          this.now(),
          ready.hold,
        ])
      } catch (err) {
        const why = err instanceof Error ? err.message : String(err)
        // Meta saying no to this message (a number not on WhatsApp, a template not approved) won't change by trying again; Meta away, or too many at once, will.
        const passing = !(err instanceof WhatsAppRefused) || err.status === 429 || err.status >= 500
        if (passing && m.tries + 1 < TRIES) await tx.query(`UPDATE whatsapp_messages SET problem = $2, tries = tries + 1, tried_at = $3 WHERE id = $1`, [m.id, why, this.now()])
        else await fail(why)
        // A passing problem leaves the rest for the next round, rather than trying each in turn against a Meta that's away.
        if (passing) return false
      }
      return { offerId: m.offer_id }
    })
  }

  /** The template, its blanks and buttons, or why it isn't to go after all. */
  private async ready(q: Queryable, m: Queued): Promise<{ template: string; components: TemplateComponent[]; hold: boolean } | string> {
    if (!this.whatsapp.api) return 'WhatsApp isn’t set up on the server.'
    if (this.now().getTime() - new Date(m.made_at).getTime() > STALE_MS) return 'It waited more than a day to go, so it wasn’t sent.'
    if (!KINDS.includes(m.kind) || !m.offer_id) return 'Not a kind of message this version sends.'
    const offer = await getOffer(q, m.offer_id)
    const call = offer && (await getCall(q, offer.callId))
    const person = offer && (await getPerson(q, offer.personId))
    if (!offer || !call || !person) return 'The offer is gone.'
    const job = call.projectId ? await getProject(q, call.projectId) : undefined
    if (person.archived) return 'They were archived before it went.'
    const to = reachOf(await whatsappSetting(q), person)
    if (!to) return 'WhatsApp was turned off, for them or for everyone, before it went.'
    if (to !== m.to_number) return 'Their mobile changed before it went.'
    // Their own page, from a "See the details" button: the template holds the address up to /f/, and the secret goes in here.
    const page = (index: string): TemplateComponent => ({ type: 'button', sub_type: 'url', index, parameters: [{ type: 'text', text: person.linkToken }] })
    const body = (values: string[]): TemplateComponent => ({ type: 'body', parameters: values.map((text) => ({ type: 'text', text })) })
    if (m.kind === 'confirmed') {
      if (job?.status !== 'confirmed') return 'The job was no longer confirmed, or was stopped, before it went.'
      if (!['offered', 'countered', 'accepted', 'confirmed'].includes(offer.status) || call.status !== 'open') return 'The offer was answered no or withdrawn before it went.'
      return { template: WHATSAPP_CONFIRMED_TEMPLATE, components: [body(followUpTemplateValues(person, call, offer.days)), page('0')], hold: false }
    }
    if (m.kind === 'cancelled') {
      if (!job || !STOPPED.includes(job.status)) return 'The job was started again before it went.'
      return { template: WHATSAPP_CANCELLED_TEMPLATE, components: [body(followUpTemplateValues(person, call, offer.days))], hold: false }
    }
    if (m.kind === 'booked') {
      if (offer.status !== 'confirmed' || call.status !== 'open') return 'They were released, or the call was cancelled, before it went.'
      if (job && job.status !== 'confirmed') return 'The job was no longer confirmed, or was stopped, before it went.'
      return { template: WHATSAPP_BOOKED_TEMPLATE, components: [body(bookedTemplateValues(person, call, offer.days)), page('0')], hold: false }
    }
    // Before the client says yes, the job leads with HOLD, as it did in their offer, while the day is still theirs to hold.
    const hold = jobOnHold(job?.status)
    if (m.kind === 'call-time') {
      if (!LIVE.includes(offer.status) || call.status !== 'open') return 'The offer ended, or the call was cancelled, before it went.'
      if (job && STOPPED.includes(job.status)) return 'The job was stopped before it went.'
      return { template: WHATSAPP_CALL_TIME_TEMPLATE, components: [body(callTimeTemplateValues(person, call, offer.days, hold)), page('0')], hold }
    }
    if (m.kind === 'not-needed') {
      if (offer.status !== 'filled' && offer.status !== 'cancelled') return 'The offer was still open when it went.'
      // Why, in the words their page uses: "filled by someone else", "withdrawn by the office".
      const why = ENDED_WORDS[offer.status === 'filled' ? 'filled' : 'withdrawn']
      return { template: WHATSAPP_NOT_NEEDED_TEMPLATE, components: [body(notNeededTemplateValues(person, call, offer.days, why.charAt(0).toLowerCase() + why.slice(1)))], hold: false }
    }
    if (offer.status !== 'offered' || call.status !== 'open') return 'The offer was answered or withdrawn before it went.'
    return {
      template: WHATSAPP_OFFER_TEMPLATE,
      components: [
        // At the rate the offer was made at, which may be their own (ADR 0167).
        body(offerTemplateValues(person, { ...call, dayRateCents: offer.dayRateCents }, hold)),
        { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: `yes:${offer.id}` }] },
        { type: 'button', sub_type: 'quick_reply', index: '1', parameters: [{ type: 'payload', payload: `no:${offer.id}` }] },
        page('2'),
      ],
      hold,
    }
  }
}
