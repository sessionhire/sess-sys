import { expect, test } from './test.js'
import { allCalls, askForCrewOn, asked, callsOf, jobWithPhase } from './ask.ts'
import { fillName } from './names.ts'

/**
 * Refusals, where they can be seen (audit findings 11 and 15): a change
 * the server turns down is counted in the top bar on every screen and
 * listed from it, whichever area it came from, saying what was asked and
 * why not, with the list never over the bar; a change the device turns
 * down is said beside the form that asked, with what was typed kept and
 * no browser dialog;
 * a question before something that can't be undone is asked in the app,
 * with what will happen in words; and a price typed with a euro sign or
 * thousands is read as the person means it. The test server is shared
 * with the other browser tests, so every name here is this run's own.
 */

const phoneSize = { width: 390, height: 844 }
const tag = () => Math.random().toString(36).slice(2, 8)

test('a change the server turns down is counted in the top bar and listed from it, whatever the screen', async ({ browser }) => {
  const id = tag()
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()
  await page.goto('/#crew/people')
  await expect(page.getByRole('status')).toHaveText('Up to date')

  // The server turns the next changes down, as it would a double booking.
  await page.route(/\/api\/sync\/push/, async (route) => {
    const { mutations } = route.request().postDataJSON() as { mutations: { id: string }[] }
    await route.fulfill({
      json: { results: mutations.map((m) => ({ id: m.id, status: 'rejected', reason: { code: 'conflict', message: 'Pretend the server said no.' } })) },
    })
  })
  await page.getByRole('button', { name: 'New person' }).click()
  const person = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add person' }) })
  await fillName(person, `Nora Walsh ${id}`)
  await person.getByRole('button', { name: 'Add person' }).click()
  const count = page.getByRole('button', { name: /not done$/ })
  await expect(count).toHaveText('1 not done')

  // With the list open and the page scrolled, the bar's badge is still on screen and on top: the list sits under the bar, never over it.
  await count.click()
  const list = page.getByRole('region', { name: 'Not done' })
  await expect(list.locator('.row')).toHaveCount(1)
  await page.evaluate(() => scrollTo(0, 400))
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0)
  // The count itself is the badge: on a phone the bar keeps "Up to date" for screen readers only, to leave room for the name.
  const box = (await count.boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('.top'), [box.x + box.width / 2, box.y + box.height / 2])).toBe(true)

  // A refusal from a second area counts with the first: a product added on the Stock tab.
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'Stock' }).click()
  await page.getByRole('button', { name: 'New product' }).click()
  const product = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add product' }) })
  await product.getByLabel('Name').fill(`Y10P ${id}`)
  await product.getByRole('button', { name: 'Add product' }).click()
  await expect(count).toHaveText('2 not done')
  await page.unroute(/\/api\/sync\/push/)

  // Counted on the Jobs tab too, and the list says what each asked and why not; one dismissed leaves the other, and the last takes the count with it.
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'Jobs' }).click()
  await expect(count).toHaveText('2 not done')
  await count.click()
  await expect(list.locator('.row')).toHaveCount(2)
  const row = list.locator('.row', { hasText: `Save Nora Walsh ${id}'s details` })
  await expect(row).toContainText('Pretend the server said no.')
  await expect(row).toContainText('Asked today at')
  await expect(list.locator('.row', { hasText: `Add the product Y10P ${id}` })).toContainText('Pretend the server said no.')
  await row.getByRole('button', { name: 'Dismiss' }).click()
  await expect(count).toHaveText('1 not done')
  await expect(list.locator('.row')).toHaveCount(1)
  await list.getByRole('button', { name: 'Dismiss' }).click()
  await expect(list).toHaveCount(0)
  await expect(count).toHaveCount(0)
})

test('a server that answers with a fault is not called no signal, and one that keeps turning a send away says so with what is waiting', async ({ browser }) => {
  // Proves (audit, 1 January 2027): the bar tells a server at fault from no signal, says when the server keeps saying no to
  // what this phone sends, and lists what is waiting with what was typed, to copy, until it goes.
  const id = tag()
  const page = await (await browser.newContext()).newPage()
  await page.goto('/#stock/places')
  const conn = page.locator('.conn')
  await expect(conn).toHaveText('Up to date')

  let answer = 503
  await page.route(/\/api\/sync\/push/, (route) => route.fulfill({ status: answer, json: { error: 'Not just now.' } }))
  await page.getByRole('button', { name: 'New place' }).click()
  await page.getByLabel('New place').fill(`Bay ${id}`)
  await page.getByRole('button', { name: 'Add place' }).click()
  await expect(conn).toHaveText("Can't reach Session Hire · 1 waiting")
  await expect(page.getByRole('button', { name: 'Why it isn’t sending' })).toHaveCount(0)

  // The server now says no to the whole send, each time it is tried: a few of those running and the bar says so.
  answer = 403
  await expect
    .poll(
      async () => {
        await page.evaluate(() => dispatchEvent(new Event('online')))
        return conn.textContent()
      },
      { timeout: 40_000 }
    )
    .toBe('Not sending · 1 waiting')
  const why = page.getByRole('button', { name: 'Why it isn’t sending' })
  await expect(why).toHaveText('Why?')
  await why.click()
  const list = page.getByRole('region', { name: 'Not done' })
  await expect(list).toContainText('A change not sent yet')
  await expect(list).toContainText('Session Hire has turned down what this computer sent, several times running, so this isn’t the signal.')
  await expect(list).toContainText(`Save the place Bay ${id}`)
  await list.getByText('What you typed', { exact: true }).click()
  await expect(list.getByRole('textbox', { name: 'What you typed' })).toHaveValue(`Bay ${id}`)

  // Put right, it goes by itself, and the bar and the list with it.
  await page.unroute(/\/api\/sync\/push/)
  await page.evaluate(() => dispatchEvent(new Event('online')))
  await expect(conn).toHaveText('Up to date', { timeout: 20_000 })
  await expect(why).toHaveCount(0)
  await expect(list).toHaveCount(0)
})

test('the same change to one record turned down for one reason is one entry, however many times it was saved', async ({ browser, request }) => {
  // Proves (audit, 1 January 2027): a form saved again and again isn't a list of identical entries, each to dismiss by hand.
  const id = tag()
  const name = `Folded ${id}`
  const job = await jobWithPhase(request, { name, start: '2027-03-01' })
  const page = await (await browser.newContext()).newPage()
  await page.goto(`/#jobs/${job}`)
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await page.route(/\/api\/sync\/push/, async (route) => {
    const { mutations } = route.request().postDataJSON() as { mutations: { id: string }[] }
    await route.fulfill({ json: { results: mutations.map((m) => ({ id: m.id, status: 'rejected', reason: { code: 'conflict', message: 'Pretend the server said no.' } })) } })
  })
  const count = page.getByRole('button', { name: /not done$/ })
  for (const notes of ['Deposit chased', 'Deposit chased twice', 'Deposit in']) {
    await page.getByRole('button', { name: 'Change details' }).click()
    await page.getByLabel('Office notes', { exact: true }).fill(notes)
    await page.getByRole('button', { name: 'Save job' }).click()
    await expect(count).toHaveText('1 not done')
  }
  await count.click()
  const list = page.getByRole('region', { name: 'Not done' })
  const row = list.locator('.row')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText(`Change the job ${name}, 3 times`)
  await expect(row).toContainText('Pretend the server said no.')
  await expect(row).toContainText(/Asked from today at \d\d:\d\d to today at \d\d:\d\d/)
  // What was typed the last time is what is kept to copy.
  await row.getByText('What you typed', { exact: true }).click()
  await expect(row.getByRole('textbox', { name: 'What you typed' })).toHaveValue('Deposit in')
  // One Dismiss takes all three.
  await row.getByRole('button', { name: `Dismiss: Change the job ${name}, 3 times` }).click()
  await expect(list).toHaveCount(0)
  await expect(count).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await expect(count).toHaveCount(0)
})

test('a price is read as meant, nonsense is refused beside the field, and cancelling asks first in the card', async ({ browser, request }) => {
  const id = tag()
  const page = await (await browser.newContext({ viewport: phoneSize })).newPage()

  // 500 crew is more than a call can ask for: the shared schema says so in plain words, in the job's form (ADR 0142), with everything typed still there to put right.
  const job = await askForCrewOn(page, await jobWithPhase(request, { name: `Galway Arts ${id}`, start: '2031-07-14' }))
  await job.getByLabel('Role').fill('Rigger')
  await job.getByLabel('How many').fill('500')
  await job.getByRole('button', { name: 'Add role' }).click()
  await expect(job.getByRole('alert')).toHaveText('How many is a whole number from 1 to 100.')
  await expect(job.getByLabel('Role')).toHaveValue('Rigger')
  await expect(job.getByLabel('How many')).toHaveValue('500')
  await job.getByLabel('How many').fill('1')

  // "two fifty" isn't a price: said in the form, with the fields kept, and no browser dialog.
  await job.getByLabel('Day rate €').fill('two fifty')
  await job.getByRole('button', { name: 'Add role' }).click()
  await expect(job.getByRole('alert')).toHaveText('Put in a price like 250 or 1,250.50.')
  await expect(job.getByLabel('Role')).toHaveValue('Rigger')

  // "€1,250" is €1,250, not €1.25 (audit finding 15).
  await job.getByLabel('Day rate €').fill('€1,250')
  await job.getByRole('button', { name: 'Add role' }).click()
  await expect(job.getByRole('alert')).toHaveCount(0)
  await asked(page)
  // On Crew › Calls the call is one line under its job (audit finding 16); opened, it says its rate.
  await allCalls(page)
  const call = (await callsOf(page, `Galway Arts ${id}`)).getByRole('article', { name: '1 × Rigger' })
  await call.getByRole('button', { name: '1 × Rigger' }).click()
  await expect(call).toContainText('€1,250')

  // Cancelling the call asks in the card, with what will happen and who hears of it (ADR 0149); Keep it leaves it be.
  await call.getByRole('button', { name: 'Cancel crew call' }).click()
  const question = call.getByRole('group', { name: `Cancel the call for 1 × Rigger on Galway Arts ${id}? Nobody is offered or booked on it.` })
  await expect(question).toBeVisible()
  await question.getByRole('button', { name: 'Keep it' }).click()
  await expect(question).toHaveCount(0)
  await call.getByRole('button', { name: 'Cancel crew call' }).click()
  await call.getByRole('button', { name: 'Cancel it' }).click()
  await expect(call).toHaveCount(0)
  await expect(page.getByRole('status')).toHaveText('Up to date')
})
