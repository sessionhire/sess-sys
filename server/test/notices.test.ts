import { jobMark, NOTICE_ENTITIES, quotedJob, type NoticesPage, type Person } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { handOffs, readNotices } from '../src/notices.ts'
import { IPHONE, onLink, server, staff, WINDOWS } from './people.ts'

/**
 * Notifications (ADR 0058): what others changed, lately, on what's someone's
 * own, in the history's words, with why it's theirs; never their own changes.
 */

const call = {
  id: 'c1',
  projectId: 'j1',
  phaseId: 'build',
  project: 'Electric Picnic',
  phase: 'Build',
  venue: 'Stradbally Hall',
  role: 'Audio tech',
  start: '2026-10-02',
  end: '2026-10-04',
  callTime: '08:00',
  needed: 2,
  dayRateCents: 25000,
  details: '',
  replyBy: null,
}

async function setUp() {
  const { app, db } = await server()
  const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
  const aoife = await staff(app, db, 'Aoife Byrne', IPHONE, 'phone-a1b2c3')
  const notices = async (who: { cookies: Record<string, string> }, client = ''): Promise<NoticesPage> => {
    const res = await app.inject({ url: `/api/notices${client ? `?client=${client}` : ''}`, cookies: who.cookies })
    expect(res.statusCode).toBe(200)
    return res.json()
  }
  const person = { phone: null, skills: [], dayRateCents: 25000, notes: '' }
  await colly.send('person.upsert', { id: 'aoife', name: 'Aoife Byrne', kind: 'staff', email: 'Aoife@sessionhire.com', ...person })
  await colly.send('person.upsert', { id: 'dara', name: 'Dara Kelly', kind: 'freelancer', email: null, ...person, phone: '+353871234567' })
  await colly.send('project.create', { id: 'j1', name: 'Electric Picnic', clientId: null, venueId: null, status: 'confirmed', notes: '' })
  await colly.send('phase.add', { id: 'build', projectId: 'j1', name: 'Build', start: '2026-10-02', end: '2026-10-04', venueId: null, notes: '' })
  await colly.send('call.create', call)
  return { app, db, colly, aoife, notices }
}

describe('notifications', () => {
  it("tells someone what others changed on what's theirs, and why it's theirs, never their own changes", async () => {
    const { app, colly, aoife, notices } = await setUp()
    // A job Aoife has nothing to do with.
    await colly.send('project.create', { id: 'j2', name: 'Harbour Lights', clientId: null, venueId: null, status: 'enquiry', notes: '' })
    await colly.send('offer.send', { id: 'o1', callId: 'c1', personId: 'aoife', override: false })
    await colly.send('offer.send', { id: 'o2', callId: 'c1', personId: 'dara', override: false })
    const dara = await colly.record<Person>('person', 'dara')
    await onLink(app, `/f/${dara.linkToken}/offers/o2`, { answer: 'accept' })
    await colly.send('project.update', { id: 'j1', name: 'Electric Picnic 2026' })

    const hers = await notices(aoife)
    expect(hers.found).toBe(true)
    expect(hers.readUpTo).toBeNull()
    expect(hers.notices.map((n) => [n.who.name, n.what, n.why, n.about])).toEqual([
      ['Colly Hewson', 'Changed the job Electric Picnic 2026: name to Electric Picnic 2026', 'on', { entity: 'project', id: 'j1' }],
      ['Colly Hewson', 'Offered Audio tech on Electric Picnic 2026 to Aoife Byrne', 'you', { entity: 'offer', id: 'o1' }],
      ['Colly Hewson', expect.stringContaining('Audio tech'), 'on', { entity: 'crewCall', id: 'c1' }],
      ['Colly Hewson', expect.stringContaining('Build'), 'on', { entity: 'phase', id: 'build' }],
      ['Colly Hewson', expect.stringContaining('Electric Picnic'), 'on', { entity: 'project', id: 'j1' }],
      ['Colly Hewson', "Saved Aoife Byrne's details", 'you', { entity: 'person', id: 'aoife' }],
    ])
    // Someone else's offer on her job, and a job she isn't on, aren't hers.
    expect(hers.notices.some((n) => n.what.includes('Dara') || n.what.includes('Harbour'))).toBe(false)

    // Colly made the job and sent the offers: Dara's answer, on her link, comes back to Colly, and none of Colly's own changes do.
    const his = await notices(colly)
    expect(his.found).toBe(false)
    expect(his.notices.map((n) => [n.who.name, n.what, n.why])).toEqual([
      ['Dara Kelly', 'Dara Kelly accepted Audio tech on Electric Picnic 2026', 'sent'],
    ])

    // Her answer, in the app, goes to Colly and not back to her.
    await aoife.send('offer.respond', { id: 'o1', answer: 'accept', days: null, note: '' } as never)
    expect((await notices(colly)).notices[0]).toMatchObject({ who: { name: 'Aoife Byrne' }, why: 'sent' })
    expect((await notices(aoife)).notices.some((n) => n.who.name === 'Aoife Byrne')).toBe(false)
  })

  it('leaves out what someone answered on their own link, which is their own change (UX sweep, 6 November 2026, move 6)', async () => {
    // Proves: Aoife's yes on her own page is hers, so it isn't news to her, as her answer in the app isn't; it goes to Colly, who sent the offer.
    const { app, colly, aoife, notices } = await setUp()
    await colly.send('offer.send', { id: 'o1', callId: 'c1', personId: 'aoife', override: false })
    const token = (await colly.record<Person>('person', 'aoife')).linkToken
    // Hers is a member of staff's page, so it opens for her Google sign-in (ADR 0052).
    const res = await app.inject({
      method: 'POST',
      url: `/f/${token}/offers/o1`,
      cookies: aoife.cookies,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'answer=accept',
    })
    expect(res.statusCode).toBe(303)
    expect((await notices(colly)).notices[0]).toMatchObject({ who: { kind: 'link', name: 'Aoife Byrne' }, what: 'Aoife Byrne accepted Audio tech on Electric Picnic', why: 'sent' })
    const hers = (await notices(aoife)).notices
    expect(hers.find((n) => n.about.id === 'o1')).toMatchObject({ command: 'offer.send', why: 'you' })
    expect(hers.some((n) => n.command === 'offer.respond' || n.who.name === 'Aoife Byrne')).toBe(false)
  })

  it("says what someone else's yes means for an offer of theirs it closed", async () => {
    // Proves: Dara's yes filled the one place left, closing Aoife's open offer with it, and her list says her offer is closed, not only that
    // Dara accepted (audit, 5 November 2026, finding 61).
    const { app, colly, aoife, notices } = await setUp()
    await colly.send('call.update', { id: 'c1', needed: 1 } as never)
    await colly.send('offer.send', { id: 'o1', callId: 'c1', personId: 'aoife', override: false })
    await colly.send('offer.send', { id: 'o2', callId: 'c1', personId: 'dara', override: false })
    const dara = await colly.record<Person>('person', 'dara')
    await onLink(app, `/f/${dara.linkToken}/offers/o2`, { answer: 'accept' })
    const yes = (await notices(aoife)).notices.find((n) => n.who.name === 'Dara Kelly')
    // Said as what happened to her offer, first, with the history's words kept under it (10 November 2026).
    expect(yes).toMatchObject({ why: 'you', said: 'Audio tech on Electric Picnic went to Dara Kelly, so your offer is closed', what: 'Dara Kelly accepted Audio tech on Electric Picnic' })
    expect(yes?.forYou).toBeUndefined()
    // Nobody else's list says it's theirs.
    expect((await notices(colly)).notices.some((n) => n.said)).toBe(false)
  })

  it('says to someone what others did to an offer of theirs, as it stood then (audit of 12 November 2026, finding 17)', async () => {
    // Proves: a member of staff's own offers are said to them first, "You're booked as…", "Your offer of… was withdrawn", in
    // place of the history's words about them ("Confirmed Aoife Byrne for…"), which stay under it: booked, or down to hold
    // the day on a job the client hasn't said yes to, then booked when it's confirmed; a rate not agreed; withdrawn; their
    // call cancelled; their job stopped. Each row says what was so at the time, though the job has moved on since, and
    // nobody else's list says any of it to them.
    const { colly, aoife, notices } = await setUp()
    const said = async (command: string) => {
      const n = (await notices(aoife)).notices.find((x) => x.command === command)
      expect(n?.why).toBe('you')
      return [n?.said, n?.what]
    }
    const said_ = async (id: string) => (await notices(aoife)).notices.find((x) => x.id === id)

    // Booked on a confirmed job, then released.
    await colly.send('offer.send', { id: 'o1', callId: 'c1', personId: 'aoife', override: false })
    await aoife.send('offer.respond', { id: 'o1', answer: 'accept', days: null, note: '' } as never)
    await colly.send('offer.confirm', { id: 'o1' })
    expect(await said('offer.confirm')).toEqual(["You're booked as Audio tech on Electric Picnic", 'Confirmed Aoife Byrne for Audio tech on Electric Picnic'])
    await colly.send('offer.cancel', { id: 'o1' })
    expect(await said('offer.cancel')).toEqual(["You're no longer booked as Audio tech on Electric Picnic", 'Withdrew the offer of Audio tech on Electric Picnic to Aoife Byrne'])

    // A rate she asked for, not agreed; then the offer withdrawn before she answered again.
    await colly.send('call.create', { ...call, id: 'c2', role: 'Rigger' })
    await colly.send('offer.send', { id: 'o2', callId: 'c2', personId: 'aoife', override: false })
    await aoife.send('offer.respond', { id: 'o2', answer: 'counter', counterRateCents: 30000, days: null, note: '' } as never)
    await colly.send('offer.refuse', { id: 'o2' })
    expect((await said('offer.refuse'))[0]).toBe("Your rate for Rigger on Electric Picnic wasn't agreed, so the offer stands at the rate offered")
    await colly.send('offer.cancel', { id: 'o2' })
    expect((await notices(aoife)).notices[0]).toMatchObject({ command: 'offer.cancel', said: 'Your offer of Rigger on Electric Picnic was withdrawn' })

    // Her call cancelled under an open offer.
    await colly.send('call.create', { ...call, id: 'c3', role: 'Lighting tech' })
    await colly.send('offer.send', { id: 'o3', callId: 'c3', personId: 'aoife', override: false })
    await colly.send('call.cancel', { id: 'c3' })
    expect((await notices(aoife)).notices[0]).toMatchObject({ command: 'call.cancel', said: 'Lighting tech on Electric Picnic was cancelled, so your offer is closed' })

    // On a job the client hasn't said yes to: down to hold the day, booked once it's confirmed, then the job cancelled.
    await colly.send('project.create', { id: 'j2', name: 'Harbour Lights', clientId: null, venueId: null, status: 'enquiry', notes: '' })
    await colly.send('phase.add', { id: 'show2', projectId: 'j2', name: 'Show', start: '2026-10-02', end: '2026-10-04', venueId: null, notes: '' })
    await colly.send('call.create', { ...call, id: 'c4', projectId: 'j2', phaseId: 'show2', project: 'Harbour Lights', phase: 'Show' })
    await colly.send('offer.send', { id: 'o4', callId: 'c4', personId: 'aoife', override: false })
    await aoife.send('offer.respond', { id: 'o4', answer: 'accept', days: null, note: '' } as never)
    await colly.send('offer.confirm', { id: 'o4' })
    const held = (await notices(aoife)).notices[0]!
    expect([held.command, held.said]).toEqual(['offer.confirm', "Hold the day: you're down as Audio tech on Harbour Lights"])
    await colly.send('project.update', { id: 'j2', status: 'confirmed' })
    const booked = (await notices(aoife)).notices[0]!
    expect([booked.command, booked.said, booked.what]).toEqual(['project.update', "Harbour Lights is confirmed, so you're booked as Audio tech", 'Confirmed the job Harbour Lights'])
    await colly.send('project.update', { id: 'j2', status: 'cancelled' })
    expect((await notices(aoife)).notices[0]).toMatchObject({ command: 'project.update', said: "Harbour Lights was cancelled, so you're no longer booked as Audio tech" })
    // The older row still says what was so then, the job since confirmed and cancelled.
    expect((await said_(held.id))?.said).toBe("Hold the day: you're down as Audio tech on Harbour Lights")

    // Confirmed while she was only asked, which books nobody, so nothing is said to her of it; then it didn't go ahead.
    await colly.send('project.create', { id: 'j3', name: 'Castle Yard', clientId: null, venueId: null, status: 'quoted', notes: '' })
    await colly.send('phase.add', { id: 'show3', projectId: 'j3', name: 'Show', start: '2026-10-02', end: '2026-10-04', venueId: null, notes: '' })
    await colly.send('call.create', { ...call, id: 'c5', projectId: 'j3', phaseId: 'show3', project: 'Castle Yard', phase: 'Show' })
    await colly.send('offer.send', { id: 'o5', callId: 'c5', personId: 'aoife', override: false })
    await colly.send('project.update', { id: 'j3', status: 'confirmed' })
    const asked = (await notices(aoife)).notices[0]!
    expect([asked.command, asked.what, asked.said]).toEqual(['project.update', 'Confirmed the job Castle Yard', undefined])
    await colly.send('project.update', { id: 'j3', status: 'lost' })
    expect((await notices(aoife)).notices[0]).toMatchObject({ command: 'project.update', said: "Castle Yard didn't go ahead, so your offer of Audio tech is closed" })

    // Only to her: nobody else's list says any of it.
    expect((await notices(colly)).notices.some((n) => n.said)).toBe(false)
  })

  it("tells whoever has a job's Quoting tasks that the client said yes on the quote's link, and nobody else (user flows of 24 November 2026, gap 4)", async () => {
    const { app, colly, aoife, notices } = await setUp()
    const person = { phone: null, skills: [], dayRateCents: 25000, notes: '' }
    await colly.send('person.upsert', { id: 'colly', name: 'Colly Hewson', kind: 'staff', email: 'colly@sessionhire.com', ...person } as never)
    // Colly starts the job, so its Quoting tasks are Colly's.
    await colly.send('project.create', { id: 'j5', name: 'Autumn Gala', clientId: null, venueId: null, status: 'enquiry', notes: '' })
    await colly.send('phase.add', { id: 'show5', projectId: 'j5', name: 'Show', start: '2031-03-04', end: '2031-03-04', venueId: null, notes: '' })
    const line = { id: 'l1', kind: 'kit', what: 'd&b Y10P', ref: null, group: 'Audio', qty: 8, days: 2, unitCents: 4500, vat: '23' }
    expect((await colly.send('quote.save', { id: 'q5', projectId: 'j5', lines: [line], discountPct: 0, notes: '' } as never)).status).toBe('applied')
    expect((await colly.send('quote.sent', { id: 'q5', on: new Date().toISOString().slice(0, 10) } as never)).status).toBe('applied')
    expect((await colly.send('quoting.online', { on: true } as never)).status).toBe('applied')
    const { acceptToken } = await colly.record<{ acceptToken: string }>('quote', 'q5')
    const yes = await app.inject({ method: 'POST', url: `/q/${acceptToken}`, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: 'name=Niamh+Walsh&agree=yes' })
    expect(yes.statusCode).toBe(303)
    const told = (await notices(colly)).notices.filter((n) => n.forYou?.startsWith('Accepted online'))
    expect(told.map((n) => [n.forYou, n.why, n.about])).toEqual([['Accepted online: Autumn Gala, by Niamh Walsh. Confirm the job.', 'turn', { entity: 'project', id: 'j5' }]])
    expect((await notices(aoife)).notices.some((n) => n.forYou?.startsWith('Accepted online'))).toBe(false)
    expect(NOTICE_ENTITIES).toContain('quote')

    // The job is longer than the one they said yes to: the quote comes first, until the office says it stands (ADR 0307).
    const says = async () => (await notices(colly)).notices.find((n) => n.forYou?.startsWith('Accepted online'))?.forYou
    const longer = { start: '2031-03-04', end: '2031-03-06' }
    expect((await colly.send('phase.update', { id: 'show5', ...longer } as never)).status).toBe('applied')
    expect(await says()).toBe('Accepted online: Autumn Gala, by Niamh Walsh. The job has moved since that quote went, so check it before you confirm the job.')
    const mark = jobMark(quotedJob({ name: 'Autumn Gala', phases: [{ id: 'show5', ...longer }] }))
    expect((await colly.send('quote.stands', { id: 'q5', for: mark } as never)).status).toBe('applied')
    expect(await says()).toBe('Accepted online: Autumn Gala, by Niamh Walsh. Confirm the job.')
  })

  it("tells someone a job's stage is theirs now, once per hand-over, and when it's taken off them, never whoever gave it (Colly, 9 December 2026)", async () => {
    const { colly, aoife, notices } = await setUp()
    await colly.send('project.create', { id: 'j6', name: 'Harbour Lights', clientId: null, venueId: null, status: 'enquiry', notes: '' })
    await colly.send('phase.add', { id: 'show6', projectId: 'j6', name: 'Show', start: '2031-03-04', end: '2031-03-04', venueId: null, notes: '' })
    // The Board gives each open task of the stage in its own change.
    for (const step of ['quote', 'confirmed'])
      expect((await colly.send('jobStep.set', { projectId: 'j6', step, ownerId: 'aoife', by: null } as never)).status).toBe('applied')
    const given = (await notices(aoife)).notices.filter((n) => (n.about.id === 'j6' && n.why === 'you') || n.about.id.startsWith('j6.'))
    expect(given.map((n) => [n.said, n.why, n.about])).toEqual([['Yours now: Quoting on Harbour Lights, Tue 4 Mar 2031', 'you', { entity: 'jobStep', id: 'j6.quote' }]])
    expect(given[0]!.what).toContain('Aoife Byrne')
    // Whoever gave it isn't told of their own change.
    expect((await notices(colly)).notices.some((n) => n.said?.includes('Harbour Lights'))).toBe(false)

    for (const step of ['quote', 'confirmed'])
      expect((await colly.send('jobStep.set', { projectId: 'j6', step, ownerId: null, by: null } as never)).status).toBe('applied')
    const said = (await notices(aoife)).notices.map((n) => n.said).filter((x) => x?.includes('Harbour Lights'))
    expect(said).toEqual(['Quoting on Harbour Lights is no longer yours', 'Yours now: Quoting on Harbour Lights, Tue 4 Mar 2031'])

    // Taking it herself is her own change: nothing new for her.
    await aoife.send('jobStep.set', { projectId: 'j6', step: 'quote', ownerId: 'aoife', by: null } as never)
    expect((await notices(aoife)).notices.filter((n) => n.said?.includes('Harbour Lights'))).toHaveLength(2)
  })

  it("doesn't say work is theirs now, an offer closed or kit gone out when two people, or two jobs, are made one (ADR 0305)", async () => {
    const { colly, aoife, notices } = await setUp()
    await colly.send('person.upsert', { id: 'twice', name: 'Aoifebyrne', kind: 'staff', email: null, phone: null, skills: [], dayRateCents: null, notes: '' })
    const ok = async (r: ReturnType<typeof colly.send>) => expect((await r).status).toBe('applied')
    await ok(colly.send('jobStep.set', { projectId: 'j1', step: 'quote', ownerId: 'twice', by: null } as never))
    await ok(colly.send('task.save', { id: 't1', title: 'Fix 2 × SM58', note: '', jobId: null, ownerId: 'twice', dueOn: null } as never))
    // Asked for a place that someone else's yes took.
    await ok(colly.send('call.create', { ...call, id: 'c2', needed: 1 }))
    for (const [id, personId] of [['o1', 'twice'], ['o2', 'dara']] as const) await ok(colly.send('offer.send', { id, callId: 'c2', personId, override: true }))
    await ok(colly.send('offer.respond', { id: 'o2', answer: 'accept', days: null, note: '' }))
    const said = async (who: typeof aoife) => (await notices(who)).notices.map((n) => n.said ?? n.forYou).filter(Boolean)
    expect(await said(aoife)).toEqual([])

    await ok(colly.send('person.merge', { id: 'aoife', from: ['twice'] }))
    expect(await said(aoife)).toEqual([])
    // It is said as what it is.
    expect((await notices(aoife)).notices.map((n) => n.what)[0]).toMatch(/Aoife/)

    // A part of the job the calendar had as a job of its own: its Planning, which she was given, and its kit, which has gone out.
    await ok(colly.send('project.create', { id: 'j2', name: 'Electric Picnic - LX', clientId: null, venueId: null, status: 'confirmed', notes: '' }))
    await ok(colly.send('jobStep.set', { projectId: 'j2', step: 'crew', ownerId: 'aoife', by: null } as never))
    expect(await said(aoife)).toEqual(['Yours now: Planning on Electric Picnic - LX'])
    await ok(colly.send('project.merge', { id: 'j1', name: 'Electric Picnic', from: ['j2'] }))
    expect(await said(aoife)).toEqual([])
  })

  it("keeps money's changes from a role that isn't sent money, in notifications and the history (audit of 3 December 2026, S1)", async () => {
    // Proves: staff crew aren't told that a quote was saved, sent or invoiced on a job they're on, nor can read it in the history; a director still is.
    const { app, colly, aoife, notices } = await setUp()
    const person = { phone: null, skills: [], dayRateCents: 25000, notes: '' }
    await colly.send('offer.send', { id: 'o1', callId: 'c1', personId: 'aoife', override: false })
    await aoife.send('offer.respond', { id: 'o1', answer: 'accept', days: null, note: '' } as never)
    await colly.send('offer.confirm', { id: 'o1' } as never)
    const line = { id: 'l1', kind: 'kit', what: 'd&b Y10P', ref: null, group: 'Audio', qty: 8, days: 2, unitCents: 4500, vat: '23' }
    const history = async (who: { cookies: Record<string, string> }) => (await app.inject({ url: '/api/history?limit=200', cookies: who.cookies })).json().entries.map((e: { what: string }) => e.what) as string[]
    const aboutMoney = (what: string) => /quote|invoice/i.test(what)

    // While nobody is a director, roles are off and everyone reads everything, as before.
    expect((await colly.send('quote.save', { id: 'q1', projectId: 'j1', lines: [line], discountPct: 0, notes: '' } as never)).status).toBe('applied')
    expect((await history(aoife)).some(aboutMoney)).toBe(true)

    // With roles on, Aoife is staff crew: no money.
    await colly.send('person.upsert', { id: 'colly', name: 'Colly Hewson', kind: 'staff', email: 'colly@sessionhire.com', ...person } as never)
    expect((await colly.send('person.role', { id: 'colly', role: 'director' })).status).toBe('applied')
    expect((await colly.send('quote.sent', { id: 'q1', on: '2026-09-20' } as never)).status).toBe('applied')
    expect((await colly.send('quote.answer', { id: 'q1', answer: 'accepted', on: '2026-09-21' } as never)).status).toBe('applied')
    expect((await colly.send('quote.invoiced', { id: 'q1', on: '2026-10-06', ref: 'INV-204' } as never)).status).toBe('applied')
    await colly.send('project.update', { id: 'j1', name: 'Electric Picnic 2026' })

    const hers = (await notices(aoife)).notices.map((n) => n.what)
    expect(hers).toContain('Changed the job Electric Picnic 2026: name to Electric Picnic 2026')
    expect(hers.filter(aboutMoney)).toEqual([])
    const read = await history(aoife)
    expect(read).toContain('Changed the job Electric Picnic 2026: name to Electric Picnic 2026')
    expect(read.filter(aboutMoney)).toEqual([])
    // One record's history, and one job's, are the same list narrowed: still none.
    const ofJob = (await app.inject({ url: '/api/history?job=j1&limit=200', cookies: aoife.cookies })).json().entries.map((e: { what: string }) => e.what) as string[]
    expect(ofJob.length).toBeGreaterThan(0)
    expect(ofJob.filter(aboutMoney)).toEqual([])

    // The director reads all of it.
    expect((await history(colly)).filter(aboutMoney).length).toBeGreaterThanOrEqual(4)
  })

  it("tells the heads of a job's departments and the warehouse's that it's confirmed, and the office that its kit went out, once each", async () => {
    // Proves: move 12 of the UX sweep of 6 November 2026: the two hand-offs reach the people whose turn it is, in the app, once per transition per job, never to the one who did it.
    const { app, db, colly, notices } = await setUp()
    const sean = await staff(app, db, 'Sean Walsh', IPHONE, 'phone-5ea4')
    const nora = await staff(app, db, 'Nora Quinn', IPHONE, 'phone-n0ra')
    const liam = await staff(app, db, 'Liam Doyle', IPHONE, 'phone-l1am')
    const person = { phone: null, skills: [], dayRateCents: 25000, notes: '' }
    await colly.send('person.upsert', { id: 'sean', name: 'Seán Walsh', kind: 'staff', email: 'sean@sessionhire.com', ...person, department: 'Audio' } as never)
    await colly.send('person.upsert', { id: 'nora', name: 'Nora Quinn', kind: 'staff', email: 'nora@sessionhire.com', ...person, department: 'Warehouse' } as never)
    await colly.send('person.upsert', { id: 'liam', name: 'Liam Doyle', kind: 'staff', email: 'liam@sessionhire.com', ...person, department: 'Video' } as never)
    for (const id of ['sean', 'nora', 'liam']) expect((await colly.send('person.role', { id, role: 'head' })).status).toBe('applied')
    // An enquiry with an audio call: confirmed, back to quoted, confirmed again.
    await colly.send('project.create', { id: 'j3', name: 'Harbour Lights', clientId: null, venueId: null, status: 'enquiry', notes: '' })
    await colly.send('phase.add', { id: 'show3', projectId: 'j3', name: 'Show', start: '2026-11-09', end: '2026-11-09', venueId: null, notes: '' })
    expect(
      (await colly.send('call.create', { ...call, id: 'c3', projectId: 'j3', phaseId: 'show3', project: 'Harbour Lights', start: '2026-11-09', end: '2026-11-09', department: 'Audio' } as never)).status
    ).toBe('applied')
    await colly.send('project.update', { id: 'j3', status: 'confirmed' })
    await colly.send('project.update', { id: 'j3', name: 'Harbour Lights Festival' })
    await colly.send('project.update', { id: 'j3', status: 'quoted' })
    await colly.send('project.update', { id: 'j3', status: 'confirmed' })
    const confirmed = (n: { forYou?: string }) => n.forYou?.startsWith('Confirmed: Harbour')
    const seans = (await notices(sean)).notices.filter(confirmed)
    // The year is said once it isn't this one, which it stopped being on 1 January 2027.
    const named = expect.stringMatching(/^Confirmed: Harbour Lights Festival, Mon 9 Nov( 2026)?$/)
    expect(seans.map((n) => [n.forYou, n.why])).toEqual([
      [named, 'turn'],
      [named, 'turn'],
    ])
    expect((await notices(nora)).notices.filter(confirmed)).toHaveLength(2)
    // Video has nothing on it.
    expect((await notices(liam)).notices.filter(confirmed)).toHaveLength(0)

    // The first kit out, by the warehouse, is the office's news; the second scan isn't, and Nora's own isn't hers.
    const scan = (id: string) => ({ id, projectId: 'j3', direction: 'out', assetId: null, modelId: 'm1', qty: 1, at: '2026-11-08T08:00:00.000Z' })
    await colly.send('person.upsert', { id: 'colly', name: 'Colly Hewson', kind: 'staff', email: 'colly@sessionhire.com', ...person } as never)
    expect((await colly.send('person.role', { id: 'colly', role: 'office' })).status).toBe('applied')
    const rm = await colly.send('model.create', { id: 'm1', name: 'Shure SM58', department: 'audio', category: '', tracking: 'bulk', isCase: false, valueCents: null, notes: '' } as never)
    expect(rm, JSON.stringify(rm)).toMatchObject({ status: 'applied' })
    const r1 = await nora.send('move.record', scan('s1') as never)
    expect(r1, JSON.stringify(r1)).toMatchObject({ status: 'applied' })
    await nora.send('move.record', scan('s2') as never)
    const gone = (await notices(colly)).notices.filter((n) => n.forYou?.startsWith('Gone out'))
    expect(gone.map((n) => n.forYou)).toEqual(['Gone out: Harbour Lights Festival'])
    expect((await notices(nora)).notices.filter((n) => n.forYou?.startsWith('Gone out'))).toHaveLength(0)
  })

  it('tells the office and directors of kit the warehouse added at the pick list, never whoever added it (Colly, 3 December 2026)', async () => {
    // Proves: the office approves kit added at the pick list onto the quote, so they hear of it; the head who added it doesn't.
    const { app, db, colly, notices } = await setUp()
    const nora = await staff(app, db, 'Nora Quinn', IPHONE, 'phone-n0ra')
    const person = { phone: null, skills: [], dayRateCents: 25000, notes: '' }
    await colly.send('person.upsert', { id: 'colly', name: 'Colly Hewson', kind: 'staff', email: 'colly@sessionhire.com', ...person } as never)
    await colly.send('person.upsert', { id: 'nora', name: 'Nora Quinn', kind: 'staff', email: 'nora@sessionhire.com', ...person, department: 'Warehouse' } as never)
    expect((await colly.send('person.role', { id: 'colly', role: 'office' })).status).toBe('applied')
    expect((await colly.send('person.role', { id: 'nora', role: 'head' })).status).toBe('applied')
    await colly.send('model.create', { id: 'm2', name: 'Socapex 20 m', department: 'lighting', category: '', tracking: 'bulk', isCase: false, valueCents: null, notes: '' } as never)
    const line = (id: string, notes: string) => ({ id, projectId: 'j1', phaseId: null, modelId: 'm2', qty: 2, subhireQty: 0, supplier: '', notes })
    expect((await colly.send('kit.add', line('k1', '') as never)).status).toBe('applied')
    expect((await nora.send('kit.add', line('k2', 'Added at the pick list: spares') as never)).status).toBe('applied')
    const added = (n: { forYou?: string }) => n.forYou?.startsWith('Kit added at the pick list')
    expect((await notices(colly)).notices.filter(added).map((n) => n.forYou)).toEqual([
      'Kit added at the pick list: 2 × Socapex 20 m on Electric Picnic. Put it on the quote, or leave it off.',
    ])
    expect((await notices(nora)).notices.filter(added)).toHaveLength(0)
  })

  it('tells the office of kit reported missing, with the job and what it is worth, never whoever reported it, and not once it is found (ADR 0299)', async () => {
    // Proves: a loss reaches the people who decide on it, where before it sat on Repairs until someone looked.
    const { app, db, colly, notices } = await setUp()
    const nora = await staff(app, db, 'Nora Quinn', IPHONE, 'phone-n0ra')
    const person = { phone: null, skills: [], dayRateCents: 25000, notes: '' }
    await colly.send('person.upsert', { id: 'colly', name: 'Colly Hewson', kind: 'staff', email: 'colly@sessionhire.com', ...person } as never)
    await colly.send('person.upsert', { id: 'nora', name: 'Nora Quinn', kind: 'staff', email: 'nora@sessionhire.com', ...person, department: 'Warehouse' } as never)
    expect((await colly.send('person.role', { id: 'colly', role: 'office' })).status).toBe('applied')
    expect((await colly.send('person.role', { id: 'nora', role: 'head' })).status).toBe('applied')
    await colly.send('model.create', { id: 'm3', name: 'XLR 10 m', department: 'audio', category: '', tracking: 'bulk', isCase: false, valueCents: 2000, notes: '' } as never)
    const report = (id: string) => ({ id, kind: 'missing', assetId: null, modelId: 'm3', qty: 3, projectId: 'j1', usable: false, note: '', at: new Date().toISOString() })
    expect((await nora.send('fault.report', report('f1') as never)).status).toBe('applied')
    const missing = (n: { forYou?: string }) => n.forYou?.startsWith('Missing:')
    expect((await notices(colly)).notices.filter(missing).map((n) => [n.forYou, n.about])).toEqual([
      ['Missing: 3 × XLR 10 m from Electric Picnic, about €60 to replace. Find it, or write it off.', { entity: 'fault', id: 'f1' }],
    ])
    expect((await notices(nora)).notices.filter(missing)).toHaveLength(0)
    // Found: it isn't a loss to chase any more.
    expect((await nora.send('fault.close', { id: 'f1', outcome: 'found', at: new Date().toISOString() } as never)).status).toBe('applied')
    expect((await notices(colly)).notices.filter(missing)).toHaveLength(0)
  })

  it('keeps how far each person has read, on every device, and never goes back', async () => {
    const { app, colly, aoife, notices } = await setUp()
    await colly.send('offer.send', { id: 'o1', callId: 'c1', personId: 'aoife', override: false })
    const newest = (await notices(aoife)).notices[0]!.arrivedAt
    const read = (upTo: string) => app.inject({ method: 'POST', url: '/api/notices/read', cookies: aoife.cookies, payload: { upTo } })
    expect((await read(newest)).statusCode).toBe(200)
    expect((await notices(aoife)).readUpTo).toBe(newest)
    // A slower device saying it read less leaves it where it was.
    await read('2020-01-01T00:00:00.000Z')
    expect((await notices(aoife)).readUpTo).toBe(newest)
    // Colly's is Colly's own.
    expect((await notices(colly)).readUpTo).toBeNull()
    expect((await read('not a time')).statusCode).toBe(400)
  })

  it("leaves out noting an answer, which is the office's housekeeping", async () => {
    const { colly, aoife, notices } = await setUp()
    await colly.send('offer.send', { id: 'o1', callId: 'c1', personId: 'aoife', override: false })
    await aoife.send('offer.respond', { id: 'o1', answer: 'decline', note: '' } as never)
    await colly.send('offer.seen', { id: 'o1' })
    expect((await notices(aoife)).notices.map((n) => n.command)).not.toContain('offer.seen')
  })

  it('reads changes to the tables the phone is told to look again for, and to no others', () => {
    // Proves: the list of tables a notification can be about, which a phone uses to skip looking after a pull that brought none of them (audit, 20 October 2026, finding 14), is the one the server's query reads: a table added there and not here would be news the phone never looked for.
    const read = new Set([
      ...[...readNotices.toString().matchAll(/SELECT '(\w+)'/g)].map((m) => m[1]),
      ...[...handOffs.toString().matchAll(/c\.entity = '(\w+)'/g)].map((m) => m[1]),
      // What came from a vehicle's page is read by the command that sent it, with the table it's in beside it (ADR 0353).
      ...[...handOffs.toString().matchAll(/JOIN vehicle_(\w)(\w+)s /g)].map((m) => `vehicle${m[1]!.toUpperCase()}${m[2]}`),
    ])
    expect(read).toEqual(new Set(NOTICE_ENTITIES))
  })
})
