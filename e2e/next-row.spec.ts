import { expect, test, type APIRequestContext, type Page } from './test.js'

/**
 * Next and the quiet press beside it, in a phone's foot (ADR 0104): a week out from a job, the crew's press and the pick list's share a
 * row. Both say what to do in a few words on one line with the same pie for how far it has got, whatever the phone's width or the size
 * of its text; where the words can't share the row, the second has a row of its own (Colly, 24 December 2026).
 */

const dayFromNow = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `next-row-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `next-row-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

/** Each press in the dock: how many lines its seen words take, its pie, and its box. */
const presses = (page: Page) =>
  page.locator('.foot .next-dock').evaluate((dock) =>
    [...dock.querySelectorAll<HTMLElement>('.primary, .second')].map((press) => {
      const range = document.createRange()
      range.selectNodeContents(press.querySelector('span:not(.next-pie)')!.firstChild!)
      const box = press.getBoundingClientRect()
      const pie = press.querySelector('.next-pie')?.getBoundingClientRect()
      return { lines: new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size, pie: pie && [pie.width, pie.height], top: Math.round(box.top), height: Math.round(box.height), fits: press.scrollWidth <= press.clientWidth }
    })
  )

test("a week out, the crew's press and the pick list's share the foot on one line each, with the same pie", async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const show = dayFromNow(5)
  const job = (key: string, name: string): [string, Record<string, unknown>][] => [
    ['project.create', { id: `${key}-${id}`, name: `${name} ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `${key}p-${id}`, projectId: `${key}-${id}`, name: 'Show', start: show, end: show, venueId: null, notes: '' }],
    ['kit.add', { id: `${key}k-${id}`, projectId: `${key}-${id}`, phaseId: null, modelId: `mm-${id}`, qty: 638, subhireQty: 0, supplier: '', notes: '' }],
  ]
  await push(request, id, [
    ['model.create', { id: `mm-${id}`, name: `Row cable ${id}`, department: 'audio', category: 'Cable', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }],
    ['person.upsert', { id: `pa-${id}`, name: `Aleksandra Row${id}`, kind: 'staff', email: null, phone: null, skills: [], dayRateCents: null, notes: '' }],
    ...job('a', 'Row Ask'),
    ...job('b', 'Row Yes'),
    ['call.create', { id: `bc-${id}`, projectId: `b-${id}`, phaseId: `bp-${id}`, project: `Row Yes ${id}`, phase: 'Show', venue: '', role: 'Rigger', start: show, end: show, callTime: null, needed: 2, dayRateCents: null, details: '', replyBy: null }],
    ['offer.send', { id: `bo-${id}`, callId: `bc-${id}`, personId: `pa-${id}`, override: false }],
    ['offer.respond', { id: `bo-${id}`, answer: 'accept', days: null, note: '' }],
  ])

  const page = await (await browser.newContext({ viewport: { width: 393, height: 852 } })).newPage()
  const next = page.getByRole('region', { name: 'Next' })
  for (const [key, name] of [
    ['a', 'Ask for crew'],
    ['b', "Confirm Aleksandra's yes · 2 to book"],
  ] as const) {
    await page.setViewportSize({ width: 393, height: 852 })
    await page.goto(`/#jobs/${key}-${id}`)
    // The counts are out of sight in the shared row, and still said to a screen reader.
    await expect(next.getByRole('button', { name })).toBeVisible()
    await expect(next.getByRole('link', { name: 'Pick kit · 638 to go out' })).toBeVisible()
    for (const width of [393, 360, 320])
      for (const text of ['1', '1.3']) {
        await page.setViewportSize({ width, height: 852 })
        // The iPhone app's floating bar, which is the narrowest the dock is drawn.
        await page.evaluate((t) => {
          document.documentElement.style.setProperty('--text-asked', t)
          document.documentElement.dataset.bar = 'float'
        }, text)
        const [first, second] = await presses(page)
        const at = `${name}, ${width}px, text ${text}`
        // A long name on the narrowest phone at the largest text is wider than the screen: that one may wrap, inside its button.
        const lines = key === 'b' && width === 320 && text === '1.3' ? 2 : 1
        expect([first!.lines, second!.lines], at).toEqual([lines, 1])
        expect([first!.fits, second!.fits], at).toEqual([true, true])
        expect(first!.pie, at).toBeTruthy()
        expect(second!.pie, at).toEqual(first!.pie)
        if (second!.top === first!.top) expect(second!.height, at).toBe(first!.height)
        // The words that fit side by side stay so: the dock takes one row of the screen.
        if (key === 'a' && text === '1') expect(second!.top, at).toBe(first!.top)
        // The five stage names above never run into each other (audit of 1 January 2027: "QuotingPlanningGoing out" at the largest
        // text): a name wider than its fifth takes the room its word needs, and the others share what is left.
        const names = await page.locator('.stages-flow .stage-label').evaluateAll((labels) => labels.map((l) => [Math.round(l.getBoundingClientRect().left), Math.round(l.getBoundingClientRect().right)]))
        expect(names, at).toHaveLength(5)
        expect(names.every(([, right], i) => i === names.length - 1 || right! + 2 <= names[i + 1]![0]!), `${at}: ${JSON.stringify(names)}`).toBe(true)
        if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/${key}-${width}-${text}.png` })
      }
    // On a desk the counts are in sight, each beside its pie.
    await page.evaluate(() => document.documentElement.style.setProperty('--text-asked', '1'))
    await page.setViewportSize({ width: 1280, height: 800 })
    const pick = page.locator('.page-head .next-dock .second')
    await expect(pick.locator('.next-pie')).toBeVisible()
    expect((await pick.locator('.next-count').boundingBox())!.width).toBeGreaterThan(40)
    if (process.env.LOOK) {
      await page.screenshot({ path: `${process.env.LOOK}/${key}-desk.png` })
    }
  }
})
