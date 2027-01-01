import { join } from 'node:path'
import { expect, test, type Page } from './test.js'

/**
 * A vehicle's own page (ADR 0353), end to end: the QR code on the
 * vehicle's page in the app opens it with no sign-in; a receipt's two
 * photos go as one document and wait in the app until they're filed, when
 * the certificate shows on the page; a fault logged there is in the app
 * until it's marked as fixed; with no signal the page keeps everything;
 * and the codes print, one or all. Uses the made-up data (ADR 0019).
 */

const phoneSize = { width: 390, height: 844 }
const fresh = { data: { confirm: 'delete everything' } }
const SHOTS = process.env.VEHICLE_SHOTS
const shot = (page: Page, name: string, fullPage = true) => (SHOTS ? page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage }) : undefined)

test.beforeEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
})
test.afterEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

async function openVan(page: Page) {
  await page.goto('/#stock/vehicles')
  await expect(page.getByRole('status').first()).toHaveText('Up to date')
  await page.locator('.vehicle-row', { hasText: 'Big Van' }).click()
  await expect(page.getByRole('heading', { name: 'Big Van', level: 1 })).toBeVisible()
}

/** A real photo, drawn in the browser, as its camera would hand one over. */
async function photo(page: Page, words: string) {
  const url = await page.evaluate((words) => {
    const c = document.createElement('canvas')
    c.width = 1200
    c.height = 1600
    const g = c.getContext('2d')!
    g.fillStyle = '#eee'
    g.fillRect(0, 0, 1200, 1600)
    g.fillStyle = '#222'
    g.font = '90px sans-serif'
    g.fillText(words, 120, 300)
    return c.toDataURL('image/jpeg', 0.8)
  }, words)
  return { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(url.split(',')[1]!, 'base64') }
}

test('the code opens the vehicle’s page, which sends a document to be filed and logs a fault', async ({ browser }) => {
  const scale = SHOTS ? 2 : 1
  const office = await (await browser.newContext({ viewport: phoneSize, deviceScaleFactor: scale })).newPage()
  await openVan(office)
  const code = office.getByRole('region', { name: 'QR code for the vehicle' })
  await expect(code.getByRole('img', { name: "QR code that opens Big Van's page" })).toBeVisible()
  const url = await code.getByRole('link', { name: 'Open its page' }).getAttribute('href')
  expect(url).toMatch(/\/v\/[0-9a-f]{32}$/)

  // The driver's phone, which has never had the app on it.
  const van = await (await browser.newContext({ viewport: phoneSize, deviceScaleFactor: scale })).newPage()
  await van.goto(url!)
  await expect(van.getByRole('heading', { name: 'Big Van', level: 1 })).toBeVisible()
  await expect(van.getByRole('link', { name: 'Insurance certificate' })).toBeVisible()
  await expect(van.getByText('New tyres')).toHaveCount(0)
  await expect(van.locator('#faults')).toContainText('Brake light out, back left.')
  await shot(van, '1-page')
  expect(await van.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  // Two photos, one press of the camera each, sent as one document.
  await van.getByText('Add a document').click()
  const add = van.locator('#add-document')
  await add.getByLabel('What is it').selectOption('tax')
  await add.getByLabel('Your name').fill('Aoife Brennan')
  await add.getByRole('button', { name: 'Send to the office' }).click()
  await expect(add.locator('.said')).toHaveText('Take a photo of it, or choose the file, first.')
  await add.getByLabel('Take a photo').setInputFiles(await photo(van, 'Motor tax'))
  await expect(add.locator('.said')).toHaveText('One photo. Take another if there are more pages.')
  await add.getByLabel('Take a photo').setInputFiles(await photo(van, 'Page 2'))
  await expect(add.locator('.taken img')).toHaveCount(2)
  await shot(van, '2-add-document')

  // No signal: nothing is lost, and the same press works once it's back.
  await van.context().setOffline(true)
  await add.getByRole('button', { name: 'Send to the office' }).click()
  await expect(add.locator('.said')).toHaveText('No signal, so nothing was sent. Keep this page open and try again.')
  await expect(add.locator('.taken img')).toHaveCount(2)
  await van.context().setOffline(false)
  await add.getByRole('button', { name: 'Send to the office' }).click()
  await expect(van.getByText('Sent, thank you. The office will check it and file it.')).toBeVisible()
  await expect(van.getByRole('link', { name: 'Motor tax' })).toHaveCount(0)

  // A fault, not safe to drive.
  await van.getByText('Log a fault').click()
  const log = van.locator('#log-fault')
  await log.getByLabel("What's wrong").fill('Brakes grinding')
  await log.getByLabel('No', { exact: true }).check()
  await log.getByLabel('Your name').fill('Aoife Brennan')
  await shot(van, '3-log-fault')
  await log.getByRole('button', { name: 'Log the fault' }).click()
  await expect(van.getByText("Logged. Don't drive it: ring the office now")).toBeVisible()
  await expect(van.locator('#faults li').first()).toContainText('Brakes grinding')
  await shot(van, '4-not-safe')

  // In the app: the fault, and the document to check.
  await expect(office.getByRole('region', { name: 'Faults' })).toContainText('Brakes grinding')
  const docs = office.getByRole('region', { name: 'Documents' })
  await expect(docs.locator('.doc-card').first()).toContainText('To check')
  await expect(docs.locator('.doc-card').first()).toContainText('sent by Aoife Brennan')
  await shot(office, '5-vehicle')
  await docs.getByRole('button', { name: "File Big Van's Motor tax" }).click()
  const filing = docs.getByRole('form', { name: 'File Motor tax' })
  await expect(filing.getByLabel('Show it in the vehicle')).toBeChecked()
  await filing.getByLabel('Runs out').fill('2031-06-30')
  await shot(office, '6-file-it')
  await filing.getByRole('button', { name: 'File it' }).click()
  await expect(docs).not.toContainText('To check')
  await expect(office.getByRole('region', { name: 'Checks' })).toContainText('Good to Mon 30 Jun 2031')
  await office.getByRole('region', { name: 'Faults' }).getByRole('button', { name: 'Fixed: Brakes grinding' }).click()
  await office.getByLabel('What was done').fill('New pads')
  await office.getByRole('button', { name: 'Mark as fixed' }).click()
  await expect(office.getByText('Fixed (1)')).toBeVisible()

  // Back in the van: the tax is there to show, as a PDF, and the brakes are gone.
  await van.reload()
  const tax = van.getByRole('link', { name: 'Motor tax' })
  const file = await van.request.get((await tax.getAttribute('href'))!)
  expect(file.headers()['content-type']).toBe('application/pdf')
  expect((await file.body()).subarray(0, 5).toString()).toBe('%PDF-')
  await expect(van.getByText('Brakes grinding')).toHaveCount(0)

  // A new code stops this one.
  await code.getByRole('button', { name: 'More' }).click()
  await office.getByRole('menuitem', { name: 'Make a new code' }).click()
  await office.getByRole('button', { name: 'Make a new code' }).click()
  await expect(code).toContainText('New code made.')
  await van.reload()
  await expect(van.getByText("This code doesn't open a vehicle any more.")).toBeVisible()
})

test('without its script the page still sends a photo, and a refusal keeps what was typed', async ({ browser, request }) => {
  const { pages } = await (await request.get('/api/vehicle-pages')).json()
  const scripted = await (await browser.newContext()).newPage()
  const shotOf = await photo(scripted, 'Receipt')
  const van = await (await browser.newContext({ viewport: phoneSize, javaScriptEnabled: false })).newPage()
  await van.goto(pages[0].url)
  await van.getByText('Add a document').click()
  await van.getByLabel('What is it').selectOption('receipt')
  await van.locator('#add-document').getByLabel('Your name').fill('Cian')
  await van.getByRole('button', { name: 'Send to the office' }).click()
  await expect(van.getByRole('alert')).toHaveText('Take a photo of it, or choose the file.')
  await expect(van.locator('#add-document').getByLabel('Your name')).toHaveValue('Cian')
  await expect(van.getByLabel('What is it')).toHaveValue('receipt')
  await van.locator('#add-document').getByLabel('Take a photo').setInputFiles(shotOf)
  await van.getByRole('button', { name: 'Send to the office' }).click()
  await expect(van.getByText('Sent, thank you.')).toBeVisible()
})

test('the codes print on cards, every vehicle at once from the list', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage()
  // Kept on the page while the sheet is up, as a print that never says it's done would.
  await page.addInitScript(() => (window.print = () => {}))
  await page.goto('/#stock/vehicles')
  await expect(page.getByRole('button', { name: 'Print all 2 QR codes' })).toBeVisible()
  await page.getByRole('button', { name: 'Print all 2 QR codes' }).click()
  const sheet = page.locator('.print-sheet.vehicle-codes')
  await expect(sheet.locator('.vehicle-code')).toHaveCount(2)
  await page.emulateMedia({ media: 'print' })
  await expect(sheet.getByRole('heading', { name: 'Big Van' })).toBeVisible()
  // Big enough to scan from arm's length in a cab: 62 mm.
  expect((await sheet.locator('.vehicle-qr').first().boundingBox())!.width).toBeGreaterThan(220)
  if (SHOTS) await page.pdf({ path: join(SHOTS, 'qr-cards.pdf'), preferCSSPageSize: true, printBackground: true })
})
