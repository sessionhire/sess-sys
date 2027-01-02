import { callTimeOn } from '../call-times.ts'
import { CERTIFICATE_WORDS } from '../crew-certificates.ts'
import { dayLabel, HOLDING } from '../crew.ts'
import { debriefAsked } from '../debriefs.ts'
import { INSPECTION_NAMES, type InspectionKind } from '../inspections.ts'
import { kitDaysOf, STOPPED } from '../jobs.ts'
import { changeAsks } from '../quotes.ts'
import { MISSING_DECIDE_DAYS, worthToReplace } from '../faults.ts'
import { irishToday } from '../day.ts'
import { canApproveLeave } from '../leave.ts'
import type { Ability } from '../roles.ts'
import type { JobStep } from '../steps.ts'
import { plural } from '../stock.ts'
import { checkLabel } from '../vehicles.ts'
import { toCheck } from '../vehicle-papers.ts'
import type { View } from './client-types.ts'
import type { PersonView } from './crew-view.ts'
import type { JobView } from './jobs-view.ts'
import { movedLines } from './money-view.ts'
import { addDays, mondayOf } from './plan.ts'
import { standing, STANDING_HEADINGS } from './standing.ts'
import type { StepView } from './steps-view.ts'
import type { TaskView } from './tasks-view.ts'
import { todoHref } from '../assistant.ts'
import { taskIdPart, type TaskRaised } from '../tasks.ts'
import { kindMinutes, minutesWords, type TimeKindKey } from '../task-times.ts'
import { subhireRows } from './subhire-view.ts'

/**
 * The shared to-do list (ADR 0286): everything the app knows wants doing,
 * as one list in the order it's needed. Worked out on each device from its
 * own copy, as Home's counts are (standing.ts), so the two can't disagree
 * and the list holds with no signal.
 *
 * A row comes from one of three places. A job's own task (ADR 0073), with
 * the owner and due day it already has. Something the app can see for
 * itself: kit short, a repair open, tests falling due, a van's check
 * running out, answers and approvals waiting. Or a task someone wrote, or
 * Claude raised from the office's email and its morning look (ADR 0287).
 * The first two close themselves when the work is recorded; only a written
 * task is ticked.
 *
 * Every row has a needed-by day and says why: the earliest of the day set
 * by hand, a day worked back from its job, and the day a test or
 * certificate runs out. The list is cut into Late, Today, Tomorrow, This
 * week, Later and Whenever, and inside each: marked to do first, then what
 * stops kit or a job going out, then the sooner day, then confirmed jobs
 * before pencilled ones.
 */

export const TODO_BANDS = ['late', 'today', 'tomorrow', 'week', 'later', 'whenever'] as const
export type TodoBand = (typeof TODO_BANDS)[number]
export const TODO_BAND_LABELS: Record<TodoBand, string> = { late: 'Late', today: 'Today', tomorrow: 'Tomorrow', week: 'This week', later: 'Later', whenever: 'Whenever' }

/** What a row is about, for the list's filter. */
export const TODO_ABOUT = ['jobs', 'crew', 'warehouse', 'tests', 'vans', 'buying', 'written', 'claude'] as const
export type TodoAbout = (typeof TODO_ABOUT)[number]
export const TODO_ABOUT_LABELS: Record<TodoAbout, string> = {
  jobs: 'Jobs and quotes',
  crew: 'Crew',
  warehouse: 'Warehouse',
  tests: 'Tests and certificates',
  vans: 'Vehicles',
  buying: 'Buying and hiring in',
  written: 'Written by someone',
  claude: 'Raised by Claude',
}

export interface TodoRow {
  id: string
  /** A written task, a job's own task, or one the app works out. */
  from: 'hand' | 'step' | 'auto'
  about: TodoAbout
  /** What to do, starting with a verb. */
  title: string
  /** The line under it: the job, how far along, or what it is. */
  line: string
  /** Why it's where it is in the list: "Leaves Thu 17 Dec". */
  why: string
  /** Late or stopping work, wanting attention soon, or neither. */
  tone: 'bad' | 'warn' | undefined
  neededBy: string | null
  /** The day it's planned for (ADR 0289), while that day hasn't gone by; a plan gone by is `planLapsed`, to be planned again. */
  planOn: string | null
  planLapsed: string | null
  band: TodoBand
  /** Where the work is done, and the part of that screen to land on. */
  href: string
  part?: string
  job: JobView | undefined
  ownerId: string | null
  owner: PersonView | undefined
  /** Marked to do first. */
  first: boolean
  /** It keeps kit or a job from going out. */
  stops: boolean
  /** A written task ticked, still shown for a moment. */
  done: boolean
  /**
   * Whoever has a worked-out row said from their own link that it's done (ADR 0290): a freelancer in for a warehouse day,
   * who can't record the work in the app. The row stays until staff record it.
   */
  saidDone: { by: PersonView | undefined; at: string } | undefined
  /** What Claude raised it as (ADR 0287): a question takes an answer. */
  raised: TaskRaised | undefined
  /** How long it's reckoned to take, in minutes (ADR 0288): what someone said of this one, or its kind's usual time. */
  minutes: number
  /** Someone said how long this one takes. */
  minutesSet: boolean
  /** The kind whose usual time it takes otherwise, and what that comes to for this row. */
  timeKind: TimeKindKey
  usualMinutes: number
  /** The kept task behind it: a written one, or what was said about a worked-out one. */
  task: TaskView | undefined
  /** A job's own task: which, for giving it to someone. */
  step: { projectId: string; step: JobStep } | undefined
  pending: boolean
}

/** Which part of the list a needed-by day falls in. A week ends on its Sunday. */
export function todoBand(neededBy: string | null, today: string): TodoBand {
  if (neededBy === null) return 'whenever'
  if (neededBy < today) return 'late'
  if (neededBy === today) return 'today'
  if (neededBy === addDays(today, 1)) return 'tomorrow'
  return neededBy <= addDays(mondayOf(today), 6) ? 'week' : 'later'
}

/** "2 days late", "today", "by Thu 17 Dec": a needed-by day said against today. */
export function neededWords(neededBy: string | null, today: string): string {
  if (neededBy === null) return ''
  if (neededBy < today) {
    const days = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${neededBy}T12:00:00Z`)) / 86_400_000)
    return `${plural(days, 'day')} late`
  }
  if (neededBy === today) return 'today'
  if (neededBy === addDays(today, 1)) return 'tomorrow'
  return `by ${dayLabel(neededBy, today)}`
}

/** A job's own tasks as things to do, in a verb's words; the show itself isn't one. */
const STEP_TITLES: Record<Exclude<JobStep, 'show'>, (job: string) => string> = {
  quote: (j) => `Send the quote for ${j}`,
  confirmed: (j) => `Get the client's answer on ${j}`,
  crew: (j) => `Book the crew for ${j}`,
  kit: (j) => `Settle the kit and vans for ${j}`,
  prep: (j) => `Pick ${j}`,
  back: (j) => `Check ${j} back in`,
  deprep: (j) => `De-prep ${j}`,
}

/** The day a job's task is needed by when none was set: worked back from the job's days. */
function stepNeededBy(step: StepView, job: JobView, prepDays: number): string | null {
  if (step.dueOn) return step.dueOn
  const span = job.span
  if (!span) return null
  switch (step.key) {
    case 'quote':
    case 'confirmed':
      return addDays(span.start, -14)
    case 'crew':
    case 'kit':
      return addDays(span.start, -7)
    case 'prep':
      return addDays(span.start, -Math.max(1, prepDays))
    case 'back':
      return addDays(span.end, 1)
    case 'deprep':
      return addDays(span.end, 2)
    default:
      return null
  }
}

const STEP_ABOUT: Record<JobStep, TodoAbout> = { quote: 'jobs', confirmed: 'jobs', crew: 'crew', kit: 'jobs', prep: 'warehouse', show: 'jobs', back: 'warehouse', deprep: 'warehouse' }

/** "Starts Thu 17 Dec", "Started Mon 14 Dec", "Ended Fri 11 Dec": where a job is against today. */
function jobWhen(job: JobView, today: string): string {
  const span = job.span
  if (!span) return 'No dates yet'
  if (span.start > today) return `Starts ${dayLabel(span.start, today)}`
  if (span.end >= today) return span.start === today ? 'Starts today' : `On now, until ${dayLabel(span.end, today)}`
  return `Ended ${dayLabel(span.end, today)}`
}

export interface TodoFor {
  /** Who is looking: their own leave request is another approver's to decide. */
  me?: Pick<PersonView, 'id' | 'kind' | 'archived' | 'approvesLeave'>
  /** What this person can change (ADR 0034): a row is only offered to someone who can do it. */
  can: (ability: Ability) => boolean
  /** The dismissed ones instead (ADR 0292): the rows taken off the list as not needing doing, for whoever can bring one back. */
  dismissed?: boolean
}

/** A written task ticked stays on the list this long, so a slip can be undone where it was made. */
export const TODO_DONE_SHOWN_MS = 6_000

/**
 * Every row, in order. `now` is only for a written task just ticked, which stays a moment; rows the app works out go as
 * soon as the work is recorded.
 */
export function todoRows(view: View, today: string, { me, can, dismissed = false }: TodoFor, now = Date.now()): TodoRow[] {
  const people = new Map(view.crew.people.map((p) => [p.id, p]))
  const jobs = new Map(view.jobs.jobs.map((j) => [j.id, j]))
  const rows: TodoRow[] = []

  const times = view.office.taskTimes
  type Draft = Pick<TodoRow, 'id' | 'from' | 'about' | 'title' | 'line' | 'href'> & { time: TimeKindKey; count?: number } & Partial<Pick<TodoRow, 'part' | 'job' | 'neededBy' | 'stops' | 'step' | 'done' | 'ownerId' | 'first' | 'task' | 'pending'>> & { why?: string }
  const add = (d: Draft) => {
    // What was said about a worked-out task: who has it, and whether to do it first.
    const kept = d.task ?? (d.from !== 'hand' ? view.tasks.byId(d.id) : undefined)
    // One dismissed as not needing doing (ADR 0292) is off the list, the plan and the counts; asked for, they are the only rows.
    if (!!kept?.dismissedAt !== dismissed) return
    const ownerId = d.ownerId !== undefined ? d.ownerId : (kept?.ownerId ?? null)
    const first = d.first ?? kept?.first ?? false
    let neededBy = d.neededBy ?? null
    // To do first with no day, or a later one, is wanted today.
    if (first && !d.done && (neededBy === null || neededBy > today)) neededBy = today
    // The plan (ADR 0289): the day someone means to do it. It brings a row forward to its day, never past the day it's needed.
    const planned = !d.done && kept?.planOn ? kept.planOn : null
    const planOn = planned && planned >= today ? planned : null
    const band = todoBand(planOn && (neededBy === null || planOn < neededBy) ? planOn : neededBy, today)
    const stops = d.stops ?? false
    const said = [d.why, neededBy !== null && neededBy < today ? neededWords(neededBy, today) : ''].filter(Boolean).join(' · ')
    const usual = kindMinutes(times, d.time, d.count)
    rows.push({
      id: d.id,
      from: d.from,
      about: d.about,
      title: d.title,
      line: d.line,
      why: said,
      tone: d.done ? undefined : (neededBy !== null && neededBy < today) || stops ? 'bad' : band === 'today' || band === 'tomorrow' ? 'warn' : undefined,
      neededBy,
      planOn,
      planLapsed: planned && planned < today ? planned : null,
      band,
      href: d.href,
      part: d.part,
      job: d.job,
      ownerId,
      owner: ownerId ? people.get(ownerId) : undefined,
      first,
      stops,
      done: d.done ?? false,
      saidDone: d.from !== 'hand' && kept?.doneAt ? { by: kept.doneBy ? people.get(kept.doneBy) : undefined, at: kept.doneAt } : undefined,
      raised: d.from === 'hand' ? (kept?.raised ?? undefined) : undefined,
      minutes: kept?.minutes ?? usual,
      minutesSet: kept?.minutes != null,
      timeKind: d.time,
      usualMinutes: usual,
      task: kept,
      step: d.step,
      pending: d.pending ?? kept?.pending ?? false,
    })
  }

  // Written tasks: open, or ticked a moment ago.
  for (const t of view.tasks.all) {
    if (t.kind !== 'hand') continue
    if (t.doneAt && now - Date.parse(t.doneAt) > TODO_DONE_SHOWN_MS) continue
    const job = t.jobId ? jobs.get(t.jobId) : undefined
    const by = t.madeBy && t.madeBy !== t.ownerId ? people.get(t.madeBy) : undefined
    // Claude's (ADR 0287): a question says whose email it's from; a thing to follow up says why in Claude's own sentence.
    const line = t.raised === 'question' ? [job?.name, 'Claude asks, from their email'].filter(Boolean).join(' · ') : t.raised === 'follow-up' ? [job?.name, t.note].filter(Boolean).join(' · ') : [job?.name, by ? `from ${by.knownAs?.trim() || by.name}` : ''].filter(Boolean).join(' · ')
    add({
      id: t.id,
      from: 'hand',
      about: t.raised ? 'claude' : 'written',
      time: t.raised ?? 'written',
      title: t.title,
      line,
      why: t.dueOn ? `Wanted ${t.dueOn === today ? 'today' : dayLabel(t.dueOn, today)}` : job?.span && job.span.start >= today ? jobWhen(job, today) : '',
      href: t.raised && job ? todoHref({ jobId: job.id, where: t.opens ?? 'job' }) : job ? `#jobs/${encodeURIComponent(job.id)}` : '',
      job,
      neededBy: t.dueOn ?? (job?.span && !STOPPED.includes(job.status) && job.span.start >= today ? addDays(job.span.start, -1) : null),
      ownerId: t.ownerId,
      first: t.first,
      done: !!t.doneAt,
      task: t,
      pending: t.pending,
    })
  }

  // Each job's own tasks: the one it's at, any left open behind it, and any other already given to someone or a day.
  for (const job of view.jobs.jobs) {
    const s = view.steps.of(job.id)
    if (!s || s.stopped || s.finished || s.lapsed) continue
    const now_ = new Set([...(s.current ? [s.current.key] : []), ...s.behind.map((b) => b.key)])
    for (const step of s.steps) {
      if (step.key === 'show' || step.done || step.skipped) continue
      if (!now_.has(step.key) && !step.ownerId && !step.dueOn) continue
      const neededBy = stepNeededBy(step, job, kitDaysOf(job).prep)
      add({
        id: `step.${job.id}.${step.key}`,
        from: 'step',
        about: STEP_ABOUT[step.key],
        time: `step.${step.key}`,
        // Picking, checking in and de-prep grow with the job's kit.
        count: view.kit.byJob.get(job.id)?.length ?? 0,
        title: STEP_TITLES[step.key](job.name),
        line: step.hint ?? step.line,
        why: jobWhen(job, today),
        href: `#jobs/${encodeURIComponent(job.id)}/task/${step.key}`,
        job,
        neededBy,
        // Kit that leaves tomorrow or sooner and isn't picked keeps the job from going out.
        stops: step.key === 'prep' && !!job.span && job.status === 'confirmed' && job.span.start <= addDays(today, 1),
        ownerId: step.ownerId,
        step: { projectId: job.id, step: step.key },
        pending: step.pending,
      })
    }
  }

  const lists = standing(view, today, { me })
  const one = (id: string, about: TodoAbout, n: number, title: string, href: string, part: string | undefined, neededBy: string | null) => {
    if (n > 0) add({ id, from: 'auto', about, time: id as TimeKindKey, count: n, title, line: '', href, part, neededBy })
  }

  if (can('crew')) {
    const answers = lists.answers.length + lists.late.length
    one('answers', 'crew', answers, `Check ${plural(answers, 'answer')} from crew`, '#crew', STANDING_HEADINGS.answers, today)
    // Booked for today or tomorrow with no call time on the role (ADR 0344): they can't be told when to be there. One row a job.
    const noTime = new Map<string, { job: JobView | undefined; name: string; roles: Set<string>; day: string }>()
    for (const d of [today, addDays(today, 1)])
      for (const c of view.crew.calls) {
        const job = c.projectId ? jobs.get(c.projectId) : undefined
        if (c.status !== 'open' || callTimeOn(c, d) || (job && STOPPED.includes(job.status)) || !c.offers.some((o) => o.status === 'confirmed' && o.days.includes(d))) continue
        const key = c.projectId ?? c.id
        const row = noTime.get(key) ?? { job, name: c.project, roles: new Set<string>(), day: d }
        row.roles.add(c.role)
        noTime.set(key, row)
      }
    for (const [projectId, r] of noTime)
      add({
        id: `calltime.${taskIdPart(projectId)}`,
        time: 'calltime',
        from: 'auto',
        about: 'crew',
        title: `Set the call time for ${r.name}`,
        line: [...r.roles].join(', '),
        why: `Crew booked ${r.day === today ? 'today' : 'tomorrow'} with no call time`,
        href: r.job ? `#jobs/${encodeURIComponent(r.job.id)}/crew` : '#crew',
        job: r.job,
        neededBy: today,
      })
    if (view.office.useTimesheets) one('timesheets', 'crew', lists.timesheets.length, `Approve ${plural(lists.timesheets.length, 'timesheet')}`, '#crew/timesheets', STANDING_HEADINGS.timesheets, today)
    one('applications', 'crew', lists.applications.length, `Read ${plural(lists.applications.length, 'application')}`, '#crew/applications', STANDING_HEADINGS.applications, null)
    for (const r of lists.certificates) {
      // "a new manual handling certificate", "a new Safe Pass": the thing itself, never the bare kind ("a new manual handling").
      const what = r.what === 'certificate' ? CERTIFICATE_WORDS[r.kind] : r.document.title
      add({
        id: `cert.${r.person.id}.${r.what === 'certificate' ? r.kind : r.document.id}.${r.expires}`,
        time: 'cert',
        from: 'auto',
        about: 'tests',
        title: `Get a new ${what} from ${r.person.name}`,
        line: '',
        why: `${r.ranOut ? 'Ran out' : 'Runs out'} ${dayLabel(r.expires, today)}`,
        href: `#crew/person/${encodeURIComponent(r.person.id)}`,
        neededBy: r.expires,
      })
    }
  }
  if (canApproveLeave(me as Parameters<typeof canApproveLeave>[0])) one('leave', 'crew', lists.leave.length, `Decide ${plural(lists.leave.length, 'leave request')}`, '#crew/leave', STANDING_HEADINGS.leave, today)

  if (can('jobs')) {
    for (const s of lists['no-answer'])
      add({
        id: `lapsed.${s.job.id}`,
        time: 'lapsed',
        from: 'auto',
        about: 'jobs',
        title: `Say what became of ${s.job.name}`,
        line: 'Its dates passed with no answer: did it happen, or was it lost?',
        why: jobWhen(s.job, today),
        href: `#jobs/${encodeURIComponent(s.job.id)}`,
        job: s.job,
        neededBy: s.job.span ? addDays(s.job.span.end, 1) : today,
      })
  }
  if (can('money')) {
    for (const q of lists['quotes-answered'])
      add({
        id: `answered.${q.job.id}`,
        time: 'answered',
        from: 'auto',
        about: 'jobs',
        title: `Put ${q.job.name} in step with the client's answer`,
        line: 'The quote is answered and the job does not say so yet.',
        why: jobWhen(q.job, today),
        href: `#jobs/${encodeURIComponent(q.job.id)}`,
        job: q.job,
        neededBy: today,
      })
    // The client asked for changes on their link (user flows of 14 December 2026, finding 5): on the list until a new
    // version goes to them, or the quote is answered.
    for (const jm of view.money.jobs) {
      const q = jm.current
      if (!q?.changesAsked || q.status !== 'sent' || STOPPED.includes(jm.job.status)) continue
      // Every request on this version, oldest first (ADR 0375): a second one is more to do, not instead. Each is cut to share the line.
      const asks = changeAsks(q)
      const room = Math.max(40, Math.floor(140 / asks.length))
      const said = (note: string) => {
        const words = note.replace(/\s+/g, ' ').trim()
        return `“${words.length > room ? `${words.slice(0, room - 1)}…` : words}”`
      }
      add({
        id: `amend.${taskIdPart(jm.job.id)}`,
        time: 'amend',
        from: 'auto',
        about: 'jobs',
        title: `Amend the quote for ${jm.job.name}`,
        line: asks.length === 1 ? `${q.changesAsked.name} asked for changes: ${said(q.changesAsked.note)}` : `${q.changesAsked.name} asked for changes ${asks.length} times: ${asks.map((a) => said(a.note)).join(', then ')}`,
        why: jobWhen(jm.job, today),
        href: `#jobs/${encodeURIComponent(jm.job.id)}/quote`,
        job: jm.job,
        neededBy: today,
      })
    }
    // The job has moved since its quote went (ADR 0307): amended, or left as it is. Not said again of one the client asked to
    // change, just above: the version that answers them is for the job as it is. Its id says what it moved to, so that one
    // dismissed or given to someone is that move, and the job moving again is a new task.
    for (const { job, quote } of lists['quotes-moved']) {
      if (quote.changesAsked && quote.status === 'sent') continue
      add({
        id: `moved.${taskIdPart(job.id)}.${taskIdPart(quote.moved!.mark)}`,
        time: 'amend',
        from: 'auto',
        about: 'jobs',
        title: `Check the quote for ${job.name}: the job has moved`,
        line: movedLines(quote, today).join('. '),
        why: jobWhen(job, today),
        href: `#jobs/${encodeURIComponent(job.id)}/quote`,
        job,
        neededBy: today,
      })
    }
  }

  if (can('kit')) {
    const byJob = new Map<string, typeof lists['kit-short']>()
    for (const l of lists['kit-short']) if (l.job) byJob.set(l.job.id, [...(byJob.get(l.job.id) ?? []), l])
    for (const [jobId, lines] of byJob) {
      const job = lines[0]!.job!
      const first = lines.map((l) => l.shortDay ?? l.held?.start ?? today).sort()[0]!
      add({
        id: `short.${jobId}`,
        time: 'short',
        from: 'auto',
        about: 'warehouse',
        title: `Sort out kit short for ${job.name}`,
        line: `${plural(lines.length, 'line')} short: ${lines
          .slice(0, 3)
          .map((l) => l.model?.name ?? 'kit')
          .join(', ')}${lines.length > 3 ? ' and more' : ''}`,
        why: `Short from ${dayLabel(first, today)}`,
        href: `#jobs/${encodeURIComponent(jobId)}/kit`,
        job,
        neededBy: addDays(first, -2),
        stops: true,
      })
    }
  }

  if (can('stock')) {
    for (const f of lists.faults) {
      const name = f.model?.name ?? 'kit'
      // Missing kit is chased (ADR 0299): due a decision, found or written off, a week from the report, and late after, with
      // since when and what it's worth to replace said on the row.
      const since = f.kind === 'missing' ? irishToday(new Date(f.at)) : undefined
      const worth = f.kind === 'missing' ? worthToReplace(f.model?.valueCents, f.qty) : undefined
      add({
        id: `fault.${f.id}`,
        time: 'fault',
        from: 'auto',
        about: 'warehouse',
        title: f.kind === 'missing' ? `Find ${f.qty > 1 ? `${f.qty} × ` : ''}${name}` : `Fix ${f.qty > 1 ? `${f.qty} × ` : ''}${name}`,
        line: f.note,
        why: since ? `Missing since ${dayLabel(since, today)}${worth ? `, ${worth}` : ''}. Find it, or write it off` : f.stops ? "Can't go out until it's sorted" : '',
        href: '#stock/repairs',
        part: f.stops && f.kind === 'damaged' ? STANDING_HEADINGS['damaged-stopped'] : STANDING_HEADINGS.faults,
        job: f.job,
        neededBy: since ? addDays(since, MISSING_DECIDE_DAYS) : null,
        stops: f.stops,
      })
    }

    // Tests in rounds: one row for a product's items of one kind falling due together, never a row an item.
    // A round is pulled forward when its product is booked on a confirmed job that will still be out on the day the test
    // falls due (ADR 0291): it wants doing before the kit leaves, as it can't be tested on a show.
    const leaves = (modelId: string | undefined, due: string | undefined) => {
      if (!modelId || !due) return undefined
      let first: { day: string; job: string } | undefined
      for (const l of view.kit.byModel.get(modelId) ?? []) {
        const span = l.held ?? l.span
        if (!l.job || !span || l.job.status !== 'confirmed' || span.start < today || span.start > due || span.end < due) continue
        const day = addDays(span.start, -1) < today ? today : addDays(span.start, -1)
        if (!first || day < first.day) first = { day, job: l.job.name }
      }
      return first
    }
    const rounds = new Map<string, { kind: InspectionKind; name: string; modelId: string | undefined; stopped: boolean; items: number; due: string | undefined }>()
    for (const d of [...lists['cant-go'], ...lists['tests-soon']]) {
      const stopped = d.state !== 'soon'
      const model = d.asset.model
      const key = `test.${d.kind}.${model?.id ?? d.asset.id}.${stopped ? 'now' : (d.due ?? today).slice(0, 7)}`
      const r = rounds.get(key) ?? { kind: d.kind, name: model?.name ?? 'kit', modelId: model?.id, stopped, items: 0, due: undefined }
      r.items += 1
      if (d.due && (!r.due || d.due < r.due)) r.due = d.due
      rounds.set(key, r)
    }
    for (const [id, r] of rounds) {
      const out = r.stopped ? undefined : leaves(r.modelId, r.due)
      const sooner = out && r.due && out.day < r.due ? out : undefined
      add({
        id,
        time: 'test',
        count: r.items,
        from: 'auto',
        about: 'tests',
        title: `${INSPECTION_NAMES[r.kind]} ${r.items} × ${r.name}`,
        line: '',
        why: r.stopped ? "Can't go out until tested" : sooner ? `Goes out on ${sooner.job} before it's due ${dayLabel(r.due!, today)}` : r.due ? `Due ${dayLabel(r.due, today)}` : '',
        href: '#stock/testing',
        part: r.stopped ? STANDING_HEADINGS['cant-go'] : STANDING_HEADINGS['tests-soon'],
        neededBy: r.stopped ? today : (sooner?.day ?? r.due ?? null),
        stops: r.stopped,
      })
    }

    for (const r of lists.vehicles) {
      const road = r.ranOut && r.kind !== 'service'
      add({
        id: `check.${r.vehicle.id}.${r.kind}.${r.expires}`,
        time: 'check',
        from: 'auto',
        about: 'vans',
        title: `Renew the ${checkLabel(r.kind, r.vehicle.kind).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())} on ${r.vehicle.name}`,
        line: road ? "It can't be booked until this is updated." : '',
        why: `${r.ranOut ? 'Ran out' : 'Runs out'} ${dayLabel(r.expires, today)}`,
        href: '#stock/vehicles',
        part: STANDING_HEADINGS.vehicles,
        neededBy: r.expires,
        stops: road,
      })
    }

    // What came from the page a vehicle's QR code opens (ADR 0353): each fault until it's fixed, and its documents to check together.
    for (const v of view.vehicles.withFaults)
      for (const f of v.faults) {
        if (f.closedAt) continue
        add({
          id: `van-fault.${taskIdPart(f.id)}`,
          time: 'van-fault',
          from: 'auto',
          about: 'vans',
          title: `Sort out a fault on ${v.name}`,
          line: f.note,
          why: f.safe ? `Reported ${dayLabel(irishToday(new Date(f.at)), today)}` : 'Reported not safe to drive',
          href: `#stock/vehicles/${encodeURIComponent(v.id)}`,
          neededBy: f.safe ? null : today,
          stops: !f.safe,
        })
      }
    for (const v of view.vehicles.toCheck) {
      const n = v.documents.filter(toCheck).length
      add({
        id: `van-papers.${taskIdPart(v.id)}`,
        time: 'van-papers',
        count: n,
        from: 'auto',
        about: 'vans',
        title: `Check ${plural(n, 'document')} sent from ${v.name}`,
        line: '',
        why: 'Waiting to be filed',
        href: `#stock/vehicles/${encodeURIComponent(v.id)}`,
        neededBy: null,
      })
    }

    const sunday = addDays(mondayOf(today), 6)
    for (const c of lists.counts)
      add({
        id: `count.${c.place.id}.${mondayOf(today)}`,
        time: 'count',
        from: 'auto',
        about: 'warehouse',
        title: `Count ${c.place.name}`,
        line: c.last ? '' : 'Never counted',
        why: "One of this week's places to count",
        href: '#stock/count',
        part: STANDING_HEADINGS.counts,
        neededBy: sunday,
      })
  }

  // What's been asked for to buy (ADR 0077, ADR 0293): one waiting for a decision, and one agreed and not yet ordered.
  // Ordered, it's on its way and nobody's task until it arrives.
  if (can('stock')) {
    for (const p of view.purchases.open) {
      const votes = p.voterIds.size
      add({
        id: `buy.${taskIdPart(p.id)}.${p.status}`,
        time: 'buy',
        from: 'auto',
        about: 'buying',
        title: p.status === 'agreed' ? `Order ${p.title}` : `Decide on buying ${p.title}`,
        line: [`${p.askerName} asked`, votes > 0 ? plural(votes, 'vote') : '', p.department ?? ''].filter(Boolean).join(' · '),
        why: p.status === 'agreed' ? 'Agreed, not ordered yet' : `Asked ${dayLabel(p.askedOn, today)}`,
        href: '#stock/buy',
        neededBy: null,
      })
    }
  }

  // Kit hired in (ADR 0256, ADR 0293): each thing still to do about a job's hire from one supplier, with its day worked
  // back from the day the kit is due. With us and out with the job are nobody's task.
  if (can('kit')) {
    for (const r of subhireRows(view.subhire, view.jobs, today)) {
      if (r.phase === 'here' || r.phase === 'out' || r.phase === 'done') continue
      const what = r.job ? `for ${r.job.name}` : 'over several shows'
      const day = r.due ? dayLabel(r.due, today) : ''
      const words: Record<'order' | 'confirm' | 'in' | 'back', { title: string; why: string; before: number }> = {
        order: { title: `Order the hire from ${r.s.name} ${what}`, why: day ? `Due in ${day}` : '', before: 3 },
        confirm: { title: `Get ${r.s.name} to confirm the hire ${what}`, why: day ? `Due in ${day}` : '', before: 2 },
        in: { title: `Book in the hire from ${r.s.name} ${what}`, why: day ? `Due in ${day}` : '', before: 0 },
        back: { title: `Send ${r.s.name}'s kit back`, why: day ? `Due back ${day}` : '', before: 0 },
      }
      const w = words[r.phase]
      add({
        id: `hire.${taskIdPart(r.s.order?.id ?? r.job?.id ?? 'long')}.${taskIdPart(r.s.key)}.${r.phase}`,
        time: 'hire',
        from: 'auto',
        about: 'buying',
        title: w.title,
        line: r.phase === 'back' && r.job ? `From ${r.job.name}` : plural(r.s.order?.lines.length ?? r.s.wanted.length, 'product'),
        why: w.why,
        href: r.job ? `#jobs/${encodeURIComponent(r.job.id)}/kit` : '#stock/subhire',
        job: r.job,
        neededBy: r.due ? addDays(r.due, -w.before) : null,
        // Not ordered with the kit due in a day or two keeps the job from going out whole.
        stops: (r.phase === 'order' || r.phase === 'confirm') && !!r.due && r.due <= addDays(today, 1) && r.job?.status === 'confirmed',
      })
    }
  }

  // Vans booked on jobs (ADR 0047, ADR 0293): a booking with no driver, one that can't go as it stands, and the run itself,
  // which is its driver's until someone gives it to another. A driver sees their own run whatever else they can change.
  for (const b of view.vehicles.bookings) {
    if (b.hold === 'none' || !b.vehicle || !b.job || b.end < today) continue
    const mine = !!me && b.driverId === me.id
    if (!can('kit') && !mine) continue
    const van = b.vehicle.name
    const leaves = b.road.leaves ? `Leaves ${b.road.leaves.day === today ? 'today' : dayLabel(b.road.leaves.day, today)} at ${b.road.leaves.time}` : `Out ${b.start === today ? 'today' : dayLabel(b.start, today)}`
    const href = `#jobs/${encodeURIComponent(b.job.id)}/kit`
    const before = addDays(b.road.start, -1) < today ? today : addDays(b.road.start, -1)
    const bad = b.problems.filter((p) => p.tone === 'bad')
    if (can('kit') && bad.length)
      add({ id: `van.${taskIdPart(b.id)}.sort`, time: 'van', from: 'auto', about: 'vans', title: `Sort out ${van} for ${b.job.name}`, line: bad[0]!.text, why: leaves, href, job: b.job, neededBy: before, stops: b.hold === 'held' })
    if (can('kit') && !b.driverId)
      add({ id: `van.${taskIdPart(b.id)}.driver`, time: 'van', from: 'auto', about: 'vans', title: `Find a driver for ${van} on ${b.job.name}`, line: '', why: leaves, href, job: b.job, neededBy: before })
    // The run is a task until the day it goes out has passed.
    if (b.driverId && b.road.start >= today) {
      const id = `van.${taskIdPart(b.id)}.drive`
      const given = view.tasks.byId(id)?.ownerId
      add({ id, time: 'drive', from: 'auto', about: 'vans', title: `Drive ${van} for ${b.job.name}`, line: b.road.minutes ? `${minutesWords(b.road.minutes)} each way` : '', why: leaves, href, job: b.job, neededBy: b.road.start, ownerId: given ?? b.driverId })
    }
  }

  // How it went (ADR 0257; flows review, 14 December 2026): each member of staff who was on a job, or ran its show, is asked
  // the three questions on their own list from its last day, until they answer or the month for asking is over.
  if (me && can('debrief'))
    for (const job of view.jobs.jobs) {
      if (!debriefAsked(job, today) || view.debriefs.mine(job.id, me.id)) continue
      const booked = view.crew.calls.some((c) => c.projectId === job.id && c.offers.some((o) => o.personId === me.id && HOLDING.includes(o.status)))
      const ran = !!view.steps.of(job.id)?.steps.some((s) => s.key === 'show' && s.ownerId === me.id)
      if (!booked && !ran) continue
      add({
        id: `debrief.${taskIdPart(job.id)}.${taskIdPart(me.id)}`,
        time: 'debrief',
        from: 'auto',
        about: 'jobs',
        title: `Say how ${job.name} went`,
        line: "Three questions while it's fresh: what went wrong, what wasn't used, what to know about the venue",
        why: jobWhen(job, today),
        href: `#jobs/${encodeURIComponent(job.id)}`,
        job,
        ownerId: me.id,
        neededBy: job.span ? addDays(job.span.end, 2) : today,
      })
    }

  return rows.sort(byNeed)
}

const BAND_ORDER: Record<TodoBand, number> = { late: 0, today: 1, tomorrow: 2, week: 3, later: 4, whenever: 5 }

/** The list's own order. Every order ends on the id, so two devices agree. */
export function byNeed(a: TodoRow, b: TodoRow): number {
  return (
    BAND_ORDER[a.band] - BAND_ORDER[b.band] ||
    Number(a.done) - Number(b.done) ||
    Number(b.first) - Number(a.first) ||
    Number(b.stops) - Number(a.stops) ||
    (a.neededBy ?? '9999').localeCompare(b.neededBy ?? '9999') ||
    Number(b.job?.status === 'confirmed') - Number(a.job?.status === 'confirmed') ||
    (a.job?.span?.start ?? '9999').localeCompare(b.job?.span?.start ?? '9999') ||
    a.title.localeCompare(b.title) ||
    a.id.localeCompare(b.id)
  )
}

/** Whose rows a view of the list shows. */
export type TodoWhose = 'mine' | 'everyone' | 'nobody'

export function todoWhose(rows: readonly TodoRow[], whose: TodoWhose, meId: string | undefined): TodoRow[] {
  if (whose === 'everyone') return [...rows]
  if (whose === 'nobody') return rows.filter((r) => r.ownerId === null)
  return meId ? rows.filter((r) => r.ownerId === meId) : []
}

/** How many of someone's rows are needed today or late: the number on Home's link to the list. */
export const todoDueCount = (rows: readonly TodoRow[], meId: string | undefined) => (meId ? rows.filter((r) => r.ownerId === meId && !r.done && (r.band === 'late' || r.band === 'today')).length : 0)
