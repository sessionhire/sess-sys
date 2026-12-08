import { DEBRIEF_ALREADY, DEBRIEF_NOT_YOURS, DEBRIEF_TOO_SOON } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { describe, expect, it } from 'vitest'
import { day } from './company.ts'
import { IPHONE, server, staff } from './people.ts'

/**
 * Jobs' debriefs (ADR 0257): written by each member of staff who was
 * there, from the job's first day, one each, changed only by whoever wrote
 * it; read in full by the office, directors and heads, and by anyone else
 * only when it's their own.
 */

const person = (id: string, name: string) => ({ id, name, kind: 'staff' as const, email: `${id}@sessionhire.com`, phone: '+353871234567', skills: [], dayRateCents: null, notes: '' })

async function company() {
  const { app, db } = await server()
  const colly = await staff(app, db, 'Colly Hewson', IPHONE, 'phonec0ffee')
  const sean = await staff(app, db, 'Sean Walsh', IPHONE, 'phonebeef')
  const aoife = await staff(app, db, 'Aoife Brennan', IPHONE, 'phonecafe')
  for (const p of [person('colly', 'Colly Hewson'), person('sean', 'Sean Walsh'), person('aoife', 'Aoife Brennan')])
    expect(await colly.send('person.upsert', p)).toMatchObject({ status: 'applied' })
  for (const [id, name, from, to] of [
    ['picnic', 'Electric Picnic', -3, -1],
    ['gala', 'Autumn Gala', 4, 5],
  ] as const) {
    expect(await colly.send('project.create', { id, name, clientId: null, venueId: null, status: 'confirmed', kind: 'gig', notes: '' })).toMatchObject({ status: 'applied' })
    expect(await colly.send('phase.add', { id: `${id}-show`, projectId: id, name: 'Show', start: day(from), end: day(to), venueId: null, notes: '' })).toMatchObject({ status: 'applied' })
  }
  expect(await colly.send('person.role', { id: 'colly', role: 'director' })).toMatchObject({ status: 'applied' })
  expect(await colly.send('person.role', { id: 'sean', role: 'crew' })).toMatchObject({ status: 'applied' })
  expect(await colly.send('person.role', { id: 'aoife', role: 'crew' })).toMatchObject({ status: 'applied' })
  return { app, colly, sean, aoife }
}

const answers = { wrong: 'The hazer ran dry', unused: '4 of the 10 XLRs', venue: 'Load in by the river gate' }

/** The debriefs a signed-in device is sent. */
async function debriefsSeen(app: FastifyInstance, cookies: Record<string, string>) {
  const res = await app.inject({ url: '/api/sync/pull?after=0', cookies })
  const latest = new Map<string, { op: string; data: { id: string; by: string | null } | null }>()
  for (const c of res.json().changes as { entity: string; id: string; op: string; data: { id: string; by: string | null } | null }[]) if (c.entity === 'debrief') latest.set(c.id, c)
  return [...latest.values()].filter((c) => c.op === 'put' && c.data).map((c) => c.data!)
}

describe("jobs' debriefs", () => {
  it('are written from the first day, one each, by whoever is signed in, whatever the device says', async () => {
    const { app, sean } = await company()
    expect(await sean.send('debrief.save', { id: 'early', jobId: 'gala', by: 'sean', ...answers })).toMatchObject({ status: 'rejected', reason: { message: DEBRIEF_TOO_SOON } })
    // Signed in as Sean, naming Aoife: it's Sean's.
    expect(await sean.send('debrief.save', { id: 'd1', jobId: 'picnic', by: 'aoife', ...answers })).toMatchObject({ status: 'applied' })
    expect(await sean.record('debrief', 'd1')).toMatchObject({ jobId: 'picnic', by: 'sean', ...answers })
    expect(await sean.send('debrief.save', { id: 'd2', jobId: 'picnic', by: 'sean', wrong: '', unused: '', venue: '' })).toMatchObject({
      status: 'rejected',
      reason: { message: DEBRIEF_ALREADY },
    })
    // Their own, changed: blank says it went to plan.
    expect(await sean.send('debrief.save', { id: 'd1', jobId: 'picnic', wrong: '', unused: '', venue: '' })).toMatchObject({ status: 'applied' })
    expect(await sean.record('debrief', 'd1')).toMatchObject({ by: 'sean', wrong: '', unused: '', venue: '' })
    expect((await debriefsSeen(app, sean.cookies)).map((d) => d.id)).toEqual(['d1'])
  })

  it("can't be changed by someone else, and are read whole by the office and only by whoever wrote them otherwise", async () => {
    const { app, colly, sean, aoife } = await company()
    expect(await sean.send('debrief.save', { id: 'd1', jobId: 'picnic', ...answers })).toMatchObject({ status: 'applied' })
    expect(await aoife.send('debrief.save', { id: 'd1', jobId: 'picnic', wrong: 'Nothing', unused: '', venue: '' })).toMatchObject({
      status: 'rejected',
      reason: { message: DEBRIEF_NOT_YOURS },
    })
    expect(await aoife.send('debrief.save', { id: 'd2', jobId: 'picnic', wrong: '', unused: '', venue: 'Bring a long ramp' })).toMatchObject({ status: 'applied' })
    expect((await debriefsSeen(app, colly.cookies)).map((d) => [d.id, d.by])).toEqual([
      ['d1', 'sean'],
      ['d2', 'aoife'],
    ])
    expect((await debriefsSeen(app, aoife.cookies)).map((d) => d.id)).toEqual(['d2'])
    // The history says who said how it went, never what.
    const page = await colly.history()
    const said = page.entries.filter((e) => e.command === 'debrief.save' && e.outcome === 'done').map((e) => e.what)
    expect(said).toEqual(['Said how Electric Picnic went', 'Said how Electric Picnic went'])
  })

  it("aren't written for a job that's cancelled, or a meeting", async () => {
    const { colly } = await company()
    expect(await colly.send('project.update', { id: 'picnic', status: 'cancelled' })).toMatchObject({ status: 'applied' })
    expect(await colly.send('debrief.save', { id: 'd1', jobId: 'picnic', ...answers })).toMatchObject({ status: 'rejected', reason: { message: DEBRIEF_TOO_SOON } })
    expect(await colly.send('project.create', { id: 'chat', name: 'Planning meeting', clientId: null, venueId: null, status: 'confirmed', kind: 'meeting', notes: '' })).toMatchObject({ status: 'applied' })
    expect(await colly.send('phase.add', { id: 'chat-1', projectId: 'chat', name: 'Meeting', start: day(-1), end: day(-1), venueId: null, notes: '' })).toMatchObject({ status: 'applied' })
    expect(await colly.send('debrief.save', { id: 'd2', jobId: 'chat', ...answers })).toMatchObject({ status: 'rejected', reason: { message: DEBRIEF_TOO_SOON } })
  })
})
