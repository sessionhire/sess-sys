import { expect, test } from './test.js'
import { readFileSync } from 'node:fs'
import { PDF } from './pdf.ts'

/**
 * Venues' and clients' pages (ADR 0032), end to end on a phone: a venue
 * in the Jobs tab's list opens a page of its own, with its address and
 * notes, its documents and the jobs there; the office adds a link and a
 * file, opens the file, and removes one; a link that isn't a web address
 * is refused in place. A client opens the same way, with its contacts,
 * its documents and its jobs. The test server keeps files in a folder (DOCUMENTS_DIR), as a
 * bucket would. Uses the made-up data (ADR 0019), so it starts fresh
 * before and after: the other tests share this server.
 * To refresh the blueprint screenshot, run this file on its own with SHOTS=1.
 */

const phoneSize = { width: 390, height: 844 }
const fresh = { data: { confirm: 'delete everything' } }
const shot = (name: string) => (process.env.SHOTS ? { path: `docs/hub/img/${name}.png` } : undefined)

test.beforeEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
})

test.afterEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

test("a venue opens on its own page, with its documents and its jobs, and keeps a link and a file", async ({ browser }) => {
  // Proves: the venue list links to the page; the page shows the address, the made-up links and the jobs there; a link is added with no file, a bad one refused in place; a file is added, Open shows its pages in the app with whose it is, and Save downloads it named for the venue; Remove asks first.
  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await office.goto('/#jobs/venues')
  await expect(office.getByRole('status')).toHaveText('Up to date')
  await office.getByRole('link', { name: /^Northbank Conference Centre/ }).click()
  await expect(office).toHaveURL(/#jobs\/venues\//)
  await expect(office.getByRole('heading', { level: 1 })).toHaveText('Northbank Conference Centre')
  // Its name heads the page with its kind, area and jobs under it, and its parts are tabs (Move 11 of the sweep of 6 November 2026).
  await expect(office.locator('.page-sub')).toHaveText(/^Venue · .+ · \d+ jobs? here$/)
  await expect(office.getByRole('tablist', { name: 'About Northbank Conference Centre' }).getByRole('tab')).toHaveText(['Details', 'On the map', 'Learnt here', 'Documents', /^Jobs here/])
  await expect(office.getByText('Loading bay 2, booked by the half hour.')).toBeVisible()
  await office.getByRole('tab', { name: 'Jobs here' }).click()
  await expect(office.getByRole('region', { name: 'Jobs here' }).locator('.job-row').first()).toBeVisible()
  await office.getByRole('tab', { name: 'Documents' }).click()

  const docs = office.getByRole('region', { name: 'Documents' })
  await expect(docs.locator('.row.doc')).toHaveCount(3)
  const spec = docs.locator('.row.doc', { hasText: 'Tech spec' })
  await expect(spec).toContainText('link to example.com')
  await expect(spec.getByRole('link', { name: "Open the link to Northbank Conference Centre's tech spec" })).toHaveAttribute('href', 'https://example.com/made-up/northbank-tech-spec.pdf')

  // A link that isn't a web address is refused before anything is sent.
  await docs.getByRole('button', { name: 'Add a link' }).click()
  const form = docs.getByRole('form', { name: 'Add a link for Northbank Conference Centre' })
  await expect(form.getByLabel('What is it')).toHaveValue('folder')
  await form.getByLabel('What is it').selectOption('rigging')
  await expect(form.getByLabel('Title')).toHaveValue('Rigging plot')
  await form.getByLabel('Link').fill('javascript:alert(1)')
  await form.getByRole('button', { name: 'Add link' }).click()
  await expect(form.getByRole('alert')).toHaveText(/^That link doesn't look right/)
  await form.getByLabel('Link').fill('https://example.com/made-up/northbank-rigging.pdf')
  await form.getByRole('button', { name: 'Add link' }).click()
  await expect(docs.getByText('Added Rigging plot.')).toBeVisible()
  await expect(docs.locator('.row.doc', { hasText: 'Rigging plot' })).toContainText('Rigging · link to example.com')
  await expect(form).toBeHidden()

  // A file, as a phone picks it, from its own button: a file is never a folder.
  await docs.getByRole('button', { name: 'Add a file' }).click()
  const fileForm = docs.getByRole('form', { name: 'Add a file for Northbank Conference Centre' })
  await expect(fileForm.getByLabel('What is it').locator('option', { hasText: 'Shared folder' })).toHaveCount(0)
  await expect(fileForm.getByLabel('Link')).toHaveCount(0)
  await fileForm.getByLabel('What is it').selectOption('health-safety')
  await fileForm.getByLabel('The file').setInputFiles({ name: 'H&S.pdf', mimeType: 'application/pdf', buffer: PDF })
  await fileForm.getByRole('button', { name: 'Add file' }).click()
  await expect(docs.getByText('Added Health and safety pack.')).toBeVisible()
  const pack = docs.locator('.row.doc', { hasText: 'Health and safety pack' })
  await expect(pack).toContainText('Health and safety · PDF, 1 KB')
  await expect(office.getByRole('status')).toHaveText('Up to date')
  await office.evaluate(() => scrollTo(0, 0))
  await office.screenshot(shot('venue-page'))

  await pack.getByRole('button', { name: "Open Northbank Conference Centre's health and safety pack" }).click()
  const viewer = office.getByRole('dialog', { name: 'Northbank Conference Centre: Health and safety pack' })
  await expect(viewer).toContainText('Northbank Conference Centre · PDF, 1 KB')
  await expect(viewer.getByRole('img', { name: 'Page 1 of 2' }).locator('canvas')).toBeVisible()
  const downloading = office.waitForEvent('download')
  await viewer.getByRole('button', { name: 'Save' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('Northbank Conference Centre - Health and safety pack.pdf')
  expect(readFileSync(await download.path()).equals(PDF)).toBe(true)
  await viewer.getByRole('button', { name: 'Close' }).click()
  await expect(viewer).toHaveCount(0)

  await spec.getByRole('button', { name: "More for Northbank Conference Centre's tech spec" }).click()
  await spec.getByRole('menuitem', { name: 'Remove' }).click()
  await spec.getByRole('button', { name: 'Remove it' }).click()
  await expect(docs.locator('.row.doc', { hasText: 'Tech spec' })).toHaveCount(0)

  // Up goes back to the venues, where its row counts its documents.
  await office.getByRole('link', { name: '‹ All venues' }).click()
  await expect(office.getByRole('link', { name: /^Northbank Conference Centre/ })).toContainText('4 documents')
})

test('a client opens on its own page, with its contacts, its documents and its jobs', async ({ browser }) => {
  // Proves: the client list links to the page, also from a job; the page shows the contact, the made-up contract and purchase order, the client's own kinds of document, and their jobs; a contact is changed from the page.
  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await office.goto('/#jobs/clients')
  await expect(office.getByRole('status')).toHaveText('Up to date')
  await office.getByRole('link', { name: /^Brightwater Conferences/ }).click()
  await expect(office).toHaveURL(/#jobs\/clients\//)
  await expect(office.getByRole('heading', { level: 1 })).toHaveText('Brightwater Conferences')
  await expect(office.locator('.page-sub')).toHaveText(/^Client · \d+ jobs? · Declan Moore$/)
  await expect(office.getByRole('region', { name: 'Details' }).getByText('Declan Moore')).toBeVisible()
  await office.getByRole('tab', { name: 'Documents' }).click()

  const docs = office.getByRole('region', { name: 'Documents' })
  await expect(docs.locator('.row.doc', { hasText: 'Contract for 2026' })).toContainText('Contract · link to example.com')
  await expect(docs.locator('.row.doc', { hasText: 'Purchase order BW-4471' })).toBeVisible()
  await docs.getByRole('button', { name: 'Add a link' }).click()
  const form = docs.getByRole('form', { name: 'Add a link for Brightwater Conferences' })
  await expect(form.getByLabel('What is it').locator('option')).toHaveText(['Shared folder', 'Contract', 'Purchase order', 'Brief', 'Brand guidelines', 'Insurance they ask for', 'Something else'])
  await form.getByLabel('What is it').selectOption('brief')
  await form.getByLabel('Link').fill('https://example.com/made-up/brightwater-summit-brief')
  await form.getByRole('button', { name: 'Add link' }).click()
  await expect(docs.locator('.row.doc', { hasText: 'Brief' })).toContainText('link to example.com')
  await docs.getByRole('button', { name: 'Add a link' }).click()
  // A Google Drive folder's link says what it is: kept as a shared folder, and named as Drive's on its line.
  await form.getByLabel('Link').fill('https://drive.google.com/drive/folders/made-up-brightwater')
  await expect(form.getByLabel('What is it')).toHaveValue('folder')
  await expect(form.getByLabel('Title')).toHaveValue('Shared folder')
  await form.getByLabel('Title').fill('Brand assets')
  await form.getByRole('button', { name: 'Add link' }).click()
  const folder = docs.locator('.row.doc', { hasText: 'Brand assets' })
  await expect(folder).toContainText('Google Drive folder')
  await expect(folder.getByRole('link', { name: "Open the link to Brightwater Conferences's Brand assets" })).toHaveAttribute('target', '_blank')

  await office.getByRole('tab', { name: /^Jobs/ }).click()
  const jobs = office.getByRole('region', { name: 'Their jobs' })
  await expect(jobs.getByRole('link', { name: /Brightwater Tech Summit/ })).toBeVisible()
  await jobs.getByRole('link', { name: /Brightwater Tech Summit/ }).click()
  await expect(office.getByRole('heading', { level: 1 })).toHaveText('Brightwater Tech Summit')
  // From the job, its client's name goes back to the client's page.
  await office.getByRole('link', { name: 'Brightwater Conferences', exact: true }).click()
  await expect(office.getByRole('heading', { level: 1 })).toHaveText('Brightwater Conferences')

  await office.getByRole('tab', { name: 'Details' }).click()
  await office.getByRole('button', { name: 'Change details' }).click()
  await office.getByRole('form', { name: 'Change Brightwater Conferences' }).getByLabel('Role').fill('Head of events')
  await office.getByRole('button', { name: 'Save client' }).click()
  await expect(office.getByText('Head of events')).toBeVisible()
  await expect(office.getByRole('status')).toHaveText('Up to date')
  await office.evaluate(() => scrollTo(0, 0))
  await office.screenshot(shot('client-page'))
})
