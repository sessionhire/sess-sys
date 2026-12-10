/*
 * Notifications in a browser (ADR 0270), taken into the page's service worker (vite.config.ts, workbox importScripts):
 * shows what the server sent, "Yours now: Quoting on Harbour Lights", and a tap opens that job in the app's window, or a
 * new one. The server writes it so only this browser can read it; the browser hands it here already read.
 */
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
      data: { open: typeof note.open === 'string' && note.open.startsWith('#') ? note.open : '#notifications' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const open = (event.notification.data && event.notification.data.open) || '#notifications'
  const to = new URL('/' + open, self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const mine = windows.find((w) => new URL(w.url).origin === self.location.origin)
      if (mine) return mine.focus().then((w) => (w && 'navigate' in w ? w.navigate(to) : undefined))
      return self.clients.openWindow(to)
    }),
  )
})
