import { dayLabel } from '../shared/src/crew-days.ts'
import { expect, test, type APIRequestContext, type Page } from './test.js'

/**
 * A job's load weight (ADR 0251), on its Transport tab: what its kit weighs on the day the most of it is out, said as
 * "at least" while some of it has no weight, with those products listed to be weighed.
 */

const phoneSize = { width: 390, height: 844 }

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: {
      clientId: `load-${id}`,
      mutations: mutations.map(([name, args], i) => ({ id: `load-${id}-${i}`, name, args, createdAt: new Date().toISOString() })),
    },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

async function ready(page: Page, hash: string) {
  await page.goto(`/${hash}`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
}

test("a job's Transport tab says what its kit weighs, and which products have no weight", async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  const bulk = { department: 'audio', category: 'Sound', tracking: 'bulk', isCase: false, notes: '', valueCents: null }
  const line = (name: string, phaseId: string | null, qty: number) => ({
    id: `${name}-line-${id}`,
    projectId: `job-${id}`,
    phaseId,
    modelId: `${name}-${id}`,
    qty,
    subhireQty: 0,
    supplier: '',
    notes: '',
  })
  await push(request, id, [
    ['model.create', { id: `sub-${id}`, name: `Sub ${id}`, ...bulk, weightKg: 65 }],
    ['model.create', { id: `amp-${id}`, name: `Amp ${id}`, ...bulk, weightKg: 12.5 }],
    ['model.create', { id: `stand-${id}`, name: `Stand ${id}`, ...bulk }],
    ['project.create', { id: `job-${id}`, name: `Load ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `build-${id}`, projectId: `job-${id}`, name: 'Build', start: day(10), end: day(10), venueId: null, notes: '' }],
    ['phase.add', { id: `show-${id}`, projectId: `job-${id}`, name: 'Show', start: day(11), end: day(11), venueId: null, notes: '' }],
    // Four amps for the whole job and two subs: 50 + 130 kg.
    ['kit.add', line('amp', null, 4)],
    ['kit.add', line('sub', null, 2)],
  ])

  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await ready(office, `#jobs/job-${id}`)
  await office.getByRole('tab', { name: /^Transport/ }).click()
  const card = office.getByRole('region', { name: 'Load weight' })
  await expect(card.locator('.load-figure')).toHaveText('180 kg.')
  await expect(card).toContainText('Every one of its 6 things is weighed')

  // Six stands with no weight for the show only: the show day is the heaviest, and the figure is at least that.
  await push(request, `${id}-2`, [['kit.add', line('stand', `show-${id}`, 6)]])
  await expect(card.locator('.load-figure')).toContainText('At least 180 kg, on')
  await expect(card.locator('.load-figure')).toContainText('6 things on it have no weight')
  await card.getByText('1 product with no weight').click()
  await expect(card.getByRole('link', { name: `Stand ${id}` })).toBeVisible()
  await expect(card.locator('.load-unweighed')).toContainText('× 6')
  if (process.env.E2E_SHOTS) {
    await card.evaluate((e) => e.scrollIntoView({ block: 'center' }))
    await office.screenshot({ path: `${process.env.E2E_SHOTS}/1-load-weight-phone.png` })
  }

  // Weighed on its page, the stand comes into the load at once.
  await push(request, `${id}-3`, [['model.update', { id: `stand-${id}`, weightKg: 8 }]])
  await expect(card.locator('.load-figure')).toContainText('228 kg, on')
  await expect(card).toContainText('Every one of its 12 things is weighed')
})

test('the load is set against the vans booked, weighed where it is short of weights, and said on the pick list', async ({ browser, request }) => {
  const id = `v${Date.now().toString(36)}`
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  const bulk = { department: 'audio', category: 'Sound', tracking: 'bulk', isCase: false, notes: '', valueCents: null }
  const line = (name: string, qty: number) => ({
    id: `${name}-line-${id}`,
    projectId: `job-${id}`,
    phaseId: null,
    modelId: `${name}-${id}`,
    qty,
    subhireQty: 0,
    supplier: '',
    notes: '',
  })
  const van = (payloadKg: number | null) => ({ id: `van-${id}`, name: `Van ${id}`, registration: '', kind: 'van', seats: 3, payloadKg, notes: '', checks: {} })
  await push(request, id, [
    ['model.create', { id: `sub-${id}`, name: `Sub ${id}`, ...bulk, weightKg: 65 }],
    ['model.create', { id: `led-${id}`, name: `Wash ${id}`, ...bulk, department: 'lighting' }],
    ['vehicle.save', van(null)],
    ['project.create', { id: `job-${id}`, name: `Van load ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `show-${id}`, projectId: `job-${id}`, name: 'Show', start: day(10), end: day(10), venueId: null, notes: '' }],
    ['kit.add', line('sub', 4)],
    ['kit.add', line('led', 10)],
    [
      'vehicleBooking.add',
      {
        id: `vb-${id}`,
        vehicleId: `van-${id}`,
        projectId: `job-${id}`,
        phaseId: null,
        start: day(10),
        end: day(10),
        driverId: null,
        notes: '',
        override: false,
      },
    ],
  ])

  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await ready(office, `#jobs/job-${id}`)
  await office.getByRole('tab', { name: /^Transport/ }).click()
  const card = office.getByRole('region', { name: 'Load weight' })
  await expect(card.locator('.load-figure')).toHaveText('At least 260 kg: 10 things on it have no weight.')
  // A van with no payload can't be set against.
  await expect(card.locator('.load-fit')).toContainText(`Van ${id} has no payload given`)
  await expect(card.locator('.load-fit').getByRole('link', { name: 'its page' })).toHaveAttribute('href', `#stock/vehicles/van-${id}`)

  // A small payload: over, said in amber.
  await push(request, `${id}-2`, [['vehicle.save', van(200)]])
  await expect(card.locator('.load-fit')).toHaveText(`Over by 60 kg before the kit with no weight: Van ${id} carries 200 kg.`)
  await expect(card.locator('.load-fit')).toHaveClass(/warn/)

  // The washes weighed here, one at a time: a slip is refused where it was typed, a weight is taken.
  await card.getByText('1 product with no weight').click()
  const weigh = card.getByRole('form', { name: `Weight of Wash ${id}` })
  await weigh.getByLabel(`Weight of one Wash ${id}, in kg`).fill('lots')
  await weigh.getByRole('button', { name: 'Save' }).click()
  await expect(weigh.getByRole('alert')).toContainText('The weight of one, in kilos')
  if (process.env.E2E_SHOTS) {
    await card.evaluate((e) => e.scrollIntoView({ block: 'center' }))
    await office.screenshot({ path: `${process.env.E2E_SHOTS}/2-over-and-weigh-phone.png` })
  }
  await weigh.getByLabel(`Weight of one Wash ${id}, in kg`).fill('7,5')
  await weigh.getByRole('button', { name: 'Save' }).click()
  await expect(card.locator('.load-figure')).toHaveText('335 kg.')
  await expect(card.locator('.load-fit')).toHaveText(`Over by 135 kg: Van ${id} carries 200 kg.`)

  // A bigger van, and it fits.
  await push(request, `${id}-3`, [['vehicle.save', van(1200)]])
  await expect(card.locator('.load-fit')).toHaveText(`Van ${id} carries 1,200 kg: 865 kg to spare.`)
  await expect(card.locator('.load-fit')).not.toHaveClass(/warn/)
  if (process.env.E2E_SHOTS) {
    await card.evaluate((e) => e.scrollIntoView({ block: 'center' }))
    await office.screenshot({ path: `${process.env.E2E_SHOTS}/3-fits-the-van-phone.png` })
  }

  // The warehouse sees it where it loads the van.
  await ready(office, `#jobs/job-${id}/pick`)
  await expect(office.getByRole('list', { name: 'Before you start' })).toContainText('Load: 335 kg, 865 kg under the payload')
  if (process.env.E2E_SHOTS) await office.screenshot({ path: `${process.env.E2E_SHOTS}/4-pick-list-load-phone.png` })
})

test('a van for the way out and another for the way back are each set against the load, a day at a time (ADR 0369)', async ({ browser, request }) => {
  const id = `d${Date.now().toString(36)}`
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  const on = (n: number) => dayLabel(day(n), day(0))
  const bulk = { department: 'audio', category: 'Sound', tracking: 'bulk', isCase: false, notes: '', valueCents: null }
  const van = (n: number, payloadKg: number) => ({
    id: `van${n}-${id}`,
    name: `Van ${n} ${id}`,
    registration: '',
    kind: 'van',
    seats: 3,
    payloadKg,
    notes: '',
    checks: {},
  })
  const booked = (n: number, on: number) => ({
    id: `vb${n}-${id}`,
    vehicleId: `van${n}-${id}`,
    projectId: `job-${id}`,
    phaseId: null,
    start: day(on),
    end: day(on),
    driverId: null,
    notes: '',
    override: false,
  })
  await push(request, id, [
    ['model.create', { id: `sub-${id}`, name: `Sub ${id}`, ...bulk, weightKg: 65 }],
    ['vehicle.save', van(1, 1000)],
    ['vehicle.save', van(2, 1000)],
    ['project.create', { id: `job-${id}`, name: `Two runs ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `show-${id}`, projectId: `job-${id}`, name: 'Show', start: day(10), end: day(13), venueId: null, notes: '' }],
    ['kit.add', { id: `sub-line-${id}`, projectId: `job-${id}`, phaseId: null, modelId: `sub-${id}`, qty: 28, subhireQty: 0, supplier: '', notes: '' }],
    ['vehicleBooking.add', booked(1, 10)],
    ['vehicleBooking.add', booked(2, 13)],
  ])

  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await ready(office, `#jobs/job-${id}`)
  await office.getByRole('tab', { name: /^Transport/ }).click()
  const card = office.getByRole('region', { name: 'Load weight' })
  await expect(card.locator('.load-figure')).toHaveText('1,820 kg.')
  // Each van carries all of it on its own day: neither is helped by the other.
  await expect(card.locator('.load-fit')).toHaveText([
    `Over by 820 kg on ${on(10)}: Van 1 ${id} carries 1,000 kg.`,
    `Over by 820 kg on ${on(13)}: Van 2 ${id} carries 1,000 kg.`,
  ])
  await expect(card.locator('.load-fit.warn')).toHaveCount(2)
  await expect(card).toContainText('Kit goes out with the vans booked on or just before its first day')
  if (process.env.E2E_SHOTS) {
    await card.evaluate((e) => e.scrollIntoView({ block: 'center' }))
    await office.screenshot({ path: `${process.env.E2E_SHOTS}/5-two-runs-phone.png` })
  }

  // The warehouse reads the worse of the two where it loads the van.
  await ready(office, `#jobs/job-${id}/pick`)
  await expect(office.getByRole('list', { name: 'Before you start' })).toContainText(
    `Load: 1,820 kg. Over by 820 kg on ${on(10)}: Van 1 ${id} carries 1,000 kg.`,
  )

  // Booked for the same day, the two share it, and there is one run to say.
  await push(request, `${id}-2`, [['vehicleBooking.update', { id: `vb2-${id}`, start: day(10), end: day(10) }]])
  await ready(office, `#jobs/job-${id}`)
  await office.getByRole('tab', { name: /^Transport/ }).click()
  await expect(card.locator('.load-fit')).toHaveText([`Van 1 ${id} and Van 2 ${id} carry 2,000 kg between them: 180 kg to spare.`])
  await expect(card).not.toContainText('Kit goes out with the vans')
})
