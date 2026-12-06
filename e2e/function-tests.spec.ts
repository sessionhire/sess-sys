import { expect, test, type Page } from '@playwright/test'

/**
 * Function tests end to end (ADR 0243), at phone size: a desk product is set to need a function test every 6 months, with
 * two items. One fails its function test on its page, with a note: it can't go out, and no certificate is asked for. The
 * other passes on the Testing page, by scanning with Function test chosen. The test server is shared with the other
 * browser tests, so names are this run's own and numbers are read off the screen.
 */

const phoneSize = { width: 390, height: 844 }
const tag = () => Math.random().toString(36).slice(2, 8)
const part = (page: Page, heading: string) => page.locator('form').filter({ has: page.getByRole('heading', { name: heading, exact: true }) })
const date = /\d{1,2} \w{3,4} \d{4}/.source
/** Screenshots for the pull request, when a folder is given. */
const shot = (name: string) => (process.env.SHOTS_DIR ? { path: `${process.env.SHOTS_DIR}/${name}.png` } : undefined)

test('a function test falls due as its product says, and kit that fails one can’t go out', async ({ browser }) => {
  const id = tag()
  const desk = `Allen & Heath SQ-5 ${id}`
  const context = await browser.newContext({ viewport: phoneSize })
  const page = await context.newPage()
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')

  await page.getByRole('button', { name: 'New product' }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
  await form.getByLabel('Name').fill(desk)
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByRole('heading', { level: 1, name: desk })).toBeVisible()
  const add = part(page, 'Add an item')
  const desks: string[] = []
  for (let i = 0; i < 2; i++) {
    await add.getByLabel("Where it's kept").fill(`Bay F ${id}`)
    await add.getByRole('button', { name: 'Add item' }).click()
    if (i === 0) await page.getByRole('button', { name: 'Make the place' }).click()
    if (desks.length) await expect(add.locator('.added')).not.toHaveText(`Added ${desks.at(-1)}.`)
    await expect(add.locator('.added')).toHaveText(/^Added (?:SH-\d{6}|\d{4}-\d{3})\.$/, { timeout: 20_000 })
    desks.push((await add.locator('.added').textContent())!.slice(6, -1))
  }

  // It needs a function test every 6 months.
  await page.getByRole('tab', { name: /^Details/ }).click()
  await page.getByRole('button', { name: 'Change details' }).click()
  await page.getByLabel('Function test every, in months').fill('6')
  await page.screenshot({ ...shot('1-product-months'), fullPage: false })
  await page.getByRole('button', { name: 'Save product' }).click()
  await expect(page.locator('.facts')).toContainText('TestingFunction test every 6 months')

  // The first fails, with what's wrong.
  await page.getByRole('tab', { name: /^Items/ }).click()
  await page.getByRole('link', { name: desks[0] }).click()
  await page.getByRole('tab', { name: 'Tests and certificates' }).click()
  const card = page.getByRole('region', { name: 'Inspections' })
  await expect(card.locator('.due')).toContainText('Function test not recorded yet')
  await card.getByRole('button', { name: 'Record a test' }).click()
  const record = page.getByRole('form', { name: `Record a test of ${desks[0]}` })
  await record.getByLabel('By', { exact: true }).fill('Aoife')
  await record.getByRole('radio', { name: 'Failed' }).check()
  await expect(record.getByLabel('Note')).toHaveAttribute('placeholder', 'e.g. Left channel crackles')
  await record.getByLabel('Note').fill('Fader 3 dead')
  await record.getByRole('button', { name: 'Record function test: failed' }).click()
  await expect(record).toHaveCount(0)
  await expect(card.locator('.due')).toHaveText(new RegExp(`^Function test failed on ${date}Can't go out until it passes\\.$`))
  await expect(card.locator('.inspection')).toContainText('Function test: failed')
  await expect(card.locator('.inspection')).toContainText('Aoife · Fader 3 dead')
  // Our own check: no certificate to add.
  await expect(card.getByRole('button', { name: /Add the certificate/ })).toHaveCount(0)
  await page.screenshot({ ...shot('2-item-failed'), fullPage: false })

  // The other passes on the Testing page.
  await page.goto('/#stock/testing')
  await expect(page.getByRole('heading', { level: 2, name: 'Test a batch' })).toBeVisible()
  await page.getByRole('group', { name: 'Which test' }).getByRole('button', { name: 'Function test' }).click()
  await page.getByRole('textbox', { name: "Who's testing" }).fill('Aoife')
  await page.getByLabel('Number or serial').fill(desks[1]!)
  await page.getByLabel('Number or serial').press('Enter')
  const said = page.getByRole('status', { name: 'Last scan' })
  await expect(said).toHaveText(new RegExp(`^${desks[1]} ${desk}: passed, next due ${date}\\.$`), { timeout: 8000 })
  await page.screenshot({ ...shot('3-testing-page'), fullPage: false })
  // No round certificate offered for a function test.
  await expect(page.getByText(/Add the .* for/)).toHaveCount(0)
  await context.close()
})
