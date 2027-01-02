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
  // It is a page of its own there, so the page's title is the section's too, as the tab's name is (audit of 1 January 2027).
  await list.getByRole('link', { name: /^Printed quotes/ }).click()
  await expect(page).toHaveURL(/#admin\/company\/quotes$/)
  await expect(page.getByRole('region', { name: 'Printed quotes' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Printed quotes' })).toBeFocused()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Printed quotes')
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
  // Beside its list the section is part of the one page, which is still called Admin.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Admin')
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

test('on a laptop the sidebar is the screen’s height: an area’s long list scrolls inside it, every place stays on the screen and the open page in sight', async ({ browser }) => {
  // Proves (audit of 1 January 2027, ADR 0383): at 1280 × 720 with Stock open, whose pages run past the foot of the screen, Crew and
  // Menu are on the screen and not under the fold; Stock's own list is what scrolls, fading at the edge where there is more; a page
  // at the foot of the list is brought into sight when it is the open one; and on a screen tall enough nothing scrolls or fades.
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage()
  await page.goto('/#stock')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  const areas = page.getByRole('navigation', { name: 'Areas' })
  const pages = areas.locator('.tabs-sub').filter({ has: page.getByRole('link', { name: 'Catalogue' }) })
  await expect(pages.getByRole('link', { name: 'Catalogue' })).toHaveAttribute('aria-current', 'page')
  const places = areas.locator(':scope > a')
  expect(await places.count()).toBeGreaterThanOrEqual(5)
  for (const place of await places.all()) await expect(place).toBeInViewport({ ratio: 1 })
  expect(await pages.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  await expect(pages).toHaveAttribute('data-more', 'down')
  // The sidebar itself is no taller than the screen, so nothing of it is below the fold.
  expect(await page.locator('footer.foot').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)

  // The last page of the list, opened: it is in sight in the list, and the list says there is more above it now.
  const last = pages.getByRole('link').last()
  await expect(last).not.toBeInViewport()
  await page.goto(`/${await last.getAttribute('href')}`)
  await expect(last).toHaveAttribute('aria-current', 'page')
  await expect(last).toBeInViewport({ ratio: 1 })
  await expect(pages).toHaveAttribute('data-more', 'up')
  for (const place of await places.all()) await expect(place).toBeInViewport({ ratio: 1 })

  // A screen tall enough for the whole list: nothing scrolls, and nothing fades.
  await page.setViewportSize({ width: 1280, height: 1300 })
  await expect(pages).toHaveAttribute('data-more', '')
  expect(await pages.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
})

test('at a desk a form’s buttons are as wide as their words, New job says its name once, and a phone number and a line of text have the room to be read', async ({ browser }) => {
  // Proves (audit of 1 January 2027, ADR 0383): New job's card is headed once and Add a phase is not a bar across the form; a change's
  // Save and Cancel stand side by side; a label run's page has one filled button and its two short boxes are short; the office's phone
  // box shows a ten-digit number whole at 1280px; and an entry in What's changed holds about 75 characters to a line, not the screen's width.
  const id = tag()
  const page = await (await browser.newContext({ viewport: deskSize })).newPage()
  await page.goto('/#jobs')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await push(page.request, [
    { name: 'client.upsert', args: { id: `cw-${id}`, name: `Wide Client ${id}`, contacts: [], notes: '' } },
    { name: 'labels.reserve', args: { id: `run-${id}`, count: 20, name: `Desk roll ${id}`, notes: '' } },
  ])

  // New job: its name once, in the fold's own head, and Add a phase as wide as its words.
  await page.getByRole('button', { name: 'New', exact: true }).click()
  const card = page.getByRole('region', { name: 'New job' })
  await expect(card.getByRole('button', { name: 'Add gig' })).toBeVisible()
  await expect(card.getByRole('heading')).toHaveCount(0)
  expect((await card.getByRole('button', { name: 'Add a phase' }).boundingBox())!.width).toBeLessThan(200)

  // A client's details: Save beside Cancel, on one line, neither a bar.
  await page.goto(`/#jobs/clients/cw-${id}`)
  await page.getByRole('button', { name: 'Change details' }).click()
  const save = (await page.getByRole('button', { name: 'Save client' }).boundingBox())!
  const cancel = (await page.getByRole('button', { name: 'Cancel', exact: true }).boundingBox())!
  expect(save.width).toBeLessThan(200)
  expect(Math.abs(cancel.y - save.y)).toBeLessThan(8)
  expect(cancel.x - (save.x + save.width)).toBeLessThan(24)

  // A label run: the label printer's button is the one filled one, and From and How many are short, side by side.
  await page.goto(`/#stock/labels/run-${id}`)
  const other = page.getByRole('region', { name: 'On another printer' })
  await expect(other.getByRole('button', { name: 'Print 20 labels' })).toBeVisible()
  await expect(page.locator('main button.primary:visible')).toHaveCount(1)
  await expect(other.getByRole('button', { name: 'Print 20 labels' })).not.toHaveClass(/primary/)
  const from = (await other.getByLabel('From').boundingBox())!
  const many = (await other.getByLabel('How many').boundingBox())!
  expect(from.width).toBeLessThanOrEqual(170)
  expect(many.width).toBeLessThanOrEqual(170)
  expect(many.x - (from.x + from.width)).toBeLessThan(32)

  // The office's phone: ten digits whole in the box at a laptop's width.
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/#admin/company')
  const office = page.getByRole('region', { name: 'Office details' })
  const number = office.locator('.phone-field input[type="tel"]').first()
  await number.fill('2079460999')
  expect(await number.evaluate((el: HTMLInputElement) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)

  // What's changed: an entry's words are a column to read.
  await page.setViewportSize(deskSize)
  await page.goto('/#admin/changes')
  const words = page.locator('.release > p').first()
  await expect(words).toBeVisible()
  const line = await words.evaluate((p) => {
    const probe = document.createElement('span')
    probe.textContent = '0'.repeat(75)
    probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap'
    p.append(probe)
    const most = probe.getBoundingClientRect().width
    probe.remove()
    return { width: p.getBoundingClientRect().width, most }
  })
  expect(line.width).toBeLessThanOrEqual(line.most + 1)
})
