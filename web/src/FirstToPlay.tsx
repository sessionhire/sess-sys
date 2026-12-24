import { dayLabel, gameOf, irishClock, irishToday, ROLE_LABELS, type FirstToPlay as First } from '@sh/shared'
import { Heading } from './Icon.tsx'
import { getJson, useAsked } from './jobs/rms.ts'

/** Who was first to play a hidden game (ADR 0320), on Admin › Use for directors: the one play that's ever kept, and never where a game is. */
export function FirstToPlay() {
  const asked = useAsked(true, 'first', () => getJson<First>('/api/games/first'))
  const first = asked.state === 'ready' ? asked.data.first : undefined
  const at = first ? new Date(first.at) : undefined
  return (
    <section className="card" aria-label="First to play a hidden game">
      <Heading icon="favourite">First to play a hidden game</Heading>
      {asked.state === 'loading' && (
        <p className="hint" role="status" aria-busy="true">
          Getting who was first…
        </p>
      )}
      {asked.state === 'offline' && <p className="hint">Needs signal: who was first is kept on the server.</p>}
      {asked.state === 'gone' && (
        <p className="alert" role="alert">
          {asked.error}
        </p>
      )}
      {first && at && (
        <p>
          <b>{first.name}</b> ({ROLE_LABELS[first.role].toLowerCase()}) played {gameOf(first.game)?.name ?? 'a game'}, {dayLabel(irishToday(at), irishToday())} at {irishClock(at)}.
        </p>
      )}
      {first === null && <p className="empty">Nobody yet.</p>}
      <p className="hint">Counts freelancers, staff crew and heads of department. The office, directors and system admins don’t count.</p>
    </section>
  )
}
