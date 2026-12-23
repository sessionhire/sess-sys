import { quotedJob, type JobForQuote, type QuotedJob } from '@sh/shared'
import type { Queryable } from '../db.ts'
import { getClient, getProject, getVenue } from '../projects/store.ts'

/** The job a version of a quote is for (ADR 0307), read from the job and kept on the version. */

/** The job as a quote saved or sent now is for it; undefined for one that's gone. */
export async function quotedJobNow(q: Queryable, projectId: string, forName?: string): Promise<QuotedJob | undefined> {
  const job = await getProject(q, projectId)
  if (!job) return undefined
  const client = job.clientId ? await getClient(q, job.clientId) : undefined
  const venue = job.venueId ? await getVenue(q, job.venueId) : undefined
  // Its days, and the days of each kit line and open crew call, in one go: a draft is saved often.
  const { rows } = await q.query<Required<Pick<JobForQuote, 'phases' | 'calls' | 'kit'>>>(
    `SELECT
       (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'start', start_day::text, 'end', end_day::text)), '[]') FROM phases WHERE project_id = $1) AS phases,
       (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'start', start_day::text, 'end', end_day::text, 'status', status)), '[]') FROM crew_calls WHERE project_id = $1 AND status = 'open') AS calls,
       (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'phaseId', phase_id)), '[]') FROM kit_lines WHERE project_id = $1) AS kit`,
    [projectId]
  )
  return quotedJob({ ...job, client, venue, ...rows[0]! }, forName)
}

/** Keeps the job a version is for with it, and says whether that changed anything. */
export async function keepJob(q: Queryable, quoteId: string, job: QuotedJob): Promise<boolean> {
  const { rows } = await q.query('UPDATE quotes SET for_job = $2::jsonb WHERE id = $1 AND for_job IS DISTINCT FROM $2::jsonb RETURNING id', [quoteId, JSON.stringify(job)])
  return rows.length > 0
}
