import { irishToday, type JobBilling, type MutationResult, type Project } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { factsFor } from '../src/assistant/todo.ts'
import type { Db } from '../src/db.ts'
import { IPHONE, server, staff, WINDOWS } from './people.ts'

/**
 * Jobs that ended and aren't billed (ADR 0306), on the server: what the office says of one, by whom, kept as it was first
 * said, changed and taken back; the day a job was put in the app; what two jobs made one keep of it; and the same jobs, by
 * the same rule, in what Claude is shown each morning. The rule itself is in shared/test/billing.test.ts.
 */

const said = (r: MutationResult) => (r.status === 'rejected' ? r.reason.message : 'applied')
type Colleague = Awaited<ReturnType<typeof staff>>

/** The last thing devices were told of a job's billing. */
async function told(db: Db, job: string): Promise<JobBilling | 'gone' | undefined> {
  const { rows } = await db.query<{ op: string; data: JobBilling }>(`SELECT op, data FROM changes WHERE entity = 'jobBilling' AND entity_id = $1 ORDER BY seq DESC LIMIT 1`, [job])
  return rows[0] && (rows[0].op === 'put' ? rows[0].data : 'gone')
}
const changes = async (db: Db) => (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM changes WHERE entity = 'jobBilling'`)).rows[0]!.n

async function addJob(by: Colleague, id: string, name: string, days?: [string, string], more: { kind?: 'errand'; status?: 'quoted' } = {}) {
  expect(said(await by.send('project.create', { id, name, clientId: null, venueId: null, status: 'confirmed', notes: '', ...more }))).toBe('applied')
  if (days) expect(said(await by.send('phase.add', { id: `${id}.show`, projectId: id, name: 'Show', start: days[0], end: days[1], venueId: null, notes: '' }))).toBe('applied')
}

describe('what the office says of a job with no invoice', () => {
  it('is kept with who said it, as it was first said, changed for something else, and taken back', async () => {
    const { app, db } = await server()
    const colly = await staff(app, db, 'Colly Hewson', IPHONE, 'phone-c0ffee')
    const orla = await staff(app, db, 'Orla Byrne', WINDOWS, 'desk-0b1a')
    await addJob(colly, 'gala', 'Winter Gala')

    expect(said(await colly.send('billing.said', { projectId: 'gala', how: 'elsewhere' }))).toBe('applied')
    const first = await told(db, 'gala')
    expect(first).toEqual({ id: 'gala', how: 'elsewhere', at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/), by: 'Colly Hewson' })
    // Said the same by somebody else, it's still the first who said it.
    expect(said(await orla.send('billing.said', { projectId: 'gala', how: 'elsewhere' }))).toBe('applied')
    expect(await told(db, 'gala')).toEqual(first)
    expect(await changes(db)).toBe(1)
    expect(said(await orla.send('billing.said', { projectId: 'gala', how: 'nothing' }))).toBe('applied')
    expect(await told(db, 'gala')).toMatchObject({ how: 'nothing', by: 'Orla Byrne' })

    expect(said(await colly.send('billing.said', { projectId: 'gala', how: null }))).toBe('applied')
    expect(await told(db, 'gala')).toBe('gone')
    // Taken back already, by a second press or another device: nothing more to do.
    expect(said(await orla.send('billing.said', { projectId: 'gala', how: null }))).toBe('applied')
    expect(await changes(db)).toBe(3)
    expect(said(await colly.send('billing.said', { projectId: 'never', how: 'nothing' }))).toBe('That job was never saved.')

    const { entries } = await colly.history('?limit=10')
    expect(entries.map((e) => e.what).filter((w) => /billing|billed|charge/.test(w))).toEqual([
      // The one of a job never saved, turned down.
      'Said there was nothing to charge for a job',
      'Took back what was said of the billing for Winter Gala',
      'Took back what was said of the billing for Winter Gala',
      'Said there was nothing to charge for Winter Gala',
      'Marked Winter Gala billed elsewhere',
      'Marked Winter Gala billed elsewhere',
    ])
  })

  it('stays with two jobs made one only where it was said alike of both, and the day it was put in is the later of theirs', async () => {
    const { app, db } = await server()
    const colly = await staff(app, db, 'Colly Hewson', IPHONE, 'phone-c0ffee')
    for (const id of ['a', 'a-lx', 'b', 'b-lx', 'c', 'c-lx']) await addJob(colly, id, `Harbour ${id}`)
    const say = async (projectId: string, how: JobBilling['how']) => expect(said(await colly.send('billing.said', { projectId, how }))).toBe('applied')
    await say('a', 'elsewhere')
    await say('a-lx', 'elsewhere')
    await say('b', 'elsewhere')
    await say('b-lx', 'nothing')
    await say('c', 'nothing')
    await db.query(`UPDATE projects SET made_on = CASE id WHEN 'a' THEN NULL WHEN 'a-lx' THEN '2027-01-04'::date WHEN 'b' THEN '2027-01-09'::date ELSE '2026-12-20'::date END`)
    for (const id of ['a', 'b', 'c']) expect(said(await colly.send('project.merge', { id, name: `Harbour ${id}`, from: [`${id}-lx`] }))).toBe('applied')

    expect((await db.query('SELECT project_id, how FROM job_billing')).rows).toEqual([{ project_id: 'a', how: 'elsewhere' }])
    expect(await told(db, 'a')).toMatchObject({ how: 'elsewhere' })
    for (const id of ['a-lx', 'b', 'b-lx', 'c']) expect([id, await told(db, id)]).toEqual([id, 'gone'])
    expect(await Promise.all(['a', 'b', 'c'].map(async (id) => (await colly.record<Project>('project', id)).madeOn))).toEqual(['2027-01-04', '2027-01-09', '2026-12-20'])
  })
})

describe('the day a job was put in the app', () => {
  it('is kept with a new one, and nobody makes one up for a job from before', async () => {
    const { app, db } = await server()
    const colly = await staff(app, db, 'Colly Hewson', IPHONE, 'phone-c0ffee')
    await addJob(colly, 'gala', 'Winter Gala')
    expect((await colly.record<Project>('project', 'gala')).madeOn).toBe(irishToday())
    await db.query('UPDATE projects SET made_on = NULL')
    await colly.send('project.update', { id: 'gala', notes: 'Load in from the lane' })
    expect('madeOn' in (await colly.record<Project>('project', 'gala'))).toBe(false)
  })
})

describe('what Claude is shown of it each morning', () => {
  it('is the jobs Money lists: over, not billed, and quoted since the app took the billing over', async () => {
    const { app, db } = await server()
    const colly = await staff(app, db, 'Colly Hewson', IPHONE, 'phone-c0ffee')
    const over: [string, string] = ['2027-02-05', '2027-02-06']
    const line = { id: 'l1', kind: 'other' as const, what: 'PA', ref: null, group: '', qty: 1, days: 1, unitCents: 100_000, vat: '23' as const }
    const quote = async (projectId: string, on: string, answered?: string) => {
      expect(said(await colly.send('quote.save', { id: `${projectId}.q`, projectId, lines: [line], discountPct: 0, notes: '' }))).toBe('applied')
      expect(said(await colly.send('quote.sent', { id: `${projectId}.q`, on }))).toBe('applied')
      if (answered) expect(said(await colly.send('quote.answer', { id: `${projectId}.q`, answer: 'accepted', on: answered }))).toBe('applied')
    }
    await addJob(colly, 'gala', 'Winter Gala', over)
    await quote('gala', '2027-01-10', '2027-01-12')
    // A version started since doesn't change what the last to go came to.
    await colly.send('quote.save', { id: 'gala.q2', projectId: 'gala', lines: [{ ...line, unitCents: 5 }], discountPct: 0, notes: '' })
    await addJob(colly, 'launch', 'Harbour Launch', ['2027-01-20', '2027-01-20'])
    // Not for it: quoted before, said to be billed elsewhere, still to come, an errand, and one not confirmed.
    await addJob(colly, 'old', 'Pier Dinner', over)
    await quote('old', '2026-12-10', '2026-12-12')
    await addJob(colly, 'said', 'Quay Awards', over)
    await quote('said', '2027-01-10', '2027-01-12')
    await colly.send('billing.said', { projectId: 'said', how: 'elsewhere' })
    await addJob(colly, 'spring', 'Spring Ball', ['2027-02-09', '2027-02-10'])
    await quote('spring', '2027-01-10', '2027-01-12')
    await addJob(colly, 'van', 'Van to the NCT', over, { kind: 'errand' })
    await addJob(colly, 'maybe', 'Dock Party', over, { status: 'quoted' })
    await db.query(`UPDATE projects SET made_on = '2027-01-08'`)

    const facts = await factsFor(db.reads, '2027-02-10')
    expect(facts.endedNotBilled).toEqual([
      { jobId: 'launch', job: 'Harbour Launch', client: '', venue: '', from: '2027-01-20', to: '2027-01-20', standing: 'No quote' },
      { jobId: 'gala', job: 'Winter Gala', client: '', venue: '', from: '2027-02-05', to: '2027-02-06', standing: 'Accepted, not invoiced', total: '€1230.00' },
    ])
    // Two months on, it's no longer this morning's news: Money still lists it.
    expect((await factsFor(db.reads, '2027-04-20')).endedNotBilled).toMatchObject([])
  })
})
