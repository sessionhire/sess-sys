import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * More people offered a call than it has places (Colly, 15 December 2026): five were offered three Audio Tech places, and
 * when the third said yes the other two were told it was filled, which nobody meant. The call's card says so in amber
 * while anyone is still to answer, and one press makes the places match.
 */

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `over-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `over-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test('a call offered to more people than it has places says so, and its places can be raised to match', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const job = `Over ${id}`
  const person = (k: string, name: string): [string, Record<string, unknown>] => ['person.upsert', { id: `${k}-${id}`, name: `${name} Over${id}`, kind: 'freelancer', email: null, phone: null, skills: [], dayRateCents: null, notes: '' }]
  const offer = (k: string): [string, Record<string, unknown>] => ['offer.send', { id: `o${k}-${id}`, callId: `c-${id}`, personId: `${k}-${id}`, override: false }]
  await push(request, id, [
    ['messages.prompt', { on: false }],
    person('a', 'Aoife'),
    person('b', 'Brian'),
    person('c', 'Cara'),
    ['project.create', { id: `j-${id}`, name: job, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `p-${id}`, projectId: `j-${id}`, name: 'Show', start: '2030-12-11', end: '2030-12-11', venueId: null, notes: '' }],
    ['call.create', { id: `c-${id}`, projectId: `j-${id}`, phaseId: `p-${id}`, project: job, phase: 'Show', venue: '', role: 'Audio Tech', start: '2030-12-11', end: '2030-12-11', callTime: null, needed: 2, dayRateCents: null, details: '', replyBy: null }],
    offer('a'),
    offer('b'),
    offer('c'),
  ])
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await page.goto(`/#jobs/j-${id}`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const card = page.locator(`#call-c-${id}`)
  const over = card.locator('.over-offered')
  await expect(over).toContainText("3 offered for 2 places: the first 2 to say yes get them, and the rest are told it's filled.")
  await over.getByRole('button', { name: 'Make it 3 places' }).click()
  await expect(over).toHaveCount(0)
  await expect(card.getByRole('button', { name: /^3 × Audio Tech/ })).toBeVisible()
  // Off the list again: Crew's list draws only the groups near the screen, so a call left needing crew moves other tests' calls out of it.
  await push(request, `${id}-off`, [['call.cancel', { id: `c-${id}` }]])
})
