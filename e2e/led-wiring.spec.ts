import { expect, test, type APIRequestContext, type Page } from './test.js'
import { keepsAtLargerText } from './larger-text.ts'

/**
 * The crew's wiring plan for the LED screens on a job's quote (ADR 0212), end to end. The office reads it on the job's Show
 * pack tab, drawn on the device from the quote: the screen from behind, every data line with its port and every power circuit
 * with its way on the distro, the same in words, and printed on its own. Its lines and its circuits are each cabled one of
 * five ways, from an edge of the screen or in the fewest (ADR 0214): two choices, which the office's card keeps with the job
 * as they're made, with an Undo (ADR 0217). Whoever has said yes to a call on the job opens the same plan from their call
 * sheet, on their own link, where the server draws it: a freelancer's phone holds no quote to draw it from. It opens as the
 * office has it, and the other ways are one choice away on that copy alone. Nobody else's link shows it, and it never says
 * a price.
 *
 * One job for the three tests, made once: a hung screen 16 panels by 7 with a backup on every line, its processor, its data
 * cable and its distro under it on a quote that has gone to the client, and a call on it that one freelancer has said yes to.
 */

test.describe.configure({ mode: 'serial' })

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
// Letters only, so nothing in a product's name reads as a length, a weight or a number of ways.
const run = Array.from({ length: 6 }, () => 'abcdefghjkmnpqrstuvwxyz'[Math.floor(Math.random() * 23)]).join('')
// Pictures for the pull request, taken only when asked for (SHOTS names the folder), once what's moving has arrived.
const shots = process.env.SHOTS
// Each run's stock has names of its own, since the tests share a server with every other file's. The pictures are taken
// with this file alone on a fresh server, so there the names are as a hire company has them.
const named = (name: string) => (shots ? name : `${name} ${run}`)
async function shot(page: Page, name: string, fullPage = false) {
  if (!shots) return
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage })
}
/** A picture with something in the middle of the screen, where a page is longer than it, or with it at the top. */
async function shotAt(page: Page, name: string, middle: ReturnType<Page['locator']>, block: 'center' | 'start' = 'center') {
  if (!shots) return
  // Once the app has finished gliding to the tab it opened on, which would carry the page back.
  await page.waitForTimeout(900)
  await middle.evaluate((el, at) => el.scrollIntoView({ block: at }), block)
  await shot(page, name)
}
const phoneSize = { width: 390, height: 844 }

async function push(request: APIRequestContext, key: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `wire-${run}-${key}`, mutations: mutations.map(([name, args], i) => ({ id: `wire-${run}-${key}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

const k = (key: string) => `wire-${key}-${run}`
// A panel half a metre square with its pixels, weight and power on its product, on a card every NovaStar processor drives.
const PRODUCTS: [key: string, name: string, more: Record<string, unknown>][] = [
  ['panel', 'Absen NT 3.9', { department: 'video', category: 'Video equipment', weightKg: 7.5, powerW: 160, panel: { widthMm: 500, heightMm: 500, pixelsW: 128, pixelsH: 128, card: 'A8s' } }],
  ['processor', 'Novastar MX30', { department: 'video', category: 'LED Processor' }],
  ['reel', 'Cat 5 reel', { department: 'other', category: 'Cables', lengthM: 100 }],
  ['distro', 'SES 18 way video distro', { department: 'power', category: 'Power' }],
]
const job = named('Harbour screen')
const SCREEN = 'LED screen 8 m × 3.5 m, hung'
const tech = `Dara ${run[0]!.toUpperCase()}${run.slice(1)}`
const other = `Nell ${run[0]!.toUpperCase()}${run.slice(1)}`

/** A person's own link, read from what the server keeps of them. */
async function linkOf(request: APIRequestContext, personId: string) {
  const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: { entity: string; id: string; data: { linkToken: string } }[] }
  return `/f/${changes.filter((c) => c.entity === 'person' && c.id === personId).at(-1)!.data.linkToken}`
}

test.beforeAll(async ({ request }) => {
  const line = (key: string, what: string, qty: number, unitCents: number, more: Record<string, unknown>) => ({ id: k(key), kind: 'kit', what, ref: null, group: 'LED screen', qty, days: 2, unitCents, vat: '23', ...more })
  const under = (key: string, qty: number, unitCents: number) => line(`l-${key}`, named(PRODUCTS.find(([p]) => p === key)![1]), qty, unitCents, { modelId: k(key), under: k('head') })
  await push(request, 'made', [
    ['place.upsert', { id: k('bay'), name: named('Screen bay'), notes: '' }],
    ...PRODUCTS.map(([key, name, more]): [string, Record<string, unknown>] => ['model.create', { id: k(key), name: named(name), tracking: 'bulk', isCase: false, valueCents: null, notes: '', ...more }]),
    ['stock.set', { modelId: k('panel'), placeId: k('bay'), caseId: null, qty: 120 }],
    ['project.create', { id: k('job'), name: job, clientId: null, venueId: null, status: 'quoted', notes: '' }],
    ['phase.add', { id: k('show'), projectId: k('job'), name: 'Show', start: day(40), end: day(41), venueId: null, notes: '' }],
    // The screen as the builder leaves it on a quote: its own line with the answers it was built from, and its kit under it.
    [
      'quote.save',
      {
        id: k('quote'),
        projectId: k('job'),
        lines: [line('head', SCREEN, 1, 0, { screen: { panel: k('panel'), cols: 16, rows: 7, stands: 'hung', backup: true } }), under('panel', 112, 2_000), under('processor', 1, 10_000), under('reel', 8, 1_500), under('distro', 1, 4_000)],
        discountPct: 0,
        notes: '',
      },
    ],
    ['quote.sent', { id: k('quote'), on: day(0) }],
    ['person.upsert', { id: k('tech'), name: tech, kind: 'freelancer', email: `dara.${run}@example.com`, phone: '+353 87 555 0151', skills: ['video'], dayRateCents: null, notes: '' }],
    ['person.upsert', { id: k('other'), name: other, kind: 'freelancer', email: `nell.${run}@example.com`, phone: '+353 87 555 0152', skills: ['video'], dayRateCents: null, notes: '' }],
    ['call.create', { id: k('call'), projectId: k('job'), phaseId: k('show'), project: job, phase: 'Show', venue: '', role: 'LED tech', start: day(40), end: day(41), callTime: '08:00', needed: 1, dayRateCents: null, details: '', replyBy: null }],
    ['offer.send', { id: k('offer'), callId: k('call'), personId: k('tech'), override: false }],
    ['offer.respond', { id: k('offer'), answer: 'accept', days: null, note: '' }],
  ])
})

/** The words the plan says of this screen, on whichever page draws it. */
const FACTS = () => [
  `16 panels across by 7 down of ${named('Absen NT 3.9')}: 112 panels.`,
  `4 data lines from 1 × ${named('Novastar MX30')}, each with a backup. Cabled from the top in whole columns: no line has more than 28 panels.`,
  `8 power circuits of 16 A from 1 × ${named('SES 18 way video distro')}. That is 1 more than the fewest, so that no column is split between two. Cabled from the top in whole columns: none feeds more than 14 panels.`,
]
const WAYS = ['From the top', 'From the bottom', 'From the left', 'From the right', 'Fewest cables']

test('at a desk, the Show pack draws the wiring plan from the quote, cables it each way that is asked and prints it on its own', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 })).newPage()
  // Printing opens the browser's own dialog; here it's counted instead.
  await page.addInitScript(() => {
    ;(window as unknown as { printed: number }).printed = 0
    window.print = () => void (window as unknown as { printed: number }).printed++
  })
  await page.goto(`/#jobs/${k('job')}/pack`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const card = page.getByRole('region', { name: 'Wiring plan' })
  const sheet = card.getByRole('article', { name: SCREEN })
  for (const fact of FACTS()) await expect(sheet).toContainText(fact)
  await expect(sheet.locator('.warn-line')).toHaveCount(0)

  // Two drawings from behind, each said in a line for whoever can't see it, with the same in words after it.
  const figures = sheet.getByRole('img')
  await expect(figures).toHaveCount(2)
  await expect(figures.nth(0)).toHaveAttribute('aria-label', 'The screen from behind: its 4 data lines, each from its first panel to its last. The list after it says the same.')
  await expect(sheet.locator('figcaption').nth(0)).toHaveText("From behind: column 1, the audience's left, is on the right. A ring is a line's first panel, with its port. A square is its last, with the port its backup goes back into.")
  const lines = sheet.locator('.wire-words').nth(0)
  await expect(lines.locator('summary')).toHaveText('Each line in words (4)')
  await expect(lines.getByRole('listitem')).toHaveText([
    'Port 128 panels: column 1, row 1 to column 4, row 1Backup into port 5',
    'Port 228 panels: column 5, row 1 to column 8, row 1Backup into port 6',
    'Port 328 panels: column 9, row 1 to column 12, row 1Backup into port 7',
    'Port 428 panels: column 13, row 1 to column 16, row 1Backup into port 8',
  ])
  const circuits = sheet.locator('.wire-words').nth(1)
  await expect(circuits.locator('summary')).toHaveText('Each circuit in words (8)')
  await expect(circuits.getByRole('listitem').first()).toHaveText('Way 114 panels, 2,240 W at most: column 1, row 1 to column 2, row 1')
  // What it's for is kit and cable: no price from the quote is on it.
  await expect(card).not.toContainText('€')
  await shotAt(page, 'wiring-desk', sheet.locator('.wire-figure').first())
  await shotAt(page, 'wiring-desk-power', sheet.locator('.wire-figure').nth(1))

  // A hung screen is cabled from the top, its lines and its circuits both: each has its own choice of five, the plan's own marked.
  const ways = sheet.getByRole('group', { name: `How ${SCREEN} is cabled` })
  const data = ways.getByLabel('Data cabled')
  const power = ways.getByLabel('Power cabled')
  for (const choice of [data, power]) {
    await expect(choice).toHaveValue('top')
    await expect(choice.locator('option')).toHaveText(WAYS.map((way, i) => (i ? way : `${way} (suggested)`)))
  }
  const back = ways.getByRole('button', { name: 'Back to the suggested cabling' })
  await expect(back).toHaveCount(0)
  await sheet.getByText('How to read it').click()
  await expect(sheet.locator('.wire-notes')).toContainText("Every line and circuit starts at the top, where a hung screen's cables come down.")
  // The two choices come before the facts, which a choice changes: so choosing doesn't move the choice just made. Where
  // it stands is measured from the top of its screen's plan, since the page itself may have been carried along.
  const placed = () =>
    sheet.evaluate((el) => {
      const choice = el.querySelector('.wire-ways select')!.getBoundingClientRect()
      const fact = el.querySelector(':scope > p')!.getBoundingClientRect()
      return { choice: Math.round(choice.top - el.getBoundingClientRect().top), under: fact.top >= choice.bottom }
    })
  const before = await placed()
  expect(before.under).toBe(true)
  // The lines from the left as it's drawn: whole rows from column 16, the audience's right. The circuits stay as they were.
  await data.selectOption('left')
  await expect(lines.getByRole('listitem')).toHaveText([
    'Port 132 panels: column 16, row 1 to column 16, row 2Backup into port 5',
    'Port 232 panels: column 16, row 3 to column 16, row 4Backup into port 6',
    'Port 332 panels: column 16, row 5 to column 16, row 6Backup into port 7',
    'Port 416 panels: column 16, row 7 to column 1, row 7Backup into port 8',
  ])
  await expect(sheet).toContainText("Cabled from the left as it's drawn (the audience's right) in whole rows: no line has more than 32 panels.")
  await expect(circuits.getByRole('listitem').first()).toHaveText('Way 114 panels, 2,240 W at most: column 1, row 1 to column 2, row 1')
  await expect(sheet.locator('.wire-notes')).toContainText("Every data line starts at the left as it's drawn, which is the audience's right.")
  // The office's choice is kept with the job as it's made, with no Save to press: a pop-up says so and offers Undo, the
  // list marks it beside the plan's own, and the way back to the plan's is there.
  await expect(ways).toContainText("A choice here is kept with the job: the crew's copy opens on it, and they can still look at the other ways.")
  const kept = page.locator('.toast:not([data-leaving])').filter({ hasText: 'Kept for the crew' })
  await expect(kept).toContainText(`${SCREEN}: data cabled from the left as it's drawn.`)
  await expect(data.locator('option')).toHaveText(WAYS.map((way, i) => (i === 0 ? `${way} (suggested)` : i === 2 ? `${way} (office's choice)` : way)))
  await expect(back).toBeVisible()
  await shotAt(page, 'kept-desk', ways)
  // Undo takes it back, and says so.
  await kept.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('.toast:not([data-leaving])').filter({ hasText: 'Undone' })).toContainText(`${SCREEN} is cabled as it was.`)
  await expect(data).toHaveValue('top')
  await expect(back).toHaveCount(0)
  await expect(lines.getByRole('listitem').first()).toHaveText('Port 128 panels: column 1, row 1 to column 4, row 1Backup into port 5')
  await data.selectOption('left')
  await expect(lines.getByRole('listitem').first()).toHaveText('Port 132 panels: column 16, row 1 to column 16, row 2Backup into port 5')
  // The circuits in the fewest: seven whole rows where whole columns took eight.
  await power.selectOption('fewest')
  await expect(page.locator('.toast:not([data-leaving])').filter({ hasText: 'Kept for the crew' })).toContainText(`${SCREEN}: power cabled in the fewest cables.`)
  await expect(circuits.locator('summary')).toHaveText('Each circuit in words (7)')
  await expect(circuits.getByRole('listitem').first()).toHaveText('Way 116 panels, 2,560 W at most: column 1, row 1 to column 16, row 1')
  await expect(sheet).toContainText('7 power circuits of 16 A from 1 × ')
  await expect(sheet).toContainText('Cabled in the fewest circuits, in whole rows: none feeds more than 16 panels.')
  await expect(sheet.locator('.wire-notes')).toContainText('The power circuits are the fewest that feed the screen, whichever way each then runs.')
  await expect(data).toHaveValue('left')
  await expect(power).toHaveValue('fewest')
  expect(await placed()).toEqual(before)
  await shotAt(page, 'ways-desk', sheet.locator('.wire-figure').first())
  await shotAt(page, 'ways-desk-whole', sheet, 'start')
  await shotAt(page, 'ways-desk-power', sheet.locator('.wire-figure').nth(1))
  // Kept with the job, not with this copy: the page opened again has both as the office chose them.
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.reload()
  await expect(data).toHaveValue('left')
  await expect(power).toHaveValue('fewest')
  await expect(power.locator('option').last()).toHaveText("Fewest cables (office's choice)")
  await expect(circuits.locator('summary')).toHaveText('Each circuit in words (7)')
  // One press is the way back to the plan's own, and the focus goes to the first choice, since the button goes with its
  // press. It is a change as any other is: said in a pop-up, with an Undo.
  await back.click()
  await expect(page.locator('.toast:not([data-leaving])').filter({ hasText: 'Back to the suggested cabling' })).toContainText(`${SCREEN}: the crew's copy opens as the plan suggests.`)
  await expect(lines.getByRole('listitem').first()).toHaveText('Port 128 panels: column 1, row 1 to column 4, row 1Backup into port 5')
  await expect(circuits.locator('summary')).toHaveText('Each circuit in words (8)')
  await expect(data).toHaveValue('top')
  await expect(power).toHaveValue('top')
  await expect(back).toHaveCount(0)
  await expect(data).toBeFocused()
  // The plan's own way chosen by name keeps nothing, so there is nothing to go back from.
  await data.selectOption('bottom')
  await expect(back).toBeVisible()
  await expect(lines.getByRole('listitem').first()).toHaveText('Port 128 panels: column 1, row 7 to column 4, row 7Backup into port 5')
  await data.selectOption('top')
  await expect(back).toHaveCount(0)
  // What is printed is the plan as it's cabled on the screen: here, its lines from the left.
  await data.selectOption('left')

  // Printed: only the plan is on the page, under the job's name, every list open.
  await card.getByRole('button', { name: 'Print the wiring plan' }).click()
  const printed = page.locator('.print-sheet.wiring-paper')
  await expect(printed.locator('h1')).toHaveText(job)
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1)
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.tabs')).toBeHidden()
  await expect(printed).toBeVisible()
  await expect(printed.getByText('Port 4', { exact: true })).toBeVisible()
  await expect(printed.getByText('Way 8', { exact: true })).toBeVisible()
  await expect(printed.locator('details')).toHaveCount(0)
  // The plan as it's cabled, and how to read it, with nothing to choose on paper.
  await expect(printed).toContainText("Cabled from the left as it's drawn (the audience's right) in whole rows: no line has more than 32 panels.")
  await expect(printed).toContainText("Every data line starts at the left as it's drawn, which is the audience's right.")
  await expect(printed.locator('select')).toHaveCount(0)
  if (shots) await page.pdf({ path: `${shots}/wiring-paper.pdf`, preferCSSPageSize: true })
  await page.emulateMedia({ media: 'screen' })
  await page.evaluate(() => dispatchEvent(new Event('afterprint')))
  await expect(printed).toHaveCount(0)
  // Left as the plan suggests, for whoever opens the job next.
  await back.click()
  await expect(back).toHaveCount(0)
  await expect(page.locator('.conn')).toHaveText('Up to date')
})

test('on a phone the drawing scrolls sideways alone, and nothing else on the page does', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: phoneSize, deviceScaleFactor: shots ? 2 : 1, hasTouch: true, isMobile: true })).newPage()
  await page.goto(`/#jobs/${k('job')}/pack`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const card = page.getByRole('region', { name: 'Wiring plan' })
  await expect(card.getByRole('img')).toHaveCount(2)
  await card.scrollIntoViewIfNeeded()
  // The page is no wider than the phone: only the drawing's own box moves sideways, and it never scrolls up and down inside the page.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phoneSize.width)
  const boxes = await card.locator('.wire-scroll').evaluateAll((els) => els.map((el) => ({ sideways: el.scrollWidth > el.clientWidth, down: el.scrollHeight - el.clientHeight, overflowY: getComputedStyle(el).overflowY })))
  expect(boxes).toEqual([
    { sideways: true, down: 0, overflowY: 'hidden' },
    { sideways: true, down: 0, overflowY: 'hidden' },
  ])
  // Its numbers stay at the size they're set, which is the smallest the app sets anything: the drawing is never shrunk to fit.
  const fig = await card.getByRole('img').first().evaluate((el) => ({ shown: el.getBoundingClientRect().width, natural: Number(el.getAttribute('width')), text: getComputedStyle(el.querySelector('.wire-mark')!).fontSize }))
  expect(fig).toEqual({ shown: fig.natural, natural: 692, text: '12px' })
  // It opens at its right end, where column 1 and port 1 are, with the rows numbered down that side too.
  const opened = await card.locator('.wire-scroll').first().evaluate((el) => {
    const box = el.getBoundingClientRect()
    const one = [...el.querySelectorAll('.wire-mark')].find((t) => t.textContent === '1')!.getBoundingClientRect()
    return { portOneInView: one.left >= box.left && one.right <= box.right, atRightEnd: Math.round(el.querySelector('svg')!.getBoundingClientRect().right - box.right) }
  })
  expect(opened).toEqual({ portOneInView: true, atRightEnd: 0 })
  await shotAt(page, 'wiring-phone', card.locator('.wire-figure').first())
  // The two choices are each a thumb's height, and choosing one leaves the page no wider than the phone.
  const ways = card.getByRole('group', { name: `How ${SCREEN} is cabled` })
  for (const label of ['Data cabled', 'Power cabled']) expect((await ways.getByLabel(label).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await ways.getByLabel('Power cabled').selectOption('right')
  await expect(card).toContainText("Cabled from the right as it's drawn (the audience's left) in whole rows: none feeds more than 16 panels.")
  await expect(ways.getByRole('button', { name: 'Back to the suggested cabling' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phoneSize.width)
  await shotAt(page, 'ways-phone', ways)
  await shotAt(page, 'ways-phone-power', card.locator('.wire-figure').nth(1))
  // The narrowest phone: the choices and the way back still fit the page.
  await page.setViewportSize({ width: 320, height: 700 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await shotAt(page, 'ways-phone-320', ways)
  // The pop-up that says it was kept is no wider than the phone either, and its Undo is a thumb's height.
  const undo = page.locator('.toast:not([data-leaving])').filter({ hasText: 'Kept for the crew' }).getByRole('button', { name: 'Undo' })
  await ways.getByLabel('Data cabled').selectOption('bottom')
  // Measured once the toast has come in: mid-way it's drawn a hair smaller (43.99997 on CI).
  await expect.poll(async () => (await undo.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await shot(page, 'kept-phone-320')
  // Left as the plan suggests, for whoever opens the job next.
  await ways.getByRole('button', { name: 'Back to the suggested cabling' }).click()
  await expect(ways.getByRole('button', { name: 'Back to the suggested cabling' })).toHaveCount(0)
  await expect(page.locator('.conn')).toHaveText('Up to date')
})

test('whoever said yes to a call opens the plan from their call sheet, and nobody else has it', async ({ browser, request }) => {
  const link = await linkOf(request, k('tech'))
  // A plain page with no sign-in and no script: the server draws it.
  const phone = await (await browser.newContext({ viewport: phoneSize, deviceScaleFactor: shots ? 2 : 1, javaScriptEnabled: false })).newPage()
  await phone.goto(`${link}/sheet/${k('call')}`)
  const offer = phone.locator('#wiring')
  await expect(offer.getByRole('heading')).toHaveText('LED screen')
  await expect(offer).toContainText('The screen from behind: every data line with its port, every power circuit with its way.')
  await shot(phone, 'wiring-callsheet-link')
  await offer.getByRole('link', { name: 'Wiring plan ›' }).click()

  await expect(phone).toHaveURL(new RegExp(`${link}/sheet/${k('call')}/wiring$`))
  await expect(phone.getByRole('heading', { level: 1 })).toHaveText(job)
  await keepsAtLargerText(phone, 'the wiring plan')
  const sheet = phone.getByRole('region', { name: SCREEN })
  for (const fact of FACTS()) await expect(sheet).toContainText(fact)
  await expect(sheet.getByRole('img')).toHaveCount(2)
  await expect(sheet.locator('.wire-words').nth(0).getByRole('listitem').first()).toHaveText('Port 128 panels: column 1, row 1 to column 4, row 1Backup into port 5')
  // No price from the quote, and the page is no wider than the phone.
  await expect(phone.locator('body')).not.toContainText('€')
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phoneSize.width)
  await shot(phone, 'wiring-crew-phone')
  await shot(phone, 'wiring-crew-phone-full', true)
  await shotAt(phone, 'wiring-crew-figure', sheet.locator('.wire-figure').first())
  if (shots) await phone.pdf({ path: `${shots}/wiring-crew-paper.pdf`, preferCSSPageSize: true })
  // On paper nothing can be opened, so what the screen folds is printed in full, and the way to turn it is left off.
  await expect(sheet.locator('.wire-paper').first()).toBeHidden()
  await phone.emulateMedia({ media: 'print' })
  await expect(sheet.locator('details')).toHaveCount(3)
  for (const folded of await sheet.locator('details').all()) await expect(folded).toBeHidden()
  await expect(sheet.locator('.wire-paper').nth(0)).toContainText('Backup into port 8')
  await expect(sheet.locator('.wire-paper').nth(2)).toContainText("It's drawn from behind, as you stand to cable it")
  await expect(sheet.getByRole('button', { name: 'Draw it this way' })).toBeHidden()
  await phone.emulateMedia({ media: 'screen' })

  // The two choices are a form, since the page has no script: it draws the same plan cabled as asked, where the page
  // stood, with what was asked in the address alone, and one link leads back.
  const data = sheet.getByLabel('Data cabled')
  const power = sheet.getByLabel('Power cabled')
  await expect(data).toHaveValue('top')
  await expect(data.locator('option')).toHaveText(WAYS.map((way, i) => (i ? way : `${way} (suggested)`)))
  await expect(sheet.getByRole('link', { name: 'Back to the suggested cabling ›' })).toHaveCount(0)
  await data.selectOption('bottom')
  await power.selectOption('left')
  await sheet.getByRole('button', { name: 'Draw it this way' }).click()
  await expect(phone).toHaveURL(/\/wiring\?data1=bottom&power1=left#screen-1$/)
  await expect(sheet.locator('.wire-words').nth(0).getByRole('listitem').first()).toHaveText('Port 128 panels: column 1, row 7 to column 4, row 7Backup into port 5')
  await expect(sheet.locator('.wire-words').nth(1).getByRole('listitem').first()).toHaveText('Way 116 panels, 2,560 W at most: column 16, row 1 to column 1, row 1')
  await expect(sheet).toContainText("Cabled from the left as it's drawn (the audience's right) in whole rows: none feeds more than 16 panels.")
  await expect(data).toHaveValue('bottom')
  await expect(power).toHaveValue('left')
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phoneSize.width)
  await shotAt(phone, 'ways-crew-phone', sheet.locator('form.wire-ways'))
  await phone.setViewportSize({ width: 320, height: 700 })
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await shotAt(phone, 'ways-crew-phone-320', sheet.locator('form.wire-ways'))
  await phone.setViewportSize(phoneSize)
  await sheet.getByRole('link', { name: 'Back to the suggested cabling ›' }).click()
  await expect(phone).toHaveURL(/\/wiring#screen-1$/)
  await expect(sheet.locator('.wire-words').nth(0).getByRole('listitem').first()).toHaveText('Port 128 panels: column 1, row 1 to column 4, row 1Backup into port 5')
  await phone.getByRole('link', { name: '‹ Call sheet' }).click()
  await expect(phone).toHaveURL(new RegExp(`${link}/sheet/${k('call')}$`))

  // The office chooses a way at its desk. It is kept with the job, so this copy opens on it: drawn that way, and marked in
  // the list beside the plan's own, with nothing to go back from.
  const office = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  await office.goto(`/#jobs/${k('job')}/pack`)
  await expect(office.locator('.conn')).toHaveText('Up to date')
  await office.getByRole('group', { name: `How ${SCREEN} is cabled` }).getByLabel('Data cabled').selectOption('bottom')
  await expect(office.locator('.toast:not([data-leaving])').filter({ hasText: 'Kept for the crew' })).toBeVisible()
  await expect
    .poll(async () => {
      await phone.goto(`${link}/sheet/${k('call')}/wiring`)
      return data.inputValue()
    })
    .toBe('bottom')
  await expect(data.locator('option')).toHaveText(WAYS.map((way, i) => (i === 0 ? `${way} (suggested)` : i === 1 ? `${way} (office's choice)` : way)))
  await expect(power).toHaveValue('top')
  await expect(sheet.locator('.wire-words').nth(0).getByRole('listitem').first()).toHaveText('Port 128 panels: column 1, row 7 to column 4, row 7Backup into port 5')
  await expect(sheet).toContainText("It opens as the office has it: another way is on this copy only, and isn't kept.")
  await expect(sheet.getByRole('link', { name: /^Back to the/ })).toHaveCount(0)
  await expect(sheet).not.toContainText('The office has them')
  await shotAt(phone, 'office-way-crew-phone', sheet.locator('form.wire-ways'), 'start')
  // Something changes on site: another way is one choice away on this copy, with the office's said in words and one link back to it.
  await data.selectOption('right')
  await sheet.getByRole('button', { name: 'Draw it this way' }).click()
  await expect(phone).toHaveURL(/\/wiring\?data1=right&power1=top#screen-1$/)
  await expect(data).toHaveValue('right')
  await expect(sheet).toContainText('The office has them cabled from the bottom')
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phoneSize.width)
  await shotAt(phone, 'other-way-crew-phone', sheet.locator('form.wire-ways'), 'start')
  await sheet.getByRole('link', { name: "Back to the office's cabling ›" }).click()
  await expect(phone).toHaveURL(/\/wiring#screen-1$/)
  await expect(data).toHaveValue('bottom')
  // The office's way isn't changed by anyone looking: its own card has it still.
  await office.reload()
  await expect(office.getByRole('group', { name: `How ${SCREEN} is cabled` }).getByLabel('Data cabled')).toHaveValue('bottom')

  // Somebody who isn't on the call has no call sheet for it, and no plan.
  const theirs = await linkOf(request, k('other'))
  const res = await phone.goto(`${theirs}/sheet/${k('call')}/wiring`)
  expect(res!.status()).toBe(404)
  await expect(phone.locator('body')).toContainText("There's no wiring plan here for you")
  await expect(phone.locator('.wire-fig')).toHaveCount(0)
})
