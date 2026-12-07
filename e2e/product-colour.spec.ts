import { expect, test } from '@playwright/test'

/**
 * A product's own colour (ADR 0247), at phone size: New product moves a
 * colour typed in the name over to its own field; the product's page shows
 * the colour in its heading and as a fact; the same name in two colours is
 * two products, in one colour twice is not; and Colours in names moves a
 * colour out of a name once it's picked and confirmed.
 */

const phoneSize = { width: 390, height: 844 }
// Letters only and no colour words, so the tag can't read as a length or a colour.
const tag = () =>
  Math.random()
    .toString(36)
    .slice(2, 8)
    .toUpperCase()
    .replace(/\d/g, (d) => 'GHJKLNPQRS'[Number(d)]!)
const shots = process.env.E2E_SHOTS

test("a product's colour has its own field, is shown after the name, and is tidied out of names", async ({ browser }) => {
  const id = tag()
  const page = await (await browser.newContext({ viewport: phoneSize, deviceScaleFactor: shots ? 2 : 1 })).newPage()
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // Typed in the name, the colour is offered over to its own field.
  await page.getByRole('button', { name: 'New product' }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
  await form.getByLabel('Name', { exact: true }).fill(`Drape ${id} Black`)
  await expect(form.getByText('The name says black.')).toBeVisible()
  if (shots) await form.screenshot({ path: `${shots}/1-new-product-phone.png` })
  await form.getByRole('button', { name: 'Move Black to Colour' }).click()
  await expect(form.getByLabel('Name', { exact: true })).toHaveValue(`Drape ${id}`)
  await expect(form.getByLabel(/^Colour/)).toHaveValue('Black')
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `Drape ${id} Black` })).toBeVisible()
  await page.getByRole('tab', { name: 'Details' }).click()
  const details = page.getByRole('region', { name: 'Details' })
  await expect(details.locator('.colour-fact dd b')).toHaveText('Black')
  if (shots) await page.screenshot({ path: `${shots}/2-product-page-phone.png` })

  // The same name in white is another product; in black again it is not.
  await page.goto('/#stock')
  await page.getByRole('button', { name: 'New product' }).click()
  await form.getByLabel('Name', { exact: true }).fill(`Drape ${id}`)
  await form.getByLabel(/^Colour/).fill('black')
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByText(`There's already a product called Drape ${id} Black.`)).toBeVisible()
  await form.getByLabel(/^Colour/).fill('white')
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `Drape ${id} White` })).toBeVisible()

  // Both are listed with their colour, and found by it.
  await page.goto('/#stock')
  await page.getByRole('searchbox').first().fill(`drape ${id} white`)
  await expect(page.getByText(`Drape ${id} White`, { exact: true })).toBeVisible()
  await expect(page.getByText(`Drape ${id} Black`, { exact: true })).toHaveCount(0)

  // An old name with the colour in it: the page offers to move it, and so does Colours in names.
  await page.getByRole('searchbox').first().fill('')
  await page.getByRole('button', { name: 'New product' }).click()
  await form.getByLabel('Name', { exact: true }).fill(`Truss ${id} Silver`)
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `Truss ${id} Silver` })).toBeVisible()
  await page.getByRole('tab', { name: 'Details' }).click()
  await expect(details.getByRole('button', { name: 'Move Silver out of the name' })).toBeVisible()

  await page.goto('/#stock/colours')
  await expect(page.getByRole('heading', { level: 1, name: 'Colours in names' })).toBeVisible()
  const row = page.locator('.length-list li').filter({ hasText: `Truss ${id} Silver` })
  await expect(row.getByText(`Becomes Truss ${id}, in silver`)).toBeVisible()
  await expect(row.getByRole('checkbox')).toBeChecked()
  if (shots) await page.screenshot({ path: `${shots}/3-colours-in-names-phone.png`, fullPage: true })
  await page.getByRole('button', { name: /^Move \d+ colours?$/ }).click()
  await page.getByRole('button', { name: 'Move them' }).click()
  await expect(page.locator('p.added')).toContainText('Moved the colour out of')
  await expect(page.locator('.length-list li').filter({ hasText: `Truss ${id} Silver` })).toHaveCount(0)

  // It reads the same as before, now with the colour in its own field.
  await page.goto('/#stock')
  await page.getByRole('searchbox').first().fill(`truss ${id}`)
  await page.getByText(`Truss ${id} Silver`, { exact: true }).click()
  await page.getByRole('tab', { name: 'Details' }).click()
  await expect(details.locator('.colour-fact dd b')).toHaveText('Silver')
})
