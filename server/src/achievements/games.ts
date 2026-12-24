import { BOARD_TOP, boardName, FIRST_COUNTS, GAME_SCORE_MAX, isGameId, isSystemAdmin, rank, type FirstToPlay, type GameBoard, type GameId, type Role } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { roleOfAccount } from '../auth/roles.ts'
import { signedInStaff } from '../auth/routes.ts'
import { personByToken } from '../crew/store.ts'
import type { Db, Queryable } from '../db.ts'
import { accountOf, boardOff, boardPeople } from './routes.ts'

/**
 * The hidden games' boards (ADR 0237, Colly 2 December 2026): each account's best score at each game, and the five
 * best at a game with your own place, given back when a round's score is sent. That is the only time it's asked for:
 * the board is on the card a round ends with and nowhere else, so it gives no game's hiding place away.
 *
 * Who is on it follows the Crew leaderboard (ADR 0227): accounts only, not the ones disabled or archived, not anyone
 * who left the board, and nobody when a director turned it off. A score is still kept for someone off the board, so
 * it's there if they come back. The score is the phone's word for it, capped at a number no round reaches.
 */

/** One game's board, with this account's own row. */
export async function gameBoard(q: Queryable, me: string | null, game: GameId): Promise<Pick<GameBoard, 'top' | 'mine'>> {
  const [everyone, scores] = await Promise.all([
    boardPeople(q),
    q.query<{ user_id: string; best: number }>(`SELECT user_id, best FROM game_scores WHERE game = $1`, [game]),
  ])
  const best = new Map(scores.rows.map((r) => [r.user_id, r.best]))
  // With no sign-in (a copy on a laptop, the tests) the one player is "You".
  const players = me === '' ? [{ id: '', name: 'You' }] : everyone
  const ranked = rank(players.map((p) => ({ name: p.id === '' ? p.name : boardName(p.name), count: best.get(p.id) ?? 0, me: p.id === me })).sort((a, b) => a.name.localeCompare(b.name)))
  const top = ranked.filter((r) => r.place <= BOARD_TOP).slice(0, BOARD_TOP + 2)
  const mine = ranked.find((r) => r.me)
  return { top, ...(mine && !top.includes(mine) ? { mine } : {}) }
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

export function registerGameScores(app: FastifyInstance, db: Db, options: { signIn: boolean }) {
  // A round ended: keep the score if it's this account's best at the game, and give the game's board back.
  app.post('/api/games/score', async (req, reply): Promise<GameBoard | void> => {
    reply.header('cache-control', 'no-store')
    const account = accountOf(req, options.signIn)
    if (account === undefined) return reply.code(401).send({ error: 'Sign in first.' })
    const body = scoreBody.safeParse(req.body)
    if (!body.success || !isGameId(body.data.game)) return reply.code(400).send({ error: 'That isn’t a game’s score.' })
    const { game, score } = body.data
    if (score > 0)
      await db.query(
        `INSERT INTO game_scores (user_id, game, best) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, game) DO UPDATE SET best = EXCLUDED.best, at = now() WHERE game_scores.best < EXCLUDED.best`,
        [account, game, score]
      )
    const off = account ? (await db.query<{ off: boolean | null }>(`SELECT off_board AS off FROM users WHERE id = $1`, [account])).rows[0]?.off === true : false
    if (await boardOff(db)) return { game, on: false, off, top: [] }
    // Read where it was written, so the score just sent is on the board it comes back with.
    return { game, on: true, off, ...(await gameBoard(db, account, game)) }
  })
}
