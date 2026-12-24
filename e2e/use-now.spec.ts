import { expect, test } from '@playwright/test'

/** Admin › Use starts with who's in the app now (ADR 0318): it follows another device from screen to screen, and lets it go. */
test('who is in the app now follows a second device, and lets it go when it closes', async ({ page, browser }) => {
  await page.goto('/#admin/use')
  const now = page.getByRole('region', { name: 'In the app now' })
  await expect(now.getByText('Admin › Use')).toBeVisible()

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const other = await context.newPage()
  await other.goto('/#stock/racks')
  // It reads again by itself, every five seconds.
  await expect(now.getByText(/Stock › Racks\s+phone · opened just now/)).toBeVisible({ timeout: 15_000 })
  await other.goto('/#crew')
  await expect(now.getByText(/^Crew\s+phone/)).toBeVisible({ timeout: 15_000 })
  await expect(now.getByText('Stock › Racks')).toHaveCount(0)
  await context.close()
  await expect(now.getByText(/^Crew\s+phone/)).toHaveCount(0, { timeout: 15_000 })
})
