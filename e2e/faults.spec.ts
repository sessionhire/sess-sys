import { expect, test, type Page } from '@playwright/test'
import { signalBack } from './signal.ts'

/** A small PNG, as a phone's photo picker would hand one over; the phone makes a JPEG of it. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGM4YWRDEmIY1TCqYfhqAABa5TYQf4CqjAAAAABJRU5ErkJggg==',
  'base64'
)

/** A row of the pick list, whether it's still to do or folded under the done ones (audit, 20 October 2026, finding 5). */
const pickRow = (page: Page, name: string) => page.locator('article.pick-row').filter({ has: page.locator('header b').getByText(name, { exact: true }) })

/**
 * Faults and missing kit end to end (ADR 0018), at phone size: three
 * speakers and 20 cables go out to a job. With no signal, one speaker comes
 * back damaged and is reported from the scan, another is marked missing,
 * and of the cables 17 come back, 3 are missing and 2 of those back are
 * cut. Back in signal, the missing speaker turns up and is scanned: it's
 * marked found. The Stock tab lists what's left to sort out, the job's
 * kit is short by what can't go out, the speaker is fixed on its page, and
 * the missing cables are written off, which takes them off the count. The
 * test server is shared with the other browser tests, so names are this
 * run's own and numbers are read off the screen. To refresh the blueprint
 * screenshots, run this file on its own with SHOTS=1.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `docs/hub/img/${name}.png` } : undefined)
const phoneSize = { width: 390, height: 844 }
const tag = () => Math.random().toString(36).slice(2, 8)
const named = (name: string, id: string) => (process.env.SHOTS ? name : `${name} ${id}`)
const part = (page: Page, heading: string) => page.locator('form').filter({ has: page.getByRole('heading', { name: heading, exact: true }) })

/** A day from today, in Dublin, as YYYY-MM-DD. */
const fromToday = (days: number) => {
  const d = new Date(`${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

async function ready(page: Page, hash = '#stock') {
  await page.goto(`/${hash}`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
}

/** The question a place nobody has used yet brings up (audit finding 19), answered yes when it's asked. */
async function makePlace(page: Page) {
  const yes = page.getByRole('button', { name: 'Make the place' })
  if (await yes.isVisible()) await yes.click()
}

async function newProduct(page: Page, name: string, counted?: number) {
  await page.goto('/#stock')
  await page.getByRole('button', { name: 'New product' }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
  await form.getByLabel('Name').fill(name)
  if (counted) await form.getByRole('radio', { name: /^Counted/ }).check()
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  if (!counted) return
  const add = part(page, 'Add a count')
  await add.getByLabel('Counted at').fill('Warehouse')
  await add.getByLabel('How many').fill(String(counted))
  await add.getByRole('button', { name: 'Save count' }).click()
  await makePlace(page)
  await expect(page.locator('.count', { hasText: 'Warehouse' })).toContainText(String(counted))
}

/** Items of the product whose page is open, kept at `where`, with the numbers the server gives them. */
async function newItems(page: Page, where: string, count: number) {
  const add = part(page, 'Add an item')
  const numbers: string[] = []
  for (let i = 0; i < count; i++) {
    await add.getByLabel("Where it's kept").fill(where)
    await add.getByRole('button', { name: 'Add item' }).click()
    await makePlace(page)
    if (numbers.length) await expect(add.locator('.added')).not.toHaveText(`Added ${numbers.at(-1)}.`)
    // The number comes back with a sync round trip, slower when the machine is busy (audit, 20 October 2026, finding 109).
    await expect(add.locator('.added')).toHaveText(/^Added (?:SH-\d{6}|\d{4}-\d{3})\.$/, { timeout: 20_000 })
    const number = (await add.locator('.added').textContent())!.slice(6, -1)
    expect(numbers).not.toContain(number)
    numbers.push(number)
  }
  await expect(page.locator('.conn')).toHaveText('Up to date')
  return numbers
}

test('damaged and missing kit, reported on return, then fixed, found and written off', async ({ browser }) => {
  const id = tag()
  const speaker = named('d&b Y10P', id)
  const cable = named('XLR 10 m', id)
  const bay = named('Bay A3', id)
  const job = named('Nissan launch', id)
  const context = await browser.newContext({ viewport: phoneSize })
  const page = await context.newPage()
  await ready(page)

  await newProduct(page, speaker)
  const speakers = await newItems(page, bay, 3)
  await newProduct(page, cable, 20)

  // A confirmed job two days out, needing the three speakers and the 20 cables.
  await page.goto('/#jobs')
  // New job waits behind its button at the top of the list on a phone (audit finding 22).
  await page.getByRole('button', { name: 'New', exact: true }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add gig' }) })
  await form.getByLabel('Name', { exact: true }).fill(job)
  await form.getByLabel('Status').selectOption({ label: 'Confirmed' })
  await form.getByLabel('Phase 1', { exact: true }).fill('Show')
  await form.getByLabel('Phase 1 from').fill(fromToday(2))
  await form.getByLabel('Phase 1 to').fill(fromToday(3))
  await form.getByRole('button', { name: 'Add gig' }).click()
  await expect(page.getByRole('heading', { level: 1, name: job })).toBeVisible()
  await page.getByRole('tab', { name: 'Kit', exact: true }).click()
  await page.getByRole('button', { name: 'Add kit', exact: true }).click()
  for (const [product, qty] of [
    [speaker, 3],
    [cable, 20],
  ] as const) {
    const add = page.getByRole('form', { name: 'Add kit' })
    await add.getByLabel('Product').fill(product)
    await add.getByLabel('How many').fill(String(qty))
    await add.getByRole('button', { name: 'Add to kit' }).click()
  }
  const kit = page.getByRole('region', { name: 'Kit' })
  await expect(kit.locator('.pick-link')).toContainText('23 to go out')
  await kit.getByRole('link', { name: 'Pick list' }).click()

  // Out: the speakers by a scanner that types, the cables counted.
  const typeIn = async (number: string) => {
    await page.getByLabel('Number or serial').fill(number)
    await page.getByLabel('Number or serial').press('Enter')
  }
  const said = page.getByRole('status', { name: 'Last scan' })
  for (const [i, n] of speakers.entries()) {
    await typeIn(n)
    await expect(said).toHaveText(`${n} ${speaker}: ${i + 1} of 3 out.`)
  }
  const speakerRow = pickRow(page, speaker)
  const cableRow = pickRow(page, cable)
  const countOut = cableRow.getByRole('form', { name: `Count out ${cable}` })
  // Part of a count is typed in place, and saved as the field is left: Enter here (Colly, 13 November 2026).
  await countOut.getByLabel('How many').fill('20')
  await countOut.getByLabel('How many').press('Enter')
  await expect(page.locator('.pick-total')).toHaveText('All 23 out: ready to load.')
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // Back, with no signal.
  await context.setOffline(true)
  // Said at once, not a minute later when the live connection is given up on (audit, 5 November 2026, finding 34).
  await expect(page.locator('.conn')).toContainText('No signal', { timeout: 5_000 })
  // On a phone the way is changed from the pick bar's More (ADR 0272).
  await page.getByRole('region', { name: 'Next' }).getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Coming back' }).click()
  await typeIn(speakers[0]!)
  await expect(said).toHaveText(`${speakers[0]} ${speaker} back: 1 of 3 back.`)
  // It came back with a blown driver.
  await page.getByRole('button', { name: `Report damage to ${speakers[0]}` }).click()
  const damage = page.getByRole('form', { name: `Report ${speakers[0]} damaged` })
  await damage.getByRole('button', { name: 'Report damage' }).click()
  await expect(damage.locator('.alert')).toHaveText("Say what's wrong, for whoever repairs it.")
  await damage.getByLabel("What's wrong").fill('Blown driver')
  await damage.getByRole('button', { name: 'Report damage' }).click()
  await expect(damage).toHaveCount(0)
  // Said where the eye already is, and not offered again (audit, 20 October 2026, finding 42).
  await expect(said).toHaveText(`${speakers[0]} reported damaged: can't go out until it's fixed.`)
  await expect(page.getByRole('button', { name: `Report damage to ${speakers[0]}` })).toHaveCount(0)
  // Its row among what's back says so in the bad flag, and that it's still only on this phone, as the answer does (UX sweep,
  // 6 November 2026, move 3).
  await expect(page.locator('.said', { has: said }).locator('.pill')).toHaveText('Waiting to sync')
  await speakerRow.locator('.back-items summary').click()
  const backRow = speakerRow.locator('.back-damage .item-row', { hasText: speakers[0]! })
  await expect(backRow.locator('p')).toHaveText(`Damaged, can't go out · ${bay}`)
  await expect(backRow.locator('.flag.bad')).toHaveText("Damaged, can't go out")
  await expect(backRow.locator('.pill')).toHaveText('Waiting to sync')
  // The grey dashed one, not amber.
  await expect(backRow.locator('.pill')).toHaveClass(/\bwaiting\b/)
  // The second speaker didn't come back.
  await speakerRow
    .getByRole('list', { name: 'Still out' })
    .locator('li', { hasText: speakers[1]! })
    .getByRole('button', { name: 'Missing' })
    .click()
  await expect(speakerRow.locator('.count')).toHaveText('1 back, 1 still out, 1 missing')
  const missingRow = speakerRow.getByRole('list', { name: 'Missing' }).locator('.item-row')
  await expect(missingRow.getByRole('link')).toHaveText(speakers[1]!)
  await expect(missingRow.locator('.flag.bad')).toHaveText('Missing')
  await expect(missingRow.locator('.pill')).toHaveText('Waiting to sync')
  await expect(said).toHaveText(`${speakers[1]} marked missing. Scan it when it turns up and it's marked found.`)
  // At once, with Undo rather than a question first (audit, 20 October 2026, finding 40): undone, it's out again; then missing after all.
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(said).toHaveText(`Undone: ${speakers[1]} isn't missing: it's out with ${job} again.`)
  await expect(speakerRow.locator('.count')).toHaveText('1 back, 2 still out')
  await speakerRow
    .getByRole('list', { name: 'Still out' })
    .locator('li', { hasText: speakers[1]! })
    .getByRole('button', { name: 'Missing' })
    .click()
  await expect(speakerRow.locator('.count')).toHaveText('1 back, 1 still out, 1 missing')
  // 17 cables back, 3 missing, and 2 of those back are cut.
  const countBack = cableRow.getByRole('form', { name: `Count back ${cable}` })
  await countBack.getByLabel('How many').fill('17')
  await countBack.getByLabel('How many').press('Enter')
  await expect(cableRow.locator('.count')).toHaveText('17 back, 3 still out')
  await countBack.getByLabel('How many').fill('3')
  await countBack.getByRole('button', { name: 'Missing' }).click()
  await expect(cableRow.locator('.count')).toHaveText('17 back, 3 missing')
  await cableRow.getByRole('button', { name: `Report damage to counted ${cable}` }).click()
  const cut = page.getByRole('form', { name: `Report ${cable} damaged` })
  await cut.getByLabel('How many').fill('2')
  await cut.getByLabel("What's wrong").fill('Cut near the plug')
  await cut.getByRole('button', { name: 'Report damage' }).click()
  await expect(cut).toHaveCount(0)
  await expect(said).toHaveText(`2 × ${cable} reported damaged: can't go out until they're fixed.`)
  await expect(page.locator('.pick-total')).toHaveText('18 back, 1 still out, 4 missing')
  await expect(page.locator('.conn')).toContainText('No signal')
  await page.screenshot(shot('faults-back'))

  // Signal back; the missing speaker turns up in the van and is scanned: found.
  await signalBack(context, page)
  await expect(missingRow.locator('.pill')).toHaveCount(0)
  await expect(backRow.locator('.pill')).toHaveCount(0)
  await expect(backRow.locator('.flag.bad')).toHaveText("Damaged, can't go out")
  await typeIn(speakers[1]!)
  await expect(said).toHaveText(`${speakers[1]} ${speaker} isn't out, so there's nothing to bring back. It was reported missing, so it's marked found.`)
  await expect(speakerRow.locator('.count')).toHaveText('2 back, 1 still out')
  await typeIn(speakers[2]!)
  await expect(speakerRow.locator('.count')).toHaveText('All 3 back')
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // Found by its number, its row says it can't go out, not only where it's kept (UX sweep, 6 November 2026, move 3). Part of the
  // number lists it; the whole number would open its page (move 8).
  await page.goto('/#stock')
  await page.getByLabel('Find').fill(speakers[0]!.slice(-5))
  await expect(page.getByRole('list', { name: 'Items found' }).locator('.item-row', { hasText: speakers[0]! }).locator('.flag.bad')).toHaveText("Damaged, can't go out")

  // The job's kit is short by what can't go out.
  await page.goto('/#jobs')
  await page.getByRole('link', { name: job }).first().click()
  await page.getByRole('tab', { name: /^Kit/ }).click()
  await expect(page.getByRole('region', { name: 'Kit' })).toContainText('Short 1')
  await expect(page.getByRole('region', { name: 'Kit' })).toContainText('2 owned and fit to go out (1 damaged, missing or due a test)')

  // What came back wrong, set out for the client (ADR 0252): the speaker found after all isn't on it, and none has a value yet.
  const statement = page.getByRole('region', { name: 'Damage and loss' })
  // Lost kit is charged at its value, which none has yet; damage waits for the office to say (step 2).
  await expect(statement.locator('.damage-figure')).toHaveText('Came back 2 damaged and 1 missing. Charges come to €0.00, with 3 lines still to price.')
  await expect(statement.locator('.damage-lines > li')).toHaveText([
    `${speakers[0]} ${speaker}Damaged · Blown driverTo decideChangeAdd a photo`,
    `${cable} × 2Damaged · Cut near the plugTo decideChangeAdd a photo`,
    `${cable} × 3Not returnedNo valueChangeAdd a photo`,
  ])
  // A new driver for the speaker, at €180; the cut cables were worn, so nothing.
  await statement.getByRole('button', { name: `Change the charge for ${speakers[0]} ${speaker}` }).click()
  const charge = statement.getByRole('form', { name: `Charge for ${speakers[0]} ${speaker}` })
  await charge.getByRole('radio', { name: 'An amount' }).check()
  await charge.getByLabel('Amount for it').fill('180')
  await charge.getByRole('button', { name: 'Save' }).click()
  await expect(charge).toHaveCount(0)
  await statement.getByRole('button', { name: `Change the charge for ${cable}` }).first().click()
  const worn = statement.getByRole('form', { name: `Charge for ${cable}` })
  await worn.getByRole('radio', { name: 'Nothing' }).check()
  await worn.getByRole('button', { name: 'Save' }).click()
  await expect(statement.locator('.damage-figure')).toHaveText('Came back 2 damaged and 1 missing. Charges come to €180.00, with 1 line still to price.')
  await expect(statement.locator('.damage-lines > li').first()).toContainText('€180.00')
  await expect(statement.locator('.damage-lines > li').nth(1)).toContainText('No charge')
  await expect(statement.getByRole('link', { name: speakers[1]! })).toHaveCount(0)
  // VAT is off until the office turns it on, then added at 23% (Colly: "Have VAT be toggleable").
  const vat = statement.getByRole('switch', { name: /Add VAT at 23%/ })
  await expect(vat).not.toBeChecked()
  await vat.click()
  await expect(vat).toBeChecked()
  await expect(statement.locator('.damage-figure')).toHaveText('Came back 2 damaged and 1 missing. Charges come to €221.40 including VAT, with 1 line still to price.')
  await expect(statement).toContainText('On: €180.00 before VAT, and €41.40 VAT.')
  // A photo of the blown speaker, for the statement: kept with the line, not among the show's photos (step 2).
  const pictured = statement.locator('.damage-lines > li').first()
  await pictured.locator('input[type=file]').setInputFiles({ name: 'IMG_0420.png', mimeType: 'image/png', buffer: PNG })
  await expect(pictured.getByRole('list', { name: `Photos of ${speakers[0]} ${speaker}` }).getByRole('listitem')).toHaveCount(1)
  await expect(pictured.getByRole('button', { name: `Add a photo of ${speakers[0]} ${speaker}` })).toHaveText('Add another photo')
  await statement.scrollIntoViewIfNeeded()
  await page.screenshot(shot('damage-statement'))
  // Emailing it waits for the office's switch, off until launch (step 3): only the download is offered.
  await expect(statement.getByRole('button', { name: 'Email the statement' })).toHaveCount(0)
  const saved = page.waitForEvent('download')
  await statement.getByRole('button', { name: 'Download the statement' }).click()
  expect((await saved).suggestedFilename()).toBe(`Damage and loss - ${job}.pdf`)

  // With the office's switch on and the mailbox able to send (stood in for here: no Gmail in this test), Email the
  // statement opens a compose box filled in from the job (step 3). Nothing is sent; the switch goes back off.
  await page.route('**/api/assistant/mailbox', (route) =>
    route.fulfill({ json: { available: true, state: 'on', account: 'operations@sessionhire.com', problem: null, connectedAt: null, lookedAt: null, threads: 0, canSend: true, failing: [] } }),
  )
  await page.route(/\/api\/jobs\/[^/]+\/damage\/email$/, (route) =>
    route.fulfill({
      json: {
        to: ['ruairi@example.com'],
        subject: `Damage and loss from ${job}: Session Hire`,
        message: `Hi Ruairí,\n\nSome of the kit from ${job} came back damaged or didn’t come back: 2 damaged and 1 not returned. Please find the statement attached, with what each item is and what we ask for it, €221.40 including VAT in all.\n\nAny questions, just reply to this email.\n\nKind regards,\nSession Hire`,
        from: 'operations@sessionhire.com',
        fileName: `Damage and loss - ${job}.pdf`,
        canSend: false,
        why: '1 line is charged at what it costs to replace, but the stock list has no value for it. Give the product a value, or type an amount.',
        me: null,
      },
    }),
  )
  await page.goto('/#admin/connections')
  const damageSwitch = page.getByRole('switch', { name: /Send damage statements by email from operations@/ })
  await expect(damageSwitch).not.toBeChecked()
  await damageSwitch.click()
  await expect(damageSwitch).toBeChecked()
  await page.goto('/#jobs')
  await page.getByRole('link', { name: job }).first().click()
  await page.getByRole('tab', { name: /^Kit/ }).click()
  const emailIt = statement.getByRole('button', { name: 'Email the statement' })
  await emailIt.click()
  const compose = statement.getByRole('form', { name: 'Email the statement' })
  await expect(compose.getByLabel('To')).toHaveValue('ruairi@example.com')
  await expect(compose).toContainText('has no value for it')
  await expect(compose.getByRole('button', { name: 'Send' })).toBeDisabled()
  await compose.scrollIntoViewIfNeeded()
  await page.screenshot(shot('damage-email'))
  await compose.getByRole('button', { name: 'Cancel' }).click()
  await expect(emailIt).toBeVisible()
  await page.goto('/#admin/connections')
  await damageSwitch.click()
  await expect(damageSwitch).not.toBeChecked()
  await page.unrouteAll()

  // Stock's Repairs page.
  await page.goto('/#stock/repairs')
  const repairs = page.getByRole('region', { name: 'Repairs open' })
  await expect(repairs.getByRole('heading', { level: 2 })).toHaveText(/^Repairs open \(\d+\)$/)
  await expect(repairs.getByRole('listitem', { name: `${speakers[0]} ${speaker}` })).toContainText("Damaged, can't go out")
  await expect(repairs.getByRole('listitem', { name: `2 × ${cable}` })).toContainText('Cut near the plug')
  await expect(repairs.getByRole('listitem', { name: `3 × ${cable}` })).toContainText(`Missing · From ${job}`)
  await expect(repairs.getByRole('listitem', { name: `${speakers[1]} ${speaker}` })).toHaveCount(0)
  // What can't go out first, each kind under its own heading, and one quiet way into sorting each out (audit, 20 October 2026, finding 93).
  await expect(repairs.locator('.repair-group h3').first()).toHaveText(/^Damaged, can't go out \(\d+\)$/)
  await expect(repairs.locator('.repair-group h3').last()).toHaveText(/^Missing \(\d+\)$/)
  const blown = repairs.getByRole('listitem', { name: `${speakers[0]} ${speaker}` })
  await expect(blown.getByRole('button', { name: 'Mark fixed' })).toHaveCount(0)
  await blown.getByRole('button', { name: 'Sort it out' }).click()
  await expect(blown.getByRole('button', { name: 'Mark fixed' })).toBeVisible()

  // Fixed on the bench.
  await repairs.getByRole('link', { name: `${speakers[0]} ${speaker}` }).click()
  await expect(page.locator('.facts')).toContainText("FaultDamaged, can't go out: Blown driver")
  await page.getByRole('tab', { name: /^Faults/ }).click()
  const faults = page.getByRole('region', { name: 'Faults' })
  await faults.getByRole('button', { name: 'Change details' }).click()
  await faults.getByLabel("What's wrong").fill('Blown driver, rattles at high level')
  await faults.getByLabel('Repair notes').fill('New driver fitted, €180')
  await faults.getByRole('button', { name: 'Save' }).click()
  await expect(faults.locator('.notes')).toHaveText('Blown driver, rattles at high level')
  await expect(faults.locator('.repair')).toHaveText('Repair notes: New driver fitted, €180')
  await expect(page.locator('.facts')).toContainText("FaultDamaged, can't go out: Blown driver, rattles at high level")
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.screenshot(shot('faults-item'))
  await faults.getByRole('button', { name: 'Mark fixed' }).click()
  await faults.getByRole('button', { name: 'Mark it fixed' }).click()
  await expect(page.locator('.facts')).not.toContainText('Fault')
  await expect(faults.locator('summary')).toHaveText('One before')

  // The missing cables written off: off the count.
  await page.goto('/#stock/repairs')
  await repairs.getByRole('link', { name: `3 × ${cable}` }).click()
  await page.getByRole('tab', { name: /^Faults/ }).click()
  const cableFaults = page.getByRole('region', { name: 'Faults' })
  const cableFault = cableFaults.getByRole('listitem', { name: `3 × ${cable}` })
  await cableFault.getByRole('button', { name: 'Write off' }).click()
  // Asked in the card first, with what will happen.
  await expect(cableFault.getByRole('group', { name: `Write off 3 × ${cable}? They're taken off the count, and it's kept in the history.` })).toBeVisible()
  await cableFault.getByRole('button', { name: 'Write it off' }).click()
  await page.getByRole('tab', { name: /^Details/ }).click()
  await expect(page.locator('.facts')).toContainText("In all17 · 2 can't go out")
  await expect(page.locator('.conn')).toHaveText('Up to date')
})
