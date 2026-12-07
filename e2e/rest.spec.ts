import { expect, test, type APIRequestContext } from '@playwright/test'
import { pickRecord } from './names.ts'

/**
 * The rest guard on crew offers (ADR 0250), with sign-in off: someone booked
 * for five days is offered the two days after, which would make seven in a
 * row; the list says so beside her name, the form says it under her once
 * picked, and the offer goes all the same, with no box to tick. Someone
 * booked for nothing is offered the same call without a word. The people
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
