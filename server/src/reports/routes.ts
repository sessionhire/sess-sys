import { FILE_TYPES, reportSettled, type AppReports } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import type { Db } from '../db.ts'
import { describeDevice } from '../devices.ts'
import { FileGone, FileLocked, type DocumentFiles } from '../documents/files.ts'
import { REPORT_SETTLED_ACTION } from '../history-words.ts'
import { serverChange } from '../kernel.ts'
import { allReports, shotOf } from './store.ts'

/** Bugs and ideas about the app (ADR 0317), for the office and directors: the list, and saying where one is at. */
export function registerReports(app: FastifyInstance, { db, files }: { db: Db; files: DocumentFiles }) {
  app.get('/api/reports', { config: { needs: 'settings' } }, async (_req, reply): Promise<AppReports> => {
    reply.header('cache-control', 'no-store')
    return allReports(db.reads)
  })

  app.get<{ Params: { id: string; shot: string } }>('/api/reports/:id/shots/:shot', { config: { needs: 'settings' } }, async (req, reply) => {
    const notHere = () => reply.code(404).header('cache-control', 'no-store').send({ error: "That screenshot isn't here any more." })
    const shot = await shotOf(db.reads, req.params.id, req.params.shot)
    if (!shot || !files.on) return notHere()
    let data: Buffer
    try {
      data = await files.read(shot.key)
    } catch (err) {
      if (err instanceof FileGone || err instanceof FileLocked) return notHere()
      throw err
    }
    // Shown in the page, as a picture only: nothing a browser could guess from, and nothing it could run.
    return reply
      .type(FILE_TYPES[shot.type].mime)
      .header('content-disposition', 'inline')
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; sandbox; frame-ancestors 'none'")
      .header('cache-control', 'private, max-age=3600')
      .send(data)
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
