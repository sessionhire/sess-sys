import { expect, test, type APIRequestContext, type Page } from './test.js'
import { showEveryLine } from './client-shows.ts'

/**
 * The phone's quote bar (ADR 0261): on a job's Quote tab with a draft open, Next carries what the quote comes to and how it
 * stands, and one of two sides: Edit (Add kit, Add crew, More) or Client (the Send and the PDF). One round button at the end shows
 * the side that's away and brings it out. A quote opens on Edit, and the page follows the side (ADR 0262): Client is the quote as
 * the client gets it, with the Send under it. A desk keeps its Next in the head, unchanged.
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

  // A quote opens on Edit, where it's changed (ADR 0262): Add kit under the thumb and the lines on the page.
  await expect(next.getByRole('button', { name: 'Add kit', exact: true })).toBeVisible()
  await expect(draft.getByLabel('Line 1: how many')).toBeVisible()
  await expect(next.getByRole('button', { name: 'Generate PDF' })).toHaveCount(0)
  // One press brings Client out: its Send and the PDF, what it comes to and that it's saved, and a pencil to edit.
  await next.getByRole('button', { name: 'Client: send the quote and its PDF' }).click()
  await expect(next.getByRole('button', { name: 'Generate PDF' })).toBeVisible()
  await expect(next.getByRole('button', { name: 'Download PDF' })).toBeVisible()
  await expect(next).toContainText('Before VAT €500.00')
  await expect(next).toContainText('Saved')
  await expect(next.getByRole('button', { name: 'Add crew' })).toHaveCount(0)
  // Its Send is the strip's Send drawn once, in the foot.
  await expect(draft.getByRole('button', { name: 'Generate PDF' })).toBeHidden()
  // The page follows the side (ADR 0262). Client is the quote as the client gets it, read only, with Send and its ways under it.
  const asSent = draft.getByRole('group', { name: 'The quote as the client gets it' })
  // The client is shown each group's total alone until the office turns the line items on (ADR 0295).
  await expect(asSent.locator('.quote-lines')).toContainText('Other€500.00')
  await expect(asSent.locator('.quote-lines')).not.toContainText('PA system')
  await expect(draft.getByRole('switch', { name: /^Price each/ })).toBeDisabled()
  await showEveryLine(draft)
  await expect(asSent).toContainText('PA system')
  await expect(asSent.locator('.quote-lines')).toContainText('€500.00 a day')
  await expect(asSent).toContainText('€615.00')
  await expect(asSent).toContainText(`Bar ${id}`)
  await expect(draft.getByRole('heading', { name: 'Send' })).toBeVisible()
  await expect(draft.getByRole('button', { name: 'Mark accepted…' })).toBeVisible()
  await expect(draft.getByLabel('Line 1: how many')).toBeHidden()
  await expect(draft.getByRole('group', { name: 'Add to the quote' })).toBeHidden()
  await expect(draft.getByLabel('Notes for the client')).toBeHidden()

  // One press brings Edit out; the Send goes away with Client, and the round button now shows the person for Client.
  await next.getByRole('button', { name: 'Edit: add kit, crew and more' }).click()
  await expect(next.getByRole('button', { name: 'Add kit', exact: true })).toBeVisible()
  await expect(next.getByRole('button', { name: 'Add crew' })).toBeVisible()
  await expect(next.getByRole('button', { name: 'More to add' })).toBeVisible()
  await expect(next.getByRole('button', { name: 'Generate PDF' })).toHaveCount(0)
  await expect(next.getByRole('button', { name: 'Download PDF' })).toHaveCount(0)
  // Edit is the lines, the ways to add and the terms; the Send is away with Client, and the page says where.
  await expect(draft.getByLabel('Line 1: how many')).toBeVisible()
  await expect(draft.getByLabel('Notes for the client')).toBeVisible()
  await expect(asSent).toHaveCount(0)
  await expect(draft.getByRole('heading', { name: 'Send' })).toBeHidden()
  await expect(draft.getByRole('button', { name: 'Mark accepted…' })).toBeHidden()
  await expect(draft).toContainText('Sending, the PDF and the client’s answer are on the Client side.')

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
  await expect(asSent).toContainText(`Bar mic ${id}`)
  // The page has its own way to each side, and the bar goes with it.
  await asSent.getByRole('button', { name: 'go back to Edit' }).click()
  await expect(next.getByRole('button', { name: 'Add kit', exact: true })).toBeVisible()
  await draft.getByRole('button', { name: 'See it as the client gets it' }).click()
  await expect(next.getByRole('button', { name: 'Generate PDF' })).toBeVisible()
  await expect(asSent).toBeVisible()
  // What the Send finds to look at leads to its line, on Edit.
  await next.getByRole('button', { name: 'Edit: add kit, crew and more' }).click()
  await draft.getByLabel(/^Line 1: price/).fill('')
  await draft.getByLabel(/^Line 1: price/).blur()
  await expect(next).toContainText('Saved')
  await next.getByRole('button', { name: 'Client: send the quote and its PDF' }).click()
  await next.getByRole('button', { name: 'Generate PDF' }).click()
  await draft.getByRole('button', { name: 'Look first' }).click()
  await expect(next.getByRole('button', { name: 'Add kit', exact: true })).toBeVisible()
  await expect(asSent).toHaveCount(0)

  // A quote built from nothing is on Edit too, once its first line is in.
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
  // The strip that stays in view has the switch between the sides (ADR 0263). It opens on Edit: the lines, and the ways to add
  // beside the switch, each opening at the foot of the lines.
  const whole = desk.getByRole('form', { name: 'Version 1, a draft' })
  const strip = whole.getByRole('group', { name: 'What it comes to' })
  const sides = strip.getByRole('group', { name: 'Side of the quote' })
  await expect(sides.getByRole('button', { name: 'Edit' })).toHaveAttribute('aria-pressed', 'true')
  await expect(whole.getByLabel('Line 1: how many')).toBeVisible()
  await expect(whole.getByRole('heading', { name: 'Send' })).toBeHidden()
  await strip.getByRole('button', { name: 'Add kit', exact: true }).click()
  await expect(whole.getByLabel('Kit to add')).toBeFocused()
  await desk.keyboard.press('Escape')
  await strip.getByRole('button', { name: 'More to add' }).click()
  await expect(whole.getByRole('button', { name: 'Add transport' })).toBeInViewport()
  // Client: the quote as the client gets it in place of the lines, the strip still there, and the Send section beside it.
  await sides.getByRole('button', { name: 'Client' }).click()
  await expect(sides.getByRole('button', { name: 'Client' })).toHaveAttribute('aria-pressed', 'true')
  await expect(whole.getByRole('group', { name: 'The quote as the client gets it' })).toContainText('PA system')
  await expect(strip).toContainText('Before VAT')
  await expect(strip.getByRole('button', { name: 'Add kit', exact: true })).toHaveCount(0)
  await expect(whole.getByRole('heading', { name: 'Send' })).toBeVisible()
  await expect(whole.getByRole('button', { name: 'Download PDF' })).toHaveCount(1)
  await expect(whole.getByLabel('Line 1: how many')).toBeHidden()
  await sides.getByRole('button', { name: 'Edit' }).click()
  await expect(whole.getByLabel('Line 1: how many')).toBeVisible()
  await expect(strip.getByRole('button', { name: 'Add kit', exact: true })).toBeVisible()
  // The switch stays under the pointer that pressed it, and each side keeps its place (ADR 0264). In a window short enough for
  // the strip to be stuck to the top, a press leaves the switch where it was; Client starts from its top under the strip, and
  // back on Edit the page is where it was left.
  await desk.setViewportSize({ width: 1280, height: 360 })
  await whole.getByRole('button', { name: 'Add crew' }).last().scrollIntoViewIfNeeded()
  await desk.evaluate(() => window.scrollBy(0, 40))
  const switchTop = async () => Math.round((await sides.boundingBox())!.y)
  const left = { y: await desk.evaluate(() => Math.round(window.scrollY)), top: await switchTop() }
  await sides.getByRole('button', { name: 'Client' }).click()
  const deskSent = whole.getByRole('group', { name: 'The quote as the client gets it' })
  await expect(deskSent).toBeVisible()
  expect(await switchTop()).toBe(left.top)
  await expect(deskSent.getByText('This is what the client gets.')).toBeInViewport()
  await sides.getByRole('button', { name: 'Edit' }).click()
  await expect(whole.getByLabel('Line 1: how many')).toBeAttached()
  await expect(deskSent).toHaveCount(0)
  expect(await switchTop()).toBe(left.top)
  expect(await desk.evaluate(() => Math.round(window.scrollY))).toBe(left.y)
  await desk.context().close()
})

test("on a small laptop a long quote keeps one row at the top: the switch, the ways to add and what it comes to", async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const show = dayFromNow(30)
  const lines = Array.from({ length: 24 }, (_, i) => ({ id: `r${i}-${id}`, kind: 'other', what: `Row ${i + 1}`, ref: null, group: 'Other', qty: 1, days: 1, unitCents: i === 0 ? 0 : 10_000, vat: '23', per: 'once' }))
  await push(request, id, [
    ['project.create', { id: `job-${id}`, name: `Long ${id}`, clientId: null, venueId: null, status: 'enquiry', notes: '' }],
    ['phase.add', { id: `show-${id}`, projectId: `job-${id}`, name: 'Show', start: show, end: show, venueId: null, notes: '' }],
    ['quote.save', { id: `q-${id}`, projectId: `job-${id}`, lines, discountPct: 0, notes: '' }],
  ])
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage()
  await ready(page, `#jobs/job-${id}/quote`)
  const draft = page.getByRole('form', { name: 'Version 1, a draft' })
  const strip = draft.getByRole('group', { name: 'What it comes to' })
  const chip = strip.getByRole('button', { name: '1 line with no price' })
  const held = strip.locator('.quote-held')
  // At the top of the page the whole strip is there, and the row has no second copy of the figure showing.
  await expect(chip).toBeVisible()
  await expect(held).toHaveCSS('opacity', '0')

  // Down the lines only its last row stays: under a quarter of the screen, where the whole strip took two fifths (ADR 0389).
  await draft.getByLabel('Line 14: how many').scrollIntoViewIfNeeded()
  await page.mouse.move(500, 500)
  await page.mouse.wheel(0, 500)
  await expect(held).toHaveCSS('opacity', '1')
  await expect(held).toContainText('€2,300.00')
  await expect(held).toContainText('Saved')
  const foot = async () => Math.round(await strip.evaluate((el) => el.getBoundingClientRect().bottom))
  expect(await foot()).toBeLessThan(190)
  await expect(strip.getByRole('button', { name: 'Add kit', exact: true })).toBeInViewport()
  // What has gone up behind the bar can't be tabbed to there; the figures are still said.
  await expect(chip).toBeHidden()
  await expect(strip.getByRole('button', { name: 'Generate PDF' })).toHaveCount(0)
  await expect(strip).toContainText('Total')

  // Client has its Send in the row, beside who it goes to, and the row is the same height.
  const edit = await foot()
  await strip.getByRole('button', { name: 'Client' }).click()
  await expect(strip.getByRole('button', { name: 'Generate PDF' })).toBeInViewport()
  expect(await foot()).toBe(edit)
  await strip.getByRole('button', { name: 'Edit' }).click()

  // Back at the top, the whole strip again.
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(chip).toBeVisible()
  await expect(held).toHaveCSS('opacity', '0')
  await page.context().close()
})
