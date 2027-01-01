import { GoogleError } from '../calendar/google.ts'
import { decodeEntities, joinLines, textOfHtml } from '../html-text.ts'

/**
 * The operations mailbox through Gmail's API: read for Claude (ADR 0098),
 * and sending a quote to the client from it (ADR 0101). The app asks
 * Google for those two things and nothing more, so it can't reply to,
 * delete or file anything there. Everything goes through `fetch`, so
 * tests can stand in a pretend Gmail.
 */

export const GMAIL_READ_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'
export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send'
/** What the app asks for when the mailbox is connected: reading is needed, sending is kept if it was allowed. */
export const GMAIL_SCOPES = [GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE] as const
const API = 'https://gmail.googleapis.com/gmail/v1/users/me'

/** One email as Claude is shown it. */
export interface Mail {
  id: string
  threadId: string
  from: string
  to: string
  cc: string
  subject: string
  /** When it was sent, as Gmail has it. */
  at: string
  text: string
  /** Sent to a list (a newsletter, a receipt): never read as an enquiry. */
  bulk: boolean
  /**
   * The names of the files attached, which nothing here reads (audit of 22 December 2026, small ones): said beside what
   * Claude made of the email, so a plot or a rider sent as a PDF isn't taken as read. Not the pictures in a signature.
   */
  files?: string[]
}

interface Part {
  mimeType?: string
  /** Gmail gives a part its file's name when it is an attachment; empty for the text itself. */
  filename?: string
  body?: { data?: string }
  parts?: Part[]
  headers?: { name: string; value: string }[]
}
interface Message {
  id: string
  threadId: string
  internalDate?: string
  payload?: Part
}

/** One message of a conversation as the quote watcher reads it (ADR 0172): its headers and Gmail's one-line preview, no body. */
export interface ThreadMessage {
  id: string
  labels: string[]
  at: Date
  from: string
  subject: string
  contentType: string
  /** The addresses a delivery report says it failed for (X-Failed-Recipients), when it says. */
  failed: string[]
  snippet: string
}

/** The header that carries an email's mark beside its Message-ID (ADR 0362), for a mailbox that gives it an id of its own. */
export const MARK_HEADER = 'X-Session-Hire-Mark'
/** How many of the newest sent emails are looked through for a mark. */
const SENT_LOOK = 25

/** Longer than this, an email is cut: the start of an enquiry says what's wanted. */
const MAIL_LENGTH = 6_000

export class Gmail {
  constructor(
    private readonly fetch: typeof globalThis.fetch = globalThis.fetch,
    private readonly api: string = API
  ) {}

  /**
   * The ids of mail that came after `after`, newest first: all of it, page after page, up to `most`. A caller that moves
   * `after` on as it reads (ADR 0364) is only ever given a long list after a long stop.
   */
  async since(token: string, after: Date, most = 200): Promise<{ id: string; threadId: string }[]> {
    const out: { id: string; threadId: string }[] = []
    let page: string | undefined
    do {
      const q = new URLSearchParams({ q: `after:${Math.floor(after.getTime() / 1000)}`, maxResults: '100' })
      if (page) q.set('pageToken', page)
      const r = await this.get<{ messages?: { id: string; threadId: string }[]; nextPageToken?: string }>(token, `/messages?${q}`)
      out.push(...(r.messages ?? []))
      page = r.nextPageToken
    } while (page && out.length < most)
    return out.slice(0, most)
  }

  /** When Gmail took an email in; undefined when it doesn't say. */
  async when(token: string, id: string): Promise<Date | undefined> {
    const r = await this.get<{ internalDate?: string }>(token, `/messages/${encodeURIComponent(id)}?format=minimal`)
    const at = Number(r.internalDate)
    return at > 0 ? new Date(at) : undefined
  }

  /** A whole thread, oldest first. */
  async thread(token: string, id: string): Promise<Mail[]> {
    const r = await this.get<{ messages?: Message[] }>(token, `/threads/${encodeURIComponent(id)}?format=full`)
    return (r.messages ?? []).map(mailOf)
  }

  /** A conversation's messages, oldest first, as headers and previews only (ADR 0172). */
  async threadHeads(token: string, id: string): Promise<ThreadMessage[]> {
    const q = new URLSearchParams({ format: 'metadata' })
    for (const h of ['From', 'Subject', 'Content-Type', 'X-Failed-Recipients']) q.append('metadataHeaders', h)
    const r = await this.get<{ messages?: (Message & { labelIds?: string[]; snippet?: string })[] }>(token, `/threads/${encodeURIComponent(id)}?${q}`)
    return (r.messages ?? []).map((m) => ({
      id: m.id,
      labels: m.labelIds ?? [],
      at: new Date(Number(m.internalDate ?? 0) || Date.now()),
      from: header(m.payload, 'from'),
      subject: header(m.payload, 'subject'),
      contentType: header(m.payload, 'content-type'),
      failed: header(m.payload, 'x-failed-recipients').split(',').map((a) => a.trim()).filter(Boolean),
      snippet: decodeEntities(m.snippet ?? ''),
    }))
  }

  /** A message's labels, as Gmail files it: SENT once it's in the account's Sent folder (ADR 0171). */
  async labels(token: string, id: string): Promise<string[]> {
    const r = await this.get<{ labelIds?: string[] }>(token, `/messages/${encodeURIComponent(id)}?format=minimal`)
    return r.labelIds ?? []
  }

  /**
   * The email that carries this mark of the app's own, if Gmail has it in Sent (ADR 0362): for a send whose answer never
   * came. Asked for by its Message-ID first; and, should Gmail have given it an id of its own, looked for among the newest
   * sent since `since` by the header that says the same. Nothing when it isn't there; trouble asking is thrown, since
   * "couldn't look" is not "isn't there".
   */
  async sentWith(token: string, mark: string, since: Date): Promise<{ id: string; threadId: string } | undefined> {
    const byId = await this.get<{ messages?: { id: string; threadId: string }[] }>(token, `/messages?${new URLSearchParams({ q: `rfc822msgid:${mark}`, maxResults: '1' })}`)
    if (byId.messages?.[0]) return byId.messages[0]
    const newest = await this.get<{ messages?: { id: string; threadId: string }[] }>(token, `/messages?${new URLSearchParams({ labelIds: 'SENT', maxResults: String(SENT_LOOK) })}`)
    const q = new URLSearchParams({ format: 'metadata' })
    for (const h of [MARK_HEADER, 'Message-ID']) q.append('metadataHeaders', h)
    for (const m of newest.messages ?? []) {
      const head = await this.get<Message>(token, `/messages/${encodeURIComponent(m.id)}?${q}`)
      // Newest first: one from before the send began ends the look (a minute's grace for two clocks).
      if (Number(head.internalDate ?? 0) < since.getTime() - 60_000) break
      if (header(head.payload, MARK_HEADER.toLowerCase()) === mark || header(head.payload, 'message-id') === `<${mark}>`) return m
    }
    return undefined
  }

  /**
   * Sends a whole message, as the bytes of an email with its headers and parts (ADR 0101), from the connected account;
   * Gmail keeps it in the account's Sent. Says what Gmail called it and its thread.
   */
  async send(token: string, raw: Buffer): Promise<{ id: string; threadId: string }> {
    let res: Response
    try {
      res = await this.fetch(`${this.api}/messages/send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ raw: raw.toString('base64url') }),
        signal: AbortSignal.timeout(30_000),
      })
    } catch (err) {
      // Never reached, nothing was handed over; reached and then silent, it may have been (ADR 0362).
      throw new GoogleError('busy', 0, neverReached(err) ? 'unreachable' : 'unanswered', neverReached(err) ? "Couldn't reach Gmail" : "Gmail didn't answer")
    }
    if (res.ok) return (await res.json()) as { id: string; threadId: string }
    throw answered(res.status)
  }

  private async get<T>(token: string, path: string): Promise<T> {
    let res: Response
    try {
      res = await this.fetch(`${this.api}${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) })
    } catch {
      throw new GoogleError('busy', 0, 'unreachable', "Couldn't reach Gmail")
    }
    if (res.ok) return (await res.json()) as T
    throw answered(res.status)
  }
}

/** The ways a connection fails before anything is sent down it: no such host, refused, no route, never opened. */
const NEVER_REACHED = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT'])
const neverReached = (err: unknown) => NEVER_REACHED.has(String((err as { cause?: { code?: unknown } } | undefined)?.cause?.code ?? ''))

/** Gmail's answer as the app's own kinds of trouble: a key gone stale, too busy, not allowed, nothing there. */
const answered = (status: number) =>
  new GoogleError(status === 401 ? 'expired' : status === 429 || status >= 500 ? 'busy' : status === 403 ? 'access' : status === 404 ? 'gone' : 'refused', status, '', `Gmail answered ${status}`)

const header = (p: Part | undefined, name: string) => p?.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? ''
const decode = (data: string) => Buffer.from(data, 'base64url').toString('utf8')

function mailOf(m: Message): Mail {
  const p = m.payload
  return {
    id: m.id,
    threadId: m.threadId,
    from: header(p, 'from'),
    to: header(p, 'to'),
    cc: header(p, 'cc'),
    subject: header(p, 'subject'),
    at: new Date(Number(m.internalDate ?? 0) || Date.now()).toISOString(),
    text: withoutQuoted(bodyOf(p)).slice(0, MAIL_LENGTH),
    bulk: !!header(p, 'list-unsubscribe') || /^(bulk|list|junk)$/i.test(header(p, 'precedence').trim()),
    files: filesOf(p),
  }
}

/** The most file names kept for one email, and the longest. */
const MOST_FILES = 10
const FILE_NAME_LENGTH = 80

/** The files attached to an email, by name: every part with one, but for pictures set into the text (a signature's logo). */
export function filesOf(p: Part | undefined): string[] {
  const out: string[] = []
  const walk = (at: Part | undefined) => {
    if (!at) return
    const name = at.filename?.trim()
    const inText = !!at.mimeType?.startsWith('image/') && (at.headers ?? []).some((h) => h.name.toLowerCase() === 'content-id')
    if (name && !inText) out.push(name.slice(0, FILE_NAME_LENGTH))
    for (const c of at.parts ?? []) walk(c)
  }
  walk(p)
  return [...new Set(out)].slice(0, MOST_FILES)
}

/** The plain text of an email: its text part, or its HTML part as text. */
export function bodyOf(p: Part | undefined): string {
  const found = (type: string, at: Part | undefined): string | undefined => {
    if (!at) return undefined
    if (at.mimeType === type && at.body?.data) return decode(at.body.data)
    for (const c of at.parts ?? []) {
      const t = found(type, c)
      if (t !== undefined) return t
    }
    return undefined
  }
  const plain = found('text/plain', p)
  if (plain !== undefined) return plain.replace(/\r\n/g, '\n').trim()
  const html = found('text/html', p)
  return html === undefined ? '' : textOfEmail(html)
}

/** Tags that end a line: br where it stands, the rest where they close. */
const LINE_ENDS = new Set(['p', 'div', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'])

/** The text of an HTML email, read tag by tag (html-text.ts). The result is only ever shown as text, never as HTML. */
function textOfEmail(html: string): string {
  const text = textOfHtml(html, (name, closing) => ((name === 'br' && !closing) || (closing && LINE_ENDS.has(name)) ? '\n' : ''))
  return joinLines(decodeEntities(text).split('\n').map((l) => l.replace(/[ \t]+/g, ' ')))
}

/** An email without the earlier ones quoted under it, which the thread has already: "On … wrote:" and the lines starting ">". */
export function withoutQuoted(text: string): string {
  const lines = text.split('\n')
  const cut = lines.findIndex((l, i) => /^On .+wrote:\s*$/.test(l.trim()) || (/^On .+/.test(l.trim()) && /wrote:\s*$/.test(lines[i + 1] ?? '')) || /^-{2,}\s*Original Message\s*-{2,}$/i.test(l.trim()) || /^From: .+/.test(l) && /^(Sent|Date): /.test(lines[i + 1] ?? ''))
  return (cut >= 0 ? lines.slice(0, cut) : lines)
    .filter((l) => !l.startsWith('>'))
    .join('\n')
    .trim()
}
