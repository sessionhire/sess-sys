/**
 * The app on a phone, inside the iPhone or Android app (ADR 0112): the same
 * pages, given a few things a browser can't do. Everything here is fetched
 * only inside the app; in a browser none of it loads and nothing changes.
 */

interface Bridge {
  isNativePlatform?: () => boolean
}

/** Inside the iPhone or Android app, rather than a browser. The app's shell puts its bridge on the page. */
export const inApp = (): boolean => !!(globalThis as unknown as { Capacitor?: Bridge }).Capacitor?.isNativePlatform?.()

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
export async function listenForSignIn(done: (outcome: { next: string } | { problem: 'denied' | 'cancelled' | 'failed' }) => void) {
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
  await App.addListener('appUrlOpen', ({ url }) => cameBack?.(url))
}

function base64url(bytes: Uint8Array) {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}
