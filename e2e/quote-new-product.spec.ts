import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * A new product made from a quote (Colly, 30 November 2026), in a sheet over it as a line's product page opens: Add kit ends
 * with New product…, which opens Stock's New product form named from what found nothing. Once added it's in the stock list,
 * on the price list at the price given, and on the quote as a kit line of as many as were typed first, Add kit still open.
 */

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

async function setUp(request: APIRequestContext) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
  const mutations: [string, Record<string, unknown>][] = [
    ['model.create', { id: `mic-${id}`, name: `Shure SM58 ${id}`, department: 'audio', category: 'Microphones', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }],
    ['project.create', { id: `job-${id}`, name: `New product ${id}`, clientId: null, venueId: null, status: 'enquiry', notes: '' }],
    ['phase.add', { id: `ph-${id}`, projectId: `job-${id}`, name: 'Show', start: day(30), end: day(30), venueId: null, notes: '' }],
    [
      'quote.save',
      {
        id: `q-${id}`,
        projectId: `job-${id}`,
        lines: [{ id: `l1-${id}`, kind: 'kit', what: `Shure SM58 ${id}`, ref: null, group: 'Audio', qty: 4, days: 1, unitCents: 1_000, vat: '23', per: 'day', modelId: `mic-${id}` }],
        discountPct: 0,
        notes: '',
      },
    ],
  ]
  const res = await request.post('/api/sync/push', {
    data: { clientId: `newp-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `newp-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
  return id
}

for (const [where, width] of [
  ['phone', 390],
  ['desk', 1280],
] as const) {
  test(`on a ${where} a new product is made from Add kit and goes on the quote`, async ({ browser, request }) => {
    const id = await setUp(request)
    const page = await (await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage()
    await page.goto(`/#jobs/job-${id}/quote`)
    await expect(page.locator('.conn')).toHaveText('Up to date')
    const draft = page.getByRole('form', { name: 'Version 1, a draft' })

    // The one at the foot of the lines: a desk's strip has an Add kit too (ADR 0263), which opens the same way in.
    await draft.getByRole('group', { name: 'Add to the quote' }).getByRole('button', { name: 'Add kit' }).click()
    const picker = draft.getByRole('combobox', { name: 'Kit to add' })
    const name = `Hazer ${id}`
    await picker.fill(`2 ${name}`)
    await expect(draft.getByText(`Nothing in the stock list has “${name}” in it`)).toBeVisible()
    if (process.env.SHOTS) await page.screenshot({ path: `/mnt/project-files/new-product-from-quote/1-nothing-found-${where}.png` })
    await draft.getByRole('option', { name: 'New product…' }).click()

    const sheet = page.getByRole('dialog', { name: 'New product' })
    await expect(sheet).toBeVisible()
    await expect(sheet.getByLabel('Name')).toHaveValue(name)
    await expect.poll(async () => Math.round((await sheet.boundingBox())!.x + (await sheet.boundingBox())!.width)).toBe(width)
    // The quote's address stays: it's over the quote, not a page of its own.
    expect(new URL(page.url()).hash).toBe(`#jobs/job-${id}/quote`)

    // Close puts nothing in.
    await sheet.getByRole('button', { name: 'Close' }).click()
    await expect(sheet).toHaveCount(0)
    await expect(draft.locator('[aria-label^="Line 2:"]')).toHaveCount(0)

    await picker.fill(`2 ${name}`)
    await draft.getByRole('option', { name: 'New product…' }).click()
    await expect.poll(async () => Math.round((await sheet.boundingBox())!.x + (await sheet.boundingBox())!.width)).toBe(width)
    await sheet.getByLabel('Department').selectOption('lighting')
    if (process.env.SHOTS) {
      await page.waitForTimeout(600)
      await page.screenshot({ path: `/mnt/project-files/new-product-from-quote/2-sheet-${where}.png` })
    }
    await sheet.getByLabel(/Hire price a day/).fill('45')
    if (process.env.SHOTS) await page.screenshot({ path: `/mnt/project-files/new-product-from-quote/2b-sheet-price-${where}.png` })
    await sheet.getByRole('button', { name: 'Add product to the quote' }).click()
    await expect(sheet).toHaveCount(0)

    // On the quote, two of it at the price given, under its department; Add kit open for the next.
    const row = draft.locator(`.quote-line-shut:has([aria-label="Line 2: ${name}, change it"])`)
    await expect(row).toBeVisible()
    await expect(draft.getByLabel('Line 2: how many', { exact: true })).toHaveValue('2')
    await expect(draft.getByLabel('Line 2: price, a day', { exact: true })).toHaveValue('45')
    await expect(draft.getByText('Lighting', { exact: true }).first()).toBeVisible()
    await expect(picker).toBeVisible()
    if (process.env.SHOTS) await page.screenshot({ path: `/mnt/project-files/new-product-from-quote/3-on-the-quote-${where}.png` })

    // And in the stock list.
    await page.goto('/#stock')
    await page.getByRole('searchbox', { name: 'Find' }).fill(name)
    await expect(page.getByRole('link', { name }).first()).toBeVisible()
  })
}
