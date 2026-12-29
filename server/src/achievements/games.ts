import { BOARD_TOP, boardName, FIRST_COUNTS, GAME_SCORE_MAX, hasEmail, isGameId, isSystemAdmin, personForEmail, rank, type FirstToPlay, type GameBoard, type GameId, type Role, type RolePerson } from '@sh/shared'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { roleOfAccount } from '../auth/roles.ts'
import { signedInStaff } from '../auth/routes.ts'
import { personByToken } from '../crew/store.ts'
import type { Db, Queryable } from '../db.ts'
import { accountOf, boardOff } from './routes.ts'

/**
 * The hidden games' boards (ADR 0237, Colly 2 December 2026): each person's best score at each game, and the five
 * best at a game with your own place, given back when a round's score is sent. That is the only time it's asked for:
 * the board is on the card a round ends with and nowhere else, so it gives no game's hiding place away.
 *
 * Staff are on it by their account, and freelancers by their own page (ADR 0341), on the one board. Someone who has
 * played as both is on it once, with their best. Who is on it follows the Crew leaderboard (ADR 0227): not a disabled
 * account or someone archived, not anyone who left the board, and nobody when a director turned it off. A score is
 * still kept for someone off the board, so it's there if they come back. The score is the phone's word for it, capped
 * at a number no round reaches.
 */

/** Who is playing: an account ('' while there's no sign-in), or the person whose own page they came from. */
type Player = { account: string } | { personId: string }

/** One game's board, with this player's own row, and whether they've left it. */
export async function gameBoard(q: Queryable, me: Player, game: GameId): Promise<Pick<GameBoard, 'top' | 'mine' | 'off'>> {
  const [users, people, byAccount, byPerson, left] = await Promise.all([
    q.query<{ id: string; email: string; name: string; out: boolean }>(`SELECT id, email, name, (disabled OR off_board IS TRUE) AS out FROM users`),
    q.query<RolePerson & { name: string }>(`SELECT id, kind, email, other_emails AS "otherEmails", archived, role, name FROM people`),
    q.query<{ user_id: string; best: number }>(`SELECT user_id, best FROM game_scores WHERE game = $1`, [game]),
    q.query<{ person_id: string; best: number }>(`SELECT person_id, best FROM person_game_scores WHERE game = $1`, [game]),
    q.query<{ person_id: string }>(`SELECT person_id FROM people_off_board`),
  ])
  const bestOfAccount = new Map(byAccount.rows.map((r) => [r.user_id, r.best]))
  const bestOfPerson = new Map(byPerson.rows.map((r) => [r.person_id, r.best]))
  const out = new Set(left.rows.map((r) => r.person_id))
  const accounts = users.rows.map((u) => ({ ...u, person: personForEmail(people.rows, u.email) }))
  for (const u of accounts) if (u.out && u.person) out.add(u.person.id)

  const players = new Map<string, { name: string; count: number; me: boolean }>()
  const add = (key: string, name: string, count: number, mine: boolean) => {
    const was = players.get(key)
    players.set(key, { name: boardName(name), count: Math.max(count, was?.count ?? 0), me: mine || !!was?.me })
  }
  for (const p of people.rows) if (!p.archived && !out.has(p.id)) add(p.id, p.name, bestOfPerson.get(p.id) ?? 0, 'personId' in me && me.personId === p.id)
  for (const u of accounts) {
    if (u.out || (u.person && out.has(u.person.id))) continue
    // Someone archived on the Crew tab is off the board.
    if (!u.person && people.rows.some((p) => p.archived && hasEmail(p, u.email))) continue
    add(u.person?.id ?? `account:${u.id}`, u.person?.name ?? u.name, bestOfAccount.get(u.id) ?? 0, 'account' in me && me.account === u.id)
  }
  // With no sign-in (a copy on a laptop, the tests) the one player in the app is "You".
  if ('account' in me && me.account === '') add('account:', 'You', bestOfAccount.get('') ?? 0, true)

  const mineOff = 'personId' in me ? out.has(me.personId) : accounts.some((u) => u.id === me.account && (u.out || (!!u.person && out.has(u.person.id))))
  const ranked = rank([...players.values()].sort((a, b) => a.name.localeCompare(b.name)))
  const top = ranked.filter((r) => r.place <= BOARD_TOP).slice(0, BOARD_TOP + 2)
  const mine = ranked.find((r) => r.me)
  return { off: mineOff, top, ...(mine && !top.includes(mine) ? { mine } : {}) }
}

const scoreBody = z.object({ game: z.string().max(20), score: z.number().int().min(0).max(GAME_SCORE_MAX) })

const playedBody = z.object({ game: z.string().max(20) })

/** Keeps who played as the first, when their role counts and nobody is kept yet: whoever is there stays. */
async function keepFirst(db: Db, game: GameId, who: { role: Role | null | undefined; personId?: string | null; userId?: string | null }) {
  if (!who.role || !FIRST_COUNTS.includes(who.role) || !(who.personId || who.userId)) return
  await db.query(`INSERT INTO games_first (id, game, role, person_id, user_id) VALUES ('first', $1, $2, $3, $4) ON CONFLICT (id) DO NOTHING`, [
    game,
    who.role,
    who.personId ?? null,
    who.personId ? null : (who.userId ?? null),
  ])
}

/**
 * The first person to play a hidden game (ADR 0320, Colly 24 December 2026): a round started says so, from the app or
 * from a freelancer's own page, and only the first that counts is kept. Every other play is let go, unwritten.
 */
export function registerFirstToPlay(app: FastifyInstance, db: Db, options: { admins?: readonly string[] }) {
  app.post('/api/games/played', async (req, reply) => {
    reply.header('cache-control', 'no-store')
    const body = playedBody.safeParse(req.body)
    if (!body.success || !isGameId(body.data.game)) return reply.code(400).send({ error: 'That isn’t a game.' })
    await keepFirst(db, body.data.game, { role: req.role, personId: req.reader?.personId, userId: req.user?.id })
    return { ok: true }
  })

  // From their own page, where nobody is signed in to the app. Someone who is, on this device, is who is playing: the office
  // looking at a freelancer's page isn't that freelancer.
  app.post<{ Params: { token: string } }>('/f/:token/played', async (req, reply) => {
    reply.header('cache-control', 'no-store')
    const body = playedBody.safeParse(req.body)
    if (!body.success || !isGameId(body.data.game)) return reply.code(400).send({ error: 'That isn’t a game.' })
    const person = await personByToken(db, req.params.token)
    if (!person) return reply.code(404).send({ error: 'That link doesn’t work any more.' })
    const staff = await signedInStaff(db, req, reply)
    if (staff) {
      const { role, on, personId } = await roleOfAccount(db.reads, staff.email, options.admins)
      await keepFirst(db, body.data.game, { role: on ? role : null, personId, userId: staff.id })
    } else if (person.kind === 'freelancer' && !person.archived && !isSystemAdmin(options.admins, person.email)) {
      await keepFirst(db, body.data.game, { role: 'freelancer', personId: person.id })
    }
    return { ok: true }
  })

  // Admin › Use, for directors. The name is read as it is now: someone erased reads as that.
  app.get('/api/games/first', { config: { needs: 'company' } }, async (_req, reply): Promise<FirstToPlay> => {
    reply.header('cache-control', 'no-store')
    const { rows } = await db.reads.query<{ name: string | null; role: Role; game: GameId; at: string }>(
      `SELECT coalesce(p.name, u.name) AS name, f.role, f.game, f.at::text AS at
         FROM games_first f LEFT JOIN people p ON p.id = f.person_id LEFT JOIN users u ON u.id = f.user_id`
    )
    const r = rows[0]
    return { first: r ? { name: r.name ?? 'Someone no longer here', role: r.role, game: r.game, at: new Date(r.at).toISOString() } : null }
  })
}

/** Keeps the score if it's this player's best at the game, and gives the game's board back. */
async function scored(db: Db, me: Player, game: GameId, score: number): Promise<GameBoard> {
  if (score > 0) {
    const [table, column, id] = 'personId' in me ? ['person_game_scores', 'person_id', me.personId] : ['game_scores', 'user_id', me.account]
    await db.query(
      `INSERT INTO ${table} (${column}, game, best) VALUES ($1, $2, $3)
       ON CONFLICT (${column}, game) DO UPDATE SET best = EXCLUDED.best, at = now() WHERE ${table}.best < EXCLUDED.best`,
      [id, game, score]
    )
  }
  return boardFor(db, me, game)
}

/** Read where a score was just written, so it's on the board it comes back with. */
async function boardFor(db: Db, me: Player, game: GameId): Promise<GameBoard> {
  const board = await gameBoard(db, me, game)
  return (await boardOff(db)) ? { game, on: false, off: board.off, top: [] } : { game, on: true, ...board }
}

const leaveBody = z.object({ game: z.string().max(20), off: z.boolean() })

export function registerGameScores(app: FastifyInstance, db: Db, options: { signIn: boolean }) {
  app.post('/api/games/score', async (req, reply): Promise<GameBoard | void> => {
    reply.header('cache-control', 'no-store')
    const account = accountOf(req, options.signIn)
    if (account === undefined) return reply.code(401).send({ error: 'Sign in first.' })
    const body = scoreBody.safeParse(req.body)
    if (!body.success || !isGameId(body.data.game)) return reply.code(400).send({ error: 'That isn’t a game’s score.' })
    return scored(db, { account }, body.data.game, body.data.score)
  })

  /**
   * Who plays from a freelancer's own page (ADR 0341): them, or whoever is signed in to the app on this device, as with a
   * round played (ADR 0320). Staff have an account to play with, so their page is nobody's here.
   */
  async function onPage(req: FastifyRequest<{ Params: { token: string } }>, reply: FastifyReply): Promise<Player | undefined> {
    const person = await personByToken(db.reads, req.params.token)
    if (person?.kind !== 'freelancer') return undefined
    const staff = await signedInStaff(db, req, reply)
    return staff ? { account: staff.id } : { personId: person.id }
  }

  app.post<{ Params: { token: string } }>('/f/:token/score', async (req, reply): Promise<GameBoard | void> => {
    reply.header('cache-control', 'no-store')
    const body = scoreBody.safeParse(req.body)
    if (!body.success || !isGameId(body.data.game)) return reply.code(400).send({ error: 'That isn’t a game’s score.' })
    const me = await onPage(req, reply)
    if (!me) return reply.code(404).send({ error: 'That link doesn’t work any more.' })
    return scored(db, me, body.data.game, body.data.score)
  })

  // Leave the boards, or come back on them, from the card a round ends with: a freelancer has no You to do it on. Whoever has
  // an account as well leaves with both, as it's one person.
  app.post<{ Params: { token: string } }>('/f/:token/board', async (req, reply): Promise<GameBoard | void> => {
    reply.header('cache-control', 'no-store')
    const body = leaveBody.safeParse(req.body)
    if (!body.success || !isGameId(body.data.game)) return reply.code(400).send({ error: 'Say whether to leave the board.' })
    const me = await onPage(req, reply)
    if (!me) return reply.code(404).send({ error: 'That link doesn’t work any more.' })
    const { off, game } = body.data
    await db.transaction(async (tx) => {
      if ('account' in me) await tx.query(`UPDATE users SET off_board = $2 WHERE id = $1`, [me.account, off || null])
      else {
        await tx.query(
          `UPDATE users SET off_board = $2 WHERE lower(trim(email)) IN (SELECT lower(trim(p.email)) FROM people p WHERE p.id = $1 UNION SELECT jsonb_array_elements_text(p.other_emails) FROM people p WHERE p.id = $1)`,
          [me.personId, off || null]
        )
        if (off) await tx.query(`INSERT INTO people_off_board (person_id) VALUES ($1) ON CONFLICT DO NOTHING`, [me.personId])
        else await tx.query(`DELETE FROM people_off_board WHERE person_id = $1`, [me.personId])
      }
    })
    return boardFor(db, me, game)
  })
}
