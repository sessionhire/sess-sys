import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * Grades on skills (ADR 0234): each skill on a person's page is a button with its grade; pressing one opens its five grades
 * in the page, and a press on a grade saves at once and says so. The level is no longer shown or set.
 */

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `grades-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `grades-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

const shots = process.env.SHOTS

for (const width of [390, 320]) {
  test(`a person's skills are graded one press each, at ${width}px`, async ({ browser, request }) => {
    const id = `${Date.now().toString(36)}${width}`
    await push(request, id, [
      ['person.upsert', { id: `a-${id}`, name: `Aoife Grades-${id}`, kind: 'freelancer', email: null, phone: null, skills: ['LX op', 'Avo op', 'LX network', 'LED tech'], dayRateCents: null, notes: '', department: 'Lighting' }],
      ['person.grade', { id: `a-${id}`, skill: 'LX op', grade: 4 }],
      ['person.grade', { id: `a-${id}`, skill: 'Avo op', grade: 5 }],
      ['person.grade', { id: `a-${id}`, skill: 'LX network', grade: 3 }],
    ])
    const page = await (await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: shots ? 2 : 1 })).newPage()
    await page.goto(`/#crew/person/a-${id}/details`)
    await expect(page.getByRole('status').first()).toHaveText('Up to date')
    const card = page.getByRole('region', { name: 'Skills and grades' })
    await expect(card).toContainText('Press a skill to grade it: 3 of 4 graded.')
    // Each skill says its grade in words; one not graded says so.
    await expect(card.getByRole('button', { name: 'LX op Senior' })).toBeVisible()
    await expect(card.getByRole('button', { name: 'Avo op Lead' })).toBeVisible()
    const led = card.getByRole('button', { name: 'LED tech Not graded' })
    await expect(led).toHaveAttribute('aria-expanded', 'false')
    // No level anywhere on their page.
    await expect(page.getByRole('main')).not.toContainText(/Level \d/)
    await expect(page.getByLabel(/^Level/)).toHaveCount(0)
    if (shots && width === 390) await card.screenshot({ path: `${shots}/1-skills-phone.png` })

    // Pressing a skill opens its grades in the page, under the list: nothing floats over the page or scrolls inside it.
    await led.click()
    const grades = card.getByRole('radiogroup', { name: 'Grade for Aoife as LED tech' })
    await expect(grades.getByRole('radio')).toHaveText(['Trainee', 'Junior', 'Mid', 'Senior', 'Lead'])
    await expect(card).toContainText('Not graded yet. No jobs with us as LED tech yet.')
    // All five fit the phone, each big enough for a thumb.
    for (const radio of await grades.getByRole('radio').all()) {
      const box = (await radio.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(width)
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(await radio.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)

    // One press grades it, says what the grade means, and says it's saved.
    await grades.getByRole('radio', { name: 'Mid' }).click()
    await expect(grades.getByRole('radio', { name: 'Mid' })).toHaveAttribute('aria-checked', 'true')
    await expect(card.getByRole('status')).toHaveText('Saved')
    await expect(card).toContainText('Mid: does it on their own on a straightforward job.')
    await expect(card.getByRole('button', { name: 'LED tech Mid' })).toHaveAttribute('aria-expanded', 'true')
    await expect(card).toContainText('Press a skill to change its grade.')
    if (shots && width === 390) await card.screenshot({ path: `${shots}/2-grading-phone.png` })

    // The arrow keys move through the grades and choose, as a radio group does.
    await grades.getByRole('radio', { name: 'Mid' }).press('ArrowRight')
    await expect(grades.getByRole('radio', { name: 'Senior' })).toBeFocused()
    await expect(grades.getByRole('radio', { name: 'Senior' })).toHaveAttribute('aria-checked', 'true')
    await expect(card.getByRole('button', { name: 'LED tech Senior' })).toBeVisible()

    // A grade can be cleared, and stays so after a reload.
    await card.getByRole('button', { name: 'Clear the grade' }).click()
    await expect(card.getByRole('button', { name: 'LED tech Not graded' })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('status').first()).toHaveText('Up to date')
    await expect(card.getByRole('button', { name: 'LED tech Not graded' })).toBeVisible()
    await expect(card.getByRole('button', { name: 'LX op Senior' })).toBeVisible()

    // The crew list says each skill's grade beside it.
    await page.goto('/#crew/people')
    await page.getByRole('searchbox').first().fill(`Grades-${id}`)
    await expect(page.getByRole('main').getByRole('link', { name: new RegExp(`^Aoife Grades-${id}`) })).toContainText('LX op (Senior), Avo op (Lead), LX network (Mid), LED tech')
  })
}

test('an old level stands for a first grade until the office grades the skill', async ({ browser, request }) => {
  const id = Date.now().toString(36)
  await push(request, id, [['person.upsert', { id: `b-${id}`, name: `Brian Grades-${id}`, kind: 'freelancer', email: null, phone: null, skills: ['Audio', 'Rigger'], dayRateCents: null, notes: '', level: 5 }]])
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await page.goto(`/#crew/person/b-${id}/details`)
  await expect(page.getByRole('status').first()).toHaveText('Up to date')
  const card = page.getByRole('region', { name: 'Skills and grades' })
  // Level 5 reads as Senior on each skill, never Lead.
  await expect(card.getByRole('button', { name: 'Audio Senior' })).toBeVisible()
  await expect(card.getByRole('button', { name: 'Rigger Senior' })).toBeVisible()
  // Graded by the office, that one is the office's; the other still goes by the old level.
  await card.getByRole('button', { name: 'Audio Senior' }).click()
  await card.getByRole('radio', { name: 'Lead' }).click()
  await expect(card.getByRole('button', { name: 'Audio Lead' })).toBeVisible()
  await expect(card.getByRole('button', { name: 'Rigger Senior' })).toBeVisible()
})
