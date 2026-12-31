import { z } from 'zod'
import { day, irishToday } from './day.ts'
import { TODO_WHERE } from './assistant.ts'
import { needed, text } from './plain.ts'
import { taskMinutes } from './task-times.ts'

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
 * Claude raises written tasks too (ADR 0287): each thing it would ask a
 * client after reading their email, and each morning's few things to
 * follow up. They are written tasks in every way, given and ticked like
 * any other, and say what raised them. A question has an answer: what the
 * client said, written by whoever asked, kept with the job and read by
 * Claude the next time mail comes on the thread.
 *
 * Whoever shares the work out plans it (ADR 0289): a task is put on a
 * person's day, which is kept here as the day it's planned for. The day
 * it's wanted by stays what it was: the plan is when someone means to do
 * it, and a planned day gone by with the task still open puts it back to
 * be planned again.
 *
 * A freelancer booked for a warehouse day can be given tasks for it
 * (ADR 0290). They see them on their own link and press Done: a written
 * task is ticked; one the app works out is marked as said done, for staff
 * to record, since the app closes those itself.
 *
 * A written task can come round again (ADR 0291): every day, week, two
 * weeks or month. Ticked, it isn't done for good: its day moves on to the
 * next time after the day it was ticked, and it's off the plan, to be
 * planned again. The day it was last done is kept, with the day it was
 * wanted by then, so the tick can be undone.
 *
 * A task that doesn't need doing is dismissed (ADR 0292), by the office or
 * a director: it's off everyone's list, the plan and the counts, and is
 * kept, so it can be brought back. For a worked-out task that is one more
 * thing kept under its id, and it holds for that one time: the next test
 * round or the next certificate is a new task. A job's own task dismissed
 * is off the list only; the job still shows it.
 *
 * Nothing here contacts anyone outside the app: a task given to someone is
 * on their list the next time they look, and in their bell.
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
export const AUTO_TASKS = ['step', 'answers', 'timesheets', 'leave', 'applications', 'cert', 'short', 'fault', 'test', 'check', 'count', 'lapsed', 'answered', 'buy', 'hire', 'van', 'debrief', 'amend', 'moved', 'calltime'] as const
export type AutoTask = (typeof AUTO_TASKS)[number]
const AUTO_ID = new RegExp(`^(${AUTO_TASKS.join('|')})(\\.[A-Za-z0-9_:-]+)*$`)
export const isAutoTaskId = (id: string) => AUTO_ID.test(id)

/** A record's id as a part of a worked-out task's id, which takes letters, digits, `_`, `:` and `-`. */
export const taskIdPart = (id: string) => id.replace(/[^A-Za-z0-9_:-]/g, '-')

/**
 * Where a worked-out task's id says which job or person it's about: the place of that part after its name, by the kind of
 * task (sync/todo.ts makes them: `lapsed.<job>`, `cert.<person>.<what>.<day>`, `debrief.<job>.<person>`). A task to hire
 * kit in says its order once there is one, and its job until then.
 */
const TASK_ABOUT: Record<'job' | 'person', Partial<Record<AutoTask, number>>> = {
  job: { step: 1, lapsed: 1, answered: 1, amend: 1, moved: 1, short: 1, hire: 1, debrief: 1, calltime: 1 },
  person: { cert: 1, debrief: 2 },
}

/**
 * The same worked-out task about another job or person, for when two of them become one (ADR 0305): `lapsed.dup` is
 * `lapsed.gala` once Dup is part of Gala. Undefined for a task that isn't about `from`.
 */
export function taskIdFor(taskId: string, about: 'job' | 'person', from: string, to: string): string | undefined {
  const parts = taskId.split('.')
  const at = TASK_ABOUT[about][parts[0] as AutoTask]
  if (at === undefined || parts[at] !== taskIdPart(from)) return undefined
  return parts.map((p, i) => (i === at ? taskIdPart(to) : p)).join('.')
}

/** What Claude raised a task as: a question for a client from their email, or a thing to follow up from the morning's look. */
export const TASK_RAISED = ['question', 'follow-up'] as const
export type TaskRaised = (typeof TASK_RAISED)[number]
/** A question is as long as Claude may write one (assistant.ts). */
export const TASK_QUESTION_LENGTH = 300
export const TASK_ANSWER_LENGTH = 2000

/** How often a written task comes round again (ADR 0291). */
export const TASK_REPEATS = ['day', 'week', 'fortnight', 'month'] as const
export type TaskRepeat = (typeof TASK_REPEATS)[number]
export const TASK_REPEAT_LABELS: Record<TaskRepeat, string> = { day: 'Every day', week: 'Every week', fortnight: 'Every two weeks', month: 'Every month' }

const plusDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
/** The same day of the next month, or that month's last day when it has no such day. */
function plusMonth(d: string): string {
  const [y, m, dd] = d.split('-').map(Number) as [number, number, number]
  const year = m === 12 ? y + 1 : y
  const month = m === 12 ? 1 : m + 1
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(dd, last)).padStart(2, '0')}`
}
const stepOn = (d: string, repeat: TaskRepeat) => (repeat === 'month' ? plusMonth(d) : plusDays(d, repeat === 'day' ? 1 : repeat === 'week' ? 7 : 14))

/**
 * The next day a repeating task is wanted, ticked on `on`: its rhythm carried on from the day it was wanted, to the first
 * day after the tick. So a weekly task wanted Monday and ticked late on Wednesday is next wanted the Monday after; with
 * no day of its own, it counts from the day it was ticked.
 */
export function nextRepeat(dueOn: string | null, repeat: TaskRepeat, on: string): string {
  let d = dueOn ?? on
  // A task left for years isn't walked a day at a time.
  for (let i = 0; i < 400; i++) {
    d = stepOn(d, repeat)
    if (d > on) return d
  }
  return stepOn(on, repeat)
}

/** The day a tick is of: the day the device said, or the day in Ireland when the change was made. */
export const tickDay = (on: string | undefined, at: string | Date) => on ?? irishToday(typeof at === 'string' ? new Date(at) : at)

export interface Task {
  id: string
  kind: TaskKind
  /** What Claude raised it as; null for a task a person wrote and for a worked-out one. Absent on a copy from before ADR 0287. */
  raised?: TaskRaised | null
  /** The email thread a question came from, so the job's page shows it with what Claude read there. */
  threadId?: string | null
  /** The part of the job a thing to follow up opens: its quote, crew or kit. */
  opens?: (typeof TODO_WHERE)[number] | null
  /** A question's answer, as someone wrote it; '' until there is one. */
  answer?: string
  /** How long this one takes, in minutes, when someone said (ADR 0288); otherwise its kind's usual time. */
  minutes?: number | null
  /** What to do, as someone wrote it; '' on a worked-out task, whose words the device works out. */
  title: string
  note: string
  /** The job it's about, if any. */
  jobId: string | null
  /** Who has it; null while nobody does. */
  ownerId: string | null
  /** The day it's wanted by, if one was set. */
  dueOn: string | null
  /** The day someone means to do it, when it's been planned (ADR 0289). Absent on a copy from before then. */
  planOn?: string | null
  /** How often it comes round again (ADR 0291); null or absent for a task done once. */
  repeat?: TaskRepeat | null
  /** A repeating task's last tick: the day it was done, and the day it was wanted by then, which undoing the tick puts back. */
  lastDoneOn?: string | null
  lastDueOn?: string | null
  /** Marked to do first by whoever plans the work. */
  first: boolean
  doneAt: string | null
  doneBy: string | null
  /** When it was dismissed as not needing doing (ADR 0292), and by whom; null or absent while it's on the list. */
  dismissedAt?: string | null
  dismissedBy?: string | null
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
/**
 * What a worked-out task was called on the device that gave or planned it ("Fix 2 × SM58"), kept so the bell can say
 * what is someone's now: the server can't work the words out. Never kept over a written task's own words.
 */
const said = z.string().trim().max(TASK_QUESTION_LENGTH)

export const taskCommandSchemas = {
  /** A task someone writes, new or changed in full. Who made it is kept as first written. */
  'task.save': z.object({
    id: z.string().min(1).max(64),
    title: needed(TASK_TITLE_LENGTH, 'What to do', 'What to do'),
    note: text(TASK_NOTE_LENGTH, 'The note'),
    jobId: z.string().min(1).max(64).nullable(),
    ownerId: person.nullable(),
    dueOn: day.nullable(),
    /** How long it takes, if the writer said (ADR 0288). Left out by an older version of the app, which changes nothing. */
    minutes: taskMinutes.nullable().optional(),
    /** How often it comes round again (ADR 0291). Left out by an older version of the app, which changes nothing. */
    repeat: z.enum(TASK_REPEATS).nullable().optional(),
    /** Who is writing it, as the device knows them: the server goes by who is signed in. */
    by: person.nullable().optional(),
  }),
  /** Gives a task to someone, or to nobody. For a worked-out task this is the first thing kept about it. */
  'task.give': z.object({ id, ownerId: person.nullable(), said: said.optional(), by: person.nullable().optional() }),
  /**
   * Puts a task on a day, or takes it off the plan (ADR 0289). With `ownerId` it's given to that person in the same
   * change, as the planner does when a task is put on someone's day; a job's own task is given on its job, so it never
   * carries one.
   */
  'task.plan': z.object({ id, planOn: day.nullable(), ownerId: person.nullable().optional(), said: said.optional(), by: person.nullable().optional() }),
  /** Marks a task to do first, or takes the mark off. */
  'task.first': z.object({ id, first: z.boolean(), by: person.nullable().optional() }),
  /** Says how long a task takes, or goes back to its kind's usual time (ADR 0288). For a worked-out task it can be the first thing kept. */
  'task.time': z.object({ id, minutes: taskMinutes.nullable(), by: person.nullable().optional() }),
  /**
   * Ticks a written task done, or not done again. A repeating one (ADR 0291) moves on to its next day instead, counted from
   * `on`, the day on the device that ticked it; not done again puts its last tick back.
   */
  'task.done': z.object({ id: z.string().min(1).max(64), done: z.boolean(), on: day.optional(), by: person.nullable().optional() }),
  /**
   * Dismisses a task that doesn't need doing, or brings it back (ADR 0292): the office and the directors. For a worked-out
   * task it can be the first thing kept, with what it was called.
   */
  'task.dismiss': z.object({ id, dismissed: z.boolean(), said: said.optional(), by: person.nullable().optional() }),
  /** Takes a written task away. */
  'task.remove': z.object({ id: z.string().min(1).max(64) }),
  /** A task Claude raises (ADR 0287). Raised again under the same id, nothing changes: what people did to it since stands. */
  'task.raise': z.object({
    id: z.string().min(1).max(64),
    raised: z.enum(TASK_RAISED),
    title: needed(TASK_QUESTION_LENGTH, 'What to do', 'What to do'),
    note: text(TASK_NOTE_LENGTH, 'The note'),
    jobId: z.string().min(1).max(64).nullable(),
    threadId: z.string().min(1).max(200).nullable(),
    opens: z.enum(TODO_WHERE).nullable(),
    dueOn: day.nullable(),
    /** Who it's for from the start: whoever has the job's quote, for a client's question (ADR 0349). Left out, nobody has it. */
    ownerId: person.nullable().optional(),
  }),
  /** The answer to a question Claude raised: kept on it, and the question is ticked. Said again, the answer is changed. */
  'task.answer': z.object({ id: z.string().min(1).max(64), answer: needed(TASK_ANSWER_LENGTH, 'The answer', 'The answer'), by: person.nullable().optional() }),
} as const

/** The refusals, worded once for the server and the device. */
export const TASK_NOT_YOURS = "Staff crew can change only a task that is theirs, or take one nobody has. Ask the office or a head of department."
export const TASK_FIRST_NOT_YOURS = 'The office, the heads and the directors say what is done first.'
export const TASK_DISMISS_NOT_YOURS = "The office and the directors say when a task doesn't need doing. Ask one of them."
/** Who may dismiss a task and bring one back (ADR 0292): the office and the directors, and anyone while roles are off. */
export const dismissesTasks = (role: string | undefined) => !role || role === 'director' || role === 'office'
export const TASK_PLAN_NOT_YOURS = 'Staff crew plan only their own tasks. Ask the office or a head of department.'
/** A freelancer takes tasks only on a day they're booked in the warehouse (ADR 0290). */
export const taskFreelancerRefusal = (name: string, day: string | null) =>
  day ? `${name} is a freelancer, and isn't booked in the warehouse that day. Put it on a day they're booked for a warehouse day.` : `${name} is a freelancer with no warehouse day coming up. Tasks go to freelancers on the days they're booked in the warehouse.`
export const TASK_LINK_NOT_YOURS = "That task isn't one of yours."
export const TASK_GONE = 'That task is no longer on the list.'
export const TASK_ON_ITS_JOB = "A job's own task is given to someone on the job, so the job and the list say the same."
export const TASK_WORKED_OUT = "The app closes that one itself when the work is recorded, so it can't be ticked or changed by hand."
export const TASK_CLAUDES = 'Only Claude raises a task as its own. Write one with Add a task.'
export const TASK_NO_ANSWER = 'Only a question Claude raised from an email takes an answer. Put anything else in the task’s note.'
