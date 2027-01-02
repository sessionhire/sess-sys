import { expect, test, type APIRequestContext, type Page } from './test.js'
import { keepsAtLargerText } from './larger-text.ts'

/**
 * The pages opened from a link, walked from a freelancer's own page (audit of 1 January 2027, finding 35).
 *
 * Larger text (ADR 0242): the freelancer's own page and the privacy page followed a phone's larger-text setting; the pages
 * a press away from them, the client's quote, the join form and the sign-in pages stayed at the standard size. Every page
 * the server draws now asks the phone for its text size, grows with it up to 1.3 times, and keeps inside a phone's width
 * when it does.
 *
 * The way back: "‹ Your work" at the top of each was a 24px line of text on eight of them and 44px on the call sheet. It
 * is one rule now, as tall as a thumb on every one.
 */

const phoneSize = { width: 390, height: 844 }

async function push(request: APIRequestContext, clientId: string, mutations: [string, Record<string, unknown>][]) {
  const createdAt = new Date().toISOString()
  const res = await request.post('/api/sync/push', {
    data: { clientId, mutations: mutations.map(([name, args], i) => ({ id: `${clientId}-${Date.now()}-${i}`, name, args, createdAt })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

/** The pages that had a way back, so the test can say it met some. */
const backs: string[] = []

/** The pages where links stood one over another, so the test can say it met some. */
const stacked: string[] = []

/**
 * A tap on a link opens that link (audit of 1 January 2027). Links one over another, the line at the top of a freelancer's
 * page, the office's phone and email, one person's number under another's on a call sheet, each had an unseen area
 * reaching 12px past it, so each lay over the lower part of the one above: a tap there opened the next. They take their
 * height as a box of their own now, and no link on any of these pages lies over another.
 */
async function tapsLand(page: Page, path: string, text: string) {
  const found = await page.evaluate(() => {
    const words = (a: Element) => a.textContent!.trim().replace(/\s+/g, ' ').slice(0, 40)
    const stolen: string[] = []
    for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
      if (!a.getClientRects().length) continue
      a.scrollIntoView({ block: 'center' })
      for (const r of a.getClientRects()) {
        if (r.width < 2 || r.height < 2) continue
        for (const y of [r.top + 2, r.bottom - 2]) {
          const other = document.elementFromPoint(r.left + r.width / 2, y)?.closest('a')
          if (other && other !== a) stolen.push(`a tap on “${words(a)}” opens “${words(other)}”`)
        }
      }
    }
    const boxes = [...document.querySelectorAll<HTMLElement>('.glance a, .office a, footer a, li a[href^="tel:"]')].filter((a) => a.getClientRects().length)
    return { stolen, short: boxes.filter((a) => a.getBoundingClientRect().height < 44).map(words), boxes: boxes.length }
  })
  // Soft, so one run says every page where it happens.
  expect.soft(found.stolen, `${path} at ${text} text`).toEqual([])
  expect.soft(found.short, `${path} at ${text} text: links one over another, each as tall as a thumb`).toEqual([])
  if (found.boxes > 1) stacked.push(path)
}

/** Opens the page and checks it at the largest text, and its way back where it has one. */
async function followsLargerText(page: Page, path: string) {
  const res = await page.goto(path)
  expect(res?.headers()['content-type'], path).toContain('text/html')
  await tapsLand(page, path, 'standard')
  await keepsAtLargerText(page, path)
  await tapsLand(page, path, 'the largest')
  const back = page.locator('a.back').first()
  if (await back.count()) {
    backs.push(path)
    expect((await back.boundingBox())!.height, `${path}: the way back is as tall as a thumb`).toBeGreaterThanOrEqual(44)
  }
}

test('every page opened from a link follows the phone’s larger text and keeps inside the screen, and its way back is as tall as a thumb', async ({
  browser,
  request,
}) => {
  const run = Math.random()
    .toString(36)
    .replace(/[^a-z]/g, '')
    .slice(0, 6)
    .padEnd(6, 'x')
  const on = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  const job = `Larger text ${run}`
  await push(request, `text-${run}`, [
    ['quoting.online', { on: true }],
    ['timesheets.use', { on: true }],
    [
      'person.upsert',
      { id: `fl-${run}`, name: `Sorcha ${run}`, kind: 'freelancer', email: null, phone: '+353 87 555 0171', skills: ['audio'], dayRateCents: 28000, notes: '' },
    ],
    ['venue.upsert', { id: `v-${run}`, name: `The Round Room ${run}`, address: 'Dawson Street, Dublin 2', notes: '' }],
    ['project.create', { id: `job-${run}`, name: job, clientId: null, venueId: `v-${run}`, status: 'confirmed', notes: '' }],
    // They run the day of the show, so its call sheet gives them everyone's number.
    ['phase.add', { id: `ph-${run}`, projectId: `job-${run}`, name: 'Show', start: on(0), end: on(1), venueId: null, notes: '', contactId: `fl-${run}` }],
    // A booking that ended yesterday, so its timesheet is due, and one on today with its call sheet.
    [
      'call.create',
      {
        id: `was-${run}`,
        projectId: `job-${run}`,
        phaseId: null,
        project: job,
        phase: 'Build',
        venue: `The Round Room ${run}`,
        role: 'Audio tech',
        start: on(-2),
        end: on(-1),
        callTime: '08:00',
        needed: 1,
        dayRateCents: 28000,
        details: '',
        replyBy: null,
      },
    ],
    ['offer.send', { id: `was-o-${run}`, callId: `was-${run}`, personId: `fl-${run}`, override: true }],
    ['offer.respond', { id: `was-o-${run}`, answer: 'accept', days: null, note: '' }],
    ['offer.confirm', { id: `was-o-${run}` }],
    [
      'call.create',
      {
        id: `now-${run}`,
        projectId: `job-${run}`,
        phaseId: `ph-${run}`,
        project: job,
        phase: 'Show',
        venue: `The Round Room ${run}`,
        role: 'Audio tech',
        start: on(0),
        end: on(1),
        callTime: '08:00',
        needed: 3,
        dayRateCents: 28000,
        details: 'Blacks. Load in by the goods lift.',
        replyBy: null,
      },
    ],
    ['offer.send', { id: `now-o-${run}`, callId: `now-${run}`, personId: `fl-${run}`, override: true }],
    ['offer.respond', { id: `now-o-${run}`, answer: 'accept', days: null, note: '' }],
    ['offer.confirm', { id: `now-o-${run}` }],
    // Two more on the same call, each with a number, so the call sheet lists one number under another.
    ...[1, 2].flatMap((n): [string, Record<string, unknown>][] => [
      [
        'person.upsert',
        {
          id: `with-${n}-${run}`,
          name: `Tadhg ${n} ${run}`,
          kind: 'freelancer',
          email: null,
          phone: `+353 87 555 018${n}`,
          skills: ['audio'],
          dayRateCents: 28000,
          notes: '',
        },
      ],
      ['offer.send', { id: `with-o-${n}-${run}`, callId: `now-${run}`, personId: `with-${n}-${run}`, override: true }],
      ['offer.respond', { id: `with-o-${n}-${run}`, answer: 'accept', days: null, note: '' }],
      ['offer.confirm', { id: `with-o-${n}-${run}` }],
    ]),
    // And an offer still to answer, so the line at the top of their page has three things to jump to and wraps.
    [
      'call.create',
      {
        id: `next-${run}`,
        projectId: `job-${run}`,
        phaseId: null,
        project: job,
        phase: 'Derig',
        venue: `The Round Room ${run}`,
        role: 'Audio tech',
        start: on(5),
        end: on(5),
        callTime: '09:00',
        needed: 1,
        dayRateCents: 28000,
        details: '',
        replyBy: null,
      },
    ],
    ['offer.send', { id: `next-o-${run}`, callId: `next-${run}`, personId: `fl-${run}`, override: true }],
    [
      'quote.save',
      {
        id: `q-${run}`,
        projectId: `job-${run}`,
        lines: [
          {
            id: `l1-${run}`,
            kind: 'kit',
            what: 'd&b Y10P line array loudspeaker with rigging frame',
            ref: null,
            group: 'Audio',
            qty: 12,
            days: 2,
            unitCents: 124500,
            vat: '23',
          },
          {
            id: `l2-${run}`,
            kind: 'kit',
            what: 'Sennheiser EW-DX handheld radio microphone',
            ref: null,
            group: 'Audio',
            qty: 8,
            days: 2,
            unitCents: 6500,
            vat: '23',
          },
        ],
        discountPct: 5,
        notes: '',
      },
    ],
    ['quote.sent', { id: `q-${run}`, on: on(0) }],
    // Something asked for on the kit-to-buy page, with a vote, so its cards are drawn.
    [
      'purchase.ask',
      {
        id: `buy-${run}`,
        title: `Rack UPS ${run}`,
        details: '4 of them, 1U, for the radio racks',
        link: 'https://example.com/ups',
        department: 'Audio',
        by: `fl-${run}`,
      },
    ],
    ['purchase.vote', { requestId: `buy-${run}`, vote: true, by: `fl-${run}` }],
  ])
  const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as {
    changes: { entity: string; id: string; data: { linkToken?: string; acceptToken?: string } | null }[]
  }
  const link = changes.filter((c) => c.entity === 'person' && c.id === `fl-${run}`).at(-1)!.data!.linkToken!
  const quote = changes.filter((c) => c.entity === 'quote' && c.id === `q-${run}`).at(-1)!.data!.acceptToken!

  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  const base = `/f/${link}`
  await followsLargerText(page, base)
  // Every page their own page links to, and every page those link to.
  const seen = new Set<string>([base])
  const links = () =>
    page.evaluate(
      (under) =>
        [...document.querySelectorAll<HTMLAnchorElement>('a[href]')]
          .map((a) => new URL(a.href, location.href))
          .filter((u) => u.origin === location.origin && u.pathname.startsWith(`${under}/`) && !/\.(json|ics|pdf)$/.test(u.pathname))
          .map((u) => u.pathname),
      base,
    )
  await page.goto(base)
  const queue = await links()
  while (queue.length) {
    const path = queue.shift()!
    if (seen.has(path)) continue
    seen.add(path)
    const res = await page.goto(path)
    // A file to open or save (a document, a drawing) is not a page.
    if (!(res?.headers()['content-type'] ?? '').startsWith('text/html')) continue
    await followsLargerText(page, path)
    await page.goto(path)
    for (const next of await links()) if (!seen.has(next)) queue.push(next)
  }
  const kinds = [...seen].map((p) => p.slice(base.length).split('/')[1] ?? '')
  expect(kinds).toEqual(expect.arrayContaining(['sheet', 'timesheet', 'photos', 'buy', 'broken', 'help', 'add', 'app']))
  expect(backs.length, 'pages with a way back').toBeGreaterThanOrEqual(8)
  // Their own page (its top line, the office's details, its foot) and the call sheet (three numbers) had links one over another.
  expect(stacked, 'pages with links one over another').toEqual(expect.arrayContaining([base, [...seen].find((p) => p.includes('/sheet/'))!]))

  // The client's quote, the join form, the way back to a lost link, signing in, and a link that no longer works.
  for (const path of [`/q/${quote}`, '/join', '/link', '/signin', '/privacy', '/f/not-a-link-any-more', `${base}/sheet/not-a-call`])
    await followsLargerText(page, path)
  if (process.env.TMP_SHOT) {
    // Their own page as it opens, and scrolled, with the line at its top stuck there.
    await page.goto(base)
    await page.screenshot({ path: `${process.env.TMP_SHOT}/links-own.png` })
    await page.mouse.wheel(0, 600)
    await page.waitForTimeout(200)
    await page.screenshot({ path: `${process.env.TMP_SHOT}/links-own-scrolled.png` })
    await page.goto([...seen].find((p) => p.includes('/sheet/'))!)
    await page.screenshot({ path: `${process.env.TMP_SHOT}/links-sheet.png`, fullPage: true })
    for (const [name, path] of [
      ['quote', `/q/${quote}`],
      ['timesheet', [...seen].find((p) => p.includes('/timesheet/'))!],
      ['sheet', [...seen].find((p) => p.includes('/sheet/'))!],
      ['buy', `${base}/buy`],
    ] as const) {
      await page.goto(path)
      await page.evaluate(() => document.documentElement.style.setProperty('--text-asked', '1.3'))
      await page.screenshot({ path: `${process.env.TMP_SHOT}/35-text-${name}.png`, fullPage: true })
    }
  }
  await push(request, `text-${run}-end`, [
    ['quoting.online', { on: false }],
    ['timesheets.use', { on: false }],
  ])
})
