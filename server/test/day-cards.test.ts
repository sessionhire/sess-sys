import { addDays, DAY_CARD_LEAD_MS, irishMoment, irishToday, siteTimeId, type SystemStatus } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { COOKIE, sha } from '../src/crew/sign-in-sessions.ts'
import { CARD_SETTLE_MS } from '../src/push/day-cards.ts'
import { readAlerts } from '../src/status-alerts.ts'
import type { Channel, LiveCard, LiveCardShown, PushMessage, PushResult } from '../src/push/service.ts'
import { ANDROID, IPHONE, server, staff, WINDOWS } from './people.ts'

/**
 * Today's job on the phone of everyone booked (ADR 0345): once, two hours before the call, only for a confirmed booking
 * with a call time, only with the office's own switch on; a move or a cancellation says so once, and nothing else does.
 */

class FakePhones implements Channel {
  configured = true
  sent: { token: string; message: PushMessage }[] = []
  gone = new Set<string>()
  /** Apple turning the app itself down, in these words, until it's lifted: nothing to do with any one phone. */
  refused: string | undefined
  async send(token: string, message: PushMessage): Promise<PushResult> {
    if (this.gone.has(token)) return { ok: false, gone: true, problem: 'Apple said 410 (Unregistered)' }
    if (this.refused) return { ok: false, problem: this.refused }
    this.sent.push({ token, message })
    return { ok: true }
  }
  /** Live cards (ADR 0346), by the token each went to. */
  cards: { token: string; card: LiveCard }[] = []
  async live(token: string, card: LiveCard): Promise<PushResult> {
    if (this.gone.has(token)) return { ok: false, gone: true, problem: 'Apple said 410 (Unregistered)' }
    this.cards.push({ token, card })
    return { ok: true }
  }
  takeCards = () => this.cards.splice(0)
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
    ok('call.create', {
      id,
      projectId: 'j1',
      phaseId: 'in',
      project: 'Harbour Lights',
      phase: 'Load in',
      venue: '',
      role: 'Audio tech',
      start: today,
      end: thu,
      callTime: '07:30',
      callTimes: { [thu]: '14:00' },
      needed: 1,
      dayRateCents: 25000,
      details: '',
      replyBy: null,
      ...over,
    })
  await call('c1')
  /** Booked straight into the table: how someone comes to be booked is tested elsewhere. */
  const book = (id: string, callId: string, days: string[], status = 'confirmed', personId = 'ciara') =>
    db.query(`INSERT INTO offers (id, call_id, person_id, status, days) VALUES ($1, $2, $3, $4, $5)`, [id, callId, personId, status, JSON.stringify(days)])
  await db.query(`INSERT INTO crew_sessions (id, person_id, email, expires_at) VALUES ($1, 'ciara', 'ciara@example.ie', now() + interval '1 day')`, [
    sha(CIARA),
  ])
  const cookies = { [COOKIE]: CIARA }
  const register = (token = HERS, live?: string) =>
    app.inject({ method: 'POST', url: '/f/me/phone', headers: { 'user-agent': ANDROID }, payload: { token, platform: 'ios', live }, cookies })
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
    await ok('person.upsert', {
      id: 'aoife',
      name: 'Aoife Byrne',
      kind: 'staff',
      email: 'aoife@sessionhire.com',
      phone: null,
      skills: [],
      dayRateCents: null,
      notes: '',
    })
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

  it("says a job back to waiting on the client isn't confirmed yet, never that they're off it, and tells the call again once the job is put back (audit, 1 January 2027)", async () => {
    // Proves: someone still booked on a job moved back to Quoted is not told "You're off", which wasn't true; and a card
    // that said it was off is no longer finished for the day, so a job stopped by mistake and put back an hour later
    // still brings its crew in.
    const { phones, clock, db, book, register, look, settle, kept } = await setUp()
    await book('o1', 'c1', [today])
    await register()
    await look(DUE)
    phones.take()
    await db.query(`UPDATE projects SET status = 'quoted' WHERE id = 'j1'`)
    await settle()
    expect(phones.take()).toMatchObject([{ title: 'Not confirmed yet · Harbour Lights', body: expect.stringContaining("the client hasn't said yes yet") }])
    expect((await kept()).map((k) => k.state)).toEqual(['off'])

    // Put back, and stopped again before that had stood: nothing said.
    await db.query(`UPDATE projects SET status = 'confirmed' WHERE id = 'j1'`)
    await look()
    await db.query(`UPDATE projects SET status = 'quoted' WHERE id = 'j1'`)
    await look(clock.at + CARD_SETTLE_MS)
    expect(phones.take()).toEqual([])

    // Put back and left: the call comes again as it now stands, and is followed from there like any other.
    await db.query(`UPDATE projects SET status = 'confirmed' WHERE id = 'j1'`)
    await db.query(`UPDATE crew_calls SET call_time = '08:00' WHERE id = 'c1'`)
    await settle()
    expect(phones.take()).toMatchObject([{ title: 'Back on: call 08:00 · Harbour Lights', body: expect.stringContaining('RDS Main Hall'), group: `day-${siteTimeId('o1', today)}` }])
    expect((await kept()).map((k) => k.state)).toEqual(['up'])
    await db.query(`UPDATE crew_calls SET call_time = '08:30' WHERE id = 'c1'`)
    await settle()
    expect(phones.take()).toMatchObject([{ title: 'Call 08:30 (was 08:00) · Harbour Lights' }])

    // Off, and put back after its call has passed: there is nobody to bring in.
    await db.query(`UPDATE projects SET status = 'cancelled' WHERE id = 'j1'`)
    await settle()
    expect(phones.take()).toMatchObject([{ title: 'Not going ahead · Harbour Lights' }])
    await db.query(`UPDATE projects SET status = 'confirmed' WHERE id = 'j1'`)
    await look(irishMoment(today, '08:30') + 60_000)
    await look(clock.at + CARD_SETTLE_MS)
    expect(phones.take()).toEqual([])
    expect((await kept()).map((k) => k.state)).toEqual(['off'])
  })

  it('needs the sign-in, not the link, and forgets the phone with it', async () => {
    const { app, db, phones, book, cookies, register, look } = await setUp()
    await book('o1', 'c1', [today])
    const { rows } = await db.query<{ link_token: string }>(`SELECT link_token FROM people WHERE id = 'ciara'`)
    const link = rows[0]!.link_token
    expect((await app.inject({ method: 'POST', url: `/f/${link}/phone`, payload: { token: HERS, platform: 'ios' } })).statusCode).toBe(404)
    expect((await app.inject({ url: `/f/${link}` })).body).not.toContain('id="call-here"')
    // From another site's page: refused before it reaches the page, as every change is (ADR 0358).
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/f/me/phone',
          headers: { origin: 'https://elsewhere.example' },
          payload: { token: HERS, platform: 'ios' },
          cookies,
        })
      ).statusCode,
    ).toBe(403)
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

const STARTS = 'd4'.repeat(32)
const CHANGES = 'e5'.repeat(40)
describe('the live card on a phone that can draw one', () => {
  async function up() {
    const all = await setUp()
    const { app, db, book, register, look, phones } = all
    await db.query(`UPDATE venues SET lat = 53.3283, lng = -6.2297 WHERE id = 'rds'`)
    await db.query(`UPDATE crew_calls SET finish_time = '18:00' WHERE id = 'c1'`)
    await book('o1', 'c1', [today, thu])
    await register(HERS, STARTS)
    await look(DUE)
    const [first] = phones.takeCards()
    const key = (first!.card as LiveCardShown).key!
    /** As the app does, woken by the card going up. */
    const handBack = (body: object = { key, token: CHANGES }) => app.inject({ method: 'POST', url: '/api/push/card', payload: body })
    return { ...all, first: first!, key, handBack }
  }

  it('goes up in place of the notification, with Directions, and turns quietly to when they got there', async () => {
    const { db, phones, first, handBack, look, settle, kept } = await up()
    expect(phones.take()).toEqual([])
    expect(first).toMatchObject({
      token: STARTS,
      card: {
        event: 'start',
        id: siteTimeId('o1', today),
        open: '/f/me/sheet/c1',
        until: irishMoment(today, '09:30'),
        at: '05:30',
        alert: { title: 'Call 07:30 · Harbour Lights' },
        face: {
          state: 'call',
          head: 'Call 07:30',
          short: '07:30',
          was: '',
          job: 'Harbour Lights',
          part: 'Load in · Audio tech',
          venue: 'RDS Main Hall',
          note: '',
          to: '53.3283,-6.2297',
        },
      },
    })
    expect(await kept()).toMatchObject([{ state: 'up', phones: 1 }])
    expect((await handBack()).statusCode).toBe(200)
    expect(phones.takeCards()).toEqual([])

    await db.query(`INSERT INTO site_times (id, offer_id, day, arrived) VALUES ($1, 'o1', $2, '07:20')`, [siteTimeId('o1', today), today])
    await settle()
    const [there] = phones.takeCards()
    expect(there).toMatchObject({
      token: CHANGES,
      card: { event: 'update', until: irishMoment(today, '08:20'), face: { state: 'here', head: 'On site since 07:20', note: 'Finish about 18:00', to: '' } },
    })
    expect((there!.card as LiveCardShown).alert).toBeUndefined()
    expect(phones.take()).toEqual([])
    // An hour after they got there.
    await look(irishMoment(today, '08:20'))
    expect(phones.takeCards()).toEqual([{ token: CHANGES, card: { event: 'end', id: siteTimeId('o1', today) } }])
    expect((await db.query('SELECT 1 FROM live_cards')).rows).toEqual([])
    expect((await handBack()).statusCode).toBe(404)
  })

  it('says a new time on the card with one buzz, and by a notification once it has been swiped away', async () => {
    const { db, phones, handBack, settle } = await up()
    // Moved before the phone had said what to change it by: the notification says it, and the card is put right as it does.
    await db.query(`UPDATE crew_calls SET call_time = '08:00' WHERE id = 'c1'`)
    await settle()
    expect(phones.takeCards()).toEqual([])
    expect(phones.take()).toMatchObject([{ title: 'Call 08:00 (was 07:30) · Harbour Lights' }])
    await handBack()
    expect(phones.takeCards()).toMatchObject([{ token: CHANGES, card: { event: 'update', face: { head: 'Call 08:00' } } }])

    await db.query(`UPDATE crew_calls SET call_time = '09:00' WHERE id = 'c1'`)
    await settle()
    expect(phones.takeCards()).toMatchObject([
      {
        token: CHANGES,
        card: { alert: { title: 'Call 09:00 (was 08:00) · Harbour Lights' }, until: irishMoment(today, '11:00'), face: { head: 'Call 09:00', was: '08:00' } },
      },
    ])
    expect(phones.take()).toEqual([])

    phones.gone.add(CHANGES)
    await db.query(`UPDATE crew_calls SET call_time = '10:00' WHERE id = 'c1'`)
    await settle()
    expect(phones.takeCards()).toEqual([])
    expect(phones.take()).toMatchObject([{ title: 'Call 10:00 (was 09:00) · Harbour Lights' }])
    // Only what's next: nothing is put back on their Lock Screen.
    await db.query(`UPDATE crew_calls SET call_times = NULL WHERE id = 'c1'`)
    await settle()
    expect([...phones.takeCards(), ...phones.take()]).toEqual([])
  })

  it("says it's off, then goes an hour later", async () => {
    const { db, clock, phones, handBack, look, settle } = await up()
    await handBack()
    await db.query(`UPDATE projects SET status = 'cancelled' WHERE id = 'j1'`)
    await settle()
    expect(phones.takeCards()).toMatchObject([
      { card: { event: 'update', alert: { title: 'Not going ahead · Harbour Lights' }, face: { state: 'off', head: 'Not going ahead', to: '' } } },
    ])
    await look(clock.at + 3_600_000)
    expect(phones.takeCards()).toMatchObject([{ card: { event: 'end' } }])
  })

  it("turns a card that said it's off back to the call when the job is put back, and puts one up afresh once it has been taken down (audit, 1 January 2027)", async () => {
    const { db, clock, phones, handBack, look, settle } = await up()
    await handBack()
    await db.query(`UPDATE projects SET status = 'cancelled' WHERE id = 'j1'`)
    await settle()
    phones.takeCards()
    await db.query(`UPDATE projects SET status = 'confirmed' WHERE id = 'j1'`)
    await settle()
    expect(phones.takeCards()).toMatchObject([
      { card: { event: 'update', alert: { title: 'Back on: call 07:30 · Harbour Lights' }, face: { state: 'call', head: 'Call 07:30' } } },
    ])
    // It stays past the hour a card that's off is given.
    await look(clock.at + 3_600_000 - 2 * CARD_SETTLE_MS)
    expect(phones.takeCards()).toEqual([])

    // Off again, and taken down; put back: a new card goes up.
    await db.query(`UPDATE projects SET status = 'cancelled' WHERE id = 'j1'`)
    await settle()
    await db.query(`UPDATE live_cards SET until = now() - interval '1 day'`)
    await look()
    expect(phones.takeCards().map((c) => (c.card as LiveCardShown).event)).toEqual(['update', 'end'])
    await db.query(`UPDATE projects SET status = 'confirmed' WHERE id = 'j1'`)
    await settle()
    expect(phones.takeCards()).toMatchObject([{ card: { event: 'start', alert: { title: 'Back on: call 07:30 · Harbour Lights' }, face: { state: 'call' } } }])
  })

  it('goes with the sign-in, and with the switch', async () => {
    const { app, phones, cookies, handBack, look } = await up()
    await handBack()
    await app.inject({ method: 'POST', url: '/signin/out', cookies })
    await look()
    expect(phones.takeCards()).toMatchObject([{ card: { event: 'end' } }])

    const other = await up()
    await other.handBack()
    await other.ok('push.dayCards', { on: false })
    await other.look()
    expect(other.phones.takeCards()).toMatchObject([{ card: { event: 'end' } }])
  })

  it('falls back to the notification where the phone will not start one, and takes a key only from the card itself', async () => {
    const { app, db, phones, book, register, look } = await setUp()
    await book('o1', 'c1', [today])
    await register(HERS, STARTS)
    phones.gone.add(STARTS)
    await look(DUE)
    expect(phones.take()).toMatchObject([{ title: 'Call 07:30 · Harbour Lights' }])
    expect((await db.query<{ live: string | null }>('SELECT live FROM push_devices')).rows).toEqual([{ live: null }])
    const post = (payload: object) => app.inject({ method: 'POST', url: '/api/push/card', payload })
    expect((await post({ key: 'x'.repeat(32), token: CHANGES })).statusCode).toBe(404)
    expect((await post({ key: 'short', token: CHANGES })).statusCode).toBe(400)
    expect((await post({ key: 'x'.repeat(32), token: 'not hex' })).statusCode).toBe(400)
  })

  it('tests on the phone of whoever presses it, live, gone in ten minutes', async () => {
    const { app, phones, clock, colly, look } = await setUp({ on: false })
    await app.inject({ method: 'POST', url: '/api/push/device', payload: { token: STAFFS, live: STARTS }, cookies: colly.cookies })
    expect((await app.inject({ method: 'POST', url: '/api/push/test', payload: { what: 'call' }, cookies: colly.cookies })).json()).toEqual({ sent: 1 })
    expect(phones.take()).toEqual([])
    const card = phones.takeCards()[0]!.card as LiveCardShown
    await app.inject({ method: 'POST', url: '/api/push/card', payload: { key: card.key, token: CHANGES } })
    await look()
    expect(phones.takeCards()).toEqual([])
    await look(clock.at + 10 * 60_000)
    expect(phones.takeCards()).toMatchObject([{ card: { event: 'end' } }])
  })
})

describe("a call that reached no phone through the service's own trouble (ADR 0363)", () => {
  const MIN = 60_000
  const phonesCheck = async (app: Awaited<ReturnType<typeof setUp>>['app'], cookies: Record<string, string>) =>
    ((await app.inject({ url: '/api/status?again=1', cookies })).json() as SystemStatus).checks.find((c) => c.id === 'phones')!

  it('is told again, further apart each time, until it gets there; Admin › Status says how sending is going, and a run of failures goes to the bell', async () => {
    const { app, db, phones, colly, book, register, look } = await setUp()
    await book('o1', 'c1', [today])
    expect((await register()).statusCode).toBe(200)
    const tries = async () => (await db.query<{ phones: number; tries: number; due: number | null }>(`SELECT phones, tries, (extract(epoch FROM retry_at) * 1000)::float8 AS due FROM day_cards`)).rows[0]!
    expect(await phonesCheck(app, colly.cookies)).toMatchObject({ state: 'ok', says: 'Ready to send to iPhones; none sent yet. Not set up for Android phones.' })

    phones.refused = 'Apple said 403 (InvalidProviderToken)'
    await look(DUE)
    expect(await tries()).toMatchObject({ phones: 0, tries: 1, due: DUE + 5 * MIN })
    expect(await phonesCheck(app, colly.cookies)).toMatchObject({ state: 'warn', says: 'The last one to an iPhone failed: Apple said 403 (InvalidProviderToken).' })
    await app.statusWatch.look()
    expect(await readAlerts(db)).toEqual([])
    // Not before it's due.
    await look(DUE + 4 * MIN)
    expect(await tries()).toMatchObject({ tries: 1 })
    await look(DUE + 5 * MIN)
    expect(await tries()).toMatchObject({ phones: 0, tries: 2, due: DUE + 20 * MIN })
    await look(DUE + 20 * MIN)
    expect(await tries()).toMatchObject({ phones: 0, tries: 3, due: DUE + 80 * MIN })
    // Three in a row with none working between: a stop, and a director's bell says so with what to look at.
    const stopped = await phonesCheck(app, colly.cookies)
    expect(stopped).toMatchObject({ state: 'bad', says: 'The last 3 to iPhones all failed: Apple said 403 (InvalidProviderToken).' })
    expect(stopped.todo).toMatch(/APNS_KEY_ID.*Send me a test/)
    await app.statusWatch.look()
    expect(await readAlerts(db)).toMatchObject([{ id: 'phones', name: 'Phone notifications', says: stopped.says }])
    expect(phones.take()).toEqual([])

    // Apple takes the key again: the call gets there, forty minutes before it, and that's the end of it.
    phones.refused = undefined
    await look(DUE + 80 * MIN)
    expect(phones.take()).toMatchObject([{ title: 'Call 07:30 · Harbour Lights', open: '/f/me/sheet/c1' }])
    expect(await tries()).toMatchObject({ phones: 1, tries: 3, due: null })
    await look(DUE + 100 * MIN)
    expect(phones.take()).toEqual([])
    expect(await phonesCheck(app, colly.cookies)).toMatchObject({ state: 'ok', says: 'Ready to send to iPhones. Not set up for Android phones.' })
    await app.statusWatch.look()
    expect(await readAlerts(db)).toEqual([])
  })

  it("isn't told again once the call has come, nor to a phone that has gone", async () => {
    const { db, phones, book, register, look } = await setUp()
    await book('o1', 'c1', [today])
    await register()
    phones.refused = 'Apple said 503 (ServiceUnavailable)'
    await look(DUE)
    await look(DUE + 5 * MIN)
    await look(DUE + 20 * MIN)
    await look(DUE + 80 * MIN)
    phones.refused = undefined
    // Due next after the call itself: nobody is brought in by it then.
    await look(irishMoment(today, '07:30') + 21 * MIN)
    expect(phones.take()).toEqual([])

    // A phone the app was taken off is the phone's own: forgotten, nothing counted against Apple, nothing tried again.
    const other = await setUp()
    await other.book('o1', 'c1', [today])
    await other.register()
    other.phones.gone.add(HERS)
    await other.look(DUE)
    expect((await other.db.query(`SELECT phones, tries, retry_at FROM day_cards`)).rows).toEqual([{ phones: 0, tries: 0, retry_at: null }])
    expect((await other.db.query(`SELECT * FROM push_health`)).rows).toEqual([])
    expect((await db.query<{ failures: number }>(`SELECT failures FROM push_health`)).rows).toEqual([{ failures: 4 }])
  })
})
