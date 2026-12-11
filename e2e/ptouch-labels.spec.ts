import { expect, test } from '@playwright/test'

/**
 * Heat-shrink labels on a Brother P-touch (ADR 0277), in a browser: a
 * product's Cable labels tab shows the label as the printer's dots for the
 * tube picked, remembers the tube, and, in a browser without serial ports
 * (Safari, Firefox), says where it prints from. In Chrome on a desk it
 * prints through a serial port over Bluetooth, here a pretend printer that
 * answers as the reference says one does. The bytes themselves are checked
 * on the encoder (shared/test/ptouch.test.ts).
 */

/** Safari and Firefox have no serial ports; the test browser, being Chromium, has. */
const noSerial = () => {
  Object.defineProperty(Navigator.prototype, 'serial', { get: () => undefined, configurable: true })
}

/**
 * A P-touch paired with the computer, as Chrome hands it over: none chosen
 * until Chrome's list is answered; then it answers a status request with
 * the 8.8 mm tube in it, and each label sent with "printed". What it was
 * sent is kept on window.ptouchHeard.
 */
const pretendPrinter = () => {
  const heard: number[] = []
  ;(window as unknown as { ptouchHeard: number[] }).ptouchHeard = heard
  let chosen = false
  let say: ReadableStreamDefaultController<Uint8Array> | undefined
  const status = (type: number) => {
    const b = new Uint8Array(32)
    b.set([0x80, 0x20, 0x42], 0)
    b[10] = 9 // width
    b[11] = 0x11 // heat-shrink 2:1
    b[18] = type
    return b
  }
  const port = {
    getInfo: () => ({ bluetoothServiceClassId: '00001101-0000-1000-8000-00805f9b34fb' }),
    readable: null as ReadableStream<Uint8Array> | null,
    writable: null as WritableStream<Uint8Array> | null,
    async open() {
      port.readable = new ReadableStream({ start: (c) => void (say = c) })
      port.writable = new WritableStream({
        write(chunk) {
          heard.push(...chunk)
          const end = chunk.slice(-3)
          if (end[0] === 0x1b && end[1] === 0x69 && end[2] === 0x53) say?.enqueue(status(0))
          if (chunk[chunk.length - 1] === 0x1a) {
            let labels = 0
            for (let i = 0; i + 2 < chunk.length; i++) if (chunk[i] === 0x1b && chunk[i + 1] === 0x69 && chunk[i + 2] === 0x7a) labels++
            for (let i = 0; i < labels; i++) say?.enqueue(status(1))
          }
        },
      })
    },
    async close() {
      port.readable = port.writable = null
    },
  }
  Object.defineProperty(Navigator.prototype, 'serial', {
    configurable: true,
    get: () => ({
      getPorts: async () => (chosen ? [port] : []),
      requestPort: async () => {
        chosen = true
        return port
      },
    }),
  })
}

const phoneSize = { width: 390, height: 844 }
const tag = () => Math.random().toString(36).slice(2, 8).toUpperCase()

test('the heat-shrink card shows the label for the tube picked and says it prints from the app', async ({ browser }) => {
  const name = `Mains lead 5 m ${tag()}`
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.addInitScript(noSerial)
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
  await expect(tube).toHaveValue('hs2-8.8')
  const label = card.getByRole('img', { name: /^The label as it prints, \d+ mm long$/ })
  await expect(label).toBeVisible()
  // The 8.8 mm tube is 62 dots across, 48 of them printed; the label's length, colour, code and bars run along it.
  const small = await label.evaluate((c: HTMLCanvasElement) => ({ w: c.width, h: c.height }))
  expect(small.h).toBe(62)
  expect(small.w).toBeGreaterThan(200)
  await expect(card.getByText('Prints from the Session Hire app on an iPhone or Android phone')).toBeVisible()
  await expect(card.getByRole('button', { name: /^Print/ })).toHaveCount(0)

  // A wider tube draws more dots across, and is remembered for next time.
  await tube.selectOption('hs2-17.7')
  await expect.poll(() => label.evaluate((c: HTMLCanvasElement) => c.height)).toBe(126)
  await page.reload()
  await page.getByRole('tab', { name: 'Cable labels' }).click()
  await expect(page.getByRole('region', { name: 'Heat-shrink labels' }).getByLabel('Tube or tape in the printer')).toHaveValue('hs2-17.7')
})

test('several cables go in one heat-shrink run, two labels each, and tape can be a flag', async ({ browser }) => {
  const id = tag()
  const names = [`XLR ${id} 5 m`, `XLR ${id} 10 m`]
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.addInitScript(noSerial)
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
  await run.getByLabel('Tube or tape in the printer').selectOption('tze-12')
  const straight = await one.evaluate((c: HTMLCanvasElement) => c.width)
  await run.getByLabel('A flag round the cable').check()
  await expect.poll(() => one.evaluate((c: HTMLCanvasElement) => c.width)).toBeGreaterThan(straight * 2)
  await expect(run.getByLabel('A flag round the cable')).toBeVisible()
  await run.getByLabel('Tube or tape in the printer').selectOption('hs2-8.8')
  await expect(run.getByLabel('A flag round the cable')).toHaveCount(0)
})

test('Chrome on a desk prints to a printer paired by Bluetooth, once it has been chosen', async ({ browser }) => {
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
  await expect(card.getByText('pair it in this computer’s Bluetooth settings, then choose it here')).toBeVisible()
  await card.getByRole('button', { name: 'Choose the printer' }).click()
  const print = card.getByRole('button', { name: 'Print 2 labels on Brother P-touch' })
  await expect(print).toBeVisible()
  await expect(card.getByRole('button', { name: 'Choose another printer' })).toBeVisible()

  await print.click()
  await expect(card.getByText('Printed 2 labels on Brother P-touch.')).toBeVisible()
  const heard = await page.evaluate(() => (window as unknown as { ptouchHeard: number[] }).ptouchHeard)
  // Asked how it is first, then two labels, the last ending the job.
  expect(heard.slice(100, 105)).toEqual([0x1b, 0x40, 0x1b, 0x69, 0x53])
  expect(heard.at(-1)).toBe(0x1a)

  // The wrong tube picked: the printer says what it has, and the labels are made for that.
  await card.getByLabel('Tube or tape in the printer').selectOption('hs2-17.7')
  await card.getByRole('button', { name: /^Print 2 labels/ }).click()
  await expect(card.getByRole('status').filter({ hasText: /in it, not/ })).toBeVisible()
  await expect(card.getByLabel('Tube or tape in the printer')).toHaveValue('hs2-8.8')
})
