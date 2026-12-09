import { describe, expect, it } from 'vitest'
import type { PushMessage, PushResult, PushService } from '../src/push/apns.ts'
import { PushSender, SETTLE_MS } from '../src/push/sender.ts'
import { IPHONE, server, staff, WINDOWS } from './people.ts'

/**
 * Phone notifications (ADR 0267): a job's stage given to someone goes to their iPhone once per hand-over, only with the
 * office's switch on, never to whoever gave it, and not at all if it was given on or taken back before it went.
 */

class FakeApple implements PushService {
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
  const { app, db } = await server({ push: apple })
  const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
  const aoife = await staff(app, db, 'Aoife Byrne', IPHONE, 'phone-a1b2c3')
  const person = { phone: null, skills: [], dayRateCents: 25000, notes: '' }
  await colly.send('person.upsert', { id: 'aoife', name: 'Aoife Byrne', kind: 'staff', email: 'Aoife@sessionhire.com', ...person })
  await colly.send('project.create', { id: 'j1', name: 'Harbour Lights', clientId: null, venueId: null, status: 'enquiry', notes: '' })
  await colly.send('phase.add', { id: 'show1', projectId: 'j1', name: 'Show', start: '2031-03-04', end: '2031-03-04', venueId: null, notes: '' })
  await colly.send('project.create', { id: 'j2', name: 'Autumn Gala', clientId: null, venueId: null, status: 'enquiry', notes: '' })
  // Settled: as the hand-over would be a little later.
  const later = () => new Date(Date.now() + SETTLE_MS + 1000)
  const settle = () => new PushSender(db, apple, { now: later }).kick()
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
    expect(status.json()).toEqual({ configured: true, phones: 1, found: true })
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
