import { expect, test, type Page } from '@playwright/test'
import { fillName, pickRecord } from './names.ts'

/**
 * Google Calendar in the browser (ADR 0008, 0009). The test server runs
 * without Google, so a server with the calendar available is played here:
 * Colly is signed in, the connection and each day's state (with the crew
 * invited to it and their answers) arrive in the normal pull like any other
 * record, and the calendar's own calls are answered here. What the server
 * itself does with Google is tested against a pretend Google in
 * server/test/calendar.test.ts. To refresh the blueprint screenshots, run
 * this file on its own with SHOTS=1.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `docs/hub/img/${name}.png` } : undefined)
const phoneSize = { width: 390, height: 844 }
const tag = () => Math.random().toString(36).slice(2, 8)
const named = (name: string, id: string) => (process.env.SHOTS ? name : `${name} ${id}`)

const TEST_CAL = 'test-cal@group.calendar.google.com'

interface Link {
  id: 'main'
  state: 'off' | 'choosing' | 'on' | 'stopping' | 'reconnect'
  account: string | null
  calendarId: string | null
  calendarName: string | null
  problem: string | null
  connectedBy: string | null
  connectedAt: string | null
  invites?: boolean
  tell?: 'off' | 'test' | 'on'
  tellTo?: string[]
}

const connected = (changes: Partial<Link> = {}): Link => ({
  id: 'main',
  state: 'on',
  account: 'ops@sessionhire.com',
  calendarId: TEST_CAL,
  calendarName: 'Test calendar',
  problem: null,
  connectedBy: 'Colly Hewson',
  connectedAt: new Date().toISOString(),
  ...changes,
})

interface PhaseData {
  id: string
  projectId: string
  name: string
  start: string
  end: string
}

type DayState = { state: 'on' | 'failed'; title: string; problem: string | null; link: string | null }

type Response = 'needsAction' | 'accepted' | 'declined' | 'tentative'
type OfferData = { id: string; personId: string; status: string; days: string[] } & Record<string, unknown>

function eachDay(start: string, end: string) {
  const out: string[] = []
  for (const d = new Date(`${start}T00:00:00Z`); d <= new Date(`${end}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10))
  return out
}

/**
 * Pages signed in here read every pull through a route of their own. Each
 * is closed after its test, its routes first, so a pull still under way
 * then (the later tests' changes keep them syncing) is dropped quietly
 * rather than failing once the test is over.
 */
const signedInPages: Page[] = []
test.afterEach(async () => {
  for (const page of signedInPages.splice(0)) {
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await page.context().close()
  }
})

/**
 * Colly, signed in, on a server whose calendar connection is `server.link`.
 * For the job named `server.job`, each day of each phase is on the calendar
 * as `server.day` says, with the people in `server.answers` as guests,
 * answering as it says. `server.offers` is what the server made of their
 * answers, by person.
 */
async function signedIn(page: Page) {
  signedInPages.push(page)
  const server = {
    link: undefined as Link | undefined,
    job: '',
    jobId: '',
    phases: new Map<string, PhaseData>(),
    day: (_phase: string, _i: number, _n: number): DayState | undefined => undefined,
    /** Days of other jobs on the calendar, by day. */
    otherDays: [] as string[],
    /** Each guest's answer on Google Calendar, by person name and then day. */
    answers: new Map<string, Record<string, Response>>(),
    /** Offers as the server has changed them since, by person name. */
    offers: new Map<string, Partial<OfferData>>(),
    people: new Map<string, string>(),
    offerOf: new Map<string, OfferData>(),
  }
  await page.route('**/api/me', (route) => route.fulfill({ json: { auth: 'google', user: { id: 'u1', email: 'colly@sessionhire.com', name: 'Colly Hewson' } } }))
  await page.route(/\/api\/sync\/pull/, async (route) => {
    const res = await route.fetch()
    const body = (await res.json()) as { cursor: number; changes: { seq: number; entity: string; id: string; op: string; data: unknown }[] }
    for (const c of body.changes) {
      if (c.entity === 'project' && c.op === 'put' && (c.data as { name: string }).name === server.job) server.jobId = c.id
      if (c.entity === 'phase' && c.op === 'put') server.phases.set(c.id, c.data as PhaseData)
      if (c.entity === 'person' && c.op === 'put') server.people.set((c.data as { name: string }).name, c.id)
      if (c.entity === 'offer' && c.op === 'put') server.offerOf.set((c.data as OfferData).personId, c.data as OfferData)
    }
    const put = (entity: string, id: string, data: unknown) => body.changes.push({ seq: body.cursor, entity, id, op: 'put', data })
    if (server.link) put('calendarLink', 'main', server.link)
    for (const [name, changes] of server.offers) {
      const offer = server.offerOf.get(server.people.get(name) ?? '')
      if (offer) put('offer', offer.id, { ...offer, ...changes })
    }
    const guests = (day: string) =>
      [...server.answers].flatMap(([name, byDay]) => {
        const offer = server.offerOf.get(server.people.get(name) ?? '')
        return offer && byDay[day] ? [{ personId: offer.personId, offerId: offer.id, response: byDay[day], problem: null }] : []
      })
    for (const day of server.otherDays)
      put('calendarDay', `other/${day}`, { id: `other/${day}`, phaseId: 'other', projectId: 'other', day, calendarId: TEST_CAL, state: 'on', title: 'Another job', problem: null, link: null })
    for (const p of server.phases.values()) {
      if (!server.jobId || p.projectId !== server.jobId) continue
      const days = eachDay(p.start, p.end)
      days.forEach((day, i) => {
        const d = server.day(p.name, i, days.length)
        if (d) put('calendarDay', `${p.id}/${day}`, { id: `${p.id}/${day}`, phaseId: p.id, projectId: p.projectId, day, calendarId: TEST_CAL, guests: guests(day), ...d })
      })
    }
    return route.fulfill({ response: res, json: body })
  })
  return server
}

test('connecting Google Calendar, choosing its calendar, checking and disconnecting', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  const server = await signedIn(page)
  const card = page.getByRole('region', { name: 'Google Calendar' })

  // Back from Google with a permission left unticked: the app says so, and tidies the address.
  await page.goto('/?calendar=missing#admin/connections')
  await expect(card.getByRole('alert')).toContainText("a permission was left unticked on Google's page")
  await expect(page).toHaveURL(/\/#admin\/connections$/)
  await expect(card.getByRole('link', { name: 'Connect Google Calendar' })).toHaveAttribute('href', /^\/api\/calendar\/connect\?client=[a-z0-9]+$/)
  // What goes on Google, as it is: crew's own invites have more on them than a job's event does.
  await expect(card).toContainText("A job's event names its crew, with no rates or phone numbers on it.")
  await expect(card).toContainText("each goes on that account's own calendar, with the person's day rate and the private link to their page.")

  // Connected this time: the app asks which of the account's calendars the jobs go on.
  server.link = connected({ state: 'choosing', calendarId: null, calendarName: null })
  await page.route(/\/api\/calendar\/calendars/, (route) =>
    route.fulfill({
      json: [
        { id: 'ops@sessionhire.com', name: 'ops@sessionhire.com', primary: true, access: 'owner' },
        { id: 'gigs@group.calendar.google.com', name: 'Session Hire Gigs', primary: false, access: 'writer' },
        { id: TEST_CAL, name: 'Test calendar', primary: false, access: 'owner' },
      ],
    })
  )
  let chosen: unknown
  await page.route(/\/api\/calendar\/use/, (route) => {
    chosen = route.request().postDataJSON()
    server.link = connected()
    server.otherDays = ['2030-10-07', '2030-10-08', '2030-10-09', '2031-01-01']
    return route.fulfill({ json: server.link })
  })
  await page.goto('/?calendar=connected#admin/connections')
  await expect(card.getByRole('status')).toHaveText('Connected to Google.')
  await expect(card.getByRole('heading', { name: 'Choose the calendar' })).toBeVisible()
  await expect(card).toContainText('Connected as ops@sessionhire.com.')
  await expect(card.getByRole('radio')).toHaveCount(3)
  await card.getByRole('radio', { name: /Test calendar/ }).check()
  await card.getByRole('button', { name: 'Use this calendar' }).click()
  await expect(card.getByRole('status')).toHaveText('Jobs go on Test calendar from now on.')
  expect(chosen).toEqual({ calendarId: TEST_CAL })
  await expect(card).toContainText('Confirmed jobs go on Test calendar, written by ops@sessionhire.com, and jobs not confirmed yet go on as HOLD, short for hold the day, once crew are added to them.')
  await expect(card).toContainText('4 days on it from today. Connected by Colly Hewson today at')

  // Check the calendar looks at the calendar itself and says what it did.
  await page.route(/\/api\/calendar\/check/, (route) => route.fulfill({ json: { written: 2, removed: 1, failed: 0 } }))
  await card.getByRole('button', { name: 'Check calendar' }).click()
  await expect(card.getByRole('status')).toHaveText('Checked: wrote 2 days and took 1 off.')
  await page.evaluate(() => scrollTo(0, 0))
  await page.screenshot(shot('account-calendar'))

  // Something wrong shows on the card, in words.
  server.link = connected({
    problem:
      "The Google Calendar API is switched off in the app's Google Cloud project, so nothing can be written. Switch it on (see the setup steps), then press Check calendar.",
  })
  await page.reload()
  await expect(card.getByRole('alert')).toContainText('The Google Calendar API is switched off')

  // Changing calendar moves the days, after asking in the card, with what will happen in words.
  await card.getByRole('button', { name: 'Change calendar' }).click()
  await card.getByRole('radio', { name: /Session Hire Gigs/ }).check()
  await card.getByRole('button', { name: 'Use this calendar' }).click()
  await expect(card.getByRole('group', { name: "Move the app's days from Test calendar to Session Hire Gigs? Days before today stay where they are." })).toBeVisible()
  await card.getByRole('button', { name: 'Leave them' }).click()
  await card.getByRole('button', { name: 'Keep Test calendar' }).click()

  // Disconnecting takes the days off, after asking.
  await page.route(/\/api\/calendar\/disconnect/, (route) => {
    server.link = connected({ state: 'stopping' })
    return route.fulfill({ json: server.link })
  })
  await card.getByRole('button', { name: 'Disconnect' }).click()
  await expect(
    card.getByRole('group', { name: 'Disconnect Google Calendar? The app takes its days off Test calendar from today on, and hands back its access. Days before today stay.' })
  ).toBeVisible()
  await card.getByRole('button', { name: 'Disconnect it' }).click()
  await expect(card).toContainText("Disconnecting: taking the app's days off Test calendar…")

  // Google no longer accepts the app's key: connect again.
  server.link = connected({
    state: 'reconnect',
    problem: "Google no longer accepts the app's access to ops@sessionhire.com's calendars, so the calendar isn't being updated. Connect again to carry on.",
  })
  await page.reload()
  await expect(card.getByRole('heading', { name: 'Google Calendar needs connecting again' })).toBeVisible()
  await expect(card.getByRole('link', { name: 'Connect again' })).toHaveAttribute('href', /^\/api\/calendar\/connect\?client=[a-z0-9]+$/)
})

test("the account's own calendar says what jobs would share it with, and gives way to one of their own", async ({ browser }) => {
  // Proves: the jobs belong on a calendar of their own, so the app says when they share one with crew's own invites: as it's picked for jobs, before invites go on it, and for as long as both do; and says nothing of it once the jobs have their own.
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  const server = await signedIn(page)
  const OWN = 'ops@sessionhire.com'
  const JOBS = 'jobs@group.calendar.google.com'
  const READS = 'day rate and the private link to their page, and anyone who can see its events can read them.'
  let calendars = [
    { id: OWN, name: OWN, primary: true, access: 'owner' },
    { id: TEST_CAL, name: 'Test calendar', primary: false, access: 'owner' },
  ]
  await page.route(/\/api\/calendar\/calendars/, (route) => route.fulfill({ json: calendars }))
  await page.route(/\/api\/calendar\/use/, (route) => {
    const to = calendars.find((c) => c.id === (route.request().postDataJSON() as { calendarId: string }).calendarId)!
    server.link = { ...server.link!, state: 'on', calendarId: to.id, calendarName: to.name }
    return route.fulfill({ json: server.link })
  })
  await page.route(/\/api\/calendar\/invites/, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { on: false, invites: 0, people: 0, noEmail: [], guests: [] } })
    server.link = { ...server.link!, invites: route.request().postDataJSON().on }
    return route.fulfill({ json: server.link })
  })
  const card = page.getByRole('region', { name: 'Google Calendar' })
  const warning = card.locator('.warn-line')
  const steps = card.getByRole('link', { name: "Google's steps" })
  const invites = card.getByRole('group', { name: 'Crew invites', exact: true })

  // Picking: a calendar only for jobs is what's best, said before the list, and the account's own is last in it.
  server.link = connected({ state: 'choosing', calendarId: null, calendarName: null })
  await page.goto('/#admin/connections')
  await expect(card.locator('.choices b')).toHaveText(['Test calendar', OWN])
  await expect(card).toContainText('Best is a calendar only for jobs, shared with the crew and the office.')
  await expect(steps).toHaveAttribute('href', 'https://support.google.com/calendar/answer/37095')
  await expect(warning).toHaveCount(0)
  await card.getByRole('radio', { name: OWN }).check()
  await expect(warning).toHaveText(`Once they're on, crew invites go on this calendar too, each with that person's ${READS} Pick another for the jobs.`)
  await card.getByRole('radio', { name: /^Test calendar/ }).check()
  await expect(warning).toHaveCount(0)

  // A warning, never a refusal. With invites off there's nothing on it to read yet, so the card only says where they'd go.
  await card.getByRole('radio', { name: OWN }).check()
  await card.getByRole('button', { name: 'Use this calendar' }).click()
  await expect(card.getByRole('status')).toHaveText(`Jobs go on ${OWN} from now on.`)
  await expect(warning).toHaveCount(0)
  await expect(invites).toContainText(`Each invite goes on ${OWN}'s own calendar, with that person's day rate and the private link to their page. Share that calendar only with people who may read them.`)

  // Turning them on says it before anything goes out.
  await invites.getByRole('button', { name: 'Turn on crew invites' }).click()
  const question = card.getByRole('group', { name: /^Turn on crew invites\? Nobody is invited straight away/ })
  await expect(question).toContainText(`They go on the calendar the jobs are on, each with that person's ${READS}`)
  await question.getByRole('button', { name: 'Turn them on' }).click()
  await expect(card.getByRole('status')).toHaveText('Crew invites are on.')

  // Both on it: it's said for as long as it's so, with what to do, and only once.
  await expect(warning).toHaveText(
    `Each person's own invite is on this calendar too, with their ${READS} Give the jobs a calendar of their own: make one in Google Calendar (Google's steps), share it with the crew and the office, then press Change calendar.`
  )
  await expect(warning).toHaveCount(1)
  await expect(invites).not.toContainText('Each invite goes on')

  // Made in Google meanwhile, it's in the list on coming back, with nothing to press.
  await card.getByRole('button', { name: 'Change calendar' }).click()
  await expect(card.getByRole('radio', { name: OWN })).toBeChecked()
  await expect(warning).toHaveText(`Each person's own invite is on this calendar too, with their ${READS} Pick another for the jobs.`)
  calendars = [...calendars, { id: JOBS, name: 'Jobs', primary: false, access: 'owner' }]
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(card.locator('.choices b')).toHaveText(['Test calendar', 'Jobs', OWN])
  await expect(card.getByRole('radio', { name: OWN })).toBeChecked()
  await card.getByRole('radio', { name: /^Jobs/ }).check()
  await expect(warning).toHaveCount(0)
  await card.getByRole('button', { name: 'Use this calendar' }).click()
  const move = card.getByRole('group', { name: `Move the app's days from ${OWN} to Jobs? Days before today stay where they are. Crew keep their own invites, and nothing is sent to them.` })
  await move.getByRole('button', { name: 'Move them' }).click()
  await expect(card.getByRole('status')).toHaveText('Jobs go on Jobs from now on.')
  await expect(warning).toHaveCount(0)
  await expect(invites).toContainText(`Each invite goes on ${OWN}'s own calendar`)
})

test('each phase of a job says how it stands on the calendar', async ({ browser }) => {
  const id = tag()
  const job = named('Nissan launch', id)
  const renamed = named('Nissan Qashqai launch', id)
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  const server = await signedIn(page)
  server.link = connected()
  server.job = job
  server.day = (phase, i, n) =>
    phase === 'Show'
      ? {
          state: 'failed',
          title: `${job} - Show`,
          problem: 'Google turned this day down (badRequest). It is tried again when the job changes, and each night.',
          link: null,
        }
      : { state: 'on', title: `${job} - ${phase} ${i + 1}/${n}`, problem: null, link: 'https://www.google.com/calendar/event?eid=abc' }

  await page.goto('/#jobs')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  // New job waits behind its button at the top of the list on a phone (audit finding 22).
  await page.getByRole('button', { name: 'New', exact: true }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add gig' }) })
  await form.getByLabel('Name', { exact: true }).fill(job)
  await form.getByLabel('Status').selectOption({ label: 'Confirmed' })
  await form.getByLabel('Client').fill(named('Nissan Ireland', id))
  await form.getByLabel('Phase 1', { exact: true }).fill('Build')
  await form.getByLabel('Phase 1 from').fill('2030-10-07')
  await form.getByLabel('Phase 1 to').fill('2030-10-08')
  await form.getByRole('button', { name: 'Add a phase' }).click()
  await form.getByLabel('Phase 2', { exact: true }).fill('Show')
  await form.getByLabel('Phase 2 from').fill('2030-10-09')
  await form.getByLabel('Phase 2 to').fill('2030-10-09')
  await form.getByRole('button', { name: 'Add gig' }).click()
  await expect(page.getByRole('heading', { name: job })).toBeVisible()
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await page.getByRole('tab', { name: /^Phases/ }).click()

  const build = page.getByRole('article', { name: 'Build' })
  const show = page.getByRole('article', { name: 'Show' })
  // The calendar line is with the phase's details, behind a tap (audit finding 16); one that needs acting on stays in view.
  await build.locator('summary').click()
  await expect(build.locator('.cal')).toHaveText(`On Test calendar as “${job} - Build 1/2” and “${job} - Build 2/2”. Open it`)
  await expect(build.getByRole('link', { name: 'Open it' })).toHaveAttribute('href', 'https://www.google.com/calendar/event?eid=abc')
  await expect(show.locator('.warn-line')).toHaveText(
    "Show couldn't go on Test calendar. Google turned this day down (badRequest). It is tried again when the job changes, and each night."
  )
  await page.evaluate(() => scrollTo(0, 0))
  await page.screenshot(shot('jobs-calendar'))

  // Renamed: on its way until the server has rewritten the days.
  await page.getByRole('button', { name: 'Change details' }).click()
  await page.getByLabel('Job', { exact: true }).fill(renamed)
  await page.getByRole('button', { name: 'Save job' }).click()
  await expect(page.getByRole('heading', { name: renamed })).toBeVisible()
  await expect(build.locator('.cal')).toHaveText(`Going on Test calendar as “${renamed} - Build 1/2” and “${renamed} - Build 2/2”…`)
})

test('crew invites: turned on from Admin, with answers from Google on the job page', async ({ browser, request }) => {
  const id = tag()
  const job = named('Web Summit', id)
  const [niamh, conor, sean, orla] = [named('Niamh Kelly', id), named('Conor Walsh', id), named('Seán Murphy', id), named('Orla Brennan', id)]
  // Messages to crew start off (ADR 0048), whatever another test left: each offer's row then says what the app sent by itself (ADR 0149).
  const quiet = await request.post('/api/sync/push', {
    data: { clientId: `calendar-${id}`, mutations: [{ id: `calendar-${id}-quiet`, name: 'messages.prompt', args: { on: false }, createdAt: new Date().toISOString() }] },
  })
  expect(quiet.ok()).toBe(true)
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  const server = await signedIn(page)
  server.link = connected()
  server.job = job
  server.day = (phase, i, n) => ({ state: 'on', title: `${job} - ${phase} ${i + 1}/${n}`, problem: null, link: 'https://www.google.com/calendar/event?eid=abc' })

  // Three freelancers, one with no email address, offered the build; a fourth is asked later.
  await page.goto('/#crew/people')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await page.getByRole('button', { name: 'New person' }).click()
  const person = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add person' }) })
  for (const [name, email] of [[niamh, 'niamh@example.com'], [conor, 'conor@example.ie'], [sean, ''], [orla, 'orla@example.com']] as const) {
    await fillName(person, name)
    await person.getByLabel('Email').fill(email)
    await person.getByRole('button', { name: 'Add person' }).click()
    await expect(page.getByRole('region', { name: 'People' }).getByRole('link', { name: new RegExp(`^${name}`) })).toBeVisible()
  }
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'Jobs' }).click()
  // New job waits behind its button at the top of the list on a phone (audit finding 22).
  await page.getByRole('button', { name: 'New', exact: true }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add gig' }) })
  await form.getByLabel('Name', { exact: true }).fill(job)
  await form.getByLabel('Status').selectOption({ label: 'Confirmed' })
  await form.getByLabel('Phase 1', { exact: true }).fill('Build')
  await form.getByLabel('Phase 1 from').fill('2030-10-14')
  await form.getByLabel('Phase 1 to').fill('2030-10-15')
  await form.getByRole('button', { name: 'Add gig' }).click()
  await expect(page.getByRole('heading', { name: job })).toBeVisible()
  await page.getByRole('tab', { name: /^Crew/ }).click()
  await page.getByRole('button', { name: 'Add a role' }).click()
  const ask = page.getByRole('form', { name: 'Add a role' })
  await ask.getByLabel('Role').fill('Audio tech')
  await ask.getByLabel('How many').fill('2')
  await ask.getByLabel('Day rate €').fill('250')
  await ask.getByRole('button', { name: 'Add role' }).click()
  const build = page.getByRole('article', { name: 'Build' })
  // The call is one line until it's opened (audit finding 16), and the picker is behind "Offer…".
  const call = build.getByRole('article', { name: '2 × Audio tech' })
  await call.getByRole('button', { name: '2 × Audio tech' }).click()
  await call.getByRole('button', { name: 'Offer…' }).click()
  for (const name of [niamh, conor, sean]) {
    await pickRecord(call, 'Offer to', name)
    await call.getByRole('button', { name: /^Offer to / }).click()
    await expect(build.locator('.offers')).toContainText(name)
  }
  await expect(page.locator('.conn')).toHaveText('Up to date')
  const jobPage = page.url()
  // Off, with WhatsApp and messages to crew off too: nobody has heard anything, and the call says so once, over the three of them.
  await expect(build.locator('.on-cal')).toHaveCount(0)
  await expect(build.locator('.sent-line')).toHaveText('Nothing was sent to Conor, Niamh and Seán: calendar invites, WhatsApp and messages to crew are all off.')
  // Send opens a message for the office to send, so it isn't there while messages are off: the way to someone nothing reached is their address.
  await expect(build.getByRole('button', { name: 'Send' })).toHaveCount(0)
  await expect(build.getByRole('link', { name: `Email ${niamh}` })).toHaveAttribute('href', 'mailto:niamh@example.com')

  // Turning invites on says first what goes out.
  await page.route(/\/api\/calendar\/invites/, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({
        json: {
          on: false,
          invites: 4,
          people: 2,
          noEmail: [sean],
          guests: [
            { name: conor, email: 'conor@example.ie', days: [{ day: '2030-10-14', title: 'Build 1/2' }, { day: '2030-10-15', title: 'Build 2/2' }] },
            { name: niamh, email: 'niamh@example.com', days: [{ day: '2030-10-14', title: 'Build 1/2' }, { day: '2030-10-15', title: 'Build 2/2' }] },
          ],
        },
      })
    server.link = connected({ invites: route.request().postDataJSON().on })
    return route.fulfill({ json: server.link })
  })
  await page.goto('/#admin/connections')
  const card = page.getByRole('region', { name: 'Google Calendar' })
  const invites = card.getByRole('group', { name: 'Crew invites', exact: true })
  await expect(invites.getByRole('heading')).toHaveText('Crew invites: off')
  // The counts come from the server first, so the question comes a moment after the press, in the card.
  await invites.getByRole('button', { name: 'Turn on crew invites' }).click()
  const question = card.getByRole('group', {
    name: `Turn on crew invites? 4 invites to 2 people go out straight away, by email from ops@sessionhire.com, and more as crew are offered work. ${sean} has no email address in the app, so won't be invited.`,
  })
  await expect(question).toBeVisible()
  // Who they'd go to, by name and address, with the days, to check before anything is sent.
  await expect(question.getByRole('list', { name: 'Who would be invited' }).getByRole('listitem')).toHaveText([
    new RegExp(`^${conor}\\s*conor@example\\.ie\\s*Build 1/2 \\(\\w+ 14 Oct[^)]*\\), Build 2/2 \\(\\w+ 15 Oct`),
    new RegExp(`^${niamh}\\s*niamh@example\\.com`),
  ])
  await question.getByRole('button', { name: 'Turn them on' }).click()
  await expect(card.getByRole('status')).toHaveText('Crew invites are on: 4 invites to 2 people on their way.')
  await expect(invites.getByRole('heading')).toHaveText('Crew invites: on')
  await card.evaluate((el) => scrollTo(0, el.getBoundingClientRect().top + scrollY - 70))
  await page.screenshot(shot('account-invites'))

  // What crew's invites tell them is its own switch, off to start (ADR 0153): tried on the addresses listed first, and On asks.
  await page.route(/\/api\/calendar\/tell/, (route) => {
    const { mode, to } = route.request().postDataJSON() as { mode: 'off' | 'test' | 'on'; to: string[] }
    server.link = connected({ invites: true, tell: mode, tellTo: to })
    return route.fulfill({ json: server.link })
  })
  const tell = card.getByRole('group', { name: 'Tell crew what happens next', exact: true })
  await expect(tell.getByRole('heading')).toHaveText('Tell crew what happens next: off')
  await tell.getByLabel('Addresses to try it on').fill('colly@sessionhire.com')
  await tell.getByRole('radio', { name: /^Only to the addresses below/ }).click()
  await expect(card.getByRole('status')).toHaveText('Telling crew what happens next is being tried on colly@sessionhire.com.')
  await expect(tell.getByRole('heading')).toHaveText('Tell crew what happens next: being tried')
  await expect(tell.getByLabel('Addresses to try it on')).toHaveValue('colly@sessionhire.com')
  await tell.getByRole('radio', { name: /^On Everyone/ }).click()
  const telling = tell.getByRole('group', { name: /^Tell crew what happens next\? From now on Google emails each person invited when they’re booked or their call time moves/ })
  await expect(telling).toBeVisible()
  await telling.getByRole('button', { name: 'Turn it on' }).click()
  await expect(card.getByRole('status')).toHaveText('Crew invites now tell crew what happens next.')
  await expect(tell.getByRole('heading')).toHaveText('Tell crew what happens next: on')
  // Off again: the rest of this test reads what the office is told without it.
  await tell.getByRole('radio', { name: /^Off/ }).click()
  await expect(tell.getByRole('heading')).toHaveText('Tell crew what happens next: off')

  // With invites on, disconnecting says what crew are sent.
  await card.getByRole('button', { name: 'Disconnect' }).click()
  await expect(
    card.getByRole('group', {
      name: 'Disconnect Google Calendar? The app takes its days off Test calendar from today on, and hands back its access. Days before today stay. Crew invited to those days get an email saying they are cancelled, and crew invites turn off.',
    })
  ).toBeVisible()
  await card.getByRole('button', { name: 'Stay connected' }).click()

  // Niamh said yes, and the office confirmed her; then she said no to the second day in Google. Conor hasn't answered.
  server.answers.set(niamh, { '2030-10-14': 'accepted', '2030-10-15': 'declined' })
  server.answers.set(conor, { '2030-10-14': 'needsAction', '2030-10-15': 'needsAction' })
  server.offers.set(niamh, { status: 'confirmed', days: ['2030-10-14', '2030-10-15'], respondedVia: 'calendar' })
  await page.goto(jobPage)
  await page.reload()
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await call.getByRole('button', { name: '2 × Audio tech' }).click()
  const row = (name: string) => build.locator('.offers li', { hasText: name })
  await expect(row(niamh).locator('.on-cal')).toHaveText('On Google Calendar: yes to Mon 14 Oct; no to Tue 15 Oct.')
  await expect(row(niamh).locator('.warn-line')).toHaveText('Said no to Tue 15 Oct on Google Calendar, but is booked for it. Call them to sort it out.')
  // Conor was invited and hasn't answered. Nothing has reached Seán, which is the office's to act on, so it's in amber.
  await expect(row(conor).locator('.on-cal')).toHaveText('Invited by email, 2 days. No answer yet.')
  await expect(row(sean).locator('.warn-line')).toHaveText('Nothing has reached Seán: they have no email address for a calendar invite, and WhatsApp is off.')
  await expect(build.locator('.sent-line')).toHaveCount(0)
  await build.scrollIntoViewIfNeeded()
  await page.screenshot(shot('jobs-invites'))

  // The crew screen puts it with the answers to check. Crew was last seen on People, which its tab now opens on (leftAt.ts), so Calls along its row.
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'Crew' }).click()
  await page.getByRole('navigation', { name: 'Crew pages' }).getByRole('link', { name: /^Calls/ }).click()
  const answers = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Answers to check' }) })
  await expect(answers.locator('.row', { hasText: niamh })).toContainText(
    `${niamh} answered on Google Calendar${job} · Audio tech · booked Mon 14 Oct to Tue 15 Oct` +
      'Said no to Tue 15 Oct on Google Calendar, but is booked for it. Call them to sort it out.'
  )
  // It can be settled there (27 November 2026): Noted keeps her booked, Release asks first as it does on the job.
  const niamhAnswer = answers.locator('.row', { hasText: niamh })
  await expect(niamhAnswer.getByRole('button', { name: `Noted: keep ${niamh} booked for Tue 15 Oct` })).toBeVisible()
  await niamhAnswer.getByRole('button', { name: 'Release' }).click()
  await expect(niamhAnswer.getByRole('group', { name: new RegExp(`^Release ${niamh} from ${job}\\? Their place goes back to the call\\.`) })).toBeVisible()
  await niamhAnswer.getByRole('button', { name: 'Keep them' }).click()

  // Back on the job, a press that takes something away says first what Google emails, and to how many (ADR 0149).
  await page.goto(jobPage)
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await call.getByRole('button', { name: '2 × Audio tech' }).click()
  await call.getByRole('button', { name: 'Cancel crew call' }).click()
  await expect(
    call.getByRole('group', {
      name: `Cancel the call for 2 × Audio tech on ${job}? Google emails 2 of the 3 people on it that their days are cancelled. Everyone's link says it's withdrawn at once, and nothing else is sent.`,
    })
  ).toBeVisible()
  await call.getByRole('button', { name: 'Keep it' }).click()
  // Niamh turned one of her two days down in Google, and no cancellation follows a No: she is emailed about the other.
  await row(niamh).getByRole('button', { name: 'Release' }).click()
  await expect(
    call.getByRole('group', { name: `Release ${niamh} from this call? The days they're booked for go back to it. Google emails them that the day is cancelled, and their link says so at once.` })
  ).toBeVisible()
  await call.getByRole('button', { name: 'Keep them' }).click()
  await row(conor).getByRole('button', { name: 'Withdraw' }).click()
  await expect(call.getByRole('group', { name: `Withdraw the offer to ${conor}? Google emails them that their 2 days are cancelled, and their link says it's withdrawn at once.` })).toBeVisible()
  await call.getByRole('button', { name: 'Withdraw the offer' }).click()
  // Afterwards the panel says what the app sent by itself: Google is emailing him, and has once his days are off the calendar.
  const withdrawn = page.getByRole('region', { name: `Offer to ${conor} withdrawn: what was sent` })
  await expect(withdrawn).toContainText('Google is emailing Conor that their days are cancelled.')
  server.answers.delete(conor)
  await page.evaluate(() => dispatchEvent(new Event('online')))
  await expect(withdrawn).toContainText('Google has emailed Conor that their days are cancelled.')
  await expect(withdrawn).toContainText('Their link says so, whenever they open it.')
  await expect(withdrawn).toContainText('Messages to crew are off, so no message opened for you to send.')
  await withdrawn.getByRole('button', { name: 'Done' }).click()

  // Before a press that sends something, the form says what goes by itself, by the rule the server sends by.
  await call.getByRole('button', { name: 'Offer…' }).click()
  await pickRecord(call, 'Offer to', orla)
  await expect(call.locator('.offer-pending')).toHaveText(`Not offered yet. ${orla} doesn't know until you press Offer to ${orla}. Pressing it emails them a calendar invite for each day.`)
  // And where they read the rate (ADR 0268).
  await expect(call.locator('.offer-rate-note')).toHaveText('The calendar invite names the rate above, and their page shows it too.')
  await call.getByRole('button', { name: /^Offer to / }).click()
  // And afterwards what did: on its way until the server has written her days, then emailed.
  const offered = page.getByRole('region', { name: `Offered to ${orla}: what was sent` })
  await expect(offered).toContainText('A calendar invite is on its way to Orla by email.')
  await expect(row(orla).locator('.on-cal')).toHaveText('Calendar invite on its way.')
  server.answers.set(orla, { '2030-10-14': 'needsAction', '2030-10-15': 'needsAction' })
  await page.evaluate(() => dispatchEvent(new Event('online')))
  await expect(offered).toContainText('Orla was emailed a calendar invite for each day.')
  await expect(row(orla).locator('.on-cal')).toHaveText('Invited by email, 2 days. No answer yet.')
  // Nobody is rung for someone the invite reached: the panel lists only who nothing got to.
  await expect(offered.getByRole('link', { name: `Email ${orla}` })).toHaveCount(0)
})
