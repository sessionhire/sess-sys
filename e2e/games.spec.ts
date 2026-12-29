import { GAMES } from '@sh/shared'
import { expect, test, type APIRequestContext, type Page } from './test.js'

/**
 * The hidden games (ADR 0232): each opens from the thing it's hidden behind, on a screen everyone sees, and that
 * press doesn't also do the control's own job; a game's name in search opens it too; every one of them plays on a
 * phone without a fault; and Trophies says nothing of them until one is found, then lists the ones found.
 */

const phoneSize = { width: 390, height: 844 }

async function push(request: APIRequestContext, clientId: string, mutations: [string, Record<string, unknown>][]) {
  const createdAt = new Date().toISOString()
  const res = await request.post('/api/sync/push', { data: { clientId, mutations: mutations.map(([name, args], i) => ({ id: `${clientId}-${Date.now()}-${i}`, name, args, createdAt })) } })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

const taps = async (page: Page, target: ReturnType<Page['locator']>, times = 5) => {
  for (let i = 0; i < times; i++) await target.click()
}
const hold = async (page: Page, target: ReturnType<Page['locator']>) => {
  // A page just moved to is still settling (its tabs, its place on the page): wait until the thing has stopped moving,
  // so the press lands on it and stays on it.
  let before = ''
  for (let i = 0; i < 40; i++) {
    const now = JSON.stringify(await target.boundingBox())
    if (now === before && now !== 'null') break
    before = now
    await page.waitForTimeout(150)
  }
  await target.hover()
  await page.mouse.down()
  await page.waitForTimeout(1700)
  await page.mouse.up()
  // The click a release makes is swallowed for a moment: no person presses again that fast.
  await page.waitForTimeout(150)
}
const opened = async (page: Page, name: string) => {
  await expect(page.locator('.game-bar h1')).toHaveText(name)
  await expect(page.getByRole('button', { name: 'Start' })).toBeVisible()
}

test('each game opens from its hiding place, and from its name in search', async ({ page, request }) => {
  test.setTimeout(120_000)
  const run = Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 6).padEnd(6, 'x')
  const model = (key: string, name: string, more: Record<string, unknown>) =>
    ['model.create', { id: `${key}-${run}`, name: `${name} ${run}`, tracking: 'bulk', isCase: false, valueCents: null, notes: '', ...more }] as [string, Record<string, unknown>]
  await push(request, `games-${run}`, [
    model('amp', 'Amp rack', { department: 'audio', category: 'Audio', weightKg: 42 }),
    model('xlr', 'XLR cable', { department: 'audio', category: 'Cable', lengthM: 10 }),
  ])

  // Trophies says nothing of games before one is found.
  await page.goto('/#me/trophies')
  await expect(page.getByRole('heading', { name: 'Your score' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Hidden games' })).toHaveCount(0)

  // The theme button, five times: Focus, and the theme is as it was (four turns, the fifth press swallowed).
  await page.goto('/#home')
  const theme = page.locator('.theme-button')
  const before = await theme.getAttribute('aria-label')
  await taps(page, theme)
  await opened(page, 'Focus')
  await expect(page.getByText('You found a hidden game.')).toBeVisible()
  // Back goes to where it was opened from.
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(/#home$/)
  await expect(theme).toHaveAttribute('aria-label', before!)
  // Fewer presses, or slow ones, are just the theme.
  await taps(page, theme, 4)
  await expect(page).toHaveURL(/#home$/)

  // The bell, held: Ring out, not the notifications page. A plain press still opens notifications.
  await hold(page, page.locator('a.notices-button'))
  await opened(page, 'Ring out')
  await page.goBack()
  await page.locator('a.notices-button').click()
  await expect(page).toHaveURL(/#notifications$/)

  // Stock: a department's chip, held, is Load-out rush, and the list isn't filtered by it.
  await page.goto('/#stock')
  await page.getByRole('region', { name: 'Catalogue' }).getByRole('button', { name: 'Filter' }).click()
  const chip = page.getByRole('group', { name: 'Department' }).getByRole('button', { name: /^Audio/ })
  await hold(page, chip)
  await opened(page, 'Load-out rush')
  await page.goBack()
  await expect(chip).toHaveAttribute('aria-pressed', 'false')

  // A product's weight, five times: Higher or lower. A cable's length, held: Cable wrap.
  await page.goto(`/#stock/product/amp-${run}`)
  await taps(page, page.locator('dd[data-egg-taps="hilo"]'))
  await opened(page, 'Higher or lower')
  await page.goto(`/#stock/product/xlr-${run}`)
  await hold(page, page.locator('.length-fact b'))
  await opened(page, 'Cable wrap')

  // Vehicles: the list's heading, five times, is Van pack; held, Back it in.
  await page.goto('/#stock/vehicles')
  const vans = page.getByRole('heading', { name: 'Vans and the rest' })
  await taps(page, vans)
  await opened(page, 'Van pack')
  await page.goBack()
  await hold(page, vans)
  await opened(page, 'Back it in')

  // The score on Trophies, five times: Hold the mix.
  await page.goto('/#me/trophies')
  await taps(page, page.locator('.trophy-points'))
  await opened(page, 'Hold the mix')

  // Search: a game's word, or its whole name; part of a name finds nothing hidden.
  await page.goto('/#home')
  for (const [typed, name] of [
    ['truss', 'Truss span'],
    ['patch', 'Patch it'],
    ['follow spot', 'Follow spot'],
  ] as const) {
    await page.keyboard.press('Control+k')
    const box = page.getByRole('combobox', { name: 'Search' })
    await box.fill(typed)
    await page.getByRole('option', { name: new RegExp(name) }).click()
    await opened(page, name)
    await page.goBack()
  }
  await page.keyboard.press('Control+k')
  await page.getByRole('combobox', { name: 'Search' }).fill('follow')
  await expect(page.getByRole('option', { name: /Follow spot/ })).toHaveCount(0)
  await page.keyboard.press('Escape')

  // Trophies lists what this device has found, and how many there are. (Follow spot's own place is the signed-in name on You, which this open copy doesn't have: search found it.)
  await page.goto('/#me/trophies')
  const shelf = page.locator('section', { has: page.getByRole('heading', { name: 'Hidden games' }) })
  await expect(shelf.locator('.trophy-count')).toHaveText(`11 of ${GAMES.length}`)
  await expect(shelf.getByRole('link')).toHaveCount(11)
  await shelf.getByRole('link', { name: 'Focus' }).click()
  await opened(page, 'Focus')
  // Not new any more.
  await expect(page.getByText('You found a hidden game.')).toHaveCount(0)
  // Escape leaves.
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/#me\/trophies$/)

  // An address that names no game goes to Trophies.
  await page.goto('/#play/nothing')
  await expect(page).toHaveURL(/#me\/trophies$/)
})

test('the five more open from theirs (ADR 0313)', async ({ page, request }) => {
  test.setTimeout(90_000)
  const run = Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 6).padEnd(6, 'x')
  await push(request, `more-games-${run}`, [
    ['model.create', { id: `xlr-${run}`, name: `XLR cable ${run}`, tracking: 'bulk', isCase: false, valueCents: null, notes: '', department: 'audio', category: 'Cable', lengthM: 10 }],
    ['place.upsert', { id: `bay-${run}`, name: `Bay ${run}`, notes: '' }],
    ['venue.upsert', { id: `hall-${run}`, name: `Hall ${run}`, address: '', notes: '' }],
  ])
  // The mark at the top left, held: Get to the gig; a plain press still goes Home.
  await page.goto('/#stock/vehicles')
  await hold(page, page.locator('a.home-link'))
  await opened(page, 'Get to the gig')
  await page.goBack()
  await expect(page).toHaveURL(/#stock\/vehicles$/)
  await page.locator('a.home-link').click()
  await expect(page).toHaveURL(/#home$/)
  // You: "Dark or light" held is Night drive, and the version pressed five times is Cable run, as a cable's length is.
  await page.goto('/#me')
  await hold(page, page.getByRole('heading', { name: 'Dark or light' }))
  await opened(page, 'Night drive')
  await page.goto('/#me')
  await taps(page, page.locator('[data-egg-taps="run"]'))
  await opened(page, 'Cable run')
  await page.goto(`/#stock/product/xlr-${run}`)
  await taps(page, page.locator('.length-fact b'))
  await opened(page, 'Cable run')
  await page.goto(`/#jobs/venues/hall-${run}/map`)
  await taps(page, page.getByRole('heading', { name: 'On the map' }))
  await opened(page, 'Night drive')
  await page.goto(`/#stock/place/bay-${run}`)
  await taps(page, page.getByRole('heading', { name: 'Here', exact: true }))
  await opened(page, 'Forklift')
  await page.goto('/#stock/testing')
  await taps(page, page.getByRole('heading', { name: 'Inspections due' }))
  await opened(page, 'Fly the rig')
  await page.goto('/#home')
  await page.keyboard.press('Control+k')
  await page.getByRole('combobox', { name: 'Search' }).fill('motor')
  await page.getByRole('option', { name: /Fly the rig/ }).click()
  await opened(page, 'Fly the rig')
  await page.goto('/#me/trophies')
  await expect(page.locator('.trophy-count').filter({ hasText: `5 of ${GAMES.length}` })).toBeVisible()
})

test('every game plays on a phone without a fault', async ({ browser }) => {
  test.setTimeout(240_000)
  const context = await browser.newContext({ viewport: phoneSize, hasTouch: true })
  const page = await context.newPage()
  const faults: string[] = []
  page.on('pageerror', (e) => faults.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') faults.push(m.text())
  })
  for (const game of GAMES) {
    await page.goto(`/#play/${game.id}`)
    await opened(page, game.name)
    // The card's words fit the phone.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.getByRole('button', { name: 'Start' }).click()
    await expect(page.locator('.game')).toHaveAttribute('data-phase', /play|over/, { timeout: 5000 })
    const stage = (await page.locator('.game-stage canvas').boundingBox())!
    // Presses all over it and the keys it might take: whatever they do, nothing breaks.
    for (let i = 0; i < 14; i++) {
      if ((await page.locator('.game').getAttribute('data-phase')) !== 'play') break
      const x = stage.x + stage.width * (0.12 + 0.76 * ((i * 0.37) % 1))
      const y = stage.y + stage.height * (0.15 + 0.75 * ((i * 0.61) % 1))
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + 30, y - 40, { steps: 3 })
      await page.mouse.up()
      await page.keyboard.press(['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'Enter'][i % 5]!)
      await page.waitForTimeout(120)
    }
    await expect(page.locator('.game')).toHaveAttribute('data-phase', /play|over/)
    // Over or not, leaving works and nothing is left running over the app.
    if ((await page.locator('.game').getAttribute('data-phase')) === 'over') {
      await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible()
      await expect(page.getByText('You played like')).toBeVisible()
    }
    await page.getByRole('button', { name: 'Back' }).click()
    await expect(page.locator('.game')).toHaveCount(0)
  }
  expect(faults).toEqual([])
  await context.close()
})

test("a round ends with the game's leaderboard, under buttons that stay where they were", async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: phoneSize, hasTouch: true })).newPage()
  // Focus ends on three misses: three presses with the beam off the mark are a quick round.
  await page.goto('/#play/focus')
  await opened(page, 'Focus')
  // Nothing of a leaderboard before a round is played.
  await expect(page.getByRole('heading', { name: 'Leaderboard' })).toHaveCount(0)
  // On the narrowest phone the bar's name gives way and the game stays the screen's width.
  await page.setViewportSize({ width: 320, height: 568 })
  expect((await page.locator('.game-stage canvas').boundingBox())!.width).toBe(320)
  await page.setViewportSize(phoneSize)
  // This device's best from an earlier day goes up with the round, so the board has a row whatever this round scores.
  await page.evaluate(() => localStorage.setItem('sh.games.best', JSON.stringify({ focus: 77 })))
  await page.getByRole('button', { name: 'Start' }).click()
  const again = page.getByRole('button', { name: 'Play again' })
  for (let i = 0; i < 200 && !(await again.isVisible()); i++) {
    await page.keyboard.press('Space')
    await page.waitForTimeout(250)
  }
  await expect(again).toBeVisible()
  const board = page.locator('.game-board')
  await expect(board.getByRole('heading', { name: 'Leaderboard' })).toBeVisible()
  const mine = board.locator('.rank-row[data-me]')
  await expect(mine).toHaveCount(1)
  await expect(mine).toContainText('You')
  expect(Number((await mine.locator('.rank-count').innerText()).replace(/\D/g, ''))).toBeGreaterThanOrEqual(77)
  // The board is under the buttons, and the card fits the phone's width.
  expect((await board.boundingBox())!.y).toBeGreaterThan((await again.boundingBox())!.y)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('a freelancer is on the leaderboard a round ends with, and can leave it there', async ({ browser, request }) => {
  const run = Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 6).padEnd(6, 'x')
  await push(request, `games-b-${run}`, [
    ['messages.prompt', { on: false }],
    ['person.upsert', { id: `orla-${run}`, name: `Orla${run} Daly`, kind: 'freelancer', email: `orla.${run}@example.com`, phone: '+353 87 555 0144', skills: ['lighting'], dayRateCents: 25000, notes: '' }],
  ])
  const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: { entity: string; id: string; data: { linkToken: string } }[] }
  const link = `/f/${changes.findLast((c) => c.entity === 'person' && c.id === `orla-${run}`)!.data.linkToken}`
  const page = await (await browser.newContext({ viewport: phoneSize, hasTouch: true })).newPage()
  await page.route('**/api/me', (route) => route.fulfill({ status: 401, json: { auth: 'google', error: 'Sign in first.' } }))
  await page.route(/\/api\/sync\/(push|pull)/, (route) => route.fulfill({ status: 401, json: { error: 'Sign in first.' } }))
  const round = async () => {
    const again = page.getByRole('button', { name: 'Play again' })
    await page.getByRole('button', { name: 'Start' }).click()
    for (let i = 0; i < 200 && !(await again.isVisible()); i++) {
      await page.keyboard.press('Space')
      await page.waitForTimeout(250)
    }
    await expect(again).toBeVisible()
  }
  const board = page.locator('.game-board')
  // A link someone passed on, in a browser that has never opened a page of theirs: nobody to put on it, and how to be.
  await page.goto('/#play/focus')
  await opened(page, 'Focus')
  await page.evaluate(() => localStorage.setItem('sh.games.best', JSON.stringify({ focus: 99_000 })))
  await round()
  await expect(board).toContainText("We can't tell who's playing.")
  // Their own page opened once, the same link is them, with the best this phone already had.
  await page.goto(link)
  await expect(page.getByRole('heading', { name: `Hi Orla${run}` })).toBeVisible()
  await page.goto('/#play/focus')
  await opened(page, 'Focus')
  await round()
  const mine = board.locator('.rank-row[data-me]')
  await expect(mine).toContainText(`Orla${run} D.`)
  await expect(mine).toContainText('99,000')
  await board.getByRole('button', { name: 'Leave the leaderboards' }).click()
  await expect(board).toContainText("You've left the leaderboards, so nobody sees your score.")
  await expect(mine).toHaveCount(0)
  await board.getByRole('button', { name: 'Join them again' }).click()
  await expect(mine).toContainText('99,000')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('a freelancer’s own page hides every one of them, and Back returns to their page', async ({ browser, request }) => {
  test.setTimeout(120_000)
  const run = Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 6).padEnd(6, 'x')
  await push(request, `games-f-${run}`, [
    ['messages.prompt', { on: false }],
    ['person.upsert', { id: `niamh-${run}`, name: `Niamh ${run}`, kind: 'freelancer', email: `niamh.${run}@example.com`, phone: '+353 87 555 0143', skills: ['lighting'], dayRateCents: 25000, notes: '' }],
  ])
  const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: { entity: string; id: string; data: { linkToken: string } }[] }
  const link = `/f/${changes.findLast((c) => c.entity === 'person' && c.id === `niamh-${run}`)!.data.linkToken}`
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  const faults: string[] = []
  page.on('pageerror', (e) => faults.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && !/401/.test(m.text())) faults.push(m.text())
  })
  // Sign-in is on, and this phone isn't signed in: the game still plays, and nothing else of the app shows.
  await page.route('**/api/me', (route) => route.fulfill({ status: 401, json: { auth: 'google', error: 'Sign in first.' } }))
  await page.route(/\/api\/sync\/(push|pull)/, (route) => route.fulfill({ status: 401, json: { error: 'Sign in first.' } }))
  await page.goto(link)
  const hello = page.getByRole('heading', { name: 'Hi Niamh' })
  // Four presses are nothing.
  await taps(page, hello, 4)
  await page.waitForTimeout(2600)
  await expect(page).toHaveURL(new RegExp(`${link}$`))
  await taps(page, hello)
  await opened(page, 'Follow spot')
  await expect(page.getByText('You found a hidden game.')).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: 'Areas' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(page.locator('.game')).toHaveAttribute('data-phase', /play/, { timeout: 5000 })
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(new RegExp(`${link}$`))
  // All the rest are on this page too (ADR 0316), each behind something every freelancer's has.
  const heading = (name: string) => page.getByRole('heading', { name, exact: true })
  const by: [string, 'taps' | 'hold', ReturnType<Page['locator']>][] = [
    ['Get to the gig', 'taps', page.getByText('This page is just for you.')],
    ['Focus', 'taps', page.locator('header.top .mark')],
    ['Ring out', 'taps', heading('Offers waiting on you')],
    ['Load-out rush', 'taps', heading('Your bookings')],
    ['Back it in', 'hold', heading('Your bookings')],
    ['Patch it', 'taps', page.getByText('Your calendar feed')],
    ['Night drive', 'taps', heading("Days you can't work")],
    ['Higher or lower', 'taps', heading("Let us see when you're busy")],
    ['Fly the rig', 'taps', heading('Your documents')],
    ['Cable run', 'taps', heading('Help with kit')],
    ['Cable wrap', 'hold', heading('Help with kit')],
    ['Truss span', 'taps', heading('Broken or missing kit')],
    ['Forklift', 'taps', heading('Kit not on the stock list')],
    ['Van pack', 'hold', heading('Kit not on the stock list')],
    ['Hold the mix', 'taps', heading('Your details')],
  ]
  expect(new Set(['Follow spot', ...by.map(([name]) => name)])).toEqual(new Set(GAMES.map((g) => g.name)))
  for (const [name, how, target] of by) {
    await target.scrollIntoViewIfNeeded()
    if (how === 'hold') await hold(page, target)
    else await taps(page, target)
    await opened(page, name)
    await page.getByRole('button', { name: 'Back' }).click()
    await expect(page).toHaveURL(new RegExp(`${link}$`))
  }
  // By the round played above someone who counts has been first (ADR 0320), so Admin › Use names who. This server has no sign-in,
  // so only a freelancer's round counts, here or in another test on it.
  const { first } = (await (await request.get('/api/games/first')).json()) as { first: { name: string; role: string } | null }
  expect(first).toMatchObject({ role: 'freelancer', name: expect.stringMatching(/\S/) })
  const office = await (await browser.newContext({ viewport: phoneSize, deviceScaleFactor: 2 })).newPage()
  await office.goto('/#admin/use')
  await expect(office.getByRole('region', { name: 'First to play a hidden game' })).toContainText(`${first!.name} (freelancer) played `)
  await office.context().close()
  // A part that folds still opens with a press, and the presses that found a game left it shut.
  const mine = page.locator('details#details')
  await expect(mine).not.toHaveAttribute('open', '')
  await heading('Your details').click()
  await expect(mine).toHaveAttribute('open', '')
  // Any other address of the app still asks for the sign-in.
  await page.goto('/#me/trophies')
  await expect(page.locator('.game')).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: 'Areas' })).toHaveCount(0)
  await page.goto(link)
  await expect(hello).toBeVisible()
  expect(faults).toEqual([])
})

test('a round pauses, the sound stays off, and the card at the end waits to be read', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: phoneSize, hasTouch: true })).newPage()
  const game = page.locator('.game')
  await page.goto('/#play/patch')
  await opened(page, 'Patch it')
  await page.getByRole('button', { name: 'Sound' }).click()
  await expect(page.getByRole('button', { name: 'Sound' })).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(game).toHaveAttribute('data-phase', 'play', { timeout: 5000 })
  // Patch it from the keyboard: one of the three channels is the first instrument's.
  for (const key of ['1', '2', '3']) await page.keyboard.press(key)
  expect(Number(await page.getByTestId('game-score').innerText())).toBeGreaterThanOrEqual(10)
  // The button, the key, and the window being left each pause it; Carry on counts back in with the score as it was.
  const score = await page.getByTestId('game-score').innerText()
  for (const pause of [() => page.getByRole('button', { name: 'Pause' }).click(), () => page.keyboard.press('p'), () => page.evaluate(() => void dispatchEvent(new Event('blur')))]) {
    await pause()
    await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible()
    await page.getByRole('button', { name: 'Carry on' }).click()
    await expect(game).toHaveAttribute('data-phase', 'play', { timeout: 5000 })
  }
  await expect(page.getByTestId('game-score')).toHaveText(score)

  // Another game, and the app opened again: still silent.
  await page.goto('/#play/focus')
  await page.reload()
  await opened(page, 'Focus')
  await expect(page.getByRole('button', { name: 'Sound' })).toHaveAttribute('aria-pressed', 'false')

  // The card's Play again, pressed the instant it comes, is the round's last press and not a new round; a moment later it is.
  await page.evaluate(() => {
    new MutationObserver(() => {
      const again = [...document.querySelectorAll<HTMLButtonElement>('.game-sheet button')].find((b) => b.textContent === 'Play again')
      if (!again || document.body.dataset.pressed) return
      document.body.dataset.pressed = 'yes'
      again.click()
    }).observe(document.querySelector('.game')!, { childList: true, subtree: true })
  })
  await page.getByRole('button', { name: 'Start' }).click()
  const again = page.getByRole('button', { name: 'Play again' })
  for (let i = 0; i < 200 && !(await again.isVisible()); i++) {
    await page.keyboard.press('Space')
    await page.waitForTimeout(250)
  }
  await expect(page.locator('body')).toHaveAttribute('data-pressed', 'yes')
  await page.waitForTimeout(500)
  await expect(game).toHaveAttribute('data-phase', 'over')
  await again.click()
  await expect(game).toHaveAttribute('data-phase', /count|play/)
})

test('Get to the gig is raced at a table: opened by one, joined by code or link, started by the host, and placed when the doors open (ADR 0339)', async ({ browser }) => {
  // Proves: the game's own card leads to a table; a code that isn't a table's says so; a second device joins by the link and by a typed
  // code, and only the host is offered Start; a race counts in and runs on both; a reload sits back in the same seat; the doors open
  // (after nine seconds here) on a result both see, with the one who got furthest first; and leaving gives the seat up.
  test.setTimeout(90_000)
  const host = await (await browser.newContext({ viewport: phoneSize })).newPage()
  const guest = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage()
  const faults: string[] = []
  for (const page of [host, guest]) page.on('pageerror', (err) => faults.push(err.message))

  await host.goto('/#play/gig')
  await host.getByRole('link', { name: 'Race others at a table' }).click()
  await host.getByRole('button', { name: 'Open a table' }).click()
  const code = (await host.getByTestId('table-code').textContent())!
  expect(code).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ]{4}$/)
  await expect(host).toHaveURL(new RegExp(`#play/gig/race/${code}$`))
  await expect(host.getByRole('button', { name: 'Start the race' })).toBeDisabled()
  await expect(host.getByText('A race needs two.')).toBeVisible()

  // A code typed short is turned down at the field; one no table has says the table has closed.
  await guest.goto('/#play/gig/race')
  await guest.getByLabel('Or join one with its code').fill('zz')
  await guest.getByRole('button', { name: 'Join' }).click()
  await expect(guest.getByRole('alert')).toContainText('A code is four letters')
  const other = code === 'ZZZZ' ? 'BBBB' : 'ZZZZ'
  await guest.getByLabel('Or join one with its code').fill(other)
  await guest.getByRole('button', { name: 'Join' }).click()
  await expect(guest.getByRole('heading', { name: 'That table has closed' })).toBeVisible()

  // By the link someone passed on.
  await guest.goto(`/#play/gig/race/${code}`)
  await guest.reload()
  await expect(guest.getByTestId('table-code')).toHaveText(code)
  await expect(host.getByRole('listitem').filter({ hasText: 'Player 2' })).toBeVisible()
  await expect(guest.getByText('Waiting for Player 1 to start.')).toBeVisible()
  await expect(guest.getByRole('button', { name: 'Start the race' })).toHaveCount(0)

  // A reload is the same seat, not a third.
  await guest.reload()
  await expect(guest.getByRole('listitem').filter({ hasText: 'Player 2 (you)' })).toBeVisible()
  await expect(host.getByRole('list', { name: 'At the table' }).getByRole('listitem')).toHaveCount(2)

  await host.getByRole('button', { name: 'Start the race' }).click()
  await expect(guest.getByRole('heading', { name: 'Race 1: The pub' })).toBeVisible()
  await expect(host.locator('.game')).toHaveAttribute('data-phase', 'play', { timeout: 10_000 })
  await expect(guest.locator('.game')).toHaveAttribute('data-phase', 'play', { timeout: 10_000 })
  // The guest runs for the first gap; the host stands still.
  await guest.keyboard.down('ArrowRight')
  await guest.waitForTimeout(700)
  await guest.keyboard.up('ArrowRight')

  await expect(guest.getByRole('heading', { name: 'You won' })).toBeVisible({ timeout: 20_000 })
  await expect(host.getByRole('heading', { name: 'You came 2nd' })).toBeVisible()
  await expect(host.getByRole('list', { name: 'How the race finished' }).getByRole('listitem').first()).toContainText('Player 2')
  await expect(host.getByRole('listitem').filter({ hasText: 'Player 2' }).filter({ hasText: '1 win' })).toBeVisible()
  await expect(host.getByRole('button', { name: 'Next race' })).toBeEnabled()

  await guest.getByRole('button', { name: 'Leave the table' }).click()
  await expect(guest).toHaveURL(/#play\/gig$/)
  await expect(host.getByRole('list', { name: 'At the table' }).getByRole('listitem')).toHaveCount(1)
  await expect(host.getByRole('button', { name: 'Next race' })).toBeDisabled()
  expect(faults).toEqual([])
})
