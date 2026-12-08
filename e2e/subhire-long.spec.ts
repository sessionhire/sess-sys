import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * A sub-hire over several shows (ADR 0258): made from New sub-hire on Stock › Sub-hire with no job, its kit counts as ours
 * from the day it comes in to the day it goes back, so a job in those days is no longer short, its kit line and pick list
 * say whose it is, and its own page lists the jobs in its days. Names carry this run's tag, as the test server is shared.
 * SHOTS=1 refreshes the blueprint's pictures.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `docs/hub/img/${name}.png` } : undefined)
const phoneSize = { width: 390, height: 844 }
const deskSize = { width: 1280, height: 900 }

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `shl-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `shl-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test('a sub-hire over several shows counts as our stock for its days, and says whose it is', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const murt = `Murt Hire ${id}`
  const par = `Par can ${id}`
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  await push(request, id, [
    ['model.create', { id: `par-${id}`, name: par, department: 'lighting', category: 'Pars', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }],
    ['project.create', { id: `gala-${id}`, name: `Gala ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '', prepDays: 0, returnDays: 0 }],
    ['phase.add', { id: `gala-show-${id}`, projectId: `gala-${id}`, name: 'Show', start: day(5), end: day(6), venueId: null, notes: '' }],
    ['kit.add', { id: `k1-${id}`, projectId: `gala-${id}`, phaseId: null, modelId: `par-${id}`, qty: 4, subhireQty: 0, supplier: '', notes: '' }],
  ])

  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  // Before: none of our own, so the job is short.
  await page.goto(`/#jobs/gala-${id}/kit`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await expect(page.getByRole('main')).toContainText(/short 4/i)

  await page.goto('/#stock/subhire')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.getByRole('button', { name: 'New sub-hire' }).first().click()
  const form = page.getByRole('form', { name: 'New sub-hire' })
  await form.getByLabel('Who from').fill(murt)
  await form.getByLabel('In at our warehouse').fill(day(1))
  // Both days are needed: its kit is ours between them.
  await form.getByLabel('Add a product').fill(par)
  await form.getByRole('option', { name: new RegExp(par) }).click()
  await form.getByLabel(`How many ${par}`).fill('4')
  await form.getByRole('button', { name: 'Make the sub-hire' }).click()
  await expect(form).toContainText('Fill in the back to them first.')
  await form.getByLabel('Back to them').fill(day(30))
  if (process.env.SHOTS) {
    await form.getByLabel('Back to them').evaluate((e) => e.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(400)
  }
  await page.screenshot(shot('subhire-long-new-phone'))
  await form.getByRole('button', { name: 'Make the sub-hire' }).click()
  await expect(page).toHaveURL(/#stock\/subhire\/.+/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(murt)
  await expect(page.getByRole('main')).toContainText('For several shows')
  const jobs = page.getByRole('region', { name: 'Jobs in its days' })
  await expect(jobs).toContainText("Its kit counts as ours once it's marked as ordered.")
  await page.getByRole('button', { name: 'Mark as ordered' }).click()
  await expect(jobs.getByRole('link', { name: new RegExp(`Gala ${id}`) })).toContainText(`4 × ${par}`)

  // The job's kit is no longer short, and says whose it is.
  await page.goto(`/#jobs/gala-${id}/kit`)
  await expect(page.getByRole('main')).toContainText(`4 hired in from ${murt}`)
  await expect(page.getByRole('main')).not.toContainText(/short 4/i)
  await page.getByText(`4 hired in from ${murt}`).scrollIntoViewIfNeeded()
  await page.screenshot(shot('subhire-long-kit-phone'))

  // On Stock › Sub-hire, with no job: several shows.
  await page.goto('/#stock/subhire')
  await page.getByRole('searchbox', { name: 'Find a sub-hire' }).fill(id)
  const row = page.getByRole('region', { name: 'Everything hired in' }).getByRole('link')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('Several shows')
  await expect(row).toContainText('To confirm')

  // The pick list marks theirs, to count out with ours.
  await page.goto(`/#jobs/gala-${id}/pick`)
  await expect(page.getByRole('article', { name: par })).toContainText(`hired in from ${murt}`)
  if (process.env.SHOTS) {
    await page.waitForTimeout(600)
    await page.getByRole('article', { name: par }).evaluate((e) => e.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(400)
  }
  await page.screenshot(shot('subhire-long-pick-phone'))

  const desk = await (await browser.newContext({ viewport: deskSize })).newPage()
  await desk.goto('/#stock/subhire')
  await expect(desk.locator('.conn')).toHaveText('Up to date')
  await desk.getByRole('searchbox', { name: 'Find a sub-hire' }).fill(id)
  await desk.getByRole('region', { name: 'Everything hired in' }).getByRole('link').click()
  await expect(desk.getByRole('region', { name: 'Jobs in its days' })).toContainText(`Gala ${id}`)
  await desk.screenshot(shot('subhire-long-desk'))
})
