import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * The Jobs list's search finds old jobs too (Colly, 14 December 2026): typed on Coming up, it lists the coming jobs it finds,
 * then under "Found in Past" the past ones, newest first, then the ones not going ahead. With nothing coming up that matches it
 * says so over what it found elsewhere. Cleared, the list is Coming up alone again. Every name is this run's own.
 */

const phoneSize = { width: 390, height: 844 }
const tag = () => Math.random().toString(36).slice(2, 8)
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

async function push(request: APIRequestContext, from: string, mutations: (readonly [string, Record<string, unknown>])[]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: from, mutations: mutations.map(([name, args], i) => ({ id: `${from}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test('the jobs search finds past jobs and ones not going ahead below the coming ones', async ({ browser, request }) => {
  const id = tag()
  const job = (key: string, name: string, status: string, day: number) =>
    [
      ['project.create', { id: `sp-${id}-${key}`, name: `${name} ${id}`, clientId: null, venueId: null, status, kind: 'gig', notes: '' }],
      ['phase.add', { id: `spp-${id}-${key}`, projectId: `sp-${id}-${key}`, name: 'Show', start: inDays(day), end: inDays(day), venueId: null, notes: '' }],
    ] as const
  await push(request, `search-past-${id}`, [
    ...job('a', 'Harbour gala', 'confirmed', 5),
    ...job('b', 'Harbour gala 2025', 'confirmed', -300),
    ...job('c', 'Harbour gala spring', 'confirmed', -60),
    ...job('d', 'Harbour gala dropped', 'cancelled', 20),
    ...job('e', 'Quay launch', 'confirmed', -30),
  ])
  const page = await (await browser.newContext({ viewport: phoneSize, deviceScaleFactor: 2 })).newPage()
  await page.goto('/#jobs')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  const list = page.getByRole('region', { name: 'Jobs' })
  const names = list.locator('.job-row b')
  const heads = list.locator('.week-head h3')
  const find = page.getByLabel('Find', { exact: true })

  await find.fill(`Harbour ${id}`)
  await expect(names).toHaveText([`Harbour gala ${id}`, `Harbour gala spring ${id}`, `Harbour gala 2025 ${id}`, `Harbour gala dropped ${id}`])
  await expect(heads.filter({ hasText: /^Found in/ })).toHaveText(['Found in Past (2)', 'Found in Not going ahead (1)'])
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/after-search-phone.png` })

  // Nothing coming up: it says so, over the past one it found.
  await find.fill(`Quay ${id}`)
  await expect(list.getByText('Nothing coming up matches.')).toBeVisible()
  await expect(names).toHaveText([`Quay launch ${id}`])
  await expect(heads).toHaveText(['Found in Past (1)'])
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/after-only-past-phone.png` })

  // Cleared, Coming up is itself again.
  await find.fill('')
  await expect(heads.filter({ hasText: /^Found in/ })).toHaveCount(0)
})
