import { expect, test } from './test.js'

/**
 * The client accepts a quote online (ADR 0121): off until the office turns
 * it on under Admin; then a quote with the client has its link, the client
 * accepts there with their name and a tick, and the quote says who and when.
 * Uses the made-up data (ADR 0019): Corrib Arts Week's quote is with the client.
 */

const deskSize = { width: 1280, height: 900 }
const phoneSize = { width: 390, height: 844 }
const fresh = { data: { confirm: 'delete everything' } }

test('a client accepts a quote on its link, once the office has turned it on', async ({ browser, request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
  const office = await (await browser.newContext({ viewport: deskSize })).newPage()

  // Off: no link on the quote.
  await office.goto('/#jobs/money/follow-up')
  await office.getByRole('region', { name: 'To follow up' }).getByRole('link', { name: 'Corrib Arts Week' }).first().click()
  await expect(office.getByRole('heading', { level: 1, name: 'Corrib Arts Week' })).toBeVisible()
  await expect(office.getByRole('button', { name: "Copy client link" })).toHaveCount(0)
  const quoteAt = office.url()

  // Turned on under Admin › Company.
  await office.goto('/#admin/company/online')
  const card = office.getByRole('region', { name: 'Quotes accepted online' })
  await card.getByRole('switch', { name: /Let clients accept quotes online/ }).click()
  await expect(card).toContainText('On: each quote with the client has its link')
  await expect(office.locator('.conn')).toHaveText('Up to date')

  await office.goto(quoteAt)
  await expect(office.getByRole('button', { name: "Copy client link" })).toBeVisible()
  const link = (await office.getByRole('link', { name: 'Open it as they see it' }).getAttribute('href'))!
  expect(link).toMatch(/\/q\/[A-Za-z0-9_-]{24}$/)

  // The client, on a phone: the quote, then their name and a tick.
  const client = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await client.goto(link)
  await expect(client.getByRole('heading', { level: 1, name: 'Corrib Arts Week' })).toBeVisible()
  await expect(client.getByRole('region', { name: 'The quote' })).toContainText('Total')
  await client.getByRole('button', { name: 'Accept the quote' }).click()
  // The browser asks for the name first, as it's required.
  await client.getByLabel('Your full name').fill('Aisling Byrne')
  // Their own reference, for their accounts (user flows of 24 November 2026, gap 13): optional, and the office sees it with the yes.
  await client.getByLabel('Your PO number or reference').fill('PO 4471')
  await client.getByRole('button', { name: 'Accept the quote' }).click()
  await client.getByRole('checkbox', { name: /I accept this quote/ }).check()
  await client.getByRole('button', { name: 'Accept the quote' }).click()
  await expect(client.getByRole('status')).toContainText('Accepted by Aisling Byrne')
  await expect(client.getByRole('button', { name: 'Accept the quote' })).toHaveCount(0)

  // The office sees who and when.
  await office.reload()
  await expect(office.getByText(/Accepted online by Aisling Byrne/)).toBeVisible()
  await expect(office.getByText(/Accepted online by Aisling Byrne/)).toContainText('Their reference: PO 4471.')
  // And Home says a quote was answered with its job still to put in step, opening Money › To follow up on that list (user flows
  // of 24 November 2026, gap 4).
  await office.goto('/#home')
  await office.getByRole('link', { name: /^\d+ quotes? answered, jobs? to put in step/ }).click()
  await expect(office.getByRole('heading', { name: /^Answered: put the job in step \(\d+\)$/ })).toBeVisible()
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

test('a client who asks for changes twice sees both, and so does the office', async ({ browser, request }) => {
  // Proves (audit of 1 January 2027, finding 31; ADR 0375): after one request the page offers "Ask for more changes", and a second
  // took the place of the first on their page, the Quote tab and To do. Both are kept and shown, oldest first.
  const id = Math.random().toString(36).slice(2, 8)
  const job = `Changes check ${id}`
  const today = new Date().toISOString().slice(0, 10)
  const push = async (mutations: [string, Record<string, unknown>][]) => {
    const res = await request.post('/api/sync/push', {
      data: { clientId: `changes-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `changes-${id}-${i}-${Date.now()}`, name, args, createdAt: new Date().toISOString() })) },
    })
    expect(((await res.json()) as { results: { status: string }[] }).results.map((r) => r.status)).toEqual(mutations.map(() => 'applied'))
  }
  await push([
    ['quoting.online', { on: true }],
    ['project.create', { id: `job-${id}`, name: job, clientId: null, venueId: null, status: 'quoted', notes: '' }],
    ['quote.save', { id: `q-${id}`, projectId: `job-${id}`, lines: [{ id: `l-${id}`, kind: 'kit', what: 'd&b Y10P', ref: null, group: 'Audio', qty: 8, days: 2, unitCents: 4500, vat: '23' }], discountPct: 0, notes: '' }],
    ['quote.sent', { id: `q-${id}`, on: today }],
  ])
  const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: { entity: string; id: string; data: { acceptToken?: string } | null }[] }
  const token = changes.filter((c) => c.entity === 'quote' && c.id === `q-${id}`).at(-1)!.data!.acceptToken!

  const client = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await client.goto(`/q/${token}`)
  const ask = async (summary: string, note: string, name: string) => {
    await client.getByText(summary, { exact: true }).click()
    await client.getByLabel('What would you like changed?').fill(note)
    await client.getByLabel('Your name', { exact: true }).fill(name)
    await client.getByRole('button', { name: 'Send what to change' }).click()
  }
  await ask('Ask for changes', 'Please take the second screen off and add two radio mics.', 'Aoife Byrne')
  await expect(client.locator('#asked')).toContainText('Aoife Byrne asked for changes on')
  // More, not instead: the form says so before it is sent.
  await client.getByText('Ask for more changes', { exact: true }).click()
  await expect(client.locator('#ask-note-hint')).toContainText("It's added to what you've asked already.")
  await client.getByText('Ask for more changes', { exact: true }).click()
  await ask('Ask for more changes', 'And can the get-in move to 7am?', 'Cathal Byrne')
  const asked = client.locator('#asked')
  await expect(asked).toContainText('Changes were asked for 2 times.')
  await expect(asked.getByRole('listitem')).toHaveCount(2)
  await expect(asked.getByRole('listitem').first()).toContainText('Please take the second screen off and add two radio mics.')
  await expect(asked.getByRole('listitem').last()).toContainText('And can the get-in move to 7am?')
  if (process.env.TMP_SHOT) await asked.screenshot({ path: `${process.env.TMP_SHOT}/31-client-phone.png` })

  // The office: both on the quote, and both on the To do line.
  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await office.goto(`/#jobs/job-${id}/quote`)
  await expect(office.locator('.conn')).toHaveText('Up to date')
  const note = office.locator('.changes-asked')
  await expect(note).toContainText('The client asked for changes on their link 2 times. Amend the quote and send them the new version.')
  await expect(note.getByRole('listitem')).toHaveCount(2)
  await expect(note.getByRole('listitem').first()).toContainText('Aoife Byrne')
  await expect(note.getByRole('listitem').first()).toContainText('Please take the second screen off and add two radio mics.')
  await expect(note.getByRole('listitem').last()).toContainText('And can the get-in move to 7am?')
  if (process.env.TMP_SHOT) {
    await office.setViewportSize({ width: 390, height: 1700 })
    await note.screenshot({ path: `${process.env.TMP_SHOT}/31-quote-tab-phone.png` })
    await office.setViewportSize(phoneSize)
  }
  await office.goto('/#home/todo')
  const row = office.locator('.todo-row').filter({ hasText: `Amend the quote for ${job}` })
  await expect(row).toContainText('Cathal Byrne asked for changes 2 times: “Please take the second screen off and add two radio mics.”, then “And can the get-in move to 7am?”')
  await push([['quoting.online', { on: false }]])
})
