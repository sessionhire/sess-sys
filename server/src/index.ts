import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildApp } from './app.ts'
import { whatsappConfig } from './whatsapp/api.ts'
import type { ClaudeConfig } from './assistant/claude.ts'
import { DEFAULT_MODEL } from '@sh/shared'
import { assertPublicAddress, assertSignInKept, authFromEnv, googleClientFromEnv, passcodeFromEnv, passcodeWarning } from './auth/config.ts'
import { backupKeyFromEnv } from './backup/crypto.ts'
import { trackersKeyWarning } from './trackers/routes.ts'
import { restoreFrom } from './backup/service.ts'
import { dirStore, storeFromEnv } from './backup/store.ts'
import { dbFromEnv, faultForLog, waitForDatabase } from './db.ts'
import { eraseAgainFromStore } from './erasure/list.ts'
import { nominatim } from './projects/places.ts'
import { outsideLooks } from './status.ts'
import { paymentKeysFromEnv, resealPayments } from './crew/payment.ts'
import { backupWatch, errorReportingFromEnv, flushReports, reportError, startErrorReporting, watchEventLoop } from './monitoring.ts'

// Error reporting first, so a start-up that goes wrong is reported too (ADR 0005).
const errorReporting = errorReportingFromEnv()
if (errorReporting) startErrorReporting(errorReporting)

try {
  await main()
} catch (err) {
  reportError(err, { area: 'start-up' })
  await flushReports()
  console.error(err)
  process.exit(1)
}

async function main() {
  const webDist = process.env.WEB_ROOT ?? fileURLToPath(new URL('../../web/dist', import.meta.url))
  const auth = authFromEnv()
  // Its own address, before anything else: with sign-in on it is never taken from a request (audit of 3 December 2026, S3).
  assertPublicAddress(auth)
  const passcode = auth ? undefined : passcodeFromEnv()
  const google = googleClientFromEnv()
  const payment = paymentKeysFromEnv(process.env, google?.clientSecret)
  const backupStore = storeFromEnv()
  const backupKey = backupKeyFromEnv()
  // Documents' files go with the backups (ADR 0029); with none, a folder for local use and the browser tests.
  const documentStore = backupStore ?? (process.env.DOCUMENTS_DIR ? dirStore(process.env.DOCUMENTS_DIR) : undefined)
  const commit = process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 12)
  const db = await dbFromEnv()
  // Waits for the database rather than giving up at its first refusal (the outage of 29 November 2026); told to Sentry once.
  await waitForDatabase(db, { onFirstFailure: (err) => reportError(err, { area: 'start-up' }) })

  // Putting the data back after a disaster (ADR 0004): deploy against a new,
  // empty database with RESTORE_FROM set. Ignored once the database has tables.
  const restored = process.env.RESTORE_FROM ? await restoreFrom(db, backupStore, process.env.RESTORE_FROM.trim(), backupKey) : undefined

  const app = await buildApp({
    db,
    logger: true,
    webRoot: existsSync(webDist) ? webDist : undefined,
    auth,
    passcode,
    backupStore,
    backupKey,
    documentStore,
    commit,
    errorReporting,
    backupWatch: errorReporting ? backupWatch() : undefined,
    // Writing to Google Calendar stays off until CALENDAR_WRITES is on: Colly's call, 16 October 2026.
    // Local stand-ins the browser tests read calendars from (ADR 0044): never set where the server runs for real.
    places: nominatim({ base: process.env.NOMINATIM_URL || undefined }),
    // Admin › Status asks the map search and GitHub's copy of the changelog (ADR 0093); the browser tests point both nowhere.
    outside: outsideLooks({ mapsBase: process.env.NOMINATIM_URL || undefined, latestUrl: process.env.LATEST_VERSION_URL || undefined }),
    raceLimitMs: Number(process.env.RACE_LIMIT_TEST_MS) > 0 ? Number(process.env.RACE_LIMIT_TEST_MS) : undefined,
    ownCalendars: process.env.OWN_CALENDAR_TEST_HOSTS ? { testHosts: process.env.OWN_CALENDAR_TEST_HOSTS.split(',').map((h) => h.trim()).filter(Boolean) } : undefined,
    // Current RMS, read only (ADR 0078). Colly saved the key as CURRENT_CMS_KEY, 23 October 2026; the subdomain is the company's own.
    currentRms: currentRmsKey() ? { subdomain: process.env.CURRENT_RMS_SUBDOMAIN?.trim() || 'sessionhire', apiKey: currentRmsKey()! } : undefined,
    claude: claudeConfig(),
    // Offers on WhatsApp (ADR 0125): Meta's Cloud API, straight to Meta. Without WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID, Admin says it isn't set up.
    whatsapp: whatsappConfig(),
    // Bugs and ideas as issues on GitHub (ADR 0322): the live app only, as each issue is one anyone can see.
    issues: { token: process.env.GITHUB_ISSUES_TOKEN?.trim() || undefined, appUrl: process.env.PUBLIC_URL?.replace(/\/$/, '') },
    // Trackers' reports (ADR 0107) come in only with this key, which Digital Matter's connector sends.
    trackersKey: process.env.TRACKERS_KEY?.trim() || undefined,
    // People's payment details (ADR 0193) are locked with their own key; older keys only unlock, to lock again.
    paymentKey: payment.keys.current,
    paymentOldKeys: payment.keys.old,
    calendar: google ? { ...google, appUrl: process.env.PUBLIC_URL?.replace(/\/$/, ''), writes: process.env.CALENDAR_WRITES?.trim().toLowerCase() === 'on' } : undefined,
  })
  await assertSignInKept(db, auth)
  if (backupStore) {
    // Before anyone can use it: someone erased on request whom this copy has back (a wind-back with Neon's own
    // history, or a restore that stopped part way) is erased again, and the list beside the backups kept up to date (ADR 0027).
    try {
      const again = await eraseAgainFromStore(db, backupStore, { everyone: false })
      if (again) app.log.warn({ erasedAgain: again }, 'People erased on request were back in this copy of the data, so they were erased again')
    } catch (err) {
      app.log.warn({ err: faultForLog(err) }, 'Could not check the list of erasures beside the backups')
    }
    await app.erasures?.keep()
  }
  // Payment details locked with a key since changed are locked again with today's (ADR 0193).
  if (payment.problem) app.log.warn(payment.problem)
  try {
    const { resealed, unreadable } = await resealPayments(db, payment.keys)
    if (resealed) app.log.info({ resealed }, 'Locked payment details again with the current key')
    if (unreadable) app.log.warn({ unreadable }, 'Some payment details could not be unlocked with any key the server has')
  } catch (err) {
    app.log.warn({ err: faultForLog(err) }, 'Could not lock payment details again with the current key')
  }
  // Then what an erasure kept and the law no longer asks for, as on every day from now on (ADR 0027).
  await app.dueErasures.start()
  const port = Number(process.env.PORT ?? 3030)
  await app.listen({ port, host: process.env.HOST ?? '0.0.0.0' })
  // Held up for over a second, answering nobody: logged, and reported (audit finding 19).
  watchEventLoop(app.log)
  // Freelancers' own calendars, read again every few hours (ADR 0044).
  app.ownCalendars.start()
  if (process.env.RACE_LIMIT_TEST_MS) app.log.warn('RACE_LIMIT_TEST_MS is set: races at a table end early. It is for the browser tests only.')
  if (process.env.OWN_CALENDAR_TEST_HOSTS) app.log.warn('OWN_CALENDAR_TEST_HOSTS is set: calendars may be read over plain http from the hosts it names. It is for the browser tests only.')
  // Documents' files no document has any more, deleted, as each day from now on (ADR 0029). Not waited for: it talks to
  // the bucket, which mustn't hold up the server starting, and it says in the log what it couldn't do.
  void app.documents.start()
  // The fuel price from each new month of the AA's survey (ADR 0086). Not waited for: it reads their page.
  void app.fuelUpdates.start()
  app.assistantTodo.start()
  app.assistantMailbox.start()
  // Each quote's email watched for a week for a bounce, a delay or a reply (ADR 0172), while the mailbox is connected.
  app.quoteWatch.start()
  // What has stopped working and needs a director, for their bell (audit of 22 December 2026, finding 35).
  app.statusWatch.start()
  // Offers on WhatsApp (ADR 0125): anything queued while the server was away goes now, and a look each minute while any waits.
  app.whatsappSender.start()
  app.reportIssues.start()
  // Emails to people who applied (ADR 0193): anything queued while the server was away goes now.
  app.applicantEmails.start()
  void app.applicantEmails.kick()
  // Offers still waiting to be undone as the server went down (ADR 0162): what they held goes as each wait ends.
  void app.offerWaits.watch()
  void app.dayCards.kick()
  app.log.info({ db: db.kind }, db.kind === 'memory' ? 'Database: in memory (nothing is kept after a restart)' : `Database: ${db.kind}`)
  const shortKey = trackersKeyWarning(process.env.TRACKERS_KEY?.trim() || undefined)
  if (shortKey) app.log.warn(shortKey)
  if (auth) app.log.info({ domains: auth.domains, emails: auth.emails.length }, 'Sign-in: Google, staff only')
  else if (passcode) {
    app.log.info('Sign-in: a shared passcode (DEMO_PASSCODE), for made-up data only')
    const short = passcodeWarning(passcode)
    if (short) app.log.warn(short)
  }
  else app.log.warn('Sign-in is off: anyone who can reach the app can use it. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to switch it on.')
  if (restored)
    app.log.warn(
      { from: restored.key, rows: restored.report.rows, madeAt: restored.report.header.createdAt, erasedAgain: restored.erasedAgain },
      'Restored the database from a backup. Remove RESTORE_FROM now.'
    )
  else if (process.env.RESTORE_FROM) app.log.info('RESTORE_FROM is set but the database already has data, so nothing was restored. It can be removed.')
  if (backupStore) {
    app.backups.start()
    app.log.info({ where: backupStore.where, next: app.backups.status().next, encrypted: !!backupKey }, 'Backups: nightly, each checked by a test restore')
    if (!backupKey) app.log.warn('Backups are not encrypted: each file holds every private link in plain text. Set BACKUP_KEY to encrypt them (docs/backups.md).')
  } else {
    app.log.warn('Backups are off: set the BACKUP_S3_ settings to switch them on (docs/backups.md).')
    // Said plainly, since a wind-back with Neon's own history to before an erasure would bring that person back (ADR 0027).
    app.log.warn('The list of people erased on request is kept only in the database, in its erasures table, until backups are on.')
  }
  if (!documentStore) app.log.warn("Documents' files are off: they go in the backups' storage, so set the BACKUP_S3_ settings (docs/backups.md). Their details and expiry dates are kept meanwhile.")
  else if (!backupKey) app.log.warn("Documents' files are not encrypted: set BACKUP_KEY to encrypt them, as for backups (docs/backups.md).")
  if (errorReporting) app.log.info({ environment: errorReporting.environment }, 'Errors: reported to Sentry, with no personal details')
  else app.log.warn('Error reporting is off: set SENTRY_DSN to switch it on (docs/monitoring.md).')
  if (app.calendar) {
    await app.calendar.start()
    app.log.info('Google Calendar: available; connect a calendar on the Admin tab')
  } else app.log.info('Google Calendar: needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, like sign-in.')

  let stopping = false
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, async () => {
      if (stopping) return
      stopping = true
      // Said, so a deploy that stops a backup or a push part way can be told from a crash (audit, 20 October 2026, finding 54).
      app.log.info({ signal }, 'Shutting down: finishing the requests and any backup under way')
      // A deploy tells the old copy to stop a second or two after the new one is up, while the host still sends it
      // requests: closing at once refused them (a handful of 502s on every deploy, audit of 3 December 2026). So it
      // keeps answering for a few seconds first. Ctrl-C at a desk stops at once.
      if (signal === 'SIGTERM') await new Promise((r) => setTimeout(r, stopLingerMs()))
      await app.close()
      await db.close()
      await flushReports()
      process.exit(0)
    })
  }
}

/**
 * How long the server keeps answering after it's told to stop: five seconds, or STOP_LINGER_MS (0 in tests), and never
 * more than eight, so that with the wait for a backup under way (SHUTDOWN_WAIT, 18 s) it ends inside the host's 30.
 */
function stopLingerMs(): number {
  const given = Number(process.env.STOP_LINGER_MS)
  return process.env.STOP_LINGER_MS !== undefined && Number.isFinite(given) && given >= 0 ? Math.min(given, 8_000) : 5_000
}

/** The Current RMS API key, by the name it was saved under on Railway or the name it was meant to have. */
function currentRmsKey(): string | undefined {
  return (process.env.CURRENT_RMS_API_KEY || process.env.CURRENT_CMS_KEY)?.trim() || undefined
}

/**
 * Claude inside the app (ADR 0096): ANTHROPIC_API_KEY, with CLAUDE_MODEL to
 * choose another model and CLAUDE_MONTHLY_LIMIT_USD for what it may spend
 * in a month, $50 unless said.
 */
function claudeConfig(): ClaudeConfig | undefined {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim()
  if (!apiKey) return undefined
  const limit = Number(process.env.CLAUDE_MONTHLY_LIMIT_USD?.trim() || '50')
  return { apiKey, model: process.env.CLAUDE_MODEL?.trim() || DEFAULT_MODEL, limitCents: Number.isFinite(limit) && limit >= 0 ? Math.round(limit * 100) : 5_000 }
}
