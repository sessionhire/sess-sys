import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * Home › To do (ADR 0286): one list of what wants doing, for whoever is looking. Someone writes a task, takes one nobody
 * has, ticks one off and takes the tick back; the office gives a job's own task to someone from the list, and marks a task
 * to do first. The test server is shared, so names carry this run's own tag. SHOTS=1 keeps pictures of it.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `${process.env.SHOTS_DIR ?? 'docs/hub/img'}/${name}.png` } : undefined)

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `todo-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `todo-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test('a task is written, taken, ticked and given from the one list', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })
  const day = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
  const job = `Quay Sessions ${id}`
  const person = (pid: string, name: string) => ['person.upsert', { id: pid, name, kind: 'staff', email: null, phone: null, skills: [], dayRateCents: null, notes: '' }] as [string, Record<string, unknown>]
  await push(request, id, [
    person(`a-${id}`, `Aoife Todo${id}`),
    person(`c-${id}`, `Ciarán Todo${id}`),
    ['project.create', { id: `j-${id}`, name: job, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `p-${id}`, projectId: `j-${id}`, name: 'Show', start: day(3), end: day(4), venueId: null, notes: '' }],
    ['task.save', { id: `haze-${id}`, title: `Order haze fluid ${id}`, note: 'Two 5 litre drums.', jobId: `j-${id}`, ownerId: null, dueOn: null }],
    ['task.save', { id: `late-${id}`, title: `Send the risk assessment ${id}`, note: '', jobId: null, ownerId: `a-${id}`, dueOn: day(-2) }],
  ])

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })
  await context.addInitScript((me) => localStorage.setItem('sh.leave.me', me), `a-${id}`)
  const page = await context.newPage()
  await page.goto('/#home/todo')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await expect(page.getByRole('heading', { level: 1, name: 'To do' })).toBeVisible()
  const whose = page.getByRole('group', { name: 'Whose' })
  await expect(whose.getByRole('button', { name: /^Mine/ })).toHaveAttribute('aria-pressed', 'true')

  // What's late says so, under Late.
  const late = page.locator('.todo-band .todo-row').filter({ hasText: `Send the risk assessment ${id}` })
  await expect(late).toContainText('2 days late')
  await expect(page.locator('.todo-band[data-band="late"]')).toContainText(`Send the risk assessment ${id}`)

  // Written here: it starts as mine and is on the list at once.
  await page.getByRole('button', { name: 'Add a task' }).click()
  const form = page.getByRole('form', { name: 'Add a task' })
  await form.getByLabel('What to do').fill(`Ring the venue ${id}`)
  await page.screenshot(shot('todo-add-phone'))
  await form.getByRole('button', { name: 'Add task' }).click()
  const ring = page.locator('.todo-band .todo-row').filter({ hasText: `Ring the venue ${id}` })
  await expect(ring).toBeVisible()
  await expect(page.locator('.todo-said')).toHaveText('Added.')
  await page.locator('.fold').getByRole('button', { name: 'Close' }).click()

  // One nobody has: taken with one choice, and it is mine.
  await whose.getByRole('button', { name: /^Nobody's/ }).click()
  await page.getByRole('searchbox', { name: 'Find a task' }).fill(id)
  const haze = page.locator('.todo-band .todo-row').filter({ hasText: `Order haze fluid ${id}` })
  await expect(haze).toContainText(job)
  await haze.getByLabel(`Who has: Order haze fluid ${id}`).selectOption(`a-${id}`)
  await expect(page.locator('.todo-said')).toHaveText('Yours now. It is on Mine.')
  await expect(haze).toHaveCount(0)
  await whose.getByRole('button', { name: /^Mine/ }).click()
  await expect(haze).toBeVisible()

  // Marked to do first: wanted today, and it says so.
  await haze.getByRole('button', { name: `More for Order haze fluid ${id}` }).click()
  await page.getByRole('menuitem', { name: 'Do first' }).click()
  await expect(haze.locator('.todo-first')).toHaveText('First')
  await expect(page.locator('.todo-band[data-band="today"]')).toContainText(`Order haze fluid ${id}`)
  await page.screenshot(shot('todo-phone'))

  // How long it takes (ADR 0288): its kind's usual time until someone says, and the day's work added up.
  await expect(haze.locator('.todo-mins')).toHaveText('15 min')
  await haze.getByRole('button', { name: `More for Order haze fluid ${id}` }).click()
  await page.getByRole('menuitem', { name: 'How long it takes' }).click()
  await haze.getByLabel(`How long: Order haze fluid ${id}`).selectOption('60')
  await expect(page.locator('.todo-said')).toHaveText('Down as 1 h.')
  await expect(haze.locator('.todo-mins')).toHaveText('1 h')
  await expect(page.locator('.todo-band[data-band="today"] .todo-band-time')).toContainText('1 h')

  // A tick can be taken back where it was made; left alone, the row goes.
  const tick = ring.getByRole('checkbox', { name: `Done: Ring the venue ${id}` })
  await tick.click()
  await expect(tick).toHaveAttribute('aria-checked', 'true')
  await ring.getByRole('button', { name: 'Undo' }).click()
  await expect(tick).toHaveAttribute('aria-checked', 'false')
  await tick.click()
  await page.screenshot(shot('todo-ticked-phone'))
  await expect(ring).toHaveCount(0, { timeout: 10_000 })
  await page.getByText(/^Ticked off this week/).click()
  await expect(page.locator('.todo-lately')).toContainText(`Ring the venue ${id}`)

  // A job's own task is on everyone's list with why it's there, and is given to someone from it, as on the job.
  await whose.getByRole('button', { name: /^Everyone's/ }).click()
  const jobRow = page.locator('.todo-band .todo-row').filter({ hasText: job }).filter({ has: page.locator('a.todo-main') }).first()
  await expect(jobRow).toContainText('Starts')
  const title = (await jobRow.locator('.todo-title').textContent()) ?? ''
  await jobRow.getByLabel(`Who has: ${title}`).selectOption(`c-${id}`)
  await expect(page.locator('.todo-said')).toHaveText('Given to Ciarán.')

  // Home says how many of mine are wanted today or late, on the way to the list.
  await page.goto('/#home')
  await expect(page.getByRole('navigation', { name: 'Home pages' }).getByRole('link', { name: /^To do\s+\d+/ })).toBeVisible()

  // The same list at a desk.
  const desk = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage()
  await desk.addInitScript((me) => localStorage.setItem('sh.leave.me', me), `a-${id}`)
  await desk.goto('/#home/todo')
  await expect(desk.locator('.conn')).toHaveText('Up to date')
  await desk.getByRole('group', { name: 'Whose' }).getByRole('button', { name: /^Everyone's/ }).click()
  await desk.getByRole('searchbox', { name: 'Find a task' }).fill(id)
  await expect(desk.locator('.todo-row').filter({ hasText: job }).first()).toBeVisible()
  await desk.screenshot(shot('todo-desk'))
  // The usual times are the office's, under Admin: changed there, every row of that kind follows.
  await desk.goto('/#admin/company/times')
  const times = desk.getByRole('region', { name: 'How long tasks take' })
  await times.getByRole('button', { name: 'Change times' }).click()
  await times.getByLabel('A task someone wrote, minutes').fill('25')
  await times.getByRole('button', { name: 'Save times' }).click()
  await expect(times.getByRole('listitem').filter({ hasText: 'A task someone wrote' })).toContainText('25 min')
  await desk.screenshot(shot('todo-times-desk'))
  await desk.goto('/#home/todo')
  await desk.getByRole('searchbox', { name: 'Find a task' }).fill(`Send the risk assessment ${id}`)
  await expect(desk.locator('.todo-band .todo-row').filter({ hasText: `Send the risk assessment ${id}` }).locator('.todo-mins')).toHaveText('25 min')
  // Put back, as the test server is shared.
  await push(request, `${id}-times`, [['todo.times', { times: {} }]])
  // No sideways scroll on the phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
})
