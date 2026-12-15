import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * More crew on the quote than on the job (Colly, 15 December 2026): raising how many on a crew line isn't the job
 * changing, so "Update the quote" mustn't take the job's numbers back over it. The quote keeps its numbers, and the job is
 * offered them: its calls ask for as many as the quote charges for, or the quote takes the job's, or it's left as is.
 */

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `more-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `more-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const line = (id: string, what: string, ref: string, qty: number) => ({ id, kind: 'crew', what, ref, group: 'Crew', qty, days: 1, unitCents: 40_000, vat: '23', per: 'day' })

async function job(request: APIRequestContext, id: string) {
  const call = (cid: string, role: string, needed: number) =>
    ['call.create', { id: cid, projectId: `job-${id}`, phaseId: `ph-${id}`, project: `More ${id}`, phase: 'Show', venue: '', role, start: day(30), end: day(30), callTime: null, needed, dayRateCents: null, details: '', replyBy: null }] as [string, Record<string, unknown>]
  await push(request, id, [
    ['project.create', { id: `job-${id}`, name: `More ${id}`, clientId: null, venueId: null, status: 'enquiry', notes: '' }],
    ['phase.add', { id: `ph-${id}`, projectId: `job-${id}`, name: 'Show', start: day(30), end: day(30), venueId: null, notes: '' }],
    call(`led-${id}`, 'LED Tech', 3),
    call(`aud-${id}`, 'Audio Tech', 3),
    ['quote.save', { id: `q-${id}`, projectId: `job-${id}`, lines: [line(`l1-${id}`, 'LED Tech (Show)', `led-${id}`, 3), line(`l2-${id}`, 'Audio Tech (Show)', `aud-${id}`, 3)], discountPct: 0, notes: '' }],
  ])
}

test('crew raised on the quote stay raised, and the job can be asked for them', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  await job(request, id)
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await page.goto(`/#jobs/job-${id}/quote`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const draft = page.getByRole('form', { name: 'Version 1, a draft' })
  await draft.getByLabel('Line 1: how many').fill('4')
  await draft.getByLabel('Line 2: how many').fill('5')
  await expect(draft.locator('.save-state')).toHaveText('Saved')

  // Not "the job has changed": the quote did, and the card says so the other way round.
  await expect(page.getByRole('region', { name: 'The job has changed' })).toHaveCount(0)
  const more = page.getByRole('region', { name: 'More crew on the quote than the job' })
  await expect(more.getByRole('listitem')).toHaveText(['LED Tech (Show): 4 on the quote, 3 on the job', 'Audio Tech (Show): 5 on the quote, 3 on the job'])
  await more.getByRole('button', { name: 'Add them to the job' }).click()
  await expect(more).toHaveCount(0)
  await expect(draft.getByLabel('Line 1: how many')).toHaveValue('4')
  await expect(draft.getByLabel('Line 2: how many')).toHaveValue('5')

  // Kept after a reload, and the job's calls now ask for as many.
  await page.reload()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await expect(draft.getByLabel('Line 1: how many')).toHaveValue('4')
  await expect(draft.getByLabel('Line 2: how many')).toHaveValue('5')
  // No card either way: the job's calls ask for 4 and 5 now.
  await expect(page.locator('.job-changes')).toHaveCount(0)
  // Off Crew's list again, where calls left needing crew move other tests' calls out of the part that's drawn.
  await push(request, `${id}-off`, [['call.cancel', { id: `led-${id}` }], ['call.cancel', { id: `aud-${id}` }]])
})

test("the quote can take the job's numbers instead, and a job that asks for more still updates the quote", async ({ browser, request }) => {
  const id = `${Date.now().toString(36)}b`
  await job(request, id)
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  await page.goto(`/#jobs/job-${id}/quote`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const draft = page.getByRole('form', { name: 'Version 1, a draft' })
  await draft.getByLabel('Line 1: how many').fill('4')
  const more = page.getByRole('region', { name: 'More crew on the quote than the job' })
  await more.getByRole('button', { name: "Use the job's numbers" }).click()
  await expect(more).toHaveCount(0)
  await expect(draft.getByLabel('Line 1: how many')).toHaveValue('3')

  // The job asking for more is the job changing: offered to the quote as before.
  await push(request, `${id}-up`, [['call.update', { id: `aud-${id}`, needed: 6 }]])
  const changed = page.getByRole('region', { name: 'The job has changed' })
  await expect(changed.getByRole('listitem')).toHaveText(['Audio Tech (Show): 6 on the job, 3 on the quote'])
  await changed.getByRole('button', { name: 'Update the quote' }).click()
  await expect(draft.getByLabel('Line 2: how many')).toHaveValue('6')
  await push(request, `${id}-off`, [['call.cancel', { id: `led-${id}` }], ['call.cancel', { id: `aud-${id}` }]])
})
