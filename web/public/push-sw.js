/*
 * Notifications in a browser (ADR 0270), taken into the page's service worker (vite.config.ts, workbox importScripts):
 * shows what the server sent, "Yours now: Quoting on Harbour Lights", and a tap opens that job in the app's window, or a
 * new one. The server writes it so only this browser can read it; the browser hands it here already read.
 */
// A place in the app, or a freelancer's own page (ADR 0345): never anywhere else.
const OURS = /^(#|\/f\/me(\/|$))/
self.addEventListener('push', (event) => {
  let note = {}
  try {
    note = event.data ? event.data.json() : {}
  } catch {
    note = { body: event.data ? event.data.text() : '' }
  }
  const title = note.title || 'Session Hire'
  event.waitUntil(
    self.registration.showNotification(title, {
      body: note.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: note.group || undefined,
      renotify: !!note.group,
      data: { open: OURS.test(note.open) ? note.open : '#notifications' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const open = (event.notification.data && event.notification.data.open) || '#notifications'
  const to = new URL(open.startsWith('#') ? '/' + open : open, self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      // Their own page's window for theirs, the app's for the app's.
      const own = open.startsWith('/f/')
      const mine = windows.find((w) => new URL(w.url).origin === self.location.origin && new URL(w.url).pathname.startsWith('/f/') === own)
      if (mine)
        return mine
          .focus()
          .then((w) => (w && 'navigate' in w ? w.navigate(to) : undefined))
          // A window this worker doesn't look after can't be moved by it: a new one.
          .catch(() => self.clients.openWindow(to))
      return self.clients.openWindow(to)
    }),
  )
})

/*
 * A fly sheet opened with no signal (ADR 0390). The pages keep a copy of each on the phone as the call sheet opens
 * (server/src/crew/fly-keep.ts); here the sheet is asked for as ever, and the copy opens where that fails, or has taken
 * six seconds. Their own page and call sheet aren't kept, so with no signal they say which sheets are. Nothing else under
 * /f/ is touched, and nothing outside it.
 */
const FLY_KEPT = 'sh-fly'
const FLY_PAGE = /^\/f\/[^/]+\/sheet\/[^/]+\/fly\/[^/]+$/
const FLY_WAY_IN = /^\/f\/[^/]+(\/sheet\/[^/]+)?$/
const inDate = (res) => res && (res.headers.get('x-keep-until') || '') >= new Date().toISOString().slice(0, 10)
const plain = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// The freelancers' own worker looks after a page that's already open; the app's, which takes this in too, is left as it is.
if (self.registration && new URL(self.registration.scope).pathname === '/f/')
  self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.mode !== 'navigate' || request.method !== 'GET') return
  const { origin, pathname } = new URL(request.url)
  if (origin !== self.location.origin) return
  if (FLY_PAGE.test(pathname)) event.respondWith(flyPage(request, pathname))
  else if (FLY_WAY_IN.test(pathname)) event.respondWith(fetch(request).catch((err) => noSignal(err)))
})

async function flyPage(request, path) {
  const cache = await caches.open(FLY_KEPT)
  const had = await cache.match(path)
  const copy = inDate(had) ? had : undefined
  const asked = fetch(request).then((res) => {
    if (res.status === 404) cache.delete(path)
    if (res.status >= 500 && copy) throw new Error(String(res.status))
    return res
  })
  if (!copy) return asked.catch((err) => noSignal(err))
  const slow = new Promise((done) => setTimeout(() => done(copy), 6000))
  return Promise.race([asked.catch(() => copy), slow])
}

/** The fly sheets on this phone, in place of a page that needs a signal; with none, the browser says so as it always has. */
async function noSignal(err) {
  const cache = await caches.open(FLY_KEPT)
  const kept = []
  for (const req of await cache.keys()) {
    const res = await cache.match(req)
    if (inDate(res)) kept.push({ path: new URL(req.url).pathname, name: decodeURIComponent(res.headers.get('x-fly-name') || 'Fly sheet') })
  }
  if (!kept.length) throw err
  const html = `<!doctype html><html lang="en-IE"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>No signal</title>
<style>:root{color-scheme:light dark}body{margin:0;font:1rem/1.5 system-ui,sans-serif}main{max-width:560px;margin:0 auto;padding:max(24px,env(safe-area-inset-top)) 16px;display:grid;gap:16px}h1{margin:0;font-size:1.4rem}p{margin:0}a{display:flex;align-items:center;min-height:48px;color:inherit;font-weight:600}</style></head>
<body><main><h1>No signal</h1><p>This page needs one. Kept on this phone:</p><div>${kept.map((k) => `<a href="${plain(k.path)}">${plain(k.name)} ›</a>`).join('')}</div><p><a href="">Try again</a></p></main></body></html>`
  return new Response(html, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } })
}
