import { randomBytes } from 'node:crypto'
import { Resolver } from 'node:dns/promises'
import { acceptPath, likelyAddress, depositCents, irishToday, letterDay, money, newId, OFFICE_SETTING_ID, pictureStands, printedJob, quoteTotals, spanLabel, validUntil, type Quote, type QuoteEmail, type QuoteEmailPrefill, type QuoteEmailSend, type QuoteAddressCheck, type QuoteSendState, type QuoteSettings, type StaffUser } from '@sh/shared'
import { MARK_HEADER } from '../assistant/gmail.ts'
import { GoogleError } from '../calendar/google.ts'
import { applyMutation, type From } from '../commands.ts'
import { numberIt } from './handlers.ts'
import type { Db, Queryable } from '../db.ts'
import { QUOTE_EMAIL_ACTION } from '../history.ts'
import { emit, serverChange } from '../kernel.ts'
import type { Mailbox } from '../assistant/mailbox.ts'
import { getSetting } from '../office/store.ts'
import { getClient, getProject } from '../projects/store.ts'
import { quotePdf, type Sheet } from './quote-pdf.ts'
import { EMAIL_PICTURE_TYPES, LOGO_CID, pictureSize, quoteEmailHtml } from './quote-email-html.ts'
import { keepJob, quotedJobNow } from './quoted.ts'
import { handOver, keepPress, letGo, LOOKS_MS, newMark, pressState, pressUnsure, settlePresses, UNSURE, UNSURE_WAIT_MS, type Presses } from './send-once.ts'
import { getQuote, getQuoteEmail, getQuoteEmailByKey, getQuotePicture, getQuoteSettings, highestNumber, quotesOf } from './store.ts'

/**
 * Sending a quote to the client by email (ADR 0101), from the operations
 * mailbox the office connected (ADR 0098), with the quote as a PDF
 * attached. The office opens a compose box filled in from the quote and
 * the client's contacts, changes what it likes and presses Send; the
 * server gives the quote its number, draws the PDF, sends through Gmail as
 * operations@, and only once Gmail has taken it marks the quote sent
 * (ADR 0130) and keeps a record of what went,
 * which every device sees on the quote. Replies go to whoever sent it and
 * to operations@, so the thread stays in the mailbox Claude reads.
 *
 * Nothing goes until the office has turned it on under Admin, as with
 * every way the app reaches anyone outside it (ADR 0048).
 */

export interface Mailer {
  db: Db
  mailbox: Mailbox
  /** Told once a record is written, so devices come for it. */
  onChange?: () => void
  now?: () => Date
  /** The company's logo for the top of the PDF (ADR 0128), if there is one. */
  logo?: () => Promise<{ data: Buffer; type: string } | undefined>
  /** Whether a domain takes email (ADR 0171): true, false, or undefined when it couldn't be told. The DNS by default. */
  mx?: (domain: string) => Promise<boolean | undefined>
  /** How long after a read-back finds nothing it's tried again; 0 doesn't. */
  recheckMs?: number
}

/** Who pressed Send, as the push route knows them, and the device code for the history. */
export interface Sender extends From {
  staff?: StaffUser | null
  clientId?: string
  /** The app's own address, for the client's link in the email's button (ADR 0121, ADR 0187). */
  origin?: string
}

export type SendResult = { ok: true; email: QuoteEmail } | { ok: false; code: number; error: string }

/** The company's own address the quotes go out from, until the mailbox says otherwise. */
export const OPERATIONS_ADDRESS = 'operations@sessionhire.com'
const COMPANY = 'Session Hire'

/**
 * Everything the PDF shows, read for a quote. A version that has gone is drawn for the job it went for (ADR 0307), whatever
 * the job has done since; a draft, and one that went before that was kept, for the job as it is.
 */
export async function sheetFor(q: Queryable, quote: Quote, today: string): Promise<Sheet> {
  const [job, office, quoting] = await Promise.all([
    quote.status !== 'draft' && quote.forJob ? quote.forJob : quotedJobNow(q, quote.projectId, quote.forName),
    getSetting(q, OFFICE_SETTING_ID),
    getQuoteSettings(q),
  ])
  // The picture of its screens in the venue (ADR 0326), only while it's of them there.
  const picture = pictureStands(quote, job?.venue?.id) ? await getQuotePicture(q, quote.id) : undefined
  return {
    q: quote,
    ...(picture ? { picture } : {}),
    totals: quoteTotals(quote),
    job: job ? printedJob(job) : { name: 'Job', span: undefined, venue: undefined, client: undefined },
    office,
    quoting: { terms: quoting?.terms ?? '', bank: quoting?.bank ?? '' },
    today,
  }
}

export async function spanOf(q: Queryable, projectId: string): Promise<{ start: string; end: string } | undefined> {
  const { rows } = await q.query<{ a: string | null; b: string | null }>('SELECT min(start_day)::text AS a, max(end_day)::text AS b FROM phases WHERE project_id = $1', [projectId])
  const r = rows[0]
  return r?.a && r.b ? { start: r.a.slice(0, 10), end: r.b.slice(0, 10) } : undefined
}

/** The number the quote has, or the one it will get when it goes, worked out as the handler will (finance/handlers.ts, numberIt). */
export async function numberFor(q: Queryable, quote: Quote): Promise<number> {
  if (quote.number) return quote.number
  const had = (await quotesOf(q, quote.projectId)).find((v) => v.number)?.number
  if (had) return had
  const settings = await getQuoteSettings(q)
  return Math.max(settings?.nextNumber ?? 1, (await highestNumber(q)) + 1)
}

/** "Quote 1115 - Liffey Brands Launch.pdf": the file as the client saves it, in characters every system takes. */
export function fileNameFor(number: number | null, jobName: string): string {
  const safe = jobName.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\w .()&'-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'quote'
  return `${number ? `Quote ${number}` : 'Draft quote'} - ${safe}.pdf`
}

/** The compose box as it opens: the client's contacts, a subject with the number, a message that says what the quote comes to. */
export async function prefillFor(m: Mailer, quote: Quote, staff: StaffUser | null | undefined, origin?: string): Promise<QuoteEmailPrefill> {
  const today = irishToday(m.now?.())
  const sheet = await sheetFor(m.db.reads, quote, today)
  const number = await numberFor(m.db.reads, quote)
  const settings = await getQuoteSettings(m.db.reads)
  const sender = await m.mailbox.sender().catch((err: unknown) => ({ ok: false as const, why: err instanceof GoogleError ? googleWords(err) : 'The mailbox can’t be reached just now.' }))
  const off = !settings?.emailQuotes
  // The addresses are the client's as they are now, so one put right after an email bounced is the one it goes to; the client
  // is the one the quote is for, which on a version that went is who it went to (ADR 0307).
  const clientId = (quote.status !== 'draft' && quote.forJob?.client?.id) || (await getProject(m.db.reads, quote.projectId))?.clientId
  const contacts = (clientId ? await getClient(m.db.reads, clientId) : undefined)?.contacts ?? []
  const to = [...new Set(contacts.map((c) => c.email?.trim() ?? '').filter(Boolean))].slice(0, 10)
  const contact = contacts.find((c) => c.email?.trim())?.name ?? contacts[0]?.name
  const first = contact?.trim().split(/\s+/)[0]
  const when = sheet.job.span ? ` on ${spanLabel(sheet.job.span)}` : ''
  const holds = `, with prices held until ${letterDay(validUntil({ sentOn: quote.sentOn, validDays: quote.validDays }, today))}`
  const deposit = quote.depositPct ? `A deposit of ${money(depositCents(sheet.totals.gross, quote.depositPct))} confirms the booking.\n\n` : ''
  // The client's link (ADR 0121), only while the office takes answers online and the version has its key.
  const online = settings?.acceptOnline && quote.acceptToken && origin ? `To accept it, use this link: ${origin}${acceptPath(quote.acceptToken)}\n\n` : ''
  const signed = [staff?.name, `${COMPANY}${sheet.office?.phone ? ` · ${sheet.office.phone}` : ''}`].filter(Boolean).join('\n')
  return {
    to,
    subject: `Quote ${number} from ${COMPANY}: ${sheet.job.name}`.slice(0, 200),
    message: `${first ? `Hi ${first},` : 'Hi,'}\n\nPlease find our quote for ${sheet.job.name}${when} attached: quote ${number}, ${money(sheet.totals.gross)} including VAT${holds}.\n\n${deposit}${online}Any questions, just reply to this email.\n\nKind regards,\n${signed}`.slice(0, 4000),
    from: sender.ok ? sender.account : null,
    fileName: fileNameFor(number, sheet.job.name),
    number,
    canSend: !off && sender.ok,
    why: off ? 'Sending quotes by email is off. Turn it on under Admin › Connections › The operations mailbox.' : sender.ok ? null : sender.why,
    me: staff?.email && (!sender.ok || staff.email.toLowerCase() !== sender.account.toLowerCase()) ? staff.email : null,
    cc: await ccFor(m.db.reads, settings, [staff?.email, sender.ok ? sender.account : undefined]),
  }
}

/**
 * The staff the office copies in on every quote email (Colly, 14 December 2026), with the addresses on their people records
 * now: anyone with none, or who is whoever's sending or the mailbox itself (they have their own copy), left off.
 */
async function ccFor(q: Queryable, settings: QuoteSettings | undefined, not: (string | null | undefined)[]): Promise<{ name: string; address: string }[]> {
  const ids = settings?.quoteCc ?? []
  if (!ids.length) return []
  const { rows } = await q.query<{ id: string; name: string; email: string | null }>(`SELECT id, name, email FROM people WHERE id = ANY($1::text[])`, [ids])
  const skip = new Set(not.filter((a): a is string => !!a).map((a) => a.toLowerCase()))
  const seen = new Set<string>()
  return ids
    .map((id) => rows.find((r) => r.id === id))
    .filter((r): r is { id: string; name: string; email: string } => !!r?.email?.trim())
    .map((r) => ({ name: r.name, address: r.email.trim() }))
    .filter((c) => !skip.has(c.address.toLowerCase()) && !seen.has(c.address.toLowerCase()) && !!seen.add(c.address.toLowerCase()))
}

/** The email as it would go (ADR 0187), with the logo written into the page, as the compose box shows it. */
export async function previewFor(m: Mailer, quote: Quote, message: string, origin?: string): Promise<string> {
  const today = irishToday(m.now?.())
  const going: Quote = quote.status === 'draft' ? { ...quote, sentOn: today } : quote
  const [sheet, number, settings, logo] = await Promise.all([sheetFor(m.db.reads, going, today), numberFor(m.db.reads, quote), getQuoteSettings(m.db.reads), m.logo?.().catch(() => undefined)])
  const acceptUrl = settings?.acceptOnline && quote.acceptToken && origin ? `${origin}${acceptPath(quote.acceptToken)}` : null
  const type = logo ? EMAIL_PICTURE_TYPES[logo.type] : undefined
  return quoteEmailHtml({ sheet, number, message, fileName: fileNameFor(number, sheet.job.name), acceptUrl, logoSrc: logo && type ? `data:${type};base64,${logo.data.toString('base64')}` : null, logoSize: logo && type ? pictureSize(logo.data) : null })
}

/** Where a quote's presses of Send are held while they go, and after Gmail leaves one unanswered (ADR 0171, ADR 0362). */
const PRESSES: Presses = { table: 'quote_email_sends', of: 'quote_id' }

/**
 * Where one press of Send is (ADR 0171), by its key: for a phone that stopped waiting for the answer. Unsure is a press
 * Gmail never answered, or one the server stopped part way through: the next press looks in Sent before anything goes.
 */
export async function sendState(q: Queryable, quoteId: string, key: string, now: Date): Promise<QuoteSendState> {
  const email = await getQuoteEmailByKey(q, quoteId, key)
  if (email) return { state: 'sent', email }
  return { state: await pressState(q, PRESSES, quoteId, key, now) }
}

/**
 * Reads a sent email back from the mailbox (ADR 0171): once Gmail has filed it in Sent, the record says when, and every
 * device is told. Says whether it's there. Trouble reading is no harm: it's only looked at again.
 */
export async function confirmSent(m: Mailer, emailId: string, token: string, gmailId: string): Promise<boolean> {
  let labels: string[]
  try {
    labels = await m.mailbox.gmail.labels(token, gmailId)
  } catch {
    return false
  }
  if (!labels.includes('SENT')) return false
  const at = m.now?.() ?? new Date()
  await serverChange(m.db, undefined, async (ctx) => {
    const { rows } = await ctx.tx.query('UPDATE quote_emails SET in_sent_at = $2 WHERE id = $1 AND in_sent_at IS NULL RETURNING id', [emailId, at])
    if (rows.length) await emit(ctx, 'quoteEmail', emailId, await getQuoteEmail(ctx.tx, emailId))
  })
  m.onChange?.()
  return true
}

/** Each address as the mail system sees it (ADR 0171): its domain asked once, and a likely spelling for a slip. */
export async function checkAddresses(m: Pick<Mailer, 'mx'>, addresses: string[]): Promise<QuoteAddressCheck[]> {
  const ask = m.mx ?? takesMail
  const domains = [...new Set(addresses.map((a) => a.slice(a.lastIndexOf('@') + 1).toLowerCase()).filter(Boolean))]
  const answers = new Map(await Promise.all(domains.map(async (d) => [d, await ask(d).catch(() => undefined)] as const)))
  return addresses.map((address) => {
    const domain = address.slice(address.lastIndexOf('@') + 1).toLowerCase()
    const suggest = likelyAddress(address)
    return {
      address,
      problem: answers.get(domain) === false ? `${domain} can’t receive email, so it would bounce. Check the spelling.` : null,
      suggest,
    }
  })
}

/** What the DNS says about a domain, kept a while: whether it takes mail, as a sending server would decide. */
const heard = new Map<string, { at: number; takes: boolean | undefined }>()
async function takesMail(domain: string): Promise<boolean | undefined> {
  const known = heard.get(domain)
  if (known && Date.now() - known.at < 60 * 60_000) return known.takes
  const takes = await lookUp(domain)
  if (takes !== undefined) heard.set(domain, { at: Date.now(), takes })
  return takes
}
async function lookUp(domain: string): Promise<boolean | undefined> {
  const r = new Resolver({ timeout: 3000, tries: 1 })
  try {
    const mx = await r.resolveMx(domain)
    // A "null MX" (RFC 7505), one record pointing nowhere, says the domain takes no mail at all.
    return !(mx.length === 1 && (mx[0]!.exchange === '' || mx[0]!.exchange === '.'))
  } catch (err) {
    const code = (err as { code?: string }).code
    if (code === 'ENOTFOUND') return false
    if (code !== 'ENODATA') return undefined
  }
  // No MX record: mail goes to the domain's own address, if it has one (RFC 5321).
  try {
    return (await r.resolve4(domain)).length > 0
  } catch (err) {
    const code = (err as { code?: string }).code
    return code === 'ENOTFOUND' || code === 'ENODATA' ? false : undefined
  }
}

/** Marks the quote sent if it's a draft, draws the PDF, sends it through Gmail from operations@, and records what went. */
export async function sendQuote(m: Mailer, quoteId: string, body: QuoteEmailSend, who: Sender): Promise<SendResult> {
  const now = m.now?.() ?? new Date()
  const today = irishToday(now)
  const settings = await getQuoteSettings(m.db.reads)
  if (!settings?.emailQuotes) return { ok: false, code: 409, error: 'Sending quotes by email is off. Turn it on under Admin › Connections › The operations mailbox.' }
  let sender: Awaited<ReturnType<Mailbox['sender']>>
  try {
    sender = await m.mailbox.sender()
  } catch (err) {
    return { ok: false, code: 502, error: err instanceof GoogleError ? googleWords(err) : 'The mailbox can’t be reached just now. Try again in a minute.' }
  }
  if (!sender.ok) return { ok: false, code: 409, error: sender.why }
  const quote = await getQuote(m.db.reads, quoteId)
  if (!quote) return { ok: false, code: 404, error: 'That quote is no longer here.' }
  if (quote.lines.length === 0) return { ok: false, code: 422, error: 'This quote has no lines yet. Add what it is for first.' }

  // An earlier press for this quote that Gmail never answered (ADR 0362): looked for in Sent before anything more goes. There,
  // it is the email, written down now, and this press is answered with it; not there a minute on, it never went.
  const earlier = await settlePresses<Held, QuoteEmail>(m, PRESSES, quote.id, sender.token, now, (held, sent) => recordSent(m, held, sent, sender.token), true)
  if (earlier && 'wait' in earlier) return { ok: false, code: earlier.code, error: earlier.wait }
  if (earlier) return { ok: true, email: earlier.went }

  // The same press asked again (ADR 0171): what it made, or that it's still going, never a second email. Every press is
  // held by a key, its own or one made here, so one Gmail leaves unanswered is there to look for.
  const key = body.key ?? `auto-${newId()}`
  const state = await sendState(m.db.reads, quote.id, key, now)
  if (state.state === 'sent') return { ok: true, email: state.email }
  const going = { ok: false as const, code: 409, error: 'That Send is still going. Give it a moment: it shows here once Gmail has it.' }
  if (state.state !== 'none') return going
  const held = await m.db.query('INSERT INTO quote_email_sends (key, quote_id, started_at) VALUES ($1, $2, $3) ON CONFLICT (key) DO NOTHING RETURNING key', [key, quote.id, now])
  if (!held.rows.length) return going
  try {
    return await sendHeld(m, quote, { ...body, key }, who, sender, now)
  } finally {
    // Answered, the press is no longer held: its email answers for it, or Gmail turned it down and it can go again. One
    // Gmail left unanswered stays held until it's found in Sent or a minute has passed without it.
    await letGo(m.db, PRESSES, key)
  }
}

/** What is kept of a press before Gmail is handed its email (ADR 0362): all that is written down once it's known to have gone. */
interface Held {
  quoteId: string
  /** Whether the quote was a draft when it went, so it's marked sent on the day it went. */
  draft: boolean
  today: string
  at: string
  device: string
  from: From
  userId: string | null
  deviceName: string | null
  account: string
  to: string[]
  subject: string
  message: string
  cc: string[]
  copyTo: string | null
  key: string
  forJob: Quote['forJob'] | null
  pdf: string
}

/** The send itself, once the press is held: number, PDF, Gmail, then the record. */
async function sendHeld(m: Mailer, quoteIn: Quote, body: QuoteEmailSend, who: Sender, sender: { token: string; account: string }, now: Date): Promise<SendResult> {
  const today = irishToday(now)
  let quote = quoteIn
  const quoteId = quote.id
  const { clientId = 'server', staff: _staff, origin: _origin, ...from } = who
  const device = /^[a-z0-9]{1,64}$/.test(clientId) ? clientId : 'server'
  const draft = quote.status === 'draft'
  // The number it goes with, checked against the one the compose box showed before anything is given (ADR 0130).
  const number = await numberFor(m.db.reads, quote)
  if (body.number != null && body.number !== number)
    return { ok: false, code: 409, error: `It would go as quote ${number}, not ${body.number}: another quote took that number first. Check the subject and the message, then press Send again.` }
  // Numbered before it's drawn, so the client gets it with its number on it, but not yet sent: that waits for Gmail. The
  // number is kept if Gmail turns it down, so sending again, or printing it, uses the same one.
  if (draft && !quote.number) {
    await serverChange(m.db, undefined, async (ctx) => {
      const q = await getQuote(ctx.tx, quote!.id, true)
      if (!q || q.status !== 'draft') return
      await numberIt(ctx, q)
      await emit(ctx, 'quote', q.id, await getQuote(ctx.tx, q.id))
    })
    quote = (await getQuote(m.db.reads, quoteId)) ?? quote
    if (body.number != null && quote.number !== body.number)
      return { ok: false, code: 409, error: `It would go as quote ${quote.number}, not ${body.number}: another quote took that number first. Check the subject and the message, then press Send again.` }
  }
  // The job it goes for (ADR 0307): as it is now, for a draft and for one that went before that was kept.
  const forJob = (!draft && quote.forJob) || (await quotedJobNow(m.db.reads, quote.projectId, quote.forName))
  const going: Quote = { ...quote, ...(draft ? { status: 'sent' as const, sentOn: today } : {}), ...(forJob ? { forJob } : {}) }

  const sheet = await sheetFor(m.db.reads, going, today)
  const logo = await m.logo?.().catch(() => undefined)
  const pdf = await quotePdf({ ...sheet, ...(logo ? { logo } : {}) })
  const fileName = fileNameFor(quote.number ?? null, sheet.job.name)
  const staff = who.staff ?? undefined
  // A copy to whoever pressed Send (ADR 0171), unless it's the mailbox itself or they're already on it.
  const copyTo = body.copy && staff?.email && staff.email.toLowerCase() !== sender.account.toLowerCase() && !body.to.some((a) => a.toLowerCase() === staff.email.toLowerCase()) ? staff.email : null
  // Laid out with the logo, the summary and the client's button (ADR 0187); the text part is the message as typed.
  const settings = await getQuoteSettings(m.db.reads)
  // The staff copied in (Colly, 14 December 2026): only those ticked that the office set under Admin, none already on To.
  const allowed = new Set((await ccFor(m.db.reads, settings, [])).map((c) => c.address.toLowerCase()))
  const cc = [...new Set((body.cc ?? []).filter((a) => allowed.has(a.toLowerCase()) && !body.to.some((t) => t.toLowerCase() === a.toLowerCase()) && a.toLowerCase() !== copyTo?.toLowerCase()))]
  const acceptUrl = settings?.acceptOnline && going.acceptToken && who.origin ? `${who.origin}${acceptPath(going.acceptToken)}` : null
  const picture = logo && EMAIL_PICTURE_TYPES[logo.type] ? { cid: LOGO_CID, name: `logo.${logo.type === 'jpeg' ? 'jpg' : logo.type}`, type: EMAIL_PICTURE_TYPES[logo.type]!, bytes: logo.data } : null
  const html = quoteEmailHtml({ sheet, number: quote.number ?? number, message: body.message, fileName, acceptUrl, logoSrc: picture ? `cid:${LOGO_CID}` : null, logoSize: picture ? pictureSize(picture.bytes) : null })
  // Its own mark (ADR 0362), kept with what is written down once it has gone, before Gmail is handed it: so a send Gmail
  // never answers, or one the server stops part way through, can be looked for in Sent.
  const mark = newMark(sender.account)
  const key = body.key!
  const held: Held = { quoteId, draft, today, at: now.toISOString(), device, from, userId: who.userId ?? null, deviceName: who.device ?? null, account: sender.account, to: body.to, subject: body.subject, message: body.message, cc, copyTo, key, forJob: forJob ?? null, pdf: pdf.toString('base64') }
  await keepPress(m.db, PRESSES, key, mark, held)
  const raw = mime({
    from: { name: COMPANY, address: sender.account },
    to: body.to,
    // Replies reach whoever sent it, and operations@, so the thread stays where Claude reads it.
    replyTo: staff && staff.email.toLowerCase() !== sender.account.toLowerCase() ? [{ name: staff.name, address: staff.email }, { address: sender.account }] : [],
    ...(cc.length ? { cc } : {}),
    ...(copyTo ? { bcc: [copyTo] } : {}),
    subject: body.subject,
    text: body.message,
    html,
    ...(picture ? { inline: [picture] } : {}),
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
      await pressUnsure(m.db, PRESSES, key, now)
      if (m.recheckMs !== 0) setTimeout(() => void settleLater(m, quoteId).catch(() => undefined), UNSURE_WAIT_MS).unref?.()
      return { ok: false, code: 502, error: `${UNSURE}${draft && quote.number ? ` It has number ${quote.number} and stays a draft until it’s known.` : ''}` }
    }
    // Said as it stands (ADR 0130): numbered, still a draft, nothing gone.
    const kept = draft && quote.number ? ` It keeps number ${quote.number} and is still a draft: send it again, or print it.` : ''
    return { ok: false, code: 502, error: `${sent.err instanceof GoogleError ? googleWords(sent.err) : 'Gmail didn’t take it. Nothing was sent; try again in a minute.'}${kept}` }
  }
  const email = await recordSent(m, held, sent, sender.token)
  return email ? { ok: true, email } : { ok: false, code: 404, error: 'That quote is no longer here.' }
}

/**
 * Writes down an email Gmail has (ADR 0130, ADR 0362), from what was kept of its press: at once when Gmail answers, or
 * later when an unanswered one is found in Sent. Asked twice, the second is told what the first wrote.
 */
async function recordSent(m: Mailer, h: Held, sent: { id: string; threadId: string }, token: string): Promise<QuoteEmail | undefined> {
  const made = await getQuoteEmailByKey(m.db.reads, h.quoteId, h.key)
  if (made) return made
  let quote = await getQuote(m.db.reads, h.quoteId)
  if (!quote) return undefined
  const at = new Date(h.at)
  // Gmail has it: now it's sent, as the person's own change, so the history reads as it would had they pressed Mark as
  // sent, and an enquiry becomes quoted (ADR 0081).
  if (h.draft && quote.status === 'draft') {
    const marked = await applyMutation(m.db, h.device, { id: newId(), name: 'quote.sent', args: { id: quote.id, on: h.today }, createdAt: h.at }, h.from)
    if (marked.status === 'applied') {
      const project = await getProject(m.db.reads, quote.projectId)
      if (project?.status === 'enquiry') await applyMutation(m.db, h.device, { id: newId(), name: 'project.update', args: { id: project.id, status: 'quoted' }, createdAt: h.at }, h.from)
      quote = (await getQuote(m.db.reads, h.quoteId)) ?? quote
    }
  }
  const sentQuote = quote
  const before = await m.db.reads.query<{ n: number }>('SELECT count(*)::int AS n FROM quote_emails WHERE quote_id = $1', [quote.id])
  const id = newId()
  const email = await serverChange(
    m.db,
    { name: QUOTE_EMAIL_ACTION, args: { id: quote.id, projectId: quote.projectId, to: h.to.length, again: (before.rows[0]?.n ?? 0) > 0 }, clientId: h.device, userId: h.userId ?? undefined, device: h.deviceName ?? undefined },
    async (ctx) => {
      await ctx.tx.query(
        `INSERT INTO quote_emails (id, quote_id, project_id, version, number, sent_at, sent_by, from_address, to_addresses, subject, message, gmail_id, thread_id, pdf_base64, send_key, copy_to, cc_addresses)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
        [id, sentQuote.id, sentQuote.projectId, sentQuote.version, sentQuote.number ?? null, at, h.userId, h.account, h.to, h.subject, h.message, sent.id, sent.threadId, h.pdf, h.key, h.copyTo, h.cc]
      )
      const record = (await getQuoteEmail(ctx.tx, id))!
      await emit(ctx, 'quoteEmail', id, record)
      // Kept as the PDF that went has it, should the job have moved while Gmail was taking it.
      if (h.forJob && (await keepJob(ctx.tx, sentQuote.id, h.forJob))) await emit(ctx, 'quote', sentQuote.id, await getQuote(ctx.tx, sentQuote.id))
      return record
    }
  )
  m.onChange?.()
  // Read back from Sent before answering, so the office sees it there at once; Gmail can take a moment, so once more later.
  if (await confirmSent(m, id, token, sent.id)) return (await getQuoteEmail(m.db.reads, id)) ?? email
  const later = m.recheckMs ?? 10_000
  if (later > 0) setTimeout(() => void confirmSent(m, id, token, sent.id).catch(() => undefined), later).unref?.()
  return email
}

/** A minute after Gmail left a press unanswered: one more look in Sent, by itself, so an email that did go is written down without anyone pressing again. */
async function settleLater(m: Mailer, quoteId: string): Promise<void> {
  const sender = await m.mailbox.sender()
  if (!sender.ok) return
  await settlePresses<Held, QuoteEmail>(m, PRESSES, quoteId, sender.token, m.now?.() ?? new Date(), (held, sent) => recordSent(m, held, sent, sender.token), false)
}

/** Gmail's trouble in the words the person sees. Nothing has gone when these are said: a refusal, or trouble before a send. */
export function googleWords(err: GoogleError): string {
  switch (err.problem) {
    case 'busy':
      return 'Gmail is busy or can’t be reached just now. Nothing was sent; try again in a minute.'
    case 'access':
      return 'Google won’t let the app send from the mailbox. Nothing was sent. Check the Gmail API is on, then connect operations@ again under Admin › Connections and allow sending.'
    case 'expired':
    case 'revoked':
      return 'Google no longer accepts the app’s key for the mailbox. Nothing was sent. Connect operations@ again under Admin › Connections.'
    default:
      return `Gmail turned it down (${err.message}). Nothing was sent.`
  }
}

// The email itself, as the bytes Gmail is handed.

interface Address {
  name?: string
  address: string
}

export interface Message {
  from: Address
  to: string[]
  replyTo: Address[]
  /** Copied in, seen by all (Colly, 14 December 2026). */
  cc?: string[]
  /** Sent a copy without the others seeing (ADR 0171); Gmail takes the header off before it goes. */
  bcc?: string[]
  subject: string
  text: string
  /** The same message laid out (ADR 0187), shown in place of the text by a mail program that can. */
  html?: string
  /** Pictures the HTML shows by content id, such as the logo, carried in the email. */
  inline?: { cid: string; name: string; type: string; bytes: Buffer }[]
  /** Left out for a plain email, such as a freelancer's code (ADR 0114). */
  attachment?: { name: string; type: string; bytes: Buffer }
  date: Date
  /** The app's own mark on it (ADR 0362): its Message-ID, and a header that says the same, so it can be looked for in Sent. */
  mark?: string
}

/** The two headers that carry an email's mark. */
const marked = (mark: string | undefined) => (mark ? [`Message-ID: <${mark}>`, `${MARK_HEADER}: ${mark}`] : [])

/** An email with a text part, an HTML part beside it when there is one, and, when there is one, an attachment, headers folded and encoded as the standards ask. */
export function mime(msg: Message): Buffer {
  if (!msg.attachment && !msg.html) return plainMime(msg)
  const boundary = () => `sh-${randomBytes(12).toString('hex')}`
  const headers = [
    `From: ${addressLine(msg.from)}`,
    fold('To: ', msg.to.map((a) => addressLine({ address: a }))),
    msg.replyTo.length ? fold('Reply-To: ', msg.replyTo.map(addressLine)) : '',
    msg.cc?.length ? fold('Cc: ', msg.cc.map((a) => addressLine({ address: a }))) : '',
    msg.bcc?.length ? fold('Bcc: ', msg.bcc.map((a) => addressLine({ address: a }))) : '',
    `Subject: ${encodedWord(msg.subject)}`,
    `Date: ${msg.date.toUTCString()}`,
    ...marked(msg.mark),
    'MIME-Version: 1.0',
  ].filter(Boolean)
  /** A part made of parts, as its head and body. */
  const multi = (kind: 'mixed' | 'alternative' | 'related', parts: string[]) => {
    const b = boundary()
    return [`Content-Type: multipart/${kind}; boundary="${b}"`, '', `--${b}`, parts.join(`\r\n--${b}\r\n`), `--${b}--`].join('\r\n')
  }
  const text = ['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', lines(Buffer.from(msg.text.replace(/\r?\n/g, '\r\n'), 'utf8'))].join('\r\n')
  // The text, and the HTML beside it with the logo it shows carried along (multipart/related), so a mail program shows the best it can.
  let body = text
  if (msg.html) {
    const html = ['Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', lines(Buffer.from(msg.html.replace(/\r?\n/g, '\r\n'), 'utf8'))].join('\r\n')
    const pictures = (msg.inline ?? []).map((p) =>
      [`Content-Type: ${p.type}; name="${p.name}"`, `Content-Disposition: inline; filename="${p.name}"`, `Content-ID: <${p.cid}>`, 'Content-Transfer-Encoding: base64', '', lines(p.bytes)].join('\r\n')
    )
    body = multi('alternative', [text, pictures.length ? multi('related', [html, ...pictures]) : html])
  }
  if (!msg.attachment) return Buffer.from([...headers, body, ''].join('\r\n'), 'utf8')
  const plainName = msg.attachment.name.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\x20-\x7e]|["\\]/g, '_')
  const starName = encodeURIComponent(msg.attachment.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  const attached = [
    `Content-Type: ${msg.attachment.type}; name="${plainName}"`,
    `Content-Disposition: attachment; filename="${plainName}"; filename*=UTF-8''${starName}`,
    'Content-Transfer-Encoding: base64',
    '',
    lines(msg.attachment.bytes),
  ].join('\r\n')
  return Buffer.from([...headers, multi('mixed', [body, attached]), ''].join('\r\n'), 'utf8')
}

/** An email with only text in it. */
function plainMime(msg: Message): Buffer {
  const headers = [
    `From: ${addressLine(msg.from)}`,
    fold('To: ', msg.to.map((a) => addressLine({ address: a }))),
    msg.replyTo.length ? fold('Reply-To: ', msg.replyTo.map(addressLine)) : '',
    msg.cc?.length ? fold('Cc: ', msg.cc.map((a) => addressLine({ address: a }))) : '',
    msg.bcc?.length ? fold('Bcc: ', msg.bcc.map((a) => addressLine({ address: a }))) : '',
    `Subject: ${encodedWord(msg.subject)}`,
    `Date: ${msg.date.toUTCString()}`,
    ...marked(msg.mark),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
  ].filter(Boolean)
  return Buffer.from([...headers, '', lines(Buffer.from(msg.text.replace(/\r?\n/g, '\r\n'), 'utf8')), ''].join('\r\n'), 'utf8')
}

/** "Session Hire <operations@sessionhire.com>", the name encoded when it needs to be. */
function addressLine(a: Address): string {
  const name = a.name?.trim()
  if (!name) return a.address
  const plain = /^[\w .'-]+$/.test(name)
  return `${plain ? name : encodedWord(name)} <${a.address}>`
}

/** Text as a header takes it: as it is when it's plain ASCII, else in UTF-8 encoded words no longer than a header line allows. */
export function encodedWord(s: string): string {
  if (/^[\x20-\x7e]*$/.test(s) && !/[=?]/.test(s)) return s
  const words: string[] = []
  let chunk = ''
  for (const c of s) {
    if (Buffer.byteLength(chunk + c, 'utf8') > 45) {
      words.push(`=?UTF-8?B?${Buffer.from(chunk, 'utf8').toString('base64')}?=`)
      chunk = ''
    }
    chunk += c
  }
  if (chunk) words.push(`=?UTF-8?B?${Buffer.from(chunk, 'utf8').toString('base64')}?=`)
  return words.join('\r\n ')
}

/** A header with a list in it, one entry a line after the first, so no line runs long. */
const fold = (name: string, entries: string[]) => `${name}${entries.join(',\r\n ')}`

/** Base64 in lines of 76, as a body part is written. */
const lines = (b: Buffer) => b.toString('base64').replace(/(.{76})/g, '$1\r\n')
