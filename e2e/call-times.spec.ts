import { expect, test } from './test.js'
import { callsOf } from './ask.ts'

/**
 * A role's call time on each of its days (ADR 0344), with sign-in off: a role over three days is given a later start on its
 * second day on its Change form, its card says each day's time, and clearing the day puts it back. Its own names, since the
 * test server is shared.
 */

const id = Math.random().toString(36).slice(2, 8)
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })
const FIRST = addDays(today, 41)
const label = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '') + (d.slice(0, 4) !== today.slice(0, 4) ? ` ${d.slice(0, 4)}` : '')

test('a role can start at another time on some days', async ({ page, request }) => {
  const call = { id: `times-${id}`, project: `Three days ${id}`, phase: '', venue: '', role: 'Audio tech', start: FIRST, end: addDays(FIRST, 2), callTime: '07:30', needed: 1, dayRateCents: null, details: '', replyBy: null }
  const res = await request.post('/api/sync/push', { data: { clientId: `times-${id}`, mutations: [{ id: `m-${id}`, name: 'call.create', args: call, createdAt: new Date().toISOString() }] } })
  expect((await res.json()).results[0].status).toBe('applied')

  await page.goto('/#crew/calls')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await page.getByRole('button', { name: /^Show all \d+ calls? still needing something$/ }).click()
  const card = (await callsOf(page, `Three days ${id}`)).getByRole('article', { name: '1 × Audio tech' })
  await card.getByRole('button', { name: '1 × Audio tech' }).click()
  await expect(card.locator('.facts-line')).toContainText('call 07:30 ·')

  await card.getByRole('button', { name: 'Change', exact: true }).click()
  await card.getByRole('button', { name: 'Different on some days' }).click()
  // Each day has the usual time in it, to be typed over.
  const second = card.getByLabel(label(addDays(FIRST, 1)))
  await expect(second).toHaveValue('07:30')
  await second.fill('14:00')
  if (process.env.SHOTS) await card.screenshot({ path: `${process.env.SHOTS}/call-times.png` })
  await card.getByRole('button', { name: 'Save changes' }).click()
  await expect(card.locator('.facts-line')).toContainText(`call 07:30 on ${label(FIRST)} and ${label(addDays(FIRST, 2))}, 14:00 on ${label(addDays(FIRST, 1))}`)

  // Opened again the days show without a press, and a day cleared goes back to the usual time.
  await card.getByRole('button', { name: 'Change', exact: true }).click()
  await expect(card.getByRole('button', { name: 'Different on some days' })).toHaveCount(0)
  await card.getByLabel(label(addDays(FIRST, 1))).fill('')
  await card.getByRole('button', { name: 'Save changes' }).click()
  await expect(card.locator('.facts-line')).toContainText('call 07:30 ·')
})
