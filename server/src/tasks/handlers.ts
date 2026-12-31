import { ownWorkOnly, dismissesTasks, TASK_DISMISS_NOT_YOURS, nextRepeat, tickDay, ERASED_REFUSAL, HOLDING, isAutoTaskId, stepOwnerRefusal, TASK_CLAUDES, TASK_FIRST_NOT_YOURS, TASK_GONE, TASK_LINK_NOT_YOURS, taskFreelancerRefusal, irishToday, TASK_NO_ANSWER, TASK_NOT_YOURS, TASK_ON_ITS_JOB, TASK_PLAN_NOT_YOURS, TASK_WORKED_OUT, type CommandArgs, type Task } from '@sh/shared'
import { getPerson, personByEmail } from '../crew/store.ts'
import { readErasure } from '../erasure/places.ts'
import { emit, emitRemoved, Refused, type Ctx } from '../kernel.ts'
import { getProject } from '../projects/store.ts'
import { getTask } from './store.ts'

/**
 * The shared to-do list's kept tasks (ADR 0286). Anyone on staff writes a
 * task, takes one nobody has, and ticks their own. The office, the heads
 * and the directors give any task to anyone on staff and say what is done
 * first. Staff crew change only what is theirs: a task they have, one they
 * wrote, or one nobody has, which they can take. A task the devices work
 * out is never ticked here: it goes when the work is recorded.
 *
 * Claude raises written tasks of its own (ADR 0287): a question for a
 * client, a thing to follow up. Only the server's own Claude raises one,
 * never a device; from then on it is given, changed and ticked as any
 * written task is. A question takes an answer, which ticks it.
 *
 * Nothing here contacts anyone. A task given to someone is on their list
 * the next time they look; the bell (notices.ts) and, with the office's
 * switch on, their phone (push/sender.ts, ADR 0294) read the giving from
 * the history afterwards.
 */

type Name = 'task.save' | 'task.give' | 'task.first' | 'task.done' | 'task.remove' | 'task.raise' | 'task.answer' | 'task.time' | 'task.plan' | 'task.dismiss'
type Handler<N extends Name> = (ctx: Ctx, args: CommandArgs<N>) => Promise<void>

/** Who is doing it: the signed-in account's person; with sign-in off, whoever the device names, if they're in the app. */
async function doer(ctx: Ctx, named: string | null | undefined): Promise<string | null> {
  if (ctx.user) return (await personByEmail(ctx.tx, ctx.user.email))?.id ?? null
  return named ? ((await getPerson(ctx.tx, named))?.id ?? null) : null
}

/** A task can be given to a member of staff who isn't archived or erased, as a job's task can (ADR 0073). */
async function checkOwner(ctx: Ctx, ownerId: string, day: string | null = null) {
  const owner = await getPerson(ctx.tx, ownerId)
  if (owner && (await readErasure(ctx.tx, owner.id))) throw new Refused({ code: 'conflict', message: ERASED_REFUSAL })
  // A freelancer takes tasks on a day they're booked in the warehouse (ADR 0290): that day, or with no day, one still to come.
  if (owner && owner.kind === 'freelancer' && !owner.archived) {
    const { rows } = await ctx.tx.query(
      `SELECT 1 FROM offers o JOIN crew_calls c ON c.id = o.call_id, jsonb_array_elements_text(o.days) d(day)
        WHERE o.person_id = $1 AND o.status = ANY($2::text[]) AND c.status = 'open' AND c.phase ~* '^\\s*warehouse\\y'
          AND CASE WHEN $3::text IS NULL THEN d.day >= $4 ELSE d.day = $3 END LIMIT 1`,
      [owner.id, HOLDING, day, irishToday()],
    )
    if (!rows.length) throw new Refused({ code: 'conflict', message: taskFreelancerRefusal(owner.name, day) })
    return
  }
  const no = stepOwnerRefusal(owner)
  if (no) throw new Refused({ code: 'conflict', message: no.replace('give the step to', 'give the task to') })
}

/** Staff crew are held to their own: one they have, one they wrote, or one nobody has. */
const theirs = (t: Pick<Task, 'ownerId' | 'madeBy'>, me: string | null) => t.ownerId === null || (!!me && (t.ownerId === me || t.madeBy === me))

/** A worked-out task keeps what the device last called it, for the bell; a written one keeps its own words. `$4` is what was said. */
const SAID_OVER = `CASE WHEN tasks.kind = 'auto' AND $4 <> '' THEN $4 ELSE tasks.title END`

/** Who has a job's own task, from the job: the list's id for it is `step.<job>.<task>`. */
async function stepOwner(ctx: Ctx, id: string): Promise<string | null> {
  const { rows } = await ctx.tx.query<{ owner_id: string | null }>('SELECT owner_id FROM job_steps WHERE id = $1', [id.slice('step.'.length)])
  return rows[0]?.owner_id ?? null
}

export const taskHandlers: { [N in Name]: Handler<N> } = {
  async 'task.save'(ctx, a) {
    const was = await getTask(ctx.tx, a.id, true)
    if (was && was.kind !== 'hand') throw new Refused({ code: 'conflict', message: TASK_WORKED_OUT })
    const me = await doer(ctx, a.by)
    if (ownWorkOnly(ctx.role)) {
      // Their own to write and to change; given only to themselves or left for someone to take.
      if (was ? !(me && was.madeBy === me) : false) throw new Refused({ code: 'forbidden', message: TASK_NOT_YOURS })
      if (a.ownerId !== null && a.ownerId !== me && a.ownerId !== was?.ownerId) throw new Refused({ code: 'forbidden', message: TASK_NOT_YOURS })
    }
    if (a.jobId && a.jobId !== was?.jobId && !(await getProject(ctx.tx, a.jobId))) throw new Refused({ code: 'not-found', message: 'That job is no longer in the app.' })
    if (a.ownerId && a.ownerId !== was?.ownerId) await checkOwner(ctx, a.ownerId)
    await ctx.tx.query(
      // How long it takes is changed only when the device says: an older version of the app doesn't send it.
      `INSERT INTO tasks (id, kind, title, note, project_id, owner_id, due_on, made_by, minutes, repeat) VALUES ($1, 'hand', $2, $3, $4, $5, $6, $7, $8, $10)
       ON CONFLICT (id) DO UPDATE SET title = $2, note = $3, project_id = $4, owner_id = $5, due_on = $6, minutes = CASE WHEN $9 THEN $8 ELSE tasks.minutes END,
         repeat = CASE WHEN $11 THEN $10 ELSE tasks.repeat END`,
      [a.id, a.title, a.note, a.jobId, a.ownerId, a.dueOn, me, a.minutes ?? null, a.minutes !== undefined, a.repeat ?? null, a.repeat !== undefined],
    )
    await emit(ctx, 'task', a.id, await getTask(ctx.tx, a.id))
  },

  async 'task.give'(ctx, a) {
    const was = await getTask(ctx.tx, a.id, true)
    if (!was && !isAutoTaskId(a.id)) throw new Refused({ code: 'not-found', message: TASK_GONE })
    // A job's own task has its owner on the job (jobStep.set), where its page, the Board and the bell read it.
    if (a.id.startsWith('step.')) throw new Refused({ code: 'conflict', message: TASK_ON_ITS_JOB })
    const me = await doer(ctx, a.by)
    if (ownWorkOnly(ctx.role)) {
      // Taking one nobody has, or putting their own back.
      const takes = a.ownerId !== null && a.ownerId === me && (was?.ownerId ?? null) === null
      const drops = a.ownerId === null && !!me && was?.ownerId === me
      if (!takes && !drops) throw new Refused({ code: 'forbidden', message: TASK_NOT_YOURS })
    }
    if (a.ownerId && a.ownerId !== was?.ownerId) await checkOwner(ctx, a.ownerId)
    await ctx.tx.query(
      `INSERT INTO tasks (id, kind, owner_id, made_by, title) VALUES ($1, 'auto', $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET owner_id = $2, title = ${SAID_OVER}`,
      [a.id, a.ownerId, me, a.said ?? ''],
    )
    await emit(ctx, 'task', a.id, await getTask(ctx.tx, a.id))
  },

  async 'task.plan'(ctx, a) {
    const was = await getTask(ctx.tx, a.id, true)
    if (!was && !isAutoTaskId(a.id)) throw new Refused({ code: 'not-found', message: TASK_GONE })
    // A job's own task is given on its job (jobStep.set); here it only takes its day.
    const step = a.id.startsWith('step.')
    if (step && a.ownerId !== undefined) throw new Refused({ code: 'conflict', message: TASK_ON_ITS_JOB })
    const me = await doer(ctx, a.by)
    const has = step ? await stepOwner(ctx, a.id) : (was?.ownerId ?? null)
    const to = a.ownerId === undefined ? has : a.ownerId
    // Staff crew plan their own day: a task they have, or one nobody has that they take with it.
    if (ownWorkOnly(ctx.role) && !(me && to === me && (has === null || has === me))) throw new Refused({ code: 'forbidden', message: TASK_PLAN_NOT_YOURS })
    // Given with the plan, or put on another day while a freelancer has it: the day has to be one they're in for.
    if (a.ownerId && a.ownerId !== was?.ownerId) await checkOwner(ctx, a.ownerId, a.planOn)
    else if (to && a.planOn && a.planOn !== was?.planOn && !step) await checkOwner(ctx, to, a.planOn)
    await ctx.tx.query(
      `INSERT INTO tasks (id, kind, plan_on, owner_id, made_by, title) VALUES ($1, 'auto', $2, $3, $5, $4)
       ON CONFLICT (id) DO UPDATE SET plan_on = $2, owner_id = CASE WHEN $6 THEN $3 ELSE tasks.owner_id END, title = ${SAID_OVER}`,
      [a.id, a.planOn, a.ownerId ?? null, a.said ?? '', me, a.ownerId !== undefined],
    )
    await emit(ctx, 'task', a.id, await getTask(ctx.tx, a.id))
  },

  async 'task.first'(ctx, a) {
    if (ownWorkOnly(ctx.role)) throw new Refused({ code: 'forbidden', message: TASK_FIRST_NOT_YOURS })
    const was = await getTask(ctx.tx, a.id, true)
    if (!was && !isAutoTaskId(a.id)) throw new Refused({ code: 'not-found', message: TASK_GONE })
    const me = await doer(ctx, a.by)
    await ctx.tx.query(
      `INSERT INTO tasks (id, kind, first, made_by) VALUES ($1, 'auto', $2, $3)
       ON CONFLICT (id) DO UPDATE SET first = $2`,
      [a.id, a.first, me],
    )
    await emit(ctx, 'task', a.id, await getTask(ctx.tx, a.id))
  },

  async 'task.time'(ctx, a) {
    const was = await getTask(ctx.tx, a.id, true)
    if (!was && !isAutoTaskId(a.id)) throw new Refused({ code: 'not-found', message: TASK_GONE })
    const me = await doer(ctx, a.by)
    // Staff crew say how long their own takes: one they have or wrote.
    if (ownWorkOnly(ctx.role) && !(was && me && (was.ownerId === me || was.madeBy === me))) throw new Refused({ code: 'forbidden', message: TASK_NOT_YOURS })
    await ctx.tx.query(
      `INSERT INTO tasks (id, kind, minutes, made_by) VALUES ($1, 'auto', $2, $3)
       ON CONFLICT (id) DO UPDATE SET minutes = $2`,
      [a.id, a.minutes, me],
    )
    await emit(ctx, 'task', a.id, await getTask(ctx.tx, a.id))
  },

  async 'task.done'(ctx, a) {
    const was = await getTask(ctx.tx, a.id, true)
    if (!was) throw new Refused({ code: 'not-found', message: TASK_GONE })
    const me = await doer(ctx, a.by)
    // From someone's own link (ADR 0290): only a task that is theirs. One the app works out is marked as said done, for
    // staff to record: the app still closes it itself.
    if (ctx.via === 'link' && !(me && was.ownerId === me)) throw new Refused({ code: 'forbidden', message: TASK_LINK_NOT_YOURS })
    if (was.kind !== 'hand' && ctx.via !== 'link' && a.done) throw new Refused({ code: 'conflict', message: TASK_WORKED_OUT })
    if (ownWorkOnly(ctx.role) && !theirs(was, me)) throw new Refused({ code: 'forbidden', message: TASK_NOT_YOURS })
    // A repeating task (ADR 0291) moves on to its next day and comes off the plan; not done again puts the last tick back.
    if (was.kind === 'hand' && was.repeat && !was.doneAt) {
      const on = tickDay(a.on, new Date())
      if (a.done) await ctx.tx.query('UPDATE tasks SET due_on = $2, last_due_on = $3, last_done_on = $4, plan_on = NULL WHERE id = $1', [a.id, nextRepeat(was.dueOn, was.repeat, on), was.dueOn, on])
      else if (was.lastDoneOn) await ctx.tx.query('UPDATE tasks SET due_on = last_due_on, last_due_on = NULL, last_done_on = NULL WHERE id = $1', [a.id])
      await emit(ctx, 'task', a.id, await getTask(ctx.tx, a.id))
      return
    }
    // Ticked again is the same tick: when and by whom stay as they were.
    if (a.done && !was.doneAt) await ctx.tx.query('UPDATE tasks SET done_at = now(), done_by = $2 WHERE id = $1', [a.id, me])
    else if (!a.done && was.doneAt) await ctx.tx.query('UPDATE tasks SET done_at = NULL, done_by = NULL WHERE id = $1', [a.id])
    await emit(ctx, 'task', a.id, await getTask(ctx.tx, a.id))
  },

  async 'task.dismiss'(ctx, a) {
    // The office and the directors say a task doesn't need doing, and bring one back (ADR 0292).
    if (!dismissesTasks(ctx.role)) throw new Refused({ code: 'forbidden', message: TASK_DISMISS_NOT_YOURS })
    const was = await getTask(ctx.tx, a.id, true)
    if (!was && !isAutoTaskId(a.id)) throw new Refused({ code: 'not-found', message: TASK_GONE })
    // Nothing kept and nothing to bring back.
    if (!was && !a.dismissed) return
    const me = await doer(ctx, a.by)
    // Dismissed again is the same dismissal: when and by whom stay as they were.
    await ctx.tx.query(
      `INSERT INTO tasks (id, kind, dismissed_at, dismissed_by, made_by, title) VALUES ($1, 'auto', now(), $3, $3, $4)
       ON CONFLICT (id) DO UPDATE SET
         dismissed_by = CASE WHEN NOT $2 THEN NULL WHEN tasks.dismissed_at IS NULL THEN $3 ELSE tasks.dismissed_by END,
         dismissed_at = CASE WHEN $2 THEN coalesce(tasks.dismissed_at, now()) ELSE NULL END,
         title = ${SAID_OVER}`,
      [a.id, a.dismissed, me, a.said ?? ''],
    )
    await emit(ctx, 'task', a.id, await getTask(ctx.tx, a.id))
  },

  async 'task.remove'(ctx, a) {
    const was = await getTask(ctx.tx, a.id, true)
    // Already gone is what was asked for.
    if (!was) return
    if (was.kind !== 'hand') throw new Refused({ code: 'conflict', message: TASK_WORKED_OUT })
    if (ownWorkOnly(ctx.role) && !(was.madeBy && was.madeBy === (await doer(ctx, undefined)))) throw new Refused({ code: 'forbidden', message: TASK_NOT_YOURS })
    await ctx.tx.query('DELETE FROM tasks WHERE id = $1', [a.id])
    await emitRemoved(ctx, 'task', a.id)
  },

  async 'task.raise'(ctx, a) {
    // Claude's changes come from the server itself, with no account or role behind them; a device's never do once roles are on.
    if (ctx.user || ctx.role || ctx.via !== 'app') throw new Refused({ code: 'forbidden', message: TASK_CLAUDES })
    const jobId = a.jobId && (await getProject(ctx.tx, a.jobId)) ? a.jobId : null
    // Given to someone only if they can still have a task: staff, not archived, not erased. Otherwise it's nobody's, as before.
    const owner = a.ownerId ? await getPerson(ctx.tx, a.ownerId) : undefined
    const ownerId = owner && !stepOwnerRefusal(owner) && !(await readErasure(ctx.tx, owner.id)) ? owner.id : null
    const { rows } = await ctx.tx.query(
      `INSERT INTO tasks (id, kind, raised, title, note, project_id, thread_id, opens, due_on, owner_id) VALUES ($1, 'hand', $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO NOTHING RETURNING id`,
      [a.id, a.raised, a.title, a.note, jobId, a.threadId, a.opens, a.dueOn, ownerId],
    )
    if (rows.length) await emit(ctx, 'task', a.id, await getTask(ctx.tx, a.id))
  },

  async 'task.answer'(ctx, a) {
    const was = await getTask(ctx.tx, a.id, true)
    if (!was) throw new Refused({ code: 'not-found', message: TASK_GONE })
    if (was.raised !== 'question') throw new Refused({ code: 'conflict', message: TASK_NO_ANSWER })
    const me = await doer(ctx, a.by)
    // Claude's tasks are the office's and the directors'; anyone else answers only one given to them.
    if ((ownWorkOnly(ctx.role) || ctx.role === 'head') && !(me && was.ownerId === me)) throw new Refused({ code: 'forbidden', message: TASK_NOT_YOURS })
    // Answered is done; the tick is the first answer's, and a later answer only changes the words.
    await ctx.tx.query('UPDATE tasks SET answer = $2, done_at = coalesce(done_at, now()), done_by = CASE WHEN done_at IS NULL THEN $3 ELSE done_by END WHERE id = $1', [a.id, a.answer, me])
    await emit(ctx, 'task', a.id, await getTask(ctx.tx, a.id))
  },
}
