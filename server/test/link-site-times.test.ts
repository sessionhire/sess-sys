import { addDays, newId, type CommandInput, type CommandName, type Mutation, type SiteTime } from '@sh/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { scratchDb } from './scratch-db.ts'

/**
 * Hours on site from a freelancer's own link (ADR 0284): on a day they're
 * booked, "On site today" on their page takes a press as they get there and
 * one as they leave; the office has both. Nobody else's booking, and
 * nothing sent to anyone.
 */

const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn()
})

const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })
const m = <N extends CommandName>(name: N, args: CommandInput<N>): Mutation => ({ id: newId(), name, args, createdAt: new Date().toISOString() }) as Mutation

async function show() {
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
  const booked = (id: string, personId: string) => [
    m('offer.send', { id, callId: 'crew', personId, override: false }),
    m('offer.respond', { id, answer: 'accept', days: null, note: '' }),
    m('offer.confirm', { id }),
  ]
  await send(
    m('project.create', { id: 'harbour', name: 'Harbour Lights', clientId: null, venueId: null, status: 'confirmed', kind: 'gig', notes: '' }),
    m('phase.add', { id: 'show', projectId: 'harbour', name: 'Show', start: addDays(today, -1), end: addDays(today, 1), venueId: null, notes: '' }),
    person('aoife', 'Aoife Brennan'),
    person('dara', 'Dara Quinn'),
    m('call.create', {
      id: 'crew',
      projectId: 'harbour',
      phaseId: 'show',
      project: 'Harbour Lights',
      phase: 'Show',
      venue: '',
      role: 'Stage hand',
      start: addDays(today, -1),
      end: addDays(today, 1),
      callTime: '08:00',
      needed: 2,
      dayRateCents: 30000,
      details: '',
      replyBy: null,
    }),
    ...booked('aoife-crew', 'aoife'),
    ...booked('dara-crew', 'dara'),
  )
  const token = async (id: string) => (await db.query<{ link_token: string }>('SELECT link_token FROM people WHERE id = $1', [id])).rows[0]!.link_token
  const page = async (url: string) => (await app.inject({ url })).body.replace(/&#39;/g, "'")
  const post = async (url: string, form: Record<string, string>) => {
    const res = await app.inject({
      method: 'POST',
      url,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams(form).toString(),
    })
    return { status: res.statusCode, to: res.headers.location as string | undefined }
  }
  const said = async (id: string): Promise<SiteTime | undefined> => {
    const res = await app.inject({ url: '/api/sync/pull?after=0' })
    let last: SiteTime | undefined
    for (const c of res.json().changes) if (c.entity === 'siteTime' && c.id === id) last = c.data
    return last
  }
  return { token, page, post, said }
}

describe('hours on site from a link', () => {
  it('takes a press as they get there and one as they leave', async () => {
    const { token, page, post, said } = await show()
    const aoife = await token('aoife')
    expect(await page(`/f/${aoife}`)).toContain('On site today')
    expect(await page(`/f/${aoife}`)).toContain("I'm here")
    const here = await post(`/f/${aoife}/hours/aoife-crew`, { stamp: 'arrived' })
    expect(here.status).toBe(303)
    expect(here.to).toContain('m=hours-arrived')
    const first = await said(`aoife-crew.${today}`)
    expect(first).toMatchObject({ personId: 'aoife', jobId: 'harbour', by: 'aoife', left: null })
    expect(first?.arrived).toMatch(/^\d\d:\d\d$/)
    expect(await page(`/f/${aoife}`)).toContain('Finished for the day')
    expect((await post(`/f/${aoife}/hours/aoife-crew`, { stamp: 'left' })).to).toContain('m=hours-left')
    expect(await said(`aoife-crew.${today}`)).toMatchObject({ arrived: first!.arrived, left: expect.stringMatching(/^\d\d:\d\d$/) })
  })

  it("isn't for someone else's booking", async () => {
    const { token, post, said } = await show()
    const aoife = await token('aoife')
    expect((await post(`/f/${aoife}/hours/dara-crew`, { stamp: 'arrived' })).to).toContain('m=hours-not-yours')
    expect(await said(`dara-crew.${today}`)).toBeUndefined()
  })
})
