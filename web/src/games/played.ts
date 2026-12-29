import type { GameId } from '@sh/shared'
import { ask } from '../server.ts'

/**
 * Tells the server a round was started, once each time the app is opened, so the first person ever to play is kept (ADR 0320). A
 * guest, sent from their own page, is who that page is: it left its address in this tab (EGG_SCRIPT, server/src/crew/page.ts).
 * No answer (no signal) means the next round says it again. Nothing on the screen waits for it or speaks of it.
 */
const PAGE = 'sh.games.page'
let told = false

/**
 * The page a guest came from: left in the tab by that page as it opened the game, and kept on the device from then on, so
 * a table's link opened later, in another tab, still knows whose phone this is (ADR 0339). It is the address their
 * browser's history already holds, read by this app alone.
 */
export const ownPage = (): string | undefined => {
  const isPage = (page: string | null): page is string => /^\/f\/[\w-]+$/.test(page ?? '')
  try {
    const here = sessionStorage.getItem(PAGE)
    if (isPage(here)) {
      localStorage.setItem(PAGE, here)
      return here
    }
    const kept = localStorage.getItem(PAGE)
    return isPage(kept) ? kept : undefined
  } catch {
    return undefined
  }
}

export function tellPlayed(game: GameId, guest: boolean) {
  const page = guest ? ownPage() : '/api/games'
  if (told || !page) return
  told = true
  ask(`${page}/played`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ game }) }, 10_000).catch(() => (told = false))
}

/**
 * Asks something of a guest's own page (ADR 0341): the one they came from, or theirs as someone signed in to it. Nothing
 * back when neither is theirs, so nobody can say who is playing. Throws when there's no answer, or one that isn't yes.
 */
export async function askOwnPage<T>(what: 'score' | 'board', body: unknown): Promise<T | undefined> {
  const base = import.meta.env.VITE_API_BASE ?? ''
  for (const page of new Set([ownPage(), '/f/me'])) {
    if (!page) continue
    const res = await fetch(`${base}${page}/${what}`, {
      method: 'POST',
      cache: 'no-store',
      // Not signed in, /f/me sends a browser to the sign-in: here that means it isn't theirs.
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 404) continue
    if (!res.ok) throw new Error(`The server answered ${res.status}.`)
    return (await res.json()) as T
  }
  return undefined
}
