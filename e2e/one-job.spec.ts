import { expect, test } from '@playwright/test'

/**
 * Jobs › Tidy up › The same job, brought in as several (ADR 0053, ADR 0305): two jobs that are one are made one after a
 * question that counts what each has, says what the one job can't keep, and what goes; and after it, everything the other
 * had is on the one kept. Two that each have a quote are refused before the question. The test server is shared with the other
 * browser tests, so every name here is this run's own.
 */

const phoneSize = { width: 390, height: 844 }
const id = Math.random().toString(36).slice(2, 8)
const k = (key: string) => `${key}-${id}`
const on = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
type M = [string, Record<string, unknown>]
const show = (key: string, name: string, start: number, end: number, clientId: string | null = null): M[] => [
  ['project.create', { id: k(key), name, clientId, venueId: null, status: 'confirmed', notes: '' }],
  ['phase.add', { id: k(`${key}-show`), projectId: k(key), name: 'Show', start: on(start), end: on(end), venueId: null, notes: '' }],
]
const quote = (key: string): M => ['quote.save', { id: k(`${key}-quote`), projectId: k(key), lines: [], discountPct: 0, notes: '' }]

test('two jobs that are one are made one, saying first what goes across and what is kept', async ({ browser }) => {
  const river = `Riverfest ${id}`
  const lake = `Lakefest ${id}`
  const mutations: M[] = [
    ['client.upsert', { id: k('mcd'), name: `MCD ${id}`, contacts: [], notes: '' }],
    ['client.upsert', { id: k('aiken'), name: `Aiken ${id}`, contacts: [], notes: '' }],
    ['model.create', { id: k('desk'), name: `Desk ${id}`, department: 'audio', category: 'Consoles', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }],
    ...show('lx', `${river} - LX`, 69, 71, k('mcd')),
    ...show('audio', `${river} - Audio`, 70, 70, k('aiken')),
    ['kit.add', { id: k('kit'), projectId: k('audio'), phaseId: null, modelId: k('desk'), qty: 2, subhireQty: 0, supplier: '', notes: '' }],
    ['task.save', { id: k('haze'), title: `Order haze ${id}`, note: '', jobId: k('audio'), ownerId: null, dueOn: null }],
    ['call.create', { id: k('call'), phaseId: k('audio-show'), projectId: k('audio'), project: `${river} - Audio`, phase: 'Show', venue: '', role: 'Audio tech', start: on(70), end: on(70), callTime: null, needed: 1, dayRateCents: null, details: '', replyBy: null }],
    ...show('one', `${lake} - LX`, 74, 74),
    ...show('two', `${lake} - Audio`, 74, 74),
    quote('one'),
    quote('two'),
  ]
  const context = await browser.newContext({ viewport: phoneSize })
  const res = await context.request.post('/api/sync/push', {
    data: { clientId: k('one-job'), mutations: mutations.map(([name, args], i) => ({ id: `${k('m')}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  expect((await res.json()).results.filter((r: { status: string }) => r.status !== 'applied')).toEqual([])

  const office = await context.newPage()
  await office.goto('/#jobs/tidy')
  await expect(office.getByRole('status').first()).toHaveText('Up to date')
  const several = office.getByRole('region', { name: 'The same job, brought in as several' })
  const group = several.locator('li.is-on').filter({ hasText: `${river} - LX` }).filter({ has: office.getByRole('textbox') })
  await expect(group.getByRole('checkbox')).toHaveCount(2)
  await group.getByRole('button', { name: 'Make 2 jobs one' }).click()
  // The whole question is on the screen, from its first line to its buttons, with the safe answer in hand.
  const question = group.getByRole('group', { name: `Make 2 jobs one job, ${river}?` })
  await expect(question.getByRole('button', { name: 'Not now' })).toBeFocused()
  await expect(question).toBeInViewport({ ratio: 1 })
  await expect(question).toContainText(`Everything on ${river} - Audio goes onto ${river} - LX: 1 day, 1 crew call, 2 items of kit and 1 task, with its notes and any emails about it.`)
  await expect(question).toContainText(`${river} - Audio is for Aiken ${id}: the one job is for MCD ${id}.`)
  await expect(question).toContainText(`The kit on ${river} - Audio is held for all the one job's days`)
  await expect(question).toContainText(`${river} - LX is renamed ${river}, and ${river} - Audio is removed. Anyone booked stays booked.`)
  expect(await office.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phoneSize.width)

  await question.getByRole('button', { name: 'Make it one job' }).click()
  // Said where the group was, on the screen and with the focus, not above it as the page closes up.
  const made = several.getByRole('status').filter({ hasText: `Made 2 jobs one: ${river}.` })
  await expect(made).toBeFocused()
  await expect(made).toBeInViewport({ ratio: 1 })
  await expect(office.getByRole('status').first()).toHaveText('Up to date')
  await several.getByRole('link', { name: 'Open it' }).click()

  // The one job has both jobs' days, the crew call, the kit and the task.
  await expect(office.getByRole('heading', { name: river, level: 1 })).toBeVisible()
  await office.goto(`/#jobs/${k('lx')}/kit`)
  await expect(office.getByText(`Desk ${id}`).first()).toBeVisible()
  await office.goto(`/#jobs/${k('audio')}`)
  await expect(office.getByText(`Desk ${id}`)).toHaveCount(0)

  // Two that each have a quote are said to be two before anything is asked.
  await office.goto('/#jobs/tidy')
  const both = several.locator('li.is-on').filter({ hasText: `${lake} - LX` }).filter({ has: office.getByRole('textbox') })
  await both.getByRole('button', { name: 'Make 2 jobs one' }).click()
  await expect(both.getByRole('alert')).toHaveText(`${lake} - Audio and ${lake} - LX each have a quote. A job has one quote, so make them one by hand.`)
  await expect(both.getByRole('button', { name: 'Make it one job' })).toHaveCount(0)
})
