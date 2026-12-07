import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

/**
 * Stock › Earnings (ADR 0249): what each product has earned from hire on the jobs that went ahead, beside what it would
 * cost to replace, in the order asked for; for whoever sees money.
 */

const phoneSize = { width: 390, height: 844 }

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `earnings-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `earnings-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

async function ready(page: Page, hash: string) {
  await page.goto(`/${hash}`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
}

test('Stock › Earnings lists what each product earned beside its value', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const day = new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10)
  const today = new Date().toISOString().slice(0, 10)
  const month = new Date(`${day}T12:00:00Z`).toLocaleDateString('en-IE', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  const bulk = { department: 'audio', category: 'Sound', tracking: 'bulk', isCase: false, notes: '' }
  const kit = (line: string, modelId: string, qty: number, days: number, unitCents: number) => ({ id: `${line}-${id}`, kind: 'kit', what: line, ref: null, group: 'Audio', qty, days, unitCents, vat: '23', modelId: `${modelId}-${id}` })
  await push(request, id, [
    ['place.upsert', { id: `bay-${id}`, name: `Bay ${id}`, notes: '' }],
    ['model.create', { id: `desk-${id}`, name: `Desk ${id}`, ...bulk, valueCents: 200_000 }],
    ['model.create', { id: `mic-${id}`, name: `Mic ${id}`, ...bulk, valueCents: null }],
    ['model.create', { id: `fog-${id}`, name: `Fog ${id}`, ...bulk, department: 'lighting', valueCents: 30_000 }],
    ['stock.set', { modelId: `desk-${id}`, placeId: `bay-${id}`, caseId: null, qty: 2 }],
    ['stock.set', { modelId: `fog-${id}`, placeId: `bay-${id}`, caseId: null, qty: 1 }],
    ['project.create', { id: `job-${id}`, name: `Gala ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `ph-${id}`, projectId: `job-${id}`, name: 'Show', start: day, end: day, venueId: null, notes: '' }],
    // Two desks for two days at €100 and five mics at €10, a tenth off the whole: €360 and €45.
    ['quote.save', { id: `q-${id}`, projectId: `job-${id}`, lines: [kit('desks', 'desk', 2, 2, 10_000), kit('mics', 'mic', 5, 1, 1_000)], discountPct: 10, notes: '' }],
    ['quote.sent', { id: `q-${id}`, on: today }],
    ['quote.answer', { id: `q-${id}`, answer: 'accepted', on: today }],
  ])

  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await ready(office, '#stock')
  await office.getByRole('navigation', { name: 'Stock pages' }).getByRole('link', { name: 'Earnings' }).click()
  await expect(office.getByRole('heading', { level: 1, name: 'Earnings' })).toBeVisible()
  const card = office.getByRole('region', { name: 'What each product has earned' })
  await expect(card).toContainText('earned from hire on')
  await expect(card).toContainText('before VAT and after discounts')

  // This run's three, most earned first: the desk, the mic, then the fog machine that has never been out.
  await card.getByLabel('Find a product').fill(id)
  const rows = card.locator('.job-list > li')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toContainText(`Desk ${id}`)
  await expect(rows.nth(0)).toContainText(`1 job · last out ${month} · €360 in the last 12 months`)
  await expect(rows.nth(0)).toContainText('€360')
  // €360 against two desks at €2,000 each.
  await expect(rows.nth(0)).toContainText('0.1 times its value')
  await expect(rows.nth(1)).toContainText(`Mic ${id}`)
  await expect(rows.nth(1)).toContainText('€45')
  await expect(rows.nth(1)).toContainText('No value set')
  await expect(rows.nth(2)).toContainText(`Fog ${id}`)
  await expect(rows.nth(2)).toContainText('Not on any job counted')
  await expect(rows.nth(2)).toContainText('€0')

  // What has earned least against its value comes first when asked, with what can't be compared last.
  await card.getByLabel('Sort').selectOption({ label: 'Earned least against its value' })
  await expect(rows.nth(0)).toContainText(`Fog ${id}`)
  await expect(rows.nth(2)).toContainText(`Mic ${id}`)
  // And what has never been out is a filter away.
  await card.getByRole('button', { name: 'Filter' }).click()
  await card.getByLabel('Last went out').selectOption('never')
  await expect(rows).toHaveCount(1)
  await expect(card).toContainText('1 of 3 products.')
  await card.getByRole('button', { name: 'Clear filters' }).click()
  await card.getByLabel('Sort').selectOption({ label: 'Earned most first' })
  await expect(rows).toHaveCount(3)

  // Nothing on it runs off a phone's edge.
  expect(await office.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  // A row opens the product.
  await rows.nth(0).getByRole('link').click()
  await expect(office).toHaveURL(new RegExp(`#stock/product/desk-${id}`))

  // With no signal it says so, rather than showing nothing earned.
  await office.route('**/api/earnings', (route) => route.abort())
  await ready(office, '#stock/earnings')
  await expect(office.getByRole('region', { name: 'What each product has earned' })).toContainText('Earnings are added up on the server, so they need signal.')
})
