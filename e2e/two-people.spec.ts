import { expect, test, type APIRequestContext, type Page } from './test.js'
import { signalBack } from './signal.ts'

/**
 * Two people on one job (audit of 22 December 2026, findings 1 and 2; ADR 0304). A form copied the job as it opened and
 * saved that copy, so whoever pressed Save second put back every box the first had changed, and neither was told. Now a
 * box nobody has typed in follows the job, and one they both typed in is said before it's sent, with what the other put.
 *
 * Two browser contexts are two devices: the office at a desk and a crew chief on a phone.
 */

const shot = (name: string) => (process.env.SHOTS_DIR ? { path: `${process.env.SHOTS_DIR}/${name}.png` } : undefined)
const tag = () => Math.random().toString(36).slice(2, 8)

async function push(request: APIRequestContext, clientId: string, mutations: [string, Record<string, unknown>][]) {
  const createdAt = new Date().toISOString()
  const res = await request.post('/api/sync/push', { data: { clientId, mutations: mutations.map(([name, args], i) => ({ id: `${clientId}-${i}`, name, args, createdAt })) } })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

const details = (page: Page) => page.getByRole('region', { name: 'Details', exact: true })
const notes = (page: Page) => details(page).getByLabel('Notes for the crew')
const officeNotes = (page: Page) => details(page).getByLabel('Office notes')
const save = (page: Page) => details(page).getByRole('button', { name: 'Save job' })
const change = (page: Page) => details(page).getByRole('button', { name: 'Change details' })
/** As long as another device's change may take to come in, on a busy test machine. */
const HEARD = { timeout: 15_000 }

test('two people with one job open keep each other’s changes, and are told when they typed in the same box', async ({ browser, request }) => {
  const id = tag()
  await push(request, `two-${id}`, [
    ['messages.prompt', { on: false }],
    ['project.create', { id: `two-${id}`, name: `Winter Ball ${id}`, clientId: null, venueId: null, status: 'enquiry', notes: 'Two stages' }],
    ['phase.add', { id: `two-show-${id}`, projectId: `two-${id}`, name: 'Show', start: '2031-01-10', end: '2031-01-10', venueId: null, notes: '' }],
  ])
  const desk = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const pocket = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const office = await desk.newPage()
  const phone = await pocket.newPage()
  for (const page of [office, phone]) {
    await page.goto(`/#jobs/two-${id}`)
    await expect(page.getByRole('status')).toHaveText('Up to date')
    await change(page).click()
    await expect(notes(page)).toHaveValue('Two stages')
  }

  // The office types the crew's notes. The phone puts in the office notes, which the office's form shows as they come in,
  // with what's being typed left alone.
  await notes(office).fill('Two stages. Load in from the lane.')
  await officeNotes(phone).fill('Deposit in')
  await save(phone).click()
  await expect(officeNotes(office)).toHaveValue('Deposit in', HEARD)
  await expect(notes(office)).toHaveValue('Two stages. Load in from the lane.')
  await save(office).click()
  await expect(change(office)).toBeVisible()
  await expect(details(phone)).toContainText('Load in from the lane', HEARD)
  await expect(details(phone)).toContainText('Deposit in')

  // Both type the crew's notes. The phone's go first, so the office is told what they say now, and what it typed stays.
  for (const page of [office, phone]) await change(page).click()
  await notes(office).fill('Load in at 07:00')
  await notes(phone).fill('Load in at the front gate')
  await officeNotes(phone).fill('Deposit in, balance due')
  await save(phone).click()
  await expect(change(phone)).toBeVisible()
  // The box it left alone says when the phone's change is in: a Save before that is the server's to turn down, as in the next test.
  await expect(officeNotes(office)).toHaveValue('Deposit in, balance due', HEARD)
  await save(office).click()
  const said = details(office).getByRole('alert')
  await expect(said).toHaveText('Someone changed the notes to “Load in at the front gate” while you had this open. What you typed is still here: save again to use yours instead.')
  await expect(notes(office)).toHaveValue('Load in at 07:00')
  await said.scrollIntoViewIfNeeded()
  await office.screenshot(shot('two-people-desk'))
  // Pressed again, it's on purpose.
  await save(office).click()
  await expect(change(office)).toBeVisible()
  await expect(details(phone)).toContainText('Load in at 07:00', HEARD)

  // On the phone the words fit under the boxes, and Cancel leaves the other person's there.
  for (const page of [office, phone]) await change(page).click()
  await notes(phone).fill('Load in at the back')
  await notes(office).fill('Load in from the lane at 06:30, two trucks')
  await officeNotes(office).fill('Paid')
  await save(office).click()
  await expect(change(office)).toBeVisible()
  await expect(officeNotes(phone)).toHaveValue('Paid', HEARD)
  await save(phone).click()
  await expect(details(phone).getByRole('alert')).toContainText('“Load in from the lane at 06:30, two trucks”')
  expect(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await details(phone).getByRole('alert').scrollIntoViewIfNeeded()
  await phone.screenshot(shot('two-people-phone'))
  await details(phone).getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(details(phone)).toContainText('06:30, two trucks')
})

test('a change saved with no signal, over one made meanwhile, is turned down with what was typed to copy', async ({ browser, request }) => {
  // Proves: a box the check used to leave out, the office's notes. The phone can't know until it's back.
  const id = tag()
  await push(request, `far-${id}`, [
    ['project.create', { id: `far-${id}`, name: `Spring Launch ${id}`, clientId: null, venueId: null, status: 'enquiry', notes: '', officeNotes: 'Waiting on a deposit' }],
  ])
  const pocket = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const phone = await pocket.newPage()
  await phone.goto(`/#jobs/far-${id}`)
  await expect(phone.getByRole('status')).toHaveText('Up to date')
  await pocket.setOffline(true)
  await change(phone).click()
  await officeNotes(phone).fill('Deposit promised for Friday')
  await save(phone).click()
  await expect(change(phone)).toBeVisible()
  await push(request, `far-office-${id}`, [['project.update', { id: `far-${id}`, officeNotes: 'Deposit in' }]])
  await signalBack(pocket, phone)

  await expect(details(phone)).toContainText('Deposit in')
  await phone.getByRole('button', { name: '1 not done' }).click()
  const list = phone.getByRole('region', { name: 'Not done' })
  await expect(list).toContainText(`Someone changed the office notes of the job Spring Launch ${id} on another device`)
  await list.getByText('What you typed', { exact: true }).click()
  await expect(list.getByRole('textbox', { name: 'What you typed' })).toHaveValue('Deposit promised for Friday')
})

test('a place removed meanwhile is not put back by a change saved with no signal, and the phone is told (ADR 0366)', async ({ browser, request }) => {
  // Proves: a save that would make its record again. The phone changes the notes of a place the office has since removed.
  const id = tag()
  await push(request, `gone-${id}`, [['place.upsert', { id: `gone-${id}`, name: `Bay ${id}`, notes: '' }]])
  const pocket = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const phone = await pocket.newPage()
  await phone.goto(`/#stock/place/gone-${id}`)
  await expect(phone.getByRole('status')).toHaveText('Up to date')
  await pocket.setOffline(true)
  await details(phone).getByRole('button', { name: 'Change details' }).click()
  await details(phone).getByLabel('Notes').fill('Top shelf is for spares')
  await details(phone).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(details(phone)).toContainText('Top shelf is for spares')
  await push(request, `gone-office-${id}`, [['place.remove', { id: `gone-${id}` }]])
  await signalBack(pocket, phone)

  await phone.getByRole('button', { name: '1 not done' }).click()
  const list = phone.getByRole('region', { name: 'Not done' })
  await expect(list).toContainText(`Someone removed the place Bay ${id} on another device before your change got here, so it wasn't put back. Add it again if it's still wanted.`)
  await list.getByText('What you typed', { exact: true }).click()
  await expect(list.getByRole('textbox', { name: 'What you typed' })).toHaveValue(`Name:\nBay ${id}\n\nNotes:\nTop shelf is for spares`)
  // It stays gone, here and on the server.
  await phone.goto('/#stock')
  await expect(phone.getByRole('status')).toHaveText('Up to date')
  const pull = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: { entity: string; id: string; op: string }[] }
  expect(pull.changes.filter((c) => c.entity === 'place' && c.id === `gone-${id}`).at(-1)?.op).toBe('delete')
})
