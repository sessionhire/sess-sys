/**
 * The app on a phone, inside the iPhone or Android app (ADR 0112): the same
 * pages, given a few things a browser can't do. Everything here is fetched
 * only inside the app; in a browser none of it loads and nothing changes.
 */
import { closeTop } from './back.ts'

interface Bridge {
  isNativePlatform?: () => boolean
}

/** Inside the iPhone or Android app, rather than a browser. The app's shell puts its bridge on the page. */
export const inApp = (): boolean => !!(globalThis as unknown as { Capacitor?: Bridge }).Capacitor?.isNativePlatform?.()

/**
 * The area tabs float over the page, as a pill with its own edge, in the iPhone app and in the app added to an iPhone's Home
 * Screen: the design system's floating bar (0.23.0, "floating, not frosted"), which is how an iPhone draws its own apps' bars now.
 * Android's app and every browser tab keep the docked bar: Android's own apps dock theirs, and a browser already floats its own
 * bar at the foot, so a second would stack. Marked on the page once, before it is drawn; crew.css does the rest.
 */
export function markFloatingBar() {
  const bridge = (globalThis as unknown as { Capacitor?: Bridge & { getPlatform?: () => string } }).Capacitor
  const homeScreen = (navigator as Navigator & { standalone?: boolean }).standalone === true
  if ((inApp() && bridge?.getPlatform?.() === 'ios') || homeScreen) document.documentElement.dataset.bar = 'float'
}

/**
 * The bars that stay put while the page scrolls under them (the header, the tabs, the page's one action) are glass: see-through,
 * with what passes under them blurred (glass.css). Everywhere but Android, whose own apps draw theirs solid and
 * where the blur costs most on the cheaper phones crew carry. Marked on the page before it is drawn. Solid too while the
 * person's device asks for less see-through or more contrast, followed as it changes; asked here rather than in the stylesheet
 * because Safari doesn't know the first question, and a stylesheet's "unless they ask" would then never hold on an iPhone.
 */
export function markGlass() {
  if (/Android/i.test(navigator.userAgent)) return
  const asks = ['(prefers-reduced-transparency: reduce)', '(prefers-contrast: more)'].map((query) => matchMedia(query))
  const set = () => document.documentElement.toggleAttribute('data-glass', !asks.some((ask) => ask.matches))
  for (const ask of asks) ask.addEventListener('change', set)
  set()
}

/**
 * The clock and battery at the top of the phone, drawn to be read on the app's own ground: pale on the dark theme, dark on
 * the light one. Left alone they follow the phone's setting, not the app's, so a light phone showing the dark app had a
 * dark clock on a dark bar. A browser is told the same by the page's theme colour (theme.ts); the app has to be asked.
 */
export async function styleStatusBar(shown: 'dark' | 'light') {
  if (!inApp()) return
  try {
    const { SystemBars, SystemBarsStyle } = await import('@capacitor/core')
    await SystemBars.setStyle({ style: shown === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light })
  } catch {
    // An older copy of the app without it keeps the phone's own choice.
  }
}

/**
 * The demo copy of the app, with made-up data and its own shared passcode (ADR 0303): the way in for Apple's and Google's
 * reviewers, and for anyone shown the app, without a company account. It is a separate server with its own database and
 * none of the live app's keys, so nothing done there reaches a real job, person, calendar, mailbox or phone. The app's
 * shell lets the page go there and back (allowNavigation in capacitor.config.ts, WKAppBoundDomains in the iPhone app's
 * Info.plist): all three name the same address.
 */
export const DEMO_ORIGIN = 'https://shdemo.letissier.ie'
/** Where the app opens, to come back to from the demo. The same address as the app's shell (capacitor.config.ts). */
export const APP_ORIGIN = 'https://server.letissier.ie'

/** In the app, on the live copy's sign-in: the demo, one press away. Nothing in a browser, or on the demo itself. */
export const demoLink = (): string | undefined => (inApp() && location.origin !== DEMO_ORIGIN ? `${DEMO_ORIGIN}/` : undefined)
/** In the app, on the demo's passcode screen: the way back to the real sign-in. */
export const leaveDemoLink = (): string | undefined => (inApp() && location.origin === DEMO_ORIGIN ? `${APP_ORIGIN}/` : undefined)

/**
 * For a link to a page of ours that anyone can read. A browser opens it in a new tab, as any link; inside the app a new tab
 * is a blank page on Android, so there it opens over the app in the phone's own browser, closed to come back.
 */
export const overTheApp = (e: { preventDefault(): void; currentTarget: HTMLAnchorElement }) => {
  if (!inApp()) return
  e.preventDefault()
  const url = e.currentTarget.href
  void import('@capacitor/browser').then(({ Browser }) => Browser.open({ url })).catch(() => undefined)
}

const VERIFIER_KEY = 'sh.app.signin'

/**
 * Sign in from the app: Google won't sign in inside an app, so the phone's
 * own browser opens, and the server sends it back to the app with a code
 * that only this app, holding the secret behind the challenge it left with,
 * can swap for its session.
 */
export async function signInFromApp(area: string) {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  try {
    localStorage.setItem(VERIFIER_KEY, verifier)
  } catch {
    // Kept for this visit only; the swap comes back within seconds.
  }
  memory = verifier
  const url = `${location.origin}/api/auth/google/start?${new URLSearchParams({ next: area, app: challenge })}`
  // On an iPhone, the phone's own sign-in sheet: it asks once, shows the Google page with nothing round it but Cancel, and
  // closes itself as it hands the answer back. An older copy of the app, and Android, open the phone's browser as before.
  const { Capacitor, registerPlugin } = await import('@capacitor/core')
  if (Capacitor.isPluginAvailable('SignInSheet')) {
    try {
      sheet ??= registerPlugin<SignInSheet>('SignInSheet')
      const back = await sheet.open({ url })
      // Closed with Cancel: nothing is said, they are where they were, on Sign in.
      if (back.url) cameBack?.(back.url)
      return
    } catch {
      // The sheet wouldn't open: the browser still can.
    }
  }
  const { Browser } = await import('@capacitor/browser')
  await Browser.open({ url })
}
let memory: string | undefined

/** The iPhone app's own part (SignInSheetPlugin in the app's SceneDelegate.swift): the system's sign-in sheet, answering with the address it was sent back to. */
interface SignInSheet {
  open(options: { url: string }): Promise<{ url?: string; cancelled?: boolean }>
}
let sheet: SignInSheet | undefined
/** What to do with the address the phone hands back, once listenForSignIn is up. */
let cameBack: ((url: string) => void) | undefined

/**
 * Listens for the phone handing the app back its sign-in. Says why when it
 * didn't work, in the words the sign-in screen already uses.
 */
export function listenForSignIn(done: Parameters<typeof listen>[0]) {
  return (ear = listen(done).catch(() => undefined))
}
let ear: Promise<void> = Promise.resolve()

async function listen(done: (outcome: { next: string } | { problem: 'denied' | 'cancelled' | 'failed' }) => void) {
  if (!inApp()) return
  const [{ App }, { Browser }] = await Promise.all([import('@capacitor/app'), import('@capacitor/browser')])
  cameBack = (url) => {
    let back: URL
    try {
      back = new URL(url)
    } catch {
      return
    }
    if (back.hostname !== 'signed-in' && !back.pathname.endsWith('signed-in')) return
    void Browser.close().catch(() => undefined)
    const problem = back.searchParams.get('signin')
    const code = back.searchParams.get('code')
    if (problem || !code) return done({ problem: problem === 'denied' || problem === 'cancelled' ? problem : 'failed' })
    let verifier = memory
    try {
      verifier ??= localStorage.getItem(VERIFIER_KEY) ?? undefined
      localStorage.removeItem(VERIFIER_KEY)
    } catch {
      // Only the one in memory, then.
    }
    memory = undefined
    void fetch('/api/auth/app/claim', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, verifier }),
      signal: AbortSignal.timeout(8_000),
    })
      .then(async (res) => (res.ok ? done((await res.json()) as { next: string }) : done({ problem: 'failed' })))
      .catch(() => done({ problem: 'failed' }))
  }
  const hear = () => App.addListener('appUrlOpen', ({ url }) => void (openLink(url) || cameBack?.(url)))
  await hear()
  // A page brought back whole by a swipe back keeps its code but not the phone's ear, which is dropped whenever the
  // page changes: asked for again, or a link tapped next would bring the app forward and go nowhere.
  addEventListener('pageshow', (e) => void (e.persisted && hear()))
}

/** Set once a link tapped elsewhere on the phone is taking the page somewhere of its own. */
let following = false

/**
 * A freelancer signed in on this phone (ADR 0312) has one page, so the app opens on it (ADR 0315), with nothing left behind
 * it to go back to. Not over a link they tapped to open the app, which goes where it says.
 */
export async function openCrewPage() {
  // Never held up by it for long: a link is handed over in a moment, or there wasn't one.
  await Promise.race([ear, new Promise((done) => setTimeout(done, 1500))])
  if (!following) location.replace('/f/me')
}

const OWN_PAGE_KEY = 'sh.app.ownPage'

/**
 * A link to the app tapped somewhere else on the phone (a message, an email), which the phone hands to the app rather
 * than its browser (ADR 0271). A link to a screen goes to that screen where the app is. A freelancer's own link opens
 * their page, the same page a browser gets, and the phone keeps it so the sign-in screen can offer it next time.
 * Anything else at this address is left alone. True when the link was the app's to open.
 */
function openLink(url: string): boolean {
  let link: URL
  try {
    link = new URL(url)
  } catch {
    return false
  }
  if (link.origin !== location.origin) return false
  const own = /^\/f\/[A-Za-z0-9_-]+/.exec(link.pathname)
  if (own) {
    // Their page once signed in is no link to offer again; it opens by itself.
    try {
      if (own[0] !== '/f/me') localStorage.setItem(OWN_PAGE_KEY, own[0])
    } catch {
      // Opened all the same; it just isn't offered next time.
    }
    following = true
    location.assign(link.href)
  } else if (link.pathname === '/' && link.hash.length > 1) location.hash = link.hash
  return true
}

/** The freelancer's own page last opened in this app by its link, for the sign-in screen to offer; nothing in a browser. */
export function ownPage(): string | undefined {
  if (!inApp()) return undefined
  try {
    const kept = localStorage.getItem(OWN_PAGE_KEY)
    return kept && /^\/f\/[A-Za-z0-9_-]+$/.test(kept) ? kept : undefined
  } catch {
    return undefined
  }
}

function base64url(bytes: Uint8Array) {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

/**
 * Phone notifications (ADR 0267, ADR 0270): the app asks the phone once, after signing in, whether it may show them, and
 * tells the server which phone it's on, so a job's stage given to this person can reach them with the app closed. What's
 * sent is the server's to decide, behind the office's switch; this only says where. Tapping one opens the screen it names.
 *
 * Through @capacitor/push-notifications in the app's shell, met here by name: a copy of the app from before it doesn't have
 * it, and nothing changes there. On Android the build must also have Firebase's settings in it, which the app's own
 * PhonePush says, since asking Firebase without them closes the app. Asked once: a phone that said no is never asked
 * again by the app (the phone's own Settings can turn them on).
 */
interface PushPlugin {
  checkPermissions(): Promise<{ receive: 'prompt' | 'prompt-with-rationale' | 'granted' | 'denied' }>
  requestPermissions(): Promise<{ receive: 'prompt' | 'prompt-with-rationale' | 'granted' | 'denied' }>
  register(): Promise<void>
  addListener(event: 'registration', fn: (token: { value: string }) => void): Promise<unknown>
  addListener(event: 'pushNotificationActionPerformed', fn: (action: { notification: { data?: { open?: unknown } } }) => void): Promise<unknown>
  createChannel(channel: { id: string; name: string; description: string; importance: 1 | 2 | 3 | 4 | 5; visibility?: -1 | 0 | 1 }): Promise<void>
}
const PHONE_KEY = 'sh.app.push'
/** `live`: whether this copy of the app can draw a call on the Lock Screen (ADR 0346): Android's yes, or the token an iPhone's is started by. */
interface Phone {
  plugin: PushPlugin
  platform: 'ios' | 'android'
  live: () => Promise<string | undefined>
}
let pushPlugin: Phone | undefined
let listening = false

async function pushOf(): Promise<Phone | undefined> {
  if (!inApp()) return undefined
  if (pushPlugin) return pushPlugin
  const { Capacitor, registerPlugin } = await import('@capacitor/core')
  const platform = Capacitor.getPlatform()
  if ((platform !== 'ios' && platform !== 'android') || !Capacitor.isPluginAvailable('PushNotifications')) return undefined
  if (platform === 'android') {
    if (!Capacitor.isPluginAvailable('PhonePush')) return undefined
    const { ready, live } = await registerPlugin<{ ready(): Promise<{ ready: boolean; live?: boolean }> }>('PhonePush').ready()
    if (!ready) return undefined
    return (pushPlugin = { plugin: registerPlugin<PushPlugin>('PushNotifications'), platform, live: () => Promise.resolve(live ? 'yes' : undefined) })
  }
  const live = async () => {
    if (!Capacitor.isPluginAvailable('CallCard')) return undefined
    return (await registerPlugin<{ ready(): Promise<{ live: string }> }>('CallCard').ready()).live || undefined
  }
  return (pushPlugin = { plugin: registerPlugin<PushPlugin>('PushNotifications'), platform, live })
}

/** Signed in, in the app: ask once, then say which phone this is. Quiet where it can't. */
export async function startPhoneNotifications() {
  try {
    const found = await pushOf()
    if (!found) return
    const { plugin: push, platform, live } = found
    if (!listening) {
      listening = true
      await push.addListener('registration', ({ value }) => {
        try {
          localStorage.setItem(PHONE_KEY, value)
        } catch {
          // Sent all the same; only signing out can't forget it.
        }
        void live()
          .catch(() => undefined)
          .then((live) => fetch('/api/push/device', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: value, platform, live }) }))
          .catch(() => undefined)
      })
      await push.addListener('pushNotificationActionPerformed', ({ notification }) => {
        const open = notification.data?.open
        if (typeof open === 'string' && open.startsWith('#')) location.hash = open
      })
    }
    // Android files notifications under the app's channels, which the phone's settings name: this one is for jobs.
    if (platform === 'android') {
      await push.createChannel({ id: 'jobs', name: 'Jobs given to you', description: 'When someone gives you a job’s stage', importance: 4, visibility: 0 })
      // Their own call (ADR 0345), shown on the lock screen: it says nothing of anyone else. The same as on a freelancer's page (server/src/crew/phone-page.ts).
      await push.createChannel({ id: 'calls', name: 'Your calls', description: 'When and where you’re wanted, two hours before', importance: 4, visibility: 1 })
    }
    let { receive } = await push.checkPermissions()
    if (receive === 'prompt' || receive === 'prompt-with-rationale') receive = (await push.requestPermissions()).receive
    if (receive === 'granted') await push.register()
  } catch {
    // No phone notifications on this phone: the bell still says it.
  }
}

/** Signing out: the server forgets this phone, so the next person to sign in on it isn't sent the last one's. */
export async function forgetPhone() {
  let token: string | null = null
  try {
    token = localStorage.getItem(PHONE_KEY)
    localStorage.removeItem(PHONE_KEY)
  } catch {
    return
  }
  if (!token) return
  await fetch('/api/push/device', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }), signal: AbortSignal.timeout(5_000) }).catch(() => undefined)
}

/**
 * The phone's own body, for what a web view can't reach (the review of web, iPhone and Android, 10 December 2026): the
 * screen kept on, and a buzz in the hand. Through the app's own part (PhoneBodyPlugin, in the iPhone app's
 * SceneDelegate.swift and the Android app's PhoneBodyPlugin.java); a copy of the app from before it, and a browser, do
 * what the browser can.
 */
interface PhoneBody {
  stayAwake(options: { on: boolean }): Promise<void>
  buzz(options: { ms: number }): Promise<void>
}
let body: PhoneBody | undefined | null

async function bodyOf(): Promise<PhoneBody | undefined> {
  if (body !== undefined) return body ?? undefined
  if (!inApp()) return (body = null) ?? undefined
  try {
    const { Capacitor, registerPlugin } = await import('@capacitor/core')
    body = Capacitor.isPluginAvailable('PhoneBody') ? registerPlugin<PhoneBody>('PhoneBody') : null
  } catch {
    body = null
  }
  return body ?? undefined
}

/**
 * A short buzz in the hand: a label read, a card picked up. Chrome on Android buzzes by itself; inside the apps the web
 * view can't (Android's wants a permission the page can't ask for, the iPhone's has no buzz at all), so the app does it.
 * Safari on an iPhone can't buzz, and nothing is lost there.
 */
export function buzz(ms: number) {
  if (inApp()) {
    void bodyOf().then((b) => (b ? b.buzz({ ms }) : void navigator.vibrate?.(ms))).catch(() => undefined)
    return
  }
  try {
    navigator.vibrate?.(ms)
  } catch {
    // Not every phone buzzes.
  }
}

/**
 * Keeps the screen on in the app, and answers with how to let it sleep again; undefined where the app can't (a browser,
 * an older copy of the app), and the caller asks the browser instead.
 */
export async function keepScreenOn(): Promise<(() => void) | undefined> {
  const b = await bodyOf()
  if (!b) return undefined
  try {
    await b.stayAwake({ on: true })
  } catch {
    return undefined
  }
  return () => void b.stayAwake({ on: false }).catch(() => undefined)
}

/**
 * Android's back, by its gesture or button, goes back a screen as the iPhone's swipe does, and from the first screen
 * steps out to the phone's home screen, as every Android app does; left alone, back at the first screen did nothing.
 * Whatever is open over the page (a sheet, the search, a document, a 3D view) is put away by it first, leaving the page
 * where it was (ADRs 0321, 0331, 0379; back.ts answers the browser's own Back the same way). The iPhone has no such
 * button, and nothing changes there.
 */
export async function listenForBack() {
  if (!inApp()) return
  try {
    const { Capacitor } = await import('@capacitor/core')
    if (Capacitor.getPlatform() !== 'android') return
    const { App } = await import('@capacitor/app')
    await App.addListener('backButton', ({ canGoBack }) => {
      if (closeTop()) return
      if (canGoBack) history.back()
      else void App.minimizeApp().catch(() => undefined)
    })
  } catch {
    // The phone's own back, as before.
  }
}
