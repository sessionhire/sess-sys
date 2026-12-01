import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * Crew › Skills (ADR 0234, step 2): every skill with how many are left to grade, and one skill's people graded side by
 * side, a press each. Someone who does it but isn't listed is added from the same page.
 */

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `across-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `across-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

const shots = process.env.SHOTS
const person = (id: string, name: string, skills: string[], department: string) =>
  ['person.upsert', { id, name, kind: 'freelancer', email: null, phone: null, skills, dayRateCents: null, notes: '', department }] as [string, Record<string, unknown>]

for (const width of [390, 320, 1280]) {
  test(`one skill is graded across everyone who does it, at ${width}px`, async ({ browser, request }) => {
    const id = `${Date.now().toString(36)}${width}`
    const skill = `Flying ${id}`
    await push(request, id, [
      person(`a-${id}`, `Aoife Across-${id}`, [skill, 'LX op'], 'Lighting'),
      person(`c-${id}`, `Cian Across-${id}`, [skill.toLowerCase()], 'Audio'),
      person(`t-${id}`, `Tomás Across-${id}`, [skill], 'Lighting'),
      person(`n-${id}`, `Niamh Across-${id}`, ['LX op'], 'Video'),
      ['person.grade', { id: `t-${id}`, skill, grade: 5 }],
    ])
    const page = await (await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: shots ? 2 : 1 })).newPage()
    await page.goto('/#crew/skills')
    await expect(page.getByRole('status').first()).toHaveText('Up to date')
    await expect(page.getByRole('heading', { level: 1, name: 'Skills' })).toBeVisible()

    // The list says who has each skill and how many are left to grade, whatever its spelling on each person.
    const list = page.getByRole('region', { name: 'Skills on the crew list' })
    const row = list.getByRole('link', { name: new RegExp(`^${skill}`) })
    await expect(row).toContainText('3 people')
    await expect(row).toContainText('2 to grade')
    if (shots && width !== 320) await page.screenshot({ path: `${shots}/3-skills-${width}.png` })
    await row.click()

    // Its own page: everyone who does it, by name, each with the five grades.
    await expect(page.getByRole('heading', { level: 1, name: skill })).toBeVisible()
    await expect(page.getByRole('main')).toContainText('3 people have it · 1 graded')
    const rows = page.getByRole('region', { name: `Everyone who does ${skill}` })
    await expect(rows.getByRole('listitem')).toHaveCount(3)
    await expect(rows.getByRole('listitem').nth(0)).toContainText(`Aoife Across-${id}`)
    await expect(rows.getByRole('listitem').nth(0)).toContainText(`Lighting · no jobs as ${skill} yet`)
    await expect(rows.getByRole('listitem').nth(2)).toContainText('Lead: runs the department on a job.')
    const aoife = rows.getByRole('radiogroup', { name: `Grade for Aoife Across-${id} as ${skill}` })
    await expect(aoife.getByRole('radio')).toHaveText(['Trainee', 'Junior', 'Mid', 'Senior', 'Lead'])
    // Every grade fits the screen, a thumb high, with no word cut short and nothing scrolling sideways.
    for (const radio of await aoife.getByRole('radio').all()) {
      const box = (await radio.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(width)
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(await radio.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)

    // One press grades that person, says so on their row, and the rows stay where they are.
    await aoife.getByRole('radio', { name: 'Senior' }).click()
    await expect(aoife.getByRole('radio', { name: 'Senior' })).toHaveAttribute('aria-checked', 'true')
    await expect(rows.getByRole('listitem').nth(0).getByRole('status')).toHaveText('Saved')
    await expect(rows.getByRole('listitem').nth(0)).toContainText('Senior: does it on their own on any job.')
    await expect(page.getByRole('main')).toContainText('3 people have it · 2 graded')
    // Arrow keys move and choose within one person's grades.
    const cian = rows.getByRole('radiogroup', { name: `Grade for Cian Across-${id} as ${skill}` })
    await cian.getByRole('radio', { name: 'Trainee' }).focus()
    await page.keyboard.press('ArrowRight')
    await expect(cian.getByRole('radio', { name: 'Trainee' })).toHaveAttribute('aria-checked', 'true')
    await page.keyboard.press('ArrowRight')
    await expect(cian.getByRole('radio', { name: 'Junior' })).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByRole('main')).toContainText('3 people have it · all graded')
    if (shots && width !== 320) await page.screenshot({ path: `${shots}/4-one-skill-${width}.png`, fullPage: true })

    // A grade is cleared from its row.
    await rows.getByRole('button', { name: `Clear Cian Across-${id}'s grade` }).click()
    await expect(rows.getByRole('listitem').nth(1)).toContainText('Not graded yet.')

    // Someone who does it but isn't listed is added here: it goes on their skills, not graded.
    const add = page.getByRole('combobox', { name: `Add someone to ${skill}` })
    await add.fill(`Niamh Across-${id}`)
    await page.getByRole('option', { name: new RegExp(`^Niamh Across-${id}`) }).click()
    await expect(rows.getByRole('listitem')).toHaveCount(4)
    await expect(rows.getByRole('listitem').nth(2)).toContainText(`Niamh Across-${id}`)
    await expect(rows.getByRole('listitem').nth(2)).toContainText('Not graded yet.')
    await expect(page.getByRole('region', { name: `Add someone to ${skill}` }).getByRole('status')).toContainText(`Added Niamh Across-${id}.`)

    // It's on her page, with the way back to everyone who does it.
    await page.goto(`/#crew/person/n-${id}/details`)
    const card = page.getByRole('region', { name: 'Skills and grades' })
    await card.getByRole('button', { name: `${skill} Not graded` }).click()
    await card.getByRole('link', { name: `Everyone as ${skill}` }).click()
    await expect(page.getByRole('heading', { level: 1, name: skill })).toBeVisible()
    // After a reload the grades given are still there.
    await page.reload()
    await expect(page.getByRole('status').first()).toHaveText('Up to date')
    await expect(rows.getByRole('radiogroup', { name: `Grade for Aoife Across-${id} as ${skill}` }).getByRole('radio', { name: 'Senior' })).toHaveAttribute('aria-checked', 'true')
  })
}

test('a usual role nobody has yet opens ready to add the first person', async ({ page, request }) => {
  const id = Date.now().toString(36)
  await push(request, id, [person(`s-${id}`, `Saoirse Across-${id}`, [], 'Staging')])
  await page.goto('/#crew/skills')
  await expect(page.getByRole('status').first()).toHaveText('Up to date')
  await page.getByRole('region', { name: 'Roles nobody has yet' }).getByRole('link', { name: 'Stage manager', exact: true }).click()
  await expect(page.getByRole('main')).toContainText('Nobody on the crew list has Stage manager yet.')
  await page.getByRole('combobox', { name: 'Add someone to Stage manager' }).fill(`Saoirse Across-${id}`)
  await page.getByRole('option', { name: new RegExp(`^Saoirse Across-${id}`) }).click()
  await page.getByRole('radiogroup', { name: `Grade for Saoirse Across-${id} as Stage manager` }).getByRole('radio', { name: 'Mid' }).click()
  await expect(page.getByRole('main')).toContainText('1 person has it · all graded')
})
