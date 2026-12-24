import { expect, test } from '@playwright/test'

/** A freelancer reports a bug and sends an idea from their own page, and the office reads and settles them (ADR 0317). */
for (const [size, viewport] of [
  ['phone', { width: 390, height: 844 }],
  ['desk', { width: 1280, height: 900 }],
] as const)
  test(`a bug and an idea reach the office from a freelancer's page, on a ${size}`, async ({ browser, request }) => {
    const id = `reports-${size}-${Date.now().toString(36)}`
    await request.post('/api/sync/push', {
      data: { clientId: `e2e-${id}`, mutations: [{ id: `e2e-${id}`, name: 'person.upsert', args: { id, name: `Dara ${id}`, kind: 'freelancer', email: null, phone: null, skills: [], dayRateCents: null, notes: '' }, createdAt: new Date().toISOString() }] },
    })
    const pulled = await (await request.get('/api/sync/pull?after=0&limit=5000')).json()
    const token = pulled.changes.filter((c: { entity: string; id: string }) => c.entity === 'person' && c.id === id).at(-1).data.linkToken as string
    const context = await browser.newContext({ viewport })
    const page = await context.newPage()
    const shot = async (name: string) => {
      if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}-${size}.png`, fullPage: true })
    }
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

    await page.goto(`/f/${token}`)
    await page.getByRole('link', { name: 'Report a bug or send an idea' }).click()
    await fits()
    await page.getByLabel("Something isn't working").check()
    await page.getByLabel('Tell us about it').fill(`The map on ${id} is blank.\nI pressed Venue.`)
    await shot('1-form')
    await page.getByRole('button', { name: 'Send it' }).click()
    await expect(page.getByRole('status')).toContainText('the office has it')
    await page.getByLabel('I have an idea').check()
    await page.getByLabel('Tell us about it').fill(`Show the weather to ${id}`)
    await page.getByRole('button', { name: 'Send it' }).click()
    await expect(page.locator('.sent li')).toHaveCount(2)
    await shot('2-sent')
    await page.emulateMedia({ colorScheme: 'dark' })
    await shot('2-sent-dark')
    await fits()

    await page.goto('/#admin/reports')
    const card = page.getByRole('region', { name: 'Bugs and ideas' })
    const bug = card.getByRole('listitem').filter({ hasText: `The map on ${id}` })
    await expect(bug).toContainText(`Dara ${id}`)
    await shot('3-office')
    await fits()
    await bug.getByRole('button', { name: 'Mark done' }).click()
    await expect(bug).toHaveCount(0)
    await card.getByRole('button', { name: /^Settled/ }).click()
    await expect(bug.getByRole('button', { name: 'Open again' })).toBeVisible()
    await page.goto(`/f/${token}/app`)
    await expect(page.locator('.sent li').filter({ hasText: 'The map' })).toContainText('Done')
    await context.close()
  })
