import { expect, test, type Browser, type Page } from '@playwright/test'

/**
 * The bars' glass (web/src/glass.css): the header and the tabs let the page through, blurred, and their words stay readable over
 * the worst that can pass under them. Measured from a picture of the screen, because what a blur and a filter leave behind a word
 * can't be read from the styles.
 */

const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36'

/** The app on a phone, in a theme; `floating` as on an iPhone's Home Screen. */
async function phone(browser: Browser, theme: 'dark' | 'light', { floating = false, userAgent }: { floating?: boolean; userAgent?: string } = {}) {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, ...(userAgent ? { userAgent } : {}) })).newPage()
  await page.addInitScript(
    ([t, f]) => {
      localStorage.setItem('sh.theme', t as string)
      if (f) Object.defineProperty(navigator, 'standalone', { value: true })
    },
    [theme, floating] as const
  )
  await page.goto('/#stock/labels')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  return page
}

/** Lays one flat colour over the whole page, under the bars, and scrolls, so the bars are over nothing else. */
async function pageOf(page: Page, colour: string) {
  await page.evaluate((c) => {
    const block = document.querySelector<HTMLElement>('#block') ?? document.querySelector('.app')!.appendChild(document.createElement('div'))
    block.id = 'block'
    block.style.cssText = `position:absolute;inset:0 0 auto;height:4000px;z-index:3;background:${c}`
    scrollTo(0, 300)
  }, colour)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(200)
}

/** The colour at a point of the screen as it is drawn. Read from a picture of the whole screen, which is kept with the test's results. */
async function colourAt(page: Page, x: number, y: number): Promise<[number, number, number]> {
  const shot = await page.screenshot({ animations: 'allow' })
  await test.info().attach('screen', { body: shot, contentType: 'image/png' })
  const png = shot.toString('base64')
  const blank = await page.context().newPage()
  const rgb = await blank.evaluate(
    async ([src, px, py]) => {
      const img = new Image()
      img.src = src as string
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const pen = canvas.getContext('2d')!
      pen.drawImage(img, 0, 0)
      return [...pen.getImageData(px as number, py as number, 1, 1).data].slice(0, 3)
    },
    [`data:image/png;base64,${png}`, Math.round(x), Math.round(y)] as const
  )
  await blank.close()
  return rgb as [number, number, number]
}

const light = (rgb: readonly number[]) => {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: readonly number[], b: readonly number[]) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05)

for (const theme of ['dark', 'light'] as const) {
  for (const floating of [false, true]) {
    test(`the header and ${floating ? 'the floating' : 'the docked'} tabs show the page through, and stay readable over anything, ${theme}`, async ({ browser }) => {
      const page = await phone(browser, theme, { floating })
      const tab = (await page.locator('.foot .tabs > a').nth(1).boundingBox())!
      const ink = (at: string) => page.locator(at).first().evaluate((el) => getComputedStyle(el).color.match(/\d+/g)!.slice(0, 3).map(Number))
      const inks = { head: await ink('.top .where'), tabs: await ink('.foot .tabs > a:not([aria-current])') }
      const seen: Record<string, number[][]> = { head: [], tabs: [] }
      for (const colour of ['#fff', '#000']) {
        await pageOf(page, colour)
        // Beside the words, not on them: just before the header's first button, and inside a tab's edge.
        const at = (await page.locator('.top .state button').first().boundingBox())!
        seen.head!.push(await colourAt(page, at.x - 4, at.y + at.height / 2))
        seen.tabs!.push(await colourAt(page, tab.x + 6, tab.y + tab.height / 2))
      }
      for (const bar of ['head', 'tabs'] as const) {
        const [overWhite, overBlack] = seen[bar] as [number[], number[]]
        // Proves: what is under the bar shows. A solid bar is the same over both.
        expect.soft(overWhite[1]! - overBlack[1]!, `${bar} shows what's under it`).toBeGreaterThan(20)
        // Proves: a white photo or a black one under the bar never takes its quiet words below 4.5:1.
        for (const under of [overWhite, overBlack]) expect.soft(contrast(inks[bar], under), `${bar} over ${under}`).toBeGreaterThanOrEqual(4.5)
      }
      await page.context().close()
    })
  }
}

test('the bars are solid on Android, and where the person asks for more contrast', async ({ browser }) => {
  const android = await phone(browser, 'dark', { userAgent: ANDROID })
  const plain = await phone(browser, 'dark')
  await plain.emulateMedia({ contrast: 'more' })
  for (const page of [android, plain]) {
    await expect(page.locator('html')).not.toHaveAttribute('data-glass')
    const over: number[][] = []
    for (const colour of ['#fff', '#000']) {
      await pageOf(page, colour)
      // Inside the column, at the bar's top edge.
      over.push(await colourAt(page, 40, 3))
    }
    expect(over[0]).toEqual(over[1])
  }
  // Asked back again, the glass comes back without a reload.
  await plain.emulateMedia({ contrast: 'no-preference' })
  await expect(plain.locator('html')).toHaveAttribute('data-glass', '')
})
