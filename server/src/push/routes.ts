import type { PushStatus } from '@sh/shared'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { personByEmail } from '../crew/store.ts'
import type { Db } from '../db.ts'
import { COOKIE, sha } from '../crew/sign-in-sessions.ts'
import { publicOrigin, readCookie, SIGN_IN_LIMIT } from '../http.ts'
import { sendsDayCards, type DayCards } from './day-cards.ts'
import { devicesOfAccount, phonesOf, sendToPhones } from './sender.ts'
import type { PushDevice, PushService } from './service.ts'
import { browserKeys, isPushAddress, type WebPush } from './webpush.ts'

type DeviceBody = { token?: unknown; platform?: unknown; keys?: unknown; live?: unknown } | null
type Device = Required<PushDevice>

/** The phone or browser a page says it's on, or what's wrong with it. */
function readDevice(body: DeviceBody): Device | { error: string } {
  const token = typeof body?.token === 'string' ? body.token.trim() : ''
  if (body?.platform === 'web') {
    const keys = browserKeys(body.keys)
    return isPushAddress(token) && keys ? { token, platform: 'web', keys, live: null } : { error: 'That isn’t a browser’s push address.' }
  }
  if (!/^[0-9A-Za-z:_-]{32,4096}$/.test(token)) return { error: 'That isn’t a phone’s token.' }
  const platform = body?.platform === 'android' ? 'android' : 'ios'
  // Its app can draw a live card (ADR 0346).
  const live = typeof body?.live === 'string' && (platform === 'android' ? body.live === 'yes' : /^[0-9a-f]{32,400}$/i.test(body.live)) ? body.live : null
  return { token, platform, keys: null, live }
}

/**
 * The apps' and browsers' side of notifications (ADR 0267, ADR 0270). The iPhone or Android app, signed in, says which
 * phone it's on (the token Apple or Firebase gave it); a browser someone turns them on in says the address its push
 * service gave it, with its keys. The server keeps each against the account; signing out, or turning them off there,
 * forgets it. Admin › Connections asks how things stand, and "Send me a test" sends to the presser's own phones and
 * browsers alone, whatever the switch says: it reaches nobody else.
 */
export function registerPushRoutes(app: FastifyInstance, { db, push, web, dayCards }: { db: Db; push: PushService; web: WebPush; dayCards: DayCards }) {
  /** Kept as theirs, whoever's it was: a phone belongs to whoever is signed in on it now. */
  const keep = async (d: Device, whose: { user: string } | { person: string; session: string }) => {
    await db.query(
      `INSERT INTO push_devices (token, platform, web_keys, live, user_id, person_id, crew_session) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, person_id = EXCLUDED.person_id, crew_session = EXCLUDED.crew_session,
         platform = EXCLUDED.platform, web_keys = EXCLUDED.web_keys, live = EXCLUDED.live, seen_at = now()`,
      [
        d.token,
        d.platform,
        d.keys ? JSON.stringify(d.keys) : null,
        d.live,
        ...('user' in whose ? [whose.user, null, null] : [null, whose.person, whose.session]),
      ],
    )
    // Someone booked in the next two hours who has only now turned theirs on.
    void dayCards.kick()
  }

  /**
   * A freelancer's phone or browser, from their own page while they're signed in on it (ADR 0345): kept against that
   * sign-in, and forgotten with it. Never by a private link alone, which can be passed on. Nothing is kept while the
   * office doesn't send these, so nobody is asked for what doesn't come.
   */
  const crew = (req: FastifyRequest) => {
    const secret = readCookie(req, COOKIE)
    const origin = req.headers.origin
    const here = !origin || origin === publicOrigin(req) || URL.parse(origin)?.host === (req.headers['x-forwarded-host'] ?? req.headers.host)
    return req.signedInAs && req.pageOwner && secret && here ? { person: req.pageOwner, session: sha(secret) } : undefined
  }
  app.post<{ Params: { token: string }; Body: DeviceBody }>('/f/:token/phone', async (req, reply) => {
    const whose = crew(req)
    if (!whose || !(await sendsDayCards(db.reads))) return reply.code(404).send({ error: 'Not found' })
    const device = readDevice(req.body)
    if ('error' in device) return reply.code(400).send(device)
    await keep(device, whose)
    return { ok: true }
  })
  app.post<{ Params: { token: string }; Body: DeviceBody }>('/f/:token/phone/off', async (req, reply) => {
    const whose = crew(req)
    if (!whose) return reply.code(404).send({ error: 'Not found' })
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : ''
    await db.query('DELETE FROM push_devices WHERE token = $1 AND person_id = $2', [token, whose.person])
    // A live card still up there goes with it.
    void dayCards.kick()
    return { ok: true }
  })

  /**
   * An iPhone that has just put up a live card (ADR 0346) says what to change it by. The app is woken to do it with no page
   * open and so nobody signed in: the key that came with the card is what lets it, and lets it do only this. 404 for a card
   * that's over, which the app then takes down.
   */
  app.post<{ Body: { key?: unknown; token?: unknown } | null }>(
    '/api/push/card',
    // The phone itself, with no page open, let in by the card's key (ADR 0358).
    { config: { public: true, rateLimit: SIGN_IN_LIMIT, anySite: true }, bodyLimit: 4096 },
    async (req, reply) => {
      const { key, token } = req.body ?? {}
      if (typeof key !== 'string' || !/^[\w-]{20,64}$/.test(key) || typeof token !== 'string' || !/^[0-9a-f]{32,400}$/i.test(token))
        return reply.code(400).send({ error: 'That isn’t a card.' })
      return (await dayCards.handedBack(key, token)) ? { ok: true } : reply.code(404).send({ error: 'That card is over.' })
    },
  )

  app.post<{ Body: DeviceBody }>('/api/push/device', async (req, reply) => {
    if (!req.user) return reply.code(401).send({ error: 'Sign in first.' })
    const device = readDevice(req.body)
    if ('error' in device) return reply.code(400).send(device)
    await keep(device, { user: req.user.id })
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
    void dayCards.kick()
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

  app.post<{ Body: { what?: unknown } | null }>('/api/push/test', async (req, reply) => {
    if (!req.user) return reply.code(401).send({ error: 'Sign in first.' })
    const me = await personByEmail(db, req.user.email)
    const phones = me ? await phonesOf(db, me.id) : await devicesOfAccount(db, req.user.id)
    if (!phones.length) return reply.code(409).send({ error: 'No phone or browser of yours has notifications allowed yet.' })
    if (!phones.some((d) => push.ready[d.platform]))
      return reply.code(409).send({ error: 'The key your phone’s push service needs isn’t on the server yet, so nothing can be sent.' })
    // Their call two hours ahead (ADR 0345), or a job given to them.
    const { sent, problem } =
      req.body?.what === 'call'
        ? await dayCards.tryOut(phones)
        : await sendToPhones(db, push, phones, {
            title: 'Yours now',
            body: 'This is how a job given to you shows here.',
            open: '#notifications',
            group: 'test',
          })
    if (!sent) return reply.code(502).send({ error: `It didn’t reach your phone or browser. ${problem ?? ''}`.trim() })
    return { sent }
  })
}
