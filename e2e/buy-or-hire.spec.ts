import { expect, test, type APIRequestContext } from './test.js'

/**
 * Stock › Buy or hire (ADR 0283): each product we hire in, how often and for how much, beside what buying our own would
 * cost, with plain advice and one press to the purchase list. Names carry this run's tag, as the test server is shared.
 * SHOTS=1 refreshes the blueprint's pictures.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `${process.env.SHOTS_DIR ?? 'docs/hub/img'}/${name}.png` } : undefined)

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `bh-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `bh-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test('what we keep hiring in is set beside buying our own, and goes on the purchase list in one press', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  const bulk = { department: 'lighting', category: 'Effects', tracking: 'bulk', isCase: false, notes: '' }
  const job = (key: string, start: number) =>
    [
      [
        'project.create',
        { id: `${key}-${id}`, name: `${key} ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '', prepDays: 0, returnDays: 0 },
      ],
      ['phase.add', { id: `${key}-p-${id}`, projectId: `${key}-${id}`, name: 'Show', start: day(start), end: day(start), venueId: null, notes: '' }],
    ] as [string, Record<string, unknown>][]
  await push(request, id, [
    ['model.create', { id: `blind-${id}`, name: `Audience blinder ${id}`, ...bulk, valueCents: 30_000 }],
    ['model.create', { id: `fan-${id}`, name: `Wind machine ${id}`, ...bulk, valueCents: 400_000 }],
    ['model.create', { id: `snow-${id}`, name: `Snow machine ${id}`, ...bulk, valueCents: 90_000 }],
    ...job('Gala', -60),
    ...job('Ball', -20),
    ['kit.add', { id: `k1-${id}`, projectId: `Gala-${id}`, phaseId: null, modelId: `blind-${id}`, qty: 4, subhireQty: 4, supplier: 'Lightco', notes: '' }],
    ['kit.add', { id: `k2-${id}`, projectId: `Ball-${id}`, phaseId: null, modelId: `blind-${id}`, qty: 4, subhireQty: 4, supplier: 'Lightco', notes: '' }],
    ['kit.add', { id: `k3-${id}`, projectId: `Ball-${id}`, phaseId: null, modelId: `fan-${id}`, qty: 1, subhireQty: 1, supplier: 'Lightco', notes: '' }],
    // Hired in with no order to a supplier and no quote: nothing says what it cost (ADR 0370).
    ['kit.add', { id: `k4-${id}`, projectId: `Ball-${id}`, phaseId: null, modelId: `snow-${id}`, qty: 2, subhireQty: 2, supplier: '', notes: '' }],
    // €600 a time for four blinders: two jobs pay for four of our own (€1,200) in a year.
    [
      'subhireOrder.create',
      {
        id: `po1-${id}`,
        projectId: `Gala-${id}`,
        supplier: 'Lightco',
        delivery: 'deliver',
        inDay: day(-61),
        backDay: day(-59),
        lines: [{ modelId: `blind-${id}`, qty: 4, cents: 60_000 }],
        notes: '',
      },
    ],
    [
      'subhireOrder.create',
      {
        id: `po2-${id}`,
        projectId: `Ball-${id}`,
        supplier: 'Lightco',
        delivery: 'deliver',
        inDay: day(-21),
        backDay: day(-19),
        lines: [
          { modelId: `blind-${id}`, qty: 4, cents: 60_000 },
          { modelId: `fan-${id}`, qty: 1, cents: 15_000 },
        ],
        notes: '',
      },
    ],
  ])

  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await page.goto('/#stock/buy-or-hire')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await expect(page.getByRole('heading', { level: 1, name: 'Buy or hire' })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Find a product' }).fill(id)
  const rows = page.locator('.buy-or-hire-row')
  await expect(rows).toHaveCount(3)
  const blinder = rows.filter({ hasText: `Audience blinder ${id}` })
  await expect(blinder.locator('.pill')).toHaveText('Worth buying')
  await expect(blinder).toContainText('Hired in for 2 jobs in the last 12 months, up to 4 at once.')
  await expect(blinder).toContainText('€1,200 paid to suppliers for it in the last 12 months.')
  await expect(blinder).toContainText('4 to buy would cost €1,200, paid back in about 12 months.')
  const fan = rows.filter({ hasText: `Wind machine ${id}` })
  await expect(fan.locator('.pill')).toHaveText('Keep hiring in')
  // A hire nobody has priced is said, not passed over as though it cost nothing.
  const snow = rows.filter({ hasText: `Snow machine ${id}` })
  await expect(snow).toContainText('Hired in for 1 job in the last 12 months, up to 2 at once.')
  await expect(snow).toContainText("1 hire has no price agreed yet, and no quote charged for it, so what hiring it in cost isn't known.")
  await expect(snow.locator('.pill')).toHaveText('Keep hiring in')
  await page.screenshot(shot('buy-or-hire-phone'))

  await blinder.getByRole('button', { name: 'Ask to buy 4' }).click()
  await expect(blinder.getByRole('link', { name: 'On the purchase list' })).toBeVisible()
  await blinder.getByRole('link', { name: 'On the purchase list' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `Audience blinder ${id}` })).toBeVisible()
  await expect(page.getByText('4, from Buy or hire: hired in for 2 jobs in the last 12 months, up to 4 at once')).toBeVisible()
})
