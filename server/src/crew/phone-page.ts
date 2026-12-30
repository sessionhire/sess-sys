import { h } from './page.ts'

/**
 * A freelancer's calls sent to the phone they're signed in on (ADR 0345): turned on and off from their own page, by a
 * press, since phones and browsers want it asked from one. Drawn only while the office sends these, and only for someone
 * signed in with a code: a private link can be passed on, and so could what it had sent.
 *
 * It needs the phone's own part or the browser's, so the section waits hidden until the script finds one; with neither
 * there's nothing to offer and nothing is said.
 */
export interface PhoneOffer {
  /** The server's public key a browser asks with. */
  key: string
  /** This sign-in, by a mark that opens nothing: the phone's own note of being on is only for the sign-in that made it. */
  who: string
}

export function phoneBlock(base: string, offer: PhoneOffer | undefined): string {
  if (!offer) return ''
  return `<section id="call-here" hidden data-base="${h(base)}" data-key="${h(offer.key)}" data-who="${h(offer.who)}">
    <h2>Your call on your phone</h2>
    <p data-says></p>
    <button type="button" hidden></button>
    <p class="small" role="status" data-went></p>
  </section>
  <script>${PHONE_SCRIPT}</script>`
}

export const PHONE_SCRIPT = `
    (function () {
      var box = document.getElementById('call-here')
      if (!box) return
      var press = box.querySelector('button'), says = box.querySelector('[data-says]'), went = box.querySelector('[data-went]')
      var who = box.dataset.who, KEY = 'sh.f.phone'
      var cap = window.Capacitor, app = !!(cap && cap.isNativePlatform && cap.isNativePlatform())
      var thing = app || /Mobi|Android|iPhone|iPad/.test(navigator.userAgent) ? 'phone' : 'computer'
      var WHAT = 'Two hours before each call, this ' + thing + ' tells you when and where, and what you\\'re on next.'

      // What this phone last told the server, by this sign-in: another's is nothing to do with it.
      var kept = function () { try { var k = JSON.parse(localStorage.getItem(KEY)); return k && k.who === who ? k : null } catch (e) { return null } }
      var keep = function (token) { try { token ? localStorage.setItem(KEY, JSON.stringify({ who: who, token: token })) : localStorage.removeItem(KEY) } catch (e) {} }
      var tell = function (path, body) {
        return fetch(new URL(box.dataset.base).pathname + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(function (res) { if (!res.ok) throw new Error(String(res.status)) })
      }
      var busy = false
      var show = function (state, note) {
        busy = false
        box.hidden = false
        press.removeAttribute('aria-busy')
        press.dataset.state = state
        press.hidden = state !== 'on' && state !== 'off'
        press.textContent = state === 'on' ? 'Turn it off' : 'Turn it on'
        says.textContent = state === 'on' ? 'On for this ' + thing + '. Two hours before each call it tells you when and where, and what you\\'re on next.'
          : state === 'blocked' ? WHAT + ' Notifications are blocked for Session Hire here: allow them in the ' + thing + '\\'s settings, then come back to this page.'
          : state === 'iphone' ? 'Two hours before each call, the Session Hire app on your iPhone can tell you when and where. Safari can\\'t, so ask the office for the app.'
          : WHAT
        went.textContent = note || ''
      }
      var FAILED = 'That didn\\'t work. Check your signal and try again.'

      // The iPhone and Android apps, by the phone's own part.
      var native = function () {
        var has = function (name) { return (cap.PluginHeaders || []).some(function (p) { return p.name === name }) }
        var ask = function (plugin, method, options) { return Promise.resolve().then(function () { return cap.nativePromise(plugin, method, options || {}) }) }
        var platform = cap.getPlatform(), PUSH = 'PushNotifications', token, waiting, live = Promise.resolve('')
        if (!has(PUSH) || (platform === 'android' && !has('PhonePush'))) return
        var ready = platform === 'android' ? ask('PhonePush', 'ready') : Promise.resolve({ ready: true })
        cap.addListener(PUSH, 'registration', function (t) {
          token = t && t.value
          live.then(function (l) { return tell('/phone', { token: token, platform: platform, live: l || undefined }) }).then(function () { keep(token); clearTimeout(waiting); show('on', busy ? 'It\\'s on.' : '') }, function () { clearTimeout(waiting); if (busy) show('off', FAILED) })
        })
        cap.addListener(PUSH, 'registrationError', function () { clearTimeout(waiting); if (busy) show('off', FAILED) })
        var register = function () {
          return (platform === 'android' ? ask(PUSH, 'createChannel', { id: 'calls', name: 'Your calls', description: 'When and where you\\'re wanted, two hours before', importance: 4, visibility: 1 }) : Promise.resolve()).then(function () { return ask(PUSH, 'register') })
        }
        ready.then(function (r) {
          if (!r.ready) return
          // An app that can draw the call on the Lock Screen says so (ADR 0346): Android's yes, or what the iPhone's is started by.
          live = platform === 'android' ? Promise.resolve(r.live ? 'yes' : '') : has('CallCard') ? ask('CallCard', 'ready').then(function (c) { return c.live }).catch(function () { return '' }) : live
          return ask(PUSH, 'checkPermissions').then(function (p) {
            if (p.receive === 'denied') return show('blocked')
            if (p.receive === 'granted' && kept()) { show('on'); return register() }
            show('off')
          })
        }).catch(function () {})
        press.addEventListener('click', function () {
          if (busy) return
          var state = press.dataset.state
          busy = true
          press.setAttribute('aria-busy', 'true')
          if (state === 'on') {
            var k = kept()
            return tell('/phone/off', { token: k && k.token }).then(function () { keep(null); show('off', 'It\\'s off.') }, function () { show('on', FAILED) })
          }
          ask(PUSH, 'requestPermissions').then(function (p) {
            if (p.receive !== 'granted') return show(p.receive === 'denied' ? 'blocked' : 'off')
            waiting = setTimeout(function () { if (busy) show('off', FAILED) }, 15000)
            return register()
          }).catch(function () { clearTimeout(waiting); show('off', FAILED) })
        })
      }

      // A browser, by a worker of these pages' own, so the staff app's in the same browser is left alone.
      var browser = function () {
        var iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
        if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) { if (iphone) show('iphone'); return }
        var SCOPE = '/f/'
        var mine = function () {
          return navigator.serviceWorker.getRegistrations().then(function (all) { return all.filter(function (r) { return new URL(r.scope).pathname === SCOPE })[0] })
        }
        var active = function (reg) {
          if (reg.active) return reg
          return new Promise(function (done, failed) {
            var w = reg.installing || reg.waiting
            if (!w) return failed(new Error('no worker'))
            w.addEventListener('statechange', function () { w.state === 'activated' ? done(reg) : w.state === 'redundant' ? failed(new Error('no worker')) : 0 })
          })
        }
        var bytes = function (key) {
          var raw = atob(key.replace(/-/g, '+').replace(/_/g, '/')), out = new Uint8Array(raw.length)
          for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
          return out
        }
        var send = function (sub) {
          var s = sub.toJSON()
          return tell('/phone', { token: s.endpoint, platform: 'web', keys: s.keys }).then(function () { keep(s.endpoint) })
        }
        var held = function () { return mine().then(function (reg) { return reg && reg.pushManager.getSubscription() }) }
        if (Notification.permission === 'denied') show('blocked')
        else held().then(function (sub) {
          if (!sub || Notification.permission !== 'granted' || !kept()) return show('off')
          show('on')
          return send(sub)
        }).catch(function () {})
        press.addEventListener('click', function () {
          if (busy) return
          var state = press.dataset.state
          busy = true
          press.setAttribute('aria-busy', 'true')
          if (state === 'on') {
            var k = kept()
            return tell('/phone/off', { token: k && k.token }).then(function () { keep(null); show('off', 'It\\'s off.'); return held().then(function (sub) { return sub && sub.unsubscribe() }) }, function () { show('on', FAILED) }).catch(function () {})
          }
          Promise.resolve(Notification.requestPermission()).then(function (allowed) {
            if (allowed !== 'granted') return show(allowed === 'denied' ? 'blocked' : 'off')
            return navigator.serviceWorker.register('/push-sw.js', { scope: SCOPE }).then(active).then(function (reg) {
              return reg.pushManager.getSubscription().then(function (had) { return had || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(box.dataset.key) }) })
            }).then(send).then(function () { show('on', 'It\\'s on.') })
          }).catch(function () { show('off', FAILED) })
        })
      }

      app ? native() : browser()
    })()
    `
