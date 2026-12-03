import { expect, test } from '@playwright/test'

/**
 * The leaderboard (ADR 0227): under Crew, a card for each count with its top five, by month, year or all time, and
 * a director's switch in Admin › Company that turns it off for everyone. The suite runs with no sign-in, so nobody is
 * on the board (only accounts are); the server's tests cover who is ranked where.
 */

test('the leaderboard shows a board for each count, by period, and a director can turn it off', async ({ page }) => {
  await page.goto('/#crew/leaderboard')
  await expect(page.getByRole('heading', { name: 'Leaderboard', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Items picked' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Trophy score' })).toHaveCount(0)
  // All time adds the trophy score's board, first.
  await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'All time' }).click()
  await expect(page.locator('.rank-board').first().getByRole('heading')).toHaveAccessibleName('Trophy score')

  await page.goto('/#admin/company/leaderboard')
  const card = page.locator('section.card', { has: page.getByRole('heading', { name: 'Leaderboard', exact: true }) })
  const show = card.getByRole('switch', { name: 'Show the leaderboard' })
  await expect(show).toBeChecked()
  await show.uncheck()
  await expect(show).not.toBeChecked()
  await page.goto('/#crew/leaderboard')
  await expect(page.getByText('A director has turned the leaderboard off.')).toBeVisible()

  await page.goto('/#admin/company/leaderboard')
  await card.getByRole('switch', { name: 'Show the leaderboard' }).check()
  await expect(card.getByRole('switch', { name: 'Show the leaderboard' })).toBeChecked()
})
