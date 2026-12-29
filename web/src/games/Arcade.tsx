import { gameRank, weighable, type GameBoard, type GameInfo } from '@sh/shared'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Row } from '../Leaderboard.tsx'
import { ask } from '../server.ts'
import { useView } from '../view.ts'
import { createRunner, type Ended, type MakeGame, type Phase, type Runner } from './engine.ts'
import { GAMES_A } from './games-a.ts'
import { GAMES_B } from './games-b.ts'
import { GAMES_C } from './games-c.ts'
import { askOwnPage, tellPlayed } from './played.ts'
import { cameFrom } from './secrets.ts'
import { bestOf, keepBest, keepSound, soundKept, useBest } from './store.ts'
import './games.css'

/**
 * One hidden game, played (ADR 0232): a bar with the way back, its name, the sound and the score; under it the game on
 * the design system's canvas, dark in both themes; and over that a card before a round (how to play, Start), when the
 * app was put away mid-round, and after it (the score, how it reads, Play again, and the game's leaderboard, ADR
 * 0237). It covers the screen while it's open, places and all, as a game should have the whole phone.
 */
const MAKERS: Record<string, MakeGame> = { ...GAMES_A, ...GAMES_B, ...GAMES_C }

/** Back to where the game was opened from, when that was in the app; otherwise to Trophies, where the found ones are. */
const landedOnAGame = location.hash.startsWith('#play/')
function leave() {
  // Opened inside the app, or the app itself was opened on the game from another page (a freelancer's own): back is where it came from.
  if ((cameFrom() || landedOnAGame) && history.length > 1) history.back()
  else location.hash = '#me/trophies'
}

/**
 * The game's leaderboard, under a round's score (ADR 0237): the only place it's shown. Sending the score is what asks
 * for it, and what's sent is this device's best, so a best set with no signal gets there the next time a round ends
 * with some. It comes after the buttons, so Play again is where it was when the board arrives.
 */
type BoardState = { status: 'asking' } | { status: 'here'; board: GameBoard } | { status: 'no-signal' } | { status: 'nobody' }

/**
 * A freelancer's way off the boards and back (ADR 0341), under the board itself: they have no You to do it on, and it
 * is only said to someone who has found a game.
 */
function LeaveBoard({ board, onBoard }: { board: GameBoard; onBoard(b: GameBoard): void }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(false)
  const change = async () => {
    setBusy(true)
    setProblem(false)
    try {
      const next = await askOwnPage<GameBoard>('board', { game: board.game, off: !board.off })
      if (next) onBoard(next)
      else setProblem(true)
    } catch {
      setProblem(true)
    }
    setBusy(false)
  }
  return (
    <>
      <p className="hint">
        {board.off ? "You've left the leaderboards, so nobody sees your score. " : 'Everyone who plays sees this board. '}
        <button type="button" className="link" onClick={() => void change()} disabled={busy} aria-busy={busy}>
          {board.off ? 'Join them again' : 'Leave the leaderboards'}
        </button>
      </p>
      {problem && (
        <p className="alert" role="alert">
          That didn't go through. Try again when you have signal.
        </p>
      )}
    </>
  )
}

function GameBoardList({ state, guest, onBoard }: { state: BoardState; guest: boolean; onBoard(b: GameBoard): void }) {
  if (state.status === 'here' && !state.board.on) return null
  return (
    <div className="game-board">
      <h3 id="game-board">Leaderboard</h3>
      {state.status === 'asking' ? (
        <p className="hint">Looking up the leaderboard…</p>
      ) : state.status === 'no-signal' ? (
        <p className="hint">The leaderboard needs signal. Your score is kept on this phone and goes up next time.</p>
      ) : state.status === 'nobody' ? (
        <p className="hint">We can't tell who's playing. To be on the leaderboard, open your own Session Hire page in this browser once, then play again.</p>
      ) : (
        <>
          {state.board.top.length === 0 ? (
            <p className="hint">Nobody is on it yet.</p>
          ) : (
            <ol className="rank-list" aria-labelledby="game-board">
              {state.board.top.map((r, i) => (
                <Row key={i} row={r} />
              ))}
              {state.board.mine && (
                <>
                  <li className="rank-gap" aria-hidden="true">
                    ⋯
                  </li>
                  <Row row={state.board.mine} />
                </>
              )}
            </ol>
          )}
          {guest ? (
            <LeaveBoard board={state.board} onBoard={onBoard} />
          ) : (
            state.board.off && <p className="hint">You've left the leaderboard, so your own score isn't shown on it.</p>
          )}
        </>
      )}
    </div>
  )
}

export default function Arcade({ info, fresh, guest }: { info: GameInfo; fresh: boolean; guest: boolean }) {
  const view = useView()
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const runner = useRef<Runner | undefined>(undefined)
  const [phase, setPhase] = useState<Phase>('ready')
  const [ended, setEnded] = useState<Ended | undefined>()
  const [score, setScore] = useState(0)
  const [sound, setSound] = useState(soundKept)
  const best = useBest()[info.id] ?? 0
  // What Higher or lower weighs is read once, as the round opens: the stock list changing under a round changes nothing in it.
  const [weighed] = useState(() => weighable(view.warehouse.models))

  useEffect(() => {
    const make = MAKERS[info.id]
    if (!canvas.current || !stage.current || !make) return
    const r = createRunner(canvas.current, stage.current, {
      info,
      make,
      best: () => bestOf(info.id),
      kit: weighed.kit,
      kitReal: weighed.real,
      onScore: setScore,
      onPhase: (p, e) => {
        if (e) {
          if (e.newBest) keepBest(info.id, e.score)
          setEnded(e)
        }
        setPhase(p)
      },
    })
    r.setMuted(!soundKept())
    runner.current = r
    return () => {
      r.destroy()
      runner.current = undefined
    }
  }, [info, weighed])

  // A round ended: its score goes up, and the game's board comes back. A guest's goes by their own page (ADR 0341).
  const [board, setBoard] = useState<BoardState>({ status: 'asking' })
  useEffect(() => {
    if (phase !== 'over' || !ended) return
    let live = true
    setBoard({ status: 'asking' })
    const score = { game: info.id, score: Math.max(ended.score, bestOf(info.id)) }
    const sent = guest
      ? askOwnPage<GameBoard>('score', score)
      : ask<GameBoard>('/api/games/score', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(score) }, 10_000)
    sent
      .then((b) => live && setBoard(b ? { status: 'here', board: b } : { status: 'nobody' }))
      .catch(() => live && setBoard({ status: 'no-signal' }))
    return () => {
      live = false
    }
  }, [phase, ended, guest, info.id])

  // A round is under way: the first person ever to play one is kept (ADR 0320).
  useEffect(() => {
    if (phase === 'play') tellPlayed(info.id, guest)
  }, [phase, guest, info.id])

  // Escape leaves, as it shuts anything laid over the app.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) leave()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  // The card arrives under a finger or a key that was still playing: its buttons hear nothing until it has been seen.
  const overSince = useRef(-Infinity)
  useLayoutEffect(() => {
    if (phase === 'over') overSince.current = performance.now()
  }, [phase])
  const seen = () => performance.now() - overSince.current > 400
  const start = () => seen() && runner.current?.start()
  const toggleSound = () => {
    runner.current?.setMuted(sound)
    keepSound(!sound)
    setSound(!sound)
  }
  const playing = phase === 'play' || phase === 'count' || phase === 'paused'
  const soundButton = (
    <button type="button" aria-pressed={sound} onClick={toggleSound}>
      Sound
    </button>
  )
  const rank = ended && gameRank(ended.score, info.ranks)
  return (
    <div className="game" data-phase={phase}>
      <header className="game-bar">
        <button type="button" onClick={leave}>
          Back
        </button>
        <h1>{info.name}</h1>
        {/* One button's room on a phone: the sound before and after a round, the pause during it (the sound is on the pause's card). */}
        {playing ? (
          <button type="button" disabled={phase === 'paused'} onClick={() => runner.current?.pause()}>
            Pause
          </button>
        ) : (
          soundButton
        )}
        <p className="game-num">
          <span>Score</span>
          <b data-testid="game-score">{score}</b>
        </p>
        <p className="game-num game-best">
          <span>Best</span>
          <b>{best}</b>
        </p>
      </header>
      <div className="game-stage" ref={stage}>
        <canvas ref={canvas} role="img" aria-label={`${info.name}: ${info.blurb}`} />
        {phase === 'ready' && (
          <div className="game-veil">
            <section className="card game-sheet" aria-labelledby="game-how">
              {fresh && <p className="game-found">You found a hidden game. It’s kept on your Trophies page.</p>}
              <h2 id="game-how">How to play</h2>
              <ul>
                {info.how.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <p className="hint">{info.keys} P pauses.</p>
              {info.id === 'hilo' && !weighed.real && <p className="hint">The stock list hasn’t enough weights on it yet, so these are rough examples.</p>}
              <button type="button" className="primary" onClick={start} autoFocus>
                Start
              </button>
              {info.id === 'gig' && <a href="#play/gig/race">Race others at a table</a>}
            </section>
          </div>
        )}
        {phase === 'paused' && (
          <div className="game-veil">
            <section className="card game-sheet" aria-labelledby="game-paused">
              <h2 id="game-paused">Paused</h2>
              <div className="game-actions">
                <button type="button" className="primary" onClick={() => runner.current?.resume()} autoFocus>
                  Carry on
                </button>
                {soundButton}
                <button type="button" onClick={leave}>
                  Leave the game
                </button>
              </div>
            </section>
          </div>
        )}
        {phase === 'over' && ended && rank && (
          <div className="game-veil game-veil-over">
            <section className="card game-sheet" aria-labelledby="game-over">
              <h2 id="game-over">{ended.title}</h2>
              <p className="game-score">
                <b>{ended.score}</b> <span>{ended.newBest ? 'New best' : `Best ${ended.best}`}</span>
              </p>
              <p>{ended.line}</p>
              <div className="game-rank">
                <p>
                  You played like <b>{rank.name}</b>
                </p>
                <span className="trophy-bar" aria-hidden="true">
                  <span style={{ inlineSize: `${Math.round(rank.share * 100)}%` }} />
                </span>
                <p className="hint">{rank.next ? `${rank.next.name} at ${rank.next.at}` : 'Top of the call sheet.'}</p>
              </div>
              <div className="game-actions">
                <button type="button" className="primary" onClick={start} autoFocus>
                  Play again
                </button>
                <button type="button" onClick={() => seen() && leave()}>
                  Leave the game
                </button>
              </div>
              {info.id === 'gig' && <a href="#play/gig/race">Race others at a table</a>}
              <GameBoardList state={board} guest={guest} onBoard={(b) => setBoard({ status: 'here', board: b })} />
            </section>
          </div>
        )}
      </div>
    </div>
  )
}
