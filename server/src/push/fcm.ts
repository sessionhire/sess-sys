import { createSign } from 'node:crypto'
import { dayCardText } from '@sh/shared'
import { secondsLeft, type Channel, type LiveCard, type PushMessage, type PushResult } from './service.ts'

/**
 * Google's push service, Firebase Cloud Messaging, for the Android app (ADR 0270): a notification to one phone, by the
 * token Firebase gave the app there. The server signs in to Google as the Firebase project's service account, whose key
 * (the JSON file Firebase gives) is kept only in the server's settings as FCM_SERVICE_ACCOUNT, the file's text or the
 * same in base64. It trades a signed note for an hour's access, then sends by Firebase's HTTP v1 API.
 *
 * Never logs a key or a token: only Google's reason.
 */

interface ServiceAccount {
  project_id: string
  client_email: string
  private_key: string
  token_uri?: string
}

/** The Android app's channel for these, made by the app before it asks (web/src/native.ts), so the phone's settings name it. */
export const ANDROID_CHANNEL = 'jobs'
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'
const TOKEN_URI = 'https://oauth2.googleapis.com/token'

export function fcmFromEnv(env: NodeJS.ProcessEnv = process.env): ServiceAccount | undefined {
  const raw = env.FCM_SERVICE_ACCOUNT?.trim()
  if (!raw) return undefined
  for (const text of [raw, Buffer.from(raw, 'base64').toString('utf8')]) {
    try {
      const a = JSON.parse(text) as Partial<ServiceAccount>
      if (a.project_id && a.client_email && a.private_key) return a as ServiceAccount
    } catch {
      // Not this way: try the other.
    }
  }
  return undefined
}

export class Fcm implements Channel {
  private access: { token: string; until: number } | undefined

  constructor(
    private readonly account: ServiceAccount | undefined,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  get configured(): boolean {
    return !!this.account
  }

  /** An hour's access from Google, kept until ten minutes before it ends. */
  private async accessToken(): Promise<string> {
    const now = Date.now()
    if (this.access && now < this.access.until) return this.access.token
    const a = this.account!
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
    const iat = Math.floor(now / 1000)
    const head = b64({ alg: 'RS256', typ: 'JWT' })
    const body = b64({ iss: a.client_email, scope: SCOPE, aud: a.token_uri ?? TOKEN_URI, iat, exp: iat + 3600 })
    const signer = createSign('RSA-SHA256')
    signer.update(`${head}.${body}`)
    const assertion = `${head}.${body}.${signer.sign(a.private_key.replace(/\\n/g, '\n')).toString('base64url')}`
    const res = await this.fetcher(a.token_uri ?? TOKEN_URI, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
      signal: AbortSignal.timeout(10_000),
    })
    const got = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string }
    if (!res.ok || !got.access_token) throw new Error(`Google refused the Firebase key: ${got.error_description ?? got.error ?? res.status}`)
    this.access = { token: got.access_token, until: now + Math.max(60, (got.expires_in ?? 3600) - 600) * 1000 }
    return this.access.token
  }

  async send(token: string, message: PushMessage): Promise<PushResult> {
    const tag = message.group?.slice(0, 64)
    return this.post({
      token,
      notification: { title: message.title, body: message.body },
      ...(message.open ? { data: { open: message.open } } : {}),
      android: {
        priority: 'high',
        ttl: `${secondsLeft(message)}s`,
        ...(tag ? { collapse_key: tag } : {}),
        notification: { channel_id: message.channel ?? ANDROID_CHANNEL, icon: 'ic_stat_notify', ...(tag ? { tag } : {}) },
      },
    })
  }

  /**
   * A live card (ADR 0346): only its words, which the app draws (CallCards.java), since Firebase's own notifications can't
   * be kept beside the clock. The app takes it down by itself once it's over.
   */
  live(token: string, card: LiveCard): Promise<PushResult> {
    if (card.event === 'end') return this.post({ token, data: { card: card.id, event: 'end' }, android: { priority: 'normal', ttl: '14400s' } })
    const { title, body } = dayCardText(card.face)
    return this.post({
      token,
      data: {
        card: card.id,
        event: card.event,
        title,
        body,
        short: card.face.short,
        state: card.face.state,
        to: card.face.to,
        open: card.open,
        until: String(card.until),
        alert: card.alert ? '1' : '',
      },
      // Asleep, a phone puts off a quiet one; the words of a call have to come.
      android: { priority: card.alert ? 'high' : 'normal', ttl: `${secondsLeft(card)}s` },
    })
  }

  private async post(message: { token: string } & Record<string, unknown>): Promise<PushResult> {
    if (!this.account) return { ok: false, problem: 'Google’s Firebase key isn’t set on the server.' }
    if (!/^[0-9A-Za-z:_-]{32,4096}$/.test(message.token)) return { ok: false, gone: true, problem: 'Not a token Firebase gives.' }
    let access: string
    try {
      access = await this.accessToken()
    } catch (err) {
      return { ok: false, problem: err instanceof Error ? err.message : String(err) }
    }
    try {
      const res = await this.fetcher(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(this.account.project_id)}/messages:send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
        body: JSON.stringify({ message }),
        signal: AbortSignal.timeout(10_000),
      })
      if (res.ok) return { ok: true }
      if (res.status === 401) this.access = undefined
      const got = (await res.json().catch(() => ({}))) as { error?: { status?: string; message?: string; details?: { errorCode?: string }[] } }
      const code = got.error?.details?.find((d) => d.errorCode)?.errorCode ?? got.error?.status ?? ''
      const gone = res.status === 404 || code === 'UNREGISTERED' || (code === 'INVALID_ARGUMENT' && /token/i.test(got.error?.message ?? ''))
      return { ok: false, gone, problem: `Google said ${res.status}${code ? ` (${code})` : ''}` }
    } catch (err) {
      return { ok: false, problem: err instanceof Error ? err.message : String(err) }
    }
  }
}
