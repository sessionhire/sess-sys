import { expect, test, type Page } from './test.js'

/**
 * Staff sign-in in the browser. The test server runs without Google, so a
 * server with sign-in switched on is played by answering the API calls
 * here: 401 for a device that isn't signed in, or a signed-in person.
 */

/** The device's saved copy of the data, straight from IndexedDB: the record beside its tables (web/src/storage.ts), or null when nothing is kept. */
const deviceCopy = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open('session-hire', 1)
        req.onsuccess = () => {
          const store = req.result.transaction('sync').objectStore('sync')
          const get = store.get('copy')
          const count = store.count()
          count.onsuccess = () => resolve(count.result > 0 ? (get.result ?? 'only tables') : null)
        }
      })
  )

const notSignedIn = async (page: Page) => {
  await page.route('**/api/me', (route) => route.fulfill({ status: 401, json: { auth: 'google', error: 'Sign in first.' } }))
  await page.route(/\/api\/sync\/(push|pull)/, (route) => route.fulfill({ status: 401, json: { error: 'Sign in first.' } }))
}

test('a device that is signed out sees only the way in, and keeps what it has waiting', async ({ page }) => {
  await page.goto('/#stock/places')
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // Sign-in gets switched on while this device holds a change: made while
  // the server can't be reached, so it waits, and the next sync is told to
  // sign in. The test server is shared with the other browser tests, so the
  // place has a name of its own.
  const bay = `Bay ${Math.random().toString(36).slice(2, 8)}`
  // The signal comes back by this route passing the push on, not by taking it away: a retry caught as it was taken away
  // was left hanging, never sent nor failed, and the next sync waited on it (as in history.spec.ts).
  let signal = false
  await page.route('**/api/sync/push', (route) => (signal ? route.fallback() : route.abort('internetdisconnected')))
  await page.getByRole('button', { name: 'New place' }).click()
  await page.getByLabel('New place').fill(bay)
  await page.getByRole('button', { name: 'Add place' }).click()
  await expect(page.locator('.conn')).toHaveText(/1 waiting/)
  // Told to sign in before the signal is back, or a retry between the two reaches the server and nothing is left waiting.
  await notSignedIn(page)
  signal = true
  await page.evaluate(() => dispatchEvent(new Event('online')))

  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await expect(page.getByText(bay)).toHaveCount(0)
  await expect(page.getByText('1 change made on this device is waiting')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sign in as staff with Google' })).toHaveAttribute('href', '/api/auth/google/start?next=%23stock%2Fplaces')

  // Once the device is let in again, the waiting change goes through.
  await page.unrouteAll()
  await page.reload()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const all = page.getByRole('button', { name: /^Show all \d+ places$/ })
  if (await all.count()) await all.click()
  await expect(page.locator('.job-row', { hasText: bay })).toContainText('Nothing here yet')
})

test('says why a sign-in was refused, then tidies the address', async ({ page }) => {
  await notSignedIn(page)
  await page.goto('/?signin=denied#crew')
  await expect(page.getByRole('alert')).toContainText("That Google account isn't set up for Session Hire")
  await expect(page).toHaveURL(/\/#crew$/)
  await expect(page.getByRole('link', { name: 'Sign in as staff with Google' })).toHaveAttribute('href', '/api/auth/google/start?next=%23crew')
})

test('how we look after your details is one press from signing in, and from You', async ({ page }) => {
  // Proves: the page both stores ask to be linked from the app opens beside it, from before anyone signs in, and is the server's own page.
  const opens = async () => {
    const opened = page.waitForEvent('popup')
    await page.getByRole('link', { name: 'How we look after your details' }).click()
    const notice = await opened
    await expect(notice.getByRole('heading', { level: 1, name: 'How we look after your details' })).toBeVisible()
    await expect(notice).toHaveURL(/\/privacy$/)
    await notice.close()
  }
  await page.goto('/#me')
  await opens()
  await notSignedIn(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await opens()
})

test('in the phone app, the same page opens over the app in the phone’s own browser', async ({ page }) => {
  // Proves: a new tab, which is a blank page inside the Android app, is never asked for there.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>
    w.androidBridge = { postMessage: () => undefined }
    w.Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      PluginHeaders: [{ name: 'Browser', methods: [{ name: 'open', rtype: 'promise' }] }],
      nativePromise: (plugin: string, method: string, options: unknown) => {
        w.asked = { plugin, method, options }
        return Promise.resolve({})
      },
    }
  })
  await page.goto('/#me')
  await page.getByRole('link', { name: 'How we look after your details' }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as Record<string, unknown>).asked)).toEqual({ plugin: 'Browser', method: 'open', options: { url: new URL('/privacy', page.url()).href } })
  expect(page.context().pages()).toHaveLength(1)
})

test('shows who is signed in, and signing out clears the device', async ({ page }) => {
  let signedIn = true
  await page.route('**/api/me', (route) =>
    signedIn
      ? route.fulfill({ json: { auth: 'google', user: { id: 'u1', email: 'aoife@sessionhire.com', name: 'Aoife Byrne' } } })
      : route.fulfill({ status: 401, json: { auth: 'google', error: 'Sign in first.' } })
  )
  await page.route(/\/api\/sync\/(push|pull)/, (route) =>
    signedIn ? route.continue() : route.fulfill({ status: 401, json: { error: 'Sign in first.' } })
  )
  await page.route('**/api/auth/signout', (route) => {
    signedIn = false
    return route.fulfill({ json: { ok: true } })
  })

  await page.goto('/#me')
  await expect(page.getByText('Aoife Byrne')).toBeVisible()
  await expect(page.getByText('aoife@sessionhire.com')).toBeVisible()
  await expect.poll(() => deviceCopy(page)).not.toBeNull()
  // A count left half done (ADR 0030) goes too, so whoever signs in next can't finish it as theirs.
  await page.evaluate(() =>
    localStorage.setItem(
      'sh.count',
      JSON.stringify({ id: 'c1', placeId: 'p1', caseId: null, startedAt: '2026-10-04T09:00:00.000Z', by: null, scanned: [], unknown: [], counted: {}, added: [] })
    )
  )

  await page.getByRole('button', { name: 'Sign out' }).click()
  // Signing out reloads the app at its start, signed out.
  await page.waitForURL(/\/$/)
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  expect(await deviceCopy(page)).toBeNull()
  expect(await page.evaluate(() => localStorage.getItem('sh.count'))).toBeNull()
})

test('signing out from a second tab asks first when the first tab has a change waiting', async ({ browser }) => {
  // Proves (audit, 1 January 2027): a tab that isn't the one keeping the data counts what is waiting from the device's
  // store, so signing out there doesn't delete another tab's unsent change without a word.
  const context = await browser.newContext()
  await context.route('**/api/me', (route) => route.fulfill({ json: { auth: 'google', user: { id: 'u1', email: 'aoife@sessionhire.com', name: 'Aoife Byrne' } } }))
  const first = await context.newPage()
  await first.goto('/#stock/places')
  await expect(first.locator('.conn')).toHaveText('Up to date')
  // A change made in the first tab that can't be sent yet.
  await context.route('**/api/sync/push', (route) => route.abort('internetdisconnected'))
  const bay = `Bay ${Math.random().toString(36).slice(2, 8)}`
  await first.getByRole('button', { name: 'New place' }).click()
  await first.getByLabel('New place').fill(bay)
  await first.getByRole('button', { name: 'Add place' }).click()
  await expect(first.locator('.conn')).toHaveText(/1 waiting/)

  const second = await context.newPage()
  await second.goto('/#me')
  await expect(second.locator('.keep')).toContainText('The app is open in another tab.')
  await expect(second.getByText('Aoife Byrne')).toBeVisible()
  await second.getByRole('button', { name: 'Sign out' }).click()
  await expect(second.getByText("1 change hasn't synced yet. Signing out deletes it from this device.")).toBeVisible()
  await expect(second.getByRole('button', { name: 'Sign out and delete it' })).toBeVisible()
  // Staying signed in leaves it where it was, still waiting in the first tab.
  await second.getByRole('button', { name: 'Stay signed in' }).click()
  await expect(second.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await expect(first.locator('.conn')).toHaveText(/1 waiting/)
  await expect(first.getByRole('link', { name: bay, exact: true })).toBeVisible()
  await context.close()
})

test("a device whose sign-in was ended on purpose clears its copy, and keeps what's waiting (ADR 0350)", async ({ page }) => {
  await page.goto('/#stock/places')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const tables = () =>
    page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const req = indexedDB.open('session-hire', 1)
          req.onsuccess = () => {
            const all = req.result.transaction('sync').objectStore('sync').getAll()
            // How many records the copy's tables hold between them.
            all.onsuccess = () => resolve((all.result as unknown[]).reduce<number>((n, t) => n + (t && typeof t === 'object' && !('outbox' in t) ? Object.keys(t).length : 0), 0))
          }
        })
    )
  expect(await tables()).toBeGreaterThan(0)

  // A change waits on the device, and then the server says its sign-in was ended.
  const bay = `Bay ${Math.random().toString(36).slice(2, 8)}`
  let signal = false
  await page.route('**/api/sync/push', (route) => (signal ? route.fallback() : route.abort('internetdisconnected')))
  await page.getByRole('button', { name: 'New place' }).click()
  await page.getByLabel('New place').fill(bay)
  await page.getByRole('button', { name: 'Add place' }).click()
  await expect(page.locator('.conn')).toHaveText(/1 waiting/)
  await page.route('**/api/me', (route) => route.fulfill({ status: 401, json: { auth: 'google', error: 'Sign in first.', ended: true } }))
  await page.route(/\/api\/sync\/(push|pull)/, (route) => route.fulfill({ status: 401, json: { error: 'Sign in first.' } }))
  signal = true
  await page.evaluate(() => dispatchEvent(new Event('online')))

  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await expect(page.getByText('1 change made on this device is waiting')).toBeVisible()
  // Nothing the server sent is left on the device; the change made here is.
  await expect.poll(tables).toBe(0)
  const copy = (await deviceCopy(page)) as { cursor: number; outbox: { name: string }[] }
  expect(copy.cursor).toBe(0)
  expect(copy.outbox).toHaveLength(1)

  // Let in again, the change goes up and the copy is read again.
  await page.unrouteAll()
  await page.reload()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  expect(await tables()).toBeGreaterThan(0)
})
