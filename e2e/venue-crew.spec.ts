import { expect, test, type APIRequestContext } from './test.js'
import { arrayShape, newId, type SpeakerArray } from '@sh/shared'
import { settledAt, swipe } from './finger.ts'

/**
 * The venue in 3D for the crew (ADR 0330), end to end: someone booked on a
 * job opens it from their call sheet on a phone, sees the building with
 * what's marked on it and reads the marks in words, and is told when the
 * drawing can't come. Uses the made-up data (ADR 0019).
 */

const fresh = { data: { confirm: 'delete everything' } }
test.beforeEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
})
test.afterEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

const square = (x: number, y: number, w: number, d: number) => ({ points: [x, y, x + w, y, x + w, y + d, x, y + d], closed: true })
/** A hall 40 m by 24 m in millimetres, with a stage. */
const HALL = {
  format: 'letissier/venue',
  version: 1,
  venue: { id: 'hall', name: 'Hall', kind: 'plan', fileName: 'hall.dxf', metresPerUnit: 0.001, origin: [20_000, 12_000], zUp: false, layers: [{ name: 'WALLS', use: 'walls', height: 6 }, { name: 'STAGE', use: 'platform', height: 1.2 }] },
  plan: [{ name: 'WALLS', lines: [square(0, 0, 40_000, 24_000)] }, { name: 'STAGE', lines: [square(14_000, 15_000, 12_000, 8_000)] }],
}
const mark = { planId: 'hall', height: null, loadKg: null, source: '', supply: '', width: null, high: null, note: '', drawing: 'hall' }
const MARKS = [
  { ...mark, id: 'r1', kind: 'rigging', name: 'R1', points: [[16_000, 14_000]], height: 5.5, loadKg: 500, source: 'the house rigging plan, March 2026' },
  { ...mark, id: 'r2', kind: 'rigging', name: 'R2', points: [[24_000, 14_000]], height: 5.5 },
  { ...mark, id: 'p1', kind: 'power', name: 'P1', points: [[2_000, 21_000]], supply: '63 A three-phase', note: 'Locked: ask the duty manager for the key' },
  { ...mark, id: 'd1', kind: 'door', name: 'D1', points: [[39_500, 6_000]], width: 3, high: 2.8 },
  { ...mark, id: 'l1', kind: 'route', name: 'L1', points: [[39_000, 6_000], [30_000, 3_000], [10_000, 3_000], [13_000, 13_000]] },
]

/** What the job has in it (ADR 0335). */
const LAID = { id: 'laid1', planId: 'hall', kind: 'truss', name: 'Front truss', at: [20_000, 8_000], up: 5, turn: 0, width: 12, height: 0.29, depth: 0.29, hung: true, weightKg: 240, hangsFrom: ['r1', 'r2'], cols: null, rows: null, lineId: null, note: 'Trim after the screen', drawing: 'hall' }

/** A line array as the office laid it out (ADR 0343): four J8 under R1, the top of the top box 5 m up, at the angles its plot gives. */
const J: SpeakerArray = { box: 'J', boxes: ['J8', 'J8', 'J8', 'J8'], splays: [1, 2, 4], tilt: 2 }
const HANG = { ...LAID, id: 'laid2', kind: 'speaker', name: 'Stage left hang', at: [16_000, 13_000], up: Math.round((5 - arrayShape(J, true).top) * 1000) / 1000, width: 1.1, height: 1.5, depth: 0.6, weightKg: 305, hangsFrom: ['r1'], note: '', array: J }

/** Puts the hall on the venue of Dara's booking, marked and with the job laid out in it, and answers with the way to that call sheet. */
async function sheetWithPlan(request: APIRequestContext) {
  type Row = { entity: string; id: string; data: Record<string, string> }
  const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: Row[] }
  const find = (entity: string, is: (d: Row['data'], id: string) => boolean) => changes.findLast((c) => c.entity === entity && !!c.data && is(c.data, c.id))!
  const dara = find('person', (d) => d.name === 'Dara Quinn')
  const booked = find('offer', (d) => d.personId === dara.id && (d.status === 'confirmed' || d.status === 'accepted'))
  const call = find('crewCall', (_, id) => id === booked.data.callId)
  const phase = find('phase', (_, id) => id === call.data.phaseId)
  const venueId = phase?.data.venueId ?? find('project', (_, id) => id === call.data.projectId).data.venueId!
  const q = new URLSearchParams({ client: 'e2e', owner: 'venue', ownerId: venueId, kind: 'plan-3d', title: '3D plan', link: '', crew: '1' })
  const put = await request.post(`/api/attachments/hall/file?${q}`, { headers: { 'content-type': 'application/octet-stream' }, data: Buffer.from(JSON.stringify(HALL)) })
  expect(put.ok(), await put.text()).toBe(true)
  const changesMade = [...MARKS.map((args) => ({ name: 'venueMark.save', args })), ...[LAID, HANG].map((args) => ({ name: 'layoutItem.save', args: { ...args, projectId: call.data.projectId } }))]
  const pushed = await request.post('/api/sync/push', {
    data: { clientId: `e2e-${newId()}`, mutations: changesMade.map((m, i) => ({ id: newId(), seq: i + 1, ...m, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await pushed.json()) as { results: { status: string }[] }
  expect(results.map((r) => r.status)).toEqual(changesMade.map(() => 'applied'))
  return `/f/${dara.data.linkToken}/sheet/${call.id}`
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`crew see the venue in 3D from their call sheet, with what's marked on it, on a ${colorScheme} phone`, async ({ browser, request }) => {
    // Proves: the way in is on the call sheet; the drawing comes under the page's policy with nothing turned down, none of the app and none of React; it's the right size, looked at from three sides, with a pin over each mark; every mark is in words with the warning by the load limits; nothing runs off the side.
    const path = await sheetWithPlan(request)
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme })
    const page = await context.newPage()
    const wrong: string[] = []
    page.on('console', (m) => m.type() === 'error' && wrong.push(m.text()))
    page.on('pageerror', (e) => wrong.push(e.message))
    const scripts: string[] = []
    page.on('request', (r) => r.resourceType() === 'script' && scripts.push(new URL(r.url()).pathname.replace(/-[\w-]{8}\.js$/, '.js')))
    const shot = async (name: string) => {
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${colorScheme}.png`, fullPage: true })
    }

    await page.goto(path)
    await shot('1-call-sheet')
    await page.getByRole('link', { name: 'See it in 3D' }).click()
    const canvas = page.getByRole('img', { name: /in 3D: 40 m wide, 24 m deep, 6 m high\.$/ })
    await expect(canvas).toBeVisible()
    expect(scripts.sort()).toEqual(['/assets/loader.js', '/assets/three.js', '/assets/venue.js', '/venue-page.js'])
    await expect(page.getByRole('button', { name: 'At an angle' })).toHaveAttribute('aria-pressed', 'true')
    await shot('2-venue')
    await page.getByRole('button', { name: 'From above' }).click()
    await expect(page.getByRole('button', { name: 'From above' })).toHaveAttribute('aria-pressed', 'true')
    for (const m of [...MARKS, LAID]) await expect(page.locator('.venue-pin', { hasText: m.name })).toBeVisible()
    for (const words of ['Front truss', '12 m long · hung, 5 m up · 240 kg', 'Trim after the screen']) await expect(page.locator('#layout')).toContainText(words)
    // A line array is said by its boxes, its size and where its top comes, and drawn a cabinet at a time. Its angles and its lowest
    // point are the plot's to give, so crew aren't told them here (ADRs 0338 and 0343).
    await expect(page.locator('#layout li', { hasText: 'Stage left hang' })).toContainText(/4 J8 · 1\.1 m wide, [\d.]+ m high, [\d.]+ m deep · hung, top 5 m up · 305 kg$/)
    for (const words of ['aims', '°', 'lowest point']) await expect(page.locator('#layout')).not.toContainText(words)
    const drawn = (await (await context.request.get(`${path}/venue/hall/drawing`)).json()) as { layout: { name: string; parts?: unknown[] }[] }
    expect(drawn.layout.map((i) => [i.name, i.parts?.length ?? 0]).sort()).toEqual([['Front truss', 0], ['Stage left hang', 5]])
    await shot('3-above')

    // On the page a swipe over it scrolls and leaves it as it was; on the whole screen the same swipe turns it and nothing scrolls (ADR 0331).
    await page.evaluate(() => scrollTo(0, 0))
    const pin = page.locator('.venue-pin', { hasText: 'P1' })
    const where = () => pin.evaluate((p) => p.style.transform)
    const still = await where()
    await swipe(page, canvas, [0.5, 0.8], [0.6, 0.1])
    expect(await settledAt(page)).toBeGreaterThan(50)
    expect(await where()).toBe(still)
    await canvas.tap()
    const whole = page.getByRole('dialog')
    await expect(whole).toBeVisible()
    await expect(whole.getByRole('button', { name: 'From above' })).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(where).not.toBe(still)
    await whole.getByRole('button', { name: 'At an angle' }).click()
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/4-whole-${colorScheme}.png` })
    const [before, at] = [await where(), await settledAt(page)]
    await swipe(page, canvas, [0.5, 0.5], [0.5, 0.7])
    expect(await where()).not.toBe(before)
    expect(await settledAt(page)).toBe(at)
    // Each row of buttons says what it is, and the looks are one strip (design review, 27 December 2026). A look that's been
    // turned away from isn't lit, here or on the page behind, and pressing it goes back there.
    await expect(whole.locator('.whole-part-word')).toHaveText(['Look from', 'Tools'])
    await expect(whole.getByRole('group', { name: 'Look from' }).getByRole('button')).toHaveText(['Angle', 'Above', 'Audience'])
    // A tool's panel waits for its button here as on the page, and the tools take half the screen at most.
    await expect(whole.locator('.venue-tools-layers')).toBeHidden()
    await expect(whole.getByRole('checkbox')).toHaveCount(0)
    expect((await whole.locator('.whole-foot').boundingBox())!.height).toBeLessThanOrEqual(844 / 2)
    await expect(whole.getByRole('button', { pressed: true })).toHaveCount(0)
    await whole.getByRole('button', { name: 'At an angle' }).click()
    await expect(whole.getByRole('button', { name: 'At an angle' })).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(where).toBe(before)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/5-whole-back-${colorScheme}.png` })
    await whole.getByRole('button', { name: 'Close' }).click()
    await expect(whole).toBeHidden()
    await expect(page.getByRole('button', { name: 'Open full screen' })).toBeFocused()
    await expect(page.locator('#plan-scene canvas')).toBeVisible()

    const marks = page.locator('#marks')
    for (const words of ['Holds up to 500 kg · 5.5 m up · from the house rigging plan, March 2026', 'Load limit not known', '63 A three-phase', 'Locked: ask the duty manager for the key', '3 m wide · 2.8 m high', 'Check them with the venue before anything is hung.'])
      await expect(marks).toContainText(words)
    await expect(page.locator('#plan-moved')).toBeHidden()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    expect(wrong).toEqual([])
    await page.getByRole('link', { name: 'Call sheet' }).click()
    await expect(page).toHaveURL(new RegExp(`${path}$`))
  })

test("the marks are still read when the drawing can't come, and it can be tried again", async ({ browser, request }) => {
  // Proves: with the script or the drawing out of reach the page says so rather than waiting for ever, keeps the marks, and Try again gets it.
  const path = await sheetWithPlan(request)
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  for (const lost of ['**/assets/three-*.js', '**/venue/hall/drawing']) {
    await page.route(lost, (r) => r.abort())
    await page.goto(`${path}/venue/hall`)
    await expect(page.locator('#plan-said')).toHaveText("The 3D drawing didn't come. It needs signal: try again when you have some.")
    await expect(page.locator('#marks')).toContainText('Holds up to 500 kg')
    await page.unroute(lost)
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('img', { name: /in 3D/ })).toBeVisible()
  }
})
