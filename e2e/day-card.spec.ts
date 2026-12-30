import { expect, test, type Page } from '@playwright/test'
import { phoneBlock } from '../server/src/crew/phone-page.ts'

/**
 * Today's job on a phone (ADR 0345): the office's own switch for it, and a freelancer turning it on and off from their
 * page. Signing in takes an emailed code, so the section is put on a page of its own here, with the policy their real
 * page has; what the server keeps of it, and what it sends, is in server/test/day-cards.test.ts.
 */

const KEY = 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM'

async function theirPage(page: Page, who = 'first-sign-in') {
  const told: { path: string; body: Record<string, unknown> }[] = []
  // The policy every page of the server's own has, their real one with it.
  const policy = (await page.request.get('/privacy')).headers()['content-security-policy']!
  await page.route('**/f/me', (route) =>
    route.fulfill({
      contentType: 'text/html',
      headers: { 'content-security-policy': policy },
      body: `<!doctype html><html lang="en-IE"><title>Theirs</title><body><main>${phoneBlock(`${new URL(route.request().url()).origin}/f/me`, { key: KEY, who })}</main></body></html>`,
    }),
  )
  await page.route(/\/f\/me\/phone(\/off)?$/, (route) => {
    told.push({ path: new URL(route.request().url()).pathname, body: route.request().postDataJSON() })
    return route.fulfill({ json: { ok: true } })
  })
  await page.goto('/f/me')
  return told
}
const section = (page: Page) => page.locator('#call-here')

test('the office turns calls on phones on and off, apart from the notifications for work given to staff', async ({ page }) => {
  await page.goto('/#admin/connections')
  const card = page.getByRole('region', { name: 'Calls on phones' })
  const on = card.getByRole('switch', { name: 'Tell everyone booked their call' })
  await expect(on).not.toBeChecked()
  await on.click()
  await expect(on).toBeChecked()
  await expect(page.getByRole('region', { name: 'Phone notifications' }).getByRole('switch')).not.toBeChecked()
  await page.reload()
  await expect(on).toBeChecked()
  await on.click()
  await expect(on).not.toBeChecked()
})

test('a freelancer turns it on in their browser with one press, and off again', async ({ page }) => {
  // The browser's push service can't be reached here: its answer stands in, on the real worker. So does the person's yes:
  // a browser with no window of its own, as the checks use, says notifications are blocked whatever it's allowed.
  await page.addInitScript(() => {
    let allowed: NotificationPermission = 'default'
    Object.defineProperty(Notification, 'permission', { get: () => allowed })
    Notification.requestPermission = () => Promise.resolve((allowed = 'granted'))
    let held: unknown = null
    const sub = { toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/theirs', keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: () => ((held = null), Promise.resolve(true)) }
    PushManager.prototype.subscribe = () => Promise.resolve((held = sub) as never)
    PushManager.prototype.getSubscription = () => Promise.resolve(held as never)
  })
  const told = await theirPage(page)
  const s = section(page)
  await expect(s).toContainText('Two hours before each call, this computer tells you when and where')
  await s.getByRole('button', { name: 'Turn it on' }).click()
  await expect(s.getByRole('status')).toHaveText("It's on.")
  expect(told).toEqual([{ path: '/f/me/phone', body: { token: 'https://fcm.googleapis.com/fcm/send/theirs', platform: 'web', keys: { p256dh: 'p', auth: 'a' } } }])
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map((r) => new URL(r.scope).pathname))).toContain('/f/')
  await s.getByRole('button', { name: 'Turn it off' }).click()
  await expect(s.getByRole('status')).toHaveText("It's off.")
  expect(told.at(-1)).toEqual({ path: '/f/me/phone/off', body: { token: 'https://fcm.googleapis.com/fcm/send/theirs' } })
})

/** The app's shell, standing in: what was asked of the phone, and the token it gives. */
const shell = (receive: string) => (page: Page) =>
  page.addInitScript((receive) => {
    const w = window as unknown as Record<string, unknown>
    const on: Record<string, (e: unknown) => void> = {}
    w.asked = []
    w.androidBridge = { postMessage: () => undefined }
    w.Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      PluginHeaders: ['PushNotifications', 'PhonePush'].map((name) => ({ name, methods: [] })),
      addListener: (_: string, event: string, fn: (e: unknown) => void) => (on[event] = fn),
      nativePromise: (plugin: string, method: string) => {
        ;(w.asked as string[]).push(`${plugin}.${method}`)
        if (method === 'ready') return Promise.resolve({ ready: true, live: true })
        if (method === 'checkPermissions') return Promise.resolve({ receive: sessionStorage.getItem('allowed') ?? 'prompt' })
        if (method === 'requestPermissions') {
          sessionStorage.setItem('allowed', receive)
          return Promise.resolve({ receive })
        }
        if (method === 'register') setTimeout(() => on.registration!({ value: 'phone-token-'.repeat(4) }), 0)
        return Promise.resolve({})
      },
    }
  }, receive)

test('in the app it asks the phone only on a press, stays on, and is not on for whoever signs in next', async ({ page }) => {
  await shell('granted')(page)
  let told = await theirPage(page)
  const s = section(page)
  await expect(s.getByRole('button', { name: 'Turn it on' })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { asked: string[] }).asked)).toEqual(['PhonePush.ready', 'PushNotifications.checkPermissions'])
  await s.getByRole('button', { name: 'Turn it on' }).click()
  await expect(s).toContainText('On for this phone.')
  expect(told).toEqual([{ path: '/f/me/phone', body: { token: 'phone-token-'.repeat(4), platform: 'android', live: 'yes' } }])
  // Opened again: on, and said to the server again in case the phone's token has changed.
  await page.reload()
  await expect(s.getByRole('button', { name: 'Turn it off' })).toBeVisible()
  await expect.poll(() => told.length).toBe(2)
  await page.unrouteAll()
  told = await theirPage(page, 'someone-else')
  await expect(s.getByRole('button', { name: 'Turn it on' })).toBeVisible()
  expect(told).toEqual([])
})

test('a phone that says no is told where to allow it', async ({ page }) => {
  await shell('denied')(page)
  await theirPage(page)
  await section(page).getByRole('button', { name: 'Turn it on' }).click()
  await expect(section(page)).toContainText('Notifications are blocked for Session Hire here')
  await expect(section(page).getByRole('button')).toHaveCount(0)
})
