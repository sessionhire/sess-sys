import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

/**
 * Function tests end to end (ADR 0243), at phone size: a desk product is set to need a function test every 6 months, with
 * two items. One fails its function test on its page, with a note: it can't go out, and no certificate is asked for. The
 * other passes on the Testing page, by scanning with Function test chosen. The test server is shared with the other
 * browser tests, so names are this run's own and numbers are read off the screen.
 *
 * And after every job (ADR 0244): a moving light set to need one after every job, scanned out and back, can't go out
 * again until it passes, and its page says which job it came back from.
 */

async function push(request: APIRequestContext, clientId: string, mutations: [string, Record<string, unknown>][]) {
  const createdAt = new Date().toISOString()
  const res = await request.post('/api/sync/push', { data: { clientId, mutations: mutations.map(([name, args], i) => ({ id: `${clientId}-${Date.now()}-${i}`, name, args, createdAt })) } })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

const phoneSize = { width: 390, height: 844 }
const tag = () => Math.random().toString(36).slice(2, 8)
const part = (page: Page, heading: string) => page.locator('form').filter({ has: page.getByRole('heading', { name: heading, exact: true }) })
const date = /\d{1,2} \w{3,4} \d{4}/.source
/** Screenshots for the pull request, when a folder is given. */
const shot = (name: string) => (process.env.SHOTS_DIR ? { path: `${process.env.SHOTS_DIR}/${name}.png` } : undefined)

test('a function test falls due as its product says, and kit that fails one can’t go out', async ({ browser }) => {
  const id = tag()
  const desk = `Allen & Heath SQ-5 ${id}`
  const context = await browser.newContext({ viewport: phoneSize })
  const page = await context.newPage()
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')

  await page.getByRole('button', { name: 'New product' }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
  await form.getByLabel('Name').fill(desk)
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByRole('heading', { level: 1, name: desk })).toBeVisible()
  const add = part(page, 'Add an item')
  const desks: string[] = []
  for (let i = 0; i < 2; i++) {
    await add.getByLabel("Where it's kept").fill(`Bay F ${id}`)
    await add.getByRole('button', { name: 'Add item' }).click()
    if (i === 0) await page.getByRole('button', { name: 'Make the place' }).click()
    if (desks.length) await expect(add.locator('.added')).not.toHaveText(`Added ${desks.at(-1)}.`)
    await expect(add.locator('.added')).toHaveText(/^Added (?:SH-\d{6}|\d{4}-\d{3})\.$/, { timeout: 20_000 })
    desks.push((await add.locator('.added').textContent())!.slice(6, -1))
  }

  // It needs a function test every 6 months.
  await page.getByRole('tab', { name: /^Details/ }).click()
  await page.getByRole('button', { name: 'Change details' }).click()
  await page.getByLabel('Function test every, in months').fill('6')
  await page.screenshot({ ...shot('1-product-months'), fullPage: false })
  await page.getByRole('button', { name: 'Save product' }).click()
  await expect(page.locator('.facts')).toContainText('TestingFunction test every 6 months')

  // The first fails, with what's wrong.
  await page.getByRole('tab', { name: /^Items/ }).click()
  await page.getByRole('link', { name: desks[0] }).click()
  await page.getByRole('tab', { name: 'Tests and certificates' }).click()
  const card = page.getByRole('region', { name: 'Inspections' })
  await expect(card.locator('.due')).toContainText('Function test not recorded yet')
  await card.getByRole('button', { name: 'Record a test' }).click()
  const record = page.getByRole('form', { name: `Record a test of ${desks[0]}` })
  await record.getByLabel('By', { exact: true }).fill('Aoife')
  await record.getByRole('radio', { name: 'Failed' }).check()
  await expect(record.getByLabel('Note')).toHaveAttribute('placeholder', 'e.g. Left channel crackles')
  await record.getByLabel('Note').fill('Fader 3 dead')
  await record.getByRole('button', { name: 'Record function test: failed' }).click()
  await expect(record).toHaveCount(0)
  await expect(card.locator('.due')).toHaveText(new RegExp(`^Function test failed on ${date}Can't go out until it passes\\.$`))
  await expect(card.locator('.inspection')).toContainText('Function test: failed')
  await expect(card.locator('.inspection')).toContainText('Aoife · Fader 3 dead')
  // Our own check: no certificate to add.
  await expect(card.getByRole('button', { name: /Add the certificate/ })).toHaveCount(0)
  await page.screenshot({ ...shot('2-item-failed'), fullPage: false })

  // The other passes on the Testing page.
  await page.goto('/#stock/testing')
  await expect(page.getByRole('heading', { level: 2, name: 'Test a batch' })).toBeVisible()
  await page.getByRole('group', { name: 'Which test' }).getByRole('button', { name: 'Function test' }).click()
  await page.getByRole('textbox', { name: "Who's testing" }).fill('Aoife')
  await page.getByLabel('Number or serial').fill(desks[1]!)
  await page.getByLabel('Number or serial').press('Enter')
  const said = page.getByRole('status', { name: 'Last scan' })
  await expect(said).toHaveText(new RegExp(`^${desks[1]} ${desk}: passed, next due ${date}\\.$`), { timeout: 8000 })
  await page.screenshot({ ...shot('3-testing-page'), fullPage: false })
  // No round certificate offered for a function test.
  await expect(page.getByText(/Add the .* for/)).toHaveCount(0)
  await context.close()
})

test('kit set to need a function test after every job waits for one once it’s back', async ({ browser, request }) => {
  const id = tag()
  const light = `Robe MegaPointe ${id}`
  const ids = { model: `mega-${id}`, item: `mega-1-${id}`, job: `job-${id}`, show: `show-${id}` }
  const day = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10)
  await push(request, `after-${id}`, [
    ['model.create', { id: ids.model, name: light, department: 'lighting', category: '', tracking: 'serialised', isCase: false, valueCents: null, notes: '' }],
    ['asset.add', { id: ids.item, modelId: ids.model, number: null, serial: '', placeId: null, caseId: null, notes: '', fromCount: false }],
    ['project.create', { id: ids.job, name: `Electric Picnic ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: ids.show, projectId: ids.job, name: 'Show', start: day, end: day, venueId: null, notes: '' }],
  ])
  const context = await browser.newContext({ viewport: phoneSize })
  const page = await context.newPage()
  await page.goto(`/#stock/product/${ids.model}`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.getByRole('tab', { name: /^Details/ }).click()
  await page.getByRole('button', { name: 'Change details' }).click()
  await page.getByRole('checkbox', { name: /Function test after every job/ }).check()
  await page.screenshot({ ...shot('4-after-every-job-tick'), fullPage: false })
  await page.getByRole('button', { name: 'Save product' }).click()
  await expect(page.locator('.facts')).toContainText('TestingFunction test after every job')
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // Out to the job and back.
  // Both after the tick was saved, and before the pass below.
  const saved = Date.now()
  const at = (ms: number) => new Date(saved + ms).toISOString()
  await push(request, `scan-${id}`, [
    ['move.record', { id: `out-${id}`, projectId: ids.job, direction: 'out', assetId: ids.item, modelId: ids.model, qty: 1, at: at(1) }],
    ['move.record', { id: `in-${id}`, projectId: ids.job, direction: 'in', assetId: ids.item, modelId: ids.model, qty: 1, at: at(2) }],
  ])
  await page.goto(`/#stock/item/${ids.item}`)
  await page.getByRole('tab', { name: 'Tests and certificates' }).click()
  const card = page.getByRole('region', { name: 'Inspections' })
  await expect(card.locator('.due')).toHaveText(
    new RegExp(`^Function test needed since it came back on ${date}Back from Electric Picnic ${id}: it can't go out again until it passes\\.$`),
  )
  await expect(page.locator('.facts')).toContainText(/TestingFunction test needed since it came back on .*: it can't go out until it passes/)
  await page.screenshot({ ...shot('5-back-from-a-job'), fullPage: false })

  // A pass, and it's free to go.
  await card.getByRole('button', { name: 'Record a test' }).click()
  const record = page.getByRole('form', { name: /^Record a test of / })
  await record.getByLabel('By', { exact: true }).fill('Aoife')
  await record.getByRole('radio', { name: 'Passed' }).check()
  await record.getByRole('button', { name: 'Record function test: passed' }).click()
  await expect(card.locator('.due')).toHaveText(new RegExp(`^Function test passed on ${date}After every job; last passed ${date}\\.$`))
  await context.close()
})
