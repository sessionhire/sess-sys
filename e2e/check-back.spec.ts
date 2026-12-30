import { expect, test, type APIRequestContext, type Page } from './test.js'

/**
 * Checking kit back against the job's kit list (ADR 0296): a job that ended yesterday took 12 cables, 4 stands and 2 lamps
 * on its kit, and only 2 cables were ever counted out. Coming back lists all three lines, where before it listed the cables
 * alone, and each line never scanned out gets its answer: the cables are back, three stands never left and one is missing, the
 * lamps didn't go. The Back in task waits until every line is answered. To take the screens, run with SHOTS=<folder>.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `${process.env.SHOTS}/${name}.png` } : undefined)
const phoneSize = { width: 390, height: 844 }
const deskSize = { width: 1280, height: 900 }
const pickRow = (page: Page, name: string) => page.locator('article.pick-row').filter({ has: page.locator('header b').getByText(name, { exact: true }) })

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `check-back-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `cb-${id}-${i}-${name}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const results = (await res.json()).results as { status: string }[]
  expect(results.map((r) => r.status), JSON.stringify(results)).toEqual(mutations.map(() => 'applied'))
}

test("coming back lists every line of the job's kit, and kit never scanned out is answered: back, didn't go or missing", async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const named = (name: string) => (process.env.SHOTS ? name : `${name} ${id}`)
  const [job, cable, stand, lamp] = [named('Harbour Stage'), named('XLR 10 m'), named('Mic stand'), named('LED batten')]
  const today = new Date(`${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })}T12:00:00Z`)
  const ended = new Date(today.getTime() - 86_400_000).toISOString().slice(0, 10)
  const product = (key: string, name: string, department: string) =>
    ['model.create', { id: `${key}-${id}`, name, department, category: '', tracking: 'bulk', isCase: false, valueCents: 4500, notes: '' }] as [string, Record<string, unknown>]
  const kit = (key: string, qty: number) =>
    ['kit.add', { id: `k${key}-${id}`, projectId: `j-${id}`, phaseId: null, modelId: `${key}-${id}`, qty, subhireQty: 0, supplier: '', notes: '' }] as [string, Record<string, unknown>]
  const count = (n: number, direction: 'out' | 'in', at: string) =>
    ['move.record', { id: `m${direction}-${id}`, projectId: `j-${id}`, direction, assetId: null, modelId: `c-${id}`, qty: n, at }] as [string, Record<string, unknown>]
  await push(request, id, [
    product('c', cable, 'audio'),
    product('s', stand, 'audio'),
    product('l', lamp, 'lighting'),
    ['project.create', { id: `j-${id}`, name: job, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `p-${id}`, projectId: `j-${id}`, name: 'Show', start: ended, end: ended, venueId: null, notes: '' }],
    kit('c', 12),
    kit('s', 4),
    kit('l', 2),
    count(2, 'out', `${ended}T08:00:00Z`),
    count(2, 'in', `${ended}T23:00:00Z`),
  ])

  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  // The job's Back in task isn't done by the two cables that were scanned: sixteen on its kit have no answer.
  await page.goto(`/#jobs/j-${id}`)
  await expect(page.getByRole('status')).toHaveText('Up to date')
  // The job's own line says what came back, not that it's out (audit of 22 December 2026, finding 18).
  await expect(page.locator('.job-facts')).toContainText('2 went out, all back')
  await expect(page.locator('.job-facts')).not.toContainText('of 18 out')
  await page.getByRole('region', { name: 'Next' }).getByRole('link', { name: 'Check kit is back' }).click()
  await expect(page).toHaveURL(new RegExp(`#jobs/j-${id}/pick$`))

  // Over, so it opens coming back, with every line of the kit on it.
  await expect(page.getByRole('heading', { name: 'Kit coming back' })).toBeVisible()
  await expect(page.locator('.pick-total')).toHaveText('2 back, 0 still out, 16 never scanned out')
  await expect(pickRow(page, cable).locator('.count')).toHaveText('2 back, 10 never scanned out')
  await expect(pickRow(page, stand).locator('.count')).toHaveText('4 never scanned out')
  await expect(pickRow(page, lamp).locator('.count')).toHaveText('2 never scanned out')
  await expect(pickRow(page, stand).locator('.not-counted .kit-state')).toHaveText('4 on the kit were never scanned out. Are they back?')
  // Nothing to finish yet (ADR 0298): it says how much is still to answer.
  await expect(page.locator('.check-back-end')).toHaveText('16 still to answer before the check back can be finished.')
  await page.screenshot(shot('1-coming-back-phone'))

  // At a desk, the same list, with the way said in two buttons over it.
  const desk = await (await browser.newContext({ viewport: deskSize })).newPage()
  await desk.goto(`/#jobs/j-${id}/pick`)
  await expect(desk.getByRole('status')).toHaveText('Up to date')
  await expect(desk.getByRole('group', { name: 'Going out or coming back' }).getByRole('button', { name: 'Coming back' })).toHaveAttribute('aria-pressed', 'true')
  await expect(pickRow(desk, stand).locator('.count')).toHaveText('4 never scanned out')
  await desk.screenshot(shot('3-coming-back-desk'))
  await desk.close()

  // The cables are all here: one press.
  await pickRow(page, cable).getByRole('button', { name: 'Count back all 10' }).click()
  await expect(pickRow(page, cable).locator('.count')).toHaveText('All 12 back')
  await expect(pickRow(page, cable).locator('.not-counted')).toHaveCount(0)

  // Three stands never left the warehouse; the fourth went, and isn't here.
  const stands = pickRow(page, stand)
  await stands.getByRole('spinbutton').fill('3')
  await stands.getByRole('button', { name: "3 didn't go" }).click()
  await expect(stands.locator('.count')).toHaveText("1 never scanned out, 3 didn't go")
  await stands.scrollIntoViewIfNeeded()
  await page.screenshot(shot('2-answered-phone'))
  await stands.getByRole('button', { name: '1 missing' }).click()
  await expect(stands.locator('.count')).toHaveText("1 missing, 3 didn't go")

  // More than are unanswered is refused beside the field, and nothing is recorded.
  const lamps = pickRow(page, lamp)
  await lamps.getByRole('spinbutton').fill('5')
  await lamps.getByRole('button', { name: "5 didn't go" }).click()
  await expect(lamps.getByRole('alert')).toHaveText('Only 2 were never scanned out.')
  await lamps.getByRole('spinbutton').fill('')
  await lamps.getByRole('button', { name: "Didn't go" }).click()
  await expect(lamps.locator('.count')).toHaveText("Didn't go")
  await expect(page.locator('.pick-total')).toHaveText('12 back, 0 still out, 1 missing')

  // A slip is taken back with Undo, and the line asks again.
  await page.getByRole('region', { name: 'Next' }).getByRole('button', { name: 'Undo' }).click()
  await expect(lamps.locator('.count')).toHaveText('2 never scanned out')
  await lamps.getByRole('button', { name: "Didn't go" }).click()
  await expect(lamps.locator('.count')).toHaveText("Didn't go")
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // Every line answered isn't the check back done (ADR 0298): one press finishes it, with a name and the day.
  const end = page.locator('.check-back-end')
  await expect(end).toContainText('Every line is answered, with 1 missing.')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot(shot('4-finish-phone'))
  await page.goto(`/#jobs/j-${id}/task/back`)
  await expect(page.locator('.step-open')).toContainText('All back but 1 missing: finish the check back')
  await page.goto(`/#jobs/j-${id}/pick`)
  await end.getByRole('button', { name: 'Finish check back' }).click()
  await expect(end).toContainText(/Checked back in( by .+)?, /)
  await expect(end.getByRole('button', { name: 'Finish check back' })).toHaveCount(0)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.screenshot(shot('5-finished-phone'))
  await page.goto(`/#jobs/j-${id}/task/back`)
  await expect(page.locator('.step-open')).toContainText('Checked back in')
  // Reopened, it asks again.
  await page.goto(`/#jobs/j-${id}/pick`)
  await end.getByRole('button', { name: 'Reopen the check back' }).click()
  await expect(end.getByRole('button', { name: 'Finish check back' })).toBeVisible()
  // The missing stand is on Repairs.
  await page.goto('/#stock/repairs')
  await expect(page.locator('main, .app').first()).toContainText(stand)
  // What the loss costs is said where it's decided (ADR 0299).
  const lost = page.locator('.fault', { hasText: stand })
  await expect(lost).toContainText('about €45 to replace')
  await lost.scrollIntoViewIfNeeded()
  await page.screenshot(shot('6-missing-on-repairs-phone'))
})
