import { alertNotice, readAlerts } from './status-alerts.ts'
import {
  ADDED_AT_PICK,
  CLAUDE_CLIENT,
  dayLabel,
  documentsRead,
  HOLDING,
  irishToday,
  jobOnHold,
  KIT_OF,
  LIVE,
  MONEY_CHANGE_PATTERN,
  MONEY_COMMANDS,
  NOTICE_WHY,
  offerNews,
  PROJECT_STATUSES,
  readsEveryRate,
  STAGE_LABELS,
  STAGE_OF,
  roleSeesMoney,
  STOPPED,
  TIMESHEET_PAPER_ACTION,
  worthToReplace,
  type Notice,
  type NoticesPage,
  type OfferNews,
  type OfferStanding,
  type OfferStatus,
  type JobStage,
  type JobStep,
} from '@sh/shared'
import { VEHICLE_DOCUMENT_SENT_ACTION, VEHICLE_FAULT_SENT_ACTION } from '@sh/shared'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { HAS_EMAIL } from './crew/store.ts'
import type { Db, Queryable } from './db.ts'
import { jobHasMoved } from './finance/quoted.ts'
import { SELECT, toEntries, type DocumentsRead, type HistoryReads, type Row } from './history.ts'
import { PAYMENT_DETAILS_ACTION, QUOTE_CHANGES_ACTION, QUOTE_ONLINE_ACTION, REPORT_SENT_ACTION } from './history-words.ts'
import { usesTimesheets } from './office/store.ts'
import { historyReads, readingOf } from './reading.ts'

/**
 * Notifications (ADR 0058): the changes other people made, lately, to what
 * is someone's own. Read from the history (ADR 0006), so each says what was
 * done in the same words the History tab uses, by whom and when, and
 * nothing new is kept but how far each person has read. In the app only:
 * nothing here sends an email, a text or a push to anyone.
 *
 * What's someone's own, nearest them first (`NOTICE_WHY`):
 *
 * - **you**: their record on the Crew tab, their offers and bookings, the
 *   timesheets for them, their leave, days in lieu and allowance, days
 *   marked off, their documents, the vans they're down to drive, the
 *   job steps given to them (ADR 0073), and what they asked to be bought
 *   (ADR 0077);
 * - **sent**: the offers they sent, so an answer comes back to them, and
 *   the quotes they emailed, so a bounce or the client's reply does (ADR 0172);
 * - **on**: the jobs they're on, as crew on a live offer, the contact on
 *   the day for a phase, a driver, or with a step of it given to them: the
 *   job, its phases and its calls;
 * - **made**: the jobs they made in the app, with the offers on them.
 *
 * With nobody signed in (a demo copy, or sign-in off), the device is the
 * person: the jobs made and offers sent on it are its own.
 *
 * And, last, the hand-offs that make it their department's turn (UX sweep,
 * 6 November 2026, move 12), once per job each, read from history rows that
 * exist: a job going confirmed, to the heads of the departments on its calls
 * and kit and the warehouse's heads ("Confirmed: Harbour Lights, Mon 9
 * Nov"); and a job's first kit scanned out, to the office ("Gone out:
 * Harbour Lights"). A client's yes on their quote's link goes the same
 * way, to whoever has the job's Quoting tasks and whoever emailed the quote
 * ("Accepted online: Harbour Lights, by Niamh Walsh. Confirm the job."). And
 * payment details changed from someone's link go to directors and the
 * office, who pay ("Aoife Brennan changed their payment details on their own
 * page. Ring them before paying to a new account.").
 *
 * A job's stage given to them, or taken off them, is said to them once per hand-over ("Yours now: Quoting on Harbour
 * Lights, Tue 4 Mar"), however many of the stage's tasks went with it (Colly, 9 December 2026).
 *
 * Their own changes are never news to them, on any device, nor on their
 * private link or in Google Calendar. Noting an answer (`offer.seen`) is
 * the office's housekeeping, so it's left out.
 */

/** How far back the list goes. */
export const NOTICE_DAYS = 30
/** The most the list holds. */
export const NOTICE_LIMIT = 100
/** Changes that are housekeeping, never news. */
const QUIET = ['offer.seen']
/**
 * Combining people or jobs (ADR 0305) moves what somebody already had: work of theirs is under another record of them, or on the
 * job theirs is part of now. Said as itself, and never as work given to them, an offer closed or kit gone out.
 */
export const COMBINING = ['person.merge', 'project.merge']
/** Timesheets' changes, which aren't news while the company doesn't use timesheets (ADR 0090). */
const TIMESHEET_CHANGES = ['timesheet.send', 'timesheet.approve', 'timesheet.reopen', TIMESHEET_PAPER_ACTION, 'timesheet.paperRemove']

export interface NoticeReader {
  /** The signed-in account; none on a demo copy or while sign-in is off. */
  userId?: string
  /** Who they are on the Crew tab, when found. */
  personId?: string
  /** This device, whose changes are theirs too while nobody is signed in. */
  clientId?: string
}

/** A change they made: by their account, or, with nobody signed in, on this device. */
const BY_THEM = `($1::text IS NOT NULL AND m.user_id = $1::text OR $1::text IS NULL AND $7::text IS NOT NULL AND m.client_id = $7::text)`

interface Hit {
  id: string
  rank: number
  about: string
}

/** The changes, newest first, that others made to what's this reader's own. */
export async function readNotices(q: Queryable, reader: NoticeReader, rates = true, notes = true, timesheets = true, docs: DocumentsRead = true, money = true, reads?: HistoryReads): Promise<Notice[]> {
  const user = reader.userId ?? null
  const person = reader.personId ?? null
  // What they did themselves, wherever they did it.
  const own = [...(person ? [`link:${person}`, `calendar:${person}`, `whatsapp:${person}`] : []), ...(reader.clientId ? [reader.clientId] : [])]
  const { rows: hits } = await q.query<Hit>(
    `WITH made AS (
       SELECT m.args->>'id' AS id FROM mutations m
        WHERE ${BY_THEM} AND m.name = 'project.create' AND m.status = 'applied'
     ),
     onjob AS (
       SELECT c.project_id AS id FROM offers o JOIN crew_calls c ON c.id = o.call_id
        WHERE o.person_id = $2::text AND o.status = ANY($3::text[]) AND c.project_id IS NOT NULL
       UNION SELECT project_id FROM phases WHERE contact_id = $2::text
       UNION SELECT project_id FROM vehicle_bookings WHERE driver_id = $2::text
       UNION SELECT project_id FROM job_steps WHERE owner_id = $2::text
     ),
     mine (entity, id, rank) AS (
       SELECT 'person', $2::text, 0 WHERE $2::text IS NOT NULL
       UNION ALL SELECT 'offer', id, 0 FROM offers WHERE person_id = $2::text
       UNION ALL SELECT 'timesheet', t.id, 0 FROM timesheets t JOIN offers o ON o.id = t.id WHERE o.person_id = $2::text
       UNION ALL SELECT 'leaveRequest', id, 0 FROM leave_requests WHERE person_id = $2::text
       UNION ALL SELECT 'lieuEntry', id, 0 FROM lieu_entries WHERE person_id = $2::text
       UNION ALL SELECT 'leaveAllowance', id, 0 FROM leave_allowances WHERE person_id = $2::text
       UNION ALL SELECT 'unavailability', id, 0 FROM unavailability WHERE person_id = $2::text
       UNION ALL SELECT 'document', id, 0 FROM documents WHERE person_id = $2::text
       UNION ALL SELECT 'vehicleBooking', id, 0 FROM vehicle_bookings WHERE driver_id = $2::text
       UNION ALL SELECT 'jobStep', id, 0 FROM job_steps WHERE owner_id = $2::text
       UNION ALL SELECT 'purchaseRequest', id, 0 FROM purchase_requests WHERE asked_by = $2::text
       UNION ALL SELECT 'quoteEmail', id, 1 FROM quote_emails WHERE sent_by = $1::text
       UNION ALL SELECT 'offer', c.entity_id, 1 FROM mutations m JOIN changes c ON c.mutation_id = m.id
                  WHERE ${BY_THEM} AND m.name = 'offer.send' AND c.entity = 'offer'
       UNION ALL SELECT 'project', id, 2 FROM onjob
       UNION ALL SELECT 'phase', p.id, 2 FROM phases p JOIN onjob j ON j.id = p.project_id
       UNION ALL SELECT 'crewCall', c.id, 2 FROM crew_calls c JOIN onjob j ON j.id = c.project_id
       UNION ALL SELECT 'project', id, 3 FROM made
       UNION ALL SELECT 'phase', p.id, 3 FROM phases p JOIN made j ON j.id = p.project_id
       UNION ALL SELECT 'crewCall', c.id, 3 FROM crew_calls c JOIN made j ON j.id = c.project_id
       UNION ALL SELECT 'offer', o.id, 3 FROM offers o JOIN crew_calls c ON c.id = o.call_id JOIN made j ON j.id = c.project_id
     ),
     hits AS (
       SELECT c.mutation_id AS id, min(mine.rank) AS rank, (array_agg(mine.entity || ':' || mine.id ORDER BY mine.rank, c.seq))[1] AS about
         FROM mine JOIN changes c ON c.entity_id = mine.id AND c.entity = mine.entity
        WHERE c.mutation_id IS NOT NULL AND c.at > now() - make_interval(days => $5::int)
        GROUP BY c.mutation_id
     )
     SELECT h.id, h.rank, h.about FROM hits h JOIN mutations m ON m.id = h.id
      WHERE m.status = 'applied'
        AND NOT ($1::text IS NOT NULL AND m.user_id IS NOT DISTINCT FROM $1::text)
        AND m.client_id <> ALL($4::text[])
        AND m.name <> ALL($6::text[])
        AND NOT ($8::boolean AND (m.name = ANY($9::text[]) OR m.name ~ $10::text))
      ORDER BY m.received_at DESC, m.id DESC
      LIMIT ${NOTICE_LIMIT}`,
    // Money's changes aren't news to a role that isn't sent money (ADR 0042; audit of 3 December 2026, S1).
    [user, person, LIVE, own, NOTICE_DAYS, timesheets ? QUIET : [...QUIET, ...TIMESHEET_CHANGES], reader.clientId ?? null, !money, MONEY_COMMANDS, MONEY_CHANGE_PATTERN],
  )
  const turns = person ? await handOffs(q, person, user, own, money) : []
  const told = new Map(turns.map((t) => [t.id, t.say]))
  // A hand-off is said as one even when the same change also touched a job they're on or made: a client's yes online sends
  // the job again with its quote's hold (ADR 0194), which would otherwise read as a change to the job.
  for (const t of turns) {
    const turn = { id: t.id, rank: NOTICE_WHY.indexOf('turn'), about: t.about ?? `project:${t.project}` }
    const at = hits.findIndex((h) => h.id === t.id)
    if (at < 0) hits.push(turn)
    // Only over a change to a job they're on or made: one to something of their own still says so.
    else if (Number(hits[at]!.rank) >= NOTICE_WHY.indexOf('on')) hits[at] = turn
  }
  // A stage given to them, or taken from them, said to them once per hand-over (Colly, 9 December 2026): the Board gives
  // each open task of the stage in its own change, which the list would otherwise show once a task.
  const givings = person ? [...(await stageGivings(q, person, user, own)), ...(await taskGivings(q, person, user, own))] : []
  const sayGiven = new Map(givings.map((g) => [g.id, g.say]))
  const folded = new Set(givings.flatMap((g) => g.folds))
  for (let i = hits.length - 1; i >= 0; i--) if (folded.has(hits[i]!.id)) hits.splice(i, 1)
  for (const g of givings) {
    const given = { id: g.id, rank: NOTICE_WHY.indexOf('you'), about: g.about }
    const at = hits.findIndex((h) => h.id === g.id)
    if (at < 0) hits.push(given)
    else hits[at] = given
  }
  if (hits.length === 0) return []
  const { rows } = await q.query<Row>(`${SELECT} WHERE m.id = ANY($1::text[]) ORDER BY m.received_at DESC, m.id DESC`, [hits.map((h) => h.id)])
  const byId = new Map(hits.map((h) => [h.id, h]))
  const entries = await toEntries(q, rows, rates, notes, docs, reads)
  // What others did to the reader's own offers, said to them first, with the history's words under it (finding 17).
  const toThem = person ? await offerNewsFor(q, hits.map((h) => h.id), person) : new Map<string, string>()
  return entries.map((e) => {
    const hit = byId.get(e.id)!
    const [entity, ...rest] = hit.about.split(':')
    const said = toThem.get(e.id) ?? sayGiven.get(e.id)
    const forYou = told.get(e.id)
    return {
      ...e,
      why: NOTICE_WHY[Math.min(Number(hit.rank), NOTICE_WHY.length - 1)]!,
      about: { entity: entity!, id: rest.join(':') },
      ...(said ? { said } : {}),
      ...(forYou ? { forYou } : {}),
    }
  })
}

interface OfferChange {
  mutation_id: string
  command: string
  /** The status a job was given, when the change was to a job. */
  job_to: string | null
  status: OfferStatus
  /** The offer's status before the change, from the log. */
  was: OfferStatus | null
  stopped_on: string | null
  role: string
  project: string
  /** The job's status before the change, from the log, or as it is now for a job with none. */
  job_was: string | null
  /** Who took the place, when someone else's yes filled the call. */
  taker: string | null
}

/** "Audio tech", "Audio tech and Rigger", "A, B and C". */
const inWords = (parts: readonly string[]) => (parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`)

/** One change to one of the reader's offers, as news for them, when it's news. */
function newsOf(r: OfferChange): OfferNews | undefined {
  const hold = jobOnHold(r.job_was ?? undefined)
  const was: OfferStanding = r.was === 'confirmed' ? (hold ? 'hold' : 'booked') : 'asked'
  switch (r.status) {
    case 'confirmed':
      return r.was === 'accepted' || r.was === 'countered' ? { kind: 'booked', hold, theirRate: r.was === 'countered' } : undefined
    case 'offered':
      return r.command === 'offer.refuse' ? { kind: 'rate-not-agreed' } : undefined
    case 'cancelled':
      // Cancelled with its job (ADR 0164): the change that stopped the job, which marks the offers it takes with the day.
      if (r.stopped_on || (r.command === 'project.update' && STOPPED.some((s) => s === r.job_to))) return { kind: 'job-stopped', job: r.job_to === 'lost' ? 'lost' : 'cancelled', was }
      if (r.command === 'call.cancel') return { kind: 'call-cancelled', was }
      if (r.command === 'offer.cancel') return { kind: 'withdrawn', was }
      return undefined
    case 'filled':
      return { kind: 'filled', taker: r.taker }
    default:
      return undefined
  }
}

/** How much a piece of news weighs for them, so a change to several of their offers at once says the one that matters most. */
const weight = (n: OfferNews) => ('was' in n ? { booked: 3, hold: 2, asked: 1 }[n.was] : n.kind === 'booked' ? 3 : 1)

/**
 * What others' changes did to this person's own offers, by change, said to them (audit of 12 November 2026, finding 17):
 * booked, or down to hold the day; a rate they asked for not agreed; withdrawn; their call cancelled; their job stopped;
 * someone else's yes that filled the call (audit of 5 November 2026, finding 61); and their job confirmed while they hold
 * the day for it, which books them. Read from the log as each change found things, where they stood and the job's status
 * before it, so an old row still says what happened then. An offer made to them is said by the app, which knows where
 * it's answered (web/src/notices.ts).
 */
export async function offerNewsFor(q: Queryable, mutations: readonly string[], person: string): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (mutations.length === 0) return out
  const { rows } = await q.query<OfferChange>(
    `SELECT c.mutation_id, m.name AS command, m.args->>'status' AS job_to, c.data->>'status' AS status, c.data->>'stoppedOn' AS stopped_on,
            (SELECT p.data->>'status' FROM changes p
              WHERE p.entity = 'offer' AND p.entity_id = c.entity_id AND p.seq < c.seq ORDER BY p.seq DESC LIMIT 1) AS was,
            cl.role, cl.project,
            coalesce((SELECT j.data->>'status' FROM changes j
                       WHERE j.entity = 'project' AND j.entity_id = cl.project_id AND j.seq < c.seq AND j.mutation_id IS DISTINCT FROM c.mutation_id
                       ORDER BY j.seq DESC LIMIT 1), pr.status) AS job_was,
            CASE WHEN c.data->>'status' = 'filled' THEN
              (SELECT string_agg(DISTINCT pp.name, ' and ') FROM changes t JOIN people pp ON pp.id = t.data->>'personId'
                WHERE t.mutation_id = c.mutation_id AND t.entity = 'offer' AND t.data->>'callId' = cl.id
                  AND t.data->>'status' = ANY($3::text[]) AND t.data->>'personId' <> $2) END AS taker
       FROM changes c JOIN mutations m ON m.id = c.mutation_id JOIN crew_calls cl ON cl.id = c.data->>'callId' LEFT JOIN projects pr ON pr.id = cl.project_id
      WHERE c.mutation_id = ANY($1::text[]) AND c.entity = 'offer' AND c.op = 'put' AND c.data->>'personId' = $2 AND m.name <> ALL($4::text[])
      ORDER BY c.seq`,
    [mutations, person, HOLDING, COMBINING],
  )
  const byChange = new Map<string, { news: OfferNews; role: string; project: string }[]>()
  for (const r of rows) {
    const news = newsOf(r)
    if (news) byChange.set(r.mutation_id, [...(byChange.get(r.mutation_id) ?? []), { news, role: r.role, project: r.project }])
  }
  for (const [id, list] of byChange) {
    // A job stopped with several of their calls on it is said once, for where they stood most, naming each such role.
    const first = list.reduce((a, b) => (weight(b.news) > weight(a.news) ? b : a))
    const roles = [...new Set(list.filter((x) => x.news.kind === first.news.kind && weight(x.news) === weight(first.news)).map((x) => x.role))]
    out.set(id, offerNews(first.news, inWords(roles), first.project))
  }
  // Their job confirmed while they held the day for it (ADR 0150): from then they're booked, as their invite and WhatsApp say.
  const { rows: confirmed } = await q.query<{ mutation_id: string; project: string; roles: string[] }>(
    `SELECT pc.mutation_id, pr.name AS project, array_agg(DISTINCT cl.role ORDER BY cl.role) AS roles
       FROM changes pc JOIN projects pr ON pr.id = pc.entity_id
       JOIN crew_calls cl ON cl.project_id = pc.entity_id JOIN offers o ON o.call_id = cl.id AND o.person_id = $2
      WHERE pc.mutation_id = ANY($1::text[]) AND pc.entity = 'project' AND pc.op = 'put' AND pc.data->>'status' = 'confirmed'
        AND (SELECT b.data->>'status' FROM changes b
              WHERE b.entity = 'project' AND b.entity_id = pc.entity_id AND b.seq < pc.seq ORDER BY b.seq DESC LIMIT 1) = ANY($3::text[])
        AND (SELECT s.data->>'status' FROM changes s
              WHERE s.entity = 'offer' AND s.entity_id = o.id AND s.seq < pc.seq ORDER BY s.seq DESC LIMIT 1) = 'confirmed'
      GROUP BY pc.mutation_id, pr.name`,
    [mutations, person, PROJECT_STATUSES.filter((s) => jobOnHold(s))],
  )
  for (const c of confirmed) if (!out.has(c.mutation_id)) out.set(c.mutation_id, offerNews({ kind: 'job-confirmed' }, inWords(c.roles), c.project))
  return out
}

interface Giving {
  /** The first change of the hand-over, which stands for it. */
  id: string
  /** The rest of the hand-over's changes, folded into the first. */
  folds: string[]
  about: string
  say: string
}

/** Changes by one person to one job's tasks this close together are one hand-over: the Board sends a task at a time. */
export const ONE_HAND_OVER_MS = 2 * 60 * 1000

/** "Quoting on Harbour Lights", "Quoting and Planning on Harbour Lights". */
const stagesOn = (stages: readonly JobStage[], job: string) => `${inWords(stages.map((s) => STAGE_LABELS[s]))} on ${job}`

/** What a stage given to someone says to them, in the bell and on their phone: "Yours now: Quoting on Harbour Lights, Tue 4 Mar". */
export const yoursNow = (stages: readonly JobStage[], job: string, starts: string | null) =>
  `Yours now: ${stagesOn(stages, job)}${starts ? `, ${dayLabel(starts, irishToday())}` : ''}`

/**
 * A job's stage given to this person, or taken from them, by someone else, in the last month (Colly, 9 December 2026: "can a
 * notification be sent when a job is assigned to them"). Said to them ("Yours now: Quoting on Harbour Lights, Mon 9 Nov"),
 * once per hand-over however many of the stage's tasks it gave, and opening the job. Read from the history's own changes to
 * the tasks (ADR 0073, ADR 0144), so nothing new is kept. Taking it themselves, or giving it on, is their own change, and
 * never news to them.
 */
export async function stageGivings(q: Queryable, person: string, user: string | null, own: string[]): Promise<Giving[]> {
  const { rows } = await q.query<{ id: string; at: string; maker: string; project: string; name: string; step: JobStep; owner: string | null; was: string | null; taker: string | null; starts: string | null }>(
    `WITH lately AS (
       SELECT DISTINCT entity_id FROM changes WHERE entity = 'jobStep' AND at > now() - make_interval(days => $3::int)
     ),
     given AS (
       SELECT c.mutation_id AS id, c.at, c.data->>'projectId' AS project, c.data->>'step' AS step, c.data->>'ownerId' AS owner,
              lag(c.data->>'ownerId') OVER (PARTITION BY c.entity_id ORDER BY c.seq) AS was
         FROM changes c WHERE c.entity = 'jobStep' AND c.op = 'put' AND c.entity_id IN (SELECT entity_id FROM lately)
     )
     SELECT g.id, to_char(m.received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at, coalesce(m.user_id, m.client_id, '') AS maker,
            g.project, p.name, g.step, g.owner, g.was, t.name AS taker,
            (SELECT to_char(min(ph.start_day), 'YYYY-MM-DD') FROM phases ph WHERE ph.project_id = g.project) AS starts
       FROM given g JOIN mutations m ON m.id = g.id JOIN projects p ON p.id = g.project LEFT JOIN people t ON t.id = g.owner
      WHERE g.at > now() - make_interval(days => $3::int) AND g.owner IS DISTINCT FROM g.was AND (g.owner = $4::text OR g.was = $4::text)
        AND m.status = 'applied' AND NOT ($1::text IS NOT NULL AND m.user_id IS NOT DISTINCT FROM $1::text) AND m.client_id <> ALL($2::text[]) AND m.name <> ALL($5::text[])
      ORDER BY m.received_at, m.id`,
    [user, own, NOTICE_DAYS, person, COMBINING],
  )
  const out: (Giving & { key: string; since: number; stages: JobStage[]; to: boolean; taker: string | null; name: string; starts: string | null })[] = []
  for (const r of rows) {
    const to = r.owner === person
    const key = `${r.maker}|${r.project}|${to ? 'to' : `from:${r.owner ?? ''}`}`
    const at = Date.parse(r.at)
    const stage = STAGE_OF[r.step]
    const open = out.findLast((g) => g.key === key)
    if (open && at - open.since <= ONE_HAND_OVER_MS) {
      open.folds.push(r.id)
      if (stage && !open.stages.includes(stage)) open.stages.push(stage)
      continue
    }
    out.push({ id: r.id, folds: [], about: `jobStep:${r.project}.${r.step}`, say: '', key, since: at, stages: stage ? [stage] : [], to, taker: r.taker, name: r.name, starts: r.starts })
  }
  return out.map((g) => {
    const what = stagesOn(g.stages, g.name)
    const say = g.to
      ? yoursNow(g.stages, g.name, g.starts)
      : g.taker
        ? `${what} is with ${g.taker} now`
        : `${what} is no longer yours`
    return { id: g.id, folds: g.folds, about: g.about, say }
  })
}

/**
 * A task on the to-do list given to this person, taken from them, or put on a day of theirs by someone else, in the last
 * month (ADR 0289): "Yours now: Fix 2 × SM58, planned for Tue 15 Dec", "Planned for Wed 16 Dec: Pick Harbour Lights". And
 * one of theirs dismissed as not needing doing, or brought back (ADR 0297): "No need to do: Fix 2 × SM58 (Colly Hewson
 * dismissed it)", "Back on your list: Fix 2 × SM58". Read
 * from the history's own changes to the kept tasks, so nothing new is kept. A job's own task is given on its job, which
 * says so itself (stageGivings); here it only says its day, to whoever has it on the job.
 */
export async function taskGivings(q: Queryable, person: string, user: string | null, own: string[]): Promise<Giving[]> {
  const { rows } = await q.query<{ id: string; task: string; title: string | null; owner: string | null; was: string | null; plan: string | null; planned: string | null; taker: string | null; has: string | null; gone: boolean; went: boolean | null; dismisser: string | null }>(
    `WITH lately AS (
       SELECT DISTINCT entity_id FROM changes WHERE entity = 'task' AND at > now() - make_interval(days => $3::int)
     ),
     seen AS (
       SELECT c.mutation_id AS id, c.at, c.entity_id AS task, c.data->>'title' AS title, c.data->>'ownerId' AS owner, c.data->>'planOn' AS plan,
              c.data->>'dismissedAt' IS NOT NULL AS gone, c.data->>'dismissedBy' AS dismissed_by,
              lag(c.data->>'ownerId') OVER w AS was, lag(c.data->>'planOn') OVER w AS planned, lag(c.data->>'dismissedAt' IS NOT NULL) OVER w AS went
         FROM changes c WHERE c.entity = 'task' AND c.op = 'put' AND c.entity_id IN (SELECT entity_id FROM lately)
       WINDOW w AS (PARTITION BY c.entity_id ORDER BY c.seq)
     )
     SELECT s.id, s.task, s.title, s.owner, s.was, s.plan, s.planned, t.name AS taker, coalesce(s.owner, js.owner_id) AS has,
            s.gone, s.went, d.name AS dismisser
       FROM seen s JOIN mutations m ON m.id = s.id LEFT JOIN people t ON t.id = s.owner LEFT JOIN people d ON d.id = s.dismissed_by
       LEFT JOIN job_steps js ON s.task LIKE 'step.%' AND js.id = substr(s.task, 6)
      WHERE s.at > now() - make_interval(days => $3::int)
        AND ((s.owner IS DISTINCT FROM s.was AND (s.owner = $4::text OR s.was = $4::text))
          OR (s.plan IS DISTINCT FROM s.planned AND coalesce(s.owner, js.owner_id) = $4::text)
          OR (s.gone IS DISTINCT FROM coalesce(s.went, false) AND coalesce(s.owner, js.owner_id) = $4::text))
        AND m.status = 'applied' AND NOT ($1::text IS NOT NULL AND m.user_id IS NOT DISTINCT FROM $1::text) AND m.client_id <> ALL($2::text[]) AND m.name <> ALL($5::text[])
      ORDER BY m.received_at, m.id`,
    [user, own, NOTICE_DAYS, person, COMBINING],
  )
  const today = irishToday()
  const seen = new Set<string>()
  const out: Giving[] = []
  for (const r of rows) {
    if (seen.has(r.id)) continue
    seen.add(r.id)
    const what = r.title?.trim() || 'a task on the to-do list'
    const given = r.owner !== r.was
    const say =
      r.gone !== (r.went ?? false) && r.has === person
        ? r.gone
          ? `No need to do: ${what}${r.dismisser ? ` (${r.dismisser} dismissed it)` : ''}`
          : `Back on your list: ${what}`
        : given && r.owner === person
        ? `Yours now: ${what}${r.plan ? `, planned for ${dayLabel(r.plan, today)}` : ''}`
        : given
          ? r.taker
            ? `${what} is with ${r.taker} now`
            : `${what} is no longer yours`
          : r.plan
            ? `Planned for ${dayLabel(r.plan, today)}: ${what}`
            : `Off the plan: ${what}`
    out.push({ id: r.id, folds: [], about: `task:${r.task}`, say: say.replace(/^[a-z]/, (c) => c.toUpperCase()) })
  }
  return out
}

interface HandOff {
  /** The change that handed it over. */
  id: string
  project: string
  say: string
  /** What it's about when that isn't a job: "person:<id>". */
  about?: string
}

/**
 * The hand-offs that make it this person's department's turn, in the last month, by others (move 12): the change that
 * confirmed a job, once per time it went confirmed, for a head of a department on its calls or kit or of the
 * warehouse; and the change that scanned a job's first kit out, for the office. In the app only: nobody is emailed
 * (ADR 0048).
 */
export async function handOffs(q: Queryable, person: string, user: string | null, own: string[], money = true): Promise<HandOff[]> {
  const { rows: me } = await q.query<{ role: string | null; department: string | null }>('SELECT role, department FROM people WHERE id = $1 AND NOT archived', [person])
  const role = me[0]?.role
  const department = me[0]?.department?.trim().toLowerCase() || null
  const head = role === 'head' && department
  const out: HandOff[] = []
  // A client's yes on their quote's link (ADR 0121), to whoever has the job's Quoting tasks and whoever emailed that
  // quote (user flows of 24 November 2026, gap 4): the client's page says "We're told straight away", and the change is
  // the server's own, to a quote, so it reached nobody's list. Not to a role that isn't sent money, which can't open the quote.
  if (money) {
    // A request for changes on the same link goes to the same people (user flows of 14 December 2026, finding 5).
    const { rows } = await q.query<{ id: string; project: string; name: string; status: string; quote: string; who: string | null; action: string }>(
      `SELECT m.id, p.id AS project, p.name, p.status, m.args->>'id' AS quote, m.args->>'name' AS who, m.name AS action
         FROM changes c JOIN mutations m ON m.id = c.mutation_id JOIN projects p ON p.id = m.args->>'projectId'
        WHERE c.entity = 'quote' AND m.name = ANY($1::text[]) AND m.status = 'applied' AND c.at > now() - make_interval(days => $2::int)
          AND (
            EXISTS (SELECT 1 FROM job_steps s WHERE s.project_id = p.id AND s.owner_id = $3::text AND s.step IN ('quote', 'confirmed'))
            OR ($4::text IS NOT NULL AND EXISTS (SELECT 1 FROM quote_emails e WHERE e.quote_id = m.args->>'id' AND e.sent_by = $4::text))
          )`,
      [[QUOTE_ONLINE_ACTION, QUOTE_CHANGES_ACTION], NOTICE_DAYS, person, user],
    )
    for (const r of rows) {
      const by = `${r.name}${r.who ? `, by ${r.who}` : ''}`
      // They said yes to the quote as it went, so a job that has moved since isn't what they agreed to (ADR 0307).
      const moved = r.action === QUOTE_ONLINE_ACTION && r.status !== 'confirmed' && (await jobHasMoved(q, r.quote))
      out.push({
        id: r.id,
        project: r.project,
        say:
          r.action === QUOTE_CHANGES_ACTION
            ? `Changes asked for: ${by}. Amend the quote and send the new version.`
            : `Accepted online: ${by}. ${moved ? 'The job has moved since that quote went, so check it before you confirm the job.' : 'Confirm the job.'}`,
      })
    }
  }
  // Payment details changed from someone's link (ADR 0193), to directors and the office, who pay (user flows of
  // 24 November 2026, gap 8): a link can be passed on, and the warning was only on that person's Details tab. Taking
  // them off isn't news, and nor is the office's own change.
  if (role === 'director' || role === 'office') {
    const { rows } = await q.query<{ id: string; person: string; name: string }>(
      `SELECT m.id, p.id AS person, p.name
         FROM mutations m JOIN people p ON p.id = m.args->>'personId'
        WHERE m.name = $1 AND m.status = 'applied' AND m.client_id = 'link:' || p.id AND m.args->>'gone' IS NULL
          AND m.received_at > now() - make_interval(days => $2::int) AND p.id <> $3::text`,
      [PAYMENT_DETAILS_ACTION, NOTICE_DAYS, person],
    )
    out.push(...rows.map((r) => ({ id: r.id, project: '', about: `person:${r.person}`, say: `${r.name} changed their payment details on their own page. Ring them before paying to a new account.` })))
  }
  // A bug or an idea about the app from someone's own page (ADR 0317), to directors and the office, who read them under
  // Admin › Reports. One nobody has picked up: once someone says where it's at, it has been looked at.
  if (role === 'director' || role === 'office') {
    const { rows } = await q.query<{ id: string; report: string; kind: string; name: string | null }>(
      `SELECT m.id, r.id AS report, r.kind, p.name
         FROM mutations m JOIN app_reports r ON r.id = m.args->>'id' LEFT JOIN people p ON p.id = r.person_id
        WHERE m.name = $1 AND m.status = 'applied' AND r.state = 'open'
          AND m.received_at > now() - make_interval(days => $2::int) AND r.person_id IS DISTINCT FROM $3::text`,
      [REPORT_SENT_ACTION, NOTICE_DAYS, person],
    )
    out.push(...rows.map((r) => ({ id: r.id, project: '', about: `appReport:${r.report}`, say: `${r.name ?? 'Someone'} ${r.kind === 'bug' ? 'reported a bug in the app' : 'sent an idea for the app'}.` })))
  }
  // A new enquiry Claude made from the operations mailbox (ADR 0200), to directors and the office, who quote: Claude is
  // nobody's account, so its new jobs reached nobody's list.
  if (role === 'director' || role === 'office') {
    const { rows } = await q.query<{ id: string; project: string; name: string }>(
      `SELECT m.id, p.id AS project, p.name
         FROM mutations m JOIN projects p ON p.id = m.args->>'id'
        WHERE m.name = 'project.create' AND m.status = 'applied' AND m.client_id = $1 AND m.received_at > now() - make_interval(days => $2::int)`,
      [CLAUDE_CLIENT, NOTICE_DAYS],
    )
    out.push(...rows.map((r) => ({ id: r.id, project: r.project, say: `New enquiry from the operations mailbox: ${r.name}. Claude drafted the job and its quote; check both.` })))
  }
  // Kit the warehouse added at the pick list (Colly, 3 December 2026), to directors and the office, who put it on the quote or
  // say it isn't charged: the price is theirs, so nothing changes it behind them. While the line is still on the job.
  if (money && (role === 'director' || role === 'office')) {
    const { rows } = await q.query<{ id: string; project: string; name: string; qty: number; product: string }>(
      `SELECT m.id, p.id AS project, p.name, k.qty, md.name AS product
         FROM mutations m JOIN kit_lines k ON k.id = m.args->>'id' JOIN projects p ON p.id = k.project_id JOIN models md ON md.id = k.model_id
        WHERE m.name = 'kit.add' AND m.status = 'applied' AND m.received_at > now() - make_interval(days => $1::int)
          AND m.args->>'notes' LIKE $2 AND NOT ($3::text IS NOT NULL AND m.user_id IS NOT DISTINCT FROM $3::text) AND m.client_id <> ALL($4::text[])`,
      [NOTICE_DAYS, `${ADDED_AT_PICK}%`, user, own],
    )
    out.push(...rows.map((r) => ({ id: r.id, project: r.project, say: `Kit added at the pick list: ${r.qty} × ${r.product} on ${r.name}. Put it on the quote, or leave it off.` })))
  }
  // Kit reported missing (ADR 0299), to directors and the office, the warehouse's head, and whoever has the job's Back in or
  // De-prep: a loss used to reach only whoever opened Repairs. While it's still open; what it's worth only to a role sent money.
  {
    const { rows } = await q.query<{ id: string; fault: string; qty: number; product: string; number: string | null; value: number | null; project: string | null; job: string | null }>(
      `SELECT m.id, f.id AS fault, f.qty, md.name AS product, md.value_cents AS value, p.id AS project, p.name AS job,
              (SELECT i.value FROM identifiers i WHERE i.asset_id = f.asset_id AND i.retired_at IS NULL) AS number
         FROM mutations m JOIN faults f ON f.id = m.args->>'id' JOIN models md ON md.id = f.model_id
         LEFT JOIN projects p ON p.id = f.project_id
        WHERE m.name = 'fault.report' AND m.status = 'applied' AND f.kind = 'missing' AND f.outcome IS NULL
          AND m.received_at > now() - make_interval(days => $1::int)
          AND NOT ($2::text IS NOT NULL AND m.user_id IS NOT DISTINCT FROM $2::text) AND m.client_id <> ALL($3::text[])
          AND ($4::boolean OR EXISTS (SELECT 1 FROM job_steps s WHERE s.project_id = f.project_id AND s.owner_id = $5::text AND s.step IN ('back', 'deprep')))`,
      [NOTICE_DAYS, user, own, role === 'director' || role === 'office' || role === 'warehouse' || (role === 'head' && department === 'warehouse'), person],
    )
    out.push(
      ...rows.map((r) => {
        const worth = money ? worthToReplace(r.value, r.qty) : undefined
        const what = r.number ? `${r.number} ${r.product}` : `${r.qty} × ${r.product}`
        return { id: r.id, project: r.project ?? '', about: `fault:${r.fault}`, say: `Missing: ${what}${r.job ? ` from ${r.job}` : ''}${worth ? `, ${worth}` : ''}. Find it, or write it off.` }
      }),
    )
  }
  // From a vehicle's own page (ADR 0353), to whoever looks after the vehicles: a fault until it's fixed, and a document until it's
  // checked. Whoever sent it isn't signed in, and there's nobody at a desk to have seen it come in.
  if (role === 'director' || role === 'office' || role === 'warehouse' || (role === 'head' && department === 'warehouse')) {
    const { rows } = await q.query<{ id: string; vehicle: string; name: string; note: string | null; safe: boolean | null; title: string | null }>(
      `SELECT m.id, v.id AS vehicle, v.name, f.note, f.safe, d.title
         FROM mutations m LEFT JOIN vehicle_faults f ON f.id = m.args->>'id' AND m.name <> $4 AND f.closed_at IS NULL
         LEFT JOIN vehicle_documents d ON d.id = m.args->>'id' AND m.name = $4 AND d.checked_at IS NULL
         JOIN vehicles v ON v.id = coalesce(f.vehicle_id, d.vehicle_id)
        WHERE m.name IN ('vehicleFault.report', $4, $5) AND m.status = 'applied' AND NOT v.archived
          AND m.received_at > now() - make_interval(days => $1::int)
          AND NOT ($2::text IS NOT NULL AND m.user_id IS NOT DISTINCT FROM $2::text) AND m.client_id <> ALL($3::text[])`,
      [NOTICE_DAYS, user, own, VEHICLE_DOCUMENT_SENT_ACTION, VEHICLE_FAULT_SENT_ACTION],
    )
    out.push(
      ...rows.map((r) => ({
        id: r.id,
        project: '',
        about: `vehicle:${r.vehicle}`,
        say: r.note !== null ? `${r.safe ? 'Fault' : 'Not safe to drive'}: ${r.name}. ${r.note.length > 80 ? `${r.note.slice(0, 79)}…` : r.note}` : `Document sent from ${r.name}: ${r.title}. Check it and file it.`,
      })),
    )
  }
  if (!head && role !== 'office') return out
  const notMine = `m.status = 'applied' AND NOT ($1::text IS NOT NULL AND m.user_id IS NOT DISTINCT FROM $1::text) AND m.client_id <> ALL($2::text[])`
  if (head) {
    const { rows } = await q.query<{ id: string; project: string; name: string; starts: string | null }>(
      `WITH went AS (
         SELECT c.mutation_id AS id, c.entity_id AS project, c.at,
                c.data->>'status' AS status, lag(c.data->>'status') OVER (PARTITION BY c.entity_id ORDER BY c.seq) AS was
           FROM changes c
          WHERE c.entity = 'project' AND c.op = 'put'
            AND c.entity_id IN (SELECT entity_id FROM changes WHERE entity = 'project' AND data->>'status' = 'confirmed' AND at > now() - make_interval(days => $3::int))
       )
       SELECT w.id, w.project, p.name, to_char(min(ph.start_day), 'YYYY-MM-DD') AS starts
         FROM went w JOIN mutations m ON m.id = w.id JOIN projects p ON p.id = w.project LEFT JOIN phases ph ON ph.project_id = w.project
        WHERE w.status = 'confirmed' AND w.was IS DISTINCT FROM 'confirmed' AND w.at > now() - make_interval(days => $3::int) AND ${notMine}
          AND (
            $4::text = 'warehouse'
            OR EXISTS (SELECT 1 FROM crew_calls cc WHERE cc.project_id = w.project AND lower(trim(cc.department)) = $4::text)
            OR EXISTS (SELECT 1 FROM kit_lines k JOIN models md ON md.id = k.model_id WHERE k.project_id = w.project AND md.department = $5::text)
          )
        GROUP BY w.id, w.project, p.name`,
      [user, own, NOTICE_DAYS, department, KIT_OF[department as string] ?? null],
    )
    out.push(...rows.map((r) => ({ id: r.id, project: r.project, say: `Confirmed: ${r.name}${r.starts ? `, ${dayLabel(r.starts, irishToday())}` : ''}` })))
  }
  if (role === 'office') {
    const { rows } = await q.query<{ id: string; project: string; name: string }>(
      `WITH first AS (
         SELECT DISTINCT ON (c.data->>'projectId') c.mutation_id AS id, c.data->>'projectId' AS project, c.at
           FROM changes c
          WHERE c.entity = 'movement' AND c.op = 'put' AND c.data->>'direction' = 'out' AND c.data->>'undoes' IS NULL AND c.data->>'said' IS NULL
          ORDER BY c.data->>'projectId', c.seq
       )
       SELECT f.id, f.project, p.name FROM first f JOIN mutations m ON m.id = f.id JOIN projects p ON p.id = f.project
        WHERE f.at > now() - make_interval(days => $3::int) AND ${notMine} AND m.name <> ALL($4::text[])`,
      [user, own, NOTICE_DAYS, COMBINING],
    )
    out.push(...rows.map((r) => ({ id: r.id, project: r.project, say: `Gone out: ${r.name}` })))
  }
  return out
}

/** Who reads the list: the account, or, with nobody signed in, this device. */
const readerKey = (reader: NoticeReader) => (reader.userId ? `user:${reader.userId}` : reader.clientId ? `client:${reader.clientId}` : undefined)

export async function readUpTo(q: Queryable, reader: NoticeReader): Promise<string | null> {
  const key = readerKey(reader)
  if (!key) return null
  const { rows } = await q.query<{ up_to: string }>(
    `SELECT to_char(up_to AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS up_to FROM notices_read WHERE reader = $1`,
    [key],
  )
  return rows[0]?.up_to ?? null
}

/** They've opened the list up to this change: never back, so a slow device can't undo a quicker one. */
export async function markRead(q: Queryable, reader: NoticeReader, upTo: string) {
  const key = readerKey(reader)
  if (!key) return
  await q.query(
    `INSERT INTO notices_read (reader, up_to) VALUES ($1, $2::timestamptz)
     ON CONFLICT (reader) DO UPDATE SET up_to = greatest(notices_read.up_to, excluded.up_to)`,
    [key, upTo],
  )
}

/** Who this request is: the signed-in account and who they are on the Crew tab, or a demo persona, and the device. */
async function readerOf(db: Db, req: FastifyRequest, clientId: unknown): Promise<NoticeReader> {
  const client = typeof clientId === 'string' && clientId && !clientId.includes(':') ? clientId : undefined
  if (req.user) {
    const wanted = req.user.email.trim().toLowerCase()
    const { rows } = await db.reads.query<{ id: string }>(`SELECT id FROM people WHERE ${HAS_EMAIL('$1')} AND NOT archived ORDER BY id LIMIT 1`, [
      wanted,
    ])
    return { userId: req.user.id, ...(rows[0] ? { personId: rows[0].id } : {}), ...(client ? { clientId: client } : {}) }
  }
  // A demo copy's persona stands in for a member of staff (ADR 0033).
  return { ...(req.reader?.personId ? { personId: req.reader.personId } : {}), ...(client ? { clientId: client } : {}) }
}

export function registerNoticeRoutes(app: FastifyInstance, { db }: { db: Db }) {
  app.get<{ Querystring: { client?: string } }>('/api/notices', async (req, reply): Promise<NoticesPage> => {
    reply.header('cache-control', 'no-store')
    const reader = await readerOf(db, req, req.query.client)
    // In the history's words, without crew pay for a role that doesn't see every rate (ADR 0046, ADR 0062).
    const reading = await readingOf(db.reads, req.role, req.reader ?? {})
    const timesheets = await usesTimesheets(db.reads)
    const [notices, upTo] = await Promise.all([
      readNotices(db.reads, reader, readsEveryRate(reading), (reading.details ?? 'all') === 'all', timesheets, documentsRead(reading), roleSeesMoney(req.role), historyReads(reading)),
      readUpTo(db.reads, reader),
    ])
    // What has stopped working, to directors (audit of 22 December 2026, finding 35), newest first with the rest.
    const alerts = !req.role || req.role === 'director' ? (await readAlerts(db.reads)).map(alertNotice) : []
    const all = alerts.length ? [...alerts, ...notices].sort((a, b) => b.arrivedAt.localeCompare(a.arrivedAt)) : notices
    return { notices: all, readUpTo: upTo, found: reader.personId !== undefined }
  })

  app.post<{ Body: { upTo?: unknown; client?: unknown } }>('/api/notices/read', async (req, reply) => {
    const upTo = req.body?.upTo
    if (typeof upTo !== 'string' || Number.isNaN(Date.parse(upTo)))
      return reply.code(400).send({ error: 'Say which change the list was read up to.' })
    await markRead(db, await readerOf(db, req, req.body?.client), upTo)
    return { ok: true }
  })
}
