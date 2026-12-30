/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { color } from '../shared/src/ds/tokens.js'
import { SERVER_PAGES } from './src/serverPages.ts'

/**
 * Which code this is, for error reports (ADR 0005) and the show pack, in a file of its own beside the page (version.ts),
 * never in the code: compiled in, it changed the biggest file and every file naming it on each deploy (audit finding 14).
 * Railway says which commit it builds.
 */
/**
 * The phone's status bar takes the page's own ground (audit of 3 December 2026, U9): index.html names the two grounds by
 * these words, and they are written in from the design system's tokens as the page is built, so the colour is never
 * typed twice. theme.ts keeps it in step once the app is up.
 */
function groundColours(): Plugin {
  return {
    name: 'sh-ground-colours',
    transformIndexHtml: (html) => html.replaceAll('__GROUND_DARK__', color.dark.surface.ground).replaceAll('__GROUND_LIGHT__', color.light.surface.ground),
  }
}

function versionFile(): Plugin {
  return {
    name: 'version-file',
    apply: 'build',
    generateBundle() {
      const version = process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 12) ?? 'dev'
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) })
    },
  }
}

/**
 * What PDF.js fetches by name only for some PDFs (PdfPages.tsx, ADR 0321): faces for one that doesn't carry its own, and
 * readers of the pictures some scanners make. In a folder named for its version, as files under /assets/ are kept for a year.
 */
function pdfExtras(): Plugin {
  return {
    name: 'sh-pdf-extras',
    apply: 'build',
    generateBundle() {
      const from = createRequire(import.meta.url).resolve('pdfjs-dist/package.json')
      const { version } = JSON.parse(readFileSync(from, 'utf8')) as { version: string }
      for (const [folder, wanted] of [['standard_fonts', /./], ['wasm', /_nowasm_fallback\.js$|^LICENSE_.*(JBIG2|OPENJPEG)$/]] as const)
        for (const name of readdirSync(join(dirname(from), folder)).filter((n) => wanted.test(n)))
          this.emitFile({ type: 'asset', fileName: `assets/pdfjs-${version}/${name}`, source: readFileSync(join(dirname(from), folder, name)) })
    },
  }
}

/** The files of parts most phones never open, fetched the first time they're shown rather than with the app (finding 65). */
const ON_FIRST_USE = ['leaflet', 'Map', 'three', 'Rack3D', 'venue', 'Venue3D', 'dwg', 'ScreenInRoom', 'screen-room', 'PdfPages', 'meshopt_decoder.module', 'readPlan', 'USDZExporter', 'meshopt_encoder', 'encoder', 'Arcade', 'Race', 'games', 'splat', 'splatFile', 'fzstd', 'lookRound', 'scanModel']

export default defineConfig({
  define: {
    // Leaves Sentry's own debug logging out of the app.
    __SENTRY_DEBUG__: false,
  },
  build: {
    rollupOptions: {
      // The app, and what draws the venue on the page crew open from their call sheet (ADR 0330): that page is the server's, so
      // it asks for this one by a name that stays the same.
      // The client's 3D view on their quote's link (ADR 0336) is the same.
      input: { index: 'index.html', 'venue-page': 'src/venuePage.ts', 'quote-room': 'src/quoteRoom.ts' },
      output: {
        entryFileNames: ({ name }) => (name === 'venue-page' || name === 'quote-room' ? `${name}.js` : 'assets/[name]-[hash].js'),
        // React and the map's library each on their own: they change only when they're upgraded, so a deploy leaves them
        // where phones already have them, rather than in the files the app's own code changes. The screens stay in one
        // file: they import each other in loops (jobs, crew, stock and Home), so split by area every file changed with any
        // one of them, and more was downloaded than before (audit finding 14).
        // The 3D library is on its own for the same reason, and because two parts use it (the rack and a venue in 3D, ADR 0311);
        // so is the code that reads and draws a venue, less what reads a DWG, which is bigger than the rest of it (ADR 0327). The decoder is left out: it starts as it loads, so only when it's needed.
        // Vite's own loader of such parts is on its own, or it lands in one of them and the app fetches that one at the start. With
        // React, crew opening the venue in 3D from their call sheet would fetch all of React for it (ADR 0330).
        manualChunks: (id) =>
          /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id) ? 'react' : /vite[\\/]preload-helper/.test(id) ? 'loader' : /[\\/]node_modules[\\/]leaflet[\\/]/.test(id) ? 'leaflet' : /meshopt|USDZExporter/.test(id) ? undefined : /[\\/]node_modules[\\/]fzstd[\\/]/.test(id) ? 'fzstd' : /[\\/]node_modules[\\/]three[\\/]/.test(id) ? 'three' : /[\\/]src[\\/](venue[\\/](?!dwg)|jobs[\\/](venue(Stage|Marks3d)|figure))/.test(id) ? 'venue' : undefined,
      },
    },
  },
  // What reads a venue's drawing off the page (ADR 0334) fetches its parts as it needs them, named so no phone downloads them until then.
  // The sums of what the seats hear (ADR 0344) are done off the page too, and named the same way.
  worker: {
    format: 'es',
    rollupOptions: {
      output: { entryFileNames: ({ name }) => (/sound/i.test(name) ? 'assets/venue-sound-[hash].js' : 'assets/venue-reader-[hash].js'), chunkFileNames: 'assets/venue-reader-[name]-[hash].js' },
    },
  },
  plugins: [
    react(),
    versionFile(),
    groundColours(),
    pdfExtras(),
    VitePWA({
      // A new version waits until someone taps Reload (update.tsx), so the page that's open keeps its files.
      registerType: 'prompt',
      manifest: {
        name: 'Session Hire',
        short_name: 'Session Hire',
        // The phone's status bar takes the page's ground, dark as the app opens (index.html and theme.ts keep it in step with
        // the theme); the splash behind the icon is the light theme's page.
        theme_color: color.dark.surface.ground,
        background_color: color.light.surface.ground,
        display: 'standalone',
        // The app's own address, whatever page it was put on the home screen from: it opens on the screen the person chose under You (ADR 0122).
        start_url: '/',
        // PNGs beside the SVG (audit finding 26), made by scripts/make-icons.mjs: a phone installs with a real icon. They fill
        // their square with the mark well inside the middle, so Android may also crop them to its own shape ("maskable")
        // rather than shrinking them onto a white tile.
        icons: [
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // The version file is kept with the files it came with, so a phone says the version it's running (version.ts).
        // Sentry's code is left out: it's only fetched while error reporting is on (errors.ts), and is kept then as it's
        // fetched, below, rather than downloaded by every phone on every deploy for nothing. So are the map (ADR 0057) and
        // the rack in 3D (ADR 0076), which most phones never open: kept from the first time they're shown (lazyPart.tsx;
        // audit, 20 October 2026, finding 65). The QR code reader stays: scanning works with no signal from the first time
        // (ADR 0016), and the warehouse's iPhones need it.
        // The fonts are kept too (fonts.ts), so the type is the same with no signal.
        globPatterns: ['**/*.{js,css,html,woff2}', 'version.json'],
        globIgnores: ['**/errorsSdk-*.js', 'venue-page.js', 'quote-room.js', 'assets/pdfjs-*/**', ...ON_FIRST_USE.map((name) => `**/${name}-*.{js,css}`)],
        // Freelancer links, a client's quote, calendar feeds and the like come from the server, never the app shell (ADR 0186).
        navigateFallbackDenylist: SERVER_PAGES,
        // Once Reload lets the new version in, it takes the open page straight away, so the reload lands on it.
        clientsClaim: true,
        // Notifications in a browser (ADR 0270): shown, and opened on a tap, by the worker's own part.
        importScripts: ['push-sw.js'],
        // The map's pictures (ADR 0057), kept as they're seen, so a venue's map opened before still shows with no signal.
        // Asked for openly (Map.tsx), so each is kept at its own size; the newest 500, for a month.
        runtimeCaching: [
          // Its name changes with its content, so a copy once fetched is good for as long as it's asked for.
          {
            urlPattern: /\/assets\/errorsSdk-[^/]+\.js$/,
            handler: 'CacheFirst',
            options: { cacheName: 'error-reporting', expiration: { maxEntries: 2 }, cacheableResponse: { statuses: [200] } },
          },
          // Kept as each is first fetched, the latest few of each: one deploy's and the next's.
          {
            urlPattern: new RegExp(`/assets/(${ON_FIRST_USE.join('|')})-[^/]+\\.(js|css)$`),
            handler: 'CacheFirst',
            options: { cacheName: 'on-first-use', expiration: { maxEntries: 20 }, cacheableResponse: { statuses: [200] } },
          },
          {
            urlPattern: /^https:\/\/tile\.openstreetmap\.org\//,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'map-pictures', expiration: { maxEntries: 500, maxAgeSeconds: 30 * 24 * 60 * 60 }, cacheableResponse: { statuses: [200] } },
          },
          // People's photos (ADR 0065), kept as they're seen so a face shows with no signal. A new photo is a new address,
          // so one kept is never out of date; the newest 400, for three months.
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/api\/people\/[^/]+\/photo$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'faces', expiration: { maxEntries: 400, maxAgeSeconds: 90 * 24 * 60 * 60 }, cacheableResponse: { statuses: [200] } },
          },
          // The small copies of jobs' photos (ADR 0182), kept as they're seen so a grid looked at shows with no signal. A photo's
          // address never changes, so one kept is never out of date; the newest 600, for two months. The whole photo isn't kept.
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/api\/job-photos\/[^/]+\/thumb$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'job-photos', expiration: { maxEntries: 600, maxAgeSeconds: 60 * 24 * 60 * 60 }, cacheableResponse: { statuses: [200] } },
          },
        ],
      },
    }),
  ],
  server: {
    proxy: { '/api': { target: 'http://localhost:3030', ws: true }, '/f': 'http://localhost:3030', '/cal': 'http://localhost:3030' },
  },
})
