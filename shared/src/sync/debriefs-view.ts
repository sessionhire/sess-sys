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
