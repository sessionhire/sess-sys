import { irishToday, plural, roleCan, shortages, shortageWarnings, type ShortageWarning, type View } from '@sh/shared'
import { useSyncExternalStore } from 'react'
import { currentAuth } from '../auth.ts'
import { roleNow } from '../role.ts'
import { client } from '../sync.ts'

/**
 * Warned in time (ADR 0282; idea B5's third step): whoever runs the stock is told, in the app, when a job holding its
 * kit (confirmed, or a quote sent) goes short of a product, and when the day to order one by comes with it still
 * short. Worked out on the device from the same forecast as Stock › Shortages (ADR 0280), since that's where the kit
 * is; each warning is counted on the bell until the list or the Shortages page is opened, and pops up if it comes
 * while the app is open. This device remembers which it has said. Nobody is emailed, texted or pushed anything.
 */

const SEEN_KEY = 'sh.shortages.seen'
/** More products than this going short together is one pop-up that counts them (Aggregation). */
const BUNDLE_OVER = 2

export interface ShortageNews {
  /** Every warning that holds now, the products to order now first. */
  warnings: ShortageWarning[]
  /** Those not yet seen on this device. */
  fresh: ShortageWarning[]
  /** How many products have one not yet seen: what the bell adds. */
  count: number
}

let seen = readSeen()
let news: ShortageNews = { warnings: [], fresh: [], count: 0 }
/** What the last look found, this visit: anything new after the first look pops up. The first is what came while it was shut. */
let known: Set<string> | undefined
let lastLook: { kit: View['kit']; subhire: View['subhire']; suppliers: View['suppliers']; today: string; may: boolean } | undefined

const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
const tell = () => {
  for (const fn of listeners) fn()
}

export const useShortageNews = () => useSyncExternalStore(subscribe, () => news)

function readSeen(): Set<string> {
  try {
    const kept = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as unknown
    return new Set(Array.isArray(kept) ? kept.filter((k): k is string => typeof k === 'string') : [])
  } catch {
    return new Set()
  }
}
function keepSeen() {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen]))
  } catch {
    // Storage refused, in private browsing: they're said again next visit.
  }
}

function settle(warnings: ShortageWarning[]) {
  const fresh = warnings.filter((w) => !seen.has(w.key))
  news = { warnings, fresh, count: new Set(fresh.map((w) => w.modelId)).size }
  tell()
}

/** The list or the Shortages page was opened: what holds now has been seen, on this device. */
export function markShortagesSeen() {
  if (news.fresh.length === 0) return
  for (const w of news.fresh) seen.add(w.key)
  keepSeen()
  settle(news.warnings)
}

/** Worked out again once the copy is read to the end, and after each pull that changes the kit, the sub-hires or the suppliers, or a new day. */
export function lookAtShortages(view: View) {
  const auth = currentAuth()
  if (view.copying || (auth.status !== 'signed-in' && auth.status !== 'open')) return
  const role = roleNow(view)
  const may = !role || roleCan(role, 'stock')
  const today = irishToday()
  const look = { kit: view.kit, subhire: view.subhire, suppliers: view.suppliers, today, may }
  if (lastLook && (Object.keys(look) as (keyof typeof look)[]).every((k) => lastLook![k] === look[k])) return
  lastLook = look
  const warnings = may
    ? shortageWarnings(shortages(view.kit, today, { orders: view.subhire.orders, noticeOf: (name) => view.suppliers.named(name)?.record?.noticeDays }), today)
    : []
  const keys = new Set(warnings.map((w) => w.key))
  if (known) arrived(warnings.filter((w) => !known!.has(w.key) && !seen.has(w.key)))
  known = keys
  // Only what still holds is remembered: one that ends and comes back is said again.
  const kept = [...seen].filter((k) => keys.has(k))
  if (kept.length !== seen.size) {
    seen = new Set(kept)
    keepSeen()
  }
  settle(warnings)
}

function arrived(list: ShortageWarning[]) {
  if (list.length > 0) void import('../notices.ts').then(({ showToast, toastsOn }) => popUp(list, showToast, toastsOn))
}

// notices.ts is fetched when there's something to say rather than imported: it leads back here through the screens.
function popUp(list: ShortageWarning[], showToast: typeof import('../notices.ts').showToast, toastsOn: () => boolean) {
  // Already looking at them, or they'd rather not: the list and the bell carry it.
  if (!toastsOn() || location.hash === '#notifications' || location.hash === '#stock/shortages') return
  const products = [...new Set(list.map((w) => w.modelId))]
  if (products.length > BUNDLE_OVER) {
    showToast({
      id: `shortages-${list[0]!.key}`,
      title: `${plural(products.length, 'product')} short`,
      body: 'On jobs that hold their kit',
      href: '#stock/shortages',
      action: 'See them',
    })
    return
  }
  // One each, the most pressing: the day to order by come, before a job gone short.
  for (const id of products) {
    const w = list.find((x) => x.modelId === id)!
    showToast({ id: `shortage-${w.key}`, title: w.title, body: w.body, href: '#stock/shortages', action: 'Open' })
  }
}

// Not while the modules are still being read: the role and the sign-in it asks after may not be there yet.
setTimeout(() => client.subscribe((view) => lookAtShortages(view)), 0)
