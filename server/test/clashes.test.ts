import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CHECKED, checkedOf, type CommandInput, type CommandName, type Phase, type Project } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { dirStore } from '../src/backup/store.ts'
import { nowPartOf } from '../src/crew/handlers.ts'
import { removedSince } from '../src/seen.ts'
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

/** Something one person removes while another, out of signal, saves the copy they still have (ADR 0366). */
interface Gone {
  save: CommandName
  args: Record<string, unknown>
  /** What the phone changed on its copy. */
  mine: Record<string, unknown>
  /** What the change that removes it is sent. */
  remove: Record<string, unknown>
  /** The record in words, as the phone is told. */
  what: string
  before?: ReturnType<typeof m>[]
}
const gone = <N extends CommandName>(save: N, args: CommandInput<N>, mine: Partial<CommandInput<N>>, remove: Record<string, unknown>, what: string, before?: Gone['before']): Gone => ({ save, args, mine, remove, what, before }) as Gone

const MARK = { id: 'r1', planId: 'hall', kind: 'rigging', name: 'R1', points: [[25_000, 9_000]] as [number, number][], height: 7.5, loadKg: 500, source: '', supply: '', width: null, high: null, note: '', drawing: 'a' } as const
const LAID = { id: 'scr', projectId: 'gala', planId: 'hall', kind: 'screen', name: 'Main screen', at: [12_000, 4_000] as [number, number], up: 1.2, turn: 0, width: 6, height: 3.5, depth: 0.1, hung: false, weightKg: 640, hangsFrom: [] as string[], cols: 12, rows: 7, lineId: null, note: '', drawing: 'a' } as const

/** Every save that makes its record when it isn't there, with the change that takes the record away. */
const REMOVED: Gone[] = [
  gone('supplier.upsert', { id: 'murt', name: 'Murt Hire', contacts: [], address: '', website: '', hires: '', notes: '' }, { notes: 'Collect before 4' }, { id: 'murt' }, 'the supplier Murt Hire'),
  gone('place.upsert', { id: 'bay9', name: 'Bay 9', notes: '' }, { notes: 'Top shelf' }, { id: 'bay9' }, 'the place Bay 9'),
  gone('package.save', { id: 'mics', name: 'Mic package', department: 'audio', dayCents: 10000, rate: 'weekly', items: [{ modelId: 'xlr', qty: 4 }], notes: '' }, { notes: 'With clips' }, { id: 'mics' }, 'the package Mic package'),
  gone('document.save', { id: 'ins', personId: 'dara', kind: 'other', title: 'Insurance', expires: null }, { title: 'Insurance, 2027' }, { id: 'ins' }, 'the document “Insurance”'),
  gone('attachment.save', { id: 'ra', owner: 'venue', ownerId: 'nb', kind: 'other', title: 'Risk assessment', link: 'https://example.com/ra' }, { title: 'Risk assessment, v2' }, { id: 'ra' }, 'the document “Risk assessment”'),
  gone('venueMark.save', { ...MARK, points: [...MARK.points] }, { note: 'Ask the house first' }, { id: 'r1', planId: 'hall' }, 'the mark R1'),
  gone('layoutItem.save', { ...LAID, at: [...LAID.at], hangsFrom: [] }, { note: 'Upstage centre' }, { id: 'scr', projectId: 'gala' }, 'Main screen in the layout'),
  gone('task.save', { id: 'haze', title: 'Order haze', note: '', jobId: null, ownerId: null, dueOn: null }, { note: 'Two cans' }, { id: 'haze' }, 'the task “Order haze”'),
  gone('itemCertificate.save', { id: 'pat', kind: 'pat', title: 'PAT certificate', day: today, expires: null, assetIds: ['a1'], link: 'https://example.com/pat' }, { title: 'PAT certificate, 2027' }, { id: 'pat' }, 'the certificate “PAT certificate”'),
  gone('rackSlot.set', { ...SLOT, top: 1 }, { notes: 'Spare amp' }, { id: 's1' }, 'this place in the rack', [m('model.update', { id: 'rack', isRack: true, units: 6 })]),
  gone('vehicleDocument.save', { id: 'cert', vehicleId: 'van', kind: 'insurance', title: 'Insurance certificate', link: 'https://example.com/ins.pdf', shown: true }, { title: 'Insurance, 2027' }, { id: 'cert' }, 'the document “Insurance certificate”'),
]

/** What the feed last said of each: there, or gone. */
async function there(app: FastifyInstance, of: readonly Gone[]): Promise<boolean[]> {
  const changes: { entity: string; id: string; op: string }[] = (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes
  return of.map((g) => changes.filter((c) => c.entity === checkedOf(g.save)!.entity && c.id === g.args.id).at(-1)?.op === 'put')
}

/** A 3D plan on Northbank, which a mark and a layout go on. */
async function addPlan(app: FastifyInstance, id: string, title: string) {
  const q = new URLSearchParams({ client: 'office', owner: 'venue', ownerId: 'nb', kind: 'plan-3d', title, link: '', crew: '0' })
  const file = Buffer.from(JSON.stringify({ format: 'letissier/venue', version: 1, venue: { id: 'a', name: 'Northbank', kind: 'plan' }, plan: [] }))
  const res = await app.inject({ method: 'POST', url: `/api/attachments/${id}/file?${q}`, headers: { 'content-type': 'application/octet-stream' }, payload: file })
  expect(res.statusCode, res.body).toBe(200)
}

/** A company with a 3D plan on Northbank. */
async function withAPlan() {
  const dir = mkdtempSync(join(tmpdir(), 'sh-clashes-'))
  folders.push(dir)
  const made = await company({ documentStore: dirStore(dir) })
  await addPlan(made.app, 'hall', 'Main hall')
  return made
}

describe('something removed while a phone was out of signal (ADR 0366)', () => {
  it('has every save that would make its record again, each with the change that removes it', () => {
    const makes = (Object.keys(CHECKED) as CommandName[]).filter((n) => checkedOf(n)!.removedBy)
    expect(REMOVED.map((g) => g.save).sort(), 'Give each save with removedBy in shared/src/checked.ts a row in REMOVED').toEqual([...makes].sort())
  })

  it('is not brought back by a save of the copy the phone still had, and the phone is told in words', async () => {
    const { app } = await withAPlan()
    for (const g of REMOVED) await ok(app, ...(g.before ?? []), m(g.save, g.args as never))
    const van = await phone(app, 'van')
    van.signal.on = false
    for (const g of REMOVED) await van.client.mutate(g.save, { ...g.args, ...g.mine } as never)
    for (const g of REMOVED) await ok(app, m(checkedOf(g.save)!.removedBy!, g.remove as never))
    expect(await there(app, REMOVED)).toEqual(REMOVED.map(() => false))

    van.signal.on = true
    await van.client.sync()
    expect(van.client.view().problems.map((p) => p.reason.message)).toEqual(REMOVED.map((g) => removedSince(g.what)))
    expect(await there(app, REMOVED)).toEqual(REMOVED.map(() => false))
    // What was typed is kept with each, to copy.
    expect(van.client.view().problems.map((p) => p.mutation.args)).toMatchObject(REMOVED.map((g) => g.mine))
  })

  it('is put back by a save made knowing it had gone, and by whoever removed it themselves', async () => {
    const { app } = await company()
    const task = REMOVED.find((g) => g.save === 'task.save')!
    const van = await phone(app, 'van')
    const office = await phone(app, 'office-desk')
    await van.client.mutate('task.save', task.args as never)
    await van.client.sync()
    await office.client.sync()

    // Removed on this phone with no signal, then written again from the copy it had before: its own to put back.
    van.signal.on = false
    const before = van.client.view().seen
    await van.client.mutate('task.remove', { id: 'haze' })
    await van.client.mutate('task.save', { ...task.args, note: 'Back on the list' } as never, before)
    van.signal.on = true
    await van.client.sync()
    expect(van.client.view().problems).toEqual([])
    expect(await there(app, [task])).toEqual([true])

    // Removed by the office; the phone hears of it, and a save after that is one made knowing.
    await office.client.sync()
    await office.client.mutate('task.remove', { id: 'haze' })
    await office.client.sync()
    await van.client.sync()
    await van.client.mutate('task.save', { ...task.args, note: 'Wanted after all' } as never)
    await van.client.sync()
    expect(van.client.view().problems).toEqual([])
    expect(await there(app, [task])).toEqual([true])
  })

  it('does not make a second person of someone combined into another, whatever the phone says it had read', async () => {
    const { app } = await company()
    const twice: CommandInput<'person.upsert'> = { id: 'dara2', name: 'Dara Quin', kind: 'freelancer', email: null, phone: '+353870000001', skills: [], notes: '' }
    await ok(app, m('person.upsert', twice))
    const van = await phone(app, 'van')
    van.signal.on = false
    await van.client.mutate('person.upsert', { ...twice, notes: 'Has a van' })
    await ok(app, m('person.merge', { id: 'dara', from: ['dara2'] }))
    van.signal.on = true
    await van.client.sync()
    expect(van.client.view().problems.map((p) => p.reason.message)).toEqual([nowPartOf('Dara Quinn')])
    // From an older copy of the app, which says nothing of what it had read: the same answer.
    const res = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'old-phone', mutations: [m('person.upsert', { ...twice, notes: 'Has a van' })] } })
    expect(res.json().results[0]).toMatchObject({ status: 'rejected', reason: { message: nowPartOf('Dara Quinn') } })
    const people: { entity: string; id: string; op: string }[] = (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes.filter((c: { entity: string; id: string }) => c.entity === 'person' && c.id === 'dara2')
    expect(people.at(-1)?.op).toBe('delete')
  })
})

describe('what travels with a box (audit, 1 January 2027)', () => {
  // Proves: a save of an older copy keeps the other person's place with the room and drawing it was given in, and their
  // size with its panels, instead of taking those from the older copy and leaving the record half each one's.
  const laid = { ...LAID, at: [...LAID.at] as [number, number], hangsFrom: [] as string[] }
  const mark = { ...MARK, points: MARK.points.map((p) => [...p] as [number, number]) }

  async function twoOnALayout() {
    const made = await withAPlan()
    await addPlan(made.app, 'foyer', 'Foyer')
    await ok(made.app, m('layoutItem.save', laid), m('venueMark.save', mark))
    const van = await phone(made.app, 'van')
    const office = await phone(made.app, 'office-desk')
    van.signal.on = false
    return { ...made, van, office }
  }

  it("keeps a colleague's room and drawing with the place they moved a thing to, and their panels with its size", async () => {
    const { app, van, office } = await twoOnALayout()
    // With no signal, the phone saves the whole record from its copy with only a note typed.
    await van.client.mutate('layoutItem.save', { ...laid, note: 'Upstage centre' })
    await van.client.mutate('venueMark.save', { ...mark, note: 'Ask the house first' })
    // Meanwhile the office moves the screen to the foyer and makes it wider, and moves the point on another drawing.
    await office.client.mutate('layoutItem.save', { ...laid, planId: 'foyer', at: [3_000, 1_000], drawing: 'b', width: 8, cols: 16, panelsKg: 850 })
    await office.client.mutate('venueMark.save', { ...mark, points: [[31_000, 4_000]], drawing: 'b' })
    await office.client.sync()
    expect(office.client.view().problems).toEqual([])

    van.signal.on = true
    await van.client.sync()
    expect(van.client.view().problems).toEqual([])
    expect(await latest(app, 'layoutItem', 'scr')).toMatchObject({ planId: 'foyer', at: [3_000, 1_000], drawing: 'b', width: 8, cols: 16, panelsKg: 850, height: 3.5, rows: 7, note: 'Upstage centre' })
    expect(await latest(app, 'venueMark', 'r1')).toMatchObject({ points: [[31_000, 4_000]], drawing: 'b', note: 'Ask the house first' })
  })

  it('turns down a change to what travels with a box the other person changed, in words, as it would the box', async () => {
    const { app, van, office } = await twoOnALayout()
    // The phone sets the panels across, and the room, each without touching the box it goes with.
    await van.client.mutate('layoutItem.save', { ...laid, cols: 10 })
    await office.client.mutate('layoutItem.save', { ...laid, width: 8, cols: 16 })
    await office.client.sync()
    van.signal.on = true
    await van.client.sync()
    expect(van.client.view().problems.map((p) => p.reason.message)).toEqual([expect.stringMatching(/^Someone changed the width of Main screen in the layout on another device/)])
    expect(await latest(app, 'layoutItem', 'scr')).toMatchObject({ width: 8, cols: 16 })

    await van.client.dismissProblem(van.client.view().problems.map((p) => p.mutation.id))
    van.signal.on = false
    await van.client.mutate('layoutItem.save', { ...laid, width: 8, cols: 16, planId: 'foyer' })
    await office.client.mutate('layoutItem.save', { ...laid, width: 8, cols: 16, at: [1_000, 1_000] })
    await office.client.sync()
    van.signal.on = true
    await van.client.sync()
    expect(van.client.view().problems.map((p) => p.reason.message)).toEqual([expect.stringMatching(/^Someone changed the place of Main screen in the layout on another device/)])
    expect(await latest(app, 'layoutItem', 'scr')).toMatchObject({ planId: 'hall', at: [1_000, 1_000] })
  })

  it('still takes both when each changed something of their own', async () => {
    const { app, van, office } = await twoOnALayout()
    await van.client.mutate('layoutItem.save', { ...laid, height: 4, rows: 8 })
    await office.client.mutate('layoutItem.save', { ...laid, width: 8, cols: 16 })
    await office.client.sync()
    van.signal.on = true
    await van.client.sync()
    expect(van.client.view().problems).toEqual([])
    expect(await latest(app, 'layoutItem', 'scr')).toMatchObject({ width: 8, cols: 16, height: 4, rows: 8 })
  })
})

describe('what a save is said never to change (shared/src/checked.ts)', () => {
  /** Another value for each, sent in a save of the record once it is there. */
  const OTHER: Partial<Record<CommandName, Record<string, unknown>>> = {
    'document.save': { personId: 'eimear' },
    'attachment.save': { owner: 'client', ownerId: 'bw' },
    'venueMark.save': { planId: 'foyer' },
    'layoutItem.save': { projectId: 'past' },
    'rackSlot.set': { rackId: 'y10p' },
    'vehicleDocument.save': { vehicleId: 'car' },
    'debrief.save': { jobId: 'past' },
  }
  /** Proved where the record is made, since it takes more than a change to make one; or true by how the record is found. */
  const ELSEWHERE: Partial<Record<CommandName, string>> = {
    'venueSight.save': 'venue-sights.test.ts: a save that names another plan is refused',
    'quote.save': "quotes.test.ts: 'That quote belongs to another job.'",
    'leave.allowance': "Found by whose it is and the year (its idOf), so another person's is another record.",
  }
  const never = (Object.keys(CHECKED) as CommandName[]).flatMap((name) =>
    Object.entries(checkedOf(name)!.also ?? {})
      .filter(([, why]) => /never changes/.test(why as string))
      .map(([f]) => ({ name, f }))
  )

  it('has a row for every one', () => {
    const rows = [...Object.entries(OTHER).flatMap(([name, other]) => Object.keys(other!).map((f) => `${name}.${f}`)), ...Object.keys(ELSEWHERE)]
    const needed = never.map(({ name, f }) => (ELSEWHERE[name] ? name : `${name}.${f}`))
    expect([...new Set(rows)].sort(), 'Each box said never to change in shared/src/checked.ts has a row here that tries to change it').toEqual([...new Set(needed)].sort())
  })

  it('is refused, or leaves it as it was', async () => {
    const { app } = await withAPlan()
    await addPlan(app, 'foyer', 'Foyer')
    const debrief = BOXES.find((b) => b.name === 'debrief.save')!
    const made: { name: CommandName; args: Record<string, unknown> }[] = [
      ...REMOVED.filter((g) => OTHER[g.save]).map((g) => ({ name: g.save, args: g.args })),
      { name: 'debrief.save', args: debrief.before![0]!.args as Record<string, unknown> },
    ]
    for (const g of REMOVED.filter((r) => OTHER[r.save])) await ok(app, ...(g.before ?? []), m(g.save, g.args as never))
    await ok(app, ...debrief.before!)
    expect(made.map((r) => r.name).sort()).toEqual(Object.keys(OTHER).sort())

    for (const { name, args } of made) {
      const other = OTHER[name]!
      const res = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations: [m(name, { ...args, ...other } as never)] } })
      const [result] = res.json().results as { status: string }[]
      const now = await latest<Record<string, unknown>>(app, checkedOf(name)!.entity, args.id as string)
      // Whatever it answered, the record is whose it was.
      for (const f of Object.keys(other)) expect(now?.[f], `${name} changed ${f} (${result!.status})`).toEqual(args[f])
    }
  })
})

