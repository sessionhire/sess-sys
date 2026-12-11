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

test('several cables go in one heat-shrink run, two labels each, and tape can be a flag', async ({ browser }) => {
  const id = tag()
  const names = [`XLR ${id} 5 m`, `XLR ${id} 10 m`]
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  for (const name of names) {
    await page.goto('/#stock')
    await page.getByRole('button', { name: 'New product' }).click()
    const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
    await form.getByLabel('Name').fill(name)
    await form.getByRole('button', { name: 'Add product' }).click()
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  }

  await page.goto('/#stock/labels')
  const run = page.getByRole('region', { name: 'Heat-shrink labels for several cables' })
  await run.getByLabel('Find a cable').fill(`XLR ${id}`)
  const found = run.getByRole('list', { name: 'Found' })
  await expect(found.getByRole('listitem')).toHaveCount(2)
  await found.getByRole('button', { name: /^Add / }).first().click()
  await run.getByLabel('Find a cable').fill(`XLR ${id}`)
  await found.getByRole('button', { name: /^Add / }).first().click()
  const chosen = run.getByRole('list', { name: 'In the run' })
  await expect(chosen.getByRole('listitem')).toHaveCount(2)
  await expect(chosen.getByRole('img', { name: /label as it prints/ })).toHaveCount(2)
  await expect(run.getByText('4 labels for 2 cables.')).toBeVisible()

  // Three for the first, then the second taken out.
  await chosen.getByRole('spinbutton').first().fill('3')
  await expect(run.getByText('5 labels for 2 cables.')).toBeVisible()
  await chosen
    .getByRole('button', { name: /^Remove / })
    .last()
    .click()
  await expect(run.getByText('3 labels for 1 cable.')).toBeVisible()
  await expect(run.getByText('Prints from the Session Hire app')).toBeVisible()

  // On tape, a flag: the label twice with the round between, so more than twice as long.
  const one = chosen.getByRole('img', { name: /label as it prints/ })
  await run.getByLabel('Tube or tape in the printer').selectOption('tze-12')
  const straight = await one.evaluate((c: HTMLCanvasElement) => c.width)
  await run.getByLabel('A flag round the cable').check()
  await expect.poll(() => one.evaluate((c: HTMLCanvasElement) => c.width)).toBeGreaterThan(straight * 2)
  await expect(run.getByLabel('A flag round the cable')).toBeVisible()
  await run.getByLabel('Tube or tape in the printer').selectOption('hs2-8.8')
  await expect(run.getByLabel('A flag round the cable')).toHaveCount(0)
})
