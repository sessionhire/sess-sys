import { expect, test, type APIRequestContext, type Page } from './test.js'

/**
 * Back closes what is open over the page before it leaves the page (ADR 0379; audit of 1 January 2027, finding 24): the
 * search, a line's product page, the LED screen builder with sizes typed in. Back after that leaves the page in one press,
 * whichever way the sheet was closed, and a page moved on to from inside a sheet comes back to the page the sheet was over.
 */

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const hash = (page: Page) => new URL(page.url()).hash

async function setUp(request: APIRequestContext) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
  const mutations: [string, Record<string, unknown>][] = [
    [
      'model.create',
      { id: `mic-${id}`, name: `Beyer M88 ${id}`, department: 'audio', category: 'Microphones', tracking: 'bulk', isCase: false, valueCents: null, notes: '' },
    ],
    ['project.create', { id: `job-${id}`, name: `Back ${id}`, clientId: null, venueId: null, status: 'enquiry', notes: '' }],
    ['phase.add', { id: `ph-${id}`, projectId: `job-${id}`, name: 'Show', start: day(40), end: day(40), venueId: null, notes: '' }],
    [
      'quote.save',
      {
        id: `q-${id}`,
        projectId: `job-${id}`,
        lines: [
          {
            id: `l1-${id}`,
            kind: 'kit',
            what: `Beyer M88 ${id}`,
            ref: null,
            group: 'Audio',
            qty: 2,
            days: 1,
            unitCents: 1_200,
            vat: '23',
            per: 'day',
            modelId: `mic-${id}`,
          },
        ],
        discountPct: 0,
        notes: '',
      },
    ],
  ]
  const res = await request.post('/api/sync/push', {
    data: {
      clientId: `back-${id}`,
      mutations: mutations.map(([name, args], i) => ({ id: `back-${id}-${i}`, name, args, createdAt: new Date().toISOString() })),
    },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
  return id
}

/** Once a step back or forward of the app's own has landed, and nothing more is on its way. */
const settled = (page: Page) => page.waitForTimeout(150)

test('Back closes the search and leaves the page where it was, and the next Back leaves the page', async ({ browser }) => {
  const page = await (await browser.newContext(phone)).newPage()
  await page.goto('/#home')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.goto('/#stock')
  await expect(page.getByRole('heading', { level: 1, name: 'Catalogue' })).toBeVisible()

  await page.getByRole('button', { name: 'Search', exact: true }).click()
  const palette = page.getByRole('dialog', { name: 'Search' })
  await expect(palette).toBeVisible()
  await palette.getByLabel('Search everything').fill('anything')
  await page.goBack()
  await expect(palette).toHaveCount(0)
  expect(hash(page)).toBe('#stock')
  await expect(page.getByRole('heading', { level: 1, name: 'Catalogue' })).toBeVisible()
  // One press more leaves the page, as it did before there was a search over it.
  await page.goBack()
  await expect(page).toHaveURL(/#home$/)

  // Closed its own way, it leaves nothing behind: Back is still one press.
  await page.goto('/#stock')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(palette).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(palette).toHaveCount(0)
  await settled(page)
  await page.goBack()
  await expect(page).toHaveURL(/#home$/)
})

test('a place gone to from the search comes back to the page the search was over, and goes forward to it again', async ({ browser }) => {
  const page = await (await browser.newContext(phone)).newPage()
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  const palette = page.getByRole('dialog', { name: 'Search' })
  await palette.getByRole('group', { name: 'Go to' }).getByRole('option', { name: /Jobs/ }).click()
  await expect(page).toHaveURL(/#jobs$/)
  await expect(palette).toHaveCount(0)

  await page.goBack()
  await settled(page)
  expect(hash(page)).toBe('#stock')
  await expect(palette).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1, name: 'Catalogue' })).toBeVisible()
  // The search's own step isn't stopped on going forward either.
  await page.goForward()
  await settled(page)
  expect(hash(page)).toBe('#jobs')
  await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible()
})

test('Back closes the LED screen builder and keeps the quote and the sizes typed', async ({ browser, request }) => {
  const id = await setUp(request)
  const page = await (await browser.newContext(phone)).newPage()
  await page.goto('/#jobs')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.goto(`/#jobs/job-${id}/quote`)
  const draft = page.getByRole('form', { name: 'Version 1, a draft' })
  await draft.getByRole('button', { name: 'More to add…' }).click()
  await draft.getByRole('button', { name: 'Add LED screen' }).click()
  const sheet = page.getByRole('dialog', { name: 'Add an LED screen' })
  const form = sheet.getByRole('form', { name: 'Add an LED screen' })
  await form.getByLabel('Width, m', { exact: true }).fill('6')
  await form.getByLabel('Height, m', { exact: true }).fill('3.5')

  await page.goBack()
  await expect(sheet).toHaveCount(0)
  expect(hash(page)).toBe(`#jobs/job-${id}/quote`)
  await expect(draft).toBeVisible()
  // Opened again, it is as it was left.
  await draft.getByRole('button', { name: 'Add LED screen' }).click()
  await expect(form.getByText('Opened as you left it.')).toBeVisible()
  await expect(form.getByLabel('Width, m', { exact: true })).toHaveValue('6')
  await expect(form.getByLabel('Height, m', { exact: true })).toHaveValue('3.5')

  // Its Close, then Back: out of the quote in one press.
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(sheet).toHaveCount(0)
  await settled(page)
  await page.goBack()
  await expect(page).toHaveURL(/#jobs$/)

  // And the sizes are still there after the quote was left and the page loaded again (ADR 0380).
  await page.goto(`/#jobs/job-${id}/quote`)
  await page.reload()
  await draft.getByRole('button', { name: 'More to add…' }).click()
  await draft.getByRole('button', { name: 'Add LED screen' }).click()
  await expect(form.getByText('Opened as you left it.')).toBeVisible()
  await expect(form.getByLabel('Width, m', { exact: true })).toHaveValue('6')
  await form.getByRole('button', { name: 'Start again' }).click()
  await expect(form.getByLabel('Width, m', { exact: true })).toHaveValue('')
  expect(await page.evaluate(() => localStorage.getItem('sh.typed'))).toBeNull()
})

test('Back closes a line’s product page, and its Full page comes back to the quote in one press', async ({ browser, request }) => {
  const id = await setUp(request)
  const page = await (await browser.newContext(phone)).newPage()
  await page.goto(`/#jobs/job-${id}/quote`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const draft = page.getByRole('form', { name: 'Version 1, a draft' })
  await draft.getByRole('button', { name: `Line 1: Beyer M88 ${id}, change it` }).click()
  const opener = draft.getByRole('button', { name: 'Line 1: open its product page' })
  await opener.click()
  const sheet = page.getByRole('dialog', { name: `Beyer M88 ${id}` })
  await expect(sheet).toBeVisible()
  await page.goBack()
  await expect(sheet).toHaveCount(0)
  expect(hash(page)).toBe(`#jobs/job-${id}/quote`)
  // The line is still open, and focus is back on what opened the sheet, as Escape leaves it.
  await expect(draft.getByLabel('Line 1: charged')).toBeVisible()
  await expect(opener).toBeFocused()

  await opener.click()
  await sheet.getByRole('link', { name: 'Full page' }).click()
  await expect(page).toHaveURL(new RegExp(`#stock/product/mic-${id}`))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.goBack()
  await settled(page)
  expect(hash(page)).toBe(`#jobs/job-${id}/quote`)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(draft).toBeVisible()
})

test('a reload with a sheet up opens the page without it, and Back leaves the page in one press', async ({ browser }) => {
  const page = await (await browser.newContext(phone)).newPage()
  await page.goto('/#home')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.goto('/#stock')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Search' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Catalogue' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await settled(page)
  await page.goBack()
  await expect(page).toHaveURL(/#home$/)
})

test('a move to another address that gets in as a closed sheet’s step is taken away still arrives', async ({ browser }) => {
  const page = await (await browser.newContext(phone)).newPage()
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  const palette = page.getByRole('dialog', { name: 'Search' })
  await expect(palette).toBeVisible()
  // The app's own step back, and a move made in the same breath, before it has landed.
  await page.evaluate(() => {
    const back = history.back.bind(history)
    history.back = () => {
      history.back = back
      back()
      location.hash = '#jobs'
    }
  })
  await page.keyboard.press('Escape')
  await expect(palette).toHaveCount(0)
  await expect(page).toHaveURL(/#jobs$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible()
  await settled(page)
  expect(hash(page)).toBe('#jobs')
  await page.goBack()
  await settled(page)
  expect(hash(page)).toBe('#stock')
})

test('with one thing open over another, Back closes the top one, then the one under it, then leaves the page', async ({ browser }) => {
  const page = await (await browser.newContext(phone)).newPage()
  await page.goto('/#home')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.goto('/#stock')
  await expect(page.getByRole('heading', { level: 1, name: 'Catalogue' })).toBeVisible()
  // Any dialog opened over the page is answered for, with nothing of its own: two made here stand for a sheet and a photo over it.
  const make = (name: string) =>
    page.evaluate((name) => {
      const d = document.createElement('dialog')
      d.setAttribute('aria-label', name)
      d.textContent = name
      document.body.append(d)
      d.showModal()
    }, name)
  const shutByItself = (name: string) => page.evaluate((name) => document.querySelector<HTMLDialogElement>(`dialog[aria-label="${name}"][open]`)!.close(), name)
  const under = page.getByRole('dialog', { name: 'Under' })
  const over = page.getByRole('dialog', { name: 'Over' })
  await make('Under')
  await make('Over')
  await expect(over).toBeVisible()
  await page.goBack()
  await expect(over).toBeHidden()
  await expect(under).toBeVisible()
  await page.goBack()
  await expect(under).toBeHidden()
  expect(hash(page)).toBe('#stock')
  await page.goBack()
  await expect(page).toHaveURL(/#home$/)

  // Both closed their own way, the top one first: nothing is left behind, and Back leaves the page.
  await page.goto('/#stock')
  await make('Under')
  await make('Over')
  await shutByItself('Over')
  await settled(page)
  await expect(under).toBeVisible()
  await shutByItself('Under')
  await settled(page)
  await page.goBack()
  await expect(page).toHaveURL(/#home$/)

  // One shut as the next opens (a sheet that hands over to another): the second takes the first's place, and Back closes it.
  await page.goto('/#stock')
  await make('Under')
  await page.evaluate(() => {
    document.querySelector<HTMLDialogElement>('dialog[aria-label="Under"][open]')!.close()
    const d = document.createElement('dialog')
    d.setAttribute('aria-label', 'Next')
    document.body.append(d)
    d.showModal()
  })
  const next = page.getByRole('dialog', { name: 'Next' })
  await settled(page)
  await expect(next).toBeVisible()
  await page.goBack()
  await expect(next).toBeHidden()
  expect(hash(page)).toBe('#stock')
  await page.goBack()
  await expect(page).toHaveURL(/#home$/)

  // Taken off the page while still open, as a screen taken down with its sheet up: its step goes with it.
  await page.goto('/#stock')
  await make('Under')
  await page.evaluate(() => document.querySelector('dialog[aria-label="Under"][open]')!.remove())
  await settled(page)
  await page.goBack()
  await expect(page).toHaveURL(/#home$/)
})
