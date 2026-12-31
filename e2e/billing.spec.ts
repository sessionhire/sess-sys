import { expect, test, type APIRequestContext, type Browser, type Page } from './test.js'

/**
 * A job that ended and was never billed (ADR 0306; audit of 22 December 2026, finding 3). Nothing in the app said so: Home
 * listed a finished job under Just finished without a word about money, and Money asked only after the quotes a client had
 * accepted. Now every job quoted from 1 January 2027 that's over with no invoice marked is on Money and counted on Home,
 * whatever became of its quote, until it's invoiced or the office says why it has none.
 *
 * Only jobs quoted from that day are followed, so the browser is moved into January until the month itself comes. The other
 * tests share this server, and their jobs can be in the list too: each job here is looked for by its own name.
 */

const phoneSize = { width: 390, height: 844 }
const tag = () => Math.random().toString(36).slice(2, 8)
const now = new Date(Math.max(Date.parse('2027-01-14T10:00:00Z'), Date.now()))
/** A day so many from the browser's own: 4 January at the soonest for a quote sent ten days before it. */
const day = (n: number) => new Date(now.getTime() + n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/Dublin' })

async function push(request: APIRequestContext, clientId: string, mutations: [string, Record<string, unknown>][]) {
  const createdAt = new Date().toISOString()
  const res = await request.post('/api/sync/push', { data: { clientId, mutations: mutations.map(([name, args], i) => ({ id: `${clientId}-${i}`, name, args, createdAt })) } })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

/** A confirmed job over some days, with one quote sent on a day and, unless the client never answered, accepted the day after. */
function job(id: string, name: string, days: [string, string], quote?: { cents: number; sent: string; accepted?: string }): [string, Record<string, unknown>][] {
  return [
    ['project.create', { id, name, clientId: null, venueId: null, status: 'confirmed', kind: 'gig', notes: '' }],
    ['phase.add', { id: `${id}-show`, projectId: id, name: 'Show', start: days[0], end: days[1], venueId: null, notes: '' }],
    ...(quote
      ? ([
          ['quote.save', { id: `${id}-q`, projectId: id, lines: [{ id: `${id}-l`, kind: 'other', what: 'PA and lights', ref: null, group: 'Other', qty: 1, days: 1, unitCents: quote.cents, vat: '23' }], discountPct: 0, notes: '' }],
          ['quote.sent', { id: `${id}-q`, on: quote.sent }],
          ...(quote.accepted ? [['quote.answer', { id: `${id}-q`, answer: 'accepted', on: quote.accepted }]] : []),
        ] as [string, Record<string, unknown>][])
      : []),
  ]
}

/** A phone in January. The server keeps its own day, so a job said to be put in the app on a day has that told to the phone. */
async function phone(browser: Browser, madeOn?: { id: string; on: string }): Promise<Page> {
  const page = await (await browser.newContext({ viewport: phoneSize, ...(madeOn ? { serviceWorkers: 'block' as const } : {}) })).newPage()
  await page.clock.setFixedTime(now)
  if (madeOn)
    await page.route('**/api/sync/pull**', async (route) => {
      // A pull still on its way when the test ends finds the page closed: nothing to answer.
      const response = await route.fetch().catch(() => null)
      if (!response) return
      const pulled = (await response.json()) as { changes: { entity: string; id: string; data?: { madeOn?: string } }[] }
      for (const c of pulled.changes) if (c.entity === 'project' && c.id === madeOn.id && c.data) c.data.madeOn = madeOn.on
      await route.fulfill({ response, json: pulled }).catch(() => undefined)
    })
  return page
}

const upToDate = (page: Page) => expect(page.getByRole('status')).toHaveText('Up to date')
const toFollow = (page: Page) => page.getByRole('region', { name: 'To follow up' })
const heading = (page: Page) => toFollow(page).getByRole('heading', { name: /^Ended, not billed/ })
/** How many the heading says are still to bill. */
const toBill = async (page: Page) => Number((await heading(page).textContent())!.match(/\((\d+)\)/)![1])
/** The list in full: from January the other tests' jobs can be in it too, and past eight it folds. */
const openAll = async (page: Page) => {
  await expect(heading(page)).toBeVisible()
  const more = toFollow(page).getByRole('button', { name: /^Show all \d+ jobs$/ })
  if (await more.isVisible()) await more.click()
}
const focused = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('aria-label'))

test('a job that ended and was never billed waits on Money and Home until the office says why, whatever became of its quote', async ({ browser, request }) => {
  const id = tag()
  await push(request, `bill-${id}`, [
    ...job(`hire-${id}`, `Rowing club PA ${id}`, [day(-9), day(-8)]),
    ...job(`dinner-${id}`, `Winter dinner ${id}`, [day(-7), day(-7)], { cents: 88000, sent: day(-10) }),
    ...job(`launch-${id}`, `Harbour launch ${id}`, [day(-6), day(-5)], { cents: 246000, sent: day(-10), accepted: day(-9) }),
    // Still to come; and quoted while the app ran beside the system it takes over from, which is where that one is billed.
    ...job(`next-${id}`, `Trade show ${id}`, [day(20), day(21)], { cents: 940000, sent: day(-10), accepted: day(-9) }),
    ...job(`old-${id}`, `New Year ceilidh ${id}`, [day(-13), day(-13)], { cents: 140000, sent: '2026-12-10', accepted: '2026-12-12' }),
  ])
  const page = await phone(browser, { id: `hire-${id}`, on: day(-12) })
  await page.goto('/#jobs/money/follow-up')
  await upToDate(page)
  await openAll(page)

  // Each that's over, the longest first, with what it has to go on: no quote at all, one nobody answered, one the client accepted.
  const rows = toFollow(page).locator('li', { hasText: id }).filter({ hasText: / · ended / })
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toContainText(`Rowing club PA ${id}`)
  await expect(rows.nth(0)).toContainText('No quote · ended')
  await expect(rows.nth(1)).toContainText(`Winter dinner ${id}`)
  await expect(rows.nth(1)).toContainText('version 1 · €880.00')
  await expect(rows.nth(1)).toContainText('Quote sent, no answer recorded · ended')
  await expect(rows.nth(2)).toContainText('Accepted, not invoiced · ended')
  await expect(toFollow(page)).not.toContainText(`Trade show ${id}`)
  await expect(toFollow(page)).not.toContainText(`New Year ceilidh ${id}`)
  const waiting = await toBill(page)
  expect(waiting).toBeGreaterThanOrEqual(3)

  // Said in one press: the job keeps its place with the way back, so the next press down the list is still about the next job.
  await rows.nth(1).getByRole('button', { name: 'Nothing to charge' }).click()
  await expect(rows.nth(1)).toContainText(`Winter dinner ${id}`)
  await expect(rows.nth(1)).toContainText('Nothing to charge · ended')
  await expect(rows).toHaveCount(3)
  await expect.poll(() => toBill(page)).toBe(waiting - 1)
  await expect.poll(() => focused(page)).toBe(`Undo: Winter dinner ${id}, nothing to charge`)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  // Undone where it was said, with the focus back on the answers: after the moment it takes to decide, as a press sooner isn't taken.
  await page.waitForTimeout(500)
  await rows.nth(1).getByRole('button', { name: 'Undo' }).click()
  await expect(rows.nth(1)).toContainText('Quote sent, no answer recorded · ended')
  await expect.poll(() => toBill(page)).toBe(waiting)
  await expect.poll(() => focused(page)).toBe(`Billed elsewhere: Winter dinner ${id}`)

  // Two quick presses are one answer: the second lands where Undo has just come, and isn't taken as one.
  await rows.nth(0).getByRole('button', { name: 'Billed elsewhere' }).dblclick()
  await expect(rows.nth(0)).toContainText('Billed elsewhere · ended')
  await expect.poll(() => toBill(page)).toBe(waiting - 1)
  await expect(rows.nth(0).getByRole('button', { name: 'Undo' })).toBeVisible()
  await expect(page.getByRole('status')).toHaveText('Up to date')

  // Home counts what's left, and says it of the job itself under Just finished. The way there and back leaves the answered one out.
  await page.goto('/#home')
  await page.getByRole('group', { name: 'Show for' }).getByRole('button', { name: 'Company' }).click()
  await expect(page.locator('.standing').getByRole('link', { name: /jobs? ended, not billed/ })).toContainText(String(waiting - 1))
  // Beside the money too, where a director looks: their Home folds the housekeeping, and its counts, away.
  await expect(page.locator('.money-facts').getByRole('link', { name: /jobs? ended, not billed/ })).toHaveText(new RegExp(`^${waiting - 1} jobs? ended, not billed$`))
  const finished = page.locator('.job-list li')
  await expect(finished.filter({ hasText: `Harbour launch ${id}` })).toContainText('Not billed yet')
  // The answered one and the one billed in the old system have nothing left to do, so they aren't listed at all (finding 17).
  await expect(finished.filter({ hasText: `Rowing club PA ${id}` })).toHaveCount(0)
  await expect(finished.filter({ hasText: `New Year ceilidh ${id}` })).toHaveCount(0)
  await page.locator('.standing').getByRole('link', { name: /jobs? ended, not billed/ }).click()
  await openAll(page)
  await expect(rows).toHaveCount(2)
  await expect(toFollow(page)).not.toContainText(`Rowing club PA ${id}`)
})

test("the job's own Quote tab asks the same, and marking it invoiced or saying why settles it", async ({ browser, request }) => {
  const id = tag()
  await push(request, `settle-${id}`, [
    ...job(`gala-${id}`, `Winter gala ${id}`, [day(-6), day(-5)], { cents: 246000, sent: day(-10), accepted: day(-9) }),
    ...job(`fete-${id}`, `School fete ${id}`, [day(-4), day(-4)], { cents: 60000, sent: day(-10), accepted: day(-9) }),
    ...job(`tour-${id}`, `Autumn tour ${id}`, [day(-14), day(-13)], { cents: 90000, sent: '2026-12-10', accepted: '2026-12-12' }),
  ])
  const page = await phone(browser)

  // The job says it with its steps, and the row there opens the tab that asks.
  await page.goto(`/#jobs/gala-${id}`)
  await upToDate(page)
  const invoice = page.getByRole('list', { name: 'Invoice' })
  await expect(invoice).toContainText('Not billed yet · ended')
  await invoice.getByRole('link').click()
  const asked = page.getByRole('region', { name: 'Not billed yet' })
  await expect(asked).toContainText('The client said yes, and the job ended')

  // Marked invoiced where every invoice is, it's asked no more, here or on Money.
  const records = page.getByRole('region', { name: 'What happened' })
  await records.getByLabel('Invoice number').fill('SH-2001')
  await records.getByRole('button', { name: 'Mark invoiced' }).click()
  await expect(asked).toHaveCount(0)
  await expect(records).toContainText('SH-2001')

  // The next was a favour. What was said stays with the job, with what it changes and the way back; there's no invoice to ask for.
  await page.goto(`/#jobs/fete-${id}/quote`)
  await asked.getByRole('button', { name: 'Nothing to charge' }).click()
  const said = page.getByRole('region', { name: 'Nothing to charge' })
  await expect(said).toContainText(/Marked on .+\. Its quote isn't counted on Money\./)
  await expect.poll(() => focused(page)).toBe(`Take it back: School fete ${id}, nothing to charge`)
  await expect(records.getByRole('button', { name: 'Mark invoiced' })).toHaveCount(0)
  await upToDate(page)
  await page.goto('/#jobs/money/owed')
  const owed = page.getByRole('region', { name: 'Accepted, unpaid' })
  await expect(owed).toContainText('billed outside the app')
  await page.goto(`/#jobs/fete-${id}/quote`)
  await said.getByRole('button', { name: 'Take it back' }).click()
  await expect(asked).toBeVisible()
  await expect(records.getByRole('button', { name: 'Mark invoiced' })).toBeVisible()

  // One quoted before the app took the billing over isn't asked about, and says why, though its invoice can be kept here too.
  await page.goto(`/#jobs/tour-${id}/quote`)
  await expect(records).toContainText('Not here: quoted before 1 January 2027')
  await expect(asked).toHaveCount(0)
  await expect(records.getByRole('button', { name: 'Mark invoiced' })).toBeVisible()

  await page.goto('/#jobs/money/follow-up')
  await openAll(page)
  await expect(toFollow(page)).toContainText(`School fete ${id}`)
  await expect(toFollow(page)).not.toContainText(`Winter gala ${id}`)
  await expect(toFollow(page)).not.toContainText(`Autumn tour ${id}`)
})

test('a head of department, who is not sent money, is never told a job was not billed', async ({ browser, request }) => {
  // This server isn't told the persona, so the device holds the quotes as a director's would: the app's own checks keep it back.
  const id = tag()
  // Its kit was never checked back, so it is still someone's: a job with nothing left to do isn't listed for a head (finding 17).
  await push(request, `head-${id}`, [
    ...job(`ball-${id}`, `Spring ball ${id}`, [day(-6), day(-5)], { cents: 246000, sent: day(-10), accepted: day(-9) }),
    ['model.create', { id: `wash-${id}`, name: `Wash light ${id}`, department: 'lighting', category: '', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }],
    ['kit.add', { id: `k-${id}`, projectId: `ball-${id}`, phaseId: null, modelId: `wash-${id}`, qty: 2, subhireQty: 0, supplier: '', notes: '' }],
  ])
  const page = await phone(browser)
  await page.route('**/api/me', (route) => route.fulfill({ json: { auth: 'passcode', role: 'head' } }))
  await page.route('**/api/auth/preview', (route) => route.fulfill({ json: { role: 'head' } }))
  await page.goto('/')
  await page.getByRole('button', { name: /^Head of department/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  await page.getByRole('group', { name: 'Show for' }).getByRole('button', { name: 'Company' }).click()
  await expect(page.locator('.job-list li', { hasText: `Spring ball ${id}` })).toBeVisible()
  await expect(page.locator('.job-list li', { hasText: `Spring ball ${id}` })).not.toContainText('billed')
  await expect(page.locator('.standing').getByRole('link', { name: /not billed/ })).toHaveCount(0)
  await page.goto(`/#jobs/ball-${id}`)
  await expect(page.getByRole('heading', { level: 1, name: `Spring ball ${id}` })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Invoice' })).toHaveCount(0)
  await expect(page.locator('main, body').first()).not.toContainText('Not billed yet')
})
