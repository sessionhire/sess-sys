import { SEAT_HELD_MS, type TableAt, type TableHeard, type TableNo, type TableSaid, type TableTold } from '@sh/shared'
import { ownPage } from './played.ts'

/**
 * This device's connection to a table (ADR 0339, shared/src/tables.ts): a live connection of its own, apart from the
 * app's, open only while a table is on the screen. It keeps a key for its seat in the tab, so a connection made again
 * (a tunnel, a call, the app put away, which on an iPhone always ends it) sits back down in the same seat. It tries
 * again by itself for as long as the server holds the seat, and then says the table is lost.
 */

const base = import.meta.env.VITE_API_BASE ?? ''
const KEY = 'sh.games.seat'

/** The seat's key: made once a tab, and kept through a reload. */
function seatKey(): string {
  try {
    const kept = sessionStorage.getItem(KEY)
    if (kept && /^[\w-]{16,64}$/.test(kept)) return kept
  } catch {
    // No storage: a key for as long as the page lasts.
  }
  const key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
  try {
    sessionStorage.setItem(KEY, key)
  } catch {
    // As above.
  }
  return key
}

/**
 * The addresses a table might be reached by, likeliest first: the app's own for someone signed in to it; for anyone
 * else the page they came from, then the app's (a copy with no sign-in), then their page as someone signed in to it.
 */
const ways = (guest: boolean): string[] =>
  guest ? [ownPage(), '/api/games/table', '/f/me'].filter((w): w is string => !!w).map((w) => (w.startsWith('/f/') ? `${w}/table` : w)) : ['/api/games/table']

/** Why there's no table: the server's own reason, `lost` when it stopped answering for longer than a seat is held, `unreached` when it never answered at all. */
export type TableEnd = TableNo['why'] | 'lost' | 'unreached'

export interface TableLink {
  tell(told: TableTold): void
  /** Give the seat up and close. */
  leave(): void
}

/** Longer than two of the server's beats: heard from in none of it, the connection is taken as gone and made again. */
const SILENCE_MS = 40_000
/** A connection that hasn't opened in this long won't: an iPhone back from the background can leave one hanging. */
const OPENING_MS = 8_000

export function joinTable(opts: {
  guest: boolean
  /** The table to join, or none to open one. */
  code?: string
  onTable(said: TableSaid): void
  onAt(at: TableAt['a']): void
  /** The connection came or went: while it's gone, it's being made again. */
  onLive(live: boolean): void
  onEnd(why: TableEnd): void
}): TableLink {
  const key = seatKey()
  const paths = ways(opts.guest)
  let way = 0
  let code = opts.code
  let seated = false
  let over = false
  let ws: WebSocket | undefined
  let lostAt: number | undefined
  let tries = 0
  let again: ReturnType<typeof setTimeout> | undefined
  let silence: ReturnType<typeof setTimeout> | undefined
  let opening: ReturnType<typeof setTimeout> | undefined

  const end = (why: TableEnd) => {
    if (over) return
    over = true
    stop()
    opts.onEnd(why)
  }
  const stop = () => {
    clearTimeout(again)
    clearTimeout(silence)
    clearTimeout(opening)
    document.removeEventListener('visibilitychange', seen)
    removeEventListener('online', seen)
    const was = ws
    ws = undefined
    was?.close()
  }
  const connect = () => {
    if (over) return
    clearTimeout(again)
    const url = new URL(`${paths[way]}?key=${key}${code ? `&code=${code}` : ''}`, base || location.href)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const mine = new WebSocket(url)
    ws = mine
    const gone = () => {
      if (ws !== mine || over) return
      ws = undefined
      clearTimeout(silence)
      clearTimeout(opening)
      mine.close()
      if (!seated) {
        // Never seated by this way in: the next one, and when there are no more, it can't be reached.
        if (++way < paths.length) return connect()
        if (++tries >= 3) return end('unreached')
        way = 0
      } else {
        opts.onLive(false)
        lostAt ??= Date.now()
        if (Date.now() - lostAt > SEAT_HELD_MS) return end('lost')
        tries++
      }
      again = setTimeout(connect, Math.min(4000, 400 * 2 ** Math.min(tries, 4)))
    }
    const heard = () => {
      clearTimeout(silence)
      silence = setTimeout(gone, SILENCE_MS)
    }
    opening = setTimeout(gone, OPENING_MS)
    mine.onopen = () => {
      clearTimeout(opening)
      heard()
    }
    mine.onclose = gone
    mine.onerror = gone
    mine.onmessage = (e) => {
      if (ws !== mine) return
      heard()
      let said: TableHeard
      try {
        said = JSON.parse(String(e.data)) as TableHeard
      } catch {
        return
      }
      if (said.t === 'table') {
        seated = true
        code = said.code
        lostAt = undefined
        tries = 0
        opts.onLive(true)
        opts.onTable(said)
      } else if (said.t === 'at') opts.onAt(said.a)
      else if (said.t === 'no') {
        // Nobody this way in: there may be another. Any other no is the table's own answer.
        if (said.why === 'who' && !seated && way + 1 < paths.length) {
          way++
          ws = undefined
          mine.close()
          connect()
        } else end(said.why)
      }
    }
  }
  /** Back on the screen, or back in signal: a connection that died unseen is made again now rather than at its next try. */
  let hiddenAt: number | undefined
  function seen() {
    if (over) return
    if (document.hidden) {
      hiddenAt = Date.now()
      return
    }
    // Put away for more than a moment: a phone has usually ended the connection without saying, so a new one takes the seat over.
    const away = hiddenAt !== undefined && Date.now() - hiddenAt > 3000
    hiddenAt = undefined
    if (ws && ws.readyState <= WebSocket.OPEN && !away) return
    const was = ws
    ws = undefined
    clearTimeout(silence)
    clearTimeout(opening)
    was?.close()
    connect()
  }
  document.addEventListener('visibilitychange', seen)
  addEventListener('online', seen)
  connect()

  return {
    tell(told) {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(told))
    },
    leave() {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'leave' } satisfies TableTold))
      over = true
      stop()
    },
  }
}
