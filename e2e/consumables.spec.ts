import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * Consumables (ADR 0285): a job over, its tape gone out and only some back, settles the rest as used in one press, and
 * Stock › Consumables shows it running low with one press to the purchase list. Names carry this run's tag, as the test
 * server is shared. SHOTS=1 refreshes the blueprint's pictures.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `${process.env.SHOTS_DIR ?? 'docs/hub/img'}/${name}.png` } : undefined)

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `cs-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `cs-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test('what a job used comes off the stock in one press, and what runs low goes on the purchase list', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })
  const day = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
  const at = new Date(Date.now() - 3 * 86_400_000).toISOString()
  await push(request, id, [
    ['place.upsert', { id: `shelf-${id}`, name: `Shelf ${id}`, notes: '' }],
    [
      'model.create',
      {
        id: `tape-${id}`,
        name: `Gaffer tape ${id}`,
        department: 'other',
        category: 'Consumables',
        tracking: 'bulk',
        isCase: false,
        valueCents: 1200,
        notes: '',
      },
    ],
    ['stock.set', { modelId: `tape-${id}`, placeId: `shelf-${id}`, caseId: null, qty: 20 }],
    ['consumable.set', { modelId: `tape-${id}`, used: true, reorderAt: 15 }],
    ['project.create', { id: `j-${id}`, name: `Harbour Lights ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `p-${id}`, projectId: `j-${id}`, name: 'Show', start: day(-3), end: day(-2), venueId: null, notes: '' }],
    ['kit.add', { id: `k-${id}`, projectId: `j-${id}`, phaseId: null, modelId: `tape-${id}`, qty: 8, subhireQty: 0, supplier: '', notes: '' }],
    ['move.record', { id: `out-${id}`, projectId: `j-${id}`, direction: 'out', assetId: null, modelId: `tape-${id}`, qty: 8, at }],
    ['move.record', { id: `in-${id}`, projectId: `j-${id}`, direction: 'in', assetId: null, modelId: `tape-${id}`, qty: 2, at: new Date().toISOString() }],
  ])

  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await page.goto(`/#jobs/j-${id}/kit`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const card = page.getByRole('region', { name: 'Used up on this job' })
  const tape = card.locator('.used-up-row').filter({ hasText: `Gaffer tape ${id}` })
  await expect(tape).toContainText('8 went out, 2 back')
  await expect(tape.getByLabel('Used')).toHaveValue('6')
  await page.screenshot(shot('consumables-job-phone'))
  await tape.getByRole('button', { name: 'Settle 6 used' }).click()
  await expect(tape.getByRole('status')).toHaveText('6 settled as used.')
  await expect(tape).toContainText('8 went out, 2 back, 6 used')

  // 20 on the shelf, 6 used: 14 left, at or below 15.
  await page.goto('/#stock/consumables')
  await page.getByRole('searchbox', { name: 'Find a product' }).fill(id)
  const row = page.locator('.consumable-row').filter({ hasText: `Gaffer tape ${id}` })
  await expect(row.locator('.pill')).toHaveText('Running low')
  await expect(row).toContainText('14 in stock · 6 used in the last 90 days · order more at 15')
  await page.screenshot(shot('consumables-phone'))
  await row.getByRole('button', { name: /^Ask to buy/ }).click()
  await expect(row.getByRole('link', { name: 'On the purchase list' })).toBeVisible()
})
