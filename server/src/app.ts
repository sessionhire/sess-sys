import compress from '@fastify/compress'
import fastifyStatic from '@fastify/static'
import rateLimit from '@fastify/rate-limit'
import websocket from '@fastify/websocket'
import { APP_VERSION, FEED, MONEY_ENTITY_NAMES, plural, pushRequest, documentsRead, readsEverything, readsEveryRate, roleSeesMoney, type Change, type Beat, type ClientConfig, type EntityName, type MutationResult, type Poke, type PullResponse, type PushResponse } from '@sh/shared'
import Fastify, { LogController, type FastifyError, type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify'
import { readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { constants as zlib } from 'node:zlib'
import type { WebSocket } from 'ws'
import type { AuthConfig } from './auth/config.ts'
import { registerAuth } from './auth/routes.ts'
import { guardStaffPages } from './auth/staff-pages.ts'
import { registerBackupRoutes } from './backup/routes.ts'
import { Backups, type BackupWatch } from './backup/service.ts'
import type { BackupStore } from './backup/store.ts'
import { Google } from './calendar/google.ts'
import { registerImportRoutes } from './calendar/import.ts'
import { registerCalendarRoutes } from './calendar/routes.ts'
import { CalendarSync, type CalendarSyncOptions } from './calendar/sync.ts'
import { applyMutationIn, askerOf, currentSeq, recordRefusal, refusedOnSight } from './commands.ts'
import { clockBehind } from './device-time.ts'
import { clearedSince, startedFresh } from './data/fresh.ts'
import { registerDataRoutes } from './data/routes.ts'
import { Feeds, type FeedsOptions } from './crew/feeds.ts'
import { OfferWaits } from './crew/waits.ts'
import { registerPeopleImportRoutes } from './crew/import.ts'
import { registerCrewLinks } from './crew/links.ts'
import { registerLinkCheck } from './crew/link-check.ts'
import { registerCrewSignIn, registerCrewSignIns } from './crew/sign-in.ts'
import { registerAppLinks } from './app-links.ts'
import { registerJoin } from './applications/routes.ts'
import { registerPrivacy } from './privacy/routes.ts'
import { CELEBRATE_SCRIPT, COPY_SCRIPT, EGG_SCRIPT, TEXT_SIZE_SCRIPT } from './crew/page.ts'
import { PHOTOS_SCRIPT } from './crew/photos-page.ts'
import { ADD_PHOTOS_SCRIPT } from './crew/add-products-page.ts'
import { IN_APP_SCRIPT, registerInApp } from './crew/in-app.ts'
import { PHONE_SCRIPT } from './crew/phone-page.ts'
import { registerAddProductsLink } from './crew/add-products-link.ts'
import { PILLS_SCRIPT } from './applications/page.ts'
import { OPEN_PAYMENT_KEY, registerPaymentRoutes } from './crew/payment.ts'
import { registerIdentityRoutes } from './crew/identity.ts'
import { registerSignOutEverywhere } from './auth/sign-out-everywhere.ts'
import { registerOutsideSignIns } from './auth/outside.ts'
import { registerVenueFeed } from './documents/venue-feed.ts'
import { CompanyAccounts, registerCompanyAccountsRoutes } from './auth/company-accounts.ts'
import { ApplicantEmails } from './applications/emails.ts'
import { registerPageFonts } from './crew/fonts.ts'
import { OwnCalendars, type OwnCalendarsOptions } from './crew/own-calendars.ts'
import { registerOwnCalendarRoutes } from './crew/own-calendar-routes.ts'
import { faultForLog, type Db, type Queryable } from './db.ts'
import { describeDevice } from './devices.ts'
import { DocumentFiles } from './documents/files.ts'
import { registerDocumentRoutes } from './documents/routes.ts'
import { readLogo, registerPhotoRoutes } from './documents/photos.ts'
import { registerJobPhotoRoutes } from './documents/job-photo-routes.ts'
import { VEHICLE_SCRIPT } from './vehicles/page.ts'
import { registerVehiclePages } from './vehicles/page-routes.ts'
import { registerLinkPhotoRoutes } from './documents/link-photo-routes.ts'
import { registerTimesheetPaperRoutes } from './documents/timesheet-paper-routes.ts'
import { DueErasures } from './erasure/due.ts'
import { ErasureList } from './erasure/list.ts'
import { everythingJson, everythingZip, exportRowCount, readEverything, zipName } from './export.ts'
import { BadCursor, readHistory, recordExport } from './history.ts'
import { ANOTHER_SITE, appShellPolicy, clientAddress, fromAnotherSite, inlineScripts, pagePolicy, publicOrigin, requestForLog, tooMany } from './http.ts'
import { renderTooMany } from './crew/link-check-page.ts'
import { CHARACTERS, isCharacterError, isHeldUp, isLockBusy } from './kernel.ts'
import { migrateAll } from './modules.ts'
import { registerNoticeRoutes } from './notices.ts'
import { registerAdrLink } from './adr-link.ts'
import { reportError, reportNowAndThen, type ErrorReporting } from './monitoring.ts'
import { keptSyncTestTables } from './schema.ts'
import { asRead, historyReads, readingOf } from './reading.ts'
import { registerStockImportRoutes, type StockImportRound } from './stock/import.ts'
import { takeTurns } from './turns.ts'
import { registerItemLogRoutes } from './stock/log.ts'
import { nominatim, registerPlaceRoutes, type PlaceSearch } from './projects/places.ts'
import { aaFuel, FuelUpdates, registerFuelRoutes, type FuelLookup } from './finance/fuel.ts'
import { RmsApi, type RmsConfig } from './rms/api.ts'
import { RmsMemberReader } from './rms/members.ts'
import { RmsPriceReader } from './rms/prices.ts'
import { RmsReader } from './rms/reader.ts'
import { registerRmsRoutes } from './rms/routes.ts'
import type { ClaudeConfig } from './assistant/claude.ts'
import { Assistant, registerAssistantRoutes } from './assistant/routes.ts'
import { registerProductReadRoutes } from './assistant/products.ts'
import { registerPriceCheckRoutes } from './assistant/prices.ts'
import { registerFinishLookupRoutes } from './assistant/finish.ts'
import { Here } from './use/here.ts'
import { registerUse } from './use/routes.ts'
import { registerReports } from './reports/routes.ts'
import { ReportIssues, type IssuesOptions } from './reports/issues.ts'
import { registerFirstToPlay, registerGameScores } from './achievements/games.ts'
import { registerTables } from './achievements/tables.ts'
import { registerLinkReports } from './reports/link-routes.ts'
import { registerAchievements } from './achievements/routes.ts'
import { Todo } from './assistant/todo.ts'
import type { Gmail } from './assistant/gmail.ts'
import { Mailbox } from './assistant/mailbox.ts'
import { registerMailboxRoutes } from './assistant/mailbox-routes.ts'
import type { WhatsAppConfig } from './whatsapp/api.ts'
import { WhatsAppAnswers } from './whatsapp/answers.ts'
import { registerWhatsAppRoutes } from './whatsapp/routes.ts'
import { WhatsApp } from './whatsapp/whatsapp.ts'
import { WhatsAppSender } from './whatsapp/sender.ts'
import { Apns, apnsFromEnv } from './push/apns.ts'
import { Fcm, fcmFromEnv } from './push/fcm.ts'
import { registerPushRoutes } from './push/routes.ts'
import { DayCards, type DayCardsOptions } from './push/day-cards.ts'
import { WatchedPush } from './push/health.ts'
import { PushSender } from './push/sender.ts'
import { Pushers, type Channel } from './push/service.ts'
import { WebPush } from './push/webpush.ts'
import { registerQuoteEmailRoutes } from './finance/email-routes.ts'
import { registerQuotePictureRoutes } from './finance/picture-routes.ts'
import { QuoteWatch } from './finance/quote-watch.ts'
import { registerAcceptRoutes } from './finance/accept-routes.ts'
import { registerEarningsRoutes } from './finance/earnings.ts'
import { registerHiredInRoutes } from './finance/hired-in.ts'
import { registerDamageRoutes } from './finance/damage.ts'
import { registerDamageEmailRoutes } from './finance/damage-email.ts'
import { registerOrderRoutes } from './subhire/order-pdf.ts'
import { registerStatusRoutes, Status, type OutsideLooks } from './status.ts'
import { StatusWatch } from './status-alerts.ts'
import { registerTrackerRoutes } from './trackers/routes.ts'
import { registerPrinterRoutes, type PrinterOptions } from './printer/routes.ts'
import { registerPtouchRelayRoutes, type PtouchRelayOptions } from './ptouch/routes.ts'

const PULL_LIMIT = 500
/** The longest the server waits for a whole request to arrive. */
export const REQUEST_TIMEOUT_MS = 5 * 60 * 1000
/**
 * How long a push from a device that takes part of an answer runs before it's
 * answered with what's done: well inside the 30 seconds a phone waits, so a
 * slow database never leaves it giving up on a push that went through.
 */
export const PUSH_BUDGET_MS = 20_000
/**
 * How long a push waits for the write lock while a long change holds it (a bring-in, a restore) before it answers
 * "busy" for the rest, which the device sends again shortly without showing a problem (audit finding 7). Waiting
 * longer held a connection each, until pulls and the health check queued behind them and every phone said "No signal".
 */
export const PUSH_LOCK_WAIT_MS = 3_000
/**
 * How often the live connection says it's still there (audit, P3). Without, a connection dropped somewhere along the
 * way (a phone's signal gone, a proxy giving up on it) looked open to both ends, and a device waited on pokes that never
 * came. The server lets go of a connection that didn't answer its last ping; a device counts one gone after two beats
 * missed, and then polls again and reconnects (web/src/transport.ts).
 */
export const LIVE_BEAT_MS = 25_000
/** The longest message taken on a live connection (the screens', a table's, the label printer's): each says a line of JSON. */
export const LIVE_MESSAGE_BYTES = 256 * 1024
/**
 * A request is logged only when it fails or takes at least this long (audit finding 15): every device's pull and the
 * uptime checks made two lines each, and the ones worth reading were lost among them.
 */
export const SLOW_REQUEST_MS = 1_000
/**
 * How long the database may go without answering before the uptime check says so (audit of 3 December 2026, R7). A
 * minute: longer than a connection that timed out once or a database waking from sleep, shorter than anyone waits to
 * be told the app is down.
 */
export const UP_GRACE_MS = 60_000

export interface AppOptions {
  db: Db
  /** Log each request, with private addresses masked (ADR 0012). */
  logger?: boolean
  /** Where the log goes instead of standard output, for tests. */
  logTo?: { write(line: string): void }
  /** SLOW_REQUEST_MS unless a test wants every request logged (0). */
  slowRequestMs?: number
  /** Built web app to serve alongside the API (web/dist), if any. */
  webRoot?: string
  /** The longest to wait for a whole request; REQUEST_TIMEOUT_MS unless a test wants it shorter. */
  requestTimeoutMs?: number
  /** PUSH_BUDGET_MS unless a test wants it shorter. */
  pushBudgetMs?: number
  /** PUSH_LOCK_WAIT_MS unless a test wants it shorter. */
  pushLockWaitMs?: number
  /** LIVE_BEAT_MS unless a test wants it shorter. */
  liveBeatMs?: number
  /** How long a race at a table may run (ADR 0339): two minutes unless the browser tests ask for less. */
  raceLimitMs?: number
  /** PULL_LIMIT unless a test wants smaller pages. */
  pullLimit?: number
  /** Staff sign-in. Without it the API is open to anyone who can reach it, which is only for tests and trials. */
  auth?: AuthConfig
  /**
   * Locks people's payment details (ADR 0193): PAYMENT_DETAILS_KEY. Without it, with sign-in on, none are asked for or
   * kept; with sign-in off, a stand-in that is no secret, as anyone who can reach the copy is in anyway.
   */
  paymentKey?: string
  /** Keys that locked them before (PAYMENT_DETAILS_KEY_OLD, and the Google client secret that stood in before 1.219.0): unlock only. */
  paymentOldKeys?: readonly string[]
  /** A shared passcode for a demo copy (DEMO_PASSCODE); only used while Google sign-in is off. */
  passcode?: string
  /** Where nightly backups go (ADR 0004). Without it there are none. */
  backupStore?: BackupStore
  /** Encrypts each backup file (docs/backups.md). Without it they are plain text inside. */
  backupKey?: Buffer
  /**
   * Where documents' files go (ADR 0029) when there are no backups: a folder, for local use and the browser tests
   * (DOCUMENTS_DIR). With backups, the backups' storage, under documents/. Encrypted with the backup key.
   */
  documentStore?: BackupStore
  /** Which code is running, recorded in each backup. */
  commit?: string
  /** For tests: the label printer's certificate lookup and how long it waits (ADR 0191). */
  printer?: Omit<PrinterOptions, 'db' | 'log'>
  /** For tests: how long the Brother relay's question is held, and steps waited for. */
  ptouchRelay?: Omit<PtouchRelayOptions, 'db'>
  /** For tests: the clock the Apply page tells the time a form took by (ADR 0388). */
  join?: { now?: () => number }
  /** Where errors are reported (ADR 0005), which the app on each device needs to know too. */
  errorReporting?: ErrorReporting
  /** Watches the nightly backup from outside, such as Sentry (ADR 0005). */
  backupWatch?: BackupWatch
  /**
   * Google Calendar (ADR 0008): the same Google client as sign-in. Without
   * it Admin says the calendar needs the Google key first.
   */
  calendar?: CalendarSetup
  /** How long calendar feeds are kept in memory at most (ADR 0012), and the clock, for tests. */
  feeds?: FeedsOptions
  /** How much one call bringing in the stock list does (ADR 0026), for tests. */
  stockImport?: StockImportRound
  /** Reading freelancers' own calendars (ADR 0044): how often, and the local stand-ins tests may read from. */
  ownCalendars?: OwnCalendarsOptions
  /** Finding venues on the map (ADR 0057): OpenStreetMap's search unless a test stands in for it. */
  places?: PlaceSearch
  /** The fuel price from AA Ireland's survey (ADR 0086), unless a test stands in for it. */
  fuel?: FuelLookup
  /** Current RMS's API, read only (ADR 0078): the subdomain and key. Without it Admin says it isn't set up. */
  currentRms?: RmsConfig
  /** Claude inside the app (ADR 0096): Anthropic's key, the model and the monthly limit. Without it, Admin says it isn't set up. */
  claude?: ClaudeConfig
  /** Meta's WhatsApp Cloud API (ADR 0125): the token and the number's id, and the rest. Without it, Admin says it isn't set up. */
  whatsapp?: WhatsAppConfig
  /**
   * The push services, when a test stands one in (ADR 0267, ADR 0270); otherwise Apple's from APNS_KEY_ID and APNS_KEY_P8,
   * Firebase's from FCM_SERVICE_ACCOUNT, and the web's with the server's own key.
   */
  push?: { ios?: Channel; android?: Channel; web?: WebPush }
  /** For a test: the clock crew's calls are sent by, and how long a change stands first (ADR 0345). */
  dayCards?: Pick<DayCardsOptions, 'now' | 'settleMs'>
  /** Gmail for the operations mailbox (ADR 0098), when a test stands one in. */
  gmail?: Gmail
  /** Whether a domain takes email (ADR 0171), when a test stands in for the DNS. */
  mx?: (domain: string) => Promise<boolean | undefined>
  /** How long before a quote email not yet in Sent is looked for again (ADR 0171); a test sets 0. */
  recheckMs?: number
  /** Where what the server notices about itself is reported: Sentry's (reportError) unless a test listens instead. */
  report?: typeof reportError
  /** The key trackers' reports must carry (ADR 0107, TRACKERS_KEY). Without it, no report is taken. */
  trackersKey?: string
  /** Bugs and ideas as issues on GitHub (ADR 0322), with a key that may write them. Without it, none are opened. */
  issues?: IssuesOptions
  /** Admin › Status's looks outside the server (ADR 0093): the map search and GitHub. Without them, those two say so. */
  outside?: OutsideLooks
}

export interface CalendarSetup extends Pick<CalendarSyncOptions, 'appUrl' | 'settleMs' | 'gapMs' | 'now' | 'nightly' | 'pollMs' | 'retryMs' | 'writes'> {
  clientId: string
  clientSecret: string
  /** Stands in for the network in tests. */
  fetch?: typeof fetch
}

declare module 'fastify' {
  interface FastifyInstance {
    /** The nightly backup; the caller starts its schedule once the server is listening. */
    backups: Backups
    /** The calendar sync, when the Google key is set; the caller starts it once the server is listening. */
    calendar: CalendarSync | undefined
    /** The list of erasures kept beside the backups (ADR 0027), when there is somewhere to keep them. */
    erasures: ErasureList | undefined
    /** What erasures kept, taken on the day the law stops asking for it (ADR 0027); the caller starts it. */
    dueErasures: DueErasures
    /** The fuel price taken from each new month of the AA's survey (ADR 0086); the caller starts it. */
    fuelUpdates: FuelUpdates
    /** Documents' files (ADR 0029): where they're kept, and the list of files to delete; the caller starts its daily look. */
    documents: DocumentFiles
    /** Freelancers' own calendars, read only (ADR 0044); the caller starts reading them on a schedule. */
    ownCalendars: OwnCalendars
    /** Reading Current RMS (ADR 0078), run from Admin. */
    rms: RmsReader
    /** Reading Current RMS's hire prices (ADR 0132), run from Admin. */
    rmsPrices: RmsPriceReader
    rmsMembers: RmsMemberReader
    /** Claude's to-do list each weekday morning (ADR 0097); the caller starts it once the server is listening. */
    assistantTodo: Todo
    /** Claude reading the operations mailbox (ADR 0098); the caller starts it once the server is listening. */
    assistantMailbox: Mailbox
    quoteWatch: QuoteWatch
    /** Looks every few minutes for what has stopped and needs a director (status-alerts.ts); the caller starts it. */
    statusWatch: StatusWatch
    /** Sends offers on WhatsApp as they're made (ADR 0125); the caller starts its once-a-minute look. */
    whatsappSender: WhatsAppSender
    /** Bugs and ideas kept in step with their issues on GitHub (ADR 0322); the caller starts it. */
    reportIssues: ReportIssues
    /** Emails people who applied once taken on or turned down (ADR 0193); the caller starts its once-a-minute look. */
    applicantEmails: ApplicantEmails
    /** Wakes the calendar and WhatsApp as an offer's wait for Undo ends (ADR 0162); the caller starts it once the server is listening. */
    offerWaits: OfferWaits
    /** Sends everyone booked their call two hours before it (ADR 0345); the caller starts it once the server is listening. */
    dayCards: DayCards
  }
}

type FeedRow = { seq: string; entity: EntityName; entity_id: string; op: 'put' | 'delete'; data: unknown }

/** The feed after `after`, a page and one more (to tell there's more), as each change was made. */
async function feedPage(db: Queryable, after: number, limit: number): Promise<{ rows: FeedRow[]; upTo?: undefined }> {
  const { rows } = await db.query<FeedRow>('SELECT seq, entity, entity_id, op, data FROM changes WHERE seq > $1 ORDER BY seq LIMIT $2', [after, limit + 1])
  return { rows }
}

/**
 * The feed after `after` with only the latest change of each record (audit finding 17): a new device is sent the
 * records as they are, not every change ever made to them, and the feed carries on from there for what's new. A record
 * changed again since a page was read is sent again, as it is then, on a later page, so the copy ends as one that read
 * every change would. A delete at or before `deletesTo` is left out: the copy that asks began empty no later than that,
 * so it never held what it deletes. "new" is the first page of an empty copy, which leaves out every delete the feed
 * holds as this page is read, and says how far that was, for the pages after to leave out the same. `upTo` is how far the
 * feed went as this page was read, in the same statement, so a change committed after it is past it.
 */
async function latestPage(db: Queryable, after: number, limit: number, deletesTo: number | 'new'): Promise<{ rows: FeedRow[]; upTo: number }> {
  const { rows } = await db.query<Partial<FeedRow> & { up_to: string | null }>(
    `SELECT h.up_to, p.seq, p.entity, p.entity_id, p.op, p.data
       FROM (SELECT max(seq) AS up_to FROM changes) h
       LEFT JOIN LATERAL (
         SELECT c.seq, c.entity, c.entity_id, c.op, c.data FROM changes c
          WHERE c.seq > $1
            AND NOT (c.op = 'delete' AND c.seq <= coalesce($3::bigint, h.up_to))
            AND NOT EXISTS (SELECT 1 FROM changes n WHERE n.entity_id = c.entity_id AND n.entity = c.entity AND n.seq > c.seq)
          ORDER BY c.seq
          LIMIT $2
       ) p ON true
      ORDER BY p.seq`,
    [after, limit + 1, deletesTo === 'new' ? null : deletesTo]
  )
  return { rows: rows.filter((r) => r.seq != null) as FeedRow[], upTo: Number(rows[0]?.up_to ?? 0) }
}

/**
 * Fastify's two lines for every request (it came in, it was answered) are one, and only for a request that failed or was
 * slow, with how long it took (audit finding 15). Its other lines, such as an error's, are as they were.
 */
class QuietRequests extends LogController {
  constructor(private readonly slowMs: number) {
    super()
  }

  override incomingRequest() {}

  override requestCompleted(error: Error | null | undefined, req: FastifyRequest, reply: FastifyReply) {
    const ms = reply.elapsedTime
    if (error) reply.log.error({ req, res: reply, err: faultForLog(error), responseTime: Math.round(ms) }, 'Request errored')
    else if (reply.statusCode >= 400) reply.log.info({ req, res: reply, responseTime: Math.round(ms) }, 'Request failed')
    else if (ms >= this.slowMs) reply.log.warn({ req, res: reply, responseTime: Math.round(ms) }, 'Slow request')
  }
}

/**
 * The status an error asks for, by either name libraries give it; without one, it's a fault, unless it's Postgres
 * turning down a character it can't hold (a NUL in a query string, say), which is the request's, so a refusal.
 */
const statusOf = (err: { statusCode?: number; status?: number }) => err.statusCode ?? err.status ?? (isCharacterError(err) ? 400 : 500)

class EmptyPullBehindHead extends Error {
  override name = 'EmptyPullBehindHead'
}

/**
 * The sync API. Three routes do the work (push, pull, live); `history` and
 * `export` keep the principles' promises of an audit trail on everything and
 * "your data, always reachable" (ADR 0006).
 */
export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const { db, logger = false, logTo, webRoot, auth, passcode, backupStore, backupKey, commit, errorReporting, backupWatch, calendar, requestTimeoutMs = REQUEST_TIMEOUT_MS, pushBudgetMs = PUSH_BUDGET_MS, pushLockWaitMs = PUSH_LOCK_WAIT_MS, liveBeatMs = LIVE_BEAT_MS, pullLimit = PULL_LIMIT, slowRequestMs = SLOW_REQUEST_MS } = options
  await migrateAll(db)
  const app = Fastify({
    // Railway keeps the log, so a request is logged by its method and path only, with private links masked.
    logger: logger && { serializers: { req: requestForLog }, ...(logTo && { stream: logTo }) },
    logController: new QuietRequests(slowRequestMs),
    bodyLimit: 5 * 1024 * 1024,
    // Without a limit, someone sending a request a byte at a time could hold a connection open for ever; the freelancer's
    // link takes posts from anyone. Five minutes still lets a 10 MB photo through on a poor mobile signal (ADR 0029).
    requestTimeout: requestTimeoutMs,
  })
  // The old sync test's tables go only when empty (schema.ts), so one still holding rows is said once, here at start.
  const kept = await keptSyncTestTables(db)
  if (kept.length > 0) {
    const which = kept.map((k) => `${k.table} (${plural(k.rows, 'row')})`).join(', ')
    app.log.warn({ tables: kept }, `Kept the old sync test's tables that still hold rows: ${which}. Nothing uses them now; drop them by hand once the rows are copied somewhere.`)
  }
  const backups = await new Backups(db, backupStore, { log: app.log, commit, watch: backupWatch, key: backupKey }).load()
  app.decorate('backups', backups)
  // What a device says on a live connection is a line of JSON (the screen it has open, where a runner is, how a printer
  // is): a quarter of a megabyte is hundreds of times the longest of them, and anything past it ends the connection.
  await app.register(websocket, { options: { maxPayload: LIVE_MESSAGE_BYTES } })
  // The API's answers go compressed to a device that takes it (audit finding 6): a phone's first pull is a few megabytes
  // of JSON, a tenth of that compressed, and on a weak signal that's the difference between finishing and not. Only the
  // API: the app's own files are compressed once, when it's built (scripts/compress-web.mjs), and served as they are.
  // Only what compresses: the export's zip, documents' files and photos are compressed already, and are left alone by
  // their type; so is an answer under a kilobyte. The live connection is a WebSocket, which this never touches.
  // The freelancer's link pages too (audit, 20 October 2026, finding 47): a busy one is 50 to 100 KB of HTML, a sixth of
  // that compressed, and it is opened from a text on site or in a van. Not the calendar feed under the link (calendar
  // apps fetch it on their own and it is kept as it always was), nor the documents' files.
  // Set before the plugin, so its own look at each route sees it.
  const linkPage = (url: string) => url === '/v/:code' || url.startsWith('/f/:token') && url !== '/f/:token/calendar.ics' && !url.startsWith('/f/:token/documents')
  app.addHook('onRoute', (route) => {
    if (!(route.url.startsWith('/api/') || linkPage(route.url)) || route.websocket) route.compress = false
  })
  // Brotli at a middling quality: nearly as small as its best, at a fraction of the time on the server's one thread.
  await app.register(compress, {
    encodings: ['br', 'gzip'],
    threshold: 1024,
    brotliOptions: { params: { [zlib.BROTLI_PARAM_QUALITY]: 5 } },
    // What devices send stays as it is: nothing sends it compressed.
    globalDecompression: false,
  })
  // Limits on the ways in, by the address a request came from (ADR 0105): only routes that ask for one in their config
  // (http.ts says which and why), so the sync itself, which every phone in the warehouse does from one address, never
  // meets one. Set before any route, so its own look at each route sees them.
  await app.register(rateLimit, {
    global: false,
    keyGenerator: clientAddress,
    // With how long the wait really is: a limit counted over an hour isn't over in a minute (ADR 0388).
    errorResponseBuilder: (_req, context) => Object.assign(new Error(tooMany(Math.ceil(context.ttl / 1000))), { statusCode: context.statusCode }),
  })

  const sockets = new Set<WebSocket>()
  const feeds = new Feeds(db, options.feeds)
  /** Something changed: calendar feeds are built again when next asked for, and devices are told to pull. */
  const poke = async () => {
    feeds.stale()
    if (sockets.size === 0) return
    // A poke that fails (the database hiccuping right after a push, say) is
    // the server's own trouble: the change is already made, and devices
    // pull on their own clock anyway. Left to throw, it would stop the server.
    try {
      const msg: Poke = { type: 'poke', cursor: await currentSeq(db.reads) }
      const text = JSON.stringify(msg)
      for (const ws of sockets) if (ws.readyState === ws.OPEN) ws.send(text)
    } catch (err) {
      app.log.error({ err: faultForLog(err) }, 'Could not tell devices about a change')
      reportError(err, { area: 'poke' })
    }
  }

  const google = calendar ? new Google({ clientId: calendar.clientId, clientSecret: calendar.clientSecret, fetch: calendar.fetch }) : undefined
  const calendarSync =
    calendar && google
      ? new CalendarSync({
          ...calendar,
          db,
          google,
          secret: calendar.clientSecret,
          log: app.log,
          onChange: () => void poke(),
          report: (err) => reportError(err, { area: 'calendar' }),
        })
      : undefined
  app.decorate('calendar', calendarSync)
  // A restore must never bring back someone erased on request, so the list of erasures is kept beside the backups too (ADR 0027).
  const erasures = backupStore ? new ErasureList(db, backupStore, app.log) : undefined
  app.decorate('erasures', erasures)
  // Documents' files go in the same storage as the backups, under a prefix of their own (ADR 0029).
  const documents = new DocumentFiles(db, options.documentStore ?? backupStore, { key: backupKey, log: app.log, report: (err) => reportError(err, { area: 'documents' }) })
  app.decorate('documents', documents)
  // Offers on WhatsApp (ADR 0125): sent as they're made, and their own page says whether theirs go there.
  const whatsapp = new WhatsApp(options.whatsapp)
  const whatsappSender = new WhatsAppSender(db, whatsapp, { log: app.log, report: (err) => reportError(err, { area: 'whatsapp' }), onSent: () => void poke() })
  app.decorate('whatsappSender', whatsappSender)
  app.decorate('reportIssues', new ReportIssues(db, { log: app.log, ...options.issues }))
  // A job's stage given to someone, on their iPhone (ADR 0267), while the office has that on.
  const web = options.push?.web ?? new WebPush(db, process.env.PUBLIC_URL?.trim().replace(/\/$/, '') || 'mailto:operations@sessionhire.com')
  void web.load().catch((err: unknown) => app.log.warn({ err: err instanceof Error ? err.message : String(err) }, 'The key for browser notifications could not be read'))
  // Each answer from Apple, Google or a browser's service is counted as it comes (ADR 0363), for Admin › Status and the bell.
  const push = new WatchedPush(new Pushers({ ios: options.push?.ios ?? new Apns(apnsFromEnv()), android: options.push?.android ?? new Fcm(fcmFromEnv()), web }), db, {
    log: app.log,
    report: (err) => reportError(err, { area: 'push' }),
  })
  const pushSender = new PushSender(db, push, { log: app.log, report: (err) => reportError(err, { area: 'push' }) })
  // Everyone's call on their phone two hours before it (ADR 0345), while the office has that on.
  const dayCards = new DayCards(db, push, { log: app.log, report: (err) => reportError(err, { area: 'day-cards' }), ...options.dayCards })
  app.decorate('dayCards', dayCards)
  // An offer made by Offer waits so it can be undone (ADR 0162): as the wait ends, its invites and WhatsApp go.
  const offerWaits = new OfferWaits(
    db,
    () => {
      calendarSync?.kick()
      void whatsappSender.kick()
    },
    (err) => reportError(err, { area: 'offer-waits' })
  )
  app.decorate('offerWaits', offerWaits)
  // Made once the operations mailbox is, below; told of each change from here.
  let applicantEmails: ApplicantEmails | undefined
  /** Something changed in the app: devices pull it, the calendar catches up, an erasure is written beside the backups, and files no document has any more are deleted. */
  const changed = () => {
    void poke()
    calendarSync?.kick()
    // An offer just made goes on WhatsApp at the same moment as its calendar invite (ADR 0125), once its wait is over (ADR 0162).
    void whatsappSender.kick()
    // A stage given to someone goes to their phone once the hand-over settles (ADR 0267).
    void pushSender.kick()
    void dayCards.kick()
    void offerWaits.watch()
    void erasures?.keep()
    void documents.tidy()
    // Someone just taken on or turned down hears so (ADR 0193), while the office has that on.
    void applicantEmails?.kick()
  }
  // Their own calendars (ADR 0044): read again every few hours, from the time the caller starts it.
  const ownCalendars = new OwnCalendars(db, { ...options.ownCalendars, onChange: changed, report: (err) => reportError(err, { area: 'own-calendar' }) })
  app.decorate('ownCalendars', ownCalendars)
  app.decorate('dueErasures', new DueErasures(db, { changed, log: app.log, report: (err) => reportError(err, { area: 'erasure' }) }))
  // AA_FUEL_URL points the AA's page elsewhere, as the browser tests do, so they never read the real one.
  const fuel = options.fuel ?? aaFuel(process.env.AA_FUEL_URL ? { url: process.env.AA_FUEL_URL } : {})
  app.decorate('fuelUpdates', new FuelUpdates(db, fuel, { changed, log: app.log }))

  // A request that failed on the server is reported (ADR 0005) by the route as the
  // code names it, never the address used, which could hold a private link.
  app.addHook('onError', async (req, _reply, err) => {
    if (statusOf(err) < 500) return
    reportError(err, { route: req.routeOptions.url ?? 'unknown', method: req.method })
  })

  // What goes back when a request fails on the server: never the error's own
  // words, which could be Postgres's, with a value from the request in them.
  // A request turned away (400, 401, 404) keeps Fastify's answer saying why.
  app.setErrorHandler((err: FastifyError, req, reply) => {
    const status = statusOf(err)
    if (isCharacterError(err)) {
      reply.code(status).send({ error: CHARACTERS })
      return
    }
    // Too many tries says so in the words the app shows, as the passcode's own count does.
    if (status === 429) {
      // Connecting Google is a page visit, not a call from the app: sent back to Admin with the same words, never a page of
      // raw JSON (audit, 5 November 2026, finding 99).
      const visit = { '/api/calendar/connect': 'calendar', '/api/assistant/mailbox/connect': 'mailbox', '/api/company-accounts/connect': 'accounts' }[req.routeOptions.url ?? '']
      if (visit) {
        reply.redirect(`/?${visit}=busy#admin/connections`, 303)
        return
      }
      // A page someone opened from a link, or sent a form from (ADR 0388): the answer is a page too, never a line of JSON.
      // A browser asks for a page by name; the app's own calls and the machines with a key don't.
      const url = req.routeOptions.url ?? ''
      if (!url.startsWith('/api/') && /\btext\/html\b/.test(String(req.headers.accept ?? ''))) {
        const [, first = '', second = ''] = (req.url.split('?')[0] ?? '').split('/')
        const back = (first === 'f' || first === 'q') && second ? `/${first}/${second}` : `/${first}`
        reply.code(429).header('cache-control', 'no-store').header('x-robots-tag', 'noindex').type('text/html').send(renderTooMany(err.message, back))
        return
      }
      reply.code(429).send({ error: err.message })
      return
    }
    if (status < 500) {
      reply.send(err)
      return
    }
    // A database error's detail holds the row it was about: the log gets the fault without it.
    const logged = faultForLog(err)
    req.log.error({ req, res: reply, err: logged }, logged === err ? err.message : (logged as { message: string }).message)
    reply.code(status).send({ error: 'Something went wrong on the server.' })
  })

  // On every answer, files and faults included: a browser never guesses a file's
  // type, never shows the app inside another site's frame, and tells other sites
  // only where a link came from, not which page. Browsers remember the https
  // rule for a year, so it goes out only on https (Railway says so in the
  // forwarded protocol), never from a local server on http.
  // The server's own pages get a strict content security policy (audit finding 24); the app shell sets its own as it's
  // served, below, and a document's file a stricter one of its own (ADR 0029). Anything else isn't a page, and needs only
  // to stay out of other sites' frames.
  const pages = pagePolicy([COPY_SCRIPT, CELEBRATE_SCRIPT, EGG_SCRIPT, TEXT_SIZE_SCRIPT, PILLS_SCRIPT, PHOTOS_SCRIPT, ADD_PHOTOS_SCRIPT, IN_APP_SCRIPT, PHONE_SCRIPT, VEHICLE_SCRIPT])
  app.addHook('onSend', async (req, reply) => {
    reply.header('x-content-type-options', 'nosniff')
    if (!reply.hasHeader('content-security-policy')) {
      const html = String(reply.getHeader('content-type') ?? '').startsWith('text/html')
      reply.header('content-security-policy', html ? pages : "frame-ancestors 'none'")
    }
    reply.header('referrer-policy', 'strict-origin-when-cross-origin')
    if (publicOrigin(req).startsWith('https:')) reply.header('strict-transport-security', 'max-age=31536000; includeSubDomains')
  })

  // A change, or a live line, is taken only from the app's own pages (ADR 0358): first, so it's settled before anyone is
  // looked up. Reading is left as it is, so a link from an email or another site still opens.
  app.addHook('onRequest', async (req, reply) => {
    const changes = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS'
    const live = req.headers.upgrade?.toLowerCase() === 'websocket'
    if (!(changes || live) || req.routeOptions.config?.anySite || !fromAnotherSite(req)) return
    req.log.warn({ req, site: req.headers['sec-fetch-site'], origin: req.headers.origin }, 'Turned down: from another site')
    return String(req.headers.accept ?? '').includes('text/html') ? reply.code(403).type('text/plain; charset=utf-8').send(ANOTHER_SITE) : reply.code(403).send({ error: ANOTHER_SITE })
  })

  registerAuth(app, db, auth, passcode)
  // The mailbox that sends freelancers' codes is made further down, so it's looked up when one is asked for.
  const codeMailbox = { mailbox: () => (app.hasDecorator('assistantMailbox') ? app.assistantMailbox : undefined) }
  // A freelancer signed in with a code (ADR 0312): first, so the guards below see whose page /f/me is.
  registerCrewSignIn(app, db, codeMailbox)
  // And what those pages need done for them inside the phone apps (ADR 0315).
  registerInApp(app)
  // Staff's own pages need Google too, once it is on (ADR 0052).
  if (auth) guardStaffPages(app, db, auth.admins)
  // A freelancer's link remembers the phones it opens on, and checks a new one once the office says (ADR 0114).
  registerLinkCheck(app, db, codeMailbox)

  // The face the server's own pages are set in (crew/fonts.ts).
  registerPageFonts(app)

  // Open to anyone, so it says only that the server and its database answer, and which version is live (ADR 0388).
  // Asked of the database each time, on the reads' own connections: a deploy whose database doesn't answer fails its
  // check, and the check answers while a long change holds the write lock.
  app.get('/api/health', { config: { public: true } }, async () => {
    await currentSeq(db.reads)
    // Which version is live, so a merge Railway hasn't deployed yet shows (ADR 0093).
    return { ok: true, version: APP_VERSION, commit: commit ?? null }
  })

  // How the server is set up, for whoever looks after it: the same as Admin › Status tells in words.
  app.get('/api/health/full', { config: { needs: 'settings' } }, async (_req, reply) => {
    reply.header('cache-control', 'no-store')
    const backup = backups.status()
    return {
      ok: true,
      version: APP_VERSION,
      commit: commit ?? null,
      db: db.kind,
      auth: auth ? 'google' : passcode ? 'passcode' : 'off',
      errors: errorReporting ? 'sentry' : 'off',
      // "read-only": calendars can be read to bring jobs in, but nothing is written to Google (CALENDAR_WRITES).
      calendar: calendarSync ? (calendarSync.writes ? 'writing' : 'read-only') : 'off',
      // "fresh" false means the nightly backup has stopped working.
      backups: backup.configured ? { last: backup.lastOk?.finishedAt ?? null, fresh: backup.fresh } : 'off',
      // On the reads' own connections, so the health check answers while a long change holds the write lock.
      cursor: await currentSeq(db.reads),
    }
  })

  // For uptime checks every minute: answers without asking the database anything, so the checks don't keep Neon awake
  // (and billing) all night. It still says when the database is down: every query the server makes anyway leaves a note
  // of whether it was answered (db.ts, reachWatch), and after UP_GRACE_MS of nothing but failures this answers 503, so
  // the check raises its alert (the outage of 29 November 2026 went unseen for the eight minutes the server was up and
  // the database wasn't). Only while it is failing does it ask the database one small thing, to be sure it still is.
  app.get('/api/up', { config: { public: true } }, async (_req, reply) => {
    reply.header('cache-control', 'no-store')
    const reach = await db.reach?.recheck()
    if (reach?.failingSince && Date.now() - Date.parse(reach.failingSince) >= UP_GRACE_MS) {
      return reply.code(503).send({ ok: false, database: 'unreachable', since: reach.failingSince })
    }
    return { ok: true }
  })

  // Read by the app before anyone signs in, so it can report its own errors too.
  app.get('/api/config', { config: { public: true } }, async (): Promise<ClientConfig> => ({
    errors: errorReporting ? { dsn: errorReporting.dsn, environment: errorReporting.environment } : null,
  }))

  app.post('/api/sync/push', async (req, reply): Promise<PushResponse | void> => {
    const parsed = pushRequest.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message })
    const { clientId, mutations, sentAt, generation, partial } = parsed.data
    const started = Date.now()
    // Who is asking, for the history and for the handlers that check it (ADR 0024); nobody while sign-in is off.
    // What they may change goes with it (ADR 0034); nothing is checked while roles are off.
    const from = { ...askerOf(req), sentAt, clockBehind: clockBehind(sentAt, started) }
    const results: MutationResult[] = []
    let stale = false
    let busy = false
    // What's already applied, in one look, answered as it was the first time: a phone sending again what it sent before
    // it gave up waiting is answered at once, rather than at a dozen trips to the database a change. Starting fresh
    // empties this table (ADR 0019), so nothing found here belongs to a copy that's gone.
    // An id with a character the database can't hold fails the look, so then each is looked up on its own, as before.
    const seen = await db
      .query<{ id: string; result: MutationResult }>('SELECT id, result FROM mutations WHERE id = ANY($1::text[])', [mutations.map((m) => m.id)])
      .then(({ rows }) => rows)
      .catch((err: unknown) => {
        if (!isCharacterError(err)) throw err
        return []
      })
    const answered = new Map(seen.map((r) => [r.id, r.result]))
    // The device gave up waiting, or lost its signal: what's done stays done, and the rest isn't worked through for nobody,
    // holding the write lock from everyone else's pushes. Its resend is answered as duplicates for what was applied
    // (audit, 20 October 2026, finding 16).
    let gone = false
    const left = () => void (gone ||= !reply.raw.writableEnded)
    reply.raw.once('close', left)
    // In order: a device's later request may depend on an earlier one.
    for (const m of mutations) {
      if (gone || req.raw.socket?.destroyed) {
        req.log.info({ answered: results.length, waiting: mutations.length - results.length }, 'Push stopped part way: the device is no longer waiting for the answer')
        break
      }
      // Out of time for a device that takes part of an answer: the rest go again in its next push, after these.
      if (partial && results.length > 0 && Date.now() - started > pushBudgetMs) break
      const before = answered.get(m.id)
      if (before) {
        results.push({ ...before, duplicate: true })
        continue
      }
      // Turned down on sight (its role, or its shape): written down without waiting for the write lock (finding 66).
      const onSight = refusedOnSight(m as never, from)
      const result = await db
        .transaction(
          async (tx) => {
            // Made on a copy of the data from before someone started fresh (ADR 0019): none of it belongs any more.
            if (generation && (await clearedSince(tx, generation))) return 'stale' as const
            if (onSight) return recordRefusal(tx, clientId, m as never, from, onSight)
            // The lock was taken as the transaction began (finding 15).
            return applyMutationIn(tx, clientId, m as never, from, req.log, { own: true })
          },
          onSight ? {} : { writeLockMs: pushLockWaitMs }
        )
        .catch((err: unknown): MutationResult | 'busy' => {
          // A long change holds the write lock, or the database held this one up inside it (commands.ts): this one and
          // the rest go again shortly, and what's done is answered now.
          if (isLockBusy(err) || isHeldUp(err)) return 'busy'
          // A character the database can't hold where it can't be cleaned, such as in the change's own id or the
          // device's: nothing of it can be recorded, so it's answered here, as a refusal, and the rest of the push
          // carries on rather than failing with it and stranding the phone. A resend gets the same answer.
          if (!isCharacterError(err)) throw err
          req.log.info({ command: m.name }, 'Turned down a change with a character the database cannot hold')
          return { id: m.id, status: 'rejected', reason: { code: 'invalid', message: CHARACTERS } }
        })
      if (result === 'stale') {
        stale = true
        break
      }
      if (result === 'busy') {
        req.log.info({ answered: results.length, waiting: mutations.length - results.length }, 'Push answered busy: another change has the database for the moment')
        busy = true
        break
      }
      results.push(result)
    }
    reply.raw.off('close', left)
    if (results.some((r) => r.status === 'applied' && !r.duplicate)) changed()
    return stale ? { results: [], stale } : busy ? { results, busy } : { results }
  })

  // A pull that found nothing new while the feed's head is past the device (audit finding 19). One change landing between
  // the page and the head is enough, and is harmless now: the device keeps its cursor and the next pull brings it. Often,
  // though, it says writes are slow to commit, and it is how finding 1 lost changes before it was fixed.
  const reportBehind = reportNowAndThen(10 * 60_000, options.report)
  app.get<{ Querystring: { after?: string; latest?: string } }>('/api/sync/pull', async (req, reply): Promise<PullResponse | void> => {
    // A change number the server gave, or none: anything else is turned away in words before the query, which would refuse
    // it as a fault of the server's and report it (audit, 20 October 2026, finding 67).
    const number = (v: string | undefined) => (v === undefined || v === '' ? 0 : /^\d+$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : undefined)
    const after = number(req.query.after)
    if (after === undefined || (req.query.latest !== undefined && req.query.latest !== 'new' && number(req.query.latest) === undefined))
      return reply.code(400).send({ error: "That isn't a change number this server gave." })
    // Pulls never take the write lock, and read on connections of their own, so a phone keeps hearing everyone else's
    // changes while a long one is written, rather than waiting behind the pushes queued for it (audit finding 7).
    const db = options.db.reads
    // Only each record's latest change, when the device asks (see `latestPage`); "new" only from the start, where the copy is empty.
    const latest = req.query.latest === 'new' ? (after === 0 ? ('new' as const) : 0) : /^\d+$/.test(req.query.latest ?? '') ? Number(req.query.latest) : undefined
    const { rows, upTo } = latest === undefined ? await feedPage(db, after, pullLimit) : await latestPage(db, after, pullLimit, latest)
    const more = rows.length > pullLimit
    const page = rows.slice(0, pullLimit)
    // Money (ADR 0042) goes only to the roles that see it: for the rest its changes are left out, and the cursor still
    // moves past them, so a phone never holds a price or a quote it couldn't show.
    const money = roleSeesMoney(req.role)
    // Crew rates and private links (ADR 0046) are on records every role needs, so those go to everyone, cut down to what
    // the role reads: a booking without its rate, a person without their link.
    const reading = await readingOf(db, req.role, req.reader ?? {})
    const changes: Change[] = await asRead(
      db,
      page.filter((r) => money || !MONEY_ENTITY_NAMES.includes(r.entity)).map((r) => ({ seq: Number(r.seq), entity: r.entity, id: r.entity_id, op: r.op, data: r.data })),
      reading
    )
    // Where the feed ends, and which copy of the data this is: a device ahead of the
    // head, or holding another generation, has seen data this server no longer has.
    // Read each time, so a new generation counts at once, without a restart.
    const { rows: meta } = await db.query<{ head: string | null; generation: string | null; made_up: boolean }>(
      `SELECT (SELECT max(seq) FROM changes) AS head, (SELECT value FROM server_meta WHERE key = 'generation') AS generation,
              EXISTS (SELECT 1 FROM server_meta WHERE key = 'made_up') AS made_up`
    )
    const head = Number(meta[0]?.head ?? 0)
    const generation = meta[0]?.generation ?? undefined
    // Nothing new keeps the device where it was. Not the head: a change committed after the page was read and before
    // the head was would fall between the two, and the device would never be sent it (audit, 18 October 2026). A page of
    // the latest that isn't full goes as far as the feed did when that page was read, in the same statement, so past
    // whatever it left out (deletes, changes made again since), and nothing committed after can fall behind it.
    const cursor = more ? Number(page[page.length - 1]!.seq) : Math.max(after, page.length ? Number(page[page.length - 1]!.seq) : after, upTo ?? 0)
    if (page.length === 0 && cursor === after && head > after) {
      req.log.warn({ after, head }, 'A pull found nothing after the device, with the head of the feed past it')
      reportBehind(new EmptyPullBehindHead(`A pull found nothing after ${after}, with the head of the feed at ${head}`), { area: 'pull' })
    }
    // Began with someone starting fresh: a device starting its copy afresh drops what it had waiting (ADR 0019).
    const cleared = generation !== undefined && (await startedFresh(db, generation))
    return {
      changes,
      cursor,
      more,
      generation,
      ...(cleared ? { cleared } : {}),
      ...(meta[0]?.made_up ? { madeUp: true } : {}),
      head,
      feed: FEED,
      ...(money ? {} : { money: false }),
      ...(readsEverything(reading) ? {} : { reading }),
      // Answered with the latest of each record: up to where deletes are left out, for the device to ask with next time.
      ...(latest !== undefined ? { latest: latest === 'new' ? (upTo ?? 0) : latest } : {}),
    }
  })

  // The live connection's heartbeat: a beat each way, with nothing asked of the database, so it never keeps Neon awake.
  // The device hears the beat as a message (a browser's page never sees a ping); the server hears the browser's own
  // answer to its ping, and lets go of a connection that has missed one.
  const heard = new WeakMap<WebSocket, boolean>()
  const beat = JSON.stringify({ type: 'beat' } satisfies Beat)
  const beating = setInterval(() => {
    for (const ws of sockets) {
      if (!heard.get(ws)) {
        ws.terminate()
        sockets.delete(ws)
        continue
      }
      heard.set(ws, false)
      if (ws.readyState !== ws.OPEN) continue
      ws.ping()
      ws.send(beat)
    }
  }, liveBeatMs)
  beating.unref()

  // Which screen each device has open (ADR 0318): said on the live connection, held only while it's up, for Admin › Use.
  const here = new Here()
  app.get('/api/sync/live', { websocket: true }, async (socket, req) => {
    sockets.add(socket)
    heard.set(socket, true)
    socket.on('pong', () => heard.set(socket, true))
    socket.on('message', (data) => here.hear(socket, req.user?.id ?? null, String(data)))
    socket.on('close', () => {
      sockets.delete(socket)
      here.gone(socket)
    })
    socket.send(JSON.stringify({ type: 'poke', cursor: await currentSeq(db.reads) } satisfies Poke))
  })

  // Freelancers' private links: no app or login needed to answer an offer.
  const paymentKey = options.paymentKey || (auth ? undefined : OPEN_PAYMENT_KEY)
  registerCrewLinks(app, db, changed, feeds, { demo: !auth && !!passcode, ownCalendars, whatsapp, paymentKeys: { current: paymentKey, old: options.paymentOldKeys }, web })
  registerOwnCalendarRoutes(app, { ownCalendars })
  registerDocumentRoutes(app, { db, files: documents, onChange: changed })
  registerPhotoRoutes(app, { db, files: documents, onChange: changed })
  registerJobPhotoRoutes(app, { db, files: documents, onChange: changed })
  registerLinkPhotoRoutes(app, { db, files: documents, onChange: changed })
  registerTimesheetPaperRoutes(app, { db, files: documents, onChange: changed })
  registerVehiclePages(app, { db, files: documents, onChange: changed })
  registerLinkReports(app, { db, files: documents, issues: app.reportIssues })
  registerBackupRoutes(app, backups)
  registerDataRoutes(app, { db, backups, documents, onChange: changed })
  registerPeopleImportRoutes(app, { db, onChange: changed, keys: { current: paymentKey, old: options.paymentOldKeys } })
  registerStockImportRoutes(app, { db, onChange: changed, round: options.stockImport })
  registerItemLogRoutes(app, { db })
  registerNoticeRoutes(app, { db })
  registerAdrLink(app)
  registerPlaceRoutes(app, { search: options.places ?? nominatim() })
  registerFuelRoutes(app, { lookup: fuel })
  registerCalendarRoutes(app, { db, google, sync: calendarSync, secret: calendar?.clientSecret, onChange: () => void poke() })
  registerImportRoutes(app, { db, sync: calendarSync, onChange: () => void poke() })
  // One client for both reads, so together they keep to Current RMS's request a second.
  const rmsApi = options.currentRms && new RmsApi(options.currentRms)
  const rms = new RmsReader(db, rmsApi, app.log)
  app.decorate('rms', rms)
  const rmsPrices = new RmsPriceReader(db, rmsApi, app.log)
  app.decorate('rmsPrices', rmsPrices)
  const rmsMembers = new RmsMemberReader(db, rmsApi, app.log)
  app.decorate('rmsMembers', rmsMembers)
  registerRmsRoutes(app, { db, reader: rms, prices: rmsPrices, members: rmsMembers })
  const assistant = new Assistant(db, options.claude)
  const todo = new Todo(db, assistant, app.log, undefined, () => void poke())
  app.decorate('assistantTodo', todo)
  registerAssistantRoutes(app, { assistant, todo })
  registerProductReadRoutes(app, { assistant })
  registerPriceCheckRoutes(app, { assistant })
  registerFinishLookupRoutes(app, { assistant })
  // The screens people open (ADR 0215), kept in the app's own database for the directors.
  registerUse(app, db, { here })
  // Bugs and ideas about the app, sent from a freelancer's own page (ADR 0317), for the office and directors.
  registerReports(app, { db, files: documents, issues: app.reportIssues })
  registerPushRoutes(app, { db, push, web, dayCards })
  // Each person's counts and trophies (ADR 0225), read from the history and the bookings.
  registerAchievements(app, db, { signIn: !!auth })
  registerGameScores(app, db, { signIn: !!auth })
  registerFirstToPlay(app, db, { admins: auth?.admins })
  // The tables people play a hidden game at together (ADR 0339): in memory, as who is in the app now is.
  registerTables(app, db, { signIn: !!auth, raceLimitMs: options.raceLimitMs })
  registerAddProductsLink(app, { db, files: documents, assistant, onChange: changed })
  const mailbox = new Mailbox(db, assistant, google, calendar?.clientSecret, () => void poke(), app.log, options.gmail)
  app.decorate('assistantMailbox', mailbox)
  applicantEmails = new ApplicantEmails(db, mailbox, { appUrl: calendar?.appUrl ?? null, log: app.log })
  app.decorate('applicantEmails', applicantEmails)
  registerMailboxRoutes(app, { mailbox, google, secret: calendar?.clientSecret })
  // What comes back to each quote's email in its first week (ADR 0172): bounces, delays and the client's replies. It is
  // woken as a quote is sent and when its next email is due a look, and not at all with none being watched.
  const quoteWatch = new QuoteWatch(db, mailbox, () => void poke(), app.log)
  app.decorate('quoteWatch', quoteWatch)
  const quoteSent = () => {
    void poke()
    quoteWatch.kick()
  }
  registerQuoteEmailRoutes(app, { db, mailbox, onChange: quoteSent, logo: () => readLogo(db.reads, documents), ...(options.mx ? { mx: options.mx } : {}), ...(options.recheckMs !== undefined ? { recheckMs: options.recheckMs } : {}) })
  // A picture of a quote's LED screens in the venue's plan (ADR 0326).
  registerQuotePictureRoutes(app, { db, files: documents, onChange: changed })
  // What comes back from WhatsApp (ADR 0125, part 3): receipts, and Yes and No pressed on an offer.
  registerWhatsAppRoutes(app, { whatsapp, answers: new WhatsAppAnswers(db, whatsapp, { onChange: changed, log: app.log }) })
  // The client accepts a quote on its own link (ADR 0121), while the office has it on.
  registerAcceptRoutes(app, db, { files: documents, onChange: () => void poke(), logo: () => readLogo(db.reads, documents) })
  // What each product has earned from hire (ADR 0249), for whoever sees money.
  registerEarningsRoutes(app, { db })
  registerHiredInRoutes(app, { db })
  // A job's damage and loss statement as a PDF (ADR 0252), for whoever sees money.
  registerDamageRoutes(app, { db, files: documents, logo: () => readLogo(db.reads, documents) })
  registerDamageEmailRoutes(app, { db, mailbox, files: documents, onChange: () => void poke(), logo: () => readLogo(db.reads, documents) })
  registerOrderRoutes(app, { db, logo: () => readLogo(db.reads, documents) })
  // The public Apply page (ADR 0190): anyone can apply to join the crew, while the office has it on.
  registerJoin(app, db, { onChange: () => void poke(), paymentKey, now: options.join?.now })
  // How we look after people's details (ADRs 0193, 0308), for anyone, with no sign-in: the website, the app stores and the app link to it.
  registerPrivacy(app, db, { claude: !!options.claude, rms: !!options.currentRms, trackers: !!options.trackersKey, locked: !!options.backupKey, ...(errorReporting ? { errors: errorReporting.dsn } : {}) })
  // Links to this address open the phone app (ADR 0271): the two files a phone's maker reads to allow it.
  registerAppLinks(app)
  registerPaymentRoutes(app, db, { keys: { current: paymentKey, old: options.paymentOldKeys } })
  registerIdentityRoutes(app, db, { keys: { current: paymentKey, old: options.paymentOldKeys } })
  registerSignOutEverywhere(app, db)
  registerCrewSignIns(app, db)
  // Staff on Crew who sign in with their own Google account, not the company's (ADR 0226), for the directors.
  registerOutsideSignIns(app, db, auth)
  // Venues' 3D plans for Pixel Map Maker and Throw Calc, by a private link (ADR 0314).
  registerVenueFeed(app, { db, files: documents })
  // Who holds a company email address (ADR 0221), beside Crew and the app's sign-ins, for the directors.
  registerCompanyAccountsRoutes(app, { accounts: new CompanyAccounts(db, google, calendar?.clientSecret, calendar?.fetch, app.log), google, secret: calendar?.clientSecret })
  registerTrackerRoutes(app, { db, key: options.trackersKey, onChange: () => void poke() })
  // The label printer over the internet (ADR 0191): the printer connects out to the app with Zebra's WebLink.
  registerPrinterRoutes(app, { db, log: app.log, ...options.printer })
  // The Brother relay (ADR 0278): a computer by the PT-P900W asks the app for anything to print.
  registerPtouchRelayRoutes(app, { db, ...options.ptouchRelay })
  const status = new Status({ db, auth, passcode, push, errorReporting: errorReporting ? (URL.canParse(errorReporting.dsn) ? new URL(errorReporting.dsn).host : true) : false, backups, backupStore, documents, calendar: calendarSync, rms, assistant, mailbox, whatsapp, issues: app.reportIssues, fuel, outside: options.outside ?? {}, commit, live: () => sockets.size })
  registerStatusRoutes(app, status)
  // What has stopped and needs a director goes to their bell (audit of 22 December 2026, finding 35); the caller starts its look.
  app.decorate('statusWatch', new StatusWatch(db, status, { log: app.log }))

  // The history (ADR 0006): newest first, a page at a time, for everyone, one person or one record.
  app.get<{ Querystring: { before?: string; limit?: string; who?: string; entity?: string; id?: string; job?: string } }>('/api/history', async (req, reply) => {
    try {
      // Read by every member of staff, so in words without crew pay for a role that doesn't see it (ADR 0046), nor for a
      // head who sees only their department's (ADR 0062): the history names everyone's.
      // And without money's changes for a role that isn't sent money (ADR 0042; audit of 3 December 2026, S1), nor the words
      // of a task or someone's hours on site for a reader whose device isn't sent them (ADR 0357).
      const reading = await readingOf(db, req.role, req.reader ?? {})
      return await readHistory(db, { ...req.query, limit: Number(req.query.limit) || undefined }, readsEveryRate(reading), (reading.details ?? 'all') === 'all', documentsRead(reading), roleSeesMoney(req.role), historyReads(reading))
    } catch (err) {
      if (err instanceof BadCursor) return reply.code(400).send({ error: err.message })
      throw err
    }
  })

  // Everything, from one moment (ADR 0006). It holds everyone's details, so each download
  // goes in the history: who, when and on what device. The app records it with this
  // post as it asks for the file, so a fetch of the address alone (a browser warming
  // up a link, say) writes nothing. `client` is the app's device code.
  app.post<{ Querystring: { client?: string }; Body: { format?: unknown } }>('/api/export/record', { config: { needs: 'settings' } }, async (req, reply) => {
    const format = req.body?.format === 'json' ? 'json' : 'zip'
    const client = req.query.client ?? ''
    // The file is fetched after this, with this record in it, so the count includes it.
    const rows = (await exportRowCount(db)) + 1
    await recordExport(db, {
      clientId: /^[a-z0-9]{1,64}$/.test(client) ? client : 'server',
      userId: req.user?.id,
      device: describeDevice(req.headers['user-agent']),
      format,
      rows,
    })
    return reply.header('cache-control', 'no-store').send({ rows })
  })

  // Taking turns with a backup, which also holds the whole company in memory (turns.ts, audit, 20 October 2026, finding 9).
  app.get('/api/export.zip', { config: { needs: 'settings' } }, async (req, reply) => {
    const { everything, zip } = await takeTurns(async () => {
      const everything = await readEverything(db)
      return { everything, zip: await everythingZip(everything, req.user ?? undefined) }
    })
    return reply
      .type('application/zip')
      .header('content-disposition', `attachment; filename="${zipName(everything)}"`)
      .header('cache-control', 'no-store')
      .send(Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength))
  })

  // The same, as JSON, for scripts. A script that wants its download in the history posts to /api/export/record first.
  app.get('/api/export', { config: { needs: 'settings' } }, async (_req, reply) => {
    const json = await takeTurns(async () => everythingJson(await readEverything(db)))
    return reply.header('cache-control', 'no-store').send(json)
  })

  if (webRoot) {
    // A file under /assets/ has its content's hash in its name, so a new build never
    // reuses a name: browsers can keep it for a year without asking. The page, the
    // service worker and the manifest keep their names, so they are checked every time.
    // Judged from the web root, so a checkout in a folder that happens to be called assets changes nothing.
    const assets = join(webRoot, 'assets') + sep
    const page = join(webRoot, 'index.html')
    // Its inline theme script is let in by its hash, read from the page as built (audit finding 24).
    const shell = appShellPolicy(inlineScripts(readFileSync(page, 'utf8')), errorReporting?.dsn)
    await app.register(fastifyStatic, {
      root: webRoot,
      // The .br and .gz beside each file, made when the app is built, go to a browser that takes them (audit finding 6).
      preCompressed: true,
      cacheControl: false,
      setHeaders: (reply, path) => {
        reply.header('cache-control', path.startsWith(assets) ? 'public, max-age=31536000, immutable' : 'no-cache')
        // The page may go as its .br or .gz, which is still the page.
        if (path === page || path === `${page}.br` || path === `${page}.gz`) reply.header('content-security-policy', shell)
      },
    })
    // Anything that is not an API call, a private link, a feed or a file is the app; the app routes it.
    // A missing file under /assets/ is a plain 404, never the page: a page from before a deploy
    // asking for a file that's gone should see it fail (and reload), not get HTML as its script.
    app.setNotFoundHandler((req, reply) =>
      /^\/(api|f|cal|assets)\//.test(req.url) ? reply.code(404).send({ error: 'Not found' }) : reply.sendFile('index.html')
    )
    // Fastify's own answer would write the whole address in the log.
  } else app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'Not found' }))

  app.addHook('onClose', async () => {
    // A backup under way is given a while to finish, or marked stopped so the next server makes it up (audit finding 54).
    // Its wait starts now, beside the others below and not after them, so its note is written before the host's time is up.
    const backedUp = backups.close()
    rms.stop()
    await rms.done?.catch(() => {})
    rmsPrices.stop()
    rmsMembers.stop()
    await rmsPrices.done?.catch(() => {})
    await rmsMembers.done?.catch(() => {})
    await backedUp
    app.dueErasures.stop()
    app.fuelUpdates.stop()
    app.assistantTodo.stop()
    app.assistantMailbox.stop()
    app.quoteWatch.stop()
    app.statusWatch.stop()
    whatsappSender.stop()
    app.reportIssues.stop()
    pushSender.stop()
    dayCards.stop()
    applicantEmails?.stop()
    offerWaits.stop()
    documents.stop()
    calendarSync?.stop()
    ownCalendars.stop()
    clearInterval(beating)
    for (const ws of sockets) ws.close()
  })
  return app
}
