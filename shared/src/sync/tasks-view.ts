import type { CommandArgs, Mutation } from '../commands.ts'
import { isAutoTaskId, nextRepeat, tickDay, type Task } from '../tasks.ts'

/**
 * The kept tasks (ADR 0286) as a device sees them: what the server has sent
 * this reader, with this device's own waiting changes laid over them, so a
 * tick or a name shows at once with no signal. The list itself, with
 * everything the app works out, is todoRows (todo.ts).
 */

export interface TaskView extends Task {
  pending: boolean
}

export interface TasksView {
  /** Every kept task: written ones, and what was said about worked-out ones. */
  all: TaskView[]
  byId(id: string): TaskView | undefined
  /** Written tasks about a job, not done, the soonest wanted first. */
  ofJob(jobId: string): TaskView[]
  /** The questions Claude raised from an email thread (ADR 0287), answered or not, in the order it asked them. */
  ofThread(threadId: string): TaskView[]
}

type TaskCommand = 'task.save' | 'task.give' | 'task.first' | 'task.done' | 'task.remove' | 'task.raise' | 'task.answer' | 'task.time' | 'task.plan' | 'task.dismiss'

/** A worked-out task keeps what it was last called; a written one keeps its own words. */
const saidOver = (was: Task, said: string | undefined) => (was.kind === 'auto' && said ? said : was.title)

export function tasksView(entities: { task?: Record<string, Task> }, outbox: readonly (Mutation & { appliedSeq?: number })[], cursor: number): TasksView {
  const all = new Map<string, TaskView>()
  // Snapshots saved before the to-do list have no table for them.
  for (const t of Object.values(entities.task ?? {})) all.set(t.id, { ...t, pending: false })

  const blank = (id: string, at: string, by: string | null): TaskView => ({
    id,
    kind: 'auto',
    raised: null,
    threadId: null,
    opens: null,
    answer: '',
    minutes: null,
    title: '',
    note: '',
    jobId: null,
    ownerId: null,
    dueOn: null,
    planOn: null,
    repeat: null,
    lastDoneOn: null,
    lastDueOn: null,
    first: false,
    doneAt: null,
    doneBy: null,
    dismissedAt: null,
    dismissedBy: null,
    madeBy: by,
    madeAt: at,
    pending: true,
  })

  for (const m of outbox) {
    if (m.appliedSeq !== undefined && m.appliedSeq <= cursor) continue
    switch (m.name as TaskCommand) {
      case 'task.save': {
        const a = m.args as CommandArgs<'task.save'>
        const was = all.get(a.id)
        all.set(a.id, {
          ...(was ?? blank(a.id, m.createdAt, a.by ?? null)),
          kind: 'hand',
          title: a.title,
          note: a.note,
          jobId: a.jobId,
          ownerId: a.ownerId,
          dueOn: a.dueOn,
          ...(a.minutes !== undefined ? { minutes: a.minutes } : {}),
          ...(a.repeat !== undefined ? { repeat: a.repeat } : {}),
          pending: true,
        })
        break
      }
      case 'task.time': {
        const a = m.args as CommandArgs<'task.time'>
        const was = all.get(a.id)
        if (was) all.set(a.id, { ...was, minutes: a.minutes, pending: true })
        else if (isAutoTaskId(a.id)) all.set(a.id, { ...blank(a.id, m.createdAt, a.by ?? null), minutes: a.minutes })
        break
      }
      case 'task.give': {
        const a = m.args as CommandArgs<'task.give'>
        const was = all.get(a.id)
        if (was) all.set(a.id, { ...was, ownerId: a.ownerId, title: saidOver(was, a.said), pending: true })
        else if (isAutoTaskId(a.id)) all.set(a.id, { ...blank(a.id, m.createdAt, a.by ?? null), ownerId: a.ownerId, title: a.said ?? '' })
        break
      }
      case 'task.plan': {
        const a = m.args as CommandArgs<'task.plan'>
        const was = all.get(a.id)
        // A job's own task is given on its job, so the plan never moves who has it.
        const gives = a.ownerId !== undefined && !a.id.startsWith('step.')
        if (was) all.set(a.id, { ...was, planOn: a.planOn, ...(gives ? { ownerId: a.ownerId ?? null } : {}), title: saidOver(was, a.said), pending: true })
        else if (isAutoTaskId(a.id)) all.set(a.id, { ...blank(a.id, m.createdAt, a.by ?? null), planOn: a.planOn, ownerId: gives ? (a.ownerId ?? null) : null, title: a.said ?? '' })
        break
      }
      case 'task.first': {
        const a = m.args as CommandArgs<'task.first'>
        const was = all.get(a.id)
        if (was) all.set(a.id, { ...was, first: a.first, pending: true })
        else if (isAutoTaskId(a.id)) all.set(a.id, { ...blank(a.id, m.createdAt, a.by ?? null), first: a.first })
        break
      }
      case 'task.done': {
        const a = m.args as CommandArgs<'task.done'>
        const was = all.get(a.id)
        if (!was) break
        // A repeating task (ADR 0291) moves on to its next day and comes off the plan; not done again puts the last tick back.
        if (was.kind === 'hand' && was.repeat && !was.doneAt) {
          const on = tickDay(a.on, m.createdAt)
          if (a.done) all.set(a.id, { ...was, dueOn: nextRepeat(was.dueOn, was.repeat, on), lastDueOn: was.dueOn, lastDoneOn: on, planOn: null, pending: true })
          else if (was.lastDoneOn) all.set(a.id, { ...was, dueOn: was.lastDueOn ?? null, lastDueOn: null, lastDoneOn: null, pending: true })
          break
        }
        // A tick kept stays as it was given: ticking again isn't a new tick.
        if (was) all.set(a.id, { ...was, doneAt: a.done ? (was.doneAt ?? m.createdAt) : null, doneBy: a.done ? (was.doneAt ? was.doneBy : (a.by ?? null)) : null, pending: true })
        break
      }
      case 'task.raise': {
        // Claude's own, from the server; a device with roles off can send one, and raised again it changes nothing.
        const a = m.args as CommandArgs<'task.raise'>
        if (!all.has(a.id)) all.set(a.id, { ...blank(a.id, m.createdAt, null), kind: 'hand', raised: a.raised, title: a.title, note: a.note, jobId: a.jobId, threadId: a.threadId, opens: a.opens, answer: '', dueOn: a.dueOn })
        break
      }
      case 'task.answer': {
        const a = m.args as CommandArgs<'task.answer'>
        const was = all.get(a.id)
        // Answered is done: the tick is the first answer's, as a tick kept stays as it was given.
        if (was) all.set(a.id, { ...was, answer: a.answer.trim(), doneAt: was.doneAt ?? m.createdAt, doneBy: was.doneAt ? was.doneBy : (a.by ?? null), pending: true })
        break
      }
      case 'task.dismiss': {
        const a = m.args as CommandArgs<'task.dismiss'>
        const was = all.get(a.id)
        // Dismissed again is the same dismissal: when and by whom stay as they were (ADR 0292).
        const mark = (t: TaskView) => (a.dismissed ? { dismissedAt: t.dismissedAt ?? m.createdAt, dismissedBy: t.dismissedAt ? (t.dismissedBy ?? null) : (a.by ?? null) } : { dismissedAt: null, dismissedBy: null })
        if (was) all.set(a.id, { ...was, ...mark(was), title: saidOver(was, a.said), pending: true })
        else if (isAutoTaskId(a.id) && a.dismissed) {
          const t = blank(a.id, m.createdAt, a.by ?? null)
          all.set(a.id, { ...t, ...mark(t), title: a.said ?? '' })
        }
        break
      }
      case 'task.remove':
        all.delete((m.args as CommandArgs<'task.remove'>).id)
        break
    }
  }

  // Every order ends on the id, so two devices agree.
  const list = [...all.values()].sort((a, b) => a.madeAt.localeCompare(b.madeAt) || a.id.localeCompare(b.id))
  return {
    all: list,
    byId: (id) => all.get(id),
    ofThread: (threadId) => list.filter((t) => t.raised === 'question' && t.threadId === threadId),
    ofJob: (jobId) =>
      list.filter((t) => t.kind === 'hand' && t.jobId === jobId && !t.doneAt).sort((a, b) => (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || a.madeAt.localeCompare(b.madeAt) || a.id.localeCompare(b.id)),
  }
}
