import { expect, test, type APIRequestContext, type Page } from './test.js'
import { keepsAtLargerText } from './larger-text.ts'
import { swipe } from './finger.ts'

/**
 * A quote's LED screen in the venue's 3D plan (ADR 0326), end to end: from the screen's line on a draft, the office sees it
 * standing on the venue's stage, moves it, is told when it wouldn't fit, and puts the picture on the quote for the client, who
 * gets it on the PDF, the printed page and their link. With no plan it says what to add. Uses the made-up data (ADR 0019), so
 * it starts fresh before and after.
 */

const fresh = { data: { confirm: 'delete everything' } }
test.beforeEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
})
test.afterEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

/** A hall 40 m by 24 m drawn in millimetres, with a stage 12 m by 8 m, as CAD writes one. */
const box = (layer: string, x: number, y: number, w: number, d: number) =>
  ['0', 'LWPOLYLINE', '8', layer, '90', '4', '70', '1', ...[[x, y], [x + w, y], [x + w, y + d], [x, y + d]].flatMap(([a, b]) => ['10', String(a), '20', String(b)])]
const DXF = Buffer.from(['0', 'SECTION', '2', 'ENTITIES', ...box('WALLS', 0, 0, 40_000, 24_000), ...box('STAGE', 14_000, 15_000, 12_000, 8_000), '0', 'ENDSEC', '0', 'EOF', ''].join('\n'))

const NAME = 'Northbank Conference Centre'
const shots = process.env.SHOTS
async function shot(page: Page, name: string, fullPage = false) {
  if (!shots) return
  await page.waitForTimeout(700)
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage })
}
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

async function push(request: APIRequestContext, key: string, mutations: [string, Record<string, unknown>][]) {
  const run = `${key}-${Date.now()}`
  const res = await request.post('/api/sync/push', { data: { clientId: `room-${run}`, mutations: mutations.map(([name, args], i) => ({ id: `room-${run}-${i}`, name, args, createdAt: new Date().toISOString() })) } })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

type Row = { entity: string; id: string; data: { name?: string; picture?: { places: unknown[] }; acceptToken?: string } | null }
const rows = async (request: APIRequestContext) => ((await (await request.get('/api/sync/pull?after=0')).json()) as { changes: Row[] }).changes

/** A job at the venue with a draft that has a ground-stacked screen, 6 m by 2.5 m. */
async function job(request: APIRequestContext) {
  const venue = (await rows(request)).find((r) => r.entity === 'venue' && r.data?.name === NAME)!.id
  await push(request, 'job', [
    ['model.create', { id: 'room-panel', name: 'Absen NT 3.9 panel', tracking: 'bulk', isCase: false, valueCents: null, notes: '', department: 'video', category: 'Video equipment', panel: { widthMm: 500, heightMm: 500, pixelsW: 128, pixelsH: 128 } }],
    ['project.create', { id: 'room-job', name: 'Harbour Awards', clientId: null, venueId: venue, status: 'enquiry', notes: '' }],
    ['phase.add', { id: 'room-phase', projectId: 'room-job', name: 'Show', start: day(40), end: day(40), venueId: null, notes: '' }],
    [
      'quote.save',
      {
        id: 'room-quote',
        projectId: 'room-job',
        discountPct: 0,
        notes: '',
        lines: [
          { id: 'room-screen', kind: 'kit', what: 'LED screen 6 × 2.5 m, ground stacked', ref: null, group: 'LED screen', qty: 1, days: 1, unitCents: 0, vat: '23', includes: '12 panels wide by 5 high · 1,536 × 640 pixels', screen: { panel: 'room-panel', cols: 12, rows: 5, stands: 'ground' } },
          { id: 'room-panels', kind: 'kit', what: 'Absen NT 3.9 panel', ref: null, group: 'LED screen', qty: 60, days: 1, unitCents: 2000, vat: '23', modelId: 'room-panel', under: 'room-screen' },
        ],
      },
    ],
  ])
  return venue
}

async function addPlan(page: Page, venue: string) {
  await page.goto(`/#jobs/venues/${venue}/documents`)
  const docs = page.getByRole('region', { name: 'Documents' })
  await docs.getByRole('button', { name: 'Add a file' }).click()
  const form = page.getByRole('form', { name: `Add a file for ${NAME}` })
  await form.getByLabel('What is it').selectOption('plan-3d')
  await form.getByLabel('The file').setInputFiles({ name: 'hall.dxf', mimeType: 'application/dxf', buffer: DXF })
  await form.getByRole('button', { name: 'Add file' }).click()
  await expect(docs.getByText('Added 3D plan.')).toBeVisible()
}

const openQuote = async (page: Page) => {
  await page.goto('/#jobs/room-job/quote')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  return page.getByRole('form', { name: 'Version 1, a draft' })
}

for (const at of [
  { name: 'desk', viewport: { width: 1440, height: 900 }, theme: 'light' },
  { name: 'phone', viewport: { width: 390, height: 844 }, theme: 'dark' },
] as const)
  test(`on a ${at.name}, a screen is placed in the venue, checked, and its picture put on the quote`, async ({ browser, request }) => {
    // Proves: with no plan it says to add one; with one the screen starts on the stage and fits; a step into the wall says it doesn't; the picture goes on the draft, shows on the Client side and in the PDF, opens again where it was, and goes from the client's quote when the screen changes.
    const venue = await job(request)
    const context = await browser.newContext({ viewport: at.viewport, deviceScaleFactor: shots ? 2 : 1, hasTouch: at.name === 'phone', isMobile: at.name === 'phone' })
    const page = await context.newPage()
    await page.addInitScript((theme) => localStorage.setItem('sh.theme', theme), at.theme)
    let draft = await openQuote(page)
    const see = () => draft.getByRole('button', { name: 'See LED screen 6 × 2.5 m, ground stacked in the venue' })
    await see().click()
    const sheet = page.getByRole('dialog', { name: 'The LED screen in the venue' })
    await expect(sheet.getByText(`has no 3D plan yet.`)).toBeVisible()
    await shot(page, `${at.name}-no-plan`)
    await sheet.getByRole('link', { name: 'Go to the venue’s documents' }).click()
    await expect(sheet).toHaveCount(0)
    await addPlan(page, venue)

    draft = await openQuote(page)
    await shot(page, `${at.name}-line`)
    await see().click()
    const said = sheet.getByRole('status')
    await expect(said).toContainText('It fits, going by the plan')
    await expect(sheet.locator('.venue-3d-scene canvas')).toBeVisible()
    const forward = sheet.getByLabel('Towards the audience', { exact: true })
    await expect(sheet.getByLabel('Bottom edge, off the floor')).not.toHaveValue('0')
    await shot(page, `${at.name}-fits`)
    for (const look of ['At an angle', 'From above', 'From the audience']) {
      await sheet.getByRole('button', { name: look }).click()
      await expect(sheet.getByRole('button', { name: look })).toHaveAttribute('aria-pressed', 'true')
      await shot(page, `${at.name}-${look.replaceAll(' ', '-').toLowerCase()}`)
    }

    // Off the side of the stage, then through the back wall.
    const across = sheet.getByLabel('Across', { exact: true })
    await across.fill('5')
    await expect(said).toContainText('It doesn’t fit there')
    await expect(said).toContainText('Part of it hangs over the edge')
    await shot(page, `${at.name}-over-the-edge`)
    await across.fill('0')
    const was = await forward.inputValue()
    await forward.fill('-12')
    await expect(said).toContainText('It goes through something in the plan.')
    await forward.fill(was)
    await expect(said).toContainText('It fits, going by the plan')
    await sheet.getByRole('button', { name: 'Move it forward' }).click()
    await expect(forward).toHaveValue(String(Number(was) + 0.5))

    // Dragged across the floor, it moves; its height is what it's over.
    const scene = (await sheet.locator('.venue-3d-scene').boundingBox())!
    if (at.name === 'desk') {
      const [x, y] = [scene.x + scene.width / 2, scene.y + scene.height * 0.5]
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + 60, y, { steps: 6 })
      await page.mouse.up()
      await expect(across).not.toHaveValue('0')
      expect(Number(await across.inputValue())).toBeGreaterThan(0)
      await across.fill('0')
    } else {
      // On a phone that's on the whole screen: a swipe over the page's own leaves it where it is (ADR 0331).
      const drawn = sheet.getByRole('img', { name: /^1 LED screen in / })
      await drawn.scrollIntoViewIfNeeded()
      await swipe(page, drawn, [0.5, 0.5], [0.7, 0.4])
      await expect(across).toHaveValue('0')
      await sheet.getByRole('button', { name: 'Open full screen' }).click()
      const whole = page.getByRole('dialog', { name: `1 LED screen in ${NAME}` })
      await expect(whole.getByText('It fits, going by the plan.')).toBeVisible()
      // It slides up: dragged before it's there, the finger is on something else.
      await whole.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)))
      await shot(page, `${at.name}-whole`)
      await swipe(page, drawn, [0.5, 0.5], [0.65, 0.5])
      await whole.getByRole('button', { name: 'Close' }).click()
      await expect(whole).toHaveCount(0)
      expect(Number(await across.inputValue())).toBeGreaterThan(0)
      await across.fill('0')
    }

    // What the client will be able to turn is said before the picture goes on, and on the screen's line after (audit of 1 January 2027).
    await expect(sheet).toContainText('On their link the client can turn the room and the screens in 3D. That is changed on the quote’s Client side.')
    await sheet.getByRole('button', { name: 'Put this picture on the quote' }).click()
    await expect(sheet).toHaveCount(0)
    await expect(page.getByText('The picture is on the quote')).toBeVisible()
    const pictured = draft.locator('.screen-pictured')
    await expect(pictured).toContainText('A picture of it in the venue is on the quote. On their link the client can turn the room and the screens in 3D.')
    await pictured.scrollIntoViewIfNeeded()
    await shot(page, `${at.name}-line-pictured`)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)

    await pictured.getByRole('button', { name: 'See or change it on the Client side' }).click()
    const picture = draft.getByRole('img', { name: `The LED screen in ${NAME}, drawn in 3D` })
    await expect(picture).toBeVisible()
    await expect.poll(() => picture.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1600)
    await picture.scrollIntoViewIfNeeded()
    await shot(page, `${at.name}-client-side`)
    const pdf = await request.get('/api/quotes/room-quote/pdf')
    const bytes = await pdf.body()
    expect(bytes.includes('/DCTDecode')).toBe(true)
    if (shots) {
      const { writeFileSync } = await import('node:fs')
      writeFileSync(`${shots}/${at.name}-quote.pdf`, bytes)
      writeFileSync(`${shots}/${at.name}-picture.jpg`, await (await request.get('/api/quotes/room-quote/picture')).body())
    }

    // Nothing runs off the side.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    // Opened again, it's where it was left.
    await draft.getByRole('button', { name: 'Change the picture' }).click()
    await expect(forward).toHaveValue(String(Number(was) + 0.5))
    await expect(sheet.getByRole('button', { name: 'Replace the picture on the quote' })).toBeVisible()
    expect(await sheet.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0)
    await sheet.getByRole('button', { name: 'Close' }).click()

    // The client's link has it.
    await push(request, 'send', [['quoting.online', { on: true }], ['quote.sent', { id: 'room-quote', on: day(0) }]])
    const token = (await rows(request)).filter((r) => r.entity === 'quote' && r.id === 'room-quote').at(-1)!.data!.acceptToken!
    const client = await context.newPage()
    await client.goto(`/q/${token}`)
    const theirs = client.getByRole('img', { name: `The LED screen in ${NAME}, drawn in 3D` })
    await expect.poll(() => theirs.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1600)
    await shot(client, `${at.name}-link`, true)
    // They turn it in 3D (ADR 0336): the room is a drawing, so its walls and stage are there, and the looks are from where they'd stand.
    const wrong: string[] = []
    client.on('pageerror', (e) => wrong.push(e.message))
    client.on('console', (m) => m.type() === 'error' && wrong.push(m.text()))
    const drawing = client.waitForResponse(/\/3d\/drawing$/)
    await client.getByRole('link', { name: 'See it in 3D' }).click()
    const sent = (await (await drawing).json()) as { room: { venue: { layers: { name: string }[] } }; screens: unknown[] }
    expect(sent.room.venue.layers.map((l) => l.name)).toEqual(['Stage 1', 'Walls 2'])
    await expect(client.locator('#room-scene canvas')).toBeVisible()
    for (const part of ['#room-picture', '#room-ar', '#yours']) await expect(client.locator(part)).toBeHidden()
    await expect(client.locator('#room-said')).toContainText("As you'd see it standing about")
    for (const look of ['From the back', 'At an angle', 'From above', 'From the front']) {
      await client.getByRole('button', { name: look }).first().click()
      await expect(client.getByRole('button', { name: look }).first()).toHaveAttribute('aria-pressed', 'true')
      await shot(client, `${at.name}-3d-${look.replaceAll(' ', '-').toLowerCase()}`, true)
    }
    expect(await client.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    if (at.name === 'phone') {
      await client.getByRole('button', { name: 'Open full screen' }).click()
      await shot(client, 'phone-3d-whole')
      await client.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    }
    expect(wrong).toEqual([])
    // The office can stop it after it has gone.
    await page.goto('/#jobs/room-job/quote')
    const turns = page.getByLabel('What the client can turn in 3D on their link')
    await expect(turns).toHaveValue('room')
    await turns.selectOption('nothing')
    await expect(turns).toBeEnabled()
    await expect(turns).toHaveValue('nothing')
    await turns.scrollIntoViewIfNeeded()
    await shot(page, `${at.name}-turns`)
    await client.goto(`/q/${token}`)
    await expect(client.getByRole('link', { name: 'See it in 3D' })).toHaveCount(0)
    await push(request, 'off', [['quoting.online', { on: false }]])
    await context.close()
  })

test("the quote's screen is offered for the job's layout, with its size and where the quote has it", async ({ browser, request }) => {
  // Proves (ADR 0335): a screen on the quote is put in the layout with nothing typed but its place, the weight said to be the panels' alone; once in, it isn't offered again.
  const venue = await job(request)
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await addPlan(page, venue)
  await page.goto('/#jobs/room-job/pack')
  const docs = page.getByRole('region', { name: 'Documents' })
  await docs.getByRole('link', { name: `See ${NAME}'s 3D plan` }).click()
  const plan = page.getByRole('region', { name: '3D plan', exact: true })
  const offer = plan.getByRole('button', { name: "Place the quote's 6 by 2.5 m screen" })
  await offer.click()
  const form = plan.getByRole('form', { name: 'Add a screen' })
  await expect(form.getByLabel('How wide it is, in metres')).toHaveValue('6')
  await form.getByLabel('Metres to the right, facing the stage').fill('0')
  await form.getByLabel('Metres away from the stage').fill('-7')
  // Ground stacked, it stands on the stage the plan has there.
  await expect(form.getByLabel('Its bottom edge off the floor, in metres')).not.toHaveValue('0')
  await form.getByRole('button', { name: 'Save screen', exact: true }).click()
  await expect(plan.getByRole('group', { name: "This job's layout" })).toContainText('6 m by 2.5 m')
  await expect(offer).toHaveCount(0)
  await shot(page, 'layout-from-quote', true)
})

test('on an iPhone, the client is offered the screen in their own room', async ({ browser, request }) => {
  // Proves (ADR 0336): where the phone has its own viewer, the page makes it a file and a link of the shape it opens; with no room to show, the screens still turn.
  const venue = await job(request)
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage()
  await addPlan(page, venue)
  const draft = await openQuote(page)
  await draft.getByRole('button', { name: 'See LED screen 6 × 2.5 m, ground stacked in the venue' }).click()
  await page.getByRole('button', { name: 'Put this picture on the quote' }).click()
  await expect(page.getByText('The picture is on the quote')).toBeVisible()
  await draft.getByRole('button', { name: 'Client', exact: false }).first().click()
  await draft.getByLabel('What the client can turn in 3D on their link').selectOption('screens')
  await expect(draft.getByLabel('What the client can turn in 3D on their link')).toBeEnabled()
  await push(request, 'send', [['quoting.online', { on: true }], ['quote.sent', { id: 'room-quote', on: day(0) }]])
  const token = (await rows(request)).filter((r) => r.entity === 'quote' && r.id === 'room-quote').at(-1)!.data!.acceptToken!
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shots ? 2 : 1, hasTouch: true, isMobile: true })
  const client = await context.newPage()
  await client.addInitScript(() => {
    const was = DOMTokenList.prototype.supports
    DOMTokenList.prototype.supports = function (t) {
      return t === 'ar' || was.call(this, t)
    }
  })
  await client.goto(`/q/${token}/3d`)
  await expect(client.locator('#room-scene canvas')).toBeVisible()
  await keepsAtLargerText(client, "the client's screen in the room")
  const link = client.getByRole('link', { name: 'Point your camera at the floor' })
  await expect(link).toHaveAttribute('rel', 'ar')
  // The iPhone opens it only from a link with one picture and no other element in it.
  expect(await link.evaluate((a) => [a.childElementCount, a.firstElementChild!.tagName])).toEqual([1, 'IMG'])
  const file = await link.evaluate(async (a: HTMLAnchorElement) => {
    const b = await (await fetch(a.href)).blob()
    const text = new TextDecoder('latin1').decode(await b.arrayBuffer())
    return { type: b.type, zip: text.slice(0, 2), has: ['model.usda', 'emissiveColor', '.png'].filter((w) => text.includes(w)), size: b.size }
  })
  expect(file).toMatchObject({ type: 'model/vnd.usdz+zip', zip: 'PK', has: ['model.usda', 'emissiveColor', '.png'] })
  await link.scrollIntoViewIfNeeded()
  await shot(client, 'iphone-own-room', true)
  await push(request, 'off', [['quoting.online', { on: false }]])
  await context.close()
})
