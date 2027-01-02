import { expect, test } from './test.js'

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

test('another colour of a product is made from its page, and each says the other is there', async ({ browser }) => {
  const id = tag()
  const page = await (await browser.newContext({ viewport: phoneSize, deviceScaleFactor: shots ? 2 : 1 })).newPage()
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // A product with no colour of its own: making another asks what this one is too.
  await page.getByRole('button', { name: 'New product' }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
  await form.getByLabel('Name', { exact: true }).fill(`Mic ${id}`)
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `Mic ${id}` })).toBeVisible()
  await page.getByRole('tab', { name: 'Details' }).click()
  const details = page.getByRole('region', { name: 'Details' })
  await details.getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Another colour…' }).click()
  const another = page.getByRole('form', { name: 'Another colour of it' })
  await another.getByLabel("The new one's colour").fill('silver')
  await another.getByRole('button', { name: 'Make it' }).click()
  await expect(another.getByText(`Say what colour this Mic ${id} is too, so the two read apart.`)).toBeVisible()
  await another.getByLabel("This one's colour").fill('black')
  if (shots) await page.screenshot({ path: `${shots}/4-another-colour-phone.png` })
  await another.getByRole('button', { name: 'Make it' }).click()

  // The new one opens, in its colour; each page says the other is there.
  await expect(page.getByRole('heading', { level: 1, name: `Mic ${id} Silver` })).toBeVisible()
  await page.getByRole('tab', { name: 'Details' }).click()
  await expect(details.locator('.colour-fact dd b')).toHaveText('Silver')
  await expect(details.locator('.also-in')).toHaveText('Black (0 in all)')
  if (shots) await page.screenshot({ path: `${shots}/5-also-in-phone.png` })
  await details.locator('.also-in a').click()
  await expect(page.getByRole('heading', { level: 1, name: `Mic ${id} Black` })).toBeVisible()
  await expect(details.locator('.also-in')).toHaveText('Silver (0 in all)')

  // Black again is refused.
  await details.getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Another colour…' }).click()
  await another.getByLabel("The new one's colour").fill('Silver')
  await another.getByRole('button', { name: 'Make it' }).click()
  await expect(another.getByText(`There's already a product called Mic ${id} Silver.`)).toBeVisible()
})

test('a colour word inside a name is not offered, and a doubtful one is offered unticked', async ({ browser, request }) => {
  // Proves (audit of 1 January 2027, finding 27): Colours in names offered, ticked, to make Clear-Com kit "Com …, in clear" and
  // ROE Black Pearl "ROE Pearl …, in black", under a line that said a name reads the same after. Neither is offered now; a colour
  // word between two name words is offered and left for a person to tick; and the page says what moving does.
  const id = tag()
  const bulk = { department: 'audio', category: 'Sound', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }
  const res = await request.post('/api/sync/push', {
    data: {
      clientId: `colour-${id}`,
      mutations: (
        [
          [`Clear-Com FreeSpeak ${id}`, 'com'],
          [`ROE Black Pearl ${id}`, 'roe'],
          [`Apex Blue Whale ${id}`, 'whale'],
          [`Velvet ${id} Black`, 'velvet'],
        ] as const
      ).map(([name, key], i) => ({
        id: `colour-${id}-${i}`,
        name: 'model.create',
        args: { id: `${key}-${id}`, name, ...bulk },
        createdAt: new Date().toISOString(),
      })),
    },
  })
  expect(((await res.json()) as { results: { status: string }[] }).results.map((r) => r.status)).toEqual(['applied', 'applied', 'applied', 'applied'])

  const page = await (await browser.newContext({ viewport: phoneSize, deviceScaleFactor: shots ? 2 : 1 })).newPage()
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.goto('/#stock/colours')
  await expect(page.getByRole('heading', { level: 1, name: 'Colours in names' })).toBeVisible()
  await expect(page.locator('.colour-tidy .hint').first()).toContainText('Moving it takes the word out of the name and says it after the name instead.')
  await expect(page.locator('.colour-tidy .hint').first()).not.toContainText('not how it reads')

  const rows = page.locator('.length-list li')
  await expect(rows.filter({ hasText: `Velvet ${id} Black` }).getByRole('checkbox')).toBeChecked()
  await expect(rows.filter({ hasText: `Clear-Com FreeSpeak ${id}` })).toHaveCount(0)
  await expect(rows.filter({ hasText: `ROE Black Pearl ${id}` })).toHaveCount(0)
  const whale = rows.filter({ hasText: `Apex Blue Whale ${id}` })
  await expect(whale.getByRole('checkbox')).not.toBeChecked()
  await expect(whale).toContainText(`Becomes Apex Whale ${id}, in blue. Blue may be part of its name, so it isn't ticked to start with`)
  if (process.env.TMP_SHOT) await whale.scrollIntoViewIfNeeded()
  if (process.env.TMP_SHOT) await page.screenshot({ path: `${process.env.TMP_SHOT}/27-colours-phone.png` })

  // Their pages don't call them clear or black either.
  await page.goto(`/#stock/product/com-${id}`)
  await expect(page.getByRole('heading', { level: 1, name: `Clear-Com FreeSpeak ${id}` })).toBeVisible()
  await page.getByRole('tab', { name: 'Details' }).click()
  await expect(page.getByRole('button', { name: /out of the name$/ })).toHaveCount(0)
})
