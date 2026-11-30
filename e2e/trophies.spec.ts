import { ACHIEVEMENTS, type AchievementsMe } from '@sh/shared'
import { expect, test } from '@playwright/test'

/**
 * Trophies (ADR 0225): work counted from the history unlocks an achievement, which pops up once at the top with
 * confetti and is on the trophy list after; a reload doesn't pop it up again, and with less motion there's no confetti.
 * The suite runs with no sign-in, where pop-ups are off unless a copy asks for them, so this test asks.
 */

const phoneSize = { width: 390, height: 844 }

test('reaching a tier pops it up once, with confetti, and it stays on the trophy list', async ({ browser, request }) => {
  const me = (await (await request.get('/api/achievements')).json()) as AchievementsMe
  // The next labels tier from wherever the suite has got to.
  const next = ACHIEVEMENTS.find((a) => a.stat === 'labels' && me.counts.labels < a.target)!
  const res = await request.post('/api/sync/push', {
    data: {
      clientId: `trophies-${Date.now()}`,
      mutations: [{ id: `labels-${Date.now()}`, name: 'labels.reserve', args: { id: `run-${Date.now()}`, count: next.target - me.counts.labels, name: 'Trophy test', notes: '' }, createdAt: new Date().toISOString() }],
    },
  })
  expect(((await res.json()) as { results: { status: string }[] }).results[0]!.status).toBe('applied')

  const context = await browser.newContext({ viewport: phoneSize })
  await context.addInitScript(() => localStorage.setItem('sh.trophies.popUps', '1'))
  const page = await context.newPage()
  await page.goto('/#me')
  const unlocked = page.locator('.unlocked')
  await expect(unlocked).toBeVisible()
  await expect(unlocked).toContainText(next.name)
  await expect(unlocked).toHaveAttribute('aria-live', 'polite')
  await expect(page.locator('canvas[aria-hidden="true"]')).toHaveCount(1)
  // It takes no press itself, and goes once closed.
  await unlocked.getByRole('button', { name: 'Close' }).click()
  await expect(unlocked).toHaveCount(0)
  await expect(page.locator('.trophies')).toContainText('points')

  // Seen: a reload doesn't show it again.
  await page.reload()
  await expect(page.locator('.trophy-score')).toBeVisible()
  await page.waitForTimeout(800)
  await expect(unlocked).toHaveCount(0)

  await page.goto('/#me/trophies')
  const labels = page.locator('.trophy-stat', { has: page.getByRole('heading', { name: 'Labels printed' }) })
  await expect(labels.locator('li[data-got]', { hasText: next.name })).toBeVisible()
  await context.close()
})

test('with less motion the unlock still says itself, without confetti', async ({ browser, request }) => {
  const me = (await (await request.get('/api/achievements')).json()) as AchievementsMe
  const next = ACHIEVEMENTS.find((a) => a.stat === 'labels' && me.counts.labels < a.target)!
  await request.post('/api/sync/push', {
    data: {
      clientId: `trophies-quiet-${Date.now()}`,
      mutations: [{ id: `labels-q-${Date.now()}`, name: 'labels.reserve', args: { id: `run-q-${Date.now()}`, count: next.target - me.counts.labels, name: 'Trophy test', notes: '' }, createdAt: new Date().toISOString() }],
    },
  })
  const context = await browser.newContext({ viewport: phoneSize, reducedMotion: 'reduce' })
  await context.addInitScript(() => localStorage.setItem('sh.trophies.popUps', '1'))
  const page = await context.newPage()
  await page.goto('/#me')
  await expect(page.locator('.unlocked')).toContainText(next.name)
  await expect(page.locator('canvas[aria-hidden="true"]')).toHaveCount(0)
  await context.close()
})
