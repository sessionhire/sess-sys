import { BOARD_PERIOD_WORDS, BOARD_PERIODS, statOf, type Board, type BoardPeriod, type BoardRow, type LeaderBoard } from '@sh/shared'
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from './auth.ts'
import { Badge } from './Badge.tsx'
import { CrewViews } from './crew/CrewViews.tsx'
import { Top } from './jobs/common.tsx'
import { ask } from './server.ts'
import { ViewChoice } from './Views.tsx'
import { useView } from './view.ts'

/**
 * The leaderboard (ADR 0227, Colly 30 November 2026): for each count, the five who did most this month, this year or
 * ever, and your own place. Everyone who signs in sees it, and anyone can leave it (here or on You). Counts only,
 * never how fast; a director can turn it off for everyone (Admin › Company). Read from the server, so it needs signal.
 */

const n = (x: number) => x.toLocaleString('en-IE')

/** The places with a medal: first, second and third, in the trophies' metals. */
const MEDAL = { 1: 'gold', 2: 'silver', 3: 'bronze' } as const

/** One place on a board: also the rows of a hidden game's board (games/Arcade.tsx). */
export function Row({ row }: { row: BoardRow }) {
  const medal = MEDAL[row.place as 1 | 2 | 3]
  return (
    <li className="rank-row" data-me={row.me || undefined}>
      <span className="rank-place" data-medal={medal}>
        <span className="sr-only">Place </span>
        {row.place}
      </span>
      <span className="rank-name">
        {row.name}
        {row.me && <span className="rank-you"> · you</span>}
      </span>
      <span className="rank-count">{n(row.count)}</span>
    </li>
  )
}

function BoardCard({ board, period }: { board: Board; period: BoardPeriod }) {
  const stat = board.stat === 'score' ? undefined : statOf(board.stat)
  const title = stat ? stat.title : 'Trophy score'
  const id = `board-${board.stat}`
  return (
    <section className="card rank-board" aria-labelledby={id}>
      <h2 id={id} className="rank-head">
        {stat ? <Badge stat={stat.key} tier="gold" /> : <span className="rank-score-mark" data-egg-taps="mix" aria-hidden="true">★</span>}
        <span>{title}</span>
      </h2>
      {board.top.length === 0 ? (
        <p className="hint">Nobody yet {period === 'all' ? '' : BOARD_PERIOD_WORDS[period].toLowerCase()}.</p>
      ) : (
        <ol className="rank-list">
          {board.top.map((r, i) => (
            <Row key={i} row={r} />
          ))}
          {board.mine && (
            <>
              <li className="rank-gap" aria-hidden="true">
                ⋯
              </li>
              <Row row={board.mine} />
            </>
          )}
        </ol>
      )}
    </section>
  )
}

export function LeaderboardScreen() {
  const view = useView()
  const auth = useAuth()
  const [period, setPeriod] = useState<BoardPeriod>('month')
  const [board, setBoard] = useState<LeaderBoard | undefined>()
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(async (p: BoardPeriod) => {
    setProblem('')
    try {
      setBoard(await ask<LeaderBoard>(`/api/achievements/board?period=${p}`))
    } catch (err) {
      setProblem((err as Error).message)
    }
  }, [])
  useEffect(() => void load(period), [load, period])
  const leave = async (off: boolean) => {
    setBusy(true)
    try {
      await setOffBoard(off)
      await load(period)
    } catch (err) {
      setProblem((err as Error).message)
    }
    setBusy(false)
  }
  return (
    <div className="app crew jobs leaderboard">
      <Top view={view} title="Crew" views={<CrewViews view={view} current="leaderboard" />} heading="Leaderboard" />
      <p className="hint">The most done by each of us, counted from the work the app keeps: never how fast. Your own trophies are on <a href="#me/trophies">You</a>.</p>
      <ViewChoice label="Period" choices={BOARD_PERIODS.map((p) => [p, BOARD_PERIOD_WORDS[p]] as const)} current={period} onChoose={setPeriod} />
      {problem && (
        <p className="alert" role="alert">
          {problem}
        </p>
      )}
      {!board ? (
        !problem && <p className="hint">Looking up the board…</p>
      ) : !board.on ? (
        <section className="card">
          <p className="empty">A director has turned the leaderboard off. Your own trophies are still on You.</p>
        </section>
      ) : (
        <>
          {board.off && (
            <section className="card">
              <p>You've left the board, so nobody sees you on it. You can still see everyone else.</p>
              <button type="button" onClick={() => void leave(false)} disabled={busy} aria-busy={busy}>
                Join the board again
              </button>
            </section>
          )}
          <div className="rank-boards">
            {board.boards.map((b) => (
              <BoardCard key={b.stat} board={b} period={board.period} />
            ))}
          </div>
          {!board.off && auth.status === 'signed-in' && (
            <p className="hint">
              Rather not be on it?{' '}
              <button type="button" className="link" onClick={() => void leave(true)} disabled={busy} aria-busy={busy}>
                Leave the board
              </button>
            </p>
          )}
        </>
      )}
    </div>
  )
}

/** Leave the board, or join it again: kept with your account. */
export const setOffBoard = (off: boolean) => ask('/api/achievements/board/me', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ off }) })

/** Admin › Company: the whole board on or off. Each person's trophies are theirs either way. */
export function LeaderboardCard() {
  const [on, setOn] = useState<boolean | undefined>()
  const [problem, setProblem] = useState('')
  useEffect(() => {
    void ask<LeaderBoard>('/api/achievements/board?period=month')
      .then((b) => setOn(b.on))
      .catch((err: Error) => setProblem(err.message))
  }, [])
  const change = async (next: boolean) => {
    setProblem('')
    // Shown at once, and put back if the server says no.
    setOn(next)
    try {
      await ask('/api/achievements/board/setting', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: next }) })
    } catch (err) {
      setOn(!next)
      setProblem((err as Error).message)
    }
  }
  return (
    <section className="card">
      <h2>Leaderboard</h2>
      <p>
        Under Crew, everyone who signs in sees who did the most of each count this month, this year and ever. Anyone can leave it from You. Turned off,
        nobody sees it; each person's own trophies stay.
      </p>
      {on !== undefined && (
        <label className="signal">
          <input type="checkbox" role="switch" checked={on} onChange={(e) => void change(e.target.checked)} />
          <span>Show the leaderboard</span>
        </label>
      )}
      {problem && (
        <p className="alert" role="alert">
          {problem}
        </p>
      )}
    </section>
  )
}

/** On You's Trophies card: whether you're on the board, as a switch, and the way to it. Only for someone signed in. */
export function OnTheBoard() {
  const auth = useAuth()
  const [board, setBoard] = useState<LeaderBoard | undefined>()
  const [problem, setProblem] = useState('')
  const signedIn = auth.status === 'signed-in'
  useEffect(() => {
    if (!signedIn) return
    void ask<LeaderBoard>('/api/achievements/board?period=month')
      .then(setBoard)
      .catch(() => undefined)
  }, [signedIn])
  if (!signedIn || !board?.on) return null
  const change = async (on: boolean) => {
    setProblem('')
    setBoard({ ...board, off: !on })
    try {
      await setOffBoard(!on)
    } catch (err) {
      setBoard({ ...board, off: on })
      setProblem((err as Error).message)
    }
  }
  return (
    <>
      <label className="signal">
        <input type="checkbox" role="switch" checked={!board.off} onChange={(e) => void change(e.target.checked)} />
        <span>Show me on the leaderboard</span>
      </label>
      {problem && (
        <p className="alert" role="alert">
          {problem}
        </p>
      )}
    </>
  )
}
