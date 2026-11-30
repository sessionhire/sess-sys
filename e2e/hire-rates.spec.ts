import { expect, test } from '@playwright/test'

/**
 * A product's hire price on its page, for the office (ADR 0222; Colly, 30 November 2026): only the day price is set,
 * and the week (3 days) and month (8 days) are worked out from it, as a quote charges them.
 */

const phoneSize = { width: 390, height: 844 }

test("a product's page shows its day, week and month, worked out from the day price", async ({ browser, request }) => {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
  const mutations: [string, Record<string, unknown>][] = [
    ['model.create', { id: `y10p-${id}`, name: `d&b Y10P ${id}`, department: 'audio', category: 'Speakers', tracking: 'bulk', isCase: false, valueCents: 250_000, notes: '' }],
    ['model.create', { id: `xlr-${id}`, name: `XLR 10 m ${id}`, department: 'audio', category: 'Cables', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }],
    ['price.product', { modelId: `y10p-${id}`, dayCents: 4_500 }],
  ]
  const res = await request.post('/api/sync/push', {
    data: { clientId: `rates-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `rates-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string }[] }
  expect(results.map((r) => r.status)).toEqual(mutations.map(() => 'applied'))

  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.goto(`/#stock/product/y10p-${id}`)
  const details = page.getByRole('region', { name: 'Details' })
  await expect(details).toContainText('To hire')
  await expect(details).toContainText('€45.00 a day · €135.00 a week · €360.00 a month')
  await expect(details).toContainText('a week is charged as 3 days, a month as 8')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  if (process.env.SHOTS) await details.screenshot({ path: 'docs/screens/hire-rates-phone.png' })

  // One with no price yet says so, and goes to the price list.
  await page.goto(`/#stock/product/xlr-${id}`)
  await expect(details.getByRole('link', { name: 'Price it' })).toHaveAttribute('href', '#jobs/money/prices')
  await page.close()
})
