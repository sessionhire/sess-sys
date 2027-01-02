import { expect, test, type Page } from './test.js'
import { encode } from 'uqr'

/** A row of the pick list, whether it's still to do or folded under the done ones (audit, 20 October 2026, finding 5). */
const pickRow = (page: Page, name: string) => page.locator('article.pick-row').filter({ has: page.locator('header b').getByText(name, { exact: true }) })

/**
 * Pick lists end to end (ADR 0017), at phone size: a job two days out needs
 * two speakers and 12 cables. Its pick list says where they are; the
 * speakers are scanned out with the camera (one held still is read once,
 * and one scanned again is already out), a microphone not on the kit goes
 * out with a warning and comes off with Not going, and the cables are
 * counted out. The item's page and the Stock tab say what's out. With no
 * signal, it all comes back: a speaker scanned in and reported damaged but
 * fit to go out from beside its row, the cables counted back, the other
 * speaker's label typed by a scanner. The phone's camera is
 * stood in for by a picture the test draws, as in scan.spec.ts. The test
 * server is shared with the other browser tests, so names are this run's
 * own and numbers are read off the screen. To refresh the blueprint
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

interface FakeCamera {
  show(modules: boolean[][] | null): void
}

/** A camera that films whatever the test puts in front of it. */
async function fakeCamera(page: Page) {
  await page.addInitScript(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 480
    const ctx = canvas.getContext('2d')!
    let shown: boolean[][] | null = null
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
    }
    ;(window as unknown as { camera: FakeCamera }).camera = camera
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => canvas.captureStream(20) } })
  })
}

/** Holds a QR code saying `text` in front of the camera; nothing for just the grey. */
const hold = (page: Page, text: string | null) =>
  page.evaluate((modules) => (window as unknown as { camera: FakeCamera }).camera.show(modules), text ? encode(text, { ecc: 'H', border: 0 }).data : null)

/** One of the rare things behind the pick bar's More on a phone (ADR 0272): the other way, printing, a number typed by hand. */
async function more(page: Page, item: string) {
  await page.getByRole('region', { name: 'Next' }).getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

async function ready(page: Page, hash = '#stock') {
  await page.goto(`/${hash}`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
}

async function newProduct(page: Page, name: string, counted?: number, department?: string) {
  await page.goto('/#stock')
  await page.getByRole('button', { name: 'New product' }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
  await form.getByLabel('Name').fill(name)
  if (department) await form.getByLabel('Department').selectOption({ label: department })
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

/** The question a place nobody has used yet brings up (audit finding 19), answered yes when it's asked. */
async function makePlace(page: Page) {
  const yes = page.getByRole('button', { name: 'Make the place' })
  if (await yes.isVisible()) await yes.click()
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

test('a pick list: kit found, scanned and counted out, then back with no signal', async ({ browser }) => {
  const id = tag()
  const speaker = named('d&b Y10P', id)
  const cable = named('XLR 10 m', id)
  const mic = named('Shure SM58', id)
  const bay = named('Bay A3', id)
  const job = named('Nissan launch', id)
  const context = await browser.newContext({ viewport: phoneSize })
  const page = await context.newPage()
  await fakeCamera(page)
  await ready(page)

  await newProduct(page, speaker)
  const speakers = await newItems(page, bay, 3)
  await newProduct(page, cable, 40)
  await newProduct(page, mic)
  const [micNumber] = await newItems(page, bay, 1)

  // A confirmed job two days out, needing two speakers and 12 cables.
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
    [speaker, 2],
    [cable, 12],
  ] as const) {
    const add = page.getByRole('form', { name: 'Add kit' })
    await add.getByLabel('Product').fill(product)
    await add.getByLabel('How many').fill(String(qty))
    await add.getByRole('button', { name: 'Add to kit' }).click()
  }
  const kit = page.getByRole('region', { name: 'Kit' })
  await expect(kit.locator('.pick-link')).toContainText('14 to go out')
  await kit.getByRole('link', { name: 'Pick list' }).click()

  // What's needed, and where to find it.
  // The job's name heads its pick list, with what the page is under it (Move 11 of the sweep of 6 November 2026).
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(job)
  await expect(page.locator('.page-sub')).toHaveText(/^Pick list · /)
  await expect(page.locator('.pick-total')).toHaveText('0 of 14 out')
  // On a phone the foot holds the pick bar (ADR 0272): which way and how far, Scan as the one fill, Add kit and More. The scan
  // box is out of sight until the camera is on or a number is typed, and the list's own Add kit and Print are the bar's.
  const dock = page.getByRole('region', { name: 'Next' })
  await expect(dock.locator('.scan-bar-state')).toHaveText('Going out0 of 14 out')
  await expect(dock.getByRole('button', { name: 'Scan out' })).toHaveClass(/primary/)
  await expect(dock.getByRole('button', { name: 'Add kit', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add kit', exact: true })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Print to pick by hand' })).toHaveCount(0)
  await expect(page.locator('.scan-dock')).toHaveClass(/away/)
  // Nothing in the bar runs off a phone's side.
  const apart = async () => {
    const foot = await dock.boundingBox()
    expect(foot!.x).toBeGreaterThanOrEqual(0)
    expect(foot!.x + foot!.width).toBeLessThanOrEqual(phoneSize.width)
  }
  await apart()
  const speakerRow = pickRow(page, speaker)
  const cableRow = pickRow(page, cable)
  await expect(speakerRow.locator('.count')).toHaveText('0 of 2 out')
  // A line a place with how many are there, the numbers folded under it (audit, 20 October 2026, finding 5).
  const speakersAt = speakerRow.getByRole('list', { name: 'Where to find them' })
  await expect(speakersAt.getByRole('listitem')).toHaveCount(1)
  await expect(speakersAt).toContainText(`${bay}: ${speakers.length} here`)
  await speakersAt.getByText(`The ${speakers.length} numbers`).click()
  await expect(speakersAt.locator('details p')).toHaveText(speakers.join(', '))
  // Each number whole on its line, never broken at its hyphen (audit, 20 October 2026, finding 41).
  await expect(speakersAt.locator('details p .number')).toHaveCount(speakers.length)
  await expect(speakersAt.locator('details p .number').first()).toHaveCSS('white-space', 'nowrap')
  await expect(cableRow.getByRole('list', { name: 'Where to find them' })).toHaveText('Warehouse: 40 here')

  // The first speaker, with the camera; held still, it's read once.
  await page.getByRole('button', { name: 'Scan' }).click()
  const said = page.getByRole('status', { name: 'Last scan' })
  const answer = page.locator('.said', { has: said })
  await hold(page, speakers[0]!)
  await expect(said).toHaveText(`${speakers[0]} ${speaker}: 1 of 2 out.`)
  await expect(answer).toHaveClass(/ok/)
  // On a phone's browser the camera is a band held under the top bar (ADR 0273): with the list read to its foot the picture is
  // still there, over the bar, and nothing in it runs off the side. The list has followed the scan to the speaker's row, whose
  // count says for a moment that it took.
  await expect(page.locator('.scan-dock')).toHaveClass(/band/)
  await expect(speakerRow).toBeInViewport()
  await expect(speakerRow.locator('.count')).toHaveClass(/ticked/)
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  await expect(page.locator('.scan-dock video')).toBeInViewport()
  const [band, foot] = await Promise.all([page.locator('.scan-dock').boundingBox(), dock.boundingBox()])
  expect(band!.y + band!.height).toBeLessThan(foot!.y)
  expect(band!.x + band!.width).toBeLessThanOrEqual(phoneSize.width)
  await page.waitForTimeout(1500)
  await expect(page.locator('.pick-total')).toHaveText('1 of 14 out')
  // Out of sight and back again: it's already out.
  await hold(page, null)
  await page.waitForTimeout(1500)
  await hold(page, speakers[0]!)
  await expect(said).toHaveText(`${speakers[0]} ${speaker} is already out with ${job}.`)

  // A mic that isn't on the kit, from a scanner that types: out, with a warning. Its keys go to the scan field from wherever focus
  // is, here the Scan button (audit, 20 October 2026, finding 98).
  await hold(page, null)
  await expect(page.getByLabel('Number or serial')).not.toBeFocused()
  await page.keyboard.type(micNumber!.toLowerCase())
  await expect(page.getByLabel('Number or serial')).toBeFocused()
  await expect(page.getByLabel('Number or serial')).toHaveValue(micNumber!.toLowerCase())
  await page.keyboard.press('Enter')
  await expect(said).toHaveText(`${micNumber} ${mic} out. It isn't on the kit for ${job}.`)
  await expect(answer).toHaveClass(/warn/)
  const micRow = pickRow(page, mic)
  await expect(micRow.locator('.kit-state')).toHaveText(`Not on the kit for ${job}.`)

  // The cables, counted out.
  const countOut = cableRow.getByRole('form', { name: `Count out ${cable}` })
  // Part of a count is typed in place, and saved as the field is left: Enter here (Colly, 13 November 2026).
  await countOut.getByLabel('How many').fill('12')
  await countOut.getByLabel('How many').press('Enter')
  await expect(cableRow.locator('.count')).toHaveText('12 of 12 out')
  await expect(page.locator('.pick-total')).toHaveText('13 of 14 out. 1 more went with it, in cases or added.')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.getByRole('region', { name: 'Kit' }).evaluate((el) => scrollTo(0, el.getBoundingClientRect().top + scrollY - 64))
  await page.screenshot(shot('pick-out'))

  // The mic isn't going after all; the second speaker is.
  await micRow.getByRole('button', { name: 'Not going' }).click()
  await expect(micRow).toHaveCount(0)
  await hold(page, speakers[1]!)
  await expect(said).toHaveText(`${speakers[1]} ${speaker}: 2 of 2 out.`)
  await expect(page.locator('.pick-total')).toHaveText('All 14 out: ready to load.')
  // The answer to the scan is in the bar, with its Undo, where the count was.
  await expect(dock.getByRole('status', { name: 'Last scan' })).toBeVisible()
  await expect(dock.getByRole('button', { name: 'Undo' })).toBeVisible()
  // The whole list out while it was open: sparks from the line that says so, once (ADR 0229).
  await expect(page.locator('canvas[aria-hidden="true"]')).toHaveCount(1)
  await apart()
  await expect(speakerRow.locator('.out-items')).toContainText(speakers[1]!)
  await hold(page, null)
  await page.getByRole('button', { name: 'Stop camera' }).click()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  // At the foot of the list the bar, with its Scan, is still in reach.
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  await expect(dock.getByRole('button', { name: 'Scan out' })).toBeInViewport()

  // All out, the speakers are folded under what's done; the speaker's page says where it is, and the Stock tab lists the job as all out.
  await page.locator('.pick-done', { has: speakerRow }).locator('summary').click()
  await speakerRow.getByRole('link', { name: speakers[0]! }).click()
  await expect(page.locator('.facts')).toContainText(`OutWith ${job} since today at`)
  await page.goto('/#stock')
  // Found by its number, or read by the Stock camera, it says so too, on the one item row (UX sweep, 6 November 2026, move 3). Part of
  // the number lists it; the whole number would open its page, which says the same (move 8).
  await page.getByLabel('Find').fill(speakers[0]!.slice(-5))
  await expect(page.getByRole('list', { name: 'Items found' }).locator('.item-row', { hasText: speakers[0]! }).locator('p')).toHaveText(`Out with ${job} since today · ${bay}`)
  await page.getByLabel('Find').fill('')
  await page.getByRole('button', { name: 'Scan' }).click()
  await hold(page, speakers[0]!)
  await expect(said.locator('.item-row p')).toHaveText(`Out with ${job} since today · ${bay}`)
  await hold(page, null)
  // On a phone the camera is stopped from the Stock bar, as on the pick list (ADR 0276).
  await page.getByRole('region', { name: 'Next' }).getByRole('button', { name: 'Stop camera' }).click()
  await expect(page.getByRole('region', { name: 'Pick lists' }).locator('.job-row', { hasText: job })).toContainText('14 of 14 out')

  // Coming back, with no signal.
  await page.getByRole('region', { name: 'Pick lists' }).locator('.job-row', { hasText: job }).click()
  await context.setOffline(true)
  await more(page, 'Coming back')
  // The mic that wasn't going never went, so it isn't counted as back (ADR 0110).
  await expect(page.locator('.pick-total')).toHaveText('0 back, 14 still out')
  // Back and Missing each a 44 px target, apart, so a gloved tap for one doesn't land on the other (audit, 20 October 2026, finding 40):
  // Back as wide as Missing, and 16 px between them (UX sweep, 6 November 2026, move 8).
  const outItem = speakerRow.getByRole('list', { name: 'Still out' }).getByRole('listitem').first()
  const back = (await outItem.getByRole('button', { name: 'Back' }).boundingBox())!
  const missing = (await outItem.getByRole('button', { name: 'Missing' }).boundingBox())!
  expect(back.width).toBeGreaterThanOrEqual(44)
  expect(back.height).toBeGreaterThanOrEqual(44)
  expect(Math.round(back.width)).toBe(Math.round(missing.width))
  expect(Math.round(missing.x - (back.x + back.width))).toBe(16)
  // Nothing on the row is pushed past a 390 px phone's edge by the wider pair.
  expect(missing.x + missing.width).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: 'Scan' }).click()
  await hold(page, speakers[0]!)
  await expect(said).toHaveText(`${speakers[0]} ${speaker} back: 1 of 2 back.`)
  // Still only on this phone: the answer, the count it changed and the item's row say so in the dashed pill, never amber (UX sweep,
  // 6 November 2026, move 3); the count does with the item's row folded out of sight.
  await expect(answer.locator('.pill')).toHaveText('Waiting to sync')
  await expect(speakerRow.locator('.tally .pill')).toHaveText('Waiting to sync')
  await expect(speakerRow.locator('.tally .pill')).toHaveClass(/\bwaiting\b/)
  await speakerRow.locator('.back-items summary').click()
  const backRow = speakerRow.locator('.back-damage li', { hasText: speakers[0]! })
  await expect(backRow.locator('.item-row p')).toHaveText(bay)
  await expect(backRow.locator('.item-row .pill')).toHaveText('Waiting to sync')
  await expect(backRow.getByRole('button', { name: `Report damage to ${speakers[0]}` })).toBeVisible()
  // The one still out says where it goes back to; out with this job goes without saying, and nothing of it waits.
  await expect(speakerRow.getByRole('list', { name: 'Still out' }).locator('.item-row')).toHaveText(`${speakers[1]}${bay}`)
  await hold(page, null)
  // Damage found a few cases later is reported beside its row (audit, 5 November 2026, finding 33), its form under the row, never
  // over it; fit to go out, the row says so in the warn flag.
  await backRow.getByRole('button', { name: `Report damage to ${speakers[0]}` }).click()
  const damage = backRow.getByRole('form', { name: `Report ${speakers[0]} damaged` })
  await expect(damage).toBeVisible()
  const rowBox = (await backRow.locator('.item-row').boundingBox())!
  const formBox = (await damage.boundingBox())!
  expect(formBox.y).toBeGreaterThanOrEqual(rowBox.y + rowBox.height)
  await damage.getByLabel("What's wrong").fill('Grille dented')
  await damage.getByLabel('It can still go out').check()
  await damage.getByRole('button', { name: 'Report damage' }).click()
  await expect(said).toHaveText(`${speakers[0]} reported damaged: it can still go out.`)
  await expect(backRow.locator('.flag.warn')).toHaveText('Damaged, fit to go out')
  // One that never went out: nothing to bring back.
  await page.getByLabel('Number or serial').fill(speakers[2]!)
  await page.getByLabel('Number or serial').press('Enter')
  await expect(said).toHaveText(`${speakers[2]} ${speaker} isn't out, so there's nothing to bring back.`)
  // A number slipped on the keypad isn't taken for a new label (audit, 20 October 2026, finding 94).
  await page.getByLabel('Number or serial').fill('SH-999999')
  await page.getByLabel('Number or serial').press('Enter')
  await expect(said).toHaveText('Nothing has the number SH-999999. Check the label.')
  const countBack = cableRow.getByRole('form', { name: `Count back ${cable}` })
  await countBack.getByLabel('How many').fill('10')
  await countBack.getByLabel('How many').press('Enter')
  await expect(cableRow.locator('.count')).toHaveText('10 back, 2 still out')
  await expect(answer.locator('.pill')).toHaveText('Waiting to sync')
  await expect(page.locator('.pick-total')).toHaveText('11 back, 3 still out')
  await expect(page.locator('.conn')).toContainText('No signal')
  await page.getByRole('button', { name: 'Stop camera' }).click()
  await page.screenshot(shot('pick-back'))

  // Signal back: it all goes through.
  await context.setOffline(false)
  await page.getByLabel('Number or serial').fill(speakers[1]!)
  await page.getByLabel('Number or serial').press('Enter')
  await expect(said).toHaveText(`${speakers[1]} ${speaker} back: 2 of 2 back.`)
  await expect(speakerRow.locator('.count')).toHaveText('All 2 back')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  // Synced, nothing waits.
  await expect(answer.locator('.pill')).toHaveCount(0)
  await expect(speakerRow.locator('.tally .pill')).toHaveCount(0)
  await expect(backRow.locator('.pill')).toHaveCount(0)
  await page.reload()
  await more(page, 'Coming back')
  await expect(page.locator('.pick-total')).toHaveText('12 back, 2 still out')
})

/**
 * Picking on the phone (ADR 0072): someone who didn't plan the job picks
 * their own department's kit, walking the warehouse place by place, with
 * the planner's note on the row, a scan undone, and counted kit counted out
 * in one tap. Which department and which order are kept on the phone.
 */
test('picking on the phone: whose kit, a walk round the warehouse, notes, Undo and the rest in one tap', async ({ browser }) => {
  const id = tag()
  const speaker = named('L-Acoustics X12', id)
  const light = named('Robe Spiider', id)
  const cable = named('Socapex 20 m', id)
  const front = named('Bay A1', id)
  const back = named('Bay C4', id)
  const job = named('Harbour Lights', id)
  const context = await browser.newContext({ viewport: phoneSize })
  const page = await context.newPage()
  await ready(page)

  await newProduct(page, speaker, undefined, 'Audio')
  const speakers = await newItems(page, back, 2)
  await newProduct(page, light, undefined, 'Lighting')
  await newItems(page, front, 2)
  await newProduct(page, cable, 30, 'Power')

  await page.goto('/#jobs')
  await page.getByRole('button', { name: 'New', exact: true }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add gig' }) })
  await form.getByLabel('Name', { exact: true }).fill(job)
  await form.getByLabel('Status').selectOption({ label: 'Confirmed' })
  await form.getByLabel('Phase 1', { exact: true }).fill('Load in')
  await form.getByLabel('Phase 1 from').fill(fromToday(2))
  await form.getByLabel('Phase 1 to').fill(fromToday(3))
  await form.getByRole('button', { name: 'Add gig' }).click()
  await expect(page.getByRole('heading', { level: 1, name: job })).toBeVisible()
  await page.getByRole('tab', { name: 'Kit', exact: true }).click()
  await page.getByRole('button', { name: 'Add kit', exact: true }).click()
  for (const [product, qty] of [
    [speaker, 2],
    [light, 2],
    [cable, 20],
  ] as const) {
    const add = page.getByRole('form', { name: 'Add kit' })
    await add.getByLabel('Product').fill(product)
    await add.getByLabel('How many').fill(String(qty))
    await add.getByRole('button', { name: 'Add to kit' }).click()
  }
  // The planner's note, for whoever picks it.
  const kit = page.getByRole('region', { name: 'Kit' })
  await kit.getByRole('article', { name: `2 × ${speaker}` }).getByRole('button', { name: 'Change' }).click()
  await page.getByRole('form', { name: `Change ${speaker}` }).getByLabel('Note').fill('The pair with the new grilles')
  await page.getByRole('form', { name: `Change ${speaker}` }).getByRole('button', { name: /^Save/ }).click()
  await expect(kit.locator('.pick-link')).toContainText('24 to go out')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await kit.getByRole('link', { name: 'Pick list' }).click()

  // When it's needed, before starting.
  await expect(page.getByRole('list', { name: 'Before you start' })).toContainText('In 2 days: Load in,')

  // Their own department's kit: only audio, with the note.
  // Whose kit is the app's Views buttons, each department saying how much of it is left (ADR 0275).
  const whose = page.getByRole('group', { name: 'Whose kit' })
  await expect(whose.getByRole('button').first()).toHaveText('All 3 left')
  await expect(whose.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
  await whose.getByRole('button', { name: 'Audio 1 left' }).click()
  await expect(page.locator('.pick-total')).toHaveText('Audio: 0 of 2 out · 0 of 24 in all')
  await expect(page.locator('article.pick-row')).toHaveCount(1)
  await expect(pickRow(page, speaker).locator('.pick-note')).toHaveText('Note The pair with the new grilles')
  // Kept on the phone.
  await page.reload()
  await expect(page.getByRole('group', { name: 'Whose kit' }).getByRole('button', { name: 'Audio 1 left' })).toHaveAttribute('aria-pressed', 'true')

  // A scan, undone.
  const said = page.getByRole('status', { name: 'Last scan' })
  await page.getByLabel('Number or serial').fill(speakers[0]!)
  await page.getByLabel('Number or serial').press('Enter')
  await expect(said).toHaveText(`${speakers[0]} ${speaker}: 1 of 2 out.`)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(said).toHaveText(`Undone: ${speakers[0]} ${speaker} isn't out: it's back in stock.`)
  await expect(page.locator('.pick-total')).toHaveText('Audio: 0 of 2 out · 0 of 24 in all')
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)

  // Everything, as a walk round the warehouse: place by place, in the stock list's order.
  await page.getByRole('group', { name: 'Whose kit' }).getByRole('button', { name: 'All' }).click()
  await more(page, "List by where it's kept")
  const list = page.getByRole('region', { name: 'Kit' })
  await expect(list.locator('.kit-group h3')).toHaveText([front, back, 'Warehouse'])
  await expect(list.locator('.kit-group', { has: page.getByRole('heading', { name: front }) }).locator('article.pick-row header b')).toHaveText([light])

  // The cables in one tap, and undone.
  const cableRow = pickRow(page, cable)
  await cableRow.getByRole('button', { name: 'Count out 20' }).click()
  await expect(said).toHaveText(`20 × ${cable} counted out.`)
  await expect(page.locator('.pick-total')).toHaveText('20 of 24 out')
  await page.screenshot(shot('pick-walk'))
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(said).toHaveText(`Undone: 20 × ${cable} not counted out.`)
  await expect(page.locator('.pick-total')).toHaveText('0 of 24 out')
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // Picking under way, the list opens on the first thing still to pick (ADR 0140, part 6), rather than at the top again.
  await pickRow(page, cable).getByRole('button', { name: 'Count out 20' }).click()
  await expect(said).toHaveText(`20 × ${cable} counted out.`)
  await expect(page.locator('.pick-total')).toHaveText('20 of 24 out')
  // Sent, not only on this phone, before the page is opened again.
  await expect(page.locator('.pick-row .pill')).toHaveCount(0)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.reload()
  await expect(page.locator('.pick-total')).toHaveText('20 of 24 out')
  const first = page.locator('.pick-list .pick-row:not(.done)').first()
  await expect(first).toBeInViewport()
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0)

  // On a narrower phone the row of whose kit runs past the edge, and that edge fades as every Views row's does, so a department out of
  // sight is known to be there (audit of 1 January 2027).
  await page.setViewportSize({ width: 320, height: 640 })
  const row = page.getByRole('group', { name: 'Whose kit' })
  await expect(row).toHaveAttribute('data-more', 'right')
  await row.evaluate((el) => (el.scrollLeft = el.scrollWidth))
  await expect(row).toHaveAttribute('data-more', 'left')
  await page.setViewportSize(phoneSize)

  // The camera can't be turned on (audit of 1 January 2027): the number box comes out over the message that says to type in it,
  // where it waited out of sight, and the bar's button puts the message away, as no camera is running to stop.
  await page.evaluate(() => Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: () => Promise.reject(new DOMException('No camera', 'NotFoundError')) } }))
  const bar = page.getByRole('region', { name: 'Next' })
  await bar.getByRole('button', { name: 'Scan out' }).click()
  const problem = page.getByLabel('Camera').getByRole('alert')
  await expect(problem).toContainText('There is no camera on this device. A scanner that types, or typing the number in the field above, works instead.')
  const box = page.getByLabel('Number or serial')
  await expect(box).toBeInViewport()
  expect((await box.boundingBox())!.y).toBeLessThan((await problem.boundingBox())!.y)
  await expect(bar.getByRole('button', { name: 'Stop camera' })).toHaveCount(0)
  await bar.getByRole('button', { name: 'Put the camera away' }).click()
  await expect(problem).toHaveCount(0)
  await expect(bar.getByRole('button', { name: 'Scan out' })).toBeVisible()
  await context.close()
})

// An item scanned out of a rack reported missing says the rack is what was marked found, and "It's not in … any more"
// takes it out of the rack and reports the rack missing again (audit, 20 October 2026, finding 102).
test('a speaker scanned from a rack reported missing, then said to be out of the rack', async ({ browser, request }) => {
  const id = tag()
  const at = new Date().toISOString()
  const setUp = [
    { name: 'model.create', args: { id: `rk${id}`, name: `Speaker rack ${id}`, department: 'audio', category: 'Cases', tracking: 'serialised', isCase: true, valueCents: null, notes: '' } },
    { name: 'model.create', args: { id: `sp${id}`, name: `d&b E8 ${id}`, department: 'audio', category: 'Speakers', tracking: 'serialised', isCase: false, valueCents: null, notes: '' } },
    { name: 'place.upsert', args: { id: `b${id}`, name: `Bay C1 ${id}`, notes: '' } },
    { name: 'asset.add', args: { id: `r${id}`, modelId: `rk${id}`, number: null, serial: '', placeId: `b${id}`, caseId: null, notes: '', fromCount: false } },
    ...[1, 2, 3].map((n) => ({
      name: 'asset.add',
      args: { id: `s${n}${id}`, modelId: `sp${id}`, number: null, serial: `E8-${n}-${id}`, placeId: null, caseId: `r${id}`, notes: '', fromCount: false },
    })),
    { name: 'project.create', args: { id: `lost${id}`, name: `Lost rack job ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '' } },
    { name: 'project.create', args: { id: `next${id}`, name: `Next job ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '' } },
    { name: 'move.record', args: { id: `mv${id}`, projectId: `lost${id}`, direction: 'out', assetId: `r${id}`, modelId: `rk${id}`, qty: 1, at } },
    { name: 'fault.report', args: { id: `f${id}`, kind: 'missing', assetId: `r${id}`, modelId: `rk${id}`, qty: 1, projectId: `lost${id}`, usable: false, note: 'Not back from the venue', at } },
  ].map((m, i) => ({ ...m, id: `setup${id}${i}`, createdAt: at }))
  const pushed = await request.post('/api/sync/push', { data: { clientId: `office${id}`, mutations: setUp } })
  expect((await pushed.json()).results.map((r: { status: string }) => r.status)).toEqual(setUp.map(() => 'applied'))

  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await ready(page, `#stock/item/r${id}`)
  const rack = (await page.getByRole('heading', { level: 1 }).textContent())!.match(/(?:SH-\d{6}|\d{4}-\d{3})/)![0]
  await ready(page, `#jobs/next${id}/pick`)
  await page.getByLabel('Number or serial').fill(`E8-1-${id}`)
  await page.getByLabel('Number or serial').press('Enter')
  const said = page.getByRole('status', { name: 'Last scan' })
  await expect(said).toContainText(`It was out with Lost rack job ${id}; now it's out with Next job ${id}.`)
  await expect(said).toContainText(`${rack}, the case it's kept in, was reported missing; it's marked found since this was in it.`)
  await page.getByRole('button', { name: `It's not in ${rack} any more` }).click()
  await expect(said).toHaveText(/^(?:SH-\d{6}|\d{4}-\d{3}) is out of (?:SH-\d{6}|\d{4}-\d{3}), and (?:SH-\d{6}|\d{4}-\d{3}) is reported missing again\.$/)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  // The rack is missing again, with its note; the speaker isn't in it.
  await ready(page, `#stock/item/r${id}`)
  await expect(page.locator('.facts')).toContainText('Missing: Not back from the venue')
  await ready(page, `#stock/item/s1${id}`)
  await expect(page.locator('.facts')).not.toContainText(rack)
})

test('a pick list printed to pick by hand, then to check back', async ({ browser }) => {
  const id = tag()
  const speaker = named('d&b V8', id)
  const cable = named('Speakon 5 m', id)
  const bay = named('Bay C1', id)
  const job = named('Dublin Tech Summit', id)
  const context = await browser.newContext({ viewport: phoneSize })
  const page = await context.newPage()
  // Printing opens the browser's own dialog; here it's counted instead.
  await page.addInitScript(() => {
    ;(window as unknown as { printed: number }).printed = 0
    window.print = () => void (window as unknown as { printed: number }).printed++
  })
  await ready(page)
  await newProduct(page, speaker)
  const speakers = await newItems(page, bay, 3)
  await newProduct(page, cable, 30)

  await page.goto('/#jobs')
  await page.getByRole('button', { name: 'New', exact: true }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add gig' }) })
  await form.getByLabel('Name', { exact: true }).fill(job)
  await form.getByLabel('Status').selectOption({ label: 'Confirmed' })
  await form.getByLabel('Phase 1', { exact: true }).fill('Show')
  await form.getByLabel('Phase 1 from').fill(fromToday(3))
  await form.getByLabel('Phase 1 to').fill(fromToday(4))
  await form.getByRole('button', { name: 'Add gig' }).click()
  await expect(page.getByRole('heading', { level: 1, name: job })).toBeVisible()
  await page.getByRole('tab', { name: 'Kit', exact: true }).click()
  await page.getByRole('button', { name: 'Add kit', exact: true }).click()
  for (const [product, qty] of [
    [speaker, 2],
    [cable, 8],
  ] as const) {
    const add = page.getByRole('form', { name: 'Add kit' })
    await add.getByLabel('Product').fill(product)
    await add.getByLabel('How many').fill(String(qty))
    await add.getByRole('button', { name: 'Add to kit' }).click()
  }
  await page.getByRole('region', { name: 'Kit' }).getByRole('link', { name: 'Pick list' }).click()
  await expect(page.locator('.pick-total')).toHaveText('0 of 10 out')

  // Printed: only the sheet is on the paper, with a box to tick, how many, where and the codes, and a line to write on.
  await more(page, 'Print to pick by hand')
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1)
  await page.emulateMedia({ media: 'print' })
  const sheet = page.locator('.pick-sheet')
  await expect(sheet).toBeVisible()
  await expect(page.locator('.app')).toBeHidden()
  await expect(sheet.getByRole('heading', { level: 1 })).toHaveText(job)
  await expect(sheet.locator('.sheet-facts dt')).toHaveText('10 to go out, 2 products')
  await expect(sheet).toContainText('In 3 days: Show')
  const speakerLine = sheet.locator('tr', { has: page.getByText(speaker, { exact: true }) })
  await expect(speakerLine.locator('td.n b')).toHaveText('2')
  await expect(speakerLine).toContainText(`${bay}: 3 here`)
  await expect(speakerLine.locator('.codes .number')).toHaveText(speakers)
  await expect(speakerLine.locator('.box')).toHaveText('')
  await expect(speakerLine.locator('.write .blank')).toHaveCount(1)
  await expect(sheet.locator('tr', { has: page.getByText(cable, { exact: true }) })).toContainText('Warehouse: 30 here')
  await expect(sheet.getByText('Picked by')).toBeVisible()
  await expect(sheet).toContainText('Also went, not on the list')
  // Black on white, whatever the screen's theme.
  await expect(sheet).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(sheet).toHaveCSS('color', 'rgb(0, 0, 0)')
  await page.setViewportSize({ width: 794, height: 1123 })
  await page.screenshot({ fullPage: true, ...shot('pick-printed') })
  await page.evaluate(() => dispatchEvent(new Event('afterprint')))
  await page.emulateMedia({ media: 'screen' })
  await page.setViewportSize(phoneSize)
  await expect(sheet).toHaveCount(0)

  // One speaker scanned out: on paper it's ticked under Already out on a fresh print, and the rest still to pick.
  await page.getByLabel('Number or serial').fill(speakers[0]!)
  await page.getByLabel('Number or serial').press('Enter')
  await expect(pickRow(page, speaker).locator('.count')).toHaveText('1 of 2 out')
  // The browser's own Print gets the same sheet.
  await page.emulateMedia({ media: 'print' })
  await page.evaluate(() => dispatchEvent(new Event('beforeprint')))
  await expect(sheet.locator('.sheet-facts dt')).toHaveText('10 to go out, 2 products; 1 already out')
  await expect(speakerLine).toContainText('1 out, 1 to go')
  await expect(speakerLine.locator('.codes .number')).toHaveText(speakers.slice(1))
  await page.evaluate(() => dispatchEvent(new Event('afterprint')))
  await page.emulateMedia({ media: 'screen' })

  // Coming back, it prints what's still out to check off.
  await more(page, 'Coming back')
  await more(page, 'Print to check back by hand')
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(2)
  await page.emulateMedia({ media: 'print' })
  await expect(sheet.locator('.kicker')).toHaveText('Session Hire · coming back')
  await expect(sheet.locator('.sheet-facts dt')).toHaveText('1 still out, 1 product')
  await expect(speakerLine.locator('.codes .number')).toHaveText([speakers[0]!])
  await expect(sheet.getByText('Checked in by')).toBeVisible()
  await context.close()
})

// Before the first stock count much of the kit isn't labelled or counted (Colly, Kormac, 2 December 2026): a product with
// nothing in the stock list is counted out all the same, and the same product on the kit twice reads as one figure and note.
test('kit not in the stock list yet is counted out', async ({ browser }) => {
  const id = tag()
  const truss = named('H30V truss 2 m', id)
  const job = named('Kormac', id)
  const context = await browser.newContext({ viewport: phoneSize })
  const page = await context.newPage()
  await ready(page)
  await newProduct(page, truss)

  await page.goto('/#jobs')
  await page.getByRole('button', { name: 'New', exact: true }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add gig' }) })
  await form.getByLabel('Name', { exact: true }).fill(job)
  await form.getByLabel('Status').selectOption({ label: 'Confirmed' })
  await form.getByLabel('Phase 1', { exact: true }).fill('Show')
  await form.getByLabel('Phase 1 from').fill(fromToday(2))
  await form.getByLabel('Phase 1 to').fill(fromToday(2))
  await form.getByRole('button', { name: 'Add gig' }).click()
  await expect(page.getByRole('heading', { level: 1, name: job })).toBeVisible()
  await page.getByRole('tab', { name: 'Kit', exact: true }).click()
  await page.getByRole('button', { name: 'Add kit', exact: true }).click()
  const add = page.getByRole('form', { name: 'Add kit' })
  await add.getByLabel('Product').fill(truss)
  await add.getByLabel('How many').fill('4')
  await add.getByRole('button', { name: 'Add to kit' }).click()
  await page.getByRole('region', { name: 'Kit' }).getByRole('link', { name: 'Pick list' }).click()

  const row = pickRow(page, truss)
  await expect(row.locator('.count')).toHaveText('0 of 4 out')
  await expect(row.locator('.kit-state')).toHaveText("Not in the stock list yet. Count them out below as they go, or subhire them on the job's page.")
  await expect(row.locator('.count-row p')).toHaveText('Not labelled yet')
  await row.getByRole('button', { name: 'Count out 4' }).click()
  await expect(page.getByRole('status', { name: 'Last scan' })).toHaveText(`4 × ${truss} counted out.`)
  await expect(row.locator('.count')).toHaveText('4 of 4 out')
  await expect(page.locator('.pick-total')).toHaveText('All 4 out: ready to load.')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await context.close()
})

/**
 * Kit the office's quote missed, put on the job from its pick list by whoever picks it (Colly, 3 December 2026): a product found
 * and added with why, which turns up on the list ready to count out, its note saying it was added there; and an item scanned out
 * that wasn't on the kit, put on it in one press.
 */
test('kit the quote missed is added at the pick list', async ({ browser }) => {
  const id = tag()
  const truss = named('H30V truss 3 m', id)
  const cable = named('Socapex 20 m', id)
  const di = named('Radial DI', id)
  const job = named('Kormac encore', id)
  const context = await browser.newContext({ viewport: phoneSize })
  const page = await context.newPage()
  await ready(page)
  await newProduct(page, truss)
  await newProduct(page, cable, 10)
  await newProduct(page, di)
  const diNumber = (await newItems(page, 'Shelf D', 1))[0]!

  await page.goto('/#jobs')
  await page.getByRole('button', { name: 'New', exact: true }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add gig' }) })
  await form.getByLabel('Name', { exact: true }).fill(job)
  await form.getByLabel('Status').selectOption({ label: 'Confirmed' })
  await form.getByLabel('Phase 1', { exact: true }).fill('Show')
  await form.getByLabel('Phase 1 from').fill(fromToday(2))
  await form.getByLabel('Phase 1 to').fill(fromToday(2))
  await form.getByRole('button', { name: 'Add gig' }).click()
  await expect(page.getByRole('heading', { level: 1, name: job })).toBeVisible()
  await page.getByRole('tab', { name: 'Kit', exact: true }).click()
  await page.getByRole('button', { name: 'Add kit', exact: true }).click()
  const onJob = page.getByRole('form', { name: 'Add kit' })
  await onJob.getByLabel('Product').fill(truss)
  await onJob.getByLabel('How many').fill('4')
  await onJob.getByRole('button', { name: 'Add to kit' }).click()
  await page.getByRole('region', { name: 'Kit' }).getByRole('link', { name: 'Pick list' }).click()
  await expect(page.locator('.pick-total')).toContainText('4')

  // Found on the stock list, with why.
  await page.getByRole('button', { name: 'Add kit', exact: true }).click()
  const add = page.getByRole('form', { name: 'Add kit' })
  await expect(add.getByRole('heading', { name: 'Add kit the job needs' })).toBeVisible()
  await add.getByLabel('Product').fill(cable)
  await add.getByLabel('How many').fill('2')
  await add.getByLabel('Why').fill('spares')
  await add.getByRole('button', { name: 'Add to kit' }).click()
  await expect(add.locator('.added')).toHaveText(`Added 2 × ${cable} for the whole job. Scan or count them out on the list.`)
  const row = pickRow(page, cable)
  await expect(row.locator('.count')).toHaveText('0 of 2 out')
  await expect(row.locator('.pick-note.at-pick')).toHaveText('Added at the pick list spares')
  // Added by mistake, it comes off again here, and Undo puts it back (step 3 of the pick list redesign, 10 December 2026).
  const said = page.getByRole('status', { name: 'Last scan' })
  await row.getByRole('button', { name: 'Take off the kit' }).click()
  await expect(said).toHaveText(`${cable} is off the kit for ${job}.`)
  await expect(row).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(said).toHaveText(`Undone: ${cable} is on the kit for ${job} again.`)
  await expect(row.locator('.count')).toHaveText('0 of 2 out')
  await row.getByRole('button', { name: 'Count out 2' }).click()
  await expect(row.locator('.count')).toHaveText('2 of 2 out')

  // Scanned out though it wasn't on the kit, then put on it in one press.
  await page.getByLabel('Number or serial').fill(diNumber)
  await page.getByLabel('Number or serial').press('Enter')
  const extra = pickRow(page, di)
  await expect(extra.locator('.kit-state')).toHaveText(`Not on the kit for ${job}.`)
  // The answer to the scan, in the bar, offers the same beside its Undo; taken, its own Undo takes the line off again.
  const bar = page.getByRole('region', { name: 'Next' })
  await bar.getByRole('button', { name: 'Add to the kit' }).click()
  await expect(said).toHaveText(`1 × ${di} on the kit for ${job} now.`)
  await expect(extra.locator('.count')).toHaveText('1 of 1 out')
  await expect(bar.getByRole('button', { name: 'Add to the kit' })).toHaveCount(0)
  await bar.getByRole('button', { name: 'Undo' }).click()
  await expect(said).toHaveText(`Undone: ${di} is off the kit for ${job} again.`)
  await expect(extra.locator('.kit-state')).toHaveText(`Not on the kit for ${job}.`)
  await extra.getByRole('button', { name: 'Add it to the kit' }).click()
  await expect(said).toHaveText(`1 × ${di} on the kit for ${job} now.`)
  await expect(extra.locator('.count')).toHaveText('1 of 1 out')
  await expect(extra.locator('.pick-note.at-pick')).toHaveText('Added at the pick list')
  // Taken off the kit with its one item out: the item isn't going either, so it's back in stock and the row is gone. Undo
  // puts both back.
  const taken = extra.getByRole('button', { name: 'Take off the kit' })
  if (!(await taken.isVisible())) await page.locator('.pick-done', { has: extra }).locator('summary').click()
  await taken.click()
  await expect(said).toHaveText(`${di} is off the kit for ${job}. 1 item scanned out for it is back in stock.`)
  await expect(extra).toHaveCount(0)
  await bar.getByRole('button', { name: 'Undo' }).click()
  await expect(said).toHaveText(`Undone: ${di} is on the kit for ${job} again.`)
  await expect(extra.locator('.count')).toHaveText('1 of 1 out')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await context.close()
})
