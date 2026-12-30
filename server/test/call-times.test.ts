import { addDays, dayLabel, newId, type CommandInput, type CommandName, type CrewCall, type Mutation, type MutationResult } from '@sh/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { wantedEvents } from '../src/calendar/events.ts'
import { getCall, offersFor } from '../src/crew/store.ts'
import { scratchDb } from './scratch-db.ts'

/**
 * A role's call time on each of its days (ADR 0344), on the server: kept with the call, tidied to the days that differ,
 * taken along as its phase moves, and said for its own day on the invite and the freelancer's page. A call with one time
 * is sent as it always was.
 */

const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn()
})

const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })
const day = (n: number) => addDays(today, n)
const said = (r: MutationResult) => (r.status === 'rejected' ? r.reason.message : 'applied')

async function show() {
  const db = await scratchDb()
  const app = await buildApp({ db })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  const send = async <N extends CommandName>(name: N, args: CommandInput<N>) => {
    const mutations = [{ id: newId(), name, args, createdAt: new Date().toISOString() } as Mutation]
    const res = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations } })
    return said(res.json().results[0])
  }
  const all = [
    await send('project.create', { id: 'harbour', name: 'Harbour Lights', clientId: null, venueId: null, status: 'confirmed', kind: 'gig', notes: '' }),
    await send('phase.add', { id: 'show', projectId: 'harbour', name: 'Show', start: today, end: day(2), venueId: null, notes: '' }),
    await send('person.upsert', { id: 'aoife', name: 'Aoife Brennan', kind: 'freelancer', email: 'aoife@example.com', phone: null, skills: [], dayRateCents: 30000, notes: '' }),
    await send('call.create', { id: 'crew', projectId: 'harbour', phaseId: 'show', project: 'Harbour Lights', phase: 'Show', venue: '', role: 'Audio tech', start: today, end: day(2), callTime: '07:30', callTimes: { [day(1)]: '14:00', [day(2)]: '07:30', [day(9)]: '10:00' }, needed: 1, dayRateCents: 30000, details: '', replyBy: null }),
    await send('offer.send', { id: 'o', callId: 'crew', personId: 'aoife', override: false }),
    await send('offer.respond', { id: 'o', answer: 'accept', days: null, note: '' }),
    await send('offer.confirm', { id: 'o' }),
  ]
  expect(all).toEqual(all.map(() => 'applied'))
  const call = async () => (await getCall(db, 'crew')) as CrewCall
  const page = async () => {
    const { rows } = await db.query<{ link_token: string }>(`SELECT link_token FROM people WHERE id = 'aoife'`)
    return (await app.inject({ url: `/f/${rows[0]!.link_token}` })).body.replace(/\u00a0/g, ' ')
  }
  return { app, db, send, call, page }
}

describe("a call's time on each of its days", () => {
  it('is kept for the days that differ, changed whole, and gone when none does', async () => {
    const s = await show()
    // The day that says the usual time, and one the call doesn't have, aren't kept.
    expect((await s.call()).callTimes).toEqual({ [day(1)]: '14:00' })
    expect((await offersFor(s.db, 'aoife'))[0]!.call.callTimes).toEqual({ [day(1)]: '14:00' })
    expect(await s.send('call.update', { id: 'crew', callTimes: { [day(2)]: '09:00' } })).toBe('applied')
    expect((await s.call()).callTimes).toEqual({ [day(2)]: '09:00' })
    // Fewer days: a time on one that went goes with it.
    expect(await s.send('call.update', { id: 'crew', end: day(1) })).toBe('applied')
    expect('callTimes' in (await s.call())).toBe(false)
    expect(await s.send('call.update', { id: 'crew', callTimes: { [day(1)]: '25:00' } })).not.toBe('applied')
    expect(await s.send('call.update', { id: 'crew', callTimes: { [day(1)]: '10:00' } })).toBe('applied')
    expect(await s.send('call.update', { id: 'crew', callTimes: {} })).toBe('applied')
    expect('callTimes' in (await s.call())).toBe(false)
  })

  it('goes along as its phase moves, and stays on its day of the job', async () => {
    const s = await show()
    expect(await s.send('phase.update', { id: 'show', start: day(3), end: day(5), moveCrew: true })).toBe('applied')
    expect(await s.call()).toMatchObject({ start: day(3), end: day(5), callTime: '07:30', callTimes: { [day(4)]: '14:00' } })
  })

  it("is each day's own on the calendar, the shared day and the person's own copy", async () => {
    const s = await show()
    // The office's moment to take an offer back is up (ADR 0162), so its days are on.
    await s.db.query('UPDATE offers SET goes_at = NULL')
    const wanted = await wantedEvents(s.db, { today, appKey: 'app', appUrl: null, personal: true })
    const text = (d: string, mine: boolean) => [...wanted.values()].find((w) => w.day === d && !!w.personId === mine)!.body.description
    expect(text(today, false)).toContain('Audio tech, call 07:30: Aoife Brennan')
    expect(text(day(1), false)).toContain('Audio tech, call 14:00: Aoife Brennan')
    expect(text(today, true)).toContain('Call: 07:30')
    expect(text(day(1), true)).toContain('Call: 14:00')
  })

  it("is on their page: today's at the top, and every day's on the booking's card", async () => {
    const s = await show()
    const html = await s.page()
    // From six in the evening the same card holds tomorrow too, each day by its own time.
    expect(html).toMatch(/Today[\s\S]*Audio tech · call 07:30(<| on [^<]*, 14:00 on )/)
    expect(html).toContain('Call 07:30')
    expect(html).toContain(`<dt>Call time</dt><dd>07:30 on ${dayLabel(today, today)} and ${dayLabel(day(2), today)}, 14:00 on ${dayLabel(day(1), today)}</dd>`)
  })
})
