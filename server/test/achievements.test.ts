import { JOB_PHOTO_ADD_ACTION, NO_COUNTS, newId, newlyEarned, scoreOf, type AchievementsMe, type FirstToPlay, type GameBoard, type LeaderBoard, type Person, type Role, type TableHeard, type TableSaid } from '@sh/shared'
import { describe, expect, it, vi } from 'vitest'
import { countsOf } from '../src/achievements/routes.ts'
import { LIVE_MESSAGE_BYTES } from '../src/app.ts'
import type { Db } from '../src/db.ts'
import { onLink, server, staff, WINDOWS, IPHONE } from './people.ts'

/**
 * Achievements (ADR 0225): a person's counts read from the history and the
 * bookings, never kept on their own, and which trophies they were shown.
 */

const PERSON = { phone: null, skills: [], dayRateCents: 25000, notes: '' }

/** A change as the history keeps it, made by an account. */
async function kept(db: Db, userId: string | null, name: string, args: Record<string, unknown>, status: 'applied' | 'rejected' = 'applied', changed = true) {
  const id = newId()
  await db.query(
    `INSERT INTO mutations (id, client_id, user_id, name, args, created_at, received_at, status, result) VALUES ($1, 'phone', $2, $3, $4, now(), now(), $5, '{}')`,
    [id, userId, name, JSON.stringify(args), status]
  )
  if (changed && status === 'applied') await db.query(`INSERT INTO changes (entity, entity_id, op, data, mutation_id) VALUES ('x', $1, 'put', '{}', $2)`, [newId(), id])
}

const move = (id: string, direction: 'out' | 'in', qty: number, undoes: string | null = null) => ({
  id,
  projectId: 'j1',
  direction,
  assetId: null,
  modelId: 'm1',
  qty,
  at: new Date().toISOString(),
  undoes,
})

describe('achievements', () => {
  it('counts the warehouse work each account did, from the history, leaving out what was undone or turned down', async () => {
    const { app, db } = await server()
    const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
    const aoife = await staff(app, db, 'Aoife Byrne', IPHONE, 'phone-a1b2c3')

    await kept(db, aoife.id, 'move.record', move('a', 'out', 12))
    await kept(db, aoife.id, 'move.record', move('b', 'out', 3))
    await kept(db, aoife.id, 'move.record', move('c', 'in', 1, 'b')) // Undo beside the scan: neither counts
    await kept(db, aoife.id, 'move.record', move('d', 'in', 5))
    await kept(db, aoife.id, 'move.record', move('e', 'out', 40), 'rejected')
    await kept(db, colly.id, 'move.record', move('f', 'out', 100))
    await kept(db, aoife.id, 'count.record', {
      items: [
        { assetId: 'x', said: 'found', scanned: true },
        { assetId: 'y', said: 'not-found', scanned: false },
        { assetId: 'z', said: 'elsewhere', scanned: true },
      ],
      products: [
        { modelId: 'm1', recorded: 10, counted: 8, away: 0 },
        { modelId: 'm2', recorded: 4, counted: null, away: 0 },
      ],
    })
    await kept(db, aoife.id, 'labels.reserve', { id: 'r1', count: 24, name: '', notes: '' })
    await kept(db, aoife.id, 'model.finished', { id: 'm1' })
    await kept(db, aoife.id, 'model.finished', { id: 'm1' }, 'applied', false) // finished already: nothing changed
    await kept(db, aoife.id, 'inspection.record', { id: 'i1' })
    await kept(db, aoife.id, 'fault.report', { id: 'f1' })
    await kept(db, aoife.id, 'fault.close', { id: 'f1' })
    await kept(db, aoife.id, JOB_PHOTO_ADD_ACTION, { id: 'p1' })

    expect(await countsOf(db, aoife.id, null)).toEqual({ ...NO_COUNTS, picked: 12, returned: 5, counted: 10, labels: 24, finished: 1, tested: 1, faults: 1, fixed: 1, photos: 1 })
    expect(await countsOf(db, colly.id, null)).toEqual({ ...NO_COUNTS, picked: 100 })
  })

  it('counts a gig once its call is over and the person was booked on it', async () => {
    const { app, db } = await server()
    const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
    await colly.send('person.upsert', { id: 'dara', name: 'Dara Kelly', kind: 'freelancer', email: null, ...PERSON, phone: '+353871234567' })
    await colly.send('project.create', { id: 'j1', name: 'Electric Picnic', clientId: null, venueId: null, status: 'confirmed', notes: '' })
    const call = { projectId: 'j1', phaseId: null, project: 'Electric Picnic', phase: '', venue: '', role: 'Audio tech', callTime: '08:00', needed: 1, dayRateCents: 25000, details: '', replyBy: null }
    await colly.send('call.create', { ...call, id: 'c1', start: '2026-10-02', end: '2026-10-04' })
    await colly.send('call.create', { ...call, id: 'c3', start: '2026-10-06', end: '2026-10-06', role: 'Stage hand' })
    await colly.send('project.create', { id: 'j2', name: 'Winter Lights', clientId: null, venueId: null, status: 'confirmed', notes: '' })
    await colly.send('call.create', { ...call, projectId: 'j2', project: 'Winter Lights', id: 'c2', start: '2026-12-20', end: '2026-12-21' })
    for (const [offer, callId] of [['o1', 'c1'], ['o3', 'c3'], ['o2', 'c2']] as const) {
      await colly.send('offer.send', { id: offer, callId, personId: 'dara', override: false })
      const dara = await colly.record<Person>('person', 'dara')
      await onLink(app, `/f/${dara.linkToken}/offers/${offer}`, { answer: 'accept' })
      await colly.send('offer.confirm', { id: offer })
    }
    // The October gig is over (two calls on one job are one gig); December's is still to come.
    expect((await countsOf(db, colly.id, 'dara', '2026-11-30')).gigs).toBe(1)
    expect((await countsOf(db, colly.id, 'dara', '2026-12-22')).gigs).toBe(2)
  })

  it('gives each person their counts and what they were shown, and pops each up once', async () => {
    const { app, db } = await server()
    const aoife = await staff(app, db, 'Aoife Byrne', IPHONE, 'phone-a1b2c3')
    await kept(db, aoife.id, 'labels.reserve', { id: 'r1', count: 120, name: '', notes: '' })
    const mine = async (): Promise<AchievementsMe> => (await app.inject({ url: '/api/achievements', cookies: aoife.cookies })).json()

    const first = await mine()
    expect(first.counts.labels).toBe(120)
    expect(first.seen).toEqual([])
    // Bronze and silver at once is one moment: the silver.
    expect(newlyEarned(first.counts, first.seen).map((a) => a.key)).toEqual(['labels.silver'])
    expect(scoreOf(first.counts)).toBe(35)

    const res = await app.inject({ method: 'POST', url: '/api/achievements/seen', cookies: aoife.cookies, payload: { keys: ['labels.bronze', 'labels.silver', 'made.up'] } })
    expect(res.json()).toEqual({ kept: 2 })
    const again = await mine()
    expect(again.seen).toEqual(['labels.bronze', 'labels.silver'])
    expect(newlyEarned(again.counts, again.seen)).toEqual([])
  })

  it('needs someone signed in', async () => {
    const { app } = await server()
    expect((await app.inject({ url: '/api/achievements' })).statusCode).toBe(401)
    expect((await app.inject({ method: 'POST', url: '/api/achievements/seen', payload: { keys: [] } })).statusCode).toBe(401)
  })
})

describe('the leaderboard', () => {
  it('ranks everyone who signs in for each count in a period, names them shortly, and shows your own place', async () => {
    const { app, db } = await server()
    const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
    const aoife = await staff(app, db, 'Aoife Byrne', IPHONE, 'phone-a1b2c3')
    const dara = await staff(app, db, 'Dara Kelly', IPHONE, 'phone-d4e5f6')
    await kept(db, aoife.id, 'move.record', move('a', 'out', 30))
    await kept(db, dara.id, 'move.record', move('b', 'out', 30))
    await kept(db, colly.id, 'move.record', move('c', 'out', 4))
    // Last year's work counts for all time, not this month.
    await kept(db, colly.id, 'labels.reserve', { id: 'r1', count: 50, name: '', notes: '' })
    await db.query(`UPDATE mutations SET received_at = now() - interval '400 days' WHERE name = 'labels.reserve'`)

    const board = async (who: { cookies: Record<string, string> }, period = 'month'): Promise<LeaderBoard> =>
      (await app.inject({ url: `/api/achievements/board?period=${period}`, cookies: who.cookies })).json()
    const month = await board(colly)
    expect(month.on).toBe(true)
    const picked = month.boards.find((b) => b.stat === 'picked')!
    // A tie shares first place; the next is third.
    expect(picked.top.map((r) => [r.name, r.count, r.place, r.me])).toEqual([
      ['Aoife B.', 30, 1, false],
      ['Dara K.', 30, 1, false],
      ['Colly H.', 4, 3, true],
    ])
    expect(month.boards.find((b) => b.stat === 'labels')!.top).toEqual([])
    expect(month.boards.some((b) => b.stat === 'score')).toBe(false)
    const all = await board(colly, 'all')
    expect(all.boards.find((b) => b.stat === 'labels')!.top.map((r) => r.name)).toEqual(['Colly H.'])
    expect(all.boards[0]!.stat).toBe('score')

    // Aoife leaves the board: nobody sees her on it, and she's told she's off it.
    expect((await app.inject({ method: 'POST', url: '/api/achievements/board/me', cookies: aoife.cookies, payload: { off: true } })).statusCode).toBe(200)
    expect((await board(colly)).boards.find((b) => b.stat === 'picked')!.top.map((r) => r.name)).toEqual(['Dara K.', 'Colly H.'])
    expect((await board(aoife)).off).toBe(true)
  })

  it('can be turned off by a director, for everyone', async () => {
    const { app, db } = await server()
    const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
    const res = await app.inject({ method: 'POST', url: '/api/achievements/board/setting', cookies: colly.cookies, payload: { on: false } })
    expect(res.statusCode).toBe(200)
    const board: LeaderBoard = (await app.inject({ url: '/api/achievements/board', cookies: colly.cookies })).json()
    expect(board).toMatchObject({ on: false, boards: [] })
  })
})

describe("the hidden games' boards (ADR 0237)", () => {
  it("keeps each account's best at a game and gives the game's board back with the score", async () => {
    const { app, db } = await server()
    const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
    const aoife = await staff(app, db, 'Aoife Byrne', IPHONE, 'phone-a1b2c3')
    const send = async (who: { cookies: Record<string, string> }, game: string, score: number) =>
      app.inject({ method: 'POST', url: '/api/games/score', cookies: who.cookies, payload: { game, score } })
    const board = async (who: { cookies: Record<string, string> }, game: string, score: number): Promise<GameBoard> => (await send(who, game, score)).json()

    expect(await board(colly, 'focus', 120)).toEqual({ game: 'focus', on: true, off: false, top: [{ name: 'Colly H.', count: 120, place: 1, me: true }] })
    // A lower score later doesn't replace the best, and each game has its own board.
    expect((await board(colly, 'focus', 40)).top[0]!.count).toBe(120)
    expect((await board(colly, 'truss', 0)).top).toEqual([])
    const both = await board(aoife, 'focus', 300)
    expect(both.top).toEqual([
      { name: 'Aoife B.', count: 300, place: 1, me: true },
      { name: 'Colly H.', count: 120, place: 2, me: false },
    ])

    // What isn't a game or a score is turned away, and so is nobody.
    expect((await send(colly, 'pong', 10)).statusCode).toBe(400)
    expect((await send(colly, 'focus', 10_000_000)).statusCode).toBe(400)
    expect((await send(colly, 'focus', 1.5)).statusCode).toBe(400)
    expect((await app.inject({ method: 'POST', url: '/api/games/score', payload: { game: 'focus', score: 5 } })).statusCode).toBe(401)

    // Aoife leaves the board: she sees the others and not herself, and her best is kept for when she's back.
    await app.inject({ method: 'POST', url: '/api/achievements/board/me', cookies: aoife.cookies, payload: { off: true } })
    expect(await board(aoife, 'focus', 0)).toEqual({ game: 'focus', on: true, off: true, top: [{ name: 'Colly H.', count: 120, place: 1, me: false }] })
    await app.inject({ method: 'POST', url: '/api/achievements/board/me', cookies: aoife.cookies, payload: { off: false } })
    expect((await board(aoife, 'focus', 0)).top[0]).toMatchObject({ name: 'Aoife B.', count: 300 })

    // A director's switch turns the games' boards off with the rest; scores are still kept.
    await app.inject({ method: 'POST', url: '/api/achievements/board/setting', cookies: colly.cookies, payload: { on: false } })
    expect(await board(colly, 'focus', 500)).toEqual({ game: 'focus', on: false, off: false, top: [] })
    await app.inject({ method: 'POST', url: '/api/achievements/board/setting', cookies: colly.cookies, payload: { on: true } })
    expect((await board(colly, 'focus', 0)).top.map((r) => r.count)).toEqual([500, 300])
  })
})

describe("freelancers on the games' boards (ADR 0341)", () => {
  it('puts a score from their own page on the same board as staff, once a person, and lets them leave and come back', async () => {
    const { app, db } = await server()
    const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
    const aoife = await staff(app, db, 'Aoife Byrne', IPHONE, 'phone-a1b2c3')
    const add = async (id: string, name: string, kind: 'staff' | 'freelancer', email: string) => {
      expect((await colly.send('person.upsert', { id, name, kind, email, ...PERSON })).status).toBe('applied')
      return (await db.query<{ link_token: string }>('SELECT link_token FROM people WHERE id = $1', [id])).rows[0]!.link_token
    }
    const dara = await add('dara', 'Dara Kelly', 'freelancer', 'dara@example.com')
    const eoin = await add('eoin', 'Eoin Walsh', 'staff', 'eoin@example.com')
    const page = (token: string, what: 'score' | 'board', payload: object, cookies: Record<string, string> = {}) => app.inject({ method: 'POST', url: `/f/${token}/${what}`, cookies, payload })
    const names = (b: GameBoard) => b.top.map((r) => [r.name, r.count, r.me])
    const collys = async (score = 0): Promise<GameBoard> => (await app.inject({ method: 'POST', url: '/api/games/score', cookies: colly.cookies, payload: { game: 'van', score } })).json()

    await collys(2115)
    expect(names((await page(dara, 'score', { game: 'van', score: 3010 })).json())).toEqual([['Dara K.', 3010, true], ['Colly H.', 2115, false]])
    expect(names((await page(dara, 'score', { game: 'van', score: 12 })).json())[0]).toEqual(['Dara K.', 3010, true])
    expect(names(await collys())).toEqual([['Dara K.', 3010, false], ['Colly H.', 2115, true]])

    // Not a link, not a game, not a score; and staff play with their account.
    expect((await page('not-a-link-at-all-x', 'score', { game: 'van', score: 5 })).statusCode).toBe(404)
    expect((await page(eoin, 'score', { game: 'van', score: 5 })).statusCode).toBe(401)
    expect((await page(dara, 'score', { game: 'pong', score: 5 })).statusCode).toBe(400)
    expect((await page(dara, 'score', { game: 'van', score: 10_000_000 })).statusCode).toBe(400)
    // The office playing from a freelancer's page, signed in on that device, is the office.
    expect(names((await page(dara, 'score', { game: 'focus', score: 70 }, aoife.cookies)).json())).toEqual([['Aoife B.', 70, true]])

    // Off the boards, they see everyone else, nobody sees them, and their best waits for them.
    expect((await page(dara, 'board', { game: 'van', off: true })).json()).toMatchObject({ off: true, on: true, top: [{ name: 'Colly H.', me: false }] })
    expect(names(await collys())).toEqual([['Colly H.', 2115, true]])
    expect((await page(dara, 'score', { game: 'van', score: 3500 })).json()).toMatchObject({ off: true, top: [{ name: 'Colly H.' }] })
    expect((await page(dara, 'board', { game: 'van', off: false })).json()).toMatchObject({ off: false, top: [{ name: 'Dara K.', count: 3500, me: true }, { name: 'Colly H.' }] })

    // Someone with an account as well is one person: their best of the two, once, and leaving with either leaves with both.
    const { rows } = await db.query<{ email: string }>('SELECT email FROM users WHERE id = $1', [aoife.id])
    const link = await add('aoife', 'Aoife Byrne', 'freelancer', rows[0]!.email)
    await app.inject({ method: 'POST', url: '/api/games/score', cookies: aoife.cookies, payload: { game: 'van', score: 900 } })
    expect(names((await page(link, 'score', { game: 'van', score: 1000 })).json())).toEqual([['Dara K.', 3500, false], ['Colly H.', 2115, false], ['Aoife B.', 1000, true]])
    await page(link, 'board', { game: 'van', off: true })
    expect(names(await collys()).map(([n]) => n)).toEqual(['Dara K.', 'Colly H.'])
    await app.inject({ method: 'POST', url: '/api/achievements/board/me', cookies: aoife.cookies, payload: { off: false } })
    // While nobody has a role the app doesn't say who an account is on Crew, so the page brings them back.
    await page(link, 'board', { game: 'van', off: false })
    expect(names(await collys()).map(([n]) => n)).toEqual(['Dara K.', 'Colly H.', 'Aoife B.'])

    // Archived, they're off it; and none of it counted as a page opened.
    expect((await colly.send('person.archive', { id: 'dara', archived: true })).status).toBe('applied')
    expect(names(await collys()).map(([n]) => n)).toEqual(['Colly H.', 'Aoife B.'])
    expect((await page(dara, 'score', { game: 'van', score: 9 })).statusCode).toBe(404)
    expect((await db.query(`SELECT 1 FROM use_screens WHERE screen ~ '(score|board)$'`)).rows).toEqual([])
  })
})

describe('the first to play a hidden game (ADR 0320)', () => {
  const link = async (db: Db, id: string) => (await db.query<{ link_token: string }>('SELECT link_token FROM people WHERE id = $1', [id])).rows[0]!.link_token

  it("passes over directors and the office, their looks at a freelancer's page among them, then keeps the first who counts and nobody after", async () => {
    const { app, db } = await server()
    const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
    const aoife = await staff(app, db, 'Aoife Byrne', IPHONE, 'phone-a1b2c3')
    const cian = await staff(app, db, 'Cian Roe', IPHONE, 'phone-d4e5f6')
    const emailOf = async (id: string) => (await db.query<{ email: string }>('SELECT email FROM users WHERE id = $1', [id])).rows[0]!.email
    const add = async (id: string, name: string, account: string, role: Role) => {
      expect((await colly.send('person.upsert', { id, name, kind: 'staff', email: await emailOf(account), ...PERSON })).status).toBe('applied')
      expect((await colly.send('person.role', { id, role })).status).toBe('applied')
    }
    await add('colly', 'Colly Hewson', colly.id, 'director')
    await add('aoife', 'Aoife Byrne', aoife.id, 'office')
    await add('cian', 'Cian Roe', cian.id, 'crew')
    await colly.send('person.upsert', { id: 'dara', name: 'Dara Kelly', kind: 'freelancer', email: 'dara@example.com', ...PERSON })
    const token = await link(db, 'dara')

    const first = async () => ((await app.inject({ url: '/api/games/first', cookies: colly.cookies })).json() as FirstToPlay).first
    const play = (url: string, cookies: Record<string, string> = {}, game = 'run') => app.inject({ method: 'POST', url, cookies, payload: { game } })
    expect(await first()).toBeNull()
    for (const who of [colly, aoife])
      for (const url of ['/api/games/played', `/f/${token}/played`]) expect((await play(url, who.cookies)).statusCode).toBe(200)
    expect(await first()).toBeNull()

    // What isn't a game, a link or somebody signed in is turned away.
    expect((await play(`/f/${token}/played`, {}, 'pong')).statusCode).toBe(400)
    expect((await play('/f/not-a-link/played')).statusCode).toBe(404)
    expect((await play('/api/games/played')).statusCode).toBe(401)
    expect(await first()).toBeNull()

    expect((await play(`/f/${token}/played`)).statusCode).toBe(200)
    expect(await first()).toMatchObject({ name: 'Dara Kelly', role: 'freelancer', game: 'run' })
    await play('/api/games/played', cian.cookies, 'focus')
    expect(await first()).toMatchObject({ name: 'Dara Kelly', game: 'run' })
    // Only directors read it, and playing isn't counted as a page opened.
    expect((await app.inject({ url: '/api/games/first', cookies: aoife.cookies })).statusCode).toBe(403)
    expect((await db.query(`SELECT 1 FROM use_screens WHERE screen LIKE '%played%'`)).rows).toEqual([])
  })

  it('counts staff crew signed in to the app', async () => {
    const { app, db } = await server()
    const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
    const cian = await staff(app, db, 'Cian Roe', IPHONE, 'phone-d4e5f6')
    const { rows } = await db.query<{ email: string }>('SELECT email FROM users WHERE id = $1', [colly.id])
    await colly.send('person.upsert', { id: 'colly', name: 'Colly Hewson', kind: 'staff', email: rows[0]!.email, ...PERSON })
    await colly.send('person.role', { id: 'colly', role: 'director' })
    await app.inject({ method: 'POST', url: '/api/games/played', cookies: cian.cookies, payload: { game: 'focus' } })
    expect((await app.inject({ url: '/api/games/first', cookies: colly.cookies })).json()).toMatchObject({ first: { name: 'Cian Roe', role: 'crew', game: 'focus' } })
  })
})

describe('a table for a hidden game (ADR 0339)', () => {
  it('seats staff by their account and a freelancer by their own page, each by a first name and an initial, and nobody else', async () => {
    // Proves: the app's address needs a sign-in; a freelancer's own address seats them at the same table; an address that is
    // nobody's page is answered like any other page under it, with no connection made; a seat asked for wrongly is told so
    // and let go; and nothing of a table is written to the database.
    const { app, db } = await server()
    const aoife = await staff(app, db, 'Aoife Byrne', IPHONE, 'phone-a1b2c3')
    await aoife.send('person.upsert', { id: 'dara', name: 'Dara Kelly', kind: 'freelancer', email: 'dara@example.com', ...PERSON })
    const token = (await db.query<{ link_token: string }>('SELECT link_token FROM people WHERE id = $1', ['dara'])).rows[0]!.link_token
    const before = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM mutations')).rows[0]!.n
    const cookie = Object.entries(aoife.cookies).map(([k, v]) => `${k}=${v}`).join('; ')
    const sat = async (url: string, headers: Record<string, string> = {}) => {
      const heard: TableHeard[] = []
      const ws = await app.injectWS(url, { headers }, { onInit: (s) => s.on('message', (d) => heard.push(JSON.parse(String(d)))) })
      return { ws, heard, table: () => heard.filter((h): h is TableSaid => h.t === 'table').at(-1) }
    }
    await expect(app.injectWS('/api/games/table?key=a-device-key-0000')).rejects.toThrow()

    const host = await sat('/api/games/table?key=a-device-key-0001', { cookie })
    await vi.waitFor(() => expect(host.table()).toMatchObject({ you: 1, seats: [{ name: 'Aoife B.' }] }))
    const code = host.table()!.code
    const guest = await sat(`/f/${token}/table?key=a-device-key-0002&code=${code}`)
    await vi.waitFor(() => expect(host.table()!.seats.map((s) => s.name)).toEqual(['Aoife B.', 'Dara K.']))
    expect(guest.table()).toMatchObject({ you: 2, host: 1 })

    await expect(app.injectWS(`/f/not-anybodys-link-at-all/table?key=a-device-key-0003&code=${code}`)).rejects.toThrow('404')
    expect(host.table()!.seats).toHaveLength(2)
    const short = await sat(`/f/${token}/table?key=short&code=${code}`)
    await vi.waitFor(() => expect(short.heard).toEqual([{ t: 'no', why: 'gone' }]))
    // Let go from this end, whether or not the device says goodbye.
    await vi.waitFor(() => expect(short.ws.readyState).toBe(short.ws.CLOSED))

    expect((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM mutations')).rows[0]!.n).toBe(before)
    for (const s of [host, guest, short]) s.ws.terminate()
  })

  it('takes a line of JSON from a device and no more, on every live connection', async () => {
    // Proves: what a device may say at once has a size, far above anything the app says, and a device that goes past it is let go.
    const { app, db } = await server()
    const aoife = await staff(app, db, 'Aoife Byrne', IPHONE, 'phone-a1b2c3')
    const cookie = Object.entries(aoife.cookies).map(([k, v]) => `${k}=${v}`).join('; ')
    await app.ready()
    const ended: (string | undefined)[] = []
    app.websocketServer.on('connection', (line) => line.on('error', (err: Error & { code?: string }) => ended.push(err.code)))
    const open = () => [...app.websocketServer.clients].filter((line) => line.readyState === line.OPEN).length
    for (const url of ['/api/games/table?key=a-device-key-0001', '/api/sync/live']) {
      const device = await app.injectWS(url, { headers: { cookie } })
      device.send(JSON.stringify({ t: 'at', x: 1, y: 2, f: 0, pad: 'x'.repeat(2_000) }))
      device.send('x'.repeat(LIVE_MESSAGE_BYTES))
      await new Promise((later) => setTimeout(later, 50))
      expect([open(), ended], url).toEqual([1, []])
      device.send('x'.repeat(LIVE_MESSAGE_BYTES + 1))
      await vi.waitFor(() => expect([open(), ended], url).toEqual([0, ['WS_ERR_UNSUPPORTED_MESSAGE_LENGTH']]))
      ended.length = 0
      device.terminate()
    }
  })
})
