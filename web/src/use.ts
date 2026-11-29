import { APP_VERSION, newId, screenShape, USE_BATCH, VISIT_IDLE_MS } from '@sh/shared'
import { useEffect, useState } from 'react'
import { client } from './sync.ts'

/**
 * The screens this device opens (ADR 0215), sent to the app's own server a
 * few at a time so the directors can see the paths people really take.
 * Only a screen's shape is noted ("#jobs/:id/crew"), never which job. With
 * no signal they wait here, up to a couple of hundred, and go when there is
 * some. Nothing is noted while a director has the record turned off.
 */

interface Opened {
  screen: string
  /** When, by this device's clock; sent as how long ago, so the server's clock is the one kept. */
  at: number
  visit: string
}

const QUEUE = 'sh.use.queue'
const VISIT = 'sh.use.visit'
const SEND_EVERY_MS = 15_000
const base = import.meta.env.VITE_API_BASE ?? ''

let queue: Opened[] | undefined
let last: string | undefined
let sending = false
let timer: ReturnType<typeof setInterval> | undefined

function read<T>(store: Storage | undefined, key: string): T | undefined {
  try {
    const raw = store?.getItem(key)
    return raw ? (JSON.parse(raw) as T) : undefined
  } catch {
    return undefined
  }
}

function write(store: Storage | undefined, key: string, value: unknown) {
  try {
    store?.setItem(key, JSON.stringify(value))
  } catch {
    // Storage full or switched off: what's in memory still goes while the page is open.
  }
}

const local = () => (typeof localStorage === 'undefined' ? undefined : localStorage)
const session = () => (typeof sessionStorage === 'undefined' ? undefined : sessionStorage)

function waiting(): Opened[] {
  queue ??= read<Opened[]>(local(), QUEUE)?.filter((o) => typeof o?.screen === 'string' && typeof o.at === 'number' && typeof o.visit === 'string') ?? []
  return queue
}

/** This tab's visit: the same one until nothing has been opened for half an hour. */
function visitAt(now: number): string {
  const was = read<{ id: string; at: number }>(session(), VISIT)
  const id = was && now - was.at < VISIT_IDLE_MS ? was.id : newId()
  write(session(), VISIT, { id, at: now })
  return id
}

/** Note a screen opened; the same screen twice running (a page drawing again) is one. */
export function noteScreen(hash: string, now = Date.now()) {
  const screen = screenShape(hash)
  if (screen === last) return
  last = screen
  const q = waiting()
  q.push({ screen, at: now, visit: visitAt(now) })
  // With no signal for a long while, the oldest go: the record is of paths, and a part of one is worth little.
  if (q.length > USE_BATCH) q.splice(0, q.length - USE_BATCH)
  write(local(), QUEUE, q)
}

/** Send what's waiting. What couldn't go stays for the next try. */
export async function sendScreens(desk: boolean, leaving = false): Promise<void> {
  const q = waiting()
  if (sending || !q.length) return
  sending = true
  const batch = q.slice(0, USE_BATCH)
  const now = Date.now()
  try {
    const res = await fetch(`${base}/api/use?client=${encodeURIComponent(client.clientId)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // A page being left still gets its last screens out.
      keepalive: leaving,
      body: JSON.stringify({ visit: batch[batch.length - 1]!.visit, desk, version: APP_VERSION, screens: batch.map((o) => ({ screen: o.screen, ago: Math.max(0, now - o.at), visit: o.visit })) }),
    })
    // Taken, or turned away as not a list the server knows (an older or newer app): either way they don't wait.
    if (res.ok || res.status === 400) {
      q.splice(0, batch.length)
      write(local(), QUEUE, q)
    }
  } catch {
    // No signal: they wait.
  } finally {
    sending = false
  }
}

/** Forget what's waiting, when the record is turned off. */
function drop() {
  queue = []
  last = undefined
  write(local(), QUEUE, [])
}

/** Whether the record is on, read apart from the rest of the view so the app's frame draws again only when it changes. */
export function useRecordOn(): boolean {
  const [on, setOn] = useState(() => client.view().office.recordUse)
  useEffect(() => client.subscribe((view) => setOn(view.office.recordUse)), [])
  return on
}

/** Note each screen as the address changes, and send them now and then, while `on`. */
export function useRecordScreens(hash: string, on: boolean, desk: boolean) {
  useEffect(() => {
    if (on) noteScreen(hash || '#home')
  }, [hash, on])
  useEffect(() => {
    if (!on) {
      drop()
      return
    }
    const send = () => void sendScreens(desk)
    const hidden = () => {
      if (document.visibilityState === 'hidden') return void sendScreens(desk, true)
      // Coming back to the same screen after a long break is a new visit, which starts on it.
      const was = read<{ at: number }>(session(), VISIT)
      if (was && Date.now() - was.at < VISIT_IDLE_MS) return
      last = undefined
      noteScreen(location.hash || '#home')
    }
    timer = setInterval(send, SEND_EVERY_MS)
    document.addEventListener('visibilitychange', hidden)
    addEventListener('online', send)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', hidden)
      removeEventListener('online', send)
    }
  }, [on, desk])
}
