import { expect, test } from '@playwright/test'

/**
 * A cable's length beside its name (ADR 0202), at phone size: New product
 * asks for a cable's length under its name and moves one typed in the name
 * over; the product's page shows the length in its heading and as a fact;
 * two cables of one name and different lengths are two products; and
 * Lengths in names moves a length out of a name once it's picked and
 * confirmed. And a product kept in the stock list from before lengths were
 * asked for opens as any other does, with no length, and can be given one.
 */

const phoneSize = { width: 390, height: 844 }
// Letters only: a tag with digits before an M ("3M851R", "HLC14M") reads as a length in the name, about one run in seventy,
// and the product then counts as a cable, which the test of kit that isn't one can't have.
const tag = () =>
  Math.random()
    .toString(36)
    .slice(2, 8)
    .toUpperCase()
    .replace(/\d/g, (d) => 'GHJKLNPQRS'[Number(d)]!)
const shots = process.env.E2E_SHOTS

test("a cable's length is asked for under its name, shown after it, and tidied out of names", async ({ browser }) => {
  const id = tag()
  const page = await (await browser.newContext({ viewport: phoneSize, deviceScaleFactor: shots ? 2 : 1 })).newPage()
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // Typed in the name, the length is offered over to its own box.
  await page.getByRole('button', { name: 'New product' }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
  await form.getByLabel('Name', { exact: true }).fill(`XLR ${id} 10m`)
  await expect(form.getByText('The name says 10 m.')).toBeVisible()
  if (shots) await form.screenshot({ path: `${shots}/new-product-length-phone.png` })
  await form.getByRole('button', { name: 'Move 10 m to Length' }).click()
  await expect(form.getByLabel('Name', { exact: true })).toHaveValue(`XLR ${id}`)
  await expect(form.getByLabel('Length, in metres')).toHaveValue('10')
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `XLR ${id} 10 m` })).toBeVisible()
  await page.getByRole('tab', { name: 'Details' }).click()
  const details = page.getByRole('region', { name: 'Details' })
  await expect(details.locator('.length-fact dd b')).toHaveText('10 m')
  if (shots) await page.screenshot({ path: `${shots}/product-page-length-phone.png` })

  // The same name 5 m long is another product; 10 m long again is not.
  await page.goto('/#stock')
  await page.getByRole('button', { name: 'New product' }).click()
  await form.getByLabel('Name', { exact: true }).fill(`XLR ${id}`)
  await form.getByLabel('Length, in metres').fill('10')
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByText(`There's already a product called XLR ${id} 10 m.`)).toBeVisible()
  await form.getByLabel('Length, in metres').fill('5')
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `XLR ${id} 5 m` })).toBeVisible()

  // An old name with the length in it: the page offers to move it, and so does Lengths in names.
  await page.goto('/#stock')
  await page.getByRole('button', { name: 'New product' }).click()
  await form.getByLabel('Name', { exact: true }).fill(`Speakon ${id} 15m`)
  await form.getByLabel('Length, in metres').fill('')
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `Speakon ${id} 15m` })).toBeVisible()
  await page.getByRole('tab', { name: 'Details' }).click()
  await expect(details.getByRole('button', { name: 'Move 15 m out of the name' })).toBeVisible()

  await page.goto('/#stock/lengths')
  await expect(page.getByRole('heading', { level: 1, name: 'Lengths in names' })).toBeVisible()
  const row = page.locator('.length-list li').filter({ hasText: `Speakon ${id} 15m` })
  await expect(row.getByText(`Becomes Speakon ${id}, 15 m long`)).toBeVisible()
  await expect(row.getByRole('checkbox')).toBeChecked()
  if (shots) await page.screenshot({ path: `${shots}/lengths-in-names-phone.png`, fullPage: true })
  await page.getByRole('button', { name: /^Move \d+ lengths?$/ }).click()
  await page.getByRole('button', { name: 'Move them' }).click()
  await expect(page.locator('p.added')).toContainText('Moved the length out of')
  await expect(page.locator('.length-list li').filter({ hasText: `Speakon ${id} 15m` })).toHaveCount(0)

  // Found by its length as typed, and listed with it.
  await page.goto('/#stock')
  await page.getByRole('searchbox').first().fill(`speakon ${id} 15`)
  await expect(page.locator('.job-row b', { hasText: `Speakon ${id} 15 m` })).toBeVisible()
})

/** What a stock list brought in before lengths were asked for holds of a product: nothing the app has learned of products since. */
const KEPT_BEFORE = ['id', 'name', 'notes', 'isCase', 'mistake', 'category', 'tracking', 'patMonths', 'codeNumber', 'department', 'valueCents', 'liftingMonths']

test('a product kept before lengths were asked for opens, says it has no length, and can be given one', async ({ browser, request }) => {
  const id = tag()
  // Two whose pages show a length: a lead, by the word in its name, and an LED panel, by the size in its name as a stock list writes it.
  const lead = { id: `lead-${id}`, name: `IEC lead ${id}`, department: 'power', category: 'Power' }
  const panel = { id: `panel-${id}`, name: `Gloshine ${id} LS 4.8 led 1m x 0.5m led panel`, department: 'video', category: 'Video equipment' }
  const made = await request.post('/api/sync/push', {
    data: {
      clientId: `kept-${id}`,
      mutations: [lead, panel].map((m, i) => ({ id: `kept-${id}-${i}`, name: 'model.create', args: { ...m, tracking: 'bulk', isCase: false, valueCents: null, notes: '' }, createdAt: new Date().toISOString() })),
    },
  })
  expect(((await made.json()) as { results: { status: string }[] }).results.map((r) => r.status)).toEqual(['applied', 'applied'])

  // The server keeps a product made today whole. What this device is sent of these two is cut back to what an older record holds.
  const page = await (await browser.newContext({ viewport: phoneSize, serviceWorkers: 'block' })).newPage()
  let cut = 0
  await page.route(/\/api\/sync\/pull/, async (route) => {
    const res = await route.fetch()
    const body = (await res.json()) as { changes: { entity: string; id: string; op: string; data: Record<string, unknown> }[] }
    for (const c of body.changes) {
      if (c.entity !== 'model' || c.op !== 'put' || (c.id !== lead.id && c.id !== panel.id)) continue
      c.data = Object.fromEntries(Object.entries(c.data).filter(([k]) => KEPT_BEFORE.includes(k)))
      cut++
    }
    await route.fulfill({ response: res, json: body })
  })

  // Its page opens. The length that was never asked for reads as none, not as a length to print, which left the page blank.
  await page.goto(`/#stock/product/${lead.id}`)
  await expect(page.getByRole('heading', { level: 1, name: lead.name })).toBeVisible()
  expect(cut).toBe(2)
  await page.getByRole('tab', { name: 'Details' }).click()
  const details = page.getByRole('region', { name: 'Details' })
  await expect(details.locator('.length-fact dd')).toContainText('Not given')
  await expect(details.getByRole('button', { name: 'Give its length' })).toBeVisible()

  // Change details opens on what it has, the length box empty, and closes having changed nothing.
  await details.getByRole('button', { name: 'Change details' }).click()
  await expect(details.getByLabel('Name', { exact: true })).toHaveValue(lead.name)
  await expect(details.getByLabel('Length, in metres')).toHaveValue('')
  await details.getByRole('button', { name: 'Cancel' }).click()

  // So does the panel's, the one a stock list names with its size.
  await page.goto(`/#stock/product/${panel.id}`)
  await expect(page.getByRole('heading', { level: 1, name: panel.name })).toBeVisible()
  await page.getByRole('tab', { name: 'Details' }).click()
  await expect(details.locator('.length-fact dd')).toContainText('Not given')
  await details.getByRole('button', { name: 'Change details' }).click()
  await expect(details.getByLabel('Name', { exact: true })).toHaveValue(panel.name)
  await details.getByRole('button', { name: 'Cancel' }).click()

  // And the lead is given its length there, as a product made today is.
  await page.unroute(/\/api\/sync\/pull/)
  await page.goto(`/#stock/product/${lead.id}`)
  await page.getByRole('tab', { name: 'Details' }).click()
  await details.getByRole('button', { name: 'Give its length' }).click()
  await details.getByLabel(`Length of ${lead.name}, in metres`).fill('2')
  await details.getByRole('button', { name: 'Save length' }).click()
  await expect(details.locator('.length-fact dd b')).toHaveText('2 m')
  await expect(page.getByRole('heading', { level: 1, name: `${lead.name} 2 m` })).toBeVisible()
})

test('a length typed for kit that is not a cable stays where it is typed and is saved', async ({ browser }) => {
  // Colly, 29 November 2026: giving the Absen Fly Bar a length of 1 m, the box vanished and the length wasn't saved.
  const id = tag()
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.getByRole('button', { name: 'New product' }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
  await form.getByLabel('Name', { exact: true }).fill(`Fly Bar ${id}`)
  await form.getByLabel('Category').fill('Video Rigging')
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `Fly Bar ${id}` })).toBeVisible()
  await page.getByRole('tab', { name: 'Details' }).click()
  const details = page.getByRole('region', { name: 'Details' })
  await expect(details.locator('.length-fact')).toHaveCount(0)

  await details.getByRole('button', { name: 'Change details' }).click()
  const box = details.getByLabel('Length, in m', { exact: true })
  await box.click()
  await box.pressSequentially('1.5')
  await expect(box).toBeFocused()
  await expect(box).toHaveValue('1.5')
  await box.blur()
  await expect(box).toHaveValue('1.5')
  await details.getByRole('button', { name: 'Save product' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `Fly Bar ${id} 1.5 m` })).toBeVisible()
  await expect(details.locator('.length-fact dd b')).toHaveText('1.5 m')

  // Opened again with its length, the box sits under the name and stays there when emptied.
  await details.getByRole('button', { name: 'Change details' }).click()
  const above = details.getByLabel('Length, in metres')
  await above.fill('')
  await expect(above).toBeVisible()
  await above.fill('1')
  await details.getByRole('button', { name: 'Save product' }).click()
  await expect(details.locator('.length-fact dd b')).toHaveText('1 m')
})
