import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

/**
 * Stock › Categories (ADR 0265), at phone and desk size: each category with
 * its products and departments, one written two ways said so; Rename puts a
 * typo right on every product in it, Undo puts each back; renamed to another
 * category's name, the two become one; and the name opens the catalogue on
 * its products.
 */

const phoneSize = { width: 390, height: 844 }
const deskSize = { width: 1280, height: 860 }
const shots = process.env.E2E_SHOTS
// Letters only, so it reads as a word in a category.
const tag = () =>
  Math.random()
    .toString(36)
    .slice(2, 7)
    .toUpperCase()
    .replace(/\d/g, (d) => 'GHJKLNPQRS'[Number(d)]!)

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: {
      clientId: `categories-${id}`,
      mutations: mutations.map(([name, args], i) => ({ id: `categories-${id}-${i}`, name, args, createdAt: new Date().toISOString() })),
    },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

const product = (id: string, name: string, department: string, category: string): [string, Record<string, unknown>] => [
  'model.create',
  { id, name, department, category, tracking: 'bulk', isCase: false, valueCents: null, notes: '' },
]

async function ready(page: Page) {
  await page.goto('/#stock/categories')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await expect(page.getByRole('heading', { level: 1, name: 'Categories' })).toBeVisible()
}

test('a category is renamed on every product in it, undone, made part of another, and opens its products', async ({ browser, request }) => {
  const id = tag()
  const typo = `Pipe & Drpae ${id}`
  const right = `Pipe & Drape ${id}`
  await push(request, id, [
    product(`${id}-1`, `Drape black ${id}`, 'staging', typo),
    product(`${id}-2`, `Drape white ${id}`, 'staging', typo.toLowerCase()),
    product(`${id}-3`, `Drape bases ${id}`, 'staging', typo),
    product(`${id}-4`, `Shure SM58 ${id}`, 'audio', `Microphones ${id}`),
    product(`${id}-5`, `Shure Beta 58 ${id}`, 'audio', `microphones ${id}`),
    product(`${id}-6`, `Sennheiser e935 ${id}`, 'lighting', `Mics ${id}`),
  ])

  const page = await (await browser.newContext({ viewport: phoneSize, deviceScaleFactor: shots ? 2 : 1 })).newPage()
  await ready(page)
  const search = page.getByRole('searchbox', { name: 'Find a category' })
  await search.fill(id)
  const rows = page.locator('.category-row')
  await expect(rows).toHaveCount(3)
  const drape = rows.filter({ hasText: typo })
  await expect(drape).toContainText('3 products · Staging')
  await expect(drape).toContainText(`Written 2 ways: ${typo}, ${typo.toLowerCase()}`)
  if (shots) await page.screenshot({ path: `${shots}/1-categories-phone.png` })

  // Rename says what it will do, then does it on all three, however each wrote it.
  await drape.getByRole('button', { name: `Rename ${typo}` }).click()
  const form = page.getByRole('form', { name: `Rename ${typo}` })
  const field = form.getByLabel('New name')
  await expect(field).toBeFocused()
  await field.fill(right)
  await expect(form.getByText('Renames it on all 3 products.')).toBeVisible()
  if (shots) await page.screenshot({ path: `${shots}/2-rename-phone.png`, fullPage: true })
  await form.getByRole('button', { name: 'Rename', exact: true }).click()
  await expect(rows.filter({ hasText: right })).toContainText('3 products · Staging')
  await expect(rows.filter({ hasText: typo })).toHaveCount(0)
  const toast = page.locator('.toast').filter({ hasText: `Renamed ${typo} to ${right}` })
  await expect(toast).toContainText('On 3 products.')
  if (shots) await page.screenshot({ path: `${shots}/3-renamed-phone.png` })

  // Undo puts each back as it was written.
  await toast.getByRole('button', { name: 'Undo' }).click()
  await expect(rows.filter({ hasText: typo })).toContainText(`Written 2 ways`)
  await expect(rows.filter({ hasText: right })).toHaveCount(0)

  // Renamed to another's name, the two are one.
  const mics = rows.filter({ hasText: `Mics ${id}` })
  await mics.getByRole('button', { name: `Rename Mics ${id}` }).click()
  const micsForm = page.getByRole('form', { name: `Rename Mics ${id}` })
  await micsForm.getByLabel('New name').fill(`microphones ${id}`)
  await expect(micsForm.getByText(/Puts its 1 product in Microphones .*, with the 2 there: they become one category\./)).toBeVisible()
  if (shots) await page.screenshot({ path: `${shots}/4-make-one-phone.png`, fullPage: true })
  await micsForm.getByRole('button', { name: /^Make it part of Microphones/ }).click()
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: /Microphones/ }).first()).toContainText('3 products · Audio, Lighting')

  // Its name opens the catalogue on its products.
  await rows.filter({ hasText: typo }).getByRole('link').click()
  await expect(page).toHaveURL(/#stock$/)
  await expect(page.getByText(`Drape bases ${id}`, { exact: true })).toBeVisible()
  await expect(page.getByText(`Shure SM58 ${id}`, { exact: true })).toHaveCount(0)

  if (shots) {
    const desk = await (await browser.newContext({ viewport: deskSize, deviceScaleFactor: 2 })).newPage()
    await ready(desk)
    await desk.getByRole('searchbox', { name: 'Find a category' }).fill(id)
    await desk
      .locator('.category-row')
      .filter({ hasText: typo })
      .getByRole('button', { name: `Rename ${typo}` })
      .click()
    await desk
      .getByRole('form', { name: `Rename ${typo}` })
      .getByLabel('New name')
      .fill(right)
    await desk.screenshot({ path: `${shots}/5-rename-desk.png` })
  }
})

test('several categories are ticked and made one, and Undo puts them back', async ({ browser, request }) => {
  const id = tag()
  await push(request, id, [
    product(`${id}-1`, `Truss 1m ${id}`, 'rigging', `Truss ${id}`),
    product(`${id}-2`, `Truss 2m ${id}`, 'rigging', `Truss ${id}`),
    product(`${id}-3`, `Truss corner ${id}`, 'rigging', `Trussing ${id}`),
    product(`${id}-4`, `Base plate ${id}`, 'staging', `Truss parts ${id}`),
    product(`${id}-5`, `Shure SM58 ${id}`, 'audio', `Microphones ${id}`),
  ])
  const page = await (await browser.newContext({ viewport: phoneSize, deviceScaleFactor: shots ? 2 : 1 })).newPage()
  await ready(page)
  await page.getByRole('searchbox', { name: 'Find a category' }).fill(id)
  const rows = page.locator('.category-row')
  await expect(rows).toHaveCount(4)

  await page.getByRole('button', { name: 'Combine categories' }).click()
  const form = page.getByRole('form', { name: 'Combine categories' })
  await expect(form.getByText('Tick the categories below that are the same thing.')).toBeVisible()
  await expect(form.getByRole('button', { name: 'Make them one' })).toBeDisabled()
  await page.getByRole('checkbox', { name: new RegExp(`^Trussing ${id}`) }).check()
  await page.getByRole('checkbox', { name: new RegExp(`^Truss ${id}`) }).check()
  await page.getByRole('checkbox', { name: new RegExp(`^Truss parts ${id}`) }).check()
  // The fullest one's name to start with.
  await expect(form.getByLabel('Call them all')).toHaveValue(`Truss ${id}`)
  await expect(form.getByText(`Puts all 4 products in Truss ${id}: one category.`)).toBeVisible()
  if (shots) {
    await form.getByLabel('Call them all').scrollIntoViewIfNeeded()
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${shots}/6-combine-phone.png` })
  }
  await form.getByRole('button', { name: 'Make 3 into one' }).click()

  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: `Truss ${id}` })).toContainText('4 products · Staging, Rigging')
  const toast = page.locator('.toast').filter({ hasText: `3 categories made one: Truss ${id}` })
  await expect(toast).toContainText('2 products moved.')
  if (shots) await page.screenshot({ path: `${shots}/7-combined-phone.png` })

  await toast.getByRole('button', { name: 'Undo' }).click()
  await expect(rows).toHaveCount(4)
  await expect(rows.filter({ hasText: `Trussing ${id}` })).toContainText('1 product · Rigging')
  await expect(page.locator('.conn')).toHaveText('Up to date')

  if (shots) {
    const desk = await (await browser.newContext({ viewport: deskSize, deviceScaleFactor: 2 })).newPage()
    await ready(desk)
    await desk.getByRole('searchbox', { name: 'Find a category' }).fill(id)
    await desk.getByRole('button', { name: 'Combine categories' }).click()
    await desk.getByRole('checkbox', { name: new RegExp(`^Trussing ${id}`) }).check()
    await desk.getByRole('checkbox', { name: new RegExp(`^Truss ${id}`) }).check()
    await desk.waitForTimeout(400)
    await desk.screenshot({ path: `${shots}/8-combine-desk.png` })
  }
})
