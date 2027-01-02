import { expect, test } from './test.js'
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync, gzipSync } from 'node:zlib'
import { APP_VERSION, CHANGELOG } from '../shared/src/changelog.ts'

/**
 * A deploy while the app is open (audit findings 4 and 27), in a real
 * browser: the built app is swapped under a running session, the service
 * worker finds the new version and the bar at the top says so, and Load the new version
 * brings in the new build without losing a change made with no signal. The
 * build is put back afterwards, as the other specs share it.
 */

const dist = join(process.cwd(), 'web', 'dist')
const files = { page: join(dist, 'index.html'), sw: join(dist, 'sw.js') }
const before = { page: readFileSync(files.page, 'utf8'), sw: readFileSync(files.sw, 'utf8') }

// The build serves pre-compressed copies (ADR 0049), so a file swapped here has its .br and .gz swapped with it.
const put = (file: string, text: string) => {
  writeFileSync(file, text)
  if (existsSync(`${file}.br`)) writeFileSync(`${file}.br`, brotliCompressSync(text))
  if (existsSync(`${file}.gz`)) writeFileSync(`${file}.gz`, gzipSync(text))
}
/** The map's files gone from the server, as the old version's are once a new one is deployed; and back again. */
const assets = join(dist, 'assets')
const AWAY = '.away'
const takeAway = (which: RegExp) => readdirSync(assets).filter((f) => which.test(f) && !f.endsWith(AWAY)).forEach((f) => renameSync(join(assets, f), join(assets, f + AWAY)))
const bringBack = () => readdirSync(assets).filter((f) => f.endsWith(AWAY)).forEach((f) => renameSync(join(assets, f), join(assets, f.slice(0, -AWAY.length))))
const putBack = () => {
  put(files.page, before.page)
  put(files.sw, before.sw)
  bringBack()
}
test.afterEach(putBack)

test('a new version waits for Load the new version, which brings it in with an unsynced change intact', async ({ browser }) => {
  // Proves: a deploy never takes the open page over by itself, and Load the new version brings the new build with nothing lost.
  const context = await browser.newContext()
  const tab = await context.newPage()
  await tab.goto('/#stock/places')
  await expect(tab.locator('.conn')).toHaveText('Up to date')
  // The service worker is in control, as it is on any phone that has opened the app before.
  await tab.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15_000 }).catch(() => tab.reload())
  await tab.waitForFunction(() => navigator.serviceWorker?.controller != null)

  // A change made with no signal: the server can't be reached, so it waits in the outbox.
  const id = Math.random().toString(36).slice(2, 8)
  const bay = `Deploy test ${id}`
  // The signal comes back by this route letting the push through, not by taking it away: a retry caught as it was taken
  // away was left hanging, never sent nor failed (as in history.spec.ts).
  let signal = false
  await context.route('**/api/sync/push', (route) => (signal ? route.continue() : route.abort('internetdisconnected')))
  await tab.getByRole('button', { name: 'New place' }).click()
  await tab.getByLabel('New place').fill(bay)
  await tab.getByRole('button', { name: 'Add place' }).click()
  await expect(tab.locator('.conn')).toHaveText(/1 waiting/)

  // The deploy: a new page, and a service worker whose list of files says so.
  const next = {
    page: before.page.replace('</head>', '<meta name="build" content="two"></head>'),
    sw: before.sw.replace(/(\{url:"index\.html",revision:")[^"]*(")/, '$1deploy-two$2'),
  }
  expect(next.page).not.toBe(before.page)
  expect(next.sw).not.toBe(before.sw)
  put(files.page, next.page)
  put(files.sw, next.sw)
  await tab.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()))
  await expect(tab.getByText('A new version is ready.')).toBeVisible({ timeout: 20_000 })
  // Still the old page, with the change still waiting: nothing happens until someone taps.
  expect(await tab.evaluate(() => document.querySelector('meta[name="build"]')?.getAttribute('content') ?? null)).toBeNull()
  await expect(tab.locator('.conn')).toHaveText(/1 waiting/)

  // Signal back, and Load the new version: the new build, with the change made before it now synced.
  signal = true
  await tab.getByRole('button', { name: 'Load new version' }).click()
  await tab.waitForFunction(() => document.querySelector('meta[name="build"]')?.getAttribute('content') === 'two', null, { timeout: 20_000 })
  await expect(tab.locator('.conn')).toHaveText('Up to date', { timeout: 20_000 })
  const all = tab.getByRole('button', { name: /^Show all \d+ places$/ })
  if (await all.count()) await all.click()
  const row = tab.locator('.job-row', { hasText: bay })
  await expect(row).toContainText('Nothing here yet')
  await expect(row).not.toContainText('Waiting to sync')
  // The same version number either side (only the page changed here): nothing to say, so no toast.
  await expect(tab.locator('.toast')).toHaveCount(0)
  await context.close()
})

test('back from loading a new version, a toast says what changed since the one the tab had', async ({ page }) => {
  // Proves: Load the new version is followed by what came in (Colly, 8 November 2026), from the changelog, linking to What's changed.
  await page.goto('/#stock/places')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  // As Load the new version leaves it: the tab was three versions back.
  const had = CHANGELOG[3]!
  await page.evaluate((v) => sessionStorage.setItem('sh.loadedFrom', v), had.version)
  await page.reload()
  const toast = page.locator('.toast')
  await expect(toast).toContainText(`Updated to ${APP_VERSION}`)
  await expect(toast).toContainText(`${CHANGELOG[0]!.title}, and 2 other changes`)
  await toast.getByRole('link', { name: "What's changed" }).click()
  await expect(page).toHaveURL(/#admin\/changes$/)
  await expect(page.getByRole('heading', { name: "What's changed", level: 1 })).toBeVisible()
  // Said once: a reload after doesn't say it again.
  await page.reload()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await expect(page.locator('.toast')).toHaveCount(0)
})

test('a tab brought back to the front looks for a new version, without waiting for the hour', async ({ browser }) => {
  // Proves: coming back to the app (a phone picked up, a tab clicked) asks for a new version (audit, P3), so a deploy shows.
  const context = await browser.newContext()
  const tab = await context.newPage()
  await tab.goto('/#stock/places')
  await expect(tab.locator('.conn')).toHaveText('Up to date')
  await tab.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15_000 }).catch(() => tab.reload())
  await tab.waitForFunction(() => navigator.serviceWorker?.controller != null)

  put(files.page, before.page.replace('</head>', '<meta name="build" content="three"></head>'))
  put(files.sw, before.sw.replace(/(\{url:"index\.html",revision:")[^"]*(")/, '$1deploy-three$2'))
  // Nothing asks the service worker to look: only the page coming to the front again.
  await tab.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(tab.getByText('A new version is ready.')).toBeVisible({ timeout: 20_000 })
  await context.close()
})

test('a part first opened after a deploy waits for the new version, then starts the page again on it (audit, 1 January 2027)', async ({ browser, request }) => {
  // Proves: a page whose file has gone doesn't reload onto the version it was on and call that the new one. It looks for the
  // new version at once; and once that is down, the next time the file is asked for the page starts again on it by itself.
  const id = Math.random().toString(36).slice(2, 8)
  const venue = `Deploy Hall ${id}`
  const pushed = await request.post('/api/sync/push', {
    data: {
      clientId: `deploy-${id}`,
      mutations: [
        ['venue.upsert', { id: `dv-${id}`, name: venue, address: 'North Wall Quay, Dublin', notes: '' }],
        ['venue.pin', { id: `dv-${id}`, pin: { lat: 53.3478, lng: -6.2297 } }],
      ].map(([name, args], i) => ({ id: `dv-${id}-${i}`, name, args, createdAt: new Date().toISOString() })),
    },
  })
  expect(((await pushed.json()) as { results: { status: string }[] }).results.map((r) => r.status)).toEqual(['applied', 'applied'])

  const context = await browser.newContext()
  const tab = await context.newPage()
  await tab.goto('/#stock/places')
  await expect(tab.locator('.conn')).toHaveText('Up to date')
  await tab.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15_000 }).catch(() => tab.reload())
  await tab.waitForFunction(() => navigator.serviceWorker?.controller != null)
  const build = () => tab.evaluate(() => document.querySelector('meta[name="build"]')?.getAttribute('content') ?? null)

  // The deploy: a new page and service worker, and the old version's map gone from the server. Nothing tells this tab.
  put(files.page, before.page.replace('</head>', '<meta name="build" content="five"></head>'))
  put(files.sw, before.sw.replace(/(\{url:"index\.html",revision:")[^"]*(")/, '$1deploy-five$2'))
  takeAway(/^(Map|leaflet)-/)

  // A venue's page draws its map, whose code comes the first time it is shown: it can't come, and says so in its place.
  await tab.evaluate((hash) => void (location.hash = hash), `#jobs/venues/dv-${id}`)
  await expect(tab.getByRole('heading', { name: venue, level: 1 })).toBeVisible()
  const onTheMap = tab.getByRole('tab', { name: 'On the map' })
  await onTheMap.click()
  await expect(tab.getByText('The map comes with signal')).toBeVisible({ timeout: 20_000 })
  // The page is where it was, on the version it was on, and has looked for a new one by itself: the bar offers it.
  await expect(tab.getByText('A new version is ready.')).toBeVisible({ timeout: 30_000 })
  expect(await build()).toBeNull()
  await expect(tab.getByText('Started again on the new version')).toHaveCount(0)

  // Asked for again with the new version waiting, the page starts again on it, as Load new version would have it.
  await tab.evaluate(() => dispatchEvent(new Event('online')))
  await tab.waitForFunction(() => document.querySelector('meta[name="build"]')?.getAttribute('content') === 'five', null, { timeout: 30_000 })
  // The new version's map is on the server, as a real deploy's is, and the venue's page draws it: the map itself, not
  // the box that holds its place while it comes.
  bringBack()
  await expect(tab.getByRole('heading', { name: venue, level: 1 })).toBeVisible()
  await onTheMap.click()
  await expect(tab.locator('.map:not(.waiting)')).toHaveCount(1, { timeout: 20_000 })
  // The same version number either side (only the page changed here), so the bar has no new version to claim.
  await expect(tab.getByText('Started again on the new version')).toHaveCount(0)
  await context.close()
})

test('the bar says the page started again on the new version only when the version changed', async ({ page }) => {
  await page.goto('/#stock/places')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  // As a restart leaves it: the page was on an older version.
  await page.evaluate((v) => {
    sessionStorage.setItem('sh.restarted', '1')
    sessionStorage.setItem('sh.loadedFrom', v)
  }, CHANGELOG[1]!.version)
  await page.reload()
  const bar = page.locator('.update')
  await expect(bar).toContainText("Started again on the new version: the old one's files had gone.")
  await bar.getByRole('button', { name: 'Dismiss' }).click()
  await expect(bar).toHaveCount(0)
  // Back on the version it left, there is no new version to speak of.
  await page.evaluate((v) => {
    sessionStorage.setItem('sh.restarted', '1')
    sessionStorage.setItem('sh.loadedFrom', v)
  }, APP_VERSION)
  await page.reload()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await expect(bar).toHaveCount(0)
})

test('a deploy downloads the app and the QR code reader, and leaves the map and the rack in 3D until they are first shown', () => {
  // Proves: the service worker's list of files to fetch with each deploy has the QR code reader, which scanning with no signal needs from the first time (ADR 0016), and not the map's, the 3D drawing's or the PDF reader's code, which most phones never open; those are kept as they're first fetched (audit, 20 October 2026, finding 65).
  const listed = [...before.sw.matchAll(/url:"([^"]+)"/g)].map((m) => m[1]!)
  expect(listed.some((u) => /^assets\/jsQR-/.test(u))).toBe(true)
  expect(listed.some((u) => /^assets\/Shell-.*\.js$/.test(u))).toBe(true)
  expect(listed.filter((u) => /^assets\/(leaflet|Map|Rack3D|PdfPages|pdfjs)-/.test(u))).toEqual([])
  expect(before.sw).toContain('on-first-use')
})
