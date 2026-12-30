import { createDecipheriv, createECDH, generateKeyPairSync, hkdfSync, randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { dayCardFace, DAY_CARD_SAMPLE, dayCardWords } from '@sh/shared'
import { readFileSync } from 'node:fs'
import { liveActivity } from '../src/push/apns.ts'
import { Fcm, fcmFromEnv } from '../src/push/fcm.ts'
import type { LiveCardShown } from '../src/push/service.ts'
import { PushSender, SETTLE_MS } from '../src/push/sender.ts'
import { Pushers, type Channel, type PushMessage, type PushResult } from '../src/push/service.ts'
import { isPushAddress, WebPush } from '../src/push/webpush.ts'
import { IPHONE, server, staff, WINDOWS } from './people.ts'

/**
 * Phone notifications (ADR 0267): a job's stage given to someone goes to their iPhone once per hand-over, only with the
 * office's switch on, never to whoever gave it, and not at all if it was given on or taken back before it went.
 */

class FakeApple implements Channel {
  configured = true
  sent: { token: string; message: PushMessage }[] = []
  gone = new Set<string>()
  async send(token: string, message: PushMessage): Promise<PushResult> {
    if (this.gone.has(token)) return { ok: false, gone: true, problem: 'Apple said 410 (Unregistered)' }
    this.sent.push({ token, message })
    return { ok: true }
  }
}

const PHONE = 'a1'.repeat(32)

async function setUp() {
  const apple = new FakeApple()
  const { app, db } = await server({ push: { ios: apple } })
  const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
  const aoife = await staff(app, db, 'Aoife Byrne', IPHONE, 'phone-a1b2c3')
  const person = { phone: null, skills: [], dayRateCents: 25000, notes: '' }
  await colly.send('person.upsert', { id: 'aoife', name: 'Aoife Byrne', kind: 'staff', email: 'Aoife@sessionhire.com', ...person })
  await colly.send('project.create', { id: 'j1', name: 'Harbour Lights', clientId: null, venueId: null, status: 'enquiry', notes: '' })
  await colly.send('phase.add', { id: 'show1', projectId: 'j1', name: 'Show', start: '2031-03-04', end: '2031-03-04', venueId: null, notes: '' })
  await colly.send('project.create', { id: 'j2', name: 'Autumn Gala', clientId: null, venueId: null, status: 'enquiry', notes: '' })
  // Settled: as the hand-over would be a little later.
  const later = () => new Date(Date.now() + SETTLE_MS + 1000)
  const settle = () => new PushSender(db, new Pushers({ ios: apple }), { now: later }).kick()
  const give = async (who: typeof colly, projectId: string, ownerId: string | null, steps = ['quote', 'confirmed']) => {
    for (const step of steps) expect((await who.send('jobStep.set', { projectId, step, ownerId, by: null } as never)).status).toBe('applied')
  }
  const sent = async () => (await db.query<{ id: string; state: string; phones: number }>('SELECT id, state, phones FROM push_sent ORDER BY at, id')).rows
  return { app, db, apple, colly, aoife, settle, give, sent }
}

describe('phone notifications', () => {
  it("keep the phone an account has the app on, and forget it on signing out", async () => {
    const { app, db, aoife } = await setUp()
    expect((await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: PHONE } })).statusCode).toBe(401)
    expect((await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: 'nope' }, cookies: aoife.cookies })).statusCode).toBe(400)
    expect((await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: PHONE }, cookies: aoife.cookies })).statusCode).toBe(200)
    const status = await app.inject({ url: '/api/push/status', cookies: aoife.cookies })
    expect(status.json()).toEqual({ configured: true, apple: true, android: false, phones: 1, found: true })
    expect((await app.inject({ method: 'DELETE', url: '/api/push/device', payload: { token: PHONE }, cookies: aoife.cookies })).statusCode).toBe(200)
    expect((await db.query('SELECT 1 FROM push_devices')).rows).toHaveLength(0)
  })

  it("send nothing while the switch is off, and nothing piles up to go once it's on", async () => {
    const { app, apple, colly, aoife, settle, give, sent } = await setUp()
    await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: PHONE }, cookies: aoife.cookies })
    await give(colly, 'j1', 'aoife')
    await settle()
    expect(apple.sent).toEqual([])
    expect((await sent()).map((s) => s.state)).toEqual(['off'])
    expect((await colly.send('push.use', { on: true })).status).toBe('applied')
    await settle()
    expect(apple.sent).toEqual([])
  })

  it("send a stage given to someone to their phone once, opening the job, never to whoever gave it", async () => {
    const { app, apple, colly, aoife, settle, give, sent } = await setUp()
    await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: PHONE }, cookies: aoife.cookies })
    await colly.send('push.use', { on: true })
    // The Board gives each open task of the stage in its own change: one notification for the lot.
    await give(colly, 'j1', 'aoife')
    await settle()
    expect(apple.sent).toEqual([{ token: PHONE, message: { title: 'Yours now', body: 'Quoting on Harbour Lights, Tue 4 Mar 2031', open: '#jobs/j1', group: 'job-j1' } }])
    await settle()
    expect(apple.sent).toHaveLength(1)
    expect((await sent()).map((s) => [s.state, s.phones])).toEqual([['sent', 1]])

    // Taking one herself is her own change.
    await give(aoife, 'j2', 'aoife', ['quote'])
    await settle()
    expect(apple.sent).toHaveLength(1)
  })

  it('send nothing for a stage given on or taken back before it went, and forget a phone Apple says is gone', async () => {
    const { app, db, apple, colly, aoife, settle, give, sent } = await setUp()
    await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: PHONE }, cookies: aoife.cookies })
    await colly.send('push.use', { on: true })
    await give(colly, 'j1', 'aoife')
    await give(colly, 'j1', null)
    await settle()
    expect(apple.sent).toEqual([])
    expect((await sent()).map((s) => s.state)).toEqual(['moved'])

    apple.gone.add(PHONE)
    await give(colly, 'j2', 'aoife', ['quote'])
    await settle()
    expect((await sent()).map((s) => s.state)).toEqual(['moved', 'failed'])
    expect((await db.query('SELECT 1 FROM push_devices')).rows).toHaveLength(0)
  })

  it('send tasks given to someone as one, opening their to-do list, only the ones still theirs, and nothing while the switch is off (ADR 0294)', async () => {
    const { app, db, apple, colly, aoife, settle, sent } = await setUp()
    await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: PHONE }, cookies: aoife.cookies })
    const task = (id: string, title: string, ownerId: string | null) => colly.send('task.save', { id, title, note: '', jobId: null, ownerId, dueOn: null } as never)
    // Off: written down as dealt with, and nothing goes once it's on.
    expect((await task('t0', 'Sweep the bay', 'aoife')).status).toBe('applied')
    await settle()
    expect(apple.sent).toEqual([])
    expect((await sent()).map((s) => s.state)).toEqual(['off'])
    await colly.send('push.use', { on: true })
    await settle()
    expect(apple.sent).toEqual([])
    // Later, as the next would be: what was given before has gone by.
    await db.query(`UPDATE mutations SET received_at = received_at - interval '1 minute'`)
    await db.query(`UPDATE changes SET at = at - interval '1 minute'`)

    await task('t1', 'Fix 2 × SM58', null)
    expect((await colly.send('task.give', { id: 't1', ownerId: 'aoife' } as never)).status).toBe('applied')
    await settle()
    expect(apple.sent).toEqual([{ token: PHONE, message: { title: 'Yours now', body: 'Fix 2 × SM58', open: '#home/todo', group: 'todo' } }])
    await settle()
    expect(apple.sent).toHaveLength(1)

    // Taking one herself is her own change; one given and taken back before it went says nothing.
    await db.query(`UPDATE mutations SET received_at = received_at - interval '1 minute'`)
    await db.query(`UPDATE changes SET at = at - interval '1 minute'`)
    await task('t2', 'Count the cables', null)
    expect((await aoife.send('task.give', { id: 't2', ownerId: 'aoife' } as never)).status).toBe('applied')
    await task('t3', 'Coil the looms', 'aoife')
    await colly.send('task.give', { id: 't3', ownerId: null } as never)
    await settle()
    expect(apple.sent).toHaveLength(1)
    expect((await sent()).map((s) => s.state)).toEqual(['off', 'sent', 'moved'])
  })

  it('send nothing when two people, or two jobs, are made one: it was theirs already (ADR 0305)', async () => {
    const { app, apple, colly, aoife, settle, give, sent } = await setUp()
    await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: PHONE }, cookies: aoife.cookies })
    await colly.send('push.use', { on: true })
    // On her other record, which has no phone: a stage and a task.
    await colly.send('person.upsert', { id: 'twice', name: 'Aoifebyrne', kind: 'staff', email: null, phone: null, skills: [], dayRateCents: null, notes: '' })
    await give(colly, 'j1', 'twice')
    expect((await colly.send('task.save', { id: 't1', title: 'Fix 2 × SM58', note: '', jobId: null, ownerId: 'twice', dueOn: null } as never)).status).toBe('applied')
    expect((await colly.send('person.merge', { id: 'aoife', from: ['twice'] })).status).toBe('applied')
    await settle()
    expect(apple.sent).toEqual([])
    // Her stage on Harbour Lights, which becomes part of Autumn Gala.
    expect((await colly.send('project.merge', { id: 'j2', name: 'Autumn Gala', from: ['j1'] })).status).toBe('applied')
    await settle()
    expect(apple.sent).toEqual([])
    expect(await sent()).toEqual([])
  })

  it('fold the tasks one person gives another close together into one notification (ADR 0294)', async () => {
    const { app, apple, colly, aoife, settle } = await setUp()
    await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: PHONE }, cookies: aoife.cookies })
    await colly.send('push.use', { on: true })
    for (const [id, title] of [['a', 'Fix 2 × SM58'], ['b', 'Count the cables'], ['c', 'Coil the looms']])
      expect((await colly.send('task.save', { id, title, note: '', jobId: null, ownerId: 'aoife', dueOn: null } as never)).status).toBe('applied')
    // One ticked off before it went isn't counted.
    expect((await aoife.send('task.done', { id: 'c', done: true } as never)).status).toBe('applied')
    await settle()
    expect(apple.sent.map((s) => s.message.body)).toEqual(['2 tasks on your to-do list: Fix 2 × SM58 and Count the cables'])
  })

  it('send a crew offer to the phone of whoever it is offered to once its Undo wait is over, and not one taken back or answered', async () => {
    const { app, db, apple, colly, aoife, sent } = await setUp()
    await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: PHONE }, cookies: aoife.cookies })
    await colly.send('push.use', { on: true })
    const call = { projectId: 'j1', phaseId: null, project: 'Harbour Lights', phase: '', venue: '', role: 'Audio tech', callTime: '08:00', needed: 2, dayRateCents: 25000, details: '', replyBy: null }
    expect((await colly.send('call.create', { ...call, id: 'c1', start: '2031-03-07', end: '2031-03-08' })).status).toBe('applied')
    expect((await colly.send('offer.send', { id: 'o1', callId: 'c1', personId: 'aoife', override: false })).status).toBe('applied')
    // Still in its Undo wait: nothing goes.
    await new PushSender(db, new Pushers({ ios: apple }), { now: () => new Date() }).kick()
    expect(apple.sent).toEqual([])
    const gone = () => new PushSender(db, new Pushers({ ios: apple }), { now: () => new Date(Date.now() + 60_000) }).kick()
    await gone()
    expect(apple.sent).toEqual([{ token: PHONE, message: { title: 'Offered', body: 'Audio tech on Harbour Lights, Fri 7 Mar 2031 to Sat 8 Mar 2031', open: '#home', group: 'offer-o1' } }])
    await gone()
    expect(apple.sent).toHaveLength(1)

    // Answered before it went: nothing to ask.
    expect((await colly.send('call.create', { ...call, id: 'c2', start: '2031-03-09', end: '2031-03-09' })).status).toBe('applied')
    expect((await colly.send('offer.send', { id: 'o2', callId: 'c2', personId: 'aoife', override: false })).status).toBe('applied')
    await db.query(`UPDATE offers SET status = 'accepted' WHERE id = 'o2'`)
    await gone()
    expect(apple.sent).toHaveLength(1)
    expect((await sent()).filter((s) => s.id.startsWith('offer:')).map((s) => [s.id, s.state])).toEqual([['offer:o1', 'sent']])
  })

  it("send a test to the presser's own phones only, whatever the switch says", async () => {
    const { app, apple, colly, aoife } = await setUp()
    expect((await app.inject({ method: 'POST', url: '/api/push/test', cookies: aoife.cookies })).json()).toEqual({ error: expect.stringContaining('No phone') })
    await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: PHONE }, cookies: aoife.cookies })
    const res = await app.inject({ method: 'POST', url: '/api/push/test', cookies: aoife.cookies })
    expect(res.json()).toEqual({ sent: 1 })
    expect(apple.sent.map((s) => s.token)).toEqual([PHONE])
    expect((await app.inject({ method: 'POST', url: '/api/push/test', cookies: colly.cookies })).statusCode).toBe(409)
  })
})

describe('phone notifications on Android and in browsers (ADR 0270)', () => {
  it('go to an Android phone through Firebase, and a browser through its push service, beside the iPhone', async () => {
    const apple = new FakeApple()
    const android = new FakeApple()
    const { app, db } = await server({ push: { ios: apple, android } })
    const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
    const aoife = await staff(app, db, 'Aoife Byrne', IPHONE, 'phone-a1b2c3')
    await colly.send('person.upsert', { id: 'aoife', name: 'Aoife Byrne', kind: 'staff', email: 'aoife@sessionhire.com', phone: null, skills: [], dayRateCents: 25000, notes: '' })
    const fcmToken = 'dGhpcyBpcyBhIHRva2Vu:APA91b' + 'x'.repeat(40)
    expect((await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: fcmToken, platform: 'android' }, cookies: aoife.cookies })).statusCode).toBe(200)
    expect((await app.inject({ url: '/api/push/status', cookies: aoife.cookies })).json()).toEqual({ configured: true, apple: true, android: true, phones: 1, found: true })

    // A browser's address must be a push service's: never anywhere else the server could be pointed at.
    const browser = ECDH()
    const keys = { p256dh: browser.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') }
    const nowhere = await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: 'https://example.com/hook', platform: 'web', keys }, cookies: aoife.cookies })
    expect(nowhere.statusCode).toBe(400)
    const noKeys = await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: 'https://fcm.googleapis.com/fcm/send/abc', platform: 'web' }, cookies: aoife.cookies })
    expect(noKeys.statusCode).toBe(400)
    expect((await app.inject({ url: '/api/push/web-key' })).statusCode).toBe(401)
    const key = (await app.inject({ url: '/api/push/web-key', cookies: aoife.cookies })).json<{ key: string }>().key
    expect(Buffer.from(key, 'base64url')).toHaveLength(65)
    // The same key the next time, and kept out of the export.
    expect((await app.inject({ url: '/api/push/web-key', cookies: colly.cookies })).json()).toEqual({ key })
    const endpoint = 'https://fcm.googleapis.com/fcm/send/browser-1'
    expect((await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: endpoint, platform: 'web', keys }, cookies: aoife.cookies })).statusCode).toBe(200)

    const posted: { url: string; headers: Record<string, string>; body: Buffer }[] = []
    const web = new WebPush(db, 'https://server.example', async (url, init) => {
      posted.push({ url: String(url), headers: init!.headers as Record<string, string>, body: Buffer.from(init!.body as Uint8Array) })
      return new Response(null, { status: 201 })
    })
    await web.load()
    await colly.send('push.use', { on: true })
    await colly.send('project.create', { id: 'j1', name: 'Harbour Lights', clientId: null, venueId: null, status: 'enquiry', notes: '' })
    await colly.send('jobStep.set', { projectId: 'j1', step: 'quote', ownerId: 'aoife', by: null } as never)
    await new PushSender(db, new Pushers({ ios: apple, android, web }), { now: () => new Date(Date.now() + SETTLE_MS + 1000) }).kick()

    expect(android.sent).toEqual([{ token: fcmToken, message: expect.objectContaining({ title: 'Yours now', open: '#jobs/j1' }) }])
    expect(posted.map((p) => p.url)).toEqual([endpoint])
    expect(posted[0]!.headers['content-encoding']).toBe('aes128gcm')
    expect(posted[0]!.headers.authorization).toMatch(new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${key}$`))
    expect(JSON.parse(decrypt(posted[0]!.body, browser, keys.auth).toString())).toEqual({ title: 'Yours now', body: 'Quoting on Harbour Lights', open: '#jobs/j1', group: 'job-j1' })
    expect((await db.query<{ state: string; phones: number }>('SELECT state, phones FROM push_sent')).rows).toEqual([{ state: 'sent', phones: 2 }])
  })

  it("sign in to Google with Firebase's key, and forget a phone Firebase no longer knows", async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const account = { project_id: 'session-hire', client_email: 'push@session-hire.iam.gserviceaccount.com', private_key: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString() }
    expect(fcmFromEnv({ FCM_SERVICE_ACCOUNT: Buffer.from(JSON.stringify(account)).toString('base64') })).toEqual(account)
    expect(fcmFromEnv({ FCM_SERVICE_ACCOUNT: JSON.stringify(account) })).toEqual(account)
    expect(fcmFromEnv({})).toBeUndefined()
    const calls: { url: string; body: string }[] = []
    let answer: Response = new Response('{}', { status: 200 })
    const fcm = new Fcm(account, async (url, init) => {
      calls.push({ url: String(url), body: String(init!.body) })
      if (String(url).includes('oauth2')) return Response.json({ access_token: 'ya29.access', expires_in: 3600 })
      return answer
    })
    const token = 'phone-1:APA91b' + 'y'.repeat(40)
    expect(await fcm.send(token, { title: 'Yours now', body: 'Quoting on Harbour Lights', open: '#jobs/j1', group: 'job-j1' })).toEqual({ ok: true })
    expect(calls.map((c) => c.url)).toEqual(['https://oauth2.googleapis.com/token', 'https://fcm.googleapis.com/v1/projects/session-hire/messages:send'])
    expect(new URLSearchParams(calls[0]!.body).get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer')
    expect(JSON.parse(calls[1]!.body)).toEqual({
      message: {
        token,
        notification: { title: 'Yours now', body: 'Quoting on Harbour Lights' },
        data: { open: '#jobs/j1' },
        android: { priority: 'high', ttl: '86400s', collapse_key: 'job-j1', notification: { channel_id: 'jobs', icon: 'ic_stat_notify', tag: 'job-j1' } },
      },
    })
    answer = Response.json({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }, { status: 404 })
    expect(await fcm.send(token, { title: 'Yours now', body: 'x' })).toEqual({ ok: false, gone: true, problem: 'Google said 404 (UNREGISTERED)' })
    // The access is kept: Google was asked once.
    expect(calls.filter((c) => c.url.includes('oauth2'))).toHaveLength(1)
  })

  /**
   * The live card (ADR 0346) is read by two apps that aren't built with this: what's sent has to have every name they read,
   * or an iPhone puts up no card at all and says nothing.
   */
  it('send a live card by the names the two apps read it by', async () => {
    const until = Date.now() + 3 * 3_600_000
    const card: LiveCardShown = { event: 'start', id: 'o1.2027-01-12', key: 'k', face: dayCardFace(DAY_CARD_SAMPLE), open: '/f/me/sheet/c1', until, at: '05:30', alert: dayCardWords(DAY_CARD_SAMPLE) }
    const read = (file: string) => readFileSync(new URL(`../../app/${file}`, import.meta.url), 'utf8')
    const [state, attributes] = read('ios/App/CallCard/CallCardAttributes.swift').split('struct ContentState')[1]!.split('\n    }\n')
    const vars = (swift: string) => [...swift.matchAll(/^\s*var (\w+): /gm)].map((m) => m[1]!).sort()
    const { aps } = liveActivity(card, 1) as unknown as { aps: Record<string, object> }
    expect(Object.keys(aps['content-state']!).sort()).toEqual(vars(state!))
    expect(Object.keys(aps.attributes!).sort()).toEqual(vars(attributes!))
    expect(aps).toMatchObject({ timestamp: 1, event: 'start', 'attributes-type': 'CallCardAttributes', 'stale-date': Math.floor(until / 1000), alert: { title: 'Call 07:30 · Test job', sound: 'default' } })
    // Apple takes 4 KB at most, with every line as long as it can be.
    const long = 'Ó'.repeat(400)
    expect(Buffer.byteLength(JSON.stringify(liveActivity({ ...card, face: dayCardFace({ job: long, part: long, call: '07:30', venue: long, next: long }), alert: undefined }, 1)))).toBeLessThan(3000)

    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const sent: { message: { data: Record<string, unknown>; android: { priority: string }; notification?: unknown } }[] = []
    const fcm = new Fcm({ project_id: 'p', client_email: 'e', private_key: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString() }, async (url, init) => {
      if (String(url).includes('oauth2')) return Response.json({ access_token: 'a', expires_in: 3600 })
      sent.push(JSON.parse(String(init!.body)))
      return Response.json({})
    })
    const token = 'phone-1:APA91b' + 'y'.repeat(40)
    await fcm.live(token, card)
    await fcm.live(token, { event: 'end', id: card.id })
    const [up, down] = sent.map((s) => s.message)
    expect(up).toMatchObject({ android: { priority: 'high' }, data: { card: card.id, title: 'Call 07:30 · Test job', short: '07:30', alert: '1', until: String(until) } })
    // Words only: with a notification of Firebase's own the app would never be asked to draw it. And Firebase takes only text.
    expect(up!.notification).toBeUndefined()
    expect(Object.values(up!.data).every((v) => typeof v === 'string')).toBe(true)
    expect(down!.data).toEqual({ card: card.id, event: 'end' })
    const java = read('android/app/src/main/java/com/sessionhire/app/CallCards.java')
    for (const [, name] of java.matchAll(/(?:data\.get\(|text\(data, )"(\w+)"/g)) expect(Object.keys(up!.data), name).toContain(name)
  })

  it('know a browser push service from anywhere else', () => {
    for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-db5p.notify.windows.com/w/?token=x'])
      expect(isPushAddress(ok)).toBe(true)
    for (const no of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://evil.com/fcm.googleapis.com', 'https://notify.windows.com.evil.com/x', 'https://localhost/x', 'not a url'])
      expect(isPushAddress(no)).toBe(false)
  })
})

/** A browser's side of RFC 8291, to read what the server wrote for it. */
function decrypt(body: Buffer, browser: ReturnType<typeof createECDH>, auth: string): Buffer {
  const salt = body.subarray(0, 16)
  const idLength = body.readUInt8(20)
  const theirs = body.subarray(21, 21 + idLength)
  const sealed = body.subarray(21 + idLength)
  const shared = browser.computeSecret(theirs)
  const ikm = Buffer.from(hkdfSync('sha256', shared, Buffer.from(auth, 'base64url'), Buffer.concat([Buffer.from('WebPush: info\0'), browser.getPublicKey(), theirs]), 32))
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16))
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12))
  const decipher = createDecipheriv('aes-128-gcm', cek, nonce)
  decipher.setAuthTag(sealed.subarray(sealed.length - 16))
  const plain = Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - 16)), decipher.final()])
  expect(plain[plain.length - 1]).toBe(2)
  return plain.subarray(0, plain.length - 1)
}

function ECDH() {
  const key = createECDH('prime256v1')
  key.generateKeys()
  return key
}
