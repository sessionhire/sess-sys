import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * Dismissing a task that doesn't need doing (ADR 0292). The office and the directors take a task off everyone's list from
 * its More menu; it can be put back at once with Undo, and later from Dismissed at the foot of the list. The test server
 * is shared, so names carry this run's own tag. SHOTS=1 keeps pictures of it.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `${process.env.SHOTS_DIR ?? 'docs/hub/img'}/${name}.png` } : undefined)

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `dismiss-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `dismiss-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test('a task is dismissed from its More menu, put back with Undo, and brought back from Dismissed', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const title = `Order spare lamps ${id}`
  await push(request, id, [
    ['person.upsert', { id: `a-${id}`, name: `Aoife Dismiss${id}`, kind: 'staff', email: null, phone: null, skills: [], dayRateCents: null, notes: '' }],
    ['task.save', { id: `t-${id}`, title, note: '', jobId: null, ownerId: `a-${id}`, dueOn: null, by: `a-${id}` }],
  ])
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })
  await context.addInitScript((me) => localStorage.setItem('sh.leave.me', me), `a-${id}`)
  const page = await context.newPage()
  await page.goto('/#home/todo')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const row = page.locator('.todo-band .todo-row').filter({ hasText: title })
  await expect(row).toHaveCount(1)

  // Dismissed from More: off the list, said so, with the way back beside it.
  await row.getByRole('button', { name: `More for ${title}` }).click()
  await page.screenshot(shot('todo-dismiss-menu-phone'))
  await page.getByRole('menuitem', { name: 'Dismiss' }).click()
  await expect(page.locator('.todo-said')).toHaveText(`Dismissed: ${title}.`)
  await expect(row).toHaveCount(0)
  await page.screenshot(shot('todo-dismissed-phone'))
  await page.getByRole('button', { name: `Undo dismissing: ${title}` }).click()
  await expect(page.locator('.todo-said')).toHaveText(`Back on the list: ${title}.`)
  await expect(row).toHaveCount(1)

  // Dismissed again and left: it waits under Dismissed, saying who and when, to be brought back.
  await row.getByRole('button', { name: `More for ${title}` }).click()
  await page.getByRole('menuitem', { name: 'Dismiss' }).click()
  await expect(row).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await expect(row).toHaveCount(0)
  const fold = page.locator('.todo-dismissed')
  await fold.locator('summary').click()
  const kept = fold.locator('.todo-row').filter({ hasText: title })
  await expect(kept).toContainText('Dismissed by you today')
  await kept.scrollIntoViewIfNeeded()
  await page.screenshot(shot('todo-dismissed-fold-phone'))
  await kept.getByRole('button', { name: `Bring back: ${title}` }).click()
  await expect(page.locator('.todo-said')).toHaveText(`Back on the list: ${title}.`)
  await expect(row).toHaveCount(1)
  // Nothing on a phone scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  // Tidied away, as the server is shared.
  await push(request, `${id}x`, [['task.remove', { id: `t-${id}` }]])
})
