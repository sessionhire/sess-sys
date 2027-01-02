import { expect, test } from './test.js'

/** What a job's layout means (ADR 0338), end to end: read under the layout, put right by changing it, and looked at from a seat. Uses the made-up data (ADR 0019). */

const fresh = { data: { confirm: 'delete everything' } }
test.beforeEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
})
test.afterEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

const box = (x: number, y: number, w: number, d: number) => ({ points: [x, y, x + w, y, x + w, y + d, x, y + d], closed: true })
/** A hall 40 m by 24 m in millimetres, with its middle in the middle. */
const HALL = {
  format: 'letissier/venue',
  version: 1,
  venue: { id: 'hall', name: 'Hall', kind: 'plan', fileName: 'hall.dxf', metresPerUnit: 0.001, origin: [20_000, 12_000], zUp: false, layers: [{ name: 'WALLS', use: 'walls', height: 6 }] },
  plan: [{ name: 'WALLS', lines: [box(0, 0, 40_000, 24_000)] }],
}
const mark = { planId: 'hall', height: null, loadKg: null, source: '', supply: '', width: null, high: null, note: '', drawing: 'hall' }
const item = { planId: 'hall', up: 0, turn: 0, hung: false, weightKg: null, hangsFrom: [], cols: null, rows: null, lineId: null, note: '', drawing: 'hall' }

for (const [colorScheme, width] of [['light', 1280], ['dark', 390]] as const)
  test(`a layout says what lands on each point, how far cable goes, what won't fit and what the seats see (${colorScheme}, ${width} wide)`, async ({ browser, request }) => {
    // Proves: a point over its limit is said first and in words; a lighter truss clears it; cable, doors and sightlines are read under the layout; a seat's look is a look like the others; nothing runs off the side.
    const page = await (await browser.newContext({ viewport: { width, height: 900 }, colorScheme })).newPage()
    const wrong: string[] = []
    page.on('pageerror', (e) => wrong.push(e.message))
    const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: { entity: string; id: string; data: Record<string, string> }[] }
    const venue = changes.findLast((c) => c.entity === 'venue' && c.data?.name === 'Northbank Conference Centre')!
    const q = new URLSearchParams({ client: 'e2e', owner: 'venue', ownerId: venue.id, kind: 'plan-3d', title: '3D plan', link: '', crew: '1' })
    const put = await request.post(`/api/attachments/hall/file?${q}`, { headers: { 'content-type': 'application/octet-stream' }, data: Buffer.from(JSON.stringify(HALL)) })
    expect(put.ok(), await put.text()).toBe(true)
    const id = `gala-${Date.now().toString(36)}`
    const day = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10)
    const truss = { ...item, id: 'truss', projectId: id, kind: 'truss', name: 'Front truss', at: [20_000, 16_000], up: 5, width: 10, height: 0.29, depth: 0.29, hung: true, weightKg: 800, hangsFrom: ['r1', 'r2', 'r3'] }
    const made: [string, object][] = [
      ['project.create', { id, name: 'Winter gala', clientId: null, venueId: venue.id, status: 'confirmed', notes: '' }],
      ['phase.add', { id: `${id}-show`, projectId: id, name: 'Show', start: day, end: day, venueId: null, notes: '' }],
      ...[15_000, 20_000, 25_000].map((x, i): [string, object] => ['venueMark.save', { ...mark, id: `r${i + 1}`, kind: 'rigging', name: `R${i + 1}`, points: [[x, 16_000]], height: 5.5, loadKg: 400, source: 'the house plan' }]),
      ['venueMark.save', { ...mark, id: 'p1', kind: 'power', name: 'P1', points: [[1_000, 20_000]], supply: '63 A three-phase' }],
      ['venueMark.save', { ...mark, id: 'd1', kind: 'door', name: 'D1', points: [[39_500, 6_000]], width: 0.9, high: 2 }],
      ['layoutItem.save', truss],
      ['layoutItem.save', { ...item, id: 'screen', projectId: id, kind: 'screen', name: 'LED screen', at: [20_000, 18_000], up: 1, width: 6, height: 3, depth: 0.1 }],
      ['layoutItem.save', { ...item, id: 'delay', projectId: id, kind: 'speaker', name: 'Delay stack', at: [20_000, 12_000], width: 0.8, height: 2.6, depth: 1 }],
      ['layoutItem.save', { ...item, id: 'foh', projectId: id, kind: 'control', name: 'FOH', at: [20_000, 1_500], width: 3, height: 1.1, depth: 1.5 }],
      ['layoutItem.save', { ...item, id: 'seats', projectId: id, kind: 'seats', name: 'Seats', at: [20_000, 7_000], width: 14, height: 0.9, depth: 8 }],
    ]
    const res = await request.post('/api/sync/push', { data: { clientId: id, mutations: made.map(([name, args], i) => ({ id: `${id}-${i}`, seq: i + 1, name, args, createdAt: new Date().toISOString() })) } })
    expect(((await res.json()) as { results: { status: string }[] }).results.map((r) => r.status)).toEqual(made.map(() => 'applied'))

    await page.goto(`/#jobs/${id}/pack`)
    if (colorScheme === 'light') await page.getByRole('button', { name: 'Switch to light' }).click()
    const docs = page.getByRole('region', { name: 'Documents' })
    await docs.getByRole('link', { name: "See Northbank Conference Centre's 3D plan" }).click()
    const plan = page.getByRole('region', { name: '3D plan', exact: true })
    const checks = page.getByRole('region', { name: 'Checks on this layout' })
    await expect(checks.getByText('R2 has more on it than it holds.')).toBeVisible()
    for (const words of [
      'About 500 kg, 100 kg over the 400 kg it holds',
      'About 150 kg of the 400 kg it holds',
      'Holding Front truss · limit from the house plan',
      'Power to LED screen',
      'Signal to LED screen',
      'Only on its side: Delay stack.',
    ])
      await expect(checks).toContainText(words)
    // What the people in the room see is a card of its own, under what the building has to carry (audit of 1 January 2027).
    const seats = page.getByRole('region', { name: 'What the seats see and hear' })
    for (const words of ['Straight behind another head, the back row loses the bottom', 'Delay stack hides some of it from']) await expect(seats).toContainText(words)
    const shot = async (n: string, of = checks) => {
      if (!process.env.SHOTS) return
      await of.scrollIntoViewIfNeeded()
      await of.screenshot({ path: `${process.env.SHOTS}/checks-${n}-${colorScheme}.png` })
    }
    await shot('all')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)

    await seats.getByRole('button', { name: 'See it from the back row of Seats' }).click()
    for (const look of ['At an angle', 'From above', 'From the audience']) await expect(plan.getByRole('button', { name: look })).toHaveAttribute('aria-pressed', 'false')
    await expect(plan.locator('.venue-pin', { hasText: 'LED screen' })).toBeVisible()
    await shot('seat', plan.locator('.venue-3d-scene'))
    await plan.getByRole('button', { name: 'From above' }).click()
    await expect(plan.getByRole('button', { name: 'From above' })).toHaveAttribute('aria-pressed', 'true')

    await plan.getByRole('button', { name: 'Change Front truss' }).click()
    const change = plan.getByRole('form', { name: 'Change Front truss' })
    await change.getByLabel('Its weight, in kg').fill('600')
    await change.getByRole('button', { name: 'Save changes' }).click()
    await expect(checks).toContainText('About 375 kg of the 400 kg it holds')
    await expect(checks.getByText('more on it than it holds')).toBeHidden()

    // Over a tonne, typed with its comma as the app writes it: kept as that, so the point reads over (ADR 0354), where it
    // was kept as a kilo and a bit and the point read as fine.
    await plan.getByRole('button', { name: 'Change Front truss' }).click()
    await plan.getByRole('form', { name: 'Change Front truss' }).getByLabel('Its weight, in kg').fill('1,200')
    await plan.getByRole('form', { name: 'Change Front truss' }).getByRole('button', { name: 'Save changes' }).click()
    await expect(checks.getByText('R2 has more on it than it holds.')).toBeVisible()
    await expect(checks).toContainText('About 750 kg, 350 kg over the 400 kg it holds')
    expect(wrong).toEqual([])
  })

test("the quote's hung screen is never counted at its panels alone without saying so (ADR 0368)", async ({ browser, request }) => {
  // Proves: the weight box starts empty with the panels' weight beside it; left empty, or filled with no more than the
  // panels, the point reads "at least" with why and is never called fine; all that hangs typed in reads as any weight.
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: { entity: string; id: string; data: Record<string, string> }[] }
  const venue = changes.findLast((c) => c.entity === 'venue' && c.data?.name === 'Northbank Conference Centre')!
  const q = new URLSearchParams({ client: 'e2e', owner: 'venue', ownerId: venue.id, kind: 'plan-3d', title: '3D plan', link: '', crew: '1' })
  const put = await request.post(`/api/attachments/hall/file?${q}`, { headers: { 'content-type': 'application/octet-stream' }, data: Buffer.from(JSON.stringify(HALL)) })
  expect(put.ok(), await put.text()).toBe(true)
  const id = `wall-${Date.now().toString(36)}`
  const day = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10)
  // 84 panels at 8 kg are 672 kg, under two points 5 m apart that hold 350 kg each.
  const made: [string, object][] = [
    ['model.create', { id: `${id}-panel`, name: `Absen PL 3.9 ${id}`, tracking: 'bulk', isCase: false, valueCents: null, notes: '', department: 'video', category: 'Video equipment', weightKg: 8, panel: { widthMm: 500, heightMm: 500, pixelsW: 128, pixelsH: 128 } }],
    ['project.create', { id, name: 'Spring awards', clientId: null, venueId: venue.id, status: 'enquiry', notes: '' }],
    ['phase.add', { id: `${id}-show`, projectId: id, name: 'Show', start: day, end: day, venueId: null, notes: '' }],
    ...[17_500, 22_500].map((x, i): [string, object] => ['venueMark.save', { ...mark, id: `s${i + 1}`, kind: 'rigging', name: `S${i + 1}`, points: [[x, 16_000]], height: 8, loadKg: 350, source: 'the house plan' }]),
    [
      'quote.save',
      {
        id: `${id}-quote`,
        projectId: id,
        discountPct: 0,
        notes: '',
        lines: [
          { id: `${id}-screen`, kind: 'kit', what: 'LED screen 6 × 3.5 m, hung', ref: null, group: 'LED screen', qty: 1, days: 1, unitCents: 0, vat: '23', includes: '12 panels wide by 7 high', screen: { panel: `${id}-panel`, cols: 12, rows: 7, stands: 'hung' } },
          { id: `${id}-panels`, kind: 'kit', what: `Absen PL 3.9 ${id}`, ref: null, group: 'LED screen', qty: 84, days: 1, unitCents: 2000, vat: '23', modelId: `${id}-panel`, under: `${id}-screen` },
        ],
      },
    ],
  ]
  const res = await request.post('/api/sync/push', { data: { clientId: id, mutations: made.map(([name, args], i) => ({ id: `${id}-${i}`, seq: i + 1, name, args, createdAt: new Date().toISOString() })) } })
  expect(((await res.json()) as { results: { status: string; reason?: { message: string } }[] }).results.map((r) => r.reason?.message ?? r.status)).toEqual(made.map(() => 'applied'))

  await page.goto(`/#jobs/${id}/pack`)
  await page.getByRole('region', { name: 'Documents' }).getByRole('link', { name: "See Northbank Conference Centre's 3D plan" }).click()
  const plan = page.getByRole('region', { name: '3D plan', exact: true })
  await plan.getByRole('button', { name: "Place the quote's 6 by 3.5 m screen" }).click()
  const form = plan.getByRole('form', { name: 'Add a screen' })
  // Nothing is offered as the answer: the panels' figure is beside the box, with what to add and what an empty box means.
  await expect(form.getByLabel('Its weight, in kg')).toHaveValue('')
  await expect(form).toContainText('Its panels alone weigh 672 kg, from their product. Type all that hangs: panels, bars, truss and motors. Left empty, the rigging check counts the panels and says “at least”.')
  await form.getByLabel('Metres to the right, facing the stage').fill('0')
  await form.getByLabel('Metres away from the stage').fill('-4')
  await form.getByRole('checkbox', { name: /^S1/ }).check()
  await form.getByRole('checkbox', { name: /^S2/ }).check()
  await form.getByRole('button', { name: 'Save screen', exact: true }).click()

  const layout = plan.getByRole('group', { name: "This job's layout" })
  await expect(layout).toContainText('at least 672 kg, its panels alone')
  const checks = page.getByRole('region', { name: 'Checks on this layout' })
  await expect(checks).toContainText('At least 336 kg of the 350 kg it holds')
  await expect(checks).toContainText('LED screen is counted as its panels alone, with no bars, truss or motors')
  await expect(checks).not.toContainText('About 336 kg')

  // The panels' own figure typed in says the same, before it's saved and after.
  await plan.getByRole('button', { name: 'Change LED screen' }).click()
  const change = plan.getByRole('form', { name: 'Change LED screen' })
  await change.getByLabel('Its weight, in kg').fill('672')
  await expect(change).toContainText('That is no more than the panels, so the rigging check counts it as “at least”.')
  await change.getByRole('button', { name: 'Save changes' }).click()
  await expect(checks).toContainText('At least 336 kg of the 350 kg it holds')

  // With its 6 m of truss and its bars on, it is over, and is said as any weight is.
  await plan.getByRole('button', { name: 'Change LED screen' }).click()
  await plan.getByRole('form', { name: 'Change LED screen' }).getByLabel('Its weight, in kg').fill('740')
  await plan.getByRole('form', { name: 'Change LED screen' }).getByRole('button', { name: 'Save changes' }).click()
  await expect(checks).toContainText('About 370 kg, 20 kg over the 350 kg it holds')
  await expect(checks.getByText('have more on them than they hold.')).toBeVisible()
  await expect(layout).toContainText('740 kg')
  await expect(layout).not.toContainText('panels alone')
})
