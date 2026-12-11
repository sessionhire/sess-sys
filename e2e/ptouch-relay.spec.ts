import { expect, test } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { FakeP900w } from '../server/test/fake-p900w.ts'

/**
 * The Brother relay (ADR 0278). Admin › Connections › Brother relay turns it
 * on and downloads the relay program; the program, run as the warehouse
 * computer would run it, connects out to the app and carries a check to a
 * pretend PT-P900W on a TCP port (server/test/fake-p900w.ts), which answers
 * with an 8.8 mm tube in it. Then a phone in a browser that can't reach a
 * printer itself (no app, no USB) prints a cable's labels through it.
 * Off again at the end, since the test server is shared.
 */

const phoneSize = { width: 390, height: 844 }
/** A folder to save screenshots in, for the pull request. */
const SHOTS = process.env.PRINTER_SHOTS
const noUsb = () => {
  Object.defineProperty(Navigator.prototype, 'usb', { get: () => undefined, configurable: true })
}

test('the relay program connects out, checks the PT-P900W, and prints from a phone', async ({ page }) => {
  const printer = await new FakeP900w().listen()
  let relay: ChildProcess | undefined
  await page.addInitScript(noUsb)
  await page.setViewportSize(phoneSize)
  await page.goto('/#admin/connections')
  const card = page.getByRole('region', { name: 'Brother relay' })
  try {
    await card.getByRole('switch', { name: /Use a relay for the Brother/ }).check()
    const [download] = await Promise.all([page.waitForEvent('download'), card.getByRole('button', { name: 'Download the relay program' }).click()])
    expect(download.suggestedFilename()).toBe('session-hire-relay.mjs')
    const file = (await download.path())!
    expect(readFileSync(file, 'utf8')).toMatch(/^const SETUP = \{"app":"http:\/\/localhost:\d+","key":"[\w-]+"\}$/m)
    await expect(card).toContainText("It holds the relay's key")
    await expect(card.locator('.printer-line')).toContainText('Not connected')

    relay = spawn(process.execPath, [file, printer.address], { stdio: 'ignore' })
    await expect(card.locator('.printer-line')).toContainText('Connected', { timeout: 20_000 })
    await expect(card.locator('.printer-line')).toContainText(`to the printer at ${printer.address}`)
    await card.getByRole('button', { name: 'Check the printer' }).click()
    await expect(card.getByRole('status')).toContainText('Brother PT-P900W answered')
    await expect(card.getByRole('status')).toContainText('8.8 mm')
    if (SHOTS) await card.screenshot({ path: `${SHOTS}/7-brother-relay-admin-phone.png` })

    // A cable's own labels, printed through the relay from a phone's browser.
    const name = `XLR ${Math.random().toString(36).slice(2, 8)} 5 m`
    await page.goto('/#stock')
    await expect(page.locator('.conn')).toHaveText('Up to date')
    await page.getByRole('button', { name: 'New product' }).click()
    const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
    await form.getByLabel('Name').fill(name)
    await form.getByRole('button', { name: 'Add product' }).click()
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
    await page.getByRole('tab', { name: 'Cable labels' }).click()
    const labels = page.getByRole('region', { name: 'Heat-shrink labels' })
    await labels.getByLabel('Tube or tape in the printer').selectOption('p900w:hs2-8.8')
    const print = labels.getByRole('button', { name: 'Print 2 labels on PT-P900W (relay)' })
    await print.click()
    await expect(labels.getByRole('status')).toHaveText('Printed 2 labels on PT-P900W (relay).', { timeout: 30_000 })
    expect(printer.printed).toHaveLength(2)
    if (SHOTS) await labels.screenshot({ path: `${SHOTS}/8-brother-relay-print-phone.png` })

    // The 23.6 mm tube is in it now: nothing prints, and the labels are remade for that tube.
    printer.media = { width: 24, kind: 0x11 }
    await print.click()
    await expect(labels.getByRole('status')).toContainText('has heat-shrink tube 23.6 mm')
    await expect(labels.getByLabel('Tube or tape in the printer')).toHaveValue('p900w:hs2-23.6')
    expect(printer.printed).toHaveLength(2)
  } finally {
    relay?.kill()
    printer.close()
    await page.goto('/#admin/connections')
    const off = page.getByRole('region', { name: 'Brother relay' }).getByRole('switch', { name: /Use a relay for the Brother/ })
    if (await off.isChecked()) await off.uncheck()
  }
})
