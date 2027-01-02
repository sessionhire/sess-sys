import { expect, test, type Page } from './test.js'

/**
 * A freelancer in the iPhone and Android apps (ADR 0315): the app opens on their page while they're signed in on the
 * phone, and their page has what a browser would do for it. The app is played by its bridge, as in signin.spec.ts, and
 * being signed in by the server's answers, as no mailbox is connected here to send a code.
 */

interface Asked {
  plugin: string
  method: string
  options: Record<string, unknown>
}

const inTheApp = (page: Page, platform: 'ios' | 'android') =>
  page.addInitScript((platform) => {
    const w = window as unknown as Record<string, unknown>
    const asked: unknown[] = []
    const ears: Record<string, (e: unknown) => void> = {}
    w.asked = asked
    w.ears = ears
    if (platform === 'android') w.androidBridge = { postMessage: () => undefined }
    else w.webkit = { messageHandlers: { bridge: { postMessage: () => undefined } } }
    w.Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => platform,
      PluginHeaders: ['App', 'PhoneFile', 'SystemBars'].map((name) => ({
        name,
        methods: ['give', 'minimizeApp', 'setStyle'].map((m) => ({ name: m, rtype: 'promise' })).concat([{ name: 'addListener', rtype: 'callback' }]),
      })),
      nativePromise: (plugin: string, method: string, options: unknown) => {
        asked.push({ plugin, method, options })
        return Promise.resolve({})
      },
      nativeCallback: () => '1',
      addListener: (_plugin: string, event: string, fn: (e: unknown) => void) => {
        ears[event] = fn
        return { remove: () => undefined }
      },
    }
  }, platform)

const asked = (page: Page, method: string) => page.evaluate((method) => (window as unknown as { asked: Asked[] }).asked.filter((a) => a.method === method), method)

/** The server's word on who this is: someone signed in as freelance crew, and what it says after. */
async function signedInAsCrew(page: Page) {
  const says = { crew: 'in' as 'in' | 'on', reached: true }
  await page.route('**/api/me', (route) => (says.reached ? route.fulfill({ status: 401, json: { auth: 'google', error: 'Sign in first.', crew: says.crew } }) : route.abort('internetdisconnected')))
  await page.route(/\/api\/sync\/(push|pull)/, (route) => route.fulfill({ status: 401, json: { error: 'Sign in first.' } }))
  await page.route('**/f/me', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Hi Dara</h1>' }))
  return says
}

/** A freelancer's own page, by their link. */
async function theirPage(page: Page) {
  const id = `inapp-${Date.now().toString(36)}`
  await page.request.post('/api/sync/push', {
    data: {
      clientId: `e2e-${id}`,
      mutations: [{ id: `e2e-${id}`, name: 'person.upsert', args: { id, name: `Dara ${id}`, kind: 'freelancer', email: `${id}@example.com`, phone: null, skills: [], dayRateCents: null, notes: '' }, createdAt: new Date().toISOString() }],
    },
  })
  const pull = (await (await page.request.get('/api/sync/pull?cursor=0')).json()) as Record<string, unknown>
  const token = new RegExp(`"linkToken":"([\\w-]+)"`).exec(JSON.stringify(find(pull, id)) ?? '')?.[1]
  expect(token).toBeTruthy()
  return `/f/${token}`
}
/** The record with this id, wherever the pull holds it. */
function find(value: unknown, id: string): unknown {
  if (!value || typeof value !== 'object') return undefined
  if ((value as { id?: unknown }).id === id && 'linkToken' in value) return value
  for (const v of Object.values(value)) {
    const found = find(v, id)
    if (found) return found
  }
  return undefined
}

test('the app opens straight on a signed-in freelancer’s page, and says so when there is no signal', async ({ page }) => {
  await inTheApp(page, 'ios')
  const says = await signedInAsCrew(page)
  await page.goto('/')
  await expect(page).toHaveURL(/\/f\/me$/)
  await expect(page.getByRole('heading', { name: 'Hi Dara' })).toBeVisible()

  // Opened again with no signal: no sign-in screen, and the page as soon as the server can be reached.
  says.reached = false
  await page.goto('/')
  await expect(page.getByText("You're still signed in")).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sign in as staff with Google' })).toHaveCount(0)
  says.reached = true
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page).toHaveURL(/\/f\/me$/)

  // Signed out since: the sign-in screen, with the way in for crew.
  says.crew = 'on'
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Sign in as freelance crew' })).toBeVisible()
})

test('a game hidden on their page plays inside the app, rather than the app going back to their page', async ({ page }) => {
  await inTheApp(page, 'ios')
  await signedInAsCrew(page)
  await page.goto('/#play/gig')
  await expect(page.locator('.game-bar h1')).toHaveText('Get to the gig')
  await page.waitForTimeout(2000)
  await expect(page).toHaveURL(/#play\/gig$/)
})

test('a browser keeps its sign-in screen, with their page one press away', async ({ page }) => {
  await signedInAsCrew(page)
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Open my page' })).toHaveAttribute('href', '/f/me')
})

test('inside the Android app their page hands files to the phone, goes back, and keeps what is typed with no signal', async ({ page, context }) => {
  const own = await theirPage(page)
  await inTheApp(page, 'android')
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(own)
  expect(await asked(page, 'setStyle')).toEqual([{ plugin: 'SystemBars', method: 'setStyle', options: { style: 'LIGHT' } }])

  // Everything held on them is a page in words, with the file beside it for passing on (audit of 1 January 2027).
  await page.getByRole('link', { name: 'See everything we hold on you' }).click()
  await expect(page.getByRole('heading', { name: 'Everything we hold on you' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Your details' })).toBeVisible()
  await expect(page.locator('main')).not.toContainText(/linkToken|dayRateCents|"id"/)
  await page.getByRole('link', { name: 'Download it as a file' }).click()
  await expect.poll(async () => (await asked(page, 'give'))[0]?.options.name).toBe('session-hire-my-data.json')
  const file = (await asked(page, 'give'))[0]!.options
  expect(file).toMatchObject({ type: 'application/json', open: false })
  expect(Buffer.from(String(file.data), 'base64').toString()).toContain('Dara')
  await expect(page).toHaveURL(new RegExp(`${own}/data$`))
  await page.getByRole('link', { name: 'Your work' }).click()
  await expect(page).toHaveURL(new RegExp(`${own}$`))

  // Back with nothing behind it steps out to the phone's home screen.
  await page.evaluate(() => (window as unknown as { ears: Record<string, (e: unknown) => void> }).ears.backButton!({ canGoBack: false }))
  await expect.poll(async () => (await asked(page, 'minimizeApp')).length).toBe(1)

  await context.setOffline(true)
  await page.getByRole('link', { name: /Tell the warehouse/ }).click()
  await expect(page.getByText('No signal. Try again when you have some.')).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`${own}$`))
  await context.setOffline(false)
})

test('coming back to the app after a while asks for their page again, but not over something being typed', async ({ page }) => {
  const own = await theirPage(page)
  await inTheApp(page, 'ios')
  await page.clock.install()
  await page.goto(own)
  const come = () => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))
  const mark = () => page.evaluate(() => void ((window as unknown as { same?: boolean }).same = true))
  const same = () => page.evaluate(() => (window as unknown as { same?: boolean }).same ?? false)
  await mark()
  await come()
  await page.clock.fastForward(60_000)
  expect(await same()).toBe(true)
  await page.clock.fastForward(300_000)
  await come()
  await expect.poll(same).toBe(false)

  await mark()
  await page.evaluate(() => void document.body.dispatchEvent(new Event('input', { bubbles: true })))
  await page.clock.fastForward(400_000)
  let heads = 0
  page.on('request', (r) => void (r.method() === 'HEAD' && heads++))
  await come()
  await page.clock.fastForward(1_000)
  expect(await same()).toBe(true)
  expect(heads).toBe(0)
})
