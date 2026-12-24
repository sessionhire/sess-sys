import { reportOver, REPORT_STATE_LABELS, type ReportKind, type ReportState } from '@sh/shared'
import { faultForLog, type Db } from '../db.ts'
import { REPORT_SETTLED_ACTION } from '../history-words.ts'
import { serverChange } from '../kernel.ts'

/**
 * Each bug and idea as an issue on GitHub (ADR 0322), where the app is built, so moving the issue moves the report and its
 * sender reads it on their page. The repository is public: an issue says only which of the two it is and where in the app to
 * read it. Never who sent it, what they wrote, what they were on or a screenshot.
 */

const REPO = 'sessionhire/sess-sys'
const API = `https://api.github.com/repos/${REPO}/issues`
export const issueUrl = (n: number) => `https://github.com/${REPO}/issues/${n}`

/** On every issue the app opens, so they're found together. */
export const FROM_THE_APP = 'from the app'
/** The labels that say where an open one is at, in the app's own words. */
const STEPS = { looking: REPORT_STATE_LABELS.looking.toLowerCase(), building: REPORT_STATE_LABELS.building.toLowerCase() }
const KINDS: Record<ReportKind, string> = { bug: 'bug', idea: 'enhancement' }

const EVERY_MS = 2 * 60_000
const WAIT_MS = 10_000
/** How long before one whose issue didn't open is tried again. */
const AGAIN_MINUTES = 10

/** An issue as GitHub's API gives it: the parts read here. */
export interface Issue {
  number: number
  state: 'open' | 'closed'
  state_reason?: string | null
  closed_at?: string | null
  labels: { name: string }[]
}

/** Where an issue says its report is at. */
export function stateOfIssue(i: Issue): ReportState {
  if (i.state === 'closed') return i.state_reason === 'not_planned' || i.state_reason === 'duplicate' ? 'no' : 'done'
  const has = (label: string) => i.labels.some((l) => l.name.toLowerCase() === label)
  return has(STEPS.building) ? 'building' : has(STEPS.looking) ? 'looking' : 'open'
}

/** What's sent to GitHub to put an issue where its report is, its other labels kept. */
export function issueAt(state: ReportState, labels: Issue['labels']) {
  const kept = labels.map((l) => l.name).filter((n) => !Object.values(STEPS).includes(n.toLowerCase()))
  if (reportOver(state)) return { state: 'closed', state_reason: state === 'no' ? 'not_planned' : 'completed', labels: kept }
  return { state: 'open', labels: state === 'open' ? kept : [...kept, STEPS[state as keyof typeof STEPS]] }
}

export function newIssue(kind: ReportKind, appUrl?: string) {
  const where = appUrl ? `[Admin › Reports](${appUrl}/#admin/reports)` : 'Admin › Reports'
  return {
    title: kind === 'bug' ? "A bug, from a freelancer's page" : "An idea, from a freelancer's page",
    body: [
      `Read it in the app, under ${where}: this issue's number is beside it. Anyone can read this repository, so who sent it, what they wrote and their screenshots stay there. Please don't copy them here.`,
      `Whoever sent it sees where it's at on their own page. Label this **${STEPS.looking}** or **${STEPS.building}**, close it when it's done (they see "Live" once the app has been updated), or close it as not planned ("Not doing").`,
    ].join('\n\n'),
    labels: [FROM_THE_APP, KINDS[kind]],
  }
}

export interface IssuesOptions {
  /** A key that may read and write this repository's issues, and nothing else (GITHUB_ISSUES_TOKEN). Without it, none are opened. */
  token?: string
  appUrl?: string
  fetch?: typeof fetch
  log?: { warn: (o: object, msg: string) => void }
  /** When this copy of the app started: an issue closed since isn't live until the next. */
  startedAt?: Date
}

interface Row {
  id: string
  state: ReportState
  issue_number: number
  issue_state: ReportState
}

export class ReportIssues {
  private timer: NodeJS.Timeout | undefined
  private running: Promise<void> | undefined
  private again = false
  private readonly startedAt: Date
  /** What went wrong the last time it looked, for Admin › Status; nothing when it went well. */
  problem: string | undefined

  constructor(
    private readonly db: Db,
    private readonly options: IssuesOptions = {}
  ) {
    this.startedAt = options.startedAt ?? new Date()
  }

  get configured() {
    return !!this.options.token
  }

  start() {
    if (this.timer || !this.configured) return
    this.timer = setInterval(() => void this.kick(), EVERY_MS)
    this.timer.unref()
    void this.kick()
  }

  stop() {
    clearInterval(this.timer)
    this.timer = undefined
  }

  /** Something changed here: GitHub is told now. A kick while it's looking goes round once more after. */
  kick(): Promise<void> {
    if (!this.configured) return Promise.resolve()
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = (async () => {
      do {
        this.again = false
        try {
          await this.open()
          await this.match()
          // One that didn't open waits a while before it's tried again, and what stopped it still stands until it does.
          if (!(await this.waiting())) this.problem = undefined
        } catch (err) {
          this.problem = err instanceof Error ? err.message : 'No reason given.'
          this.options.log?.warn({ err: faultForLog(err) }, "Could not keep the reports' issues on GitHub in step; trying again in two minutes")
        }
      } while (this.again)
    })().finally(() => (this.running = undefined))
    return this.running
  }

  private async ask<T>(url: string, method: 'GET' | 'POST' | 'PATCH' = 'GET', body?: object): Promise<T | undefined> {
    const res = await (this.options.fetch ?? fetch)(url, {
      method,
      headers: {
        authorization: `Bearer ${this.options.token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': `SessionHire/1.0 (+https://github.com/${REPO})`,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(WAIT_MS),
    })
    // One deleted, or moved to another repository.
    if (method !== 'POST' && url !== API && (res.status === 404 || res.status === 410)) return undefined
    if (!res.ok) throw new Error(`GitHub answered ${res.status}.`)
    return (await res.json()) as T
  }

  /** An issue for each report still going that has none. */
  private async open() {
    for (;;) {
      // Claimed before GitHub is asked, so two copies of the server running at once open one between them.
      const { rows } = await this.db.query<{ id: string; kind: ReportKind }>(
        `UPDATE app_reports SET issue_tried_at = now()
          WHERE id = (SELECT id FROM app_reports
                       WHERE issue_number IS NULL AND state NOT IN ('done', 'no') AND (issue_tried_at IS NULL OR issue_tried_at < now() - make_interval(mins => $1::int))
                       ORDER BY sent_at, id LIMIT 1 FOR UPDATE SKIP LOCKED)
         RETURNING id, kind`,
        [AGAIN_MINUTES]
      )
      const r = rows[0]
      if (!r) return
      const made = await this.ask<Issue>(API, 'POST', newIssue(r.kind, this.options.appUrl))
      await this.db.query("UPDATE app_reports SET issue_number = $2, issue_state = 'open' WHERE id = $1", [r.id, made!.number])
    }
  }

  /**
   * Each report and its issue, put where whichever moved last says. `issue_state` is where the two last agreed: an issue
   * somewhere else has been moved on GitHub, and a report somewhere else has been moved in the app.
   */
  private async match() {
    const { rows } = await this.db.query<Row>(
      `SELECT id, state, issue_number, issue_state FROM app_reports WHERE issue_number IS NOT NULL ORDER BY issue_number DESC`
    )
    const latest = await this.ask<Issue[]>(`${API}?${new URLSearchParams({ labels: FROM_THE_APP, state: 'all', sort: 'updated', direction: 'desc', per_page: '100' })}`)
    const found = new Map((latest ?? []).map((i) => [i.number, i]))
    for (const r of rows) {
      const url = `${API}/${r.issue_number}`
      // Off the latest hundred, it hasn't moved there in a long while: asked for only when it's to be moved from here.
      const issue = found.get(r.issue_number) ?? (r.state === r.issue_state ? undefined : await this.ask<Issue>(url))
      if (!issue) {
        if (r.state !== r.issue_state) await this.agreed(r.id, r.state)
        continue
      }
      const there = stateOfIssue(issue)
      if (there !== r.issue_state) {
        // Closed by a fix this copy of the app doesn't have yet: being built until the copy that does starts.
        if (there === 'done' && issue.closed_at && new Date(issue.closed_at) > this.startedAt) {
          if (r.state === r.issue_state && r.state !== 'building') await this.move(r, 'building')
          continue
        }
        await this.move(r, there)
        await this.agreed(r.id, there)
      } else if (r.state !== there) {
        await this.ask(url, 'PATCH', issueAt(r.state, issue.labels))
        await this.agreed(r.id, r.state)
      }
    }
  }

  private async waiting() {
    const { rows } = await this.db.query("SELECT 1 FROM app_reports WHERE issue_number IS NULL AND issue_tried_at IS NOT NULL AND state NOT IN ('done', 'no') LIMIT 1")
    return rows.length > 0
  }

  private agreed(id: string, state: ReportState) {
    return this.db.query('UPDATE app_reports SET issue_state = $2 WHERE id = $1', [id, state])
  }

  private async move(r: Row, state: ReportState) {
    if (r.state === state) return
    await moveReport(this.db, r.id, state, {})
  }
}

/** Says where a report is at, in the history as whoever said it, or as the server's own when GitHub did. */
export function moveReport(db: Db, id: string, state: ReportState, by: { userId?: string; clientId?: string; device?: string }) {
  return serverChange(db, { name: REPORT_SETTLED_ACTION, args: { id, state }, ...by }, (ctx) =>
    ctx.tx.query(`UPDATE app_reports SET state = $2, moved_at = now(), settled_at = CASE WHEN $2 IN ('done', 'no') THEN now() END WHERE id = $1`, [id, state])
  )
}
