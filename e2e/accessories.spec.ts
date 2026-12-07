import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

/**
 * A product brings its accessories (ADR 0245): they're set on its page, each always coming or only offered, included in
 * its price or charged at its own; put on a quote, the product's line has them under it, how many following how many of
 * it there are; and they print under it and go on the job's kit list as kit of their own.
 */

const phoneSize = { width: 390, height: 844 }

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `accessories-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `accessories-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

async function ready(page: Page, hash: string) {
  await page.goto(`/${hash}`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
}

test('a product’s accessories are set on its page and come onto a quote under it', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const day = new Date(Date.now() + 22 * 86_400_000).toISOString().slice(0, 10)
  const bulk = { department: 'audio', category: 'Sound', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }
  await push(request, id, [
    ['model.create', { id: `spk-${id}`, name: `Speaker ${id}`, ...bulk }],
    ['model.create', { id: `stand-${id}`, name: `Stand ${id}`, ...bulk }],
    ['model.create', { id: `cable-${id}`, name: `Speaker cable ${id}`, ...bulk }],
    ['model.create', { id: `cover-${id}`, name: `Rain cover ${id}`, ...bulk }],
    ['price.product', { modelId: `spk-${id}`, dayCents: 4_000 }],
    ['price.product', { modelId: `cable-${id}`, dayCents: 500 }],
    ['project.create', { id: `job-${id}`, name: `Gala ${id}`, clientId: null, venueId: null, status: 'enquiry', notes: '' }],
    ['phase.add', { id: `ph-${id}`, projectId: `job-${id}`, name: 'Show', start: day, end: day, venueId: null, notes: '' }],
    ['quote.save', { id: `q-${id}`, projectId: `job-${id}`, lines: [], discountPct: 0, notes: '' }],
  ])

  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()

  // On the product's page: a stand that always comes, two cables each that are charged, and a cover that's only offered.
  await ready(office, `#stock/product/spk-${id}/details`)
  const card = office.getByRole('region', { name: 'Accessories' })
  await expect(card).toContainText('No accessories yet.')
  await card.getByRole('button', { name: 'Add accessories' }).click()
  const editor = card.getByRole('form', { name: `The accessories of Speaker ${id}` })
  for (const name of [`Stand ${id}`, `Speaker cable ${id}`, `Rain cover ${id}`]) {
    await editor.getByLabel('Add an accessory').fill(name)
    await editor.getByRole('option', { name: new RegExp(name) }).click()
    await expect(editor.getByRole('group', { name })).toBeVisible()
  }
  await editor.getByLabel(`How many Speaker cable ${id} for each Speaker ${id}`).fill('2')
  await editor.getByLabel(`The price of Speaker cable ${id}`).selectOption('charged')
  await editor.getByLabel(`Rain cover ${id} on a quote`).selectOption('offered')
  // How many is a whole number, said by the form before anything is sent.
  await editor.getByLabel(`How many Stand ${id} for each Speaker ${id}`).fill('0')
  await editor.getByRole('button', { name: 'Save accessories' }).click()
  await expect(editor.getByRole('alert')).toContainText(`Stand ${id}: how many go with each one is a whole number from 1 to 1,000.`)
  await editor.getByLabel(`How many Stand ${id} for each Speaker ${id}`).fill('1')
  await editor.getByRole('button', { name: 'Save accessories' }).click()
  await expect(editor).toHaveCount(0)
  const listed = card.locator('.accessory-list li')
  await expect(listed).toHaveCount(3)
  await expect(listed.nth(0)).toContainText(`1 × Stand ${id}`)
  await expect(listed.nth(0)).toContainText('Always comes, included in its price')
  await expect(listed.nth(1)).toContainText('Always comes, charged at €5.00 a day')
  await expect(listed.nth(2)).toContainText('Offered, included in its price')
  // The stand's own page says what it goes out with.
  await ready(office, `#stock/product/stand-${id}/details`)
  await expect(office.getByRole('region', { name: 'Accessories' })).toContainText(`Goes out with Speaker ${id}, as an accessory.`)

  // On a quote, the speaker comes with its stand and its cables under it; the cover is named, to add.
  await ready(office, `#jobs/job-${id}/quote`)
  const draft = office.getByRole('form', { name: 'Version 1, a draft' })
  await draft.getByRole('button', { name: 'Add kit', exact: true }).click()
  await draft.getByLabel('Kit to add').fill(`Speaker ${id}`)
  await draft.getByRole('option', { name: new RegExp(`^Speaker ${id}`) }).click()
  await draft.getByRole('button', { name: 'Done' }).click()
  const set = draft.locator('.quote-set', { hasText: `Speaker ${id}` })
  await set.getByRole('button', { name: 'What comes with it (2 lines)' }).click()
  const under = set.locator('.set-lines .quote-line-shut')
  await expect(under).toHaveCount(2)
  await expect(under.nth(0)).toContainText(`Stand ${id}`)
  await expect(under.nth(0)).toContainText('Included')
  await expect(under.nth(1)).toContainText('€10.00')
  // One speaker at €40 and two cables at €5.
  await expect(set.locator('.quote-line-shut').first()).toContainText('€50.00')
  await expect(draft.getByRole('button', { name: /with no price/ })).toHaveCount(0)

  // Four speakers take four stands and eight cables.
  await set.getByRole('button', { name: `Line 1: Speaker ${id}, change it` }).click()
  await draft.locator('.quote-line').getByLabel(/^Line \d+: how many$/).fill('4')
  await draft.getByRole('button', { name: 'Done' }).click()
  await expect(under.nth(0).getByLabel('Line 2: how many')).toHaveValue('4')
  await expect(under.nth(1).getByLabel('Line 3: how many')).toHaveValue('8')
  // They're kit of their own to find: with none in stock, the quote says it's four stands short.
  await expect(set.locator('.set-lines')).toContainText('Short by 4')
  await expect(under.nth(1)).toContainText('€40.00')
  await expect(draft.getByRole('group', { name: 'What it comes to' })).toContainText('Before VAT €200.00')

  // The cover, offered, goes on in a press, as many as there are speakers, and is offered no more.
  await set.getByRole('button', { name: `Line 1: add 4 × Rain cover ${id}` }).click()
  await expect(under).toHaveCount(3)
  await expect(under.nth(2)).toContainText(`Rain cover ${id}`)
  await expect(set.getByRole('button', { name: /Rain cover/ }).filter({ hasText: 'Add' })).toHaveCount(0)
  await expect(draft.getByRole('group', { name: 'What it comes to' })).toContainText('Before VAT €200.00')
  await expect(draft.locator('.save-state')).toHaveText('Saved')

  // On paper, they're printed under the speaker.
  await office.evaluate(() => (window.print = () => undefined))
  await draft.getByRole('button', { name: 'Print a draft' }).click()
  const printed = office.locator('.print-sheet.quote-sheet')
  await expect(printed.locator('tr.set-line', { hasText: `Stand ${id}` })).toContainText('Included')
  await expect(printed.locator('tr.set-line', { hasText: `Speaker cable ${id}` })).toContainText('€40.00')
  await office.evaluate(() => dispatchEvent(new Event('afterprint')))

  // Taking the speaker off takes them with it, and Undo brings them all back.
  await set.getByRole('button', { name: `Line 1: Speaker ${id}, change it` }).click()
  await draft.getByRole('button', { name: /Remove/ }).first().click()
  await expect(draft.locator('.quote-line-shut')).toHaveCount(0)
  await draft.getByRole('button', { name: 'Undo' }).click()
  await expect(draft.locator('.quote-set', { hasText: `Speaker ${id}` })).toBeVisible()
  await expect(draft.getByRole('group', { name: 'What it comes to' })).toContainText('Before VAT €200.00')
})
