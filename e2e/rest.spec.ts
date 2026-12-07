import { expect, test, type APIRequestContext } from '@playwright/test'
import { pickRecord } from './names.ts'

/**
 * The rest guard on crew offers (ADR 0250), with sign-in off: someone booked
 * for five days is offered the two days after, which would make seven in a
 * row; the list says so beside her name, the form says it under her once
 * picked, and the offer goes all the same, with no box to tick. Someone
 * booked for nothing is offered the same call without a word. Step 2: a call
 * is given a finish time on its Change form, which says when its own days
 * are too close; and someone whose day ends at 23:00 is offered an 08:00
 * call the morning after, which the list and the form say. The people
 * and calls are made through the sync API with this run's own names, since
 * the test server is shared.
 */

const id = Math.random().toString(36).slice(2, 8)
const k = (key: string) => `${key}-${id}`
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })
// Five weeks out, clear of the days other tests book.
const FIRST = addDays(today, 35)
const FIFTH = addDays(FIRST, 4)
const SIXTH = addDays(FIRST, 5)
const SEVENTH = addDays(FIRST, 6)
// A fortnight on from those, so the two don't run together.
const LATE = addDays(FIRST, 14)
const MORNING = addDays(LATE, 1)
// As the app says a day: with its year when that isn't this one.
const label = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '') + (d.slice(0, 4) !== today.slice(0, 4) ? ` ${d.slice(0, 4)}` : '')

async function push(request: APIRequestContext, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `rest-${id}`, mutations: mutations.map(([name, args]) => ({ id: `${k('m')}-${Math.random().toString(36).slice(2, 10)}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = await res.json()
  expect(results.map((r: { status: string; reason?: { message: string } }) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext()
  const person = (key: string, name: string) => ({ id: k(key), name: `${name} ${id}`, kind: 'freelancer', email: null, phone: null, skills: [], dayRateCents: null, notes: '' })
  const call = (key: string, project: string, start: string, end: string) => ({
    id: k(key),
    project: `${project} ${id}`,
    phase: '',
    venue: '',
    role: 'Stagehand',
    start,
    end,
    callTime: '08:00',
    needed: 2,
    dayRateCents: null,
    details: '',
    replyBy: null,
  })
  await push(context.request, [
    ['person.upsert', person('aoife', 'Aoife Rest')],
    ['person.upsert', person('brian', 'Brian Fresh')],
    ['call.create', call('long', 'Long build', FIRST, FIFTH)],
    ['call.create', call('after', 'Show after', SIXTH, SEVENTH)],
    ['offer.send', { id: k('held'), callId: k('long'), personId: k('aoife'), override: false }],
    ['offer.respond', { id: k('held'), answer: 'accept', days: null, note: '' }],
    // Step 2: a day that ends at 23:00, and a call at 08:00 the morning after on another job.
    ['person.upsert', person('cara', 'Cara Late')],
    ['call.create', { ...call('late', 'Late show', LATE, LATE), finishTime: '23:00' }],
    ['call.create', call('early', 'Early get-in', MORNING, MORNING)],
    ['offer.send', { id: k('late-held'), callId: k('late'), personId: k('cara'), override: false }],
    ['offer.respond', { id: k('late-held'), answer: 'accept', days: null, note: '' }],
  ])
  await context.close()
})

test('an offer that would make seven days in a row says so, and still goes', async ({ page }) => {
  await page.goto('/#crew/calls')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await page.getByRole('button', { name: /^Show all \d+ calls? still needing something$/ }).click()
  // Only the jobs near the screen are drawn (ADR 0050), and other tests' calls come first: scroll until this one is.
  const group = page.locator('.call-group', { hasText: `Show after ${id}` })
  await expect(async () => {
    if (await group.count()) return
    await page.mouse.wheel(0, 2000)
    throw new Error('not drawn yet')
  }).toPass()
  const call = group.getByRole('article', { name: '2 × Stagehand' })
  await call.getByRole('button', { name: '2 × Stagehand' }).click()
  await call.getByRole('button', { name: 'Offer…' }).click()

  // Someone booked for nothing: not a word.
  await call.getByRole('combobox', { name: 'Offer to' }).fill(`Brian Fresh ${id}`)
  await expect(call.getByRole('option', { name: new RegExp(`^Brian Fresh ${id}`) })).not.toContainText('in a row')

  // Booked the five days before: said in the list, then under her name.
  await call.getByRole('combobox', { name: 'Offer to' }).fill(`Aoife Rest ${id}`)
  const option = call.getByRole('option', { name: new RegExp(`^Aoife Rest ${id}`) })
  await expect(option).toContainText('7 days in a row')
  await expect(option).not.toContainText('not free then')
  await pickRecord(call, 'Offer to', `Aoife Rest ${id}`)
  await expect(call.locator('.offer-to')).toContainText(`With this, Aoife Rest would work 7 days in a row, ${label(FIRST)} to ${label(SEVENTH)}, with no day off. The offer can still go.`)

  // A warning, not a stop: no box to tick, and the offer is made.
  await expect(call.locator('.warn input[type="checkbox"]')).toHaveCount(0)
  await call.getByRole('button', { name: `Offer to Aoife Rest ${id}` }).click()
  await expect(call).toContainText('Offered')
})

test('a finish time on a call, and an offer that leaves nine hours between two days, says so', async ({ page }) => {
  await page.goto('/#crew/calls')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await page.getByRole('button', { name: /^Show all \d+ calls? still needing something$/ }).click()
  const find = async (project: string) => {
    const group = page.locator('.call-group', { hasText: `${project} ${id}` })
    await expect(async () => {
      if (await group.count()) return
      await page.mouse.wheel(0, 2000)
      throw new Error('not drawn yet')
    }).toPass()
    return group.getByRole('article', { name: '2 × Stagehand' })
  }

  // The long build gets a finish time on its Change form, which says its own days are too close; the card then says it.
  const build = await find('Long build')
  await build.getByRole('button', { name: '2 × Stagehand' }).click()
  await build.getByRole('button', { name: 'Change', exact: true }).click()
  await build.getByLabel('Finish, about').fill('23:30')
  await expect(build.locator('.warn-line')).toContainText("Each day ends about 23:30 and the next call is 08:00: 8 hours 30 minutes between, under the 11 hours' rest a day should leave.")
  await build.getByRole('button', { name: 'Save changes' }).click()
  await expect(build.locator('.facts-line')).toContainText('call 08:00 · finish about 23:30')

  // Booked on a day that ends at 23:00, offered the 08:00 call the morning after.
  const call = await find('Early get-in')
  await call.getByRole('button', { name: '2 × Stagehand' }).click()
  await call.getByRole('button', { name: 'Offer…' }).click()
  await call.getByRole('combobox', { name: 'Offer to' }).fill(`Cara Late ${id}`)
  await expect(call.getByRole('option', { name: new RegExp(`^Cara Late ${id}`) })).toContainText('9 hours between days')
  await pickRecord(call, 'Offer to', `Cara Late ${id}`)
  await expect(call.locator('.offer-to')).toContainText(
    `With this, Cara Late would have 9 hours between a 23:00 finish on Late show ${id}, ${label(LATE)}, and the 08:00 call on Early get-in ${id}, ${label(MORNING)}. The offer can still go.`
  )
  await expect(call.locator('.warn input[type="checkbox"]')).toHaveCount(0)
  await call.getByRole('button', { name: `Offer to Cara Late ${id}` }).click()
  await expect(call).toContainText('Offered')
})
