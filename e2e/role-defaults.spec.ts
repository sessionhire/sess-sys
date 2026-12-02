import { expect, test, type APIRequestContext } from '@playwright/test'
import { askForCrewOn, asked, jobWithPhase } from './ask.ts'

/**
 * Crew › Roles (ADR 0235): a role is set up once, with its price to the client, its crew's day rate, the grade it needs,
 * its department and its certificates, and Add a role on a job starts from them.
 */

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `roles-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `roles-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

const shots = process.env.SHOTS
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

for (const width of [390, 320, 1280]) {
  test(`a role is set up once and Add a role starts from it, at ${width}px`, async ({ browser, request }) => {
    const id = `${Date.now().toString(36)}${width}`
    const role = `Flyman ${id}`
    await push(request, id, [['price.role', { role, dayCents: 38000 }]])
    const page = await (await browser.newContext({ viewport: { width, height: shots ? 1800 : 844 }, deviceScaleFactor: shots ? 2 : 1 })).newPage()
    await page.goto('/#crew/roles')
    await expect(page.getByRole('status').first()).toHaveText('Up to date')
    await expect(page.getByRole('heading', { level: 1, name: 'Roles' })).toBeVisible()

    // The list says what each role has set, and opens the role's own page.
    const row = page.getByRole('region', { name: 'Roles' }).getByRole('link', { name: new RegExp(`^${role}`) })
    await expect(row).toContainText('€380.00 to the client')
    await row.click()
    await expect(page.getByRole('heading', { level: 1, name: role })).toBeVisible()
    const form = page.getByRole('form', { name: `What ${role} starts with` })
    await expect(form.getByLabel('Price a day to the client, €', { exact: true })).toHaveValue('380')

    // A press with nothing changed says so, rather than doing nothing.
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form.getByRole('alert')).toContainText('Nothing to save')

    // Set once: what its crew are asked for at, the grade, the department and a certificate.
    await form.getByLabel('Day rate to crew, €', { exact: true }).fill('250')
    // A grade with a price and a day rate of its own (ADR 0236): the others show the role's as what they take.
    await expect(form.getByLabel('Senior: day rate to crew, €')).toHaveAttribute('placeholder', '250')
    await form.getByLabel('Lead: price a day to the client, €').fill('480')
    await form.getByLabel('Lead: day rate to crew, €').fill('320')
    await form.getByRole('radio', { name: 'Senior' }).click()
    await form.getByLabel('Department').selectOption({ label: 'Lighting' })
    await form.getByLabel('Working at height').check()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    if (shots && width !== 320) await page.getByRole('main').screenshot({ path: `${shots}/12-one-role-${width}.png` })
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
    await expect(page.locator('.conn[role="status"]')).toHaveText('Up to date')

    // Back on the list, the role says all of it.
    await page.goto('/#crew/roles')
    await expect(row).toContainText('€380.00 to the client · €250.00 to crew · 1 grade at its own rates · Senior or above · Lighting · needs working at height')
    if (shots && width !== 320) await page.getByRole('region', { name: 'Roles' }).screenshot({ path: `${shots}/11-roles-${width}.png` })

    // Add a role on a job starts from them once the role is typed, and each can still be changed there.
    const job = await jobWithPhase(request, { name: `Roles ${id}`, start: day(25) })
    const add = await askForCrewOn(page, job)
    await expect(add.getByLabel('Day rate €')).toHaveValue('')
    await add.getByRole('combobox', { name: 'Role' }).fill(role)
    await expect(add.getByLabel('Day rate €')).toHaveValue('250')
    await expect(add.getByRole('radio', { name: 'Senior' })).toHaveAttribute('aria-checked', 'true')
    await expect(add.getByLabel('Department')).toHaveValue('Lighting')
    await expect(add.getByLabel('Working at height')).toBeChecked()
    // The grade picked here picks the day rate, until one is typed.
    await add.getByRole('radio', { name: 'Lead' }).click()
    await expect(add.getByLabel('Day rate €')).toHaveValue('320')
    await add.getByRole('radio', { name: 'Senior' }).click()
    await expect(add.getByLabel('Day rate €')).toHaveValue('250')
    await add.getByLabel('Day rate €').fill('275')
    await add.getByRole('button', { name: 'Add role' }).click()
    await asked(page)
    const card = page.getByRole('article', { name: `1 × ${role}` })
    await card.getByRole('button', { name: `1 × ${role}` }).click()
    await expect(card).toContainText('€275')
    await expect(card).toContainText('Lighting · needs working at height · Senior or above')

    // A role not in the list is set up from the list's own field.
    await page.goto('/#crew/roles')
    const fresh = `Spot op ${id}`
    await page.getByRole('form', { name: 'Add a role' }).getByRole('combobox', { name: 'Role' }).fill(fresh)
    await page.getByRole('form', { name: 'Add a role' }).getByRole('combobox', { name: 'Role' }).press('Escape')
    await page.getByRole('button', { name: 'Set this role up' }).click()
    await expect(page.getByRole('heading', { level: 1, name: fresh })).toBeVisible()
  })
}
