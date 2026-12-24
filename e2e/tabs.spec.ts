import { expect, test, type Browser } from '@playwright/test'

/**
 * The tab bar's spacing on a phone, measured from its drawn pixels: what the eye centres is the picture's strokes and the word's
 * capitals, and a line of type carries empty room of its own above and below them that a layout box counts in.
 */

/** Each tab's air, in CSS pixels: above its picture, between picture and word, and below the word's baseline. */
async function measure(browser: Browser, theme: 'dark' | 'light', floating: boolean, asked: number) {
  // More contrast asked for, so the bar is solid and only the picture and the word differ from what is behind them.
  const context = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, contrast: 'more' })
  const page = await context.newPage()
  await page.addInitScript(
    ([t, f]) => {
      localStorage.setItem('sh.theme', t as string)
      if (f) Object.defineProperty(navigator, 'standalone', { value: true })
    },
    [theme, floating] as const
  )
  await page.goto('/#home')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.evaluate(async (a) => {
    document.documentElement.style.setProperty('--text-asked', String(a))
    await document.fonts.ready
  }, asked)
  const boxes = await page.locator('.tabs > a').evaluateAll((all) =>
    all.map((a) => {
      const r = a.getBoundingClientRect()
      const icon = a.querySelector('.area-icon')!.getBoundingClientRect()
      return { name: a.querySelector('.tab-word')!.textContent!, x: r.x, y: r.y, width: r.width, height: r.height, icon: [icon.width, icon.height] }
    })
  )
  const shot = await page.screenshot({ animations: 'disabled' })
  await test.info().attach(`tabs ${theme} ${floating ? 'floating' : 'docked'} ${asked}`, { body: shot, contentType: 'image/png' })
  const rows = await page.evaluate(
    async ([src, tabs]) => {
      const img = new Image()
      img.src = `data:image/png;base64,${src}`
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const pen = canvas.getContext('2d')!
      pen.drawImage(img, 0, 0)
      return tabs.map((t) => {
        // Clear of the pill's round ends at the sides, and of its corners above and below.
        const half = Math.floor(t.width / 2) - 14
        const corner = 14
        const y0 = Math.round(t.y * 3)
        const h = Math.round(t.height * 3)
        const w = half * 6
        const px = pen.getImageData(Math.round((t.x + t.width / 2 - half) * 3), y0, w, h).data
        // What is behind: the tab's middle just above its bottom edge, where nothing is drawn.
        const at = ((h - corner) * w + w / 2) * 4
        const back = [px[at], px[at + 1], px[at + 2]] as number[]
        const inked: number[] = []
        for (let y = corner; y < h - corner; y++) {
          for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4
            if (Math.abs(px[i]! - back[0]!) + Math.abs(px[i + 1]! - back[1]!) + Math.abs(px[i + 2]! - back[2]!) > 150) {
              inked.push(y)
              break
            }
          }
        }
        // The word is the last run of rows; the picture is everything above it.
        let start = inked.length - 1
        while (start > 0 && inked[start]! - inked[start - 1]! < 5) start--
        return { above: inked[0]! / 3, between: (inked[start]! - inked[start - 1]!) / 3, below: (h - 1 - inked.at(-1)!) / 3 }
      })
    },
    [shot.toString('base64'), boxes] as const
  )
  await context.close()
  return boxes.map((b, i) => ({ name: b.name, height: b.height, icon: b.icon, ...rows[i]! }))
}

for (const floating of [true, false]) {
  for (const asked of [1, 1.3]) {
    test(`the ${floating ? 'floating' : 'docked'} tabs have the same air above and below${asked > 1 ? ', with larger text' : ''}`, async ({ browser }) => {
      for (const theme of ['dark', 'light'] as const) {
        const tabs = await measure(browser, theme, floating, asked)
        expect(tabs).toHaveLength(5)
        for (const t of tabs) {
          const where = `${t.name}, ${theme}: ${JSON.stringify(t)}`
          // The strokes and the capitals, as the eye reads them. Menu's three lines are a shorter picture in the same box.
          if (t.name !== 'Menu') expect.soft(Math.abs(t.above - t.below), where).toBeLessThanOrEqual(asked > 1 ? 3.1 : 1.5)
          expect.soft(t.below, where).toBeCloseTo(tabs[0]!.below, 0)
          expect.soft(Math.min(t.above, t.below), where).toBeGreaterThan(4)
          expect.soft(t.icon, where).toEqual([24, 24])
          expect.soft(t.height, where).toBe(tabs[0]!.height)
        }
      }
    })
  }
}
