import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { FakeZt411 } from '../server/test/fake-zt411.ts'

/**
 * The label printer over the internet (ADR 0191). Admin › Connections ›
 * Label printer turns it on and makes the setup file; a pretend ZT411
 * (server/test/fake-zt411.ts, keeping to WebLink as Zebra describes it)
 * connects with the password in it. Then a run's page, on a phone, shows the
 * printer ready beside Print and prints on it, and shows the head open as
 * soon as the printer says. Off again at the end, since the test server is
 * shared and the Browser Print tests expect it off.
 */

const phoneSize = { width: 390, height: 844 }
const sh = (n: number) => `SH-${String(n).padStart(6, '0')}`
/** A folder to save screenshots in, for the pull request. */
const SHOTS = process.env.PRINTER_SHOTS

async function newRun(page: Page, count: number): Promise<number> {
  await page.goto('/#stock/labels')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const form = page.getByRole('form', { name: 'Set numbers aside' })
  await form.getByLabel('How many labels').fill(String(count))
  await form.getByLabel('What for').fill('Printer over the internet')
  await form.getByRole('button', { name: 'Set numbers aside' }).click()
  await form.getByRole('button', { name: 'Set them aside' }).click()
  await expect(form.locator('.added')).toHaveText(/^Set aside SH-\d{6} to SH-\d{6}\.$/)
  const first = Number((await form.locator('.added a').textContent())!.split(' to ')[0]!.slice(3))
  await form.locator('.added a').click()
  return first
}

test('the ZT411 connects over the internet with its setup file, says how it is, and prints from a phone', async ({ page, baseURL }) => {
  await page.route('http://127.0.0.1:9100/**', (route) => route.abort())
  await page.route('https://127.0.0.1:9101/**', (route) => route.abort())
  await page.setViewportSize(phoneSize)
  await page.goto('/#admin/connections')
  const card = page.getByRole('region', { name: 'Label printer' })
  let zt: FakeZt411 | undefined
  try {
    await card.getByRole('switch', { name: /Print over the internet/ }).check()
    await expect(card).toContainText(`${baseURL}/api/printer/weblink/`)
    await card.getByRole('button', { name: 'Make the setup file' }).click()
    await expect(card.getByRole('group', { name: 'The setup file' })).toContainText('shown only now')
    // Served over plain http here, so there's no certificate to put in it; on the live app there is.
    await expect(card).toContainText('It has no certificate in it')
    const [download] = await Promise.all([page.waitForEvent('download'), card.getByRole('button', { name: 'Download the setup file' }).click()])
    expect(download.suggestedFilename()).toBe('label-printer-setup.zpl')
    const file = readFileSync((await download.path())!, 'utf8')
    expect(file).toContain(`! U1 setvar "weblink.ip.conn1.location" "${baseURL}/api/printer/weblink/"`)
    const password = /authentication\.add" "\S+ zt411 (\S+)"/.exec(file)![1]!

    zt = new FakeZt411({ location: `${baseURL}/api/printer/weblink/`, password, serial: '99J204700123', name: 'ZT411 warehouse' })
    await zt.connect()
    await expect(card.locator('.printer-line')).toContainText('Ready', { timeout: 20_000 })
    await expect(card.locator('.printer-line')).toContainText('ZT411 warehouse, serial 99J204700123')
    if (SHOTS) await card.screenshot({ path: `${SHOTS}/label-printer-admin-phone.png` })

    // How labels come out (step 6): chosen here, kept, and the printer told at once since it's connected.
    const output = card.getByRole('form', { name: 'How labels come out' })
    await expect(output.getByRole('radio', { name: /In a strip, to tear off/ })).toBeChecked()
    await expect(output.getByRole('button', { name: 'Save how labels come out' })).toBeDisabled()
    await output.getByRole('radio', { name: /One at a time, peeled/ }).check()
    await output.getByLabel('Darkness').fill('40')
    await output.getByRole('button', { name: 'Save how labels come out' }).click()
    await expect(output.getByRole('alert')).toContainText('Darkness is a number from 0 to 30')
    await output.getByLabel('Darkness').fill('22')
    await output.getByRole('button', { name: 'Save how labels come out' }).click()
    await expect(output.getByRole('status')).toHaveText('Kept, and the printer has been told.')
    await expect.poll(() => zt!.zpl).toContain('! U1 setvar "media.printmode" "P"\r\n! U1 setvar "print.tone" "22.0"\r\n')
    if (SHOTS) await card.screenshot({ path: `${SHOTS}/label-printer-output-phone.png` })
    // Back to a strip, as the rest of this test and the next run of it expect.
    await output.getByRole('radio', { name: /In a strip, to tear off/ }).check()
    await output.getByLabel('Darkness').fill('')
    await output.getByRole('button', { name: 'Save how labels come out' }).click()
    await expect(output.getByRole('status')).toHaveText('Kept, and the printer has been told.')

    // A product's own labels with the printer connected: one press sets its codes aside and prints them (step 5).
    const cable = `One press ${Date.now().toString(36)}`
    await page.goto('/#stock')
    await page.getByRole('button', { name: 'New product' }).click()
    const add = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
    await add.getByLabel('Name').fill(cable)
    await add.getByRole('button', { name: 'Add product' }).click()
    await expect(page.getByRole('heading', { level: 1, name: cable })).toBeVisible()
    await page.getByRole('tab', { name: /^Items/ }).click()
    const ownCard = page.getByRole('region', { name: 'Labels' })
    const own = ownCard.getByRole('form', { name: 'Set codes aside' })
    await own.getByLabel('How many labels').fill('3')
    await own.getByRole('button', { name: 'Print 3 labels' }).click()
    await expect(own.locator('.added')).toHaveText(/^Set aside \d{4}-001 to \d{4}-003\.$/, { timeout: 20_000 })
    const once = ownCard.getByRole('group', { name: 'On the label printer' })
    await expect(once.getByRole('status')).toHaveText('The printer says all 3 labels came out.', { timeout: 30_000 })
    expect((zt.zpl.match(/\^XA/g) ?? []).length).toBe(3)
    // The button that made them is gone, so a second press can't make the same labels again under new codes.
    await expect(ownCard.getByRole('button', { name: /^Print \d+ labels?$/ })).toBeDisabled()
    await expect(own.getByRole('button', { name: 'Set aside more codes' })).toBeVisible()
    // More than the product could want is said back first, with the print in the question.
    await own.getByRole('button', { name: 'Set aside more codes' }).click()
    await own.getByLabel('How many labels').fill('40')
    await own.getByRole('button', { name: 'Print 40 labels' }).click()
    await expect(own.getByRole('group', { name: /^Set aside and print 40 codes/ })).toBeVisible()
    await own.getByRole('button', { name: 'Not yet' }).click()
    if (SHOTS) await ownCard.screenshot({ path: `${SHOTS}/product-labels-one-press-phone.png` })

    // On a count (step 8): the number typed for those without a label is how many of the product's labels one press prints.
    const amp = `Count print ${Date.now().toString(36)}`
    const bay = `Bay P ${Date.now().toString(36)}`
    await page.goto('/#stock')
    await page.getByRole('button', { name: 'New product' }).click()
    await add.getByLabel('Name').fill(amp)
    await add.getByRole('button', { name: 'Add product' }).click()
    await expect(page.getByRole('heading', { level: 1, name: amp })).toBeVisible()
    const counted = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Add a count', exact: true }) })
    await counted.getByLabel('Counted at').fill(bay)
    await counted.getByLabel('How many').fill('4')
    await counted.getByRole('button', { name: 'Save count' }).click()
    await counted.getByRole('button', { name: 'Make the place' }).click()
    await expect(page.locator('.count', { hasText: bay })).toContainText('4')
    await page.goto('/#stock/places')
    const allPlaces = page.getByRole('button', { name: /^Show all \d+ places$/ })
    if (await allPlaces.isVisible()) await allPlaces.click()
    await page.locator('.job-row', { hasText: bay }).click()
    await page.getByRole('button', { name: 'Count this place' }).click()
    await expect(page.getByRole('heading', { level: 1, name: `Counting ${bay}` })).toBeVisible()
    const theirs = page.getByRole('group', { name: `Labels for ${amp}` })
    // Nothing offered until the person says how many are there: the count stays blind.
    await expect(theirs).toHaveCount(0)
    await page.locator('label.count-field', { hasText: amp }).locator('input').fill('4')
    await theirs.getByRole('button', { name: 'Print 4 labels' }).click()
    await expect(theirs.locator('.added')).toHaveText(/^Set aside \d{4}-001 to \d{4}-004\. Stick each on and scan it\.$/, { timeout: 20_000 })
    await expect(theirs.locator('.zebra-print').getByRole('status')).toHaveText('The printer says all 4 labels came out.', { timeout: 30_000 })
    expect((zt.zpl.match(/\^XA/g) ?? []).length).toBe(7)
    if (SHOTS) await page.getByRole('region', { name: 'Counted kit' }).screenshot({ path: `${SHOTS}/count-print-labels-phone.png` })
    // Opened again, the four set aside count towards the shelf: no button to print the same four under new codes.
    await page.reload()
    await expect(theirs).toContainText("4 labels set aside for it aren't on items yet.")
    await expect(theirs.getByRole('button', { name: /^Print/ })).toHaveCount(0)
    await page.getByRole('button', { name: 'Discard this count' }).click()
    await page.getByRole('button', { name: 'Discard it' }).click()

    const first = await newRun(page, 30)
    const run = page.getByRole('region', { name: 'On the label printer' })
    await expect(run.locator('.printer-line')).toContainText('Ready', { timeout: 15_000 })
    await run.getByRole('button', { name: 'Print 30 labels' }).click()
    await expect(run.getByRole('status')).toContainText('30 labels sent to ZT411 warehouse.')
    // Thirty more, after the product's three and the count's four.
    await expect.poll(() => (zt!.zpl.match(/\^XA/g) ?? []).length).toBe(37)
    // The printer's own count of labels printed went up by thirty: said, since sent alone isn't printed (ADR 0279).
    await expect(run.getByRole('status')).toHaveText('The printer says all 30 labels came out.', { timeout: 15_000 })
    // And the run knows: all printed, so printing them again is asked about first.
    await expect(page.locator('.facts')).toContainText('PrintedAll 30')
    await expect(run.getByRole('button', { name: 'Print 30 labels' })).toBeDisabled()
    expect(zt.zpl).toContain(`^FDHA,${sh(first + 29)}^FS`)
    // Browser Print isn't here, and isn't needed: no word of installing it.
    await expect(run).not.toContainText('install Zebra Browser Print')
    if (SHOTS) await run.screenshot({ path: `${SHOTS}/label-printer-ready-phone.png` })

    zt.systemStatus = '0,1,00000000,00000004,0,00000000,00000000'
    zt.alert('HEAD OPEN', 'SET')
    await expect(run.locator('.printer-line')).toContainText('Head open', { timeout: 15_000 })
    await expect(run.locator('.printer-line')).toContainText('Close the print head.')
    if (SHOTS) await run.screenshot({ path: `${SHOTS}/label-printer-head-open-phone.png` })
  } finally {
    zt?.close()
    await page.goto('/#admin/connections')
    const off = page.getByRole('region', { name: 'Label printer' }).getByRole('switch', { name: /Print over the internet/ })
    if (await off.isChecked()) await off.uncheck()
    await expect(off).not.toBeChecked()
  }
})
