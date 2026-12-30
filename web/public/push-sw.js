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
