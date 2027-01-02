import { emailsOf, maskIdentityDetails, maskPaymentDetails, TIME_KINDS, TRADING_NAME, type Person } from '@sh/shared'
import { openIdentityWithKeys } from '../crew/identity.ts'
import { lateOf } from '../crew/late.ts'
import { getOwnCalendar } from '../crew/own-calendars.ts'
import { openWithKeys, type PaymentKeys } from '../crew/payment.ts'
import { awayFor, HAS_EMAIL, offersFor } from '../crew/store.ts'
import { timesheetsFor } from '../crew/timesheets.ts'
import type { Queryable } from '../db.ts'
import { documentsOf } from '../documents/store.ts'
import { IDENTITY_SEEN_ACTION, PAYMENT_SEEN_ACTION } from '../history-words.ts'
import { listedInSettings } from '../office/listed.ts'
import { purchasesFor } from '../purchases/store.ts'

/**
 * Everything the app keeps with a person's name to it, in the file "See everything we hold on you" on their own page
 * gives them, and says in words first (own-data-page.ts; ADR 0308; GDPR articles 15 and 20). Each part says which places in the database it holds, and
 * server/test/privacy.test.ts fails for a place that names a person, or the account they sign in with, and is in no part
 * here nor in LEFT_OUT with why: a table made later is in the file or the build stops, as for combining two people (ADR
 * 0305) and erasing one (ADR 0027).
 *
 * The file can be passed on, as the link it came from can. So it has nothing in it that opens anything (their link, a code,
 * their calendar's address), their payment and passport details only masked, as their page shows them, and no other
 * person's record: someone else is in it only where words somebody typed name them.
 */

type Read = (q: Queryable, person: Person, keys: PaymentKeys) => Promise<unknown>
interface Part {
  /** The places it holds, as table.column. None for what's theirs through another place, as a booking's timesheet is. */
  from?: readonly string[]
  /** Its rows, each as it goes in the file, for whoever `$1` is; or what reads them. */
  read: string | Read
}

const byDates = 'count(*)::int AS times, min(received_at) AS first, max(received_at) AS last'

const TASKS = `SELECT t.id, t.title, CASE WHEN $1 IN (t.owner_id, t.made_by) THEN t.note ELSE '' END AS note, p.name AS job, t.due_on::text AS "dueOn", t.plan_on::text AS "planOn",
        t.owner_id IS NOT DISTINCT FROM $1 AS "yoursToDo", t.made_by IS NOT DISTINCT FROM $1 AS "writtenByYou", t.done_by IS NOT DISTINCT FROM $1 AS "doneByYou", t.dismissed_by IS NOT DISTINCT FROM $1 AS "dismissedByYou",
        CASE WHEN t.done_by = $1 THEN t.answer ELSE '' END AS answer, t.made_at AS "madeAt", t.done_at AS "doneAt", t.dismissed_at AS "dismissedAt"
   FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
  WHERE $1 IN (t.owner_id, t.made_by, t.done_by, t.dismissed_by) OR (t.kind = 'auto' AND $1 = ANY(string_to_array(t.id, '.'))) ORDER BY t.made_at, t.id`
/** What a task the app works out is, by its id: its kind first, and a job's own stage last (`step.<job>.quote`). */
function workedOut(id: string): string {
  const parts = id.split('.')
  return TIME_KINDS.find((k) => k.key === parts[0] || k.key === `${parts[0]}.${parts.at(-1)}`)?.label ?? 'One the app works out'
}

export const PERSON_PARTS: Readonly<Record<string, Part>> = {
  daysOff: { from: ['unavailability.person_id'], read: (q, p) => awayFor(q, p.id) },
  jobs: { from: ['offers.person_id'], read: (q, p) => offersFor(q, p.id) },
  timesheets: { read: async (q, p) => [...(await timesheetsFor(q, p.id)).values()] },
  hoursOnSite: {
    from: ['site_times.by_person'],
    read: `SELECT c.project AS job, t.day::text AS day, t.arrived, t."left", t.by_person IS NOT DISTINCT FROM $1 AS "saidByYou", t.saved_at AS "savedAt"
             FROM site_times t JOIN offers o ON o.id = t.offer_id JOIN crew_calls c ON c.id = o.call_id WHERE o.person_id = $1 ORDER BY t.day, c.project`,
  },
  hoursYouSaidForOthers: {
    from: ['site_times.by_person'],
    read: `SELECT c.project AS job, count(*)::int AS times, max(t.saved_at) AS last
             FROM site_times t JOIN offers o ON o.id = t.offer_id JOIN crew_calls c ON c.id = o.call_id WHERE t.by_person = $1 AND o.person_id <> $1 GROUP BY c.project ORDER BY last`,
  },
  runningLate: { from: ['running_late.person_id'], read: (q, p) => lateOf(q, p.id) },
  // Who a job's crew ring on the day (ADR 0021).
  inChargeOn: {
    from: ['phases.contact_id'],
    read: `SELECT p.name AS job, f.name AS part, f.start_day::text AS start, f.end_day::text AS "end" FROM phases f JOIN projects p ON p.id = f.project_id WHERE f.contact_id = $1 ORDER BY f.start_day, p.name`,
  },
  driving: {
    from: ['vehicle_bookings.driver_id'],
    read: `SELECT p.name AS job, v.name AS vehicle, b.start_day::text AS start, b.end_day::text AS "end", b.notes, b.arrive_by AS "arriveBy", b.leave_at AS "leaveAt", b.drive_minutes AS "driveMinutes"
             FROM vehicle_bookings b JOIN vehicles v ON v.id = b.vehicle_id JOIN projects p ON p.id = b.project_id WHERE b.driver_id = $1 ORDER BY b.start_day, p.name`,
  },
  // The details; each file is on their page (ADR 0029).
  documents: { from: ['documents.person_id'], read: (q, p) => documentsOf(q, p.id) },
  // When they're busy, as read from their own calendar (ADR 0044); its address stays out, as their link does.
  ownCalendar: { from: ['own_calendars.person_id'], read: async (q, p) => (await getOwnCalendar(q, p.id)) ?? null },
  paymentDetails: { from: ['payment_details.person_id'], read: (q, p, keys) => locked(q, 'payment_details', p.id, (s) => openWithKeys(keys, s)?.details, maskPaymentDetails) },
  passportAndDateOfBirth: { from: ['identity_details.person_id'], read: (q, p, keys) => locked(q, 'identity_details', p.id, (s) => openIdentityWithKeys(keys, s)?.details, maskIdentityDetails) },
  // When a director looked at either in full (ADRs 0193, 0228).
  lockedDetailsOpened: {
    read: `SELECT CASE name WHEN '${PAYMENT_SEEN_ACTION}' THEN 'payment details' ELSE 'passport number and date of birth' END AS what, received_at AS at
             FROM mutations WHERE name IN ('${PAYMENT_SEEN_ACTION}', '${IDENTITY_SEEN_ACTION}') AND args->>'personId' = $1 ORDER BY received_at`,
  },
  leaveRequests: {
    from: ['leave_requests.person_id'],
    read: `SELECT type, start_day::text AS start, end_day::text AS "end", days, note, status, requested_at AS "requestedAt", decided_at AS "decidedAt", reason FROM leave_requests WHERE person_id = $1 ORDER BY start_day, id`,
  },
  daysInLieu: {
    from: ['lieu_entries.person_id'],
    read: `SELECT day::text AS day, days, note, status, logged_at AS "loggedAt", decided_at AS "decidedAt", reason FROM lieu_entries WHERE person_id = $1 ORDER BY day, id`,
  },
  leaveAllowances: { from: ['leave_allowances.person_id'], read: `SELECT year, days, carried_over AS "carriedOver", note FROM leave_allowances WHERE person_id = $1 ORDER BY year` },
  leaveYouDecided: {
    from: ['leave_requests.decided_by', 'lieu_entries.decided_by'],
    read: `SELECT what, count(*)::int AS times, max(at) AS last
             FROM (SELECT 'leave' AS what, decided_at AS at FROM leave_requests WHERE decided_by = $1 UNION ALL SELECT 'a day in lieu', decided_at FROM lieu_entries WHERE decided_by = $1) d GROUP BY what ORDER BY what`,
  },
  // What they asked to be bought, and what they voted for (ADR 0108).
  purchases: {
    from: ['purchase_requests.asked_by', 'purchase_votes.person_id'],
    read: async (q, p) => {
      const all = await purchasesFor(q, p.id)
      return { asked: all.filter((r) => r.askedBy === p.id).map(({ askerName: _a, mine: _m, ...r }) => r), votedFor: all.filter((r) => r.mine).map((r) => r.title) }
    },
  },
  // Bugs and ideas about the app they sent (ADR 0317).
  bugsAndIdeas: {
    from: ['app_reports.person_id'],
    read: `SELECT kind, what, device, state, sent_at AS "sentAt", moved_at AS "movedAt", settled_at AS "settledAt", (SELECT count(*)::int FROM app_report_shots s WHERE s.report_id = app_reports.id) AS screenshots FROM app_reports WHERE person_id = $1 ORDER BY sent_at, id`,
  },
  // The first person to play a hidden game (ADR 0320), when it was them.
  firstToPlayAGame: { from: ['games_first.person_id'], read: `SELECT game, at FROM games_first WHERE person_id = $1` },
  // Their best at the hidden games from their own page (ADR 0341), and whether they left the boards.
  bestScoresFromYourPage: { from: ['person_game_scores.person_id'], read: `SELECT game, best, at FROM person_game_scores WHERE person_id = $1 ORDER BY game` },
  leftTheGamesBoards: { from: ['people_off_board.person_id'], read: `SELECT at FROM people_off_board WHERE person_id = $1` },
  jobPhotos: {
    from: ['job_photos.added_by'],
    read: `SELECT p.name AS job, f.caption, f.tags, f.width, f.height, f.bytes, f.added_at AS "addedAt" FROM job_photos f JOIN projects p ON p.id = f.project_id WHERE f.added_by = $1 ORDER BY f.added_at, f.id`,
  },
  debriefs: {
    from: ['debriefs.by_person'],
    read: `SELECT p.name AS job, d.wrong, d.unused, d.venue, d.saved_at AS "savedAt" FROM debriefs d JOIN projects p ON p.id = d.project_id WHERE d.by_person = $1 ORDER BY d.saved_at, d.id`,
  },
  loadOuts: {
    from: ['load_outs.by_person'],
    read: `SELECT p.name AS job, l.pieces, jsonb_array_length(l.short) AS "productsShort", l.saved_at AS "savedAt" FROM load_outs l JOIN projects p ON p.id = l.project_id WHERE l.by_person = $1 ORDER BY l.saved_at, l.id`,
  },
  flySheetsIssued: {
    from: ['fly_sheets.issued_by'],
    read: `SELECT p.name AS job, s.issued->'sheet'->>'name' AS sheet, s.issued_version AS version, s.issued_at AS "issuedAt" FROM fly_sheets s JOIN projects p ON p.id = s.project_id WHERE s.issued_by = $1 ORDER BY s.issued_at, s.id`,
  },
  flySheetTicks: {
    from: ['fly_sheet_ticks.by_person'],
    read: `SELECT p.name AS job, s.issued->'sheet'->>'name' AS sheet, t.line, t.ticked, t.at FROM fly_sheet_ticks t JOIN fly_sheets s ON s.id = t.sheet_id JOIN projects p ON p.id = s.project_id WHERE t.by_person = $1 ORDER BY t.at, t.sheet_id, t.line`,
  },
  flySheetsOpened: {
    from: ['fly_sheet_opened.person_id'],
    read: `SELECT p.name AS job, s.issued->'sheet'->>'name' AS sheet, o.version, o.at FROM fly_sheet_opened o JOIN fly_sheets s ON s.id = o.sheet_id JOIN projects p ON p.id = s.project_id WHERE o.person_id = $1 ORDER BY o.at, o.sheet_id`,
  },
  consumables: {
    from: ['consumable_uses.by_person'],
    read: `SELECT p.name AS job, m.name AS product, u.qty, u.at FROM consumable_uses u JOIN projects p ON p.id = u.project_id JOIN models m ON m.id = u.model_id WHERE u.by_person = $1 ORDER BY u.at, u.id`,
  },
  counts: {
    from: ['counts.counted_by'],
    read: `SELECT coalesce(l.name, 'A case') AS "where", c.started_at AS "startedAt", c.finished_at AS "finishedAt", jsonb_array_length(c.items) AS items FROM counts c LEFT JOIN places l ON l.id = c.place_id WHERE c.counted_by = $1 ORDER BY c.started_at, c.id`,
  },
  countsStarted: {
    from: ['count_starts.counted_by'],
    read: `SELECT coalesce(l.name, 'A case') AS "where", c.started_at AS "startedAt", c.ended_at AS "endedAt" FROM count_starts c LEFT JOIN places l ON l.id = c.place_id WHERE c.counted_by = $1 ORDER BY c.started_at, c.id`,
  },
  // The to-do list's (ADR 0286), and any the app works out about them, as their certificate's to renew: that has them in its
  // id, and its kind for a title. What was written on one is there for whoever wrote it or has it to do.
  tasks: {
    from: ['tasks.owner_id', 'tasks.made_by', 'tasks.done_by', 'tasks.dismissed_by'],
    read: async (q, p) => (await q.query<{ id: string; title: string }>(TASKS, [p.id])).rows.map(({ id, title, ...t }) => ({ title: title || workedOut(id), ...t })),
  },
  jobStages: {
    from: ['job_steps.owner_id', 'job_steps.done_by'],
    read: `SELECT p.name AS job, s.step AS stage, s.due_on::text AS "dueOn", s.owner_id IS NOT DISTINCT FROM $1 AS "yoursToDo", s.done_by IS NOT DISTINCT FROM $1 AS "doneByYou", s.done_at AS "doneAt"
             FROM job_steps s JOIN projects p ON p.id = s.project_id WHERE $1 IN (s.owner_id, s.done_by) ORDER BY p.name, s.id`,
  },
  whatsappMessages: {
    from: ['whatsapp_messages.person_id'],
    read: `SELECT w.kind AS about, coalesce(p.name, c.project) AS job, w.to_number AS "to", w.state, w.problem, w.made_at AS "madeAt", w.sent_at AS "sentAt", w.delivered_at AS "deliveredAt", w.read_at AS "readAt"
             FROM whatsapp_messages w LEFT JOIN projects p ON p.id = w.project_id LEFT JOIN offers o ON o.id = w.offer_id LEFT JOIN crew_calls c ON c.id = o.call_id WHERE w.person_id = $1 ORDER BY w.made_at, w.id`,
  },
  phoneNotifications: { from: ['push_sent.person_id'], read: `SELECT said, state, phones, at FROM push_sent WHERE person_id = $1 ORDER BY at, id` },
  // Their calls two hours ahead (ADR 0345): the phones they turned them on for, and each that went.
  callsSentToYourPhone: {
    from: ['day_cards.person_id'],
    read: `SELECT day::text AS day, card->>'job' AS job, card->>'call' AS call, state, phones, sent_at AS "sentAt" FROM day_cards WHERE person_id = $1 ORDER BY day, id`,
  },
  phonesYourCallsGoTo: { from: ['push_devices.person_id'], read: `SELECT platform, made_at AS first, seen_at AS last FROM push_devices WHERE person_id = $1 ORDER BY made_at, token` },
  emailsOnJoining: { from: ['applicant_emails.person_id'], read: `SELECT kind AS about, to_email AS "to", state, made_at AS "madeAt", sent_at AS "sentAt" FROM applicant_emails WHERE person_id = $1 ORDER BY made_at, id` },
  calendarInvites: {
    from: ['calendar_guests.person_id'],
    read: `SELECT d.day::text AS day, d.title, g.email AS "to", g.response AS answer, g.updated_at AS "updatedAt" FROM calendar_guests g LEFT JOIN calendar_days d ON d.id = g.day_id WHERE g.person_id = $1 ORDER BY d.day, g.day_id`,
  },
  // The phones their link remembers, and what it has emailed them (ADR 0114): never what opens it.
  phonesYourLinkKnows: { from: ['link_devices.person_id'], read: `SELECT device, created_at AS first, used_at AS last FROM link_devices WHERE person_id = $1 ORDER BY created_at, id` },
  whereYouAreSignedIn: { from: ['crew_sessions.person_id'], read: `SELECT email, device, created_at AS since, last_seen_at AS last FROM crew_sessions WHERE person_id = $1 ORDER BY created_at, id` },
  codesForYourLink: {
    from: ['link_code_events.person_id', 'link_codes.person_id', 'link_lost.person_id', 'crew_sign_in_codes.person_id'],
    read: `SELECT CASE kind WHEN 'sent' THEN 'a code emailed' WHEN 'wrong' THEN 'a wrong code typed' ELSE 'the link emailed' END AS what, at FROM link_code_events WHERE person_id = $1
           UNION ALL SELECT 'a code not used yet', sent_at FROM link_codes WHERE person_id = $1
           UNION ALL SELECT 'a code to sign in, not used yet', sent_at FROM crew_sign_in_codes WHERE person_id = $1
           UNION ALL SELECT 'the link last asked for', sent_at FROM link_lost WHERE person_id = $1 ORDER BY at, what`,
  },
  // Which parts of their own page they opened (ADR 0324).
  pagesYouOpened: { from: ['use_screens.person_id'], read: `SELECT screen AS page, count(*)::int AS times, min(at) AS first, max(at) AS last FROM use_screens WHERE person_id = $1 GROUP BY screen ORDER BY screen` },
  changesFromYourLink: {
    read: `SELECT name AS what, ${byDates} FROM mutations WHERE client_id IN ('link:' || $1::text, 'calendar:' || $1::text, 'whatsapp:' || $1::text) GROUP BY name ORDER BY name`,
  },
  recordsCombinedWithThis: { from: ['person_merges.into_id'], read: `SELECT merged_at AS at FROM person_merges WHERE into_id = $1 ORDER BY merged_at` },
  // By their address rather than their record: a client's quote that was copied to them.
  quoteEmailsCopiedToYou: {
    read: async (q, p) =>
      (
        await q.query(
          `SELECT p.name AS job, e.version, e.sent_at AS "sentAt" FROM quote_emails e JOIN projects p ON p.id = e.project_id
            WHERE EXISTS (SELECT 1 FROM unnest(e.cc_addresses || e.copy_to) a WHERE lower(trim(a)) = ANY($1::text[])) ORDER BY e.sent_at, e.id`,
          [emailsOf(p)]
        )
      ).rows,
  },
  // Lists inside a setting, which no column of the database names.
  inOurSettings: { read: (q, p) => listedInSettings(q, p) },
}

/** What's kept with an account they sign in to the app with; a part with nothing in it isn't in the file. */
export const ACCOUNT_PARTS: Readonly<Record<string, { from: readonly string[]; read: string }>> = {
  signedInOn: { from: ['sessions.user_id'], read: `SELECT user_agent AS device, created_at AS "signedIn", last_seen_at AS "lastUsed" FROM sessions WHERE user_id = $1 ORDER BY created_at, id` },
  notificationsOn: { from: ['push_devices.user_id'], read: `SELECT platform, made_at AS first, seen_at AS last FROM push_devices WHERE user_id = $1 ORDER BY made_at, token` },
  screensOpened: { from: ['use_screens.user_id'], read: `SELECT screen, count(*)::int AS times, min(at) AS first, max(at) AS last FROM use_screens WHERE user_id = $1 GROUP BY screen ORDER BY screen` },
  trophies: { from: ['achievements_seen.user_id'], read: `SELECT key AS trophy, seen_at AS at FROM achievements_seen WHERE user_id = $1 ORDER BY seen_at, key` },
  firstToPlay: { from: ['games_first.user_id'], read: `SELECT game, at FROM games_first WHERE user_id = $1` },
  bestScores: { from: ['game_scores.user_id'], read: `SELECT game, best, at FROM game_scores WHERE user_id = $1 ORDER BY game` },
  connected: {
    from: ['calendar_link.connected_by', 'assistant_mailbox.connected_by', 'company_accounts_link.connected_by'],
    read: `SELECT 'the calendar' AS what, connected_at AS at FROM calendar_link WHERE connected_by = $1
           UNION ALL SELECT 'the office mailbox', connected_at FROM assistant_mailbox WHERE connected_by = $1
           UNION ALL SELECT 'the company''s Google accounts', connected_at FROM company_accounts_link WHERE connected_by = $1`,
  },
  sentToClients: {
    from: ['quote_emails.sent_by', 'damage_emails.sent_by', 'damage_statements.emailed_by', 'damage_statements.sent_otherwise_by'],
    read: `SELECT s.what, p.name AS job, s.at
             FROM (SELECT 'a quote' AS what, project_id, sent_at AS at FROM quote_emails WHERE sent_by = $1
                   UNION ALL SELECT 'a damage statement', project_id, sent_at FROM damage_emails WHERE sent_by = $1
                   UNION ALL SELECT 'the last damage statement emailed', project_id, emailed_at FROM damage_statements WHERE emailed_by = $1
                   UNION ALL SELECT 'a damage statement sent another way', project_id, sent_otherwise_at FROM damage_statements WHERE sent_otherwise_by = $1) s
             LEFT JOIN projects p ON p.id = s.project_id ORDER BY s.at, s.what`,
  },
  saidOfAJob: {
    from: ['job_billing.said_by', 'quotes.stands_by'],
    read: `SELECT s.what, p.name AS job, s.at
             FROM (SELECT 'how it was billed' AS what, project_id, said_at AS at FROM job_billing WHERE said_by = $1 UNION ALL SELECT 'that its quote stands', project_id, stands_at FROM quotes WHERE stands_by = $1) s
             LEFT JOIN projects p ON p.id = s.project_id ORDER BY s.at, s.what`,
  },
  changes: { from: ['mutations.user_id'], read: `SELECT name AS what, ${byDates} FROM mutations WHERE user_id = $1 GROUP BY name ORDER BY name` },
}

/** The places left out, and why. What of these they can have another way, the file says at its end (NOT_IN_HERE). */
export const LEFT_OUT: Readonly<Record<string, string>> = {
  'person_merges.from_id': 'Who each old link was for: a record that is part of theirs now, whose date the file has.',
  'erasures.person_id': 'Someone whose details were erased has no page to download from.',
  'inspections.by': 'A name typed as words, of whoever did a safety test: not a record of the person.',
  'payment_details.changed_by': 'The name, as words, of whoever last changed them.',
  'identity_details.changed_by': 'The name, as words, of whoever last changed them.',
  'rms_matches.linked_by': 'The name, as words, of whoever said which job a Current RMS one is.',
  'rms_set_aside.set_by': 'The name, as words, of whoever set a Current RMS job aside.',
  'rms_dates_fixed.set_by': "The name, as words, of whoever corrected a Current RMS job's days.",
  'rms_accessories_dropped.set_by': 'The name, as words, of whoever left an accessory out.',
}

const NOT_IN_HERE = [
  "Your payment and passport details in full. They have most of each number hidden here, as this file can be passed on: ask the office to show you them.",
  'The files themselves. Your photo and documents are on your own page; for a photo you put on a job, ask the office.',
  "Your private link, the address of your calendar and any code we sent you, as each of them opens something of yours.",
  'Emails between you and us, and anything our notes on a job say of you: ask the office.',
  "Your details as the contact at a client, a venue or a supplier, if you're one: ask the office.",
  'Each change made to your details, and each one you made, one by one, and your name where someone typed it as words: ask the office.',
  'Our locked backups, which hold the same as this for up to 13 months.',
]

export async function ownData(q: Queryable, person: Person, keys: PaymentKeys = {}): Promise<Record<string, unknown>> {
  const { linkToken: _secret, ...profile } = person
  const file: Record<string, unknown> = {
    about: `What ${TRADING_NAME}'s app keeps with your name to it, as it was when you downloaded this. What isn't in here, and how to get it, is at the end.`,
    exportedAt: new Date().toISOString(),
    profile,
  }
  for (const [name, part] of Object.entries(PERSON_PARTS)) file[name] = typeof part.read === 'string' ? (await q.query(part.read, [person.id])).rows : await part.read(q, person, keys)

  const emails = emailsOf(person)
  // One they sent again on the Apply page, still to be read: whether payment details came with it, never what they are.
  file.applications = (
    await q.query(
      `SELECT first_name AS "firstName", last_name AS "lastName", email, phone, department, skills, day_rate_cents AS "dayRateCents", trades_as AS "tradesAs", based_in AS "basedIn", about, applied_at AS "appliedAt",
              payment_sealed IS NOT NULL AS "paymentDetailsGiven" FROM applications WHERE lower(trim(email)) = ANY($1::text[]) ORDER BY applied_at`,
      [emails]
    )
  ).rows
  // Any account that signs in with one of their addresses, as erasing finds them (ADR 0027): not one whose address someone else in the app has too.
  const { rows: accounts } = await q.query<{ id: string }>(
    `SELECT u.id, u.name, u.email, u.picture, u.google_sub AS "googleId", u.created_at AS since, u.last_sign_in_at AS "lastSignedIn", u.start_screen AS "opensOn", coalesce(u.off_board, false) AS "offTheLeaderboard", u.disabled AS "switchedOff"
       FROM users u WHERE lower(trim(u.email)) = ANY($1::text[]) AND NOT EXISTS (SELECT 1 FROM people WHERE id <> $2 AND ${HAS_EMAIL('lower(trim(u.email))')}) ORDER BY u.created_at, u.id`,
    [emails, person.id]
  )
  file.accounts = []
  for (const { id, ...account } of accounts) {
    const kept: Record<string, unknown> = { ...account }
    for (const [name, part] of Object.entries(ACCOUNT_PARTS)) {
      const { rows } = await q.query(part.read, [id])
      if (rows.length) kept[name] = rows
    }
    ;(file.accounts as unknown[]).push(kept)
  }
  file.notInHere = NOT_IN_HERE
  return file
}

/** Their locked details as their own page shows them, masked; null when none are kept. */
async function locked<T>(q: Queryable, table: 'payment_details' | 'identity_details', personId: string, open: (sealed: string) => T | undefined, mask: (details: T) => T): Promise<T | string | null> {
  const { rows } = await q.query<{ sealed: string }>(`SELECT sealed FROM ${table} WHERE person_id = $1`, [personId])
  if (!rows[0]) return null
  const details = open(rows[0].sealed)
  return details ? mask(details) : "We have these, but the app can't open them just now: ask the office."
}
