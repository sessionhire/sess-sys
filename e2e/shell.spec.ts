import { expect, test, type Page } from './test.js'

/**
 * The app's frame and the small things on every screen (the 18 October
 * audit's P2 23 and P3 polish): on a phone an area's row shows every page,
 * its counts apart from their words, and "On this screen" is drawn apart
 * from it, every part a thumb's height; on a desk a keyboard meets "Skip to
 * content" first, then the places, then the screen; offline the company's
 * name keeps its room; an empty list says so once; a printed page is white
 * round the sheet; and a demo persona is told to the server and the copy
 * read again before the app opens as them. Uses the made-up data (ADR 0019),
 * so it starts fresh before and after: the other tests share this server.
 */

const phoneSize = { width: 390, height: 844 }
const deskSize = { width: 1440, height: 900 }
const fresh = { data: { confirm: 'delete everything' } }

test.beforeAll(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
})

test.afterAll(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

async function ready(page: Page, hash: string) {
  await page.goto(`/${hash}`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
}

test('on a phone an area row is one line that scrolls, counts stand apart, and the strip is a thumb high', async ({ browser }) => {
  // Proves: the views of Stock, Jobs and Crew stay one line at 390px (ADR 0082): the current page is in view, the row scrolls to the last, and the edge with more past it fades, so no page is hidden with nothing to say so (audit P2 23); the area's other places are on one line under it that scrolls the same way, the edge with more past it faded and the last one reached by scrolling (review of 11 November 2026, finding 8; audit of 3 December 2026, U1), and a page under the area shows neither on a phone, only its way back and its title; a count has a gap before it ("Calls 4", not "Calls4"); the "On this screen" parts are 44px tall and drawn without the row's box.
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  for (const [hash, label, current, last, also] of [
    ['#stock/places', 'Stock pages', 'Places', 'Racks', 'Purchase list'],
    ['#jobs', 'Jobs pages', 'List', 'Month', 'Money'],
    ['#crew', 'Crew pages', /^Calls/, 'People', /^Timesheets/],
  ] as const) {
    await ready(page, hash)
    const nav = page.getByRole('navigation', { name: label })
    const row = nav.locator('.views')
    const tops = await row.evaluate((el) => new Set([...el.querySelectorAll('a')].map((a) => Math.round(a.getBoundingClientRect().top))).size)
    expect(tops, `${label} on one line`).toBe(1)
    await expect(row.getByRole('link', { name: current })).toBeInViewport({ ratio: 1 })
    const more = await row.evaluate((el) => el.scrollWidth > el.clientWidth)
    if (more) expect(await row.getAttribute('data-more')).not.toBe('')
    await row.getByRole('link', { name: last }).scrollIntoViewIfNeeded()
    await expect(row.getByRole('link', { name: last })).toBeInViewport({ ratio: 1 })
    // The other places are one line too, however many: it scrolls sideways, says so at the edge, and reaches the last of them.
    const others = nav.locator('.views-more')
    const lines = await others.evaluate((el) => new Set([...el.querySelectorAll('a')].map((a) => Math.round(a.getBoundingClientRect().top))).size)
    expect(lines, `${label}'s other places on one line`).toBe(1)
    if (await others.evaluate((el) => el.scrollWidth > el.clientWidth)) expect(await others.getAttribute('data-more')).not.toBe('')
    await others.getByRole('link', { name: also }).scrollIntoViewIfNeeded()
    await expect(others.getByRole('link', { name: also })).toBeInViewport({ ratio: 1 })
  }
  // A page under an area, on a phone: the way back and the title, and no row; at a desk the row is there.
  await ready(page, '#stock/repairs')
  await expect(page.getByRole('heading', { name: 'Repairs', level: 1 })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Stock pages' })).toBeHidden()
  await expect(page.getByRole('link', { name: 'All stock' })).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.getByRole('navigation', { name: 'Stock pages' }).getByRole('link', { name: /^Repairs/ })).toHaveAttribute('aria-current', 'page')
  await page.setViewportSize(phoneSize)
  await ready(page, '#crew')
  // The Calls count, apart from its word.
  const calls = page.getByRole('navigation', { name: 'Crew pages' }).getByRole('link', { name: /^Calls/ })
  const gap = await calls.evaluate((a) => {
    const word = document.createRange()
    word.selectNodeContents(a.firstChild!)
    return Math.round(a.querySelector('.views-count')!.getBoundingClientRect().left - word.getBoundingClientRect().right)
  })
  expect(gap).toBeGreaterThanOrEqual(4)

  // Home has parts enough for the strip on a phone (Jobs folds New job into its one card now).
  await ready(page, '#home')
  const strip = page.getByRole('navigation', { name: 'On this screen' })
  await expect(strip.getByRole('button').first()).toBeVisible()
  for (const part of await strip.getByRole('button').all()) {
    const box = (await part.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(44)
    expect(await part.evaluate((b) => getComputedStyle(b).borderTopWidth)).toBe('0px')
  }
})

test('on a desk a keyboard meets Skip to content, then the places, then the screen', async ({ browser }) => {
  // Proves: the first Tab lands on "Skip to content", shown once it has focus; pressing it lands on the screen's heading; the next Tab after the skip link is the first place in the sidebar, not the end of the screen.
  const page = await (await browser.newContext({ viewport: deskSize })).newPage()
  await ready(page, '#stock')
  await page.keyboard.press('Tab')
  const skip = page.getByRole('link', { name: 'Skip to content' })
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'Home' })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Catalogue' })).toBeFocused()
  await expect(page).toHaveURL(/#stock$/)
})

test('offline on a phone the company keeps its logo, and print is white round the sheet', async ({ browser }) => {
  // Proves: with no signal the top bar's logo is whole, the company's name is still there for a screen reader, and "No signal" is whole on screen; printing in the dark theme gives a white page.
  const context = await browser.newContext({ viewport: phoneSize })
  const page = await context.newPage()
  await ready(page, '#jobs')
  await page.route('**/api/sync/**', (route) => route.abort())
  await page.evaluate(() => dispatchEvent(new Event('online')))
  await expect(page.locator('.conn')).toHaveText(/^No signal/)
  await expect(page.locator('.top .mark')).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('link', { name: 'Session Hire: Home' })).toHaveCount(1)
  await expect(page.locator('.conn')).toBeInViewport({ ratio: 1 })

  await page.emulateMedia({ media: 'print' })
  expect(await page.evaluate(() => [getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(document.body).backgroundColor])).toEqual([
    'rgb(255, 255, 255)',
    'rgb(255, 255, 255)',
  ])
})

test('an empty list that says so in its own words says it once', async ({ browser, request }) => {
  // Proves: on a server with nothing on it, the quotes to follow up read "No quote is waiting on anyone…" alone, while a list with only what to do still starts "Nothing here yet.".
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await ready(page, '#quotes')
  await expect(page.locator('.empty', { hasText: /^No quote is waiting on anyone, and no job that ended is waiting to be billed\./ })).toHaveCount(1)
  await expect(page.locator('.empty', { hasText: /^Nothing here yet\. (No|Nothing|Nobody)\b/ })).toHaveCount(0)
  await ready(page, '#jobs/clients')
  await expect(page.locator('.empty')).toHaveText('Nothing here yet. Add one with New client, at the top, or type a new one into a job.')
  // The first press is named to whoever has it, and nobody is told to press what they aren't given (audit of 1 January 2027: the
  // warehouse and staff crew were told to press New job and New person).
  const nothing = (p: typeof page) => p.locator('.empty', { hasText: 'Nothing here yet.' })
  await ready(page, '#jobs')
  await expect(nothing(page)).toHaveText('Nothing here yet. Add the first one with New, at the top.')
  await ready(page, '#crew/people')
  await expect(nothing(page)).toHaveText('Nothing here yet. Add your crew with New person, at the top.')
  const floor = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await floor.route('**/api/me', (route) => route.fulfill({ json: { auth: 'passcode', role: 'crew' } }))
  await floor.route('**/api/auth/preview', (route) => route.fulfill({ json: { role: 'crew' } }))
  await floor.goto('/')
  await floor.getByRole('button', { name: /^Staff crew/ }).click()
  await expect(floor.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  await floor.goto('/#jobs')
  await expect(nothing(floor)).toHaveText('Nothing here yet. The office adds jobs.')
  await floor.goto('/#crew/people')
  await expect(nothing(floor)).toHaveText('Nothing here yet. The office adds crew.')
  await floor.context().close()
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
})

test('a demo persona is told to the server and the copy read again before the app opens as them', async ({ browser }) => {
  // Proves: choosing Staff crew waits for the server to hold the browser to the role, then reads the copy again, and only then opens Home, so a narrower persona never shows what the last one was sent.
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  const marks: string[] = []
  await page.exposeFunction('mark', (what: string) => void marks.push(what))
  await page.addInitScript(() => addEventListener('hashchange', () => (window as unknown as { mark: (w: string) => void }).mark(`moved ${location.hash}`)))
  await page.route('**/api/me', (route) => route.fulfill({ json: { auth: 'passcode', role: 'crew' } }))
  await page.route('**/api/auth/preview', async (route) => {
    marks.push('telling')
    await new Promise((done) => setTimeout(done, 2500))
    marks.push('told')
    await route.fulfill({ json: { role: 'crew' } })
  })
  page.on('request', (r) => r.url().includes('/api/sync/pull') && marks.push('pull'))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'See it as…' })).toBeVisible()
  await page.getByRole('button', { name: /^Staff crew/ }).click()
  // Past the design system's second, the choice says what it's doing.
  await expect(page.getByRole('button', { name: /^Staff crew/ })).toContainText("Opening it as they'd see it…")
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  const told = marks.indexOf('told')
  const moved = marks.findIndex((m) => m.startsWith('moved'))
  expect(told).toBeGreaterThan(-1)
  expect(marks.slice(told, moved)).toContain('pull')
})

test('while the app opens it draws the places and the shape of the screen, and past a second says what it is doing', async ({ browser }) => {
  // Proves: with the screens slow to come (a warm phone reading its copy, audit, 20 October 2026, finding 11), the bar is drawn at once with the address's place lit, a skeleton stands where the screen will be in a busy region, there is never a "Loading…" alone, "Reading this phone's copy…" shows only past the design system's second, and the shell takes over as before.
  // The app's own worker is kept out, so the screens' file comes over the network, where it can be held back.
  const page = await (await browser.newContext({ viewport: phoneSize, serviceWorkers: 'block' })).newPage()
  await ready(page, '#jobs')
  // When the words came, and when the bar did, from the page's start.
  await page.addInitScript(() => {
    const seen = new MutationObserver(() => {
      const w = window as unknown as { barAt?: number; wordsAt?: number }
      w.barAt ??= document.querySelector('nav.tabs') ? performance.now() : undefined
      if (document.querySelector('[role=status]')?.textContent) w.wordsAt ??= performance.now()
    })
    seen.observe(document, { subtree: true, childList: true, characterData: true })
  })
  let release!: () => void
  const held = new Promise<void>((done) => (release = done))
  await page.route('**/assets/Shell-*.js', async (route) => {
    await held
    await route.continue()
  })
  await page.reload()
  const bar = page.getByRole('navigation', { name: 'Areas' })
  await expect(bar.getByRole('link', { name: 'Jobs' })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('main [aria-busy="true"] .skeleton').first()).toBeVisible()
  await expect(page.getByText('Loading…')).toHaveCount(0)
  await expect(page.getByRole('status')).toHaveText("Reading this computer's copy…", { timeout: 5_000 })
  const { barAt, wordsAt } = await page.evaluate(() => {
    const w = window as unknown as { barAt: number; wordsAt: number }
    return { barAt: w.barAt, wordsAt: w.wordsAt }
  })
  expect(wordsAt - barAt).toBeGreaterThanOrEqual(900)
  // A place tapped meanwhile is where the app opens.
  await bar.getByRole('link', { name: 'Stock' }).click()
  await expect(bar.getByRole('link', { name: 'Stock' })).toHaveAttribute('aria-current', 'page')
  release()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await expect(page.locator('.skeleton')).toHaveCount(0)
  expect(new URL(page.url()).hash).toBe('#stock')
})
