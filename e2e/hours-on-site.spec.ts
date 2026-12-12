import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * Hours on site (ADR 0284): the job's Crew tab keeps when each booked person got there and left, a day at a time, with
 * a long day and a late start picked out; the office fills in anyone's. Names carry this run's tag, as the test server is
 * shared. SHOTS=1 refreshes the blueprint's pictures.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `${process.env.SHOTS_DIR ?? 'docs/hub/img'}/${name}.png` } : undefined)

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `hs-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `hs-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test('the office says when each person got to site and left, and a long day and a late start show', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })
  const day = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
  const person = (key: string, name: string) =>
    [
      'person.upsert',
      {
        id: `${key}-${id}`,
        name: `${name} ${id}`,
        kind: 'freelancer',
        email: `${key}-${id}@example.com`,
        phone: null,
        skills: [],
        dayRateCents: 30000,
        notes: '',
      },
    ] as [string, Record<string, unknown>]
  const booked = (key: string) =>
    [
      ['offer.send', { id: `o-${key}-${id}`, callId: `c-${id}`, personId: `${key}-${id}`, override: false }],
      ['offer.respond', { id: `o-${key}-${id}`, answer: 'accept', days: null, note: '' }],
      ['offer.confirm', { id: `o-${key}-${id}` }],
    ] as [string, Record<string, unknown>][]
  await push(request, id, [
    ['project.create', { id: `j-${id}`, name: `Harbour Lights ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `p-${id}`, projectId: `j-${id}`, name: 'Show', start: day(-1), end: day(0), venueId: null, notes: '' }],
    person('aoife', 'Aoife Brennan'),
    person('dara', 'Dara Quinn'),
    [
      'call.create',
      {
        id: `c-${id}`,
        projectId: `j-${id}`,
        phaseId: `p-${id}`,
        project: `Harbour Lights ${id}`,
        phase: 'Show',
        venue: '',
        role: 'Stage hand',
        start: day(-1),
        end: day(0),
        callTime: '08:00',
        needed: 2,
        dayRateCents: 30000,
        details: '',
        replyBy: null,
      },
    ],
    ...booked('aoife'),
    ...booked('dara'),
    ['siteTime.set', { offerId: `o-dara-${id}`, day: day(-1), arrived: '07:55', left: '18:00' }],
  ])

  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await page.goto(`/#jobs/j-${id}/crew`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const card = page.getByRole('region', { name: 'Hours on site' })
  await expect(card).toBeVisible()
  const yesterday = card.locator('.site-day').nth(1)
  const dara = yesterday.locator('.site-time').filter({ hasText: `Dara Quinn ${id}` })
  await expect(dara).toContainText('07:55 to 18:00 · 10 h 05')
  await expect(dara.locator('.pill')).toHaveCount(0)

  // Aoife's yesterday, filled in by the office: a long day, half an hour late.
  const aoife = yesterday.locator('.site-time').filter({ hasText: `Aoife Brennan ${id}` })
  await expect(aoife).toContainText('Not said')
  await aoife.getByRole('button', { name: 'Fill in' }).click()
  await aoife.getByLabel('Got there').fill('08:30')
  await aoife.getByLabel('Left').fill('22:15')
  await aoife.getByRole('button', { name: 'Save hours' }).click()
  await expect(aoife).toContainText('08:30 to 22:15 · 13 h 45')
  await expect(aoife.getByText('Long day')).toBeVisible()
  await expect(aoife.getByText('30 min late')).toBeVisible()
  await expect(aoife.getByRole('status')).toHaveText('Hours saved.')
  await card.scrollIntoViewIfNeeded()
  await page.screenshot(shot('hours-on-site-phone'))
})
