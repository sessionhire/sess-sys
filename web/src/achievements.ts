import { earnedBy, newlyEarned, NO_COUNTS, TIER_POINTS, type Achievement, type AchievementsMe, type StatCounts } from '@sh/shared'
import { useSyncExternalStore } from 'react'
import { currentAuth, onAuth } from './auth.ts'
import { ask } from './server.ts'
import { client } from './sync.ts'

/**
 * Achievements (ADR 0225): this person's counts and trophies, asked of the
 * server, which reads them from the history. Asked once the app opens, when
 * it comes back to the front, and a moment after any of this person's own
 * counted work (a scan, a finished count, labels, a product finished) has
 * reached the server; never on a timer, and never for anyone else's work.
 *
 * What is newly reached is queued for the unlock pop-up (Unlocked.tsx) and
 * told to the server as seen, so it pops up once, on one device.
 */

/** The commands whose landing can change a count. */
const COUNTED = new Set(['move.record', 'count.record', 'labels.reserve', 'model.finished', 'inspection.record', 'fault.report', 'fault.close'])
/** Long enough for a run of scans to land as one look. */
const SETTLE_MS = 1500

export interface TrophiesState {
  status: 'loading' | 'offline' | 'ready'
  counts: StatCounts
  seen: string[]
}

let state: TrophiesState = { status: 'loading', counts: NO_COUNTS, seen: [] }
/** One unlock pop-up: the highest new tier of each count, the rarest first, and what every new tier adds to the score. */
export interface Unlock {
  id: number
  top: Achievement[]
  points: number
}
/** Unlocks waiting to be shown, the first on screen. */
let queue: Unlock[] = []
let unlocks = 0
const listeners = new Set<() => void>()
const tell = () => {
  for (const fn of listeners) fn()
}
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

export const useTrophies = () => useSyncExternalStore(subscribe, () => state)
export const useUnlocks = () => useSyncExternalStore(subscribe, () => queue)

/** The pop-up on screen has gone. */
export function unlockShown() {
  queue = queue.slice(1)
  tell()
}

const canAsk = () => {
  const a = currentAuth()
  return a.status === 'signed-in' || a.status === 'open'
}

/**
 * With no sign-in, "you" is everyone who used this copy, so nothing pops up: the counts are on You, and that's all. A
 * copy for a look or a test can ask for the pop-ups with this key set to 1 in its storage.
 */
export const POP_UPS_KEY = 'sh.trophies.popUps'
function popsUp(): boolean {
  if (currentAuth().status === 'signed-in') return true
  try {
    return localStorage.getItem(POP_UPS_KEY) === '1'
  } catch {
    return false
  }
}

let asking = false
let again = false
export async function lookAgain(): Promise<void> {
  if (!canAsk()) return
  if (asking) {
    again = true
    return
  }
  asking = true
  try {
    const me = await ask<AchievementsMe>('/api/achievements')
    const fresh = newlyEarned(me.counts, me.seen)
    state = { status: 'ready', counts: me.counts, seen: me.seen }
    if (fresh.length && popsUp()) {
      // Every tier reached is seen, the lower ones climbed past on the way too.
      const all = earnedBy(me.counts).filter((a) => !me.seen.includes(a.key))
      const keys = all.map((a) => a.key)
      queue = [...queue, { id: ++unlocks, top: fresh, points: all.reduce((n, a) => n + TIER_POINTS[a.tier], 0) }]
      state = { ...state, seen: [...me.seen, ...keys] }
      void ask('/api/achievements/seen', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ keys }) }).catch(() => {
        // Not kept: it may pop up once more on another look, which is all.
      })
    }
  } catch {
    if (state.status === 'loading') state = { ...state, status: 'offline' }
  } finally {
    asking = false
    tell()
  }
  if (again) {
    again = false
    void lookAgain()
  }
}

let timer: number | undefined
/** Look again in a moment: after work that isn't sent through the sync, such as a photo going up. */
export const achievementsSoon = () => {
  window.clearTimeout(timer)
  timer = window.setTimeout(() => void lookAgain(), SETTLE_MS)
}

let started = false
/** Start watching, once, from the shell. */
export function watchAchievements() {
  if (started) return
  started = true
  let waiting = new Set<string>()
  const note = () => {
    const now = new Set(client.waiting.filter((m) => COUNTED.has(m.name)).map((m) => m.id))
    // Something counted that was waiting has landed.
    for (const id of waiting) if (!now.has(id)) return void ((waiting = now), achievementsSoon())
    waiting = now
  }
  client.subscribe(note)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') achievementsSoon()
  })
  onAuth(() => void lookAgain())
  void lookAgain()
}
