import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * Tasks that come round again, and what picks have taken (ADR 0291). A task written as repeating isn't done for good when
 * ticked: it moves on to its next day, says when it was last done, and the tick can be put back. Admin says what picks
 * have really taken, from the times items were scanned out. The test server is shared, so names carry this run's own tag.
 * SHOTS=1 keeps pictures of it.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `${process.env.SHOTS_DIR ?? 'docs/hub/img'}/${name}.png` } : undefined)

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `repeat-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `repeat-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test('a repeating task moves on when ticked, and the tick can be put back', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  await push(request, id, [['person.upsert', { id: `a-${id}`, name: `Aoife Repeat${id}`, kind: 'staff', email: null, phone: null, skills: [], dayRateCents: null, notes: '' }]])
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })
  await context.addInitScript((me) => localStorage.setItem('sh.leave.me', me), `a-${id}`)
  const page = await context.newPage()
  await page.goto('/#home/todo')
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // Written with how often it comes round, wanted today.
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })
  await page.getByRole('button', { name: 'Add a task' }).click()
  const form = page.getByRole('form', { name: 'Add a task' })
  await form.getByLabel('What to do').fill(`Check the first aid box ${id}`)
  await form.getByLabel('Wanted by, if it has a day').fill(today)
  await form.getByLabel('Repeats').selectOption({ label: 'Every week' })
  await expect(form).toContainText('Ticked, it moves on to its next day.')
  await page.screenshot(shot('todo-repeat-form-phone'))
  await form.getByRole('button', { name: 'Add task' }).click()
  await page.locator('.fold').getByRole('button', { name: 'Close' }).click()
  const row = page.locator('.todo-band .todo-row').filter({ hasText: `Check the first aid box ${id}` })
  await expect(row).toContainText('Every week')
  await expect(page.locator('.todo-band[data-band="today"]')).toContainText(`Check the first aid box ${id}`)

  // Ticked: done for this time, still on the list for next week, with the tick to put back.
  await row.getByRole('checkbox', { name: `Done: Check the first aid box ${id}` }).click()
  await expect(page.locator('.todo-said')).toContainText('Done for this time. Next ')
  await expect(row).toContainText('Done for today.')
  await expect(page.locator('.todo-band[data-band="today"] .todo-row').filter({ hasText: `Check the first aid box ${id}` })).toHaveCount(0)
  await page.screenshot(shot('todo-repeat-ticked-phone'))
  await row.getByRole('button', { name: `Undo today's tick: Check the first aid box ${id}` }).click()
  await expect(page.locator('.todo-said')).toHaveText('Not done again, and back on its day.')
  await expect(page.locator('.todo-band[data-band="today"]')).toContainText(`Check the first aid box ${id}`)
  await expect(row).not.toContainText('Done for today.')
  // Nothing on a phone scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
})

test('Admin says what picks have taken, from the scans', async ({ page }) => {
  await page.goto('/#admin/company/times')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const learnt = page.getByRole('group', { name: 'What picks have taken' })
  await expect(learnt).toBeVisible()
  // The test server is shared: either there are picks to go on, or it says what it needs.
  await expect(learnt).toContainText(/picks took about|Nothing to go on yet/)
  await page.screenshot(shot('task-times-learnt-desk'))
})
