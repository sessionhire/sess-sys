import { addDays, DEBRIEF_ASK_DAYS, newId, type CommandInput, type CommandName, type Debrief, type Mutation } from '@sh/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { scratchDb } from './scratch-db.ts'

/**
 * A job's debrief from the crew chief's own link (ADR 0257, step 3): the
 * contact on the day of a job that's over finds "How it went" on their
 * page, answers the three questions or says it all went to plan, and the
 * office has it as theirs; it's not offered to anyone else, before the
 * job's last day or after a month, and nothing is sent to anyone.
 */

const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn()
})

const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })
const m = <N extends CommandName>(name: N, args: CommandInput<N>): Mutation => ({ id: newId(), name, args, createdAt: new Date().toISOString() }) as Mutation

async function show({ start = addDays(today, -2), end = addDays(today, -1) }: { start?: string; end?: string } = {}) {
  const db = await scratchDb()
  const app = await buildApp({ db })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  const send = async (...mutations: Mutation[]) => {
    const res = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations } })
    for (const r of res.json().results) expect(r.status === 'applied' ? 'applied' : JSON.stringify(r)).toBe('applied')
  }
  const person = (id: string, name: string) =>
    m('person.upsert', { id, name, kind: 'freelancer', email: `${id}@example.com`, phone: null, skills: [], dayRateCents: 30000, notes: '' })
  await send(
    m('project.create', { id: 'harbour', name: 'Harbour Lights', clientId: null, venueId: null, status: 'confirmed', kind: 'gig', notes: '' }),
    m('phase.add', { id: 'harbour-show', projectId: 'harbour', name: 'Show', start, end, venueId: null, notes: '' }),
    person('aoife', 'Aoife Brennan'),
    person('dara', 'Dara Quinn'),
    m('phase.update', { id: 'harbour-show', contactId: 'aoife' }),
  )
  const token = async (id: string) => (await db.query<{ link_token: string }>('SELECT link_token FROM people WHERE id = $1', [id])).rows[0]!.link_token
  const page = async (url: string) => {
    const res = await app.inject({ url })
    return { status: res.statusCode, html: res.body.replace(/&#39;/g, "'"), to: res.headers.location as string | undefined }
  }
  const post = async (url: string, form: Record<string, string>) => {
    const res = await app.inject({
      method: 'POST',
      url,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams(form).toString(),
    })
    return { status: res.statusCode, to: res.headers.location as string | undefined, html: res.body.replace(/&#39;/g, "'") }
  }
  const debriefs = async (): Promise<Debrief[]> => {
    const res = await app.inject({ url: '/api/sync/pull?after=0' })
    const last = new Map<string, Debrief | null>()
    for (const c of res.json().changes) if (c.entity === 'debrief') last.set(c.id, c.data)
    return [...last.values()].filter((d): d is Debrief => !!d)
  }
  return { app, db, send, token, page, post, debriefs }
}

describe("a job's debrief from the crew chief's link", () => {
  it('is offered to the contact on the day once the job is over, saved as theirs, and changed in place', async () => {
    const { token, page, post, debriefs } = await show()
    const aoife = await token('aoife')
    const home = await page(`/f/${aoife}`)
    expect(home.html).toContain('How it went')
    expect(home.html).toContain(`/f/${aoife}/debrief/harbour`)
    expect(home.html).toContain('Say how Harbour Lights went')

    const form = await page(`/f/${aoife}/debrief/harbour`)
    expect(form.status).toBe(200)
    expect(form.html).toContain('What went wrong, or nearly did?')
    expect(form.html).toContain('It all went to plan')

    const saved = await post(`/f/${aoife}/debrief/harbour`, { answer: 'save', wrong: ' The hazer ran dry ', unused: '', venue: 'Load in by the river gate' })
    expect(saved.status).toBe(303)
    expect((await page(saved.to!)).html).toContain('Thanks, the office has it.')
    expect(await debriefs()).toMatchObject([{ jobId: 'harbour', by: 'aoife', wrong: 'The hazer ran dry', unused: '', venue: 'Load in by the river gate' }])

    // Theirs now: the page says so and the form opens with it, to change, not to say it went to plan.
    expect((await page(`/f/${aoife}`)).html).toContain('Said · Change')
    const again = await page(`/f/${aoife}/debrief/harbour`)
    expect(again.html).toContain('The hazer ran dry')
    expect(again.html).not.toContain('It all went to plan')
    await post(`/f/${aoife}/debrief/harbour`, { answer: 'save', wrong: 'The hazer ran dry', unused: '4 XLRs', venue: '' })
    const after = await debriefs()
    expect(after).toHaveLength(1)
    expect(after[0]).toMatchObject({ by: 'aoife', unused: '4 XLRs', venue: '' })
  })

  it('takes "It all went to plan" as blank answers, whatever was typed', async () => {
    const { token, page, post, debriefs } = await show()
    const aoife = await token('aoife')
    const said = await post(`/f/${aoife}/debrief/harbour`, { answer: 'plan', wrong: 'half typed' })
    expect((await page(said.to!)).html).toContain('all went to plan')
    expect(await debriefs()).toMatchObject([{ by: 'aoife', wrong: '', unused: '', venue: '' }])
    expect((await page(`/f/${aoife}`)).html).toContain('All went to plan · Change')
  })

  it("isn't offered to anyone else, before the job's last day, or a month after it", async () => {
    const other = await show()
    const dara = await other.token('dara')
    expect((await other.page(`/f/${dara}`)).html).not.toContain('id="debriefs"')
    const turned = await other.post(`/f/${dara}/debrief/harbour`, { answer: 'save', wrong: 'Not mine to say' })
    expect(turned.status).toBe(303)
    expect((await other.page(turned.to!)).html).toContain("isn't one to say how it went of here")
    expect(await other.debriefs()).toEqual([])

    const running = await show({ start: addDays(today, -1), end: addDays(today, 1) })
    expect((await running.page(`/f/${await running.token('aoife')}`)).html).not.toContain('id="debriefs"')

    const long = await show({ start: addDays(today, -DEBRIEF_ASK_DAYS - 2), end: addDays(today, -DEBRIEF_ASK_DAYS - 1) })
    const aoife = await long.token('aoife')
    expect((await long.page(`/f/${aoife}`)).html).not.toContain('id="debriefs"')
    expect((await long.page(`/f/${aoife}/debrief/harbour`)).status).toBe(303)
  })
})
