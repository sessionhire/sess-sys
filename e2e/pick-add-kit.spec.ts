import { expect, test } from '@playwright/test'

/**
 * Kit added at the pick list reaches the office (Colly, 3 December 2026): the quote the client said yes to lists it as new
 * on the job, added at the pick list and why, and the office puts it on with Amend quote or leaves it off. Uses the made-up
 * data (ADR 0019), so it starts fresh before and after.
 */

const phoneSize = { width: 390, height: 844 }
const fresh = { data: { confirm: 'delete everything' } }

test('kit added at the pick list is on the quote for the office to charge or leave off', async ({ browser, request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.goto('/#jobs')
  await page.locator('.job-row', { hasText: 'Harbour Lights Festival' }).click()
  await page.getByRole('tab', { name: /^Kit/ }).click()
  await page.getByRole('region', { name: 'Kit' }).getByRole('link', { name: 'Pick list' }).click()

  await page.getByRole('button', { name: 'Add kit', exact: true }).click()
  const add = page.getByRole('form', { name: 'Add kit' })
  await add.getByLabel('Product').fill('XLR 10 m')
  await add.getByRole('option', { name: /XLR 10 m/ }).first().click()
  await add.getByLabel('How many').fill('4')
  await add.getByLabel('Why').fill('spares for the second stage')
  await add.getByRole('button', { name: 'Add to kit' }).click()
  // A line of its own, so the XLRs already on the kit read 64 to go out.
  await expect(add.locator('.added')).toHaveText('Added 4 × XLR 10 m for the whole job. Scan or count them out on the list.')
  await expect(page.locator('article.pick-row', { hasText: 'XLR 10 m' }).locator('.count')).toHaveText('0 of 64 out')

  await page.goBack()
  await page.getByRole('tab', { name: /^Quote/ }).click()
  const since = page.getByRole('region', { name: 'The job has changed since the quote went' })
  const item = since.getByRole('listitem').filter({ hasText: 'added at the pick list: spares for the second stage' })
  await expect(item).toContainText('New on the job: 4 × XLR 10 m')
  await item.getByRole('button', { name: 'Leave it off the quote' }).click()
  await expect(since.getByRole('listitem').filter({ hasText: 'added at the pick list' })).toHaveCount(0)

  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})
