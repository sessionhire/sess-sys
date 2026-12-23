import { expect, test } from '@playwright/test'

/**
 * The venue feed (ADR 0314) from Admin: a director makes a private link,
 * is shown it once, and another site's page reads the list with it until
 * it's turned off.
 */
test('a link for another app is made, shown once, works from another site and can be turned off', async ({ page, context }) => {
  // Proves: the card makes a link and shows its address once; a page on another address reads it; turned off, it's refused in words.
  await page.goto('/#admin/connections')
  const card = page.getByRole('region', { name: 'Venues in other apps' })
  await card.getByRole('button', { name: 'Make a link' }).click()
  await expect(card.getByRole('alert')).toContainText('Say where the link will be used')
  await card.getByLabel('Where will it be used?').fill('Pixel Map Maker')
  await card.getByRole('button', { name: 'Make a link' }).click()
  const address = await card.getByLabel('The link for Pixel Map Maker').inputValue()
  expect(new URL(address).pathname).toMatch(/^\/venue-feed\/[\w-]{32}$/)
  await expect(card.getByRole('listitem')).toContainText('Not used yet')

  // Another site: the same server by another name is another origin to the browser, so only its CORS answer lets it read.
  const other = await context.newPage()
  await other.goto(new URL('/api/health', page.url().replace('localhost', '127.0.0.1')).href)
  const read = () =>
    other.evaluate(async (url) => {
      const res = await fetch(url, { credentials: 'omit' })
      return { status: res.status, body: (await res.json()) as { format?: string; error?: string } }
    }, address)
  expect(await read()).toMatchObject({ status: 200, body: { format: 'letissier/venue-feed' } })

  await page.reload()
  await expect(card.getByRole('listitem')).toContainText('Last used')
  await expect(card.getByLabel('The link for Pixel Map Maker')).toHaveCount(0)
  await card.getByRole('button', { name: 'Turn off Pixel Map Maker' }).click()
  await card.getByRole('button', { name: 'Turn it off' }).click()
  await expect(card.getByRole('listitem')).toHaveCount(0)
  expect(await read()).toMatchObject({ status: 404, body: { error: expect.stringContaining('turned off') } })
})
