import { describe, expect, it } from 'vitest'
import { jobHas, joiningWords, keptJob, quotedTwice } from '../src/combining.ts'
import type { Offer } from '../src/crew.ts'
import type { Project } from '../src/jobs.ts'
import type { Entities, EntityName } from '../src/model.ts'
import { joinedText } from '../src/plain.ts'
import type { Change, PullResponse, PushRequest, PushResponse } from '../src/protocol.ts'
import { PLAIN_PRODUCT } from '../src/stock.ts'
import { MemoryStorage, SyncClient, type Transport } from '../src/sync/client.ts'

/**
 * Making several jobs one, said before it's pressed (ADR 0305; audit of 22 December 2026, finding 6): what goes across from
 * each, counted; where the one job can't be what each of them was; and what goes. Made-up jobs throughout.
 */

class Server implements Transport {
  seq = 0
  changes: Change[] = []
  give<E extends EntityName>(entity: E, data: Entities[E] & { id: string }) {
    this.changes.push({ seq: ++this.seq, entity, id: data.id, op: 'put', data })
  }
  async push(req: PushRequest): Promise<PushResponse> {
    return { results: req.mutations.map((m) => ({ id: m.id, status: 'applied', seq: ++this.seq })) }
  }
  async pull(after: number): Promise<PullResponse> {
    return { changes: this.changes.filter((c) => c.seq > after), cursor: this.seq, more: false }
  }
}

/** A job on some days of August 2026. */
function job(server: Server, id: string, name: string, days: readonly [number, number], over: Partial<Project> = {}) {
  const on = (n: number) => `2026-08-${String(n).padStart(2, '0')}`
  server.give('project', { id, name, clientId: null, venueId: null, status: 'confirmed', notes: '', ...over })
  server.give('phase', { id: `${id}-show`, projectId: id, name: 'Show', start: on(days[0]), end: on(days[1]), venueId: null, notes: '' })
}
const kit = (server: Server, jobId: string, qty: number, phaseId: string | null = null) =>
  server.give('kitLine', { id: `${jobId}-kit${phaseId ?? ''}`, projectId: jobId, phaseId, modelId: 'desk', qty, subhireQty: 0, supplier: '', notes: '' })
/** A call on a job's show, with one person on it when `status` says how they stand. */
function crew(server: Server, jobId: string, status?: Offer['status']) {
  server.give('crewCall', { id: `${jobId}-call`, projectId: jobId, phaseId: `${jobId}-show`, project: jobId, phase: 'Show', venue: '', role: 'Tech', start: '2026-08-20', end: '2026-08-20', callTime: null, needed: 1, dayRateCents: null, details: '', replyBy: null, status: 'open' })
  if (status) server.give('offer', { id: `${jobId}-offer`, callId: `${jobId}-call`, personId: 'aoife', status, days: ['2026-08-20'], dayRateCents: null, counterRateCents: null, note: '', respondedAt: null, respondedVia: null, override: false, seenAt: null })
}

async function phone(server: Server) {
  server.give('person', { id: 'aoife', name: 'Aoife Byrne', kind: 'freelancer', email: null, phone: null, skills: [], dayRateCents: null, notes: '', linkToken: 'aoife-link-0000000000000', archived: false, approvesLeave: false, role: null, department: null, level: 1, knownAs: null, certificates: {}, company: null })
  server.give('client', { id: 'mcd', name: 'MCD', contacts: [], notes: '' })
  server.give('client', { id: 'aiken', name: 'Aiken', contacts: [], notes: '' })
  server.give('model', { ...PLAIN_PRODUCT, id: 'desk', name: 'dLive S5000', manufacturer: 'Allen & Heath', department: 'audio', category: 'Consoles', tracking: 'counted', notes: '', archived: false } as never)
  const client = await new SyncClient({ storage: new MemoryStorage(), transport: server, clientId: 'phone', now: () => new Date('2026-08-01T09:00:00Z') }).open()
  await client.sync()
  return client.view()
}

/** The words for making every job but the first part of it. */
async function words(server: Server, name: string, ids: readonly [string, ...string[]]) {
  const view = await phone(server)
  const [into, ...from] = ids.map((id) => view.jobs.jobs.find((j) => j.id === id)!)
  return joiningWords(view, into!, from, name)
}

describe('which job is kept', () => {
  const j = (id: string, name: string, status: Project['status'] = 'confirmed') => ({ id, name, status })
  const none = () => false

  it('is the one with a quote, or the furthest on, or the one already called that, or the first', () => {
    const jobs = [j('lx', 'EP - LX', 'enquiry'), j('audio', 'EP - Audio'), j('ep', 'EP')]
    expect(keptJob(jobs, 'EP', (x) => x.id === 'lx')?.id).toBe('lx')
    expect(keptJob(jobs, 'EP - LX', none)?.id).toBe('audio')
    expect(keptJob(jobs, ' ep ', none)?.id).toBe('ep')
    expect(keptJob(jobs, 'Electric Picnic', none)?.id).toBe('audio')
    expect(keptJob([], 'EP', none)).toBeUndefined()
  })

  it('says why two that each have a quote stay two', () => {
    expect(quotedTwice(['EP - LX', 'EP - Audio'])).toBe('EP - LX and EP - Audio each have a quote. A job has one quote, so make them one by hand.')
    expect(quotedTwice(['A', 'B', 'C'])).toBe('A, B and C each have a quote. A job has one quote, so make them one by hand.')
  })
})

describe('what goes across', () => {
  it('counts each thing on a job, in the words its own tabs use, and says nothing of what it has none of', async () => {
    const server = new Server()
    job(server, 'lx', 'EP - LX', [20, 21])
    job(server, 'audio', 'EP - Audio', [20, 21])
    // A second phase on a day it already has is no more days.
    server.give('phase', { id: 'audio-out', projectId: 'audio', name: 'Load out', start: '2026-08-21', end: '2026-08-22', venueId: null, notes: '' })
    crew(server, 'audio', 'confirmed')
    kit(server, 'audio', 36)
    server.give('vehicle', { id: 'van', name: 'Big Van', registration: '', kind: 'van', seats: 3, payloadKg: null, notes: '', checks: {}, outOfService: null, archived: false } as never)
    server.give('vehicleBooking', { id: 'b1', vehicleId: 'van', projectId: 'audio', phaseId: null, start: '2026-08-20', end: '2026-08-22', driverId: null, notes: '', override: false })
    for (const [id, status] of [['o1', 'sent'], ['o2', 'cancelled']] as const)
      server.give('subhireOrder', { id, projectId: 'audio', supplier: 'PSI', number: 1, status, delivery: 'collect', inDay: null, backDay: null, lines: [], supplierRef: '', notes: '', madeAt: '2026-08-01T09:00:00Z' } as never)
    for (const id of ['p1', 'p2']) server.give('jobPhoto', { id, jobId: 'audio', caption: '', tags: [], width: 4, height: 3, bytes: 9, addedBy: null, addedAt: '2026-08-21T09:00:00Z' })
    server.give('attachment', { id: 'plan', owner: 'job', ownerId: 'audio', kind: 'other', title: 'Plan', link: 'https://example.com/plan', file: null, crew: true, addedAt: '2026-08-01T09:00:00Z' })
    server.give('task', { id: 'haze', kind: 'hand', title: 'Order haze fluid', note: '', jobId: 'audio', ownerId: null, dueOn: null, first: false, doneAt: null, doneBy: null, madeBy: null, madeAt: '2026-08-01T09:00:00Z' })
    server.give('fault', { id: 'f1', kind: 'damaged', assetId: null, modelId: 'desk', qty: 1, projectId: 'audio', usable: false, note: 'Screen', repair: '', at: '2026-08-22T09:00:00Z', outcome: null, closedAt: null })
    server.give('siteTime', { id: 'audio-offer.2026-08-20', offerId: 'audio-offer', personId: 'aoife', jobId: 'audio', day: '2026-08-20', arrived: '08:00', left: null, by: null, savedAt: '2026-08-20T08:00:00Z' })
    server.give('consumableUse', { id: 'u1', projectId: 'audio', modelId: 'desk', qty: 2, by: null, at: '2026-08-22T09:00:00Z' })
    server.give('loadOut', { id: 'audio.loadout', jobId: 'audio', by: null, pieces: 36, short: [], savedAt: '2026-08-22T09:00:00Z' })
    server.give('debrief', { id: 'd1', jobId: 'audio', by: null, wrong: '', unused: '', venue: 'Lift is out', savedAt: '2026-08-23T09:00:00Z' })
    server.give('flySheet', { id: 'hang', jobId: 'audio', name: 'Main left', design: '', box: 'J', boxes: ['J8'], splays: [], frame: '', frameAngle: null, top: null, bottom: null, weightKg: null, points: [], note: '', rev: 1, issued: null, ticks: [], opened: [] })
    const view = await phone(server)
    const [audio, lx] = ['audio', 'lx'].map((id) => view.jobs.jobs.find((j) => j.id === id)!)
    expect(jobHas(view, audio!)).toEqual([
      '3 days',
      '1 crew call',
      '36 items of kit',
      '1 vehicle',
      '1 order to a supplier',
      '2 photos',
      '1 document',
      '1 task',
      '1 fault',
      'hours on site',
      'what it used up',
      'a load-out check',
      '1 debrief',
      '1 fly sheet',
    ])
    expect(jobHas(view, lx!)).toEqual(['2 days'])
  })
})

describe('the question', () => {
  it('says what one job takes to another, and what it is called after', async () => {
    const server = new Server()
    job(server, 'lx', 'EP - LX', [20, 20])
    job(server, 'audio', 'EP - Audio', [20, 20])
    kit(server, 'audio', 2)
    expect(await words(server, 'EP', ['lx', 'audio'])).toEqual({
      lead: 'Everything on EP - Audio goes onto EP - LX: 1 day and 2 items of kit, with its notes and any emails about it.',
      moves: [],
      differs: [],
      last: "EP - LX is renamed EP, and EP - Audio is removed. Anyone booked stays booked. It can't be split again in one go: each day can be moved to a new job by hand.",
    })
  })

  it('is a line for each when there are several, and says only what goes when the name stays', async () => {
    const server = new Server()
    job(server, 'ep', 'EP', [20, 20])
    job(server, 'lx', 'EP - LX', [20, 20])
    job(server, 'audio', 'EP - Audio', [20, 20])
    kit(server, 'audio', 2)
    const said = await words(server, 'EP', ['ep', 'lx', 'audio'])
    expect(said.lead).toBe('Everything on the other 2 jobs goes onto EP, with their notes and any emails about them:')
    expect(said.moves).toEqual([
      { id: 'lx', text: 'EP - LX: 1 day' },
      { id: 'audio', text: 'EP - Audio: 1 day and 2 items of kit' },
    ])
    expect(said.last).toBe("The other 2 jobs are removed. Anyone booked stays booked. It can't be split again in one go: each day can be moved to a new job by hand.")
  })

  it('tells two of the same name apart by their days', async () => {
    const server = new Server()
    job(server, 'fri', 'Opium', [21, 21])
    job(server, 'sat', 'Opium', [22, 22])
    const said = await words(server, 'Opium', ['fri', 'sat'])
    expect(said.lead).toBe('Everything on Opium (Sat 22 Aug) goes onto Opium (Fri 21 Aug): 1 day, with its notes and any emails about it.')
    expect(said.last.startsWith('Opium (Sat 22 Aug) is removed.')).toBe(true)
  })

  it("says whose the others were, when they're for somebody else", async () => {
    const server = new Server()
    // None on the one kept: the first any of them has is the one job's.
    job(server, 'ep', 'EP', [20, 20])
    job(server, 'lx', 'EP - LX', [20, 20], { clientId: 'aiken' })
    job(server, 'audio', 'EP - Audio', [20, 20], { clientId: 'mcd' })
    job(server, 'video', 'EP - Video', [20, 20], { clientId: 'mcd' })
    expect((await words(server, 'EP', ['ep', 'lx', 'audio', 'video'])).differs).toEqual(['EP - Audio and EP - Video are for MCD: the one job is for Aiken.'])
  })

  it('says where it stands when they differ, and what that is for the crew', async () => {
    const mixed = async (kept: Project['status'], other: Project['status'], on?: Offer['status']) => {
      const server = new Server()
      job(server, 'lx', 'EP - LX', [20, 20], { status: kept })
      job(server, 'audio', 'EP - Audio', [20, 20], { status: other })
      crew(server, 'audio', on)
      return words(server, 'EP', ['lx', 'audio'])
    }
    expect((await mixed('confirmed', 'enquiry')).differs).toEqual(['EP - Audio is an enquiry and EP - LX is confirmed, so the one job is confirmed.'])
    expect((await mixed('confirmed', 'enquiry', 'offered')).differs).toEqual([
      "EP - Audio is an enquiry and EP - LX is confirmed, so the one job is confirmed, and anyone holding the day for EP - Audio sees it's going ahead.",
    ])
    // Both hold the day, so the crew see nothing new.
    expect((await mixed('quoted', 'enquiry', 'offered')).differs).toEqual(['EP - Audio is an enquiry and EP - LX is quoted, so the one job is quoted.'])
    // The one with the quote is kept, and it isn't a yes yet: nobody is told that anyone booked stays booked.
    const back = await mixed('quoted', 'confirmed', 'confirmed')
    expect(back.differs).toEqual(['EP - Audio is confirmed and EP - LX is quoted, so the one job is quoted until you confirm it, and anyone booked on EP - Audio is asked to hold the day until then.'])
    expect(back.last).not.toContain('stays booked')
    expect((await mixed('quoted', 'confirmed')).last).toContain('Anyone booked stays booked.')
  })

  it("says kit down for the whole of a job is held on all the one job's days", async () => {
    const server = new Server()
    job(server, 'lx', 'EP - LX', [20, 23])
    job(server, 'audio', 'EP - Audio', [20, 20])
    kit(server, 'lx', 4)
    kit(server, 'audio', 2)
    expect((await words(server, 'EP', ['lx', 'audio'])).differs).toEqual(["The kit on EP - Audio is held for all the one job's days, Thu 20 Aug to Sun 23 Aug."])
    // Kit for a phase stays on that phase's days.
    const phased = new Server()
    job(phased, 'lx', 'EP - LX', [20, 23])
    job(phased, 'audio', 'EP - Audio', [20, 20])
    kit(phased, 'audio', 2, 'audio-show')
    expect((await words(phased, 'EP', ['lx', 'audio'])).differs).toEqual([])
  })

  it("says whose delivery a dry hire keeps, and that notes too long for one job are cut", async () => {
    const server = new Server()
    job(server, 'a', 'Tay hire', [20, 20], { kind: 'hire', hire: { handover: 'delivery', address: 'Unit 4' }, notes: 'x'.repeat(3000), officeNotes: 'Paid.' })
    job(server, 'b', 'Tay hire LX', [20, 20], { kind: 'hire', hire: { handover: 'collection' }, notes: 'y'.repeat(3000), officeNotes: 'Paid.' })
    expect((await words(server, 'Tay hire', ['a', 'b'])).differs).toEqual([
      "Tay hire LX has its own delivery or collection: the one job keeps Tay hire's.",
      'Their notes for the crew are longer together than a job holds, so the end is cut: keep a copy of them first.',
    ])
  })

  it('counts jobs rather than naming more than three', async () => {
    const server = new Server()
    job(server, 'ep', 'EP', [20, 20], { clientId: 'aiken' })
    const others = ['lx', 'audio', 'video', 'laser']
    for (const id of others) job(server, id, `EP - ${id}`, [20, 20], { clientId: 'mcd' })
    expect((await words(server, 'EP', ['ep', ...others])).differs).toEqual(['4 of them are for MCD: the one job is for Aiken.'])
  })
})

describe('notes joined', () => {
  it('keeps each once with a blank line between, and cuts the end when they are too long', () => {
    expect(joinedText([' Rig plot to follow. ', '', 'Two vans.', 'Rig plot to follow.'], 100)).toEqual({ text: 'Rig plot to follow.\n\nTwo vans.', cut: false })
    const long = joinedText(['a'.repeat(60), 'b'.repeat(60)], 100)
    expect(long.cut).toBe(true)
    expect(long.text).toHaveLength(100)
    expect(long.text.endsWith('b…')).toBe(true)
    // Never half an emoji, which the database can't hold.
    expect(joinedText(['ab👍c'], 4).text).toBe('ab…')
  })
})
