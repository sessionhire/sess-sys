import { expect, test, type Page } from '@playwright/test'

/**
 * The way up (Up.tsx): every page under an area's own screen has it in the
 * top bar, so it stays in view down a long page. On a phone it is one link
 * to the parent; on a desk the whole way down as breadcrumbs, the page
 * itself last and not a link. An area's own screen has neither. Uses the
 * made-up data (ADR 0019), so it starts fresh before and after: the other
 * tests share this server. SHOTS=1 saves pictures for the blueprint.
 */

const phoneSize = { width: 390, height: 844 }
const deskSize = { width: 1280, height: 800 }
const fresh = { data: { confirm: 'delete everything' } }
const shot = (name: string) => (process.env.SHOTS ? { path: `docs/hub/img/${name}.png` } : undefined)

test.beforeEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
})

test.afterEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

test('on a phone the way up is one link in the top bar, still there at the foot of a long page', async ({ browser }) => {
  // Proves: an area's own screen has no way up; a job's pick list goes up to the job and the job to all jobs; the link is in the sticky bar, a thumb's height, and still on screen scrolled to the end; History goes up to the Menu.
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.goto('/#jobs')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await expect(page.locator('.top .up')).toHaveCount(0)

  await page.locator('.job-row').first().click()
  const up = page.locator('.top').getByRole('link', { name: '‹ All jobs' })
  // The job's page is up once its way up is: only then is the heading the job's name, not Jobs.
  await expect(up).toBeVisible()
  const job = (await page.getByRole('heading', { level: 1 }).textContent())!.trim()
  expect((await up.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  // Breadcrumbs are for a desk: on a phone they aren't drawn or read out.
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toHaveCount(0)
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await expect(up).toBeInViewport()
  await page.screenshot(shot('up-phone'))

  const id = new URL(page.url()).hash.slice('#jobs/'.length)
  await page.goto(`/#jobs/${id}/pick`)
  await page.locator('.top').getByRole('link', { name: `‹ ${job}` }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(job)
  await up.click()
  await expect(page).toHaveURL(/#jobs$/)

  await page.goto('/#history')
  await page.locator('.top').getByRole('link', { name: '‹ Menu' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Menu' })).toBeVisible()
})

/** Notes each move the screen is given (move.ts), as the page says it on its root while the move is drawn, and how far the new screen comes in from. */
const watchMoves = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { moves: string[]; from: string[] }
    w.moves = []
    w.from = []
    const root = document.documentElement
    new MutationObserver(() => {
      if (!root.dataset.move) return
      w.moves.push(root.dataset.move)
      w.from.push(getComputedStyle(root).getPropertyValue('--move-in').replace(/\s/g, ''))
    }).observe(root, { attributes: true, attributeFilter: ['data-move'] })
  })
const movesOf = (page: Page) => page.evaluate(() => (window as unknown as { moves: string[] }).moves)
/** Where the new screen started from in each move: a share of the screen's width times the system's travel (1, or 0 for less motion). */
const cameFrom = (page: Page) => page.evaluate(() => (window as unknown as { from: string[] }).from)

test('on a phone a press into a job moves the screen forward and the way up moves it back; the places, less motion and a desk do not travel', async ({ browser }) => {
  // Proves (audit of 3 December 2026, U9): a press on a row goes forward and the way up goes back, each over when the screen
  // has landed, with the title focused as before; a place on the bar changes at once; asked for less motion the move is still
  // made but travels nothing (the system's travel is 0), so it is a fade; and on a desk no move is drawn. Forward, the new
  // screen comes in across the whole width; back, it comes up from a quarter of the width behind the one that leaves.
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.goto('/#jobs')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await watchMoves(page)
  await page.locator('.job-row').first().click()
  const up = page.locator('.top').getByRole('link', { name: '‹ All jobs' })
  await expect(up).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await expect(page.locator('html')).not.toHaveAttribute('data-move')
  expect(await movesOf(page)).toEqual(['forward'])
  await up.click()
  await expect(page).toHaveURL(/#jobs$/)
  await expect(page.locator('html')).not.toHaveAttribute('data-move')
  expect(await movesOf(page)).toEqual(['forward', 'back'])
  expect(await cameFrom(page)).toEqual(['calc(100%*1)', 'calc(-25%*1)'])
  // Side by side: the bar's places change at once.
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'Stock' }).click()
  await expect(page).toHaveURL(/#stock/)
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  expect(await movesOf(page)).toEqual(['forward', 'back'])

  const calm = await (await browser.newContext({ viewport: phoneSize, reducedMotion: 'reduce' })).newPage()
  await calm.goto('/#jobs')
  await expect(calm.getByRole('status')).toHaveText('Up to date')
  await watchMoves(calm)
  await calm.locator('.job-row').first().click()
  await expect(calm.locator('.top').getByRole('link', { name: '‹ All jobs' })).toBeVisible()
  await expect(calm.locator('html')).not.toHaveAttribute('data-move')
  expect(await movesOf(calm)).toEqual(['forward'])
  expect(await cameFrom(calm)).toEqual(['calc(100%*0)'])

  const desk = await (await browser.newContext({ viewport: deskSize })).newPage()
  await desk.goto('/#jobs')
  await expect(desk.getByRole('status')).toHaveText('Up to date')
  await watchMoves(desk)
  await desk.locator('.job-row').first().click()
  await expect(desk.getByRole('navigation', { name: 'Breadcrumb' })).toBeVisible()
  expect(await movesOf(desk)).toEqual([])
})

test('a press that moves the screen gives way to an address changed straight after it', async ({ browser }) => {
  // Proves: the browser changes the address for a move a frame or more after the press, once it has its picture of the old
  // screen. A second change of address in that gap (another press, a place on the bar, a link opened from outside) is the one
  // that stands: the first press does not land on top of it a moment later.
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.goto('/#jobs')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await page.evaluate(() => {
    document.querySelector<HTMLAnchorElement>('main .job-row')!.click()
    location.hash = '#stock'
  })
  await expect(page.locator('html')).not.toHaveAttribute('data-move')
  await expect(page).toHaveURL(/#stock$/)
  await expect(page.locator('.top').getByRole('link', { name: '‹ All jobs' })).toHaveCount(0)
  await page.waitForTimeout(500)
  await expect(page).toHaveURL(/#stock$/)
})

test('on a desk the way up is breadcrumbs, from the area down to the page', async ({ browser }) => {
  // Proves: an item opened from its product says Stock › its product › its number, each above it a link and the item itself the current page; a job's pick list says Jobs › the job › Pick list; Admin's crew list says Menu › Admin › Bring in the crew list; no phone link is drawn.
  const page = await (await browser.newContext({ viewport: deskSize })).newPage()
  await page.goto('/#stock')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toHaveCount(0)

  // A product with numbered items, and the first of them.
  await page.locator('a[href^="#stock/product/"]', { hasText: 'd&b Y10P' }).first().click()
  await page.getByRole('tab', { name: /^Items/ }).click()
  await page.locator('a[href^="#stock/item/"]').first().click()
  const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' })
  await expect(crumbs.getByRole('listitem')).toHaveCount(3)
  await expect(crumbs.getByRole('link')).toHaveCount(2)
  await expect(crumbs.getByRole('link').first()).toHaveText('Stock')
  await expect(crumbs.locator('[aria-current="page"]')).toHaveText((await page.locator('h1 .number').textContent())!)
  await expect(page.getByRole('link', { name: '‹ All stock' })).toHaveCount(0)

  // Beside the list, an open job says where it is too, though the list is its way back.
  await page.goto('/#jobs')
  await expect(crumbs).toHaveCount(0)
  await page.locator('.job-row').first().click()
  await expect(crumbs.getByRole('link')).toHaveText(['Jobs'])
  const job = (await crumbs.locator('[aria-current="page"]').textContent())!.trim()
  const id = new URL(page.url()).hash.slice('#jobs/'.length)
  await page.goto(`/#jobs/${id}/pick`)
  await expect(crumbs.getByRole('listitem')).toHaveText(['Jobs', job, 'Pick list'])
  await page.screenshot(shot('up-desk'))
  await crumbs.getByRole('link', { name: job }).click()
  await expect(page).toHaveURL(new RegExp(`#jobs/${id}$`))

  await page.goto('/#crew/import')
  await expect(crumbs.getByRole('listitem')).toHaveText(['Crew', 'Bring in the crew list'])

  // A client's page sits under the list of clients, a page of Jobs' "Also here" line, which has Jobs' way up (leftAt.ts).
  await page.goto('/#jobs/clients')
  await expect(crumbs.getByRole('listitem')).toHaveText(['Jobs', 'Clients'])
  await page.locator('a[href^="#jobs/clients/"]').first().click()
  await expect(crumbs.getByRole('link')).toHaveText(['Jobs', 'Clients'])
  await crumbs.getByRole('link', { name: 'Clients' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Clients' })).toBeVisible()
})

test('every area names its pages in a row, and the old addresses land on the new ones', async ({ browser }) => {
  // Proves: Jobs, Stock and Crew each have a row with the current page marked; Repairs counts what's open; addresses from before the tidy-up (ADR 0041) are put to their new ones, in place, so Back doesn't return to them.
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.goto('/#jobs')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  const jobs = page.getByRole('navigation', { name: 'Jobs pages' })
  await expect(jobs.getByRole('link')).toHaveText(['List', 'Board', 'Calendar', 'Week', 'Month', 'Clients', 'Venues', 'Photos', 'Money'])
  await jobs.getByRole('link', { name: 'Venues' }).click()
  await expect(page).toHaveURL(/#jobs\/venues$/)
  // A page under the area: on a phone its title and the way back, not the row again (audit of 3 December 2026, U1).
  await expect(page.getByRole('heading', { level: 1, name: 'Venues' })).toBeVisible()
  await expect(jobs).toBeHidden()
  await expect(page.locator('.top .up-link')).toHaveText('‹ All jobs')

  await page.goto('/#stock')
  const stock = page.getByRole('navigation', { name: 'Stock pages' })
  await expect(stock.getByRole('link')).toHaveText(['Catalogue', 'Places', 'Racks', 'Packages', 'Earnings', 'Categories', 'Labels', /^Counting/, /^Testing/, /^Repairs/, /^Vehicles/, 'Suppliers', /^Sub-hire/, /^Shortages/, 'Buy or hire', /^Consumables/, 'Purchase list', /^Add products/, /^To finish/])
  await stock.getByRole('link', { name: /^Places/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Places' })).toBeVisible()
  await expect(stock.getByRole('link', { name: /^Places/ })).toHaveAttribute('aria-current', 'page')
  await page.screenshot(shot('rows-phone'))

  await page.goto('/#crew')
  await expect(page.getByRole('navigation', { name: 'Crew pages' }).getByRole('link')).toHaveText([/^Calls/, 'People', 'Skills', 'Roles', /^Leave/, /^Timesheets/, 'Leaderboard'])

  for (const [old, now] of [
    ['#plan/week/2031-03-03', '#jobs/plan/week/2031-03-03'],
    ['#import', '#jobs/import'],
    ['#account', '#admin'],
    ['#account/import-people', '#crew/import'],
    ['#account/import-stock', '#stock/import'],
  ]) {
    await page.goto(`/${old}`)
    await expect(page).toHaveURL(new RegExp(`${now}$`))
  }
  // Moving within the app from an old address lands too.
  await page.evaluate(() => (location.hash = '#account'))
  await expect(page.getByRole('heading', { level: 1, name: 'Admin' })).toBeVisible()
  await expect(page).toHaveURL(/#admin$/)
})
