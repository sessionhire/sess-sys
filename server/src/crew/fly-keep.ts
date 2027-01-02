/**
 * Fly sheets kept on the phone, to open with no signal (ADR 0390): the one that's open, and every one a call sheet links
 * to as the call sheet opens, so they're there before anyone is under a roof. The worker the call notifications use opens
 * them (web/public/push-sw.js). A copy goes the day after its job is over, when the sheet has gone, and on signing out.
 */
export const KEEP_SCRIPT = `
    (function () {
      if (!('caches' in window) || !('serviceWorker' in navigator)) return
      var NAME = 'sh-fly', KEY = 'sh.f.fly.', quiet = function () {}
      if (location.pathname === '/signin') {
        if (!/[?&]out=1/.test(location.search)) return
        caches.delete(NAME).catch(quiet)
        try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf(KEY) === 0) localStorage.removeItem(k) }) } catch (e) {}
        return
      }
      var main = document.querySelector('main[data-fly]'), says = document.querySelector('[data-kept]')
      var wanted = main ? [{ at: main.dataset.fly, version: main.dataset.version }] : [].map.call(document.querySelectorAll('a[data-keep]'), function (a) { return { at: a.pathname, version: a.dataset.keep } })
      var today = new Date().toISOString().slice(0, 10)
      caches.open(NAME).then(function (cache) {
        var drop = function (path) { try { localStorage.removeItem(KEY + path) } catch (e) {} return cache.delete(path) }
        return cache.keys().then(function (all) {
          return Promise.all(all.map(function (req) {
            var path = new URL(req.url).pathname
            return cache.match(req).then(function (res) {
              // One this call sheet no longer has.
              var left = !main && path.indexOf(location.pathname + '/fly/') === 0 && !wanted.some(function (w) { return w.at === path })
              if (left || !res || (res.headers.get('x-keep-until') || '') < today) return drop(path)
            })
          }))
        }).then(function () {
          if (!wanted.length) return
          return navigator.serviceWorker.register('/push-sw.js', { scope: '/f/' }).then(function () {
            return Promise.all(wanted.map(function (w) {
              return cache.match(w.at).then(function (had) {
                if (had && had.headers.get('x-fly-version') === w.version) return
                return fetch(w.at, { cache: 'no-store' }).then(function (res) { if (res.ok && res.headers.get('x-fly-version')) return cache.put(w.at, res) })
              })
            }))
          }).then(function () { if (main && says) return cache.match(main.dataset.fly).then(function (res) { says.hidden = !res }) })
        })
      }).catch(quiet)
    })()
    `
