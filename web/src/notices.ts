import { dsDuration, dsTiming, HOLDING, irishToday, makerOf, noticeLines, NOTICE_ENTITIES, NOTICE_WHY_WORDS, offerNews, OPEN, plural, type Notice, type NoticeLine, type NoticesPage, type View } from '@sh/shared'
import { useSyncExternalStore } from 'react'
import { currentAuth, markSignedOut, onAuth } from './auth.ts'
import { linkFor } from './crew/Messages.tsx'
import { roleNow } from './role.ts'
import { client } from './sync.ts'

/**
 * Notifications (ADR 0058): what others changed lately on what's this
 * person's own, read from the server's history, so it needs signal like
 * the History tab does. Looked for once the device's copy has been read to
 * the end, and again whenever a pull lands a change of a kind a
 * notification can be about (a job, a call, an offer, a person's own
 * records): the server's poke sets the pull off as soon as anyone changes
 * anything, so a change made in the office is here, and pops up, within a
 * second or two, while a warehouse's scans, or each page of a first copy,
 * cost no look at all (audit, 20 October 2026, finding 14). In the app
 * only: nothing is emailed, texted or pushed to anyone.
 *
 * Pop-ups are only for what arrives while the app is open: what came while
 * it was shut is counted on the bell instead, so opening the app never
 * buries the screen under a backlog.
 */

const base = import.meta.env.VITE_API_BASE ?? ''
const TOASTS_KEY = 'sh.notices.toasts'
/** More than this arriving together is one pop-up that counts them (Aggregation). */
const BUNDLE_OVER = 2

export interface NoticesState {
  status: 'loading' | 'offline' | 'ready'
  notices: Notice[]
  readUpTo: string | null
  found: boolean
}

export interface Toast {
  id: string
  title: string
  body: string
  /** Where its one action, Open, goes. */
  href?: string
  /** Its place is a page of its own, their link, opened beside the app as Home opens it. */
  away?: boolean
  action?: string
  /**
   * What takes back the change the pop-up is about: its one action is then Undo (the system's toast), in place of
   * Open. `undone` is what the pop-up that follows says was undone, its title where it doesn't say.
   */
  undo?: () => unknown
  undone?: string
  /** A failure: edged in the colour for bad, and it stays until it's dismissed. */
  bad?: boolean
  leaving?: boolean
}

let state: NoticesState = { status: 'loading', notices: [], readUpTo: null, found: true }
let toasts: Toast[] = []
const listeners = new Set<() => void>()
const tell = () => {
  for (const fn of listeners) fn()
}
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

export const useNotices = () => useSyncExternalStore(subscribe, () => state)
export const useToasts = () => useSyncExternalStore(subscribe, () => toasts)

/** New: reached the server after they last opened the list. */
export const isNew = (n: Pick<Notice, 'arrivedAt'>, readUpTo: string | null) => readUpTo === null || n.arrivedAt > readUpTo
/** The list's lines (audit, 20 October 2026, finding 68): one maker's bulk change is one, and a day's changes to one job are one. */
export const linesOf = (notices: readonly Notice[], view: View): NoticeLine[] => noticeLines(notices, (n) => jobOfNotice(n, view))
/** What the bell counts: the lines with something new on them. */
export const unreadCount = (s: NoticesState, view: View) => linesOf(s.notices, view).filter((l) => l.notices.some((n) => isNew(n, s.readUpTo))).length

/** The job a change touched, when it's one on this device's copy. */
export function jobOfNotice(n: Pick<Notice, 'about' | 'records'>, view: View): string | undefined {
  const place = placeOf(n, view)
  return place?.startsWith('#jobs/') ? place.slice('#jobs/'.length) : undefined
}

/** Pop-ups for changes as they come in: on unless this person turned them off, on this device. */
export function toastsOn(): boolean {
  try {
    return localStorage.getItem(TOASTS_KEY) !== 'off'
  } catch {
    return true
  }
}
export function setToastsOn(on: boolean) {
  try {
    if (on) localStorage.removeItem(TOASTS_KEY)
    else localStorage.setItem(TOASTS_KEY, 'off')
  } catch {
    // Storage refused, in private browsing: it holds for this visit only.
  }
  if (!on) for (const t of toasts) dismissToast(t.id)
  tell()
}

const signedIn = () => {
  const auth = currentAuth()
  return auth.status === 'signed-in' || auth.status === 'open'
}

let loading: Promise<void> | undefined
let again = false
/** Ids seen in the list so far: anything else that arrives later than the newest of them pops up. */
let seen: Set<string> | undefined

/** Look again. Calls while one is under way run once more after it. */
export function loadNotices(): Promise<void> {
  if (loading) {
    again = true
    return loading
  }
  loading = (async () => {
    try {
      do {
        again = false
        await loadOnce()
      } while (again)
    } finally {
      loading = undefined
    }
  })()
  return loading
}

async function loadOnce() {
  if (!signedIn()) return
  let page: NoticesPage
  try {
    const res = await fetch(`${base}/api/notices?client=${encodeURIComponent(client.clientId)}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    })
    if (res.status === 401) return markSignedOut()
    if (!res.ok) throw new Error(`Server answered ${res.status}`)
    page = (await res.json()) as NoticesPage
  } catch {
    // No signal: what was found last time stays, said quietly on the list.
    state = { ...state, status: state.status === 'ready' ? 'ready' : 'offline' }
    return tell()
  }
  const before = seen
  seen = new Set(page.notices.map((n) => n.id))
  if (before) {
    const newest = state.notices[0]?.arrivedAt ?? ''
    // Only what reached the server since the last look: a job they've just been put on brings its past with it, which isn't news.
    arrived(page.notices.filter((n) => !before.has(n.id) && n.arrivedAt > newest && isNew(n, page.readUpTo)))
  }
  // A look that set off before the list was opened doesn't bring back what opening it read.
  const readUpTo = state.readUpTo !== null && (page.readUpTo === null || state.readUpTo > page.readUpTo) ? state.readUpTo : page.readUpTo
  state = { status: 'ready', notices: page.notices, readUpTo, found: page.found }
  tell()
}

/** Opening the list reads it, up to the newest change in it, on every device they use. */
export async function markAllRead() {
  const newest = state.notices[0]?.arrivedAt
  if (!newest || !isNew({ arrivedAt: newest }, state.readUpTo)) return
  state = { ...state, readUpTo: newest }
  tell()
  try {
    await fetch(`${base}/api/notices/read`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ upTo: newest, client: client.clientId }),
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    // Kept here meanwhile; the next time the list is opened with signal says it again.
  }
}

/**
 * An offer made to the reader themselves, said to them ("You've been offered Audio tech on …") and, while it's still
 * theirs to answer, leading to their own page, where it's answered (ADR 0034), rather than to the office's job page,
 * where it can't be (UX sweep, 6 November 2026, move 6); once they hold it, to its card there. One that ended another
 * way, filled, withdrawn or declined, or whose job is over, leads where any other change does: it isn't on their page
 * to land on. Worked out from this device's copy: the offer is theirs, so the call and their link are on it.
 */
export function offerToYou(n: Pick<Notice, 'command' | 'why' | 'about'>, view: View): { what: string; href?: string } | undefined {
  if (n.command !== 'offer.send' || n.why !== 'you' || n.about.entity !== 'offer') return undefined
  for (const c of view.crew.calls) {
    const o = c.offers.find((x) => x.id === n.about.id)
    if (!o) continue
    // Their page draws it while its call is open and not over: under the offers waiting on them, or as its own card once held.
    const link = o.person && c.status === 'open' && c.end >= irishToday() ? linkFor(o.person) : ''
    const at = !link ? undefined : OPEN.includes(o.status) ? `${link}#offers` : HOLDING.includes(o.status) ? `${link}#o-${o.id}` : undefined
    return { what: offerNews({ kind: 'offered' }, c.role, c.project), ...(at ? { href: at } : {}) }
  }
  return undefined
}

/** Where a change leads: the page of the thing of theirs it changed, from this device's own copy. */
export function placeOf(n: Pick<Notice, 'about' | 'records'>, view: View): string | undefined {
  for (const r of [n.about, ...n.records]) {
    const place = recordPlace(r, view)
    if (place) return place
  }
  return undefined
}

function recordPlace({ entity, id }: { entity: string; id: string }, view: View): string | undefined {
  const job = (projectId: string | null | undefined) =>
    projectId && view.jobs.jobs.some((j) => j.id === projectId) ? `#jobs/${projectId}` : undefined
  switch (entity) {
    // Something the app relies on has stopped: Admin › Status says how it stands and what to do.
    case 'status':
      return '#admin/status'
    case 'project':
      return job(id)
    case 'phase':
      return job(view.jobs.jobs.find((j) => j.phases.some((p) => p.id === id))?.id)
    case 'crewCall':
      return job(view.crew.calls.find((c) => c.id === id)?.projectId)
    case 'offer':
      return job(view.crew.calls.find((c) => c.offers.some((o) => o.id === id))?.projectId)
    case 'person':
      return view.crew.people.some((p) => p.id === id) ? `#crew/person/${id}` : undefined
    case 'leaveRequest':
    case 'lieuEntry':
    case 'leaveAllowance':
      return '#crew/leave'
    case 'timesheet':
      return '#crew/timesheets'
    // A task on the to-do list (ADR 0289): the list, where it's theirs.
    case 'task':
      return '#home/todo'
    // A job's step (ADR 0073): "<job>.<step>", opened on its job, whose steps are at the top.
    case 'jobStep':
      return job(id.slice(0, id.lastIndexOf('.')))
    // Kit reported missing (ADR 0299): on Repairs, where it's found or written off.
    case 'fault':
      return '#stock/repairs'
    // A fault or a document sent from a vehicle's own page (ADR 0353): on the vehicle.
    case 'vehicle':
      return `#stock/vehicles/${encodeURIComponent(id)}`
    // A bug or an idea about the app (ADR 0317): in the office's list of them.
    case 'appReport':
      return '#admin/reports'
    // A request on the purchase list (ADR 0077), on its own page.
    case 'purchaseRequest':
      return `#stock/buy/${encodeURIComponent(id)}`
    // What came back to a quote's email (ADR 0172): on its job's Quote tab, where the email is.
    case 'quoteEmail': {
      const j = view.jobs.jobs.find((x) => view.money.quotesOf(x.id).some((q) => q.emails.some((e) => e.id === id)))
      return j ? `#jobs/${j.id}/quote` : undefined
    }
    default:
      return undefined
  }
}

const onTheList = () => location.hash === '#notifications'

function arrived(news: Notice[]) {
  // Already looking at the list, or they'd rather not: the list and the bell carry it.
  if (news.length === 0 || onTheList() || !toastsOn()) return
  const view = client.view()
  if (news.length > BUNDLE_OVER) {
    const people = [...new Set(news.map(makerOf))]
    showToast({
      id: `bundle-${news[0]!.id}`,
      title: `${plural(news.length, 'change')} to what's yours`,
      body: people.length === 1 ? `By ${people[0]}` : `By ${people.slice(0, -1).join(', ')} and ${people.at(-1)}`,
      href: '#notifications',
      action: 'See them',
    })
    return
  }
  for (const n of [...news].reverse()) {
    const yours = offerToYou(n, view)
    const href = yours?.href ?? placeOf(n, view)
    showToast({ id: n.id, title: yours?.what ?? n.said ?? n.what, body: `${makerOf(n)} · ${NOTICE_WHY_WORDS[n.why]}`, ...(href ? { href, action: 'Open', ...(yours?.href ? { away: true } : {}) } : {}) })
  }
}

// Each pop-up's timer: how long it has left, and when it last started counting, so a pause picks up where it stopped (WCAG 2.2.1).
const timers = new Map<string, { left: number; since: number; handle?: ReturnType<typeof setTimeout> }>()

/**
 * A pop-up at the screen's edge, for `stay` (news leaves after `timing.notice`) unless the pointer or the keyboard is on it.
 * A failure has no timer: it stays until it's dismissed, since one that left before anyone looked did not say it.
 */
export function showToast(t: Toast, stay: number = dsTiming.notice) {
  if (toasts.some((x) => x.id === t.id)) return
  toasts = [...toasts, t]
  if (!t.bad) {
    timers.set(t.id, { left: stay, since: Date.now() })
    resumeToast(t.id)
  }
  tell()
}

/**
 * Undo on a pop-up: the change is taken back, and a pop-up in its place says so and leaves on its own, as the design
 * system's toast does. One that couldn't be taken back says why, and stays until it's dismissed.
 */
export function undoToast(id: string) {
  const t = toasts.find((x) => x.id === id)
  if (!t?.undo) return
  const undo = t.undo
  dismissToast(id)
  void Promise.resolve()
    .then(undo)
    .then(
      () => showToast({ id: `${id}-undone`, title: 'Undone', body: t.undone ?? t.title }),
      (err: unknown) => showToast({ id: `${id}-not-undone`, title: "That couldn't be undone", body: err instanceof Error ? err.message : String(err), bad: true })
    )
}

/** The pointer or the keyboard is on it: it waits. */
export function pauseToast(id: string) {
  const t = timers.get(id)
  if (!t?.handle) return
  clearTimeout(t.handle)
  t.handle = undefined
  t.left = Math.max(0, t.left - (Date.now() - t.since))
}

export function resumeToast(id: string) {
  const t = timers.get(id)
  if (!t || t.handle) return
  t.since = Date.now()
  t.handle = setTimeout(() => dismissToast(id), t.left)
}

/** It sinks back to its edge, then goes. */
export function dismissToast(id: string) {
  const t = timers.get(id)
  if (t?.handle) clearTimeout(t.handle)
  timers.delete(id)
  if (!toasts.some((x) => x.id === id && !x.leaving)) return
  toasts = toasts.map((x) => (x.id === id ? { ...x, leaving: true } : x))
  tell()
  const gone = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : dsDuration.base
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== id)
    tell()
  }, gone)
}

// Look once the copy is read to the end, not at each page of it; then again only when a pull lands a change in a table a
// notification can be about. The server pokes every device when anyone changes anything, and most changes are no one's news.
let lookedAt: number | undefined
client.subscribe((view) => {
  if (view.copying || view.cursor === lookedAt) return
  const pulled = client.takePulled()
  const first = lookedAt === undefined
  lookedAt = view.cursor
  // A scan is news only to the office, as a job's first kit out (move 12): the warehouse's phones, scanning all day, don't ask after each.
  const news = NOTICE_ENTITIES.filter((e) => e !== 'movement' || roleNow(view) === 'office')
  if (first || news.some((e) => pulled.has(e))) void loadNotices()
})
// Signed in after the app opened, or back from the sign-in page: look now rather than at the next change.
let wasIn = signedIn()
onAuth(() => {
  const isIn = signedIn()
  if (isIn && !wasIn) void loadNotices()
  wasIn = isIn
})
addEventListener('online', () => void loadNotices())
