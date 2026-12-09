import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * A job's debrief end to end (ADR 0257), at phone size: a gig that ended
 * yesterday asks how it went under where the job is; the three questions
 * are answered, saved and read back, and changed. A gig next week has no
 * card yet, and one that went to plan is a single press. The test server is
 * shared with the other browser tests, so names are this run's own.
 */

async function push(request: APIRequestContext, clientId: string, mutations: [string, Record<string, unknown>][]) {
  const createdAt = new Date().toISOString()
  const res = await request.post('/api/sync/push', { data: { clientId, mutations: mutations.map(([name, args], i) => ({ id: `${clientId}-${Date.now()}-${i}`, name, args, createdAt })) } })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

const phoneSize = { width: 390, height: 844 }
const tag = () => Math.random().toString(36).slice(2, 8)
const shot = (name: string) => (process.env.SHOTS_DIR ? { path: `${process.env.SHOTS_DIR}/${name}.png` } : undefined)
/** A day this many days from today, as the app keeps days. */
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

test('a gig that ended asks how it went, and keeps the three answers', async ({ browser, request }) => {
  const id = tag()
  const [past, soon, fine] = [`debrief-past-${id}`, `debrief-soon-${id}`, `debrief-fine-${id}`]
  const gig = (jobId: string, name: string, from: number, to: number) =>
    [
      ['project.create', { id: jobId, name, clientId: null, venueId: `debrief-v-${id}`, status: 'confirmed', kind: 'gig', notes: '' }],
      ['phase.add', { id: `${jobId}-show`, projectId: jobId, name: 'Show', start: day(from), end: day(to), venueId: null, notes: '' }],
    ] as [string, Record<string, unknown>][]
  await push(request, `debrief-${id}`, [
    ['venue.upsert', { id: `debrief-v-${id}`, name: `Vicar Street ${id}`, address: '58-59 Thomas Street, Dublin 8', notes: '' }],
    ...gig(past, `Winter Ball ${id}`, -3, -2),
    ...gig(soon, `Spring Launch ${id}`, 7, 7),
    ...gig(fine, `Charity Lunch ${id}`, -2, -2),
  ])

  const context = await browser.newContext({ viewport: phoneSize })
  const page = await context.newPage()
  await page.goto(`/#jobs/${past}`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const card = page.getByRole('region', { name: 'How it went' })
  await expect(card).toContainText("Three questions while it's fresh")
  await card.scrollIntoViewIfNeeded()
  await page.screenshot(shot('0-debrief-asked-phone'))

  await card.getByRole('button', { name: 'Answer the three questions' }).click()
  const form = card.getByRole('form', { name: 'Your debrief' })
  await form.getByLabel('What went wrong, or nearly did?').fill('The stage left hazer ran dry before the encore.')
  await form.getByLabel("What went out and wasn't used?").fill('2 of the 4 wedges, and the spare DI boxes.')
  await form.getByLabel('What should the next crew know about the venue?').fill('Load in from the lane at the back, not Thomas Street. The goods lift takes one flight case at a time.')
  await card.screenshot(shot('1-debrief-form-phone'))
  await form.getByRole('button', { name: 'Save debrief' }).click()

  await expect(card.getByRole('status')).toHaveText('Debrief saved.')
  const mine = card.getByRole('article', { name: 'Your debrief' })
  await expect(mine).toContainText('Went wrong')
  await expect(mine).toContainText('The goods lift takes one flight case at a time.')
  await expect(card.getByRole('button', { name: 'Answer the three questions' })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await card.screenshot(shot('2-debrief-saved-phone'))
  await card.scrollIntoViewIfNeeded()
  await page.screenshot(shot('3-debrief-page-phone'))

  // Changed: what wasn't used taken out, and the answers kept as they now are.
  await mine.getByRole('button', { name: 'Change your debrief' }).click()
  await form.getByLabel("What went out and wasn't used?").fill('')
  await form.getByRole('button', { name: 'Save debrief' }).click()
  await expect(mine).not.toContainText('Not used')
  await expect(mine).toContainText('ran dry before the encore')

  // One that went to plan is a press.
  await page.goto(`/#jobs/${fine}`)
  const fineCard = page.getByRole('region', { name: 'How it went' })
  await fineCard.getByRole('button', { name: 'It all went to plan' }).click()
  await expect(fineCard.getByRole('status')).toHaveText('Saved: it all went to plan.')
  await expect(fineCard.getByRole('article', { name: 'Your debrief' })).toContainText('It all went to plan.')

  // A gig next week isn't asked about yet.
  await page.goto(`/#jobs/${soon}`)
  await expect(page.getByRole('heading', { level: 1, name: `Spring Launch ${id}` })).toBeVisible()
  await expect(page.getByRole('region', { name: 'How it went' })).toHaveCount(0)
  await context.close()
})

test("a venue keeps what crews said there, and a new quote there shows it as Last time here", async ({ browser, request }) => {
  const id = tag()
  const venue = `debrief-lv-${id}`
  const [past, quoting] = [`debrief-lp-${id}`, `debrief-lq-${id}`]
  await push(request, `debrief-l-${id}`, [
    ['venue.upsert', { id: venue, name: `Helix ${id}`, address: 'Collins Avenue, Dublin 9', notes: '' }],
    ['client.upsert', { id: `debrief-lc-${id}`, name: `Brightwater ${id}`, contacts: [], notes: '' }],
    ['project.create', { id: past, name: `Awards Night ${id}`, clientId: `debrief-lc-${id}`, venueId: venue, status: 'confirmed', kind: 'gig', notes: '' }],
    ['phase.add', { id: `${past}-show`, projectId: past, name: 'Show', start: day(-9), end: day(-8), venueId: null, notes: '' }],
    ['debrief.save', { id: `${past}-d`, jobId: past, wrong: 'House power tripped twice on the stage left distro.', unused: 'The second hazer.', venue: 'Dock 2 is the only one a 7.5 tonne truck fits. Book it with the venue a week ahead.' }],
    ['project.create', { id: quoting, name: `Gala Dinner ${id}`, clientId: `debrief-lc-${id}`, venueId: venue, status: 'enquiry', kind: 'gig', notes: '' }],
    ['phase.add', { id: `${quoting}-show`, projectId: quoting, name: 'Show', start: day(30), end: day(30), venueId: null, notes: '' }],
  ])
  const context = await browser.newContext({ viewport: phoneSize })
  const page = await context.newPage()

  await page.goto(`/#jobs/venues/${venue}/learnt`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const learnt = page.getByRole('region', { name: 'Learnt here' })
  await expect(learnt.getByRole('link', { name: `Awards Night ${id}` })).toBeVisible()
  await expect(learnt).toContainText('Dock 2 is the only one a 7.5 tonne truck fits.')
  await expect(page.getByRole('tab', { name: /Learnt here/ })).toContainText('1')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot(shot('4-venue-learnt-phone'))

  await page.goto(`/#jobs/${quoting}/quote`)
  const last = page.getByRole('region', { name: 'Last time here' })
  await expect(last).toContainText('Same venue and client')
  await expect(last).toContainText('House power tripped twice')
  await expect(last).toContainText('The second hazer.')
  await last.scrollIntoViewIfNeeded()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot(shot('5-last-time-here-phone'))
  await last.getByRole('link', { name: `Awards Night ${id}` }).click()
  await expect(page.getByRole('heading', { level: 1, name: `Awards Night ${id}` })).toBeVisible()
  await context.close()
})
