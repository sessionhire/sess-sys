import { expect, test, type APIRequestContext, type Page } from './test.js'

/**
 * What's typed in a form and not saved is kept on the device (ADR 0380; audit of 1 January 2027, finding 24): a job's
 * details, a person's, a product's, a new job, a new person and a quote's email open again as they were left after Back, a
 * press on the bar at the foot or the page loading again, say so, and offer to start again. Saving or cancelling lets it go.
 */

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const tag = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5)

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: {
      clientId: `typed-${id}`,
      mutations: mutations.map(([name, args], i) => ({ id: `typed-${id}-${i}`, name, args, createdAt: new Date().toISOString() })),
    },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

const left = (page: Page) => page.getByText('Opened as you left it.')

test('a job’s details are kept through a reload, Back and the bar, and let go by Start again, Cancel and Save', async ({ browser, request }) => {
  const id = tag()
  await push(request, id, [
    ['project.create', { id: `job-${id}`, name: `Kept ${id}`, clientId: null, venueId: null, status: 'enquiry', notes: '' }],
    ['phase.add', { id: `ph-${id}`, projectId: `job-${id}`, name: 'Show', start: day(50), end: day(50), venueId: null, notes: '' }],
  ])
  const page = await (await browser.newContext(phone)).newPage()
  await page.goto('/#jobs')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.goto(`/#jobs/job-${id}`)
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Save job' }) })
  const name = form.getByLabel('Job', { exact: true })
  await page.getByRole('button', { name: 'Change details' }).click()
  await expect(name).toHaveValue(`Kept ${id}`)
  // Only looked at, it isn't kept: nothing opens by itself after.
  await page.reload()
  await expect(page.getByRole('button', { name: 'Change details' })).toBeVisible()
  await expect(form).toHaveCount(0)

  await page.getByRole('button', { name: 'Change details' }).click()
  await name.fill(`Kept ${id} at the Marquee`)
  // The phone loads the page again: the form is open as it was left, and says so.
  await page.reload()
  await expect(name).toHaveValue(`Kept ${id} at the Marquee`)
  await expect(left(page)).toBeVisible()
  // Back, and in again.
  await page.goBack()
  await expect(page).toHaveURL(/#jobs$/)
  await page.goForward()
  await expect(name).toHaveValue(`Kept ${id} at the Marquee`)
  // A press on the bar at the foot, and back to the job.
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'Home' }).click()
  await expect(page).toHaveURL(/#home$/)
  await page.goto(`/#jobs/job-${id}`)
  await expect(name).toHaveValue(`Kept ${id} at the Marquee`)
  await expect(left(page)).toBeVisible()

  // On a phone the words are a fingertip tall to hit, though the line they're in stays as it was (ADR 0381): a press a little
  // above or below them still lands on them.
  const again = (await page.getByRole('button', { name: 'Start again' }).boundingBox())!
  expect(again.height).toBeLessThan(44)
  for (const y of [again.y - 8, again.y + again.height + 8])
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.textContent?.trim(), [again.x + again.width / 2, y])).toBe('Start again')
  // Start again puts the boxes back to what is saved, and stays in the form: pressed by a finger that lands just above the words.
  await page.touchscreen.tap(again.x + again.width / 2, again.y - 8)
  await expect(name).toHaveValue(`Kept ${id}`)
  await expect(left(page)).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Change details' })).toBeVisible()
  await expect(form).toHaveCount(0)

  // Cancel lets it go.
  await page.getByRole('button', { name: 'Change details' }).click()
  await name.fill('Never mind')
  await form.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Change details' }).click()
  await expect(name).toHaveValue(`Kept ${id}`)
  await expect(left(page)).toHaveCount(0)

  // And so does saving.
  await name.fill(`Kept ${id} at the Marquee`)
  await form.getByRole('button', { name: 'Save job' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `Kept ${id} at the Marquee` })).toBeVisible()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: `Kept ${id} at the Marquee` })).toBeVisible()
  await expect(form).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('sh.typed'))).toBeNull()
})

test('a new job and a new person are kept where they were typed', async ({ browser }) => {
  const id = tag()
  const page = await (await browser.newContext(phone)).newPage()
  await page.goto('/#jobs')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.getByRole('button', { name: 'New', exact: true }).click()
  const job = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add gig' }) })
  await job.getByLabel('Name', { exact: true }).fill(`Typed gig ${id}`)
  await job.getByLabel('Client').fill(`Typed client ${id}`)
  await page.reload()
  // Open again by itself, without the keyboard coming up over it.
  await expect(job.getByLabel('Name', { exact: true })).toHaveValue(`Typed gig ${id}`)
  await expect(job.getByLabel('Client')).toHaveValue(`Typed client ${id}`)
  await expect(left(page)).toBeVisible()
  await expect(job.getByLabel('Name', { exact: true })).not.toBeFocused()
  await job.getByRole('button', { name: 'Start again' }).click()
  await expect(job.getByLabel('Name', { exact: true })).toHaveValue('')
  await expect(left(page)).toHaveCount(0)
  // Added, nothing of it is left for the next one.
  await job.getByLabel('Name', { exact: true }).fill(`Typed gig ${id}`)
  await job.getByRole('button', { name: 'Add gig' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `Typed gig ${id}` })).toBeVisible()
  await page.goto('/#jobs')
  await expect(page.getByRole('button', { name: 'New', exact: true })).toBeVisible()
  await expect(job).toHaveCount(0)

  await page.goto('/#crew/people')
  await page.getByRole('button', { name: 'New person' }).click()
  const person = page.locator('form').filter({ has: page.getByLabel('First name') })
  await person.getByLabel('First name').fill(`Typed${id}`)
  await page.reload()
  await expect(person.getByLabel('First name')).toHaveValue(`Typed${id}`)
  await expect(left(page)).toBeVisible()
  await person.getByRole('button', { name: 'Start again' }).click()
  await expect(person.getByLabel('First name')).toHaveValue('')
  expect(await page.evaluate(() => localStorage.getItem('sh.typed'))).toBeNull()
})

test('a person’s and a product’s details are kept, and open again without the keyboard coming up', async ({ browser, request }) => {
  const id = tag()
  await push(request, id, [
    [
      'person.upsert',
      { id: `p-${id}`, name: `Orla Typed${id}`, kind: 'freelancer', email: null, phone: '087 111 2222', skills: [], dayRateCents: 25000, notes: '' },
    ],
    [
      'model.create',
      { id: `m-${id}`, name: `Typed wedge ${id}`, department: 'audio', category: 'Speaker', tracking: 'bulk', isCase: false, valueCents: null, notes: '' },
    ],
  ])
  const page = await (await browser.newContext(phone)).newPage()
  await page.goto(`/#crew/person/p-${id}/details`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const person = page.getByRole('form', { name: `Edit Orla Typed${id}` })
  await page.getByRole('button', { name: 'Change details' }).click()
  await expect(person.getByLabel('First name')).toBeFocused()
  await person.getByLabel('Last name').fill(`Typed${id} Byrne`)
  await page.reload()
  await expect(person.getByLabel('Last name')).toHaveValue(`Typed${id} Byrne`)
  await expect(left(page)).toBeVisible()
  // Opened by itself, so the keyboard doesn't come up over it.
  await expect(person.getByLabel('First name')).not.toBeFocused()
  // Saved, it is let go.
  await person.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `Orla Typed${id} Byrne` })).toBeVisible()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Change details' })).toBeVisible()
  await expect(left(page)).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('sh.typed'))).toBeNull()

  await page.goto(`/#stock/product/m-${id}/details`)
  const details = page.getByRole('region', { name: 'Details' })
  await details.getByRole('button', { name: 'Change details' }).click()
  await details.getByLabel('Name', { exact: true }).fill(`Typed wedge ${id} mk2`)
  await page.reload()
  await expect(details.getByLabel('Name', { exact: true })).toHaveValue(`Typed wedge ${id} mk2`)
  await expect(left(page)).toBeVisible()
  await details.getByRole('button', { name: 'Cancel' }).click()
  await expect(details.getByRole('button', { name: 'Change details' })).toBeVisible()
  await page.reload()
  await expect(details.getByRole('button', { name: 'Change details' })).toBeVisible()
  await expect(left(page)).toHaveCount(0)
})

test('a half-written quote email is kept, and opens again in the quote', async ({ browser, request }) => {
  const id = tag()
  await push(request, id, [
    ['project.create', { id: `job-${id}`, name: `Emailed ${id}`, clientId: null, venueId: null, status: 'enquiry', notes: '' }],
    ['phase.add', { id: `ph-${id}`, projectId: `job-${id}`, name: 'Show', start: day(60), end: day(60), venueId: null, notes: '' }],
    [
      'quote.save',
      {
        id: `q-${id}`,
        projectId: `job-${id}`,
        lines: [
          { id: `l-${id}`, kind: 'other', what: 'PA for the night', ref: null, group: 'Audio', qty: 1, days: 1, unitCents: 90_000, vat: '23', per: 'once' },
        ],
        discountPct: 0,
        notes: '',
      },
    ],
  ])
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  const prefill = {
    to: ['ruairi@example.com'],
    subject: `Quote from Session Hire: Emailed ${id}`,
    message: 'Hi Ruairí,\n\nPlease find our quote attached.\n\nKind regards,\nSession Hire',
    from: 'operations@sessionhire.com',
    fileName: `Quote - Emailed ${id}.pdf`,
    number: 1300,
    canSend: true,
    why: null,
  }
  // Connected to read and send, and quotes go by email: stood in for, as this server has no Google key.
  await page.route('**/api/assistant/mailbox', (route) =>
    route.fulfill({
      json: {
        available: true,
        state: 'on',
        account: 'operations@sessionhire.com',
        problem: null,
        connectedAt: '2026-11-01T09:00:00.000Z',
        lookedAt: null,
        threads: 0,
        canSend: true,
      },
    }),
  )
  await page.route('**/api/quotes/*/email', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: prefill }) : route.abort()))
  await page.route('**/api/quotes/email/check?*', (route) => route.fulfill({ json: { addresses: [] } }))
  await page.goto('/#admin/connections')
  const emailing = page.getByRole('region', { name: 'The operations mailbox' }).getByRole('switch', { name: /Send quotes by email/ })
  const wasOn = await emailing.isChecked()
  if (!wasOn) await emailing.click()
  await expect(emailing).toBeChecked()
  await expect(page.locator('.conn')).toHaveText('Up to date')
  try {
    await email(page, id)
  } finally {
    // The switch is the whole server's, and other files' tests start with it as they found it.
    if (!wasOn) {
      await page.goto('/#admin/connections')
      await emailing.click()
      await expect(emailing).not.toBeChecked()
      await expect(page.locator('.conn')).toHaveText('Up to date')
    }
  }
})

async function email(page: Page, id: string) {
  await page.goto(`/#jobs/job-${id}/quote`)
  const draft = page.getByRole('form', { name: 'Version 1, a draft' })
  await draft.getByRole('button', { name: 'Send quote' }).click()
  const compose = draft.getByRole('form', { name: 'Send the quote by email' })
  await expect(compose.getByLabel('Message')).toHaveValue(/Please find our quote attached/)
  // Opened and not changed, it isn't kept.
  expect(await page.evaluate(() => localStorage.getItem('sh.typed'))).toBeNull()
  await compose.getByLabel('Message').fill('Hi Ruairí,\n\nHere it is, with the second screen we spoke about.\n\nColm')
  await compose.getByLabel('To').fill('ruairi@example.com, siobhan@example.com')
  await page.reload()
  await expect(compose.getByLabel('Message')).toHaveValue(/with the second screen we spoke about/)
  await expect(compose.getByLabel('To')).toHaveValue('ruairi@example.com, siobhan@example.com')
  await expect(left(page)).toBeVisible()
  await compose.getByRole('button', { name: 'Start again' }).click()
  await expect(compose.getByLabel('Message')).toHaveValue(/Please find our quote attached/)
  await expect(compose.getByLabel('To')).toHaveValue('ruairi@example.com')
  await compose.getByLabel('Message').fill('Hi Ruairí,\n\nSecond go.\n\nColm')
  await compose.getByRole('button', { name: 'Cancel' }).click()
  await page.reload()
  await expect(draft.getByRole('button', { name: 'Send quote' })).toBeVisible()
  await expect(compose).toHaveCount(0)
}
