import type { FastifyInstance } from 'fastify'

/**
 * A freelancer's pages inside the iPhone and Android apps (ADR 0315). The pages are the ones a browser gets, plain HTML
 * with ordinary forms (ADR 0002); in the app a few things a browser does by itself have nobody to do them, so this small
 * script does. Everywhere else it stops at its second line. It is added to the pages as they're sent, in one place, so a
 * new page under a link has it too, and is let in by its hash in their policy (app.ts), so it is kept exactly as it is here.
 *
 * - The clock and battery are drawn to be read on the page's ground, light or dark as the phone is.
 * - Android's back steps out to the home screen from their own page, as from any app's first screen, rather than back
 *   through the code they signed in with.
 * - A file (a document, a call sheet's, everything kept on them) goes to the phone to open or save: the app has no
 *   downloads. PhoneFile is the app's own part, as the staff app uses (web/src/files.ts).
 * - Coming back to the app after five minutes, their page or a call sheet is asked for again, since the phone keeps the app
 *   as it was left for days. Never over something being typed, and only once the server has answered.
 * - A notification of their call, tapped, opens its call sheet.
 * - With no signal, pressing something says so and leaves the page, and what's typed on it, alone.
 */
export const IN_APP_SCRIPT = `
    (function () {
      var cap = window.Capacitor
      if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return
      var has = function (name) { return (cap.PluginHeaders || []).some(function (p) { return p.name === name }) }
      var ask = function (plugin, method, options) { return Promise.resolve().then(function () { return cap.nativePromise(plugin, method, options || {}) }) }
      var quiet = function () {}

      var dark = window.matchMedia('(prefers-color-scheme: dark)')
      var bars = function () { if (has('SystemBars')) ask('SystemBars', 'setStyle', { style: dark.matches ? 'DARK' : 'LIGHT' }).catch(quiet) }
      bars()
      dark.addEventListener('change', bars)

      if (cap.getPlatform() === 'android' && has('App') && cap.addListener) cap.addListener('App', 'backButton', function (e) {
        if (location.pathname !== '/f/me' && e && e.canGoBack) history.back()
        else ask('App', 'minimizeApp').catch(quiet)
      })

      // Their call, tapped on the Lock Screen (ADR 0345): its call sheet. A tap that opened the app waits for this.
      if (has('PushNotifications') && cap.addListener) cap.addListener('PushNotifications', 'pushNotificationActionPerformed', function (e) {
        var open = e && e.notification && e.notification.data && e.notification.data.open
        if (typeof open === 'string' && /^\\/f\\/me(\\/|$)/.test(open)) location.href = open
      })

      var said, timer
      var say = function (text) {
        if (!said) {
          said = document.createElement('p')
          said.className = 'flash warn'
          said.setAttribute('role', 'status')
          said.style.cssText = 'position:fixed;left:16px;right:16px;bottom:calc(16px + env(safe-area-inset-bottom));z-index:9;margin:0 auto;max-width:528px;background:linear-gradient(var(--warn-soft),var(--warn-soft)),var(--bg)'
          document.body.appendChild(said)
        }
        said.hidden = !text
        said.textContent = text
        clearTimeout(timer)
        if (text) timer = setTimeout(function () { said.hidden = true }, 6000)
      }
      var NO_SIGNAL = 'No signal. Try again when you have some.'

      var give = function (href) {
        say('Opening the file…')
        fetch(href, { cache: 'no-store' }).then(function (res) {
          var type = (res.headers.get('content-type') || '').split(';')[0]
          // Not a file but a page saying why there isn't one, or that they're signed out: shown.
          if (type === 'text/html') { location.href = href; return }
          if (!res.ok) throw new Error(String(res.status))
          var named = res.headers.get('content-disposition') || '', wide = /filename\\*=UTF-8''([^;]+)/.exec(named), plain = /filename="([^"]+)"/.exec(named)
          var name = wide ? decodeURIComponent(wide[1]) : plain ? plain[1] : 'file'
          return res.blob().then(function (blob) {
            return new Promise(function (done, failed) {
              var reader = new FileReader()
              reader.onload = function () { done(String(reader.result).replace(/^[^,]*,/, '')) }
              reader.onerror = failed
              reader.readAsDataURL(blob)
            })
          }).then(function (data) {
            say('')
            return ask('PhoneFile', 'give', { name: name, type: type, data: data, open: type === 'application/pdf' || type.indexOf('image/') === 0 })
          })
        }).catch(function () { say(navigator.onLine ? "The file couldn't be opened. Try again." : NO_SIGNAL) })
      }

      var FILE = /^\\/f\\/[^/]+(\\/sheet\\/[^/]+)?\\/documents\\/[^/]+$|^\\/f\\/[^/]+\\/data\\.json$/
      document.addEventListener('click', function (e) {
        var a = e.target.closest && e.target.closest('a[href]')
        if (!a || e.defaultPrevented || a.origin !== location.origin) return
        // A place on this same page needs no signal.
        if (a.pathname === location.pathname && a.search === location.search && a.hash) return
        // A fly sheet is kept on the phone, and opens from there (ADR 0390).
        var here = /\\/fly\\/[^/]+$/.test(a.pathname) && navigator.serviceWorker && navigator.serviceWorker.controller
        if (!navigator.onLine && !here) { e.preventDefault(); say(NO_SIGNAL); return }
        if (FILE.test(a.pathname) && has('PhoneFile')) { e.preventDefault(); give(a.href) }
      })
      document.addEventListener('submit', function (e) {
        if (!navigator.onLine) { e.preventDefault(); say(NO_SIGNAL) }
      })

      var drawn = Date.now(), typed = false
      document.addEventListener('input', function () { typed = true })
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState !== 'visible' || typed || !navigator.onLine || Date.now() - drawn < 300000) return
        if (!/^\\/f\\/[^/]+(\\/sheet\\/[^/]+)?$/.test(location.pathname)) return
        fetch(location.pathname, { method: 'HEAD', cache: 'no-store' }).then(function (res) {
          // Without what the last answer said, which is in the address.
          if (res.ok && !typed) location.replace(location.pathname + (location.search ? '' : location.hash))
        }).catch(quiet)
      })
    })()
    `

/** Puts the script on every page under a link, and where freelancers sign in. */
export function registerInApp(app: FastifyInstance) {
  app.addHook('onSend', async (req, reply, payload) => {
    if (typeof payload !== 'string' || !/^\/(f\/|signin(\/|\?|$))/.test(req.url)) return payload
    if (!String(reply.getHeader('content-type') ?? '').startsWith('text/html')) return payload
    const end = payload.lastIndexOf('</body>')
    return end < 0 ? payload : `${payload.slice(0, end)}<script>${IN_APP_SCRIPT}</script>${payload.slice(end)}`
  })
}
