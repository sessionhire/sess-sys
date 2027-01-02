import { expect, test, type APIRequestContext } from './test.js'

/**
 * Stock changes from a list (ADR 0340), at phone size: a sheet chosen on
 * Admin › Data shows every change it would make and the row it can't, asks
 * once, makes them, and choosing it again finds them done.
 */

const tag = () => Array.from({ length: 6 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
const shots = process.env.E2E_SHOTS

async function push(request: APIRequestContext, mutations: { name: string; args: unknown }[]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `e2e-${tag()}`, mutations: mutations.map((m) => ({ id: `m-${tag()}-${tag()}`, createdAt: new Date().toISOString(), ...m })) },
  })
  for (const r of (await res.json()).results) expect(r.status, JSON.stringify(r)).toBe('applied')
}

test('a sheet of decisions shows every change, asks once and makes them', async ({ browser }) => {
  const id = tag()
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shots ? 2 : 1 })).newPage()
  const product = (key: string, name: string, over: Record<string, unknown> = {}) => ({
    name: 'model.create',
    args: {
      id: `${key}-${id}`,
      name: `${name} ${id}`,
      department: 'audio',
      category: '',
      tracking: 'bulk',
      isCase: false,
      valueCents: null,
      notes: '',
      ...over,
    },
  })
  await push(page.request, [
    { name: 'place.upsert', args: { id: `wh-${id}`, name: `Bay ${id}`, notes: '' } },
    product('keep', 'Helix'),
    product('dup', 'Helix typed twice'),
    { name: 'stock.set', args: { modelId: `dup-${id}`, placeId: `wh-${id}`, caseId: null, qty: 3 } },
    product('test', 'Test desk'),
    product('par', 'Par can'),
    product('clamp', 'Clamp', { tracking: 'serialised' }),
  ])
  // Each product's number, as its own page shows it: the sheet names both.
  const number: Record<string, string> = {}
  for (const key of ['keep', 'dup', 'test', 'par', 'clamp']) {
    await page.goto(`/#stock/product/${key}-${id}`)
    const code = page.getByText(/^\d{4}$/).first()
    await expect(code).toBeVisible()
    number[key] = (await code.textContent())!.trim()
  }
  const csv = [
    'Number,Product,Change,Into number,Into',
    `${number.dup},Helix typed twice ${id},Combine into,${number.keep},Helix ${id}`,
    `${number.test},Test desk ${id},Take out,,`,
    `${number.par},Par can ${id},Own label,,`,
    `${number.par},Par can ${id},Department,,Lighting`,
    `${number.clamp},Clamp ${id},Counted,,`,
    `${number.clamp},Another name ${id},Take out,,`,
  ].join('\n')
  const file = { name: 'stock-changes.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) }

  await page.goto('/#admin/data')
  const card = page.getByRole('region', { name: 'Stock changes from a list' })
  // Before any sheet is chosen the card says what one has to look like, and gives an empty one to fill in (audit of 1 January 2027).
  await expect(card).toContainText('Its columns are called Number, Product and Change, then Into number and Into.')
  await expect(card).toContainText('Change says one of Combine into, Take out, Own label, Counted or Department.')
  const empty = page.waitForEvent('download')
  await card.getByRole('button', { name: 'Download an empty sheet' }).click()
  expect((await empty).suggestedFilename()).toBe('stock-changes.csv')
  await card.getByLabel('Sheet of changes').setInputFiles(file)
  await expect(card.getByText(`Helix typed twice ${id}: becomes part of Helix ${id}`)).toBeVisible()
  await expect(card.getByText(`Test desk ${id}: comes out of the list`)).toBeVisible()
  await expect(card.getByText(`Par can ${id}: Audio → Lighting`)).toBeVisible()
  await expect(card.getByText(new RegExp(`Row 7, Another name ${id}: ${number.clamp} is Clamp ${id} here`))).toBeVisible()
  if (shots) await card.screenshot({ path: `${shots}/stock-changes.png` })

  await card.getByRole('button', { name: 'Make 5 changes' }).click()
  await expect(card.getByText("2 of them, the products combined or taken out, can't be undone here.", { exact: false })).toBeVisible()
  if (shots) await card.screenshot({ path: `${shots}/stock-changes-ask.png` })
  await card.getByRole('button', { name: 'Make them' }).click()
  await expect(card.getByRole('status')).toHaveText('Made 5 changes. Each is in the history.', { timeout: 15_000 })
  await expect(card.getByText('5 already as the list says')).toBeVisible()
  await expect(card.getByRole('button', { name: 'Nothing to change' })).toBeDisabled()

  // Its three came across to the one it's part of now, and the sheet chosen again has nothing left to do.
  await page.goto(`/#stock/product/keep-${id}`)
  await expect(page.getByText(`Helix typed twice ${id}`).first()).toBeVisible()
  await page.goto('/#admin/data')
  await card.getByLabel('Sheet of changes').setInputFiles(file)
  await expect(card.getByText('5 already as the list says')).toBeVisible()
  // The same rows copied out of a spreadsheet and pasted, which come split by tabs, are read as the file is.
  await card.getByRole('button', { name: 'Clear' }).click()
  await expect(card.getByText('5 already as the list says')).toHaveCount(0)
  await card.getByLabel('Or paste its rows, with the column names first').fill(csv.replace(/,/g, '\t'))
  await expect(card.getByText('5 already as the list says')).toBeVisible()
  await expect(card.getByText(/^Read from/)).toHaveCount(0)
})
