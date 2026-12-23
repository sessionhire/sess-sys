import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test'
import { spanLabel } from '../shared/src/jobs.ts'
import { moveWords } from '../shared/src/quoted-job.ts'

/**
 * A job that moves after its quote went (ADR 0307; audit of 22 December 2026, finding 4). A quote used to be drawn from the
 * job as it was that minute, so a job made longer put its new days on the client's page at the old price, ready to accept, and
 * nothing told the office. Now a version keeps the days, the venue and the client it went for, and the app says when the job
 * has moved since: on the quote and beside Next, under To follow up, on Home and To do, until the quote is amended or left as
 * it is.
 *
 * Made without the made-up data, on jobs of its own, so it can be beside other tests' jobs on the lists.
 */

type Command = [string, Record<string, unknown>]

const phoneSize = { width: 390, height: 844 }
const deskSize = { width: 1280, height: 900 }
const tag = () => Math.random().toString(36).slice(2, 8)
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/Dublin' })
const over = (from: number, to: number) => ({ name: '', kind: 'gig' as const, phases: [{ id: 'show', name: 'Show', start: day(from), end: day(to) }] })
/** What the office reads of a job made three days longer: "Days: Wed 20 Jan to Sun 24 Jan (5 days), was Wed 20 Jan to Thu 21 Jan (2 days)". */
const longer = () => moveWords(['days'], over(30, 31), over(30, 34), day(0)).map((w) => `${w.label}: ${w.now}, was ${w.was}`)[0]!

async function push(request: APIRequestContext, clientId: string, mutations: Command[]) {
  const createdAt = new Date().toISOString()
  const res = await request.post('/api/sync/push', { data: { clientId, mutations: mutations.map(([name, args], i) => ({ id: `${clientId}-${i}`, name, args, createdAt })) } })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

const line = (id: string, what: string, unitCents: number, days: number, more: Record<string, unknown> = {}) => ({ id, kind: 'other', what, ref: null, group: 'Other', qty: 1, days, unitCents, vat: '23', per: 'day', ...more })

/** A gig of two days for a client at a venue, quoted yesterday: two lines charged for both days, one for a day of its own, and a van charged once. */
const quoted = (id: string): Command[] => [
  ['client.upsert', { id: `client-${id}`, name: `Harbour Company ${id}`, contacts: [], notes: '' }],
  ['venue.upsert', { id: `hall-${id}`, name: `Harbour Hall ${id}`, address: '1 Quay Street, Galway', notes: '' }],
  ['venue.upsert', { id: `works-${id}`, name: `The Print Works ${id}`, address: 'Mill Lane, Galway', notes: '' }],
  ['project.create', { id: `job-${id}`, name: `Harbour launch ${id}`, clientId: `client-${id}`, venueId: `hall-${id}`, status: 'enquiry', kind: 'gig', notes: '' }],
  ['phase.add', { id: `show-${id}`, projectId: `job-${id}`, name: 'Show', start: day(30), end: day(31), venueId: null, notes: '' }],
  [
    'quote.save',
    {
      id: `quote-${id}`,
      projectId: `job-${id}`,
      lines: [
        line(`pa-${id}`, 'PA and lights', 90_000, 2),
        line(`stage-${id}`, 'Stage', 33_000, 2),
        line(`drape-${id}`, 'Drape for the speeches', 20_000, 1),
        line(`van-${id}`, 'Van', 12_000, 1, { group: 'Transport', per: 'once' }),
      ],
      discountPct: 0,
      notes: '',
    },
  ],
  ['quote.sent', { id: `quote-${id}`, on: day(-1) }],
]

/** The job made longer or shorter by someone else. */
const runs = (request: APIRequestContext, id: string, from: number, to: number) => push(request, `runs-${tag()}`, [['phase.update', { id: `show-${id}`, start: day(from), end: day(to) }]])

/** The switch that gives a quote its link is off for the other tests, so it's put back whatever becomes of this one. */
test.beforeEach(({ request }) => push(request, `online-${tag()}`, [['quoting.online', { on: true }]]))
test.afterEach(({ request }) => push(request, `offline-${tag()}`, [['quoting.online', { on: false }]]))

async function open(browser: Browser, viewport: { width: number; height: number }, hash: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport })).newPage()
  // Printing is opened and left open, so the sheet can be read.
  await page.addInitScript(() => void (window.print = () => undefined))
  await page.goto(`/${hash}`)
  await upToDate(page)
  return page
}
const upToDate = (page: Page) => expect(page.locator('.conn')).toHaveText('Up to date')
const movedCard = (page: Page) => page.getByRole('region', { name: 'The job has moved since the quote went' })
const next = (page: Page) => page.getByRole('region', { name: 'Next' })
const focused = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent)
/** One thing is asked for at a time: a page has one filled button. */
const filled = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button.primary, a.button.primary')].filter((b) => b.getClientRects().length > 0).map((b) => b.innerText.trim()))
/** The group on To follow up, its list opened in full: the other tests' quotes can be on it too. */
async function followed(page: Page, heading: string) {
  const group = page.getByRole('region', { name: 'To follow up' }).locator('.follow-group').filter({ has: page.getByRole('heading', { name: new RegExp(`^${heading}`) }) })
  const more = group.getByRole('button', { name: /^Show all/ })
  if (await more.isVisible()) await more.click()
  return group
}

test("a sent quote keeps the days it went for, and the office is told the job has moved until it answers", async ({ browser, request }) => {
  const id = tag()
  await push(request, `sent-${id}`, quoted(id))
  const page = await open(browser, phoneSize, `#jobs/job-${id}/quote`)
  const version = page.getByRole('region', { name: 'Version 1', exact: true })
  await expect(version).toContainText('Sent')
  await expect(page.locator('.job-changes')).toHaveCount(0)

  // Someone else makes the job longer. The quote says what moved, and that the client's copy didn't move with it.
  await runs(request, id, 30, 34)
  const card = movedCard(page)
  await expect(card).toContainText('The job has moved since version 1 went to the client.')
  await expect(card.getByRole('listitem')).toHaveText([longer()])
  await expect(card).toContainText('What they have stays as it went, at €3,419.40 including VAT, and they can still accept it on their link.')
  await expect(next(page)).toHaveText('The job has moved since version 1 went to the client: amend the quote below, or leave it as is.')
  await expect.poll(() => filled(page)).toEqual(['Amend quote'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  // The client's page has the two days they were quoted, and so has the paper copy.
  const client = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await client.goto((await card.getByRole('link', { name: 'their link' }).getAttribute('href'))!)
  const facts = client.locator('.facts')
  await expect(facts).toContainText(`${spanLabel({ start: day(30), end: day(31) })} · Harbour Hall ${id}`)
  await expect(facts).not.toContainText(spanLabel({ start: day(30), end: day(34) }))
  await version.getByRole('button', { name: 'Print or save PDF' }).click()
  const sheet = page.locator('.print-sheet.quote-sheet')
  await expect(sheet.locator('.sheet-to')).toContainText(spanLabel({ start: day(30), end: day(31) }))
  await page.evaluate(() => dispatchEvent(new Event('afterprint')))
  await expect(sheet).toHaveCount(0)

  // Wherever else in the job the office is, it's what to do next.
  await page.goto(`/#jobs/job-${id}/crew`)
  await next(page).getByRole('button', { name: 'Check quote: job has moved' }).click()
  await expect(card).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Quote' })).toHaveAttribute('aria-selected', 'true')

  // It leads To follow up, in place of waiting for an answer: nobody is rung about days that have changed.
  await page.goto('/#jobs/money/follow-up')
  await expect((await followed(page, 'Moved since quoted')).getByRole('listitem').filter({ hasText: id })).toContainText(longer())
  await expect((await followed(page, 'Waiting for an answer')).getByRole('listitem').filter({ hasText: id })).toHaveCount(0)
  // Home counts it, and To do has it as a thing to do.
  await page.goto('/#home')
  await page.getByRole('group', { name: 'Show for' }).getByRole('button', { name: 'Company' }).click()
  await expect(page.locator('.standing').getByRole('link', { name: /jobs? ha(s|ve) moved since (it was|they were) quoted/ })).toBeVisible()
  await page.goto('/#home/todo')
  const task = page.getByRole('link', { name: `Check the quote for Harbour launch ${id}: the job has moved` })
  await expect(task).toBeVisible()
  await task.click()

  // The client knew, and the price is the same: left as it is, which stays said on the quote with the way back.
  await card.getByRole('button', { name: 'Leave as is' }).click()
  await expect(card).toHaveCount(0)
  const left = page.locator('.quote-stands')
  await expect(left).toContainText('version 1 as it is on')
  await expect(left).toContainText(`though the job has moved since. ${longer()}.`)
  await expect.poll(() => focused(page)).toBe('Undo: version 1 left as it is')
  await expect(next(page)).not.toContainText('has moved')
  await upToDate(page)
  await page.goto('/#jobs/money/follow-up')
  await expect((await followed(page, 'Waiting for an answer')).getByRole('listitem').filter({ hasText: id })).toHaveCount(1)
  await expect((await followed(page, 'Moved since quoted')).getByRole('listitem').filter({ hasText: id })).toHaveCount(0)

  // Taken back, it's asked again: after the moment it takes to decide, as a press sooner isn't taken.
  await page.goto(`/#jobs/job-${id}/quote`)
  await left.getByRole('button', { name: 'Undo' }).click()
  await expect(card).toBeVisible()
  await expect.poll(() => focused(page)).toBe('Leave as is')
  await page.waitForTimeout(500)
  await card.getByRole('button', { name: 'Leave as is' }).click()
  await expect(left).toBeVisible()

  // That was for the job as it was then. Moved again, to another venue, it's asked again; put back as it was quoted, there's nothing to ask.
  await push(request, `venue-${id}`, [['project.update', { id: `job-${id}`, venueId: `works-${id}` }]])
  await expect(card.getByRole('listitem')).toHaveText([longer(), `Venue: The Print Works ${id}, was Harbour Hall ${id}`])
  await push(request, `back-${id}`, [['project.update', { id: `job-${id}`, venueId: `hall-${id}` }]])
  await runs(request, id, 30, 31)
  await expect(card).toHaveCount(0)
  await expect(left).toHaveCount(0)
})

test('amending it takes the new days line by line, and says before it goes when some are left behind', async ({ browser, request }) => {
  const id = tag()
  await push(request, `amend-${id}`, quoted(id))
  await runs(request, id, 30, 34)
  const page = await open(browser, deskSize, `#jobs/job-${id}/quote`)
  await movedCard(page).getByRole('button', { name: 'Amend quote' }).click()

  // The new version has the old one's lines, and offers them the job's days. The line with a day of its own keeps it.
  const draft = page.getByRole('form', { name: 'Version 2, a draft' })
  const card = page.getByRole('region', { name: 'The job has changed' })
  await expect(card.getByRole('listitem')).toHaveText(['PA and lights: 5 days on the job, 2 on the quote', 'Stage: 5 days on the job, 2 on the quote'])
  await expect(card).toContainText('1 line has days of its own, and stays as it is.')
  await expect(page.getByRole('region', { name: 'What changed since version 1' })).toContainText(longer())

  // Sent as it is, it would be five days at the price of two again: it's asked about first, and Look first goes to the card.
  const send = page.locator('.quote-screen').getByRole('button', { name: 'Generate PDF' }).first()
  await send.click()
  const check = page.locator('.before-it-goes')
  await expect(check).toContainText("2 lines still on the job's old days")
  await check.getByRole('button', { name: 'Look first' }).click()
  await expect.poll(() => focused(page)).toBe('The job has changed')
  await expect(card).toBeInViewport({ ratio: 1 })

  await card.getByRole('button', { name: 'Update the quote' }).click()
  await expect(card).toHaveCount(0)
  await expect(draft.getByLabel('Line 1: days')).toHaveValue('5')
  await expect(draft.getByLabel('Line 2: days')).toHaveValue('5')
  await expect(draft.getByLabel('Line 3: days')).toHaveValue('1')
  await expect(draft.locator('.save-state')).toHaveText('Saved')

  // It goes for five days, at five days' price, and the client's page says so.
  await send.click()
  await expect(page.getByRole('region', { name: 'Version 2', exact: true })).toContainText('Sent')
  await expect(page.locator('.job-changes')).toHaveCount(0)
  const client = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await client.goto((await page.getByRole('link', { name: 'Open it as they see it' }).getAttribute('href'))!)
  await expect(client.locator('.facts')).toContainText(spanLabel({ start: day(30), end: day(34) }))
})
