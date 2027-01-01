import { z } from 'zod'

/**
 * How long tasks take (ADR 0288): an estimate in minutes on every row of the
 * to-do list, so a day's work can be added up and, in the planner, set
 * against the hours a person has.
 *
 * Most estimates are never typed. Each kind of work has a usual time, set
 * once under Admin; a kind that grows with the job (picking by its kit
 * lines, a round of tests by its items) is a time for each one. A task
 * takes its kind's usual time until someone says how long this one takes.
 */

export interface TimeKind {
  key: string
  /** What the kind is, as Admin lists it. */
  label: string
  /** The usual minutes, until the office sets its own. */
  minutes: number
  /** When the time is for each one of something: what one is, for "3 min a kit line". */
  each?: string
  /** The fewest minutes a row of this kind is ever said to take, however few it counts. */
  least?: number
}

export const TIME_KINDS = [
  { key: 'written', label: 'A task someone wrote', minutes: 15 },
  { key: 'question', label: 'A question to ask a client', minutes: 10 },
  { key: 'follow-up', label: 'A thing Claude raised to follow up', minutes: 10 },
  { key: 'step.quote', label: 'Send a quote', minutes: 45 },
  { key: 'step.confirmed', label: "Get the client's answer", minutes: 10 },
  { key: 'step.crew', label: 'Book the crew', minutes: 30 },
  { key: 'step.kit', label: 'Settle the kit and vans', minutes: 30 },
  { key: 'step.prep', label: 'Pick a job', minutes: 3, each: 'kit line', least: 15 },
  { key: 'step.back', label: 'Check a job back in', minutes: 2, each: 'kit line', least: 15 },
  { key: 'step.deprep', label: 'De-prep a job', minutes: 2, each: 'kit line', least: 15 },
  { key: 'short', label: 'Sort out kit short for a job', minutes: 20 },
  { key: 'fault', label: 'Fix or find an item', minutes: 30 },
  { key: 'test', label: 'Test kit', minutes: 5, each: 'item', least: 10 },
  { key: 'check', label: "Renew a vehicle's check", minutes: 30 },
  { key: 'van-fault', label: 'Sort out a fault on a vehicle', minutes: 30 },
  { key: 'van-papers', label: 'Check documents sent from a vehicle', minutes: 5, each: 'document' },
  { key: 'count', label: 'Count a place', minutes: 30 },
  { key: 'cert', label: "Get someone's new certificate", minutes: 10 },
  { key: 'answers', label: 'Check answers from crew', minutes: 3, each: 'answer', least: 5 },
  { key: 'calltime', label: 'Set call times for booked crew', minutes: 5 },
  { key: 'timesheets', label: 'Approve timesheets', minutes: 5, each: 'timesheet' },
  { key: 'leave', label: 'Decide leave requests', minutes: 5, each: 'request' },
  { key: 'applications', label: 'Read applications', minutes: 10, each: 'application' },
  { key: 'lapsed', label: 'Say what became of a job', minutes: 5 },
  { key: 'answered', label: "Put a job in step with the client's answer", minutes: 5 },
  { key: 'amend', label: 'Amend a quote after it went', minutes: 20 },
  { key: 'buy', label: 'Decide on or order something asked for', minutes: 15 },
  { key: 'hire', label: 'Order, confirm, book in or send back a sub-hire', minutes: 20 },
  { key: 'van', label: 'Find a driver or sort out a van booking', minutes: 10 },
  { key: 'drive', label: 'A van run for a job', minutes: 60 },
  { key: 'debrief', label: 'Say how a job went', minutes: 5 },
] as const satisfies readonly TimeKind[]

export type TimeKindKey = (typeof TIME_KINDS)[number]['key']
export const TIME_KIND_KEYS = TIME_KINDS.map((k) => k.key) as readonly TimeKindKey[]

/** A task is never said to take longer than this: two working days. */
export const MOST_TASK_MINUTES = 960

const minutes = z.number().int().min(1, 'A time is at least a minute.').max(MOST_TASK_MINUTES, 'A time is at most 16 hours.')
export const taskMinutes = minutes

/** The office's own usual times: only the kinds it changed. */
export const taskTimes = z.record(z.string(), minutes).refine((r) => Object.keys(r).every((k) => (TIME_KIND_KEYS as readonly string[]).includes(k)), 'That is not a kind of task.')
export type TaskTimes = Partial<Record<TimeKindKey, number>>

/** The usual time for a kind, as the office set it or as it came. */
export function usualMinutes(times: TaskTimes | undefined, key: TimeKindKey): number {
  return times?.[key] ?? TIME_KINDS.find((k) => k.key === key)!.minutes
}

/** A row's estimate from its kind: the usual time, for each one where the kind grows with the work. */
export function kindMinutes(times: TaskTimes | undefined, key: TimeKindKey, count = 1): number {
  const kind: TimeKind = TIME_KINDS.find((k) => k.key === key)!
  const usual = usualMinutes(times, key)
  if (!kind.each) return usual
  return Math.min(MOST_TASK_MINUTES, Math.max(kind.least ?? usual, usual * Math.max(1, count)))
}

/**
 * The working day tasks are planned against (ADR 0289): the hours a member of staff has for the list on a weekday, the
 * same for everyone until the office says otherwise of someone. A person with none takes no tasks in the planner's sums.
 */
export const USUAL_DAY_MINUTES = 480
export const dayMinutes = z.number().int().min(0).max(MOST_TASK_MINUTES)
export const workDay = z.object({
  /** The usual day, in minutes. */
  minutes: dayMinutes,
  /** The people whose day differs, by their id. */
  people: z.record(z.string().min(1).max(64), dayMinutes).refine((r) => Object.keys(r).length <= 500, 'Too many people.'),
})
export type WorkDay = z.infer<typeof workDay>
export const USUAL_WORK_DAY: WorkDay = { minutes: USUAL_DAY_MINUTES, people: {} }
/** The minutes someone has on a working day. */
export const dayMinutesOf = (day: WorkDay | undefined, personId: string): number => day?.people[personId] ?? day?.minutes ?? USUAL_DAY_MINUTES
export const DAY_CHOICES = [0, 120, 240, 360, 450, 480, 540, 600] as const

/** "45 min", "1 h", "2 h 30 min": minutes as the list and the planner say them. */
export function minutesWords(m: number): string {
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const rest = m % 60
  return rest ? `${h} h ${rest} min` : `${h} h`
}

/** The times offered when someone says how long a task takes. */
export const TIME_CHOICES = [5, 10, 15, 30, 45, 60, 90, 120, 180, 240, 480] as const

/** "a kit line", "an answer": what one of a growing kind is, with its article. */
export const eachWords = (each: string) => `${/^[aeiou]/i.test(each) ? 'an' : 'a'} ${each}`
