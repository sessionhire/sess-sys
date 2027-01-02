import { addDays, FLY_GONE, FLY_MOVED_ON, FLY_NO_NAME, FLY_SAME, newId, type CommandInput, type CommandName, type FlySheet, type Mutation } from '@sh/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { getFlySheet } from '../src/fly-sheets/store.ts'
import { scratchDb } from './scratch-db.ts'

/** A job's fly sheets (ADR 0390): issued with a name on them, read and ticked from the crew's own links. */

const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn()
})

const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })
const m = <N extends CommandName>(name: N, args: CommandInput<N>): Mutation => ({ id: newId(), name, args, createdAt: new Date().toISOString() }) as Mutation

const HANG: CommandInput<'flySheet.save'> = {
  id: 'left',
  jobId: 'harbour',
  name: 'Main <left>',
  design: 'Rigging plot v1',
  box: 'J',
  boxes: ['J8', 'J8', 'J12'],
  splays: [1, 3],
  frame: 'Hole 7',
  frameAngle: 2.5,
  top: 9.2,
  bottom: null,
  weightKg: 245,
  points: [{ name: 'Front', loadKg: 140 }],
  note: '',
}

async function show() {
  const db = await scratchDb()
  const app = await buildApp({ db })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  const push = async (...mutations: Mutation[]) =>
    (await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations } })).json().results as { status: string; reason?: { message: string } }[]
  const send = async (...mutations: Mutation[]) => {
    for (const r of await push(...mutations)) expect(r.status === 'applied' ? 'applied' : JSON.stringify(r)).toBe('applied')
  }
  const person = (id: string, name: string) =>
    m('person.upsert', { id, name, kind: 'freelancer', email: `${id}@example.com`, phone: null, skills: [], dayRateCents: 30000, notes: '' })
  const booked = (id: string) => [
    m('offer.send', { id: `${id}-crew`, callId: 'crew', personId: id, override: false }),
    m('offer.respond', { id: `${id}-crew`, answer: 'accept', days: null, note: '' }),
  ]
  await send(
    m('project.create', { id: 'harbour', name: 'Harbour Lights', clientId: null, venueId: null, status: 'confirmed', kind: 'gig', notes: '' }),
    m('phase.add', { id: 'harbour-show', projectId: 'harbour', name: 'Show', start: today, end: addDays(today, 2), venueId: null, notes: '' }),
    person('aoife', 'Aoife Brennan'),
    person('dara', 'Dara Quinn'),
    person('sean', 'Sean Kelly'),
    m('call.create', {
      id: 'crew', projectId: 'harbour', phaseId: 'harbour-show', project: 'Harbour Lights', phase: 'Show', venue: '', role: 'PA rigger',
      start: today, end: today, callTime: '08:00', needed: 2, dayRateCents: 30000, details: '', replyBy: null,
    }),
    ...booked('aoife'),
    ...booked('dara'),
    m('flySheet.save', HANG),
  )
  const token = async (id: string) => (await db.query<{ link_token: string }>('SELECT link_token FROM people WHERE id = $1', [id])).rows[0]!.link_token
  const at = async (id: string) => `/f/${await token(id)}/sheet/crew`
  const page = (url: string) => app.inject({ url })
  const say = async (who: string, body: Record<string, unknown>) => app.inject({ method: 'POST', url: `${await at(who)}/fly/left`, payload: { sentAt: new Date().toISOString(), version: 1, ticks: [], ...body } })
  const tick = (row: string, on = true, version = 1, when = new Date().toISOString()) => ({ row, on, version, at: when })
  const issue = (rev: number) => m('flySheet.issue', { id: 'left', rev, checked: true, by: 'aoife' })
  const sheet = async () => (await getFlySheet(db, 'left')) as FlySheet
  return { db, app, push, send, at, page, say, tick, issue, sheet }
}

describe('issuing', () => {
  it('goes out with a name, of exactly what was checked', async () => {
    const s = await show()
    const why = async (mut: Mutation) => (await s.push(mut))[0]!.reason?.message
    expect(await why(m('flySheet.issue', { id: 'left', rev: 1, checked: true }))).toBe(FLY_NO_NAME)
    await s.send(m('flySheet.save', { ...HANG, top: 9 }))
    expect(await why(s.issue(1))).toBe(FLY_MOVED_ON)
    await s.send(s.issue(2))
    expect(await why(s.issue(2))).toBe(FLY_SAME)
    expect((await s.sheet()).issued).toMatchObject({ version: 1, by: 'aoife' })
  })

  it("isn't issued without its design or an angle", async () => {
    const s = await show()
    await s.send(m('flySheet.save', { ...HANG, design: '', splays: [1, null] }))
    expect((await s.push(s.issue(2)))[0]!.reason?.message).toBe("It can't be issued without which design it was typed from and the angle of box 3.")
  })
})

describe("the crew's page", () => {
  it('has nothing on it until the sheet is issued, and then only what was', async () => {
    const s = await show()
    const call = await s.at('dara')
    expect((await s.page(call)).body).not.toContain('id="fly"')
    expect((await s.page(`${call}/fly/left`)).statusCode).toBe(404)
    await s.send(s.issue(1), m('flySheet.save', { ...HANG, splays: [1, 5] }))
    expect((await s.page(call)).body).toContain('Main &lt;left&gt; ›')
    const res = await s.page(`${call}/fly/left`)
    expect(res.statusCode).toBe(200)
    expect(res.body).toContain('Version 1, checked and issued by Aoife Brennan')
    expect(res.body).toContain('<strong>3°</strong>')
    expect(res.body).not.toContain('<strong>5°</strong>')
    expect(res.body).toContain('Not given')
    expect(res.body).not.toContain('Main <left>')
    expect(res.headers).toMatchObject({ 'x-fly-version': '1', 'x-keep-until': addDays(today, 3) })
  })

  it("is only for someone on the job, while they're on it", async () => {
    const s = await show()
    await s.send(s.issue(1))
    expect((await s.page(`${await s.at('sean')}/fly/left`)).statusCode).toBe(404)
    expect((await s.say('sean', { ticks: [s.tick('b1')] })).json()).toEqual({ error: FLY_GONE })
    await s.send(m('offer.cancel', { id: 'dara-crew' }))
    expect((await s.say('dara', {})).statusCode).toBe(404)
  })

  it('shares ticks, and says who', async () => {
    const s = await show()
    await s.send(s.issue(1))
    await s.say('dara', { openedAt: new Date().toISOString(), ticks: [s.tick('b1'), s.tick('b2'), s.tick('weight')] })
    expect((await s.sheet()).opened).toMatchObject([{ personId: 'dara', version: 1 }])
    const now = (await s.say('aoife', { ticks: [s.tick('b2', false)] })).json()
    expect(now).toMatchObject({ version: 1, ticks: [{ row: 'b1', who: 'Dara Quinn' }] })
    // Only asked where it stands: nothing is written down for it.
    const count = async () => (await s.db.query('SELECT id FROM mutations')).rows.length
    const before = await count()
    await s.say('aoife', {})
    expect(await count()).toBe(before)
  })

  it('a tick kept with no signal counts unless its line changed, by when it was made', async () => {
    const s = await show()
    await s.send(s.issue(1), m('flySheet.save', { ...HANG, splays: [1, 5] }), s.issue(2))
    const now = (await s.say('dara', { ticks: [s.tick('b2'), s.tick('b3')] })).json()
    expect(now.version).toBe(2)
    expect(now.ticks.map((t: { row: string }) => t.row)).toEqual(['b2'])
    const html = (await s.page(`${await s.at('dara')}/fly/left`)).body
    expect(html).toContain('Box 3: 5°, was 3°')
    expect(html).toContain('Changed in version 2, was 3°')
    // Older than what's there: the later one stands.
    const old = new Date(Date.now() - 60 * 60_000).toISOString()
    expect((await s.say('aoife', { version: 2, ticks: [s.tick('b2', false, 2, old)] })).json().ticks).toHaveLength(1)
  })

  it('goes by the server for a phone whose clock is wrong', async () => {
    const s = await show()
    await s.send(s.issue(1))
    const ahead = new Date(Date.now() + 3 * 60 * 60_000).toISOString()
    await s.say('dara', { sentAt: ahead, ticks: [s.tick('b1', true, 1, ahead)] })
    expect(Date.parse((await s.sheet()).ticks[0]!.at)).toBeLessThanOrEqual(Date.now())
  })

  it("turns down what isn't ticks", async () => {
    const s = await show()
    await s.send(s.issue(1))
    for (const ticks of [undefined, 'b1', [{ row: 'b1' }], Array(101).fill(s.tick('b1'))]) expect((await s.say('dara', { ticks })).statusCode).toBe(400)
  })

  it('says so on the call sheet where it changed since they opened it', async () => {
    const s = await show()
    await s.send(s.issue(1))
    await s.say('dara', { openedAt: new Date().toISOString() })
    expect((await s.page(await s.at('dara'))).body).not.toContain('Changed since you opened it')
    await s.send(m('flySheet.save', { ...HANG, top: 8 }), s.issue(2))
    expect((await s.page(await s.at('dara'))).body).toContain('Changed since you opened it')
    expect((await s.page(await s.at('aoife'))).body).not.toContain('Changed since you opened it')
  })
})
