import { expect, test } from './test.js'

/**
 * Heat-shrink labels on a Brother P-touch (ADR 0277), in a browser: a
 * product's Cable labels tab shows the label as the printer's dots for the
 * tube picked, remembers the tube, and, in a browser without WebUSB
 * (Safari, Firefox), says where it prints from. In Chrome on a desk it
 * prints over the printer's USB cable, here a pretend PT-P900W that answers
 * as Brother's reference says one does. The bytes themselves are checked on
 * the encoder (shared/test/ptouch.test.ts).
 */

/** Safari and Firefox have no WebUSB; the test browser, being Chromium, has. */
const noUsb = () => {
  Object.defineProperty(Navigator.prototype, 'usb', { get: () => undefined, configurable: true })
}

/**
 * A PT-P900W on the computer's USB, as Chrome hands it over: none chosen
 * until Chrome's list is answered; then it answers a status request with
 * the 8.8 mm tube in it, and each label sent with "printed". What it was
 * sent is kept on window.ptouchHeard.
 */
const pretendPrinter = () => {
  const heard: number[] = []
  ;(window as unknown as { ptouchHeard: number[] }).ptouchHeard = heard
  let chosen = false
  const waiting: number[] = []
  const status = (type: number) => {
    const b = new Array<number>(32).fill(0)
    b.splice(0, 5, 0x80, 0x20, 0x42, 0x30, 0x6f)
    b[10] = 9 // width
    b[11] = 0x11 // heat-shrink 2:1
    b[18] = type
    return b
  }
  const device = {
    vendorId: 0x04f9,
    productName: 'PT-P900W',
    opened: false,
    configuration: {
      interfaces: [
        {
          interfaceNumber: 0,
          alternate: {
            interfaceClass: 7,
            endpoints: [
              { endpointNumber: 1, direction: 'in', type: 'bulk' },
              { endpointNumber: 2, direction: 'out', type: 'bulk' },
            ],
          },
        },
      ],
    },
    async open() {
      device.opened = true
    },
    async close() {
      device.opened = false
    },
    async selectConfiguration() {},
    async claimInterface() {},
    async releaseInterface() {},
    async transferOut(_ep: number, chunk: Uint8Array) {
      heard.push(...chunk)
      const end = chunk.slice(-3)
      if (end[0] === 0x1b && end[1] === 0x69 && end[2] === 0x53) waiting.push(...status(0))
      if (chunk[chunk.length - 1] === 0x1a) {
        let labels = 0
        for (let i = 0; i + 2 < heard.length; i++) if (heard[i] === 0x1b && heard[i + 1] === 0x69 && heard[i + 2] === 0x7a) labels++
        for (let i = 0; i < labels; i++) waiting.push(...status(1))
      }
      return { status: 'ok' }
    },
    async transferIn(_ep: number, length: number) {
      if (!device.opened) throw new Error('closed')
      const bytes = waiting.splice(0, length)
      return { status: 'ok', data: new DataView(Uint8Array.from(bytes).buffer) }
    },
  }
  Object.defineProperty(Navigator.prototype, 'usb', {
    configurable: true,
    get: () => ({
      getDevices: async () => (chosen ? [device] : []),
      requestDevice: async () => {
        chosen = true
        return device
      },
    }),
  })
}

const phoneSize = { width: 390, height: 844 }
const tag = () => Math.random().toString(36).slice(2, 8).toUpperCase()

test('the heat-shrink card shows the label for the tube picked and says it prints from the app', async ({ browser }) => {
  const name = `Mains lead 5 m ${tag()}`
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.addInitScript(noUsb)
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.getByRole('button', { name: 'New product' }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
  await form.getByLabel('Name').fill(name)
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()

  await page.getByRole('tab', { name: 'Cable labels' }).click()
  const card = page.getByRole('region', { name: 'Heat-shrink labels' })
  const tube = card.getByLabel('Tube or tape in the printer')
  await expect(card.getByLabel('Brother printer')).toHaveValue('p900w')
  await expect(tube).toHaveValue('p900w:hs2-11.7')
  await expect(tube.locator('option:checked')).toHaveText('Heat-shrink tube 11.7 mm (2:1) · cable 3.6 to 7.0 mm')
  const label = card.getByRole('img', { name: /^The label as it prints, \d+ mm long$/ })
  await expect(label).toBeVisible()
  // On the P900W the 11.7 mm tube is 166 dots across, 132 of them printed; the label's length, colour, code and bars run along it.
  const small = await label.evaluate((c: HTMLCanvasElement) => ({ w: c.width, h: c.height }))
  expect(small.h).toBe(166)
  expect(small.w).toBeGreaterThan(400)
  await expect(card.getByText('Prints from the Session Hire app on an iPhone or Android phone, from Chrome on a computer')).toBeVisible()
  await expect(card.getByRole('button', { name: /^Print/ })).toHaveCount(0)

  // A wider tube draws more dots across, and is remembered for next time.
  await tube.selectOption('p900w:hs2-17.7')
  await expect.poll(() => label.evaluate((c: HTMLCanvasElement) => c.height)).toBe(250)
  // The E560BT prints half as fine: the same tube is 126 dots across.
  await card.getByLabel('Brother printer').selectOption('e560bt')
  await expect(tube).toHaveValue('e560bt:hs2-17.7')
  await expect.poll(() => label.evaluate((c: HTMLCanvasElement) => c.height)).toBe(126)
  await page.reload()
  await page.getByRole('tab', { name: 'Cable labels' }).click()
  await expect(page.getByRole('region', { name: 'Heat-shrink labels' }).getByLabel('Tube or tape in the printer')).toHaveValue('e560bt:hs2-17.7')
})

test('several cables go in one heat-shrink run, two labels each, and tape can be a flag', async ({ browser }) => {
  const id = tag()
  const names = [`XLR ${id} 5 m`, `XLR ${id} 10 m`]
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.addInitScript(noUsb)
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  for (const name of names) {
    await page.goto('/#stock')
    await page.getByRole('button', { name: 'New product' }).click()
    const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
    await form.getByLabel('Name').fill(name)
    await form.getByRole('button', { name: 'Add product' }).click()
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  }

  await page.goto('/#stock/labels')
  const run = page.getByRole('region', { name: 'Heat-shrink labels for several cables' })
  await run.getByLabel('Find a cable').fill(`XLR ${id}`)
  const found = run.getByRole('list', { name: 'Found' })
  await expect(found.getByRole('listitem')).toHaveCount(2)
  await found.getByRole('button', { name: /^Add / }).first().click()
  await run.getByLabel('Find a cable').fill(`XLR ${id}`)
  await found.getByRole('button', { name: /^Add / }).first().click()
  const chosen = run.getByRole('list', { name: 'In the run' })
  await expect(chosen.getByRole('listitem')).toHaveCount(2)
  await expect(chosen.getByRole('img', { name: /label as it prints/ })).toHaveCount(2)
  await expect(run.getByText('4 labels for 2 cables.')).toBeVisible()

  // Three for the first, then the second taken out.
  await chosen.getByRole('spinbutton').first().fill('3')
  await expect(run.getByText('5 labels for 2 cables.')).toBeVisible()
  await chosen
    .getByRole('button', { name: /^Remove / })
    .last()
    .click()
  await expect(run.getByText('3 labels for 1 cable.')).toBeVisible()
  await expect(run.getByText('Prints from the Session Hire app')).toBeVisible()

  // On tape, a flag: the label twice with the round between, so more than twice as long.
  const one = chosen.getByRole('img', { name: /label as it prints/ })
  await run.getByLabel('Tube or tape in the printer').selectOption('p900w:tze-12')
  const straight = await one.evaluate((c: HTMLCanvasElement) => c.width)
  await run.getByLabel('A flag round the cable').check()
  await expect.poll(() => one.evaluate((c: HTMLCanvasElement) => c.width)).toBeGreaterThan(straight * 2)
  await expect(run.getByLabel('A flag round the cable')).toBeVisible()
  await run.getByLabel('Tube or tape in the printer').selectOption('p900w:hs2-8.8')
  await expect(run.getByLabel('A flag round the cable')).toHaveCount(0)
})

test('Chrome on a desk prints to the P900W on its USB cable, once it has been chosen', async ({ browser }) => {
  const name = `Speakon 10 m ${tag()}`
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  await page.addInitScript(pretendPrinter)
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.getByRole('button', { name: 'New product' }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
  await form.getByLabel('Name').fill(name)
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  await page.getByRole('tab', { name: 'Cable labels' }).click()
  const card = page.getByRole('region', { name: 'Heat-shrink labels' })

  // None chosen yet: say how, and let Chrome ask.
  await expect(card.getByText('Plug the Brother into this computer with its USB cable')).toBeVisible()

  // Chrome on a phone can reach a printer on its own cable too, but nobody works that way: there it says where the Brother
  // prints from, and the cable is the quiet second thing (audit of 1 January 2027).
  const held = await (await browser.newContext({ viewport: phoneSize, hasTouch: true, isMobile: true })).newPage()
  await held.addInitScript(pretendPrinter)
  await held.goto(page.url())
  await held.getByRole('tab', { name: 'Cable labels' }).click()
  const heldCard = held.getByRole('region', { name: 'Heat-shrink labels' })
  await expect(
    heldCard.getByText('The Brother prints from the Session Hire app on this phone, or from Chrome on a computer with the printer on its USB cable.'),
  ).toBeVisible()
  await expect(heldCard.getByText('Plug the Brother into')).toHaveCount(0)
  await heldCard.getByRole('button', { name: 'It’s on this phone’s USB cable' }).click()
  await expect(heldCard.getByRole('button', { name: /^Print 2 labels on PT-P900W/ })).toBeVisible()
  await held.context().close()

  await card.getByRole('button', { name: 'Choose the printer' }).click()
  // The pretend printer has the 8.8 mm tube in it.
  await card.getByLabel('Tube or tape in the printer').selectOption('p900w:hs2-8.8')
  const print = card.getByRole('button', { name: 'Print 2 labels on PT-P900W' })
  await expect(print).toBeVisible()
  await expect(card.getByRole('button', { name: 'Choose another printer' })).toBeVisible()

  await print.click()
  await expect(card.getByText('Printed 2 labels on PT-P900W.')).toBeVisible()
  const heard = await page.evaluate(() => (window as unknown as { ptouchHeard: number[] }).ptouchHeard)
  // Asked how it is first, after the P900's 200 nulls, then two labels, the last ending the job.
  expect(heard.slice(200, 205)).toEqual([0x1b, 0x40, 0x1b, 0x69, 0x53])
  expect(heard.at(-1)).toBe(0x1a)

  // The wrong tube picked: the printer says what it has, and the labels are made for that.
  await card.getByLabel('Tube or tape in the printer').selectOption('p900w:hs2-17.7')
  await card.getByRole('button', { name: /^Print 2 labels/ }).click()
  await expect(card.getByRole('status').filter({ hasText: /in it, not/ })).toBeVisible()
  await expect(card.getByLabel('Tube or tape in the printer')).toHaveValue('p900w:hs2-8.8')

  // The other printer picked: the P900W says which it is, and the labels are made for it.
  await card.getByLabel('Brother printer').selectOption('e560bt')
  await card.getByRole('button', { name: /^Print 2 labels/ }).click()
  await expect(card.getByRole('status').filter({ hasText: 'is a Brother PT-P900W, not the Brother PT-E560BT picked' })).toBeVisible()
  await expect(card.getByLabel('Brother printer')).toHaveValue('p900w')
})

test('the phone app keeps the P900W’s address on the Wi-Fi, typed once for every phone', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  // The Android app's bridge, so the page takes itself for the app.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>
    w.androidBridge = { postMessage: () => undefined }
    w.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' }
  })
  const name = `Powercon 3 m ${tag()}`
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.getByRole('button', { name: 'New product' }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
  await form.getByLabel('Name').fill(name)
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  await page.getByRole('tab', { name: 'Cable labels' }).click()
  const card = page.getByRole('region', { name: 'Heat-shrink labels' })

  // In the app only the P900W prints, over the Wi-Fi: there's no other Brother to pick.
  await expect(card.getByLabel('Tube or tape in the printer')).toBeVisible()
  await expect(card.getByLabel('Brother printer')).toHaveCount(0)
  const address = card.getByLabel('The printer’s address on the Wi-Fi')
  // Asked for at once when no phone has typed it yet; a run of this test before leaves one, to change.
  const change = card.getByRole('button', { name: 'Change the printer’s address' })
  await expect(address.or(change)).toBeVisible()
  if (await change.isVisible()) await change.click()
  await address.fill('not an address')
  await expect(card.getByRole('button', { name: 'Use this address' })).toBeDisabled()
  await address.fill('192.168.1.50')
  await card.getByRole('button', { name: 'Use this address' }).click()
  await expect(card.getByRole('button', { name: 'Print 2 labels on 192.168.1.50' })).toBeVisible()

  // Kept, and changed in place.
  await page.reload()
  await page.getByRole('tab', { name: 'Cable labels' }).click()
  await card.getByRole('button', { name: 'Change the printer’s address' }).click()
  await address.fill('10.0.0.9:9101')
  await card.getByRole('button', { name: 'Use this address' }).click()
  await expect(card.getByRole('button', { name: 'Print 2 labels on 10.0.0.9:9101' })).toBeVisible()

  // Kept for every phone, not on this one alone: with this phone's own note of it gone, it's still there.
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.evaluate(() => localStorage.removeItem('sh.ptouch'))
  await page.reload()
  await page.getByRole('tab', { name: 'Cable labels' }).click()
  await expect(card.getByRole('button', { name: 'Print 2 labels on 10.0.0.9:9101' })).toBeVisible()
})
