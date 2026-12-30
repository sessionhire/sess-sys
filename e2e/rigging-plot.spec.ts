import type { APIRequestContext, Page } from '@playwright/test'
import { PDF } from './pdf.ts'
import { expect, test } from './test.js'

/**
 * A job's rigging plot (ADR 0342), end to end on a phone: the office puts the PDF and the ArrayCalc file on, then a newer PDF, and
 * crew find only the latest on their call sheet with how to open it. The files are made up. Uses the made-up data, so it starts
 * fresh before and after. SHOTS=<folder> keeps pictures of it.
 */

const fresh = { data: { confirm: 'delete everything' } }
const DBEV = { name: 'Main PA.dbev', mimeType: '', buffer: Buffer.from('made up for a test, not how a real one starts') }
const pdf = { name: 'plot.pdf', mimeType: 'application/pdf', buffer: PDF }

test.beforeEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
})
test.afterEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

/** Dara's booking: its job, and the way to its call sheet. */
async function booking(request: APIRequestContext) {
  type Row = { entity: string; id: string; data: Record<string, string> }
  const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: Row[] }
  const find = (entity: string, is: (d: Row['data'], id: string) => boolean) => changes.findLast((c) => c.entity === entity && !!c.data && is(c.data, c.id))!
  const dara = find('person', (d) => d.name === 'Dara Quinn')
  const booked = find('offer', (d) => d.personId === dara.id && (d.status === 'confirmed' || d.status === 'accepted'))
  const call = find('crewCall', (_, id) => id === booked.data.callId)
  return { job: call.data.projectId!, sheet: `/f/${dara.data.linkToken}/sheet/${call.id}` }
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`a job's rigging plot goes on as the PDF and the ArrayCalc file, and crew get the latest, on a ${colorScheme} phone`, async ({ browser, request }) => {
    // Proves: picking an ArrayCalc file makes it a rigging plot; it's downloaded with its own ending, not opened; the form says which plot a newer one takes the place of; the older one is folded away for the office and off the call sheet; the sheet says how to open the file; nothing runs off the side.
    const { job, sheet } = await booking(request)
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme })
    await context.addInitScript((theme) => localStorage.setItem('sh.theme', theme), colorScheme)
    const page = await context.newPage()
    const shot = async (on: Page, name: string) => {
      if (process.env.SHOTS) await on.screenshot({ path: `${process.env.SHOTS}/${name}-${colorScheme}.png`, fullPage: true })
    }
    await page.goto(`/#jobs/${encodeURIComponent(job)}/pack`)
    const docs = page.getByRole('region', { name: 'Documents' })
    const add = async (file: typeof pdf, ready?: () => Promise<void>) => {
      await docs.getByRole('button', { name: 'Add a file' }).click()
      const form = docs.getByRole('form', { name: /^Add a file for/ })
      await form.getByLabel('The file').setInputFiles(file)
      await ready?.()
      await form.getByRole('button', { name: 'Add file' }).click()
      await expect(form).toBeHidden()
    }
    const form = docs.getByRole('form', { name: /^Add a file for/ })
    await add(DBEV, async () => {
      await expect(form.getByLabel('What is it')).toHaveValue('rigging')
      await expect(form.getByLabel('Title')).toHaveValue('Rigging plot')
    })
    await add(pdf, () => form.getByLabel('What is it').selectOption('rigging').then(() => undefined))
    await expect(docs.locator('.row.doc', { hasText: 'Rigging plot' })).toHaveCount(2)
    await expect(docs.getByText(/in place of/)).toHaveCount(0)
    await add(pdf, async () => {
      await form.getByLabel('What is it').selectOption('rigging')
      await expect(form.getByText(/^Crew will see this one in place of Rigging plot, added \w{3} \d{1,2} \w{3}( \d{4})?, \d\d:\d\d\./)).toBeVisible()
      await shot(page, '1-form')
    })
    await expect(docs.getByText('Crew see a newer one')).toBeHidden()
    await shot(page, '2-documents')
    await docs.getByRole('button', { name: 'An earlier rigging plot' }).click()
    await expect(docs.getByText('Crew see a newer one')).toBeVisible()
    await shot(page, '3-earlier')

    const [download] = await Promise.all([page.waitForEvent('download'), docs.getByRole('button', { name: /^Download .+, an ArrayCalc file$/ }).click()])
    expect(download.suggestedFilename()).toMatch(/ - Rigging plot\.dbev$/)

    await page.goto(sheet)
    const crew = page.locator('#documents')
    await expect(crew.getByRole('link', { name: 'Rigging plot ›' })).toHaveCount(1)
    await expect(crew.getByRole('link', { name: 'Rigging plot, for ArrayCalc ›' })).toBeVisible()
    await expect(crew).toContainText(/ArrayCalc file, 1 KB · added/)
    await expect(crew.getByRole('link', { name: 'iPhone' })).toHaveAttribute('href', /^https:\/\/apps\.apple\.com\//)
    await expect(crew.getByRole('link', { name: 'Android' })).toHaveAttribute('href', /^https:\/\/play\.google\.com\//)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await crew.scrollIntoViewIfNeeded()
    await shot(page, '4-call-sheet')
    await context.close()
  })
