import type { APIRequestContext, Locator } from '@playwright/test'
import { expect, test } from './test.js'

/**
 * What the seats hear from a job's line arrays (ADR 0347), end to end: seats that rise towards the back, an array's angles
 * worked out from the seats in front of it and put back, the check in words with its table, and the same drawn over the
 * seats on the plan with a press on one for its figure, with a mouse and with a finger. Uses the made-up data (ADR 0019).
 */

const fresh = { data: { confirm: 'delete everything' } }
test.beforeEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
})
test.afterEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

const box = (x: number, y: number, w: number, d: number) => ({ points: [x, y, x + w, y, x + w, y + d, x, y + d], closed: true })
/** A hall 40 m by 24 m in millimetres, 9 m high, with its middle in the middle. */
const HALL = {
  format: 'letissier/venue',
  version: 1,
  venue: { id: 'hall', name: 'Hall', kind: 'plan', fileName: 'hall.dxf', metresPerUnit: 0.001, origin: [20_000, 12_000], zUp: false, layers: [{ name: 'WALLS', use: 'walls', height: 9 }] },
  plan: [{ name: 'WALLS', lines: [box(0, 0, 40_000, 24_000)] }],
}
/** Metres to the right and away from the stage, as the drawing has them. */
const at = (right: number, toward: number) => [20_000 + right * 1000, 12_000 - toward * 1000]
const item = { planId: 'hall', up: 0, turn: 0, hung: false, weightKg: null, hangsFrom: [], cols: null, rows: null, lineId: null, note: '', drawing: 'hall', array: null, rise: 0 }
/** Eight J8 straight and level with their top 8 m up: as they'd be before anyone set an angle. */
const hang = { ...item, kind: 'speaker', width: 1.1, height: 2.88, depth: 0.57, up: 5.12, hung: true, array: { box: 'J', boxes: Array(8).fill('J8'), splays: Array(7).fill(0), tilt: 0 } }

/** A job in the hall with a pair of hangs, a block of seats and a speaker that is no array. Its id. */
async function gala(request: APIRequestContext) {
  const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: { entity: string; id: string; data: Record<string, string> }[] }
  const venue = changes.findLast((c) => c.entity === 'venue' && c.data?.name === 'Northbank Conference Centre')!
  const q = new URLSearchParams({ client: 'e2e', owner: 'venue', ownerId: venue.id, kind: 'plan-3d', title: '3D plan', link: '', crew: '1' })
  const put = await request.post(`/api/attachments/hall/file?${q}`, { headers: { 'content-type': 'application/octet-stream' }, data: Buffer.from(JSON.stringify(HALL)) })
  expect(put.ok(), await put.text()).toBe(true)
  const id = `snd-${Date.now().toString(36)}`
  const day = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10)
  const made: [string, object][] = [
    ['project.create', { id, name: 'Gala night', clientId: null, venueId: venue.id, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `${id}-show`, projectId: id, name: 'Show', start: day, end: day, venueId: null, notes: '' }],
    ['layoutItem.save', { ...hang, id: `${id}-l`, projectId: id, name: 'PA left', at: at(-6, -9) }],
    ['layoutItem.save', { ...hang, id: `${id}-r`, projectId: id, name: 'PA right', at: at(6, -9) }],
    ['layoutItem.save', { ...item, id: `${id}-s`, projectId: id, kind: 'seats', name: 'Stalls', at: at(0, -1), width: 16, height: 0.9, depth: 10 }],
    ['layoutItem.save', { ...item, id: `${id}-f`, projectId: id, kind: 'speaker', name: 'Front fill', at: at(0, -10), width: 0.6, height: 0.4, depth: 0.4 }],
  ]
  const res = await request.post('/api/sync/push', { data: { clientId: id, mutations: made.map(([name, args], i) => ({ id: `${id}-${i}`, seq: i + 1, name, args, createdAt: new Date().toISOString() })) } })
  expect(((await res.json()) as { results: { status: string; reason?: { message: string } }[] }).results.map((r) => r.reason?.message ?? r.status)).toEqual(made.map(() => 'applied'))
  return id
}

/**
 * How much of the plan is in the colour the key gives its first step, the loudest. A tile is the flat colour of its step, so
 * a map drawn in the key's colours has plenty of it, and one left in the other theme's colours has none.
 */
const loudestOnPlan = async (plan: Locator) => {
  const png = await plan.locator('.venue-3d-scene canvas').screenshot()
  return plan.page().evaluate(async (b64) => {
    const img = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]))
    const pen = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d')!
    pen.drawImage(img, 0, 0)
    const d = pen.getImageData(0, 0, img.width, img.height).data
    const [r = 0, g = 0, b = 0] = (getComputedStyle(document.querySelector('.heard-swatch[data-step="0"]')!).backgroundColor.match(/[\d.]+/g) ?? []).map(Number)
    let n = 0
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i]! - r) <= 3 && Math.abs(d[i + 1]! - g) <= 3 && Math.abs(d[i + 2]! - b) <= 3) n++
    return n
  }, png.toString('base64'))
}

for (const [colorScheme, width] of [['light', 1280], ['dark', 390]] as const)
  test(`seats rise, an array's angles are worked out from them, and what the seats hear is said and drawn (${colorScheme}, ${width} wide)`, async ({ browser, request }) => {
    // Proves: a block of seats takes how much its back row rises and the list says it; the angles are worked out off the page from the seats in front, set on the form, put back and set again; the check says each block and all of them in the picked band, with what it leaves out and what isn't in it; the map's key and the line for a seat are beside the plan, and a press on a seat says that seat; the same is a table; a box that is set side to side offers its settings; two families are worked out apart; nothing runs off the side.
    const page = await (await browser.newContext({ viewport: { width, height: 900 }, colorScheme, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage()
    await page.addInitScript((theme) => localStorage.setItem('sh.theme', theme), colorScheme)
    const wrong: string[] = []
    page.on('pageerror', (e) => wrong.push(e.message))
    const workers: string[] = []
    page.on('worker', (w) => workers.push(w.url()))
    const id = await gala(request)

    await page.goto(`/#jobs/${id}/pack`)
    await page.getByRole('region', { name: 'Documents' }).getByRole('link', { name: "See Northbank Conference Centre's 3D plan" }).click()
    const plan = page.getByRole('region', { name: '3D plan', exact: true })
    const laid = plan.getByRole('group', { name: "This job's layout" })
    const checks = page.getByRole('region', { name: 'Checks on this layout' })
    const shot = async (n: string) => {
      if (!process.env.SHOTS) return
      await page.waitForTimeout(600)
      await page.screenshot({ path: `${process.env.SHOTS}/sound-${n}-${colorScheme}.png`, fullPage: true })
    }

    // Seats that rise: how much higher the back row is, which the list then says.
    await laid.getByRole('button', { name: 'Add seats' }).click()
    const seats = plan.getByRole('form', { name: 'Add a block of seats' })
    await seats.getByLabel('Name').fill('Raised seats')
    await seats.getByLabel('How wide it is, in metres').fill('16')
    await seats.getByLabel('How deep it is, front to back, in metres').fill('6')
    await expect(seats.getByLabel('How much higher the back row is than the front row, in metres')).toHaveValue('0')
    await seats.getByLabel('How much higher the back row is than the front row, in metres').fill('2')
    await expect(seats).toContainText('Leave it at 0 for a flat floor.')
    await seats.getByLabel('Metres to the right, facing the stage').fill('0')
    await seats.getByLabel('Metres away from the stage').fill('8')
    await shot('seats')
    await seats.getByRole('button', { name: 'Put it in', exact: true }).click()
    await expect(laid).toContainText('16 m by 6 m, the back row 2 m higher than the front')

    // An array's angles, worked out from the seats in front of it: set on the form, said, and not saved until it's saved.
    await laid.getByRole('button', { name: 'Change PA left' }).click()
    const form = plan.getByRole('form', { name: 'Change PA left' })
    const tilt = form.getByLabel('Top box aims down by, in degrees')
    await expect(tilt).toHaveValue('0')
    await expect(form).toContainText('From the seats in front of it, so they hear it as evenly as these boxes can manage. Our own sum, not yet compared with a real design.')
    await form.getByRole('button', { name: 'Work out the angles' }).click()
    await expect(form).toContainText(/For the seats from \d+ m to \d+ m in front of it, the top box aims [\d.]+° down and the joints from the top are set to (\d+°, ){5}\d+° and \d+°\./)
    await expect(form).toContainText('Set here, and not saved until you press Save changes.')
    await expect(tilt).not.toHaveValue('0')
    const found = await tilt.inputValue()
    // Its top stays where it was while it curves.
    await expect(form.getByLabel('Top of the top box, off the floor, in metres')).toHaveValue('8')
    await shot('worked')
    // Back as they were, with the focus on the button that offered it; then worked out again and kept.
    await form.getByRole('button', { name: 'Put them back as they were' }).click()
    await expect(tilt).toHaveValue('0')
    await expect(form).toContainText('Its angles are as they were.')
    await expect(form.getByRole('button', { name: 'Work out the angles' })).toBeFocused()
    await form.getByRole('button', { name: 'Work out the angles' }).click()
    await expect(tilt).toHaveValue(found)
    await form.getByRole('button', { name: 'Save changes' }).click()
    await expect(laid).toContainText(`top box aims ${found}° down`)
    // The other side the same way.
    await laid.getByRole('button', { name: 'Change PA right' }).click()
    const right = plan.getByRole('form', { name: 'Change PA right' })
    await right.getByRole('button', { name: 'Work out the angles' }).click()
    await expect(right).toContainText('Set here, and not saved until you press Save changes.')
    await right.getByRole('button', { name: 'Save changes' }).click()
    // The sums were done off the page.
    expect(workers.some((url) => /\/assets\/venue-sound-/.test(url))).toBe(true)

    // The check, in words: the band that shows the angles first, all the seats and each block, what it leaves out and what isn't in it.
    const hear = checks.locator('.heard')
    await expect(hear.getByRole('heading', { name: 'What the seats hear' })).toBeVisible()
    // Whose sum it is comes before any figure of it.
    await expect(hear.locator('h3 + p')).toHaveText('Our own sum, not yet compared with a real design.')
    // Both hangs now aim at the seats, so nothing says they don't.
    await expect(hear).not.toContainText('over the heads of every seat')
    const bands = hear.getByRole('group', { name: 'Which band' })
    await expect(bands.getByRole('button')).toHaveText(['Low, 250 Hz', 'Middle, 1 kHz', 'High, 4 kHz'])
    await expect(bands.getByRole('button', { name: 'High, 4 kHz' })).toHaveAttribute('aria-pressed', 'true')
    await expect(hear).toContainText(/Over all the seats, nine in ten are within \d+ dB of each other and the quietest is \d+ dB under the loudest\./)
    await expect(hear.getByRole('listitem').filter({ hasText: 'Stalls' })).toContainText(/\d+ to \d+ dB under the loudest seat/)
    await expect(hear.getByRole('listitem').filter({ hasText: 'Raised seats' })).toContainText(/dB under the loudest seat/)
    for (const words of [
      'Our own sum, not yet compared with a real design.',
      "Subs aren't in it.",
      "At ears 1.2 m over each row's floor, a place every metre, in still air at 20 °C.",
      'The 2 arrays are taken as playing the same thing at the same level.',
      "Not in it, as it isn't a line array: Front fill.",
    ])
      await expect(hear).toContainText(words)
    const high = await hear.locator('ul').first().innerText()
    await bands.getByRole('button', { name: 'Low, 250 Hz' }).click()
    await expect(bands.getByRole('button', { name: 'Low, 250 Hz' })).toHaveAttribute('aria-pressed', 'true')
    await expect(hear.locator('ul').first()).not.toHaveText(high)
    await bands.getByRole('button', { name: 'High, 4 kHz' }).click()
    // The same as a table: a line for each strip of rows, a column a band.
    await hear.getByText('Show as table').click()
    const table = hear.getByRole('table', { name: 'Stalls: dB under the loudest seat, by how far back from the front' })
    await expect(table.getByRole('columnheader')).toHaveText(['Back from the front', '250 Hz', '1 kHz', '4 kHz'])
    await expect(table.getByRole('rowheader')).toHaveCount(10)
    await expect(table.getByRole('rowheader').first()).toHaveText('0 to 1 m')
    // A figure isn't broken over two lines, however narrow the screen.
    const onOneLine = (cells: Element[]) =>
      cells.every((c) => {
        const words = document.createRange()
        words.selectNodeContents(c)
        return words.getClientRects().length === 1
      })
    expect(await table.getByRole('cell').evaluateAll(onOneLine)).toBe(true)
    expect(await table.getByRole('rowheader').evaluateAll(onOneLine)).toBe(true)
    await shot('check')

    // On the plan: the key and the line for a seat are beside it, which starts on the quietest; a press on a seat says that one.
    const readout = plan.locator('.heard-readout')
    await expect(readout).toHaveText('')
    await hear.getByRole('button', { name: 'Show on the plan' }).click()
    await expect(hear.getByRole('button', { name: 'Show on the plan' })).toHaveAttribute('aria-pressed', 'true')
    const key = plan.locator('.heard-key')
    await expect(key).toContainText('What the seats hear: High, 4 kHz, from the J8 or J12. Our own sum, not yet compared with a real design.')
    await expect(key.getByRole('listitem')).toHaveText(['Within 3 dB of the loudest seat', '3 to 6 dB under it', '6 to 9 dB under', '9 to 12 dB under', 'More than 12 dB under'])
    await expect(readout).toContainText(/^The quietest seat: (Stalls|Raised seats), .+ Under the loudest seat by \d+ dB at 250 Hz, \d+ dB at 1 kHz and \d+ dB at 4 kHz\. Tap a seat on the plan for its figure\.$/)
    await expect(plan.locator('.venue-pin[data-kind="seat"]')).toHaveText(/^(\d+ dB under|Loudest)$/)
    await plan.getByRole('button', { name: 'From above' }).click()
    await shot('map')
    // It's in the key's colours, and still is when the app is switched between light and dark: the steps run opposite ways
    // in the two, so a map left as it was would read back to front against its key.
    await expect.poll(() => loudestOnPlan(plan)).toBeGreaterThan(100)
    await page.getByRole('button', { name: `Switch to ${colorScheme === 'light' ? 'dark' : 'light'}` }).click()
    await expect.poll(() => loudestOnPlan(plan)).toBeGreaterThan(100)
    await page.getByRole('button', { name: `Switch to ${colorScheme}` }).click()
    await expect.poll(() => loudestOnPlan(plan)).toBeGreaterThan(100)
    // The middle of the plan is in the stalls.
    const scene = await plan.locator('.venue-3d-scene canvas').boundingBox()
    await page.mouse.click(scene!.x + scene!.width / 2, scene!.y + scene!.height / 2)
    // Once one has been pressed, the line no longer says how.
    await expect(readout).toHaveText(/^Stalls, \d+ m back from the front, .+ Under the loudest seat by \d+ dB at 250 Hz, \d+ dB at 1 kHz and \d+ dB at 4 kHz\.$/)
    await shot('seat')
    await plan.getByRole('button', { name: 'At an angle' }).click()
    await shot('angle')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)

    // A box whose cover is set side to side offers its settings, and its family is worked out apart from the other.
    await laid.getByRole('button', { name: 'Add a speaker' }).click()
    const k2 = plan.getByRole('form', { name: 'Add a speaker' })
    // While something is being put in, a press on the plan is its place, and the map is off it.
    await expect(key).toHaveCount(0)
    await k2.getByLabel('What it is').selectOption({ label: 'K2' })
    const side = k2.getByLabel('Covers side to side')
    await expect(side.locator('option')).toHaveText(['110°', '70°', '90°, wider to the left as you face it', '90°, wider to the right as you face it'])
    await side.selectOption({ label: '90°, wider to the left as you face it' })
    await k2.getByLabel('Name').fill('Centre')
    await k2.getByLabel('Metres to the right, facing the stage').fill('0')
    await k2.getByLabel('Metres away from the stage').fill('-9')
    await shot('k2')
    await k2.getByRole('button', { name: 'Put it in', exact: true }).click()
    await expect(laid).toContainText('set to 90° side to side, wider to the left as you face it')
    // Still shown, as it was left.
    await expect(key).toContainText('from the J8 or J12')
    const from = hear.getByRole('group', { name: 'From which boxes' })
    await expect(from.getByRole('button')).toHaveText(['J8 or J12', 'K2'])
    await expect(hear).toContainText("J8 or J12 and K2 are worked out apart: nothing here says how loud one family of boxes is against another, so they aren't added together.")
    await from.getByRole('button', { name: 'K2' }).click()
    await expect(key).toContainText('from the K2')
    await shot('two')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(wrong).toEqual([])
  })

test('on a phone a tap opens the plan on the whole screen, and a tap on a seat there says it', async ({ browser, request }) => {
  // Proves: with a finger the line by the plan says to open it full screen; a tap on the page's drawing opens it and picks no seat; there the line under it says the quietest seat, what the steps are and whose sum it is; a tap on a seat says that seat, there and on the page once it's closed.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block', colorScheme: 'light', deviceScaleFactor: process.env.SHOTS ? 2 : 1 })
  const page = await context.newPage()
  const wrong: string[] = []
  page.on('pageerror', (e) => wrong.push(e.message))
  const id = await gala(request)
  await page.goto(`/#jobs/${id}/pack`)
  await page.getByRole('region', { name: 'Documents' }).getByRole('link', { name: "See Northbank Conference Centre's 3D plan" }).click()
  const plan = page.getByRole('region', { name: '3D plan', exact: true })
  const hear = page.getByRole('region', { name: 'Checks on this layout' }).locator('.heard')
  // Straight and level, as they are until their angles are set, the hangs play over everyone: said before any figure.
  await expect(hear.locator('.warn-line').first()).toHaveText('PA left and PA right aim over the heads of every seat in front of them, so these figures say little. Change them to aim them at the seats.')
  await hear.getByRole('button', { name: 'Show on the plan' }).click()
  const readout = plan.locator('.heard-readout')
  await expect(readout).toHaveText(/^The quietest seat: Stalls, .+ and \d+ dB at 4 kHz\. Open it full screen to tap a seat for its figure\.$/)
  await plan.getByRole('button', { name: 'From above' }).click()

  // A tap on the page opens it, as on any 3D view (ADR 0331), and no seat is picked by it.
  const whole = plan.locator('dialog.whole-screen')
  const scene = plan.locator('.venue-3d-scene')
  const middle = async () => {
    const b = (await scene.locator('canvas').boundingBox())!
    return { x: b.width / 2, y: b.height / 2 }
  }
  await scene.locator('canvas').tap({ position: await middle() })
  await expect(whole).toBeVisible()
  const say = whole.locator('.whole-foot > p')
  await expect(say).toHaveText(
    /^The quietest seat: Stalls, .+ and \d+ dB at 4 kHz\. Tap a seat for its figure\. High, 4 kHz, from the J8 or J12: each step fainter is 3 dB under the loudest seat\. Our own sum, not yet compared with a real design\. Drag to turn it\. Two fingers move it along and zoom\.$/,
  )
  await expect(say).toHaveAttribute('aria-live', 'polite')
  if (process.env.SHOTS) {
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${process.env.SHOTS}/sound-whole-quietest.png` })
  }
  // There, the middle of the plan is in the stalls.
  await whole.locator('canvas').tap({ position: await middle() })
  await expect(say).toHaveText(/^Stalls, \d+ m back from the front, .+ and \d+ dB at 4 kHz\. High, 4 kHz, from the J8 or J12: each step fainter/)
  await expect(whole.locator('.venue-pin[data-kind="seat"]')).toHaveText(/^(\d+ dB under|Loudest)$/)
  if (process.env.SHOTS) {
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${process.env.SHOTS}/sound-whole-seat.png` })
  }
  await whole.getByRole('button', { name: 'Close' }).click()
  await expect(whole).toBeHidden()
  await expect(readout).toHaveText(/^Stalls, \d+ m back from the front, .+ and \d+ dB at 4 kHz\.$/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  expect(wrong).toEqual([])
})
