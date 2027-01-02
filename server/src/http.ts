import { createHash } from 'node:crypto'
import { redact } from '@sh/shared'
import type { FastifyReply, FastifyRequest } from 'fastify'

/** PUBLIC_URL when set (behind Railway's proxy), otherwise what the request came in on. */
export function publicOrigin(req: FastifyRequest): string {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '')
  const proto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0] ?? req.protocol
  return `${proto}://${req.headers['x-forwarded-host'] ?? req.headers.host}`
}

/**
 * Whether a browser says a request came from a page that isn't this server's own (ADR 0358). A browser of the last few
 * years says so in Sec-Fetch-Site: the app's own pages are "same-origin", and an address typed or a bookmark is "none". An
 * older one names the page's address in Origin, or "null" from a page that gives no referrer, as our own pages ask. What
 * isn't a browser (a webhook, a printer, a script) sends neither, and is taken or not by what it carries.
 */
export function fromAnotherSite(req: FastifyRequest): boolean {
  const site = req.headers['sec-fetch-site']
  if (typeof site === 'string') return site !== 'same-origin' && site !== 'none'
  const origin = req.headers.origin
  if (!origin || origin === 'null' || origin === publicOrigin(req)) return false
  try {
    return new URL(origin).host !== (req.headers['x-forwarded-host'] ?? req.headers.host)
  } catch {
    return true
  }
}

/** Said to a change, or a live line, that came from another site's page. */
export const ANOTHER_SITE = "That came from a page that isn't Session Hire's, so nothing was changed. Open Session Hire and do it there."

/** The last part of /f/me: a freelancer's own page once they've signed in with a code (ADR 0312), in place of their link. No link is this short. */
export const OWN_PAGE_TOKEN = 'me'
/** Where a freelancer's page is, for the addresses written on it: their link, or /f/me when they came by signing in, so the link isn't shown. */
export const ownPagePath = (req: { signedInAs?: string | null }, linkToken: string) => `/f/${req.signedInAs ? OWN_PAGE_TOKEN : linkToken}`

/**
 * Where a request came from. Behind Railway's proxy the socket is the proxy's, and the proxy adds the address it was
 * reached from at the end of x-forwarded-for: that last one, since anything before it the sender could have written.
 */
export function clientAddress(req: FastifyRequest): string {
  const forwarded = req.headers['x-forwarded-for']
  const last = (Array.isArray(forwarded) ? forwarded.at(-1) : forwarded)?.split(',').at(-1)?.trim()
  return last || req.socket?.remoteAddress || 'unknown'
}

/**
 * How often one address may knock at each way in (ADR 0105): signing in with Google or the passcode, and connecting a
 * calendar or the operations mailbox. A minute's allowance, far more than people need (the whole office signing in at
 * once from the warehouse's one address is a few dozen), and few enough that nobody can hammer them. Everything else
 * already needs someone signed in, and is left alone: every phone in the warehouse shares one address.
 */
export const SIGN_IN_LIMIT = { max: 60, timeWindow: 60_000 }
export const CONNECT_LIMIT = { max: 20, timeWindow: 60_000 }
export const TOO_MANY = 'Too many tries from here just now. Wait a minute and try again.'
/** The same, with how long the wait really is: a limit counted over an hour isn't over in a minute. */
export const tooMany = (seconds: number) => {
  const minutes = Math.ceil(seconds / 60)
  return minutes <= 1 ? TOO_MANY : `Too many tries from here just now. Wait ${minutes >= 55 ? 'an hour' : `${minutes} minutes`} and try again.`
}

/**
 * A count by the address a request came from, kept by the route itself, for the two cases the limits above don't fit
 * (ADR 0388): a door a machine is let in by with a key, where only the wrong keys count, so the machine's own busy
 * minute is never turned away; and a form whose answer to one too many is the form again, as typed. In memory, as the
 * passcode's own count is: a restart forgets it, which costs a guesser more than it gives. Kept small: windows that are
 * over are dropped as new ones start, and past a few thousand addresses the oldest go first.
 */
export class Knocks {
  private readonly from = new Map<string, { since: number; count: number }>()
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now
  ) {}

  /** How many seconds this address must wait, or 0 while it may knock. */
  wait(address: string): number {
    const entry = this.from.get(address)
    if (!entry) return 0
    const left = entry.since + this.windowMs - this.now()
    if (left <= 0) {
      this.from.delete(address)
      return 0
    }
    return entry.count >= this.max ? Math.ceil(left / 1000) : 0
  }

  /** One fewer: a knock counted before it was known to be a right one. */
  back(address: string) {
    const entry = this.from.get(address)
    if (entry && entry.count > 0) entry.count--
  }

  /** One more from this address. */
  add(address: string) {
    const at = this.now()
    const entry = this.from.get(address)
    if (entry && entry.since + this.windowMs > at) {
      entry.count++
      return
    }
    this.from.delete(address)
    for (const [key, e] of this.from) {
      if (this.from.size < 5_000 && e.since + this.windowMs > at) break
      this.from.delete(key)
    }
    this.from.set(address, { since: at, count: 1 })
  }
}

/** Wrong keys one address may give at a keyed door in a minute before it is turned away unread for the rest of it. */
export const WRONG_KEYS = { max: 10, windowMs: 60_000 }

export function readCookie(req: FastifyRequest, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const eq = part.indexOf('=')
    if (eq > 0 && part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim())
      } catch {
        return undefined
      }
    }
  }
  return undefined
}

/**
 * Cookies here are always HttpOnly (page scripts never see them) and
 * SameSite=Lax, so another site can't make a browser send them with a
 * form post or a background request. Secure whenever the app is on https.
 */
export function setCookie(req: FastifyRequest, reply: FastifyReply, name: string, value: string, { maxAge, path = '/' }: { maxAge: number; path?: string }) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, `Max-Age=${maxAge}`, 'HttpOnly', 'SameSite=Lax']
  if (publicOrigin(req).startsWith('https:')) parts.push('Secure')
  reply.header('set-cookie', parts.join('; '))
}

export function clearCookie(req: FastifyRequest, reply: FastifyReply, name: string, path = '/') {
  setCookie(req, reply, name, '', { maxAge: 0, path })
}

/**
 * How a request is written in the server's log, which Railway keeps: the
 * method and the path. The code in a private link or feed address is
 * masked, anything else that looks like a secret or an email address is
 * taken out, and the query string is left off, as it can hold a Google
 * sign-in code (ADR 0012).
 */
export function requestForLog(req: { method?: string; url?: string }) {
  return { method: req.method, url: pathForLog(req.url ?? '') }
}

export function pathForLog(url: string): string {
  const path = url.split(/[?#]/)[0]!
  return redact(path.replace(/(^|\/)(f|v|cal|venue-feed)\/[^/]+/g, '$1$2/:token'))
}

/** A script's hash as a content security policy names it. */
export const scriptHash = (script: string) => `'sha256-${createHash('sha256').update(script, 'utf8').digest('base64')}'`

/**
 * WebAssembly may be compiled, which is what unpacks a compressed 3D model (ADR 0334). It runs code this server sent, as
 * any script here does: this is not `unsafe-eval`, and text still can't be turned into code.
 */
const UNPACKS = "'wasm-unsafe-eval'"

/**
 * The content security policy of the server's own pages (audit finding 24): freelancers' pages, call sheets,
 * timesheets, documents and staff's sign-in. A second line behind the escaping, which already holds: nothing loads but
 * the page itself, its own style, its face from this server and the scripts named here by hash, and a form posts only
 * back to this server. One that draws in 3D (`draws`, the venue for crew, ADR 0330) also loads this server's own script
 * files, and reads the pictures inside a model from blob: addresses only the page can make.
 */
export function pagePolicy(scripts: readonly string[], { draws = false } = {}): string {
  return [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    // IBM Plex Sans, from this server (crew/fonts.ts).
    "font-src 'self'",
    `script-src ${[...(draws ? ["'self'", UNPACKS] : []), ...scripts.map(scriptHash)].join(' ') || "'none'"}`,
    `img-src 'self' data:${draws ? ' blob:' : ''}`,
    // Inside the phone apps, a file of theirs fetched to hand to the phone (crew/in-app.ts, ADR 0315).
    `connect-src 'self'${draws ? ' blob:' : ''}`,
    // The worker that shows a freelancer's calls in their browser (crew/phone-page.ts, ADR 0345): this server's own file.
    "worker-src 'self'",
    "form-action 'self'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; ')
}

/**
 * Sentry's own ingest addresses, where the app on each device reports to (ADR 0005), whichever region the project is
 * in. Fixed rather than read from SENTRY_DSN, so a device told of a new project before the server's policy is can still
 * report; a DSN at any other address is added to them.
 */
const SENTRY_INGEST = ['https://*.ingest.sentry.io', 'https://*.ingest.de.sentry.io', 'https://*.ingest.us.sentry.io']

/** Zebra Browser Print's two addresses on this computer, plain and secure. */
const ZEBRA_BROWSER_PRINT = ['http://127.0.0.1:9100', 'https://127.0.0.1:9101']

/**
 * The app shell's content security policy (audit finding 24). What the app loads: its own files, the inline theme
 * script by hash, OpenStreetMap's tiles on the venue map (ADR 0057), images from data: and blob: addresses (labels'
 * codes, photos being added), blob: fetches of what the page itself holds (the pictures inside a venue's 3D model, ADR 0311),
 * its own service worker, and its error reports going to Sentry. Inline style attributes are
 * allowed, as React and Leaflet set them; nothing else inline. Google sign-in is a link to this server, which sends the
 * browser on, so it needs nothing here. Labels for the Zebra label printer go to Zebra Browser Print on the computer itself
 * (ADR 0178), which answers only there, on 127.0.0.1.
 */
export function appShellPolicy(scripts: readonly string[], dsn?: string): string {
  let reports = SENTRY_INGEST
  if (dsn) {
    try {
      const at = new URL(dsn)
      if (!/\.ingest\.(?:(?:de|us)\.)?sentry\.io$/.test(at.hostname)) reports = [...reports, at.origin]
    } catch {
      // A DSN that isn't an address is refused at start-up (monitoring.ts).
    }
  }
  return [
    "default-src 'self'",
    `script-src 'self' ${UNPACKS} ${scripts.map(scriptHash).join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://tile.openstreetmap.org",
    "media-src 'self' blob:",
    `connect-src 'self' blob: ${[...reports, ...ZEBRA_BROWSER_PRINT].join(' ')}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

/** The scripts written inline in a page, such as the app shell's theme script, exactly as a hash of each must match. */
export function inlineScripts(html: string): string[] {
  return [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
}
