import { expect, test } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createServer, type AddressInfo, type Socket } from 'node:net'

/**
 * The Brother relay (ADR 0278). Admin › Connections › Brother relay turns it
 * on and downloads the relay program; the program, run as the warehouse
 * computer would run it, connects out to the app and carries a check to a
 * pretend PT-P900W on a TCP port, which answers with an 8.8 mm tube in it.
 * Off again at the end, since the test server is shared.
 */

const phoneSize = { width: 390, height: 844 }
/** A folder to save screenshots in, for the pull request. */
const SHOTS = process.env.PRINTER_SHOTS

test('the relay program connects out, and checks the PT-P900W for the app', async ({ page }) => {
  const sockets = new Set<Socket>()
  const printer = createServer((socket) => {
    sockets.add(socket)
    let got: number[] = []
    socket.on('data', (chunk) => {
      got = [...got, ...chunk].slice(-3)
      if (got[0] === 0x1b && got[1] === 0x69 && got[2] === 0x53) {
        const s = Buffer.alloc(32)
        s.set([0x80, 0x20, 0x42, 0x30, 0x6f])
        s[10] = 9
        s[11] = 0x11
        socket.write(s)
      }
    })
  })
  await new Promise<void>((r) => printer.listen(0, '127.0.0.1', r))
  const at = `127.0.0.1:${(printer.address() as AddressInfo).port}`
  let relay: ChildProcess | undefined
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

    relay = spawn(process.execPath, [file, at], { stdio: 'ignore' })
    await expect(card.locator('.printer-line')).toContainText('Connected', { timeout: 20_000 })
    await expect(card.locator('.printer-line')).toContainText(`to the printer at ${at}`)
    await card.getByRole('button', { name: 'Check the printer' }).click()
    await expect(card.getByRole('status')).toContainText('Brother PT-P900W answered')
    await expect(card.getByRole('status')).toContainText('8.8 mm')
    if (SHOTS) await card.screenshot({ path: `${SHOTS}/7-brother-relay-admin-phone.png` })
  } finally {
    relay?.kill()
    for (const s of sockets) s.destroy()
    printer.close()
    await page.goto('/#admin/connections')
    const off = page.getByRole('region', { name: 'Brother relay' }).getByRole('switch', { name: /Use a relay for the Brother/ })
    if (await off.isChecked()) await off.uncheck()
  }
})
