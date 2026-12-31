import { expect, test, type APIRequestContext } from './test.js'
import { askForCrewOn, asked, jobWithPhase } from './ask.ts'
import { signalBack } from './signal.ts'

/**
 * The grade a role needs and who Offer suggests for it (ADR 0234, step 3): Add a role asks for a grade, the call says it,
 * and its Offer form puts those who do the role at that grade and are free on top, to pick one by one or the top few in a
 * press. Nobody is picked for the office, and nothing is offered until Offer is pressed.
 */

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `suggest-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `suggest-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

const shots = process.env.SHOTS
const person = (id: string, name: string, skills: string[]) =>
  ['person.upsert', { id, name, kind: 'freelancer', email: null, phone: null, skills, dayRateCents: null, notes: '', department: 'Lighting' }] as [string, Record<string, unknown>]
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)

for (const width of [390, 320, 1280]) {
  test(`a role asks for a grade and Offer suggests who suits it, at ${width}px`, async ({ browser, request }) => {
    const id = `${Date.now().toString(36)}${width}`
    const role = `Desk op ${id}`
    const name = (first: string) => `${first} Suits-${id}`
    await push(request, id, [
      person(`t-${id}`, name('Tomás'), [role]),
      person(`a-${id}`, name('Aoife'), [role]),
      person(`s-${id}`, name('Seán'), [role]),
      person(`n-${id}`, name('Niamh'), [role]),
      person(`o-${id}`, name('Orla'), [role]),
      person(`c-${id}`, name('Cian'), ['Audio tech']),
      ['person.grade', { id: `t-${id}`, skill: role, grade: 5 }],
      ['person.grade', { id: `a-${id}`, skill: role, grade: 4 }],
      ['person.grade', { id: `o-${id}`, skill: role, grade: 4 }],
      ['person.grade', { id: `s-${id}`, skill: role, grade: 3 }],
      // Orla is away on the day.
      ['unavailability.add', { id: `away-${id}`, personId: `o-${id}`, start: day(20), end: day(20), note: '' }],
    ])
    const job = await jobWithPhase(request, { name: `Suggested ${id}`, start: day(20) })
    const page = await (await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: shots ? 2 : 1 })).newPage()

    // Add a role: the grade it needs is one choice, Any until picked, and says what it does with the crew list as it is.
    const form = await askForCrewOn(page, job)
    await form.getByRole('combobox', { name: 'Role' }).fill(role)
    await form.getByLabel('How many').fill('2')
    const need = form.getByRole('radiogroup', { name: 'Grade needed' })
    await expect(need.getByRole('radio')).toHaveText(['Any', 'Junior', 'Mid', 'Senior', 'Lead'])
    await expect(need.getByRole('radio', { name: 'Any' })).toHaveAttribute('aria-checked', 'true')
    await expect(form.getByRole('group', { name: 'Grade needed' })).toContainText(`Offer suggests all 5 people who do ${role} first.`)
    await need.getByRole('radio', { name: 'Senior' }).click()
    await expect(form.getByRole('group', { name: 'Grade needed' })).toContainText(`Senior or above: 3 of the 5 people who do ${role}. Offer suggests them first; nobody is ruled out.`)
    // Every choice fits the screen, a thumb high, with no word cut short.
    for (const radio of await need.getByRole('radio').all()) {
      const box = (await radio.boundingBox())!
      expect(box.x + box.width).toBeLessThanOrEqual(width)
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(await radio.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
    // The arrows move and choose.
    await need.getByRole('radio', { name: 'Senior' }).press('ArrowRight')
    await expect(need.getByRole('radio', { name: 'Lead' })).toHaveAttribute('aria-checked', 'true')
    await need.getByRole('radio', { name: 'Lead' }).press('ArrowLeft')
    await expect(need.getByRole('radio', { name: 'Senior' })).toHaveAttribute('aria-checked', 'true')
    if (shots && width !== 320) await form.screenshot({ path: `${shots}/6-grade-needed-${width}.png` })
    await form.getByRole('button', { name: 'Add role' }).click()
    await asked(page)

    // The call says the grade it needs, and Offer suggests who suits it: at the grade and free, the highest first.
    const call = page.locator('.call-card, li, article').filter({ hasText: role }).filter({ has: page.getByRole('button', { name: 'Offer…' }) }).last()
    await call.getByRole('button', { name: 'Offer…' }).click()
    await expect(page.getByRole('main')).toContainText('Senior or above')
    const suggested = page.getByRole('group', { name: `Suggested for ${role}` })
    const top = suggested.getByRole('region', { name: 'Suggested' })
    await expect(top.getByRole('listitem')).toHaveCount(2)
    await expect(top.getByRole('listitem').nth(0)).toContainText(name('Tomás'))
    await expect(top.getByRole('listitem').nth(0)).toContainText('Lead')
    await expect(top.getByRole('listitem').nth(1)).toContainText(name('Aoife'))
    // Under the grade or not graded: they could do it. Suiting it but away: said, and still theirs to pick.
    const could = suggested.getByRole('region', { name: 'Could do it' })
    await expect(could.getByRole('listitem')).toHaveCount(2)
    await expect(could.getByRole('listitem').nth(0)).toContainText(name('Seán'))
    await expect(could.getByRole('listitem').nth(1)).toContainText('Not graded')
    await expect(suggested.getByRole('region', { name: 'Not free' }).getByRole('listitem')).toHaveCount(1)
    await expect(suggested.getByRole('region', { name: 'Not free' })).toContainText(name('Orla'))
    await expect(suggested.getByRole('region', { name: 'Not free' })).toContainText('marked unavailable then')
    // Someone who doesn't do the role isn't suggested: they're in the search under it.
    await expect(suggested).not.toContainText(name('Cian'))
    await expect(suggested).toContainText('Picking tells nobody anything. Nothing goes to anyone until you press Offer.')
    // Nobody is picked for the office.
    await expect(page.getByRole('list', { name: 'To offer it to' })).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    for (const button of await suggested.getByRole('button').all()) {
      const box = (await button.boundingBox())!
      expect(box.x + box.width).toBeLessThanOrEqual(width)
      expect(box.height).toBeGreaterThanOrEqual(44)
    }
    if (shots && width !== 320) await suggested.screenshot({ path: `${shots}/7-suggested-${width}.png` })

    // One press picks the top two, for the two places: picked, not offered.
    await suggested.getByRole('button', { name: 'Pick the top 2: Tomás and Aoife' }).click()
    const picked = page.getByRole('list', { name: 'To offer it to' })
    await expect(picked.getByRole('listitem')).toHaveCount(2)
    await expect(page.getByRole('main')).toContainText('Not offered yet.')
    await expect(top).toHaveCount(0)
    // Taking one off puts them back on top, and Pick on a row picks that one.
    await picked.getByRole('button', { name: `Take ${name('Aoife')} off` }).click()
    await expect(top.getByRole('listitem')).toHaveCount(1)
    await top.getByRole('button', { name: `Pick ${name('Aoife')}` }).click()
    await expect(picked.getByRole('listitem')).toHaveCount(2)
    if (shots && width === 390) await page.locator('.offer-form').screenshot({ path: `${shots}/8-picked-${width}.png` })
    // Offer is the one press that sends.
    await page.getByRole('button', { name: 'Offer to 2 people', exact: true }).click()
    await expect(page.getByRole('main')).toContainText(name('Tomás'))
    await expect(page.locator('.conn[role="status"]')).toHaveText('Up to date')

    // Change the call: the grade is there to change, and Any clears it.
    const card = page.getByRole('article', { name: `2 × ${role}` })
    if (!(await card.getByRole('button', { name: 'Change', exact: true }).count())) await card.getByRole('button', { name: `2 × ${role}` }).click()
    await card.getByRole('button', { name: 'Change', exact: true }).click()
    const edit = page.getByRole('form', { name: `Change the call for ${role}` })
    await expect(edit.getByRole('radio', { name: 'Senior' })).toHaveAttribute('aria-checked', 'true')
    await edit.getByRole('radio', { name: 'Any' }).click()
    await edit.getByRole('button', { name: 'Save changes' }).click()
    await expect(edit).toBeHidden()
    await expect(page.locator('.conn[role="status"]')).toHaveText('Up to date')
    await expect(page.getByRole('main')).not.toContainText('Senior or above')
  })
}

test("a role nobody has as a skill suggests those near it: a skill that is part of it, said as why", async ({ browser, request }) => {
  // Proves (audit of 22 December 2026, finding 30): suggestions matched a role's words to a skill's exactly, so most roles
  // suggested nobody. Someone with a skill that is part of the role is offered under "Near it", with why, never a grade,
  // after the line that says nobody has the role itself; Pick moves them like anyone else and nothing is sent.
  const id = Date.now().toString(36)
  const role = `Foldback ${id} engineer`
  await push(request, `near-${id}`, [person(`f-${id}`, `Fiadh Near-${id}`, [`Foldback ${id}`]), person(`g-${id}`, `Gearóid Far-${id}`, [`Followspot ${id}`])])
  const job = await jobWithPhase(request, { name: `Near ${id}`, start: day(21) })
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  const form = await askForCrewOn(page, job)
  await form.getByRole('combobox', { name: 'Role' }).fill(role)
  await form.getByRole('button', { name: 'Add role' }).click()
  await asked(page)
  const call = page.locator('.call-card, li, article').filter({ hasText: role }).filter({ has: page.getByRole('button', { name: 'Offer…' }) }).last()
  await call.getByRole('button', { name: 'Offer…' }).click()
  const suggested = page.getByRole('group', { name: `Suggested for ${role}` })
  await expect(suggested).toContainText(`Nobody left to ask has ${role} as a skill.`)
  const near = suggested.getByRole('region', { name: 'Near it' })
  const hers = near.getByRole('listitem').filter({ hasText: `Fiadh Near-${id}` })
  await expect(hers).toContainText(`has Foldback ${id}`)
  await expect(hers).not.toContainText('Not graded')
  await expect(near).not.toContainText(`Gearóid Far-${id}`)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await hers.getByRole('button', { name: `Pick Fiadh Near-${id}` }).click()
  await expect(near.getByRole('listitem').filter({ hasText: `Fiadh Near-${id}` })).toHaveCount(0)
})

test("sending an offer to several people looks at each offer as it stands, and doesn't ask someone whose place has gone", async ({ browser, request }) => {
  // Proves (audit of 22 December 2026, finding 31): "Send to 2 people" kept the offers as they were when Offer was pressed, so
  // the second message still asked "are you free" of someone whose offer had since been taken back or filled. The second
  // panel now says there is nothing to send, and why.
  const id = Date.now().toString(36)
  const role = `Patch ${id}`
  const [first, second] = [`Aoife Still-${id}`, `Brían Gone-${id}`]
  await push(request, `several-${id}`, [['messages.prompt', { on: true }], person(`a-${id}`, first, [role]), person(`b-${id}`, second, [role])])
  try {
    const job = await jobWithPhase(request, { name: `Several ${id}`, start: day(22) })
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
    const form = await askForCrewOn(page, job)
    await form.getByRole('combobox', { name: 'Role' }).fill(role)
    await form.getByLabel('How many').fill('2')
    await form.getByRole('button', { name: 'Add role' }).click()
    await asked(page)
    const call = page.locator('.call-card, li, article').filter({ hasText: role }).filter({ has: page.getByRole('button', { name: 'Offer…' }) }).last()
    await call.getByRole('button', { name: 'Offer…' }).click()
    await page.getByRole('group', { name: `Suggested for ${role}` }).getByRole('button', { name: /^Pick the top 2/ }).click()
    await page.getByRole('button', { name: 'Offer to 2 people', exact: true }).click()
    const one = page.getByRole('region', { name: `Send offer to ${first}` })
    await expect(one.getByRole('heading', { level: 2 })).toHaveText(`Send to 2 people: ${first} (1 of 2)`)
    await expect(page.locator('.conn[role="status"]')).toHaveText('Up to date')
    // The second offer is taken back from somewhere else before its message is reached.
    let offer: { id: string } | undefined
    await expect(async () => {
      const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: { entity: string; data: { id: string; personId?: string } }[] }
      offer = changes.filter((c) => c.entity === 'offer' && c.data.personId === `b-${id}`).at(-1)?.data
      expect(offer).toBeTruthy()
    }).toPass({ timeout: 15_000 })
    await push(request, `several-back-${id}`, [['offer.cancel', { id: offer!.id }]])
    await page.context().setOffline(true)
    await signalBack(page.context(), page)
    await one.getByRole('button', { name: 'Done, next' }).click()
    const gone = page.getByRole('region', { name: `Nothing to send to ${second}` })
    await expect(gone).toContainText(`This offer to Brían was taken back, so there is nothing to ask them.`)
    await expect(gone.locator('textarea')).toHaveCount(0)
    await gone.getByRole('button', { name: 'Done' }).click()
    await expect(gone).toHaveCount(0)
  } finally {
    await push(request, `several-quiet-${id}`, [['messages.prompt', { on: false }]])
  }
})
