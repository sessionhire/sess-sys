import { LOAD_OUT_ALREADY, LOAD_OUT_NOT_ON, loadOutId, loadOutNote, type CommandArgs } from '@sh/shared'
import { getPerson, personByEmail } from '../crew/store.ts'
import { emit, Refused, type Ctx } from '../kernel.ts'
import { getProject } from '../projects/store.ts'
import { faultHandlers } from '../stock/faults.ts'
import { getLoadOut } from './store.ts'

/**
 * A job's load-out check (ADR 0302): kept once, with who made it, and what wasn't on the van reported missing against
 * the job in the same breath, so the two can never disagree. Signed in, the checker is the account's person; on a link
 * it's the link's person, which the link has checked. Nothing here contacts anyone.
 */

type Handler<N extends 'loadOut.check'> = (ctx: Ctx, args: CommandArgs<N>) => Promise<void>

export const loadOutHandlers: { 'loadOut.check': Handler<'loadOut.check'> } = {
  async 'loadOut.check'(ctx, a) {
    const job = await getProject(ctx.tx, a.jobId, true)
    if (!job) throw new Refused({ code: 'not-found', message: 'That job no longer exists.' })
    const id = loadOutId(a.jobId)
    // Sent twice, or by two of the crew: the first stands, and nothing is reported again.
    if (await getLoadOut(ctx.tx, id)) throw new Refused({ code: 'conflict', message: LOAD_OUT_ALREADY })
    if (job.status !== 'confirmed') throw new Refused({ code: 'conflict', message: LOAD_OUT_NOT_ON })
    const by = ctx.user ? ((await personByEmail(ctx.tx, ctx.user.email))?.id ?? null) : a.by ? ((await getPerson(ctx.tx, a.by))?.id ?? null) : null
    const who = by ? (await getPerson(ctx.tx, by))?.name : undefined
    for (const s of a.short)
      await faultHandlers['fault.report'](ctx, {
        id: s.faultId,
        kind: 'missing',
        assetId: null,
        modelId: s.modelId,
        qty: s.qty,
        projectId: a.jobId,
        usable: false,
        note: loadOutNote(job.name, who),
        at: a.at,
      })
    await ctx.tx.query(`INSERT INTO load_outs (id, project_id, by_person, pieces, short, saved_at) VALUES ($1, $2, $3, $4, $5::jsonb, now())`, [
      id,
      a.jobId,
      by,
      a.pieces,
      JSON.stringify(a.short.map((s) => ({ modelId: s.modelId, qty: s.qty }))),
    ])
    await emit(ctx, 'loadOut', id, await getLoadOut(ctx.tx, id))
  },
}
