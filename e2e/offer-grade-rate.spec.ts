import { expect, test, type APIRequestContext } from '@playwright/test'
import { askForCrewOn, asked, jobWithPhase } from './ask.ts'

/**
 * The grade and day rate each person is offered a role at (ADR 0266): picked on the Offer form, each has a Grade starting at
 * theirs in the role and a Day rate starting at what the role pays for that grade, or their own where it's higher. Either
 * can be changed before Offer, and the offer is made at them.
 */

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: {
      clientId: `terms-${id}`,
      mutations: mutations.map(([name, args], i) => ({ id: `terms-${id}-${i}`, name, args, createdAt: new Date().toISOString() })),
    },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

const shots = process.env.SHOTS
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)

for (const width of [390, 1280]) {
  test(`each person picked has a grade and day rate before Offer, at ${width}px`, async ({ browser, request }) => {
    const id = `${Date.now().toString(36)}${width}`
    const role = `Audio tech ${id}`
    const adam = `Adam Fleet-${id}`
    const brid = `Bríd Nolan-${id}`
    const sam = `Sam Staff-${id}`
    const person = (pid: string, name: string, extra: Record<string, unknown> = {}) =>
      [
        'person.upsert',
        { id: pid, name, kind: 'freelancer', email: null, phone: null, skills: [role], dayRateCents: null, notes: '', department: 'Audio', ...extra },
      ] as [string, Record<string, unknown>]
    await push(request, id, [
      ['role.defaults', { role, payCents: 25000, grades: [{ grade: 4, payCents: 30000 }] }],
      person(`a-${id}`, adam, { knownAs: 'Adam Jnr' }),
      person(`b-${id}`, brid),
      person(`s-${id}`, sam, { kind: 'staff' }),
      ['person.grade', { id: `a-${id}`, skill: role, grade: 3 }],
      ['person.grade', { id: `b-${id}`, skill: role, grade: 4 }],
    ])
    const job = await jobWithPhase(request, { name: `Terms ${id}`, start: day(21) })
    const page = await (await browser.newContext({ viewport: { width, height: shots ? 2400 : 900 }, deviceScaleFactor: shots ? 2 : 1 })).newPage()

    const form = await askForCrewOn(page, job)
    await form.getByRole('combobox', { name: 'Role' }).fill(role)
    await form.getByLabel('How many').fill('4')
    await form.getByRole('button', { name: 'Add role' }).click()
    await asked(page)

    const call = page
      .locator('.call-card, li, article')
      .filter({ hasText: role })
      .filter({ has: page.getByRole('button', { name: 'Offer…' }) })
      .last()
    await call.getByRole('button', { name: 'Offer…' }).click()
    await page
      .getByRole('group', { name: `Suggested for ${role}` })
      .getByRole('button', { name: `Pick ${adam}` })
      .click()
    const picked = page.getByRole('list', { name: 'To offer it to' })
    await expect(page.locator('.offer-pending')).not.toContainText('Adam Jnr')

    // Their grade in the role, and the call's rate, since the role pays Mid as any grade.
    const grade = picked.getByRole('combobox', { name: `Grade for ${adam} as ${role}` })
    const rate = picked.getByRole('textbox', { name: `Day rate for ${adam} €` })
    await expect(grade).toHaveValue('3')
    await expect(rate).toHaveValue('250')
    // Senior is paid its own rate on Crew › Roles: the rate follows the grade until one is typed.
    await grade.selectOption({ label: 'Senior' })
    await expect(rate).toHaveValue('300')
    // What that makes the offer is read back beside the fields, and follows them (Colly, 10 December 2026).
    const offered = picked.getByRole('status', { name: `What ${adam} is offered` })
    await expect(offered).toContainText('Adam Jnr is offered')
    await expect(offered).toContainText('€300 a day')
    await rate.fill('')
    await expect(offered).toContainText('Rate to agree')
    await rate.fill('abc')
    await expect(offered).toContainText('Not a rate yet')
    await rate.fill('300')
    await expect(offered).toContainText('€300 a day')

    await page
      .getByRole('group', { name: `Suggested for ${role}` })
      .getByRole('button', { name: `Pick ${brid}` })
      .click()
    await expect(picked.getByRole('combobox', { name: `Grade for ${brid} as ${role}` })).toHaveValue('4')
    const bridRate = picked.getByRole('textbox', { name: `Day rate for ${brid} €` })
    await expect(bridRate).toHaveValue('300')
    await bridRate.fill('320')
    await expect(picked.getByRole('status', { name: `What ${brid} is offered` })).toContainText('€320 a day')
    // Staff are told no rate, and the line says so where the rate box would be.
    await page.getByRole('combobox', { name: 'Offer to someone else too' }).fill(sam)
    await page.getByRole('option', { name: new RegExp(sam) }).click()
    await expect(picked.getByRole('textbox', { name: `Day rate for ${sam} €` })).toHaveCount(0)
    await expect(picked.getByRole('status', { name: `What ${sam} is offered` })).toContainText('No rate')
    await expect(picked.getByRole('status', { name: `What ${sam} is offered` })).toContainText('Staff are paid through payroll')
    // On a desk each person is one line: the fields, the figure and Take off level with each other.
    if (width >= 1200) {
      const mid = async (l: import('@playwright/test').Locator) => (await l.boundingBox().then((b) => b!.y + b!.height / 2))
      const y = await mid(bridRate)
      for (const part of [picked.getByRole('combobox', { name: `Grade for ${brid} as ${role}` }), picked.getByRole('status', { name: `What ${brid} is offered` }), picked.getByRole('button', { name: `Take ${brid} off` })])
        expect(Math.abs((await mid(part)) - y)).toBeLessThan(24)
    }
    // Above the call's rate: the margin is said.
    await expect(picked).toContainText("€320 a day is above this call's €250, so the margin may be less.")
    // Every field fits the screen, a thumb high.
    for (const field of await picked.locator('select, .unit-box').all()) {
      const box = (await field.boundingBox())!
      expect(box.x + box.width).toBeLessThanOrEqual(width)
      expect(box.height).toBeGreaterThanOrEqual(44)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    if (shots) await page.locator('.offer-form').filter({ has: picked }).screenshot({ path: `${shots}/1-grade-and-rate-${width}.png` })

    await page.getByRole('button', { name: 'Offer to 3 people', exact: true }).click()
    await expect(page.locator('.conn[role="status"]')).toHaveText('Up to date')
    // Each row says the grade they're on and the rate, where it isn't the call's.
    const card = page.getByRole('article', { name: `4 × ${role}` })
    const adamRow = card.locator('li').filter({ hasText: adam })
    await expect(adamRow).toContainText('Senior')
    await expect(adamRow).toContainText('at €300')
    await expect(card.locator('li').filter({ hasText: brid })).toContainText('at €320')
    if (shots) await card.screenshot({ path: `${shots}/2-offered-${width}.png` })

    // Its role taken off again, so it isn't left among the calls needing crew that the specs after it look through.
    const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: { entity: string; id: string; data: { role?: string } | null }[] }
    const made = changes.filter((c) => c.entity === 'crewCall' && c.data?.role === role).map((c) => c.id)
    expect(made.length).toBeGreaterThan(0)
    await push(request, `${id}-off`, [...new Set(made)].map((callId) => ['call.cancel', { id: callId }] as [string, Record<string, unknown>]))
  })
}
