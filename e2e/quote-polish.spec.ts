import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { signalBack } from './signal.ts'

/** The rarer ways to add sit under More, and the terms read as a line with Change, until opened (ADR 0140, part 4). */
async function openMore(at: import('@playwright/test').Locator) {
  const more = at.getByRole('button', { name: 'More to add…' })
  // Once the draft is drawn: More, or with nothing on the quote yet, every way in already shown.
  await expect(more.or(at.getByRole('button', { name: 'Add something else' }))).toBeVisible()
  if (await more.isVisible()) await more.click()
}
async function openTerms(at: import('@playwright/test').Locator) {
  const change = at.getByRole('button', { name: 'Change the terms' })
  // Once the draft is drawn: the line with Change, or the terms already open as one of them needs putting right.
  await expect(change.or(at.getByLabel('Prices hold for, days'))).toBeVisible()
  if (await change.isVisible()) await change.click()
}


/**
 * The last of the audit of the quote flow, 8 November 2026 (ADR 0133): findings 13, 15, 19 and 20. One half-made line
 * holds back only itself; a long draft on a phone opens folded to its groups, and picking kit there has the room; the
 * margin says when own kit isn't costed, and takes off the share set for it once it is; and a number guessed with no
 * signal is said to be one, and printed on a draft until the server gives it.
 */

const phoneSize = { width: 390, height: 844 }
const deskSize = { width: 1280, height: 900 }

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `quote-polish-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `quote-polish-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

async function ready(page: Page, hash: string) {
  await page.goto(`/${hash}`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
}

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const other = (id: string, what: string, cents: number, group = 'Other') => ({ id, kind: 'other', what, ref: null, group, qty: 1, days: 1, unitCents: cents, vat: '23', per: 'once' })

/** A job one day long with a quote of these lines. */
function job(id: string, name: string, lines: object[]): [string, Record<string, unknown>][] {
  return [
    ['project.create', { id: `job-${id}`, name, clientId: null, venueId: null, status: 'enquiry', notes: '' }],
    ['phase.add', { id: `ph-${id}`, projectId: `job-${id}`, name: 'Show', start: day(30), end: day(30), venueId: null, notes: '' }],
    ['quote.save', { id: `q-${id}`, projectId: `job-${id}`, lines, discountPct: 0, notes: '' }],
  ]
}

test('a half-made line holds back only itself, and own kit is costed once the office says what it costs to run', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const bulk = { department: 'audio', category: 'Sound', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }
  await push(request, id, [
    ['quoting.ownKit', { costPct: null }],
    ['model.create', { id: `mic-${id}`, name: `Shure SM58 ${id}`, ...bulk }],
    ['price.product', { modelId: `mic-${id}`, dayCents: 1_000 }],
    ...job(id, `Gala ${id}`, [
      { id: `l1-${id}`, kind: 'kit', what: `Shure SM58 ${id}`, ref: null, group: 'Audio', qty: 4, days: 1, unitCents: 1_000, vat: '23', per: 'day', modelId: `mic-${id}` },
      other(`l2-${id}`, 'Delivery', 5_000),
    ]),
  ])
  const office = await (await browser.newContext({ viewport: deskSize })).newPage()
  await ready(office, `#jobs/job-${id}/quote`)
  const draft = office.getByRole('form', { name: 'Version 1, a draft' })
  const summary = draft.getByRole('group', { name: 'What it comes to' })

  // Own kit counts as costing nothing until a share is set, and the margin says so.
  await expect(summary).toContainText('own kit not costed')

  // A new line left with nothing in it, then the delivery changed: the delivery saves, the empty line doesn't.
  await openMore(draft)
  await draft.getByRole('button', { name: 'Add something else' }).click()
  await draft.getByRole('button', { name: 'Delivery, change it' }).click()
  await draft.locator('.quote-line').getByLabel(/: price, once$/).fill('60')
  await draft.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(draft.locator('.save-state')).toHaveText('Line 3 not saved')
  const second = await (await browser.newContext({ viewport: deskSize })).newPage()
  await ready(second, `#jobs/job-${id}/quote`)
  const theirs = second.getByRole('form', { name: 'Version 1, a draft' })
  await expect(theirs.locator('.quote-line-shut:has([aria-label$="Delivery, change it"])')).toContainText('€60.00')
  await expect(theirs.getByRole('button', { name: /, change it$/ })).toHaveCount(2)

  // Admin › Company: own kit costs 15% of its price to run, and the margin takes it off: €40 of kit costs €6.
  await second.goto('/#admin/company/own-kit')
  const card = second.getByRole('region', { name: 'Own kit in the margin' })
  await card.getByLabel('Own kit costs to run').fill('15')
  await card.getByRole('button', { name: 'Save' }).click()
  await expect(summary).not.toContainText('own kit not costed')
  await expect(summary).toContainText('€94.00')

  // Back as it was, for the other tests.
  await card.getByLabel('Own kit costs to run').fill('')
  await card.getByRole('button', { name: 'Save' }).click()
  await expect(summary).toContainText('own kit not costed')
})

test('a long draft on a phone opens folded to its groups, and picking kit there shortens the readout and keeps the bar', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const lines = Array.from({ length: 14 }, (_, i) => other(`l${i}-${id}`, `Line ${i + 1}`, 1_000, i < 8 ? 'FOH' : 'Monitors'))
  await push(request, id, job(id, `Festival ${id}`, lines))
  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await ready(office, `#jobs/job-${id}/quote`)
  // A finished draft opens on its Client side on a phone (ADR 0262): the lines are on Edit.
  await office.getByRole('region', { name: 'Next' }).getByRole('button', { name: 'Edit: add kit, crew and more' }).click()
  const draft = office.getByRole('form', { name: 'Version 1, a draft' })

  // Each group is its title, how many lines and what they come to; a tap opens it.
  const foh = draft.getByRole('button', { name: /^FOH/ })
  await expect(foh).toHaveAttribute('aria-expanded', 'false')
  await expect(foh).toContainText('8 lines · €80.00')
  await expect(draft.getByRole('button', { name: 'Line 1, change it' })).toHaveCount(0)
  await foh.click()
  await expect(foh).toHaveAttribute('aria-expanded', 'true')
  await expect(draft.getByRole('button', { name: 'Line 1, change it' })).toBeVisible()
  await expect(draft.getByRole('button', { name: /^Monitors/ })).toHaveAttribute('aria-expanded', 'false')

  // Picking kit: the readout is one line, and the bar stays at the foot, as on every other screen (Colly, 12 November 2026).
  await expect(office.locator('.foot')).toBeVisible()
  await draft.getByRole('button', { name: 'Add kit', exact: true }).click()
  await expect(draft.locator('.quote-summary .figure').filter({ hasText: 'Total' })).toBeHidden()
  await expect(office.locator('.foot')).toBeVisible()
  await office.keyboard.press('Escape')
  await expect(office.locator('.foot')).toBeVisible()

  // Adding crew: How many and the role line up on their boxes, the hint under both, and Add under that (Colly, 12 November 2026).
  await draft.getByRole('button', { name: 'Add crew' }).click()
  const count = (await draft.getByLabel('How many', { exact: true }).boundingBox())!
  const role = (await draft.getByLabel('Crew role to add').boundingBox())!
  const hint = (await draft.getByText("Priced from the price list, for the job's days.").boundingBox())!
  const add = (await draft.getByRole('button', { name: 'Add', exact: true }).boundingBox())!
  expect(Math.abs(count.y - role.y)).toBeLessThan(1)
  expect(Math.abs(count.y + count.height - (role.y + role.height))).toBeLessThan(1)
  expect(hint.y).toBeGreaterThanOrEqual(role.y + role.height)
  expect(add.y).toBeGreaterThanOrEqual(hint.y + hint.height)
  await expect(draft.getByLabel('Crew role to add')).toHaveAccessibleDescription("Priced from the price list, for the job's days.")
  await expect(office.locator('.foot')).toBeVisible()
})

test("a quote marked sent with no signal says its number is a guess, and prints as a draft until it's saved", async ({ browser, request }) => {
  const id = Date.now().toString(36)
  await push(request, id, job(id, `Awards ${id}`, [other(`l-${id}`, 'PA system', 50_000)]))
  const context = await browser.newContext({ viewport: phoneSize })
  const office = await context.newPage()
  // Printing is opened and left open, so the sheet can be read.
  await office.addInitScript(() => void (window.print = () => undefined))
  await ready(office, `#jobs/job-${id}/quote`)
  const draft = office.getByRole('form', { name: 'Version 1, a draft' })

  await context.setOffline(true)
  // On a phone the draft's Send is Next at the foot, drawn once there rather than again in the readout.
  await expect(draft.locator('.send-now')).toBeHidden()
  await office.getByRole('region', { name: 'Next' }).getByRole('button', { name: 'Generate PDF' }).click()
  const sent = office.getByRole('region', { name: 'Version 1' })
  await expect(sent.locator('.quote-facts')).toContainText("(once it's saved)")
  const sheet = office.locator('.print-sheet.quote-sheet')
  await expect(sheet.locator('.sheet-facts')).toContainText('Draft quote')
  await expect(sheet.locator('.sheet-facts')).toContainText("(once it's saved)")
  await expect(sheet).not.toContainText('as the reference')

  // Back online, the server's number stands, and the quote is a quote.
  await signalBack(context, office)
  await expect(sent.locator('.quote-facts')).not.toContainText("(once it's saved)")
  await expect(sent.locator('.quote-facts')).toContainText(/Quote \d+/)
})
