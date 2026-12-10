import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * Their kit itself (ADR 0255), the third step of sub-hire: an order's kit is
 * booked in at our warehouse from the job's Kit tab, one short; it shows on
 * the job's pick list marked as the supplier's, is counted out with the job
 * and back, and goes back to the supplier with one damaged and a note. Names
 * carry this run's tag, as the test server is shared. SHOTS=1 refreshes the
 * blueprint's pictures.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `docs/hub/img/${name}.png` } : undefined)
const phoneSize = { width: 390, height: 844 }

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `got-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `got-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test('their kit is booked in, goes out and back with the job, and back to them with what was damaged', async ({ browser, request }) => {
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
    ['phase.add', { id: `show-${id}`, projectId: `job-${id}`, name: 'Show', start: day(2), end: day(3), venueId: null, notes: '' }],
    ['kit.add', { id: `heads-${id}`, projectId: `job-${id}`, phaseId: null, modelId: `spiider-${id}`, qty: 8, subhireQty: 8, supplier: murt, notes: '' }],
    ['kit.add', { id: `haze-${id}`, projectId: `job-${id}`, phaseId: null, modelId: `hazer-${id}`, qty: 2, subhireQty: 2, supplier: murt, notes: '' }],
    [
      'subhireOrder.create',
      {
        id: `po-${id}`,
        projectId: `job-${id}`,
        supplier: murt,
        delivery: 'deliver',
        inDay: day(1),
        backDay: day(4),
        lines: [
          { modelId: `spiider-${id}`, qty: 8 },
          { modelId: `hazer-${id}`, qty: 2 },
        ],
        notes: '',
      },
    ],
    ['subhireOrder.update', { id: `po-${id}`, status: 'confirmed', supplierRef: 'MH-77' }],
  ])

  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.goto(`/#jobs/job-${id}/kit`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const card = page.getByRole('region', { name: 'Sub-hire' })
  const from = card.getByRole('article', { name: murt })

  // Seven of the eight heads came in.
  await from.getByRole('button', { name: 'Book in', exact: true }).click()
  const bookIn = from.getByRole('form', { name: /^Book in PO/ })
  await expect(bookIn.getByRole('textbox', { name: `How many ${spiider}` })).toHaveValue('8')
  await bookIn.getByRole('textbox', { name: `How many ${spiider}` }).fill('7')
  await bookIn.getByRole('button', { name: 'Book in' }).click()
  await expect(from.getByText('Their kit 9 of 10 in')).toBeVisible()
  await expect(from.getByText(`Short: 1 × ${spiider}.`)).toBeVisible()

  // On the pick list, marked as theirs, out with the job in one press a product.
  await page.goto(`/#jobs/job-${id}/pick`)
  const hired = page.getByRole('region', { name: `Hired in from ${murt}` })
  const heads = hired.getByRole('article', { name: `${spiider} from ${murt}` })
  await expect(heads.getByText(`${murt}'s`)).toBeVisible()
  await expect(heads.getByText('0 of 7 out, 1 short from them')).toBeVisible()
  await heads.getByRole('button', { name: 'Count out 7' }).click()
  await expect(page.getByText(`7 × ${spiider} from ${murt} counted out.`)).toBeVisible()
  await hired
    .getByRole('article', { name: `${hazer} from ${murt}` })
    .getByRole('button', { name: 'Count out 2' })
    .click()
  await expect(heads.getByText('7 of 7 out, 1 short from them')).toBeVisible()
  await hired.scrollIntoViewIfNeeded()
  await page.screenshot(shot('subhire-pick'))

  // And back from the job.
  // On a phone the way is changed from the pick bar's More (ADR 0272).
  await page.getByRole('region', { name: 'Next' }).getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Coming back' }).click()
  await hired
    .getByRole('article', { name: `${spiider} from ${murt}` })
    .getByRole('button', { name: 'Count back all 7' })
    .click()
  await hired
    .getByRole('article', { name: `${hazer} from ${murt}` })
    .getByRole('button', { name: 'Count back all 2' })
    .click()
  await expect(heads.getByText('7 of 7 back')).toBeVisible()

  // Back to the supplier, one head damaged.
  await page.goto(`/#jobs/job-${id}/kit`)
  await expect(from.getByText('Their kit 9 of 10 in · 9 out with the job · 9 back from it')).toBeVisible()
  await from.getByRole('button', { name: 'Back to the supplier' }).click()
  const back = from.getByRole('form', { name: `Back to ${murt}` })
  await expect(back.getByRole('textbox', { name: `How many ${spiider}`, exact: true })).toHaveValue('7')
  await back.getByRole('textbox', { name: `How many ${spiider} are damaged` }).fill('1')
  await back.getByRole('textbox', { name: `Note on ${spiider}` }).fill('Cracked lens on one')
  await from.scrollIntoViewIfNeeded()
  await page.screenshot(shot('subhire-back'))
  await back.getByRole('button', { name: 'Back to the supplier' }).click()
  await expect(from.getByText('Their kit All 9 back to them')).toBeVisible()
  await expect(from.getByText(`Back to them: 1 × ${spiider} damaged, Cracked lens on one.`)).toBeVisible()
  await from.scrollIntoViewIfNeeded()
  await page.screenshot(shot('subhire-done'))
})
