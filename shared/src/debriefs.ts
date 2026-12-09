import { z } from 'zod'
import { addDays } from './sync/plan.ts'
import { text } from './plain.ts'
import type { ProjectKind, ProjectStatus } from './jobs.ts'

/**
 * A job's debrief (ADR 0257): three questions answered after a show, so
 * what a crew learns is kept where the next job can find it, rather than
 * in someone's head. What went wrong, what went out and wasn't used, and
 * what to know about the venue next time.
 *
 * Each member of staff who was there writes their own, once per job, and
 * can change it after; a blank one says it all went to plan. It can be
 * written from the job's first day, and the job page asks for one from
 * its last day until a month after. Read by the office, directors and
 * heads, and by whoever wrote it: what went wrong can name people.
 *
 * Nothing here contacts anyone. Whoever ran the day, the contact on the
 * day, also answers on their own link (step 3); asking anyone by message
 * would stay behind a switch that is off until launch.
 */

export const DEBRIEF_ANSWER_LENGTH = 2000
/** How long after its last day a job's page still asks for a debrief; one written is shown however long ago. */
export const DEBRIEF_ASK_DAYS = 30

const id = z.string().min(1).max(64)

/** The three questions, in the order they're asked, each with its words wherever it's shown. */
export const DEBRIEF_QUESTIONS = [
  { key: 'wrong', ask: 'What went wrong, or nearly did?', hint: 'Kit that failed, a late van, a cable short, a cue missed', shown: 'Went wrong' },
  { key: 'unused', ask: "What went out and wasn't used?", hint: 'So the next quote for this client or venue sends less', shown: 'Not used' },
  { key: 'venue', ask: 'What should the next crew know about the venue?', hint: 'Access, load-in, power, parking, who to ask for', shown: 'About the venue' },
] as const
export type DebriefKey = (typeof DEBRIEF_QUESTIONS)[number]['key']

export interface Debrief {
  id: string
  jobId: string
  /** Who wrote it, while they're in the app; null when sign-in is off, or they aren't on the Crew tab. */
  by: string | null
  wrong: string
  unused: string
  venue: string
  /** When it was last saved, as the server keeps it. */
  savedAt: string
}

export interface DebriefEntities {
  debrief: Debrief
}
export const DEBRIEF_ENTITY_NAMES = ['debrief'] as const

export const debriefCommandSchemas = {
  /** Someone's debrief of a job, new or changed in full. Blank answers say it all went to plan. */
  'debrief.save': z.object({
    id,
    jobId: id,
    /**
     * Who is writing it: the sender's own person on the Crew tab, which the server checks against who is signed in. Left
     * out where they aren't on it, or sign-in is off. Kept as first written when one is changed.
     */
    by: id.nullable().optional(),
    wrong: text(DEBRIEF_ANSWER_LENGTH, 'What went wrong'),
    unused: text(DEBRIEF_ANSWER_LENGTH, "What wasn't used"),
    venue: text(DEBRIEF_ANSWER_LENGTH, 'What to know about the venue'),
  }),
} as const

/** The refusals, worded once for the server and the device. */
export const DEBRIEF_TOO_SOON = "A job's debrief is written once the job has started."
export const DEBRIEF_NOT_YOURS = "That debrief is someone else's: write your own."
export const DEBRIEF_ALREADY = "You've already written a debrief of this job: change that one."

/** Whether a debrief says nothing went wrong, nothing was left over and there's nothing to know: it all went to plan. */
export const wentToPlan = (d: Pick<Debrief, DebriefKey>) => !d.wrong && !d.unused && !d.venue

/**
 * Whether a job can have a debrief: a gig or a dry hire going ahead (not cancelled or lost), from its first day. Errands
 * and meetings aren't shows.
 */
export function debriefOpen(job: { status: ProjectStatus; kind?: ProjectKind; span: { start: string; end: string } | undefined }, today: string): boolean {
  if (job.status === 'cancelled' || job.status === 'lost') return false
  if (job.kind && job.kind !== 'gig' && job.kind !== 'hire') return false
  return !!job.span && job.span.start <= today
}

/** Whether the job's page asks for one: open, from its last day until DEBRIEF_ASK_DAYS after. */
export function debriefAsked(job: Parameters<typeof debriefOpen>[0], today: string): boolean {
  return debriefOpen(job, today) && !!job.span && job.span.end <= today && today <= addDays(job.span.end, DEBRIEF_ASK_DAYS)
}
