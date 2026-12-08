import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * Stock › Sub-hire (ADR 0256), the fourth step of sub-hire: every job's hire
 * from every supplier by where it's at, the soonest due first, what's late
 * said and counted on Stock's link, each going to the job's Kit tab; and,
 * for whoever sees money, what was agreed with each supplier. Names carry
 * this run's tag, as the test server is shared. SHOTS=1 refreshes the
 * blueprint's pictures.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `docs/hub/img/${name}.png` } : undefined)
const phoneSize = { width: 390, height: 844 }
const deskSize = { width: 1280, height: 900 }

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `sho-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `sho-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test('every sub-hire by where it is at, the late ones said, with what was agreed with each supplier', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const murt = `Murt Hire ${id}`
  const lightco = `Lightco ${id}`
  const spiider = `Robe Spiider ${id}`
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  const job = (key: string, name: string, start: number, end: number) =>
    [
      [
        'project.create',
        { id: `${key}-${id}`, name: `${name} ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '', prepDays: 0, returnDays: 0 },
      ],
      ['phase.add', { id: `${key}-show-${id}`, projectId: `${key}-${id}`, name: 'Show', start: day(start), end: day(end), venueId: null, notes: '' }],
    ] as [string, Record<string, unknown>][]
  await push(request, id, [
    [
      'model.create',
      { id: `spiider-${id}`, name: spiider, department: 'lighting', category: 'Moving heads', tracking: 'bulk', isCase: false, valueCents: null, notes: '' },
    ],
    ...job('kormac', 'Kormac', 1, 2),
    ...job('gala', 'Gala', 9, 10),
    ['kit.add', { id: `k1-${id}`, projectId: `kormac-${id}`, phaseId: null, modelId: `spiider-${id}`, qty: 8, subhireQty: 8, supplier: murt, notes: '' }],
    ['kit.add', { id: `k2-${id}`, projectId: `gala-${id}`, phaseId: null, modelId: `spiider-${id}`, qty: 4, subhireQty: 4, supplier: lightco, notes: '' }],
    // Kormac's from Murt is confirmed and was due in yesterday; Gala's from Lightco isn't ordered yet.
    [
      'subhireOrder.create',
      {
        id: `po-${id}`,
        projectId: `kormac-${id}`,
        supplier: murt,
        delivery: 'deliver',
        inDay: day(-1),
        backDay: day(3),
        lines: [{ modelId: `spiider-${id}`, qty: 8, cents: 64000 }],
        notes: '',
      },
    ],
    ['subhireOrder.update', { id: `po-${id}`, status: 'confirmed' }],
  ])

  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.goto('/#stock/subhire')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.getByRole('searchbox', { name: 'Find a sub-hire' }).fill(id)
  const list = page.getByRole('region', { name: 'Everything hired in' })
  const rows = list.getByRole('link')
  // Soonest due first: Murt's, due in yesterday, late; then Lightco's, to order for Gala.
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText(murt)
  await expect(rows.nth(0)).toContainText('Due in')
  await expect(rows.nth(0)).toContainText(', late')
  await expect(rows.nth(1)).toContainText(lightco)
  await expect(rows.nth(1)).toContainText('To order')
  await page.screenshot(shot('subhire-overview-phone'))
  await rows.nth(1).click()
  await expect(page).toHaveURL(new RegExp(`#jobs/gala-${id}/kit$`))

  const desk = await (await browser.newContext({ viewport: deskSize })).newPage()
  await desk.goto('/#stock/subhire')
  await expect(desk.locator('.conn')).toHaveText('Up to date')
  await desk.getByRole('searchbox', { name: 'Find a sub-hire' }).fill(id)
  const spend = desk.getByRole('region', { name: 'Spend with each supplier' })
  await expect(spend.getByRole('listitem').filter({ hasText: murt })).toContainText('€640')
  await desk.screenshot(shot('subhire-overview-desk'))
})
