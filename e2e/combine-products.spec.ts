import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * Combining products typed in twice (ADR 0231), at phone size: Admin › Data
 * offers two names for one product with the most-used one picked to keep,
 * asks before combining, and says what became of them; "Not the same" takes
 * a pair off the list for good; both are shown side by side, a pick for each
 * detail that differs, and the one picked is kept; and a product's page combines it with any
 * other, picked by name, and the old product's page then points to the kept one.
 */

const phoneSize = { width: 390, height: 844 }
// Letters only: a number in a name is part of the model it names, so a tag of letters keeps each run's pair a pair.
const tag = () => Array.from({ length: 6 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
const shots = process.env.E2E_SHOTS

async function push(request: APIRequestContext, mutations: { name: string; args: unknown }[]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `e2e-${tag()}`, mutations: mutations.map((m) => ({ id: `m-${tag()}-${tag()}`, createdAt: new Date().toISOString(), ...m })) },
  })
  for (const r of (await res.json()).results) expect(r.status, JSON.stringify(r)).toBe('applied')
}
const product = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  name: 'model.create',
  args: { id, name, department: 'audio', category: 'DJ', tracking: 'bulk', isCase: false, valueCents: null, notes: '', ...over },
})

test('products typed in twice are offered, combined into the one kept, or said not to be the same', async ({ browser }) => {
  const id = tag()
  const page = await (await browser.newContext({ viewport: phoneSize, deviceScaleFactor: shots ? 2 : 1 })).newPage()
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await push(page.request, [
    { name: 'place.upsert', args: { id: `wh-${id}`, name: `Bay ${id}`, notes: '' } },
    product(`a-${id}`, `Pioneer RMX 1000 ${id}`, { category: 'DJ mixers', valueCents: 120000, weightKg: 4.2 }),
    product(`b-${id}`, `PIONEER RMX1000 ${id}`, { valueCents: 90000 }),
    { name: 'price.product', args: { modelId: `a-${id}`, dayCents: 4500 } },
    { name: 'price.product', args: { modelId: `b-${id}`, dayCents: 4000 } },
    { name: 'stock.set', args: { modelId: `b-${id}`, placeId: `wh-${id}`, caseId: null, qty: 3 } },
    { name: 'stock.set', args: { modelId: `a-${id}`, placeId: `wh-${id}`, caseId: null, qty: 1 } },
    product(`c-${id}`, `Shure SM58 ${id}`),
    product(`d-${id}`, `Shure Axient SM58 H/H ${id}`),
  ])

  await page.goto('/#admin/data')
  const card = page.getByRole('region', { name: 'Products that might be the same' })
  const pair = card.locator('.pair').filter({ hasText: `Pioneer RMX 1000 ${id}` })
  // The one with more counted starts picked to keep, by the Default Effect.
  await expect(pair.getByRole('radio', { name: new RegExp(`^PIONEER RMX1000 ${id}`) })).toBeChecked()
  // Each detail that differs is a pick between the two, starting at the kept one's own, else the other's.
  const value = pair.getByRole('radiogroup', { name: 'Value of one' })
  await expect(value.getByRole('radio', { name: /€900\.00/ })).toBeChecked()
  await expect(pair.getByRole('radiogroup', { name: 'Category' }).getByRole('radio', { name: /DJ mixers/ })).not.toBeChecked()
  await expect(pair.getByRole('radiogroup', { name: 'Weight' }).getByRole('radio', { name: /4\.2 kg/ })).toBeChecked()
  await pair.getByRole('radiogroup', { name: 'Category' }).getByRole('radio', { name: /DJ mixers/ }).check()
  await pair.getByRole('radiogroup', { name: 'Price a day' }).getByRole('radio', { name: /€45\.00/ }).check()
  if (shots) await pair.screenshot({ path: `${shots}/pick-details-phone.png` })
  await pair.getByRole('button', { name: 'Combine them' }).click()
  await expect(pair.getByText(`Make Pioneer RMX 1000 ${id} part of PIONEER RMX1000 ${id}, as one product?`)).toBeVisible()
  if (shots) await page.screenshot({ path: `${shots}/same-products-confirm-phone.png` })
  await pair.getByRole('button', { name: 'Combine them' }).click()
  await expect(card.getByText(`Pioneer RMX 1000 ${id} is now part of PIONEER RMX1000 ${id}.`)).toBeVisible()

  // A pair that only looks alike is taken off the list for good.
  const mics = card.locator('.pair').filter({ hasText: `Shure Axient SM58 H/H ${id}` })
  await mics.getByRole('button', { name: 'Not the same' }).click()
  await expect(mics).toHaveCount(0)

  // The kept product has both counts, and goes by the other's name too.
  await page.goto(`/#stock/product/b-${id}/details`)
  const details = page.getByRole('region', { name: 'Details' })
  await expect(details.getByText(`Pioneer RMX 1000 ${id}`)).toBeVisible()
  // The details picked are the kept one's: the other's category and price, its own value.
  await expect(details.getByText('DJ mixers')).toBeVisible()
  await expect(details.getByText('€900')).toBeVisible()
  await page.goto(`/#stock/product/b-${id}/items`)
  await expect(page.getByText('4 counted').first()).toBeVisible()
  // The old product's page says where it went.
  await page.goto(`/#stock/product/a-${id}`)
  await expect(page.getByText(`Pioneer RMX 1000 ${id} is now part of PIONEER RMX1000 ${id}, with everything it had.`)).toBeVisible()

  // From a product's page, with any other picked by name.
  await push(page.request, [product(`e-${id}`, `Drive Rack ${id}`), product(`f-${id}`, `Session Hire Drive Rack ${id}`)])
  await page.goto(`/#stock/product/e-${id}/details`)
  await details.getByRole('button', { name: 'More', exact: true }).click()
  await details.getByRole('menuitem', { name: 'Combine with…' }).click()
  await details.getByLabel('The same product as').fill(`Session Hire Drive Rack ${id}`)
  await page.getByRole('option', { name: new RegExp(`Session Hire Drive Rack ${id}`) }).click()
  await details.getByRole('radio', { name: new RegExp(`^Session Hire Drive Rack ${id}`) }).check()
  await expect(details.getByText('Nothing else differs.')).toBeVisible()
  if (shots) await details.screenshot({ path: `${shots}/combine-with-phone.png` })
  await details.getByRole('button', { name: 'Combine them' }).click()
  await details.getByRole('button', { name: 'Combine them' }).click()
  // It lands on the kept product.
  await expect(page.getByRole('heading', { level: 1, name: `Session Hire Drive Rack ${id}` })).toBeVisible()
})

test('a product with no colour combines with the same one in a colour, the colour picked like any detail (Colly, 9 December 2026)', async ({ browser }) => {
  const id = tag()
  const page = await (await browser.newContext({ viewport: phoneSize, deviceScaleFactor: shots ? 2 : 1, colorScheme: 'dark' })).newPage()
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await push(page.request, [
    product(`p-${id}`, `Projector ${id}`, { category: 'Projectors', colour: 'Black', weightKg: 23.3, powerW: 1750, patMonths: 12 }),
    product(`q-${id}`, `Panasonic Projector ${id}`, { category: 'Projectors' }),
  ])
  await page.goto(`/#stock/product/p-${id}/details`)
  const details = page.getByRole('region', { name: 'Details' })
  await details.getByRole('button', { name: 'More', exact: true }).click()
  await details.getByRole('menuitem', { name: 'Combine with…' }).click()
  await details.getByLabel('The same product as').fill(`Panasonic Projector ${id}`)
  await page.getByRole('option', { name: new RegExp(`Panasonic Projector ${id}`) }).click()
  // The colour is a detail to pick, starting at the one that has it.
  await expect(details.getByRole('radio', { name: `Colour: Black, from Projector ${id} Black` })).toBeChecked()
  await details.getByRole('radio', { name: new RegExp(`^Panasonic Projector ${id}`) }).check()
  await expect(details.getByRole('radio', { name: `Colour: Black, from Projector ${id} Black` })).toBeChecked()
  if (shots) await details.locator('.combine-with').screenshot({ path: `${shots}/colour-pick-phone.png` })
  await details.getByRole('button', { name: 'Combine them' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await details.getByRole('button', { name: 'Combine them' }).click()
  // It lands on the kept product, now black.
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(`Panasonic Projector ${id}`) })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Black')

  // Two real colours still stay apart, and what says so stands clear of the button.
  await push(page.request, [product(`r-${id}`, `Drape ${id}`, { colour: 'Black' }), product(`s-${id}`, `Drape White ${id}`, { colour: 'White' })])
  await page.goto(`/#stock/product/r-${id}/details`)
  await details.getByRole('button', { name: 'More', exact: true }).click()
  await details.getByRole('menuitem', { name: 'Combine with…' }).click()
  await details.getByLabel('The same product as').fill(`Drape White ${id}`)
  await page.getByRole('option', { name: new RegExp(`Drape White ${id}`) }).click()
  await details.getByRole('button', { name: 'Combine them' }).click()
  const alert = details.getByRole('alert')
  await expect(alert).toContainText('Different colours stay apart')
  const gap = await page.evaluate(() => {
    const a = document.querySelector('.combine-with .alert')!.getBoundingClientRect()
    const b = document.querySelector('.combine-with .actions')!.getBoundingClientRect()
    return b.top - a.bottom
  })
  expect(gap).toBeGreaterThanOrEqual(8)
  if (shots) await details.locator('.combine-with').screenshot({ path: `${shots}/colours-apart-phone.png` })
})
