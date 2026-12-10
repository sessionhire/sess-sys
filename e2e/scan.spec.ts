import { expect, test, type Page } from '@playwright/test'
import { encode } from 'uqr'

/**
 * Scanning with the camera end to end (ADR 0016), at phone size. The phone's
 * camera is stood in for by a picture the test draws: grey, or a label's QR
 * code in the middle, as a camera held over a label would see it. An item's
 * label shows it under the camera, which stays on for the next (audit
 * finding 18); a label on nothing yet asks what it's on, likewise; a label
 * held still is read once, even past a stall; a maker's serial in a QR code finds its item;
 * and a blocked camera says what to do.
 * The test server is shared with the other browser tests, so numbers are
 * read off the screen rather than assumed. To refresh the blueprint
 * screenshots, run this file on its own with SHOTS=1.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `docs/hub/img/${name}.png` } : undefined)
const phoneSize = { width: 390, height: 844 }
/** Over a phone's width the camera opens in the page, under the search, with Scan beside it; on a phone it's the scan bar's (ADR 0276). */
const tabletSize = { width: 768, height: 1024 }
const tag = () => Math.random().toString(36).slice(2, 8)
const named = (name: string, id: string) => (process.env.SHOTS ? name : `${name} ${id}`)
const sh = (n: number) => `SH-${String(n).padStart(6, '0')}`
const part = (page: Page, heading: string) => page.locator('form').filter({ has: page.getByRole('heading', { name: heading, exact: true }) })

interface FakeCamera {
  show(modules: boolean[][] | null): void
  blocked: boolean
  tracks: MediaStreamTrack[]
}

/** A camera that films whatever the test puts in front of it. */
async function fakeCamera(page: Page) {
  await page.addInitScript(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 480
    const ctx = canvas.getContext('2d')!
    let shown: boolean[][] | null = null
    // Redrawn all the time, like a camera's picture, so there's always a new frame.
    const draw = () => {
      ctx.fillStyle = '#8a8f96'
      ctx.fillRect(0, 0, 640, 480)
      if (shown) {
        const unit = 9
        const side = (shown.length + 8) * unit
        const x0 = (640 - side) / 2
        const y0 = (480 - side) / 2
        ctx.fillStyle = '#fff'
        ctx.fillRect(x0, y0, side, side)
        ctx.fillStyle = '#000'
        shown.forEach((row, y) => row.forEach((dark, x) => dark && ctx.fillRect(x0 + (x + 4) * unit, y0 + (y + 4) * unit, unit, unit)))
      }
    }
    setInterval(draw, 50)
    draw()
    const camera: FakeCamera = {
      show: (modules) => {
        shown = modules
        draw()
      },
      blocked: false,
      tracks: [],
    }
    ;(window as unknown as { camera: FakeCamera }).camera = camera
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: async () => {
          if (camera.blocked) throw new DOMException('Permission denied', 'NotAllowedError')
          const stream = canvas.captureStream(20)
          camera.tracks.push(...stream.getVideoTracks())
          return stream
        },
      },
    })
  })
}

/** Holds a QR code saying `text` in front of the camera; nothing for just the grey. */
const hold = (page: Page, text: string | null) =>
  page.evaluate((modules) => (window as unknown as { camera: FakeCamera }).camera.show(modules), text ? encode(text, { ecc: 'H', border: 0 }).data : null)

async function ready(page: Page, hash = '#stock') {
  await page.goto(`/${hash}`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
}

async function newProduct(page: Page, name: string) {
  await page.goto('/#stock')
  await page.getByRole('button', { name: 'New product' }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
  await form.getByLabel('Name').fill(name)
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
}

test('scanning labels with the camera: looking one up, and labelling a shelf', async ({ browser }) => {
  const id = tag()
  const speaker = named('d&b Y10P', id)
  const bay = named('Bay A3', id)
  const serial = `Y10P-${id}-0042`
  const page = await (await browser.newContext({ viewport: tabletSize })).newPage()
  await fakeCamera(page)
  await ready(page)

  // A speaker with its label on, and its maker's serial.
  await newProduct(page, speaker)
  const add = part(page, 'Add an item')
  await add.getByLabel("Where it's kept").fill(bay)
  await add.getByLabel('Serial').fill(serial)
  await add.getByRole('button', { name: 'Add item' }).click()
  await page.getByRole('button', { name: 'Make the place' }).click()
  // The number comes back with a sync round trip, slower when the machine is busy (audit, 20 October 2026, finding 109).
  await expect(add.locator('.added')).toHaveText(/^Added (?:SH-\d{6}|\d{4}-\d{3})\.$/, { timeout: 20_000 })
  const item = (await add.locator('.added').textContent())!.slice(6, -1)
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // Two labels from a new roll, not on anything yet.
  await page.goto('/#stock/labels')
  const aside = page.getByRole('form', { name: 'Set numbers aside' })
  await aside.getByLabel('How many labels').fill('2')
  await aside.getByRole('button', { name: 'Set numbers aside' }).click()
  await aside.getByRole('button', { name: 'Set them aside' }).click()
  await expect(aside.locator('.added')).toHaveText(/^Set aside SH-\d{6} to SH-\d{6}\.$/)
  const one = (await aside.locator('.added a').textContent())!.split(' to ')[0]!
  const two = sh(Number(one.slice(3)) + 1)
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // Scan, then hold the camera over its label: the item shows under the camera, which stays on for the next.
  await page.goto('/#stock')
  await page.getByRole('button', { name: 'Scan' }).click()
  const camera = page.getByLabel('Camera')
  await expect(camera.getByRole('status')).toHaveText('Point the camera at a label.')
  await expect(camera.getByRole('button', { name: 'Sound', pressed: true })).toBeVisible()
  await hold(page, item)
  const lastScan = page.getByRole('status', { name: 'Last scan' })
  // On the one item row (UX sweep, 6 November 2026, move 3): the number and product, then where it's kept and its serial.
  await expect(lastScan.locator('.item-row')).toContainText(`${item} ${speaker}`)
  await expect(lastScan.locator('.item-row p')).toHaveText(`${bay} · Serial ${serial}`)
  await expect(lastScan.locator('.item-row .pill')).toHaveCount(0)
  await expect(lastScan).toContainText('Scan the next label.')
  await expect(camera).toBeVisible()
  await expect(page).toHaveURL(/#stock$/)
  // A maker's serial finds its item too.
  await hold(page, null)
  await page.waitForTimeout(1500)
  await hold(page, serial)
  await expect(camera.getByRole('status')).toHaveText(`Read ${serial}`)
  await expect(lastScan).toContainText(`${item} ${speaker}`)
  // Its page is a tap away; leaving the Stock search turns the camera off.
  await lastScan.getByRole('link', { name: item }).click()
  await expect(page.getByRole('heading', { level: 1, name: item })).toBeVisible()
  await expect(page).toHaveURL(/#stock\/item\//)
  await expect.poll(() => page.evaluate(() => (window as unknown as { camera: FakeCamera }).camera.tracks.map((t) => t.readyState))).toEqual(['ended'])
  // Close ends the session.
  await hold(page, null)
  await page.goto('/#stock')
  await page.getByRole('button', { name: 'Scan' }).click()
  await hold(page, item)
  await expect(lastScan).toContainText(item)
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(camera).toHaveCount(0)
  await expect(lastScan).toHaveCount(0)

  // Labelling a shelf: a label on nothing yet asks what it's on, and the camera stays on for the next.
  await hold(page, null)
  await page.goto('/#stock')
  await page.getByRole('button', { name: 'Scan' }).click()
  await hold(page, one)
  const claim = page.getByRole('form', { name: `Put ${one} on an item` })
  await expect(claim.getByRole('heading')).toHaveText(`${one} isn't on anything yet`)
  await expect(camera.getByRole('status')).toHaveText(`Read ${one}`)
  await claim.getByLabel('Product').fill(speaker)
  await claim.getByLabel("Where it's kept").fill(bay)
  await expect(page.getByRole('button', { name: 'Scan', pressed: true })).toBeVisible()
  await expect(claim.getByRole('button', { name: `Put ${one} on ` })).toBeInViewport()
  await page.screenshot(shot('scan-claim'))
  await claim.getByRole('button', { name: `Put ${one} on ` }).click()
  const added = page.locator('p.added')
  await expect(added).toHaveText(`Added ${one} (${speaker}) at ${bay}. Scan the next label.`)
  await expect(camera).toBeVisible()

  // Still in front of the camera, the same label isn't read again: not after a while, and not after a slow phone stalls between two looks.
  await page.waitForTimeout(1500)
  await expect(page).toHaveURL(/#stock$/)
  await expect(added).toBeVisible()
  await page.evaluate(() => {
    const until = performance.now() + 1800
    while (performance.now() < until);
  })
  await page.waitForTimeout(600)
  await expect(added).toBeVisible()
  await expect(lastScan).toHaveCount(0)

  // The next label: the product and place are still there, so it's one tap.
  await hold(page, null)
  await page.waitForTimeout(1500)
  await hold(page, two)
  const next = page.getByRole('form', { name: `Put ${two} on an item` })
  await expect(next.getByLabel('Product')).toHaveValue(speaker)
  await expect(next.getByLabel("Where it's kept")).toHaveValue(bay)
  await next.getByRole('button', { name: `Put ${two} on ` }).click()
  await expect(added).toHaveText(`Added ${two} (${speaker}) at ${bay}. Scan the next label.`)
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // Back to a label already on: out of sight a moment, then read again, and it shows where it is.
  await hold(page, null)
  await page.waitForTimeout(1500)
  await hold(page, one)
  await expect(lastScan.locator('.item-row')).toContainText(`${one} ${speaker}`)
  await expect(lastScan.locator('.item-row p')).toHaveText(bay)
  await expect(page.getByRole('form', { name: /^Put / })).toHaveCount(0)

  // Stop camera turns it off. (The camera is still on from the last read, so the page is left and come back to first.)
  await hold(page, null)
  await page.goto('/#stock/labels')
  await page.goto('/#stock')
  await page.getByRole('button', { name: 'Scan' }).click()
  await expect(camera.getByRole('status')).toHaveText('Point the camera at a label.')
  await expect(camera.getByText('Turning the camera on…')).toHaveCount(0)
  await page.screenshot(shot('scan-camera'))
  await camera.getByRole('button', { name: 'Stop camera' }).click()
  await expect(camera).toHaveCount(0)
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { camera: FakeCamera }).camera.tracks.every((t) => t.readyState === 'ended')))
    .toBe(true)
})

test("on a phone, Scan is in the foot's bar, the camera a band under the top bar, and the read item in the bar", async ({ browser }) => {
  const id = tag()
  const speaker = `d&b Y10P ${id}`
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await fakeCamera(page)
  await ready(page)
  await newProduct(page, speaker)
  const add = part(page, 'Add an item')
  await add.getByLabel("Where it's kept").fill(`Bay A3 ${id}`)
  await add.getByRole('button', { name: 'Add item' }).click()
  await page.getByRole('button', { name: 'Make the place' }).click()
  await expect(add.locator('.added')).toHaveText(/^Added (?:SH-\d{6}|\d{4}-\d{3})\.$/, { timeout: 20_000 })
  const item = (await add.locator('.added').textContent())!.slice(6, -1)
  await expect(page.locator('.conn')).toHaveText('Up to date')

  await page.goto('/#stock')
  const bar = page.getByRole('region', { name: 'Next' })
  // The search has no Scan of its own on a phone: the bar's is the one.
  await expect(page.getByRole('search').getByRole('button')).toHaveCount(0)
  // Anything in the search is cleared in one tap, from the × at its end; empty, there's no ×.
  await page.getByLabel('Find').fill('motor')
  await page.getByRole('search').getByRole('button', { name: 'Clear the search' }).click()
  await expect(page.getByLabel('Find')).toHaveValue('')
  await expect(page.getByRole('search').getByRole('button')).toHaveCount(0)
  await bar.getByRole('button', { name: 'Scan a label' }).click()
  await expect(bar.getByRole('button', { name: 'Stop camera' })).toBeVisible()
  const camera = page.getByLabel('Camera')
  await expect(camera.getByRole('status')).toHaveText('Point the camera at a label.')
  // The band is held under the top bar, clear of the bar at the foot, and the page has come up to it.
  const band = page.locator('.scan-band')
  await expect(band).toBeVisible()
  await expect(camera.locator('video')).toBeInViewport()
  await expect.poll(async () => Math.round((await band.boundingBox())!.y)).toBeLessThan(120)
  const [held, foot] = await Promise.all([band.boundingBox(), bar.boundingBox()])
  expect(held!.y + held!.height).toBeLessThan(foot!.y)
  // Its own Stop camera is the bar's.
  await expect(camera.getByRole('button', { name: 'Stop camera' })).toBeHidden()

  // A read: the item's row in the bar, a tap from its page; the camera stays on for the next.
  await hold(page, item)
  const lastScan = bar.getByRole('status', { name: 'Last scan' })
  await expect(lastScan.locator('.item-row')).toContainText(`${item} ${speaker}`)
  await expect(lastScan).toBeInViewport()
  await expect(camera).toBeVisible()

  // Read with the list scrolled: the band is still there, and so is the answer.
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await expect(camera.locator('video')).toBeInViewport()

  // Stop camera: the band closes up and goes, and the bar is back to Scan a label.
  await bar.getByRole('button', { name: 'Stop camera' }).click()
  await expect(band).toHaveCount(0)
  await expect(lastScan).toHaveCount(0)
  await expect(bar.getByRole('button', { name: 'Scan a label' })).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { camera: FakeCamera }).camera.tracks.every((t) => t.readyState === 'ended')))
    .toBe(true)
})

test('a blocked camera says what to do, and works once allowed', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await fakeCamera(page)
  await ready(page)
  await page.evaluate(() => ((window as unknown as { camera: FakeCamera }).camera.blocked = true))
  await page.getByRole('button', { name: 'Scan' }).click()
  const camera = page.getByLabel('Camera')
  await expect(camera.getByRole('alert')).toContainText("The camera is blocked for this app. Allow the camera for this site in the browser's settings")
  await page.evaluate(() => ((window as unknown as { camera: FakeCamera }).camera.blocked = false))
  await camera.getByRole('button', { name: 'Try again' }).click()
  await expect(camera.getByRole('status')).toHaveText('Point the camera at a label.')
  await expect(camera.getByRole('alert')).toHaveCount(0)
})
