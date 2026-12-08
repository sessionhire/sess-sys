import type { CommandArgs, Mutation } from '../commands.ts'
import type { Debrief } from '../debriefs.ts'

/**
 * Jobs' debriefs (ADR 0257) as a device sees them: what the server has
 * sent this reader (the office, directors and heads every one, anyone
 * else their own), with this device's own waiting saves laid over them.
 */

/** A new one not saved yet sorts after those that are, as it will once the server has it. */
const WAITING_SAVE = '9999-12-31T00:00:00.000Z'

export interface DebriefView extends Debrief {
  pending: boolean
}

export interface DebriefsView {
  /** A job's, the first written first. */
  of(jobId: string): DebriefView[]
  /** The one this person wrote of a job, if they have; with no person, the one nobody's named on. */
  mine(jobId: string, personId: string | undefined): DebriefView | undefined
}

export function debriefsView(entities: { debrief?: Record<string, Debrief> }, outbox: readonly (Mutation & { appliedSeq?: number })[], cursor: number): DebriefsView {
  const all = new Map<string, DebriefView>()
  // Snapshots saved before debriefs have no table for them.
  for (const d of Object.values(entities.debrief ?? {})) all.set(d.id, { ...d, pending: false })

  for (const m of outbox) {
    if (m.appliedSeq !== undefined && m.appliedSeq <= cursor) continue
    if (m.name !== 'debrief.save') continue
    const a = m.args as CommandArgs<'debrief.save'>
    const was = all.get(a.id)
    // Who wrote it stays theirs; the server says so of one that isn't the sender's, or a second of the same job.
    all.set(a.id, { id: a.id, jobId: a.jobId, by: was ? was.by : (a.by ?? null), wrong: a.wrong, unused: a.unused, venue: a.venue, savedAt: was?.savedAt ?? WAITING_SAVE, pending: true })
  }

  const byJob = new Map<string, DebriefView[]>()
  // Every order ends on the id, so two devices agree.
  for (const d of [...all.values()].sort((a, b) => a.savedAt.localeCompare(b.savedAt) || a.id.localeCompare(b.id))) {
    const list = byJob.get(d.jobId)
    if (list) list.push(d)
    else byJob.set(d.jobId, [d])
  }
  return {
    of: (jobId) => byJob.get(jobId) ?? [],
    // Someone not on the Crew tab, or with sign-in off, has the one with nobody's name on it.
    mine: (jobId, personId) => byJob.get(jobId)?.find((d) => d.by === (personId ?? null)),
  }
}

/** The parts of a job that say where and for whom it was. */
export interface DebriefJob {
  id: string
  name: string
  clientId: string | null
  venueId: string | null
  phases: readonly { venueId: string | null }[]
  span: { start: string; end: string } | undefined
}

/** What was said of one past job, and what it shares with the one asking: its venue, its client, or both. */
export interface PastDebriefs<J extends DebriefJob = DebriefJob> {
  job: J
  same: 'venue' | 'client' | 'both'
  debriefs: DebriefView[]
}

/** The venues a job is at: its own, and its phases'. */
const venuesOf = (j: DebriefJob) => new Set([j.venueId, ...j.phases.map((p) => p.venueId)].filter((v): v is string => !!v))

/** Latest first, by the job's last day, then its name and id, so two devices agree. */
const latestFirst = <J extends DebriefJob>(a: PastDebriefs<J>, b: PastDebriefs<J>) =>
  (b.job.span?.end ?? '').localeCompare(a.job.span?.end ?? '') || a.job.name.localeCompare(b.job.name) || a.job.id.localeCompare(b.job.id)

/** Every job at a venue with something said of it (ADR 0257, step 2), latest first: what a venue's page has learnt. */
export function debriefsAtVenue<J extends DebriefJob>(jobs: readonly J[], debriefs: DebriefsView, venueId: string): PastDebriefs<J>[] {
  return jobs
    .filter((j) => venuesOf(j).has(venueId))
    .map((job) => ({ job, same: 'venue' as const, debriefs: debriefs.of(job.id) }))
    .filter((p) => p.debriefs.length > 0)
    .sort(latestFirst)
}

/** How many past jobs "Last time here" shows on a quote: the latest few are what's still true. */
export const LAST_TIME_HERE = 3

/**
 * "Last time here" for a job being quoted (ADR 0257, step 2): the latest other jobs at any of its venues or for its
 * client with something said of them, latest first. A job at the same venue comes first only by
 * being later; the client's at another venue don't bring their venue's notes (`same` says which it shares).
 */
export function lastTimeHere<J extends DebriefJob>(jobs: readonly J[], debriefs: DebriefsView, job: DebriefJob, most = LAST_TIME_HERE): PastDebriefs<J>[] {
  const venues = venuesOf(job)
  const out: PastDebriefs<J>[] = []
  for (const j of jobs) {
    if (j.id === job.id) continue
    const atVenue = [...venuesOf(j)].some((v) => venues.has(v))
    const forClient = !!job.clientId && j.clientId === job.clientId
    if (!atVenue && !forClient) continue
    const said = debriefs.of(j.id)
    if (!said.length) continue
    out.push({ job: j, same: atVenue && forClient ? 'both' : atVenue ? 'venue' : 'client', debriefs: said })
  }
  return out.sort(latestFirst).slice(0, most)
}
