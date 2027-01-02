import { expect, test, type APIRequestContext } from './test.js'

/**
 * A draft quote on a phone with its text set larger (audit of 22 December 2026, finding 24): a line's four boxes grow
 * with the text, and where they no longer fit side by side they take two rows of two, so nothing runs off the side.
 */

const dayFromNow = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `larger-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `larger-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

test('a draft quote keeps inside a phone at every text size', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  const show = dayFromNow(5)
  await push(request, id, [
    ['project.create', { id: `q-${id}`, name: `Larger text ${id}`, clientId: null, venueId: null, status: 'enquiry', notes: '' }],
    ['phase.add', { id: `qp-${id}`, projectId: `q-${id}`, name: 'Show', start: show, end: show, venueId: null, notes: '' }],
    [
      'quote.save',
      {
        id: `qq-${id}`,
        projectId: `q-${id}`,
        lines: [
          { id: 'l1', kind: 'other', what: 'Line array loudspeaker', ref: null, group: 'Sound', qty: 8, days: 2, unitCents: 100_000, vat: '23', per: 'day' },
          { id: 'l2', kind: 'other', what: 'Delivery and collection', ref: null, group: '', qty: 1, days: 1, unitCents: 25_000, vat: '23', per: 'once' },
        ],
        discountPct: 10,
        notes: '',
      },
    ],
  ])
  const page = await (await browser.newContext({ viewport: { width: 393, height: 852 } })).newPage()
  await page.goto(`/#jobs/q-${id}/quote`)
  const fields = page.locator('.quick-fields').first()
  await expect(fields).toBeVisible()
  for (const width of [393, 360, 320])
    for (const text of ['1', '1.15', '1.3']) {
      await page.setViewportSize({ width, height: 852 })
      await page.evaluate((t) => document.documentElement.style.setProperty('--text-asked', t), text)
      const at = `${width}px, text ${text}`
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: at }).toBe(0)
      // Each box is whole inside the line.
      const inside = await fields.evaluate((f) => {
        const edge = f.parentElement!.getBoundingClientRect().right
        return [...f.children].every((box) => box.getBoundingClientRect().right <= edge + 1)
      })
      expect(inside, at).toBe(true)
    }
  // At the usual text size a full-width phone still has the four in one row.
  await page.setViewportSize({ width: 393, height: 852 })
  await page.evaluate(() => document.documentElement.style.setProperty('--text-asked', '1'))
  expect(await fields.evaluate((f) => new Set([...f.children].map((b) => Math.round(b.getBoundingClientRect().top))).size)).toBe(1)
})

test("a list's add stays on the screen at the largest text on the smallest phones", async ({ browser }) => {
  // Proves: where a title and its add can't share a line (Catalogue and New product at 360px with the text at 1.3), the add goes under the title, inside the page's margin, and nothing is wider than the phone; at the usual text the two still share the line (audit of 1 January 2027).
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await page.goto('/#stock')
  const add = page.getByRole('button', { name: 'New product' })
  const title = page.getByRole('heading', { level: 1 })
  await expect(add).toBeVisible()
  const boxes = async () => [(await title.boundingBox())!, (await add.boundingBox())!] as const
  const [titleAt, addAt] = await boxes()
  expect(addAt.y, 'one line at the usual text').toBeLessThan(titleAt.y + titleAt.height)
  for (const width of [390, 360, 320])
    for (const text of ['1', '1.3']) {
      await page.setViewportSize({ width, height: 844 })
      await page.evaluate((t) => document.documentElement.style.setProperty('--text-asked', t), text)
      const at = `${width}px, text ${text}`
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: at }).toBe(0)
      const [, button] = await boxes()
      expect(button.x + button.width, at).toBeLessThanOrEqual(width - 15)
    }
  // At the largest text on the narrowest, the add is under the title and still at the right.
  const [under, button] = await boxes()
  expect(button.y).toBeGreaterThanOrEqual(under.y + under.height)
  expect(button.x + button.width).toBeGreaterThan(320 - 20)
})
