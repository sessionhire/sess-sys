import { bestScores, foundGames, type GameId } from '@sh/shared'
import { useMemo, useSyncExternalStore } from 'react'

/**
 * Which hidden games this device has found, and its best score at each (ADR 0232): kept in localStorage under
 * `sh.games.found` and `sh.games.best`, never sent anywhere. Storage that's refused (private browsing) means nothing
 * is remembered; the games still play.
 */
const FOUND = 'sh.games.found'
const BEST = 'sh.games.best'
const listeners = new Set<() => void>()

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Not kept: nothing here depends on it.
  }
  for (const fn of listeners) fn()
}
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

/** Notes a game as found. True the first time. */
export function markFound(id: GameId): boolean {
  const found = foundGames(read(FOUND))
  if (found.includes(id)) return false
  write(FOUND, JSON.stringify([...found, id]))
  return true
}

export const bestOf = (id: GameId): number => bestScores(read(BEST))[id] ?? 0

/** Keeps a score if it beats the one kept. */
export function keepBest(id: GameId, score: number) {
  const best = bestScores(read(BEST))
  if (score > (best[id] ?? 0)) write(BEST, JSON.stringify({ ...best, [id]: score }))
}

/** The games found on this device, in the games' own order. */
export function useFound(): GameId[] {
  const kept = useSyncExternalStore(subscribe, () => read(FOUND))
  return useMemo(() => foundGames(kept), [kept])
}

/** This device's best score at each game played. */
export function useBest(): Partial<Record<GameId, number>> {
  const kept = useSyncExternalStore(subscribe, () => read(BEST))
  return useMemo(() => bestScores(kept), [kept])
}
