import type { PushStatus } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { personByEmail } from '../crew/store.ts'
import type { Db } from '../db.ts'
import type { PushService } from './apns.ts'
import { phonesOf, sendToPhones } from './sender.ts'

/**
 * The iPhone app's side of phone notifications (ADR 0267). The app, signed in, says which phone it's on (the token Apple
 * gave it) and the server keeps it against the account; signing out forgets it. Admin › Connections asks how things
 * stand, and "Send me a test" sends to the presser's own phones alone, whatever the switch says: it reaches nobody else.
 */
export function registerPushRoutes(app: FastifyInstance, { db, push }: { db: Db; push: PushService }) {
  app.post<{ Body: { token?: unknown; platform?: unknown } }>('/api/push/device', async (req, reply) => {
    if (!req.user) return reply.code(401).send({ error: 'Sign in first.' })
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : ''
    const platform = req.body?.platform === 'android' ? 'android' : 'ios'
    if (!/^[0-9A-Za-z:_-]{32,4096}$/.test(token)) return reply.code(400).send({ error: 'That isn’t a phone’s token.' })
    await db.query(
      `INSERT INTO push_devices (token, platform, user_id) VALUES ($1, $2, $3)
       ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform, seen_at = now()`,
      [token, platform, req.user.id],
    )
    return { ok: true }
  })

  app.delete<{ Body: { token?: unknown } }>('/api/push/device', async (req, reply) => {
    if (!req.user) return reply.code(401).send({ error: 'Sign in first.' })
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : ''
    await db.query('DELETE FROM push_devices WHERE token = $1 AND user_id = $2', [token, req.user.id])
    return { ok: true }
  })

  app.get('/api/push/status', async (req, reply): Promise<PushStatus> => {
    reply.header('cache-control', 'no-store')
    if (!req.user) return { configured: push.configured, phones: 0, found: false }
    const me = await personByEmail(db.reads, req.user.email)
    const { rows } = await db.reads.query<{ n: number }>('SELECT count(*)::int AS n FROM push_devices WHERE user_id = $1', [req.user.id])
    return { configured: push.configured, phones: rows[0]?.n ?? 0, found: !!me }
  })

  app.post('/api/push/test', async (req, reply) => {
    if (!req.user) return reply.code(401).send({ error: 'Sign in first.' })
    if (!push.configured) return reply.code(409).send({ error: 'Apple’s push key isn’t on the server yet, so nothing can be sent.' })
    const me = await personByEmail(db, req.user.email)
    const phones = me ? await phonesOf(db, me.id) : (await db.query<{ token: string }>('SELECT token FROM push_devices WHERE user_id = $1', [req.user.id])).rows.map((r) => r.token)
    if (!phones.length) return reply.code(409).send({ error: 'No phone of yours has the app signed in and notifications allowed yet.' })
    const { sent, problem } = await sendToPhones(db, push, phones, {
      title: 'Yours now',
      body: 'This is how a job given to you shows on your phone.',
      open: '#notifications',
      group: 'test',
    })
    if (!sent) return reply.code(502).send({ error: `It didn’t reach your phone. ${problem ?? ''}`.trim() })
    return { sent }
  })
}
