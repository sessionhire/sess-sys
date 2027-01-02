import { describe, expect, it } from 'vitest'
import type { Mutation } from '../src/commands.ts'
import { offerMessage, tellMessage, type CrewCall, type Offer, type Person } from '../src/crew.ts'
import { officeContact, officeLine, telHref } from '../src/office.ts'
import { answersToCheck, crewView, shortSoon } from '../src/sync/crew-view.ts'
import { officeView } from '../src/sync/office-view.ts'
import { DEFAULT_CABLE_COLOURS } from '../src/cable-colours.ts'

/**
 * Telling people (audit findings 9 and 10): which answers wait for the
 * office and until when, the messages the office is prompted with after
 * what it does, and the office's own details as the pages show them.
 */

const person = (id: string, name: string): Person => ({
  id,
  name,
  kind: 'freelancer',
  email: `${id}@example.com`,
  phone: '+353871234567',
  skills: [],
  dayRateCents: 30000,
  notes: '',
  linkToken: `${id}-link-token-000000000000`,
  archived: false,
  approvesLeave: false, role: null,
  department: null,
  level: 1,
  knownAs: null,
  certificates: {},
  company: null,
})
const call = (id: string, start: string, end: string, needed = 2): CrewCall => ({
  id,
  projectId: 'harbour',
  phaseId: 'show',
  project: 'Harbour Lights Festival',
  phase: 'Show',
  venue: 'Riverside Park, Limerick',
  role: 'Sound No.1',
  start,
  end,
  callTime: '12:00',
  needed,
  dayRateCents: 32000,
  details: '',
  replyBy: null,
  status: 'open',
})
const offer = (id: string, callId: string, personId: string, status: Offer['status'], over: Partial<Offer> = {}): Offer => ({
  id,
  callId,
  personId,
  status,
  days: ['2026-10-10', '2026-10-11'],
  dayRateCents: 32000,
  counterRateCents: null,
  note: '',
  respondedAt: null,
  respondedVia: 'link',
  override: false,
  seenAt: null,
  ...over,
})
const m = (name: Mutation['name'], args: object, createdAt = '2026-10-01T09:00:00.000Z'): Mutation => ({ id: `m-${name}-${JSON.stringify(args)}`, name, args, createdAt }) as Mutation

const today = '2026-10-01'

describe('answers to check', () => {
  it('holds a yes and a counter, and a decline or a pull-out until the office notes it, saying how short the call is', () => {
    const entities = {
      person: { aoife: person('aoife', 'Aoife Byrne'), niall: person('niall', 'Niall Kerr'), dara: person('dara', 'Dara Kelly'), eimear: person('eimear', 'Eimear Nolan') },
      crewCall: { show: call('show', '2026-10-10', '2026-10-11'), gone: call('gone', '2026-09-20', '2026-09-21') },
      offer: {
        yes: offer('yes', 'show', 'aoife', 'accepted'),
        more: offer('more', 'show', 'niall', 'countered', { counterRateCents: 35000 }),
        no: offer('no', 'show', 'dara', 'declined', { note: 'At a wedding.' }),
        out: offer('out', 'show', 'eimear', 'pulled-out'),
        noted: offer('noted', 'show', 'eimear', 'declined', { seenAt: '2026-09-30T10:00:00.000Z' }),
        old: offer('old', 'gone', 'dara', 'declined'),
      },
    }
    const crew = crewView(entities, [], 0)
    const queue = answersToCheck(crew, today)
    // A pull-out first, since a booking is lost; nothing from a call that's over, nor a decline already noted.
    expect(queue.map((a) => [a.offer.id, a.kind, a.short])).toEqual([
      ['out', 'pulled-out', 1],
      ['yes', 'accepted', 1],
      ['more', 'countered', 1],
      ['no', 'declined', 1],
    ])

    // Noted on this device: it leaves the queue before the server answers, and comes back if the server says no.
    const noted = crewView(entities, [m('offer.seen', { id: 'no' })], 0)
    expect(answersToCheck(noted, today).map((a) => a.offer.id)).toEqual(['out', 'yes', 'more'])
    expect(noted.calls.find((c) => c.id === 'show')!.offers.find((o) => o.id === 'no')).toMatchObject({ seenAt: '2026-10-01T09:00:00.000Z', pending: true })
  })

  it('shows a pull-out made on this device: the place is free again and the answer waits to be noted', () => {
    const entities = {
      person: { aoife: person('aoife', 'Aoife Byrne') },
      crewCall: { show: call('show', '2026-10-10', '2026-10-11', 1) },
      offer: { booked: offer('booked', 'show', 'aoife', 'confirmed', { seenAt: '2026-09-30T10:00:00.000Z' }) },
    }
    const before = crewView(entities, [], 0)
    expect(before.calls[0]!.openDays).toEqual([])
    const after = crewView(entities, [m('offer.respond', { id: 'booked', answer: 'pullOut', note: 'Double booked, sorry.' })], 0)
    expect(after.calls[0]!.openDays).toEqual(['2026-10-10', '2026-10-11'])
    expect(after.calls[0]!.offers[0]).toMatchObject({ status: 'pulled-out', note: 'Double booked, sorry.', seenAt: null, pending: true })
    expect(answersToCheck(after, today).map((a) => [a.kind, a.short])).toEqual([['pulled-out', 1]])
  })
})

describe('answers on calls soon', () => {
  it('come first whatever their kind, so a pull-out for March waits under a yes for next week', () => {
    // Proves: answers on calls in the next fortnight lead the list, each part pull-outs first and then by day (audit, 5 November 2026, finding 27).
    const entities = {
      person: { aoife: person('aoife', 'Aoife Byrne'), niall: person('niall', 'Niall Kerr'), dara: person('dara', 'Dara Kelly') },
      crewCall: { soon: call('soon', '2026-10-08', '2026-10-08'), march: call('march', '2027-03-15', '2027-03-15'), edge: call('edge', '2026-10-15', '2026-10-15') },
      offer: { out: offer('out', 'march', 'dara', 'pulled-out'), yes: offer('yes', 'soon', 'aoife', 'accepted'), no: offer('no', 'edge', 'niall', 'declined') },
    }
    expect(answersToCheck(crewView(entities, [], 0), today).map((a) => a.offer.id)).toEqual(['yes', 'no', 'out'])
  })
})

describe('offers nobody has answered', () => {
  it('wait in the queue once their reply-by day has passed, until the office notes them or an answer comes', () => {
    // Proves: an offer still unanswered after its call's reply-by day is in "Answers to check" until Noted, and an answer
    // after that brings it back as the answer (audit, 20 October 2026, finding 24).
    const entities = {
      person: { aoife: person('aoife', 'Aoife Byrne'), niall: person('niall', 'Niall Kerr') },
      crewCall: { late: { ...call('late', '2026-10-10', '2026-10-11'), replyBy: '2026-09-30' }, soon: { ...call('soon', '2026-10-10', '2026-10-11'), replyBy: '2026-10-01' } },
      offer: { quiet: offer('quiet', 'late', 'aoife', 'offered'), waiting: offer('waiting', 'soon', 'niall', 'offered') },
    }
    // Reply by yesterday is past; reply by today still has the day to run.
    expect(answersToCheck(crewView(entities, [], 0), today).map((a) => [a.offer.id, a.kind, a.short])).toEqual([['quiet', 'no-reply', 2]])
    const noted = crewView(entities, [m('offer.seen', { id: 'quiet' })], 0)
    expect(answersToCheck(noted, today)).toEqual([])
    const answered = crewView(entities, [m('offer.seen', { id: 'quiet' }), m('offer.respond', { id: 'quiet', answer: 'decline', note: '' })], 0)
    expect(answersToCheck(answered, today).map((a) => [a.offer.id, a.kind])).toEqual([['quiet', 'declined']])
  })
})

describe('calls close to their day', () => {
  it('chase an offer with no reply-by day from the day before the call, and list calls short within three days, soonest first', () => {
    // Proves: a cleared reply-by no longer hides a silent offer, and a call short in two days isn't lost among the fortnight's
    // (audit, 5 November 2026, finding 60).
    const entities = {
      person: { aoife: person('aoife', 'Aoife Byrne'), niall: person('niall', 'Niall Kerr') },
      crewCall: {
        tomorrow: { ...call('tomorrow', '2026-10-02', '2026-10-02'), replyBy: null },
        later: { ...call('later', '2026-10-03', '2026-10-03'), replyBy: null },
        week: call('week', '2026-10-08', '2026-10-08'),
      },
      offer: { quiet: offer('quiet', 'tomorrow', 'aoife', 'offered'), early: offer('early', 'later', 'niall', 'offered') },
    }
    const view = crewView(entities, [], 0)
    expect(answersToCheck(view, today).map((a) => [a.offer.id, a.kind])).toEqual([['quiet', 'no-reply']])
    expect(shortSoon(view, today).map((x) => [x.call.id, x.short, x.inDays])).toEqual([
      ['tomorrow', 2, 1],
      ['later', 2, 2],
    ])
  })
})

describe('the message after what the office did', () => {
  const aoife = person('aoife', 'Aoife Byrne')
  const show = call('show', '2026-10-10', '2026-10-11')
  const link = 'https://app.example/f/aoife-link'

  it('names the job, the days and what happens next, in the voice of the offer', () => {
    const confirmed = tellMessage('confirmed', aoife, { call: show, days: ['2026-10-10'], offerId: 'o1' }, link)
    expect(confirmed.text).toBe(
      [
        "Hi Aoife, you're confirmed for Harbour Lights Festival (Show).",
        'Sound No.1, Sat 10 Oct, call 12:00',
        'At Riverside Park, Limerick',
        '€320 a day',
        `Your call sheet, with who's on and who to ring on the day, is here: ${link}/sheet/show`,
        'If anything changes on your side, let us know.',
      ].join('\n')
    )
    expect(confirmed).toMatchObject({ subject: 'Confirmed: Harbour Lights Festival (Show), Sat 10 Oct, call 12:00', what: 'confirmation' })
    // No rate on the call: the confirmation says nothing about it rather than "rate to agree".
    expect(tellMessage('confirmed', aoife, { call: { ...show, dayRateCents: null } }, link).text).not.toContain('rate to agree')

    expect(tellMessage('withdrawn', aoife, { call: show }, link).text).toContain("we've withdrawn the offer of Sound No.1 on Harbour Lights Festival (Show), Sat 10 Oct to Sun 11 Oct, call 12:00")
    expect(tellMessage('released', aoife, { call: show }, link).text).toContain('we no longer need you for Harbour Lights Festival (Show)')
    // Let go after saying no on Google Calendar to a booked day: their No is taken, and thanked for (27 November 2026).
    expect(tellMessage('released', aoife, { call: show, saidNo: ['2026-10-11'] }, link)).toEqual({
      text:
        "Hi Aoife, thanks for letting us know you can't do Sun 11 Oct.\n" +
        "We've taken you off Harbour Lights Festival (Show): Sound No.1, Sat 10 Oct to Sun 11 Oct, call 12:00. It's off your bookings and your calendar feed, so there's nothing to do, and we'll be in touch about the next one.",
      subject: 'Taken off: Harbour Lights Festival (Show), Sat 10 Oct to Sun 11 Oct, call 12:00',
      what: 'release',
    })
    expect(tellMessage('job-stopped', aoife, { call: show }, link).text).toMatch(/^Hi Aoife, Harbour Lights Festival isn't going ahead, so Sound No\.1 on Sat 10 Oct to Sun 11 Oct, call 12:00 is off\./)
    expect(tellMessage('call-cancelled', aoife, { call: show }, link).text).toContain('we no longer need Sound No.1 on Harbour Lights Festival (Show)')
    expect(tellMessage('call-changed', aoife, { call: { ...show, callTime: '11:00' } }, link).text).toContain('Sound No.1 is now Sat 10 Oct to Sun 11 Oct, call 11:00, at Riverside Park, Limerick, €320 a day.')
    expect(tellMessage('phase-moved', aoife, { call: { ...show, start: '2026-10-17', end: '2026-10-18' } }, link).text).toContain('has moved: Sound No.1 is now Sat 17 Oct to Sun 18 Oct, call 12:00.')
  })

  it('tells someone picked to hold the day that they are booked once the client says yes, and the rest that it is going ahead (ADR 0168)', () => {
    const booked = tellMessage('job-confirmed', aoife, { call: show, picked: true }, link)
    expect(booked.text.split('\n')[0]).toBe("Hi Aoife, Harbour Lights Festival is confirmed: the client has said yes, so you're booked.")
    expect(booked.text).toContain(`${link}/sheet/show`)
    expect(booked).toMatchObject({ subject: 'Booked: Harbour Lights Festival (Show), Sat 10 Oct to Sun 11 Oct, call 12:00', what: 'confirmation' })
    const going = tellMessage('job-confirmed', aoife, { call: show }, link)
    expect(going.text.split('\n')[0]).toBe('Hi Aoife, Harbour Lights Festival is going ahead: the client has said yes.')
    expect(going).toMatchObject({ subject: 'Going ahead: Harbour Lights Festival (Show), Sat 10 Oct to Sun 11 Oct, call 12:00', what: 'update' })
    expect(`${booked.text} ${going.text}`).not.toMatch(/on hold/i)
  })

  it("says the offer stands at the rate offered when the office can't agree the rate asked for (ADR 0152)", () => {
    const refused = tellMessage('rate-refused', aoife, { call: show, days: ['2026-10-11'], askedRateCents: 38000 }, link)
    expect(refused.text).toBe(
      ["Hi Aoife, we can't do €380 a day for Harbour Lights Festival (Show), but the offer stands at €320 a day: Sound No.1, Sun 11 Oct, call 12:00.", `Accept, decline or pick days here: ${link}`].join('\n')
    )
    expect(refused).toMatchObject({ subject: 'Your rate: Harbour Lights Festival (Show), Sun 11 Oct, call 12:00', what: 'answer about the rate' })
    // A role that doesn't read rates sends the office's words without them (ADR 0046).
    const hidden = tellMessage('rate-refused', aoife, { call: { ...show, dayRateCents: null, rateHidden: true }, askedRateCents: null }, link)
    expect(hidden.text.split('\n')[0]).toBe("Hi Aoife, we can't agree the rate you asked for on Harbour Lights Festival (Show), but the offer stands at the rate offered: Sound No.1, Sat 10 Oct to Sun 11 Oct, call 12:00.")
    expect(hidden.text).not.toContain('€')
    // The call filled while the rate was with the office: the offer closes with the answer, and says so (ADR 0152).
    const closed = tellMessage('rate-refused', aoife, { call: show, days: ['2026-10-11'], askedRateCents: 38000, filled: true }, link)
    expect(closed.text).toBe(
      ["Hi Aoife, we can't do €380 a day for Harbour Lights Festival (Show), and Sound No.1, Sun 11 Oct, call 12:00, has filled meanwhile, so the offer is closed.", "Sorry, and we'll be in touch about the next one."].join('\n')
    )
    expect(tellMessage('rate-refused', aoife, { call: { ...show, dayRateCents: null, rateHidden: true }, askedRateCents: null, filled: true }, link).text).not.toContain('€')
  })

  it('says plainly when a changed call comes to need a certificate, or no longer needs one', () => {
    // Proves: the "call changed" message names each certificate added or dropped in its own line beside the call as it now is (ADR 0028), says nothing of ones unchanged, and nothing at all when the office didn't change them.
    const riggers = { ...show, role: 'Rigger', needsCertificates: ['ipaf' as const, 'safe-pass' as const] }
    const changed = tellMessage('call-changed', aoife, { call: riggers, neededBefore: ['working-at-height', 'safe-pass'] }, link)
    expect(changed.text).toBe(
      [
        'Hi Aoife, a change to Harbour Lights Festival (Show): Rigger is now Sat 10 Oct to Sun 11 Oct, call 12:00, at Riverside Park, Limerick, €320 a day.',
        'This call now needs IPAF.',
        'This call no longer needs working at height.',
        `The details are on your page: ${link}`,
        'If that no longer suits, say so there or ring the office.',
      ].join('\n')
    )
    // Two at once read as one line, in the list's order whatever order they were ticked in.
    expect(tellMessage('call-changed', aoife, { call: { ...riggers, needsCertificates: ['ipaf', 'working-at-height'] }, neededBefore: [] }, link).text).toContain(
      '\nThis call now needs working at height and IPAF.\n'
    )
    expect(tellMessage('call-changed', aoife, { call: { ...show, needsCertificates: [] }, neededBefore: ['ipaf'] }, link).text).toContain('\nThis call no longer needs IPAF.\n')
    // The same needs, or a change the office made somewhere else that doesn't say what was needed before: nothing about certificates.
    expect(tellMessage('call-changed', aoife, { call: riggers, neededBefore: ['safe-pass', 'ipaf'] }, link).text).not.toMatch(/needs/)
    expect(tellMessage('call-changed', aoife, { call: riggers }, link).text).not.toMatch(/needs/)
  })

  it('tells a freelancer what was approved on their timesheet, and what changed from what they sent', () => {
    const approved = tellMessage(
      'timesheet-approved',
      aoife,
      { call: show, offerId: 'o1', summary: '1 day at €320, and €18.10 of extras: €338.10', changes: ['Parking: €15, not €18', 'Left out: Dinner €22'] },
      link
    )
    expect(approved.text).toBe(
      [
        'Hi Aoife, your timesheet for Harbour Lights Festival (Show) is approved: 1 day at €320, and €18.10 of extras: €338.10.',
        'We changed what you sent: Parking: €15, not €18; Left out: Dinner €22.',
        `It's here, with any note from us: ${link}/timesheet/o1`,
        'You can send your invoice from the same page. Payment follows the usual way.',
      ].join('\n')
    )
    const reopened = tellMessage('timesheet-reopened', aoife, { call: show, offerId: 'o1' }, link)
    expect(reopened.text).toBe(`Hi Aoife, we've reopened your timesheet for Harbour Lights Festival (Show) to sort something out. You can change it again until we approve it: ${link}/timesheet/o1`)
  })

  it("asks them to hold the day while the client hasn't said yes, and never says confirmed or booked", () => {
    // Proves: finding 6 of the audit of 12 November 2026 (ADR 0150). HOLD is short for "hold the day": the office's offer and its
    // word after a pick ask for exactly that on a job the client hasn't agreed, and say nothing is booked until they do.
    const offered = offerMessage(aoife, show, link, true)
    expect(offered.split('\n').slice(0, 2)).toEqual([
      "Hi Aoife, can you hold the days for Harbour Lights Festival (Show)? The client hasn't said yes yet, so nothing is booked until they do.",
      'Sound No.1, Sat 10 Oct to Sun 11 Oct, call 12:00',
    ])
    expect(offerMessage(aoife, { ...show, end: show.start }, link, true)).toMatch(/^Hi Aoife, can you hold the day for Harbour Lights Festival \(Show\)\? /)
    // The rest is any offer's: the role, the place, the rate and where to answer.
    expect(offered.split('\n').slice(1)).toEqual(offerMessage(aoife, show, link).split('\n').slice(1))

    const picked = tellMessage('confirmed', aoife, { call: show, days: ['2026-10-10'], offerId: 'o1', hold: true }, link)
    expect(picked.text.split('\n')[0]).toBe("Hi Aoife, we have you down for Harbour Lights Festival (Show), so please hold the day. The client hasn't said yes yet: it's booked once they do.")
    expect(picked).toMatchObject({ subject: 'Hold the day: Harbour Lights Festival (Show), Sat 10 Oct, call 12:00', what: 'confirmation' })
    // Every day of the call, when they took them all.
    expect(tellMessage('confirmed', aoife, { call: show, hold: true }, link).text).toContain(', so please hold the days. ')
    // The rest is the confirmation's: the role and days, the place, the rate and the call sheet.
    expect(picked.text.split('\n').slice(1)).toEqual(tellMessage('confirmed', aoife, { call: show, days: ['2026-10-10'], offerId: 'o1' }, link).text.split('\n').slice(1))
    for (const said of [offered, picked.text, picked.subject]) expect(said).not.toMatch(/on hold|confirmed|you're booked/i)
  })

  it('names no rate to staff, who are paid through payroll', () => {
    // Proves: the offer and every message the office is prompted with leave the rate out for a member of staff, as their page does (audit finding 21), and still say it to a freelancer.
    const orla = { ...person('orla', 'Orla Hayes'), kind: 'staff' as const }
    const offered = offerMessage(orla, { ...show, replyBy: '2026-10-08' }, link)
    expect(offered).toBe(
      [
        'Hi Orla, are you free for Harbour Lights Festival (Show)?',
        'Sound No.1, Sat 10 Oct to Sun 11 Oct, call 12:00',
        'At Riverside Park, Limerick',
        'Please answer by Thu 8 Oct.',
        `Accept, decline or pick days here: ${link}`,
      ].join('\n')
    )
    expect(offerMessage(orla, { ...show, dayRateCents: null }, link)).not.toContain('rate to agree')
    const events = ['confirmed', 'withdrawn', 'released', 'job-stopped', 'call-cancelled', 'call-changed', 'phase-moved'] as const
    for (const event of events) {
      const said = tellMessage(event, orla, { call: show, offerId: 'o1' }, link)
      expect(said.text, event).not.toMatch(/€|a day\b|\brate\b/)
      expect(said.subject, event).not.toContain('€')
    }
    expect(tellMessage('call-changed', orla, { call: show }, link).text).toContain('Sound No.1 is now Sat 10 Oct to Sun 11 Oct, call 12:00, at Riverside Park, Limerick.')
    // A freelancer still hears the rate.
    expect(offerMessage(aoife, show, link)).toContain('€320 a day')
  })
})

describe('the office’s details', () => {
  it('are shown only once there is a phone or an email, as one line and as links', () => {
    expect(officeContact(undefined)).toBeNull()
    expect(officeContact({ name: 'Session Hire office', phone: '', email: null })).toBeNull()
    expect(officeLine({ name: 'Session Hire office', phone: '01 234 5678', email: 'office@sessionhire.com' })).toBe('Session Hire office · 01 234 5678 · office@sessionhire.com')
    expect(officeLine({ name: '', phone: null, email: 'office@sessionhire.com' })).toBe('The office · office@sessionhire.com')
    expect(telHref('+353 (0)1 234 5678')).toBe('tel:+35312345678')
    expect(telHref('01 234 5678')).toBe('tel:012345678')
  })

  it('lay this device’s own change over what the server said', () => {
    const entities = { setting: { office: { id: 'office', name: 'Session Hire office', phone: '01 234 5678', email: null } } }
    expect(officeView(entities, [], 0)).toEqual({ taskTimes: {}, taskTimesPending: false, workDay: { minutes: 480, people: {} }, workDayPending: false, details: entities.setting.office, pending: false, headsSeeRates: false, headsPending: false, promptMessages: false, messagesPending: false, useTimesheets: false, timesheetsPending: false, timesheetsFrom: null, useAssistant: false, assistantPending: false, checkLinks: false, linksPending: false, crewSignIn: false, crewSignInPending: false, whatsapp: 'off', whatsappTestTo: [], whatsappPending: false, cableColours: DEFAULT_CABLE_COLOURS, cablesPending: false, ptouchAddress: '', logo: null, logoBlackWhite: false, logoPending: false, takeApplications: false, emailApplicants: false, askPpsn: true, applicationsPending: false, recordUse: true, usePending: false, phonePush: false, pushPending: false, dayCards: false, dayCardsPending: false })
    const changed = officeView(entities, [m('office.update', { name: 'Session Hire office', phone: '01 234 5678', email: 'office@sessionhire.com' })], 0)
    expect(changed).toEqual({ taskTimes: {}, taskTimesPending: false, workDay: { minutes: 480, people: {} }, workDayPending: false, details: { id: 'office', name: 'Session Hire office', phone: '01 234 5678', email: 'office@sessionhire.com' }, pending: true, headsSeeRates: false, headsPending: false, promptMessages: false, messagesPending: false, useTimesheets: false, timesheetsPending: false, timesheetsFrom: null, useAssistant: false, assistantPending: false, checkLinks: false, linksPending: false, crewSignIn: false, crewSignInPending: false, whatsapp: 'off', whatsappTestTo: [], whatsappPending: false, cableColours: DEFAULT_CABLE_COLOURS, cablesPending: false, ptouchAddress: '', logo: null, logoBlackWhite: false, logoPending: false, takeApplications: false, emailApplicants: false, askPpsn: true, applicationsPending: false, recordUse: true, usePending: false, phonePush: false, pushPending: false, dayCards: false, dayCardsPending: false })
    expect(officeView({}, [], 0)).toEqual({ taskTimes: {}, taskTimesPending: false, workDay: { minutes: 480, people: {} }, workDayPending: false, details: undefined, pending: false, headsSeeRates: false, headsPending: false, promptMessages: false, messagesPending: false, useTimesheets: false, timesheetsPending: false, timesheetsFrom: null, useAssistant: false, assistantPending: false, checkLinks: false, linksPending: false, crewSignIn: false, crewSignInPending: false, whatsapp: 'off', whatsappTestTo: [], whatsappPending: false, cableColours: DEFAULT_CABLE_COLOURS, cablesPending: false, ptouchAddress: '', logo: null, logoBlackWhite: false, logoPending: false, takeApplications: false, emailApplicants: false, askPpsn: true, applicationsPending: false, recordUse: true, usePending: false, phonePush: false, pushPending: false, dayCards: false, dayCardsPending: false })
  })

  it("say whether heads of department see rates (ADR 0046), with this device's own choice over the server's", () => {
    const entities = { setting: { reading: { id: 'reading', name: '', phone: null, email: null, headsSeeRates: true } } }
    expect(officeView(entities, [], 0)).toMatchObject({ headsSeeRates: true, headsPending: false })
    expect(officeView(entities, [m('reading.heads', { rates: false })], 0)).toMatchObject({ headsSeeRates: false, headsPending: true, pending: false })
  })

  it('prompts messages to crew only once the office said so (ADR 0048)', () => {
    expect(officeView({}, [], 0)).toMatchObject({ promptMessages: false, messagesPending: false })
    const entities = { setting: { messages: { id: 'messages', name: '', phone: null, email: null, promptMessages: true } } }
    expect(officeView(entities, [], 0)).toMatchObject({ promptMessages: true, messagesPending: false })
    expect(officeView(entities, [m('messages.prompt', { on: false })], 0)).toMatchObject({ promptMessages: false, messagesPending: true, headsPending: false, pending: false })
  })

  it('uses timesheets only once the office said so (ADR 0090)', () => {
    expect(officeView({}, [], 0)).toMatchObject({ useTimesheets: false, timesheetsPending: false, useAssistant: false, assistantPending: false })
    const entities = { setting: { timesheets: { id: 'timesheets', name: '', phone: null, email: null, useTimesheets: true } } }
    expect(officeView(entities, [], 0)).toMatchObject({ useTimesheets: true, timesheetsPending: false })
    expect(officeView(entities, [m('timesheets.use', { on: false })], 0)).toMatchObject({ useTimesheets: false, timesheetsPending: true, messagesPending: false })
  })

  it('offers Claude only once the office said so (ADR 0096)', () => {
    expect(officeView({}, [], 0)).toMatchObject({ useAssistant: false, assistantPending: false })
    const entities = { setting: { assistant: { id: 'assistant', name: '', phone: null, email: null, useAssistant: true } } }
    expect(officeView(entities, [], 0)).toMatchObject({ useAssistant: true, assistantPending: false })
    expect(officeView(entities, [m('assistant.use', { on: false })], 0)).toMatchObject({ useAssistant: false, assistantPending: true, timesheetsPending: false })
  })

  it('checks new phones on freelancers’ links only once the office says so (ADR 0114)', () => {
    expect(officeView({}, [], 0)).toMatchObject({ checkLinks: false, linksPending: false })
    expect(officeView({}, [m('links.check', { on: true })], 0)).toMatchObject({ checkLinks: true, linksPending: true })
    // Phone notifications (ADR 0267): off until the office says.
    expect(officeView({}, [], 0)).toMatchObject({ phonePush: false, pushPending: false, dayCards: false, dayCardsPending: false })
    expect(officeView({}, [m('push.use', { on: true })], 0)).toMatchObject({ phonePush: true, pushPending: true, dayCards: false })
    // Everyone's call on their phone is a switch of its own beside it (ADR 0345).
    expect(officeView({}, [m('push.dayCards', { on: true })], 0)).toMatchObject({ phonePush: false, dayCards: true, dayCardsPending: true })
  })

  it('records the screens people open unless a director says not (ADR 0215)', () => {
    expect(officeView({}, [], 0)).toMatchObject({ recordUse: true, usePending: false })
    expect(officeView({ setting: { use: { id: 'use', name: '', phone: null, email: null, noUseRecord: true } } }, [], 0)).toMatchObject({ recordUse: false })
    expect(officeView({}, [m('use.record', { on: false })], 0)).toMatchObject({ recordUse: false, usePending: true })
  })

  it('sends nothing on WhatsApp until the office says, and keeps the numbers to try it on (ADR 0125)', () => {
    expect(officeView({}, [], 0)).toMatchObject({ whatsapp: 'off', whatsappTestTo: [], whatsappPending: false })
    expect(officeView({}, [m('whatsapp.use', { mode: 'test', testTo: ['+353 87 123 4567'] })], 0)).toMatchObject({ whatsapp: 'test', whatsappTestTo: ['+353 87 123 4567'], whatsappPending: true })
  })

  it('keeps the default cable colours until the office saves its own, and shows the logo once put up (ADR 0106)', () => {
    expect(officeView({}, [], 0)).toMatchObject({ cableColours: DEFAULT_CABLE_COLOURS, cablesPending: false, logo: null })
    const own = [{ upToM: 5, colour: 'red' as const }, { upToM: 10, colour: 'blue' as const }]
    const entities = {
      setting: { cables: { id: 'cables', name: '', phone: null, email: null, cableColours: own }, logo: { id: 'logo', name: '', phone: null, email: null, logo: { at: '2026-11-01T12:00:00.000Z' } } },
    }
    expect(officeView(entities, [], 0)).toMatchObject({ cableColours: own, cablesPending: false, logo: { at: '2026-11-01T12:00:00.000Z' } })
    const mine = [{ upToM: 3, colour: 'green' as const }]
    expect(officeView(entities, [m('cables.colours', { colours: mine })], 0)).toMatchObject({ cableColours: mine, cablesPending: true })
    // The Brother's address on the Wi-Fi, for every phone: none until typed, this device's laid over the server's.
    expect(officeView(entities, [], 0).ptouchAddress).toBe('')
    expect(officeView({ setting: { cables: { ...entities.setting.cables, ptouchAddress: '192.168.1.60' } } }, [], 0).ptouchAddress).toBe('192.168.1.60')
    expect(officeView(entities, [m('cables.printer', { address: ' 10.0.0.9 ' })], 0).ptouchAddress).toBe('10.0.0.9')
    // The logo in pure black and white on labels (ADR 0163): off until said, this device's choice laid over the server's.
    expect(officeView(entities, [m('logo.blackWhite', { on: true })], 0)).toMatchObject({ logoBlackWhite: true, logoPending: true })
  })
})
