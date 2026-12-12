import type { CommandArgs, Mutation } from '../commands.ts'
import { siteTimeId, type SiteTime } from '../site-times.ts'

/**
 * Hours on site (ADR 0284) as a device sees them: what the server has sent this reader (whoever reads every job's
 * crew, every one; anyone else their own), with this device's own waiting changes laid over them.
 */

export interface SiteTimeView extends SiteTime {
  pending: boolean
}

export interface SiteTimesView {
  /** A booking's day, if anything is said of it. */
  of(offerId: string, day: string): SiteTimeView | undefined
  /** Everything said of a job, by day then person. */
  job(jobId: string): SiteTimeView[]
}

const WAITING = '9999-12-31T00:00:00.000Z'

export function siteTimesView(
  entities: { siteTime?: Record<string, SiteTime> },
  outbox: readonly (Mutation & { appliedSeq?: number })[],
  cursor: number,
  /** Who and which job a booking is, for a change this device made to a day nothing was said of yet. */
  bookingOf: (offerId: string) => { personId: string; jobId: string } | undefined,
): SiteTimesView {
  const all = new Map<string, SiteTimeView>()
  for (const t of Object.values(entities.siteTime ?? {})) all.set(t.id, { ...t, pending: false })
  for (const m of outbox) {
    if (m.appliedSeq !== undefined && m.appliedSeq <= cursor) continue
    if (m.name !== 'siteTime.set') continue
    const a = m.args as CommandArgs<'siteTime.set'>
    const id = siteTimeId(a.offerId, a.day)
    const was = all.get(id)
    const b = was ?? bookingOf(a.offerId)
    if (!b) continue
    all.set(id, {
      id,
      offerId: a.offerId,
      personId: b.personId,
      jobId: b.jobId,
      day: a.day,
      arrived: a.arrived,
      left: a.left,
      by: was?.by ?? null,
      savedAt: was?.savedAt ?? WAITING,
      pending: true,
    })
  }
  const byJob = new Map<string, SiteTimeView[]>()
  for (const t of [...all.values()].sort((a, b) => a.day.localeCompare(b.day) || a.personId.localeCompare(b.personId) || a.id.localeCompare(b.id))) {
    const list = byJob.get(t.jobId)
    if (list) list.push(t)
    else byJob.set(t.jobId, [t])
  }
  return { of: (offerId, day) => all.get(siteTimeId(offerId, day)), job: (jobId) => byJob.get(jobId) ?? [] }
}
