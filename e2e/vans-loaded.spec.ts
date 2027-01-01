import { expect, test, type APIRequestContext, type Page } from './test.js'

/**
 * Saying the van's loaded (ADR 0300): a job going out tomorrow needs 12 cables and 4 stands, and 12 cables and one stand are
 * counted out. Going out names the three stands not counted, and one press says the van's loaded without them, with a name and
 * the day; the job's Picked and loaded task is done by it. Reopened, it's a load still being picked again. The press is
 * the warehouse's on any job (ADR 0355), and staff crew's only on a job whose task is theirs. To take the screens, run
 * with SHOTS=<folder>.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `${process.env.SHOTS}/${name}.png` } : undefined)

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `vans-loaded-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `vl-${id}-${i}-${name}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const results = (await res.json()).results as { status: string }[]
  expect(results.map((r) => r.status), JSON.stringify(results)).toEqual(mutations.map(() => 'applied'))
}

test("going out ends with the van's loaded: a load part counted names what it leaves without, and a name goes on it", async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const named = (name: string) => (process.env.SHOTS ? name : `${name} ${id}`)
  const [job, cable, stand] = [named('Canal Stage'), named('XLR 10 m'), named('Mic stand')]
  const today = new Date(`${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })}T12:00:00Z`)
  const starts = new Date(today.getTime() + 86_400_000).toISOString().slice(0, 10)
  const product = (key: string, name: string) =>
    ['model.create', { id: `${key}-${id}`, name, department: 'audio', category: '', tracking: 'bulk', isCase: false, valueCents: 4500, notes: '' }] as [string, Record<string, unknown>]
  const kit = (key: string, qty: number) =>
    ['kit.add', { id: `k${key}-${id}`, projectId: `j-${id}`, phaseId: null, modelId: `${key}-${id}`, qty, subhireQty: 0, supplier: '', notes: '' }] as [string, Record<string, unknown>]
  const out = (key: string, qty: number) =>
    ['move.record', { id: `m${key}-${id}`, projectId: `j-${id}`, direction: 'out', assetId: null, modelId: `${key}-${id}`, qty, at: new Date().toISOString() }] as [string, Record<string, unknown>]
  await push(request, id, [
    product('c', cable),
    product('s', stand),
    ['project.create', { id: `j-${id}`, name: job, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `p-${id}`, projectId: `j-${id}`, name: 'Show', start: starts, end: starts, venueId: null, notes: '' }],
    kit('c', 12),
    kit('s', 4),
    out('c', 12),
    out('s', 1),
  ])

  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await page.goto(`/#jobs/j-${id}/pick`)
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await expect(page.locator('.pick-total')).toHaveText('13 of 16 out')
  const end = page.locator('.check-back-end')
  await expect(end.locator('.kit-state')).toHaveText("3 not counted out. Count them out, or say the van's loaded without them:")
  await expect(end.locator('.load-gaps li')).toHaveText([`3 × ${stand}`])
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot(shot('7-load-part-counted-phone'))

  await end.getByRole('button', { name: "Van's loaded without these 3" }).click()
  await expect(end.locator('.kit-state')).toContainText(/Van loaded( by .+)?, .+, without 3 of the pick list:$/)
  await expect(end.getByRole('button', { name: /^Van's loaded/ })).toHaveCount(0)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot(shot('8-van-loaded-phone'))

  // The job's own task says the same, with the name.
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.goto(`/#jobs/j-${id}/task/prep`)
  await expect(page.locator('.step-open .step-state')).toContainText(/Van loaded( by .+)?, .+, without 3 of the pick list\./)

  // Reopened, it's a load still being picked.
  await page.goto(`/#jobs/j-${id}/pick`)
  await end.getByRole('button', { name: 'Reopen the load' }).click()
  await expect(end.getByRole('button', { name: "Van's loaded without these 3" })).toBeVisible()
})

/** The demo copy, seen as one of its personas: this server has no passcode, so the test answers for it as a demo copy would. */
async function as(page: Page, role: 'crew' | 'warehouse', button: RegExp) {
  await page.route('**/api/me', (route) => route.fulfill({ json: { auth: 'passcode', role } }))
  await page.route('**/api/auth/preview', (route) => route.fulfill({ json: { role } }))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'See it as…' })).toBeVisible()
  await page.getByRole('button', { name: button }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
}

test("the warehouse says the van's loaded on a job whose tasks are nobody's, and staff crew aren't offered a press that isn't theirs", async ({ browser, request }) => {
  // Proves (ADR 0355): the one who counted the kit out closes the load on the phone they counted with, whoever the job's tasks
  // are down to, and the press is shown only to someone it will work for.
  const id = `w${Date.now().toString(36)}`
  const [job, cable] = [`Quay Stage ${id}`, `XLR 5 m ${id}`]
  const today = new Date(`${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })}T12:00:00Z`)
  const starts = new Date(today.getTime() + 86_400_000).toISOString().slice(0, 10)
  await push(request, id, [
    ['model.create', { id: `c-${id}`, name: cable, department: 'audio', category: '', tracking: 'bulk', isCase: false, valueCents: 4500, notes: '' }],
    ['project.create', { id: `j-${id}`, name: job, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `p-${id}`, projectId: `j-${id}`, name: 'Show', start: starts, end: starts, venueId: null, notes: '' }],
    ['kit.add', { id: `k-${id}`, projectId: `j-${id}`, phaseId: null, modelId: `c-${id}`, qty: 6, subhireQty: 0, supplier: '', notes: '' }],
    ['move.record', { id: `m-${id}`, projectId: `j-${id}`, direction: 'out', assetId: null, modelId: `c-${id}`, qty: 6, at: new Date().toISOString() }],
  ])

  // Staff crew, with the task down to nobody: told whose it is, and no press that would be refused.
  const crew = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await as(crew, 'crew', /Staff crew/)
  await crew.goto(`/#jobs/j-${id}/pick`)
  await expect(crew.locator('.pick-total')).toHaveText('All 6 out: ready to load.')
  await expect(crew.locator('.check-back-end')).toHaveText("Whoever has this job's tasks says the van's loaded.")
  await expect(crew.getByRole('button', { name: /^Van's loaded/ })).toHaveCount(0)
  await crew.close()

  // The warehouse: the press is there, and it works.
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await as(page, 'warehouse', /Warehouse/)
  await page.goto(`/#jobs/j-${id}/pick`)
  const end = page.locator('.check-back-end')
  await expect(end.locator('.kit-state')).toHaveText("Everything is counted out. Saying the van's loaded puts your name to the load.")
  await end.getByRole('button', { name: /^Van's loaded/ }).click()
  await expect(end.locator('.kit-state')).toContainText(/^Van loaded( by .+)?, /)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  // Reopening is the warehouse's too.
  await end.getByRole('button', { name: 'Reopen the load' }).click()
  await expect(end.getByRole('button', { name: /^Van's loaded/ })).toBeVisible()
})
