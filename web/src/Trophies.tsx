import { ACHIEVEMENTS, bestFor, earnedBy, gameOf, GAMES, nextFor, scoreOf, STATS, TIER_WORDS, TIERS, type Achievement, type Stat, type StatCounts } from '@sh/shared'
import { useEffect } from 'react'
import { lookAgain, useTrophies, type TrophiesState } from './achievements.ts'
import { Badge } from './Badge.tsx'
import { useBest, useFound } from './games/store.ts'
import { OnTheBoard } from './Leaderboard.tsx'
import { Top } from './jobs/common.tsx'
import { MENU } from './Up.tsx'
import { useView } from './view.ts'
import { thisDevice } from './thisDevice.ts'

/**
 * Trophies (ADR 0225): a person's own score, what they've unlocked and what's next, on You, and every trophy there
 * is on its own page (#me/trophies). Counts only, from the work the app keeps; never how fast.
 */

const n = (x: number) => x.toLocaleString('en-IE')

/** How far towards the next tier, from the last one reached (or none), as a share of the way. */
function towards(stat: Stat, count: number): { next: Achievement; share: number } | undefined {
  const next = nextFor(stat.key, count)
  if (!next) return undefined
  const from = bestFor(stat.key, count)?.target ?? 0
  return { next, share: Math.max(0, Math.min(1, (count - from) / (next.target - from))) }
}

function Progress({ share }: { share: number }) {
  return (
    <span className="trophy-bar" aria-hidden="true">
      <span style={{ inlineSize: `${Math.round(share * 100)}%` }} />
    </span>
  )
}

/** The tiers reached, highest first: "2 gold, 3 silver and 5 bronze". */
function tally(counts: StatCounts): string {
  const got = earnedBy(counts)
  const parts = [...TIERS]
    .reverse()
    .map((t) => [t, got.filter((a) => a.tier === t).length] as const)
    .filter(([, k]) => k > 0)
    .map(([t, k]) => `${k} ${TIER_WORDS[t].toLowerCase()}`)
  if (!parts.length) return 'None yet'
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

function Waiting({ state }: { state: TrophiesState }) {
  if (state.status === 'offline') return <p className="hint">Trophies are looked up on the server, so they need signal. They'll be here when you have it.</p>
  return <p className="hint">Looking up your trophies…</p>
}

function Score({ counts }: { counts: StatCounts }) {
  const got = earnedBy(counts).length
  return (
    <div className="trophy-score">
      <p>
        <span className="trophy-points" data-egg-taps="mix">{n(scoreOf(counts))}</span> <span>points</span>
      </p>
      <p className="hint">
        {got} of {ACHIEVEMENTS.length} trophies · {tally(counts)}
      </p>
    </div>
  )
}

/** On You: the score and the three trophies nearest to being reached. */
export function TrophiesCard() {
  const state = useTrophies()
  const { counts } = state
  const near = STATS.map((s) => ({ stat: s, count: counts[s.key], to: towards(s, counts[s.key]) }))
    .filter((x) => x.to)
    .sort((a, b) => b.to!.share - a.to!.share || a.to!.next.target - b.to!.next.target)
    .slice(0, 3)
  return (
    <section className="card trophies" aria-labelledby="trophies-heading">
      <h2 id="trophies-heading">Trophies</h2>
      {state.status !== 'ready' ? (
        <Waiting state={state} />
      ) : (
        <>
          <Score counts={counts} />
          <h3>Next up</h3>
          <ul className="trophy-list">
            {near.map(({ stat, count, to }) => (
              <li key={stat.key}>
                <Badge stat={stat.key} tier={null} />
                <span className="trophy-words">
                  <b>{to!.next.name}</b>
                  <small>
                    {n(count)} of {n(to!.next.target)} {to!.next.target === 1 ? stat.one : stat.many} · {TIER_WORDS[to!.next.tier]}
                  </small>
                  <Progress share={to!.share} />
                </span>
              </li>
            ))}
          </ul>
          <p className="trophy-links">
            <a href="#me/trophies">All trophies</a>
            <a href="#crew/leaderboard">Leaderboard</a>
          </p>
          <OnTheBoard />
        </>
      )}
    </section>
  )
}

/** #me/trophies: every count with its four tiers, what's reached, and how far to the next. */
export function TrophiesScreen() {
  const view = useView()
  const state = useTrophies()
  useEffect(() => void lookAgain(), [])
  const { counts } = state
  return (
    <div className="app you trophies-page">
      <Top view={view} title="Trophies" up={{ steps: [MENU, { href: '#me', label: 'You' }], here: 'Trophies' }} heading="Trophies" />
      <p className="hint">
        For the everyday work: each count has four tiers, bronze to platinum. Counted from what the app already keeps, never how fast.
      </p>
      {state.status !== 'ready' ? (
        <section className="card">
          <Waiting state={state} />
        </section>
      ) : (
        <>
          <section className="card">
            <h2>Your score</h2>
            <Score counts={counts} />
          </section>
          {STATS.map((s) => {
            const count = counts[s.key]
            const to = towards(s, count)
            return (
              <section key={s.key} className="card trophy-stat" aria-labelledby={`stat-${s.key}`}>
                <div className="trophy-stat-head">
                  <h2 id={`stat-${s.key}`}>{s.title}</h2>
                  <span className="trophy-count">{n(count)}</span>
                </div>
                <ul className="trophy-tiers">
                  {ACHIEVEMENTS.filter((a) => a.stat === s.key).map((a) => {
                    const got = count >= a.target
                    return (
                      <li key={a.key} data-got={got || undefined}>
                        <Badge stat={s.key} tier={got ? a.tier : null} />
                        <span className="trophy-words">
                          <b>{a.name}</b>
                          <small>
                            {TIER_WORDS[a.tier]} · {n(a.target)}
                            <span className="sr-only">{got ? ', unlocked' : ', not yet'}</span>
                          </small>
                        </span>
                      </li>
                    )
                  })}
                </ul>
                {to ? (
                  <div className="trophy-next">
                    <small>
                      {n(to.next.target - count)} more to {to.next.name}, {TIER_WORDS[to.next.tier].toLowerCase()}
                    </small>
                    <Progress share={to.share} />
                  </div>
                ) : (
                  <p className="hint">Every tier reached.</p>
                )}
                <p className="hint">{s.where}</p>
              </section>
            )
          })}
        </>
      )}
      <FoundGames />
    </div>
  )
}

/**
 * The hidden games this device has found (ADR 0232): nothing at all until one is, so the page doesn't say there's
 * anything to look for; then each one found, to play again, with how many there are. Where the rest are isn't said.
 */
function FoundGames() {
  const found = useFound()
  const best = useBest()
  if (!found.length) return null
  return (
    <section className="card" aria-labelledby="games-found">
      <div className="trophy-stat-head">
        <h2 id="games-found">Hidden games</h2>
        <span className="trophy-count">
          {found.length} of {GAMES.length}
        </span>
      </div>
      <ul className="games-found">
        {found.map((id) => {
          const game = gameOf(id)
          return (
            game && (
              <li key={id}>
                <a href={`#play/${id}`}>{game.name}</a>
                <small>{best[id] ? `Best ${n(best[id])}` : 'Not played yet'}</small>
              </li>
            )
          )
        })}
      </ul>
      <p className="hint">{found.length < GAMES.length ? `Found on ${thisDevice()}. The rest are around the app somewhere.` : `Every one found, on ${thisDevice()}.`}</p>
    </section>
  )
}
