import {
  damageEmailSend,
  damageFileName,
  damageSums,
  irishToday,
  money,
  newId,
  plural,
  spanLabel,
  type DamageEmailed,
  type DamageEmailPrefill,
  type DamageEmailSend,
  type StaffUser,
} from '@sh/shared'
import type { FastifyInstance, FastifyReply } from 'fastify'
import { GoogleError } from '../calendar/google.ts'
import { describeDevice } from '../devices.ts'
import { DAMAGE_EMAIL_ACTION } from '../history-words.ts'
import { emit, serverChange } from '../kernel.ts'
import { damagePdf, damageSheetFor, type DamageSheet } from './damage.ts'
import { googleWords, mime, type Mailer, type Sender } from './quote-email.ts'
import { handOver, keepPress, letGo, LOOKS_MS, newMark, pressState, pressUnsure, settlePresses, UNSURE, UNSURE_WAIT_MS, type Presses } from './send-once.ts'
import { getDamageStatement, getQuoteSettings } from './store.ts'
import type { DocumentFiles } from '../documents/files.ts'

/**
 * Emailing a job's damage and loss statement to the client (ADR 0252, step
 * 3), from the operations mailbox, with the statement attached as a PDF, as
 * a quote goes (ADR 0101). The office opens a compose box filled in from the
 * job and the client's contacts, reads it over and presses Send. The last
 * time it went is kept on the statement, which every device sees, and each
 * email is kept with the PDF that went in it.
 *
 * Nothing goes until the office has turned it on under Admin, as with every
 * way the app reaches anyone outside it (ADR 0048), and a statement with a
 * line still to price doesn't go at all: the client would be asked for a
 * total that isn't the total.
 */

const COMPANY = 'Session Hire'
const OFF = 'Sending damage statements by email is off. Turn it on under Admin › Connections › The operations mailbox.'

export interface DamageMailer extends Mailer {
  files?: DocumentFiles
}

export type DamageSendResult = { ok: true; emailed: DamageEmailed } | { ok: false; code: number; error: string }

/** Where a statement's presses of Send are held while they go, and after Gmail leaves one unanswered (ADR 0362). */
const PRESSES: Presses = { table: 'damage_email_sends', of: 'project_id' }

/** What is kept of a press before Gmail is handed its email (ADR 0362): all that is written down once it's known to have gone. */
interface Held {
  projectId: string
  at: string
  device: string
  userId: string | null
  deviceName: string | null
  account: string
  to: string[]
  copyTo: string | null
  subject: string
  message: string
  gross: number
  vat: boolean
  key: string
  pdf: string
}

/** Why the statement can't go yet, in words, or null when it can: every line priced. */
export function notReady(sheet: DamageSheet): string | null {
  const { undecided, unpriced } = sheet.damage
  if (undecided)
    return `${plural(undecided, 'line')} of damage ${undecided === 1 ? 'has' : 'have'} no charge decided yet. Say what to charge for ${undecided === 1 ? 'it' : 'each'} first.`
  if (unpriced)
    return `${plural(unpriced, 'line')} ${unpriced === 1 ? 'is' : 'are'} charged at what it costs to replace, but the stock list has no value for it. Give the product a value, or type an amount.`
  return null
}

/** The compose box as it opens: the client's contacts, a subject with the job, a message that says what came back and what it comes to. */
export async function damagePrefillFor(m: DamageMailer, projectId: string, staff: StaffUser | null | undefined): Promise<DamageEmailPrefill | undefined> {
  const today = irishToday(m.now?.())
  const sheet = await damageSheetFor(m.db.reads, projectId, today)
  if (!sheet) return undefined
  const settings = await getQuoteSettings(m.db.reads)
  const sender = await m.mailbox
    .sender()
    .catch((err: unknown) => ({ ok: false as const, why: err instanceof GoogleError ? googleWords(err) : 'The mailbox can’t be reached just now.' }))
  const off = !settings?.emailDamage
  const open = notReady(sheet)
  const client = sheet.job.client
  const to = [...new Set((client?.contacts ?? []).map((c) => c.email?.trim() ?? '').filter(Boolean))].slice(0, 10)
  const contact = client?.contacts.find((c) => c.email?.trim())?.name ?? client?.contacts[0]?.name
  const first = contact?.trim().split(/\s+/)[0]
  const when = sheet.job.span ? ` on ${spanLabel(sheet.job.span)}` : ''
  const lines = sheet.damage.lines
  const damaged = lines.filter((l) => l.kind === 'damaged').length
  const missing = lines.length - damaged
  const came = [damaged && `${damaged} damaged`, missing && `${missing} not returned`].filter(Boolean).join(' and ')
  const sums = damageSums(sheet.damage.askedCents, sheet.vat)
  const signed = [staff?.name, `${COMPANY}${sheet.office?.phone ? ` · ${sheet.office.phone}` : ''}`].filter(Boolean).join('\n')
  return {
    to,
    subject: `Damage and loss from ${sheet.job.name}: ${COMPANY}`.slice(0, 200),
    message:
      `${first ? `Hi ${first},` : 'Hi,'}\n\nSome of the kit from ${sheet.job.name}${when} came back damaged or didn’t come back: ${came}. Please find the statement attached, with what each item is and what we ask for it, ${money(sums.gross)}${sheet.vat ? ' including VAT' : ''} in all.\n\nAny questions, just reply to this email.\n\nKind regards,\n${signed}`.slice(
        0,
        4000,
      ),
    from: sender.ok ? sender.account : null,
    fileName: damageFileName(sheet.job.name),
    canSend: !off && sender.ok && !open,
    why: off ? OFF : !sender.ok ? sender.why : open,
    me: staff?.email && (!sender.ok || staff.email.toLowerCase() !== sender.account.toLowerCase()) ? staff.email : null,
  }
}

/** Draws the statement as it stands, sends it through Gmail from operations@, and keeps a record of what went. */
export async function sendDamage(m: DamageMailer, projectId: string, body: DamageEmailSend, who: Sender): Promise<DamageSendResult> {
  const now = m.now?.() ?? new Date()
  const settings = await getQuoteSettings(m.db.reads)
  if (!settings?.emailDamage) return { ok: false, code: 409, error: OFF }
  let sender: Awaited<ReturnType<Mailer['mailbox']['sender']>>
  try {
    sender = await m.mailbox.sender()
  } catch (err) {
    return { ok: false, code: 502, error: err instanceof GoogleError ? googleWords(err) : 'The mailbox can’t be reached just now. Try again in a minute.' }
  }
  if (!sender.ok) return { ok: false, code: 409, error: sender.why }

  // An earlier press for this statement that Gmail never answered (ADR 0362): looked for in Sent before anything more goes.
  // There, it is the email, written down now, and this press is answered with it; not there a minute on, it never went.
  const earlier = await settlePresses<Held, DamageEmailed>(m, PRESSES, projectId, sender.token, now, (held, sent) => recordSent(m, held, sent), true)
  if (earlier && 'wait' in earlier) return { ok: false, code: earlier.code, error: earlier.wait }
  if (earlier) return { ok: true, emailed: earlier.went }

  // The same press asked again: what it made, or that it's still going, never a second email.
  const made = await madeBy(m, projectId, body.key)
  if (made) return { ok: true, emailed: made }
  const going = { ok: false as const, code: 409, error: 'That Send is still going. Give it a moment: it shows on the statement once Gmail has it.' }
  if ((await pressState(m.db.reads, PRESSES, projectId, body.key, now)) !== 'none') return going
  const held = await m.db.query('INSERT INTO damage_email_sends (key, project_id, started_at) VALUES ($1, $2, $3) ON CONFLICT (key) DO NOTHING RETURNING key', [
    body.key,
    projectId,
    now,
  ])
  if (!held.rows.length) return going
  try {
    return await sendHeld(m, projectId, body, who, sender, now)
  } finally {
    // Answered, the press is let go; one Gmail left unanswered stays held until it's found in Sent or a minute has passed.
    await letGo(m.db, PRESSES, body.key)
  }
}

/** The email one press made, if it made one. */
async function madeBy(m: DamageMailer, projectId: string, key: string): Promise<DamageEmailed | undefined> {
  const { rows } = await m.db.reads.query<{ sent_at: Date; to_addresses: string[]; by: string | null }>(
    'SELECT e.sent_at, e.to_addresses, u.name AS by FROM damage_emails e LEFT JOIN users u ON u.id = e.sent_by WHERE e.send_key = $1 AND e.project_id = $2',
    [key, projectId],
  )
  return rows[0] ? { at: new Date(rows[0].sent_at).toISOString(), to: rows[0].to_addresses, by: rows[0].by } : undefined
}

async function sendHeld(
  m: DamageMailer,
  projectId: string,
  body: DamageEmailSend,
  who: Sender,
  sender: { token: string; account: string },
  now: Date,
): Promise<DamageSendResult> {
  const sheet = await damageSheetFor(m.db.reads, projectId, irishToday(now), m.files)
  if (!sheet) return { ok: false, code: 404, error: 'Nothing on that job came back damaged or missing any more, so there is no statement to send.' }
  const open = notReady(sheet)
  if (open) return { ok: false, code: 422, error: open }
  const logo = await m.logo?.().catch(() => undefined)
  const pdf = await damagePdf({ ...sheet, ...(logo ? { logo } : {}) })
  const fileName = damageFileName(sheet.job.name)
  const staff = who.staff ?? undefined
  const copyTo =
    body.copy &&
    staff?.email &&
    staff.email.toLowerCase() !== sender.account.toLowerCase() &&
    !body.to.some((a) => a.toLowerCase() === staff.email.toLowerCase())
      ? staff.email
      : null
  const { clientId = 'server' } = who
  const device = /^[a-z0-9]{1,64}$/.test(clientId) ? clientId : 'server'
  // Its own mark (ADR 0362), kept with what is written down once it has gone, before Gmail is handed it: so a send Gmail
  // never answers, or one the server stops part way through, can be looked for in Sent.
  const mark = newMark(sender.account)
  const held: Held = {
    projectId,
    at: now.toISOString(),
    device,
    userId: who.userId ?? null,
    deviceName: who.device ?? null,
    account: sender.account,
    to: body.to,
    copyTo,
    subject: body.subject,
    message: body.message,
    gross: damageSums(sheet.damage.askedCents, sheet.vat).gross,
    vat: sheet.vat,
    key: body.key,
    pdf: pdf.toString('base64'),
  }
  await keepPress(m.db, PRESSES, body.key, mark, held)
  const raw = mime({
    from: { name: COMPANY, address: sender.account },
    to: body.to,
    // Replies reach whoever sent it, and operations@, so the thread stays where Claude reads it.
    replyTo:
      staff && staff.email.toLowerCase() !== sender.account.toLowerCase() ? [{ name: staff.name, address: staff.email }, { address: sender.account }] : [],
    ...(copyTo ? { bcc: [copyTo] } : {}),
    subject: body.subject,
    text: body.message,
    attachment: { name: fileName, type: 'application/pdf', bytes: pdf },
    date: now,
    mark,
  })
  const sent = await handOver(m.mailbox.gmail, sender.token, raw, mark, now, m.recheckMs === 0 ? [0] : LOOKS_MS)
  if (sent.went !== 'yes') {
    await m.mailbox.stopped(sent.err, 'send')
    m.onChange?.()
    if (sent.went === 'unsure') {
      // Gmail never said, and it isn't in Sent yet: the press stays held, and it's looked for once more by itself.
      await pressUnsure(m.db, PRESSES, body.key, now)
      if (m.recheckMs !== 0) setTimeout(() => void settleLater(m, projectId).catch(() => undefined), UNSURE_WAIT_MS).unref?.()
      return { ok: false, code: 502, error: UNSURE }
    }
    return { ok: false, code: 502, error: sent.err instanceof GoogleError ? googleWords(sent.err) : 'Gmail didn’t take it. Nothing was sent; try again in a minute.' }
  }
  const emailed = await recordSent(m, held, sent)
  return { ok: true, emailed }
}

/**
 * Writes down an email Gmail has (ADR 0362), from what was kept of its press: at once when Gmail answers, or later when an
 * unanswered one is found in Sent. Asked twice, the second is told what the first wrote.
 */
async function recordSent(m: DamageMailer, h: Held, sent: { id: string; threadId: string }): Promise<DamageEmailed> {
  const made = await madeBy(m, h.projectId, h.key)
  if (made) return made
  const at = new Date(h.at)
  const before = await m.db.reads.query<{ n: number }>('SELECT count(*)::int AS n FROM damage_emails WHERE project_id = $1', [h.projectId])
  const emailed = await serverChange(
    m.db,
    {
      name: DAMAGE_EMAIL_ACTION,
      args: { projectId: h.projectId, to: h.to.length, again: (before.rows[0]?.n ?? 0) > 0 },
      clientId: h.device,
      userId: h.userId ?? undefined,
      device: h.deviceName ?? undefined,
    },
    async (ctx) => {
      await ctx.tx.query(
        `INSERT INTO damage_emails (id, project_id, sent_at, sent_by, from_address, to_addresses, copy_to, subject, message, gross_cents, vat, gmail_id, thread_id, send_key, pdf_base64)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [newId(), h.projectId, at, h.userId, h.account, h.to, h.copyTo, h.subject, h.message, h.gross, h.vat, sent.id, sent.threadId, h.key, h.pdf],
      )
      await ctx.tx.query(
        `INSERT INTO damage_statements (project_id, emailed_at, emailed_to, emailed_by) VALUES ($1, $2, $3, $4)
         ON CONFLICT (project_id) DO UPDATE SET emailed_at = EXCLUDED.emailed_at, emailed_to = EXCLUDED.emailed_to, emailed_by = EXCLUDED.emailed_by`,
        [h.projectId, at, h.to, h.userId],
      )
      const statement = await getDamageStatement(ctx.tx, h.projectId)
      await emit(ctx, 'damageStatement', h.projectId, statement)
      return statement!.emailed!
    },
  )
  m.onChange?.()
  return emailed
}

/** A minute after Gmail left a press unanswered: one more look in Sent, by itself, so an email that did go is written down without anyone pressing again. */
async function settleLater(m: DamageMailer, projectId: string): Promise<void> {
  const sender = await m.mailbox.sender()
  if (!sender.ok) return
  await settlePresses<Held, DamageEmailed>(m, PRESSES, projectId, sender.token, m.now?.() ?? new Date(), (held, sent) => recordSent(m, held, sent), false)
}

/** The compose box's start, and the send, for whoever sees money. */
export function registerDamageEmailRoutes(app: FastifyInstance, m: DamageMailer) {
  const id = (s: string) => s.slice(0, 64)
  const noStore = (reply: FastifyReply) => reply.header('cache-control', 'no-store')

  app.get<{ Params: { id: string } }>('/api/jobs/:id/damage/email', { config: { needs: 'money' } }, async (req, reply): Promise<DamageEmailPrefill | void> => {
    noStore(reply)
    const prefill = await damagePrefillFor(m, id(req.params.id), req.user)
    if (!prefill) return reply.code(404).send({ error: 'Nothing on that job came back damaged or missing.' })
    return prefill
  })

  app.post<{ Params: { id: string }; Querystring: { client?: string } }>(
    '/api/jobs/:id/damage/email',
    { config: { needs: 'money' } },
    async (req, reply): Promise<{ emailed: DamageEmailed } | void> => {
      noStore(reply)
      const body = damageEmailSend.safeParse(req.body)
      if (!body.success) return reply.code(400).send({ error: body.error.issues[0]?.message ?? 'Check the addresses, the subject and the message.' })
      const sent = await sendDamage(m, id(req.params.id), body.data, {
        userId: req.user?.id,
        ...(req.user ? { user: { id: req.user.id, email: req.user.email }, staff: req.user } : {}),
        ...(req.role ? { role: req.role, reader: req.reader ?? {} } : {}),
        device: describeDevice(req.headers['user-agent']),
        clientId: typeof req.query.client === 'string' ? req.query.client : undefined,
      })
      if (!sent.ok) return reply.code(sent.code).send({ error: sent.error })
      return { emailed: sent.emailed }
    },
  )
}
