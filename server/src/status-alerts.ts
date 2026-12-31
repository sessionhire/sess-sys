import type { Notice, StatusCheck } from '@sh/shared'
import type { Db, Queryable } from './db.ts'
import type { Status } from './status.ts'

/**
 * What has stopped working and needs a director (audit of 22 December 2026, finding 35): a lost calendar or mailbox
 * connection, the nightly backup, Claude at its month's limit. Each showed only under Admin › Status, which nobody opens
 * until something else has already gone wrong. The server looks every few minutes, at what it already knows and nothing
 * outside itself, keeps when each began, and a director's bell lists them until they're put right. Nobody is emailed.
 */

/** How often the server looks. Each look asks only the database and the server's own memory. */
const EVERY_MS = 5 * 60_000

export interface StatusAlert {
  id: string
  name: string
  says: string
  todo: string | null
  since: string
}

export async function readAlerts(q: Queryable): Promise<StatusAlert[]> {
  const { rows } = await q.query<{ id: string; name: string; says: string; todo: string | null; since: string }>(
    `SELECT id, name, says, todo, to_char(since AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS since FROM status_alerts ORDER BY since DESC, id`
  )
  return rows
}

/** Keeps the list as it stands: a new problem with when it was first seen, one still there with its latest words, one put right gone. */
export async function keepAlerts(db: Db, alerts: readonly StatusCheck[], now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query(`DELETE FROM status_alerts WHERE id <> ALL($1::text[])`, [alerts.map((a) => a.id)])
    for (const a of alerts)
      await tx.query(
        `INSERT INTO status_alerts (id, name, says, todo, since) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, says = excluded.says, todo = excluded.todo`,
        [a.id, a.name, a.says, a.todo ?? null, now]
      )
  })
}

/** One of them as a line in the bell: what it is and how it stands, what to do under it, opening Admin › Status. */
export function alertNotice(a: StatusAlert): Notice {
  return {
    // A problem that comes back is news again: its id carries when it began.
    id: `status:${a.id}:${a.since}`,
    what: `${a.name}: ${a.says}`,
    command: 'status.alert',
    outcome: 'done',
    who: { kind: 'unknown', name: 'The app' },
    madeAt: a.since,
    arrivedAt: a.since,
    madeOffline: false,
    records: [{ entity: 'status', id: a.id }],
    why: 'app',
    about: { entity: 'status', id: a.id },
    ...(a.todo ? { forYou: a.todo } : {}),
  }
}

export class StatusWatch {
  private timer: NodeJS.Timeout | undefined

  constructor(
    private readonly db: Db,
    private readonly status: Status,
    private readonly options: { log?: { warn: (o: object, msg: string) => void }; now?: () => Date } = {}
  ) {}

  start() {
    if (this.timer) return
    this.timer = setInterval(() => void this.look(), EVERY_MS)
    this.timer.unref()
    void this.look()
  }

  stop() {
    clearInterval(this.timer)
    this.timer = undefined
  }

  /** One look. It never throws: a look that fails leaves the list as it was. */
  async look(): Promise<void> {
    try {
      await keepAlerts(this.db, await this.status.alerts(), (this.options.now ?? (() => new Date()))())
    } catch (err) {
      this.options.log?.warn({ err: err instanceof Error ? err.message : String(err) }, 'The status watch could not look')
    }
  }
}
