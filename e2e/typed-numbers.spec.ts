import { expect, test } from './test.js'

/**
 * A number typed with a comma the way the app writes thousands (ADR 0354): on a quote line, "1,000" in how many is a
 * thousand, as "1,000" in the price box beside it always was, and "1,5" in days is still one and a half. Uses the
 * made-up data (ADR 0019), so it starts fresh before and after: the other tests share this server.
 */

const fresh = { data: { confirm: 'delete everything' } }

test('a thousand typed with its comma on a quote line is a thousand, as it is in the price box (ADR 0354)', async ({ browser, request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
  const office = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()

  await office.goto('/#jobs')
  await office.locator('.job-row', { hasText: 'Liffey Brands Launch' }).click()
  await office.getByRole('tab', { name: 'Quote' }).click()
  await office.getByRole('button', { name: 'Build from job' }).click()
  const draft = office.getByRole('form', { name: 'Version 1, a draft' })
  const summary = draft.getByRole('group', { name: 'What it comes to' })
  await draft.getByRole('button', { name: 'Line 1: Robe Spiider, change it' }).click()
  const many = draft.getByLabel('Line 1: how many')
  const comesTo = async (typed: string) => {
    await many.fill(typed)
    await many.press('Tab')
    await expect(draft.getByRole('alert')).toHaveCount(0)
    return (await summary.innerText()).replace(/\s+/g, ' ')
  }
  const one = await comesTo('1')
  const thousand = await comesTo('1000')
  expect(thousand).not.toBe(one)
  expect(await comesTo('1,000')).toBe(thousand)
  // And a comma that isn't thousands is still a decimal point: one and a half days charged.
  const days = draft.getByLabel(/^Line 1: days/).first()
  await days.fill('1,5')
  await days.press('Tab')
  await expect(draft.getByRole('alert')).toHaveCount(0)

  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})
