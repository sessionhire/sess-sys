import { createHash, randomBytes, scrypt, scryptSync, timingSafeEqual, X509Certificate } from 'node:crypto'
import { promisify } from 'node:util'
import { connect, rootCertificates, type DetailedPeerCertificate, type PeerCertificate } from 'node:tls'
import { printerOutputCommands, WEBLINK_PATH, WEBLINK_USER, type PrinterOutput } from '@sh/shared'

/**
 * The setup file for the label printer (ADR 0191): what the printer is sent once, by
 * Zebra Browser Print, Zebra's own tools or a USB stick, so that it connects
 * to the app. Commands in the printer's own language, a line each:
 *
 * 1. turn WebLink off a moment (`location` empty), since the password can
 *    only be changed while it is;
 * 2. forget any password it had for the app's address and add the new one
 *    (`authentication.add`, "server user password"): the app asks for it
 *    with an HTTP 401 and the printer answers;
 * 3. say where to connect (`location`), from the app's own address, so a
 *    new address means a new file, never a code change;
 * 4. try again every 10 seconds when the connection drops, and keep the
 *    last 100 lines of its WebLink log, for when it won't connect;
 * 5. print with ribbon (thermal transfer), which the labels need; bring labels
 *    out as Admin chose (torn off, or peeled one at a time by the dispenser,
 *    with the darkness and speed if they were set); and set
 *    its clock to now: it checks the app's certificate against its clock,
 *    and a printer with no screen (the ZD421) has nowhere to set either;
 * 6. the certificate authority the app's certificate comes from, as
 *    WEBLINK1_CA.NRD on its E: drive (`~DY`), which Link-OS 5.2 and later
 *    trusts for WebLink connection 1; and
 * 7. restart, which WebLink settings need before they take.
 *
 * The password is made here and kept only as a hash: a lost file means a
 * new one, which stops the old password working.
 */

/** A new password: 24 random bytes, written with letters and digits only, since the printer splits the entry at spaces. */
export const newSecret = () => randomBytes(24).toString('base64url')

/**
 * The password as it's kept: scrypt, with a salt of its own, "scrypt:salt:hash" in hex. The password is 24 random
 * bytes, far past guessing, so this is belt and braces; it costs a few milliseconds a connection, and the printer
 * connects a few times a minute at most.
 */
export function hashSecret(secret: string): string {
  const salt = randomBytes(16)
  return ['scrypt', salt.toString('hex'), scryptSync(secret, salt, 32).toString('hex')].join(':')
}

/**
 * The password last found right for each kept hash, as a plain digest. The kept hash is slow on purpose, which suits a
 * password a person chose and not a door a machine knocks at every few seconds: the password here is 32 random bytes
 * the app made, so once it has been seen right, a plain digest compared in constant time says as much, at once.
 */
const foundRight = new Map<string, Buffer>()
const slowHash = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>

/**
 * Whether the password given is the one whose hash is kept, compared in constant time. The slow sum is done off the
 * server's one thread, and only until the right password has been seen once (ADR 0388).
 */
export async function secretMatches(given: string, kept: string | null | undefined): Promise<boolean> {
  const [kind, salt, hash] = (kept ?? '').split(':')
  if (!kept || kind !== 'scrypt' || !salt || !hash) return false
  const digest = createHash('sha256').update(given, 'utf8').digest()
  const right = foundRight.get(kept)
  if (right) return timingSafeEqual(digest, right)
  const a = await slowHash(given, Buffer.from(salt, 'hex'), 32)
  const b = Buffer.from(hash, 'hex')
  const ok = a.length === b.length && timingSafeEqual(a, b)
  if (ok) {
    // One for the printer and one for the relay, and a new one each time either is paired again.
    if (foundRight.size >= 8) foundRight.clear()
    foundRight.set(kept, digest)
  }
  return ok
}

/** The password from a request's basic sign-in, "Basic base64(user:password)", whatever the user name. */
export function basicPassword(header: string | string[] | undefined): string | undefined {
  if (typeof header !== 'string') return undefined
  const [scheme, value = ''] = header.trim().split(/\s+/, 2)
  if (scheme?.toLowerCase() !== 'basic') return undefined
  const decoded = Buffer.from(value, 'base64').toString('utf8')
  const colon = decoded.indexOf(':')
  return colon >= 0 ? decoded.slice(colon + 1) : undefined
}

/** A setting, as the printer reads it: `! U1 setvar "name" "value"` and a carriage return and line feed. */
const setvar = (name: string, value: string) => `! U1 setvar "${name}" "${value}"\r\n`

/** The date and time in Ireland as the printer's clock takes them: "mm-dd-yyyy" and "hh:mm:ss". */
export function printerClock(now: Date): { date: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Dublin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  )
  return { date: `${parts.month}-${parts.day}-${parts.year}`, time: `${parts.hour}:${parts.minute}:${parts.second}` }
}

export interface SetupParts {
  /** The app's own address, such as https://server.letissier.ie. */
  origin: string
  secret: string
  /** The certificate authority's certificate, in PEM, if found. */
  ca?: string
  /** When the file is made: the printer's clock is set to it. */
  now?: Date
  /** How labels come out, as Admin chose: torn off unless said. */
  output?: PrinterOutput
}

/** Where the printer connects: the app's address and the WebLink path. */
export const weblinkAddress = (origin: string) => `${origin.replace(/\/$/, '')}${WEBLINK_PATH}`

export function setupFile({ origin, secret, ca, now = new Date(), output = { mode: 'tear' } }: SetupParts): string {
  const host = new URL(origin).hostname
  let out = ''
  out += setvar('weblink.ip.conn1.location', '')
  out += setvar('weblink.ip.conn1.authentication.remove', host)
  out += setvar('weblink.ip.conn1.authentication.add', `${host} ${WEBLINK_USER} ${secret}`)
  out += setvar('weblink.ip.conn1.retry_interval', '10')
  out += setvar('weblink.logging.max_entries', '100')
  out += setvar('weblink.ip.conn1.location', weblinkAddress(origin))
  out += setvar('ezpl.print_method', 'thermal trans')
  out += printerOutputCommands(output)
  const clock = printerClock(now)
  out += setvar('rtc.date', clock.date)
  out += setvar('rtc.time', clock.time)
  if (ca) out += caDownload(ca)
  out += '! U1 do "device.reset" ""\r\n'
  return out
}

/** The certificate as a file on the printer's E: drive, WEBLINK1_CA.NRD, by `~DY` with its length in bytes. */
export function caDownload(pem: string): string {
  const body = pem.trim().replace(/\r?\n/g, '\n') + '\n'
  return `~DYE:WEBLINK1_CA,B,NRD,${Buffer.byteLength(body, 'utf8')},,${body}`
}

/**
 * The root certificate authority behind the app's own address, as the
 * printer must trust it: the chain the address presents, followed up to its
 * top and matched against the roots Node itself trusts. Asked of the address
 * from outside, so it's what Railway (or whoever serves the address) shows,
 * whichever authority that is, and a new address finds its own.
 */
export async function findRootCa(origin: string, waitMs = 8_000): Promise<{ pem: string; name: string } | { problem: string }> {
  const url = new URL(origin)
  if (url.protocol !== 'https:') return { problem: `The app's address, ${origin}, isn't https, and the printer only connects securely.` }
  const chain = await new Promise<DetailedPeerCertificate | Error>((resolve) => {
    const socket = connect({ host: url.hostname, port: Number(url.port) || 443, servername: url.hostname, timeout: waitMs }, () => {
      const cert = socket.getPeerCertificate(true)
      socket.end()
      resolve(cert)
    })
    socket.on('timeout', () => {
      socket.destroy()
      resolve(new Error('no answer'))
    })
    socket.on('error', (err) => resolve(err))
  })
  if (chain instanceof Error || !chain.raw) return { problem: `Couldn't read the certificate at ${url.hostname} (${chain instanceof Error ? chain.message : 'none given'}).` }
  // Up the chain to the last one given, stopping where a certificate is its own issuer.
  let top: PeerCertificate | DetailedPeerCertificate = chain
  const seen = new Set<string>()
  while ('issuerCertificate' in top && top.issuerCertificate && top.issuerCertificate !== top && !seen.has(top.fingerprint256)) {
    seen.add(top.fingerprint256)
    top = top.issuerCertificate
  }
  return rootFor(new X509Certificate(top.raw))
}

/** The trusted root that is, or signed, this certificate. */
export function rootFor(top: X509Certificate, roots: readonly string[] = rootCertificates): { pem: string; name: string } | { problem: string } {
  const nameOf = (c: X509Certificate) => /CN=([^\n]+)/.exec(c.subject)?.[1] ?? c.subject
  if (top.subject === top.issuer && roots.some((r) => new X509Certificate(r).fingerprint256 === top.fingerprint256)) return { pem: top.toString(), name: nameOf(top) }
  for (const pem of roots) {
    const root = new X509Certificate(pem)
    if (root.subject === top.issuer && top.checkIssued(root)) return { pem: root.toString(), name: nameOf(root) }
  }
  return { problem: `The certificate's authority (${top.issuer.replace(/\n/g, ', ')}) isn't one Node trusts, so the app can't tell the printer which to trust.` }
}
