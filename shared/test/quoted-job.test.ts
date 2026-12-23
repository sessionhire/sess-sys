import { describe, expect, it } from 'vitest'
import type { CommandInput, CommandName } from '../src/commands.ts'
import type { PullResponse, PushRequest, PushResponse } from '../src/protocol.ts'
import { behindRows, jobDaysWords, jobForDraft, jobMark, jobMoves, linesBehind, moveWords, printedJob, quotedJob, withDaysOf, type JobForQuote, type QuotedJob } from '../src/quoted-job.ts'
import type { Quote, QuoteLine } from '../src/quotes.ts'
import { MemoryStorage, SyncClient, type Transport } from '../src/sync/client.ts'
import { movedLines, quotesToFollow } from '../src/sync/money-view.ts'
import { standing } from '../src/sync/standing.ts'
import { todoRows } from '../src/sync/todo.ts'

/**
 * The job a quote is for (ADR 0307): what a version keeps of it, what counts as the job having moved since, and which of a
 * draft's lines still have the days it had; then on a device, a quote with the client whose job moves under it.
 */

const today = '2027-01-01'
const vicar = { id: 'vicar', name: 'Vicar Street', address: 'Vicar Street\n58 Thomas Street\nDublin 8' }
const bw = { id: 'bw', name: 'Brightwater Events', address: '1 The Quay\nDublin 2', paymentTerms: 30 as const, contacts: [{ name: 'Aoife Byrne', role: 'Producer', email: 'aoife@example.com', phone: '+353 1 000 0000' }, { name: 'Sam Doyle', role: 'Accounts', email: null, phone: null }] }
const phase = (id: string, start: string, end = start) => ({ id, start, end })
const base: JobForQuote = {
  name: 'Winter Gala',
  kind: 'gig',
  venue: vicar,
  client: bw,
  phases: [phase('show', '2027-01-04'), phase('build', '2027-01-03')],
  kit: [{ id: 'pa', phaseId: null }, { id: 'cable', phaseId: 'show' }],
  calls: [{ id: 'rig', start: '2027-01-03', end: '2027-01-03', status: 'open' }, { id: 'off', start: '2027-01-03', end: '2027-01-04', status: 'cancelled' }],
}
const job = (more: Partial<JobForQuote> = {}): QuotedJob => quotedJob({ ...base, ...more })
const was = job()
const grown = { phases: [phase('build', '2027-01-03'), phase('show', '2027-01-04', '2027-01-07')] }
const line = (id: string, more: Partial<QuoteLine> = {}): QuoteLine => ({ id, kind: 'kit', what: id, ref: 'pa', group: 'Audio', qty: 1, days: 2, unitCents: 10_000, vat: '23', ...more })
const moves = (now: QuotedJob, from = was, lines = [line('PA')]) => jobMoves({ lines }, from, now)

describe('the job a version of a quote keeps', () => {
  it('is what the client is shown of it, and the days each line follows, with nobody’s email or phone', () => {
    expect(was).toEqual({
      name: 'Winter Gala',
      kind: 'gig',
      phases: [phase('build', '2027-01-03'), phase('show', '2027-01-04')],
      days: { pa: 2, cable: 1, rig: 1 },
      venue: vicar,
      client: { id: 'bw', name: 'Brightwater Events', address: '1 The Quay\nDublin 2', contact: 'Aoife Byrne', paymentTerms: 30 },
    })
    expect(quotedJob(base, 'Sam Doyle').client?.contact).toBe('Sam Doyle')
    expect(JSON.stringify(quotedJob({ ...base, hire: { handover: 'delivery', address: '3 Pier Road', outTime: '09:00', pin: { lat: 53.3, lng: -6.2 } } }))).not.toMatch(/example\.com|\+353|53\.3/)
    // A job with nothing on it yet.
    expect(quotedJob({ name: 'New', phases: [] })).toEqual({ name: 'New', kind: 'gig', phases: [] })
  })

  it('prints as the job did: its days, its venue, who it’s for and their terms', () => {
    expect(printedJob(was)).toEqual({
      name: 'Winter Gala',
      kind: 'gig',
      span: { start: '2027-01-03', end: '2027-01-04' },
      venue: vicar,
      client: { name: 'Brightwater Events', address: '1 The Quay\nDublin 2', contacts: [{ name: 'Aoife Byrne', role: '', email: null, phone: null }], paymentTerms: 30 },
    })
    expect(printedJob(quotedJob({ name: 'New', phases: [] }))).toMatchObject({ span: undefined, venue: undefined, client: undefined })
  })
})

describe('whether the job has moved since', () => {
  it('has when it works other days, more, fewer or the same number on others', () => {
    expect(moves(was)).toEqual([])
    expect(moves(job(grown))).toEqual(['days'])
    expect(moves(job({ phases: [phase('show', '2027-01-04')] }))).toEqual(['days'])
    expect(moves(job({ phases: [phase('build', '2027-01-10'), phase('show', '2027-01-11')] }))).toEqual(['days'])
    expect(moves(job({ phases: [] }))).toEqual(['days'])
    // The same first and last day, with a day between them gone.
    const three = job({ phases: [phase('all', '2027-01-03', '2027-01-05')] })
    expect(moves(job({ phases: [phase('in', '2027-01-03'), phase('out', '2027-01-05')] }), three)).toEqual(['days'])
  })

  it('has not when the same days are cut up another way, or a name is put right', () => {
    expect(moves(job({ phases: [phase('one', '2027-01-03', '2027-01-04')] }))).toEqual([])
    expect(moves(job({ name: 'The Winter Gala', venue: { ...vicar, name: 'Vicar St' }, client: { ...bw, name: 'Brightwater' } }))).toEqual([])
    // Crew and kit coming and going is said apart, line by line.
    expect(moves(job({ kit: [], calls: [] }))).toEqual([])
  })

  it('has when it goes to another venue or client, and not when one is filled in', () => {
    expect(moves(job({ venue: { id: 'arena', name: '3Arena', address: '' }, client: { ...bw, id: 'other' } }))).toEqual(['venue', 'client'])
    expect(moves(job({ venue: undefined }))).toEqual(['venue'])
    expect(moves(was, job({ venue: undefined, client: undefined }))).toEqual([])
  })

  it('holds a quote sent before the job had days to the days it charges', () => {
    const undated = job({ phases: [] })
    expect(moves(was, undated)).toEqual([])
    expect(moves(job(grown), undated)).toEqual(['days'])
    // By its longest line, by the days it's out where a rule says what's charged; nothing by the day says nothing.
    expect(moves(job(grown), undated, [line('PA', { days: 1 }), line('LX', { rate: 'month8', out: 5, days: 3 })])).toEqual([])
    expect(moves(job(grown), undated, [line('Delivery', { per: 'once', days: 1 })])).toEqual([])
  })

  it('has when a dry hire is delivered rather than collected, or somewhere else', () => {
    const hire = (h: JobForQuote['hire']) => job({ kind: 'hire', hire: h })
    const pier = hire({ handover: 'delivery', address: '3 Pier Road\nCork' })
    expect(moves(pier, hire({ handover: 'collection' }))).toEqual(['handover'])
    expect(moves(pier, hire({ handover: 'delivery', address: '3  PIER ROAD\nCork' }))).toEqual([])
    expect(moves(pier, hire({ handover: 'delivery', address: '9 Quay Street\nGalway' }))).toEqual(['handover'])
    // Nothing said is collected, as its quote says (ADR 0183); an address filled in is no move, nor is a time.
    expect(moves(hire({ handover: 'collection', outTime: '09:00' }), hire(null))).toEqual([])
    expect(moves(pier, hire({ handover: 'delivery' }))).toEqual([])
    // A gig is never handed over.
    expect(moves(job({ hire: { handover: 'delivery' } }))).toEqual([])
  })

  it('is told apart from the job as it was last left by a mark that only a move changes', () => {
    expect(jobMark(job({ phases: [phase('one', '2027-01-03', '2027-01-04')], name: 'Gala' }))).toBe(jobMark(was))
    const marks = [was, job(grown), job({ venue: undefined }), job({ client: undefined }), job({ kind: 'hire' })].map(jobMark)
    expect(new Set(marks).size).toBe(marks.length)
    expect(jobMark(was).length).toBeLessThanOrEqual(20)
  })

  it('is said as it was and as it is', () => {
    const now = job({ ...grown, venue: { id: 'arena', name: '3Arena', address: 'North Wall Quay' } })
    expect(moveWords(['days', 'venue'], was, now, today)).toEqual([
      { kind: 'days', label: 'Days', was: 'Sun 3 Jan to Mon 4 Jan (2 days)', now: 'Sun 3 Jan to Thu 7 Jan (5 days)' },
      { kind: 'venue', label: 'Venue', was: 'Vicar Street', now: '3Arena' },
    ])
    expect(jobDaysWords(job({ phases: [] }))).toBe('No dates')
    expect(jobDaysWords(job({ phases: [phase('show', '2027-01-04')] }), today)).toBe('Mon 4 Jan')
    // Far from today, the year is said once; and on both only where it isn't the same one.
    expect(moveWords(['days'], was, now, '2026-12-23')[0]).toMatchObject({ was: 'Sun 3 Jan to Mon 4 Jan (2 days)', now: 'Sun 3 Jan to Thu 7 Jan 2027 (5 days)' })
    expect(moveWords(['days'], job({ phases: [phase('show', '2026-12-30')] }), was, '2026-12-23')[0]).toMatchObject({ was: 'Wed 30 Dec', now: 'Sun 3 Jan to Mon 4 Jan 2027 (2 days)' })
    expect(moveWords(['days'], job({ phases: [phase('show', '2026-12-30')] }), was, '2027-01-02')[0]).toMatchObject({ was: 'Wed 30 Dec 2026', now: 'Sun 3 Jan to Mon 4 Jan (2 days)' })
    // Alike by their first and last day, or by name, so what's different is said.
    const [a, b] = [job({ phases: [phase('a', '2027-01-03', '2027-01-04'), phase('b', '2027-01-06')] }), job({ phases: [phase('a', '2027-01-03'), phase('b', '2027-01-05', '2027-01-06')] })]
    expect(moveWords(['days'], a, b, today)[0]).toMatchObject({ was: 'Sun 3 Jan, Mon 4 Jan, Wed 6 Jan', now: 'Sun 3 Jan, Tue 5 Jan, Wed 6 Jan' })
    expect(moveWords(['venue'], was, job({ venue: { id: 'other', name: 'Vicar Street', address: '1 Main Street, Cork' } }))[0]).toMatchObject({ was: 'Vicar Street', now: 'Vicar Street, 1 Main Street, Cork' })
  })
})

describe('the lines of a draft still for the days the job had', () => {
  const now = job({ ...grown, calls: [{ id: 'rig', start: '2027-01-03', end: '2027-01-05', status: 'open' }] })
  const ids = (lines: QuoteLine[], from: QuotedJob | undefined = was) => linesBehind(lines, from, now).behind.map((b) => [b.line.id, b.was, b.now])

  it('are those with the days of the kit, the crew call or the job they follow', () => {
    expect(ids([line('PA'), line('Cable', { ref: 'cable', days: 1 }), line('Rigger', { kind: 'crew', ref: 'rig', days: 1 }), line('Generator', { kind: 'other', ref: null })])).toEqual([
      ['PA', 2, 5],
      ['Cable', 1, 4],
      ['Rigger', 1, 3],
      ['Generator', 2, 5],
    ])
    // By the days it's out, where a rule says how many of them are charged.
    expect(ids([line('LX', { rate: 'month8', out: 2, days: 2 })])).toEqual([['LX', 2, 5]])
  })

  it('are not those charged once, words, worked out by the quote, or whose days are the office’s own', () => {
    expect(ids([line('Delivery', { per: 'once' }), line('A note', { words: true, per: 'once' }), line('Travel', { extra: 'travel' }), line('PA', { days: 5 })])).toEqual([])
    expect(linesBehind([line('PA', { days: 3 }), line('LX')], was, now)).toMatchObject({ byHand: 1, behind: [{ was: 2, now: 5 }] })
    // Off the job, or on it since: the card says that apart. And nothing to go by on a draft from before this was kept.
    expect(ids([line('Gone', { ref: 'was-there' })])).toEqual([])
    expect(linesBehind([line('PA')], undefined, now)).toEqual({ behind: [], byHand: 0 })
  })

  it('take a package’s or a rack’s kit with the line it’s under', () => {
    const set = [line('Package', { packageId: 'p' }), line('Speaker', { ref: null, under: 'Package' }), line('Stand', { ref: null, under: 'Package', days: 1 })]
    expect(ids(set)).toEqual([['Package', 2, 5], ['Speaker', 2, 5]])
    expect(linesBehind(set, was, now).byHand).toBe(0)
    expect(behindRows(linesBehind(set, was, now).behind).map((r) => r.words)).toEqual(['Package: 5 days on the job, 2 on the quote'])
  })

  it('are named up to three alike, then counted', () => {
    const many = (n: number) => behindRows(linesBehind([...Array.from({ length: n }, (_, i) => line(`Line ${i + 1}`)), line('Rigger', { kind: 'crew', ref: 'rig', days: 1 })], was, now).behind).map((r) => r.words)
    expect(many(2)).toEqual(['Line 1: 5 days on the job, 2 on the quote', 'Line 2: 5 days on the job, 2 on the quote', 'Rigger: 3 days on the job, 1 on the quote'])
    expect(many(38)).toEqual(['Line 1, Line 2 and 36 more: 5 days on the job, 2 on the quote', 'Rigger: 3 days on the job, 1 on the quote'])
  })

  it('keep the draft for the job as it was, until none is left', () => {
    const lines = [line('PA'), line('LX')]
    expect(jobForDraft(lines, undefined, now)).toEqual(now)
    expect(jobForDraft(lines, was, now)).toEqual({ ...was, days: { ...now.days, ...was.days } })
    expect(jobForDraft([lines[0]!, { ...lines[1]!, days: 5 }], was, now).phases).toEqual(was.phases)
    expect(jobForDraft(lines.map((l) => withDaysOf(l, 5)), was, now)).toEqual(now)
    // Kit put on since comes with the days it has.
    const more = job({ ...grown, kit: [...base.kit!, { id: 'lx', phaseId: null }] })
    expect(jobForDraft(lines, was, more).days).toMatchObject({ pa: 2, lx: 5 })
  })

  it('are charged for their new days by their own rule', () => {
    expect(withDaysOf(line('PA'), 5)).toMatchObject({ days: 5 })
    expect(withDaysOf(line('LX', { rate: 'month8', out: 2, days: 2 }), 5)).toMatchObject({ rate: 'month8', out: 5, days: 3 })
  })
})

/** A server that applies everything. */
class Server implements Transport {
  seq = 0
  changes: PullResponse['changes'] = []
  push = async (req: PushRequest): Promise<PushResponse> => ({ results: req.mutations.map((m) => ({ id: m.id, status: 'applied' as const, seq: ++this.seq })) })
  pull = async (after: number): Promise<PullResponse> => ({ changes: this.changes.filter((c) => c.seq > after), cursor: Math.max(after, this.seq), more: false })
  put(entity: PullResponse['changes'][number]['entity'], id: string, data: unknown) {
    this.changes.push({ seq: ++this.seq, entity, id, op: 'put', data })
  }
  job(id: string, name: string, day: string, more: object = {}) {
    this.put('project', id, { id, name, clientId: 'bw', venueId: 'vicar', status: 'quoted', kind: 'gig', notes: '', madeOn: '2026-12-10', ...more })
    this.put('phase', `${id}.show`, { id: `${id}.show`, projectId: id, name: 'Show', start: day, end: day, venueId: null, notes: '' })
  }
  quote(id: string, projectId: string, more: Partial<Quote> = {}) {
    this.put('quote', id, {
      ...{ id, projectId, version: 1, status: 'sent', lines: [line('PA', { ref: null, days: 1 })], discountPct: 0, notes: '', madeAt: '2026-12-11T09:00:00.000Z', savedAt: '2026-12-11T09:00:00.000Z' },
      ...{ sentOn: '2026-12-12', answeredOn: null, invoicedOn: null, invoiceRef: '', paidOn: null },
      ...more,
    })
  }
}
/** The job as it was when the made-up quotes went: one day, at Vicar Street. */
const sentFor = (id: string, day: string): QuotedJob => quotedJob({ ...base, phases: [phase(`${id}.show`, day)], kit: [], calls: [] })

async function office() {
  const server = new Server()
  server.put('client', 'bw', { ...bw, notes: '' })
  server.put('venue', 'vicar', { ...vicar, notes: '' })
  server.put('venue', 'arena', { id: 'arena', name: '3Arena', address: '', notes: '' })
  server.job('gala', 'Winter Gala', '2027-01-20')
  server.quote('q1', 'gala', { forJob: sentFor('gala', '2027-01-20') })
  server.job('ball', 'Spring Ball', '2027-01-15')
  server.quote('q2', 'ball', { status: 'accepted', answeredOn: '2026-12-14', forJob: sentFor('ball', '2027-01-15') })
  const device = await new SyncClient({ storage: new MemoryStorage(), transport: server, clientId: 'desk' }).open()
  await device.sync()
  const press = <N extends CommandName>(name: N, args: CommandInput<N>) => device.mutate(name, args)
  const follow = () => {
    const f = quotesToFollow(device.view().money, today)
    return Object.fromEntries(Object.entries(f).flatMap(([k, rows]) => (rows.length ? [[k, rows.map((r: { job: { id: string } }) => r.job.id)]] : [])))
  }
  const longer = (id: string, end: string) => press('phase.update', { id: `${id}.show`, end })
  /** The same, on another device, and here once it has synced. */
  const longerElsewhere = async (id: string, start: string, end: string) => {
    server.put('phase', `${id}.show`, { id: `${id}.show`, projectId: id, name: 'Show', start, end, venueId: null, notes: '' })
    await device.sync()
  }
  return { device, server, press, follow, longer, longerElsewhere }
}

describe('a quote with the client whose job moves', () => {
  it('is said on the quote and listed first to amend, and is nobody to ring or to put in step meanwhile', async () => {
    const { device, follow, longer } = await office()
    expect(follow()).toEqual({ waiting: ['gala'], chase: ['gala'], outOfStep: ['ball'] })
    expect(device.view().money.currentOf('gala')!.moved).toBeUndefined()

    await longer('gala', '2027-01-24')
    await longer('ball', '2027-01-16')
    // The soonest job first.
    expect(follow()).toEqual({ moved: ['ball', 'gala'] })
    const q = device.view().money.currentOf('gala')!
    expect(q.moved).toMatchObject({ what: ['days'], stands: false })
    expect(movedLines(q, today)).toEqual(['Days: Wed 20 Jan to Sun 24 Jan (5 days), was Wed 20 Jan'])
    expect(standing(device.view(), today)['quotes-moved'].map((x) => x.job.id)).toEqual(['ball', 'gala'])
    expect(standing(device.view(), today, { department: 'Audio' })['quotes-moved']).toEqual([])
    // Put back as it was, there's nothing to say.
    await longer('gala', '2027-01-20')
    expect(follow()).toMatchObject({ moved: ['ball'], waiting: ['gala'] })
  })

  it('stands when the office says so, until the job moves again, and can be taken back', async () => {
    const { device, press, follow, longer } = await office()
    await longer('gala', '2027-01-24')
    const mark = () => device.view().money.currentOf('gala')!.moved!.mark
    await press('quote.stands', { id: 'q1', for: mark() })
    expect(device.view().money.currentOf('gala')).toMatchObject({ moved: { stands: true }, stands: { by: null }, pending: true })
    expect(follow()).toMatchObject({ waiting: ['gala'] })
    expect(follow()).not.toHaveProperty('moved')
    await longer('gala', '2027-01-25')
    expect(follow()).toMatchObject({ moved: ['gala'] })
    await longer('gala', '2027-01-24')
    expect(follow()).not.toHaveProperty('moved')
    await press('quote.stands', { id: 'q1', for: null })
    expect(device.view().money.currentOf('gala')!.stands).toBeUndefined()
    expect(follow()).toMatchObject({ moved: ['gala'] })
  })

  it('is one thing to do on the To do list, in words that say what moved', async () => {
    const { device, server, press, longerElsewhere } = await office()
    const rows = () => todoRows(device.view(), today, { can: () => true, me: undefined }).filter((r) => /^(moved|amend|answered)\./.test(r.id))
    const markOf = (job: string) => device.view().money.currentOf(job)!.moved!.mark
    expect(rows().map((r) => r.id)).toEqual(['answered.ball'])
    await longerElsewhere('gala', '2027-01-20', '2027-01-24')
    await longerElsewhere('ball', '2027-01-15', '2027-01-16')
    expect(rows().map((r) => [r.id, r.title, r.line, r.href]).sort()).toEqual([
      [`moved.ball.${markOf('ball')}`, 'Check the quote for Spring Ball: the job has moved', 'Days: Fri 15 Jan to Sat 16 Jan (2 days), was Fri 15 Jan', '#jobs/ball/quote'],
      [`moved.gala.${markOf('gala')}`, 'Check the quote for Winter Gala: the job has moved', 'Days: Wed 20 Jan to Sun 24 Jan (5 days), was Wed 20 Jan', '#jobs/gala/quote'],
    ])
    // Dismissed, it's off the list for that move; the job moving again is a new task.
    const was = rows().find((r) => r.job?.id === 'gala')!
    await press('task.dismiss', { id: was.id, dismissed: true, by: null, said: was.title })
    expect(rows().map((r) => r.job?.id)).toEqual(['ball'])
    await longerElsewhere('gala', '2027-01-20', '2027-01-25')
    expect(rows().map((r) => r.job?.id).sort()).toEqual(['ball', 'gala'])
    // Asked for changes on their link too: the version that answers them is for the job as it is, so it's said once.
    server.quote('q1', 'gala', { forJob: sentFor('gala', '2027-01-20'), changesAsked: { name: 'Aoife', at: '2026-12-30T10:00:00.000Z', note: 'Five days, please' } })
    await device.sync()
    expect(rows().map((r) => r.id).sort()).toEqual(['amend.gala', `moved.ball.${markOf('ball')}`])
  })

  it('is answered by a new version, which keeps the days it was copied with until they’re put right', async () => {
    const { device, server, press, follow, longer, longerElsewhere } = await office()
    await longer('gala', '2027-01-24')
    const was = device.view().money.currentOf('gala')!
    const save = (days: number) => press('quote.save', { id: 'q3', projectId: 'gala', lines: was.lines.map((l) => withDaysOf({ ...l, id: 'new' }, days)), discountPct: 0, notes: '' })
    await save(1)
    let m = device.view().money
    expect(m.currentOf('gala')!.moved).toBeUndefined()
    expect(follow()).not.toHaveProperty('moved')
    const draft = m.draftOf('gala')!
    expect(draft.forJob?.phases).toEqual([phase('gala.show', '2027-01-20')])
    expect(behindRows(linesBehind(draft.lines, draft.forJob, m.jobNow('gala')!).behind).map((r) => r.words)).toEqual(['PA: 5 days on the job, 1 on the quote'])
    await save(5)
    m = device.view().money
    expect(m.draftOf('gala')!.forJob).toEqual(m.jobNow('gala', ''))
    // Sent, it's for the job as it is; and the version before stays as it went.
    await press('quote.sent', { id: 'q3', on: today })
    m = device.view().money
    expect(m.currentOf('gala')).toMatchObject({ id: 'q3', forJob: { phases: [phase('gala.show', '2027-01-20', '2027-01-24')] } })
    expect(m.currentOf('gala')!.moved).toBeUndefined()
    expect(m.quote('q1')!.forJob).toEqual(sentFor('gala', '2027-01-20'))
    server.quote('q3', 'gala', { version: 2, sentOn: today, forJob: m.currentOf('gala')!.forJob })
    await longerElsewhere('gala', '2027-01-20', '2027-01-25')
    expect(movedLines(device.view().money.currentOf('gala')!, today)).toEqual(['Days: Wed 20 Jan to Mon 25 Jan (6 days), was Wed 20 Jan to Sun 24 Jan (5 days)'])
  })

  it('says nothing of one invoiced or turned down, a job not going ahead or billed elsewhere, or one that went before this was kept', async () => {
    const { device, server, press, longerElsewhere } = await office()
    await longerElsewhere('gala', '2027-01-20', '2027-01-24')
    const moved = () => !!device.view().money.currentOf('gala')!.moved
    const with_ = async (more: Partial<Quote>) => {
      server.quote('q1', 'gala', { forJob: sentFor('gala', '2027-01-20'), ...more })
      await device.sync()
      return moved()
    }
    expect(moved()).toBe(true)
    expect(await with_({ status: 'declined', answeredOn: '2026-12-20' })).toBe(false)
    expect(await with_({ status: 'accepted', answeredOn: '2026-12-20', invoicedOn: '2026-12-21' })).toBe(false)
    expect(await with_({ forJob: undefined })).toBe(false)
    expect(await with_({})).toBe(true)
    await press('billing.said', { projectId: 'gala', how: 'elsewhere' })
    expect(moved()).toBe(false)
    await press('billing.said', { projectId: 'gala', how: null })
    await press('project.update', { id: 'gala', status: 'cancelled' })
    expect(moved()).toBe(false)
  })

  it('leaves a job that’s over to its bill, and still says on its quote that it ran for longer', async () => {
    const { device, press, longer } = await office()
    await press('project.update', { id: 'ball', status: 'confirmed' })
    await longer('ball', '2027-01-17')
    const f = quotesToFollow(device.view().money, '2027-01-18')
    expect(f.moved).toEqual([])
    expect(movedLines(device.view().money.currentOf('ball')!, '2027-01-18')).toEqual(['Days: Fri 15 Jan to Sun 17 Jan (3 days), was Fri 15 Jan'])
  })
})
