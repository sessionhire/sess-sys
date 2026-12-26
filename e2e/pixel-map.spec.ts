import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

/**
 * A quote's LED screens saved as a file Pixel Map Maker opens (ADR 0328): the one whose line it's under on a draft, and all of
 * them on the job's Show pack tab, made on the device. A panel with no pixels on its product says so and saves nothing.
 */

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const run = Array.from({ length: 6 }, () => 'abcdefghjkmnpqrstuvwxyz'[Math.floor(Math.random() * 23)]).join('')
const k = (key: string) => `${key}-${run}`
// Pictures for the pull request, and the file itself to open in Pixel Map Maker, only when asked for (SHOTS names the folder).
const shots = process.env.SHOTS
const JOB = shots ? 'Harbour gala' : `Harbour gala ${run}`
const named = (name: string) => (shots ? name : `${name} ${run}`)

async function push(request: APIRequestContext, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: k('map'), mutations: mutations.map(([name, args], i) => ({ id: `${k('map')}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}
const line = (id: string, what: string, qty: number, more: Record<string, unknown> = {}) => ({
  id: k(id),
  kind: 'kit',
  what,
  ref: null,
  group: 'LED screen',
  qty,
  days: 1,
  unitCents: 0,
  vat: '23',
  per: 'day',
  ...more,
})
const product = { tracking: 'bulk', isCase: false, valueCents: null, notes: '', department: 'video', category: 'Video equipment' }

test.beforeAll(async ({ request }) => {
  await push(request, [
    [
      'model.create',
      {
        ...product,
        id: k('panel'),
        name: named('Absen NT 3.9'),
        weightKg: 8.5,
        powerW: 147,
        panel: { widthMm: 500, heightMm: 500, pixelsW: 128, pixelsH: 128, card: 'A5s Plus' },
      },
    ],
    [
      'model.create',
      { ...product, id: k('bare'), name: named('Gloshine LS 4.8 led panel'), panel: { widthMm: 500, heightMm: 500, pixelsW: null, pixelsH: null } },
    ],
    ['model.create', { ...product, id: k('processor'), name: named('Novastar MX30'), category: 'LED Processor' }],
    ['venue.upsert', { id: k('venue'), name: named('Harbour hall'), address: '', notes: '' }],
    ['project.create', { id: k('job'), name: JOB, clientId: null, venueId: k('venue'), status: 'enquiry', notes: '' }],
    ['phase.add', { id: k('show'), projectId: k('job'), name: 'Show', start: day(40), end: day(41), venueId: null, notes: '' }],
    [
      'quote.save',
      {
        id: k('quote'),
        projectId: k('job'),
        lines: [
          line('main', 'LED screen 8 m × 3.5 m, hung', 1, { screen: { panel: k('panel'), cols: 16, rows: 7, stands: 'hung' } }),
          line('proc', named('Novastar MX30'), 1, { modelId: k('processor'), under: k('main') }),
          line('sides', 'LED screen 2 m × 3 m, hung', 2, { screen: { panel: k('panel'), cols: 4, rows: 6, stands: 'hung' } }),
          line('bar', 'LED screen 3 m × 1 m, hung', 1, { screen: { panel: k('bare'), cols: 6, rows: 2, stands: 'hung' } }),
        ],
        discountPct: 0,
        notes: '',
      },
    ],
  ])
})

/** What a press saves: the file's name, and what's in it. */
async function saved(page: Page, press: () => Promise<void>) {
  const coming = page.waitForEvent('download')
  await press()
  const file = await coming
  const text = await readFile(await file.path(), 'utf8')
  if (shots) await file.saveAs(`${shots}/${file.suggestedFilename()}`)
  return {
    name: file.suggestedFilename(),
    map: JSON.parse(text) as { name: string; canvas: unknown; processorId: string; layers: { name: string; cols: number; rows: number; x: number }[] },
    text,
  }
}

for (const [where, viewport] of [
  ['desk', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(`on a ${where}, a quote's screens are saved as a file Pixel Map Maker opens`, async ({ browser }) => {
    const page = await (await browser.newContext({ viewport, deviceScaleFactor: shots ? 2 : 1 })).newPage()
    await page.goto(`/#jobs/${k('job')}/quote`)
    await expect(page.locator('.conn')).toHaveText('Up to date')
    const main = page.locator('.quote-line-row', { has: page.locator(`[data-screen-head="${k('main')}"]`) })
    // Beside the other thing to do with a screen, on a job with a venue (ADR 0326).
    await expect(main.getByRole('button', { name: 'See LED screen 8 m × 3.5 m, hung in the venue' })).toBeVisible()
    const one = await saved(page, () => main.getByRole('button', { name: 'Save LED screen 8 m × 3.5 m, hung for Pixel Map Maker' }).click())
    expect(one.name).toMatch(/^Harbour gala.* - LED screen 8 m x 3\.5 m, hung\.pixelmap\.json$/)
    expect(one.map).toMatchObject({ name: JOB, canvas: { width: 2048, height: 896 }, processorId: 'novastar-mx30', layers: [{ cols: 16, rows: 7 }] })
    await expect(main.getByRole('status')).toHaveText('Saved. In Pixel Map Maker, choose File, Open, then this file.')

    // A panel whose pixels nobody has given: nothing is saved, and it says what to do.
    const bar = page.locator('.quote-line-row', { has: page.locator(`[data-screen-head="${k('bar')}"]`) })
    await bar.getByRole('button', { name: /for Pixel Map Maker$/ }).click()
    await expect(bar.getByRole('alert')).toContainText("The panel's size or pixels aren't on its product")
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    if (shots) {
      await main.scrollIntoViewIfNeeded()
      await page.waitForTimeout(900)
      await page.screenshot({ path: `${shots}/quote-${where}.png` })
    }

    // All of them, from the Show pack: the one it can't map is named.
    await page.goto(`/#jobs/${k('job')}/pack`)
    const card = page.getByRole('region', { name: 'Wiring plan' })
    const all = await saved(page, () => card.getByRole('button', { name: 'Save for Pixel Map Maker' }).click())
    expect(all.name).toMatch(/^Harbour gala.*\.pixelmap\.json$/)
    expect(all.map.layers.map((l) => [l.name, l.x])).toEqual([
      ['8 m × 3.5 m, hung', 0],
      ['2 m × 3 m, hung (1 of 2)', 2048],
      ['2 m × 3 m, hung (2 of 2)', 2560],
    ])
    await expect(card.getByRole('status')).toContainText('Saved without LED screen 3 m × 1 m, hung')
    // What it's for is pixels: nothing of the quote's money goes with it.
    expect(all.text).not.toMatch(/cents|price|€/i)
    if (shots) {
      await card.getByRole('status').scrollIntoViewIfNeeded()
      await page.waitForTimeout(900)
      await page.screenshot({ path: `${shots}/pack-${where}.png` })
    }
  })
