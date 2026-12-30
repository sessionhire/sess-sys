import { expect, test, type APIRequestContext } from './test.js'

/**
 * Orders to suppliers (ADR 0254), the second step of sub-hire: a job's Kit
 * tab says what it hires in from each supplier, the order is made from it
 * in one press with the days the kit is held, a price is agreed, it's marked
 * ordered and the PDF downloads; when the kit changes after, the card says
 * what differs and puts the order right. Names carry this run's tag, as the
 * test server is shared. SHOTS=1 refreshes the blueprint's pictures.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `docs/hub/img/${name}.png` } : undefined)
const phoneSize = { width: 390, height: 844 }
const deskSize = { width: 1280, height: 900 }

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `po-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `po-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test('an order is made from the kit, priced, sent, downloaded, and put right when the kit changes', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const murt = `Murt Hire ${id}`
  const spiider = `Robe Spiider ${id}`
  const hazer = `MDG ATMe ${id}`
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  const model = (key: string, name: string) =>
    [
      'model.create',
      { id: `${key}-${id}`, name, department: 'lighting', category: 'Moving heads', tracking: 'bulk', isCase: false, valueCents: null, notes: '' },
    ] as [string, Record<string, unknown>]
  await push(request, id, [
    model('spiider', spiider),
    model('hazer', hazer),
    ['project.create', { id: `job-${id}`, name: `Kormac ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '', prepDays: 0, returnDays: 0 }],
    ['phase.add', { id: `show-${id}`, projectId: `job-${id}`, name: 'Show', start: day(6), end: day(7), venueId: null, notes: '' }],
    ['kit.add', { id: `heads-${id}`, projectId: `job-${id}`, phaseId: null, modelId: `spiider-${id}`, qty: 8, subhireQty: 8, supplier: murt, notes: '' }],
    ['kit.add', { id: `haze-${id}`, projectId: `job-${id}`, phaseId: null, modelId: `hazer-${id}`, qty: 2, subhireQty: 2, supplier: murt, notes: '' }],
    [
      'supplier.upsert',
      {
        id: `murt-${id}`,
        name: murt,
        contacts: [{ name: 'Ciarán Murphy', role: 'Hire desk', email: 'hire@murt.example', phone: null }],
        address: 'Unit 4\nDublin 12',
        website: '',
        hires: '',
        notes: '',
      },
    ],
  ])

  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.goto(`/#jobs/job-${id}/kit`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const card = page.getByRole('region', { name: 'Sub-hire' })
  await expect(card.getByText('1 supplier still to order from.')).toBeVisible()
  const from = card.getByRole('article', { name: murt })
  await expect(from.getByText(`2 × ${hazer}, 8 × ${spiider}`)).toBeVisible()
  await expect(from.getByText('To order')).toBeVisible()

  // Made from the kit: the days the kit is held come filled in, and the Spiiders' price is agreed.
  await from.getByRole('button', { name: 'Make the order' }).click()
  const form = from.getByRole('form', { name: `Order from ${murt}` })
  await expect(form.getByLabel('In at our warehouse')).toHaveValue(day(6))
  // Each price sits on its own product's line, beside how many (audit of 22 December 2026, finding 12): it had fallen to a
  // line of its own, under the next product's name.
  for (const name of [spiider, hazer]) {
    const line = form.locator('.subhire-line', { hasText: name })
    const [words, price] = await Promise.all([line.locator('> span').boundingBox(), form.getByLabel(`Price for ${name}`).boundingBox()])
    expect(price!.y, `${name}'s price starts above the foot of its name`).toBeLessThan(words!.y + words!.height)
    expect(price!.y + price!.height, `${name}'s price ends below the top of its name`).toBeGreaterThan(words!.y)
    expect(price!.x, `${name}'s price is to the right of its name`).toBeGreaterThan(words!.x + words!.width - 1)
  }
  await form.getByLabel(`Price for ${spiider}`).fill('640')
  await form.getByLabel('Notes for them').fill('Deliver to the back gate.')
  await form.getByRole('button', { name: 'Make the order' }).click()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await expect(from.getByText(/PO \d{4} · Not sent yet/)).toBeVisible()
  await expect(from.getByText('They deliver to us and collect · prices to agree')).toBeVisible()
  await from.getByRole('button', { name: 'Mark as ordered' }).click()
  await expect(from.getByText(/PO \d{4} · Ordered/)).toBeVisible()
  await expect(card.getByText('Everything hired in is on an order.')).toBeVisible()
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // What was agreed comes off the job's margin (finding 14), with the line that has no price yet said beside it.
  await page.goto('/#jobs/money/margins')
  const row = page.getByRole('region', { name: 'Margin by job' }).getByRole('row', { name: new RegExp(`Kormac ${id}`) })
  await expect(page.getByRole('region', { name: 'Margin by job' })).toBeVisible()
  const all = page.getByRole('region', { name: 'Margin by job' }).getByRole('button', { name: /^Show all/ })
  if (await all.count()) await all.click()
  await expect(row.locator('td[data-label="Sub-hire"]')).toContainText('€640.00')
  await expect(row.locator('td[data-label="Sub-hire"]')).toContainText('1 line with no price agreed')
  await page.goto(`/#jobs/job-${id}/kit`)

  // The PDF, on the letterhead.
  const download = page.waitForEvent('download')
  await from.getByRole('button', { name: 'Download the order' }).click()
  expect((await download).suggestedFilename()).toMatch(new RegExp(`^PO \\d{4} Murt Hire ${id}\\.pdf$`))
  await page.screenshot(shot('subhire-phone'))

  // The kit changes after it went: the card says so, and puts the order right.
  await push(request, `${id}-more`, [['kit.update', { id: `heads-${id}`, qty: 10, subhireQty: 10 }]])
  await page.reload()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await expect(from.getByText(`${spiider}, 10 on the kit and 8 on the order`, { exact: false })).toBeVisible()
  await from.getByRole('button', { name: 'Make the order match the kit' }).click()
  await expect(from.getByText(`2 × ${hazer}, 10 × ${spiider}`)).toBeVisible()
  await expect(from.getByText('The kit and the order differ', { exact: false })).toHaveCount(0)

  // Confirmed, with their reference.
  await from.getByRole('button', { name: 'Mark as confirmed' }).click()
  await from.getByLabel('Their reference (optional)').fill('MH-2291')
  await from
    .getByRole('form', { name: /Confirm PO/ })
    .getByRole('button', { name: 'Mark as confirmed' })
    .click()
  await expect(from.getByText(/PO \d{4} · Confirmed/)).toBeVisible()
  await expect(from.getByText('their reference MH-2291', { exact: false })).toBeVisible()
  await expect(page.locator('.conn')).toHaveText('Up to date')

  const desk = await (await browser.newContext({ viewport: deskSize })).newPage()
  await desk.goto(`/#jobs/job-${id}/kit`)
  await expect(desk.locator('.conn')).toHaveText('Up to date')
  const deskCard = desk.getByRole('region', { name: 'Sub-hire' })
  await deskCard.scrollIntoViewIfNeeded()
  await deskCard.getByRole('button', { name: 'Change' }).click()
  await expect(deskCard.getByLabel(`Price for ${spiider}`)).toHaveValue('640')
  await deskCard.getByRole('form').scrollIntoViewIfNeeded()
  await desk.screenshot(shot('subhire-desk'))
})
