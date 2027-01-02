import { expect, test, type APIRequestContext, type Page } from './test.js'
import { callsOf } from './ask.ts'
import { daysLabel } from '../shared/src/crew-days.ts'
import { pickRecord } from './names.ts'

/**
 * Staff leave (ADR 0024) end to end, with sign-in off: an approver opens
 * next year in place, and a request in it, turned down before, goes in; a
 * member of staff says who they are, applies for three days and sees the
 * count; an approver on another phone sees the Crew tab's badge count it
 * the moment he says who he is, approves it, and her link lists it under
 * Leave, with no days-off form; he has a blanked allowance
 * turned down in place, and one the server turns down listed as not done
 * with its year as a year; the planner shows the days off; and an offer to
 * that person for those days warns. Signed in, someone archived since is
 * told so. The staff and the crew call are made
 * through the sync API with this run's own names, since the test server is
 * shared, and this year is opened there too.
 */

const phoneSize = { width: 390, height: 844 }
const id = Math.random().toString(36).slice(2, 8)
const k = (key: string) => `${key}-${id}`

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })

/**
 * Tuesday to Thursday of the week three weeks on, moved a week when one of
 * them is a public holiday that sits on a fixed date: every other Irish
 * public holiday is a Monday, so three weekdays from a Tuesday are three days.
 */
function threeDays(): [string, string] {
  let monday = addDays(today, 21)
  monday = addDays(monday, -((new Date(`${monday}T12:00:00Z`).getUTCDay() + 6) % 7))
  const fixed = ['01-01', '03-17', '12-25', '12-26']
  for (;;) {
    const tue = addDays(monday, 1)
    const days = [tue, addDays(tue, 1), addDays(tue, 2)]
    if (!days.some((d) => fixed.includes(d.slice(5)))) return [tue, days[2]!]
    monday = addDays(monday, 7)
  }
}
const [FROM, TO] = threeDays()
const MIDDLE = addDays(FROM, 1)
const YEAR = Number(today.slice(0, 4))
const NEXT = YEAR + 1

/** The first Wednesday in February next year: a working day in any year, as no Irish public holiday falls on one then. */
function firstWednesday(): string {
  let d = `${NEXT}-02-01`
  while (new Date(`${d}T12:00:00Z`).getUTCDay() !== 3) d = addDays(d, 1)
  return d
}
const WEDNESDAY = firstWednesday()

/** Changes made through the sync API, as a phone would send them, each of which has to go in. */
async function push(request: APIRequestContext, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `leave-${id}`, mutations: mutations.map(([name, args]) => ({ id: `${k('m')}-${Math.random().toString(36).slice(2, 10)}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = await res.json()
  expect(results.map((r: { status: string; reason?: { message: string } }) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext()
  const person = (key: string, name: string, approvesLeave: boolean) => ({
    id: k(key),
    name: `${name} ${id}`,
    kind: 'staff',
    email: null,
    phone: null,
    skills: [],
    dayRateCents: null,
    notes: '',
    approvesLeave,
  })
  const mutations: [string, Record<string, unknown>][] = [
    ['person.upsert', person('nora', 'Nora Walsh', false)],
    ['person.upsert', person('eoin', 'Eoin Byrne', true)],
    ['person.upsert', person('siun', 'Siún Keogh', false)],
    // This year is open, as on the live server; opening it again, as another test may have, changes nothing.
    ['leave.open', { year: YEAR, by: k('eoin') }],
    // A one-off crew call on two of the days, so an offer to Nora for it has to warn.
    [
      'call.create',
      {
        id: k('call'),
        project: `Leave check ${id}`,
        phase: '',
        venue: '',
        role: 'Driver',
        start: FROM,
        end: MIDDLE,
        callTime: '08:00',
        needed: 1,
        dayRateCents: null,
        details: '',
        replyBy: null,
      },
    ],
  ]
  await push(context.request, mutations)
  await context.close()
})

/** The planner's row for a person, and its cells from Monday. */
function row(page: Page, name: string) {
  return page.locator('tbody tr', { has: page.getByRole('rowheader', { name: new RegExp(`^${name}`) }) }).getByRole('cell')
}

test('an approver opens next year in place, and a request in it, turned down until then, goes in', async ({ browser }) => {
  // Proves: Colly's decision (3 October 2026), at a phone's width. Siún is told next year isn't open, and asking for a day
  // in it is turned down on her phone in the server's words. Eoin, who approves time off, opens it with a question in
  // place, the safe answer first. Her phone hears of it without a reload, the same request goes in, and he approves it.
  const siun = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await siun.goto('/#crew/leave')
  await expect(siun.getByRole('status')).toHaveText('Up to date')
  await siun.getByLabel('Your name').selectOption({ label: `Siún Keogh ${id}` })
  await siun.getByRole('button', { name: "That's me" }).click()
  const apply = siun.getByRole('region', { name: 'Apply for leave' })
  await expect(apply).toContainText(`Open for leave: ${YEAR}. ${NEXT} isn't open yet: the office opens each year when it's ready. Ask `)
  // Who to ask is named, so a year not open is a step to take (audit, 5 November 2026, finding 30).
  await expect(apply).toContainText(`to open ${NEXT}.`)
  await expect(apply.getByRole('button', { name: `Open ${NEXT} for leave` })).toHaveCount(0)
  await apply.getByLabel('From').fill(WEDNESDAY)
  await apply.getByLabel('To', { exact: true }).fill(WEDNESDAY)
  await apply.getByRole('button', { name: 'Apply' }).click()
  await expect(apply.getByRole('alert')).toContainText(`Leave for ${NEXT} isn't open yet. The office opens each year when it's ready. Ask `)
  await expect(apply.getByRole('alert')).toContainText(`to open ${NEXT}.`)

  const eoin = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await eoin.goto('/#crew/leave')
  await expect(eoin.getByRole('status')).toHaveText('Up to date')
  await eoin.getByLabel('Your name').selectOption({ label: `Eoin Byrne ${id}` })
  await eoin.getByRole('button', { name: "That's me" }).click()
  const his = eoin.getByRole('region', { name: 'Apply for leave' })
  await expect(his).toContainText(`You can open ${NEXT} here, once staff can ask for leave in it.`)
  await his.getByRole('button', { name: `Open ${NEXT} for leave` }).click()
  const question = his.getByRole('group', { name: `Open ${NEXT} for leave? Staff can ask for leave in ${NEXT} from then on, and it can't be closed again.` })
  await expect(question.getByRole('button', { name: 'Not yet' })).toBeFocused()
  expect(await eoin.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phoneSize.width)
  await question.getByRole('button', { name: `Open ${NEXT}` }).click()
  await expect(eoin.getByRole('status')).toHaveText('Up to date')
  await expect(his).toContainText(`Open for leave: ${YEAR} and ${NEXT}.`)
  await expect(his.getByRole('button', { name: `Open ${NEXT} for leave` })).toHaveCount(0)

  // Siún's phone hears of it by itself; the same request goes in, under next year.
  await expect(apply).toContainText(`Open for leave: ${YEAR} and ${NEXT}.`)
  await apply.getByRole('button', { name: 'Apply' }).click()
  await expect(siun.getByRole('status')).toHaveText('Up to date')
  await expect(apply.getByRole('alert')).toHaveCount(0)
  // The page moves to the year the request went in (flows review, 14 December 2026): no hunting for it.
  const mine = siun.getByRole('region', { name: `My requests, ${NEXT}` })
  await expect(mine).toContainText('1 day')
  await expect(mine.locator('.pill')).toHaveText('Waiting for approval')
  await eoin.getByRole('region', { name: 'To approve' }).getByRole('button', { name: `Approve Siún Keogh ${id}'s request` }).click()
  await expect(mine.locator('.pill')).toHaveText('Approved')
})

test('staff apply for leave, an approver approves it, and the planner and offers respect it', async ({ browser }) => {
  // Late in December the three days fall in next year, so it's opened first, as Eoin would; once open, that changes nothing.
  const setup = await browser.newContext()
  await push(setup.request, [['leave.open', { year: Number(FROM.slice(0, 4)), by: k('eoin') }]])
  await setup.close()
  // Nora, on her phone: the Leave screen asks who she is, once.
  const nora = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await nora.goto('/#crew/leave')
  await expect(nora.getByRole('status')).toHaveText('Up to date')
  await expect(nora.getByRole('heading', { name: 'Who are you?' })).toBeVisible()
  await nora.getByLabel('Your name').selectOption({ label: `Nora Walsh ${id}` })
  await nora.getByRole('button', { name: "That's me" }).click()
  await expect(nora.getByRole('heading', { name: `Nora Walsh ${id}` })).toBeVisible()
  await expect(nora.getByText('20 days (not set yet)')).toBeVisible()
  // Nothing to approve for her, and no allowances: she isn't an approver.
  await expect(nora.getByRole('region', { name: 'To approve' })).toHaveCount(0)

  // Three days asked for, counted before anything is sent.
  const apply = nora.getByRole('region', { name: 'Apply for leave' })
  await apply.getByLabel('From').fill(FROM)
  await apply.getByLabel('To', { exact: true }).fill(TO)
  await expect(apply.locator('.ts-total')).toContainText('3 days')
  await apply.getByLabel('Note').fill('Long weekend away')
  await apply.getByRole('button', { name: 'Apply' }).click()
  await expect(nora.getByRole('status')).toHaveText('Up to date')
  // Late in December the request is under next year, and the page has moved there with it (flows review, 14 December 2026).
  const mine = nora.getByRole('region', { name: /^My requests/ })
  await expect(mine).toContainText('Annual leave')
  await expect(mine).toContainText('3 days')
  await expect(mine.locator('.pill')).toHaveText('Waiting for approval')

  // Eoin, who can approve time off, on his: the Crew tab's badge counts her request the moment he says who he is, with no reload, and the queue says what to weigh up.
  const eoin = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await eoin.goto('/#crew/leave')
  await expect(eoin.getByRole('status')).toHaveText('Up to date')
  const crewBadge = eoin.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: /^Crew/ }).locator('.badge [aria-hidden="true"]')
  const before = (await crewBadge.count()) ? Number(await crewBadge.textContent()) : 0
  await eoin.getByLabel('Your name').selectOption({ label: `Eoin Byrne ${id}` })
  await eoin.getByRole('button', { name: "That's me" }).click()
  await expect(crewBadge).toHaveText(String(before + 1))
  // Crew's row counts it on Leave, the page it's waiting on.
  await eoin.goto('/#crew')
  const leave = eoin.getByRole('navigation', { name: 'Crew pages' }).getByRole('link', { name: /^Leave/ })
  await expect(leave).toHaveText('Leave 1')
  await leave.click()
  const queue = eoin.getByRole('region', { name: 'To approve' })
  // First on the page, with its count, for the count on Crew's row to open (audit, 5 November 2026, finding 28).
  await expect(queue.getByRole('heading', { level: 2 })).toHaveText('To approve (1)')
  await expect(eoin.locator('main .card').first()).toHaveAttribute('aria-label', 'To approve')
  const request = queue.locator('.row', { hasText: `Nora Walsh ${id}` })
  await expect(request).toContainText('Annual leave')
  await expect(request).toContainText('(3 days)')
  await expect(request).toContainText('“Long weekend away”')
  await request.getByRole('button', { name: `Approve Nora Walsh ${id}'s request` }).click()
  await expect(eoin.getByRole('status')).toHaveText('Up to date')
  await expect(queue).toContainText('Nothing here yet.')
  // Nora sees it approved without doing anything.
  await expect(mine.locator('.pill')).toHaveText('Approved')
  // Her link says it too, under Leave where a freelancer's days off are: said once, though it marks her days off, with the
  // way to ask for more in the app and nothing there to mark days off with (UX sweep, 6 November 2026, move 6).
  // On her own device, which says it's her, her page in the app calls her link hers, as Home › Me does.
  const hers = await nora.context().newPage()
  await hers.goto(`/#crew/person/${k('nora')}/link`)
  // A second tab beside the one she has open: it shows the copy as it was and says so (ADR 0387).
  await expect(hers.locator('.conn')).toHaveText('Not updating here')
  await hers.goto((await hers.getByRole('region', { name: 'Your page' }).getByRole('link', { name: 'Open your page' }).getAttribute('href'))!)
  const onHerLink = hers.locator('section', { has: hers.getByRole('heading', { level: 2, name: 'Leave', exact: true }) })
  await expect(onHerLink.getByRole('listitem')).toHaveCount(1)
  await expect(onHerLink.getByRole('listitem')).toContainText('Annual leave · Long weekend away')
  await expect(onHerLink.locator('.tag')).toHaveText('Approved')
  await expect(onHerLink.getByRole('link', { name: 'Ask for leave in the app ›' })).toHaveAttribute('href', /\/#crew\/leave$/)
  await expect(hers.getByRole('button', { name: 'Add days off' })).toHaveCount(0)
  await hers.close()

  // Her allowance: a blanked field is turned down in place, keeping what was typed; a number is saved.
  const allowance = eoin.getByRole('form', { name: `Nora Walsh ${id}'s allowance` })
  // A row each, opened to change it (audit, 5 November 2026, finding 28).
  await expect(allowance.getByLabel('Days')).toBeHidden()
  await allowance.locator('summary').click()
  await allowance.getByLabel('Days').fill('')
  await allowance.getByRole('button', { name: 'Save' }).click()
  await expect(allowance.getByRole('alert')).toHaveText('The allowance is a whole number from 0 to 366.')
  await expect(allowance.getByLabel('Days')).toHaveValue('')
  // Turned down by the server, it's listed as not done, with the year written as a year.
  await eoin.route(/\/api\/sync\/push/, async (route) => {
    const { mutations } = route.request().postDataJSON() as { mutations: { id: string }[] }
    await route.fulfill({ json: { results: mutations.map((m) => ({ id: m.id, status: 'rejected', reason: { code: 'conflict', message: 'Pretend the server said no.' } })) } })
  })
  await allowance.getByLabel('Days').fill('22')
  await allowance.getByRole('button', { name: 'Save' }).click()
  await eoin.getByRole('button', { name: '1 not done' }).click()
  const notDone = eoin.getByRole('region', { name: 'Not done' })
  await expect(notDone.locator('.row')).toContainText(`Set Nora Walsh ${id}'s ${YEAR} allowance`)
  await notDone.getByRole('button', { name: 'Dismiss' }).click()
  await eoin.unroute(/\/api\/sync\/push/)
  await allowance.getByLabel('Days').fill('22')
  await allowance.getByRole('button', { name: 'Save' }).click()
  await expect(eoin.getByRole('status')).toHaveText('Up to date')
  // The three days are booked against the year they fall in, which late in December is the next one.
  await expect(allowance).toContainText(FROM.slice(0, 4) === today.slice(0, 4) ? '3 days approved, 19 days left' : 'no days approved, 22 days left')

  // The planner shows her days off, as it shows any days off.
  await eoin.goto(`/#jobs/plan/week/${FROM}/people`)
  await expect(eoin.getByRole('status')).toHaveText('Up to date')
  const cells = row(eoin, `Nora Walsh ${id}`)
  await expect(cells.nth(1)).toContainText('Unavailable')
  await expect(cells.nth(1)).toContainText('Annual leave')
  await expect(cells.nth(3)).toContainText('Annual leave')
  await expect(cells.nth(4)).not.toContainText('Annual leave')

  // An offer to her for those days warns, and needs "Offer anyway".
  await eoin.goto('/#crew')
  await expect(eoin.getByRole('status')).toHaveText('Up to date')
  // Three weeks out is past the fortnight Crew needed shows at rest (audit, 20 October 2026, finding 23).
  await eoin.getByRole('button', { name: /^Show all \d+ calls? still needing something$/ }).click()
  const call = (await callsOf(eoin, `Leave check ${id}`)).getByRole('article', { name: 'Driver' })
  await call.getByRole('button', { name: 'Offer…' }).click()
  await call.getByRole('combobox', { name: 'Offer to' }).fill(`Nora Walsh ${id}`)
  await expect(call.getByRole('option', { name: new RegExp(`^Nora Walsh ${id}`) })).toContainText('⚠ not free then')
  await pickRecord(call, 'Offer to', `Nora Walsh ${id}`)
  // The days are written as crew write them, not as the record keeps them (audit of 1 January 2027).
  await expect(call.locator('.warn')).toContainText(`Marked unavailable ${daysLabel([FROM, MIDDLE], today)} (Annual leave)`)
  await call.getByRole('button', { name: /^Offer to / }).click()
  await expect(call.getByRole('alert')).toContainText('Tick Offer anyway first, or take Nora')
  // Said on the box it's about, and by the button that was pressed (Colly, 11 November 2026).
  await expect(call.locator('.warn input[type="checkbox"]')).toHaveAttribute('aria-invalid', 'true')
  await expect(call.getByRole('group', { name: 'To sort first' })).toContainText(`One thing to sort before “Offer to Nora Walsh ${id}”:`)
})

test('someone archived who signs in is told so on the Leave screen, not to put on their email', async ({ browser }) => {
  // Proves: Áine, archived on the Crew tab since, signs in with the email on her person; the Leave screen says she's been
  // archived, as the server says when she tries, rather than that her account isn't matched to anyone, which would send her
  // to put on an email that's there already.
  const email = `aine-${id}@sessionhire.com`
  const context = await browser.newContext({ viewport: phoneSize })
  const aine = { id: k('aine'), name: `Áine Doyle ${id}`, kind: 'staff', email, phone: null, skills: [], dayRateCents: null, notes: '', approvesLeave: true }
  await push(context.request, [
    ['person.upsert', aine],
    ['person.archive', { id: aine.id, archived: true }],
  ])
  const page = await context.newPage()
  await page.route('**/api/me', (route) => route.fulfill({ json: { auth: 'google', user: { id: 'u-aine', email, name: aine.name } } }))
  await page.goto('/#crew/leave')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await expect(page.locator('.leave-screen .card .empty')).toHaveText("You've been archived on the Crew tab, so you can't ask for or approve time off.")
  await context.close()
})
