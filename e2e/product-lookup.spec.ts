import { createServer, type Server } from 'node:http'
import { expect, test } from '@playwright/test'

/**
 * Looking one product up with Claude from its page (ADR 0309), at phone
 * size: opened beside Change details, something typed to help, what's
 * missing and what differs a line each, the gaps ticked and the change not,
 * and only what's ticked saved. Anthropic is a stand-in, as in the Claude
 * test. Uses the made-up data (ADR 0019).
 */

const fresh = { data: { confirm: 'delete everything' } }
const standInPort = Number(process.env.E2E_PORT ?? '3099') + 1001
const shots = process.env.E2E_SHOTS

let standIn: Server
let told = ''
let release = () => {}
let answers = true
test.beforeAll(async () => {
  standIn = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', async () => {
      if (req.method !== 'POST' || !req.url?.startsWith('/v1/messages')) return res.writeHead(404).end()
      told = body
      await new Promise<void>((resolve) => (release = resolve))
      const answer = {
        known: true,
        weightKg: 12.4,
        powerW: 320,
        rackUnits: null,
        depthMm: null,
        valueEuro: 1890,
        category: 'Moving lights',
        otherNames: [],
        manualUrl: 'https://www.example.com/manuals/wash.pdf',
        sure: 'sure',
        said: 'The maker’s data sheet gives 12.4 kg with the yoke, where the list has 11 kg. The price is Thomann’s.',
        sources: [{ title: 'Data sheet', url: 'https://www.example.com/wash' }],
      }
      res.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          id: 'msg_stand_in',
          type: 'message',
          role: 'assistant',
          model: (JSON.parse(body) as { model: string }).model,
          content: [{ type: 'text', text: answers ? JSON.stringify(answer) : 'not an answer' }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 4_000, output_tokens: 600, server_tool_use: { web_search_requests: 2 } },
        }),
      )
    })
  })
  await new Promise<void>((resolve) => standIn.listen(standInPort, '127.0.0.1', resolve))
})
test.afterAll(async ({ request }) => {
  await new Promise((resolve) => standIn.close(resolve))
  await request.post('/api/data/start-fresh', fresh)
})

test("a product is looked up from its page: gaps ticked, changes not, and only what's ticked saved", async ({ browser, request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shots ? 2 : 1 })).newPage()

  await page.goto('/#admin/claude')
  const toggle = page.getByRole('region', { name: 'Claude', exact: true }).getByRole('switch', { name: /Turn Claude on/ })
  await toggle.click()
  await expect(toggle).toBeChecked()

  // A product with a weight and little else.
  await page.goto('/#stock')
  await expect(page.locator('.conn')).toHaveText('Up to date')
  await page.getByRole('button', { name: 'New product' }).click()
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
  await form.getByLabel('Name', { exact: true }).fill('Robe Testwash')
  await form.getByRole('button', { name: 'Add product' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Robe Testwash' })).toBeVisible()
  await page.getByRole('tab', { name: 'Details' }).click()
  const details = page.getByRole('region', { name: 'Details' })
  await details.getByRole('button', { name: 'Change details' }).click()
  await details.getByLabel(/^Weight/).fill('11')
  await details.getByRole('button', { name: 'Save product' }).click()
  await expect(details.locator('.facts')).toContainText('11 kg')

  await details.getByRole('button', { name: 'Look it up with Claude' }).click()
  const panel = page.getByRole('region', { name: 'Look it up with Claude' })
  await panel.getByLabel(/Anything to help it/).fill('the 2024 version')
  await panel.scrollIntoViewIfNeeded()
  if (shots) await panel.screenshot({ path: `${shots}/1-ask-phone.png` })

  // One that can't be read says so, and what was typed is still there to try again with.
  answers = false
  await panel.getByRole('button', { name: 'Look it up' }).click()
  await expect(panel.getByRole('status')).toContainText('Claude is looking it up')
  // Its details can still be changed meanwhile.
  await expect(details.getByRole('button', { name: 'Change details' })).toBeEnabled()
  await expect.poll(() => told).toContain('the 2024 version')
  release()
  await expect(panel.getByText(/couldn’t look it up/)).toBeVisible()
  await expect(panel.getByLabel(/Anything to help it/)).toHaveValue('the 2024 version')
  answers = true
  told = ''
  await panel.getByRole('button', { name: 'Try again' }).click()
  await expect.poll(() => told).toContain('Weight on the list: 11 kg')
  release()

  // The weight differs, so it's shown beside ours and left for a person; the gaps come ticked, the manual to be looked at.
  const weight = panel.getByRole('checkbox', { name: /^Weight: 12.4 kg/ })
  await expect(weight).not.toBeChecked()
  await expect(panel).toContainText('11 kg now')
  await expect(panel.getByRole('checkbox', { name: /^Most it draws: 320 W/ })).toBeChecked()
  await expect(panel.getByRole('checkbox', { name: /^Manual/ })).not.toBeChecked()
  await expect(panel.getByRole('link', { name: 'Open it to check' })).toHaveAttribute('href', 'https://www.example.com/manuals/wash.pdf')
  if (shots) {
    await panel.screenshot({ path: `${shots}/2-found-phone.png` })
    await page.setViewportSize({ width: 1280, height: 900 })
    // Crossing to the desk's two panes draws the page afresh, on its Items; what was found is kept.
    await page.getByRole('tab', { name: 'Details' }).click()
    await panel.scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${shots}/3-found-desk.png` })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('tab', { name: 'Details' }).click()
  }
  // Nothing runs off the side at the narrowest phone.
  await page.setViewportSize({ width: 320, height: 700 })
  await expect(panel).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.setViewportSize({ width: 390, height: 844 })

  await panel.getByRole('checkbox', { name: /^Manual/ }).check()
  await panel.getByRole('button', { name: /^Save \d details$/ }).click()
  await expect(panel).toHaveCount(0)
  await expect(details.getByText(/^Saved from what Claude found/)).toBeVisible()
  await expect(details.locator('.facts')).toContainText('320 W')
  await expect(details.locator('.facts')).toContainText('11 kg')
  await expect(details.locator('.facts')).toContainText('€1,890')
  await expect(page.getByRole('link', { name: 'Open the manual' })).toBeVisible()
  if (shots) await details.screenshot({ path: `${shots}/4-saved-phone.png` })
})
