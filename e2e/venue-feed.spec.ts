import { expect, test } from './test.js'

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
  await card.getByLabel('Let it save corrections').check()
  await card.getByRole('button', { name: 'Make a link' }).click()
  const address = await card.getByLabel('The link for Pixel Map Maker').inputValue()
  expect(new URL(address).pathname).toMatch(/^\/venue-feed\/[\w-]{32}$/)
  await expect(card.getByRole('listitem')).toContainText('Not used yet. Can save corrections.')
  // The next one only reads, unless it's asked for again.
  await expect(card.getByLabel('Let it save corrections')).not.toBeChecked()

  // Another site: the same server by another name is another origin to the browser, so only its CORS answer lets it read.
  const other = await context.newPage()
  await other.goto(new URL('/api/health', page.url().replace('localhost', '127.0.0.1')).href)
  const read = () =>
    other.evaluate(async (url) => {
      const res = await fetch(url, { credentials: 'omit' })
      return { status: res.status, body: (await res.json()) as { format?: string; error?: string } }
    }, address)
  expect(await read()).toMatchObject({ status: 200, body: { format: 'letissier/venue-feed', canSave: true } })
  // A correction gets past the browser's own question first, to an answer in words.
  const saving = await other.evaluate(async (url) => {
    const res = await fetch(`${url}/not-a-plan`, { method: 'POST', credentials: 'omit', headers: { 'content-type': 'application/json' }, body: '{}' })
    return { status: res.status, body: await res.text() }
  }, address)
  expect(saving).toMatchObject({ status: 400, body: expect.stringContaining('nothing was saved') })

  await page.reload()
  await expect(card.getByRole('listitem')).toContainText('Last used')
  await expect(card.getByLabel('The link for Pixel Map Maker')).toHaveCount(0)
  // Turning a link off takes it from whoever reads it: drawn as a loss, and its yes too (ADR 0239, 0381).
  await expect(card.getByRole('button', { name: 'Turn off Pixel Map Maker' })).toHaveClass(/\bdanger\b/)
  await card.getByRole('button', { name: 'Turn off Pixel Map Maker' }).click()
  await expect(card.getByRole('button', { name: 'Turn it off' })).toHaveClass(/\bdanger\b/)
  await card.getByRole('button', { name: 'Turn it off' }).click()
  await expect(card.getByRole('listitem')).toHaveCount(0)
  expect(await read()).toMatchObject({ status: 404, body: { error: expect.stringContaining('turned off') } })
})
