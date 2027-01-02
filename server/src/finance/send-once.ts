import { randomBytes } from 'node:crypto'
import { SEND_UNSURE } from '@sh/shared'
import type { Gmail } from '../assistant/gmail.ts'
import { GoogleError } from '../calendar/google.ts'
import type { Db, Queryable } from '../db.ts'

/**
 * An email goes once, and the app says only what it knows about it (ADR 0362).
 *
 * Gmail can take an email and then not say so: the answer is slow, the line drops, or its own servers have trouble after
 * the hand-over. So a send ends one of three ways, not two: Gmail has it, Gmail turned it down before taking it, or it
 * can't be told. Each email carries a mark of the app's own, as its Message-ID and in a header beside it, so the app can
 * look for it in the mailbox's Sent folder itself: straight after an unanswered send, a minute later, and before another
 * email goes for the same thing. "Nothing was sent" is said only of a refusal.
 */

/** A new mark for one email: its Message-ID without the brackets, at the sending account's own domain. */
export const newMark = (account: string) => `sh.${randomBytes(16).toString('hex')}@${(account.split('@')[1] ?? '').toLowerCase().replace(/[^a-z0-9.-]/g, '') || 'sessionhire.com'}`

/**
 * Whether Gmail may have the email after a send ended in this: it was reached and never answered, or had trouble of its
 * own once handed it. A refusal (not allowed, turned down, too many at once) is a no, and so is a line that never opened.
 */
export const mayHaveGone = (err: unknown) => !(err instanceof GoogleError) || (err.status === 0 ? err.reason !== 'unreachable' : err.status >= 500)

export type HandedOver = { went: 'yes'; id: string; threadId: string } | { went: 'no' | 'unsure'; err: unknown }

/** The waits before each look in Sent after an unanswered send: Gmail files what it took within seconds. */
export const LOOKS_MS = [0, 2_000, 5_000]

/** Hands Gmail one email that carries `mark`, and says what is known of it: an unanswered send is looked for in Sent before it's called unsure. */
export async function handOver(gmail: Pick<Gmail, 'send' | 'sentWith'>, token: string, raw: Buffer, mark: string, since: Date, looks: number[] = LOOKS_MS): Promise<HandedOver> {
  try {
    return { went: 'yes', ...(await gmail.send(token, raw)) }
  } catch (err) {
    if (!mayHaveGone(err)) return { went: 'no', err }
    for (const wait of looks) {
      if (wait) await new Promise((r) => setTimeout(r, wait))
      const found = await gmail.sentWith(token, mark, since).catch(() => undefined)
      if (found) return { went: 'yes', ...found }
    }
    return { went: 'unsure', err }
  }
}

/** Said when Gmail left a press unanswered and its email isn't in Sent yet. */
export const UNSURE = SEND_UNSURE
const TOO_SOON = 'Gmail hasn’t said yet whether the last one went. Give it a minute, then press Send again: it only goes once.'
const CANT_LOOK = 'Gmail can’t be reached just now, so the app can’t tell whether the last one went. Nothing more was sent; try again in a minute.'

/** An unanswered press is let go this long after, if its email still isn't in Sent. */
export const UNSURE_WAIT_MS = 60_000
/** A press not heard of for this long, with no email from it, stopped part way: whether it went can't be told without a look. */
export const SEND_HELD_MS = 2 * 60_000
/** A press nobody came back to is forgotten after this, with what was kept of its email. */
const FORGET_MS = 7 * 24 * 60 * 60_000

/** The table a kind of email holds its presses in, and the column that says what each is for: fixed names, never a request's. */
export interface Presses {
  table: 'quote_email_sends' | 'damage_email_sends'
  of: 'quote_id' | 'project_id'
}

/** Kept of a press before Gmail is handed its email: the mark it carries, and what to write down once it's known to have gone. */
export async function keepPress(db: Db, p: Presses, key: string, mark: string, held: object): Promise<void> {
  await db.query(`UPDATE ${p.table} SET mark = $2, held = $3 WHERE key = $1`, [key, mark, JSON.stringify(held)])
}

/** Gmail left this press unanswered and its email isn't in Sent yet: it stays held, so nothing is sent over it unseen. */
export async function pressUnsure(db: Db, p: Presses, key: string, at: Date): Promise<void> {
  await db.query(`UPDATE ${p.table} SET unsure_at = $2 WHERE key = $1`, [key, at])
}

/** A press that ended with an answer is let go; one left unsure stays. */
export async function letGo(db: Db, p: Presses, key: string): Promise<void> {
  await db.query(`DELETE FROM ${p.table} WHERE key = $1 AND unsure_at IS NULL`, [key]).catch(() => undefined)
}

/** Where a press stands, for whoever asks by its key: still going, unsure, or not held at all. */
export async function pressState(q: Queryable, p: Presses, subject: string, key: string, now: Date): Promise<'sending' | 'unsure' | 'none'> {
  const { rows } = await q.query<{ started_at: Date; unsure_at: Date | null }>(`SELECT started_at, unsure_at FROM ${p.table} WHERE key = $1 AND ${p.of} = $2`, [key, subject])
  if (!rows[0]) return 'none'
  return !rows[0].unsure_at && now.getTime() - new Date(rows[0].started_at).getTime() < SEND_HELD_MS ? 'sending' : 'unsure'
}

/**
 * What became of the presses for one thing that Gmail never answered, or that a stopping server left part way. Each is
 * looked for in Sent by its mark: one that's there is written down by `record` and is the answer (`went`), so no second
 * email goes; one that isn't, a minute on, never went, and with `drop` it is let go so a new one can. `wait` says why
 * nothing may go yet: too soon to tell, or Gmail can't be asked.
 */
export async function settlePresses<H, R>(
  m: { db: Db; mailbox: { gmail: Pick<Gmail, 'sentWith'> } },
  p: Presses,
  subject: string,
  token: string,
  now: Date,
  record: (held: H, sent: { id: string; threadId: string }) => Promise<R | undefined>,
  drop: boolean
): Promise<{ went: R } | { wait: string; code: number } | undefined> {
  if (drop) await m.db.query(`DELETE FROM ${p.table} WHERE started_at < $1`, [new Date(now.getTime() - FORGET_MS)]).catch(() => undefined)
  const { rows } = await m.db.query<{ key: string; mark: string | null; held: H | null; started_at: Date; unsure_at: Date | null }>(
    `SELECT key, mark, held, started_at, unsure_at FROM ${p.table} WHERE ${p.of} = $1 AND (unsure_at IS NOT NULL OR started_at < $2) ORDER BY started_at`,
    [subject, new Date(now.getTime() - SEND_HELD_MS)]
  )
  const gone = (key: string) => m.db.query(`DELETE FROM ${p.table} WHERE key = $1`, [key])
  let went: R | undefined
  for (const row of rows) {
    // Stopped before Gmail was handed anything (the mark is kept first): there is nothing to look for.
    if (!row.mark || !row.held) {
      if (drop) await gone(row.key)
      continue
    }
    let found: { id: string; threadId: string } | undefined
    try {
      found = await m.mailbox.gmail.sentWith(token, row.mark, new Date(row.started_at))
    } catch {
      return { wait: CANT_LOOK, code: 502 }
    }
    if (found) {
      went = (await record(row.held, found)) ?? went
      await gone(row.key)
      continue
    }
    if (now.getTime() - new Date(row.unsure_at ?? row.started_at).getTime() < UNSURE_WAIT_MS) return { wait: TOO_SOON, code: 409 }
    if (drop) await gone(row.key)
  }
  return went === undefined ? undefined : { went }
}
