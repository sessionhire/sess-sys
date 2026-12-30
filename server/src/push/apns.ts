import { createSign } from 'node:crypto'
import { connect, constants, type ClientHttp2Session } from 'node:http2'

/**
 * Apple's push service (APNs), for the iPhone app (ADR 0267): a notification to one phone, by the token Apple gave the
 * app there. Signed with the company's push key, a .p8 made once in the Apple Developer account and kept only in the
 * server's settings (APNS_KEY_ID, APNS_KEY_P8, with the team's ID, APNS_TEAM_ID or the app's own team). TestFlight and
 * App Store builds take the production service; APNS_HOST points at Apple's sandbox for a build from Xcode.
 *
 * Never logs a key or a token: only Apple's reason.
 */

import { secondsLeft, type Channel, type LiveCard, type PushMessage, type PushResult } from './service.ts'

const TOPIC = 'com.sessionhire.app'
/** The app's team in the Apple Developer account (ADR 0259). */
const TEAM_ID = 'URPQ9675K6'
/** Apple wants a new signed token at most every hour and at least every 20 minutes. */
const TOKEN_FOR_MS = 40 * 60_000

export interface ApnsOptions {
  keyId?: string
  key?: string
  teamId?: string
  host?: string
}

export function apnsFromEnv(env: NodeJS.ProcessEnv = process.env): ApnsOptions {
  return {
    keyId: env.APNS_KEY_ID?.trim(),
    key: env.APNS_KEY_P8,
    teamId: env.APNS_TEAM_ID?.trim() || TEAM_ID,
    host: env.APNS_HOST?.trim() || 'api.push.apple.com',
  }
}

/** What Apple is sent for a live card. Seconds, not Apple's own dates, inside the state: the app reads them as it finds them. */
export function liveActivity(card: LiveCard, now: number) {
  if (card.event === 'end') return { aps: { timestamp: now, event: 'end', 'dismissal-date': now } }
  const until = Math.floor(card.until / 1000)
  return {
    aps: {
      timestamp: now,
      event: card.event,
      'content-state': { ...card.face, at: card.at, open: card.open, until },
      ...(card.event === 'start' ? { 'attributes-type': 'CallCardAttributes', attributes: { id: card.id, key: card.key ?? '' }, 'input-push-token': 1 } : {}),
      'stale-date': until,
      ...(card.alert ? { alert: { ...card.alert, sound: 'default' } } : {}),
    },
  }
}

export class Apns implements Channel {
  private session: ClientHttp2Session | undefined
  private signed: { jwt: string; at: number } | undefined

  constructor(private readonly options: ApnsOptions) {}

  get configured(): boolean {
    return !!(this.options.keyId && this.options.key)
  }

  private jwt(): string {
    const now = Date.now()
    if (this.signed && now - this.signed.at < TOKEN_FOR_MS) return this.signed.jwt
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
    const head = b64({ alg: 'ES256', kid: this.options.keyId })
    const body = b64({ iss: this.options.teamId ?? TEAM_ID, iat: Math.floor(now / 1000) })
    const signer = createSign('SHA256')
    signer.update(`${head}.${body}`)
    const sig = signer.sign({ key: this.options.key!.replace(/\\n/g, '\n'), dsaEncoding: 'ieee-p1363' }).toString('base64url')
    this.signed = { jwt: `${head}.${body}.${sig}`, at: now }
    return this.signed.jwt
  }

  private open(): ClientHttp2Session {
    if (this.session && !this.session.closed && !this.session.destroyed) return this.session
    const session = connect(`https://${this.options.host ?? 'api.push.apple.com'}`)
    session.on('error', () => session.destroy())
    session.on('goaway', () => session.close())
    // Not kept open for its own sake: a quiet server lets it go.
    session.setTimeout(5 * 60_000, () => session.close())
    session.unref()
    this.session = session
    return session
  }

  async send(token: string, message: PushMessage): Promise<PushResult> {
    const payload = JSON.stringify({
      aps: { alert: { title: message.title, body: message.body }, sound: 'default', ...(message.group ? { 'thread-id': message.group } : {}) },
      ...(message.open ? { open: message.open } : {}),
    })
    return this.post(token, payload, {
      'apns-topic': TOPIC,
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'apns-expiration': String(Math.floor(Date.now() / 1000) + secondsLeft(message)),
      ...(message.group ? { 'apns-collapse-id': message.group.slice(0, 64) } : {}),
    })
  }

  /**
   * A live card (ADR 0346), Apple's Live Activity. Started by the token the phone gives for starting one, then changed and
   * ended by the token of that card. The names under "attributes" and "content-state" are CallCardAttributes.swift's.
   */
  async live(token: string, card: LiveCard): Promise<PushResult> {
    const now = Math.floor(Date.now() / 1000)
    const loud = card.event !== 'end' && !!card.alert
    return this.post(token, JSON.stringify(liveActivity(card, now)), {
      'apns-topic': `${TOPIC}.push-type.liveactivity`,
      'apns-push-type': 'liveactivity',
      // Apple counts the loud ones against the app, so a quiet change goes as a quiet one.
      'apns-priority': loud ? '10' : '5',
      'apns-expiration': String(now + (card.event === 'end' ? 4 * 3600 : secondsLeft(card))),
    })
  }

  private post(token: string, payload: string, headers: Record<string, string>): Promise<PushResult> {
    if (!this.configured) return Promise.resolve({ ok: false, problem: 'Apple’s push key isn’t set on the server.' })
    if (!/^[0-9a-f]{32,400}$/i.test(token)) return Promise.resolve({ ok: false, gone: true, problem: 'Not a token Apple gives.' })
    return new Promise<PushResult>((resolve) => {
      let req
      try {
        req = this.open().request({
          [constants.HTTP2_HEADER_METHOD]: 'POST',
          [constants.HTTP2_HEADER_PATH]: `/3/device/${token}`,
          authorization: `bearer ${this.jwt()}`,
          ...headers,
        })
      } catch (err) {
        return resolve({ ok: false, problem: err instanceof Error ? err.message : String(err) })
      }
      let status = 0
      let text = ''
      req.setTimeout(10_000, () => req.close(constants.NGHTTP2_CANCEL))
      req.on('response', (h) => (status = Number(h[constants.HTTP2_HEADER_STATUS])))
      req.setEncoding('utf8')
      req.on('data', (d: string) => (text += d))
      req.on('error', (err) => resolve({ ok: false, problem: err.message }))
      req.on('close', () => {
        if (status === 200) return resolve({ ok: true })
        let reason = ''
        try {
          reason = (JSON.parse(text) as { reason?: string }).reason ?? ''
        } catch {
          // No body: the status says it.
        }
        const gone =
          status === 410 || reason === 'BadDeviceToken' || reason === 'Unregistered' || reason === 'ExpiredToken' || reason === 'DeviceTokenNotForTopic'
        resolve({ ok: false, gone, problem: `Apple said ${status || 'nothing'}${reason ? ` (${reason})` : ''}` })
      })
      req.end(payload)
    })
  }

  close() {
    this.session?.close()
  }
}
