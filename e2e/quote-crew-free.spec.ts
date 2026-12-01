import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * Who is free for a quote's crew line (ADR 0234, step 4): under the line, how many do the role at the grade its call needs
 * and have nothing in the way on its days; amber when too few or none, quiet when enough, and nothing for a role nobody
 * has as a skill until the line is opened.
 */

async function push(request: APIRequestContext, id: string, mutations: [string, Record<string, unknown>][]) {
  const res = await request.post('/api/sync/push', {
    data: { clientId: `free-${id}`, mutations: mutations.map(([name, args], i) => ({ id: `free-${id}-${i}`, name, args, createdAt: new Date().toISOString() })) },
  })
  const { results } = (await res.json()) as { results: { status: string; reason?: { message: string } }[] }
  expect(results.map((r) => r.reason?.message ?? r.status)).toEqual(mutations.map(() => 'applied'))
}

const shots = process.env.SHOTS
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const person = (id: string, name: string, skills: string[]) =>
  ['person.upsert', { id, name, kind: 'freelancer', email: null, phone: null, skills, dayRateCents: null, notes: '', department: 'Lighting' }] as [string, Record<string, unknown>]
const line = (id: string, what: string, ref: string | null, qty: number) => ({ id, kind: 'crew', what, ref, group: 'Crew', qty, days: 1, unitCents: 30_000, vat: '23', per: 'day' })

for (const width of [390, 320, 1280]) {
  test(`a quote's crew line says who is free at the grade, at ${width}px`, async ({ browser, request }) => {
    const id = `${Date.now().toString(36)}${width}`
    const [lx, rig, sound, odd] = [`Desk op ${id}`, `Rigger ${id}`, `Sound op ${id}`, `Juggler ${id}`]
    const name = (first: string) => `${first} Free-${id}`
    const call = (cid: string, role: string, needed: number, gradeNeeded?: number) =>
      ['call.create', { id: cid, projectId: `job-${id}`, phaseId: `ph-${id}`, project: `Free ${id}`, phase: 'Show', venue: '', role, start: day(30), end: day(30), callTime: null, needed, dayRateCents: null, details: '', replyBy: null, ...(gradeNeeded ? { gradeNeeded } : {}) }] as [string, Record<string, unknown>]
    await push(request, id, [
      person(`t-${id}`, name('Tomás'), [lx, rig]),
      person(`a-${id}`, name('Aoife'), [lx, rig]),
      person(`s-${id}`, name('Seán'), [lx]),
      person(`o-${id}`, name('Orla'), [lx, sound]),
      ['person.grade', { id: `t-${id}`, skill: lx, grade: 5 }],
      ['person.grade', { id: `a-${id}`, skill: lx, grade: 4 }],
      ['person.grade', { id: `o-${id}`, skill: lx, grade: 4 }],
      ['person.grade', { id: `s-${id}`, skill: lx, grade: 3 }],
      ['person.grade', { id: `t-${id}`, skill: rig, grade: 2 }],
      // Orla is away on the day.
      ['unavailability.add', { id: `away-${id}`, personId: `o-${id}`, start: day(30), end: day(30), note: '' }],
      ['project.create', { id: `job-${id}`, name: `Free ${id}`, clientId: null, venueId: null, status: 'enquiry', notes: '' }],
      ['phase.add', { id: `ph-${id}`, projectId: `job-${id}`, name: 'Show', start: day(30), end: day(30), venueId: null, notes: '' }],
      call(`lx-${id}`, lx, 2, 4),
      call(`rig-${id}`, rig, 3, 4),
      call(`snd-${id}`, sound, 1),
      [
        'quote.save',
        {
          id: `q-${id}`,
          projectId: `job-${id}`,
          lines: [line(`l1-${id}`, `${lx} (Show)`, `lx-${id}`, 2), line(`l2-${id}`, `${rig} (Show)`, `rig-${id}`, 3), line(`l3-${id}`, `${sound} (Show)`, `snd-${id}`, 1), line(`l4-${id}`, odd, null, 1), line(`l5-${id}`, rig, null, 2)],
          discountPct: 0,
          notes: '',
        },
      ],
    ])
    const page = await (await browser.newContext({ viewport: { width, height: shots ? 2600 : 844 }, deviceScaleFactor: shots ? 2 : 1 })).newPage()
    await page.goto(`/#jobs/job-${id}/quote`)
    await expect(page.locator('.conn')).toHaveText('Up to date')
    const draft = page.getByRole('form', { name: 'Version 1, a draft' })
    const rows = draft.locator('.quote-line-row')

    // Enough at the grade and free: said quietly, with who.
    await expect(rows.nth(0).locator('.kit-note')).toHaveText('2 free at Senior or above on its days, for the 2 needed: Tomás and Aoife.')
    await expect(rows.nth(0).locator('.kit-note')).toHaveClass(/hint/)
    // Nobody at the grade: amber, and who else could do it is counted.
    await expect(rows.nth(1).locator('.kit-note')).toHaveText(`Nobody who does ${rig} at Senior or above is free on its days. 2 more are free below the grade or not graded yet.`)
    await expect(rows.nth(1).locator('.kit-note')).toHaveClass(/warn-line/)
    // The only one who does it is away: amber.
    await expect(rows.nth(2).locator('.kit-note')).toHaveText(`Nobody who does ${sound} is free on its days.`)
    // A role nobody has as a skill says nothing until its line is opened.
    await expect(rows.nth(3).locator('.kit-note')).toHaveCount(0)
    // A line typed in, with no call: the job's days, at any grade.
    await expect(rows.nth(4).locator('.kit-note')).toHaveText("2 free on the job's days, for the 2 needed: Tomás and Aoife.")
    // Nothing is cut off or pushed sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    for (const note of await draft.locator('.kit-note').all()) {
      const box = (await note.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(width)
    }
    if (shots && width !== 320) await draft.getByRole('group', { name: 'Crew' }).screenshot({ path: `${shots}/9-quote-crew-${width}.png` })

    // Opened, the role nobody has says so and links to where they're added.
    await rows.nth(3).getByRole('button', { name: /Line 4/ }).first().click()
    const none = draft.locator('.quote-line-row.open .kit-note')
    await expect(none).toContainText(`Nobody has ${odd} as a skill yet`)
    await expect(none.getByRole('link', { name: 'Add the people who do it' })).toHaveAttribute('href', `#crew/skills/${encodeURIComponent(odd)}`)

    // Someone booked elsewhere that day is no longer free: one of two, in amber.
    await push(request, `${id}b`, [
      ['project.create', { id: `other-${id}`, name: `Elsewhere ${id}`, clientId: null, venueId: null, status: 'confirmed', notes: '' }],
      ['phase.add', { id: `oph-${id}`, projectId: `other-${id}`, name: 'Show', start: day(30), end: day(30), venueId: null, notes: '' }],
      ['call.create', { id: `oc-${id}`, projectId: `other-${id}`, phaseId: `oph-${id}`, project: `Elsewhere ${id}`, phase: 'Show', venue: '', role: lx, start: day(30), end: day(30), callTime: null, needed: 1, dayRateCents: null, details: '', replyBy: null }],
      ['offer.send', { id: `oo-${id}`, callId: `oc-${id}`, personId: `a-${id}`, override: false }],
    ])
    await expect(rows.nth(0).locator('.kit-note')).toHaveText('Only 1 of the 2 needed is free at Senior or above on its days: Tomás. 1 more is free below the grade or not graded yet.')
    await expect(rows.nth(0).locator('.kit-note')).toHaveClass(/warn-line/)
  })
}
