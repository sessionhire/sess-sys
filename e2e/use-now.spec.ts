import { expect, test } from '@playwright/test'

/**
 * Admin › Use starts with who's in the app now (ADR 0318): it follows another device from screen to screen, and lets it go.
 * Pages other tests left open are in the app too, so each step is one row more or one fewer than there were.
 */
test('who is in the app now follows a second device, and lets it go when it closes', async ({ page, browser }) => {
  await page.goto('/#admin/use')
  const now = page.getByRole('region', { name: 'In the app now' })
  const rows = (words: RegExp) => now.getByRole('listitem').filter({ hasText: words })
  const [racks, crew] = [rows(/Stock › Racks\s+phone/), rows(/Not signed in\s*Crew\s+phone/)]
  // This page is in the app as well, and says so within a moment of opening.
  await expect(rows(/Admin › Use\s+desk · opened just now/)).not.toHaveCount(0)
  const [racksBefore, crewBefore] = [await racks.count(), await crew.count()]

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const other = await context.newPage()
  await other.goto('/#stock/racks')
  // It reads again by itself, every five seconds.
  await expect(racks).toHaveCount(racksBefore + 1, { timeout: 15_000 })
  await other.goto('/#crew')
  await expect(crew).toHaveCount(crewBefore + 1, { timeout: 15_000 })
  await expect(racks).toHaveCount(racksBefore)
  await context.close()
  await expect(crew).toHaveCount(crewBefore, { timeout: 15_000 })
})
