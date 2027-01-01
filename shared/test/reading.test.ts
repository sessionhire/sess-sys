import { describe, expect, it } from 'vitest'
import type { Mutation } from '../src/commands.ts'
import { departmentForRole, departmentOf, departmentOfPeople, sameDepartment, type CrewCall, type Offer, type Person } from '../src/crew.ts'
import type { PullResponse, PushRequest, PushResponse } from '../src/protocol.ts'
import {
  callAsRead,
  changesLinkOf,
  departmentNotYours,
  emailNotYours,
  linkReadersOnly,
  notesAsRead,
  offerAsRead,
  readsDocumentOf,
  readsEveryRate,
  readsLinkOf,
  readsRatesIn,
  personAsRead,
  projectAsRead,
  READS_EVERYTHING,
  readingFor,
  readsEverything,
  sameReading,
  clientAsRead,
  setsRates,
  timesheetAsRead,
  readsAttachmentOf,
  documentsRead,
  type Reading,
} from '../src/reading.ts'
import { MemoryStorage, SyncClient, type Transport } from '../src/sync/client.ts'
import { crewView } from '../src/sync/crew-view.ts'
import type { Timesheet } from '../src/timesheets.ts'

/**
 * A department on every crew call, and what each role reads (ADR 0046):
 * the department a call is given from its role or its people, what the
 * server leaves out of a record for each role, and a device that reads its
 * copy again when what it's sent changes.
 */

const person = (id: string, p: Partial<Person> = {}): Person => ({
  id,
  name: `Person ${id}`,
  kind: 'freelancer',
  email: null,
  phone: null,
  skills: [],
  dayRateCents: 25000,
  notes: '',
  linkToken: `token-${id}-abcdefghijklmnop`,
  archived: false,
  approvesLeave: false,
  role: null,
  department: null,
  level: 1,
  knownAs: null,
  certificates: {},
  company: null,
  ...p,
})

const call = (id: string, c: Partial<CrewCall> = {}): CrewCall => ({
  id,
  projectId: null,
  phaseId: null,
  project: `Job ${id}`,
  phase: '',
  venue: '',
  role: 'Stagehand',
  start: '2026-10-20',
  end: '2026-10-20',
  callTime: null,
  needed: 1,
  dayRateCents: 30000,
  details: '',
  replyBy: null,
  status: 'open',
  ...c,
})

const offer = (id: string, personId: string, o: Partial<Offer> = {}): Offer => ({
  id,
  callId: 'c1',
  personId,
  status: 'confirmed',
  days: ['2026-10-20'],
  dayRateCents: 30000,
  counterRateCents: 32000,
  note: '',
  respondedAt: null,
  respondedVia: null,
  override: false,
  seenAt: null,
  ...o,
})

describe('the department a call is given', () => {
  it('follows calls already made for the same role, however it is typed', () => {
    const calls = [call('a', { role: 'Stagehand', department: 'Production' }), call('b', { role: ' stagehand ', department: 'Production' }), call('c', { role: 'Stagehand', department: 'LX' })]
    expect(departmentForRole('STAGEHAND', { calls })).toBe('Production')
  })

  it('or else the department most people with the role as a skill are in, leaving out the archived', () => {
    const people = [
      person('1', { skills: ['Rigger'], department: 'Rigger' }),
      person('2', { skills: ['rigger'], department: 'Rigger' }),
      person('3', { skills: ['Rigger'], department: 'LX', archived: true }),
      person('4', { skills: ['Rigger'], department: 'LX', archived: true }),
    ]
    expect(departmentForRole('Rigger', { people })).toBe('Rigger')
  })

  it("or else what the role's own words say, and none when they say nothing", () => {
    expect(departmentForRole('Sound No.1')).toBe('Audio')
    expect(departmentForRole('FOH engineer')).toBe('Audio')
    expect(departmentForRole('LX op')).toBe('Lighting')
    expect(departmentForRole('Lighting tech')).toBe('Lighting')
    expect(departmentForRole('Camera op')).toBe('Video')
    expect(departmentForRole('Head rigger')).toBe('Rigger')
    expect(departmentForRole('Van driver')).toBe('Transport')
    expect(departmentForRole('Stagehand')).toBeNull()
    expect(departmentForRole('Crew')).toBeNull()
    expect(departmentForRole('  ')).toBeNull()
  })

  it('for a call from the calendar, the department more than half its people are in, or none', () => {
    expect(departmentOfPeople(['Audio', 'audio', 'LX'])).toBe('Audio')
    expect(departmentOfPeople(['Audio', 'LX'])).toBeNull()
    expect(departmentOfPeople(['Audio', null, null])).toBeNull()
    expect(departmentOfPeople([])).toBeNull()
  })

  it('reads none on a call saved before calls had one', () => {
    expect(departmentOf(call('a'))).toBeNull()
    // Saved as LX before the departments were one list (user flows of 13 November 2026, finding 8): read as Lighting.
    expect(departmentOf(call('a', { department: 'LX' }))).toBe('Lighting')
    expect(departmentOf(call('a', { department: 'Laser' }))).toBe('Lasers')
    expect(sameDepartment('LX', 'lighting')).toBe(true)
  })
})

describe('what each role reads', () => {
  const own = 'me'
  const head = readingFor('head', { personId: own, department: 'Audio' })
  const crew = readingFor('crew', { personId: own })

  it('is everything for the office, directors and with roles off; for others, rates and links are narrowed', () => {
    for (const role of ['director', 'office', null] as const) expect(readsEverything(readingFor(role))).toBe(true)
    expect(head).toEqual({ rates: false, links: 'department', personId: own, department: 'Audio' })
    expect(readingFor('head', { department: 'Audio', headsSeeRates: true })).toMatchObject({ rates: true, ratesBy: 'department' })
    expect(readingFor('freelancer')).toEqual({ rates: false, links: 'own', details: 'own', documents: 'own', clientDocuments: false, clientTerms: false, vehicleDocuments: false })
    expect(crew).toEqual({ rates: false, links: 'own', personId: own, details: 'phones', documents: 'own', clientDocuments: false, clientTerms: false, vehicleDocuments: false })
    // A vehicle's receipts are the warehouse's too (ADR 0353): they look after the vehicles.
    expect(readingFor('warehouse', { personId: own }).vehicleDocuments).toBeUndefined()
  })

  it('leaves a rate and link out of a person, saying so, and never out of their own', () => {
    const sound = person('s', { department: 'audio' })
    const lights = person('l', { department: 'LX' })
    expect(personAsRead(sound, head)).toMatchObject({ dayRateCents: null, rateHidden: true, linkToken: sound.linkToken })
    expect(personAsRead(sound, head).linkHidden).toBeUndefined()
    expect(personAsRead(lights, head)).toMatchObject({ dayRateCents: null, linkToken: '', linkHidden: true })
    expect(personAsRead(lights, crew)).toMatchObject({ dayRateCents: null, linkToken: '', linkHidden: true, rateHidden: true })
    expect(personAsRead(person(own), crew)).toEqual(person(own))
    expect(personAsRead(lights, READS_EVERYTHING)).toBe(lights)
  })

  it('sends how someone trades only to a reader who sees their rate (ADR 0184)', () => {
    const trades = { as: 'sole-trader' as const, name: '', vatNumber: 'IE1234567T', croNumber: null, vatRegistered: true }
    const sound = person('s', { department: 'Audio', company: trades })
    expect(personAsRead(sound, head)).toMatchObject({ company: null, companyHidden: true })
    expect(personAsRead(sound, readingFor('head', { personId: own, department: 'Audio', headsSeeRates: true })).company).toEqual(trades)
    expect(personAsRead(person(own, { company: trades }), crew).company).toEqual(trades)
    expect(personAsRead(person('n'), head).companyHidden).toBeUndefined()
  })

  it("leaves rates out of calls and others' offers, and amounts out of others' timesheets", () => {
    expect(callAsRead(call('c'), crew)).toMatchObject({ dayRateCents: null, rateHidden: true })
    // The grade a role needs goes with people's grades (ADR 0234): crew aren't sent it.
    expect('gradeNeeded' in callAsRead(call('c', { gradeNeeded: 4 }), crew)).toBe(false)
    expect(callAsRead(call('c', { gradeNeeded: 4 }), readingFor('office')).gradeNeeded).toBe(4)
    expect(offerAsRead(offer('o', 'other'), crew)).toMatchObject({ dayRateCents: null, counterRateCents: null, rateHidden: true })
    expect(offerAsRead(offer('o', own), crew)).toEqual(offer('o', own))
    // The grade someone is on a role at goes with the grades (ADR 0266): not to crew, their own offer included.
    expect('grade' in offerAsRead({ ...offer('o', own), grade: 3 }, crew)).toBe(false)
    expect(offerAsRead({ ...offer('o', 'other'), grade: 3 }, readingFor('office')).grade).toBe(3)
    const sheet = {
      id: 'o',
      offerId: 'o',
      days: [],
      dayRateCents: 30000,
      extras: [{ what: 'Taxi', cents: 2500 }],
      sent: { days: [], dayRateCents: 30000, extras: [{ what: 'Taxi', cents: 2500 }] },
    } as unknown as Timesheet
    expect(timesheetAsRead(sheet, false, crew)).toMatchObject({ dayRateCents: null, extras: [{ what: 'Taxi', cents: 0 }], sent: { dayRateCents: null, extras: [{ cents: 0 }] }, amountsHidden: true })
    expect(timesheetAsRead(sheet, true, crew)).toBe(sheet)
    // What was written on it goes as for time off (audit, 20 October 2026, finding 37), for a head with rates too.
    const noted = { ...sheet, note: 'Left early, hospital', officeNote: 'No dinner' }
    expect(timesheetAsRead(noted, false, crew)).toMatchObject({ note: '', officeNote: '' })
    expect(timesheetAsRead(noted, false, readingFor('head', { department: 'Audio', headsSeeRates: true }), 'Audio')).toMatchObject({ note: 'Left early, hospital', dayRateCents: 30000 })
    expect(timesheetAsRead(noted, true, crew)).toBe(noted)
    expect(timesheetAsRead(noted, false, READS_EVERYTHING)).toBe(noted)
  })

  it('tells setting a rate or deciding a timesheet from the rest', () => {
    expect(setsRates('call.create', { dayRateCents: 30000 })).toBe(true)
    expect(setsRates('call.create', { dayRateCents: null })).toBe(false)
    expect(setsRates('call.update', { id: 'c', venue: 'Vicar St' })).toBe(false)
    expect(setsRates('call.update', { id: 'c', dayRateCents: null })).toBe(true)
    expect(setsRates('timesheet.approve', {})).toBe(true)
    expect(setsRates('call.department', { ids: ['c'], department: 'LX' })).toBe(false)
  })

  it('knows a new link from other changes, and whose link a reader is sent', () => {
    expect(changesLinkOf('person.newLink', { id: 'p1' })).toBe('p1')
    expect(changesLinkOf('person.archive', { id: 'p1', archived: true })).toBeUndefined()
    expect(readsLinkOf(head, { id: 'x', department: 'AUDIO' })).toBe(true)
    expect(readsLinkOf(head, { id: 'x', department: 'LX' })).toBe(false)
    expect(readsLinkOf(head, { id: own, department: null })).toBe(true)
    expect(readsLinkOf(crew, { id: 'x', department: 'Audio' })).toBe(false)
    expect(readsLinkOf(READS_EVERYTHING, { id: 'x' })).toBe(true)
    // What a reader who isn't sent someone's link leaves as it is (ADR 0356): a freelancer's email and anyone's department.
    const fia = { name: 'Fia Doyle', kind: 'freelancer' as const, email: 'fia@example.ie', department: 'LX' }
    expect(linkReadersOnly(fia, { email: ' FIA@example.ie ', department: 'lx' })).toBeUndefined()
    expect(linkReadersOnly(fia, {})).toBeUndefined()
    expect(linkReadersOnly(fia, { email: 'other@example.ie' })).toBe(emailNotYours('Fia Doyle'))
    expect(linkReadersOnly(fia, { email: null })).toBe(emailNotYours('Fia Doyle'))
    expect(linkReadersOnly(fia, { department: 'Audio' })).toBe(departmentNotYours('Fia Doyle'))
    expect(linkReadersOnly({ ...fia, department: null }, { department: '' })).toBeUndefined()
    expect(linkReadersOnly({ ...fia, department: null }, { department: 'Audio' })).toBe(departmentNotYours('Fia Doyle'))
    // A member of staff's email is the office's already (ADR 0226); their department is held the same way.
    expect(linkReadersOnly({ ...fia, kind: 'staff' }, { email: 'other@example.ie' })).toBeUndefined()
    expect(linkReadersOnly({ ...fia, kind: 'staff' }, { department: 'Audio' })).toBe(departmentNotYours('Fia Doyle'))
  })

  it('compares readings by what they leave out', () => {
    expect(sameReading(undefined, READS_EVERYTHING)).toBe(true)
    expect(sameReading(head, { ...head, department: 'AUDIO' })).toBe(true)
    expect(sameReading(head, { ...head, department: 'LX' })).toBe(false)
    expect(sameReading(crew, readingFor('crew', { personId: 'someone else' }))).toBe(false)
    // A crew phone that last read before clients' terms were held back reads again, once (audit of 3 December 2026, S5).
    const { clientTerms: _, ...before } = crew
    expect(sameReading(crew, before)).toBe(false)
    expect(clientAsRead({ id: 'c', name: 'Acme', paymentTerms: 30 }, crew)).toEqual({ id: 'c', name: 'Acme', termsHidden: true })
    expect(clientAsRead({ id: 'c', name: 'Acme', paymentTerms: 30 }, head)).toEqual({ id: 'c', name: 'Acme', paymentTerms: 30 })
    expect(sameReading(crew, undefined)).toBe(false)
    // What's read of other people (ADR 0062) counts too, so a device reads its copy again when it changes.
    expect(sameReading(crew, { ...crew, details: 'own' })).toBe(false)
    expect(sameReading(crew, { ...crew, documents: undefined, details: undefined })).toBe(false)
    const ratedHead = readingFor('head', { personId: own, department: 'Audio', headsSeeRates: true })
    expect(sameReading(ratedHead, { ...ratedHead, ratesBy: undefined })).toBe(false)
    expect(sameReading(ratedHead, { ...ratedHead, department: 'LX' })).toBe(false)
  })
})

/** What staff crew and freelancers read of other people, and a head their own department's rates (ADR 0062). */
describe('what staff crew and freelancers read of other people', () => {
  const own = 'me'
  const crew = readingFor('crew', { personId: own })
  const freelancer = readingFor('freelancer', { personId: own })
  const head = readingFor('head', { personId: own, department: 'Audio', headsSeeRates: true })
  const someone = person('s', {
    email: 'sean@example.com',
    otherEmails: ['sean@old.ie'],
    phone: '+353871234567',
    notes: 'Bad back',
    company: { name: 'Seán Sound Ltd', vatNumber: 'IE1', croNumber: null },
    department: 'Audio',
  })

  it('gives staff crew a phone number but not the email, notes or company', () => {
    const read = personAsRead(someone, crew)
    expect(read).toMatchObject({ phone: '+353871234567', email: null, notes: '', company: null, detailsHidden: true })
    expect(read.otherEmails).toBeUndefined()
    // The name, skills, department and certificates stay, so the crew screens work.
    expect(read).toMatchObject({ name: someone.name, department: 'Audio', certificates: {} })
  })

  it('keeps how they are graded from crew, as the level is, and sends it to the office (ADR 0234)', () => {
    const graded = { ...someone, skills: ['Audio'], skillGrades: { audio: 4 }, level: 5 }
    for (const r of [crew, freelancer]) {
      const read = personAsRead(graded, r)
      expect(read.skillGrades).toBeUndefined()
      expect(read).toMatchObject({ skills: ['Audio'], level: 1, levelHidden: true })
    }
    expect(personAsRead(graded, head).skillGrades).toEqual({ audio: 4 })
  })

  it('gives a freelancer none of it, and everyone their own', () => {
    expect(personAsRead(someone, freelancer)).toMatchObject({ phone: null, email: null, detailsHidden: true })
    expect(personAsRead(person(own, { email: 'me@example.com' }), freelancer)).toMatchObject({ email: 'me@example.com' })
    expect(personAsRead(someone, head)).toMatchObject({ email: 'sean@example.com', notes: 'Bad back' })
    expect(personAsRead(someone, head).detailsHidden).toBeUndefined()
  })

  it("sends a client's documents only to the office, directors and heads, and a venue's to everyone (audit, 20 October 2026, finding 39)", () => {
    expect(readsAttachmentOf(crew, { owner: 'client' })).toBe(false)
    expect(readsAttachmentOf(head, { owner: 'client' })).toBe(true)
    expect(readsAttachmentOf(crew, { owner: 'venue' })).toBe(true)
    expect(readsAttachmentOf(READS_EVERYTHING, { owner: 'client' })).toBe(true)
    expect(documentsRead(crew)).toBe(own)
    expect(documentsRead(head)).toBe(true)
  })

  it("sends a job's office notes only to the office, directors and heads, and its notes for the crew to everyone (ADR 0151)", () => {
    const job = { id: 'j', name: 'Harbour Lights', clientId: null, venueId: null, status: 'quoted' as const, notes: 'Load in by the side gate.', officeNotes: 'Hold the margin at 30%.' }
    for (const r of [crew, freelancer]) expect(projectAsRead(job, r)).toEqual({ id: 'j', name: 'Harbour Lights', clientId: null, venueId: null, status: 'quoted', notes: 'Load in by the side gate.' })
    expect(projectAsRead(job, head)).toBe(job)
    expect(projectAsRead(job, READS_EVERYTHING)).toBe(job)
    // A job with none is sent as it is.
    const none = { ...job, officeNotes: undefined }
    expect(projectAsRead(none, crew)).toBe(none)
  })

  it("sends only their own documents to staff crew and freelancers", () => {
    expect(readsDocumentOf(crew, { personId: 's' })).toBe(false)
    expect(readsDocumentOf(freelancer, { personId: own })).toBe(true)
    expect(readsDocumentOf(head, { personId: 's' })).toBe(true)
    expect(readsDocumentOf(READS_EVERYTHING, { personId: 's' })).toBe(true)
  })

  it('keeps the days of time off and the answers, without what was written', () => {
    const away = { id: 'u', personId: 's', start: '2026-10-20', end: '2026-10-21', note: 'Hospital', source: 'ops' as const }
    expect(notesAsRead(away, crew)).toEqual({ ...away, note: '' })
    const leave = { id: 'l', personId: 's', note: 'Wedding', reason: 'Too busy that week' }
    expect(notesAsRead(leave, freelancer)).toEqual({ ...leave, note: '', reason: '' })
    expect(notesAsRead({ ...leave, personId: own }, crew)).toEqual({ ...leave, personId: own })
    expect(notesAsRead(leave, head)).toBe(leave)
    expect(offerAsRead(offer('o', 'other', { note: 'Can do half days' }), crew)).toMatchObject({ note: '', rateHidden: true })
  })

  it("gives a head who reads rates their own department's, and not everyone's", () => {
    expect(readsRatesIn(head, 'audio')).toBe(true)
    expect(readsRatesIn(head, 'LX')).toBe(false)
    expect(readsRatesIn(head, null)).toBe(false)
    expect(readsEveryRate(head)).toBe(false)
    expect(readsEveryRate(READS_EVERYTHING)).toBe(true)
    expect(callAsRead(call('c', { department: 'Audio' }), head).rateHidden).toBeUndefined()
    expect(callAsRead(call('c', { department: 'LX' }), head)).toMatchObject({ dayRateCents: null, rateHidden: true })
    expect(personAsRead(person('l', { department: 'LX' }), head)).toMatchObject({ dayRateCents: null, rateHidden: true })
    expect(offerAsRead(offer('o', 'other'), head, 'Audio').rateHidden).toBeUndefined()
    expect(offerAsRead(offer('o', 'other'), head, 'LX')).toMatchObject({ rateHidden: true })
  })
})

/** A server that sends each record as read by the reading it's set to, as the pull does. */
class Server implements Transport {
  seq = 0
  changes: PullResponse['changes'] = []
  reading: Reading = READS_EVERYTHING
  push = async (req: PushRequest): Promise<PushResponse> => ({ results: req.mutations.map((m) => ({ id: m.id, status: 'applied' as const, seq: ++this.seq })) })
  pull = async (after: number): Promise<PullResponse> => {
    const changes = this.changes
      .filter((c) => c.seq > after)
      .map((c) => (c.entity === 'person' ? { ...c, data: personAsRead(c.data as Person, this.reading) } : c.entity === 'crewCall' ? { ...c, data: callAsRead(c.data as CrewCall, this.reading) } : c))
    return { changes, cursor: Math.max(after, this.seq), more: false, ...(readsEverything(this.reading) ? {} : { reading: this.reading }) }
  }
  put(entity: PullResponse['changes'][number]['entity'], id: string, data: unknown) {
    this.changes.push({ seq: ++this.seq, entity, id, op: 'put', data })
  }
}

describe('a device whose reading changes', () => {
  it('reads its copy again, so a rate it held goes when its role loses it and comes back when given it', async () => {
    const server = new Server()
    server.put('person', 'p1', person('p1', { department: 'LX' }))
    server.put('crewCall', 'c1', call('c1'))
    const storage = new MemoryStorage()
    const phone = await new SyncClient({ storage, transport: server, clientId: 'phone' }).open()
    await phone.sync()
    expect(phone.view().crew.people[0]).toMatchObject({ dayRateCents: 25000, linkToken: 'token-p1-abcdefghijklmnop' })
    expect(phone.view().reading).toEqual(READS_EVERYTHING)

    server.reading = readingFor('head', { department: 'Audio' })
    await phone.sync()
    expect(phone.view().crew.people[0]).toMatchObject({ dayRateCents: null, rateHidden: true, linkToken: '', linkHidden: true })
    expect(phone.view().crew.calls[0]).toMatchObject({ dayRateCents: null, rateHidden: true })
    expect(phone.view().reading).toMatchObject({ rates: false, links: 'department' })
    // What's kept on the phone has nothing left out either.
    expect((await storage.load())?.entities.person?.p1).toMatchObject({ dayRateCents: null, linkToken: '' })

    server.reading = READS_EVERYTHING
    await phone.sync()
    expect(phone.view().crew.people[0]).toMatchObject({ dayRateCents: 25000, linkToken: 'token-p1-abcdefghijklmnop' })
    expect(phone.view().crew.people[0]?.rateHidden).toBeUndefined()
    expect(phone.view().reading).toEqual(READS_EVERYTHING)
  })
})

const pending = <N extends Mutation['name']>(name: N, args: Mutation<N>['args']): Mutation => ({ id: `m-${name}`, name, args, createdAt: '2026-10-01T09:00:00Z' }) as Mutation

/** A call asked for on the device, as the form sends it. */
const ask = { projectId: null, phaseId: null, project: 'Gala', phase: '', venue: '', role: 'Sound No.2', start: '2026-10-21', end: '2026-10-21', callTime: null, needed: 1, dayRateCents: null, details: '', replyBy: null }

describe('a department changed on the device', () => {
  it('gives a new call the department its role suggests, or the one sent', () => {
    const entities = { crewCall: { a: call('a', { role: 'Sound No.2', department: 'Audio' }) } }
    const guessed = crewView(entities, [pending('call.create', { ...ask, id: 'n1' })], 0)
    expect(guessed.calls.find((c) => c.id === 'n1')?.department).toBe('Audio')
    const sent = crewView(entities, [pending('call.create', { ...ask, id: 'n1', department: null })], 0)
    expect(sent.calls.find((c) => c.id === 'n1')?.department).toBeNull()
  })

  it('gives many calls one at once, and none back', () => {
    const entities = { crewCall: { a: call('a'), b: call('b'), c: call('c', { department: 'LX' }) } }
    const view = crewView(entities, [pending('call.department', { ids: ['a', 'b'], department: 'Production' })], 0)
    expect(view.calls.map((c) => [c.id, c.department])).toEqual([
      ['a', 'Production'],
      ['b', 'Production'],
      ['c', 'Lighting'],
    ])
    expect(crewView(entities, [pending('call.department', { ids: ['c'], department: null })], 0).calls.find((c) => c.id === 'c')?.department).toBeNull()
  })

  it('keeps a hidden rate hidden when a role without rates edits a person', () => {
    const hidden = { ...person('p1'), dayRateCents: null, rateHidden: true }
    const edit = pending('person.upsert', { id: 'p1', name: 'Aoife', kind: 'freelancer', email: null, phone: null, skills: [], notes: '' })
    expect(crewView({ person: { p1: hidden } }, [edit], 0).people[0]).toMatchObject({ name: 'Aoife', dayRateCents: null, rateHidden: true })
  })
})
