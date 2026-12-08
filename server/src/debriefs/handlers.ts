import { DEBRIEF_ALREADY, DEBRIEF_NOT_YOURS, DEBRIEF_TOO_SOON, debriefOpen, irishToday, type CommandArgs } from '@sh/shared'
import { getPerson, personByEmail } from '../crew/store.ts'
import { emit, Refused, type Ctx } from '../kernel.ts'
import { getProject } from '../projects/store.ts'
import { debriefBy, getDebrief } from './store.ts'

/**
 * Jobs' debriefs (ADR 0257). Each is its writer's: signed in, it's the
 * person their account is on the Crew tab, whatever the device says, and
 * one written by someone else can't be changed. One a person a job; a job
 * has one from its first day, while it's going ahead. Nothing here
 * contacts anyone.
 */

type Handler<N extends 'debrief.save'> = (ctx: Ctx, args: CommandArgs<N>) => Promise<void>

/** Who is writing: the signed-in account's person, or, with sign-in off, whoever the device names. */
async function writer(ctx: Ctx, named: string | null | undefined): Promise<string | null> {
  if (ctx.user) return (await personByEmail(ctx.tx, ctx.user.email))?.id ?? null
  if (!named) return null
  if (!(await getPerson(ctx.tx, named))) throw new Refused({ code: 'not-found', message: "That person isn't in the app any more." })
  return named
}

export const debriefHandlers: { 'debrief.save': Handler<'debrief.save'> } = {
  async 'debrief.save'(ctx, a) {
    const job = await getProject(ctx.tx, a.jobId)
    if (!job) throw new Refused({ code: 'not-found', message: 'That job no longer exists.' })
    const { rows } = await ctx.tx.query<{ start: string | null; end: string | null }>(
      'SELECT min(start_day)::text AS start, max(end_day)::text AS "end" FROM phases WHERE project_id = $1',
      [a.jobId],
    )
    const span = rows[0]?.start && rows[0].end ? { start: rows[0].start, end: rows[0].end } : undefined
    const was = await getDebrief(ctx.tx, a.id, true)
    if (was && was.jobId !== a.jobId) throw new Refused({ code: 'conflict', message: 'That debrief is of another job.' })
    // A new one is written once the job is on; one already written can be changed whatever the job has become since.
    if (!was && !debriefOpen({ status: job.status, kind: job.kind, span }, irishToday())) throw new Refused({ code: 'conflict', message: DEBRIEF_TOO_SOON })
    const by = await writer(ctx, a.by)
    if (was) {
      if (ctx.user && was.by !== by) throw new Refused({ code: 'forbidden', message: DEBRIEF_NOT_YOURS })
    } else if (by && (await debriefBy(ctx.tx, a.jobId, by))) throw new Refused({ code: 'conflict', message: DEBRIEF_ALREADY })
    await ctx.tx.query(
      `INSERT INTO debriefs (id, project_id, by_person, wrong, unused, venue, saved_at) VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (id) DO UPDATE SET wrong = $4, unused = $5, venue = $6, saved_at = now()`,
      [a.id, a.jobId, by, a.wrong, a.unused, a.venue],
    )
    await emit(ctx, 'debrief', a.id, await getDebrief(ctx.tx, a.id))
  },
}
