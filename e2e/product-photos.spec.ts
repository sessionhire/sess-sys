import { expect, test, type Page } from './test.js'

/**
 * A product's several photos (ADR 0233): added together from its page, in a
 * row across the top of Details that scrolls sideways when there are more
 * than fit, the cover first and marked; another made the cover from the
 * photo opened whole, and one taken off. The page itself never scrolls
 * sideways. Every name here is this run's own.
 */

const id = Math.random().toString(36).slice(2, 8)
const phoneSize = { width: 390, height: 844 }
const deskSize = { width: 1280, height: 900 }
const shot = (name: string) => (process.env.SHOTS ? { path: `${process.env.SHOTS}/${name}.png` } : undefined)

/** Photos of different shapes, drawn in the page, as a phone's picker would hand them over. */
async function photos(page: Page, shapes: [number, number, string][]) {
  const made = await page.evaluate((shapes) => {
    return shapes.map(([w, h, colour], i) => {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const g = c.getContext('2d')!
      const grad = g.createLinearGradient(0, 0, w, h)
      grad.addColorStop(0, colour)
      grad.addColorStop(1, '#222')
      g.fillStyle = grad
      g.fillRect(0, 0, w, h)
      g.fillStyle = '#fff'
      g.font = `${Math.round(h / 5)}px sans-serif`
      g.fillText(`Photo ${i + 1}`, w / 10, h / 2)
      return c.toDataURL('image/png').split(',')[1]!
    })
  }, shapes)
  return made.map((b64, i) => ({ name: `IMG_${2040 + i}.png`, mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') }))
}

test('a product holds several photos in a row across its Details, and any of them can be the cover', async ({ browser }) => {
  const name = `D&B D20 Amplifier ${id}`
  const context = await browser.newContext({ viewport: phoneSize })
  const res = await context.request.post('/api/sync/push', {
    data: {
      clientId: `photos-${id}`,
      mutations: [
        {
          id: `m-${id}`,
          name: 'model.create',
          args: { id: `d20-${id}`, name, department: 'audio', category: 'Amps', tracking: 'serialised', isCase: false, valueCents: null, notes: '' },
          createdAt: new Date().toISOString(),
        },
      ],
    },
  })
  expect((await res.json()).results[0].status).toBe('applied')

  const page = await context.newPage()
  await page.goto(`/#stock/product/d20-${id}`)
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  const row = page.getByRole('list', { name: `Photos of ${name}` })
  await expect(row.getByRole('listitem')).toHaveCount(1)

  // Four at once from the phone's photos: the first is the cover.
  const files = await photos(page, [
    [800, 600, '#c0392b'],
    [600, 800, '#2980b9'],
    [1280, 320, '#27ae60'],
    [800, 800, '#8e44ad'],
  ])
  await row.getByText('Add photos').locator('input[type=file]').setInputFiles(files)
  await expect(row.getByRole('button', { name: /^Open photo/ })).toHaveCount(4)
  const cover = row.getByRole('button', { name: 'Open photo 1 of 4, the cover' })
  await expect(cover.locator('img')).toHaveAttribute('src', new RegExp(`/api/models/d20-${id}/photo\\?v=`))
  await expect(row.locator('.cover-tag')).toHaveCount(1)
  const coverAt = await cover.locator('img').getAttribute('src')

  // More than the phone's width: the row scrolls sideways and the page doesn't.
  expect(await row.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  expect(await row.evaluate((el) => getComputedStyle(el).overflowY)).toBe('hidden')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phoneSize.width)
  await row.evaluate((el) => el.scrollTo({ left: 0 }))
  await page.locator('.product-photo').screenshot(shot('product-photos-phone'))

  // The third opened whole, and made the cover: it moves to the front, the first goes back among the others.
  await row.getByRole('button', { name: 'Open photo 3 of 4' }).click()
  const viewer = page.getByRole('dialog')
  await expect(viewer).toContainText('3 of 4')
  await page.waitForTimeout(400)
  await page.screenshot(shot('product-photo-open-phone'))
  await viewer.getByRole('button', { name: 'Make it the cover' }).click()
  await expect(viewer).toContainText('1 of 4 · Cover')
  await expect(viewer.getByRole('button', { name: 'Make it the cover' })).toHaveCount(0)
  await viewer.getByRole('button', { name: 'Close' }).click()
  await expect(cover.locator('img')).not.toHaveAttribute('src', coverAt!)
  await expect(row.getByRole('button', { name: 'Open photo 2 of 4' }).locator('img')).toHaveAttribute('src', new RegExp(`/api/models/d20-${id}/photos/`))
  const now = (await cover.locator('img').getAttribute('src'))!

  // One taken off, after a question.
  await row.getByRole('button', { name: 'Open photo 4 of 4' }).click()
  // Drawn as the loss it is, as taking a person's photo off is (ADR 0239, 0381).
  await expect(viewer.getByRole('button', { name: 'Take photo off' })).toHaveClass(/\bdanger\b/)
  await viewer.getByRole('button', { name: 'Take photo off' }).click()
  await viewer.getByRole('button', { name: 'Take it off' }).click()
  await expect(row.getByRole('button', { name: /^Open photo/ })).toHaveCount(3)
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(row.getByRole('button', { name: 'Open photo 1 of 3, the cover' }).locator('img')).toHaveAttribute('src', now)

  // At a desk, the same row.
  // The desk's layout draws the page afresh, so the row is found again once it's there.
  await page.setViewportSize(deskSize)
  await expect(row.getByRole('button', { name: /^Open photo/ })).toHaveCount(3)
  if (process.env.SHOTS) {
    await row.evaluate((el) => el.scrollTo({ left: 0 }))
    await page.locator('.product-photo').screenshot(shot('product-photos-desk'))
  }
  await context.close()
})
