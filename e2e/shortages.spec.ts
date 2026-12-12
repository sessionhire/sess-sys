import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * Stock › Shortages (ADR 0280), the shortage forecast: what booked jobs need more of than we have, added up across the
 * jobs on the same days, with the day to order it by, grouped by when, and the weeks ahead drawn under each; what only
 * enquiries would make short apart; each job going to its Kit tab. Names carry this run's tag, as the test server is
 * shared. SHOTS=1 refreshes the blueprint's pictures.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `${process.env.SHOTS_DIR ?? 'docs/hub/img'}/${name}.png` } : undefined)
const phoneSize = { width: 390, height: 844 }
const deskSize = { width: 1280, height: 900 }

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `sf-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `sf-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test('the shortage forecast adds up the jobs on the same days and says when to order', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  const bulk = { department: 'lighting', category: 'Moving heads', tracking: 'bulk', isCase: false, notes: '', valueCents: null }
  const job = (key: string, name: string, status: string, start: number, end: number) =>
    [
      ['project.create', { id: `${key}-${id}`, name: `${name} ${id}`, clientId: null, venueId: null, status, notes: '', prepDays: 0, returnDays: 0 }],
      ['phase.add', { id: `${key}-show-${id}`, projectId: `${key}-${id}`, name: 'Show', start: day(start), end: day(end), venueId: null, notes: '' }],
    ] as [string, Record<string, unknown>][]
  const kit = (key: string, job: string, model: string, qty: number) =>
    ['kit.add', { id: `${key}-${id}`, projectId: `${job}-${id}`, phaseId: null, modelId: `${model}-${id}`, qty, subhireQty: 0, supplier: '', notes: '' }] as [
      string,
      Record<string, unknown>,
    ]
  await push(request, id, [
    ['place.upsert', { id: `bay-${id}`, name: `Bay ${id}`, notes: '' }],
    ['model.create', { id: `spiider-${id}`, name: `Robe Spiider ${id}`, ...bulk }],
    ['model.create', { id: `haze-${id}`, name: `Hazer ${id}`, ...bulk, category: 'Effects' }],
    ['model.create', { id: `tube-${id}`, name: `Astera tube ${id}`, ...bulk, category: 'LED' }],
    ['stock.set', { modelId: `spiider-${id}`, placeId: `bay-${id}`, caseId: null, qty: 12 }],
    ['stock.set', { modelId: `haze-${id}`, placeId: `bay-${id}`, caseId: null, qty: 2 }],
    ['stock.set', { modelId: `tube-${id}`, placeId: `bay-${id}`, caseId: null, qty: 16 }],
    // Two confirmed jobs share days in a few days' time: 8 and 8 Spiiders of 12, so 4 to hire in, to order now.
    ...job('gala', 'Gala', 'confirmed', 4, 5),
    ...job('kormac', 'Kormac', 'confirmed', 5, 6),
    kit('k1', 'gala', 'spiider', 8),
    kit('k2', 'kormac', 'spiider', 8),
    // A quote sent holds its kit too: three hazers of two, in five weeks, ordered later.
    ...job('fest', 'Festival', 'quoted', 40, 42),
    kit('k3', 'fest', 'haze', 3),
    // An enquiry would make the tubes short; only said apart.
    ...job('maybe', 'Maybe', 'enquiry', 20, 20),
    ...job('sure', 'Launch', 'confirmed', 20, 20),
    kit('k4', 'sure', 'tube', 12),
    kit('k5', 'maybe', 'tube', 8),
  ])

  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.goto('/#stock/shortages')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await expect(page.getByRole('heading', { level: 1, name: 'Shortages' })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Find a shortage' }).fill(id)
  const list = page.getByRole('region', { name: 'Kit to hire in' })
  const rows = list.locator('.shortage-row')
  await expect(rows).toHaveCount(3)
  // Order now first: the Spiiders, 4 short across both jobs.
  await expect(list.locator('.shortage-group').nth(0).locator('h3')).toContainText('Order now')
  await expect(rows.nth(0)).toContainText(`Robe Spiider ${id}`)
  await expect(rows.nth(0).locator('.shortage-head .pill')).toHaveText('Short 4')
  await expect(rows.nth(0)).toContainText('12 of our own fit to go out')
  await expect(rows.nth(0).locator('.week-strip .short')).not.toHaveCount(0)
  await expect(rows.nth(1)).toContainText(`Hazer ${id}`)
  await expect(rows.nth(1).locator('.shortage-head .pill')).toHaveText('Short 1')
  await expect(rows.nth(2)).toContainText(`Astera tube ${id}`)
  await expect(rows.nth(2).locator('.shortage-head .pill')).toHaveText('4 if they go ahead')
  await expect(list.locator('.shortage-group').nth(2).locator('h3')).toContainText('Only if enquiries go ahead')
  await page.screenshot(shot('shortages-phone'))

  // Each job on its short days goes to its Kit tab.
  await rows.nth(0).getByText('2 jobs on its short days').click()
  await page.screenshot(shot('shortages-jobs-phone'))
  await rows
    .nth(0)
    .getByRole('link', { name: `Gala ${id}` })
    .click()
  await expect(page).toHaveURL(new RegExp(`#jobs/gala-${id}/kit$`))

  const desk = await (await browser.newContext({ viewport: deskSize })).newPage()
  await desk.goto('/#stock/shortages')
  await expect(desk.locator('.conn')).toHaveText('Up to date')
  await desk.getByRole('searchbox', { name: 'Find a shortage' }).fill(id)
  await expect(desk.locator('.shortage-row')).toHaveCount(3)
  await desk.screenshot(shot('shortages-desk'))
})
