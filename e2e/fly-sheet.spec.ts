import type { APIRequestContext, Page } from '@playwright/test'
import { expect, test } from './test.js'

/**
 * A job's fly sheet (ADR 0390), end to end on two phones: the office types it in and issues it, crew read and tick it from
 * their call sheet, one of them with no signal, and a changed line comes back to be done again. Uses the made-up data, so it
 * starts fresh before and after. SHOTS=<folder> keeps pictures of it.
 */

const fresh = { data: { confirm: 'delete everything' } }
test.beforeEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
})
test.afterEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

/** Dara's booking, with two J8s on its job's kit, and the way to its call sheet. */
async function booking(request: APIRequestContext) {
  type Row = { entity: string; id: string; data: Record<string, string> }
  const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: Row[] }
  const find = (entity: string, is: (d: Row['data'], id: string) => boolean) => changes.findLast((c) => c.entity === entity && !!c.data && is(c.data, c.id))!
  const dara = find('person', (d) => d.name === 'Dara Quinn')
  const booked = find('offer', (d) => d.personId === dara.id && (d.status === 'confirmed' || d.status === 'accepted'))
  const call = find('crewCall', (_, id) => id === booked.data.callId)
  const job = call.data.projectId!
  const change = (name: string, args: object) => ({ id: `e2e-${name}-${Date.now()}`, name, args, createdAt: new Date().toISOString() })
  const pushed = await request.post('/api/sync/push', {
    data: {
      clientId: 'e2e',
      mutations: [
        change('model.create', { id: 'e2e-j8', name: 'd&b J8', department: 'audio', category: '', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }),
        change('kit.add', { id: 'e2e-kit', projectId: job, phaseId: null, modelId: 'e2e-j8', qty: 6, subhireQty: 0, supplier: '', notes: '' }),
      ],
    },
  })
  for (const r of (await pushed.json()).results) expect(r.status).toBe('applied')
  return { job, sheet: `/f/${dara.data.linkToken}/sheet/${call.id}` }
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`a fly sheet is typed in, issued, ticked with no signal and changed, on a ${colorScheme} phone`, async ({ browser, request }) => {
    // Proves: an angle not chosen stops it being issued; crew see nothing until it's issued; the page opens with no signal from the copy kept as the call sheet opened; a tick made then goes when the signal is back, and the office sees it; a changed line says what it was and needs doing again; nothing runs off the side.
    const { job, sheet } = await booking(request)
    const phone = async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme })
      await context.addInitScript((theme) => localStorage.setItem('sh.theme', theme), colorScheme)
      return { context, page: await context.newPage() }
    }
    const shot = async (on: Page, name: string) => {
      if (process.env.SHOTS) await on.screenshot({ path: `${process.env.SHOTS}/${name}-${colorScheme}.png`, fullPage: true })
    }
    const fits = async (on: Page) => expect(await on.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const { context: office, page } = await phone()
    await page.goto(`/#jobs/${encodeURIComponent(job)}/pack`)
    const card = page.getByRole('region', { name: 'Fly sheets' })
    await card.getByRole('button', { name: 'Add a fly sheet' }).click()
    const form = card.getByRole('form', { name: 'Add a fly sheet' })
    await form.getByLabel('Which hang').fill('Main left')
    await form.getByLabel('The design it is from').fill('Rigging plot v3, 30 December')
    await form.getByLabel('How many').selectOption('4')
    await form.getByLabel('Box 4 is').selectOption('J12')
    await form.getByLabel("Frame, and how it's set").fill('J Flying frame, hole 7')
    await form.getByLabel('Frame angle, in degrees').fill('2.5')
    await form.getByLabel('Box 2, angle').selectOption('0')
    await form.getByLabel('Box 3, angle').selectOption('1')
    await form.getByLabel('Top height, in metres').fill('9.2')
    await form.getByLabel('Total weight, in kg').fill('305')
    await form.getByRole('button', { name: 'Add a point' }).click()
    await form.getByLabel('Point 1, its name').fill('Front')
    await form.getByLabel('Point 1, load in kg').fill('190')
    await fits(page)
    await shot(page, '1-form')
    await form.getByRole('button', { name: 'Save fly sheet' }).click()

    await card.getByRole('button', { name: 'Check and issue' }).click()
    await expect(card.getByText("It can't be issued without the angle of box 4.")).toBeVisible()
    await card.getByRole('button', { name: 'Change it' }).click()
    const change = card.getByRole('form', { name: 'Change Main left' })
    await change.getByLabel('Box 4, angle').selectOption('3')
    await change.getByRole('button', { name: 'Save changes' }).click()

    const crew = await phone()
    await crew.page.goto(sheet)
    await expect(crew.page.locator('#fly')).toHaveCount(0)

    const issue = async (version: number) => {
      await card.getByRole('button', { name: /^Check and issue/ }).click()
      const checking = card.getByRole('form', { name: 'Check and issue Main left' })
      await checking.getByLabel('Issued by').selectOption({ index: 1 })
      await checking.getByLabel(/^I've checked every number/).check()
      await shot(page, `2-issue-${version}`)
      await checking.getByRole('button', { name: `Issue version ${version}` }).click()
      await expect(card.getByText(new RegExp(`^Version ${version}, checked and issued by `))).toBeVisible()
      await expect(card.getByText('Waiting to sync')).toHaveCount(0)
    }
    await issue(1)

    // Opening the call sheet is enough: the fly sheet is on the phone before it's wanted.
    await crew.page.goto(sheet)
    const link = crew.page.locator('#fly').getByRole('link', { name: 'Main left ›' })
    await expect(link).toBeVisible()
    await expect.poll(() => crew.page.evaluate(async () => (await (await caches.open('sh-fly')).keys()).length)).toBe(1)
    await crew.page.evaluate(() => navigator.serviceWorker.ready)
    await shot(crew.page, '3-call-sheet')
    const path = (await link.getAttribute('href'))!
    await crew.context.setOffline(true)
    await crew.page.goto(path)
    await expect(crew.page.getByText(/^No signal\. This is as it was at/)).toBeVisible()
    await expect(crew.page.getByText('0 of 7 done')).toBeVisible()
    await crew.page.getByRole('checkbox', { name: /^Box 4 J12/ }).check()
    await crew.page.getByRole('checkbox', { name: /^Box 2 J8/ }).check()
    await expect(crew.page.getByText(/Done by you, .+ Saved on this phone/)).toHaveCount(2)
    await fits(crew.page)
    await shot(crew.page, '4-no-signal')
    await crew.page.reload()
    await expect(crew.page.getByText('2 of 7 done')).toBeVisible()
    // Their call sheet isn't kept, and says what is.
    await crew.page.goto(sheet).catch(() => {})
    await expect(crew.page.getByRole('heading', { name: 'No signal' })).toBeVisible()
    await shot(crew.page, '5-nothing-kept')
    await crew.page.getByRole('link', { name: /^Main left, / }).click()
    await crew.context.setOffline(false)
    await expect(crew.page.getByText(/Done by Dara Quinn/)).toHaveCount(2)
    await shot(crew.page, '6-ticked')

    await expect(card.getByText('2 of 7 done')).toBeVisible()
    await card.getByRole('button', { name: 'Open Main left' }).click()
    await expect(card.getByText(/^Done by Dara Quinn/)).toHaveCount(2)
    await shot(page, '7-office')
    await card.getByRole('button', { name: 'Change Main left' }).click()
    await change.getByLabel('Box 4, angle').selectOption('5')
    await change.getByRole('button', { name: 'Save changes' }).click()
    await issue(2)

    await crew.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(crew.page.getByText(/^Version 2 is out/)).toBeVisible()
    await expect(crew.page.getByRole('checkbox', { name: /^Box 2 J8/ })).toBeDisabled()
    await shot(crew.page, '8-newer')
    await crew.page.getByRole('button', { name: 'Load version 2' }).click()
    await expect(crew.page.getByText('Box 4: 5°, was 3°')).toBeVisible()
    await expect(crew.page.getByRole('checkbox', { name: /^Box 2 J8/ })).toBeChecked()
    await expect(crew.page.getByRole('checkbox', { name: /^Box 4 J12/ })).not.toBeChecked()
    await shot(crew.page, '9-changed')
    if (process.env.SHOTS) {
      await crew.page.pdf({ path: `${process.env.SHOTS}/crew-${colorScheme}.pdf`, preferCSSPageSize: true, format: 'A4' })
      await page.evaluate(() => (window.print = () => {}))
      await card.getByRole('button', { name: 'Print Main left' }).click()
      await page.pdf({ path: `${process.env.SHOTS}/office-${colorScheme}.pdf`, preferCSSPageSize: true })
    }
    await office.close()
    await crew.context.close()
  })
