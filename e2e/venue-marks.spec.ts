import { expect, test, type Page } from './test.js'
import { settledAt, swipe } from './finger.ts'

/**
 * Marks on a venue's 3D plan (ADR 0325), end to end: a rigging point put
 * on by a tap and another by typing where it is, a route tapped out, the
 * list read with the plan closed and no signal, and the check asked for
 * once the drawing is replaced. Uses the made-up data (ADR 0019).
 */

const fresh = { data: { confirm: 'delete everything' } }
test.beforeEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
})
test.afterEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

const NAME = 'Northbank Conference Centre'
const box = (layer: string, x: number, y: number, w: number, d: number) =>
  ['0', 'LWPOLYLINE', '8', layer, '90', '4', '70', '1', ...[[x, y], [x + w, y], [x + w, y + d], [x, y + d]].flatMap(([a, b]) => ['10', String(a), '20', String(b)])]
/** A hall 40 m by 24 m in millimetres, its stage moved along by `along` for another drawing of it. */
const hall = (along = 0) =>
  Buffer.from(['0', 'SECTION', '2', 'ENTITIES', ...box('WALLS', 0, 0, 40_000, 24_000), ...box('STAGE', 14_000 + along, 15_000, 12_000, 8_000), '0', 'ENDSEC', '0', 'EOF', ''].join('\n'))
const file = (buffer: Buffer) => ({ name: 'hall.dxf', mimeType: 'application/dxf', buffer })

const shot = async (page: Page, name: string) => {
  if (process.env.MARK_SHOTS) await page.screenshot({ path: `${process.env.MARK_SHOTS}/${name}.png`, fullPage: true })
}

async function openPlan(page: Page) {
  await page.goto('/#jobs/venues')
  await expect(page.getByRole('status').first()).toHaveText('Up to date')
  await page.getByRole('link', { name: new RegExp(`^${NAME}`) }).click()
  await page.getByRole('tab', { name: 'Documents' }).click()
  const docs = page.getByRole('region', { name: 'Documents' })
  await docs.getByRole('button', { name: 'Add a file' }).click()
  const form = docs.getByRole('form', { name: `Add a file for ${NAME}` })
  await form.getByLabel('What is it').selectOption('plan-3d')
  await form.getByLabel('The file').setInputFiles(file(hall()))
  await form.getByRole('button', { name: 'Add file' }).click()
  await expect(docs.getByText('Added 3D plan.')).toBeVisible()
  await docs.getByRole('link', { name: `See ${NAME}'s 3D plan` }).click()
  const plan = page.getByRole('region', { name: '3D plan', exact: true })
  const scene = plan.getByRole('img', { name: new RegExp(`^${NAME} in 3D`) })
  await expect(scene.locator('canvas')).toBeVisible()
  return { docs, plan, scene }
}

for (const [device, viewport] of [['phone', { width: 390, height: 844 }], ['desk', { width: 1280, height: 900 }]] as const)
  test(`a venue's rigging, power, doors and way in are marked on its plan, on a ${device}`, async ({ browser }) => {
    // Proves: a tap places a mark where it lands and typing places one exactly; an unknown load is said; a route takes several taps and one back; the list is read with the plan closed and no signal; a new drawing asks for the places to be checked; removing says what goes.
    const context = await browser.newContext({ viewport, hasTouch: device === 'phone', serviceWorkers: 'block' })
    const page = await context.newPage()
    const { docs, plan, scene } = await openPlan(page)
    await expect(plan.getByText('Nothing marked on it yet.')).toBeVisible()
    const press = async (x: number, y: number) => {
      const b = (await scene.boundingBox())!
      const position = { x: b.width * x, y: b.height * y }
      await (device === 'phone' ? scene.locator('canvas').tap({ position }) : scene.locator('canvas').click({ position }))
    }

    // Without a place it isn't kept.
    await plan.getByRole('button', { name: 'Add a rigging point' }).click()
    let form = plan.getByRole('form', { name: 'Add a rigging point' })
    await expect(plan.getByRole('button', { name: 'From above' })).toHaveAttribute('aria-pressed', 'true')
    await form.getByRole('button', { name: 'Save rigging point' }).click()
    await expect(form.getByRole('alert')).toContainText('Say where it is first')

    // Tapped at the middle of the plan, then further right and nearer the stage.
    await press(0.5, 0.5)
    await expect(form.getByRole('alert')).toHaveCount(0)
    const right = plan.getByLabel('Metres to the right, facing the stage')
    const away = plan.getByLabel('Metres away from the stage')
    await expect.poll(async () => Math.abs(Number(await right.inputValue()))).toBeLessThan(0.5)
    await press(0.6, 0.4)
    await expect.poll(async () => Number(await right.inputValue())).toBeGreaterThan(1)
    expect(Number(await away.inputValue())).toBeLessThan(-1)
    await form.getByLabel('Most it holds, in kg').fill('500')
    await form.getByLabel('Height over the floor, in metres').fill('7,5')
    await form.getByLabel('Where the load limit is from').fill('the house rigging plan, March 2026')
    await shot(page, `${device}-1-form`)
    await form.getByRole('button', { name: 'Save and add another' }).click()

    // The next keeps what the last held, and is typed to the centimetre.
    form = plan.getByRole('form', { name: 'Add a rigging point' })
    await expect(form.getByRole('textbox', { name: 'Name' })).toHaveValue('R2')
    await expect(form.getByLabel('Most it holds, in kg')).toHaveValue('500')
    await form.getByLabel('Most it holds, in kg').fill('')
    await right.fill('-3.25')
    await away.fill('-4')
    await form.getByRole('button', { name: 'Save rigging point' }).click()
    const marked = plan.getByRole('group', { name: 'Marked on it' })
    await expect(marked.getByRole('listitem').filter({ hasText: 'R1' })).toContainText('Holds up to 500 kg · 7.5 m up · from the house rigging plan, March 2026')
    await expect(marked.getByRole('listitem').filter({ hasText: 'R2' })).toContainText('Load limit not known · 7.5 m up')

    await plan.getByRole('button', { name: 'Add a power supply' }).click()
    form = plan.getByRole('form', { name: 'Add a power supply' })
    await press(0.75, 0.35)
    await form.getByLabel('What it gives').fill('63 A three-phase')
    await form.getByRole('button', { name: 'Save power supply' }).click()
    await plan.getByRole('button', { name: 'Add a door' }).click()
    form = plan.getByRole('form', { name: 'Add a door' })
    await right.fill('-20')
    await away.fill('8')
    await form.getByLabel('Width of the opening, in metres').fill('3')
    await form.getByLabel('Height of the opening, in metres').fill('2.4')
    await form.getByRole('button', { name: 'Save door' }).click()

    await plan.getByRole('button', { name: 'Add a load-in route' }).click()
    form = plan.getByRole('form', { name: 'Add a load-in route' })
    await press(0.3, 0.65)
    await form.getByRole('button', { name: 'Save load-in route' }).click()
    await expect(form.getByRole('alert')).toContainText('at least two points')
    for (const [x, y] of [[0.5, 0.65], [0.5, 0.45], [0.8, 0.8]] as const) await press(x, y)
    await expect(form.getByText('4 points')).toBeVisible()
    await form.getByRole('button', { name: 'Take back the last point' }).click()
    await expect(form.getByText('3 points')).toBeVisible()
    await form.getByLabel('Note').fill('Goods lift 2 m by 3 m')
    await form.getByRole('button', { name: 'Save load-in route' }).click()
    await expect(marked.getByRole('listitem')).toHaveCount(5)
    await expect(scene.locator('.venue-pin')).toHaveCount(5)
    // A turn isn't a tap: nothing is being marked, and nothing is added.
    await plan.getByRole('button', { name: 'At an angle' }).click()
    // The route starts at the door, and its name isn't under the door's.
    for (const pin of ['D1', 'L1']) await expect(scene.locator('.venue-pin', { hasText: pin })).toBeVisible()
    await shot(page, `${device}-2-marked`)

    // On a phone it's moved on the whole screen, where a tap still says where a mark goes (ADR 0331).
    if (device === 'phone') {
      const whole = plan.getByRole('dialog', { name: NAME })
      const p1 = plan.locator('.venue-pin', { hasText: 'P1' })
      const where = () => p1.evaluate((p) => p.style.transform)
      await scene.scrollIntoViewIfNeeded()
      const [top, still] = [await settledAt(page), await where()]
      await swipe(page, scene, [0.5, 0.8], [0.6, 0.2])
      expect(await settledAt(page)).toBeGreaterThan(top + 50)
      expect(await where()).toBe(still)
      await scene.tap({ position: { x: 100, y: 60 } })
      await expect(whole).toBeVisible()
      const at = await settledAt(page)
      const before = await where()
      await swipe(page, scene, [0.5, 0.5], [0.5, 0.7])
      expect(await where()).not.toBe(before)
      expect(await settledAt(page)).toBe(at)
      if (process.env.MARK_SHOTS) await page.screenshot({ path: `${process.env.MARK_SHOTS}/${device}-5-whole.png` })
      await whole.getByRole('button', { name: 'Close' }).click()
      await expect(whole).toHaveCount(0)

      await plan.getByRole('button', { name: 'Add a door' }).click()
      await plan.getByRole('button', { name: 'Open full screen' }).click()
      await expect(whole.getByText('Tap where it goes, then Close.')).toBeVisible()
      await press(0.5, 0.5)
      await whole.getByRole('button', { name: 'Close' }).click()
      await expect.poll(async () => Math.abs(Number((await right.inputValue()) || 99))).toBeLessThan(0.5)
      await plan.getByRole('form', { name: 'Add a door' }).getByRole('button', { name: 'Cancel' }).click()
    }

    // Changed: the exact place typed for R2 is still there.
    await marked.getByRole('button', { name: 'Change R2' }).click()
    form = plan.getByRole('form', { name: 'Change R2' })
    await expect(right).toHaveValue('-3.25')
    await expect(away).toHaveValue('-4')
    await form.getByRole('button', { name: 'Cancel' }).click()

    // Read with the plan closed and no signal.
    await page.getByRole('link', { name: new RegExp(`^(‹ )?${NAME}$`) }).click()
    await context.setOffline(true)
    await docs.getByRole('button', { name: 'Marked on it: 2 rigging points, 1 power supply, 1 door, 1 load-in route' }).click()
    await expect(docs.getByText('63 A three-phase')).toBeVisible()
    await expect(docs.getByText('3 m wide · 2.4 m high')).toBeVisible()
    await expect(docs.getByRole('button', { name: 'Change R1' })).toHaveCount(0)
    await shot(page, `${device}-3-closed`)
    await context.setOffline(false)

    // Another drawing of the hall takes its place: the marks stay, to be checked.
    await docs.getByRole('button', { name: `More for ${NAME}'s 3D plan` }).click()
    await docs.getByRole('menuitem', { name: 'Change' }).click()
    const change = docs.getByRole('form', { name: 'Change 3D plan' })
    await change.getByLabel('A new file').setInputFiles(file(hall(2_000)))
    // Opened before this device hears of the new file, it stays open as it does.
    let heard = 0
    await page.route('**/api/sync/pull**', async (r) => {
      await new Promise((done) => setTimeout(done, 1000))
      await r.continue().catch(() => null)
      heard++
    })
    await change.getByRole('button', { name: 'Save document' }).click()
    await expect(change).toHaveCount(0)
    await docs.getByRole('link', { name: `See ${NAME}'s 3D plan` }).click()
    await expect.poll(() => heard).toBeGreaterThan(0)
    await page.waitForTimeout(500)
    await expect(plan.getByText('The drawing has changed since these were marked.')).toBeVisible()
    await page.unroute('**/api/sync/pull**')
    await shot(page, `${device}-4-changed`)
    await plan.getByRole('button', { name: "They're all in the right place" }).click()
    await expect(plan.getByText('The drawing has changed since')).toHaveCount(0)

    await marked.getByRole('button', { name: 'Remove D1' }).click()
    await marked.getByRole('button', { name: 'Remove it' }).click()
    await expect(marked.getByRole('listitem')).toHaveCount(4)
    await page.getByRole('link', { name: new RegExp(`^(‹ )?${NAME}$`) }).click()
    await docs.getByRole('button', { name: `More for ${NAME}'s 3D plan` }).click()
    await docs.getByRole('menuitem', { name: 'Remove' }).click()
    await expect(docs.getByText('Its file is deleted too, and so is what\'s marked on it: 2 rigging points, 1 power supply, 1 load-in route.')).toBeVisible()
    await context.close()
  })
