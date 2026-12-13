import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * Home › Plan the work (ADR 0289): the to-do list as people by days. A task still to plan is picked up with a press and
 * put on someone's day, which gives it to them; the day says what's on it, the list says the day, and it comes off the
 * plan the same way. On a phone the week is a day at a time. The test server is shared, so names carry this run's own
 * tag. SHOTS=1 keeps pictures of it.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `${process.env.SHOTS_DIR ?? 'docs/hub/img'}/${name}.png` } : undefined)

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `planwork-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `planwork-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test('a task is picked up, put on someone’s day and taken off the plan again', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const person = (pid: string, name: string) => ['person.upsert', { id: pid, name, kind: 'staff', email: null, phone: null, skills: [], dayRateCents: null, notes: '' }] as [string, Record<string, unknown>]
  const aoife = `Aoife Plan${id}`
  const ciaran = `Ciarán Plan${id}`
  const haze = `Order haze fluid ${id}`
  await push(request, id, [
    person(`a-${id}`, aoife),
    person(`c-${id}`, ciaran),
    ['task.save', { id: `haze-${id}`, title: haze, note: '', jobId: null, ownerId: null, dueOn: null }],
    ['task.save', { id: `wall-${id}`, title: `Tidy the cable wall ${id}`, note: '', jobId: null, ownerId: null, dueOn: null }],
  ])

  const desk = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage()
  await desk.addInitScript((me) => localStorage.setItem('sh.leave.me', me), `a-${id}`)
  await desk.goto('/#home/todo')
  await expect(desk.locator('.conn')).toHaveText('Up to date')
  // Home's row of pages has the planner, for whoever shares the work out.
  await desk.getByRole('navigation', { name: 'Home pages' }).getByRole('link', { name: 'Plan the work' }).click()
  await expect(desk.getByRole('heading', { level: 1, name: 'Plan the work' })).toBeVisible()
  const week = desk.getByRole('region', { name: 'The week' })
  const lane = week.getByRole('row').filter({ hasText: ciaran })
  await expect(lane).toBeVisible()

  // Picked up from what's still to plan: it stays in sight in a bar, and every open day offers itself.
  const tray = desk.getByRole('region', { name: 'To plan' })
  await tray.getByRole('searchbox', { name: 'Find a task to plan' }).fill(id)
  await tray.getByRole('button', { name: new RegExp(`^${haze}`) }).click()
  const held = desk.getByRole('region', { name: 'Picked up' })
  await expect(held).toContainText(haze)
  await desk.screenshot(shot('plan-work-held-desk'))
  // Put on Ciarán's today: his, and on the day, which says what it holds.
  const cell = lane.locator('td[data-today]')
  await cell.getByRole('button', { name: /^Put it on Ciarán's/ }).click()
  await expect(desk.locator('.todo-said')).toContainText(`“${haze}” is on Ciarán's`)
  await expect(held).toHaveCount(0)
  await expect(cell.getByRole('button', { name: new RegExp(`^${haze}`) })).toBeVisible()
  await expect(cell.locator('.plan-room')).toContainText(/\d+ min/)
  await expect(tray.getByRole('button', { name: new RegExp(`^${haze}`) })).toHaveCount(0)
  await desk.screenshot(shot('plan-work-desk'))

  // The list says the day, and whose it is now.
  await desk.goto('/#home/todo')
  await desk.getByRole('group', { name: 'Whose' }).getByRole('button', { name: /^Everyone's/ }).click()
  await desk.getByRole('searchbox', { name: 'Find a task' }).fill(haze)
  const row = desk.locator('.todo-band .todo-row').filter({ hasText: haze })
  await expect(row.locator('.todo-plan')).toHaveText('Planned today')
  await expect(row.getByLabel(`Who has: ${haze}`)).toHaveValue(`c-${id}`)

  // A phone has the week a day at a time: today's is open, and nothing scrolls sideways.
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage()
  await phone.addInitScript((me) => localStorage.setItem('sh.leave.me', me), `a-${id}`)
  await phone.goto('/#home/plan')
  await expect(phone.locator('.conn')).toHaveText('Up to date')
  await expect(phone.getByRole('group', { name: 'Day' }).locator('[aria-pressed="true"]')).toHaveCount(1)
  const phoneLane = phone.getByRole('region', { name: 'The week' }).getByRole('row').filter({ hasText: ciaran })
  const chip = phoneLane.getByRole('button', { name: new RegExp(`^${haze}`) })
  await chip.scrollIntoViewIfNeeded()
  await expect(chip).toBeVisible()
  expect(await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  // Picked up from its day and taken off the plan: back under To plan, still his.
  await chip.click()
  const phoneHeld = phone.getByRole('region', { name: 'Picked up' })
  await expect(phoneHeld).toBeInViewport()
  await phone.screenshot(shot('plan-work-phone'))
  await phoneHeld.getByRole('button', { name: 'Take off the plan' }).click()
  await expect(phone.locator('.todo-said')).toContainText('is off the plan')
  await expect(chip).toHaveCount(0)
  const phoneTray = phone.getByRole('region', { name: 'To plan' })
  await phoneTray.getByRole('searchbox', { name: 'Find a task to plan' }).fill(haze)
  await expect(phoneTray.getByRole('button', { name: new RegExp(`^${haze}`) })).toContainText('Ciarán has it')

  // The working day is the office's, under Admin: one person's shorter day is kept as it's chosen.
  await desk.goto('/#admin/company/day')
  const hours = desk.getByRole('region', { name: 'The working day' })
  await hours.getByLabel(`${ciaran}'s day`).selectOption('240')
  await expect(hours.getByLabel(`${ciaran}'s day`)).toHaveValue('240')
  // Next week, so there is a working day to read whatever day this runs on.
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })
  await desk.goto(`/#home/plan/${new Date(Date.parse(`${today}T12:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10)}`)
  await expect(desk.getByRole('region', { name: 'The week' }).getByRole('row').filter({ hasText: ciaran }).locator('td:not([data-off]) .plan-room').first()).toHaveText('4 h free')
  await desk.screenshot(shot('plan-work-next-week-desk'))
  // Put back, as the test server is shared.
  await push(request, `${id}-hours`, [['todo.hours', { minutes: 480, people: {} }]])
})
