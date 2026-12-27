import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { showEveryLine } from './client-shows.ts'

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
  // Print a draft is with the Send, on a phone's Client side (ADR 0262).
  await office.getByRole('region', { name: 'Next' }).getByRole('button', { name: 'Client: send the quote and its PDF' }).click()
  await showEveryLine(draft)
  await draft.getByRole('button', { name: 'Print a draft' }).click()
  const printed = office.locator('.print-sheet.quote-sheet')
  await expect(printed.locator('tr.set-line', { hasText: `Stand ${id}` })).toContainText('Included')
  await expect(printed.locator('tr.set-line', { hasText: `Speaker cable ${id}` })).toContainText('€40.00')
  await office.evaluate(() => dispatchEvent(new Event('afterprint')))
  await office.getByRole('region', { name: 'Next' }).getByRole('button', { name: 'Edit: add kit, crew and more' }).click()

  // Taking the speaker off takes them with it, and Undo brings them all back.
  await set.getByRole('button', { name: `Line 1: Speaker ${id}, change it` }).click()
  await draft.getByRole('button', { name: /Remove/ }).first().click()
  await expect(draft.locator('.quote-line-shut')).toHaveCount(0)
  await draft.getByRole('button', { name: 'Undo' }).click()
  await expect(draft.locator('.quote-set', { hasText: `Speaker ${id}` })).toBeVisible()
  await expect(draft.getByRole('group', { name: 'What it comes to' })).toContainText('Before VAT €200.00')
})

test('accessories come with a product added to the kit list or at the pick list, and with a package', async ({ browser, request }) => {
  const id = `k${Date.now().toString(36)}`
  const day = new Date(Date.now() + 23 * 86_400_000).toISOString().slice(0, 10)
  const bulk = { department: 'audio', category: 'Sound', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }
  await push(request, id, [
    ['model.create', { id: `spk-${id}`, name: `Speaker ${id}`, ...bulk }],
    ['model.create', { id: `stand-${id}`, name: `Stand ${id}`, ...bulk }],
    ['model.create', { id: `cable-${id}`, name: `Speaker cable ${id}`, ...bulk }],
    ['model.create', { id: `cover-${id}`, name: `Rain cover ${id}`, ...bulk }],
    ['model.create', { id: `desk-${id}`, name: `Desk ${id}`, ...bulk }],
    ['price.product', { modelId: `spk-${id}`, dayCents: 4_000 }],
    ['price.product', { modelId: `desk-${id}`, dayCents: 6_000 }],
    ['price.product', { modelId: `cable-${id}`, dayCents: 500 }],
    [
      'model.update',
      {
        id: `spk-${id}`,
        accessories: [
          { modelId: `stand-${id}`, qty: 1 },
          { modelId: `cable-${id}`, qty: 2, charged: true },
          { modelId: `cover-${id}`, qty: 1, offered: true },
        ],
      },
    ],
    ['package.save', { id: `pkg-${id}`, name: `Touring PA ${id}`, department: 'audio', dayCents: 0, rate: 'daily', items: [{ modelId: `spk-${id}`, qty: 2 }, { modelId: `desk-${id}`, qty: 1 }, { modelId: `stand-${id}`, qty: 2 }], notes: '' }],
    ['project.create', { id: `job-${id}`, name: `Fair ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `ph-${id}`, projectId: `job-${id}`, name: 'Show', start: day, end: day, venueId: null, notes: '' }],
    ['quote.save', { id: `q-${id}`, projectId: `job-${id}`, lines: [], discountPct: 0, notes: '' }],
  ])
  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()

  // On the kit list: the speaker's stand and cables are ticked to come, the cover is there to tick, how many following how many speakers.
  await ready(office, `#jobs/job-${id}/kit`)
  await office.getByRole('button', { name: 'Add kit', exact: true }).click()
  const add = office.getByRole('form', { name: 'Add kit' })
  await add.getByLabel('Product').fill(`Speaker ${id}`)
  await add.getByRole('option', { name: new RegExp(`^Speaker ${id}`) }).first().click()
  const goes = add.getByRole('group', { name: 'Goes with it' })
  await expect(goes.getByLabel(`1 × Stand ${id}`)).toBeChecked()
  await expect(goes.getByLabel(`1 × Rain cover ${id}`)).not.toBeChecked()
  await add.getByLabel('How many').fill('3')
  await expect(goes.getByLabel(`6 × Speaker cable ${id}`)).toBeChecked()
  // The stands are coming another way: unticked, they stay off.
  await goes.getByLabel(`3 × Stand ${id}`).uncheck()
  await goes.getByLabel(`3 × Rain cover ${id}`).check()
  await add.getByRole('button', { name: 'Add to kit' }).click()
  await expect(add.locator('.added')).toHaveText(`Added 3 × Speaker ${id} for the whole job, with 6 × Speaker cable ${id}, 3 × Rain cover ${id}.`)
  const kit = office.getByRole('region', { name: 'Kit' })
  await expect(kit.getByRole('article', { name: `6 × Speaker cable ${id}` })).toBeVisible()
  await expect(kit.getByRole('article', { name: `3 × Rain cover ${id}` })).toBeVisible()
  await expect(kit.getByRole('article', { name: new RegExp(`Stand ${id}`) })).toHaveCount(0)
  // What came with the speaker is indented under it (ADR 0310).
  const speaker = kit.getByRole('group', { name: `Speaker ${id}`, exact: true })
  await expect(speaker.locator('.kit-under .kit-line')).toHaveCount(2)
  const edge = async (l: Locator) => (await l.boundingBox())!.x
  expect(await edge(speaker.getByRole('article', { name: `6 × Speaker cable ${id}` }))).toBeGreaterThan((await edge(speaker.getByRole('article', { name: `3 × Speaker ${id}` }))) + 16)

  // A package's kit brings what its products go out with: the cables, but no more stands than the package holds itself.
  const addPackage = office.getByRole('form', { name: 'Add a package' })
  await addPackage.getByLabel('Package').selectOption({ label: `Touring PA ${id}` })
  await expect(addPackage).toContainText(`With their accessories: 4 × Speaker cable ${id}.`)
  // What it's now short of is said over the page for a moment, and stays for as long as it's pointed at: waited for, not pressed through.
  await office.mouse.move(0, 0)
  await expect(office.getByRole('region', { name: 'Notifications' }).locator('.toast-dismiss')).toHaveCount(0, { timeout: 20_000 })
  await addPackage.getByRole('button', { name: 'Add its kit' }).click()
  await expect(addPackage.getByRole('status')).toHaveText(`Added what Touring PA ${id} holds: 3 products, and 1 accessory that goes with them.`)
  // The package is one thing on the list, by its name, level with the speaker, with all it holds under it: its speakers and
  // cables are its own lines, not more on the ones already there.
  const set = kit.getByRole('group', { name: `Touring PA ${id}` })
  await expect(set.locator('.kit-package')).toContainText('Package · 4 lines')
  await expect(set.locator('.kit-under .kit-line')).toHaveCount(4)
  await expect(set.getByRole('article', { name: `4 × Speaker cable ${id}` })).toBeVisible()
  await expect(set.getByRole('article', { name: `2 × Stand ${id}` })).toBeVisible()
  await expect(speaker.getByRole('article', { name: `6 × Speaker cable ${id}` })).toBeVisible()
  expect(Math.abs((await edge(set.locator('.kit-package'))) - (await edge(speaker.getByRole('article', { name: `3 × Speaker ${id}` }))))).toBeLessThan(1)
  await expect.poll(() => office.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)

  // At the pick list, one more speaker takes its stand and cables as lines of their own, saying what they go with.
  await kit.getByRole('link', { name: 'Pick list' }).click()
  await office.getByRole('button', { name: 'Add kit', exact: true }).click()
  const atPick = office.getByRole('form', { name: 'Add kit' })
  await atPick.getByLabel('Product').fill(`Speaker ${id}`)
  await atPick.getByRole('option', { name: new RegExp(`^Speaker ${id}`) }).first().click()
  await expect(atPick.getByRole('group', { name: 'Goes with it' }).getByLabel(`2 × Speaker cable ${id}`)).toBeChecked()
  await atPick.getByRole('button', { name: 'Add to kit' }).click()
  await expect(atPick.locator('.added')).toHaveText(`Added 1 × Speaker ${id} for the whole job, with 1 × Stand ${id}, 2 × Speaker cable ${id}. Scan or count them out on the list.`)
  await expect(office.locator('article.pick-row', { hasText: `Speaker cable ${id}` }).locator('.count')).toHaveText('0 of 12 out')
  await office.goBack()
  await expect(office.getByRole('region', { name: 'Kit' })).toContainText(`Added at the pick list: goes with Speaker ${id}`)

  // Taking the speaker off takes what came with it, and says so first; the package's stay.
  const hand = speaker.filter({ hasText: `3 × Speaker ${id}` })
  await hand.getByRole('article', { name: `3 × Speaker ${id}` }).getByRole('button', { name: 'Change' }).click()
  await hand.getByRole('button', { name: 'Remove kit' }).click()
  await expect(hand).toContainText(`Take 3 × Speaker ${id} and the 2 lines under it off the kit for Fair ${id}?`)
  await hand.getByRole('button', { name: 'Take it off' }).click()
  await expect(kit.getByRole('article', { name: `6 × Speaker cable ${id}` })).toHaveCount(0)
  await expect(kit.getByRole('article', { name: `4 × Speaker cable ${id}` })).toBeVisible()

  // On a quote, the package has the cables under it with its own kit, charged on top as the speaker charges them.
  await ready(office, `#jobs/job-${id}/quote`)
  const draft = office.getByRole('form', { name: 'Version 1, a draft' })
  const more = draft.getByRole('button', { name: 'More to add…' })
  await expect(more.or(draft.getByRole('button', { name: 'Add something else' }))).toBeVisible()
  if (await more.isVisible()) await more.click()
  await draft.getByRole('button', { name: 'Add a package' }).click()
  await draft.getByLabel('Package to add').selectOption({ value: `pkg-${id}` })
  await draft.getByRole('button', { name: 'Add', exact: true }).click()
  await draft.getByRole('button', { name: 'Done' }).click()
  const onQuote = draft.locator('.quote-set', { hasText: `Touring PA ${id}` })
  const under = onQuote.locator('.set-lines .quote-line-shut')
  await expect(under).toHaveCount(4)
  await expect(under.nth(3)).toContainText(`Speaker cable ${id}`)
  await expect(under.nth(3)).toContainText('€20.00')
  // Two speakers at €40, a desk at €60 and four cables at €5.
  await expect(draft.getByRole('group', { name: 'What it comes to' })).toContainText('Before VAT €160.00')
})

test('accessories the past quotes suggest are added or dropped, on the product and on Stock › Packages', async ({ browser, request }) => {
  const id = `s${Date.now().toString(36)}`
  const bulk = { department: 'audio', category: 'Sound', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }
  await push(request, id, [
    ['model.create', { id: `spk-${id}`, name: `Speaker ${id}`, ...bulk }],
    ['model.create', { id: `stand-${id}`, name: `Stand ${id}`, ...bulk }],
    ['model.create', { id: `pole-${id}`, name: `Pole ${id}`, ...bulk }],
    ['model.create', { id: `desk-${id}`, name: `Desk ${id}`, ...bulk }],
    ['model.create', { id: `rack-${id}`, name: `Stage rack ${id}`, ...bulk }],
  ])
  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  // The server's copy of Current RMS comes from a real account, so its answer is stood in for, as in rms-history.spec.ts.
  const dropped: unknown[] = []
  await office.route('**/api/rms/accessories', (route) =>
    route.fulfill({
      json: {
        ideas: [
          { of: `desk-${id}`, modelId: `rack-${id}`, qty: 1, offered: false, charged: false, quotes: 10, outOf: 12 },
          { of: `spk-${id}`, modelId: `stand-${id}`, qty: 1, offered: true, charged: false, quotes: 17, outOf: 448 },
          { of: `spk-${id}`, modelId: `pole-${id}`, qty: 2, offered: true, charged: true, quotes: 13, outOf: 448 },
        ],
      },
    })
  )
  await office.route('**/api/rms/accessories/dropped', (route) => {
    dropped.push(route.request().postDataJSON())
    return route.fulfill({ json: { dropped: (route.request().postDataJSON() as { dropped: boolean }).dropped } })
  })

  // On the speaker's page: its two, with how often each was seen. The stand is added in a press and is on its list.
  await ready(office, `#stock/product/spk-${id}/details`)
  const card = office.getByRole('region', { name: 'Accessories' })
  const ideas = card.getByRole('group', { name: 'From past quotes' })
  await expect(ideas.getByRole('listitem')).toHaveCount(2)
  await expect(ideas.getByRole('listitem').first()).toContainText(`1 × Stand ${id}`)
  await expect(ideas.getByRole('listitem').first()).toContainText('With it on 17 of its 448 past quotes. Would be offered, included in its price.')
  await ideas.getByRole('button', { name: `Add Stand ${id} as an accessory of Speaker ${id}` }).click()
  await expect(ideas.getByRole('status')).toHaveText(`Added: 1 × Stand ${id} goes with Speaker ${id}.`)
  await expect(ideas.getByRole('listitem')).toHaveCount(1)
  await expect(card.locator('.accessory-list:not(.accessory-ideas) li')).toContainText(`1 × Stand ${id}`)
  await expect(card.locator('.accessory-list:not(.accessory-ideas) li')).toContainText('Offered, included in its price')

  // On Stock › Packages: every product's, a group each. The pole isn't the speaker's, said so and brought back.
  await ready(office, '#stock/packages')
  const all = office.getByRole('region', { name: 'Accessories from past quotes' })
  const speaker = all.getByRole('group', { name: `Speaker ${id}` })
  await expect(speaker.getByRole('listitem')).toHaveCount(1)
  await speaker.getByRole('button', { name: `Pole ${id} is not an accessory of Speaker ${id}` }).click()
  await expect(all.getByRole('status')).toContainText(`Pole ${id} won't be suggested for Speaker ${id} again.`)
  await expect(speaker).toHaveCount(0)
  expect(dropped).toEqual([{ of: `spk-${id}`, modelId: `pole-${id}`, dropped: true }])
  await all.getByRole('button', { name: 'Undo' }).click()
  await expect(speaker.getByRole('listitem')).toHaveCount(1)
  // The desk's rack is added from here, and its group goes.
  await all.getByRole('button', { name: `Add Stage rack ${id} as an accessory of Desk ${id}` }).click()
  await expect(all.getByRole('status')).toHaveText(`Added: 1 × Stage rack ${id} goes with Desk ${id}.`)
  await expect(all.getByRole('group', { name: `Desk ${id}` })).toHaveCount(0)
  await ready(office, `#stock/product/desk-${id}/details`)
  await expect(office.getByRole('region', { name: 'Accessories' }).locator('.accessory-list li')).toContainText('Always comes, included in its price')
})

test('a product swapped on a quote takes its accessories with it, and what usually goes with a product is offered', async ({ browser, request }) => {
  const id = `w${Date.now().toString(36)}`
  const day = new Date(Date.now() + 24 * 86_400_000).toISOString().slice(0, 10)
  const today = new Date().toISOString().slice(0, 10)
  const bulk = { department: 'audio', category: 'Sound', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }
  const kit = (n: string, modelId: string, qty: number) => ({ id: `${n}-${modelId}`, kind: 'kit', what: modelId, ref: null, group: 'Audio', qty, days: 1, unitCents: 1_000, vat: '23', modelId })
  await push(request, id, [
    ['model.create', { id: `y10-${id}`, name: `Speaker ten ${id}`, ...bulk }],
    ['model.create', { id: `y8-${id}`, name: `Speaker eight ${id}`, ...bulk }],
    ['model.create', { id: `stand-${id}`, name: `Stand ${id}`, ...bulk }],
    ['model.create', { id: `frame-${id}`, name: `Flying frame ${id}`, ...bulk }],
    ['model.create', { id: `amp-${id}`, name: `Amplifier ${id}`, ...bulk }],
    ['price.product', { modelId: `y10-${id}`, dayCents: 4_000 }],
    ['price.product', { modelId: `y8-${id}`, dayCents: 6_000 }],
    ['price.product', { modelId: `amp-${id}`, dayCents: 3_000 }],
    ['model.update', { id: `y10-${id}`, accessories: [{ modelId: `stand-${id}`, qty: 1 }] }],
    ['model.update', { id: `y8-${id}`, accessories: [{ modelId: `frame-${id}`, qty: 2 }] }],
    // Four jobs before this one, each quoted and sent with an amplifier for every two of the eights.
    ...[1, 2, 3, 4].flatMap((n): [string, Record<string, unknown>][] => [
      ['project.create', { id: `old${n}-${id}`, name: `Earlier ${n} ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
      ['quote.save', { id: `oq${n}-${id}`, projectId: `old${n}-${id}`, lines: [kit(`o${n}`, `y8-${id}`, 2 * n), kit(`o${n}`, `amp-${id}`, n)], discountPct: 0, notes: '' }],
      ['quote.sent', { id: `oq${n}-${id}`, on: today }],
    ]),
    ['project.create', { id: `job-${id}`, name: `Hall ${id}`, clientId: null, venueId: null, status: 'enquiry', notes: '' }],
    ['phase.add', { id: `ph-${id}`, projectId: `job-${id}`, name: 'Show', start: day, end: day, venueId: null, notes: '' }],
    ['quote.save', { id: `q-${id}`, projectId: `job-${id}`, lines: [], discountPct: 0, notes: '' }],
  ])
  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await ready(office, `#jobs/job-${id}/quote`)
  const draft = office.getByRole('form', { name: 'Version 1, a draft' })
  await draft.getByRole('button', { name: 'Add kit', exact: true }).click()
  await draft.getByLabel('Kit to add').fill(`Speaker ten ${id}`)
  await draft.getByRole('option', { name: new RegExp(`^Speaker ten ${id}`) }).click()
  await draft.getByRole('button', { name: 'Done' }).click()
  const tens = draft.locator('.quote-set', { hasText: `Speaker ten ${id}` })
  await tens.getByRole('button', { name: `Line 1: Speaker ten ${id}, change it` }).click()
  await draft.locator('.quote-line').getByLabel(/^Line \d+: how many$/).fill('4')
  await expect(draft.getByRole('group', { name: 'What it comes to' })).toContainText('Before VAT €160.00')

  // Swapped for the eights: four of them at their price, their eight frames under them, and the stands gone.
  await draft.getByRole('button', { name: 'Line 1: swap it for another product' }).click()
  await draft.getByLabel(`Swap Speaker ten ${id} for`).fill(`Speaker eight ${id}`)
  await draft.getByRole('option', { name: new RegExp(`^Speaker eight ${id}`) }).click()
  await draft.getByRole('button', { name: 'Done' }).click()
  const eights = draft.locator('.quote-set', { hasText: `Speaker eight ${id}` })
  await expect(draft.locator('.quote-set', { hasText: `Stand ${id}` })).toHaveCount(0)
  await eights.getByRole('button', { name: 'What comes with it (1 line)' }).click()
  const under = eights.locator('.set-lines .quote-line-shut')
  await expect(under).toHaveCount(1)
  await expect(under.first()).toContainText(`Flying frame ${id}`)
  await expect(under.first().getByLabel('Line 2: how many')).toHaveValue('8')
  await expect(draft.getByRole('group', { name: 'What it comes to' })).toContainText('Before VAT €240.00')
  await expect(draft.locator('.undo-line')).toContainText(`Swapped “Speaker ten ${id}” for “Speaker eight ${id}”, with what comes with it.`)

  // Undo puts the tens and their stands back as they were.
  await draft.locator('.undo-line').getByRole('button', { name: 'Undo' }).click()
  await expect(draft.locator('.quote-set', { hasText: `Speaker ten ${id}` })).toBeVisible()
  await expect(draft.getByRole('group', { name: 'What it comes to' })).toContainText('Before VAT €160.00')

  // Swapped again, the eights say what the other quotes had with them: an amplifier for every two, added in a press.
  await draft.locator('.quote-set', { hasText: `Speaker ten ${id}` }).getByRole('button', { name: `Line 1: Speaker ten ${id}, change it` }).click()
  await draft.getByRole('button', { name: 'Line 1: swap it for another product' }).click()
  await draft.getByLabel(`Swap Speaker ten ${id} for`).fill(`Speaker eight ${id}`)
  await draft.getByRole('option', { name: new RegExp(`^Speaker eight ${id}`) }).click()
  await draft.getByRole('button', { name: 'Done' }).click()
  await eights.getByRole('button', { name: `Line 1: add 4 × Amplifier ${id}, on 4 of 4 quotes with it` }).click()
  await expect(draft.locator('.quote-line-shut', { hasText: `Amplifier ${id}` })).toContainText('€120.00')
  await expect(eights.getByRole('button', { name: /Amplifier/ })).toHaveCount(0)
  await expect(draft.getByRole('group', { name: 'What it comes to' })).toContainText('Before VAT €360.00')
  await expect(draft.locator('.save-state')).toHaveText('Saved')
})
