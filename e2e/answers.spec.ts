import { expect, test, type APIRequestContext } from './test.js'
import { dayLabel } from '../shared/src/crew-days.ts'

/**
 * The answers the office settles (ADR 0152; audit of 12 November 2026, findings 3 and 9, question 6): on the job's own call
 * rows, as on Crew's Answers to check. A yes has Confirm and Release; a rate asked for has Agree, Say no and Withdraw. Saying
 * no keeps the offer open at the rate offered, which the person's link says. A Yes in Google Calendar to one day is confirmed
 * for that day, said before the press. While the job is still a quote, Next says there are answers to check beside it.
 */

const phoneSize = { width: 390, height: 844 }

async function push(request: APIRequestContext, clientId: string, mutations: [string, Record<string, unknown>][]) {
  const createdAt = new Date().toISOString()
  const res = await request.post('/api/sync/push', { data: { clientId, mutations: mutations.map(([name, args], i) => ({ id: `${clientId}-${Date.now()}-${i}`, name, args, createdAt })) } })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

/** "Sun 13 Dec", as the office's rows write a day. */
const label = (d: string) => dayLabel(d)

test("the office answers a yes and a rate on the job's own rows, and saying no to a rate keeps the offer open", async ({ browser, request }) => {
  const run = Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 6).padEnd(6, 'x')
  const surname = `${run[0]!.toUpperCase()}${run.slice(1)}`
  const names = { conor: `Conor ${surname}`, niamh: `Niamh ${surname}`, dara: `Dara ${surname}`, aoife: `Aoife ${surname}` }
  const job = `Answers check ${run}`
  const day = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)
  const next = new Date(Date.now() + 31 * 86_400_000).toISOString().slice(0, 10)
  const ids = { job: `job-${run}`, show: `show-${run}`, call: `audio-${run}` }
  const freelancer = (who: keyof typeof names) => ['person.upsert', { id: `${who}-${run}`, name: names[who], kind: 'freelancer', email: `${who}.${run}@example.com`, phone: '+353 87 555 0143', skills: ['audio'], dayRateCents: 25000, notes: '' }] as [string, Record<string, unknown>]
  const offer = (who: keyof typeof names) => ['offer.send', { id: `${who}-o-${run}`, callId: ids.call, personId: `${who}-${run}`, override: false }] as [string, Record<string, unknown>]
  await push(request, `answers-${run}`, [
    // Messages to crew off, so a press says what the app sent by itself (ADR 0149).
    ['messages.prompt', { on: false }],
    freelancer('conor'),
    freelancer('niamh'),
    freelancer('dara'),
    freelancer('aoife'),
    // Still a quote: crew are asked to hold the day (ADR 0150), and Next leads with the quote.
    ['project.create', { id: ids.job, name: job, clientId: null, venueId: null, status: 'quoted', notes: '' }],
    ['phase.add', { id: ids.show, projectId: ids.job, name: 'Show', start: day, end: next, venueId: null, notes: '' }],
    ['call.create', { id: ids.call, projectId: ids.job, phaseId: ids.show, project: job, phase: 'Show', venue: '', role: 'Audio tech', start: day, end: next, callTime: '08:00', needed: 2, dayRateCents: 25000, details: '', replyBy: null }],
    offer('niamh'),
    ['offer.respond', { id: `niamh-o-${run}`, answer: 'accept', days: null, note: '' }],
    offer('conor'),
    ['offer.respond', { id: `conor-o-${run}`, answer: 'counter', counterRateCents: 30000, days: null, note: '' }],
    offer('dara'),
    ['offer.respond', { id: `dara-o-${run}`, answer: 'counter', counterRateCents: 32000, days: null, note: '' }],
    offer('aoife'),
    // As Google Calendar sends a Yes on the first day's invite alone: the second day is still asked.
    ['offer.respond', { id: `aoife-o-${run}`, answer: 'accept', days: [day], asked: [next], note: '' }],
  ])

  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await office.goto(`/#jobs/${ids.job}/crew`)
  await expect(office.getByRole('status')).toHaveText('Up to date')
  // Next leads with the quote, and says beside it that answers are waiting; its press opens the call's rows.
  const dock = office.getByRole('region', { name: 'Next' })
  await expect(dock.getByRole('button', { name: 'Make a quote' })).toBeVisible()
  await dock.getByRole('button', { name: '4 answers to check' }).click()
  const call = office.getByRole('article', { name: '2 × Audio tech' })
  const row = (who: keyof typeof names) => call.locator('.offers > li', { hasText: names[who] })
  await expect(row('niamh').getByRole('button', { name: 'Confirm', exact: true })).toBeVisible()
  await expect(row('niamh').getByRole('button', { name: 'Release' })).toBeVisible()
  await expect(row('conor').getByRole('button', { name: 'Agree €300' })).toBeVisible()
  await expect(row('dara').getByRole('button', { name: 'Agree €320' })).toBeVisible()

  // Say no to Conor's rate: asked first, and the offer stands at the rate offered.
  await row('conor').getByRole('button', { name: 'Say no' }).click()
  await expect(row('conor')).toContainText(`Say no to €300 a day for ${names.conor}? The offer stands at €250 a day, for Conor to take or turn down. Their link says so. Nothing is sent to them.`)
  await row('conor').getByRole('button', { name: 'Say no to the rate' }).click()
  const said = office.getByRole('region', { name: `Said no to ${names.conor}'s rate: what was sent` })
  await expect(said).toContainText('Nothing was sent to Conor: their link says the offer stands at the rate offered.')
  await expect(row('conor')).toContainText('Said no to €300 a day: the offer stands at €250 a day.')
  await expect(row('conor').getByRole('button', { name: 'Agree €300' })).toHaveCount(0)
  await said.getByRole('button', { name: 'Done' }).click()

  // Withdraw is its own choice, for an offer the office won't keep open.
  await row('dara').getByRole('button', { name: 'Withdraw' }).click()
  await expect(row('dara')).toContainText(`Withdraw the offer to ${names.dara}? Their link says it's withdrawn at once. Nothing is sent to them.`)
  await row('dara').getByRole('button', { name: 'Withdraw the offer' }).click()
  await office.getByRole('region', { name: `Offer to ${names.dara} withdrawn: what was sent` }).getByRole('button', { name: 'Done' }).click()

  // Aoife said yes to the first day in Google: Confirm books that day, and says so before the press.
  await row('aoife').getByRole('button', { name: `Confirm ${label(day)}` }).click()
  await expect(row('aoife')).toContainText(`Confirm ${names.aoife}? ${names.aoife} hasn't answered for ${label(next)}, so confirming books ${label(day)} only.`)
  await row('aoife').getByRole('button', { name: `Confirm ${label(day)}` }).click()
  // Picked on a job the client hasn't said yes to, she holds the day: the panel says so, not that she's booked (ADR 0168).
  await office.getByRole('region', { name: `${names.aoife} holds the day: what was sent` }).getByRole('button', { name: 'Done' }).click()
  await expect(row('aoife').getByRole('button', { name: /^Confirm/ })).toHaveCount(0)
  await expect(office.getByRole('status')).toHaveText('Up to date')

  // Conor's link says the office can't do his rate and the offer stands; his yes is at the rate offered.
  const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: { entity: string; id: string; data: { linkToken: string } }[] }
  const link = `/f/${changes.filter((c) => c.entity === 'person' && c.id === `conor-${run}`).at(-1)!.data.linkToken}`
  const phone = await (await browser.newContext({ viewport: phoneSize, javaScriptEnabled: false })).newPage()
  await phone.goto(link)
  await expect(phone.getByText("The office can't do €300 a day, so the offer stands at €250 a day.")).toBeVisible()
  await phone.getByRole('button', { name: 'Accept these days' }).click()
  await expect(phone.getByText("Thanks, you're down for it.")).toBeVisible()
  await expect(phone.getByText("The office can't do")).toHaveCount(0)

  // The office sees his yes arrive on the same row, to confirm.
  await expect(row('conor').getByRole('button', { name: 'Confirm', exact: true })).toBeVisible()
  await expect(row('conor')).not.toContainText('Said no to')
})

test('an offer someone else has said yes to asks nothing on its page but No', async ({ browser, request }) => {
  // Proves (audit of 1 January 2027, finding 29): a rate asked for keeps the offer on the freelancer's page after someone else's yes
  // has every day. Its card drew Accept and Send rate over days that couldn't be ticked, and the page counted it as an offer to
  // answer. It says what happened and asks only No; a day that is filled while another is open reads at full contrast.
  const run = Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 6).padEnd(6, 'x')
  const surname = `${run[0]!.toUpperCase()}${run.slice(1)}`
  const job = `Taken check ${run}`
  const on = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  const [day, next] = [on(40), on(41)]
  const freelancer = (who: string) =>
    ['person.upsert', { id: `${who}-${run}`, name: `${who} ${surname}`, kind: 'freelancer', email: null, phone: '+353 87 555 0143', skills: ['audio'], dayRateCents: 25000, notes: '' }] as [string, Record<string, unknown>]
  await push(request, `taken-${run}`, [
    ['messages.prompt', { on: false }],
    freelancer('Conor'),
    freelancer('Niamh'),
    ['project.create', { id: `job-${run}`, name: job, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['call.create', { id: `call-${run}`, projectId: `job-${run}`, phaseId: null, project: job, phase: '', venue: '', role: 'Audio tech', start: day, end: next, callTime: '08:00', needed: 1, dayRateCents: 25000, details: '', replyBy: null }],
    ['offer.send', { id: `conor-o-${run}`, callId: `call-${run}`, personId: `Conor-${run}`, override: false }],
    ['offer.respond', { id: `conor-o-${run}`, answer: 'counter', counterRateCents: 32000, days: null, note: '' }],
    ['offer.send', { id: `niamh-o-${run}`, callId: `call-${run}`, personId: `Niamh-${run}`, override: false }],
    // Niamh takes the first day only: the second is still open to Conor.
    ['offer.respond', { id: `niamh-o-${run}`, answer: 'accept', days: [day], note: '' }],
  ])
  const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: { entity: string; id: string; data: { linkToken: string } }[] }
  const conor = changes.find((c) => c.entity === 'person' && c.id === `Conor-${run}`)!
  const phone = await (await browser.newContext({ viewport: phoneSize, javaScriptEnabled: false })).newPage()
  await phone.goto(`/f/${conor.data.linkToken}`)
  const card = phone.locator(`#o-conor-o-${run}`)
  await expect(phone.getByRole('navigation', { name: 'At a glance' })).toContainText('1 offer to answer')
  const filled = card.locator('fieldset.days label.gone')
  await expect(filled).toContainText('filled')
  // The word is read at the page's muted ink, not through a faded label.
  expect(await filled.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
  await expect(card.getByRole('button', { name: 'Send rate' })).toBeVisible()

  // She takes the other day too: nothing of it is open to him.
  await push(request, `taken-${run}-b`, [['offer.respond', { id: `niamh-o-${run}`, answer: 'accept', days: [day, next], note: '' }]])
  await phone.goto(`/f/${conor.data.linkToken}`)
  await expect(card).toContainText('Someone else has said yes to these days first. The rate you asked for is still with the office, who will be in touch if they need you.')
  await expect(card.getByText('Rate sent to the office')).toBeVisible()
  await expect(card.getByRole('button', { name: /Accept/ })).toHaveCount(0)
  await expect(card.getByRole('button', { name: 'Send rate' })).toHaveCount(0)
  await expect(card.getByRole('checkbox')).toHaveCount(0)
  await expect(phone.getByRole('navigation', { name: 'At a glance' })).toHaveCount(0)
  await expect(phone.locator('#offers')).toContainText('Nothing else waiting right now.')
  if (process.env.TMP_SHOT) await phone.screenshot({ path: `${process.env.TMP_SHOT}/29-taken-phone.png`, fullPage: true })

  // No is still his to say.
  await card.getByText('Rather come off it?').click()
  await card.getByRole('button', { name: `Decline ${job}` }).click()
  await expect(phone.getByRole('status').first()).toContainText("You're off this one.")
  await expect(phone.locator(`#o-conor-o-${run}`)).toHaveCount(0)
  // Nothing of this is left waiting in the office's Answers to check, where a later test reads the first few.
  await push(request, `taken-${run}-c`, [['offer.confirm', { id: `niamh-o-${run}` }]])
})
