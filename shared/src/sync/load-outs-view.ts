import type { LoadOut } from '../load-outs.ts'

/**
 * Jobs' load-out checks (ADR 0302) as a device sees them: what the server has sent. A check is made on the checker's
 * own link, by the server, so no device has one waiting to lay over these.
 */

export interface LoadOutsView {
  /** A job's load-out check, once someone has made it. */
  of(jobId: string): LoadOut | undefined
}

export function loadOutsView(entities: { loadOut?: Record<string, LoadOut> }): LoadOutsView {
  const all = new Map<string, LoadOut>()
  for (const l of Object.values(entities.loadOut ?? {})) all.set(l.jobId, l)
  return { of: (jobId) => all.get(jobId) }
}
