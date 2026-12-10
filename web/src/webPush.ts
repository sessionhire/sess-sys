import { inApp } from './native.ts'

/**
 * Notifications in a browser (ADR 0270): the same "Yours now" the apps get, for someone at a computer, or with the app
 * added to an iPhone's Home Screen. A browser asks only when the person turns it on (Notifications › On this device), as
 * browsers want it asked from a press. The browser's push service gives an address; the server keeps it against the
 * account and writes to it with its own key. The page's service worker shows it (public/push-sw.js) and opens the job
 * on a tap. Signing out turns it off here, so the next person on this computer isn't sent the last one's.
 */
export type BrowserPush = 'unsupported' | 'home-screen' | 'blocked' | 'off' | 'on'

function supported() {
  return !inApp() && typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

/** An iPhone or iPad's Safari only lets the app added to the Home Screen be sent them. */
function needsHomeScreen() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const standalone = (navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches
  return ios && !standalone
}

/** The page's service worker, if it has one: not while developing, and not for a moment on the first visit. */
async function worker(): Promise<ServiceWorkerRegistration | undefined> {
  if (!('serviceWorker' in navigator)) return undefined
  return Promise.race([navigator.serviceWorker.ready, new Promise<undefined>((done) => setTimeout(() => done(undefined), 4_000))])
}

export async function browserPushState(): Promise<BrowserPush> {
  if (!supported()) return needsHomeScreen() && !inApp() ? 'home-screen' : 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  const reg = await worker()
  if (!reg) return 'unsupported'
  const sub = await reg.pushManager.getSubscription()
  return sub && Notification.permission === 'granted' ? 'on' : 'off'
}

function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const b64 = key.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (key.length % 4)) % 4)
  const raw = atob(b64)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

async function tellServer(sub: PushSubscription): Promise<boolean> {
  const { endpoint, keys } = sub.toJSON()
  const res = await fetch('/api/push/device', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: endpoint, platform: 'web', keys }),
    signal: AbortSignal.timeout(8_000),
  }).catch(() => undefined)
  return !!res?.ok
}

/** From a press: asks the browser, then tells the server this browser's address. */
export async function turnOnHere(): Promise<BrowserPush | 'failed'> {
  if (!supported()) return 'unsupported'
  const allowed = await Notification.requestPermission()
  if (allowed !== 'granted') return allowed === 'denied' ? 'blocked' : 'off'
  const reg = await worker()
  if (!reg) return 'unsupported'
  try {
    const res = await fetch('/api/push/web-key', { signal: AbortSignal.timeout(8_000) })
    if (!res.ok) return 'failed'
    const { key } = (await res.json()) as { key: string }
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }))
    return (await tellServer(sub)) ? 'on' : 'failed'
  } catch {
    return 'failed'
  }
}

/** Turned off here, or signing out: the browser lets the address go and the server forgets it. */
export async function turnOffHere(): Promise<void> {
  if (!supported()) return
  const reg = await worker()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  await fetch('/api/push/device', {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: sub.endpoint }),
    signal: AbortSignal.timeout(5_000),
  }).catch(() => undefined)
  await sub.unsubscribe().catch(() => false)
}

/** Signed in, where it was already on: says so again, so the address is this account's and the server still has it. */
export async function renewBrowser(): Promise<void> {
  if (!supported() || Notification.permission !== 'granted') return
  const reg = await worker()
  const sub = await reg?.pushManager.getSubscription()
  if (sub) await tellServer(sub)
}
