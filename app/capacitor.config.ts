import type { CapacitorConfig } from '@capacitor/cli'

/**
 * The Session Hire app for iPhone and Android (ADR 0112): a native shell
 * round the web app at its own address, so sign-in, the device's copy and
 * the offline queue are the web app's own, and a deploy reaches the app
 * the moment it reaches the web. The shell adds what a browser can't do:
 * the phone's own barcode reader, and signing in through the phone's
 * browser and back.
 *
 * The address is the one the server calls its own (PUBLIC_URL), and has
 * to be: Google sends a sign-in back to that address, and the browser that
 * left from any other has nothing there to say which sign-in it was, so
 * the person is left in the phone's browser instead of back in the app.
 * It is listed in WKAppBoundDomains in the iPhone app's Info.plist too.
 *
 * SH_APP_URL points a build at another copy of the app (a test server),
 * as `SH_APP_URL=https://… npx cap sync`.
 */
const url = process.env.SH_APP_URL ?? 'https://server.letissier.ie'

const config: CapacitorConfig = {
  appId: 'com.sessionhire.app',
  appName: 'Session Hire',
  // Shown only if the app's address can't be reached the first time it opens; after that the web app keeps its own copy.
  webDir: 'www',
  // The demo copy with made-up data (ADR 0303), which the sign-in screen offers to anyone without an account, Apple's and
  // Google's reviewers among them. Without it here the shell would send the page out to the phone's browser.
  server: { url, cleartext: false, allowNavigation: ['shdemo.letissier.ie'] },
  // The app's dark ground (the design system's surface.ground), behind the page until it has drawn, so opening the app
  // goes from the launch screen to the app without a white flash between. The launch screen is the same colour.
  backgroundColor: '#141415',
  // So a phone the app is signed in on is named as the app, not as a browser (server/src/devices.ts).
  appendUserAgent: 'SessionHireApp',
  // Two fingers zoom the page, as in a browser (audit of 22 December 2026, finding 25): the app stops text growing at 30%
  // bigger, counting on zoom past that, and the shell turned zoom off unless told.
  zoomEnabled: true,
  plugins: {
    // Pale clock and battery from the start, for the dark theme the app opens in; the page corrects it for a light one (web/src/theme.ts).
    SystemBars: { style: 'DARK' },
  },
  ios: {
    // The web app's service worker, which keeps it working with no signal, only runs in an iPhone app for its own
    // listed addresses (WKAppBoundDomains in Info.plist).
    limitsNavigationsToAppBoundDomains: true,
    contentInset: 'never',
  },
  android: { allowMixedContent: false },
}

export default config
