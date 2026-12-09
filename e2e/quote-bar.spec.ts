import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

/**
 * The phone's quote bar (ADR 0261): on a job's Quote tab with a draft open, Next carries what the quote comes to and how it
 * stands, and one of two sides: Edit (Add kit, Add crew, More) or Client (the Send and the PDF). One round button at the end shows
 * the side that's away and brings it out. A draft that opens finished starts on Client, so Send is under the thumb as it was; one
 * being built from nothing starts on Edit. A desk keeps its Next in the head, unchanged.
 */

const phoneSize = { width: 390, height: 844 }
const deskSize = { width: 1280, height: 800 }

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `quote-bar-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `quote-bar-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

async function ready(page: Page, hash: string) {
  await page.goto(`/${hash}`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
}

const dayFromNow = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

test('on a phone the quote bar turns between Edit and Client with one press, and its Add kit opens at the foot of the lines', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const show = dayFromNow(30)
  const bulk = { department: 'audio', category: 'Sound', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }
  const line = { id: `l-${id}`, kind: 'other', what: 'PA system', ref: null, group: 'Other', qty: 1, days: 1, unitCents: 50000, vat: '23' }
  await push(request, id, [
    ['model.create', { id: `mic-${id}`, name: `Bar mic ${id}`, ...bulk }],
    ['price.product', { modelId: `mic-${id}`, dayCents: 1_000 }],
    ['project.create', { id: `job-${id}`, name: `Bar ${id}`, clientId: null, venueId: null, status: 'enquiry', notes: '' }],
    ['phase.add', { id: `show-${id}`, projectId: `job-${id}`, name: 'Show', start: show, end: show, venueId: null, notes: '' }],
    ['quote.save', { id: `q-${id}`, projectId: `job-${id}`, lines: [line], discountPct: 0, notes: '' }],
    ['project.create', { id: `new-${id}`, name: `Fresh ${id}`, clientId: null, venueId: null, status: 'enquiry', notes: '' }],
    ['phase.add', { id: `new-show-${id}`, projectId: `new-${id}`, name: 'Show', start: show, end: show, venueId: null, notes: '' }],
    ['quote.save', { id: `nq-${id}`, projectId: `new-${id}`, lines: [], discountPct: 0, notes: '' }],
  ])

  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await ready(office, `#jobs/job-${id}/quote`)
  const draft = office.getByRole('form', { name: 'Version 1, a draft' })
  const next = office.getByRole('region', { name: 'Next' })

  // A draft that opens finished is on Client: its Send and the PDF, what it comes to and that it's saved, and a pencil to edit.
  await expect(next.getByRole('button', { name: 'Generate PDF' })).toBeVisible()
  await expect(next.getByRole('button', { name: 'Download PDF' })).toBeVisible()
  await expect(next).toContainText('Before VAT €500.00')
  await expect(next).toContainText('Saved')
  await expect(next.getByRole('button', { name: 'Add crew' })).toHaveCount(0)
  // Its Send is the strip's Send drawn once, in the foot.
  await expect(draft.getByRole('button', { name: 'Generate PDF' })).toBeHidden()

  // One press brings Edit out; the Send goes away with Client, and the round button now shows the person for Client.
  await next.getByRole('button', { name: 'Edit: add kit, crew and more' }).click()
  await expect(next.getByRole('button', { name: 'Add kit', exact: true })).toBeVisible()
  await expect(next.getByRole('button', { name: 'Add crew' })).toBeVisible()
  await expect(next.getByRole('button', { name: 'More to add' })).toBeVisible()
  await expect(next.getByRole('button', { name: 'Generate PDF' })).toHaveCount(0)
  await expect(next.getByRole('button', { name: 'Download PDF' })).toHaveCount(0)

  // Add kit opens the kit picker at the foot of the lines, where its own button opens it, and the line goes on the quote.
  await next.getByRole('button', { name: 'Add kit', exact: true }).click()
  await expect(draft.getByLabel('Kit to add')).toBeFocused()
  await office.keyboard.type(`2 Bar mic ${id}`)
  await office.keyboard.press('Enter')
  await draft.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(next).toContainText('Before VAT €520.00')
  await expect(next).toContainText('Saved')

  // More opens the rarer ways in at the foot.
  await next.getByRole('button', { name: 'More to add' }).click()
  await expect(draft.getByRole('button', { name: 'Add transport' })).toBeInViewport()

  // The side chosen stays for the visit: away to another tab and back, it's still Edit.
  await office.getByRole('tab', { name: 'Kit', exact: true }).click()
  await office.getByRole('tab', { name: 'Quote', exact: true }).click()
  await expect(next.getByRole('button', { name: 'Add kit', exact: true })).toBeVisible()

  // And back to Client with the same button, now showing the person.
  await next.getByRole('button', { name: 'Client: send the quote and its PDF' }).click()
  await expect(next.getByRole('button', { name: 'Generate PDF' })).toBeVisible()
  await expect(next.getByRole('button', { name: 'Add kit', exact: true })).toHaveCount(0)

  // A quote built from nothing starts on Edit once its first line is in.
  await ready(office, `#jobs/new-${id}/quote`)
  const fresh = office.getByRole('form', { name: 'Version 1, a draft' })
  await fresh.getByRole('button', { name: 'Add kit', exact: true }).click()
  await office.keyboard.type(`1 Bar mic ${id}`)
  await office.keyboard.press('Enter')
  await fresh.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(next.getByRole('button', { name: 'Add crew' })).toBeVisible()
  await expect(next.getByRole('button', { name: 'Client: send the quote and its PDF' })).toBeVisible()
  await office.context().close()

  // A desk keeps Next in the job's head as it was: the Send, with no sides to turn.
  const desk = await (await browser.newContext({ viewport: deskSize })).newPage()
  await ready(desk, `#jobs/job-${id}/quote`)
  await expect(desk.getByRole('region', { name: 'Next' }).getByRole('button', { name: 'Generate PDF' })).toBeVisible()
  await expect(desk.getByRole('button', { name: 'Edit: add kit, crew and more' })).toHaveCount(0)
  await desk.context().close()
})
