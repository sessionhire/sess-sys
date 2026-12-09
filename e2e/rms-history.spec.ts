import { expect, test, type Page } from '@playwright/test'

/**
 * Current RMS's history put to use (ADR 0092): the office matches past quotes to jobs, linking all the sure ones in a
 * press; a job's quote shows its past quotes and how its client's went; and a line being priced shows what it was last
 * charged, to the client and to anyone, with a press to use it. The server's answers are stood in for, since the copy
 * of Current RMS comes from a real account; the made-up data (ADR 0019) gives the job.
 */

const phoneSize = { width: 390, height: 844 }
const fresh = { data: { confirm: 'delete everything' } }

const opp = (id: number, number: string, subject: string, client: string, state: string, status: string, on: string, netCents: number) => ({
  id,
  number,
  subject,
  client,
  state,
  status,
  startsAt: `${on}T10:00:00.000Z`,
  endsAt: `${on}T10:00:00.000Z`,
  netCents,
})

test('the office matches past quotes to jobs and prices a line from what it was last charged', async ({ browser, request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()

  let posted: unknown
  await office.route('**/api/rms/matches', (route) => {
    if (route.request().method() === 'POST') {
      posted = route.request().postDataJSON()
      return route.fulfill({ json: { linked: 1 } })
    }
    return route.fulfill({
      json: {
        rows: [
          { opportunity: opp(1, '1043', 'Liffey Brands launch', 'Liffey Brands', 'Order', 'Completed', '2026-03-01', 204000), linked: null, suggested: { opportunityId: 1, projectId: 'p1', sure: true, candidates: [{ projectId: 'p1', score: 7 }, { projectId: 'p2', score: 0 }] } },
          { opportunity: opp(2, '1001', 'Expo stand', 'Other Co', 'Quotation', 'Provisional', '2026-02-01', 50000), linked: null, suggested: { opportunityId: 2, projectId: null, sure: false, candidates: [] } },
          { opportunity: opp(3, '1077', 'Awards night', 'Long Name Co', 'Quotation', 'Provisional', '2026-03-01', 90000), linked: null, suggested: { opportunityId: 3, projectId: null, sure: false, candidates: [{ projectId: 'p3', score: 2 }, { projectId: 'p2', score: 0 }] } },
        ],
        jobs: {
          p1: { name: 'Liffey Brands Launch', client: 'Liffey Brands', start: '2026-03-01', end: '2026-03-02' },
          p2: { name: 'Gala', client: '', start: '2026-03-01', end: '2026-03-01' },
          p3: { name: 'The Annual Dublin Hospitality and Tourism Industry Awards Night Gala Dinner and After Party', client: 'The Irish Hospitality Institute Events Department', start: '2026-03-01', end: '2026-03-03' },
        },
      },
    })
  })
  await office.goto('/#jobs/money/current-rms/match')
  await expect(office.getByRole('heading', { name: 'Match past quotes to our jobs' })).toBeVisible()
  await expect(office.getByText('0 linked, 2 to check, 1 with no job of ours on those days.')).toBeVisible()
  await expect(office.getByLabel('Job for Liffey Brands launch')).toHaveValue('p1')
  // A job with a long name makes a long choice; the choice keeps to the page, so the page never grows wider than the phone.
  const long = office.getByLabel('Job for Awards night')
  await expect(long).toBeVisible()
  expect((await long.boundingBox())!.width).toBeLessThanOrEqual(phoneSize.width)
  expect(await office.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phoneSize.width)
  await office.getByRole('button', { name: 'Link the 1 sure one' }).click()
  await expect(office.getByRole('status').filter({ hasText: 'Linked' })).toHaveText('Linked 1 sure one.')
  expect(posted).toEqual({ links: [{ opportunityId: 1, projectId: 'p1' }] })
  await office.getByRole('button', { name: /No job found/ }).click()
  await expect(office.getByText('No job of ours on those days.', { exact: true })).toBeVisible()

  // The job's quote: its past quote and how the client's went, and each line's last price.
  await office.route(/\/api\/rms\/jobs\//, (route) =>
    route.fulfill({
      json: {
        opportunities: [opp(1, '1043', 'Liffey Brands launch', 'Liffey Brands', 'Order', 'Completed', '2026-03-01', 204000)],
        client: { client: 'Liffey Brands', quotes: 4, ahead: 3, decided: 4, winPct: 75, discountPct: 5, aheadCents: 600000, lastOn: '2026-03-01' },
      },
    })
  )
  await office.route('**/api/rms/last-charged', (route) =>
    route.fulfill({
      json: {
        'robe spiider': {
          client: { priceCents: 5000, unitCents: 4500, discountPct: 10, rate: 'Weekly Rate', client: 'Liffey Brands', number: '1043', opportunityId: 1, on: '2026-03-01' },
          any: { priceCents: 6000, unitCents: 6000, discountPct: 0, rate: '', client: 'Other Co', number: '1050', opportunityId: 9, on: '2026-04-01' },
        },
      },
    })
  )
  await office.goto('/#jobs')
  await office.locator('.job-row', { hasText: 'Liffey Brands Launch' }).click()
  await office.getByRole('tab', { name: 'Quote' }).click()
  await office.getByRole('button', { name: 'Build from job' }).click()
  const rms = office.getByRole('region', { name: 'In Current RMS' })
  await expect(rms).toContainText('Liffey Brands: Went ahead with 3 of 4 (75%) · usually 5% off')
  await expect(rms.getByRole('link', { name: /Liffey Brands launch/ })).toHaveAttribute('href', '#jobs/money/current-rms/1')

  const draft = office.getByRole('form', { name: 'Version 1, a draft' })
  // Once the server has the new draft: "Saved on this device" turning to "Saved" moves the lines up a little, and a press
  // made as they move lands beside the line.
  await expect(draft.locator('.save-state')).toHaveText('Saved')
  await draft.getByRole('button', { name: 'Line 1: Robe Spiider, change it' }).click()
  const last = draft.getByLabel('Line 1: last charged in Current RMS')
  await expect(last).toContainText('Last charged to Liffey Brands: €50.00 on the weekly rate, 10% off')
  await expect(last).toContainText('Last to anyone: €60.00')
  await last.getByRole('button', { name: 'Use €50.00' }).click()
  await expect(draft.getByLabel('Line 1: price')).toHaveValue('50')
  await expect(last.getByRole('button', { name: /Use/ })).toHaveCount(0)

  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

/** Past quote 7, "Expo stand", as Current RMS would send it: four SM58s the stock list holds, mic stands charged nothing, an engineer. */
async function expoStand(office: Page) {
  const expo = { ...opp(7, '1077', 'Expo stand', 'Other Co', 'Quotation', 'Provisional', '2027-02-01', 65000), endsAt: '2027-02-02T10:00:00.000Z' }
  const line = (id: number, path: string, more: Record<string, unknown>) => ({
    id, opportunityId: 7, path, kind: 'Principal', transaction: 'Rental', itemType: 'Product', itemId: null, name: '', description: '', quantity: 1, priceCents: 0,
    discountPct: 0, chargeableDays: 2, rateDefinition: '', period: '', unitCents: 0, totalCents: 0, taxCents: 0, subRent: false, startsAt: null, endsAt: null, ...more,
  })
  await office.route(/\/api\/rms\/opportunities\?/, (route) => route.fulfill({ json: { opportunities: [expo], total: 1, links: {} } }))
  await office.route('**/api/rms/opportunities/7', (route) =>
    route.fulfill({
      json: {
        opportunity: { ...expo, venue: '', grossCents: 0, rentalCents: 0, saleCents: 0, serviceCents: 0, surchargeCents: 0, taxCents: 0, undiscountedCents: 0, chargeableDays: 2, discountCategory: '', priceCategory: '', tags: [], createdAt: null, updatedAt: null },
        lines: [
          line(1, '0001', { kind: 'Group', name: 'Audio', transaction: '', itemType: '' }),
          line(2, '0001-0001', { name: 'Shure SM58', quantity: 4, priceCents: 1500, discountPct: 10, rateDefinition: '3 Day Week Rate', unitCents: 2700, totalCents: 10800 }),
          line(3, '0001-0002', { name: 'Mic stand', quantity: 4 }),
          line(4, '0002', { transaction: 'Service', itemType: 'Service', name: 'Sound engineer', priceCents: 27100, unitCents: 54200, totalCents: 54200 }),
        ],
        job: null,
      },
    })
  )
}

test('a past quote opened before this device has its copy waits for it, so its lines still find their products', async ({ browser, request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await expoStand(office)
  // The device's first copy held back, as a slow connection holds it, while the past quote itself has arrived.
  let arrive = () => {}
  const held = new Promise<void>((done) => (arrive = done))
  await office.route('**/api/sync/pull**', async (route) => {
    await held
    await route.continue().catch(() => undefined)
  })

  await office.goto('/#jobs/money/current-rms/7/job')
  await expect(office.getByRole('region', { name: 'Lines', exact: true })).toContainText('Shure SM58')
  const form = office.getByRole('region', { name: 'Make a job from this' })
  // Matched now it would find nothing in a stock list that isn't here yet, and the form matches once: it waits, and says so.
  await expect(form).toContainText('Still catching up')
  await expect(form.getByLabel("What's the job?")).toHaveCount(0)

  arrive()
  await expect(form.getByLabel("What's the job?")).toHaveValue('Expo stand')
  await expect(form.getByRole('region', { name: 'Lines for the quote' })).toContainText('1 of 1 kit line found in the stock list')
  await expect(form.getByRole('button', { name: 'Make job with 2 lines' })).toBeVisible()

  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

test('the office makes a job from a past quote, its lines matched to the stock list and charged as they were (ADR 0102)', async ({ browser, request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()

  await expoStand(office)
  let linked: unknown
  await office.route('**/api/rms/matches', (route) => {
    linked = route.request().postDataJSON()
    return route.fulfill({ json: { linked: 1 } })
  })

  await office.goto('/#jobs/money/current-rms/7/job')
  const form = office.getByRole('region', { name: 'Make a job from this' })
  await expect(form.getByLabel("What's the job?")).toHaveValue('Expo stand')
  await expect(form.getByLabel('From')).toHaveValue('2027-02-01')
  await expect(form.getByLabel('To')).toHaveValue('2027-02-02')
  await expect(form.getByLabel('Make it')).toHaveValue('enquiry')
  const lines = form.getByRole('region', { name: 'Lines for the quote' })
  await expect(lines).toContainText('1 of 1 kit line found in the stock list')
  await expect(lines).toContainText('1 charged nothing there is left unticked.')
  await expect(lines.getByRole('listitem').filter({ hasText: 'Shure SM58' })).toContainText('3 Day Week · €15.00 a day · 10% off')
  if (process.env.SHOT) await office.screenshot({ path: process.env.SHOT, fullPage: true })
  await form.getByRole('button', { name: 'Make job with 2 lines' }).click()

  // The job page, on its quote, with the Next dock saying what's next (ADR 0103, ADR 0104).
  await expect(office).toHaveURL(/#jobs\/[^/]+\/quote$/)
  // The page lands on the job's Quote tab once it's drawn (ADR 0140, part 4): pressed before then, a press can meet the page mid-scroll.
  await expect(office.getByRole('tab', { name: 'Quote' })).toBeFocused()
  const next = office.getByRole('region', { name: 'Next' })
  await expect(office.locator('.job-position').first()).toContainText('Quoting')
  // The draft is right there and whole, so Next is its Send (ADR 0166): the numbered PDF while quotes don't go by email. On a
  // phone it's on the quote's Client side (ADR 0262).
  await next.getByRole('button', { name: 'Client: send the quote and its PDF' }).click()
  await expect(next.getByRole('button', { name: 'Generate PDF' })).toBeVisible()
  await expect(next.getByRole('button', { name: 'Download PDF' })).toBeVisible()
  const draft = office.getByRole('form', { name: 'Version 1, a draft' })
  await expect(draft).toContainText('Shure SM58')
  await expect(draft).toContainText('Sound engineer')
  const jobId = decodeURIComponent(/#jobs\/([^/]+)/.exec(office.url())![1]!)
  await expect.poll(() => linked).toEqual({ links: [{ opportunityId: 7, projectId: jobId }] })

  // The kit quoted is on the job's kit list too, to change there; only the one found in the stock list.
  await office.goto(`/#jobs/${encodeURIComponent(jobId)}`)
  await office.getByRole('tab', { name: 'Kit', exact: true }).click()
  const kit = office.getByRole('region', { name: 'Kit' })
  await expect(kit).toContainText('Shure SM58')
  await expect(kit.getByRole('group', { name: 'Kit on the quote' })).toHaveCount(0)

  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

test('an open past quote with no job here is taken off the calendar when it isn’t going ahead, and put back (ADR 0134)', async ({ browser }) => {
  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  const open = { ...opp(8, '1200', 'Summer party', 'Acme', 'Quotation', 'Provisional', '2099-06-01', 65000), venue: '', grossCents: 0, rentalCents: 0, saleCents: 0, serviceCents: 0, surchargeCents: 0, taxCents: 0, undiscountedCents: 0, chargeableDays: 1, discountCategory: '', priceCategory: '', tags: [], createdAt: null, updatedAt: null }
  await office.route('**/api/rms/opportunities/8', (route) => route.fulfill({ json: { opportunity: open, lines: [], job: null, aside: false } }))
  const posted: unknown[] = []
  await office.route('**/api/rms/opportunities/8/aside', (route) => {
    const body = route.request().postDataJSON() as { aside: boolean }
    posted.push(body)
    return route.fulfill({ json: { aside: body.aside } })
  })
  await office.goto('/#jobs/money/current-rms/8')
  await expect(office.getByText('Still open, so it’s on the calendar as a potential job.')).toBeVisible()
  await office.getByRole('button', { name: 'Not going ahead' }).click()
  await expect(office.getByRole('status').filter({ hasText: 'Off the calendar.' })).toBeVisible()
  await office.getByRole('button', { name: 'Put back on calendar' }).click()
  await expect(office.getByRole('status').filter({ hasText: 'Back on the calendar.' })).toBeVisible()
  expect(posted).toEqual([{ aside: true }, { aside: false }])
})

test('a past quote’s days are corrected here when Current RMS has them wrong, and put back to its days (ADR 0138)', async ({ browser }) => {
  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  const quote = { ...opp(9, '1300', 'Winter ball', 'Acme', 'Quotation', 'Provisional', '2099-01-10', 50000), venue: '', grossCents: 0, rentalCents: 0, saleCents: 0, serviceCents: 0, surchargeCents: 0, taxCents: 0, undiscountedCents: 0, chargeableDays: 1, discountCategory: '', priceCategory: '', tags: [], createdAt: null, updatedAt: null, corrected: null }
  await office.route('**/api/rms/opportunities/9', (route) => route.fulfill({ json: { opportunity: quote, lines: [], job: null, aside: false } }))
  const posted: unknown[] = []
  await office.route('**/api/rms/opportunities/9/dates', (route) => {
    const body = route.request().postDataJSON() as { start: string | null; end?: string }
    posted.push(body)
    return route.fulfill({
      json: body.start ? { startsAt: `${body.start}T00:00:00.000Z`, endsAt: `${body.end}T23:59:00.000Z`, corrected: true } : { startsAt: quote.startsAt, endsAt: quote.endsAt, corrected: false },
    })
  })
  await office.goto('/#jobs/money/current-rms/9')
  await office.getByRole('button', { name: 'Correct the days' }).click()
  await office.getByLabel('First day').fill('2099-01-17')
  await office.getByLabel('Last day').fill('2099-01-18')
  await office.getByRole('button', { name: 'Save the days' }).click()
  await expect(office.getByRole('status').filter({ hasText: 'Days corrected here.' })).toBeVisible()
  await expect(office.getByText('17 Jan 2099 to 18 Jan 2099')).toBeVisible()
  await expect(office.getByText('Days corrected here. Current RMS has 10 Jan 2099')).toBeVisible()
  await office.getByRole('button', { name: 'Use Current RMS’s days' }).click()
  await expect(office.getByRole('status').filter({ hasText: 'Back to the days Current RMS gives.' })).toBeVisible()
  await expect(office.getByRole('button', { name: 'Use Current RMS’s days' })).toHaveCount(0)
  expect(posted).toEqual([{ start: '2099-01-17', end: '2099-01-18' }, { start: null }])
})
