import { ACCEPT_NAME_LENGTH, ACCEPT_REF_LENGTH, changeAsks, CHANGES_NOTE_LENGTH, irishToday, MOST_CHANGE_ASKS, STOPPED, validUntil, type Quote } from '@sh/shared'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { Db, Queryable } from '../db.ts'
import type { DocumentFiles } from '../documents/files.ts'
import { describeDevice } from '../devices.ts'
import { QUOTE_CHANGES_ACTION, QUOTE_ONLINE_ACTION } from '../history-words.ts'
import { SIGN_IN_LIMIT } from '../http.ts'
import { emit, serverChange } from '../kernel.ts'
import { officeFor } from '../office/store.ts'
import { getProject } from '../projects/store.ts'
import { renderAcceptClosed, renderAcceptPage, type AcceptPage, type Standing } from './accept-page.ts'
import { jobAgain } from './hold.ts'
import { clientRoom, clientScreens, mayTurn, modelForClient } from './client-room.ts'
import { renderQuoteRoom, QUOTE_ROOM_POLICY } from './quote-room-page.ts'
import { fileNameFor, sheetFor } from './quote-email.ts'
import { quotePdf } from './quote-pdf.ts'
import { sendPicture } from './picture-routes.ts'
import { getQuote, getQuoteSettings, quoteByToken, quotesOf } from './store.ts'

/**
 * The client accepts a quote online (ADR 0121). Each version has a key of
 * its own, given when it's started, and its link, /q/<key>, is the only
 * credential, as a freelancer's is (ADR 0002). The link shows the quote as
 * it is now, and while it's with the client, its prices hold and nothing
 * newer has gone, a name and a tick accept it: the quote is marked
 * accepted as the office would mark it, with who typed their name and
 * when, in the history and on the quote.
 *
 * Off until the office turns it on under Admin (ADR 0048): until then the
 * link shows nothing of any quote, and takes nothing. The app sends
 * nothing here: the link reaches the client only in an email the office
 * sends, or pastes.
 */

class NotOpen extends Error {}
/** More requests for changes on one version than it keeps (MOST_CHANGE_ASKS). */
class TooMany extends Error {}

type Req = FastifyRequest<{ Params: { token: string } }>

/**
 * Where a version stands for its client: its job called off, accepted or turned down, replaced by a newer one, its prices
 * run out, or open. A job that's cancelled or lost comes first (user flows of 24 November 2026, gap 3): stopping a job
 * frees its crew, kit and vans and leaves its quote as sent, so the link asked for a yes to a job nobody was doing. With
 * `lock` the job's row is held, so a yes and a cancel at the same moment can't both land.
 */
export async function standingOf(q: Queryable, quote: Quote, today: string, lock = false): Promise<Standing> {
  if (quote.status === 'draft') return 'draft'
  const job = await getProject(q, quote.projectId, lock)
  if (job && STOPPED.includes(job.status)) return 'stopped'
  const versions = await quotesOf(q, quote.projectId)
  const current = versions.find((v) => v.invoicedOn) ?? versions.find((v) => v.status !== 'draft') ?? versions[0]
  if (current && current.id !== quote.id) return 'replaced'
  if (quote.status === 'accepted') return 'accepted'
  if (quote.status === 'declined') return 'declined'
  return validUntil(quote, today) < today ? 'lapsed' : 'open'
}

export function registerAcceptRoutes(app: FastifyInstance, db: Db, { files, onChange, now = () => new Date(), logo }: { files?: DocumentFiles; onChange?: () => void; now?: () => Date; logo?: () => Promise<{ data: Buffer; type: string } | undefined> } = {}) {
  const noStore = (reply: FastifyReply) => reply.header('cache-control', 'no-store').header('x-robots-tag', 'noindex')
  const html = (reply: FastifyReply, body: string, code = 200) => noStore(reply).code(code).type('text/html').send(body)

  /** The quote the link opens, while the office takes answers online; undefined for a link that opens nothing. */
  async function opened(req: Req): Promise<{ quote: Quote } | { closed: boolean }> {
    const quote = await quoteByToken(db.reads, req.params.token)
    if (!quote) return { closed: false }
    if (!(await getQuoteSettings(db.reads))?.acceptOnline) return { closed: true }
    return { quote }
  }

  async function show(req: Req, reply: FastifyReply, quote: Quote, extra: Pick<AcceptPage, 'typed' | 'wrong' | 'asking'> = {}, code = 200) {
    const today = irishToday(now())
    const [sheet, standing, office] = await Promise.all([sheetFor(db.reads, quote, today), standingOf(db.reads, quote, today), officeFor(db.reads)])
    return html(reply, renderAcceptPage({ sheet, standing, base: `/q/${req.params.token}`, office, turns: mayTurn(sheet, standing), ...extra }, validUntil(quote, today)), code)
  }

  app.get('/q/:token', async (req: Req, reply) => {
    const found = await opened(req)
    if (!('quote' in found)) return html(reply, renderAcceptClosed(await officeFor(db.reads), found.closed), 404)
    return show(req, reply, found.quote)
  })

  /** The company's logo on the client's PDF too (ADR 0139), when there is one. */
  const logoOrNot = async () => {
    const l = await logo?.().catch(() => undefined)
    return l ? { logo: l } : {}
  }

  /** The quote as the PDF the office would send, as it stands now. */
  app.get('/q/:token/pdf', async (req: Req, reply) => {
    const found = await opened(req)
    if (!('quote' in found) || found.quote.status === 'draft') return html(reply, renderAcceptClosed(await officeFor(db.reads), 'quote' in found || found.closed), 404)
    const sheet = await sheetFor(db.reads, found.quote, irishToday(now()))
    const name = fileNameFor(found.quote.number ?? null, sheet.job.name)
    const plain = name.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\x20-\x7e]|["\\]/g, '_')
    return noStore(reply)
      .type('application/pdf')
      .header('content-disposition', `inline; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name)}`)
      .send(await quotePdf({ ...sheet, ...(await logoOrNot()) }))
  })

  /** The picture of its screens in the venue (ADR 0326), for the page: as long as the page would show it. */
  app.get('/q/:token/picture', async (req: Req, reply) => {
    const found = await opened(req)
    const picture = 'quote' in found && found.quote.status !== 'draft' ? (await sheetFor(db.reads, found.quote, irishToday(now()))).picture : undefined
    if (!picture) return noStore(reply).code(404).type('text/plain').send('There is no picture here.')
    return sendPicture(reply, picture).header('x-robots-tag', 'noindex')
  })

  /** What of the picture they may turn (ADR 0336): asked each time, so it stops the moment the office, the venue or the quote says so. */
  const turned = async (req: Req) => {
    const found = await opened(req)
    if (!('quote' in found)) return undefined
    const today = irishToday(now())
    const [sheet, standing] = await Promise.all([sheetFor(db.reads, found.quote, today), standingOf(db.reads, found.quote, today)])
    return mayTurn(sheet, standing) ? { sheet, picture: found.quote.picture! } : undefined
  }

  app.get('/q/:token/3d', async (req: Req, reply) => {
    const on = await turned(req)
    // Nothing to turn any more: their quote says how it stands.
    if (!on) return noStore(reply).redirect(`/q/${encodeURIComponent(req.params.token)}`, 303)
    noStore(reply).header('content-security-policy', QUOTE_ROOM_POLICY)
    return reply.type('text/html').send(renderQuoteRoom(on.sheet, on.picture, `/q/${encodeURIComponent(req.params.token)}`))
  })

  app.get('/q/:token/3d/drawing', async (req: Req, reply) => {
    const on = await turned(req)
    noStore(reply)
    if (!on) return reply.code(404).send({ error: "This isn't shown in 3D any more. The quote has its picture." })
    const room = await clientRoom(db.reads, files, on.picture)
    return reply.send({ screens: clientScreens(on.picture, on.sheet.job.name, !!room), room: room?.drawing ?? null, model: !!room?.model })
  })

  app.get('/q/:token/3d/model', async (req: Req, reply) => {
    const on = await turned(req)
    noStore(reply)
    const room = on && (await clientRoom(db.reads, files, on.picture))
    if (!room?.model) return reply.code(404).send({ error: "This isn't shown in 3D any more. The quote has its picture." })
    return reply.type('model/gltf-binary').send(modelForClient(room.model))
  })

  app.post<{ Params: { token: string }; Body: URLSearchParams }>('/q/:token', { config: { rateLimit: SIGN_IN_LIMIT } }, async (req, reply) => {
    const found = await opened(req)
    if (!('quote' in found)) return html(reply, renderAcceptClosed(await officeFor(db.reads), found.closed), 404)
    const form = req.body instanceof URLSearchParams ? req.body : new URLSearchParams()
    const name = (form.get('name') ?? '').replace(/\s+/g, ' ').trim().slice(0, ACCEPT_NAME_LENGTH)
    const agreed = form.get('agree') === 'yes'
    // Their own reference, a purchase order number as a rule (user flows of 24 November 2026, gap 13): theirs to give or not.
    const ref = (form.get('ref') ?? '').replace(/\s+/g, ' ').trim().slice(0, ACCEPT_REF_LENGTH)
    const today = irishToday(now())
    const typed = { name, agreed, ref }
    // Two letters at least, as a name is; the tick is the yes.
    if (name.replace(/[^\p{L}]/gu, '').length < 2) return show(req, reply, found.quote, { typed, wrong: 'name' }, 422)
    if (!agreed) return show(req, reply, found.quote, { typed, wrong: 'agree' }, 422)

    const quote = found.quote
    const took = await serverChange(
      db,
      { name: QUOTE_ONLINE_ACTION, args: { id: quote.id, projectId: quote.projectId, name }, clientId: 'server', device: describeDevice(req.headers['user-agent']) },
      async (ctx) => {
        // Looked at again inside the change, as two presses or the office's own answer could have come first.
        const now = await getQuote(ctx.tx, quote.id, true)
        // Thrown, so the history's line goes back with it: nothing was accepted.
        if (!now || (await standingOf(ctx.tx, now, today, true)) !== 'open') throw new NotOpen()
        await ctx.tx.query(`UPDATE quotes SET status = 'accepted', answered_on = $2, accepted_name = $3, accepted_at = now(), accepted_ref = $4 WHERE id = $1`, [quote.id, today, name, ref || null])
        await emit(ctx, 'quote', quote.id, await getQuote(ctx.tx, quote.id))
        // Said yes to, its kit holds with no end (ADR 0194).
        await jobAgain(ctx, quote.projectId)
        return true
      }
    ).catch((err: unknown) => {
      if (err instanceof NotOpen) return false
      throw err
    })
    if (!took) {
      // Already accepted on this link (a second press) is a yes; anything else, the page as it stands, saying so.
      const again = await getQuote(db.reads, quote.id)
      if (again?.status === 'accepted') return reply.redirect(`/q/${req.params.token}`, 303)
      return show(req, reply, again ?? quote, { typed, wrong: 'gone' }, 409)
    }
    onChange?.()
    return reply.redirect(`/q/${req.params.token}`, 303)
  })

  /**
   * The client asks for changes (user flows of 14 December 2026, finding 5): their name and what they want changed, kept
   * on this version, on the office's To do as Amend the quote and on the bell of whoever has its Quoting step. Only while
   * the version is open to answer; the office answers with a new version, which the old link then points to. Asked again,
   * what they asked before is kept under it (ADR 0375): the page offers "Ask for more changes", which is more, not instead.
   */
  app.post<{ Params: { token: string }; Body: URLSearchParams }>('/q/:token/changes', { config: { rateLimit: SIGN_IN_LIMIT } }, async (req, reply) => {
    const found = await opened(req)
    if (!('quote' in found)) return html(reply, renderAcceptClosed(await officeFor(db.reads), found.closed), 404)
    const form = req.body instanceof URLSearchParams ? req.body : new URLSearchParams()
    const name = (form.get('name') ?? '').replace(/\s+/g, ' ').trim().slice(0, ACCEPT_NAME_LENGTH)
    const note = (form.get('note') ?? '').replace(/\r\n?/g, '\n').trim().slice(0, CHANGES_NOTE_LENGTH)
    const today = irishToday(now())
    const asking = { name, note }
    if (name.replace(/[^\p{L}]/gu, '').length < 2) return show(req, reply, found.quote, { asking, wrong: 'askName' }, 422)
    if (note.replace(/[^\p{L}\p{N}]/gu, '').length < 3) return show(req, reply, found.quote, { asking, wrong: 'askNote' }, 422)

    const quote = found.quote
    // The words go in the history too, so what was asked can be read there whatever came after it.
    const took = await serverChange(
      db,
      { name: QUOTE_CHANGES_ACTION, args: { id: quote.id, projectId: quote.projectId, name, note }, clientId: 'server', device: describeDevice(req.headers['user-agent']) },
      async (ctx) => {
        const now = await getQuote(ctx.tx, quote.id, true)
        if (!now || (await standingOf(ctx.tx, now, today, true)) !== 'open') throw new NotOpen()
        const earlier = changeAsks(now)
        if (earlier.length >= MOST_CHANGE_ASKS) throw new TooMany()
        await ctx.tx.query(`UPDATE quotes SET changes_name = $2, changes_at = now(), changes_note = $3, changes_earlier = $4::jsonb WHERE id = $1`, [quote.id, name, note, JSON.stringify(earlier)])
        await emit(ctx, 'quote', quote.id, await getQuote(ctx.tx, quote.id))
        return 'took' as const
      },
    ).catch((err: unknown) => {
      if (err instanceof NotOpen) return 'gone' as const
      if (err instanceof TooMany) return 'askMany' as const
      throw err
    })
    if (took !== 'took') return show(req, reply, (await getQuote(db.reads, quote.id)) ?? quote, { asking, wrong: took }, took === 'gone' ? 409 : 422)
    onChange?.()
    return reply.redirect(`/q/${req.params.token}#asked`, 303)
  })
}
