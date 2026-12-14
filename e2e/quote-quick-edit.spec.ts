import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { showEveryLine } from './client-shows.ts'

/**
 * A quote line's everyday numbers changed on its row (Colly, 18 November 2026): how many, days, price and discount, with
 * the pencil for the rest and no words under the name; and each department's subtotal at the end of its group.
 */

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `quick-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `quick-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

async function ready(page: Page, hash: string) {
  await page.goto(`/${hash}`)
  await expect(page.locator('.conn')).toHaveText('Up to date')
}

/** Every column but the name starts and ends at the same place on every line, whatever the line is called; the total and the pencil sit at the right. */
async function expectColumnsAligned(page: Page) {
  const cols = await page.locator('.quote-line-shut.quick').evaluateAll((rows) =>
    rows.map((row) => {
      const r = row.getBoundingClientRect()
      const boxes = [...row.querySelectorAll('.quick-fields > *')].map((e) => {
        const b = e.getBoundingClientRect()
        return [Math.round(b.left - r.left), Math.round(b.width)]
      })
      const amount = row.querySelector('.amount')!.getBoundingClientRect()
      const pencil = row.querySelector('.opener')!.getBoundingClientRect()
      return { boxes, amountRight: Math.round(r.right - amount.right), pencilRight: Math.round(r.right - pencil.right), amountAlign: getComputedStyle(row.querySelector('.amount')!).textAlign }
    }),
  )
  expect(cols.length).toBeGreaterThan(1)
  for (const c of cols) {
    expect(c.boxes).toEqual(cols[0]!.boxes)
    expect(c.amountRight).toBe(cols[0]!.amountRight)
    expect(c.amountAlign).toBe('right')
    expect(c.pencilRight).toBeLessThanOrEqual(8)
  }
}

/** Every line's pencil, words lines too, in one column with the departments' grips, at the grip's size (Colly, 18 November 2026). */
async function expectIconsInOneColumn(page: Page) {
  const icons = await page.locator('.quote-grip, .quote-line-shut .opener').evaluateAll((els) =>
    els.map((e) => {
      const b = e.getBoundingClientRect()
      // A words line's pencil is the svg itself, its 44px box drawn by its padding; a button's is the svg in it.
      const svg = (e instanceof SVGElement ? e : e.querySelector('svg'))!
      const i = svg.getBoundingClientRect()
      const pad = parseFloat(getComputedStyle(svg).paddingLeft) + parseFloat(getComputedStyle(svg).paddingRight)
      return { grip: e.classList.contains('quote-grip'), mid: Math.round(b.left + b.width / 2), box: Math.round(b.width), icon: Math.round(i.width - pad), iconMid: Math.round(i.left + i.width / 2) }
    }),
  )
  const grip = icons.find((i) => i.grip)!
  expect(icons.filter((i) => !i.grip).length).toBeGreaterThan(3)
  for (const i of icons) {
    expect(Math.abs(i.mid - grip.mid)).toBeLessThanOrEqual(1)
    expect(Math.abs(i.iconMid - grip.iconMid)).toBeLessThanOrEqual(1)
    expect(i.box).toBe(grip.box)
    expect(i.icon).toBe(grip.icon)
  }
}

/** How far the middle of what a line comes to (its first line, not its notes) is from the middle of the line's name. */
async function totalOffName(page: Page) {
  return page.locator('.quote-line-shut.quick').first().evaluate((row) => {
    const mid = (r: DOMRect) => r.top + r.height / 2
    const amount = row.querySelector('.amount')!
    const range = document.createRange()
    range.selectNodeContents(amount.firstChild!)
    const name = row.querySelector('.what')!
    const nameRange = document.createRange()
    nameRange.selectNodeContents(name)
    const pencil = row.querySelector('.opener')!.getBoundingClientRect()
    const nameLine = nameRange.getClientRects()[0]!
    return { total: Math.abs(mid(range.getBoundingClientRect()) - mid(nameLine)), pencil: Math.abs(mid(pencil) - mid(nameLine)) }
  })
}

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const line = (id: string, what: string, group: string, qty: number, cents: number, per: 'day' | 'once' = 'day') => ({ id, kind: 'other', what, ref: null, group, qty, days: 1, unitCents: cents, vat: '23', per })

/** With words, a words line in a department of its own: a line with a pencil and no numbers. */
async function setUp(request: APIRequestContext, words = false) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
  await push(request, id, [
    ['project.create', { id: `job-${id}`, name: `Quick ${id}`, clientId: null, venueId: null, status: 'enquiry', notes: '' }],
    ['phase.add', { id: `ph-${id}`, projectId: `job-${id}`, name: 'Show', start: day(30), end: day(30), venueId: null, notes: '' }],
    [
      'quote.save',
      {
        id: `q-${id}`,
        projectId: `job-${id}`,
        lines: [{ ...line(`a-${id}`, 'D&B D20 Amplifier', 'Audio', 2, 6_000), costCents: 2_000 }, line(`b-${id}`, 'Shure SM58', 'Audio', 4, 1_000), line(`c-${id}`, 'Delivery', 'Transport', 1, 15_000, 'once'), ...(words ? [{ ...line(`d-${id}`, 'Parking on the street', 'Notes', 1, 0, 'once'), words: true }] : [])],
        discountPct: 0,
        notes: '',
      },
    ],
  ])
  return id
}

for (const width of [320, 390]) {
  test(`on a ${width}px phone the numbers change on the row, the row fits, and each department ends with its subtotal`, async ({ browser, request }) => {
    const id = await setUp(request, true)
    const page = await (await browser.newContext({ viewport: { width, height: 844 } })).newPage()
    await ready(page, `#jobs/job-${id}/quote`)
    const draft = page.getByRole('form', { name: 'Version 1, a draft' })
    const audio = draft.getByRole('group', { name: 'Audio' })

    // No words under the name: the boxes say it.
    await expect(draft.getByText('2 × €60.00 a day × 1 day')).toHaveCount(0)
    await expect(audio.locator('.group-total')).toHaveText(/^Audio subtotal.*€160\.00$/)
    // The × comes before how many, as the € does before the price (Colly, 18 November 2026).
    for (const qty of await draft.getByLabel(/^Line \d+: how many$/).all()) {
      const times = (await qty.locator('xpath=../span[@class="unit"]').boundingBox())!
      expect(times.x).toBeLessThan((await qty.boundingBox())!.x)
    }
    // What it comes to sits on the name's line, and the pencil on that line too; no "makes" on the row (Colly, 18 November 2026).
    await expect(audio.locator('.quote-line-shut').first()).not.toContainText('makes')
    const off = await totalOffName(page)
    expect(off.total).toBeLessThan(2)
    expect(off.pencil).toBeLessThan(2)
    await expect(draft.getByRole('group', { name: 'Transport' }).locator('.group-total')).toHaveText(/Transport subtotal\s*€150\.00/)

    // Changed in place, without opening the line.
    await draft.getByLabel('Line 1: how many').fill('3')
    await draft.getByLabel('Line 1: days charged').fill('2')
    await draft.getByLabel('Line 1: discount, %').fill('10')
    await expect(audio.locator('.quote-line-shut').first().locator('.amount')).toHaveText('€324.00')
    await expect(audio.locator('.group-total')).toHaveText(/€364\.00/)
    // A once line has no days to change.
    await expect(draft.getByLabel(/^Line 3: days/)).toHaveCount(0)
    await expect(draft.getByLabel('Line 3: price, once')).toHaveValue('150')

    // The pencil still opens the line for the rest.
    await draft.getByRole('button', { name: 'Line 2: Shure SM58, change it' }).click()
    await expect(draft.getByLabel('Line 2: charged')).toBeVisible()
    await draft.getByRole('button', { name: 'Done', exact: true }).click()

    // A bad number shows once the line is left, beside the row.
    await draft.getByLabel('Line 2: how many').fill('0')
    await draft.getByLabel('Line 2: price, a day').focus()
    await page.locator('body').click({ position: { x: 5, y: 5 } })
    await expect(draft.getByLabel('Line 2: how many')).toHaveAttribute('aria-invalid', 'true')

    // The biggest numbers each box is for, 3 digits, 3, 5 and 3, fit without clipping.
    await draft.getByLabel('Line 2: how many').fill('999')
    await draft.getByLabel('Line 2: days charged').fill('365')
    await draft.getByLabel('Line 2: price, a day').fill('12345')
    await draft.getByLabel('Line 2: discount, %').fill('100')
    await expectColumnsAligned(page)
    await expectIconsInOneColumn(page)
    await draft.locator(".quote-main").screenshot({ path: `test-results/quick-edit-${width}-before.png` })
    // Nothing runs off the side, and no number box clips its number.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const clipped = await page.$$eval('.quick-fields input', (els) => els.filter((e) => (e as HTMLInputElement).scrollWidth > (e as HTMLInputElement).clientWidth + 1).map((e) => `${e.getAttribute('aria-label')} ${(e as HTMLInputElement).scrollWidth}>${(e as HTMLInputElement).clientWidth}`))
    expect(clipped).toEqual([])

    await draft.getByLabel('Line 2: how many').fill('4')
    await page.locator('body').click({ position: { x: 5, y: 5 } })
    await audio.scrollIntoViewIfNeeded()
    await page.screenshot({ path: `test-results/quick-edit-${width}.png`, fullPage: true })
  })
}

test('on a desk a line is one row, and every column but the name lines up down the list', async ({ browser, request }) => {
  const id = await setUp(request, true)
  for (const width of [1280, 1100]) {
    const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage()
    await ready(page, `#jobs/job-${id}/quote`)
    const draft = page.getByRole('form', { name: 'Version 1, a draft' })
    const row = draft.locator('.quote-line-shut.quick').first()
    const box = async (s: string) => (await row.locator(s).first().boundingBox())!
    // One row at 1280: the name, then the four boxes, what it comes to and the pencil, all on the name's line.
    await draft.locator('.quote-main').screenshot({ path: `test-results/quick-edit-desk-${width}.png` })
    if (width === 1280) {
      const name = await box('.what')
      for (const s of ['.unit-box', '.amount', '.opener']) {
        const b = await box(s)
        expect(Math.abs(b.y + b.height / 2 - (name.y + name.height / 2))).toBeLessThan(3)
        expect(b.x).toBeGreaterThan(name.x)
      }
    }
    await expectColumnsAligned(page)
    await expectIconsInOneColumn(page)
    // The department's subtotal sits under what each line comes to.
    const sub = (await draft.locator('.group-total b').first().boundingBox())!
    const amount = await box('.amount')
    expect(Math.abs(sub.x + sub.width - (amount.x + amount.width))).toBeLessThan(2)
    if (width === 1280) {
      // Discounting every line of a department is on its subtotal line, under the lines it changes (Colly, 18 November 2026).
      const audio = draft.getByRole('group', { name: 'Audio' })
      await expect(audio.locator('.group-head').getByRole('button', { name: 'Discount every line…' })).toHaveCount(0)
      const total = audio.locator('.group-total')
      const every = total.getByRole('button', { name: 'Discount every line…' })
      const t = (await total.boundingBox())!
      const e = (await every.boundingBox())!
      expect(Math.abs(e.y + e.height / 2 - (t.y + t.height / 2))).toBeLessThan(3)
      await every.click()
      await audio.getByLabel('Discount on every Audio line, %').fill('10')
      await audio.getByRole('button', { name: 'Apply' }).click()
      await expect(total).toHaveText(/Audio subtotal.*€144\.00/)
      await expect(draft.getByLabel('Line 1: discount, %')).toHaveValue('10')
      // A department of one line has nothing to discount every line of.
      await expect(draft.getByRole('group', { name: 'Transport' }).getByRole('button', { name: 'Discount every line…' })).toHaveCount(0)
      await expect(draft.locator('.save-state')).toHaveText('Saved')
    }
    await page.close()
  }
})

test('a department is dragged into place by the grip at the right of its head, or moved with the keys', async ({ browser, request }) => {
  const id = await setUp(request)
  for (const width of [390, 1280]) {
    const page = await (await browser.newContext({ viewport: { width, height: 844 } })).newPage()
    await ready(page, `#jobs/job-${id}/quote`)
    const draft = page.getByRole('form', { name: 'Version 1, a draft' })
    const order = () => draft.locator('.quote-group-item .group-head h3').allTextContents()
    await expect.poll(order).toEqual(['Audio', 'Transport'])
    // No Up and Down links any more; the grip sits at the right of the head, in line with its name.
    await expect(draft.getByRole('button', { name: 'Move Audio up' })).toHaveCount(0)
    const audioHead = draft.getByRole('group', { name: 'Audio' }).locator('.group-head')
    const grip = draft.getByRole('button', { name: 'Move Audio', exact: true })
    const g = (await grip.boundingBox())!
    const h = (await audioHead.locator('h3').boundingBox())!
    const head = (await audioHead.boundingBox())!
    expect(Math.abs(g.y + g.height / 2 - (h.y + h.height / 2))).toBeLessThan(3)
    expect(Math.abs(g.x + g.width - (head.x + head.width))).toBeLessThan(10)
    await audioHead.screenshot({ path: `test-results/quote-grip-${width}.png` })

    if (width === 1280) {
      // Dragged by the grip: Transport above Audio.
      const t = (await draft.getByRole('button', { name: 'Move Transport', exact: true }).boundingBox())!
      await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2)
      await page.mouse.down()
      await page.mouse.move(t.x + t.width / 2, h.y - 10, { steps: 10 })
      await page.mouse.up()
      await expect.poll(order).toEqual(['Transport', 'Audio'])
    } else {
      // Pressed, then the arrow and Space: Audio below Transport.
      await grip.click()
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Space')
      await expect.poll(order).toEqual(['Transport', 'Audio'])
      await expect(draft.locator('[aria-live="polite"].sr-only')).toContainText('Audio put down, 2 of 2')
      // Back, for the desk's turn.
      await draft.getByRole('button', { name: 'Move Audio', exact: true }).click()
      await page.keyboard.press('ArrowUp')
      await page.keyboard.press('Space')
      await expect.poll(order).toEqual(['Audio', 'Transport'])
    }
    await expect(draft.locator('.save-state')).toHaveText('Saved')
    await page.close()
  }
})

test('a change typed just before the app is put away is kept', async ({ browser, request }) => {
  // Proves: the draft saves itself 1.2 seconds after the last key, and a phone's app put in the background inside that
  // time lost what was typed (audit of 3 December 2026, R9). Going to the background now saves what is waiting.
  const id = await setUp(request)
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await ready(page, `#jobs/job-${id}/quote`)
  const qty = (p: Page) => p.getByRole('form', { name: 'Version 1, a draft' }).getByLabel('Line 1: how many')
  await expect(qty(page)).toHaveValue('2')
  await qty(page).fill('7')
  // The app goes to the background (the last a page is sure to hear), and the page is closed before the 1.2 seconds are up.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForTimeout(300)
  await page.close()

  const again = await context.newPage()
  await ready(again, `#jobs/job-${id}/quote`)
  await expect(qty(again)).toHaveValue('7')
})

/** Each department's subtotal in the quote as the client gets it: its amount at the right, under the lines' amounts, and its name on one line. */
async function expectSubtotalsUnderAmounts(table: Locator) {
  await expect(table.locator('tr.group-total')).toHaveCount(2)
  const rows = await table.locator('tbody tr:not(.group, .words)').evaluateAll((trs) =>
    trs.map((tr) => {
      const cells = [...tr.children].filter((c) => getComputedStyle(c).display !== 'none')
      const name = document.createRange()
      name.selectNodeContents(tr.firstElementChild!.firstChild!)
      return { total: tr.classList.contains('group-total'), right: Math.round(cells.at(-1)!.getBoundingClientRect().right), nameLines: name.getClientRects().length }
    }),
  )
  const amounts = rows.filter((r) => !r.total).map((r) => r.right)
  const totals = rows.filter((r) => r.total)
  for (const t of totals) {
    expect(t.right).toBe(amounts[0])
    expect(t.nameLines).toBe(1)
  }
}

// The Client side on a phone and a desk (ADR 0262), at 1.3x text too (ADR 0242); a sent version on a phone and on a desk (Colly, 9 December 2026).
for (const [width, text, sent] of [[320, 1, false], [390, 1, false], [390, 1.3, false], [390, 1, true], [1280, 1, false], [1280, 1, true]] as const) {
  test(`${sent ? 'a sent version' : 'the Client side'} at ${width}px, text at ${text}x: each subtotal sits under the amounts`, async ({ browser, request }) => {
    const id = await setUp(request)
    if (sent) await push(request, `${id}-sent`, [['quote.sent', { id: `q-${id}`, on: day(0) }]])
    const page = await (await browser.newContext({ viewport: { width, height: 844 } })).newPage()
    await ready(page, `#jobs/job-${id}/quote`)
    if (text !== 1) await page.evaluate((t) => (document.documentElement.style.fontSize = `${t * 100}%`), text)
    let table: Locator
    if (sent) table = page.locator('.quote-lines').first()
    else {
      const draft = page.getByRole('form', { name: 'Version 1, a draft' })
      await expect(draft.getByLabel('Line 1: how many')).toBeVisible()
      // A phone's round button at the foot, a desk's switch in the strip (ADR 0262).
      await page.getByRole('button', { name: width < 640 ? 'Client: send the quote and its PDF' : 'Client', exact: true }).click()
      await showEveryLine(draft)
      table = draft.getByRole('group', { name: 'The quote as the client gets it' }).locator('.quote-lines')
    }
    await expectSubtotalsUnderAmounts(table)
    if (process.env.SHOTS) await table.screenshot({ path: `${process.env.SHOTS}/${sent ? 'sent' : 'client'}-${width}-${text}.png` })
    await page.close()
  })
}
