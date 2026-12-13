import { expect, test } from '@playwright/test'

/**
 * Home's three views keep still (Colly, 13 December 2026): the title and the Views row sit in the same place on Overview,
 * To do and Plan the work, on a phone and on a desk, so moving between them doesn't shift the screen under a thumb.
 */

for (const [name, viewport] of [
  ['a phone', { width: 390, height: 844 }],
  ['a desk', { width: 1280, height: 800 }],
] as const)
  test(`the title and the Views row are in one place on all three of Home's views, on ${name}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport })
    const page = await context.newPage()
    const places: { title: number; views: number | null }[] = []
    for (const at of ['#home', '#home/todo', '#home/plan']) {
      await page.goto(`/${at}`)
      await expect(page.locator('.conn')).toHaveText('Up to date')
      await expect(page.locator('h1.page-title, h1.area-title')).toBeVisible()
      places.push(
        await page.evaluate(() => {
          const top = (el: Element | null) => (el ? Math.round(el.getBoundingClientRect().top) : null)
          // On a desk the views are in the sidebar, which never moves; on a phone they're the first row under the title.
          return { title: top(document.querySelector('h1'))!, views: top(document.querySelector('.views-part .views:has(a[href="#home/plan"])')) }
        }),
      )
    }
    if (viewport.width < 640) expect(places[0]!.views).not.toBeNull()
    expect(places[1]).toEqual(places[0])
    expect(places[2]).toEqual(places[0])
    await context.close()
  })
