import { addDays, DAY_CARD_LEAD_MS, irishMoment, irishToday, siteTimeId } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { COOKIE, sha } from '../src/crew/sign-in-sessions.ts'
import { CARD_SETTLE_MS } from '../src/push/day-cards.ts'
import type { Channel, PushMessage, PushResult } from '../src/push/service.ts'
import { ANDROID, IPHONE, server, staff, WINDOWS } from './people.ts'

/**
 * Today's job on the phone of everyone booked (ADR 0345): once, two hours before the call, only for a confirmed booking
 * with a call time, only with the office's own switch on; a move or a cancellation says so once, and nothing else does.
 */

class FakePhones implements Channel {
  configured = true
  sent: { token: string; message: PushMessage }[] = []
  gone = new Set<string>()
  async send(token: string, message: PushMessage): Promise<PushResult> {
    if (this.gone.has(token)) return { ok: false, gone: true, problem: 'Apple said 410 (Unregistered)' }
    this.sent.push({ token, message })
    return { ok: true }
  }
  take = () => this.sent.splice(0).map((s) => s.message)
}

const HERS = 'b2'.repeat(32)
const STAFFS = 'c3'.repeat(32)
const today = irishToday()
const thu = addDays(today, 2)
const CIARA = 'ciara-signed-in-here'

async function setUp({ on = true } = {}) {
  const phones = new FakePhones()
  const clock = { at: irishMoment(today, '07:30') - DAY_CARD_LEAD_MS - 60_000 }
  const { app, db } = await server({ push: { ios: phones }, dayCards: { now: () => new Date(clock.at) } })
  const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
  const ok = async (name: string, args: object) => expect(await colly.send(name as never, args as never), name).toMatchObject({ status: 'applied' })
  const person = { phone: null, skills: [], dayRateCents: 25000, notes: '' }
  await ok('person.upsert', { id: 'ciara', name: 'Ciara Walsh', kind: 'freelancer', email: 'ciara@example.ie', ...person })
  await ok('links.signIn', { on: true })
  await ok('venue.upsert', { id: 'rds', name: 'RDS Main Hall', address: '', notes: '' })
  await ok('venue.upsert', { id: 'arena', name: '3Arena', address: '', notes: '' })
  await ok('project.create', { id: 'j1', name: 'Harbour Lights', clientId: null, venueId: 'rds', status: 'confirmed', notes: '' })
  await ok('phase.add', { id: 'in', projectId: 'j1', name: 'Load in', start: today, end: thu, venueId: null, notes: '' })
  const call = (id: string, over: object = {}) =>
    ok('call.create', { id, projectId: 'j1', phaseId: 'in', project: 'Harbour Lights', phase: 'Load in', venue: '', role: 'Audio tech', start: today, end: thu, callTime: '07:30', callTimes: { [thu]: '14:00' }, needed: 1, dayRateCents: 25000, details: '', replyBy: null, ...over })
  await call('c1')
  /** Booked straight into the table: how someone comes to be booked is tested elsewhere. */
  const book = (id: string, callId: string, days: string[], status = 'confirmed', personId = 'ciara') =>
    db.query(`INSERT INTO offers (id, call_id, person_id, status, days) VALUES ($1, $2, $3, $4, $5)`, [id, callId, personId, status, JSON.stringify(days)])
  await db.query(`INSERT INTO crew_sessions (id, person_id, email, expires_at) VALUES ($1, 'ciara', 'ciara@example.ie', now() + interval '1 day')`, [sha(CIARA)])
  const cookies = { [COOKIE]: CIARA }
  const register = (token = HERS) => app.inject({ method: 'POST', url: '/f/me/phone', headers: { 'user-agent': ANDROID }, payload: { token, platform: 'ios' }, cookies })
  const look = async (ms?: number) => {
    if (ms !== undefined) clock.at = ms
    await app.dayCards.kick()
  }
  /** A change, seen and then left to stand. */
  const settle = async () => {
    await look()
    await look(clock.at + CARD_SETTLE_MS)
  }
  if (on) await ok('push.dayCards', { on: true })
  const kept = async () => (await db.query<{ id: string; state: string; phones: number }>('SELECT id, state, phones FROM day_cards ORDER BY id')).rows
  return { app, db, phones, clock, colly, ok, call, book, cookies, register, look, settle, kept }
}
const DUE = irishMoment(today, '07:30') - DAY_CARD_LEAD_MS

describe('a call on the phone of whoever is booked', () => {
  it('goes once, two hours before, to a freelancer signed in there, opening their call sheet', async () => {
    const { phones, book, register, look, kept } = await setUp()
    await book('o1', 'c1', [today, thu])
    expect((await register()).statusCode).toBe(200)
    await look()
    expect(phones.take()).toEqual([])
    await look(DUE)
    await look(DUE + 60_000)
    const day = new Date(`${thu}T12:00:00Z`).toUTCString().slice(0, 3)
    expect(phones.take()).toEqual([
      {
        title: 'Call 07:30 · Harbour Lights',
        body: `Load in · Audio tech\nRDS Main Hall\nNext: ${day}, call 14:00, same place`,
        open: '/f/me/sheet/c1',
        group: `day-${siteTimeId('o1', today)}`,
        channel: 'calls',
        until: irishMoment(today, '09:30'),
      },
    ])
    expect(await kept()).toEqual([{ id: siteTimeId('o1', today), state: 'up', phones: 1 }])
    // Two hours after the call it's over, and nothing says so.
    await look(irishMoment(today, '09:30'))
    expect(phones.take()).toEqual([])
    expect((await kept())[0]!.state).toBe('over')
  })

  it('goes to staff in the app, opening the job, whatever the switch for work given to them says', async () => {
    const { app, db, phones, ok, book, look } = await setUp()
    const aoife = await staff(app, db, 'Aoife Byrne', IPHONE, 'phone-a1b2c3')
    await ok('person.upsert', { id: 'aoife', name: 'Aoife Byrne', kind: 'staff', email: 'aoife@sessionhire.com', phone: null, skills: [], dayRateCents: null, notes: '' })
    await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: STAFFS }, cookies: aoife.cookies })
    await book('o2', 'c1', [today], 'confirmed', 'aoife')
    await look(DUE)
    expect(phones.take()).toMatchObject([{ title: 'Call 07:30 · Harbour Lights', open: '#jobs/j1' }])
  })

  it('sends nothing for an offer, a yes not confirmed, a held day, a day with no call time, or once they are there', async () => {
    const { phones, db, ok, call, book, register, look, kept } = await setUp()
    await register()
    await call('none', { callTime: null, callTimes: undefined })
    await ok('project.create', { id: 'held', name: 'Autumn Gala', clientId: null, venueId: null, status: 'quoted', notes: '' })
    await call('hold', { projectId: 'held', phaseId: null })
    await call('there')
    await book('asked', 'c1', [today], 'offered')
    await book('said-yes', 'c1', [today], 'accepted')
    await book('no-time', 'none', [today])
    await book('on-hold', 'hold', [today])
    await book('here', 'there', [today])
    await db.query(`INSERT INTO site_times (id, offer_id, day, arrived) VALUES ($1, 'here', $2, '05:20')`, [siteTimeId('here', today), today])
    await look(DUE)
    expect(phones.take()).toEqual([])
    expect(await kept()).toEqual([])
    // Too late once the call has gone by.
    await db.query('DELETE FROM site_times')
    await look(irishMoment(today, '07:30'))
    expect(phones.take()).toEqual([])
  })

  it('keeps nothing while off or with no phone, and sends to one turned on before the call', async () => {
    const { phones, ok, book, register, look, kept } = await setUp({ on: false })
    await book('o1', 'c1', [today])
    await look(DUE)
    // Nobody is asked while it's off.
    expect((await register()).statusCode).toBe(404)
    await ok('push.dayCards', { on: true })
    await look()
    expect(await kept()).toEqual([])
    expect((await register()).statusCode).toBe(200)
    await look()
    expect(phones.take()).toHaveLength(1)
  })

  it('says a new time or place once it has stood, once, and nothing for one put back or for what is next', async () => {
    const { phones, clock, db, book, register, look, settle } = await setUp()
    await book('o1', 'c1', [today, thu])
    await register()
    await look(DUE)
    phones.take()
    // Typed wrong and put right before it had stood.
    await db.query(`UPDATE crew_calls SET call_time = '17:30' WHERE id = 'c1'`)
    await look()
    await db.query(`UPDATE crew_calls SET call_time = '07:30' WHERE id = 'c1'`)
    await look(clock.at + CARD_SETTLE_MS)
    expect(phones.take()).toEqual([])

    await db.query(`UPDATE crew_calls SET call_time = '09:00' WHERE id = 'c1'`)
    await settle()
    await settle()
    expect(phones.take()).toMatchObject([{ title: 'Call 09:00 (was 07:30) · Harbour Lights', group: `day-${siteTimeId('o1', today)}` }])
    await db.query(`UPDATE phases SET venue_id = 'arena' WHERE id = 'in'`)
    await settle()
    expect(phones.take()).toMatchObject([{ title: 'Call 09:00 · Harbour Lights', body: expect.stringContaining('Now at 3Arena') }])
    // Only what's next: put right without a word.
    await db.query(`UPDATE crew_calls SET call_times = NULL WHERE id = 'c1'`)
    await settle()
    expect(phones.take()).toEqual([])
    expect((await db.query<{ next: string }>(`SELECT card->>'next' AS next FROM day_cards`)).rows[0]!.next).toContain('call 09:00')
  })

  it("says a cancelled job is off, and that they're off one still going ahead, but not their own Can't make it", async () => {
    const { phones, db, book, call, register, look, settle, kept } = await setUp()
    await call('c2')
    await call('c3')
    await book('job', 'c1', [today])
    await book('role', 'c2', [today])
    await book('own', 'c3', [today])
    await register()
    await look(DUE)
    expect(phones.take()).toHaveLength(3)
    await db.query(`UPDATE offers SET status = 'pulled-out' WHERE id = 'own'`)
    await db.query(`UPDATE offers SET status = 'cancelled' WHERE id = 'role'`)
    await settle()
    expect(phones.take()).toMatchObject([{ title: "You're off Harbour Lights", open: '/f/me' }])
    await db.query(`UPDATE projects SET status = 'cancelled' WHERE id = 'j1'`)
    // Undo inside its half minute: nothing said.
    await look()
    await db.query(`UPDATE projects SET status = 'confirmed' WHERE id = 'j1'`)
    await settle()
    expect(phones.take()).toEqual([])
    await db.query(`UPDATE projects SET status = 'cancelled' WHERE id = 'j1'`)
    await settle()
    expect(phones.take()).toMatchObject([{ title: 'Not going ahead · Harbour Lights' }])
    expect((await kept()).map((k) => k.state).sort()).toEqual(['off', 'off', 'over'])
  })

  it('needs the sign-in, not the link, and forgets the phone with it', async () => {
    const { app, db, phones, book, cookies, register, look } = await setUp()
    await book('o1', 'c1', [today])
    const { rows } = await db.query<{ link_token: string }>(`SELECT link_token FROM people WHERE id = 'ciara'`)
    const link = rows[0]!.link_token
    expect((await app.inject({ method: 'POST', url: `/f/${link}/phone`, payload: { token: HERS, platform: 'ios' } })).statusCode).toBe(404)
    expect((await app.inject({ url: `/f/${link}` })).body).not.toContain('id="call-here"')
    // From another site's page.
    expect((await app.inject({ method: 'POST', url: '/f/me/phone', headers: { origin: 'https://elsewhere.example' }, payload: { token: HERS, platform: 'ios' }, cookies })).statusCode).toBe(404)
    expect((await app.inject({ url: '/f/me', cookies })).body).toContain('id="call-here"')

    await register()
    expect((await db.query('SELECT 1 FROM push_devices')).rows).toHaveLength(1)
    expect((await app.inject({ method: 'POST', url: '/f/me/phone/off', payload: { token: HERS }, cookies })).statusCode).toBe(200)
    expect((await db.query('SELECT 1 FROM push_devices')).rows).toHaveLength(0)
    await register()
    // A sign-in that has run out is sent nothing, though its phone is still written down.
    await db.query(`UPDATE crew_sessions SET expires_at = now() - interval '1 minute'`)
    await look(DUE)
    expect(phones.take()).toEqual([])
    await db.query(`UPDATE crew_sessions SET expires_at = now() + interval '1 day'`)
    await app.inject({ method: 'POST', url: '/signin/out', cookies })
    expect((await db.query('SELECT 1 FROM push_devices')).rows).toHaveLength(0)
  })

  it('never brings a freelancer the notifications staff get, and a test shows the presser what a call looks like', async () => {
    const { app, db, phones, colly, ok, register } = await setUp()
    await register()
    await ok('push.use', { on: true })
    const { phonesOf } = await import('../src/push/sender.ts')
    expect(await phonesOf(db, 'ciara')).toEqual([])
    await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: STAFFS }, cookies: colly.cookies })
    expect((await app.inject({ method: 'POST', url: '/api/push/test', payload: { what: 'call' }, cookies: colly.cookies })).json()).toEqual({ sent: 1 })
    expect(phones.sent).toMatchObject([{ token: STAFFS, message: { title: 'Call 07:30 · Test job' } }])
  })
})
