import { dayLabel, daysLabel, irishToday, PUSH_SETTING_ID, STAGE_OF, type JobStage, type JobStep } from '@sh/shared'
import type { Db, Queryable } from '../db.ts'
import { COMBINING, ONE_HAND_OVER_MS, yoursNow } from '../notices.ts'
import type { PushDevice, PushMessage, PushService } from './service.ts'

/**
 * Phone notifications when a job's stage is given to someone (ADR 0267; Colly, 9 December 2026). The same hand-overs the
 * bell says "Yours now" for (notices.ts), read from the history's changes to a job's tasks, sent to the iPhone app of
 * whoever was given it, once per hand-over: the Board gives each open task of a stage in its own change, so a hand-over
 * goes once nothing more has been added to it for SETTLE_MS. That wait also lets a wrong pick be put right: a stage
 * given on to someone else, or taken back, before it goes sends nothing.
 *
 * Only while the office has the switch on (Admin › Connections › Phone notifications), which stays off until launch,
 * and only with Apple's push key on the server. Each hand-over is written down as it's dealt with (push_sent), sent or
 * why not, so none goes twice and none piles up to go the moment the switch is turned on. Never to whoever gave it, and
 * not when two people, or two jobs, are combined, which moves what somebody had already (ADR 0305).
 *
 * A task on the to-do list given to someone goes the same way (ADR 0294): "Yours now: Fix 2 × SM58", opening their
 * to-do list, with the tasks one person gives another close together sent as one. A job's own task is given on its job,
 * which is the hand-over above.
 *
 * A crew offer goes to the phone of whoever it's offered to as it goes out (flows review, 14 December 2026): "Audio tech
 * on Harbour Lights, Fri 9 Jan", opening Home, where they say yes or no. Not before its Undo wait is over (goes_at), so
 * an offer taken back sends nothing, and only if it's still waiting on them. A freelancer without the app has their
 * link, the calendar invite and WhatsApp as before.
 *
 * Nothing runs on a timer while nothing changes: the server kicks this after each change, and it wakes itself once
 * for a hand-over still settling, so the database is left to sleep.
 */

/** A hand-over goes once nothing has been added to it for this long. */
export const SETTLE_MS = 15_000
/** Older than this, a hand-over is past being news on a phone: it's left to the bell. */
const FRESH_MS = 15 * 60_000

interface Given {
  id: string
  at: string
  maker: string
  project: string
  name: string
  step: JobStep
  owner: string
  starts: string | null
}

interface HandOver {
  /** The first change of it, with the person, names the hand-over. */
  key: string
  person: string
  project: string
  name: string
  starts: string | null
  stages: JobStage[]
  steps: JobStep[]
  last: number
}

/** Each hand-over of a stage to someone, lately, by someone other than them, folded as the bell folds them. */
export async function recentHandOvers(q: Queryable, now: Date): Promise<HandOver[]> {
  const { rows } = await q.query<Given>(
    `WITH lately AS (
       SELECT DISTINCT entity_id FROM changes WHERE entity = 'jobStep' AND at > $1::timestamptz
     ),
     given AS (
       SELECT c.mutation_id AS id, c.at, c.data->>'projectId' AS project, c.data->>'step' AS step, c.data->>'ownerId' AS owner,
              lag(c.data->>'ownerId') OVER (PARTITION BY c.entity_id ORDER BY c.seq) AS was
         FROM changes c WHERE c.entity = 'jobStep' AND c.op = 'put' AND c.entity_id IN (SELECT entity_id FROM lately)
     )
     SELECT g.id, to_char(m.received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at, coalesce(m.user_id, m.client_id, '') AS maker,
            g.project, p.name, g.step, g.owner,
            (SELECT to_char(min(ph.start_day), 'YYYY-MM-DD') FROM phases ph WHERE ph.project_id = g.project) AS starts
       FROM given g JOIN mutations m ON m.id = g.id JOIN projects p ON p.id = g.project JOIN people t ON t.id = g.owner
      WHERE g.at > $1::timestamptz AND g.owner IS NOT NULL AND g.owner IS DISTINCT FROM g.was AND m.status = 'applied' AND m.name <> ALL($2::text[])
        -- Never to whoever gave it: taking it yourself is your own change.
        AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = m.user_id AND (lower(trim(t.email)) = lower(trim(u.email)) OR t.other_emails ? lower(trim(u.email))))
      ORDER BY m.received_at, m.id`,
    [new Date(now.getTime() - FRESH_MS).toISOString(), COMBINING],
  )
  const out: (HandOver & { by: string; since: number })[] = []
  for (const r of rows) {
    const at = Date.parse(r.at)
    const stage = STAGE_OF[r.step]
    const open = out.findLast((h) => h.by === r.maker && h.project === r.project && h.person === r.owner)
    if (open && at - open.since <= ONE_HAND_OVER_MS) {
      if (stage && !open.stages.includes(stage)) open.stages.push(stage)
      open.steps.push(r.step)
      open.last = Math.max(open.last, at)
      continue
    }
    out.push({ key: `${r.id}:${r.owner}`, person: r.owner, project: r.project, name: r.name, starts: r.starts, stages: stage ? [stage] : [], steps: [r.step], last: at, by: r.maker, since: at })
  }
  return out.map(({ by: _by, since: _since, ...h }) => h)
}

interface TaskHandOver {
  key: string
  person: string
  tasks: { id: string; title: string; plan: string | null }[]
  last: number
}

/** Each to-do task given to someone, lately, by someone other than them (ADR 0294), with one person's givings to another close together as one. */
export async function recentTaskHandOvers(q: Queryable, now: Date): Promise<TaskHandOver[]> {
  const { rows } = await q.query<{ id: string; at: string; maker: string; task: string; title: string | null; owner: string; plan: string | null }>(
    `WITH lately AS (
       SELECT DISTINCT entity_id FROM changes WHERE entity = 'task' AND at > $1::timestamptz
     ),
     given AS (
       SELECT c.mutation_id AS id, c.at, c.entity_id AS task, c.data->>'title' AS title, c.data->>'ownerId' AS owner, c.data->>'planOn' AS plan,
              lag(c.data->>'ownerId') OVER (PARTITION BY c.entity_id ORDER BY c.seq) AS was
         FROM changes c WHERE c.entity = 'task' AND c.op = 'put' AND c.entity_id IN (SELECT entity_id FROM lately)
     )
     SELECT g.id, to_char(m.received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at, coalesce(m.user_id, m.client_id, '') AS maker,
            g.task, g.title, g.owner, g.plan
       FROM given g JOIN mutations m ON m.id = g.id JOIN people t ON t.id = g.owner
      WHERE g.at > $1::timestamptz AND g.owner IS NOT NULL AND g.owner IS DISTINCT FROM g.was AND m.status = 'applied' AND m.name <> ALL($2::text[])
        -- A job's own task is given on its job, which sends its own.
        AND g.task NOT LIKE 'step.%'
        -- Never to whoever gave it: taking it yourself is your own change.
        AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = m.user_id AND (lower(trim(t.email)) = lower(trim(u.email)) OR t.other_emails ? lower(trim(u.email))))
      ORDER BY m.received_at, m.id`,
    [new Date(now.getTime() - FRESH_MS).toISOString(), COMBINING],
  )
  const out: (TaskHandOver & { by: string; since: number })[] = []
  for (const r of rows) {
    const at = Date.parse(r.at)
    const task = { id: r.task, title: r.title?.trim() ?? '', plan: r.plan }
    // Folded while they keep coming: once nothing has been given for SETTLE_MS it has gone, and the next is news of its own.
    const open = out.findLast((h) => h.by === r.maker && h.person === r.owner)
    if (open && at - open.last < SETTLE_MS) {
      open.tasks = [...open.tasks.filter((t) => t.id !== task.id), task]
      open.last = Math.max(open.last, at)
      continue
    }
    out.push({ key: `task:${r.id}:${r.owner}`, person: r.owner, tasks: [task], last: at, by: r.maker, since: at })
  }
  return out.map(({ by: _by, since: _since, ...h }) => h)
}

interface OfferOut {
  key: string
  person: string
  offer: string
  project: string | null
  said: string
  /** Set so it's ready the moment the offer goes out, as a hand-over is once it has settled. */
  last: number
}

/** Each crew offer going out lately or about to, once its Undo wait is over, as its phone notification would say it. */
export async function recentOffers(q: Queryable, now: Date): Promise<OfferOut[]> {
  const { rows } = await q.query<{ id: string; person: string; project: string | null; job: string; role: string; days: string[]; goes: string }>(
    `SELECT o.id, o.person_id AS person, c.project_id AS project, coalesce(p.name, c.project) AS job, c.role, o.days,
            to_char(o.goes_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS goes
       FROM offers o JOIN crew_calls c ON c.id = o.call_id LEFT JOIN projects p ON p.id = c.project_id
      WHERE o.goes_at > $1::timestamptz AND o.status = 'offered'
      ORDER BY o.goes_at, o.id`,
    [new Date(now.getTime() - FRESH_MS).toISOString()],
  )
  return rows.map((r) => ({
    key: `offer:${r.id}`,
    person: r.person,
    offer: r.id,
    project: r.project,
    said: offerSaid(r.role, r.job, r.days),
    last: Date.parse(r.goes) - SETTLE_MS,
  }))
}

/** What an offer says on a phone: "Audio tech on Harbour Lights, Fri 9 – Sun 11 Jan". */
export function offerSaid(role: string, job: string, days: readonly string[]): string {
  const when = days.length ? daysLabel([...days].sort(), irishToday()) : ''
  return [role.trim() || 'Crew', job.trim() && `on ${job.trim()}`].filter(Boolean).join(' ') + (when ? `, ${when}` : '')
}

/** What tasks given to someone say on their phone: "Fix 2 × SM58, planned for Tue 15 Dec", or "3 tasks on your to-do list: Fix 2 × SM58, Count the cables and 1 more". */
export function tasksYoursNow(tasks: readonly { title: string; plan: string | null }[]): string {
  const name = (t: { title: string }) => t.title || 'a task on the to-do list'
  const [one] = tasks
  if (!one) return ''
  if (tasks.length === 1) return `${name(one).replace(/^[a-z]/, (c) => c.toUpperCase())}${one.plan ? `, planned for ${dayLabel(one.plan, irishToday())}` : ''}`
  const named = tasks.filter((t) => t.title).slice(0, 2)
  const more = tasks.length - named.length
  const list = named.length === 0 ? '' : `: ${named.map(name).join(more ? ', ' : ' and ')}${more ? ` and ${more} more` : ''}`
  return `${tasks.length} tasks on your to-do list${list}`
}

/** Whether the office has phone notifications on (ADR 0267); off unless said. */
export async function sendsPush(q: Queryable): Promise<boolean> {
  const { rows } = await q.query<{ phone_push: boolean | null }>(`SELECT phone_push FROM settings WHERE id = $1`, [PUSH_SETTING_ID])
  return rows[0]?.phone_push === true
}

type DeviceRow = { token: string; platform: PushDevice['platform']; web_keys: PushDevice['keys']; live: string | null }
const toDevice = (r: DeviceRow): PushDevice => ({ token: r.token, platform: r.platform, keys: r.web_keys, live: r.live })

/** The phones and browsers of a person on the Crew tab: the apps and browsers signed in with an account whose email is theirs. */
export async function phonesOf(q: Queryable, person: string): Promise<PushDevice[]> {
  const { rows } = await q.query<DeviceRow>(
    `SELECT d.token, d.platform, d.web_keys, d.live FROM push_devices d JOIN users u ON u.id = d.user_id JOIN people p ON p.id = $1
      WHERE NOT u.disabled AND (lower(trim(p.email)) = lower(trim(u.email)) OR p.other_emails ? lower(trim(u.email)))`,
    [person],
  )
  return rows.map(toDevice)
}

/** The phones and browsers an account itself is signed in on. */
export async function devicesOfAccount(q: Queryable, userId: string): Promise<PushDevice[]> {
  const { rows } = await q.query<DeviceRow>('SELECT token, platform, web_keys, live FROM push_devices WHERE user_id = $1', [userId])
  return rows.map(toDevice)
}

/** Sends to each device; forgets one its service says is gone. How many it reached, and the last reason when none. */
export async function sendToPhones(db: Db, push: PushService, devices: readonly PushDevice[], message: PushMessage): Promise<{ sent: number; problem?: string }> {
  let sent = 0
  let problem: string | undefined
  for (const device of devices) {
    const r = await push.send(device, message)
    if (r.ok) sent++
    else problem = r.problem
    if (r.gone) await db.query('DELETE FROM push_devices WHERE token = $1', [device.token])
  }
  return { sent, ...(sent === 0 && problem ? { problem } : {}) }
}

export interface PushSenderOptions {
  now?: () => Date
  log?: { warn: (o: object, msg: string) => void }
  report?: (err: unknown) => void
}

export class PushSender {
  private running: Promise<void> | undefined
  private again = false
  private wake: NodeJS.Timeout | undefined
  private readonly now: () => Date

  constructor(
    private readonly db: Db,
    private readonly push: PushService,
    private readonly options: PushSenderOptions = {},
  ) {
    this.now = options.now ?? (() => new Date())
  }

  /** Something changed: send the hand-overs that have settled. A kick while sending goes round once more after. */
  kick(): Promise<void> {
    // With no key, nothing could go: the server takes no look.
    if (!this.push.configured) return Promise.resolve()
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = (async () => {
      do {
        this.again = false
        try {
          await this.round()
        } catch (err) {
          this.options.log?.warn({ err: err instanceof Error ? err.message : String(err) }, 'Phone notifications could not be sent')
          this.options.report?.(err)
        }
      } while (this.again)
    })().finally(() => (this.running = undefined))
    return this.running
  }

  stop() {
    clearTimeout(this.wake)
    this.wake = undefined
  }

  private async round() {
    const now = this.now().getTime()
    const tasks = await recentTaskHandOvers(this.db, this.now())
    const all: ((HandOver & { tasks?: undefined; offer?: undefined }) | (TaskHandOver & { offer?: undefined }) | (OfferOut & { tasks?: undefined }))[] = [
      ...(await recentHandOvers(this.db, this.now())),
      ...tasks,
      ...(await recentOffers(this.db, this.now())),
    ]
    if (all.length === 0) return
    const { rows: done } = await this.db.query<{ id: string }>('SELECT id FROM push_sent WHERE id = ANY($1::text[])', [all.map((h) => h.key)])
    const dealt = new Set(done.map((d) => d.id))
    const left = all.filter((h) => !dealt.has(h.key))
    const settling = left.filter((h) => now - h.last < SETTLE_MS)
    if (settling.length) {
      // Woken once as the first still settling is ready.
      const soonest = Math.min(...settling.map((h) => h.last + SETTLE_MS - now))
      clearTimeout(this.wake)
      this.wake = setTimeout(() => void this.kick(), Math.max(soonest, 500) + 100)
      this.wake.unref()
    }
    const ready = left.filter((h) => now - h.last >= SETTLE_MS)
    if (ready.length === 0) return
    const on = await sendsPush(this.db)
    for (const h of ready) await (h.offer !== undefined ? this.dealOffer(h, on) : h.tasks ? this.dealTasks(h, on) : this.deal(h, on))
  }

  /** A crew offer going out: written down first, then sent if it's still waiting on them. */
  private async dealOffer(h: OfferOut, on: boolean) {
    const claimed = await this.db.query(
      `INSERT INTO push_sent (id, person_id, project_id, state, said) VALUES ($1, $2, $3, 'off', $4) ON CONFLICT (id) DO NOTHING RETURNING id`,
      [h.key, h.person, h.project, `Offered: ${h.said}`],
    )
    if (!claimed.rows.length || !on) return
    const set = (state: string, phones = 0, problem: string | null = null) =>
      this.db.query('UPDATE push_sent SET state = $2, phones = $3, problem = $4, at = now() WHERE id = $1', [h.key, state, phones, problem])
    // Taken back, or answered already: nothing to ask them.
    const { rows: still } = await this.db.query('SELECT 1 FROM offers WHERE id = $1 AND person_id = $2 AND status = $3', [h.offer, h.person, 'offered'])
    if (!still.length) return set('moved')
    const phones = await phonesOf(this.db, h.person)
    if (!phones.length) return set('no-phone')
    const { sent, problem } = await sendToPhones(this.db, this.push, phones, { title: 'Offered', body: h.said, open: '#home', group: `offer-${h.offer}` })
    await set(sent ? 'sent' : 'failed', sent, problem ?? null)
  }

  /** Tasks given to someone (ADR 0294): written down first, as a job's hand-over is; then sent for the ones still theirs and still to do. */
  private async dealTasks(h: TaskHandOver, on: boolean) {
    const claimed = await this.db.query(
      `INSERT INTO push_sent (id, person_id, project_id, state, said) VALUES ($1, $2, NULL, 'off', $3) ON CONFLICT (id) DO NOTHING RETURNING id`,
      [h.key, h.person, `Yours now: ${tasksYoursNow(h.tasks)}`],
    )
    if (!claimed.rows.length || !on) return
    const set = (state: string, phones = 0, problem: string | null = null, said?: string) =>
      this.db.query('UPDATE push_sent SET state = $2, phones = $3, problem = $4, said = coalesce($5, said), at = now() WHERE id = $1', [h.key, state, phones, problem, said ?? null])
    // Given on, taken back, done or dismissed while it settled: not theirs to be told of.
    const { rows: still } = await this.db.query<{ id: string }>(
      'SELECT id FROM tasks WHERE id = ANY($1::text[]) AND owner_id = $2 AND done_at IS NULL AND dismissed_at IS NULL',
      [h.tasks.map((t) => t.id), h.person],
    )
    const theirs = h.tasks.filter((t) => still.some((s) => s.id === t.id))
    if (!theirs.length) return set('moved')
    const phones = await phonesOf(this.db, h.person)
    if (!phones.length) return set('no-phone')
    const body = tasksYoursNow(theirs)
    const { sent, problem } = await sendToPhones(this.db, this.push, phones, { title: 'Yours now', body, open: '#home/todo', group: 'todo' })
    await set(sent ? 'sent' : 'failed', sent, problem ?? null, `Yours now: ${body}`)
  }

  /** Writes the hand-over down first, so two servers never both send it; then sends, or says why not. */
  private async deal(h: HandOver, on: boolean) {
    const said = yoursNow(h.stages, h.name, h.starts)
    const claimed = await this.db.query(
      `INSERT INTO push_sent (id, person_id, project_id, state, said) VALUES ($1, $2, $3, 'off', $4) ON CONFLICT (id) DO NOTHING RETURNING id`,
      [h.key, h.person, h.project, said],
    )
    if (!claimed.rows.length || !on) return
    const set = (state: string, phones = 0, problem: string | null = null) =>
      this.db.query('UPDATE push_sent SET state = $2, phones = $3, problem = $4, at = now() WHERE id = $1', [h.key, state, phones, problem])
    // Given on or taken back while it settled: not theirs to be told of.
    const { rows: still } = await this.db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM job_steps WHERE project_id = $1 AND step = ANY($2::text[]) AND owner_id = $3',
      [h.project, h.steps, h.person],
    )
    if (!still[0]?.n) return set('moved')
    const phones = await phonesOf(this.db, h.person)
    if (!phones.length) return set('no-phone')
    const { sent, problem } = await sendToPhones(this.db, this.push, phones, {
      title: 'Yours now',
      body: said.replace(/^Yours now: /, ''),
      open: `#jobs/${h.project}`,
      group: `job-${h.project}`,
    })
    await set(sent ? 'sent' : 'failed', sent, problem ?? null)
  }
}
