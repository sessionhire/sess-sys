import type { GameId } from '@sh/shared'
import { ask } from '../server.ts'

/**
 * Tells the server a round was started, once each time the app is opened, so the first person ever to play is kept (ADR 0320). A
 * guest, sent from their own page, is who that page is: it left its address in this tab (EGG_SCRIPT, server/src/crew/page.ts).
 * No answer (no signal) means the next round says it again. Nothing on the screen waits for it or speaks of it.
 */
const PAGE = 'sh.games.page'
let told = false

const ownPage = (): string | undefined => {
  try {
    const page = sessionStorage.getItem(PAGE) ?? ''
    return /^\/f\/[\w-]+$/.test(page) ? page : undefined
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
