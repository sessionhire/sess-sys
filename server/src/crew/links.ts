import { FLY_GONE, dayLabel, irishClock, siteTimeId, commandSchemas, nameWithLength, pastFixes, readProductCode, eachDay, EURO_HINT, sinceYes, type SinceYes, normaliseNumber, PURCHASE_OPEN, feedCodeFor, feedPath, HOLDING, isDay, LATE_BY, lateDays, MAX_EXTRAS, newId, noTimesheetReason, OPEN, parseEuro, type CommandArgs, type CommandName, type LateBy, type CrewCall, type MutationResult, type Offer, type Person, type TimesheetExtra } from '@sh/shared'
import { drivesFor } from '../vehicles/drives.ts'
import { reportNews } from '../reports/store.ts'
import { callTimeOn, kindOf, linkPhotosUntil, FILE_TOO_BIG, hasPaymentDetails, maskPaymentDetails, NO_FILE, phoneWithCountry, readPaymentDetails, WEB_FILE, WRONG_FILE, type PaymentDetails, type PaymentField } from '@sh/shared'
import { asksPpsn } from '../applications/store.ts'
import { PAYMENT_DETAILS_ACTION } from '../history-words.ts'
import { OWN_PAGE } from './payment.ts'
import { serverChange } from '../kernel.ts'
import { keepPayment, openWithKeys, sealPayment, type PaymentKeys } from './payment.ts'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { applyMutation } from '../commands.ts'
import type { Db } from '../db.ts'
import { describeDevice } from '../devices.ts'
import { documentsSection } from '../documents/page.ts'
import { documentsOf } from '../documents/store.ts'
import { ownPagePath, publicOrigin, readCookie } from '../http.ts'
import { reportError } from '../monitoring.ts'
import { officeFor, timesheetAsking, usesTimesheets } from '../office/store.ts'
import { getPhase, getProjects } from '../projects/store.ts'
import { sendFeed, type Feeds } from './feeds.ts'
import { getLate, lateFor } from './late.ts'
import { renderGone, renderPage, type Flash, type Kept, type OnTheDay, type PagePayment, type PageWhatsApp } from './page.ts'
import { renderNoSheet, renderSheet, sheetFor } from './sheet.ts'
import { renderWiring, screensOfCall, wiringFor } from './wiring.ts'
import { awayFor, endedOn, getAway, getCall, getOffer, getPerson, heldByCall, heldElsewhereIn, jobsNotYetAgreed, offersFor, personByToken, yesLogs } from './store.ts'
import { renderTimesheet, type TimesheetPage } from './timesheet-page.ts'
import { paidOnFor } from '../finance/store.ts'
import { getTimesheet, timesheetsFor } from './timesheets.ts'
import { Refused } from '../kernel.ts'
import { getOwnCalendar, type OwnCalendars } from './own-calendars.ts'
import { leaveAheadFor } from '../leave/store.ts'
import { ownData } from '../privacy/own-data.ts'
import { renderOwnData } from '../privacy/own-data-page.ts'
import { getPurchase, openPurchases, purchasesFor } from '../purchases/store.ts'
import { renderPurchases } from './purchase-page.ts'
import { renderBroken, type BrokenPage } from './broken-page.ts'
import { debriefsBlock, renderDebrief, type DebriefPage } from './debrief-page.ts'
import { ranTheDayOn, ranTheDayOnJob } from '../debriefs/store.ts'
import { loadOutsBlock, renderLoadOut, type LoadOutPage } from './load-out-page.ts'
import { loadOutFor, loadOutList, loadOutsFor, type LinkLoadOutJob, type LoadOutLine } from '../load-outs/store.ts'
import { siteTimesBlock } from './site-time-page.ts'
import { linkTasks, tasksBlock } from './tasks-page.ts'
import { getTask } from '../tasks/store.ts'
import { getSiteTime } from '../site-times/store.ts'
import { renderHelp, type HelpPage } from './help-page.ts'
import { getAsset, getModel, numberUse } from '../stock/store.ts'
import { offersInvited, readLink } from '../calendar/store.ts'
import type { WhatsApp } from '../whatsapp/whatsapp.ts'
import { sendsDayCards } from '../push/day-cards.ts'
import type { WebPush } from '../push/webpush.ts'
import { clockBehind, onServerClock } from '../device-time.ts'
import { KEEP_SCRIPT } from './fly-keep.ts'
import { flyFor, flyLinks, flySheetsOfCall, renderFly } from './fly-page.ts'
import { phoneBlock, type PhoneOffer } from './phone-page.ts'
import { COOKIE, sha } from './sign-in-sessions.ts'

/**
 * A freelancer's private link, /f/<token>: their page, the answers they
 * post from it, their bookings' call sheets and timesheets, their calendar
 * feed and their data. The token is the only
 * credential, so every action checks the thing it touches belongs to the
 * link's person. Answers go through the same command handlers as the app,
 * so the same rules (first to accept, no double booking) hold.
 *
 * The calendar feed also has a read-only address of its own,
 * /cal/<code>.ics, safe to add to a shared calendar (ADR 0012).
 */

type Form = URLSearchParams
/**
 * The address after a post says which message to show, by code (m) or as
 * the refusal of the change just made (r), and where: the offer's card (o)
 * or their details (s). None of it is ever drawn as words.
 */
type Req = FastifyRequest<{ Params: { token: string; id?: string }; Querystring: { m?: string; r?: string; o?: string; s?: string; c?: string; number?: string; product?: string } }>

/** Where a post's message goes: a section of its own, the running-late card (ADR 0028), their documents (ADR 0029), their days off, their own calendar (ADR 0044), or else the offer's card. */
const SECTIONS = ['details', 'late', 'documents', 'away', 'calendar', 'payment'] as const

const today = (at = new Date()) => at.toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })

/**
 * Everything the pages say after a post, by the short code the address
 * carries (audit finding 21). The address used to carry the words
 * themselves, so anything typed into it was drawn on the page: escaped,
 * but drawn. Now a code the server doesn't know shows nothing.
 */
const SAID = {
  // Answering an offer.
  accepted: { ok: true, text: "Thanks, you're down for it. The office will confirm." },
  // Accepted after asking a different rate (audit, 20 October 2026, finding 6): said plainly which rate stands.
  'accepted-instead': { ok: true, text: "You're down for it at the rate offered, shown here; the rate you asked for is withdrawn. The office will confirm." },
  declined: { ok: true, text: "Thanks for letting us know. You're off this one." },
  // "Can't make it", the one name for it on both sides (UX sweep, 6 November 2026, move 6).
  'pulled-out': { ok: true, text: "Thanks for telling us you can't make it. You're off this one, and the office will find cover." },
  'rate-sent': { ok: true, text: 'Thanks, your rate has gone to the office.' },
  'tap-a-button': { ok: false, text: 'Tap Accept, Decline or Send rate.' },
  'tap-yes-or-no': { ok: false, text: 'Tap Accept or Decline.' },
  'tick-a-day': { ok: false, text: 'Tick at least one day, or press Decline.' },
  // A booking they hold has no Decline, only Can't make it (audit, 5 November 2026, finding 91).
  'tick-a-day-held': { ok: false, text: "Tick at least one day, or use Can't make it." },
  'no-rate': { ok: false, text: 'Put in the day rate you would do it for.' },
  'not-a-price': { ok: false, text: EURO_HINT },
  'not-your-offer': { ok: false, text: "That offer isn't one of yours." },
  'try-again': { ok: false, text: 'Something went wrong; please try again.' },
  // Their own details.
  'details-same': { ok: true, text: 'Nothing to change: those are the details we have.' },
  'details-saved': { ok: true, text: 'Saved. The office has your new details.' },
  // Their payment details (ADR 0193).
  'payment-saved': { ok: true, text: "Saved. They're locked, and the office can see you changed them." },
  'payment-removed': { ok: true, text: "Taken off. We'll ask you for them again before we pay you." },
  'payment-empty': { ok: false, text: 'Type your details first, or leave them as they are.' },
  'payment-off': { ok: false, text: "Payment details can't be kept here just now. Give them to the office instead." },
  'whatsapp-on': { ok: true, text: 'Done: your offers will come on WhatsApp too.' },
  'whatsapp-off': { ok: true, text: "Done: no more offers on WhatsApp. They'll still be here, and the office may still message you itself." },
  // Days they can't work.
  'days-off-added': { ok: true, text: "Got it. We won't offer you work on those days." },
  'days-off-removed': { ok: true, text: 'Removed. You can be offered work on those days again.' },
  'days-off-gone': { ok: true, text: 'Already removed.' },
  'check-the-dates': { ok: false, text: 'Check the dates and try again.' },
  'days-off-first': { ok: false, text: 'Put in the first day off.' },
  'days-off-first-real': { ok: false, text: "The first day off isn't a real date. Pick it again." },
  'days-off-last-real': { ok: false, text: "The last day off isn't a real date. Pick it again, or leave it empty for one day." },
  // Staff time off is leave, approved in the app (ADR 0024): a page kept from before can't mark days off around it (UX sweep, 6 November 2026, move 6).
  'days-off-staff': { ok: false, text: 'Staff ask for leave in the app, under Leave, where whoever approves time off sees it.' },
  // A timesheet.
  'timesheet-sent': { ok: true, text: "Thanks, it's gone to the office. You can change it until they approve it." },
  'not-your-booking': { ok: false, text: "That booking isn't one of yours." },
  // The company doesn't use timesheets (ADR 0090): what they worked goes to the office as before.
  'no-timesheets': { ok: false, text: "Timesheets aren't used here just now. The office keeps your days; ask them if anything's not right." },
  'tick-a-day-worked': { ok: false, text: 'Tick at least one day you worked.' },
  'say-what-for': { ok: false, text: 'Say what each extra is for.' },
  'extra-amount': { ok: false, text: 'Put in the amount for each extra, in euro.' },
  'too-many-extras': { ok: false, text: `There's room for ${MAX_EXTRAS} extras: put the rest together, or in the note.` },
  // Running late (ADR 0028).
  'late-sent': { ok: true, text: "Thanks. The office, and whoever's running the day, can see it now." },
  'late-how': { ok: false, text: "Tap roughly how late you'll be, or put in the time you'll be there." },
  'late-here': { ok: true, text: "Thanks. The office can see you're there." },
  // Sending a document (ADR 0029), from server/src/documents/routes.ts.
  'doc-sent': { ok: true, text: "Thanks, it's gone to the office. They'll check it, and it's on your list meanwhile." },
  'doc-no-file': { ok: false, text: NO_FILE },
  'doc-too-big': { ok: false, text: FILE_TOO_BIG },
  'doc-web-page': { ok: false, text: WEB_FILE },
  'doc-not-a-file': { ok: false, text: WRONG_FILE },
  'doc-not-on': { ok: false, text: "Sending documents here isn't switched on yet. For now, send a photo or a PDF of it to the office by WhatsApp or email." },
  'doc-not-yours': { ok: false, text: "That document isn't one of yours." },
  'doc-not-kept': { ok: false, text: "The file couldn't be kept just now, so nothing was sent. Try again in a minute." },
  // Their own calendar (ADR 0044).
  'calendar-shared': { ok: true, text: "Thanks. We've read your calendar, and the office can see when you're busy." },
  'calendar-stopped': { ok: true, text: "Stopped. We've deleted your calendar's address and the times we read from it." },
  // The purchase list (ADR 0108).
  'buy-asked': { ok: true, text: "Thanks, it's on the list. The office will see it, and you'll see here where it's at." },
  'buy-voted': { ok: true, text: 'Thanks, your vote is in.' },
  'buy-unvoted': { ok: true, text: 'Your vote is taken back.' },
  'buy-gone': { ok: false, text: "That request isn't on the purchase list any more." },
  'buy-settled': { ok: false, text: "That one's been ordered or settled, so it can't be voted for now." },
  // Broken or missing kit (audit, 5 November 2026, finding 75).
  // A job's debrief from the crew chief's link (ADR 0257, step 3).
  'debrief-saved': { ok: true, text: 'Thanks, the office has it. You can change it from here for a month.' },
  'debrief-plan': { ok: true, text: "Thanks: all went to plan. The office has it." },
  'debrief-gone': { ok: false, text: "That job isn't one to say how it went of here any more: a month has passed, or you're no longer its contact on the day." },
  // A job's load-out check (ADR 0302).
  'loadout-all': { ok: true, text: 'Thanks. The van is checked, with your name on it: everything on our list is on it.' },
  'loadout-short': { ok: true, text: "Thanks. The van is checked, and the warehouse and the office have what wasn't on it as missing from the job." },
  'loadout-gone': { ok: false, text: "That job's load-out isn't one to check here: it's too long over, or you're not the one running it." },
  // Hours on site (ADR 0284).
  'hours-arrived': { ok: true, text: 'Thanks, the office has the time you got there. Press Finished as you leave.' },
  'hours-left': { ok: true, text: 'Thanks, the office has your hours for today.' },
  'hours-not-yours': { ok: false, text: "That booking isn't one of yours." },
  // Tasks planned for them (ADR 0290).
  'task-done': { ok: true, text: 'Done. Thanks, the office can see it.' },
  'task-told': { ok: true, text: 'Thanks. The warehouse will check it off.' },
  'task-not-yours': { ok: false, text: "That task isn't one of yours any more." },
  'broken-told': { ok: true, text: "Thanks, the warehouse has it. It's on their repairs list with your name on it." },
  'broken-what': { ok: false, text: "Give its number from the label, or the product's name if it has no label." },
  'broken-no-number': { ok: false, text: "Nothing here has that number. Check the label, or give the product's name instead." },
  'broken-no-product': { ok: false, text: "There's no product called that. Give its number from the label, or the name as it's on our kit lists." },
} satisfies Record<string, { ok: boolean; text: string }>
type Said = keyof typeof SAID
/**
 * A sent document comes back to the page by address (server/src/documents/routes.ts), so a refusal about its file or
 * the day it runs out is said under that field by its code (UX sweep, 6 November 2026, move 5).
 */
const DOCUMENT_FIELDS = new Map<string, 'file' | 'expires'>([
  ['doc-no-file', 'file'],
  ['doc-too-big', 'file'],
  ['doc-web-page', 'file'],
  ['doc-not-a-file', 'file'],
  ['check-the-dates', 'expires'],
])
/** A link's token without anything a message stuck on its end: tokens are letters, digits, - and _ (newLinkToken). */
const tokenOnly = (token: string) => {
  // Walked back from the end rather than a regular expression, which a long run of punctuation would make slow.
  let end = token.length
  while (end > 0 && !/[A-Za-z0-9_-]/.test(token[end - 1]!)) end--
  return token.slice(0, end)
}
/** The id the page gives a days-off form: one of the app's own (newId). */
const AWAY_ID = /^[a-z0-9]{8,32}$/
type Refusal = Extract<MutationResult, { status: 'rejected' }>

/** The address's part for a message: its code, or the id of the change that was refused. */
const told = (what: Said | Refusal): Record<string, string> => (typeof what === 'string' ? { m: what } : { r: what.id })

interface FlyParams {
  token: string
  id: string
  fly: string
}
/** What a fly sheet's page sends (FLY_SCRIPT): its ticks by the command's own rules, or nothing where it isn't that. */
function flySaid(body: unknown, id: string, by: string) {
  const b = (body ?? {}) as { sentAt?: unknown; version?: unknown; openedAt?: unknown; ticks?: unknown }
  if (!Array.isArray(b.ticks) || b.ticks.length > 100) return undefined
  const ticks = b.ticks.map((t) => commandSchemas['flySheet.tick'].safeParse({ ...(t as object), id, by }))
  const open = b.openedAt === undefined ? undefined : commandSchemas['flySheet.open'].safeParse({ id, by, version: b.version, at: b.openedAt })
  if (open?.success === false || ticks.some((t) => !t.success)) return undefined
  return { sentAt: typeof b.sentAt === 'string' ? b.sentAt : undefined, open: open?.data, ticks: ticks.flatMap((t) => t.data ?? []) }
}

/** `demo`: the passcode-locked demo copy (ADR 0033), whose freelancer pages say so and lead back to choosing whose eyes to see the app through. */
export function registerCrewLinks(app: FastifyInstance, db: Db, onChange: () => void, feeds: Feeds, { demo = false, ownCalendars, whatsapp, paymentKeys, web }: { demo?: boolean; ownCalendars?: OwnCalendars; whatsapp?: WhatsApp; paymentKeys?: PaymentKeys; web?: Pick<WebPush, 'publicKey'> } = {}) {
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) =>
    done(null, new URLSearchParams(String(body)))
  )

  const base = (req: FastifyRequest, token: string) => `${publicOrigin(req)}${ownPagePath(req, token)}`

  /**
   * The message the address asks for: one of the pages' own, by its code,
   * or the refusal the server recorded for one of this link's own changes,
   * in the words the rules gave it (they name the job and the days). A code
   * it doesn't know, or someone else's change, shows nothing.
   */
  async function flashFor(personId: string, q: Req['query']): Promise<Omit<Flash, 'field' | 'extra'> | undefined> {
    const said = q.m && Object.hasOwn(SAID, q.m) ? SAID[q.m as Said] : undefined
    let refused: string | undefined
    if (!said && q.r && /^[\w-]{1,64}$/.test(q.r)) {
      const { rows } = await db.query<{ message: string | null }>(
        `SELECT result->'reason'->>'message' AS message FROM mutations WHERE id = $1 AND client_id = $2 AND status = 'rejected'`,
        [q.r, `link:${personId}`]
      )
      refused = rows[0]?.message ?? undefined
    }
    const text = said?.text ?? refused
    if (text === undefined) return undefined
    const section = SECTIONS.find((x) => x === q.s)
    // Sparks only for a yes just given, which the page takes off its address once they've played (23 November 2026).
    const celebrate = q.c === '1' && (q.m === 'accepted' || q.m === 'accepted-instead')
    return { ok: said?.ok ?? false, text, ...(q.o ? { offer: q.o } : {}), ...(section ? { section } : {}), ...(celebrate ? { celebrate } : {}) }
  }

  async function run<N extends CommandName>(req: FastifyRequest, personId: string, name: N, args: CommandArgs<N>): Promise<MutationResult> {
    const result = await applyMutation(
      db,
      `link:${personId}`,
      { id: newId(), name, args, createdAt: new Date().toISOString() },
      { via: 'link', device: describeDevice(req.headers['user-agent']) }
    )
    if (result.status === 'applied') onChange()
    return result
  }

  /**
   * After a post, back to the page with a message, so a refresh never
   * resubmits. An answer names its offer, so the page lands on that card
   * with the message in it.
   */
  const back = (reply: FastifyReply, token: string, what: Said | Refusal, offer?: string, celebrate = false) =>
    reply.redirect(`/f/${token}?${new URLSearchParams({ ...told(what), ...(offer ? { o: offer } : {}), ...(celebrate ? { c: '1' } : {}) })}${offer ? `#o-${offer}` : ''}`, 303)

  /** Back to Days you can't work, with the message over the list rather than at the top of the page (audit, 5 November 2026, finding 31). */
  const toAway = (reply: FastifyReply, token: string, what: Said | Refusal) =>
    reply.redirect(`/f/${token}?${new URLSearchParams({ ...told(what), s: 'away' })}#away`, 303)

  const noStore = (reply: FastifyReply) => reply.header('cache-control', 'no-store').header('x-robots-tag', 'noindex')

  /** A link that doesn't work any more, with the office's number and email to ask for a new one. */
  const gone = async (reply: FastifyReply) => reply.code(404).type('text/html').send(renderGone(await officeFor(db)))

  /** A refusal in words: one of the pages' own, or the reason the rules gave. */
  const reasonOf = (what: Said | Refusal) => (typeof what === 'string' ? SAID[what].text : what.reason.message)

  /**
   * A refused post (rule 11): the page drawn again at once, with the reason
   * where the form is and everything typed still in it, rather than a
   * redirect, which could carry only the reason. The form's address ends in
   * its place on the page, so the browser lands there.
   */
  const refused = async (req: Req, reply: FastifyReply, person: Person, what: Said | Refusal, kept: Kept, where: Pick<Flash, 'offer' | 'section' | 'field'>) =>
    noStore(reply)
      .code(422)
      .type('text/html')
      .send(await home(req, person, { ok: false, text: reasonOf(what), ...where }, kept))

  /**
   * What changed on each of these bookings since its person said yes, while it's news, by offer (UX sweep, 6 November
   * 2026, move 6): one read of the log for them all, and nothing written for the opening.
   */
  async function sinceYesFor(booked: readonly { offer: Offer; call: CrewCall }[], at: Date): Promise<Map<string, SinceYes>> {
    const since = new Map<string, SinceYes>()
    for (const [id, log] of await yesLogs(db, booked, at)) {
      const said = sinceYes(log.yes, log.before, log.steps, at)
      if (said) since.set(id, said)
    }
    return since
  }

  /** Their page, with a message, and with what a refused post typed drawn back into its form. */
  async function home(req: Req, person: Person, flash: Flash | undefined, kept?: Kept): Promise<string> {
    const rows = await offersFor(db, person.id)
    const held = await heldByCall(db, rows.map((r) => r.call))
    // One moment for the whole page: its day, and what's still news on it.
    const at = new Date()
    const now = today(at)
    // Jobs the client hasn't said yes to yet: an offer on one asks them to hold the day, and the page says so with it (ADR 0150).
    const holds = await jobsNotYetAgreed(db, rows.map((r) => r.call.projectId))
    const jobs = rows.map(({ offer, call }) => {
      const byDay = held.get(call.id)!
      // Days they hold on another job, for the picker to leave unticked and say so (audit finding 21), where there's still an answer to give.
      // Worked out from the offers just read, as the rules work it out, so a person offered many jobs costs no query more.
      const busy: Record<string, string> = {}
      if ((OPEN.includes(offer.status) || offer.status === 'accepted') && call.status === 'open' && call.end >= now)
        for (const c of heldElsewhereIn(rows, eachDay(call.start, call.end), call.id)) for (const d of c.days) busy[d] = c.project
      return { offer, call, openDays: Object.keys(byDay).filter((d) => byDay[d]! < call.needed), busy, hold: !!call.projectId && holds.has(call.projectId) }
    })
    const feed = `${publicOrigin(req)}${feedPath(await feedCodeFor(person.linkToken))}`
    // A day they hold, from 6pm the evening before (ADR 0028): what they've said about being late, and who to ring if it won't send.
    const onTheDay: OnTheDay[] = []
    for (const { offer, call } of rows) {
      if (!HOLDING.includes(offer.status) || call.status !== 'open') continue
      const days = lateDays(offer.days)
      if (!days.length) continue
      const said = (await Promise.all(days.map((d) => lateFor(db, offer.id, d)))).filter((l) => l !== undefined)
      const phase = call.phaseId ? await getPhase(db, call.phaseId) : undefined
      const lead = phase?.contactId && phase.contactId !== person.id ? await getPerson(db, phase.contactId) : undefined
      onTheDay.push({ offer, call, days, said, contact: lead && !lead.archived ? { name: lead.name, phone: lead.phone } : null })
    }
    return renderPage({
      person,
      jobs,
      away: await awayFor(db, person.id),
      base: base(req, person.linkToken),
      signedInAs: req.signedInAs,
      feed,
      flash,
      kept,
      today: now,
      now: at,
      ended: await endedOn(db, rows.map((r) => r.offer)),
      since: await sinceYesFor(rows.filter(({ offer, call }) => HOLDING.includes(offer.status) && call.status === 'open' && call.end >= now), at),
      ...(await (async () => {
        const timesheets = await timesheetsFor(db, person.id)
        return { timesheets, paid: await paidOnFor(db, [...timesheets.keys()]) }
      })()),
      ...(await (async () => {
        const asking = await timesheetAsking(db)
        return { noTimesheets: !asking, asking: asking ?? undefined }
      })()),
      office: await officeFor(db),
      onTheDay,
      // Jobs they ran the day on, to say how they went (ADR 0257, step 3): offered here, never sent.
      // Their bookings today, to say when they got there and left (ADR 0284): offered here, never sent.
      hours: person.archived
        ? ''
        : siteTimesBlock(
            base(req, person.linkToken),
            await Promise.all(
              rows
                .filter(({ offer, call }) => offer.status === 'confirmed' && call.status === 'open' && !!call.projectId && offer.days.includes(now))
                .map(async ({ offer, call }) => {
                  const said = await getSiteTime(db, siteTimeId(offer.id, now))
                  return { offerId: offer.id, job: call.project, role: call.role, callTime: callTimeOn(call, now), arrived: said?.arrived ?? null, left: said?.left ?? null }
                }),
            ),
          ),
      // Their calls sent to the phone they're signed in on (ADR 0345).
      phone: phoneBlock(base(req, person.linkToken), await phoneFor(req, person)),
      // What the office planned for them (ADR 0290): offered here, never sent.
      tasks: person.archived ? '' : tasksBlock(base(req, person.linkToken), await linkTasks(db, person.id, now), now),
      loadOuts: person.archived ? '' : loadOutsBlock(
            base(req, person.linkToken),
            await loadOutsToOffer(person.id, now, [...new Set(rows.filter(({ offer, call }) => (offer.status === 'accepted' || offer.status === 'confirmed') && !!call.projectId).map(({ call }) => call.projectId!))]),
            now,
          ),
      debriefs: person.archived ? '' : debriefsBlock(base(req, person.linkToken), await ranTheDayOn(db, person.id, now), now),
      drives: await drivesFor(db, person.id, now),
      reportNews: await reportNews(db, person.id),
      // The jobs they can put photos on (gap 11): a booking of theirs from its first day until a week after its last, where files can be kept.
      ...(await (async () => {
        if (!app.documents.on || person.archived) return {}
        const open = rows.flatMap(({ offer, call }) => {
          const until = linkPhotosUntil(offer, call, now)
          return until && call.projectId ? [{ offerId: offer.id, jobId: call.projectId, until }] : []
        })
        if (!open.length) return {}
        const named = new Map((await getProjects(db, open.map((o) => o.jobId))).map((p) => [p.id, p]))
        const seen = new Set<string>()
        const photos = open.flatMap((o) => {
          const job = named.get(o.jobId)
          if (!job || kindOf(job) === 'errand' || kindOf(job) === 'meeting' || seen.has(o.jobId)) return []
          seen.add(o.jobId)
          return [{ offerId: o.offerId, job: job.name, until: o.until }]
        })
        return photos.length ? { photos } : {}
      })()),
      demo,
      ownCalendar: await getOwnCalendar(db, person.id),
      // Crew invites on (ADR 0009) and an address to send them to: the page says who they come from, and what to do when Google holds the
      // first one back, under the offers an invite has gone for (audit of 12 November 2026, finding 1): none goes for a job brought in
      // from a calendar or a call that isn't part of a job, and the switch alone doesn't say so.
      ...(await (async () => {
        const link = await readLink(db)
        const on = link?.state === 'on' && link.invites && link.calendarId !== null && link.accountEmail && person.email?.trim()
        return on ? { invites: { from: link.accountEmail!, to: person.email!.trim(), offers: await offersInvited(db, rows.map((r) => r.offer.id), now) } } : {}
      })()),
      // Offers on WhatsApp (ADR 0125): said, with the way to turn them off or on, once the office sends them to this person's number.
      whatsapp: await whatsappFor(person),
      // Their payment details (ADR 0193), masked, while the server can lock new ones.
      payment: await paymentFor(person),
      // A member of staff's time off is their leave (ADR 0024), read from the requests rather than the days it marks off.
      ...(person.kind === 'staff' ? { leave: await leaveAheadFor(db, person.id, now) } : {}),
      // Their documents (ADR 0029), with forms to send a new one where the server can keep files.
      purchases: await openPurchases(db),
      documents: documentsSection({ person, list: await documentsOf(db, person.id), files: app.documents.on, base: base(req, person.linkToken), today: now, flash }),
    })
  }

  /**
   * Offers on WhatsApp on their page (ADR 0125): drawn once the office sends offers there and this person's mobile would
   * get them, whether or not they've turned them off; in test mode, only for the numbers being tried.
   */
  async function whatsappFor(person: Person): Promise<PageWhatsApp | undefined> {
    if (!whatsapp?.configured || person.archived) return undefined
    const to = await whatsapp.reach(db, { ...person, whatsappOff: false })
    return to ? { on: !person.whatsappOff, to: person.phone ?? '' } : undefined
  }

  /** Their calls on this phone (ADR 0345): offered while the office sends them, to someone signed in here, never by the link alone. */
  async function phoneFor(req: Req, person: Person): Promise<PhoneOffer | undefined> {
    const secret = req.signedInAs && readCookie(req, COOKIE)
    if (!secret || !web || person.archived || !(await sendsDayCards(db.reads))) return undefined
    return { key: await web.publicKey(), who: sha(`phone:${sha(secret)}`).slice(0, 16) }
  }

  /** Their payment details for their page (ADR 0193): masked, and only while the server can lock new ones. */
  async function paymentFor(person: Person): Promise<PagePayment | undefined> {
    if (!paymentKeys?.current || person.archived) return undefined
    const { rows } = await db.query<{ sealed: string }>('SELECT sealed FROM payment_details WHERE person_id = $1', [person.id])
    const opened = rows[0] ? openWithKeys(paymentKeys, rows[0].sealed) : undefined
    return { ppsn: (await asksPpsn(db)) || !!opened?.details.ppsn, ...(opened ? { masked: maskPaymentDetails(opened.details) } : {}) }
  }

  /** Kept, or taken off, by them on their own page: in the history as theirs, and the office's card says so (ADR 0193). */
  const keepTheirs = (req: Req, person: Person, sealed: string | null) =>
    serverChange(db, { name: PAYMENT_DETAILS_ACTION, args: { personId: person.id, ...(sealed ? {} : { gone: true }) }, link: person.id, device: describeDevice(req.headers['user-agent']) }, (ctx) =>
      keepPayment(ctx.tx, person.id, sealed, `${person.name} ${OWN_PAGE}`)
    )

  // Their payment details, theirs to give and correct (ADR 0193): typed afresh each time, as the page shows them only masked.
  app.post('/f/:token/payment', async (req: Req, reply) => {
    noStore(reply)
    const person = await personByToken(db, req.params.token)
    if (!person || person.archived) return gone(reply)
    const toSection = (what: Said) => reply.redirect(`/f/${person.linkToken}?${new URLSearchParams({ ...told(what), s: 'payment' })}#payment`, 303)
    const key = paymentKeys?.current
    if (!key) return toSection('payment-off')
    const form = (req.body ?? new URLSearchParams()) as Form
    const ppsn = await asksPpsn(db)
    const typed = Object.fromEntries(
      (['ppsn', 'vatNumber', 'accountName', 'iban', 'bic'] as const).map((f) => [f, f === 'ppsn' && !ppsn ? '' : (form.get(f) ?? '').slice(0, 200)])
    ) as unknown as PaymentDetails
    const kept = { form: 'payment', values: form }
    const read = readPaymentDetails(typed)
    if (!read.ok) {
      const [field, text] = Object.entries(read.errors)[0] as [PaymentField, string]
      return refused(req, reply, person, { id: '', status: 'rejected', reason: { code: 'invalid', message: text } }, kept, { section: 'payment', field })
    }
    // Empty is not a way to take them off by mistake: that's its own button.
    if (!hasPaymentDetails(read.details)) return refused(req, reply, person, 'payment-empty', kept, { section: 'payment' })
    await keepTheirs(req, person, sealPayment(key, read.details))
    onChange()
    return toSection('payment-saved')
  })

  app.post('/f/:token/payment/remove', async (req: Req, reply) => {
    noStore(reply)
    const person = await personByToken(db, req.params.token)
    if (!person || person.archived) return gone(reply)
    const { rows } = await db.query('SELECT 1 FROM payment_details WHERE person_id = $1', [person.id])
    if (rows.length) {
      await keepTheirs(req, person, null)
      onChange()
    }
    return reply.redirect(`/f/${person.linkToken}?${new URLSearchParams({ ...told('payment-removed'), s: 'payment' })}#payment`, 303)
  })

  app.get('/f/:token', async (req: Req, reply) => {
    noStore(reply)
    const person = await personByToken(db, req.params.token)
    // A full stop or bracket picked up with the link from a message isn't part of it (audit, 5 November 2026, finding 66).
    const bare = tokenOnly(req.params.token)
    if (!person && bare !== req.params.token && (await personByToken(db, bare))) return reply.redirect(`/f/${bare}`, 303)
    if (!person) return gone(reply)
    const flash = await flashFor(person.id, req.query)
    const field = flash?.section === 'documents' && !flash.ok ? DOCUMENT_FIELDS.get(req.query.m ?? '') : undefined
    return reply.type('text/html').send(await home(req, person, flash && field ? { ...flash, field } : flash))
  })

  // Anything else under a link: a slash on the end goes to the same place without it, and a part of the address that isn't
  // one goes to their page, rather than a bare "Not found" in code (audit, 5 November 2026, finding 66).
  app.get('/f/*', async (req: Req, reply) => {
    noStore(reply)
    const path = req.url.split('?')[0]!
    const query = req.url.slice(path.length)
    const trimmed = path.replace(/\/+$/, '')
    if (trimmed !== path && trimmed.length > '/f/'.length) return reply.redirect(trimmed + query, 303)
    const token = tokenOnly(decodeURIComponent(path.slice('/f/'.length).split('/')[0] ?? ''))
    const person = await personByToken(db, token)
    if (!person) return gone(reply)
    return reply.redirect(`/f/${person.linkToken}`, 303)
  })

  // A booking's call sheet (ADR 0021): only the person's own, while it's going ahead.
  app.get('/f/:token/sheet/:id', async (req: Req, reply) => {
    noStore(reply)
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const sheet = await sheetFor(db, person.id, req.params.id ?? '')
    if (!sheet) return reply.code(404).type('text/html').send(renderNoSheet(base(req, person.linkToken)))
    const callId = req.params.id ?? ''
    const own = base(req, person.linkToken)
    const extras = {
      screens: await screensOfCall(db, callId),
      fly: flyLinks(await flySheetsOfCall(db, callId), own, callId, person.id),
      // On every call sheet, so one that had a fly sheet lets go of the copy on the phone.
      keeps: `<script>${KEEP_SCRIPT}</script>`,
    }
    return reply.type('text/html').send(renderSheet(sheet, own, await officeFor(db), callId, extras))
  })

  // One of the job's fly sheets (ADR 0390), for whoever the call sheet is for. What it's kept on the phone by goes with it.
  app.get<{ Params: FlyParams }>('/f/:token/sheet/:id/fly/:fly', async (req, reply) => {
    noStore(reply)
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const own = base(req, person.linkToken)
    const page = await flyFor(db, person.id, req.params.id, req.params.fly)
    if (!page) return reply.code(404).type('text/html').send(renderNoSheet(own, 'call sheet', "That fly sheet isn't here for you: it may have been taken down, or you may not be booked on the job any more."))
    return reply
      .header('x-fly-version', String(page.issue.version))
      .header('x-fly-name', encodeURIComponent(`${page.sheet.name}, ${page.job}`))
      .header('x-keep-until', page.keepUntil)
      .type('text/html')
      .send(renderFly(page, own, req.params.id))
  })

  // What the page has to say, and where the sheet stands now: ticks made since it last got through, each at the time it was
  // made, and that they have this version. Asked every half a minute while the page is open, so with nothing to say it only reads.
  app.post<{ Params: FlyParams; Body: unknown }>('/f/:token/sheet/:id/fly/:fly', { bodyLimit: 32 * 1024 }, async (req, reply) => {
    noStore(reply)
    const person = await personByToken(db, req.params.token)
    const page = person && (await flyFor(db, person.id, req.params.id, req.params.fly))
    if (!person || !page) return reply.code(404).send({ error: FLY_GONE })
    const said = flySaid(req.body, page.sheet.id, person.id)
    if (!said) return reply.code(400).send({ error: "That didn't read as ticks on a fly sheet." })
    const now = Date.now()
    const behind = clockBehind(said.sentAt, now)
    if (said.open) await run(req, person.id, 'flySheet.open', onServerClock('flySheet.open', said.open, behind, now))
    for (const t of said.ticks) await run(req, person.id, 'flySheet.tick', onServerClock('flySheet.tick', t, behind, now))
    const after = said.ticks.length ? await flyFor(db, person.id, req.params.id, page.sheet.id) : page
    return after ? after.state : reply.code(404).send({ error: FLY_GONE })
  })

  // The wiring plan of the LED screens on that job's quote (ADR 0212): for whoever the call sheet is for, drawn here
  // because their phone is never sent a quote to draw it from.
  app.get('/f/:token/sheet/:id/wiring', async (req: Req, reply) => {
    noStore(reply)
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    // How this person asked for each screen to be cabled, if they did (ADR 0214): in the address alone, and kept nowhere.
    // With nothing asked, each is cabled as the office has it with the job (ADR 0217).
    const wiring = await wiringFor(db, person.id, req.params.id ?? '', new URLSearchParams(req.url.split('?')[1] ?? ''))
    if (!wiring) return reply.code(404).type('text/html').send(renderNoSheet(base(req, person.linkToken), 'call sheet', "There's no wiring plan here for you: you may not be booked on it any more, or the job has no LED screen on its quote now."))
    const { WIRING_CSS, wiringPaper } = await import('@sh/shared/led-wiring')
    return reply.type('text/html').send(renderWiring(wiring, base(req, person.linkToken), req.params.id ?? '', WIRING_CSS, wiringPaper(wiring.sheets)))
  })

  /** A booking's timesheet page, with a message, and with what a refused post typed drawn back into the form. */
  async function timesheetPage(req: Req, person: Person, offer: Offer, call: CrewCall, flash: TimesheetPage['flash'], kept?: URLSearchParams) {
    return renderTimesheet({
      offer,
      call,
      timesheet: await getTimesheet(db, offer.id),
      paidOn: (await paidOnFor(db, [offer.id])).get(offer.id) ?? null,
      why: noTimesheetReason(offer, call, person, today(), (await timesheetAsking(db)) ?? undefined),
      staff: person.kind === 'staff',
      base: base(req, person.linkToken),
      flash,
      kept,
      office: await officeFor(db),
    })
  }

  // A booking's timesheet (ADR 0022): the person's own, from its first day. None while the company doesn't use them (ADR 0090).
  app.get('/f/:token/timesheet/:id', async (req: Req, reply) => {
    noStore(reply)
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    // Said as the post says it, not as if the booking had gone (audit, 5 November 2026, finding 67).
    if (!(await usesTimesheets(db))) return reply.code(404).type('text/html').send(renderNoSheet(base(req, person.linkToken), 'timesheet', SAID['no-timesheets'].text))
    const offer = await getOffer(db, req.params.id ?? '')
    const call = offer && offer.personId === person.id ? await getCall(db, offer.callId) : undefined
    if (!offer || !call) return reply.code(404).type('text/html').send(renderNoSheet(base(req, person.linkToken), 'timesheet'))
    return reply.type('text/html').send(await timesheetPage(req, person, offer, call, await flashFor(person.id, req.query)))
  })

  app.post('/f/:token/timesheet/:id', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const offer = await getOffer(db, req.params.id ?? '')
    if (!offer || offer.personId !== person.id) return back(reply, person.linkToken, 'not-your-booking')
    if (!(await usesTimesheets(db))) return back(reply, person.linkToken, 'no-timesheets')
    const again = (what: Said | Refusal) => reply.redirect(`/f/${person.linkToken}/timesheet/${encodeURIComponent(offer.id)}?${new URLSearchParams(told(what))}`, 303)
    const form = (req.body ?? new URLSearchParams()) as Form
    // A refusal keeps the days, extras and note as they were typed (rule 11).
    const call = await getCall(db, offer.callId)
    // A refusal about the days, or about one extra, by its place among the ones filled in, is said under it (audit, 20 October 2026, finding 90).
    const turnedDown = async (what: Said | Refusal, about: Pick<NonNullable<TimesheetPage['flash']>, 'extra' | 'field'> = {}) =>
      call ? noStore(reply).code(422).type('text/html').send(await timesheetPage(req, person, offer, call, { ok: false, text: reasonOf(what), ...about }, form)) : again(what)
    const days = form.getAll('days')
    if (days.length === 0) return turnedDown('tick-a-day-worked', { field: 'days' })
    const whats = form.getAll('what')
    const euros = form.getAll('euro')
    const extras: TimesheetExtra[] = []
    for (let i = 0; i < Math.max(whats.length, euros.length); i++) {
      const what = (whats[i] ?? '').trim().slice(0, 100)
      const typed = (euros[i] ?? '').trim()
      if (!what && !typed) continue
      if (!what) return turnedDown('say-what-for', { extra: extras.length })
      // As typed on a phone: "€12.50", "12,50" or "1,250" all read as a person means them (audit finding 15).
      const amount = parseEuro(typed)
      if (amount.reason !== undefined || !amount.cents) return turnedDown('extra-amount', { extra: extras.length })
      extras.push({ what, cents: amount.cents })
    }
    if (extras.length > MAX_EXTRAS) return turnedDown('too-many-extras')
    const note = (form.get('note') ?? '').slice(0, 1000)
    const result = await run(req, person.id, 'timesheet.send', { id: offer.id, days, extras, note })
    if (result.status === 'rejected') return turnedDown(result)
    return again('timesheet-sent')
  })

  app.post('/f/:token/offers/:id', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const offer = await getOffer(db, req.params.id!)
    if (!offer || offer.personId !== person.id) return back(reply, person.linkToken, 'not-your-offer')
    const form = (req.body ?? new URLSearchParams()) as Form
    // A refusal keeps the days ticked, the rate and the note as they were typed, in the offer's card (rule 11), and one
    // about the days or the rate is said under them, not at the top of the card (audit, 20 October 2026, finding 90).
    const turnedDown = (what: Said | Refusal, field?: 'days' | 'rate') =>
      refused(req, reply, person, what, { form: `offer:${offer.id}`, values: form }, { offer: offer.id, ...(field ? { field } : {}) })
    let answer = form.get('answer')
    // Enter in the rate field presses the form's hidden first button. With a rate that's a counter; without one there's only a tap to ask for. Never an accept.
    if (answer === 'implicit') {
      // Staff have no rate to send (audit finding 21), so there are only two buttons to name.
      if (!(form.get('rate') ?? '').trim()) return turnedDown(person.kind === 'staff' ? 'tap-yes-or-no' : 'tap-a-button')
      answer = 'counter'
    }
    const note = (form.get('note') ?? '').slice(0, 1000)
    const picked = form.getAll('days')
    if (form.get('picker') && picked.length === 0 && answer !== 'decline')
      return turnedDown(offer.status === 'accepted' || offer.status === 'confirmed' ? 'tick-a-day-held' : 'tick-a-day', 'days')
    const days = picked.length ? picked : null

    let result: MutationResult
    if (answer === 'accept') result = await run(req, person.id, 'offer.respond', { id: offer.id, answer: 'accept', days, note })
    else if (answer === 'decline') result = await run(req, person.id, 'offer.respond', { id: offer.id, answer: 'decline', note })
    // "Can't make it" (audit finding 10): a job they had said yes to, given back.
    else if (answer === 'pullOut') result = await run(req, person.id, 'offer.respond', { id: offer.id, answer: 'pullOut', note })
    else if (answer === 'counter') {
      // Staff are paid through payroll, so their page has no rate to send (audit finding 21), and a post that sends one anyway is asked for a tap.
      if (person.kind === 'staff') return turnedDown('tap-yes-or-no')
      // "€300", "1,250" or "1 250,50" read as the person means them (audit finding 15); anything else says what to put in.
      const rate = parseEuro(form.get('rate') ?? '')
      if (rate.reason !== undefined) return turnedDown('not-a-price', 'rate')
      if (!rate.cents) return turnedDown('no-rate', 'rate')
      result = await run(req, person.id, 'offer.respond', { id: offer.id, answer: 'counter', counterRateCents: rate.cents, days, note })
    } else return back(reply, person.linkToken, 'try-again')

    if (result.status === 'rejected') return turnedDown(result)
    const said: Said = answer === 'accept' ? (offer.status === 'countered' ? 'accepted-instead' : 'accepted') : answer === 'decline' ? 'declined' : answer === 'pullOut' ? 'pulled-out' : 'rate-sent'
    // A pull-out leaves the card for "Offers that ended", so its message goes at the top. A first yes to an offer, not a
    // change to the days of one already said yes to, gets a burst of sparks over its card (23 November 2026).
    const yes = answer === 'accept' && (offer.status === 'offered' || offer.status === 'countered')
    return back(reply, person.linkToken, said, answer === 'pullOut' ? undefined : offer.id, yes)
  })

  /**
   * Running late (ADR 0028), on a day they hold: roughly how late or the
   * time they'll be there, and a note. Said again, it replaces what was
   * said. The message lands in the running-late card.
   */
  app.post('/f/:token/late', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const form = (req.body ?? new URLSearchParams()) as Form
    const offer = await getOffer(db, form.get('offer') ?? '')
    if (!offer || offer.personId !== person.id) return back(reply, person.linkToken, 'not-your-booking')
    const inCard = (what: Said | Refusal) => reply.redirect(`/f/${person.linkToken}?${new URLSearchParams({ ...told(what), s: 'late', o: offer.id })}#late-${offer.id}`, 303)
    const typed = form.get('by') ?? ''
    const by = (LATE_BY as readonly string[]).includes(typed) ? (typed as LateBy) : null
    const arriveAt = (form.get('at') ?? '').trim() || null
    // A refusal keeps how late, the time and the note as they were typed, in the running-late card (rule 11).
    const turnedDown = (what: Said | Refusal) => refused(req, reply, person, what, { form: `late:${offer.id}`, values: form }, { section: 'late', offer: offer.id })
    if (!by && !arriveAt) return turnedDown('late-how')
    const day = form.get('day') ?? ''
    // The same record each time, so the office sees one line for the day, however often it changes.
    const was = isDay(day) ? await lateFor(db, offer.id, day) : undefined
    const note = (form.get('note') ?? '').trim().slice(0, 200)
    const result = await run(req, person.id, 'late.say', { id: was?.id ?? newId(), offerId: offer.id, day, by, arriveAt, note })
    return result.status === 'rejected' ? turnedDown(result) : inCard('late-sent')
  })

  app.post('/f/:token/late/here', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const form = (req.body ?? new URLSearchParams()) as Form
    const late = await getLate(db, form.get('id') ?? '')
    if (!late || late.personId !== person.id) return back(reply, person.linkToken, 'not-your-booking')
    const result = await run(req, person.id, 'late.arrived', { id: late.id })
    return reply.redirect(`/f/${person.linkToken}?${new URLSearchParams({ ...told(result.status === 'rejected' ? result : 'late-here'), s: 'late', o: late.offerId })}#late-${late.offerId}`, 303)
  })

  // Their own phone (audit finding 7). Only what differs is sent, so the history can say which changed; an email from a page
  // from before audit finding 12 is sent too, and refused in plain words.
  app.post('/f/:token/details', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const inSection = (what: Said | Refusal) => reply.redirect(`/f/${person.linkToken}?${new URLSearchParams({ ...told(what), s: 'details' })}#details`, 303)
    const form = (req.body ?? new URLSearchParams()) as Form
    // A field the form didn't send is left alone; one sent empty is cleared.
    const typed = (name: string) => (form.has(name) ? form.get(name)!.trim().slice(0, 200) || null : undefined)
    const changes: CommandArgs<'person.contact'> = { id: person.id }
    const email = typed('email')
    // The number typed as at home with its country picked beside it (ADR 0190), in international form once it reads.
    const country = typed('country')
    const asTyped = typed('phone')
    const read = asTyped && country ? phoneWithCountry(country, asTyped) : undefined
    const phone = read && read.problem === undefined && read.phone ? read.phone : asTyped
    if (email !== undefined && email !== person.email) changes.email = email
    if (phone !== undefined && phone !== person.phone) changes.phone = phone
    if (changes.email === undefined && changes.phone === undefined) return inSection('details-same')
    const result = await run(req, person.id, 'person.contact', changes)
    // A refusal keeps the number as it was typed (rule 11), and one of the number is said under it. One about an email
    // from an old page, which has no field for it, is said above the form.
    if (result.status === 'rejected')
      return refused(req, reply, person, result, { form: 'details', values: form }, { section: 'details', ...(result.reason.code === 'invalid' && changes.email === undefined ? { field: 'phone' } : {}) })
    return inSection('details-saved')
  })

  // Offers on WhatsApp, on or off (ADR 0125): theirs to choose, said in their details.
  app.post('/f/:token/whatsapp', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const form = (req.body ?? new URLSearchParams()) as Form
    const on = form.get('on') === 'yes'
    const result = await run(req, person.id, 'person.whatsapp', { id: person.id, on })
    if (result.status === 'rejected') return refused(req, reply, person, result, { form: 'whatsapp', values: form }, { section: 'details' })
    return reply.redirect(`/f/${person.linkToken}?${new URLSearchParams({ m: on ? 'whatsapp-on' : 'whatsapp-off', s: 'details' })}#details`, 303)
  })

  // The purchase list (ADR 0108): the same list as Stock › Purchase list in the app, to see, ask on and vote, as the link's person.
  const buyPage = async (req: Req, person: Person, flash?: Parameters<typeof renderPurchases>[0]['flash'], kept?: URLSearchParams) =>
    renderPurchases({ requests: await purchasesFor(db, person.id), department: person.department ?? null, base: base(req, person.linkToken), today: today(), office: await officeFor(db), flash, kept })

  app.get('/f/:token/buy', async (req: Req, reply) => {
    noStore(reply)
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const said = req.query.m && Object.hasOwn(SAID, req.query.m) && (req.query.m.startsWith('buy-') || req.query.m === 'try-again') ? SAID[req.query.m as Said] : undefined
    return reply.type('text/html').send(await buyPage(req, person, said))
  })

  const toBuy = (reply: FastifyReply, token: string, what: Said, at?: string) =>
    reply.redirect(`/f/${token}/buy?${new URLSearchParams({ m: what })}${at ? `#p-${at}` : ''}`, 303)

  app.post('/f/:token/buy', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const form = (req.body ?? new URLSearchParams()) as Form
    // The page gives the form an id of its own, so the same form sent twice (a double tap, the browser resending it) asks once.
    const given = form.get('id') ?? ''
    const id = AWAY_ID.test(given) ? given : newId()
    if (await getPurchase(db, id)) return toBuy(reply, person.linkToken, 'buy-asked', id)
    const ask = {
      id,
      title: form.get('title') ?? '',
      details: form.get('details') ?? '',
      link: form.get('link') ?? '',
      // The one they chose, so a head looking down their department's list sees it; a page opened before there was a choice sends none, and gets theirs.
      department: form.get('department') ?? person.department ?? null,
      by: person.id,
    }
    const result = await run(req, person.id, 'purchase.ask', ask).catch((err: unknown) => {
      reportError(err, { route: '/f/:token/buy', method: 'POST' })
      return undefined
    })
    // A refusal is said under the field the rules name, read as they read it, or else above the form, with everything
    // typed still in it (rule 11).
    if (!result || result.status === 'rejected') {
      const named = result?.reason.code === 'invalid' ? commandSchemas['purchase.ask'].safeParse(ask).error?.issues[0]?.path[0] : undefined
      const field = named === 'title' || named === 'details' || named === 'link' ? named : 'ask'
      return noStore(reply)
        .code(422)
        .type('text/html')
        .send(await buyPage(req, person, { ok: false, text: reasonOf(result ?? 'try-again'), field }, form))
    }
    return toBuy(reply, person.linkToken, 'buy-asked', id)
  })

  app.post('/f/:token/buy/:id/vote', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const form = (req.body ?? new URLSearchParams()) as Form
    const r = await getPurchase(db, req.params.id!)
    if (!r) return toBuy(reply, person.linkToken, 'buy-gone')
    const vote = form.get('vote') !== 'no'
    // Voting is for what's still to decide or to buy, as the page offers it; taking a vote back is always allowed.
    if (vote && !PURCHASE_OPEN.includes(r.status)) return toBuy(reply, person.linkToken, 'buy-settled', r.id)
    const result = await run(req, person.id, 'purchase.vote', { requestId: r.id, vote, by: person.id })
    if (result.status === 'rejected') return toBuy(reply, person.linkToken, 'try-again', r.id)
    return toBuy(reply, person.linkToken, vote ? 'buy-voted' : 'buy-unvoted', r.id)
  })

  // Broken or missing kit, reported from the link (audit, 5 November 2026, finding 75): as the app's Report damage, onto Repairs.
  const brokenPage = async (req: Req, person: Person, flash?: BrokenPage['flash'], kept?: URLSearchParams) =>
    renderBroken({ base: base(req, person.linkToken), office: await officeFor(db), flash, kept, jobs: await jobsToReportOn(person.id) })

  /**
   * The jobs a report from their link could be about (ADR 0299): the ones they're booked on, going ahead, on now or over in
   * the last fortnight, or starting tomorrow (the load-in the night before). The one on today first, then the latest over.
   */
  const jobsToReportOn = async (personId: string) => {
    const day = today()
    const { rows } = await db.query<{ id: string; name: string; start: string; end: string }>(
      `SELECT p.id, p.name, min(ph.start_day)::text AS start, max(ph.end_day)::text AS "end"
         FROM projects p JOIN phases ph ON ph.project_id = p.id
        WHERE p.status = 'confirmed'
          AND p.id IN (SELECT c.project_id FROM offers o JOIN crew_calls c ON c.id = o.call_id WHERE o.person_id = $1 AND o.status = ANY($2::text[]))
        GROUP BY p.id, p.name
       HAVING min(ph.start_day) <= $3::date + 1 AND max(ph.end_day) >= $3::date - 14`,
      [personId, ['accepted', 'confirmed'], day],
    )
    const on = (j: { start: string; end: string }) => j.start <= day && day <= j.end
    return rows
      .sort((a, b) => Number(on(b)) - Number(on(a)) || b.end.localeCompare(a.end) || a.name.localeCompare(b.name))
      .map((j) => ({ id: j.id, name: j.name, when: on(j) ? 'on now' : j.end < day ? `ended ${dayLabel(j.end, day)}` : `starts ${dayLabel(j.start, day)}` }))
  }

  /** A job's debrief page, with a message, and with what a refused post typed drawn back into the form. */
  async function debriefPage(req: Req, job: DebriefPage['job'], person: Person, flash?: DebriefPage['flash'], kept?: URLSearchParams) {
    return renderDebrief({ base: base(req, person.linkToken), job, today: today(), office: await officeFor(db), ...(flash ? { flash } : {}), ...(kept ? { kept } : {}) })
  }

  // A job's debrief (ADR 0257, step 3): for whoever ran the day on it, from its last day until a month after.
  app.get('/f/:token/debrief/:id', async (req: Req, reply) => {
    noStore(reply)
    const person = await personByToken(db, req.params.token)
    if (!person || person.archived) return gone(reply)
    const job = await ranTheDayOnJob(db, person.id, req.params.id ?? '', today())
    if (!job) return back(reply, person.linkToken, 'debrief-gone')
    return reply.type('text/html').send(await debriefPage(req, job, person))
  })

  app.post('/f/:token/debrief/:id', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person || person.archived) return gone(reply)
    const job = await ranTheDayOnJob(db, person.id, req.params.id ?? '', today())
    if (!job) return back(reply, person.linkToken, 'debrief-gone')
    const form = (req.body ?? new URLSearchParams()) as Form
    const plan = form.get('answer') === 'plan' && !job.mine
    const answer = (key: string) => (plan ? '' : (form.get(key) ?? '').trim())
    // Theirs is changed in place; a first one gets an id of its own. Their person is the writer: a link has no sign-in.
    const result = await run(req, person.id, 'debrief.save', { id: job.mine?.id ?? newId(), jobId: job.id, by: person.id, wrong: answer('wrong'), unused: answer('unused'), venue: answer('venue') })
    if (result.status === 'rejected') return noStore(reply).code(422).type('text/html').send(await debriefPage(req, job, person, { ok: false, text: result.reason.message }, form))
    return reply.redirect(`/f/${person.linkToken}?${new URLSearchParams(told(plan ? 'debrief-plan' : 'debrief-saved'))}`, 303)
  })

  /** The jobs whose load-out their page offers: one checked already, or with something on our list to check the van against. */
  const loadOutsToOffer = async (personId: string, day: string, booked: readonly string[]): Promise<LinkLoadOutJob[]> => {
    const jobs = await loadOutsFor(db, personId, day, booked)
    const some = await Promise.all(jobs.map(async (j) => !!j.checked || (await loadOutList(db, j.id)).length > 0))
    return jobs.filter((_, i) => some[i])
  }

  /** A job's load-out page: the list to check, or what was said once it's checked. */
  async function loadOutPage(req: Req, job: LinkLoadOutJob, person: Person, lines: readonly LoadOutLine[], flash?: LoadOutPage['flash'], kept?: URLSearchParams) {
    const done = job.checked
    const names = done?.short.length ? await db.query<{ id: string; name: string }>('SELECT id, name FROM models WHERE id = ANY($1::text[])', [done.short.map((s) => s.modelId)]) : undefined
    const checkedBy = done?.by ? (done.by === person.id ? 'you' : (await getPerson(db, done.by))?.name) : undefined
    return renderLoadOut({
      base: base(req, person.linkToken),
      job,
      lines,
      today: today(),
      office: await officeFor(db),
      ...(checkedBy ? { checkedBy } : {}),
      ...(done && names ? { shortNames: done.short.map((s) => ({ name: names.rows.find((r) => r.id === s.modelId)?.name ?? 'A product', qty: s.qty })) } : {}),
      ...(flash ? { flash } : {}),
      ...(kept ? { kept } : {}),
    })
  }

  // A job's load-out check (ADR 0302): for whoever ran the day on it (or, where nobody is named, anyone booked on it), from
  // its first day until a few days after its last.
  app.get('/f/:token/loadout/:id', async (req: Req, reply) => {
    noStore(reply)
    const person = await personByToken(db, req.params.token)
    if (!person || person.archived) return gone(reply)
    const job = await loadOutFor(db, person.id, req.params.id ?? '', today())
    if (!job) return back(reply, person.linkToken, 'loadout-gone')
    const said = req.query.m && Object.hasOwn(SAID, req.query.m) && req.query.m.startsWith('loadout-') ? SAID[req.query.m as Said] : undefined
    return reply.type('text/html').send(await loadOutPage(req, job, person, job.checked ? [] : await loadOutList(db, job.id), said))
  })

  app.post('/f/:token/loadout/:id', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person || person.archived) return gone(reply)
    const job = await loadOutFor(db, person.id, req.params.id ?? '', today())
    if (!job) return back(reply, person.linkToken, 'loadout-gone')
    const here = `/f/${person.linkToken}/loadout/${encodeURIComponent(job.id)}`
    // Checked already, by them or by someone else on the crew: the page says what was said.
    if (job.checked) return reply.redirect(here, 303)
    const form = (req.body ?? new URLSearchParams()) as Form
    const lines = await loadOutList(db, job.id)
    const turnedDown = async (text: string) => noStore(reply).code(422).type('text/html').send(await loadOutPage(req, job, person, lines, { ok: false, text }, form))
    const ticked = new Set(form.getAll('on'))
    const short: { modelId: string; qty: number; faultId: string }[] = []
    let open = 0
    for (const l of lines) {
      const typed = (form.get(`gone.${l.modelId}`) ?? '').trim()
      const n = typed === '' ? 0 : Number(typed)
      if (!Number.isInteger(n) || n < 0) return turnedDown(`Say how many ${l.name} aren't on the van as a whole number.`)
      if (n > l.qty) return turnedDown(`Only ${l.qty} × ${l.name} ${l.qty === 1 ? 'is' : 'are'} with the job, so ${n} can't be missing.`)
      if (n > 0) short.push({ modelId: l.modelId, qty: n, faultId: newId() })
      else if (!ticked.has(l.modelId)) open++
    }
    // Every line is answered by a person: a line nobody looked at can't pass as checked.
    if (open) return turnedDown(`${open} ${open === 1 ? "line isn't" : "lines aren't"} answered yet. Tick each one that's on the van, or say how many aren't.`)
    const result = await run(req, person.id, 'loadOut.check', { jobId: job.id, by: person.id, pieces: lines.reduce((sum, l) => sum + l.qty, 0), short, at: new Date().toISOString() })
    if (result.status === 'rejected') return turnedDown(result.reason.message)
    return reply.redirect(`${here}?${new URLSearchParams({ m: short.length ? 'loadout-short' : 'loadout-all' })}`, 303)
  })

  // Hours on site (ADR 0284): a press as they get there and one as they leave, on a day of theirs, the time being now.
  app.post('/f/:token/hours/:id', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person || person.archived) return gone(reply)
    const offer = await getOffer(db, req.params.id ?? '')
    if (!offer || offer.personId !== person.id) return back(reply, person.linkToken, 'hours-not-yours')
    const day = today()
    const said = await getSiteTime(db, siteTimeId(offer.id, day))
    const form = (req.body ?? new URLSearchParams()) as Form
    const now = irishClock()
    const leaving = form.get('stamp') === 'left'
    const result = await run(req, person.id, 'siteTime.set', { offerId: offer.id, day, arrived: leaving ? (said?.arrived ?? null) : (said?.arrived ?? now), left: leaving ? now : (said?.left ?? null) })
    return reply.redirect(`/f/${person.linkToken}?${new URLSearchParams(told(result.status === 'rejected' ? result : leaving ? 'hours-left' : 'hours-arrived'))}#hours`, 303)
  })

  // A task of theirs done (ADR 0290): a written one is ticked; one the app works out is marked as said done, for staff to record.
  app.post('/f/:token/tasks/:id', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person || person.archived) return gone(reply)
    const task = await getTask(db, req.params.id ?? '')
    const to = (what: Parameters<typeof told>[0]) => reply.redirect(`/f/${person.linkToken}?${new URLSearchParams(told(what))}#tasks`, 303)
    if (!task || task.ownerId !== person.id) return to('task-not-yours')
    const result = await run(req, person.id, 'task.done', { id: task.id, done: true, by: person.id })
    return to(result.status === 'rejected' ? result : task.kind === 'hand' ? 'task-done' : 'task-told')
  })

  app.get('/f/:token/broken', async (req: Req, reply) => {
    noStore(reply)
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const said = req.query.m && Object.hasOwn(SAID, req.query.m) && req.query.m.startsWith('broken-') ? SAID[req.query.m as Said] : undefined
    // From Help with kit (ADR 0248): the number or the product looked up there is already in the form.
    const from = typeof req.query.number === 'string' || typeof req.query.product === 'string' ? new URLSearchParams({ number: String(req.query.number ?? '').slice(0, 100), product: String(req.query.product ?? '').slice(0, 200) }) : undefined
    return reply.type('text/html').send(await brokenPage(req, person, said, from))
  })

  // Help with kit (ADR 0248, step 2): the number on a label, or a product's name, to its set-up notes, its manual and what
  // fixed these before. A read, so a GET; nothing of where the kit is, what it's worth, or who reported a fault.
  app.get('/f/:token/help', async (req: Req, reply) => {
    noStore(reply)
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const typed = { number: String(req.query.number ?? '').trim().slice(0, 100), product: String(req.query.product ?? '').trim().slice(0, 200) }
    const page: HelpPage = { base: base(req, person.linkToken), office: await officeFor(db), typed }
    const send = (more: Partial<HelpPage>, code = 200) => reply.code(code).type('text/html').send(renderHelp({ ...page, ...more }))
    if (!typed.number && !typed.product) return send({})
    let modelId: string | undefined
    let number: string | null = null
    if (typed.number) {
      // A product's own code, "0123" as on a bag of cables, before a short SH- number written the same way (ADR 0195).
      const code = readProductCode(typed.number)
      if (code) modelId = (await db.query<{ id: string }>('SELECT id FROM models WHERE code_number = $1 AND NOT mistake LIMIT 1', [Number(code)])).rows[0]?.id
      if (!modelId) {
        const n = normaliseNumber(typed.number)
        const use = n ? await numberUse(db, n) : undefined
        const asset = use ? await getAsset(db, use.assetId) : undefined
        if (asset) [modelId, number] = [asset.modelId, n!]
      }
      if (!modelId) return send({ refusal: { text: "Nothing here has that number. Check the label, or give the product's name instead.", field: 'number' } }, 404)
    } else {
      // The name as it's on our kit lists, or part of it: one match is it, several are offered.
      const like = `%${typed.product.replace(/[\\%_]/g, '\\$&')}%`
      const { rows } = await db.query<{ id: string; name: string; length_m: number | string | null; colour: string | null; code_number: number | null; exact: boolean }>(
        `SELECT id, name, length_m, colour, code_number, lower(name) = lower($1) AS exact FROM models
          WHERE NOT mistake AND (lower(name) LIKE lower($2) OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(aliases) a WHERE lower(a) = lower($1)))
          ORDER BY (lower(name) = lower($1)) DESC, name LIMIT 9`,
        [typed.product, like]
      )
      const exact = rows.filter((r) => r.exact)
      const hits = exact.length ? exact : rows
      if (hits.length === 0) return send({ refusal: { text: "There's no product called that. Give its number from the label, or the name as it's on our kit lists.", field: 'product' } }, 404)
      if (hits.length > 1 && hits.every((r) => r.code_number))
        return send({ choices: hits.slice(0, 8).map((r) => ({ name: nameWithLength({ name: r.name, lengthM: r.length_m === null ? null : Number(r.length_m), colour: r.colour }), code: String(r.code_number).padStart(4, '0') })) })
      modelId = hits[0]!.id
    }
    const m = await getModel(db, modelId)
    if (!m || m.mistake) return send({ refusal: { text: "Nothing here has that number. Check the label, or give the product's name instead.", field: 'number' } }, 404)
    const { rows: faults } = await db.query<{ id: string; kind: string; asset_id: string | null; note: string; repair: string; outcome: string | null; at: Date; closed_at: Date | null }>(
      `SELECT id, kind, asset_id, note, repair, outcome, at, closed_at FROM faults WHERE model_id = $1 AND outcome IN ('fixed', 'not-faulty')`,
      [m.id]
    )
    const fixes = pastFixes(
      // Who reported it from their own link is the warehouse's to read, not another freelancer's.
      faults.map((f) => ({ id: f.id, kind: f.kind, modelId: m.id, assetId: f.asset_id, note: f.note.replace(/^From .{1,200}?'s link(?:: |\.$)/, ''), repair: f.repair, outcome: f.outcome, at: new Date(f.at).toISOString(), closedAt: f.closed_at ? new Date(f.closed_at).toISOString() : null })),
      m.id
    )
    return send({ found: { name: nameWithLength(m), number, setupNotes: m.setupNotes ?? '', manualLink: m.manualLink ?? '', fixes } })
  })

  app.post('/f/:token/broken', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const form = (req.body ?? new URLSearchParams()) as Form
    // A refusal is said under the number or the product when it's about one, or else above the form, with everything
    // typed still in it (rule 11).
    const turnedDown = async (what: Said | Refusal, field?: 'number' | 'product') =>
      noStore(reply)
        .code(422)
        .type('text/html')
        .send(await brokenPage(req, person, { ok: false, text: reasonOf(what), ...(field ? { field } : {}) }, form))
    const typed = (form.get('number') ?? '').trim()
    const named = (form.get('product') ?? '').trim()
    // Neither given: said under the number, the form's first question, which says to give one or the other.
    if (!typed && !named) return turnedDown('broken-what', 'number')
    let assetId: string | null = null
    let modelId: string | undefined
    if (typed) {
      const n = normaliseNumber(typed)
      const use = n ? await numberUse(db, n) : undefined
      const asset = use?.current ? await getAsset(db, use.assetId) : undefined
      if (!asset) return turnedDown('broken-no-number', 'number')
      assetId = asset.id
      modelId = asset.modelId
    } else {
      const { rows } = await db.query<{ id: string }>('SELECT id FROM models WHERE lower(name) = lower($1) AND NOT mistake LIMIT 1', [named])
      modelId = rows[0]?.id
      if (!modelId) return turnedDown('broken-no-product', 'product')
    }
    const kind = form.get('kind') === 'missing' ? 'missing' : 'damaged'
    const note = (form.get('note') ?? '').trim().slice(0, 1500)
    // The page gives the form an id of its own, so the same form sent twice reports once (fault.report keeps the first).
    const given = form.get('id') ?? ''
    // The job it was on (ADR 0299), when it's one of theirs the page offered: anything else typed into the form is no job.
    const job = (await jobsToReportOn(person.id)).find((j) => j.id === form.get('job'))
    const result = await run(req, person.id, 'fault.report', {
      id: AWAY_ID.test(given) ? given : newId(),
      kind,
      assetId,
      modelId,
      qty: 1,
      projectId: job?.id ?? null,
      usable: kind === 'damaged' && form.get('usable') === 'yes',
      // Who said so, for the warehouse reading Repairs: a link has no signed-in name.
      note: `From ${person.name}'s link${note ? `: ${note}` : '.'}`,
      at: new Date().toISOString(),
    }).catch((err: unknown) => {
      reportError(err, { route: '/f/:token/broken', method: 'POST' })
      return undefined
    })
    if (!result) return turnedDown('try-again')
    if (result.status === 'rejected') return turnedDown(result)
    return reply.redirect(`/f/${person.linkToken}/broken?${new URLSearchParams({ m: 'broken-told' })}`, 303)
  })

  app.post('/f/:token/away', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const form = (req.body ?? new URLSearchParams()) as Form
    const start = form.get('start') ?? ''
    const end = form.get('end') || start
    // A refusal keeps the dates and the note as they were typed, beside the form (rule 11), and is said under the date it's about.
    const turnedDown = (what: Said | Refusal, field?: 'start' | 'end') =>
      refused(req, reply, person, what, { form: 'away', values: form }, { section: 'away', ...(field ? { field } : {}) })
    if (person.kind === 'staff') return turnedDown('days-off-staff')
    if (!start) return turnedDown('days-off-first', 'start')
    if (!isDay(start)) return turnedDown('days-off-first-real', 'start')
    if (!isDay(end)) return turnedDown('days-off-last-real', 'end')
    // The page gives each form an id of its own, so the same form sent again (a double tap, or the browser resending it)
    // adds the days once (audit, P3: words). Sent from anywhere else, a new one.
    const given = form.get('id') ?? ''
    const result = await run(req, person.id, 'unavailability.add', {
      id: AWAY_ID.test(given) ? given : newId(),
      personId: person.id,
      start,
      end,
      note: (form.get('note') ?? '').slice(0, 500),
    }).catch((err: unknown) => {
      reportError(err, { route: '/f/:token/away', method: 'POST' })
      return undefined
    })
    if (!result) return turnedDown('try-again')
    // The rules turn down a last day before the first, then a first day gone by, then a last day too far after it.
    if (result.status === 'rejected') return turnedDown(result, result.reason.code === 'invalid' ? (end < start ? 'end' : start < today() ? 'start' : 'end') : undefined)
    return toAway(reply, person.linkToken, 'days-off-added')
  })

  app.post('/f/:token/away/:id/remove', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const away = await getAway(db, req.params.id!)
    if (!away || away.personId !== person.id) return toAway(reply, person.linkToken, 'days-off-gone')
    const result = await run(req, person.id, 'unavailability.remove', { id: away.id })
    if (result.status === 'rejected') return toAway(reply, person.linkToken, result)
    return toAway(reply, person.linkToken, 'days-off-removed')
  })

  /**
   * Share their own calendar (ADR 0044): read there and then, so a wrong
   * address is said beside where it was pasted, with what was pasted kept
   * (rule 11). The address goes in the body, which no log writes down.
   */
  app.post('/f/:token/calendar', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const form = (req.body ?? new URLSearchParams()) as Form
    const inSection = (what: Said) => reply.redirect(`/f/${person.linkToken}?${new URLSearchParams({ ...told(what), s: 'calendar' })}#calendar`, 303)
    if (!ownCalendars) return back(reply, person.linkToken, 'try-again')
    try {
      await ownCalendars.share({ personId: person.id, address: form.get('address') ?? '', by: 'self', who: { link: person.id, device: describeDevice(req.headers['user-agent']) } })
    } catch (err) {
      if (!(err instanceof Refused)) throw err
      // What's wrong with the address, or with reading it, is said under it.
      return refused(req, reply, person, { id: '', status: 'rejected', reason: err.reason }, { form: 'calendar', values: form }, { section: 'calendar', ...(err.reason.code === 'invalid' ? { field: 'address' } : {}) })
    }
    return inSection('calendar-shared')
  })

  // Stop sharing it, in one tap: the address and the busy times deleted.
  app.post('/f/:token/calendar/stop', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const result = await run(req, person.id, 'ownCalendar.stop', { personId: person.id })
    return reply.redirect(`/f/${person.linkToken}?${new URLSearchParams({ ...told(result.status === 'rejected' ? result : 'calendar-stopped'), s: 'calendar' })}#calendar`, 303)
  })

  // Both feed addresses answer from memory, so calendar apps looking every hour don't wake the database.
  app.get('/cal/:token', async (req: Req, reply) => {
    const code = req.params.token.replace(/\.ics$/, '')
    return sendFeed(req, reply, /^[\w-]{24}$/.test(code) ? await feeds.byCode(code) : undefined)
  })

  /** The first address, at the private link (ADR 0002): kept so no one already subscribed is cut off. */
  app.get('/f/:token/calendar.ics', async (req: Req, reply) => {
    const token = req.params.token
    return sendFeed(req, reply, token.length >= 16 ? await feeds.byLink(token) : undefined)
  })

  /** Everything kept with this person's name to it (ADR 0308), as a file: "Download it as a file" on the page below. */
  app.get('/f/:token/data.json', async (req: Req, reply) => {
    noStore(reply)
    const person = await personByToken(db, req.params.token)
    if (!person) return reply.code(404).send({ error: 'Not found' })
    return reply.header('content-disposition', 'attachment; filename="session-hire-my-data.json"').send(await ownData(db.reads, person, paymentKeys))
  })

  /**
   * The same in words, on a page (audit of 1 January 2027): what "See everything we hold on you" opens, with the file beside
   * it. Drawn from the file as it would be sent, so the page never says more or less than it.
   */
  app.get('/f/:token/data', async (req: Req, reply) => {
    noStore(reply)
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const file = JSON.parse(JSON.stringify(await ownData(db.reads, person, paymentKeys))) as Record<string, unknown>
    return reply.type('text/html').send(renderOwnData({ base: base(req, person.linkToken), office: await officeFor(db), file, you: person.id }))
  })
}
