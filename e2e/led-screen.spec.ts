import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'

/**
 * The LED screen builder on a quote (ADR 0207), end to end: Add LED screen opens a sheet that asks how big, which panel and
 * whether it's hung or ground stacked; a panel's size is asked the first time it's used and kept on its product; the kit that
 * makes the screen is listed with the reason for each count and what it comes to; and one press puts the screen on the quote
 * with that kit under it, in an LED screen group. Its line opens the builder again to change it, which says what the change
 * does before it's made. Its data lines are counted as it's cabled, with a data cable for each or, by one tick, fibre and
 * its converters (ADR 0208), and by another a backup on every line (ADR 0209). A panel's receiving card is one of its facts,
 * picked from a list, and a processor that doesn't drive it is never offered (ADR 0210).
 *
 * The stock is made once for all the tests, named as a hire company's really is. The tests run in order: the first gives the
 * panel its size, and the second finds it kept; the two about the receiving card each give a panel its card, and the product
 * page's finds both.
 */

test.describe.configure({ mode: 'serial' })

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
// Letters only, so nothing in a product's name reads as a length or a weight.
const run = Array.from({ length: 6 }, () => 'abcdefghjkmnpqrstuvwxyz'[Math.floor(Math.random() * 23)]).join('')
// Pictures for the pull request, taken only when asked for (SHOTS names the folder), once what's moving has arrived.
const shots = process.env.SHOTS
// Each run's stock has names of its own, since the tests share a server with every other file's. The pictures are taken
// with this file alone on a fresh server, so there the names are as a hire company has them.
const named = (name: string) => (shots ? name : `${name} ${run}`)
async function shot(page: Page, name: string) {
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${shots}/${name}.png` })
}

async function push(request: APIRequestContext, key: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `led-${run}-${key}`, mutations: mutations.map(([name, args], i) => ({ id: `led-${run}-${key}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

const PRODUCTS: [key: string, name: string, more: Record<string, unknown>, dayCents: number | null, stock: number][] = [
  ['panel', 'Absen NT 3.9', { department: 'video', category: 'Video equipment' }, 2_000, 120],
  ['second', 'Gloshine LS 4.8 led panel', { department: 'video', category: 'Video equipment' }, 1_800, 40],
  ['hired', 'ROE CB5 LED panel', { department: 'video', category: 'Video equipment', dryHire: true, supplier: 'PixelHire' }, 3_500, 0],
  ['bar', 'Absen fly bar', { department: 'video', category: 'Video equipment', weightKg: 10 }, 500, 30],
  ['half', '1/2 tonne stage maker motor', { department: 'rigging', category: 'Rigging', weightKg: 30 }, 6_000, 8],
  ['tonne', '1 tonne stage maker motor', { department: 'rigging', category: 'Rigging', weightKg: 50 }, 8_000, 8],
  ['control', 'LV12 ch motor control', { department: 'rigging', category: 'Rigging' }, 10_000, 2],
  ['truss1', '1M H30V truss', { department: 'rigging', category: 'Rigging' }, 800, 20],
  ['truss2', '2M H30V truss', { department: 'rigging', category: 'Rigging' }, 1_200, 20],
  ['truss3', '3M H30V truss', { department: 'rigging', category: 'Rigging' }, 1_500, 20],
  ['plate', 'H30V 1m base plate', { department: 'rigging', category: 'Rigging', weightKg: 40 }, 1_000, 2],
  ['processor', 'Novastar vx4s Processor', { department: 'video', category: 'Video equipment' }, 10_000, 3],
  // What takes the data lines to the screen, named and filed as a stock list has them: two lengths of data cable, a fibre converter
  // and the fibre it runs on.
  ['reel', 'Cat 5 reel', { department: 'other', category: 'Cables', lengthM: 100 }, 1_500, 12],
  ['cat', 'cat5 cable', { department: 'other', category: 'Cables', lengthM: 20 }, 300, 40],
  ['cvt', 'Novastar CVT Pro', { department: 'video', category: 'Video equipment' }, 6_000, 4],
  ['fibre', 'Single Mode Fibre', { department: 'video', category: 'Cables', lengthM: 100 }, 2_500, 4],
  ['distro', 'SES 18 way video distro', { department: 'power', category: 'Power' }, null, 2],
]

test.beforeAll(async ({ request }) => {
  await push(request, 'stock', [
    ['place.upsert', { id: `bay-${run}`, name: named('LED bay'), notes: '' }],
    ...PRODUCTS.map(([key, name, more]): [string, Record<string, unknown>] => ['model.create', { id: `${key}-${run}`, name: named(name), tracking: 'bulk', isCase: false, valueCents: null, notes: '', ...more }]),
    ...PRODUCTS.filter(([, , , , stock]) => stock > 0).map(([key, , , , qty]): [string, Record<string, unknown>] => ['stock.set', { modelId: `${key}-${run}`, placeId: `bay-${run}`, caseId: null, qty }]),
    ...PRODUCTS.filter(([, , , cents]) => cents !== null).map(([key, , , dayCents]): [string, Record<string, unknown>] => ['price.product', { modelId: `${key}-${run}`, dayCents }]),
  ])
})

// What the last test adds to the stock list is taken back out when the file is done, so that a second go at it starts as the
// first did: the processor it lists from the builder is named as a hire company names it, with none of this run's letters.
const LISTED = ['Brompton Tessera SX40', 'Brompton Tessera SQ200']
type Kept = { entity: string; id: string; data: { name?: string; mistake?: boolean; projectId?: string; dryHire?: boolean; department?: string; category?: string } | null }
/** Every record the server keeps. Each change comes back, the newest last: a record is as its last one leaves it. */
const kept = async (request: APIRequestContext) => [...new Map(((await (await request.get('/api/sync/pull?after=0')).json()) as { changes: Kept[] }).changes.map((c) => [`${c.entity} ${c.id}`, c])).values()]
test.afterAll(async ({ request }) => {
  const added = (all: Kept[]) => all.filter((c) => c.entity === 'model' && c.data && !c.data.mistake && (LISTED.includes(c.data.name ?? '') || [`v4st-${run}`, `wide-${run}`, `uhd-${run}`].includes(c.id)))
  const all = await kept(request)
  const back = added(all)
  if (!back.length) return
  // A product on a job's kit can't be taken back, so the kit its screen put on the job comes off first.
  const kit = all.filter((c) => c.entity === 'kitLine' && c.data?.projectId === `job-${run}-hire`)
  const key = `back-${Date.now()}`
  const mutations = [...kit.map((c) => ['kit.remove', { id: c.id }] as const), ...back.map((c) => ['model.mistake', { id: c.id }] as const)]
  await request.post('/api/sync/push', { data: { clientId: `led-${run}-${key}`, mutations: mutations.map(([name, args], i) => ({ id: `led-${run}-${key}-${i}`, name, args, createdAt: new Date().toISOString() })) } })
  expect(added(await kept(request)).map((c) => c.data?.name)).toEqual([])
})

/** How far a sheet scrolls sideways, and whatever in it reaches past its own right edge: nothing should, at any width. */
const runsOff = (sheet: Locator) =>
  sheet.evaluate((d) => {
    const edge = d.getBoundingClientRect().left + d.clientLeft + d.clientWidth
    return {
      sideways: d.scrollWidth - d.clientWidth,
      past: [...d.querySelectorAll<HTMLElement>('*')].filter((el) => el.getClientRects().length > 0 && el.getBoundingClientRect().right > edge + 1).map((el) => el.className || el.tagName),
    }
  })

/** A job two days long with an empty draft quote, opened on its Quote tab. */
async function quoteFor(request: APIRequestContext, page: Page, key: string) {
  await push(request, key, [
    ['project.create', { id: `job-${run}-${key}`, name: named(`Screens ${key}`), clientId: null, venueId: null, status: 'enquiry', notes: '' }],
    ['phase.add', { id: `ph-${run}-${key}`, projectId: `job-${run}-${key}`, name: 'Show', start: day(40), end: day(41), venueId: null, notes: '' }],
    ['quote.save', { id: `q-${run}-${key}`, projectId: `job-${run}-${key}`, lines: [], discountPct: 0, notes: '' }],
  ])
  await page.goto(`/#jobs/job-${run}-${key}/quote`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  return page.getByRole('form', { name: 'Version 1, a draft' })
}

test('at a desk, an LED screen is built in a sheet, lands on the quote with its kit, and is changed from its line', async ({ browser, request }) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 })).newPage()
  const draft = await quoteFor(request, page, 'desk')

  // An empty quote offers every way to start, the screen builder among them.
  const opener = draft.getByRole('button', { name: 'Add LED screen' })
  await opener.click()
  const sheet = page.getByRole('dialog', { name: 'Add an LED screen' })
  await expect(sheet).toBeVisible()
  const form = sheet.getByRole('form', { name: 'Add an LED screen' })
  // With a mouse and keys the cursor starts in the first question.
  await expect(form.getByLabel('Width, m', { exact: true })).toBeFocused()
  // From the end, wide enough for the questions and their answer side by side.
  await expect.poll(async () => Math.round((await sheet.boundingBox())!.x + (await sheet.boundingBox())!.width)).toBe(1440)
  expect((await sheet.boundingBox())!.width).toBeGreaterThan(900)
  await expect(form.getByText('Still to give: its size, its panel and whether it’s hung or ground stacked.')).toBeVisible()
  if (shots) await shot(page, 'builder-desk-start')

  // The panels we hold come first, then what's hired in; either says what it is.
  const panels = form.getByRole('group', { name: 'Panel' }).getByRole('radio')
  await expect(panels).toHaveCount(4)
  await expect(panels.nth(0)).toHaveAccessibleName(named('Absen NT 3.9'))
  await expect(panels.nth(0)).toHaveAccessibleDescription('Size not given yet · €20.00 a day · 120 free')
  await expect(panels.nth(1)).toHaveAccessibleName(named('Gloshine LS 4.8 led panel'))
  await expect(panels.nth(2)).toHaveAccessibleName(named('ROE CB5 LED panel'))
  await expect(panels.nth(2)).toHaveAccessibleDescription('Size not given yet · €35.00 a day · hired in from PixelHire')
  await expect(panels.nth(3)).toHaveAccessibleName('Another product…')
  // With more than one of our own and none used before, none is picked for the office.
  for (const n of [0, 1, 2, 3]) await expect(panels.nth(n)).not.toBeChecked()

  // Add to quote with nothing answered says everything that's wanted at once, each on its field, and by the button.
  await form.getByRole('button', { name: 'Add to quote' }).click()
  await expect(form.getByText('Give the width in metres, such as 5 or 4.5.').first()).toBeVisible()
  await expect(form.getByLabel('Width, m', { exact: true })).toBeFocused()
  const sort = form.getByRole('group', { name: 'To sort first' })
  await expect(sort).toContainText('4 things to sort before “Add to quote”:')
  await expect(sort.getByRole('button')).toHaveText(['Give the width in metres, such as 5 or 4.5.', 'Give the height in metres, such as 3 or 2.5.', 'Pick the panel first.', 'Say whether it’s hung or ground stacked.'])

  // Each goes as it's answered.
  await form.getByLabel('Width, m', { exact: true }).fill('5')
  await form.getByLabel('Height, m', { exact: true }).fill('3')
  await panels.nth(0).check()
  await expect(sort.getByRole('button')).toHaveText(['Say whether it’s hung or ground stacked.'])
  // The panel's size is asked the first time it's used.
  const facts = form.getByRole('group', { name: new RegExp(`^One ${named('Absen NT 3.9')}`) })
  await expect(facts).toContainText('Asked once, then kept on its product.')
  await expect(form.getByText('Still to give: the panel’s size and whether it’s hung or ground stacked.')).toBeVisible()
  await facts.getByLabel('Panel width, mm').fill('500')
  await facts.getByLabel('Panel height, mm').fill('500')
  await facts.getByLabel('Pixels across').fill('128')
  await facts.getByLabel('Pixels down').fill('128')
  await facts.getByLabel('Weight of one panel, kg').fill('7.5')
  await facts.getByLabel('Most power one panel draws, W').fill('160')
  await expect(form.getByText('10 panels wide by 6 high.')).toBeVisible()
  await expect(panels.nth(0)).toHaveAccessibleDescription('500 × 500 mm, 128 × 128 pixels · 3.9 mm pitch · €20.00 a day · 120 free')
  await form.getByRole('radio', { name: 'Hung' }).check()
  await expect(sort).toHaveCount(0)

  // What it takes: the screen's figures, how it hangs, and the kit with the reason for each count.
  const takes = form.getByRole('region', { name: 'What it takes' })
  const figures = takes.getByRole('term')
  await expect(figures).toHaveText(['Panels', 'Size', 'Pixels', 'Weight', 'Power'])
  // The data lines are counted beside the pixels they carry.
  await expect(takes.getByRole('definition')).toHaveText(['6010 × 6', '5 × 3 m5:3', '1,280 × 7682 data lines', '450 kgpanels only', '9.6 kW4 circuits of 16 A'])
  // What hangs is said, and with it, ahead of the kit, that these are a first pass: read where the weights are, not after the list.
  const how = takes.locator('.screen-how')
  await expect(how).toContainText("Hangs from 3 points: about 583 kg in all, 194 kg a point if it's shared evenly.")
  await expect(how).toContainText('A first pass to quote from, not a structural check')
  expect(await how.evaluate((el) => !!(el.compareDocumentPosition(el.closest('section')!.querySelector('.screen-parts')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true)
  const parts = takes.getByRole('list', { name: 'Kit to add to the quote' }).getByRole('listitem')
  await expect(parts.locator('.screen-part-name')).toHaveText(['Panels', 'Fly bars', 'Truss', 'Motors', 'Motor control', 'Processor', 'Data cables', 'Fibre to the screen', 'Backup on every data line', 'Power distro'])
  await expect(parts.nth(0)).toContainText(`60 × ${named('Absen NT 3.9')}`)
  await expect(parts.nth(0)).toContainText('€2,400.00')
  await expect(parts.nth(0).getByRole('checkbox')).toBeDisabled()
  await expect(parts.nth(1)).toContainText(`10 × ${named('Absen fly bar')}`)
  // A data cable for each line, the longest we hold; fibre and the backup are the parts that start unticked, and each says what it would add.
  await expect(parts.nth(5)).toContainText('Drives 2.3 million pixels from 4 ports; this screen has 983,040 in 2 data lines')
  await expect(parts.nth(6)).toContainText('2 ×')
  await expect(parts.nth(6).getByRole('combobox', { name: 'Data cables: which' })).toHaveValue(`reel-${run}`)
  await expect(parts.nth(6)).toContainText('One for each of the 2 data lines, from the processor to the screen. A line takes 5 columns of panels.')
  await expect(parts.nth(7).getByRole('checkbox')).not.toBeChecked()
  await expect(parts.nth(7)).toContainText('Left off')
  await expect(parts.nth(7)).toContainText(`2 × ${named('Novastar CVT Pro')}, 1 × ${named('Single Mode Fibre')} 100 m`)
  await expect(parts.nth(8).getByRole('checkbox')).not.toBeChecked()
  await expect(parts.nth(8)).toContainText('Left off')
  await expect(parts.nth(8)).toContainText(`2 × ${named('Cat 5 reel')} 100 m`)
  // No price on the price list is said, not shown as nothing.
  await expect(parts.nth(9)).toContainText('No price yet')
  await expect(form.locator('.screen-comes-to')).toContainText('for 2 days, before VAT · 1 line with no price yet')
  if (shots) {
    await sheet.evaluate((d) => d.scrollTo(0, 0))
    await shot(page, 'builder-desk')
  }

  // Taking a part off is one tick, and what it comes to follows.
  const before = await form.locator('.screen-comes-to b').textContent()
  await parts.nth(9).getByRole('checkbox').uncheck()
  await expect(parts.nth(9)).toContainText('Left off')
  await expect(form.locator('.screen-comes-to')).not.toContainText('no price yet')
  expect(await form.locator('.screen-comes-to b').textContent()).toBe(before)

  // One press puts it on the quote: the sheet shuts, the page goes to the screen's line, and a pop-up says what was added.
  const total = (await form.locator('.screen-comes-to b').textContent())!
  await form.getByRole('button', { name: 'Add to quote' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText('Added LED screen 5 × 3 m, hung')
  const group = draft.getByRole('group', { name: 'LED screen', exact: true })
  const head = group.getByRole('button', { name: 'Line 1: LED screen 5 × 3 m, hung, change the screen' })
  await expect(head).toBeFocused()
  await expect(head).toContainText('10 panels wide by 6 high · 1,280 × 768 pixels')
  // What the sheet said it comes to is what its line says.
  await expect(head.locator('.amount')).toContainText(total)
  // Its kit is under it, each an ordinary line at the price list's price.
  await expect(group.getByRole('button', { name: 'Hide what’s in it' })).toBeVisible()
  await expect(group.getByLabel('Line 2: how many')).toHaveValue('60')
  await expect(group.getByLabel('Line 2: price, a day')).toHaveValue('20')
  await expect(group.getByText(named('Absen fly bar'))).toBeVisible()
  await expect(group.getByText(named('Cat 5 reel'))).toBeVisible()
  await expect(group.getByText(named('SES 18 way video distro'))).toHaveCount(0)
  await expect(group.getByText(named('Novastar CVT Pro'))).toHaveCount(0)
  // The draft saves itself, the screen with it.
  await expect(draft.locator('.save-state')).toHaveText('Saved')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  if (shots) await shot(page, 'on-the-quote-desk')

  // It's kept: the quote opened afresh has the screen, and the panel has its size on its product.
  await page.reload()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await expect(head).toBeVisible()

  // Its line opens the builder on its answers.
  await head.click()
  const changing = page.getByRole('dialog', { name: 'Change the LED screen' })
  const again = changing.getByRole('form', { name: 'Change the LED screen' })
  await expect(again.getByLabel('Width, m', { exact: true })).toHaveValue('5')
  await expect(again.getByLabel('Height, m', { exact: true })).toHaveValue('3')
  await expect(again.getByRole('radio', { name: named('Absen NT 3.9') })).toBeChecked()
  await expect(again.getByRole('radio', { name: 'Hung' })).toBeChecked()
  // The part left off is still off, fibre and the backup with it, and nothing is asked of the panel now.
  for (const n of [7, 8, 9]) await expect(again.getByRole('list', { name: 'Kit to add to the quote' }).getByRole('listitem').nth(n).getByRole('checkbox')).not.toBeChecked()
  await expect(again.getByLabel('Panel width, mm')).toHaveCount(0)
  const does = again.getByRole('group', { name: 'What this changes on the quote' })
  await expect(does).toContainText('Nothing: the screen is as the quote has it.')
  // A metre wider: what that does to the quote is said before it's done.
  await again.getByLabel('Width, m', { exact: true }).fill('6')
  await expect(does.getByRole('listitem')).toContainText([
    'Its line reads “LED screen 6 × 3 m, hung”, where it read “LED screen 5 × 3 m, hung”.',
    `${named('Absen NT 3.9')}: 72, where there were 60.`,
    `${named('Absen fly bar')}: 12, where there were 10.`,
  ])
  // And by the button, how much more it comes to than it does now.
  await expect(again.locator('.screen-comes-to')).toContainText('more than it is now')
  if (shots) {
    await does.scrollIntoViewIfNeeded()
    await shot(page, 'change-desk')
  }
  await again.getByRole('button', { name: 'Update the screen' }).click()
  await expect(changing).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText('Changed LED screen 6 × 3 m, hung')
  const wider = group.getByRole('button', { name: 'Line 1: LED screen 6 × 3 m, hung, change the screen' })
  await expect(wider).toBeFocused()
  await expect(group.getByLabel('Line 2: how many')).toHaveValue('72')

  // A price changed on one of its lines is kept when the screen is changed again.
  await group.getByLabel('Line 2: price, a day').fill('18')
  await wider.click()
  await page.getByRole('dialog').getByLabel('Height, m', { exact: true }).fill('2')
  await page.getByRole('dialog').getByRole('button', { name: 'Update the screen' }).click()
  const lower = group.getByRole('button', { name: 'Line 1: LED screen 6 × 2 m, hung, change the screen' })
  await expect(lower).toBeVisible()
  await expect(group.getByLabel('Line 2: how many')).toHaveValue('48')
  await expect(group.getByLabel('Line 2: price, a day')).toHaveValue('18')

  // Removed from its builder, it goes with its kit, and Undo brings both back.
  await lower.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove from the quote' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(draft.getByRole('button', { name: /LED screen 6 × 2 m/ })).toHaveCount(0)
  await draft.getByRole('button', { name: 'Undo' }).click()
  await expect(lower).toBeVisible()
  await expect(group.getByLabel('Line 2: how many')).toHaveValue('48')
})

test('on a phone the builder is the whole screen, keeps what was typed when shut, and a ground stack says how it stands', async ({ browser, request }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shots ? 2 : 1, hasTouch: true, isMobile: true })).newPage()
  const draft = await quoteFor(request, page, 'phone')

  // Found in Add kit too, by what a screen is called, with how many typed first.
  await draft.getByRole('button', { name: 'Add kit' }).click()
  await draft.getByRole('combobox', { name: 'Kit to add' }).fill('2 led wall')
  const offer = draft.getByRole('option').first()
  await expect(offer).toContainText('2 × LED screen')
  await expect(offer).toContainText('asks its size, its panel and whether it’s hung or ground stacked, then adds the kit that makes it')
  await offer.click()
  const sheet = page.getByRole('dialog', { name: 'Add an LED screen' })
  const form = sheet.getByRole('form', { name: 'Add an LED screen' })
  await expect(form).toBeVisible()
  // The whole screen, and the keyboard isn't put over the questions before they're read.
  await expect.poll(async () => Math.round((await sheet.boundingBox())!.width)).toBe(390)
  await expect(form.getByLabel('Width, m', { exact: true })).not.toBeFocused()
  await expect(form.getByLabel('How many like this')).toHaveValue('2')
  // The panel used last time on this device isn't known here, so nothing is picked; its size is on its product from the first test.
  const panel = form.getByRole('radio', { name: named('Absen NT 3.9') })
  await expect(panel).toHaveAccessibleDescription('500 × 500 mm, 128 × 128 pixels · 3.9 mm pitch · €20.00 a day · 120 free')
  await panel.check()
  await expect(form.getByLabel('Panel width, mm')).toHaveCount(0)
  await form.getByLabel('Width, m', { exact: true }).fill('4.2')
  await form.getByLabel('Height, m', { exact: true }).fill('2,5')
  // Asked for in metres, built in whole panels: said as it's typed.
  await expect(form.getByText('In whole panels that is 4 × 2.5 m: 8 panels wide by 5 high.')).toBeVisible()

  // Shut by Escape, it opens again as it was left, and can be started again.
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await draft.getByRole('button', { name: /^(Done|Cancel)$/ }).click()
  await draft.getByRole('button', { name: 'Add LED screen' }).click()
  await expect(form.getByText('Opened as you left it.')).toBeVisible()
  await expect(form.getByLabel('Width, m', { exact: true })).toHaveValue('4.2')
  await expect(form.getByLabel('How many like this')).toHaveValue('2')
  await expect(panel).toBeChecked()

  await form.getByRole('radio', { name: 'Ground stacked' }).check()
  const takes = form.getByRole('region', { name: 'What it takes' })
  // A ground stack says how it stands, and what it couldn't hold to.
  await expect(takes.locator('.screen-how')).toContainText('Each stands against 3 truss uprights, 1.86 m apart, each on a base plate.')
  await expect(takes.locator('.screen-how')).toContainText('Outdoors it holds to a wind of about')
  // The wind it holds to is a first pass, and says so in the same breath.
  await expect(takes.locator('.screen-how')).toContainText('A first pass to quote from, not a structural check')
  const parts = takes.getByRole('list', { name: 'Kit to add to the quote' }).getByRole('listitem')
  await expect(parts.locator('.screen-part-name')).toHaveText(['Panels', 'Fly bars', 'Truss uprights', 'Base plates', 'Processor', 'Data cables', 'Fibre to the screen', 'Backup on every data line', 'Power distro'])
  // Two screens of two lines each: a cable for every line of both.
  await expect(parts.nth(5)).toContainText('4 ×')
  await expect(parts.nth(5)).toContainText('One for each of the 4 data lines, from the processor to the screen, for 2 screens. A line takes 4 columns of panels.')
  await expect(parts.nth(0)).toContainText(`80 × ${named('Absen NT 3.9')}`)
  // More base plates than are free on the job's days is said on its part.
  await expect(parts.nth(3)).toContainText('free on the job’s days')
  await expect(takes.getByText('Those are for each of the 2 screens. The kit below is for all of them.')).toBeVisible()
  // Nothing in the sheet scrolls inside something else that scrolls: the sheet is the one thing that does.
  const scrollers = await sheet.evaluate((d) => [...d.querySelectorAll<HTMLElement>('*')].filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1 && !el.closest('[hidden]')).map((el) => el.className))
  expect(scrollers).toEqual([])
  // Add to quote is in reach wherever the sheet is scrolled to.
  await expect(form.getByRole('button', { name: 'Add to quote' })).toBeInViewport()
  if (shots) await shot(page, 'builder-phone')
  await takes.scrollIntoViewIfNeeded()
  await parts.nth(3).scrollIntoViewIfNeeded()
  await expect(form.getByRole('button', { name: 'Add to quote' })).toBeInViewport()
  if (shots) await shot(page, 'builder-phone-kit')
  if (shots) {
    await parts.nth(8).scrollIntoViewIfNeeded()
    await shot(page, 'builder-phone-data-lines')
  }

  // On the narrowest phone nothing runs off the side: the sheet doesn't scroll sideways, no part of it is wider than the screen,
  // and Add to quote is still in reach.
  await page.setViewportSize({ width: 320, height: 640 })
  await expect.poll(async () => Math.round((await sheet.boundingBox())!.width)).toBe(320)
  const wide = () => runsOff(sheet)
  expect(await wide()).toEqual({ sideways: 0, past: [] })
  await sheet.evaluate((d) => d.scrollTo(0, 0))
  expect(await wide()).toEqual({ sideways: 0, past: [] })
  await expect(form.getByRole('button', { name: 'Add to quote' })).toBeInViewport()
  if (shots) await shot(page, 'builder-phone-320')
  await takes.scrollIntoViewIfNeeded()
  if (shots) await shot(page, 'builder-phone-320-kit')
  await page.setViewportSize({ width: 390, height: 844 })

  await form.getByRole('button', { name: 'Add to quote' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText('Added 2 × LED screen 4 × 2.5 m, ground stacked')
  const head = draft.getByRole('button', { name: 'Line 1: 2 × LED screen 4 × 2.5 m, ground stacked, change the screen' })
  await expect(head).toBeVisible()
  await expect(head).toContainText('Each 8 panels wide by 5 high · 1,024 × 640 pixels')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  if (shots) await shot(page, 'on-the-quote-phone')
  // Its line fits the narrowest phone too, its name and what it comes to both whole.
  await page.setViewportSize({ width: 320, height: 640 })
  await head.scrollIntoViewIfNeeded()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  expect(await head.evaluate((el) => [...el.querySelectorAll<HTMLElement>('*')].filter((x) => x.scrollWidth > x.clientWidth + 1 || x.getBoundingClientRect().right > innerWidth + 1).map((x) => x.className))).toEqual([])
  if (shots) await shot(page, 'on-the-quote-phone-320')
  await page.setViewportSize({ width: 390, height: 844 })
  // Added, there's nothing left over to open on next time.
  await draft.getByRole('button', { name: 'More to add…' }).click()
  await draft.getByRole('button', { name: 'Add LED screen' }).click()
  await expect(form.getByLabel('Width, m', { exact: true })).toHaveValue('')
  await expect(form.getByText('Opened as you left it.')).toHaveCount(0)
  // The panel used last is already chosen.
  await expect(panel).toBeChecked()
  // Shut with nothing answered, there's still nothing it was left at.
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await draft.getByRole('button', { name: 'Add LED screen' }).click()
  await expect(panel).toBeChecked()
  await expect(form.getByText('Opened as you left it.')).toHaveCount(0)
})

test('the data lines go to the screen by cable or, by one tick, by fibre, and the quote and the next screen keep which', async ({ browser, request }) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 })).newPage()
  const draft = await quoteFor(request, page, 'fibre')
  await draft.getByRole('button', { name: 'Add LED screen' }).click()
  const sheet = page.getByRole('dialog', { name: 'Add an LED screen' })
  const form = sheet.getByRole('form', { name: 'Add an LED screen' })
  await form.getByLabel('Width, m', { exact: true }).fill('8')
  await form.getByLabel('Height, m', { exact: true }).fill('3.5')
  await form.getByRole('radio', { name: named('Absen NT 3.9') }).check()
  await form.getByRole('radio', { name: 'Hung' }).check()
  const takes = form.getByRole('region', { name: 'What it takes' })
  await expect(takes.getByRole('definition').nth(2)).toHaveText('2,048 × 8964 data lines')
  const parts = takes.getByRole('list', { name: 'Kit to add to the quote' }).getByRole('listitem')
  const [processor, cables, fibre] = [parts.nth(5), parts.nth(6), parts.nth(7)]
  await expect(processor).toContainText('Drives 2.3 million pixels from 4 ports; this screen has 1,835,008 in 4 data lines')

  // A long data cable for every line: the longest we hold is offered, with the shorter one to choose.
  const which = cables.getByRole('combobox', { name: 'Data cables: which' })
  await expect(cables).toContainText('4 ×')
  await expect(which.getByRole('option')).toHaveText([`${named('Cat 5 reel')} 100 m`, `${named('cat5 cable')} 20 m`])
  await expect(which).toHaveValue(`reel-${run}`)
  await expect(cables).toContainText('One for each of the 4 data lines, from the processor to the screen. A line takes 4 columns of panels.')
  // Fibre is the one part that isn't ticked to begin with: it says what ticking it would add.
  const byFibre = fibre.getByRole('checkbox')
  await expect(byFibre).not.toBeChecked()
  await expect(fibre).toContainText('Left off')
  await expect(fibre).toContainText(`2 × ${named('Novastar CVT Pro')}, 1 × ${named('Single Mode Fibre')} 100 m`)
  await expect(fibre).toContainText('In place of a long data cable for every line: a converter at each end for every 10 data lines, and a fibre between each pair.')
  if (shots) {
    await parts.nth(9).scrollIntoViewIfNeeded()
    await shot(page, 'data-lines-desk')
  }

  // One tick: the converters and the fibre come on, and the cables are two short ones a line.
  const before = await form.locator('.screen-comes-to b').textContent()
  await byFibre.check()
  await expect(cables).toContainText('8 ×')
  await expect(which).toHaveValue(`cat-${run}`)
  await expect(cables).toContainText('Two for each of the 4 data lines: from the processor to its converter, and from the converter at the screen to the first panel.')
  await expect(fibre).not.toContainText('Left off')
  expect(await form.locator('.screen-comes-to b').textContent()).not.toBe(before)
  // How it was worked out says what a converter is taken to carry, and which cable was offered.
  await takes.getByText('How it was worked out').click()
  await expect(takes.locator('.screen-working')).toContainText('A fibre converter is taken to carry 10 data lines')
  await expect(takes.locator('.screen-working')).toContainText('The data cable offered is the shortest that reaches the far corner of the screen from a converter at one end: 11.5 m or more.')
  if (shots) {
    await fibre.scrollIntoViewIfNeeded()
    await shot(page, 'fibre-desk')
  }

  // On the quote the screen has its converters, its fibre and the short cables under it, and no reel.
  await form.getByRole('button', { name: 'Add to quote' }).click()
  await expect(sheet).toHaveCount(0)
  const group = draft.getByRole('group', { name: 'LED screen', exact: true })
  const howMany = (name: string) => group.getByText(named(name)).first().locator('xpath=ancestor::*[.//input[contains(@aria-label, ": how many")]][1]').getByLabel(/: how many$/)
  await expect(howMany('Novastar CVT Pro')).toHaveValue('2')
  await expect(howMany('Single Mode Fibre')).toHaveValue('1')
  await expect(howMany('cat5 cable')).toHaveValue('8')
  await expect(group.getByText(named('Cat 5 reel'))).toHaveCount(0)
  await expect(draft.locator('.save-state')).toHaveText('Saved')
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // Opened again from its line, it is as the quote has it: by fibre, with the short cable.
  await page.reload()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await group.getByRole('button', { name: 'Line 1: LED screen 8 × 3.5 m, hung, change the screen' }).click()
  const again = page.getByRole('dialog', { name: 'Change the LED screen' }).getByRole('form', { name: 'Change the LED screen' })
  const rows = again.getByRole('list', { name: 'Kit to add to the quote' }).getByRole('listitem')
  await expect(rows.nth(7).getByRole('checkbox')).toBeChecked()
  await expect(rows.nth(6).getByRole('combobox', { name: 'Data cables: which' })).toHaveValue(`cat-${run}`)
  const does = again.getByRole('group', { name: 'What this changes on the quote' })
  await expect(does).toContainText('Nothing: the screen is as the quote has it.')
  // Unticked, the long cables come back, and what that does to the quote is said first.
  await rows.nth(7).getByRole('checkbox').uncheck()
  await expect(rows.nth(6).getByRole('combobox', { name: 'Data cables: which' })).toHaveValue(`reel-${run}`)
  await expect(does.getByRole('listitem')).toHaveText([
    `Added: 4 × ${named('Cat 5 reel')} 100 m.`,
    `Taken off: 8 × ${named('cat5 cable')} 20 m.`,
    `Taken off: 2 × ${named('Novastar CVT Pro')}.`,
    `Taken off: 1 × ${named('Single Mode Fibre')} 100 m.`,
  ])
  await again.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // The next screen starts by fibre, since the last one went that way.
  await draft.getByRole('button', { name: 'More to add…' }).click()
  await draft.getByRole('button', { name: 'Add LED screen' }).click()
  await form.getByLabel('Width, m', { exact: true }).fill('4')
  await form.getByLabel('Height, m', { exact: true }).fill('2.5')
  await form.getByRole('radio', { name: 'Hung' }).check()
  await expect(byFibre).toBeChecked()
  await expect(which).toHaveValue(`cat-${run}`)
})

test('a backup on every data line is one tick: a second port and a second cable for each, kept by the quote and the next screen', async ({ browser, request }) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 })).newPage()
  const draft = await quoteFor(request, page, 'backup')
  await draft.getByRole('button', { name: 'Add LED screen' }).click()
  const sheet = page.getByRole('dialog', { name: 'Add an LED screen' })
  const form = sheet.getByRole('form', { name: 'Add an LED screen' })
  await form.getByLabel('Width, m', { exact: true }).fill('8')
  await form.getByLabel('Height, m', { exact: true }).fill('3.5')
  await form.getByRole('radio', { name: named('Absen NT 3.9') }).check()
  await form.getByRole('radio', { name: 'Hung' }).check()
  const takes = form.getByRole('region', { name: 'What it takes' })
  const parts = takes.getByRole('list', { name: 'Kit to add to the quote' }).getByRole('listitem')
  const [processor, cables, backup] = [parts.nth(5), parts.nth(6), parts.nth(8)]
  const vx4s = named('Novastar vx4s Processor')
  const reel = `${named('Cat 5 reel')} 100 m`

  // Four lines from a VX4S's four ports. The backup isn't ticked to begin with: it says what ticking it would add, the
  // second processor among it, since each line would take two ports.
  await expect(processor).toContainText(`1 × ${vx4s}`)
  const ticked = backup.getByRole('checkbox')
  await expect(backup.locator('.screen-part-name')).toHaveText('Backup on every data line')
  await expect(ticked).not.toBeChecked()
  await expect(backup).toContainText('Left off')
  await expect(backup).toContainText(`4 × ${reel}`)
  await expect(backup).toContainText(
    `A second data cable for each of the 4 data lines, from its last panel back to a second port on the processor, which takes over if the first feed fails. With it the processor is 2 × ${vx4s}: each line takes two of its ports.`
  )

  // One tick: the cables come on at what they cost, and the processor is counted by two ports a line.
  const before = await form.locator('.screen-comes-to b').textContent()
  await ticked.check()
  await expect(backup).not.toContainText('Left off')
  await expect(backup.locator('.amount')).toHaveText('€120.00')
  await expect(cables).toContainText('4 ×')
  await expect(cables.locator('.amount')).toHaveText('€120.00')
  await expect(processor).toContainText(`2 × ${vx4s}`)
  await expect(processor).toContainText('One has 4 ports and this screen takes 4 data lines, each with a backup: 2 side by side, each driving part of it')
  await expect(processor).toContainText("Check it backs up one port with another: its maker's sheet doesn't say.")
  expect(await form.locator('.screen-comes-to b').textContent()).not.toBe(before)
  await takes.getByText('How it was worked out').click()
  await expect(takes.locator('.screen-working')).toContainText('A backup is a second port for every data line: the line runs through its panels and back into it, so a processor carries half as many lines.')
  if (shots) {
    await parts.nth(9).scrollIntoViewIfNeeded()
    await shot(page, 'backup-desk')
  }

  // Two screens want 16 cables, and there are 12 reels: the cable there are enough of is offered. With the reel picked all
  // the same, what's short is said once, on the last part that takes it, counted over both.
  const which = cables.getByRole('combobox', { name: 'Data cables: which' })
  await form.getByLabel('How many like this').fill('2')
  await expect(which).toHaveValue(`cat-${run}`)
  await which.selectOption(`reel-${run}`)
  await expect(backup).toContainText(`8 × ${reel}`)
  await expect(backup).toContainText('Only 12 of the 16 free on the job’s days.')
  await expect(cables).not.toContainText('free on the job’s days')
  await form.getByLabel('How many like this').fill('1')
  await expect(backup).not.toContainText('free on the job’s days')

  // On the quote the screen says it has a backup, and its kit is the two processors and twice the cables.
  await form.getByRole('button', { name: 'Add to quote' }).click()
  await expect(sheet).toHaveCount(0)
  const group = draft.getByRole('group', { name: 'LED screen', exact: true })
  const head = group.getByRole('button', { name: 'Line 1: LED screen 8 × 3.5 m, hung, change the screen' })
  await expect(head).toContainText('16 panels wide by 7 high · 2,048 × 896 pixels · a backup on every data line')
  const howMany = (name: string) => group.getByText(named(name)).first().locator('xpath=ancestor::*[.//input[contains(@aria-label, ": how many")]][1]').getByLabel(/: how many$/)
  await expect(howMany('Novastar vx4s Processor')).toHaveValue('2')
  await expect(howMany('Cat 5 reel')).toHaveValue('8')
  await expect(draft.locator('.save-state')).toHaveText('Saved')
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // Opened again from its line, it is as the quote has it: with the backup ticked.
  await page.reload()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await head.click()
  const again = page.getByRole('dialog', { name: 'Change the LED screen' }).getByRole('form', { name: 'Change the LED screen' })
  const rows = again.getByRole('list', { name: 'Kit to add to the quote' }).getByRole('listitem')
  await expect(rows.nth(8).getByRole('checkbox')).toBeChecked()
  await expect(rows.nth(7).getByRole('checkbox')).not.toBeChecked()
  const does = again.getByRole('group', { name: 'What this changes on the quote' })
  await expect(does).toContainText('Nothing: the screen is as the quote has it.')
  // Unticked, what that does to the quote is said first: one processor, and half the cables.
  await rows.nth(8).getByRole('checkbox').uncheck()
  await expect(does.getByRole('listitem')).toHaveText([`${vx4s}: 1, where there were 2.`, `${reel}: 4, where there were 8.`])
  await again.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // The next screen starts with a backup, since the last one had it.
  await draft.getByRole('button', { name: 'More to add…' }).click()
  await draft.getByRole('button', { name: 'Add LED screen' }).click()
  await form.getByLabel('Width, m', { exact: true }).fill('4')
  await form.getByLabel('Height, m', { exact: true }).fill('2.5')
  await form.getByRole('radio', { name: 'Hung' }).check()
  await expect(ticked).toBeChecked()
  await expect(backup).toContainText(`2 × ${reel}`)
})

/**
 * The receiving card inside a panel (ADR 0210): the card that takes the panel's data, and a processor drives only the cards
 * it knows. One of NovaStar's MX range joins the VX4S in the stock list here, named and filed as it is there: it drives only
 * some of NovaStar's cards, where the VX4S drives them all.
 */
test('a panel’s receiving card is asked with its size, and a processor that doesn’t drive it is never offered', async ({ browser, request }) => {
  await push(request, 'card-stock', [
    ['model.create', { id: `mx30-${run}`, name: named('Novastar MX30'), tracking: 'bulk', isCase: false, valueCents: null, notes: '', department: 'video', category: 'LED Processor' }],
    ['stock.set', { modelId: `mx30-${run}`, placeId: `bay-${run}`, caseId: null, qty: 2 }],
    ['price.product', { modelId: `mx30-${run}`, dayCents: 15_000 }],
  ])
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 })).newPage()
  const draft = await quoteFor(request, page, 'card')
  await draft.getByRole('button', { name: 'Add LED screen' }).click()
  const sheet = page.getByRole('dialog', { name: 'Add an LED screen' })
  const form = sheet.getByRole('form', { name: 'Add an LED screen' })
  await form.getByLabel('Width, m', { exact: true }).fill('4')
  await form.getByLabel('Height, m', { exact: true }).fill('2')
  // A panel that hasn't been used yet: its card is asked with its size, and is picked from a list, not typed.
  const gloshine = form.getByRole('radio', { name: named('Gloshine LS 4.8 led panel') })
  await gloshine.check()
  const facts = form.getByRole('group', { name: new RegExp(`^One ${named('Gloshine LS 4.8 led panel')}`) })
  await facts.getByLabel('Panel width, mm').fill('500')
  await facts.getByLabel('Panel height, mm').fill('1000')
  await facts.getByLabel('Pixels across').fill('104')
  await facts.getByLabel('Pixels down').fill('208')
  await facts.getByLabel('Weight of one panel, kg').fill('12')
  await facts.getByLabel('Most power one panel draws, W').fill('300')
  const card = facts.getByLabel('Receiving card')
  await expect(card).toHaveValue('')
  // NovaStar's one by one, an A5s and an A5s Plus apart, since different processors drive them; another maker's by the make.
  await expect(card.getByRole('option')).toHaveText([
    'Not known',
    ...['A4s', 'A5s', 'A5s Plus', 'A7s', 'A7s Plus', 'A8s', 'A8s-N', 'A8s Pro', 'A9s', 'A10s Plus', 'A10s Plus-N', 'A10s Pro', 'B6s', 'MRV or DH series', 'Another NovaStar card'],
    ...['Brompton', 'Colorlight', 'Linsn', 'Megapixel', 'Another make'],
  ])
  await expect(facts).toContainText('Its receiving card, named on the card inside the panel, says which processors drive it.')
  await form.getByRole('radio', { name: 'Hung' }).check()

  // Not known yet: every processor is offered, the one that drives any card first.
  const takes = form.getByRole('region', { name: 'What it takes' })
  const processor = takes.getByRole('list', { name: 'Kit to add to the quote' }).getByRole('listitem').nth(5)
  const which = processor.getByRole('combobox', { name: 'Processor: which' })
  await expect(processor.locator('.screen-part-name')).toHaveText('Processor')
  await expect(which.getByRole('option')).toHaveText([named('Novastar vx4s Processor'), named('Novastar MX30')])
  await expect(which).toHaveValue(`processor-${run}`)

  // An A4s is a card the MX range doesn't drive: the MX30 goes from what's offered, and the part says which went and why.
  await card.selectOption('A4s')
  await expect(which).toHaveCount(0)
  await expect(processor).toContainText(`1 × ${named('Novastar vx4s Processor')}`)
  await expect(processor).toContainText(`${named('Novastar MX30')} isn't offered: it doesn't drive the A4s receiving card in this panel.`)
  await takes.getByText('How it was worked out').click()
  await expect(takes.locator('.screen-working')).toContainText(
    "A processor drives only its own maker's receiving cards, and this panel's is NovaStar's. Its MX and KU processors drive only the A5s Plus, the A7s Plus, any A8s, the A10s Plus-N, the A10s Pro and the B6s; its others drive every NovaStar card."
  )
  if (shots) {
    // The panel's facts with its card, beside the processor's part that the card decides.
    await facts.evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await sheet.evaluate((d) => d.scrollBy(0, -96))
    await shot(page, 'card-desk')
  }
  // Another maker's card: nothing we hold drives it, which is said in place of a processor, and the part can't be ticked.
  await card.selectOption('Brompton')
  await expect(processor).toContainText('No processor in the stock list drives the Brompton receiving card in this panel.')
  await expect(processor.getByRole('checkbox')).toBeDisabled()
  await card.selectOption('A4s')
  await expect(processor.getByRole('checkbox')).toBeChecked()

  // Kept on the panel's product with its size: the next screen of it asks nothing, and still leaves the MX out.
  await form.getByRole('button', { name: 'Add to quote' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await draft.getByRole('button', { name: 'More to add…' }).click()
  await draft.getByRole('button', { name: 'Add LED screen' }).click()
  await expect(gloshine).toBeChecked()
  // Sixteen of the 40 are on this quote's first screen.
  await expect(gloshine).toHaveAccessibleDescription('500 × 1,000 mm, 104 × 208 pixels · 4.8 mm pitch · €18.00 a day · 24 free')
  await expect(form.getByLabel('Receiving card')).toHaveCount(0)
  await expect(form.getByText('Not on this panel’s product yet')).toHaveCount(0)
  await form.getByLabel('Width, m', { exact: true }).fill('6')
  await form.getByLabel('Height, m', { exact: true }).fill('3')
  await form.getByRole('radio', { name: 'Hung' }).check()
  await expect(processor).toContainText(`1 × ${named('Novastar vx4s Processor')}`)
  await expect(processor).toContainText(`${named('Novastar MX30')} isn't offered: it doesn't drive the A4s receiving card in this panel.`)

  // A card given wrong is put right from the line that says what it left out: the panel's facts open on its card.
  if (shots) {
    await processor.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot(page, 'card-fix-desk')
  }
  await processor.getByRole('button', { name: 'Change the card' }).click()
  const kept = form.getByLabel('Receiving card')
  await expect(kept).toBeFocused()
  await expect(kept).toHaveValue('A4s')
  await expect(processor.getByRole('button', { name: 'Change the card' })).toHaveCount(0)
  await kept.selectOption('A5s Plus')
  await expect(which.getByRole('option')).toHaveText([named('Novastar vx4s Processor'), named('Novastar MX30')])
  await expect(processor).not.toContainText('offered')
})

test('a panel that has its size is given its card from the builder, and a screen already quoted says what that changes and why', async ({ browser, request }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shots ? 2 : 1, hasTouch: true, isMobile: true })).newPage()
  const draft = await quoteFor(request, page, 'card-later')
  await draft.getByRole('button', { name: 'Add LED screen' }).click()
  const sheet = page.getByRole('dialog', { name: 'Add an LED screen' })
  const form = sheet.getByRole('form', { name: 'Add an LED screen' })
  await form.getByLabel('Width, m', { exact: true }).fill('5')
  await form.getByLabel('Height, m', { exact: true }).fill('3')
  await form.getByRole('radio', { name: named('Absen NT 3.9') }).check()
  await form.getByRole('radio', { name: 'Hung' }).check()
  // Its size was given in the first test, before cards were asked for: what's missing is said under the panels, with the way to give it.
  await expect(form.locator('.screen-panel-gaps')).toHaveText('Not on this panel’s product yet: its receiving card. Add it')

  // Until it's given every processor is offered. An MX picked all the same asks for the card to be looked at, and goes on the quote.
  const part = (within: Locator) => within.getByRole('list', { name: 'Kit to add to the quote' }).getByRole('listitem').nth(5)
  const which = part(form).getByRole('combobox', { name: 'Processor: which' })
  await expect(which).toHaveValue(`processor-${run}`)
  await expect(part(form).locator('.check')).toHaveCount(0)
  await which.selectOption(`mx30-${run}`)
  await expect(part(form).locator('.check')).toContainText("Check the panel's receiving card, which isn't given: this drives only the A5s Plus, the A7s Plus, any A8s, the A10s Plus-N, the A10s Pro and the B6s.")
  await form.getByRole('button', { name: 'Add to quote' }).click()
  await expect(sheet).toHaveCount(0)
  const head = draft.getByRole('button', { name: 'Line 1: LED screen 5 × 3 m, hung, change the screen' })
  await expect(head).toBeVisible()
  await expect(draft.locator('.save-state')).toHaveText('Saved')
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // Opened from its line it's as the quote has it, the MX with it. "Add it" asks for the panel's facts as they're kept, with its card to pick.
  await head.click()
  const changing = page.getByRole('dialog', { name: 'Change the LED screen' })
  const again = changing.getByRole('form', { name: 'Change the LED screen' })
  const does = again.getByRole('group', { name: 'What this changes on the quote' })
  await expect(does).toContainText('Nothing: the screen is as the quote has it.')
  await expect(part(again).getByRole('combobox', { name: 'Processor: which' })).toHaveValue(`mx30-${run}`)
  await again.getByRole('button', { name: 'Add it' }).click()
  const facts = again.getByRole('group', { name: new RegExp(`^One ${named('Absen NT 3.9')}`) })
  await expect(facts.getByLabel('Panel width, mm')).toHaveValue('500')
  const card = facts.getByLabel('Receiving card')
  await expect(card).toHaveValue('')
  // The one thing missing is where the press lands: in view, and with the focus.
  await expect(card).toBeFocused()
  await expect(card).toBeInViewport({ ratio: 1 })
  if (shots) {
    await card.scrollIntoViewIfNeeded()
    await shot(page, 'card-phone')
  }

  // An A5s: the MX drives only its sister, the A5s Plus, which is the thing to look for on the card. The processor that does
  // drive it takes the MX's place, still ticked, and what that does to the quote is listed with the reason.
  await card.selectOption('A5s')
  const why = `${named('Novastar MX30')} isn't offered: it doesn't drive the A5s receiving card in this panel, only the A5s Plus.`
  await expect(part(again).getByRole('checkbox')).toBeChecked()
  await expect(part(again)).toContainText(`1 × ${named('Novastar vx4s Processor')}`)
  await expect(part(again)).toContainText(why)
  await expect(does.getByRole('listitem')).toHaveText([`Added: 1 × ${named('Novastar vx4s Processor')}.`, `Taken off: 1 × ${named('Novastar MX30')}.`])
  await expect(does).toContainText(why)
  if (shots) {
    await does.scrollIntoViewIfNeeded()
    await shot(page, 'card-change-phone')
  }
  // The new field and what it says fit the narrowest phone: nothing runs off the side.
  await page.setViewportSize({ width: 320, height: 640 })
  await expect.poll(async () => Math.round((await changing.boundingBox())!.width)).toBe(320)
  await card.scrollIntoViewIfNeeded()
  expect(await runsOff(changing)).toEqual({ sideways: 0, past: [] })
  await does.scrollIntoViewIfNeeded()
  expect(await runsOff(changing)).toEqual({ sideways: 0, past: [] })
  await page.setViewportSize({ width: 390, height: 844 })

  // Its sister is a card the MX drives: the screen is as the quote has it again, and nothing asks for a look.
  await card.selectOption('A5s Plus')
  await expect(does).toContainText('Nothing: the screen is as the quote has it.')
  await expect(part(again).getByRole('combobox', { name: 'Processor: which' })).toHaveValue(`mx30-${run}`)
  await expect(part(again)).not.toContainText('receiving card')

  // Updated as an A5s, the card is kept on the panel's product and the quote has the processor that drives it.
  await card.selectOption('A5s')
  await again.getByRole('button', { name: 'Update the screen' }).click()
  await expect(changing).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText('Changed LED screen 5 × 3 m, hung')
  // The draft saves itself, the screen with it.
  await expect(draft.locator('.save-state')).toHaveText('Saved')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.reload()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await head.click()
  await expect(does).toContainText('Nothing: the screen is as the quote has it.')
  await expect(again.getByLabel('Receiving card')).toHaveCount(0)
  await expect(again.locator('.screen-panel-gaps')).toHaveCount(0)
  await expect(part(again)).toContainText(`1 × ${named('Novastar vx4s Processor')}`)
  await expect(part(again)).toContainText(why)
})

test('a panel’s size and receiving card are on its product page, where they can be put right', async ({ page }) => {
  await page.goto(`/#stock/product/panel-${run}`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  // What the builder was told: its size the first time the panel was used, and its card since.
  const row = page.getByRole('region', { name: 'Details' }).locator('.panel-fact')
  await expect(row).toContainText('500 × 500 mm, 128 × 128 pixels · 3.9 mm pitch · A5s receiving card')
  await row.getByRole('button', { name: 'Change its size or card' }).click()
  const form = row.getByRole('form', { name: `The size and receiving card of one ${named('Absen NT 3.9')}` })
  await expect(form.getByLabel('Panel width, mm')).toBeFocused()
  await expect(form.getByLabel('Panel width, mm')).toHaveValue('500')
  await expect(form.getByLabel('Receiving card')).toHaveValue('A5s')
  // Pixels are given both ways or not at all, said on the box that's missing.
  await form.getByLabel('Pixels down').fill('')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form.getByText('Give the pixels both across and down, or neither.').first()).toBeVisible()
  await expect(form.getByLabel('Pixels down')).toBeFocused()
  await form.getByLabel('Pixels down').fill('256')
  await form.getByLabel('Panel height, mm').fill('1000')
  // "Not known" is an answer too, and is said as the card not being given.
  await form.getByLabel('Receiving card').selectOption('')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(row).toContainText('500 × 1,000 mm, 128 × 256 pixels · 3.9 mm pitch · receiving card not given')
  await expect(form).toHaveCount(0)
  // And the card is put right here as the size is.
  await row.getByRole('button', { name: 'Change its size or card' }).click()
  await expect(form.getByLabel('Receiving card')).toHaveValue('')
  await form.getByLabel('Receiving card').selectOption('A4s')
  if (shots) await shot(page, 'panel-card-on-its-product')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(row).toContainText('500 × 1,000 mm, 128 × 256 pixels · 3.9 mm pitch · A4s receiving card')
  await expect(form).toHaveCount(0)
  if (shots) await shot(page, 'panel-on-its-product')

  // The panel given its size and card in the builder has both here.
  await page.goto(`/#stock/product/second-${run}`)
  await expect(page.getByRole('region', { name: 'Details' }).locator('.panel-fact')).toContainText('500 × 1,000 mm, 104 × 208 pixels · 4.8 mm pitch · A4s receiving card')
  // A product that reads like a panel and hasn't its size yet says so, and one that isn't a panel has no such row.
  await page.goto(`/#stock/product/hired-${run}`)
  await expect(page.getByRole('region', { name: 'Details' }).locator('.panel-fact')).toContainText('Size not given')
  await page.goto(`/#stock/product/truss2-${run}`)
  await expect(page.getByRole('region', { name: 'Details' })).toContainText('Rigging')
  await expect(page.getByRole('region', { name: 'Details' }).locator('.panel-fact')).toHaveCount(0)
})

/**
 * A part the stock list has more than one product for offers them in a drop-down, and a drop-down is as wide as its longest
 * name unless what holds it says otherwise. With the kit named as a hire company names it ("Santasom 18way socapex video
 * distro"), that made the whole sheet scroll sideways on a phone. Last in the file, so its products change nothing above.
 */
test('a part with long-named products to choose from never makes the sheet scroll sideways', async ({ browser, request }) => {
  const LONG: [key: string, name: string, more: Record<string, unknown>, dayCents: number][] = [
    ['distro2', 'Santasom 18way socapex video distro', { department: 'power', category: 'Power' }, 4_000],
    ['processor2', 'Nova star pro HD video processor', { department: 'video', category: 'Video equipment' }, 10_000],
  ]
  await push(request, 'long-stock', [
    ...LONG.map(([key, name, more]): [string, Record<string, unknown>] => ['model.create', { id: `${key}-${run}`, name: named(name), tracking: 'bulk', isCase: false, valueCents: null, notes: '', ...more }]),
    ...LONG.map(([key]): [string, Record<string, unknown>] => ['stock.set', { modelId: `${key}-${run}`, placeId: `bay-${run}`, caseId: null, qty: 2 }]),
    ...LONG.map(([key, , , dayCents]): [string, Record<string, unknown>] => ['price.product', { modelId: `${key}-${run}`, dayCents }]),
  ])
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shots ? 2 : 1, hasTouch: true, isMobile: true })).newPage()
  const draft = await quoteFor(request, page, 'long')
  await draft.getByRole('button', { name: 'Add LED screen' }).click()
  const sheet = page.getByRole('dialog', { name: 'Add an LED screen' })
  const form = sheet.getByRole('form', { name: 'Add an LED screen' })
  await form.getByLabel('Width, m', { exact: true }).fill('6')
  await form.getByLabel('Height, m', { exact: true }).fill('3')
  await form.getByRole('radio', { name: named('Absen NT 3.9') }).check()
  await form.getByRole('radio', { name: 'Hung' }).check()
  // Four parts have a choice to make, each in a drop-down, three of them holding a long name.
  const takes = form.getByRole('region', { name: 'What it takes' })
  const picks = [takes.getByRole('combobox', { name: 'Motors: which' }), takes.getByRole('combobox', { name: 'Processor: which' }), takes.getByRole('combobox', { name: 'Power distro: which' }), takes.getByRole('combobox', { name: 'Data cables: which' })]
  for (const pick of picks) await expect(pick).toBeVisible()
  await expect(picks[2]!.getByRole('option', { name: named('Santasom 18way socapex video distro') })).toHaveCount(1)
  await expect(picks[1]!.getByRole('option', { name: named('Nova star pro HD video processor') })).toHaveCount(1)

  // From the narrowest phone to a desk, where the kit's column is narrow again beside the questions: the sheet never scrolls sideways,
  // nothing in it reaches past its edge, and each drop-down is cut to its row and still wide enough to press and read.
  for (const [width, height] of [[320, 640], [360, 740], [390, 844], [430, 932], [600, 900], [768, 1024], [1000, 800], [1100, 800], [1440, 900]] as const) {
    await page.setViewportSize({ width, height })
    await expect.poll(async () => Math.round((await sheet.boundingBox())!.x + (await sheet.boundingBox())!.width)).toBe(width)
    await takes.scrollIntoViewIfNeeded()
    expect({ width, ...(await runsOff(sheet)) }).toEqual({ width, sideways: 0, past: [] })
    for (const pick of picks) {
      const [box, row] = [(await pick.boundingBox())!, (await pick.locator('xpath=ancestor::div[1]').boundingBox())!]
      expect(box.x + box.width).toBeLessThanOrEqual(row.x + row.width + 1)
      expect(box.width).toBeGreaterThanOrEqual(150)
    }
    if (shots && (width === 320 || width === 390)) {
      await picks[2]!.scrollIntoViewIfNeeded()
      await shot(page, `builder-phone-${width}-long-names`)
    }
  }
})

test('the processor’s line says where a picture is scaled up and what to hire, and a processor to hire is listed from it as dry hire', async ({ browser, request }) => {
  // A panel on a card no MX drives and one hired in on Brompton cards, each with its size on its product, and the biggest
  // processor we hold. ROE's V4ST is as its brochure gives it: the hired screen the research worked through, 26 metres by 10.
  const more = { tracking: 'bulk', isCase: false, valueCents: null, notes: '', department: 'video' }
  await push(request, 'hire-stock', [
    ['model.create', { ...more, id: `wide-${run}`, name: named('Gloshine LS 4.8 wide led panel'), category: 'Video equipment', weightKg: 12, powerW: 300, panel: { widthMm: 1000, heightMm: 500, pixelsW: 208, pixelsH: 104, card: 'A4s' } }],
    ['model.create', { ...more, id: `v4st-${run}`, name: named('ROE Vanish V4ST led panel'), category: 'Video equipment', dryHire: true, supplier: 'PixelHire', weightKg: 27.5, powerW: 700, panel: { widthMm: 1000, heightMm: 1000, pixelsW: 216, pixelsH: 216, card: 'Brompton' } }],
    ['model.create', { ...more, id: `uhd-${run}`, name: named('Novastar UHD Jnr'), category: 'LED Processor' }],
    ['stock.set', { modelId: `wide-${run}`, placeId: `bay-${run}`, caseId: null, qty: 60 }],
    ['stock.set', { modelId: `uhd-${run}`, placeId: `bay-${run}`, caseId: null, qty: 1 }],
    ['price.product', { modelId: `wide-${run}`, dayCents: 1_800 }],
    ['price.product', { modelId: `v4st-${run}`, dayCents: 4_000 }],
    ['price.product', { modelId: `uhd-${run}`, dayCents: 25_000 }],
  ])
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 })).newPage()
  const draft = await quoteFor(request, page, 'hire')
  await draft.getByRole('button', { name: 'Add LED screen' }).click()
  const sheet = page.getByRole('dialog', { name: 'Add an LED screen' })
  const form = sheet.getByRole('form', { name: 'Add an LED screen' })
  await form.getByLabel('Width, m', { exact: true }).fill('12')
  await form.getByLabel('Height, m', { exact: true }).fill('3')
  await form.getByRole('radio', { name: named('Gloshine LS 4.8 wide led panel') }).check()
  await form.getByRole('radio', { name: 'Hung' }).check()
  const takes = form.getByRole('region', { name: 'What it takes' })
  const part = (name: string) => takes.getByRole('list', { name: 'Kit to add to the quote' }).getByRole('listitem').filter({ has: page.locator('.screen-part-name', { hasText: new RegExp(`^${name}$`) }) })
  const processor = part('Processor')
  const which = processor.getByRole('combobox', { name: 'Processor: which' })

  // 12 metres of a 4.8 mm panel is 2,496 pixels wide. A VX4S drives that, from a picture no wider than 1,920: its line says
  // so, and names the one of ours that takes a picture as big as the screen.
  await which.selectOption(`processor-${run}`)
  await expect(processor.locator('.check')).toHaveText(
    `It takes in a picture of 1,920 × 1,200 pixels at most, and scales that up to fill this screen, which is 2,496 × 624. ${named('Novastar UHD Jnr')} takes one of 3,840 × 2,160, enough to show it pixel for pixel.`
  )
  if (shots) {
    await processor.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot(page, 'scaled-up-desk')
  }
  // Picked, that one has nothing to say of it. One of ours drives the screen, so there's nothing to hire, and fibre is offered.
  await which.selectOption(`uhd-${run}`)
  await expect(processor.locator('.check')).toHaveCount(0)
  await expect(processor.locator('.screen-part-hire')).toHaveCount(0)
  await expect(part('Fibre to the screen')).toHaveCount(1)

  // The hired screen, on Brompton cards: nothing in the stock list drives it, so the part can't be ticked, and says what to hire:
  // the one that drives it whole, or two of the next size down, each with the boxes its lines leave by and why that many.
  await form.getByLabel('Width, m', { exact: true }).fill('26')
  await form.getByLabel('Height, m', { exact: true }).fill('10')
  await form.getByRole('radio', { name: named('ROE Vanish V4ST led panel') }).check()
  await expect(processor).toContainText('No processor in the stock list drives the Brompton receiving card in this panel.')
  await expect(processor.getByRole('checkbox')).toBeDisabled()
  const hire = processor.locator('.screen-part-hire')
  const whole = '1 × Brompton Tessera SQ200 with 3 XD boxes and 1 QD-S box, licensed for 18 million pixels or more. Drives 36 million pixels; this screen has 12,130,560 in 26 data lines.'
  await expect(hire).toHaveText([
    `To hire for it: ${whole} List it as dry hire`,
    'Or 2 × Brompton Tessera SX40 with 4 XD boxes. One drives a picture 4,096 pixels wide at most and this screen is 5,616: 2 side by side, each driving part of it. List it as dry hire',
  ])
  // Its data lines are counted as that processor carries them, and its cables start at a box.
  await expect(part('Data cables')).toContainText('One for each of the 26 data lines, from its XD box to the screen.')
  // A fibre converter in the stock list is NovaStar's: fibre to the screen isn't offered for this panel, and the working says why.
  await expect(part('Fibre to the screen')).toHaveCount(0)
  await takes.getByText('How it was worked out').click()
  await expect(takes.locator('.screen-working')).toContainText("Fibre to the screen isn't offered: a fibre converter in the stock list is taken as NovaStar's, and this panel's receiving card is Brompton's.")
  if (shots) {
    await processor.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot(page, 'hire-desk')
  }
  // On a phone the long line and its button wrap inside the sheet: nothing runs off its edge.
  for (const [width, height] of [[320, 640], [390, 844], [1440, 900]] as const) {
    await page.setViewportSize({ width, height })
    await expect.poll(async () => Math.round((await sheet.boundingBox())!.x + (await sheet.boundingBox())!.width)).toBe(width)
    await processor.scrollIntoViewIfNeeded()
    expect({ width, ...(await runsOff(sheet)) }).toEqual({ width, sideways: 0, past: [] })
    if (shots && width === 390) {
      await processor.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await shot(page, 'hire-phone')
    }
  }

  // Listing one is a press, and never done unasked: until it is pressed the part is unticked and nothing of that name is in the
  // stock list. Pressed, it's a dry hire product under that name, a pop-up says so, and the part now has it, ticked, with no price
  // yet. The focus goes to its tick, since the button went with the press.
  await expect(processor.getByRole('checkbox')).not.toBeChecked()
  expect((await kept(request)).filter((c) => c.entity === 'model' && c.data?.name === 'Brompton Tessera SX40' && !c.data.mistake)).toEqual([])
  await hire.nth(1).getByRole('button', { name: 'List Brompton Tessera SX40 as dry hire' }).click()
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText('Brompton Tessera SX40 is in the stock list')
  await expect(processor).toContainText('2 × Brompton Tessera SX40')
  await expect(processor.getByRole('checkbox')).toBeChecked()
  await expect(processor.getByRole('checkbox')).toBeFocused()
  await expect(processor.locator('.amount')).toHaveText('No price yet')
  await expect(processor.locator('.check')).toHaveText("Its data lines leave by 4 XD boxes on fibre, 10 lines to a box. Those aren't counted here: add them where they're priced apart from the processor.")
  // One of the next size up would still do it with fewer, and is still said.
  await expect(hire).toHaveText([`Hired in, fewer would drive it: ${whole} List it as dry hire`])
  if (shots) {
    await processor.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot(page, 'hire-listed-desk')
  }

  // On the quote it's a line of the screen's kit like any other, to price there.
  await form.getByRole('button', { name: 'Add to quote' }).click()
  await expect(sheet).toHaveCount(0)
  const group = draft.getByRole('group', { name: 'LED screen', exact: true })
  await expect(group.getByText('Brompton Tessera SX40', { exact: true })).toBeVisible()
  await expect(draft.locator('.save-state')).toHaveText('Saved')
  // And in the stock list it's dry hire, filed with the processors.
  const listed = (await kept(request)).filter((c) => c.entity === 'model' && c.data?.name === 'Brompton Tessera SX40' && !c.data.mistake)
  expect(listed.map((c) => [c.data?.dryHire, c.data?.department, c.data?.category])).toEqual([[true, 'video', 'LED Processor']])
})

/**
 * The frame rate and the colour depth a screen is run at (ADR 0213): two choices folded under the questions, at 60 Hz in
 * 8-bit colour unless changed. They change what a data line carries, and on some processors what one drives in all, so the
 * lines, their cables and the processor are counted again, and a processor that doesn't take them is left out with the
 * reason. The quote keeps them on the screen's line, and the crew's wiring plan says what its lines are counted for.
 * Last in the file, with a panel and an MX40 of its own, so nothing above is changed by them.
 */
test('the frame rate and colour depth are two choices under a fold: counted into the lines and the processor, kept by the quote, said on the wiring plan', async ({ browser, request }) => {
  await push(request, 'show-stock', [
    ['model.create', { id: `pl-${run}`, name: named('Absen PL 3.9 Pro'), tracking: 'bulk', isCase: false, valueCents: null, notes: '', department: 'video', category: 'Video equipment', weightKg: 8.5, powerW: 147, panel: { widthMm: 500, heightMm: 500, pixelsW: 128, pixelsH: 128, card: 'A5s Plus' } }],
    ['model.create', { id: `mx40-${run}`, name: named('Novastar MX40'), tracking: 'bulk', isCase: false, valueCents: null, notes: '', department: 'video', category: 'LED Processor' }],
    ['stock.set', { modelId: `pl-${run}`, placeId: `bay-${run}`, caseId: null, qty: 300 }],
    ['stock.set', { modelId: `mx40-${run}`, placeId: `bay-${run}`, caseId: null, qty: 2 }],
    ['price.product', { modelId: `pl-${run}`, dayCents: 2_200 }],
    ['price.product', { modelId: `mx40-${run}`, dayCents: 30_000 }],
  ])
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 })).newPage()
  const draft = await quoteFor(request, page, 'show')
  await draft.getByRole('button', { name: 'Add LED screen' }).click()
  const sheet = page.getByRole('dialog', { name: 'Add an LED screen' })
  const form = sheet.getByRole('form', { name: 'Add an LED screen' })
  // Ten metres by six of a half-metre panel: 20 by 12 of them, 2,560 by 1,536 pixels.
  await form.getByLabel('Width, m', { exact: true }).fill('10')
  await form.getByLabel('Height, m', { exact: true }).fill('6')
  await form.getByRole('radio', { name: named('Absen PL 3.9 Pro') }).check()
  await form.getByRole('radio', { name: 'Hung' }).check()
  const takes = form.getByRole('region', { name: 'What it takes' })
  const facts = takes.locator('.screen-facts')
  const processor = takes.getByRole('list', { name: 'Kit to add to the quote' }).getByRole('listitem').filter({ has: page.locator('.screen-part-name', { hasText: /^Processor$/ }) })
  const which = processor.getByRole('combobox', { name: 'Processor: which' })
  const [vx4s, hd, mx30, mx40] = [named('Novastar vx4s Processor'), named('Nova star pro HD video processor'), named('Novastar MX30'), named('Novastar MX40')]

  // The two choices are folded away, and the fold says where they stand: nobody has to open it to know.
  const fold = form.locator('details.screen-show')
  const now = fold.locator('.screen-show-now')
  await expect(fold).toHaveJSProperty('open', false)
  await expect(fold.locator('summary')).toContainText('Frame rate and colour depth')
  await expect(now).toHaveText('60 Hz, 8-bit')
  // As it always was: the smallest processor that drives it, an MX30, three columns to a line.
  await expect(which).toHaveValue(`mx30-${run}`)
  await expect(processor).toContainText('1 ×')
  await expect(processor).toContainText('Drives 6.5 million pixels from 10 ports; this screen has 3,932,160 in 7 data lines')
  await expect(facts).toContainText('7 data lines')
  await expect(facts).not.toContainText('Hz')

  // Opened: three frame rates and three depths, the usual of each picked, and nothing to go back to yet.
  await fold.locator('summary').click()
  const rate = fold.getByRole('group', { name: 'Frame rate' })
  const depth = fold.getByRole('group', { name: 'Colour depth' })
  const hz = (n: number) => rate.getByRole('radio', { name: `${n} Hz`, exact: true })
  const bits = (n: number) => depth.getByRole('radio', { name: `${n}-bit`, exact: true })
  await expect(rate.getByRole('radio')).toHaveCount(3)
  await expect(depth.getByRole('radio')).toHaveCount(3)
  await expect(hz(60)).toBeChecked()
  await expect(bits(8)).toBeChecked()
  const back = fold.getByRole('button', { name: 'Back to 60 Hz in 8-bit colour' })
  await expect(back).toHaveCount(0)
  await expect(fold).toContainText('Set them as the processor will run.')

  // At 50 Hz a line of NovaStar's MX range carries more: four columns where there were three, so five lines for seven. The
  // fold says it's changed, and the lines are said with what they're counted for.
  await hz(50).check()
  await expect(now).toHaveText('50 Hz, 8-bit · changed')
  await expect(processor).toContainText('Drives 6.5 million pixels from 10 ports; this screen has 3,932,160 in 5 data lines')
  await expect(facts).toContainText('5 data lines at 50 Hz')
  // An MX40 Pro loads more at 50 Hz than at 60, as its maker's table gives it.
  await which.selectOption(`mx40-${run}`)
  await expect(processor).toContainText('1 ×')
  await expect(processor).toContainText('Drives 10.8 million pixels from 20 ports; this screen has 3,932,160 in 5 data lines')
  await takes.getByText('How it was worked out').click()
  const working = takes.locator('.screen-working')
  await expect(working).toContainText('A data line is counted at 791,666 pixels, for 50 Hz in 8-bit colour, ')
  await expect(working).toContainText("That is NovaStar's own sum for its MX and KU range: a line's pixels × 24 bits × 50 Hz, under 95% of a gigabit.")

  // At 120 Hz a line carries half: one column, twenty lines, all its ports. The two that take nothing faster than 60 Hz go
  // from what's offered, and the part says which and why.
  await hz(120).check()
  await expect(processor).toContainText('Drives 4.5 million pixels from 20 ports; this screen has 3,932,160 in 20 data lines')
  await expect(processor).toContainText(`${hd} and ${vx4s} aren't offered for 120 Hz in 8-bit colour: each takes 60 Hz at most.`)
  // What's left is in the order it would be picked: the one that drives it with one by its maker's own figures, the one
  // counted by a rule of thumb, then the one it takes two of.
  await expect(which.getByRole('option')).toHaveText([mx40, named('Novastar UHD Jnr'), mx30])
  // In 12-bit colour as well a line is ten panels: more lines than one has ports, so two of it, or one by fibre.
  await bits(12).check()
  await expect(now).toHaveText('120 Hz, 12-bit · changed')
  await expect(which).toHaveValue(`mx40-${run}`)
  await expect(processor).toContainText('2 ×')
  await expect(processor).toContainText('One has 20 ports and this screen takes 24 data lines: 2 side by side, each driving part of it')
  await expect(processor).toContainText('It has 20 more ports that only leave by fibre: with Fibre to the screen ticked, one drives this screen.')
  await expect(processor).toContainText(`${mx30} and ${vx4s} aren't offered for 120 Hz in 12-bit colour: each takes 10-bit colour at most.`)
  await expect(processor).toContainText(`${hd} isn't offered for 120 Hz in 12-bit colour: it takes 60 Hz at most.`)
  // One whose maker's sheet wasn't read for it is still offered, counted by a rule of thumb that asks for a look.
  await which.selectOption(`uhd-${run}`)
  await expect(processor).toContainText('Counted for 120 Hz in 12-bit colour at 160,000 pixels a line and 2.56 million in all, by a rule of thumb: check what its maker gives for it.')
  await which.selectOption(`mx40-${run}`)

  // One press goes back to the usual, and the focus goes to the frame rate it set, since the button went with the press.
  await back.click()
  await expect(now).toHaveText('60 Hz, 8-bit')
  await expect(back).toHaveCount(0)
  await expect(hz(60)).toBeFocused()
  await expect(processor).toContainText('Drives 9 million pixels from 20 ports; this screen has 3,932,160 in 7 data lines')
  await expect(processor).not.toContainText('offered for')

  // 50 Hz in 10-bit colour, as a broadcast in Europe is shot: on this panel's card a pixel takes 48 bits, so two columns a
  // line, ten lines.
  await hz(50).check()
  await bits(10).check()
  await expect(processor).toContainText('Drives 10.8 million pixels from 20 ports; this screen has 3,932,160 in 10 data lines')
  await expect(facts).toContainText('10 data lines at 50 Hz, 10-bit colour')
  await expect(working).toContainText("In 10-bit colour a pixel takes 48 bits on this panel's card: an A10s Pro or an A8s Pro takes it in 32.")
  if (shots) {
    await fold.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot(page, 'show-desk')
    await page.evaluate(() => (document.documentElement.dataset.theme = 'light'))
    await shot(page, 'show-desk-light')
    await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
    await processor.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot(page, 'show-desk-processor')
  }

  // On the quote the screen's line says what it's counted for, and its kit is the ten cables.
  await form.getByRole('button', { name: 'Add to quote' }).click()
  await expect(sheet).toHaveCount(0)
  const group = draft.getByRole('group', { name: 'LED screen', exact: true })
  const head = group.getByRole('button', { name: 'Line 1: LED screen 10 × 6 m, hung, change the screen' })
  await expect(head).toContainText('20 panels wide by 12 high · 2,560 × 1,536 pixels · 50 Hz, 10-bit colour')
  await expect(draft.locator('.save-state')).toHaveText('Saved')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  if (shots) {
    await head.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot(page, 'show-on-the-quote-desk')
  }

  // Opened again from its line, it is as the quote has it: the fold open, since it holds something other than the usual.
  await page.reload()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await head.click()
  const changing = page.getByRole('dialog', { name: 'Change the LED screen' })
  const again = changing.getByRole('form', { name: 'Change the LED screen' })
  const kept = again.locator('details.screen-show')
  await expect(kept).toHaveJSProperty('open', true)
  await expect(kept.locator('.screen-show-now')).toHaveText('50 Hz, 10-bit · changed')
  await expect(kept.getByRole('radio', { name: '50 Hz', exact: true })).toBeChecked()
  await expect(kept.getByRole('radio', { name: '10-bit', exact: true })).toBeChecked()
  const does = again.getByRole('group', { name: 'What this changes on the quote' })
  await expect(does).toContainText('Nothing: the screen is as the quote has it.')
  await expect(again.getByRole('combobox', { name: 'Processor: which' })).toHaveValue(`mx40-${run}`)
  // Back at the usual it is seven lines again, and what that does to the quote is said before it's done: three cables fewer.
  await kept.getByRole('button', { name: 'Back to 60 Hz in 8-bit colour' }).click()
  await expect(does).not.toContainText('Nothing: the screen is as the quote has it.')
  await expect(does).toContainText(': 7, where there were 10.')
  await again.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // The next screen starts at the usual, whatever the last one was: a show is asked for, never assumed.
  await draft.getByRole('button', { name: 'More to add…' }).click()
  await draft.getByRole('button', { name: 'Add LED screen' }).click()
  await expect(fold).toHaveJSProperty('open', false)
  await expect(now).toHaveText('60 Hz, 8-bit')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // The crew's wiring plan, drawn from the quote, says what its lines are counted for.
  await page.goto(`/#jobs/job-${run}-show/pack`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const plan = page.getByRole('region', { name: 'Wiring plan' })
  await expect(plan).toContainText(`10 data lines from 1 × ${mx40}, counted for 50 Hz in 10-bit colour. Cabled from the top in whole columns: no line has more than 24 panels.`)
  await expect(plan).toContainText('The lines are counted for 50 Hz in 10-bit colour: a faster frame rate or a deeper colour may be more than they carry.')
  if (shots) {
    await page.waitForTimeout(900)
    await plan.evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await shot(page, 'show-wiring-desk')
  }

  // On a phone the fold and its two rows of three fit, at the narrowest too: nothing runs off the side.
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shots ? 2 : 1, hasTouch: true, isMobile: true })).newPage()
  await phone.goto(`/#jobs/job-${run}-show/quote`)
  await expect(phone.locator('.conn')).toHaveText('Up to date')
  await phone.getByRole('form', { name: 'Version 1, a draft' }).getByRole('button', { name: 'Line 1: LED screen 10 × 6 m, hung, change the screen' }).click()
  const small = phone.getByRole('dialog', { name: 'Change the LED screen' })
  const smallFold = small.locator('details.screen-show')
  await expect(smallFold).toHaveJSProperty('open', true)
  // The longest of each, which is what the rows have to hold.
  await smallFold.getByRole('radio', { name: '120 Hz', exact: true }).check()
  await smallFold.getByRole('radio', { name: '12-bit', exact: true }).check()
  await expect(smallFold.locator('.screen-show-now')).toHaveText('120 Hz, 12-bit · changed')
  await smallFold.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  expect(await runsOff(small)).toEqual({ sideways: 0, past: [] })
  // Each choice is big enough for a thumb, none's words run out of its own box, and the three of each share a row.
  const choices = smallFold.locator('label.signal')
  const spills = () => choices.evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent))
  const rowsOf = () => choices.evaluateAll((els) => [...new Set(els.map((el) => Math.round(el.getBoundingClientRect().top)))].length)
  for (const label of await choices.all()) expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  expect(await spills()).toEqual([])
  expect(await rowsOf()).toBe(2)
  if (shots) {
    await shot(phone, 'show-phone')
    await phone.evaluate(() => (document.documentElement.dataset.theme = 'light'))
    await shot(phone, 'show-phone-light')
    await phone.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
  }
  await phone.setViewportSize({ width: 320, height: 640 })
  await expect.poll(async () => Math.round((await small.boundingBox())!.width)).toBe(320)
  await smallFold.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  expect(await runsOff(small)).toEqual({ sideways: 0, past: [] })
  // On the narrowest phone they sit tighter, and still none is cut short.
  expect(await spills()).toEqual([])
  for (const label of await choices.all()) expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  if (shots) await shot(phone, 'show-phone-320')
  // Shut, the fold still says what's set, on one line beside its name or under it.
  await smallFold.locator('summary').click()
  await expect(smallFold).toHaveJSProperty('open', false)
  await expect(smallFold.locator('.screen-show-now')).toBeVisible()
  expect(await runsOff(small)).toEqual({ sideways: 0, past: [] })
  if (shots) await shot(phone, 'show-phone-320-shut')
})
