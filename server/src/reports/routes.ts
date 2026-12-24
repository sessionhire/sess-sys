import { reportSettled, type AppReports } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import type { Db } from '../db.ts'
import { describeDevice } from '../devices.ts'
import { REPORT_SETTLED_ACTION } from '../history-words.ts'
import { serverChange } from '../kernel.ts'
import { allReports } from './store.ts'

/** Bugs and ideas about the app (ADR 0317), for the office and directors: the list, and saying where one is at. */
export function registerReports(app: FastifyInstance, db: Db) {
  app.get('/api/reports', { config: { needs: 'settings' } }, async (_req, reply): Promise<AppReports> => {
    reply.header('cache-control', 'no-store')
    return allReports(db.reads)
  })

  app.post<{ Params: { id: string }; Querystring: { client?: string } }>('/api/reports/:id', { config: { needs: 'settings' } }, async (req, reply): Promise<AppReports | void> => {
    const said = reportSettled.safeParse(req.body)
    if (!said.success) return reply.code(400).send({ error: 'Say where it’s at: open, done or not doing.' })
    const { state } = said.data
    const { rows } = await db.query<{ state: string }>('SELECT state FROM app_reports WHERE id = $1', [req.params.id])
    if (!rows[0]) return reply.code(404).send({ error: "That report isn't here any more. Look at the list again." })
    if (rows[0].state !== state)
      await serverChange(
        db,
        { name: REPORT_SETTLED_ACTION, args: { id: req.params.id, state }, userId: req.user?.id, clientId: req.query.client, device: describeDevice(req.headers['user-agent']) },
        (ctx) => ctx.tx.query(`UPDATE app_reports SET state = $2, settled_at = CASE WHEN $2 = 'open' THEN NULL ELSE now() END WHERE id = $1`, [req.params.id, state])
      )
    return allReports(db)
  })
}
