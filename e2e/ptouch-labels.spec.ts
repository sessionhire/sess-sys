import { expect, test } from '@playwright/test'

/**
 * Heat-shrink labels on a Brother P-touch (ADR 0277), in a browser: a
 * product's Cable labels tab shows the label as the printer's dots for the
 * tube picked, remembers the tube, and says it prints from the phone app,
 * since a page can't reach the printer over Bluetooth. Printing itself goes
 * through the apps and is checked on the encoder (shared/test/ptouch.test.ts).
 */

const phoneSize = { width: 390, height: 844 }
const tag = () => Math.random().toString(36).slice(2, 8).toUpperCase()

test('the heat-shrink card shows the label for the tube picked and says it prints from the app', async ({ browser }) => {
  const name = `Mains lead 5 m ${tag()}`
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.getByRole('button', { name: 'New product' }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
  await form.getByLabel('Name').fill(name)
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()

  await page.getByRole('tab', { name: 'Cable labels' }).click()
  const card = page.getByRole('region', { name: 'Heat-shrink labels' })
  const tube = card.getByLabel('Tube or tape in the printer')
  await expect(tube).toHaveValue('hs2-8.8')
  const label = card.getByRole('img', { name: /^The label as it prints, \d+ mm long$/ })
  await expect(label).toBeVisible()
  // The 8.8 mm tube is 62 dots across, 48 of them printed; the label's length, colour, code and bars run along it.
  const small = await label.evaluate((c: HTMLCanvasElement) => ({ w: c.width, h: c.height }))
  expect(small.h).toBe(62)
  expect(small.w).toBeGreaterThan(200)
  await expect(card.getByText('Prints from the Session Hire app on an iPhone or Android phone')).toBeVisible()
  await expect(card.getByRole('button', { name: /^Print/ })).toHaveCount(0)

  // A wider tube draws more dots across, and is remembered for next time.
  await tube.selectOption('hs2-17.7')
  await expect.poll(() => label.evaluate((c: HTMLCanvasElement) => c.height)).toBe(126)
  await page.reload()
  await page.getByRole('tab', { name: 'Cable labels' }).click()
  await expect(page.getByRole('region', { name: 'Heat-shrink labels' }).getByLabel('Tube or tape in the printer')).toHaveValue('hs2-17.7')
})
