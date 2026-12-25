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

test('a freelancer who opens their own page again is there by name, in the last hour and over the days', async ({ page, browser, request }) => {
  const run = Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 6).padEnd(6, 'x')
  const [id, name] = [`use-${run}`, `Dara ${run[0]!.toUpperCase()}${run.slice(1)}`]
  const person = { id, name, kind: 'freelancer', email: `${run}@example.com`, phone: null, skills: [], dayRateCents: null, notes: '' }
  await request.post('/api/sync/push', { data: { clientId: id, mutations: [{ id: `${id}-0`, name: 'person.upsert', args: person, createdAt: new Date().toISOString() }] } })
  const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: { entity: string; id: string; data: { linkToken: string } }[] }
  const link = `/f/${changes.filter((c) => c.entity === 'person' && c.id === id).at(-1)!.data.linkToken}`

  // The first look could be a message app's preview, so it's nobody's; the phone's next is theirs (ADR 0324).
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const phone = await context.newPage()
  await phone.goto(link)
  await phone.reload()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#admin/use')
  await expect(page.getByRole('region', { name: 'In the app now' }).getByRole('listitem').filter({ hasText: name })).toHaveText(/Their own page opened (just now|1 min ago)/)
  await expect(page.getByRole('region', { name: 'Who used it' }).getByRole('listitem').filter({ hasText: name })).toHaveText(/1 page · on 1 day · last/)
  await expect(page.getByRole('region', { name: 'Pages opened from a link' }).getByRole('listitem').filter({ hasText: 'A freelancer’s page' }).first()).toContainText('freelancer')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  if (process.env.USE_SHOTS) {
    const shot = async (n: string) => {
      await page.getByRole('region', { name: 'In the app now' }).screenshot({ path: `${process.env.USE_SHOTS}/now-${n}.png` })
      await page.getByRole('region', { name: 'Who used it' }).screenshot({ path: `${process.env.USE_SHOTS}/who-${n}.png` })
    }
    await shot('phone')
    await page.setViewportSize({ width: 1280, height: 900 })
    await shot('desk')
    await phone.goto('/privacy')
    await phone.locator('#keep').screenshot({ path: `${process.env.USE_SHOTS}/privacy.png` })
  }
  await context.close()
})
