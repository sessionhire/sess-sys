import { plural, TIER_WORDS, type Achievement } from '@sh/shared'
import { useEffect, useRef, useState } from 'react'
import { unlockShown, useUnlocks } from './achievements.ts'
import { Badge } from './Badge.tsx'
import { confetti } from './confetti.ts'
import { Icon } from './Icon.tsx'

/** How long a pop-up stays, unless the pointer or the focus is on it. */
const SHOWN_MS = 6000
/** The tiers' metals for the confetti; the stylesheet has the same, for the plate. */
const METAL = { bronze: '#c07a3f', silver: '#b4bcc6', gold: '#e0ab22', platinum: '#9ad8e6' } as const

/**
 * An achievement unlocked (ADR 0225): a pop-up that drops in at the top of the screen, away from the bar and the
 * page's own pop-ups at the foot, with the trophy, its tier and name, what it took and what it adds to the score,
 * while confetti goes up behind it. One at a time; a first look at someone's trophies is one pop-up that counts
 * them. It never takes the focus, says itself once to a screen reader, and goes by itself after six seconds, or
 * sooner with its close button. Pressing it opens the trophy list on You.
 */
export function Unlocked() {
  const queue = useUnlocks()
  const now = queue[0]
  const [leaving, setLeaving] = useState(false)
  const held = useRef(false)
  const timer = useRef<number | undefined>(undefined)

  const close = () => {
    window.clearTimeout(timer.current)
    setLeaving(true)
    window.setTimeout(() => {
      setLeaving(false)
      unlockShown()
    }, 200)
  }
  const wait = () => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      if (!held.current) close()
    }, SHOWN_MS)
  }

  useEffect(() => {
    if (!now) return
    confetti(METAL[now.top[0]!.tier])
    wait()
    return () => window.clearTimeout(timer.current)
    // Once for each pop-up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now?.id])

  if (!now) return null
  const first = now.top[0]!
  const more = now.top.length - 1
  const hold = (on: boolean) => {
    held.current = on
    if (!on) wait()
  }
  return (
    <div className="unlocked-layer">
      <div
        className="unlocked"
        aria-live="polite"
        data-tier={first.tier}
        data-leaving={leaving || undefined}
        onPointerEnter={() => hold(true)}
        onPointerLeave={() => hold(false)}
        onFocus={() => hold(true)}
        onBlur={() => hold(false)}
      >
        <a className="unlocked-link" href="#me/trophies" onClick={close}>
          <Badge stat={first.stat} tier={first.tier} size="large" />
          <span className="unlocked-words">
            <small className="unlocked-kicker">{more ? `${now.top.length} achievements unlocked` : `Unlocked · ${TIER_WORDS[first.tier]}`}</small>
            <b>{more ? namesOf(now.top) : first.name}</b>
            <small>
              {more ? 'See them on your trophy list' : capital(first.says)} · <span className="unlocked-points">+{plural(now.points, 'point')}</span>
            </small>
          </span>
        </a>
        <button type="button" className="icon-button unlocked-close" aria-label="Close" onClick={close}>
          <Icon name="close" />
        </button>
      </div>
    </div>
  )
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** "Gold: Thousand-item pick, and 2 more" for a first look with several at once. */
function namesOf(top: Achievement[]): string {
  const named = top.slice(0, 2).map((a) => a.name)
  const rest = top.length - named.length
  return rest ? `${named.join(', ')} and ${rest} more` : named.join(' and ')
}
