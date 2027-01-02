import { expect, test } from './test.js'

/**
 * Timesheets (ADR 0022): the office checks one sent with extras, changes
 * the mileage and approves it; asks a freelancer who hasn't sent theirs,
 * who sends it from their link on a phone with no app; and the first sees
 * what was approved, and what changed. Uses the made-up data (ADR 0019),
 * so it starts fresh before and after: the other tests share this server.
 * To refresh the blueprint screenshots, run this file on its own with SHOTS=1.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `docs/hub/img/${name}.png` } : undefined)
const phoneSize = { width: 390, height: 844 }
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGM4YWRDEmIY1TCqYfhqAABa5TYQf4CqjAAAAABJRU5ErkJggg==', 'base64')
const fresh = { data: { confirm: 'delete everything' } }

test('the office approves timesheets, and a freelancer sends theirs from their link', async ({ browser, request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)

  const office = await (await browser.newContext({ viewport: phoneSize, permissions: ['clipboard-read', 'clipboard-write'] })).newPage()
  await office.goto('/#crew/timesheets')
  const card = office.getByRole('region', { name: 'Timesheets' })
  const toApprove = card.getByRole('group', { name: 'To approve' })
  await expect(toApprove).toContainText('Dara Quinn')
  await expect(toApprove).toContainText('€683.50')
  await expect(card.getByRole('group', { name: 'Not in yet' })).toContainText('Laoise Keane')
  await expect(card.getByRole('group', { name: 'Approved lately' })).toContainText('Tadhg Brady')
  await expect(card.getByRole('group', { name: 'Approved lately' })).toContainText('€412')

  // Dara's: the mileage brought down, with a note saying why, and what Dara will see changed.
  await toApprove.getByRole('link', { name: 'Check' }).click()
  await expect(office.getByRole('heading', { name: 'Dara Quinn' })).toBeVisible()
  await expect(office.getByText('“Receipts in the post.”')).toBeVisible()
  await expect(office.getByText('2 days at €320, and €43.50 of extras: €683.50')).toBeVisible()
  await office.getByLabel('€', { exact: true }).nth(1).fill('20')
  await office.getByLabel('Note for Dara').fill('Mileage at the civil service rate.')
  await expect(office.getByText('Mileage: €20, not €25.50')).toBeVisible()
  await office.screenshot(shot('timesheet-office'))
  await office.getByRole('button', { name: 'Approve €678' }).click()
  await expect(office.getByRole('region', { name: 'Approved' }).getByRole('heading', { name: 'Approved: €678' })).toBeVisible()
  await expect(office.getByRole('status')).toHaveText('Up to date')

  // Laoise hasn't sent hers: asked for it, with a link straight to it.
  await office.getByRole('link', { name: '‹ Timesheets' }).click()
  await card.getByRole('button', { name: 'Ask Laoise Keane for their timesheet' }).click()
  const ask = office.getByRole('region', { name: 'Send timesheet request to Laoise Keane' })
  const message = await ask.locator('textarea').inputValue()
  expect(message).toMatch(/^Hi Laoise, could you send your timesheet for Autumn Gala \(Show\)\?/)
  const link = /(http\S+\/f\/\S+\/timesheet\/\S+)$/.exec(message)![1]!

  // Laoise's phone, with no app and no script: her days are ticked, she adds her parking and sends it.
  const phone = await (await browser.newContext({ viewport: phoneSize, javaScriptEnabled: false })).newPage()
  await phone.goto(link)
  await expect(phone.getByRole('heading', { name: /Autumn Gala/ })).toBeVisible()
  await expect(phone.getByText('€200 a day, as agreed.')).toBeVisible()
  await phone.getByLabel('What').first().fill('Parking')
  // With the euro sign typed in too: the browser lets it through, and the page reads it (audit finding 15).
  await phone.getByLabel('€', { exact: true }).first().fill('€12')
  await phone.screenshot(shot('timesheet-crew'))
  await phone.getByRole('button', { name: 'Send to the office' }).click()
  // Said once, with the total (audit, 20 October 2026, finding 91).
  await expect(phone.getByRole('status')).toContainText('€412 in all')
  await expect(phone.getByText("Thanks, it's gone to the office.")).toHaveCount(0)

  // Her receipt goes with it, from the same page (ADR 0390), with no script.
  const receipts = phone.locator('#receipt')
  await receipts.getByLabel("For parking, tolls or anything else you paid for").setInputFiles({ name: 'parking.png', mimeType: 'image/png', buffer: PNG })
  await receipts.getByRole('button', { name: 'Send receipts' }).click()
  await expect(receipts.getByRole('status')).toHaveText('Thanks, the office has them.')
  await expect(receipts.getByRole('link', { name: 'Receipt 1' })).toBeVisible()
  await phone.screenshot({ path: 'test-results/timesheet-receipts-phone.png', fullPage: true })

  // The office sees it arrive.
  await expect(card.getByRole('group', { name: 'To approve' })).toContainText('Laoise Keane')

  // And Dara sees on their link what was approved, and what changed.
  // On a phone a page under Crew shows the way back, not the area's row (ADR 0238): up to Crew, then People from its row.
  await office.locator('.top .up-link').click()
  await office.getByRole('navigation', { name: 'Crew pages' }).getByRole('link', { name: 'People' }).click()
  await office.getByRole('region', { name: 'People' }).getByRole('link', { name: /^Dara Quinn/ }).click()
  await office.getByRole('tab', { name: /^Their link/ }).click()
  await office.getByRole('button', { name: 'Copy link' }).click()
  const daraLink = await office.evaluate(() => navigator.clipboard.readText())
  const dara = await (await browser.newContext({ viewport: phoneSize, javaScriptEnabled: false })).newPage()
  await dara.goto(daraLink)
  // One Work done list through to paid (UX sweep, move 6b): its row says where it stands.
  await dara.getByRole('link', { name: /Approved €678(\.00)?, not paid yet/ }).click()
  await expect(dara.getByRole('heading', { name: 'Approved: €678' })).toBeVisible()
  await expect(dara.getByText('Mileage: €20, not €25.50')).toBeVisible()
  await expect(dara.getByText('Mileage at the civil service rate.')).toBeVisible()

  // Dara sends the invoice for it from there. It comes to more than was approved, which the office is told where it pays.
  const invoice = dara.locator('#invoice')
  await expect(invoice).toContainText('Make it out for €678')
  await invoice.getByLabel('Invoice number (if it has one)').fill('0042')
  await invoice.getByLabel('What it comes to before VAT, in euro').fill('683.50')
  await invoice.getByLabel('The invoice').setInputFiles({ name: 'invoice.png', mimeType: 'image/png', buffer: PNG })
  await dara.screenshot({ path: 'test-results/timesheet-invoice-phone.png', fullPage: true })
  await invoice.getByRole('button', { name: 'Send invoice' }).click()
  await expect(invoice.getByText('Invoice 0042 for €683.50: €5.50 more than approved.')).toBeVisible()
  expect(await dara.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phoneSize.width)
  await office.goto('/#jobs/money/owed')
  const owed = office.getByRole('region', { name: 'Owed to freelancers' })
  await owed.getByRole('button', { name: 'Invoice 0042 for €683.50: €5.50 more than approved' }).click()
  const viewer = office.getByRole('dialog')
  await expect(viewer.getByRole('img')).toBeVisible()
  await viewer.getByRole('button', { name: 'Close' }).click()
  await office.screenshot({ path: 'test-results/money-freelancers-phone.png', fullPage: true })

  // And on Laoise's timesheet her receipt is above the figures it's checked against, where the office can add one too.
  await office.goto('/#crew/timesheets')
  await card.getByRole('group', { name: 'To approve' }).getByRole('link', { name: 'Check' }).click()
  const papers = office.getByRole('region', { name: 'Receipts and invoice' })
  await expect(papers.getByText('Receipt 1')).toBeVisible()
  await papers.getByText('Add a receipt').click()
  await papers.getByLabel('The file').setInputFiles({ name: 'toll.png', mimeType: 'image/png', buffer: PNG })
  await papers.getByRole('button', { name: 'Add receipt' }).click()
  await expect(papers.getByText('Receipt 2')).toBeVisible()
  await office.screenshot({ path: 'test-results/timesheet-papers-office.png', fullPage: true })
  await papers.getByRole('button', { name: 'Remove Receipt 2' }).click()
  await papers.getByRole('button', { name: 'Remove it' }).click()
  await expect(papers.getByText('Receipt 2')).toHaveCount(0)

  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})
