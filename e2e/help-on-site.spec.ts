import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * Help on site end to end (ADR 0248), at phone size: a desk gets set-up notes and a link to its manual on its product's
 * page; one of its items had a fault that was fixed, with what was done written down. Its label, typed into Stock as a
 * scanner types it, opens the item with the help first: the notes, the manual a press away, and what fixed it before.
 * A product with nothing to say shows no card on its items. The test server is shared with the other browser tests, so
 * names are this run's own and numbers are read off the screen.
 */

async function push(request: APIRequestContext, clientId: string, mutations: [string, Record<string, unknown>][]) {
  const createdAt = new Date().toISOString()
  const res = await request.post('/api/sync/push', { data: { clientId, mutations: mutations.map(([name, args], i) => ({ id: `${clientId}-${Date.now()}-${i}`, name, args, createdAt })) } })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

const phoneSize = { width: 390, height: 844 }
const tag = () => Math.random().toString(36).slice(2, 8)
/** Screenshots for the pull request, when a folder is given. */
const shot = (name: string) => (process.env.SHOTS_DIR ? { path: `${process.env.SHOTS_DIR}/${name}.png` } : undefined)

test('a scanned label opens with its product’s set-up notes, its manual and what fixed it before', async ({ browser, request }) => {
  const id = tag()
  const desk = `Yamaha QL1 ${id}`
  const ids = { model: `help-m-${id}`, item: `help-a-${id}`, other: `help-b-${id}`, plain: `help-p-${id}`, plainItem: `help-pa-${id}` }
  const at = (mins: number) => new Date(Date.now() - mins * 60_000).toISOString()
  const product = (pid: string, name: string) => ['model.create', { id: pid, name, department: 'audio', category: 'Consoles', tracking: 'serialised', isCase: false, valueCents: null, notes: '' }] as [string, Record<string, unknown>]
  const item = (aid: string, modelId: string) => ['asset.add', { id: aid, modelId, number: null, serial: '', placeId: null, caseId: null, notes: '', fromCount: false }] as [string, Record<string, unknown>]
  await push(request, `help-${id}`, [
    product(ids.model, desk),
    item(ids.item, ids.model),
    item(ids.other, ids.model),
    product(ids.plain, `Stage box ${id}`),
    item(ids.plainItem, ids.plain),
    // The other desk went wrong on a job and was fixed, with what was done written down; a fault with nothing written teaches nothing.
    ['fault.report', { id: `help-f1-${id}`, kind: 'damaged', assetId: ids.other, modelId: ids.model, qty: 1, projectId: null, usable: false, note: 'No Dante devices show up', at: at(90) }],
    ['fault.update', { id: `help-f1-${id}`, repair: 'Secondary port was patched instead of Primary. Moved the cable and it came back.' }],
    ['fault.close', { id: `help-f1-${id}`, outcome: 'fixed', at: at(60) }],
    ['fault.report', { id: `help-f2-${id}`, kind: 'damaged', assetId: ids.item, modelId: ids.model, qty: 1, projectId: null, usable: true, note: 'Scratched lid', at: at(50) }],
    ['fault.close', { id: `help-f2-${id}`, outcome: 'fixed', at: at(40) }],
  ])

  const context = await browser.newContext({ viewport: phoneSize })
  const page = await context.newPage()
  await page.goto(`/#stock/product/${ids.model}/details`)
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // Whoever runs the stock fills the help in on the product's page.
  const help = page.getByRole('region', { name: 'Help on site' })
  await expect(help).toContainText('No manual or set-up notes yet.')
  await help.getByRole('button', { name: 'Add a manual or notes' }).click()
  const form = page.getByRole('form', { name: `Help on site for ${desk}` })
  await form.getByLabel('Set-up notes').fill('Power from the UPS, never a dimmer circuit.\nDante: Primary port only, to the stage rack switch.')
  await help.screenshot(shot('1-product-help-form'))
  // Not a web address: said in place, and nothing is saved.
  await form.getByLabel('Link to its manual').fill('the blue folder')
  await form.getByRole('button', { name: 'Save help' }).click()
  await expect(form.getByRole('alert')).toContainText("That link doesn't look right")
  // An address typed without its https:// is given one.
  await form.getByLabel('Link to its manual').fill('usa.yamaha.com/files/ql1_en_om.pdf')
  await form.getByRole('button', { name: 'Save help' }).click()
  await expect(help.locator('.setup-notes')).toHaveText('Power from the UPS, never a dimmer circuit.\nDante: Primary port only, to the stage rack switch.')
  await expect(help.getByRole('link', { name: 'Open the manual' })).toHaveAttribute('href', 'https://usa.yamaha.com/files/ql1_en_om.pdf')
  await expect(help).toContainText('Opens a PDF on usa.yamaha.com. It needs a signal.')
  await expect(help.getByRole('button', { name: 'Change the help' })).toBeVisible()

  // On site: its label typed into Stock, as a scanner types it, opens the item with the help first.
  await page.getByRole('tab', { name: /^Items/ }).click()
  const number = (await page.locator(`a[href="#stock/item/${ids.item}"]`).first().textContent())!.match(/SH-\d{6}|\d{4}-\d{3}/)![0]
  await page.goto('/#stock')
  await page.getByRole('searchbox').first().fill(number)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: number })).toBeVisible()
  const onItem = page.getByRole('region', { name: 'Help on site' })
  await expect(onItem.locator('.setup-notes')).toContainText('Dante: Primary port only')
  await expect(onItem.getByRole('link', { name: 'Open the manual' })).toHaveAttribute('target', '_blank')
  const fixes = onItem.locator('.past-fixes li')
  await expect(fixes).toHaveCount(1)
  await expect(fixes.first()).toContainText('No Dante devices show up')
  await expect(fixes.first()).toContainText('Fixed by: Secondary port was patched instead of Primary.')
  // It's read here, and changed on the product's page.
  await expect(onItem.getByRole('button')).toHaveCount(0)
  // First on the page, above its details, and nothing runs off the side of the phone.
  const helpTop = (await onItem.boundingBox())!.y
  const detailsTop = (await page.getByRole('region', { name: 'Details' }).boundingBox())!.y
  expect(helpTop).toBeLessThan(detailsTop)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ ...shot('2-scanned-item-help'), fullPage: false })

  // The one it happened to says so.
  await page.goto(`/#stock/item/${ids.other}`)
  await expect(page.getByRole('region', { name: 'Help on site' }).locator('.past-fixes li small')).toContainText('This one')

  // A product with nothing to say puts no card on its items.
  await page.goto(`/#stock/item/${ids.plainItem}`)
  await expect(page.getByRole('region', { name: 'Details' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Help on site' })).toHaveCount(0)
  await context.close()
})
