import { expect, test, type APIRequestContext, type Page } from './test.js'

/**
 * No money missed (audit of 22 December 2026, findings 9 to 11): a quote's hire reaches kit the job already has; the Send
 * step and the client's page name terms and a way to pay only when there are some; and Admin works its delivery prices
 * through as they're typed. Names carry this run's tag, as the test server is shared.
 */

const phoneSize = { width: 390, height: 844 }

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `nm-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `nm-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

async function ready(page: Page, hash: string) {
  await page.goto(`/${hash}`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
}

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

test("a quote's hire reaches kit the job already has, in one press", async ({ browser, request }) => {
  const id = `h${Date.now().toString(36)}`
  const box = `Y10P ${id}`
  await push(request, id, [
    ['model.create', { id: `y10-${id}`, name: box, department: 'audio', category: 'Sound', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }],
    ['project.create', { id: `job-${id}`, name: `Hire carried ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '', prepDays: 0, returnDays: 0 }],
    ['phase.add', { id: `show-${id}`, projectId: `job-${id}`, name: 'Show', start: day(30), end: day(30), venueId: null, notes: '' }],
    // Six on the kit list already, none of them said to be hired in; the quote hires all six.
    ['kit.add', { id: `kit-${id}`, projectId: `job-${id}`, phaseId: null, modelId: `y10-${id}`, qty: 6, subhireQty: 0, supplier: '', notes: '' }],
    [
      'quote.save',
      {
        id: `q-${id}`,
        projectId: `job-${id}`,
        lines: [{ id: `l-${id}`, kind: 'kit', what: box, ref: null, group: 'Audio', qty: 6, days: 1, unitCents: 4_000, vat: '23', modelId: `y10-${id}`, subhireQty: 6, supplier: `PSI ${id}` }],
        discountPct: 0,
        notes: '',
      },
    ],
    ['quote.sent', { id: `q-${id}`, on: day(0) }],
  ])
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await ready(page, `#jobs/job-${id}/kit`)
  const offer = page.getByRole('group', { name: 'Subhired on the quote' })
  await expect(offer).toContainText(`6 × ${box} from PSI ${id}`)
  await offer.getByRole('button', { name: 'Mark as subhired' }).click()
  await expect(offer).toHaveCount(0)
  await expect(page.getByText(`All subhired from PSI ${id}.`)).toBeVisible()
  // And it's then ready to order, under Sub-hire.
  await expect(page.getByRole('region', { name: 'Sub-hire' }).getByRole('article', { name: `PSI ${id}` })).toContainText(`6 × ${box}`)
})

test('terms and a way to pay are named only when there are some', async ({ browser, request }) => {
  const id = `t${Date.now().toString(36)}`
  const settings = async (terms: string, bank: string) => push(request, `${id}-${terms.length}-${bank.length}`, [['quoting.update', { nextNumber: null, terms, bank }]])
  await push(request, id, [
    ['project.create', { id: `job-${id}`, name: `No terms ${id}`, clientId: null, venueId: null, status: 'enquiry', notes: '' }],
    ['phase.add', { id: `show-${id}`, projectId: `job-${id}`, name: 'Show', start: day(30), end: day(30), venueId: null, notes: '' }],
    ['quote.save', { id: `q-${id}`, projectId: `job-${id}`, lines: [{ id: `l-${id}`, kind: 'other', what: 'PA and lights', ref: null, group: 'Other', qty: 1, days: 1, unitCents: 50_000, vat: '23' }], discountPct: 0, notes: '' }],
  ])
  try {
    await settings('', '')
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
    await ready(page, `#jobs/job-${id}/quote`)
    const draft = page.getByRole('form', { name: 'Version 1, a draft' })
    // Sending is on the Client side, where the page is shown as the client gets it.
    const toClient = () => draft.getByRole('button', { name: 'See it as the client gets it' }).click()
    await toClient()
    await expect(draft.getByText("The PDF, the printed page and the client's link show the same, on your letterhead.")).toBeVisible()
    await expect(draft.locator('.send-without')).toContainText('No terms or bank details are set yet')
    await expect(draft.locator('.send-without').getByRole('link', { name: 'Admin › Company › Printed quotes' })).toHaveAttribute('href', '#admin/company/quotes')
    await settings('Payment within 30 days.', '')
    await page.reload()
    await expect(page.locator('.conn')).toHaveText('Up to date')
    await toClient()
    await expect(draft.getByText('on your letterhead, with your terms.')).toBeVisible()
    await expect(draft.locator('.send-without')).toContainText('No bank details are set yet')
    await settings('Payment within 30 days.', 'IBAN IE00 TEST')
    await page.reload()
    await expect(page.locator('.conn')).toHaveText('Up to date')
    await toClient()
    await expect(draft.getByText('on your letterhead, with your terms and how to pay.')).toBeVisible()
    await expect(draft.locator('.send-without')).toHaveCount(0)
  } finally {
    await settings('', '')
  }
})

test('Admin works the delivery prices through as they are typed', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await ready(page, '#admin/company/delivery')
  const card = page.getByRole('region', { name: 'Delivery and collection' })
  await card.getByLabel('Set amount').fill('160')
  await card.getByLabel('Covers up to').fill('25')
  await card.getByLabel('Each km after').fill('1')
  // Two trips: €320 in Dublin; (160 + 175) × 2 to Galway or Cork; (160 + 375) × 2 to the far end of the country.
  await expect(card.locator('.delivery-example')).toHaveText('At these prices, delivery and collection before VAT comes to: 20 km away, €320.00; 200 km away, €670.00; 400 km away, €1,070.00.')
  // Ten times too much a km reads as a sum nobody would charge, before it's saved.
  await card.getByLabel('Each km after').fill('10')
  await expect(card.locator('.delivery-example')).toContainText('400 km away, €7,820.00')
})
