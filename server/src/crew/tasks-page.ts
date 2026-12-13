import { dayLabel, minutesWords } from '@sh/shared'
import type { Queryable } from '../db.ts'
import { h } from './page.ts'

/**
 * Tasks on a freelancer's own link (ADR 0290): what the office planned for them on a day they're booked in the warehouse,
 * with one press to say each is done. Plain forms, no script, like the rest of their page. Offered on their page, never
 * sent. A task someone wrote is ticked; one the app works out for itself (a round of tests, a repair) is marked as said
 * done, and staff record it, since the app closes those when the work is recorded.
 */

export interface LinkTask {
  id: string
  /** A task someone wrote, or one the app works out, kept under what it was called when it was planned. */
  kind: 'hand' | 'auto'
  title: string
  note: string
  job: string | null
  planOn: string | null
  minutes: number | null
  /** They've said it's done (a worked-out task stays until staff record it). */
  saidDone: boolean
}

/**
 * Theirs and open: every written task they have, and a worked-out one from the day it's planned for until the day after,
 * as the server can't see when the work behind it is recorded.
 */
export async function linkTasks(q: Queryable, personId: string, today: string): Promise<LinkTask[]> {
  const { rows } = await q.query<{ id: string; kind: 'hand' | 'auto'; title: string; note: string; job: string | null; plan_on: string | null; minutes: number | null; said: boolean }>(
    `SELECT t.id, t.kind, t.title, t.note, p.name AS job, to_char(t.plan_on, 'YYYY-MM-DD') AS plan_on, t.minutes, t.done_at IS NOT NULL AS said
       FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
      WHERE t.owner_id = $1 AND t.title <> '' AND t.dismissed_at IS NULL
        AND ((t.kind = 'hand' AND t.done_at IS NULL) OR (t.kind = 'auto' AND t.plan_on IS NOT NULL AND t.plan_on >= $2::date - 1))
      ORDER BY (t.plan_on IS NULL), t.plan_on, t.made_at, t.id
      LIMIT 50`,
    [personId, today],
  )
  return rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, note: r.note, job: r.job, planOn: r.plan_on, minutes: r.minutes, saidDone: r.said }))
}

export function tasksBlock(base: string, tasks: readonly LinkTask[], today: string): string {
  if (!tasks.length) return ''
  const one = (t: LinkTask) => {
    const when = t.planOn === null ? '' : t.planOn === today ? 'Today' : t.planOn < today ? `Was for ${dayLabel(t.planOn, today)}` : dayLabel(t.planOn, today)
    const line = [when, t.job, t.minutes ? `about ${minutesWords(t.minutes)}` : ''].filter(Boolean).map(h).join(' · ')
    return `<form method="post" action="${h(base)}/tasks/${encodeURIComponent(t.id)}" class="link-task">
      <p><strong>${h(t.title)}</strong>${line ? `<small>${line}</small>` : ''}${t.note ? `<small>${h(t.note)}</small>` : ''}</p>
      ${t.saidDone ? '<p class="small">You said this is done. The warehouse will check it off.</p>' : '<button class="yes">Done</button>'}
    </form>`
  }
  return `<section id="tasks">
    <h2>Your tasks</h2>
    ${tasks.map(one).join('\n    ')}
    <p class="small">Press Done as you finish each one, so the office can see where the day is. Not sure about one? Ask whoever is running the warehouse.</p>
  </section>`
}
