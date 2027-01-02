import { expect, type Page } from './test.js'

/**
 * A page the server draws follows the phone's larger text (ADR 0242; audit of 1 January 2027, finding 35): it asks the
 * phone for its text size, every piece of text on it grows with that up to 1.3 times, and at the largest it still keeps
 * inside the screen's width. Checks the page that is open, and leaves it at the standard size.
 */
export async function keepsAtLargerText(page: Page, what: string) {
  await expect(page.locator('meta[name="text-scale"]'), `${what}: asks the phone for its text size`).toHaveAttribute('content', 'scale')
  // What the page's own script sets on an iPhone, at the standard size and at the largest it follows.
  const fixed = await page.evaluate(() => {
    // The page's own words. A drawing's labels are part of the drawing, and grow with its box.
    const words = () =>
      [...document.querySelectorAll<HTMLElement>('main *')].filter(
        (el) => !el.closest('svg') && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()) && el.getClientRects().length > 0,
      )
    const sizes = (scale: string) => {
      document.documentElement.style.setProperty('--text-asked', scale)
      return words().map((el) => parseFloat(getComputedStyle(el).fontSize))
    }
    const small = sizes('1')
    const large = sizes('1.3')
    return words().flatMap((el, i) =>
      large[i]! > small[i]! * 1.25 ? [] : [`${el.tagName.toLowerCase()}.${el.className}: ${small[i]} to ${large[i]} "${el.textContent?.trim().slice(0, 30)}"`],
    )
  })
  expect(fixed, `${what}: text left at a fixed size`).toEqual([])
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    `${what}: keeps inside the phone at the largest text`,
  ).toBeLessThanOrEqual(0)
  await page.evaluate(() => document.documentElement.style.removeProperty('--text-asked'))
}
