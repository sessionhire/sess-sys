import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * More: the rest of what can be done to a record, behind one button (audit of 3 December 2026, U4; ADR 0239).
 * What is done to a product once in its life, and what loses it, is one press further than Change details, under a
 * button that says More, as a menu with the design system's keys: Enter, Space or Down open it on the first item, Up on
 * the last; Up and Down move, wrapping; Home and End; a letter jumps; Escape closes and returns to the button; a press
 * outside closes it. A loss is in the bad tone, and last. On a phone it stays inside the screen.
 */

const tag = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`

async function push(request: APIRequestContext, mutations: { name: string; args: unknown }[]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `e2e-${tag()}`, mutations: mutations.map((m) => ({ id: `m-${tag()}-${tag()}`, createdAt: new Date().toISOString(), ...m })) },
  })
  for (const r of (await res.json()).results) expect(r.status, JSON.stringify(r)).toBe('applied')
}
const product = (id: string, name: string) => ({
  name: 'model.create',
  args: { id, name, department: 'audio', category: 'DJ', tracking: 'bulk', isCase: false, valueCents: null, notes: '' },
})

test('More opens a menu of the rare presses, worked by the keys, with a loss last and in the bad tone', async ({ browser }) => {
  const id = tag()
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  await page.goto('/#stock')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await push(page.request, [product(`a-${id}`, `Menu Mixer ${id}`), product(`b-${id}`, `Menu Mixer Two ${id}`)])
  await page.goto(`/#stock/product/a-${id}/details`)
  const details = page.getByRole('region', { name: 'Details', exact: true })
  const more = details.getByRole('button', { name: 'More', exact: true })
  const menu = details.getByRole('menu')

  // The everyday press stays in the row; the rare ones aren't on the page until More is pressed.
  await expect(details.getByRole('button', { name: 'Change details' })).toBeVisible()
  await expect(details.getByRole('button', { name: 'Combine with…' })).toHaveCount(0)
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await expect(menu).toHaveCount(0)

  // Enter opens it on the first item; Down and Up move and wrap; End and Home; a letter jumps.
  await more.focus()
  await page.keyboard.press('Enter')
  await expect(more).toHaveAttribute('aria-expanded', 'true')
  const items = menu.getByRole('menuitem')
  await expect(items).toHaveText(['Another colour…', 'Combine with…', 'Remove product'])
  await expect(items.nth(0)).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(items.nth(1)).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(items.nth(2)).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(items.nth(0)).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(items.nth(2)).toBeFocused()
  await page.keyboard.press('Home')
  await expect(items.nth(0)).toBeFocused()
  await page.keyboard.press('End')
  await expect(items.nth(2)).toBeFocused()
  await page.keyboard.press('c')
  await expect(items.nth(1)).toBeFocused()

  // The loss is in the bad tone, never the brand's red; the other is in the ink.
  const tone = (name: string) => page.evaluate((name) => {
    const probe = document.body.appendChild(document.createElement('i'))
    probe.style.color = `var(${name})`
    const drawn = getComputedStyle(probe).color
    probe.remove()
    return drawn
  }, name)
  await expect(items.nth(2)).toHaveCSS('color', await tone('--bad'))
  await expect(items.nth(1)).toHaveCSS('color', await tone('--ink'))

  // Escape closes it and the button has the focus again; Up opens it on the last; a press outside closes it.
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(more).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(items.nth(2)).toBeFocused()
  await page.locator('h1').click()
  await expect(menu).toHaveCount(0)

  // Choosing does what the button did: the question, in the buttons' place, with the safe answer beside the loss.
  await more.click()
  await items.nth(2).click()
  await expect(menu).toHaveCount(0)
  await expect(details.getByRole('button', { name: 'Remove it' })).toBeVisible()
})

test('on a phone the menu stays inside the screen, and an item’s label is its main press', async ({ browser }) => {
  const id = tag()
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage()
  await page.goto('/#stock')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await push(page.request, [
    { name: 'model.create', args: { id: `m-${id}`, name: `Menu Amp ${id}`, department: 'audio', category: 'Amps', tracking: 'serialised', isCase: false, valueCents: null, notes: '' } },
    { name: 'asset.add', args: { id: `i-${id}`, modelId: `m-${id}`, number: null, serial: '', placeId: null, caseId: null, notes: '', fromCount: false } },
  ])
  await page.goto(`/#stock/item/i-${id}`)
  const details = page.getByRole('region', { name: 'Details', exact: true })

  // Print label leads and is the one filled press; Move and Change details are plain; New label and Retire are under More.
  const row = details.locator('.actions').first().locator(':scope > button, :scope > .more > button')
  await expect(row).toHaveText(['Print label', 'Move', 'Change details', 'More'])
  await expect(details.locator('.actions button.primary')).toHaveText(['Print label'])
  await details.getByRole('button', { name: 'More', exact: true }).click()
  const menu = details.getByRole('menu')
  await expect(menu.getByRole('menuitem')).toHaveText(['New label', 'Retire'])
  const box = (await menu.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(390)

  // With a form open under the row, that form's button is the filled one, not the row's.
  await menu.getByRole('menuitem', { name: 'Retire' }).click()
  await expect(details.locator('.actions').first().locator('button.primary')).toHaveCount(0)
  await expect(details.getByRole('button', { name: /^Retire / })).toBeVisible()
})
