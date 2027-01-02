import { expect, test, type APIRequestContext, type Page } from './test.js'

/**
 * The planner end to end (ADR 0010): a week of jobs on a phone, the same
 * week by person with a clash and an offer to check, and a month on a laptop
 * whose dates open their week. The jobs, crew and people are made through
 * the sync API, in a month no other browser test uses, since the test server
 * is shared. To refresh the blueprint screenshots, run this file on its own
 * with SHOTS=1: the names are then plain, as the office would type them.
 */

const shot = (name: string) => (process.env.SHOTS ? { path: `docs/hub/img/${name}.png` } : undefined)
const phoneSize = { width: 390, height: 844 }
const laptopSize = { width: 1440, height: 900 }
const id = Math.random().toString(36).slice(2, 8)
const named = (name: string) => (process.env.SHOTS ? name : `${name} ${id}`)

type M = [string, Record<string, unknown>]
const k = (key: string) => `${key}-${id}`

/** Monday 3 to Sunday 9 March 2031, and St Patrick's week after it. */
async function seed(request: APIRequestContext) {
  const job = (key: string, name: string, status: string): M => [
    'project.create',
    { id: k(key), name: named(name), clientId: null, venueId: null, status, notes: '' },
  ]
  const phase = (key: string, of: string, name: string, start: string, end = start): M => [
    'phase.add',
    { id: k(key), projectId: k(of), name, start, end, venueId: null, notes: '' },
  ]
  const call = (key: string, of: { phase: string } | { project: string }, role: string, start: string, end: string, needed: number): M => [
    'call.create',
    {
      id: k(key),
      phaseId: 'phase' in of ? k(of.phase) : null,
      project: 'project' in of ? named(of.project) : 'From the job',
      phase: '',
      venue: '',
      role,
      start,
      end,
      callTime: '08:00',
      needed,
      dayRateCents: 25000,
      details: '',
      replyBy: null,
    },
  ]
  const person = (key: string, name: string, skills: string[]): M => [
    'person.upsert',
    { id: k(key), name: named(name), kind: 'freelancer', email: null, phone: null, skills, dayRateCents: 25000, notes: '' },
  ]
  const offer = (key: string, of: string, to: string, override = false): M => ['offer.send', { id: k(key), callId: k(of), personId: k(to), override }]
  const yes = (key: string): M => ['offer.respond', { id: k(key), answer: 'accept', days: null, note: '' }]
  const confirm = (key: string): M => ['offer.confirm', { id: k(key) }]
  const away = (key: string, who: string, start: string, end: string, note: string): M => [
    'unavailability.add',
    { id: k(key), personId: k(who), start, end, note },
  ]

  const mutations: M[] = [
    job('summit', 'Web Summit', 'confirmed'),
    phase('summit-build', 'summit', 'Build', '2031-03-03', '2031-03-04'),
    phase('summit-show', 'summit', 'Show', '2031-03-05', '2031-03-06'),
    job('nissan', 'Nissan launch', 'confirmed'),
    phase('nissan-show', 'nissan', 'Show', '2031-03-06'),
    job('awards', 'Tech Ireland awards', 'quoted'),
    phase('awards-show', 'awards', 'Show', '2031-03-08'),
    job('paddys', "St Patrick's Festival", 'confirmed'),
    phase('paddys-build', 'paddys', 'Build', '2031-03-14', '2031-03-16'),
    phase('paddys-show', 'paddys', 'Show', '2031-03-17'),
    phase('paddys-out', 'paddys', 'Load out', '2031-03-18'),
    job('expo', 'Dublin Tech expo', 'enquiry'),
    phase('expo-show', 'expo', 'Show', '2031-03-25', '2031-03-26'),
    call('summit-build-audio', { phase: 'summit-build' }, 'Audio tech', '2031-03-03', '2031-03-04', 3),
    call('summit-show-audio', { phase: 'summit-show' }, 'Audio tech', '2031-03-05', '2031-03-06', 2),
    call('nissan-lx', { phase: 'nissan-show' }, 'LX op', '2031-03-06', '2031-03-06', 1),
    call('awards-audio', { phase: 'awards-show' }, 'Audio tech', '2031-03-08', '2031-03-08', 1),
    call('dinner', { project: 'Mansion House dinner' }, 'Stage hand', '2031-03-07', '2031-03-07', 1),
    call('paddys-audio', { phase: 'paddys-show' }, 'Audio tech', '2031-03-17', '2031-03-17', 2),
    person('aoife', 'Aoife Byrne', ['audio', 'monitors']),
    person('niamh', 'Niamh Kelly', ['audio']),
    person('conor', 'Conor Walsh', ['audio', 'stage']),
    person('dara', 'Dara Nolan', ['lighting']),
    person('sean', 'Seán Murphy', ['rigging']),
    // Aoife is booked on the build, then says she can't do the Tuesday: a clash.
    offer('aoife-build', 'summit-build-audio', 'aoife'),
    yes('aoife-build'),
    confirm('aoife-build'),
    away('aoife-dentist', 'aoife', '2031-03-04', '2031-03-04', 'Dentist'),
    offer('niamh-build', 'summit-build-audio', 'niamh'),
    yes('niamh-build'),
    offer('niamh-show', 'summit-show-audio', 'niamh'),
    offer('conor-build', 'summit-build-audio', 'conor'),
    // Dara is away for a wedding, and was sent the awards anyway: one to check.
    offer('dara-nissan', 'nissan-lx', 'dara'),
    yes('dara-nissan'),
    confirm('dara-nissan'),
    away('dara-wedding', 'dara', '2031-03-08', '2031-03-09', 'Wedding'),
    offer('dara-awards', 'awards-audio', 'dara', true),
    offer('niamh-paddys', 'paddys-audio', 'niamh'),
    yes('niamh-paddys'),
    confirm('niamh-paddys'),
  ]
  const res = await request.post('/api/sync/push', {
    data: {
      clientId: `plan-${id}`,
      mutations: mutations.map(([name, args], i) => ({ id: `${k('m')}-${i}`, name, args, createdAt: new Date().toISOString() })),
    },
  })
  const { results } = await res.json()
  expect(results.map((r: { status: string; reason?: { message: string } }) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext()
  await seed(context.request)
  await context.close()
})

async function ready(page: Page, hash: string) {
  await page.goto(`/${hash}`)
  await expect(page.getByRole('status')).toHaveText('Up to date')
}

/** On a phone the list of things to sort out comes first; the screenshots show the planner itself, scrolled sideways to a day. */
async function timeline(page: Page, day = 0) {
  // After the new screen has settled at its top (places.ts), or that would undo the scroll.
  await page.waitForTimeout(400)
  await page.locator('.scroller').evaluate((el, day) => {
    el.closest('section')!.scrollIntoView()
    const heads = el.querySelectorAll<HTMLElement>('thead th')
    el.scrollLeft = heads[day + 1]!.offsetLeft - heads[0]!.offsetWidth
  }, day)
}

/** The row for a job or person, and its cells from Monday, the first day shown. */
function row(page: Page, name: string) {
  return page.locator('tbody tr', { has: page.getByRole('rowheader', { name: new RegExp(`^${name}`) }) }).getByRole('cell')
}

test('a week by job on a phone, then by person with its clashes', async ({ browser }) => {
  const phone = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await ready(phone, '#jobs')
  await phone.getByRole('navigation', { name: 'Jobs pages' }).getByRole('link', { name: 'Week' }).click()
  // On a phone Week opens as its days, one under the next (review of 11 November 2026, finding 16), the grid a press away on Jobs.
  await expect(phone).toHaveURL(/#jobs\/plan\/week\/\d{4}-\d{2}-\d{2}\/days$/)
  await expect(phone.getByRole('region', { name: 'The week, day by day' })).toBeVisible()
  await phone.getByRole('group', { name: 'Rows' }).getByRole('button', { name: 'Jobs' }).click()
  await expect(phone).toHaveURL(/#jobs\/plan\/week\/\d{4}-\d{2}-\d{2}$/)
  await expect(phone.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'Jobs' })).toHaveAttribute('aria-current', 'page')

  // Straight to the first week of March 2031, as a shared link would.
  await ready(phone, '#jobs/plan/week/2031-03-05')
  await expect(phone.getByRole('heading', { name: 'Mon 3 Mar to Sun 9 Mar 2031' })).toBeVisible()
  const summit = row(phone, named('Web Summit'))
  await expect(summit.nth(0)).toHaveText('Build 1/22 of 3 crew, 1 asked')
  await expect(summit.nth(0).locator('.blk')).toHaveClass(/solid short/)
  await expect(summit.nth(2)).toHaveText('Show 1/20 of 2 crew, 1 asked')
  await expect(row(phone, named('Nissan launch')).nth(3).locator('.blk')).toHaveClass(/solid full/)
  // A phase over days reads as one bar: the build's two days join, and the show starts a bar of its own.
  await expect(summit.nth(0).locator('.blk')).toHaveClass(/join-r/)
  await expect(summit.nth(1).locator('.blk')).toHaveClass(/join-l/)
  await expect(summit.nth(2).locator('.blk')).not.toHaveClass(/join-l/)
  // Pencilled in: the quote is dashed and says so.
  await expect(phone.getByRole('rowheader', { name: named('Tech Ireland awards') })).toContainText('Quoted')
  await expect(row(phone, named('Tech Ireland awards')).nth(5).locator('.blk')).toHaveClass(/dashed/)
  // Crew asked for on the Crew tab, not part of a job, get a row of their own.
  await expect(phone.getByRole('rowheader', { name: named('Mansion House dinner') })).toContainText('On the Crew tab')
  await expect(row(phone, named('Mansion House dinner')).nth(4)).toHaveText('Stage hand0 of 1 crew')

  // What to sort out, in words, with the job to open.
  const sortOut = phone.locator('section', { has: phone.getByRole('heading', { name: 'To sort out' }) })
  const clash = sortOut.locator('.row', { hasText: named('Aoife Byrne') })
  await expect(clash).toContainText('Clash')
  await expect(clash).toContainText(`Tue 4 Mar: Booked on ${named('Web Summit')} but marked unavailable (Dentist)`)
  const check = sortOut.locator('.row', { hasText: named('Dara Nolan') })
  await expect(check).toContainText('Check')
  await expect(check).toContainText(`Sat 8 Mar: Offered ${named('Tech Ireland awards')} but marked unavailable (Wedding)`)
  await timeline(phone, 2)
  await phone.screenshot(shot('plan-week-jobs'))

  // By person: who is where, with the clash and the check on their days.
  await phone.getByRole('button', { name: 'People' }).click()
  await expect(phone).toHaveURL(/#jobs\/plan\/week\/2031-03-03\/people$/)
  const aoife = row(phone, named('Aoife Byrne'))
  await expect(aoife.nth(0)).toHaveText(`${named('Web Summit')}Build · Audio tech`)
  await expect(aoife.nth(1)).toHaveClass(/clash/)
  await expect(aoife.nth(1)).toContainText('UnavailableDentist')
  await expect(row(phone, named('Dara Nolan')).nth(5)).toHaveClass(/check/)
  await expect(row(phone, named('Conor Walsh')).nth(0)).toContainText('Offered · Build · Audio tech')
  // Seán has nothing on, so he shows only when asked for, to see who is free.
  await expect(phone.getByRole('rowheader', { name: named('Seán Murphy') })).toHaveCount(0)
  await phone.getByLabel(/Show everyone/).check()
  await expect(phone.getByRole('rowheader', { name: named('Seán Murphy') })).toBeVisible()
  // Its rows add to the page's height: the planner has no box of its own to scroll up and down, however many rows it has, and a table a
  // pixel taller than its box doesn't make one either (1.108.2).
  const frame = await phone.locator('.scroller').evaluate(el => ({ cap: getComputedStyle(el).maxHeight, upDown: getComputedStyle(el).overflowY }))
  expect(frame).toEqual({ cap: 'none', upDown: 'hidden' })
  // So the days row can't stick by itself: a copy of it shows under the bar once the real one has scrolled away, and moves sideways with the days.
  const days = phone.locator('.days-float')
  await phone.evaluate(() => scrollTo(0, 0))
  await expect(days).not.toHaveClass(/\bon\b/)
  await phone.locator('.scroller').evaluate((el) => {
    scrollBy(0, el.getBoundingClientRect().top + 120)
    el.scrollLeft = 90
  })
  await expect(days).toHaveClass(/\bon\b/)
  await expect.poll(() => days.locator('.days-clip').evaluate((el) => el.scrollLeft)).toBe(await phone.locator('.scroller').evaluate((el) => el.scrollLeft))
  expect(await days.evaluate((el) => el.getBoundingClientRect().top)).toBeCloseTo(await phone.locator('.top').evaluate((el) => el.getBoundingClientRect().bottom), 0)
  await phone.getByLabel(/Show everyone/).uncheck()

  // The clash's job opens from the list.
  await timeline(phone)
  await phone.screenshot(shot('plan-week-people'))
  await clash.getByRole('link', { name: 'Open job' }).click()
  await expect(phone.getByRole('heading', { name: named('Web Summit') })).toBeVisible()

  // The largest text on the smallest phone (audit of 1 January 2027): the names and a day both grow with the text, and this week opened
  // with today's end off the side. The names give way and a day is no wider than the room beside them, so today opens whole, clear of
  // the fade over the day before it.
  const todayIs = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })
  const sent = await phone.request.post('/api/sync/push', {
    data: {
      clientId: `plan-today-${id}`,
      mutations: (
        [
          ['project.create', { id: k('today'), name: named('On today'), clientId: null, venueId: null, status: 'confirmed', notes: '' }],
          ['phase.add', { id: k('today-show'), projectId: k('today'), name: 'Show', start: todayIs, end: todayIs, venueId: null, notes: '' }],
        ] as const
      ).map(([name, args], i) => ({ id: `plan-today-${id}-${i}`, name, args, createdAt: new Date().toISOString() })),
    },
  })
  expect(((await sent.json()) as { results: { status: string }[] }).results.map((r) => r.status)).toEqual(['applied', 'applied'])
  await phone.setViewportSize({ width: 360, height: 740 })
  await phone.reload()
  await expect(phone.getByRole('status')).toHaveText('Up to date')
  await phone.evaluate((hash) => {
    document.documentElement.style.setProperty('--text-asked', '1.3')
    location.hash = hash
  }, `#jobs/plan/week/${todayIs}`)
  await expect(phone.getByRole('rowheader', { name: named('On today') })).toBeVisible()
  await expect
    .poll(() =>
      phone.locator('.plan .scroller').evaluate((el) => {
        const box = el.getBoundingClientRect()
        const names = el.querySelector('thead th')!.getBoundingClientRect()
        const today = el.querySelector('thead .today')!.getBoundingClientRect()
        return { clearOfTheFade: today.left - names.right >= 47, whole: today.right <= box.right + 1 }
      })
    )
    .toEqual({ clearOfTheFade: true, whole: true })
})

test('a month on a laptop, whose dates open their week', async ({ browser }) => {
  const laptop = await (await browser.newContext({ viewport: laptopSize })).newPage()
  await ready(laptop, '#jobs/plan/month/2031-03-20')
  await expect(laptop).toHaveURL(/#jobs\/plan\/month\/2031-03-20$/)
  await expect(laptop.getByRole('heading', { name: 'March 2031' })).toBeVisible()
  const paddys = row(laptop, named("St Patrick's Festival"))
  await expect(paddys.nth(13).locator('[aria-hidden]')).toHaveText('Bu')
  // The three build days are one bar, its code said once; the words stay on every day for a screen reader.
  await expect(paddys.nth(14).locator('.blk')).toHaveClass(/join-lr/)
  await expect(paddys.nth(14).locator('[aria-hidden]')).toHaveText('')
  await expect(paddys.nth(15).locator('.sr-only')).toContainText('Build')
  await expect(paddys.nth(16)).toHaveText('ShShow, 1 of 2 crew')
  await expect(paddys.nth(17).locator('[aria-hidden]')).toHaveText('Out')
  await expect(row(laptop, named('Dublin Tech expo')).nth(24).locator('.blk')).toHaveClass(/dashed/)
  await laptop.screenshot(shot('plan-month'))

  // A job's day opens the job, at its crew while the day is short of crew (audit, 5 November 2026, finding 90), and so does anywhere in
  // its name cell, not just the words.
  await paddys.nth(16).getByRole('link').click()
  await expect(laptop).toHaveURL(/#jobs\/[^/]+(\/crew)?$/)
  await expect(laptop.getByRole('heading', { name: named("St Patrick's Festival") })).toBeVisible()
  await laptop.goBack()
  const summitName = laptop.getByRole('rowheader', { name: named('Web Summit') })
  const box = (await summitName.boundingBox())!
  await laptop.mouse.click(box.x + box.width - 4, box.y + box.height - 4)
  await expect(laptop.getByRole('heading', { name: named('Web Summit') })).toBeVisible()
  await laptop.goBack()
  await expect(laptop.getByRole('heading', { name: 'March 2031' })).toBeVisible()

  // By person, a month reads as codes, with the words for a screen reader and on hover.
  await laptop.getByRole('button', { name: 'People' }).click()
  const aoife = row(laptop, named('Aoife Byrne'))
  await expect(aoife.nth(3)).toHaveClass(/clash/)
  await expect(aoife.nth(3).locator('[aria-hidden]')).toHaveText('WS')
  await expect(aoife.nth(3).locator('.sr-only')).toHaveText(
    `Clash: Booked on ${named('Web Summit')} but marked unavailable (Dentist). Booked on ${named('Web Summit')}, Build. Unavailable (Dentist)`
  )

  // A date opens its week, still by person; Previous and Next move a week at a time.
  await laptop.getByRole('link', { name: 'Sat 8 Mar: open its week' }).click()
  await expect(laptop).toHaveURL(/#jobs\/plan\/week\/2031-03-03\/people$/)
  await expect(laptop.getByRole('heading', { name: 'Mon 3 Mar to Sun 9 Mar 2031' })).toBeVisible()
  await laptop.getByRole('link', { name: 'Next week' }).click()
  await expect(laptop.getByRole('heading', { name: 'Mon 10 Mar to Sun 16 Mar 2031' })).toBeVisible()
  await laptop.getByRole('navigation', { name: 'Jobs pages' }).getByRole('link', { name: 'Month' }).click()
  await expect(laptop).toHaveURL(/#jobs\/plan\/month\/2031-03-01\/people$/)
  await laptop.getByRole('navigation', { name: 'Jobs pages' }).getByRole('link', { name: 'List' }).click()
  await expect(laptop.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible()
})

test('on a laptop the days row tucks under the app bar as the page scrolls, never over the mark', async ({ browser }) => {
  const laptop = await (await browser.newContext({ viewport: laptopSize })).newPage()
  // A month with more jobs than the screen holds, in a month of its own, so the planner's frame runs to the foot of the screen.
  const mutations: M[] = Array.from({ length: 30 }, (_, i): M[] => [
    ['project.create', { id: k(`busy-${i}`), name: `Busy month ${i + 1} ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: k(`busy-${i}-show`), projectId: k(`busy-${i}`), name: 'Show', start: '2032-08-10', end: '2032-08-10', venueId: null, notes: '' }],
  ]).flat()
  const res = await laptop.request.post('/api/sync/push', {
    data: { clientId: `plan-busy-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `${k('busy-m')}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  expect(res.ok()).toBe(true)
  await ready(laptop, '#jobs/plan/month/2032-08-01')
  await expect(laptop.getByRole('rowheader', { name: `Busy month 30 ${id}` })).toBeAttached()
  // Scroll the page until the frame and its days row run up under the bar, as they did on 23 November 2026.
  await laptop.mouse.move(laptopSize.width / 2, laptopSize.height / 2)
  await laptop.locator('.scroller').evaluate((el) => scrollBy(0, el.getBoundingClientRect().top - 15))
  const frameTop = await laptop.locator('.scroller').evaluate((el) => el.getBoundingClientRect().top)
  const mark = (await laptop.locator('.top a').first().boundingBox())!
  expect(frameTop).toBeLessThan(mark.y + mark.height)
  // Whatever is painted at the middle of the mark belongs to the bar, not to the table under it.
  const at = { x: mark.x + mark.width / 2, y: mark.y + mark.height / 2 }
  expect(await laptop.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.top, .timeline')?.className, at)).toMatch(/\btop\b/)
  // Chromium happens to paint it so either way; the browser it was seen in followed the days row's own layer order, which the frame now keeps
  // to itself, under a bar raised over the page's sticky heads.
  const layers = await laptop.evaluate(() => ({
    frame: getComputedStyle(document.querySelector('.plan .scroller')!).isolation,
    bar: Number(getComputedStyle(document.querySelector('.top')!).zIndex),
    head: Math.max(...[...document.querySelectorAll('.plan .timeline thead th')].map((th) => Number(getComputedStyle(th).zIndex) || 0)),
  }))
  expect(layers.frame).toBe('isolate')
  expect(layers.bar).toBeGreaterThan(layers.head)
})

test('a phone on its side keeps the planner in the page, with no box to scroll up and down', async ({ browser }) => {
  // As wide as a laptop but with only a thumb: the desk's framed planner would catch it (1.108.2).
  const side = await (await browser.newContext({ viewport: { width: 932, height: 430 }, hasTouch: true, isMobile: true })).newPage()
  for (const hash of ['#jobs/plan/week/2031-03-05/people', '#jobs/plan/month/2031-03-20/people']) {
    await ready(side, hash)
    const frame = await side.locator('.scroller').evaluate(el => ({ cap: getComputedStyle(el).maxHeight, upDown: getComputedStyle(el).overflowY }))
    expect(frame).toEqual({ cap: 'none', upDown: 'hidden' })
  }
  // A job's block is a fingertip tall where there's only a thumb (ADR 0381): it was 34px, and it's what opens the job.
  await ready(side, '#jobs/plan/week/2031-03-05')
  expect((await side.locator('.plan .week .blk').first().boundingBox())!.height).toBeGreaterThanOrEqual(44)
})
