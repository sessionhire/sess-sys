import { expect, test, type APIRequestContext } from './test.js'
import { keepsAtLargerText } from './larger-text.ts'

/**
 * The load-out check on the crew chief's link (ADR 0302). Whoever ran the day checks the van against the job's kit before
 * it leaves the venue: each line ticked as on the van, or given how many aren't. What isn't goes on Repairs as missing from
 * the job, and Coming back in the app says who checked the van, when, and what wasn't on it. To take the screens, run with
 * SHOTS=<folder>.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `${process.env.SHOTS}/${name}.png` } : undefined)

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: {
      clientId: `loadout-${id}`,
      mutations: mutations.map(([name, args], i) => ({ id: `lo-${id}-${i}-${name}`, name, args, createdAt: new Date().toISOString() })),
    },
  })
  const results = (await res.json()).results as { status: string }[]
  expect(
    results.map((r) => r.status),
    JSON.stringify(results),
  ).toEqual(mutations.map(() => 'applied'))
}

test('the crew chief checks the van at the load-out on their link, and the warehouse sees what was said', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const named = (name: string) => (process.env.SHOTS ? name : `${name} ${id}`)
  const [job, mic, cable, di, chief] = [named('Quay Sessions'), named('Shure SM58'), named('XLR 10 m'), named('DI box'), named('Aoife Brennan')]
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })
  const day = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
  const product = (key: string, name: string) =>
    ['model.create', { id: `${key}-${id}`, name, department: 'audio', category: '', tracking: 'bulk', isCase: false, valueCents: 4500, notes: '' }] as [
      string,
      Record<string, unknown>,
    ]
  const kit = (key: string, qty: number) =>
    ['kit.add', { id: `k-${key}-${id}`, projectId: `j-${id}`, phaseId: null, modelId: `${key}-${id}`, qty, subhireQty: 0, supplier: '', notes: '' }] as [
      string,
      Record<string, unknown>,
    ]
  await push(request, id, [
    [
      'person.upsert',
      { id: `a-${id}`, name: chief, kind: 'freelancer', email: `a-${id}@example.com`, phone: null, skills: [], dayRateCents: 30000, notes: '' },
    ],
    product('m', mic),
    product('c', cable),
    product('d', di),
    ['project.create', { id: `j-${id}`, name: job, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `p-${id}`, projectId: `j-${id}`, name: 'Show', start: day(-2), end: day(-1), venueId: null, notes: '' }],
    ['phase.update', { id: `p-${id}`, contactId: `a-${id}` }],
    kit('m', 4),
    kit('c', 12),
    kit('d', 2),
  ])
  const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: { entity: string; id: string; data: { linkToken: string } }[] }
  const link = `/f/${changes.filter((c) => c.entity === 'person' && c.id === `a-${id}`).pop()!.data.linkToken}`

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await phone.newPage()
  await page.goto(link)
  await page.getByRole('link', { name: `Check the van at the load-out of ${job}` }).click()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await keepsAtLargerText(page, 'the load-out page')
  await expect(page.getByRole('heading', { name: `Load-out: ${job}` })).toBeVisible()
  await expect(page.getByText('18 pieces on our list for this job.')).toBeVisible()
  // Nothing is ticked for them, and a line left unanswered is asked for again.
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await page.getByRole('checkbox', { name: `4 × ${mic}` }).check()
  const cables = page.locator('.lo-line').filter({ hasText: cable })
  await cables.getByLabel('Not on the van').fill('2')
  await page.getByRole('button', { name: "The van's checked" }).click()
  await expect(page.getByRole('alert')).toHaveText("1 line isn't answered yet. Tick each one that's on the van, or say how many aren't.")
  await expect(page.getByRole('checkbox', { name: `4 × ${mic}` })).toBeChecked()
  await expect(cables.getByLabel('Not on the van')).toHaveValue('2')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot(shot('12-load-out-link-phone'))
  await page.getByRole('checkbox', { name: `2 × ${di}` }).check()
  await page.getByRole('button', { name: "The van's checked" }).click()
  await expect(page.getByRole('status')).toContainText("the warehouse and the office have what wasn't on it as missing from the job")
  await expect(page.locator('.lo-said')).toContainText('2 of 18 pieces not on the van. Checked by you')
  await expect(page.locator('.lo-short')).toHaveText(`2 × ${cable}`)
  await page.screenshot(shot('13-load-out-checked-phone'))

  // The warehouse, checking the job back in the day after (a job that's over opens on Coming back): what the crew chief said of the van, and the cables as missing from the job.
  const app = await phone.newPage()
  await app.goto(`/#jobs/j-${id}/pick`)
  await expect(app.locator('.conn')).toHaveText('Up to date')
  const said = app.locator('.load-out-said')
  await expect(said).toContainText(`Van checked at the load-out by ${chief}`)
  await expect(said).toContainText(`2 of 18 pieces weren't on it (2 × ${cable}). They're on Repairs as missing from this job.`)
  await app.evaluate(() => window.scrollTo(0, 0))
  await app.screenshot(shot('14-load-out-coming-back-phone'))
  await app.goto('/#stock/repairs')
  await expect(app.getByText('Not on the van at the load-out of').first()).toBeVisible()
})
