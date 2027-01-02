import { jobOnHold, LIVE } from './crew.ts'
import { eachDay } from './crew-days.ts'
import { nameKey } from './import.ts'
import { JOB_NOTES_LENGTH, spanLabel, type HireTerms, type ProjectStatus } from './jobs.ts'
import { joinedText } from './plain.ts'
import { namesInWords } from './reach.ts'
import { plural } from './stock.ts'
import type { View } from './sync/client-types.ts'
import type { JobView } from './sync/jobs-view.ts'

/**
 * Making several jobs one, said before it's pressed (ADR 0305), as it can't be split again in one go. What goes across from
 * each is counted thing by thing, in the words its own tabs use, so a job ticked by mistake shows by what's on it; and where
 * the one job can't be what each of them was, which way it goes is said, as nobody can look it up after. Read off the
 * device's own view. Here, apart from the screen, so the words are tested as sentences.
 */

/** How far on a job is: a confirmed one is kept over one that isn't, as the one job stands where the one kept does. */
const FURTHEST_ON: Record<ProjectStatus, number> = { confirmed: 0, quoted: 1, enquiry: 2, cancelled: 3, lost: 3 }

/** Which of the jobs ticked is kept: the one with a quote, as a job has one; or else the furthest on, then the one already called that, then the first. */
export function keptJob<J extends Pick<JobView, 'name' | 'status'>>(jobs: readonly J[], name: string, hasQuote: (j: J) => boolean): J | undefined {
  const called = (j: J) => nameKey(j.name) === nameKey(name)
  return jobs.find(hasQuote) ?? [...jobs].sort((a, b) => FURTHEST_ON[a.status] - FURTHEST_ON[b.status] || Number(called(b)) - Number(called(a)))[0]
}

/** Why jobs that each have a quote can't be made one, in the same words on the phone and from the server. */
export const quotedTwice = (names: readonly string[]) => `${namesInWords(names)} each have a quote. A job has one quote, so make them one by hand.`

/** Everything the count is made from. */
type OnJobs = Pick<View, 'kit' | 'vehicles' | 'subhire' | 'jobPhotos' | 'attachments' | 'siteTimes' | 'debriefs' | 'loadOuts' | 'flySheets' | 'consumables' | 'faults' | 'tasks'>

/** What a job has that goes across, each thing counted: the day-to-day of it first, and nothing said of what it has none of. */
export function jobHas(view: OnJobs, job: JobView): string[] {
  const some = (n: number, one: string, many?: string) => (n > 0 ? [plural(n, one, many)] : [])
  return [
    ...some(new Set(job.phases.flatMap((p) => eachDay(p.start, p.end))).size, 'day'),
    ...some(job.calls.filter((c) => c.status === 'open').length, 'crew call'),
    ...some((view.kit.byJob.get(job.id) ?? []).reduce((n, l) => n + l.qty, 0), 'item of kit', 'items of kit'),
    ...some(view.vehicles.ofJob(job.id).length, 'vehicle'),
    ...some(view.subhire.orders.filter((o) => o.projectId === job.id && o.status !== 'cancelled').length, 'order to a supplier', 'orders to suppliers'),
    ...some(view.jobPhotos.of(job.id).length, 'photo'),
    ...some(view.attachments.of('job', job.id).length, 'document'),
    ...some(view.tasks.ofJob(job.id).length, 'task'),
    ...some(view.faults.ofJob(job.id).length, 'fault'),
    ...(view.siteTimes.job(job.id).length ? ['hours on site'] : []),
    ...(view.consumables.usesOf(job.id).length ? ['what it used up'] : []),
    ...(view.loadOuts.of(job.id) ? ['a load-out check'] : []),
    ...some(view.debriefs.of(job.id).length, 'debrief'),
    ...some(view.flySheets.of(job.id).length, 'fly sheet'),
  ]
}

/** What a job is, by its status: one, and several of them. */
const STANDS: Record<ProjectStatus, readonly [string, string]> = {
  enquiry: ['an enquiry', 'enquiries'],
  quoted: ['quoted', 'quoted'],
  confirmed: ['confirmed', 'confirmed'],
  cancelled: ['cancelled', 'cancelled'],
  lost: ['lost', 'lost'],
}

/** How many jobs are named before they're a number: a festival brought in as 22 jobs is a paragraph otherwise. */
const JOBS_SAID = 3

const hireKey = (h: HireTerms) => JSON.stringify([h.handover, h.outTime ?? '', h.backTime ?? '', h.address?.trim() ?? '', h.pin?.lat ?? '', h.pin?.lng ?? ''])

export interface JoiningWords {
  /** What goes across, and where to: all of it, for one other job; the start of the list, for several. */
  lead: string
  /** What goes across from each, when there are several. */
  moves: readonly { id: string; text: string }[]
  /** Where the one job can't be what each of them was, a sentence each, and usually none. */
  differs: readonly string[]
  /** What goes, what stays, and that there's no way back in one press. */
  last: string
}

/** What making `from` part of `into`, as one job called `name`, does: for the question before it. */
export function joiningWords(view: OnJobs, into: JobView, from: readonly JobView[], name: string): JoiningWords {
  const all = [into, ...from]
  // By its name, with its days where another of them has the same one.
  const called = (j: JobView) => (all.some((o) => o.id !== j.id && nameKey(o.name) === nameKey(j.name)) && j.span ? `${j.name} (${spanLabel(j.span)})` : j.name)
  const these = (jobs: readonly JobView[]) => (jobs.length > JOBS_SAID ? `${jobs.length} of them` : namesInWords(jobs.map(called)))
  const kept = called(into)

  const differs: string[] = []
  // The first client any of them has is the one job's (server/src/projects/merge.ts), so whose the others were is said here.
  const client = all.find((j) => j.client)?.client
  const theirs = new Map<string, JobView[]>()
  for (const j of from) if (client && j.client && j.client.id !== client.id) theirs.set(j.client.name, [...(theirs.get(j.client.name) ?? []), j])
  for (const [whose, jobs] of theirs) differs.push(`${these(jobs)} ${jobs.length === 1 ? 'is' : 'are'} for ${whose}: the one job is for ${client!.name}.`)

  // It stands where the one kept does, and its crew with it: booked, or asked to hold the day.
  const crewed = (jobs: readonly JobView[]) => jobs.some((j) => j.calls.some((c) => c.status === 'open' && c.offers.some((o) => LIVE.includes(o.status))))
  let unbooked = false
  for (const status of ['confirmed', 'quoted', 'enquiry'] as const) {
    const jobs = from.filter((j) => j.status === status && j.status !== into.status)
    if (!jobs.length) continue
    const [was, stands] = [`${these(jobs)} ${jobs.length === 1 ? 'is' : 'are'} ${STANDS[status][jobs.length === 1 ? 0 : 1]} and ${kept} is ${STANDS[into.status][0]}`, STANDS[into.status][0]]
    const crew = crewed(jobs) && jobOnHold(status) !== jobOnHold(into.status)
    if (status === 'confirmed') {
      unbooked = crew
      differs.push(`${was}, so the one job is ${stands} until you confirm it${crew ? `, and anyone booked on ${these(jobs)} is asked to hold the day until then` : ''}.`)
    } else differs.push(`${was}, so the one job is ${stands}${crew ? `, and anyone holding the day for ${these(jobs)} sees it's going ahead` : ''}.`)
  }

  // Kit down for the whole of a job is held on all its days, which are more once it's one.
  const days = all.flatMap((j) => (j.span ? [j.span] : []))
  const span = days.length ? { start: days.map((s) => s.start).sort()[0]!, end: days.map((s) => s.end).sort().at(-1)! } : undefined
  const longer = all.filter((j) => span && j.span && (j.span.start !== span.start || j.span.end !== span.end) && (view.kit.byJob.get(j.id) ?? []).some((l) => !l.phaseId))
  if (span && longer.length) differs.push(`The kit on ${these(longer)} is held for all the one job's days, ${spanLabel(span)}.`)

  // A dry hire's handover: one job, one way.
  const hire = all.find((j) => j.hire)
  const handed = from.filter((j) => j.hire && hireKey(j.hire) !== hireKey(hire!.hire!))
  if (handed.length) differs.push(`${these(handed)} ${handed.length === 1 ? 'has its' : 'have their'} own delivery or collection: the one job keeps ${called(hire!)}'s.`)

  const cut = [
    ...(joinedText(all.map((j) => j.notes), JOB_NOTES_LENGTH).cut ? ['notes for the crew'] : []),
    ...(joinedText(all.map((j) => j.officeNotes ?? ''), JOB_NOTES_LENGTH).cut ? ['office notes'] : []),
  ]
  if (cut.length) differs.push(`Their ${namesInWords(cut)} are longer together than a job holds, so the end is cut: keep a copy of them first.`)

  const has = (j: JobView) => namesInWords(jobHas(view, j))
  const one = from.length === 1 ? from[0] : undefined
  const gone = one ? `${called(one)} is removed` : `the other ${from.length} jobs are removed`
  return {
    lead: one
      ? `Everything on ${called(one)} goes onto ${kept}${has(one) ? `: ${has(one)}` : ''}, with its notes and any emails about it.`
      : `Everything on the other ${from.length} jobs goes onto ${kept}, with their notes and any emails about them:`,
    moves: one ? [] : from.map((j) => ({ id: j.id, text: has(j) ? `${called(j)}: ${has(j)}` : called(j) })),
    differs,
    last: `${name === into.name ? gone.charAt(0).toUpperCase() + gone.slice(1) : `${kept} is renamed ${name}, and ${gone}`}.${unbooked ? '' : ' Anyone booked stays booked.'} It can't be split again in one go: each day can be moved to a new job by hand.`,
  }
}
