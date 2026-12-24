import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

/**
 * People's documents (ADR 0029), end to end on a phone: the office adds a
 * document with an expiry and a file on someone's card and opens it again;
 * a freelancer sends a renewed card from their private link, with no app
 * and no script; the office checks it in "Answers to check" and the
 * certificate's expiry follows; the list of what's running out holds
 * documents beside certificates, each with a message asking for the new
 * one; and a title typed as one long word wraps on a phone. The test
 * server keeps files in a folder (DOCUMENTS_DIR), as a bucket would. Uses
 * the made-up data (ADR 0019), so it starts fresh before and after: the
 * other tests share this server.
 */

const phoneSize = { width: 390, height: 844 }
const fresh = { data: { confirm: 'delete everything' } }

test.beforeEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
})

test.afterEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

/** Someone as the server has them: their id, and their private link as the office would send it. */
async function personOf(request: APIRequestContext, name: string) {
  const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: { entity: string; data: { id: string; name: string; linkToken: string } }[] }
  const { id, linkToken } = changes.findLast((c) => c.entity === 'person' && c.data.name === name)!.data
  return { id, link: `/f/${linkToken}` }
}
const linkOf = async (request: APIRequestContext, name: string) => (await personOf(request, name)).link

/** A day counted from today in Ireland, as a date field takes it. */
function inDays(n: number) {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })
  return new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
}
/** "Fri 23 Oct 2026", as the app writes a document's day. */
function dayText(d: string) {
  const at = new Date(`${d}T12:00:00Z`)
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][at.getUTCDay()]} ${at.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][at.getUTCMonth()]} ${d.slice(0, 4)}`
}

/** A made-up PDF of two A4 pages, with a line of words on each, small enough to read here. */
const page = (n: number, contents: number) => `${n} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F 3 0 R>>>>/Contents ${contents} 0 R>>endobj\n`
const words = (n: number, text: string) => {
  const drawn = `BT /F 28 Tf 60 700 Td (${text}) Tj ET`
  return `${n} 0 obj<</Length ${drawn.length}>>stream\n${drawn}\nendstream endobj\n`
}
const PDF = Buffer.from(
  `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[4 0 R 6 0 R]/Count 2>>endobj\n3 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n${page(4, 5)}${words(5, 'Made up for a test')}${page(6, 7)}${words(7, 'Its second page')}trailer<</Root 1 0 R>>\n%%EOF\n`
)
/** Says it's a PDF by its first bytes, and is nothing a reader can draw. */
const BROKEN = Buffer.from('%PDF-1.4\n% Made up for a test: not a real document.\n%%EOF\n')
/** A made-up photo: a plain blue JPEG, 32 by 20. */
const PHOTO = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABQODxIPDRQSEBIXFRQYHjIhHhwcHj0sLiQySUBMS0dARkVQWnNiUFVtVkVGZIhlbXd7gYKBTmCNl4x9lnN+gXz/2wBDARUXFx4aHjshITt8U0ZTfHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHz/wAARCAAUACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCpRRRXacgUUUUAFFFFABRRRQB//9k=',
  'base64'
)

test('the office adds a document with an expiry and a file on a card, and opens it again', async ({ browser }) => {
  // Proves: on a phone, Add document takes the kind, title, day and a PDF, says it was added, and lists it with its day and file; Open shows every page of it in the app, bigger and smaller, with whose it is and its day, and Save downloads it under the person's name and its title; a web page is refused in place, the form keeping what was typed.
  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await office.goto('/#crew/people')
  await expect(office.getByRole('status')).toHaveText('Up to date')
  await office.getByRole('region', { name: 'People' }).getByRole('link', { name: /^Dara Quinn/ }).click()
  await office.getByRole('tab', { name: /^Documents/ }).click()
  const docs = office.getByRole('group', { name: 'Documents: Dara Quinn' })
  // The made-up insurance is there already, running out soon, in the warn tone.
  await expect(docs.locator('.row.doc', { hasText: 'Public liability insurance (Quinn Audio Ltd)' }).locator('.warn')).toHaveText(`Runs out ${dayText(inDays(18))}`)

  await docs.getByRole('button', { name: 'Add document' }).click()
  const form = docs.getByRole('form', { name: 'Add a document for Dara Quinn' })
  await expect(form.getByLabel('What is it')).toBeFocused()
  await form.getByLabel('Title').fill("Employer's liability insurance")
  await form.getByLabel('Runs out').fill(inDays(200))
  // A web page is refused before anything is sent, and what was typed stays.
  await form.getByLabel('The file').setInputFiles({ name: 'schedule.pdf', mimeType: 'application/pdf', buffer: Buffer.from('<!doctype html><script>alert(1)</script>') })
  await form.getByRole('button', { name: 'Add document' }).click()
  await expect(form.getByRole('alert')).toHaveText(/^That file is a web page or a drawing \(SVG\)/)
  await expect(form.getByLabel('Title')).toHaveValue("Employer's liability insurance")

  await form.getByLabel('The file').setInputFiles({ name: 'schedule.pdf', mimeType: 'application/pdf', buffer: PDF })
  await form.getByRole('button', { name: 'Add document' }).click()
  await expect(form.getByText("Added Employer's liability insurance.")).toBeVisible()
  const line = docs.locator('.row.doc', { hasText: "Employer's liability insurance" })
  await expect(line).toContainText(`Runs out ${dayText(inDays(200))} · PDF, 1 KB`)
  await expect(office.getByRole('status')).toHaveText('Up to date')

  // Opened in the app: its two pages drawn, not blank, one under the other, and no page wider than the phone.
  await line.getByRole('button', { name: "Open Dara Quinn's Employer's liability insurance" }).click()
  const viewer = office.getByRole('dialog', { name: "Dara Quinn: Employer's liability insurance" })
  await expect(viewer).toContainText(`Dara Quinn · Runs out ${dayText(inDays(200))} · PDF, 1 KB`)
  await expect(viewer.getByRole('img', { name: /^Page \d of 2$/ })).toHaveCount(2)
  const first = viewer.getByRole('img', { name: 'Page 1 of 2' })
  await expect(first.locator('canvas')).toBeVisible()
  expect(await first.locator('canvas').evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 0 && v < 100))).toBe(true)
  const fits = (await first.boundingBox())!.width
  expect(fits).toBeLessThanOrEqual(phoneSize.width)
  await viewer.getByRole('button', { name: 'Bigger' }).click()
  await expect.poll(async () => (await first.boundingBox())!.width).toBeCloseTo(fits * 1.5, 0)
  await viewer.getByRole('button', { name: 'Smaller' }).click()
  await expect.poll(async () => (await first.boundingBox())!.width).toBeCloseTo(fits, 0)

  const downloading = office.waitForEvent('download')
  await viewer.getByRole('button', { name: 'Save' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe("Dara Quinn - Employer's liability insurance.pdf")
  expect(readFileSync((await download.path())!).equals(PDF)).toBe(true)
  await viewer.getByRole('button', { name: 'Close' }).click()
  await expect(viewer).toHaveCount(0)
  await expect(line.getByRole('button', { name: "Open Dara Quinn's Employer's liability insurance" })).toBeFocused()
})

test("a file that can't be shown says so, with Save still there, and one opened with no signal says that", async ({ browser, request }) => {
  // Proves: a PDF nothing can draw is said in words rather than left blank, and can still be saved; with no signal, opening one says it needs it.
  const dara = await personOf(request, 'Dara Quinn')
  const q = new URLSearchParams({ personId: dara.id, kind: 'other', title: 'Broken scan', expires: '' })
  expect((await request.post(`/api/documents/broken-scan/file?${q}`, { headers: { 'content-type': 'application/octet-stream' }, data: BROKEN })).ok()).toBe(true)
  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await office.goto(`/#crew/person/${dara.id}`)
  await office.getByRole('tab', { name: /^Documents/ }).click()
  const open = office.getByRole('button', { name: "Open Dara Quinn's broken scan" })
  await open.click()
  const viewer = office.getByRole('dialog', { name: 'Dara Quinn: Broken scan' })
  await expect(viewer.getByRole('alert')).toHaveText("It can't be shown here. Save it, then open it with another app.")
  await expect(viewer.getByRole('button', { name: 'Save' })).toBeEnabled()
  await office.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)

  await office.route('**/api/documents/broken-scan/file', (route) => route.abort())
  await open.click()
  await expect(viewer.getByRole('alert')).toHaveText(/^Couldn't reach the server\. A file opens with signal/)
  await expect(viewer.getByRole('button', { name: 'Save' })).toBeDisabled()
})

test("a renewed card sent from the link is checked by the office, and the certificate's expiry follows", async ({ browser, request }) => {
  // Proves: the reminders list Dara's insurance beside Pádraig's IPAF, with a message pointing to his page; Pádraig sends a renewed IPAF card from his link with no script; it waits in "Answers to check" on the badge, saying what checking does; Checked moves his IPAF's day, takes the old card's place and his IPAF off the list.
  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await office.goto('/#crew/people')
  await expect(office.getByRole('status')).toHaveText('Up to date')
  const reminders = office.getByRole('region', { name: 'Certificates and documents running out' })
  await expect(reminders.getByRole('heading')).toHaveText('Running out (6)')
  await reminders.getByRole('button', { name: 'Show all 6 certificates and documents' }).click()
  await expect(reminders.locator('.reminder', { hasText: 'Gráinne Power' })).toContainText(/Public liability insurance ran out on \w{3} \d{1,2} \w{3}/)
  await reminders.getByRole('button', { name: "Ask for the new one: Dara Quinn's public liability insurance (Quinn Audio Ltd)" }).click()
  const panel = office.getByRole('region', { name: 'Send reminder about public liability insurance (Quinn Audio Ltd) to Dara Quinn' })
  await expect(panel.locator('textarea')).toHaveValue(
    /^Hi Dara, our records say your public liability insurance \(Quinn Audio Ltd\) runs out on \d{1,2} \w+( \d{4})?\.\nWhen you've renewed it, could you send us the new one\? We need it to offer you work\.\nYou can send it from your page, under Your documents: http:\/\/localhost:\d+\/f\/[\w-]+\nThanks\.$/
  )
  await panel.getByRole('button', { name: 'Done' }).click()
  const badge = office.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: /^Crew/ }).locator('.badge [aria-hidden="true"]')
  const before = Number(await badge.textContent())

  // Pádraig, on his phone, with no app and no script.
  const phone = await (await browser.newContext({ viewport: phoneSize, javaScriptEnabled: false })).newPage()
  await phone.goto(await linkOf(request, 'Pádraig Kenny'))
  const card = phone.locator('#documents article', { hasText: 'IPAF card' })
  await expect(card.locator('.tag')).toHaveText('Runs out soon')
  await expect(card).toContainText(`Runs out on ${dayText(inDays(20))} · PDF`)
  await card.getByText('Send a new one').click()
  await card.getByLabel('The new one runs out').fill(inDays(1095))
  await card.getByLabel('The file').setInputFiles({ name: 'IMG_2231.JPG', mimeType: 'image/jpeg', buffer: PHOTO })
  await card.getByRole('button', { name: 'Send to the office' }).click()
  await expect(phone.getByRole('status')).toHaveText("Thanks, it's gone to the office. They'll check it, and it's on your list meanwhile.")
  await expect(phone.locator('#documents article', { hasText: 'With the office to check' })).toContainText(`Runs out on ${dayText(inDays(1095))} · JPEG, 1 KB`)

  // The office's open Crew tab has it at once, on the badge, and on Calls, saying what checking it does.
  await office.getByRole('navigation', { name: 'Crew pages' }).getByRole('link', { name: /^Calls/ }).click()
  const answers = office.locator('section').filter({ has: office.getByRole('heading', { name: /^Answers to check/ }) })
  const row = answers.locator('.doc-check', { hasText: 'Pádraig Kenny sent a renewed IPAF card' })
  await expect(row).toContainText(`Runs out ${dayText(inDays(1095))}, they say · JPEG, 1 KB`)
  await expect(row).toContainText(`Checking it sets Pádraig's IPAF to run out on ${dayText(inDays(1095))}.`)
  await expect(badge).toHaveText(String(before + 1))

  // The photo he sent opens over the page, whole, beside the day he gave, before it's checked.
  await row.getByRole('button', { name: 'Open the IPAF card Pádraig Kenny sent' }).click()
  const viewer = office.getByRole('dialog', { name: 'Pádraig Kenny: IPAF card' })
  await expect(viewer).toContainText(`Runs out ${dayText(inDays(1095))}, they say`)
  const photo = viewer.getByRole('img', { name: "Pádraig Kenny's IPAF card" })
  await expect(photo).toBeVisible()
  expect(await photo.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(32)
  await viewer.getByRole('button', { name: 'Close' }).click()

  await row.getByRole('button', { name: 'Checked: the IPAF card Pádraig Kenny sent' }).click()
  await expect(row).toHaveCount(0)
  await expect(badge).toHaveText(String(before))
  await expect(office.getByRole('status')).toHaveText('Up to date')
  // His IPAF is off the list, its new day on his card, and one IPAF card left: the one he sent.
  await office.getByRole('navigation', { name: 'Crew pages' }).getByRole('link', { name: 'People' }).click()
  await expect(reminders.getByRole('heading')).toHaveText('Running out (5)')
  await expect(reminders.locator('.reminder', { hasText: 'Pádraig Kenny' })).toHaveCount(0)
  await office.getByRole('region', { name: 'People' }).getByRole('link', { name: /^Pádraig Kenny/ }).click()
  const person = office.locator('.person-page')
  await expect(person.getByRole('heading', { level: 1 })).toHaveText('Pádraig Kenny')
  await office.getByRole('tab', { name: /^Documents/ }).click()
  await expect(person).toContainText(`IPAF 3a, 3b (to ${dayText(inDays(1095))})`)
  const cards = person.getByRole('group', { name: 'Documents: Pádraig Kenny' }).locator('.row.doc', { hasText: 'IPAF card' })
  await expect(cards).toHaveCount(1)
  await expect(cards).toContainText(`Runs out ${dayText(inDays(1095))} · JPEG, 1 KB`)
})

test("a title typed as one long word wraps on a phone, on the person's card and on their link", async ({ browser, request }) => {
  // Proves: a title with no spaces, such as a file's name, never makes the Crew tab or the link page with no script wider than a phone, so nothing on either has to be scrolled sideways.
  const title = 'Public_liability_insurance_schedule_QuinnAudio_scan_final_v2.pdf'
  const dara = await personOf(request, 'Dara Quinn')
  const added = await request.post(`/api/documents/long-title/file?${new URLSearchParams({ personId: dara.id, kind: 'other', title, expires: '' })}`, {
    headers: { 'content-type': 'application/octet-stream' },
    data: PDF,
  })
  expect(added.ok()).toBe(true)
  const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth)

  const office = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await office.goto('/#crew/people')
  await expect(office.getByRole('status')).toHaveText('Up to date')
  await office.getByRole('region', { name: 'People' }).getByRole('link', { name: /^Dara Quinn/ }).click()
  await office.getByRole('tab', { name: /^Documents/ }).click()
  await expect(office.getByRole('group', { name: 'Documents: Dara Quinn' })).toContainText(title)
  expect(await wide(office)).toBeLessThanOrEqual(phoneSize.width)

  const phone = await (await browser.newContext({ viewport: phoneSize, javaScriptEnabled: false })).newPage()
  await phone.goto(dara.link)
  // Folded to its state line until something in it needs them (UX sweep, move 6b).
  await expect(phone.locator('#documents > details > summary')).toContainText('Your documents')
  if ((await phone.locator('#documents > details').getAttribute('open')) === null) await phone.locator('#documents > details > summary').click()
  await expect(phone.locator('#documents article', { hasText: title })).toBeVisible()
  expect(await wide(phone)).toBeLessThanOrEqual(phoneSize.width)
})
