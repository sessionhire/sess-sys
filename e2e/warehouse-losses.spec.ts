import { expect, test, type APIRequestContext, type Page } from './test.js'

/**
 * Losses in the warehouse (ADR 0301). A picker who can't find cables the stock list says are on the shelf says so on the pick
 * list, and they go on Repairs as missing, not on the job. A stock count that comes up short records the gap as missing, where
 * before it could only lower the record. Written off, they add to what the year has lost. To take the screens, run with
 * SHOTS=<folder>.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `${process.env.SHOTS}/${name}.png` } : undefined)
const pickRow = (page: Page, name: string) => page.locator('article.pick-row').filter({ has: page.locator('header b').getByText(name, { exact: true }) })

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `losses-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `wl-${id}-${i}-${name}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const results = (await res.json()).results as { status: string }[]
  expect(results.map((r) => r.status), JSON.stringify(results)).toEqual(mutations.map(() => 'applied'))
}

test("kit that can't be found picking, or is short at a count, is recorded missing and adds to the year's losses", async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const named = (name: string) => (process.env.SHOTS ? name : `${name} ${id}`)
  const [job, cable, stand, bay] = [named('Quay Sessions'), named('XLR 10 m'), named('Mic stand'), named('Bay C2')]
  const today = new Date(`${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })}T12:00:00Z`)
  const starts = new Date(today.getTime() + 86_400_000).toISOString().slice(0, 10)
  const now = new Date().toISOString()
  const product = (key: string, name: string) =>
    ['model.create', { id: `${key}-${id}`, name, department: 'audio', category: '', tracking: 'bulk', isCase: false, valueCents: 4500, notes: '' }] as [string, Record<string, unknown>]
  await push(request, id, [
    ['place.upsert', { id: `b-${id}`, name: bay, notes: '' }],
    product('c', cable),
    product('s', stand),
    ['stock.set', { modelId: `c-${id}`, placeId: `b-${id}`, caseId: null, qty: 20 }],
    ['stock.set', { modelId: `s-${id}`, placeId: `b-${id}`, caseId: null, qty: 10 }],
    ['project.create', { id: `j-${id}`, name: job, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `p-${id}`, projectId: `j-${id}`, name: 'Show', start: starts, end: starts, venueId: null, notes: '' }],
    ['kit.add', { id: `k-${id}`, projectId: `j-${id}`, phaseId: null, modelId: `c-${id}`, qty: 12, subhireQty: 0, supplier: '', notes: '' }],
    // The bay counted: seven stands where the record has ten.
    [
      'count.record',
      {
        id: `n-${id}`,
        placeId: `b-${id}`,
        caseId: null,
        startedAt: now,
        finishedAt: now,
        by: null,
        items: [],
        unknown: [],
        products: [{ modelId: `s-${id}`, recorded: 10, counted: 7, away: 0 }],
        summary: { expected: 0, found: 0, notFound: 0, elsewhere: 0, unexpected: 0, uncounted: 0, short: 1, over: 0 },
      },
    ],
  ])

  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  // Picking: nine of the twelve cables are on the shelf, three can't be found.
  await page.goto(`/#jobs/j-${id}/pick`)
  await expect(page.getByRole('status')).toHaveText('Up to date')
  const row = pickRow(page, cable)
  await row.getByLabel('How many to count out').fill('3')
  await row.getByRole('button', { name: /^Can't find them/ }).click()
  await expect(page.locator('.pick-said, .toast, [role="status"]').filter({ hasText: "can't be found" }).first()).toContainText(`3 × ${cable} can't be found. They're on Repairs, to be found or written off, and off what's free for jobs.`)
  await expect(row.locator('.lost-counted')).toHaveText('3 of these are reported missing, so fewer are on the shelf than it says.')
  await row.scrollIntoViewIfNeeded()
  await page.screenshot(shot('9-cant-find-phone'))
  // Not counted out, and not put on the job.
  await expect(row.locator('.count')).toHaveText('0 of 12 out')

  // The count that came up short: the gap is recorded missing, and the record stays until it's found or written off.
  await page.goto(`/#stock/count/n-${id}`)
  const counted = page.getByRole('region', { name: 'Counted kit' })
  await expect(counted.locator('.count-line p')).toHaveText('7 counted, 10 recorded: 3 short.')
  await page.screenshot(shot('10-count-short-phone'))
  await counted.getByRole('button', { name: 'Record 3 missing' }).click()
  await expect(counted.locator('.count-line .done')).toHaveText('3 recorded missing')
  await expect(counted.getByRole('button', { name: 'Set to 7' })).toHaveCount(0)

  // Both are on Repairs with why, and one written off adds to the year's losses.
  await page.goto('/#stock/repairs')
  const repairs = page.getByRole('region', { name: 'Repairs open' })
  await expect(repairs).toContainText(`Couldn't be found on the shelf, picking for ${job}.`)
  await expect(repairs).toContainText(`Short at the count of ${bay}.`)
  const lost = repairs.locator('.fault-list > li').filter({ hasText: `Short at the count of ${bay}.` }).first()
  await lost.getByRole('button', { name: 'Sort it out' }).click()
  await lost.getByRole('button', { name: 'Write off' }).click()
  await lost.getByRole('button', { name: 'Write it off' }).click()
  await expect(page.locator('.lost-year')).toContainText(/^Lost in \d{4}: \d+ pieces written off as missing, about €[\d,]+ to replace\.$/)
  await page.locator('.lost-year').scrollIntoViewIfNeeded()
  await page.screenshot(shot('11-lost-this-year-phone'))
})

test('a slip on Can’t find them or Missing is taken back with Undo, and what is reported already is not offered again', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const [going, ended, mic, cable, bay] = [`Pier Sessions ${id}`, `Mill Sessions ${id}`, `Vocal mic ${id}`, `Powercon 5 m ${id}`, `Bay D4 ${id}`]
  const today = new Date(`${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })}T12:00:00Z`)
  const day = (n: number) => new Date(today.getTime() + n * 86_400_000).toISOString().slice(0, 10)
  const product = (key: string, name: string) =>
    ['model.create', { id: `${key}-${id}`, name, department: 'audio', category: '', tracking: 'bulk', isCase: false, valueCents: 4500, notes: '' }] as [string, Record<string, unknown>]
  await push(request, `u-${id}`, [
    ['place.upsert', { id: `d-${id}`, name: bay, notes: '' }],
    product('m', mic),
    product('p', cable),
    ['stock.set', { modelId: `m-${id}`, placeId: `d-${id}`, caseId: null, qty: 8 }],
    ['stock.set', { modelId: `p-${id}`, placeId: `d-${id}`, caseId: null, qty: 20 }],
    ['project.create', { id: `g-${id}`, name: going, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `gp-${id}`, projectId: `g-${id}`, name: 'Show', start: day(1), end: day(1), venueId: null, notes: '' }],
    ['kit.add', { id: `gk-${id}`, projectId: `g-${id}`, phaseId: null, modelId: `m-${id}`, qty: 8, subhireQty: 0, supplier: '', notes: '' }],
    ['project.create', { id: `e-${id}`, name: ended, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `ep-${id}`, projectId: `e-${id}`, name: 'Show', start: day(-1), end: day(-1), venueId: null, notes: '' }],
    ['kit.add', { id: `ek-${id}`, projectId: `e-${id}`, phaseId: null, modelId: `p-${id}`, qty: 6, subhireQty: 0, supplier: '', notes: '' }],
    ['move.record', { id: `eo-${id}`, projectId: `e-${id}`, direction: 'out', assetId: null, modelId: `p-${id}`, qty: 6, at: `${day(-1)}T08:00:00Z` }],
  ])

  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  const said = page.getByRole('status', { name: 'Last scan' })

  // Picking. The quiet button isn't where a near miss for Count out lands: under it by twice the row's gap, and off to the far end.
  await page.goto(`/#jobs/g-${id}/pick`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const row = pickRow(page, mic)
  const cant = row.getByRole('button', { name: /^Can't find them/ })
  const [out, lost] = await Promise.all([row.getByRole('button', { name: 'Count out 8' }).boundingBox(), cant.boundingBox()])
  expect(lost!.y - (out!.y + out!.height), 'the gap under Count out').toBeGreaterThanOrEqual(16)
  expect(lost!.x, "Can't find them starts past the end of Count out").toBeGreaterThanOrEqual(out!.x + out!.width)
  expect(lost!.height).toBeGreaterThanOrEqual(44)

  // One press, with nothing typed, reports all eight: it says so with an Undo, and the eight aren't offered a second time.
  await cant.click()
  await expect(said).toContainText(`8 × ${mic} can't be found. They're on Repairs, to be found or written off, and off what's free for jobs.`)
  await expect(row.locator('.lost-counted')).toHaveText('8 of these are reported missing, so fewer are on the shelf than it says.')
  await expect(cant).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(said).toHaveText(`Undone: 8 × ${mic} aren't reported missing: back on what's free for jobs.`)
  await expect(row.locator('.lost-counted')).toHaveCount(0)
  await expect(cant).toBeVisible()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  // Nothing is left open on Repairs for it.
  await page.goto('/#stock/repairs')
  await expect(page.getByRole('heading', { level: 1, name: 'Repairs' })).toBeVisible()
  await expect(page.locator('.fault-list > li').filter({ hasText: mic })).toHaveCount(0)

  // Checking back: Missing on a counted line is taken back the same way, and the cables are out with the job again.
  await page.goto(`/#jobs/e-${id}/pick`)
  await expect(page.getByRole('heading', { name: 'Kit coming back' })).toBeVisible()
  const back = pickRow(page, cable)
  const before = await page.locator('.pick-total').textContent()
  await back.getByLabel('How many to count back').fill('2')
  await back.getByRole('button', { name: 'Missing' }).click()
  await expect(said).toContainText(`2 × ${cable} marked missing.`)
  await expect(page.locator('.pick-total')).not.toHaveText(before!)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(said).toHaveText(`Undone: 2 × ${cable} aren't missing: out with ${ended} again.`)
  await expect(page.locator('.pick-total')).toHaveText(before!)
})
