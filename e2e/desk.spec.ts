import { expect, test, type APIRequestContext } from './test.js'

/**
 * The desk's own layout (audit of 3 December 2026, U2 and U7; ADR 0240). A desk was the phone stretched: a switcher
 * across 1,200px, fields as wide as the page, six Board columns sharing it, and Admin › Company eighteen cards long.
 * Now, from 900px: an area's views are in the sidebar under its place, and stay there beside a record; the Board's
 * columns are wide enough to read and the row scrolls sideways; a field stops at a form's width; Admin › Company is a
 * list of sections that each open, a page each on a phone and side by side on a desk; and a long list shows its first
 * twenty with the rest a press away.
 */

const phoneSize = { width: 390, height: 844 }
const deskSize = { width: 1440, height: 900 }
const tag = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`

async function push(request: APIRequestContext, mutations: { name: string; args: unknown }[]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `e2e-${tag()}`, mutations: mutations.map((m) => ({ id: `m-${tag()}-${tag()}`, createdAt: new Date().toISOString(), ...m })) },
  })
  for (const r of (await res.json()).results) expect(r.status, JSON.stringify(r)).toBe('applied')
}

test('on a desk an area’s views are in the sidebar under its place, beside a record too, and the Board’s columns can be read', async ({ browser }) => {
  const id = tag()
  const page = await (await browser.newContext({ viewport: deskSize })).newPage()
  await page.goto('/#jobs')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await push(page.request, [{ name: 'client.upsert', args: { id: `c-${id}`, name: `Desk Client ${id}`, contacts: [], notes: '' } }])
  const areas = page.getByRole('navigation', { name: 'Areas' })
  const views = areas.getByRole('navigation', { name: 'Jobs pages' })

  // Under Jobs' place, the one it's on marked; not in the page, whose own "Views" part is gone with it.
  await expect(views.getByRole('link', { name: 'List' })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('main').getByRole('navigation', { name: 'Jobs pages' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Views', exact: true })).toBeHidden()
  // A keyboard meets them straight after the area's own place.
  await areas.getByRole('link', { name: 'Jobs', exact: true }).focus()
  await page.keyboard.press('Tab')
  await expect(views.getByRole('link', { name: 'List' })).toBeFocused()

  // The Board: each column wide enough to read a card in, the row scrolling sideways past the page's edge.
  await views.getByRole('link', { name: 'Board' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Board' })).toBeVisible()
  await expect(views.getByRole('link', { name: 'Board' })).toHaveAttribute('aria-current', 'page')
  const board = page.locator('.board')
  for (const col of await board.locator('.board-col').all()) expect((await col.boundingBox())!.width).toBeGreaterThanOrEqual(240)
  expect(await board.evaluate((b) => b.scrollWidth > b.clientWidth)).toBe(true)
  await expect(board).toHaveAttribute('data-more', 'right')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)

  // Beside a record the row stays, so the places under it don't move: a client's page marks Clients, and no view.
  await page.goto(`/#jobs/clients/c-${id}`)
  await expect(page.getByRole('heading', { level: 1, name: `Desk Client ${id}` })).toBeVisible()
  await expect(views.getByRole('link', { name: 'Clients' })).toHaveAttribute('aria-current', 'page')
  await expect(views.getByRole('link', { name: 'List' })).not.toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('navigation', { name: 'Jobs pages' })).toHaveCount(1)

  // On a phone the places are the bar along the foot, and the row is in the page.
  await page.setViewportSize(phoneSize)
  await page.goto('/#jobs/board')
  await expect(page.locator('main').getByRole('navigation', { name: 'Jobs pages' })).toBeVisible()
  await expect(areas.getByRole('navigation', { name: 'Jobs pages' })).toHaveCount(0)
})

test('Admin › Company is a list of sections that each open: a page each on a phone, side by side on a desk', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.goto('/#admin/company')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  const list = page.getByRole('navigation', { name: 'Company settings' })

  // On a phone the page is the list: every section by name, a switch saying how it stands, and no section's own card.
  await expect(list.getByRole('link', { name: /^Office details/ })).toBeVisible()
  await expect(list.getByRole('link', { name: /^Messages to crew/ })).toContainText('Off')
  await expect(page.getByRole('region', { name: 'Printed quotes' })).toHaveCount(0)
  // One opens alone at an address of its own: the move lands on its heading and names the tab, and the bar goes back to the list.
  await list.getByRole('link', { name: /^Printed quotes/ }).click()
  await expect(page).toHaveURL(/#admin\/company\/quotes$/)
  await expect(page.getByRole('region', { name: 'Printed quotes' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Printed quotes' })).toBeFocused()
  await expect(page).toHaveTitle('Printed quotes · Session Hire')
  await expect(list).toHaveCount(0)
  await page.getByRole('link', { name: /All of Company/ }).click()
  await expect(page).toHaveURL(/#admin\/company$/)
  await expect(list.getByRole('link', { name: /^Printed quotes/ })).toBeVisible()

  // On a desk the list and the open section stand side by side, the first open until another is picked.
  await page.setViewportSize(deskSize)
  await page.goto('/#admin/company')
  await expect(page.getByRole('region', { name: 'Office details' })).toBeVisible()
  await expect(list.getByRole('link', { name: /^Office details/ })).toHaveAttribute('aria-current', 'page')
  const before = (await list.boundingBox())!
  await list.getByRole('link', { name: /^Margin target/ }).click()
  const margin = page.getByRole('region', { name: 'Margin target' })
  await expect(margin).toBeVisible()
  await expect(page.getByRole('region', { name: 'Office details' })).toHaveCount(0)
  await expect(list.getByRole('link', { name: /^Margin target/ })).toHaveAttribute('aria-current', 'page')
  // The list never moves when the section changes; the section is beside it, at a width its fields read well at.
  const after = (await list.boundingBox())!
  expect([after.x, after.width]).toEqual([before.x, before.width])
  const box = (await margin.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(after.x + after.width)
  expect(box.width).toBeLessThanOrEqual(640)
  // One filled button on the page: the open section's Save.
  await expect(page.locator('main button.primary')).toHaveCount(1)
})

test('on a desk a field stops at a form’s width, and a long list shows its first twenty', async ({ browser }) => {
  const id = tag()
  const page = await (await browser.newContext({ viewport: deskSize })).newPage()
  await page.goto('/#jobs/venues')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await push(
    page.request,
    Array.from({ length: 22 }, (_, i) => ({ name: 'venue.upsert', args: { id: `v-${id}-${i}`, name: `Long Hall ${id} ${String(i).padStart(2, '0')}`, address: '', notes: '' } })),
  )
  const every = page.getByRole('region', { name: 'Every venue' })
  const search = every.getByRole('searchbox', { name: 'Find a venue' })
  await search.fill(`Long Hall ${id}`)
  // The search is a form's width, not the page's; the list under it keeps the page's.
  expect((await search.boundingBox())!.width).toBeLessThanOrEqual(640)
  expect((await every.boundingBox())!.width).toBeGreaterThan(900)
  // The first twenty, and the rest a press away.
  await expect(every.getByRole('link', { name: new RegExp(`Long Hall ${id}`) })).toHaveCount(20)
  await every.getByRole('button', { name: 'Show all 22 venues' }).click()
  await expect(every.getByRole('link', { name: new RegExp(`Long Hall ${id}`) })).toHaveCount(22)
})

test('on a desk Home’s cards stand in two columns that each read down, with no hole beside a short card; under 1100px one column', async ({ browser }) => {
  // Colly, 15 December 2026: Home on a desk read as the phone's. Its cards zigzagged in pairs as tall as the taller, so Today stood
  // beside Needs attention with a card's height of nothing under it.
  const page = await (await browser.newContext({ viewport: deskSize })).newPage()
  await page.goto('/#home')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  const card = (name: string) => page.locator('main section.card').filter({ has: page.getByRole('heading', { name, level: 2 }) }).first()
  const needs = card('Needs attention')
  const today = card('Today')
  const week = card('The week ahead')
  await expect(needs).toBeVisible()
  await expect(page.locator('.home-board')).toBeVisible()
  const [n, t, w] = await Promise.all([needs.boundingBox(), today.boundingBox(), week.boundingBox()])
  // Today is beside Needs attention, at its top, and the week ahead straight under Today in the same column.
  expect(Math.abs(n!.y - t!.y)).toBeLessThan(2)
  expect(t!.x).toBeGreaterThan(n!.x + n!.width)
  expect(Math.abs(w!.x - t!.x)).toBeLessThan(2)
  expect(w!.y - (t!.y + t!.height)).toBeLessThan(48)

  // Beside the sidebar under 1100px half the page is too narrow for a chart: one column, in the phone's order.
  await page.setViewportSize({ width: 1000, height: 900 })
  await expect(page.locator('.home-board')).toHaveCount(0)
  const [n2, t2] = await Promise.all([needs.boundingBox(), today.boundingBox()])
  expect(Math.abs(n2!.x - t2!.x)).toBeLessThan(2)
  expect(t2!.y).toBeGreaterThan(n2!.y + n2!.height)
})

test('on a laptop-width window a job is one line of the Jobs table, and Tab past an empty Client goes to the next box', async ({ browser }) => {
  // Proves (audit of 1 January 2027, findings 32 and 33). Between 960 and 1200px the table's Venue column was kept at no
  // width and only hidden, so a venue's name wrapped a letter to a line and stood its row 230 to 620px tall. And a pick
  // list long enough to scroll was itself a stop for Tab: the focus went to it, the list shut, and the next letters typed
  // were read as the desk's shortcuts.
  const id = tag()
  const page = await (await browser.newContext({ viewport: { width: 1024, height: 768 } })).newPage()
  // Enough clients that the Client box's list scrolls, and a job at a venue with a long name.
  await push(page.request, [
    ...Array.from({ length: 14 }, (_, i) => ({ name: 'client.upsert', args: { id: `lc-${id}-${i}`, name: `Laptop Client ${id} ${String(i).padStart(2, '0')}`, contacts: [], notes: '' } })),
    { name: 'venue.upsert', args: { id: `lv-${id}`, name: `Northbank Conference Centre and Exhibition Hall ${id}`, address: '', notes: '' } },
    { name: 'project.create', args: { id: `lj-${id}`, name: `Laptop Summit ${id}`, clientId: `lc-${id}-0`, venueId: `lv-${id}`, status: 'confirmed', notes: '' } },
  ])
  await page.goto('/#jobs')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.getByRole('searchbox', { name: 'Find', exact: true }).fill(`Laptop Summit ${id}`)
  const row = page.locator('.job-row.in-table').filter({ hasText: `Laptop Summit ${id}` })
  await expect(row).toBeVisible()
  // The venue is out of the table at this width, head and cell; the row is a line or two of text, not a column of letters.
  await expect(row.locator('.c-venue')).toBeHidden()
  await expect(page.getByRole('group', { name: 'Sort by a column' }).getByText('Venue', { exact: true })).toBeHidden()
  expect((await row.boundingBox())!.height).toBeLessThan(120)
  if (process.env.TMP_SHOT) await page.screenshot({ path: `${process.env.TMP_SHOT}/32-jobs-1024.png` })
  await page.getByRole('searchbox', { name: 'Find', exact: true }).fill('')
  // At 1200px and up the venue is back in its column.
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByRole('searchbox', { name: 'Find', exact: true }).fill(`Laptop Summit ${id}`)
  await expect(row.locator('.c-venue')).toContainText('Northbank Conference Centre')
  await page.getByRole('searchbox', { name: 'Find', exact: true }).fill('')
  await page.setViewportSize({ width: 1024, height: 768 })

  // New job: a name, Tab to Client and leave it empty with its list open, Tab again.
  await page.getByRole('button', { name: 'New', exact: true }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add gig' }) })
  await form.getByLabel('Name', { exact: true }).fill(`Laptop gala ${id}`)
  const client = form.getByRole('combobox', { name: 'Client' })
  await client.focus()
  const list = form.locator(`#${await client.getAttribute('aria-controls')}`)
  await expect(list).toBeVisible()
  // The list does scroll, which is what made it a stop for Tab.
  expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  await page.keyboard.press('Tab')
  // The focus is on a box of the form, not on nothing; letters typed go into it and fire no shortcut.
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY')
  expect(await form.evaluate((el) => el.contains(document.activeElement))).toBe(true)
  await page.keyboard.type('gs')
  await expect(page).toHaveURL(/#jobs/)
  await expect(form.getByLabel('Name', { exact: true })).toHaveValue(`Laptop gala ${id}`)
  await expect(page.getByRole('searchbox', { name: 'Find', exact: true })).toHaveValue('')
})
