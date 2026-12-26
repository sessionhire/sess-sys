import { expect, type Locator, type Page } from '@playwright/test'

/** A finger drawn over a part, as the phone sends it: Playwright's own touch only taps. From and to are shares of the part's box. */
export async function swipe(page: Page, on: Locator, from: [number, number], to: [number, number]) {
  const b = (await on.boundingBox())!
  const at = (k: number) => [{ x: b.x + b.width * (from[0] + (to[0] - from[0]) * k), y: b.y + b.height * (from[1] + (to[1] - from[1]) * k) }]
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
  for (let i = 1; i <= 10; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 10) })
    await page.waitForTimeout(16)
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}

/** Where a page has come to rest. */
export async function settledAt(page: Page) {
  let last = -1
  await expect
    .poll(async () => {
      const was = last
      last = await page.evaluate(() => scrollY)
      return last === was
    }, { intervals: [150] })
    .toBe(true)
  return last
}
