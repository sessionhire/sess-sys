import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * Suppliers (ADR 0253), the first step of sub-hire: Stock › Suppliers lists
 * the names a job's kit gives for what it hires in, with no details yet,
 * beside those with details; one is filled in from its page, renamed on the
 * job's kit with it, and the job's "From" box suggests it. Names carry this
 * run's tag, as the test server is shared. SHOTS=1 refreshes the blueprint's
 * pictures.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `docs/hub/img/${name}.png` } : undefined)
const phoneSize = { width: 390, height: 844 }
const deskSize = { width: 1280, height: 900 }

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `sup-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `sup-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test('a name typed on a job becomes a supplier with details, renamed on the job too', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const murt = `Murt ${id}`
  const lightco = `Lightco ${id}`
  const job = `Kormac ${id}`
  const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10)
  await push(request, id, [
    [
      'model.create',
      {
        id: `spiider-${id}`,
        name: `Robe Spiider ${id}`,
        department: 'lighting',
        category: 'Moving heads',
        tracking: 'bulk',
        isCase: false,
        valueCents: null,
        notes: '',
      },
    ],
    ['project.create', { id: `job-${id}`, name: job, clientId: null, venueId: null, status: 'confirmed', notes: '', prepDays: 0, returnDays: 0 }],
    ['phase.add', { id: `show-${id}`, projectId: `job-${id}`, name: 'Show', start: day, end: day, venueId: null, notes: '' }],
    ['kit.add', { id: `line-${id}`, projectId: `job-${id}`, phaseId: null, modelId: `spiider-${id}`, qty: 8, subhireQty: 4, supplier: murt, notes: '' }],
    [
      'supplier.upsert',
      {
        id: `lightco-${id}`,
        name: lightco,
        contacts: [{ name: 'Aoife Byrne', role: 'Hire desk', email: 'hire@lightco.example', phone: '+353 1 555 0100' }],
        address: 'Unit 9\nNaas Road\nDublin 12',
        website: 'lightco.example',
        hires: 'Hazers, LED wall',
        notes: '',
      },
    ],
  ])

  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.goto('/#stock/suppliers')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await expect(page.getByRole('heading', { name: 'Suppliers', level: 1 })).toBeVisible()
  await page.getByLabel('Find a supplier').fill(id)
  const list = page.getByRole('region', { name: 'Every supplier' })
  await expect(list.getByRole('link', { name: new RegExp(`${lightco}.*Hazers, LED wall · Aoife Byrne`) })).toBeVisible()
  await expect(list.getByRole('link', { name: new RegExp(`${murt}.*1 job · Only a name so far`) })).toBeVisible()
  await page.screenshot(shot('suppliers-phone'))

  // The name from the job opens a page of its own, with the job, and its details are added there.
  await list.getByRole('link', { name: new RegExp(murt) }).click()
  await expect(page.getByRole('heading', { name: murt, level: 1 })).toBeVisible()
  const jobs = page.getByRole('region', { name: 'Jobs' })
  await expect(jobs.getByRole('link', { name: new RegExp(`${job}.*4 × Robe Spiider ${id}`) })).toBeVisible()
  await page.getByRole('button', { name: 'Add details' }).click()
  const form = page.getByRole('form', { name: `Change ${murt}` })
  await form.getByLabel('Name', { exact: true }).first().fill(`Murt Hire ${id}`)
  await form.getByRole('group', { name: 'Contact 1' }).getByLabel('Name').fill('Ciarán Murphy')
  await form.getByRole('group', { name: 'Contact 1' }).getByLabel('Role').fill('Hire desk')
  await form.getByLabel('Collect from').fill('Unit 4\nBallymount\nDublin 12')
  await form.getByLabel('We hire').fill('Moving heads, hazers')
  await form.getByLabel('Website').fill('murt.example')
  await form.getByRole('button', { name: 'Save supplier' }).click()
  await expect(page.getByRole('heading', { name: `Murt Hire ${id}`, level: 1 })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`#stock/suppliers/[^~]`))
  const details = page.getByRole('region', { name: 'Details' })
  await expect(details.getByText('Ciarán Murphy')).toBeVisible()
  await expect(details.getByRole('link', { name: 'murt.example' })).toHaveAttribute('href', 'https://murt.example')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.screenshot(shot('supplier-phone'))

  // The job's kit has the new name, and its "From" box suggests both suppliers.
  await page.goto(`/#jobs/job-${id}/kit`)
  await expect(page.getByText(`4 subhired from Murt Hire ${id}.`)).toBeVisible()
  const names = await page.locator('#supplier-names option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))
  expect(names).toEqual(expect.arrayContaining([`Murt Hire ${id}`, lightco]))

  // Two suppliers of one name are refused, saying which.
  await page.goto('/#stock/suppliers')
  await page.getByRole('button', { name: 'New supplier' }).first().click()
  const add = page.getByRole('form', { name: 'New supplier' })
  await add.getByLabel('Name').fill(`  murt hire ${id} `)
  await add.getByRole('button', { name: 'Add supplier' }).click()
  await expect(add.getByText(`There's already a supplier called Murt Hire ${id}.`)).toBeVisible()

  const desk = await (await browser.newContext({ viewport: deskSize })).newPage()
  await desk.goto('/#stock/suppliers')
  await expect(desk.locator('.conn')).toHaveText('Up to date')
  await desk.getByLabel('Find a supplier').fill(id)
  await expect(desk.getByRole('region', { name: 'Every supplier' }).getByRole('link')).toHaveCount(2)
  await desk.screenshot(shot('suppliers-desk'))
})
