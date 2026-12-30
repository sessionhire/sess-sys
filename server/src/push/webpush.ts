import { createECDH, createCipheriv, createPrivateKey, createSign, generateKeyPairSync, hkdfSync, randomBytes } from 'node:crypto'
import type { Queryable } from '../db.ts'
import { secondsLeft, type Channel, type PushDevice, type PushMessage, type PushResult } from './service.ts'

/**
 * The web's own push, for the app open in a browser (ADR 0270): a notification to one browser, by the address its
 * browser's push service gave it, written so only that browser can read it (RFC 8291, aes128gcm) and signed with the
 * server's own key (VAPID, RFC 8292). Nothing for the office to set up: the server makes its key the first time anyone
 * turns these on in a browser, and keeps it in the database (`push_keys`), out of the spreadsheet export.
 *
 * Sends only to the push services browsers use, so a browser's address can't point the server anywhere else.
 */

const ID = 'vapid'

function newKey() {
  const key = createECDH('prime256v1')
  key.generateKeys()
  return key
}

/** The push services of Chrome and Edge's Android and desktop, Firefox, Safari and Windows: nowhere else. */
export function isPushAddress(endpoint: string): boolean {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || endpoint.length > 2048) return false
  const host = url.hostname.toLowerCase()
  return (
    host === 'fcm.googleapis.com' ||
    host === 'android.googleapis.com' ||
    host === 'updates.push.services.mozilla.com' ||
    host === 'web.push.apple.com' ||
    host.endsWith('.push.apple.com') ||
    host.endsWith('.notify.windows.com')
  )
}

const B64URL = /^[A-Za-z0-9_-]+={0,2}$/

/** A browser's keys, as its subscription gives them: a P-256 public key and a 16-byte secret. */
export function browserKeys(keys: unknown): { p256dh: string; auth: string } | undefined {
  if (!keys || typeof keys !== 'object') return undefined
  const { p256dh, auth } = keys as { p256dh?: unknown; auth?: unknown }
  if (typeof p256dh !== 'string' || typeof auth !== 'string' || !B64URL.test(p256dh) || !B64URL.test(auth)) return undefined
  if (Buffer.from(p256dh, 'base64url').length !== 65 || Buffer.from(auth, 'base64url').length !== 16) return undefined
  return { p256dh, auth }
}

/**
 * The message, written for one browser (RFC 8291): a key made for this message alone meets the browser's, and with its
 * secret gives the key and nonce the message is sealed with. One record, so the record size only needs to hold it.
 */
export function encrypt(payload: Buffer, keys: { p256dh: string; auth: string }, salt = randomBytes(16), mine = newKey()): Buffer {
  const theirs = Buffer.from(keys.p256dh, 'base64url')
  const secret = Buffer.from(keys.auth, 'base64url')
  const myPublic = mine.getPublicKey()
  const shared = mine.computeSecret(theirs)
  const ikm = Buffer.from(hkdfSync('sha256', shared, secret, Buffer.concat([Buffer.from('WebPush: info\0'), theirs, myPublic]), 32))
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16))
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12))
  const cipher = createCipheriv('aes-128-gcm', cek, nonce)
  const sealed = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()])
  const head = Buffer.alloc(21)
  salt.copy(head, 0)
  head.writeUInt32BE(4096, 16)
  head.writeUInt8(myPublic.length, 20)
  return Buffer.concat([head, myPublic, sealed])
}

interface Keys {
  /** The public key, raw and base64url, as a browser asks for it. */
  publicKey: string
  privatePem: string
}

function makeKeys(): Keys {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string }
  const raw = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')])
  return { publicKey: raw.toString('base64url'), privatePem: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString() }
}

export class WebPush implements Channel {
  private keys: Keys | undefined

  constructor(
    private readonly db: Queryable,
    /** Who the push services may write to about these: the server's own address. */
    private readonly subject: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  /** Configured once the server has its key: from the first time someone turns these on in a browser. */
  get configured(): boolean {
    return !!this.keys
  }

  /** The key, if made: read once as the server starts. */
  async load(): Promise<void> {
    const { rows } = await this.db.query<{ public_key: string; private_key: string }>('SELECT public_key, private_key FROM push_keys WHERE id = $1', [ID])
    if (rows[0]) this.keys = { publicKey: rows[0].public_key, privatePem: rows[0].private_key }
  }

  /** The public key a browser subscribes with, made the first time it's asked for. Two servers asking at once keep the first. */
  async publicKey(): Promise<string> {
    if (this.keys) return this.keys.publicKey
    const made = makeKeys()
    await this.db.query('INSERT INTO push_keys (id, public_key, private_key) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING', [ID, made.publicKey, made.privatePem])
    await this.load()
    return this.keys!.publicKey
  }

  private vapid(endpoint: string): string {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
    const head = b64({ typ: 'JWT', alg: 'ES256' })
    const body = b64({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: this.subject })
    const signer = createSign('SHA256')
    signer.update(`${head}.${body}`)
    const sig = signer.sign({ key: createPrivateKey(this.keys!.privatePem), dsaEncoding: 'ieee-p1363' }).toString('base64url')
    return `vapid t=${head}.${body}.${sig}, k=${this.keys!.publicKey}`
  }

  async send(endpoint: string, message: PushMessage, given?: PushDevice['keys']): Promise<PushResult> {
    if (!this.keys) return { ok: false, problem: 'This server can’t send to browsers yet.' }
    const keys = browserKeys(given)
    if (!keys || !isPushAddress(endpoint)) return { ok: false, gone: true, problem: 'Not a browser’s push address.' }
    const payload = Buffer.from(JSON.stringify({ title: message.title, body: message.body, open: message.open, group: message.group }))
    try {
      const res = await this.fetcher(endpoint, {
        method: 'POST',
        headers: {
          authorization: this.vapid(endpoint),
          'content-encoding': 'aes128gcm',
          'content-type': 'application/octet-stream',
          ttl: String(secondsLeft(message)),
          urgency: 'high',
          // A later one for the same job replaces this, if it hasn't gone yet: the service's word for it is at most 32 letters.
          ...(message.group ? { topic: message.group.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) } : {}),
        },
        body: new Uint8Array(encrypt(payload, keys)),
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      })
      if (res.ok) return { ok: true }
      return { ok: false, gone: res.status === 404 || res.status === 410, problem: `The browser’s push service said ${res.status}` }
    } catch (err) {
      return { ok: false, problem: err instanceof Error ? err.message : String(err) }
    }
  }
}
