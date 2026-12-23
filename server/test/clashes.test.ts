import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type CommandInput, type CommandName, type Phase, type Project } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { dirStore } from '../src/backup/store.ts'
import { company, day, m, ok, phone, today, year } from './company.ts'

/**
 * Two people on one record (audit of 22 December 2026, findings 1 and 2; ADR 0304). A form left open while the other
 * person's change reached the device used to save over it without a word, since the device had read past it by then; and
 * many boxes weren't looked at at all. seen.test.ts has the first checks of this, from a phone out of signal.
 */

const folders: string[] = []
afterEach(() => {
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true })
})

/** The feed's newest copy of a record. */
async function latest<T>(app: FastifyInstance, entity: string, id: string): Promise<T | undefined> {
  const changes = (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes.filter((c: { entity: string; id: string }) => c.entity === entity && c.id === id)
  return changes[changes.length - 1]?.data
}

describe('a form open while somebody else changes the same thing', () => {
  it('is turned down for what changed since it was opened, though the device has heard of the change by the time it saves', async () => {
    // Proves: finding 1. The office opens the job, a phone changes its venue's notes and status, the office's device hears of
    // both, and saving the form as it was opened doesn't put the old status back or lose the phone's notes.
    const { app } = await company()
    const office = await phone(app, 'office')
    const van = await phone(app, 'van')
    const opened = office.client.view().seen
    await van.client.mutate('project.update', { id: 'gala', notes: 'Load in from the lane' })
    await van.client.sync()
    await office.client.sync()
    expect(office.client.view().jobs.jobs.find((j) => j.id === 'gala')?.notes).toBe('Load in from the lane')

    await office.client.mutate('project.update', { id: 'gala', notes: 'Two stages' }, opened)
    await office.client.sync()
    expect((await latest<Project>(app, 'project', 'gala'))?.notes).toBe('Load in from the lane')
    const [problem] = office.client.view().problems
    expect(problem?.reason.message).toMatch(/^Someone changed the notes of the job Autumn Gala on another device/)
    expect((problem?.mutation.args as { notes: string }).notes).toBe('Two stages')
  })

  it("keeps the other person's boxes when the form is saved whole with only another one typed in", async () => {
    const { app } = await company()
    const office = await phone(app, 'office')
    const van = await phone(app, 'van')
    const opened = office.client.view().seen
    await van.client.mutate('venue.upsert', { id: 'nb', name: 'Northbank', address: 'Gate 2, North Wall Quay, Dublin', notes: '' })
    await van.client.sync()
    await office.client.sync()
    await office.client.mutate('venue.upsert', { id: 'nb', name: 'Northbank', address: 'North Wall Quay, Dublin', notes: 'Bay 2, by the half hour' }, opened)
    await office.client.sync()
    expect(office.client.view().problems).toEqual([])
    expect(await latest(app, 'venue', 'nb')).toMatchObject({ address: 'Gate 2, North Wall Quay, Dublin', notes: 'Bay 2, by the half hour' })
  })

  it('goes through once the person has been told what is there now and saves again', async () => {
    // Proves: a form that says so on the device and is saved again sends how far the device has read by then.
    const { app } = await company()
    const office = await phone(app, 'office')
    const van = await phone(app, 'van')
    await van.client.mutate('phase.update', { id: 'show', notes: 'Doors 18:30' })
    await van.client.sync()
    await office.client.sync()
    await office.client.mutate('phase.update', { id: 'show', notes: 'Doors 19:00' }, office.client.view().seen)
    await office.client.sync()
    expect(office.client.view().problems).toEqual([])
    expect((await latest<Phase>(app, 'phase', 'show'))?.notes).toBe('Doors 19:00')
  })
})

/** One change made on the phone while it's out of signal, and another person's to the same boxes made meanwhile. */
interface Both {
  before?: ReturnType<typeof m>[]
  name: CommandName
  theirs: Record<string, unknown>
  mine: Record<string, unknown>
  /** What the phone is told, from "Someone changed the" on. */
  says: string
}
const both = <N extends CommandName>(name: N, theirs: CommandInput<N>, mine: CommandInput<N>, says: string, before?: Both['before']): Both => ({ name, theirs, mine, says, before }) as Both

const SLOT = { id: 's1', rackId: 'rack', modelId: 'y10p', side: 'front', qty: 1, notes: '' } as const
const AOIFE: CommandInput<'person.upsert'> = { id: 'aoife', name: 'Aoife Brennan', kind: 'staff', email: 'aoife@example.com', phone: '+353871234567', skills: ['Audio'], notes: '' }
const CARD = { id: 'card', personId: 'dara', kind: 'safe-pass', title: 'Safe Pass card' } as const

/** The boxes the audit found saved over without a word, and one of each kind that keeps its record differently. */
const BOXES: Both[] = [
  both('project.update', { id: 'gala', officeNotes: 'Deposit chased' }, { id: 'gala', officeNotes: 'Deposit in' }, 'office notes of the job Autumn Gala'),
  both('person.upsert', { ...AOIFE, emergencyContact: { name: 'Pat Brennan', phone: '+353861111111' } }, { ...AOIFE, emergencyContact: { name: 'Ann Brennan', phone: '+353862222222' } }, 'emergency contact of Aoife Brennan'),
  both('rackSlot.set', { ...SLOT, top: 3 }, { ...SLOT, top: 5 }, 'place on the rails of this place in the rack', [m('model.update', { id: 'rack', isRack: true, units: 6 }), m('rackSlot.set', { ...SLOT, top: 1 })]),
  both('siteTime.set', { offerId: 'dara-now', day: today, arrived: '07:50', left: null }, { offerId: 'dara-now', day: today, arrived: '08:10', left: null }, 'arrival time on this day', [m('siteTime.set', { offerId: 'dara-now', day: today, arrived: '08:00', left: null })]),
  both('debrief.save', { id: 'd', jobId: 'gala', wrong: 'Late truck', unused: '', venue: '' }, { id: 'd', jobId: 'gala', wrong: 'Truck late, lift out', unused: '', venue: '' }, 'answer on what went wrong in this debrief', [
    m('debrief.save', { id: 'd', jobId: 'gala', wrong: 'The truck', unused: '', venue: '' }),
  ]),
  both('task.save', { id: 'haze', title: 'Order haze', note: '', jobId: null, ownerId: null, dueOn: day(2) }, { id: 'haze', title: 'Order haze', note: '', jobId: null, ownerId: null, dueOn: day(4) }, 'day on the task “Order haze”', [
    m('task.save', { id: 'haze', title: 'Order haze', note: '', jobId: null, ownerId: null, dueOn: null }),
  ]),
  // Kept by the product, the role or the person and year rather than an id of its own, and gone from the feed once it's cleared.
  both('price.product', { modelId: 'y10p', dayCents: null }, { modelId: 'y10p', dayCents: 5000 }, 'price of this product'),
  both('price.role', { role: 'Sound No.1', dayCents: 45000 }, { role: 'Sound No.1', dayCents: 50000 }, 'price for the role Sound No.1'),
  both('leave.allowance', { personId: 'aoife', year, days: 22, carriedOver: 0, note: '', by: 'cian' }, { personId: 'aoife', year, days: 25, carriedOver: 0, note: '', by: 'cian' }, 'days in this allowance'),
  // In the feed under another name than the change gives it.
  both('quote.answer', { id: 'q1', answer: 'declined', on: today, why: 'price', note: '' }, { id: 'q1', answer: 'accepted', on: today, note: '' }, "client's answer on version 1 of this quote"),
  both('quoting.quoteCc', { people: ['cian'] }, { people: ['aoife'] }, 'staff copied in on quote emails'),
  // A certificate's card, whose day the certificate on the person holds.
  both('document.save', { ...CARD, expires: day(300) }, { ...CARD, expires: day(200) }, 'day it runs out of the document “Safe Pass card”', [m('document.save', { ...CARD, expires: day(100) })]),
]

describe('a file sent with its details', () => {
  it("doesn't put back details somebody else has changed since the form was opened, and isn't kept when they clash", async () => {
    // Proves: a file goes to the server by itself, not as a command, and is looked at the same way: a title left alone keeps
    // theirs, one typed over is turned down in words with the file, and a copy of the app that says nothing goes as before.
    const dir = mkdtempSync(join(tmpdir(), 'sh-clashes-'))
    folders.push(dir)
    const { app } = await company({ documentStore: dirStore(dir) })
    const office = await phone(app, 'office')
    const van = await phone(app, 'van')
    const opened = office.client.view().seen
    const send = (details: Record<string, string>) =>
      app.inject({
        method: 'POST',
        url: `/api/attachments/plan/file?${new URLSearchParams({ client: 'office', owner: 'venue', ownerId: 'nb', kind: 'floor-plan', title: 'Floor plan', link: 'https://example.com/plan', ...details })}`,
        headers: { 'content-type': 'application/octet-stream' },
        payload: Buffer.from('%PDF-1.4\n% Made up for a test.\n'),
      })
    await van.client.mutate('attachment.save', { id: 'plan', owner: 'venue', ownerId: 'nb', kind: 'floor-plan', title: 'Floor plan, 2027', link: 'https://example.com/plan' })
    await van.client.sync()
    await office.client.sync()

    const clash = await send({ title: 'Ground floor', seen: String(opened) })
    expect(clash.statusCode).toBe(409)
    expect(clash.json().error).toMatch(/^Someone changed the title of the document “Floor plan, 2027” on another device/)
    expect(await latest(app, 'attachment', 'plan')).toMatchObject({ title: 'Floor plan, 2027', file: null })

    expect((await send({ kind: 'other', seen: String(opened) })).statusCode).toBe(200)
    expect(await latest(app, 'attachment', 'plan')).toMatchObject({ kind: 'other', title: 'Floor plan, 2027', file: { type: 'pdf' } })

    expect((await send({ title: 'As an older app sends it' })).statusCode).toBe(200)
    expect(await latest(app, 'attachment', 'plan')).toMatchObject({ title: 'As an older app sends it' })
  })
})

describe('every box (shared/src/checked.ts)', () => {
  it('is turned down in words when somebody else changed it while a phone was out of signal', async () => {
    const { app } = await company()
    for (const b of BOXES) await ok(app, ...(b.before ?? []))
    const van = await phone(app, 'van')
    const office = await phone(app, 'office')
    van.signal.on = false
    for (const b of BOXES) await van.client.mutate(b.name, b.mine as never)
    for (const b of BOXES) await office.client.mutate(b.name, b.theirs as never)
    await office.client.sync()
    expect(office.client.view().problems).toEqual([])
    van.signal.on = true
    await van.client.sync()
    const said = van.client.view().problems.map((p) => /^Someone changed the (.*) on another device before/.exec(p.reason.message)?.[1] ?? p.reason.message)
    expect(said).toEqual(BOXES.map((b) => b.says))
  })
})
