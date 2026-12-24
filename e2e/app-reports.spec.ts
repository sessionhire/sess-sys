import { expect, test } from '@playwright/test'

/** A freelancer reports a bug and sends an idea from their own page, and the office read them (ADR 0317), with their screenshots (ADR 0319), and says where each is at (ADR 0322). */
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
    // Two pictures of their own page, as a phone's screenshots are.
    const pictures = [await page.screenshot(), await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 200 } })]
    await page.getByLabel('Screenshots, if you have any').setInputFiles(pictures.map((buffer, i) => ({ name: `IMG_${i}.png`, mimeType: 'image/png', buffer })))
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
    const small = bug.getByRole('list', { name: /^Screenshots from/ }).locator('img')
    for (const i of [0, 1]) await expect.poll(() => small.nth(i).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
    await shot('3-office')
    await fits()
    await bug.getByRole('button', { name: 'Open screenshot 1 of 2' }).click()
    const viewer = page.getByRole('dialog')
    await expect(viewer.getByRole('img')).toHaveJSProperty('naturalWidth', viewport.width)
    await shot('4-whole')
    await viewer.getByRole('button', { name: 'The next screenshot' }).click()
    await expect(viewer.getByRole('img')).toHaveJSProperty('naturalWidth', 300)
    await page.keyboard.press('Escape')
    await expect(viewer).toHaveCount(0)
    // Where it's at, said by the office and read by whoever sent it (ADR 0322).
    const at = bug.getByLabel('Where it’s at')
    await at.selectOption('Being built')
    await expect(page.getByRole('region', { name: 'Notifications' }).getByText('Bug: being built')).toBeVisible()
    await expect(at).toHaveValue('building')
    await shot('5-where')
    await at.selectOption('Live')
    await expect(bug).toHaveCount(0)
    await card.getByRole('button', { name: /^Settled/ }).click()
    await expect(at).toHaveValue('done')
    await fits()
    await page.goto(`/f/${token}`)
    await expect(page.getByText("What you've sent: 1 live.")).toBeVisible()
    await page.goto(`/f/${token}/app`)
    const theirs = page.locator('.sent li').filter({ hasText: 'The map' })
    await expect(theirs.locator('.tag')).toHaveText('Live')
    await expect(theirs).toContainText('Live since')
    await fits()
    await shot('6-live')
    await context.close()
  })
