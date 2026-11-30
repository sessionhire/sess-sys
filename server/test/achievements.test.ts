import { JOB_PHOTO_ADD_ACTION, NO_COUNTS, newId, newlyEarned, scoreOf, type AchievementsMe, type Person } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { countsOf } from '../src/achievements/routes.ts'
import type { Db } from '../src/db.ts'
import { onLink, server, staff, WINDOWS, IPHONE } from './people.ts'

/**
 * Achievements (ADR 0225): a person's counts read from the history and the
 * bookings, never kept on their own, and which trophies they were shown.
 */

const PERSON = { phone: null, skills: [], dayRateCents: 25000, notes: '' }

/** A change as the history keeps it, made by an account. */
async function kept(db: Db, userId: string | null, name: string, args: Record<string, unknown>, status: 'applied' | 'rejected' = 'applied', changed = true) {
  const id = newId()
  await db.query(
    `INSERT INTO mutations (id, client_id, user_id, name, args, created_at, received_at, status, result) VALUES ($1, 'phone', $2, $3, $4, now(), now(), $5, '{}')`,
    [id, userId, name, JSON.stringify(args), status]
  )
  if (changed && status === 'applied') await db.query(`INSERT INTO changes (entity, entity_id, op, data, mutation_id) VALUES ('x', $1, 'put', '{}', $2)`, [newId(), id])
}

const move = (id: string, direction: 'out' | 'in', qty: number, undoes: string | null = null) => ({
  id,
  projectId: 'j1',
  direction,
  assetId: null,
  modelId: 'm1',
  qty,
  at: new Date().toISOString(),
  undoes,
})

describe('achievements', () => {
  it('counts the warehouse work each account did, from the history, leaving out what was undone or turned down', async () => {
    const { app, db } = await server()
    const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
    const aoife = await staff(app, db, 'Aoife Byrne', IPHONE, 'phone-a1b2c3')

    await kept(db, aoife.id, 'move.record', move('a', 'out', 12))
    await kept(db, aoife.id, 'move.record', move('b', 'out', 3))
    await kept(db, aoife.id, 'move.record', move('c', 'in', 1, 'b')) // Undo beside the scan: neither counts
    await kept(db, aoife.id, 'move.record', move('d', 'in', 5))
    await kept(db, aoife.id, 'move.record', move('e', 'out', 40), 'rejected')
    await kept(db, colly.id, 'move.record', move('f', 'out', 100))
    await kept(db, aoife.id, 'count.record', {
      items: [
        { assetId: 'x', said: 'found', scanned: true },
        { assetId: 'y', said: 'not-found', scanned: false },
        { assetId: 'z', said: 'elsewhere', scanned: true },
      ],
      products: [
        { modelId: 'm1', recorded: 10, counted: 8, away: 0 },
        { modelId: 'm2', recorded: 4, counted: null, away: 0 },
      ],
    })
    await kept(db, aoife.id, 'labels.reserve', { id: 'r1', count: 24, name: '', notes: '' })
    await kept(db, aoife.id, 'model.finished', { id: 'm1' })
    await kept(db, aoife.id, 'model.finished', { id: 'm1' }, 'applied', false) // finished already: nothing changed
    await kept(db, aoife.id, 'inspection.record', { id: 'i1' })
    await kept(db, aoife.id, 'fault.report', { id: 'f1' })
    await kept(db, aoife.id, 'fault.close', { id: 'f1' })
    await kept(db, aoife.id, JOB_PHOTO_ADD_ACTION, { id: 'p1' })

    expect(await countsOf(db, aoife.id, null)).toEqual({ ...NO_COUNTS, picked: 12, returned: 5, counted: 10, labels: 24, finished: 1, tested: 1, faults: 1, fixed: 1, photos: 1 })
    expect(await countsOf(db, colly.id, null)).toEqual({ ...NO_COUNTS, picked: 100 })
  })

  it('counts a gig once its call is over and the person was booked on it', async () => {
    const { app, db } = await server()
    const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
    await colly.send('person.upsert', { id: 'dara', name: 'Dara Kelly', kind: 'freelancer', email: null, ...PERSON, phone: '+353871234567' })
    await colly.send('project.create', { id: 'j1', name: 'Electric Picnic', clientId: null, venueId: null, status: 'confirmed', notes: '' })
    const call = { projectId: 'j1', phaseId: null, project: 'Electric Picnic', phase: '', venue: '', role: 'Audio tech', callTime: '08:00', needed: 1, dayRateCents: 25000, details: '', replyBy: null }
    await colly.send('call.create', { ...call, id: 'c1', start: '2026-10-02', end: '2026-10-04' })
    await colly.send('call.create', { ...call, id: 'c3', start: '2026-10-06', end: '2026-10-06', role: 'Stage hand' })
    await colly.send('project.create', { id: 'j2', name: 'Winter Lights', clientId: null, venueId: null, status: 'confirmed', notes: '' })
    await colly.send('call.create', { ...call, projectId: 'j2', project: 'Winter Lights', id: 'c2', start: '2026-12-20', end: '2026-12-21' })
    for (const [offer, callId] of [['o1', 'c1'], ['o3', 'c3'], ['o2', 'c2']] as const) {
      await colly.send('offer.send', { id: offer, callId, personId: 'dara', override: false })
      const dara = await colly.record<Person>('person', 'dara')
      await onLink(app, `/f/${dara.linkToken}/offers/${offer}`, { answer: 'accept' })
      await colly.send('offer.confirm', { id: offer })
    }
    // The October gig is over (two calls on one job are one gig); December's is still to come.
    expect((await countsOf(db, colly.id, 'dara', '2026-11-30')).gigs).toBe(1)
    expect((await countsOf(db, colly.id, 'dara', '2026-12-22')).gigs).toBe(2)
  })

  it('gives each person their counts and what they were shown, and pops each up once', async () => {
    const { app, db } = await server()
    const aoife = await staff(app, db, 'Aoife Byrne', IPHONE, 'phone-a1b2c3')
    await kept(db, aoife.id, 'labels.reserve', { id: 'r1', count: 120, name: '', notes: '' })
    const mine = async (): Promise<AchievementsMe> => (await app.inject({ url: '/api/achievements', cookies: aoife.cookies })).json()

    const first = await mine()
    expect(first.counts.labels).toBe(120)
    expect(first.seen).toEqual([])
    // Bronze and silver at once is one moment: the silver.
    expect(newlyEarned(first.counts, first.seen).map((a) => a.key)).toEqual(['labels.silver'])
    expect(scoreOf(first.counts)).toBe(35)

    const res = await app.inject({ method: 'POST', url: '/api/achievements/seen', cookies: aoife.cookies, payload: { keys: ['labels.bronze', 'labels.silver', 'made.up'] } })
    expect(res.json()).toEqual({ kept: 2 })
    const again = await mine()
    expect(again.seen).toEqual(['labels.bronze', 'labels.silver'])
    expect(newlyEarned(again.counts, again.seen)).toEqual([])
  })

  it('needs someone signed in', async () => {
    const { app } = await server()
    expect((await app.inject({ url: '/api/achievements' })).statusCode).toBe(401)
    expect((await app.inject({ method: 'POST', url: '/api/achievements/seen', payload: { keys: [] } })).statusCode).toBe(401)
  })
})
