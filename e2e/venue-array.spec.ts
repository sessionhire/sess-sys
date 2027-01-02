import { expect, test } from './test.js'

/**
 * A speaker that is a line array (ADR 0343), end to end: the quote's boxes are offered by the names the stock list gives
 * them, the form offers only what the maker allows, the array is drawn in the plan, and its weight lands on its rigging
 * point. Uses the made-up data (ADR 0019).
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
const mark = { planId: 'hall', kind: 'rigging', height: 9, source: 'the house plan', supply: '', width: null, high: null, note: '', drawing: 'hall' }
const product = { department: 'audio', category: 'Sound', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }
const line = { kind: 'kit', ref: null, group: 'Audio', days: 1, unitCents: 4500, vat: '23' }

for (const [colorScheme, width] of [['light', 1280], ['dark', 390]] as const)
  test(`the quote's line array boxes are placed as an array, set to what their maker allows, and weighed on their point (${colorScheme}, ${width} wide)`, async ({ browser, request }) => {
    // Proves: the quote's boxes are found by the stock list's own names and offered as one side of two; the form starts with them hung, sized and weighed; only the box's own angles are offered; more than may stand can't be stood; the list says how it's set; its weight is on its point; what's left of the quote is offered next; nothing runs off the side.
    const page = await (await browser.newContext({ viewport: { width, height: 900 }, colorScheme, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage()
    await page.addInitScript((theme) => localStorage.setItem('sh.theme', theme), colorScheme)
    const wrong: string[] = []
    page.on('pageerror', (e) => wrong.push(e.message))
    const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: { entity: string; id: string; data: Record<string, string> }[] }
    const venue = changes.findLast((c) => c.entity === 'venue' && c.data?.name === 'Northbank Conference Centre')!
    const q = new URLSearchParams({ client: 'e2e', owner: 'venue', ownerId: venue.id, kind: 'plan-3d', title: '3D plan', link: '', crew: '1' })
    const put = await request.post(`/api/attachments/hall/file?${q}`, { headers: { 'content-type': 'application/octet-stream' }, data: Buffer.from(JSON.stringify(HALL)) })
    expect(put.ok(), await put.text()).toBe(true)
    const id = `pa-${Date.now().toString(36)}`
    const day = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10)
    // As the stock list writes them, and a sub and a frame named for the family that are no part of an array.
    const kit: [string, string, number][] = [['j8', 'D&B J series J 8', 12], ['j12', 'D&B J series J12', 4], ['sub', 'D&B J-SUB', 6], ['frame', 'D&B J Flying frame', 2]]
    const made: [string, object][] = [
      ...kit.map(([key, name]): [string, object] => ['model.create', { ...product, id: `${id}-${key}`, name }]),
      ['project.create', { id, name: 'Summer stage', clientId: null, venueId: venue.id, status: 'confirmed', notes: '' }],
      ['phase.add', { id: `${id}-show`, projectId: id, name: 'Show', start: day, end: day, venueId: null, notes: '' }],
      ['quote.save', { id: `${id}-quote`, projectId: id, discountPct: 0, notes: '', lines: kit.map(([key, what, qty]) => ({ ...line, id: `${id}-l-${key}`, what, qty, modelId: `${id}-${key}` })) }],
      ['venueMark.save', { ...mark, id: 'r1', name: 'R1', points: [[15_000, 16_000]], loadKg: 500 }],
      ['venueMark.save', { ...mark, id: 'r2', name: 'R2', points: [[25_000, 16_000]], loadKg: 1000 }],
    ]
    const res = await request.post('/api/sync/push', { data: { clientId: id, mutations: made.map(([name, args], i) => ({ id: `${id}-${i}`, seq: i + 1, name, args, createdAt: new Date().toISOString() })) } })
    expect(((await res.json()) as { results: { status: string; reason?: { message: string } }[] }).results.map((r) => r.reason?.message ?? r.status)).toEqual(made.map(() => 'applied'))

    await page.goto(`/#jobs/${id}/pack`)
    await page.getByRole('region', { name: 'Documents' }).getByRole('link', { name: "See Northbank Conference Centre's 3D plan" }).click()
    const plan = page.getByRole('region', { name: '3D plan', exact: true })
    const laid = plan.getByRole('group', { name: "This job's layout" })
    const checks = page.getByRole('region', { name: 'Checks on this layout' })
    const shot = async (n: string) => {
      if (!process.env.SHOTS) return
      await page.waitForTimeout(600)
      await page.screenshot({ path: `${process.env.SHOTS}/array-${n}-${colorScheme}.png`, fullPage: true })
    }

    // The quote's boxes, a side at a time: half of them, J8 over J12, hung, with their size and weight worked out.
    await laid.getByRole('button', { name: "Place the quote's 12 J8 and 4 J12" }).click()
    const form = plan.getByRole('form', { name: 'Add a speaker' })
    await expect(form).toContainText("It starts as half of the quote's 12 J8 and 4 J12, as one side of a left and a right.")
    await expect(form.getByLabel('What it is')).toHaveValue('J')
    await expect(form.getByLabel('Boxes', { exact: true })).toHaveValue('8')
    await expect(form.getByLabel('Of them, J12 at the bottom')).toHaveValue('2')
    await expect(form.getByLabel('It hangs')).toBeChecked()
    await expect(form.getByLabel('Its weight, in kg')).toHaveValue('545')
    for (const words of [
      "Up to 10 hang at any angles. Past that, how many may hang and at what angles is for d&b's software to say.",
      'As it hangs it is 1.1 m wide, 2.88 m top to bottom and 0.57 m front to back. Its lowest point is 3.12 m off the floor.',
      '6 J8 and 2 J12 at 60 kg each and the J Flying frame at 65 kg come to 545 kg. Add the cable, and the motor if it hangs with it.',
    ])
      await expect(form).toContainText(words)
    // Sized by its boxes, so there is no size to type.
    await expect(form.getByLabel('How wide it is, in metres')).toHaveCount(0)
    // A joint sets to what the box has and nothing else: a J to whole degrees from 0 to 7.
    const joint = form.getByLabel('Joint 1 to 2, from the top')
    await expect(joint.locator('option')).toHaveText(['0°', '1°', '2°', '3°', '4°', '5°', '6°', '7°'])
    await expect(form.getByRole('group', { name: 'Angle at each joint, from the top' }).getByRole('combobox')).toHaveCount(7)
    await joint.selectOption('2')
    await form.getByLabel('Joint 7 to 8, from the top').selectOption('7')
    await form.getByLabel('Top box aims down by, in degrees').fill('3')
    // Its top stays where it was put while it curves, and the weight is still the sum.
    await expect(form.getByLabel('Top of the top box, off the floor, in metres')).toHaveValue('6')
    await form.getByLabel('Top of the top box, off the floor, in metres').fill('8')
    await expect(form).toContainText(/Its lowest point is 5\.\d+ m off the floor\./)
    // More than may stand in a stack can't be stood until some come out, and it says why.
    await expect(form.getByLabel('It hangs')).toBeDisabled()
    await expect(form).toContainText('To stand it on the ground instead, take some out first: up to 6 stand in a stack on the J Flying frame.')
    await form.getByLabel('Metres to the right, facing the stage').fill('-5')
    await form.getByLabel('Metres away from the stage').fill('-4')
    await form.getByRole('group', { name: 'Hangs from' }).getByLabel('R1').check()
    await shot('form')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await form.getByRole('button', { name: 'Save speaker', exact: true }).click()

    // The list says how it's set, to whoever lays it out; its weight is on the point it hangs from.
    for (const words of ['6 J8 and 2 J12', 'top box aims 3° down', 'angles from the top 2, 0, 0, 0, 0, 0, 7°', 'hung, top 8 m up, lowest point 5.', '545 kg', 'from R1']) await expect(laid).toContainText(words)
    // It's in the drawing with its name over it, which gives way to the rigging point's when the two would cover each other.
    await expect(plan.locator('.venue-pin', { hasText: 'Speaker' })).toHaveCount(1)
    await plan.getByRole('button', { name: 'At an angle' }).click()
    await expect(checks.getByText('R1 has more on it than it holds.')).toBeVisible()
    await expect(checks).toContainText('About 545 kg, 45 kg over the 500 kg it holds')
    await shot('laid')

    // What's left of the quote is the other side, offered whole.
    await laid.getByRole('button', { name: "Place the quote's other 6 J8 and 2 J12" }).click()
    await expect(form.getByLabel('Boxes', { exact: true })).toHaveValue('8')
    await expect(form).not.toContainText('It starts as half')
    // Six may stand: with two out it can be put down, on the floor, its bottom box set to what the frame has.
    await form.getByLabel('Boxes', { exact: true }).selectOption('6')
    await expect(form.getByLabel('Of them, J12 at the bottom')).toHaveValue('2')
    await expect(form.getByLabel('It hangs')).toBeEnabled()
    await form.getByLabel('It hangs').uncheck()
    await expect(form).toContainText('Up to 6 stand in a stack on the J Flying frame.')
    await expect(form.getByLabel('Boxes', { exact: true }).locator('option:not([disabled])')).toHaveCount(6)
    const aims = form.getByRole('group', { name: 'Bottom box aims' })
    await expect(aims.getByRole('button')).toHaveText(['3° down', 'Level', '3° up'])
    await expect(aims.getByRole('button', { name: 'Level' })).toHaveAttribute('aria-pressed', 'true')
    await aims.getByRole('button', { name: '3° up' }).click()
    await expect(aims.getByRole('button', { name: '3° up' })).toHaveAttribute('aria-pressed', 'true')
    await expect(form.getByLabel('Its weight, in kg')).toHaveValue('360')
    await expect(form).toContainText('4 J8 and 2 J12 at 60 kg each come to 360 kg. That is the boxes alone, without what they stand on.')
    await expect(form.getByLabel('Its bottom edge off the floor, in metres')).toHaveValue('0')
    await form.getByLabel('Name').fill('Stage right stack')
    await form.getByLabel('Metres to the right, facing the stage').fill('5')
    await form.getByLabel('Metres away from the stage').fill('-4')
    await shot('stack')
    await form.getByRole('button', { name: 'Save speaker', exact: true }).click()
    for (const words of ['Stage right stack', '4 J8 and 2 J12', 'bottom box aims 3° up', '360 kg']) await expect(laid).toContainText(words)
    // Two J8 of the quote's are still to place.
    await expect(laid.getByRole('button', { name: "Place the quote's other 2 J8" })).toBeVisible()

    // A family whose papers weren't read says so, and leaves the weight for whoever knows the frame's.
    await laid.getByRole('button', { name: 'Add a speaker' }).click()
    await expect(form.getByLabel('What it is')).toHaveValue('')
    await expect(form.getByLabel('How wide it is, in metres')).toHaveValue('0.6')
    await form.getByLabel('What it is').selectOption({ label: 'K2' })
    await expect(form.getByLabel('It hangs')).toBeChecked()
    await expect(form.getByLabel('Its weight, in kg')).toHaveValue('')
    for (const words of [
      "How many may hang, and at what angles, isn't known here: it is for L-Acoustics' software to say.",
      "8 K2 at 56 kg each come to 448 kg. The frame's weight isn't known here: add it, with the cable and the motor if it hangs with it.",
    ])
      await expect(form).toContainText(words)
    await expect(form.getByLabel('Joint 1 to 2, from the top').locator('option')).toHaveText(['0.25°', '1°', '2°', '3°', '4°', '5°', '7.5°', '10°'])
    await form.getByLabel('Metres to the right, facing the stage').fill('5')
    await form.getByLabel('Metres away from the stage').fill('-4')
    await form.getByRole('group', { name: 'Hangs from' }).getByLabel('R2').check()
    await shot('k2')
    await form.getByRole('button', { name: 'Save speaker', exact: true }).click()
    // With no weight typed its boxes still count, as the least it can be.
    await expect(checks).toContainText('At least 448 kg of the 1,000 kg it holds')
    await expect(checks).toContainText('is counted as its boxes alone, as no weight is given for it')
    await shot('all')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(wrong).toEqual([])
  })
