import type { PushStatus } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { personByEmail } from '../crew/store.ts'
import type { Db } from '../db.ts'
import { devicesOfAccount, phonesOf, sendToPhones } from './sender.ts'
import type { PushService } from './service.ts'
import { browserKeys, isPushAddress, type WebPush } from './webpush.ts'

/**
 * The apps' and browsers' side of notifications (ADR 0267, ADR 0270). The iPhone or Android app, signed in, says which
 * phone it's on (the token Apple or Firebase gave it); a browser someone turns them on in says the address its push
 * service gave it, with its keys. The server keeps each against the account; signing out, or turning them off there,
 * forgets it. Admin › Connections asks how things stand, and "Send me a test" sends to the presser's own phones and
 * browsers alone, whatever the switch says: it reaches nobody else.
 */
export function registerPushRoutes(app: FastifyInstance, { db, push, web }: { db: Db; push: PushService; web: WebPush }) {
  app.post<{ Body: { token?: unknown; platform?: unknown; keys?: unknown } }>('/api/push/device', async (req, reply) => {
    if (!req.user) return reply.code(401).send({ error: 'Sign in first.' })
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : ''
    const platform = req.body?.platform === 'android' ? 'android' : req.body?.platform === 'web' ? 'web' : 'ios'
    let keys = null
    if (platform === 'web') {
      keys = browserKeys(req.body?.keys) ?? null
      if (!isPushAddress(token) || !keys) return reply.code(400).send({ error: 'That isn’t a browser’s push address.' })
    } else if (!/^[0-9A-Za-z:_-]{32,4096}$/.test(token)) return reply.code(400).send({ error: 'That isn’t a phone’s token.' })
    await db.query(
      `INSERT INTO push_devices (token, platform, user_id, web_keys) VALUES ($1, $2, $3, $4)
       ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform, web_keys = EXCLUDED.web_keys, seen_at = now()`,
      [token, platform, req.user.id, keys ? JSON.stringify(keys) : null],
    )
    return { ok: true }
  })

  /** The server's public key a browser subscribes with (ADR 0270), made the first time anyone asks. */
  app.get('/api/push/web-key', async (req, reply) => {
    if (!req.user) return reply.code(401).send({ error: 'Sign in first.' })
    reply.header('cache-control', 'no-store')
    return { key: await web.publicKey() }
  })

  app.delete<{ Body: { token?: unknown } }>('/api/push/device', async (req, reply) => {
    if (!req.user) return reply.code(401).send({ error: 'Sign in first.' })
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : ''
    await db.query('DELETE FROM push_devices WHERE token = $1 AND user_id = $2', [token, req.user.id])
    return { ok: true }
  })

  app.get('/api/push/status', async (req, reply): Promise<PushStatus> => {
    reply.header('cache-control', 'no-store')
    const { ios: apple, android } = push.ready
    if (!req.user) return { configured: push.configured, apple, android, phones: 0, found: false }
    const me = await personByEmail(db.reads, req.user.email)
    const { rows } = await db.reads.query<{ n: number }>('SELECT count(*)::int AS n FROM push_devices WHERE user_id = $1', [req.user.id])
    return { configured: push.configured, apple, android, phones: rows[0]?.n ?? 0, found: !!me }
  })

  app.post('/api/push/test', async (req, reply) => {
    if (!req.user) return reply.code(401).send({ error: 'Sign in first.' })
    const me = await personByEmail(db, req.user.email)
    const phones = me ? await phonesOf(db, me.id) : await devicesOfAccount(db, req.user.id)
    if (!phones.length) return reply.code(409).send({ error: 'No phone or browser of yours has notifications allowed yet.' })
    if (!phones.some((d) => push.ready[d.platform])) return reply.code(409).send({ error: 'The key your phone’s push service needs isn’t on the server yet, so nothing can be sent.' })
    const { sent, problem } = await sendToPhones(db, push, phones, {
      title: 'Yours now',
      body: 'This is how a job given to you shows here.',
      open: '#notifications',
      group: 'test',
    })
    if (!sent) return reply.code(502).send({ error: `It didn’t reach your phone or browser. ${problem ?? ''}`.trim() })
    return { sent }
  })
}
