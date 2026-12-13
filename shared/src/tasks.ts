import { z } from 'zod'
import { day } from './day.ts'
import { needed, text } from './plain.ts'

/**
 * Tasks on the shared to-do list (ADR 0286). The list on Home › To do is
 * mostly worked out on each device from what the app already knows: a job's
 * own tasks, kit to test, repairs open, a van's checks running out. Those
 * close themselves when the work is recorded, so nothing about them is kept
 * here until someone gives one to a person or marks it to do first.
 *
 * What is kept is of two kinds. A task someone wrote ('hand'): its words,
 * the job it's about, the day it's wanted by, who has it, and its tick. And
 * what was said about a worked-out task ('auto'): who has it and whether to
 * do it first, under the id the devices work out for it, such as
 * `fault.<id>` or `test.pat.<product>.<month>`. A job's own task
 * (`step.<job>.<task>`) keeps only the mark here: who has it is the job's
 * to say (ADR 0073).
 *
 * Nothing here contacts anyone: a task given to someone is on their list
 * the next time they look.
 */

export const TASK_TITLE_LENGTH = 200
export const TASK_NOTE_LENGTH = 2000
/** A worked-out task's id carries what it's about, so it's longer than a record's own. */
export const TASK_ID_LENGTH = 160

export const TASK_KINDS = ['hand', 'auto'] as const
export type TaskKind = (typeof TASK_KINDS)[number]

/**
 * What a worked-out task can be about, the first part of its id. The server takes a name or a mark only for an id of one
 * of these, so a stray id can't leave a row nobody can see.
 */
export const AUTO_TASKS = ['step', 'answers', 'timesheets', 'leave', 'applications', 'cert', 'short', 'fault', 'test', 'check', 'count', 'lapsed', 'answered'] as const
export type AutoTask = (typeof AUTO_TASKS)[number]
const AUTO_ID = new RegExp(`^(${AUTO_TASKS.join('|')})(\\.[A-Za-z0-9_:-]+)*$`)
export const isAutoTaskId = (id: string) => AUTO_ID.test(id)

export interface Task {
  id: string
  kind: TaskKind
  /** What to do, as someone wrote it; '' on a worked-out task, whose words the device works out. */
  title: string
  note: string
  /** The job it's about, if any. */
  jobId: string | null
  /** Who has it; null while nobody does. */
  ownerId: string | null
  /** The day it's wanted by, if one was set. */
  dueOn: string | null
  /** Marked to do first by whoever plans the work. */
  first: boolean
  doneAt: string | null
  doneBy: string | null
  /** Who wrote it, or first said something about it; null with sign-in off. */
  madeBy: string | null
  madeAt: string
}

export interface TaskEntities {
  task: Task
}
export const TASK_ENTITY_NAMES = ['task'] as const

const id = z.string().min(1).max(TASK_ID_LENGTH)
const person = z.string().min(1).max(64)

export const taskCommandSchemas = {
  /** A task someone writes, new or changed in full. Who made it is kept as first written. */
  'task.save': z.object({
    id: z.string().min(1).max(64),
    title: needed(TASK_TITLE_LENGTH, 'What to do', 'What to do'),
    note: text(TASK_NOTE_LENGTH, 'The note'),
    jobId: z.string().min(1).max(64).nullable(),
    ownerId: person.nullable(),
    dueOn: day.nullable(),
    /** Who is writing it, as the device knows them: the server goes by who is signed in. */
    by: person.nullable().optional(),
  }),
  /** Gives a task to someone, or to nobody. For a worked-out task this is the first thing kept about it. */
  'task.give': z.object({ id, ownerId: person.nullable(), by: person.nullable().optional() }),
  /** Marks a task to do first, or takes the mark off. */
  'task.first': z.object({ id, first: z.boolean(), by: person.nullable().optional() }),
  /** Ticks a written task done, or not done again. */
  'task.done': z.object({ id: z.string().min(1).max(64), done: z.boolean(), by: person.nullable().optional() }),
  /** Takes a written task away. */
  'task.remove': z.object({ id: z.string().min(1).max(64) }),
} as const

/** The refusals, worded once for the server and the device. */
export const TASK_NOT_YOURS = "Staff crew can change only a task that is theirs, or take one nobody has. Ask the office or a head of department."
export const TASK_FIRST_NOT_YOURS = 'The office, the heads and the directors say what is done first.'
export const TASK_GONE = 'That task is no longer on the list.'
export const TASK_ON_ITS_JOB = "A job's own task is given to someone on the job, so the job and the list say the same."
export const TASK_WORKED_OUT = "The app closes that one itself when the work is recorded, so it can't be ticked or changed by hand."
