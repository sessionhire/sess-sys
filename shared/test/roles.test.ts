import { describe, expect, it } from 'vitest'
import { archiveRefusal, clientStepRefusal, mayArchive, mayTickByHand, JOB_STEPS, mayTickStep, stepNotYours, STEP_NOT_YOURS, type JobStep, ABILITIES, COMMAND_NAMES, COMMAND_NEEDS, emailTakenBy, holdsARole, isMoneyChange, isSystemAdmin, mayChangeWhoSignsIn, ownWorkOnly, readingFor, refusalFor, roleCan, ROLES, ROLE_CAN, roleForEmail, roleMayRun, whoSignsInRefusal, type RolePerson } from '../src/index.ts'

const p = (id: string, email: string | null, extra: Partial<RolePerson> = {}): RolePerson => ({ id, kind: 'staff', email, archived: false, role: null, ...extra })

describe('roles', () => {
  it('say which ability every command needs', () => {
    for (const name of COMMAND_NAMES) expect(ABILITIES, name).toContain(COMMAND_NEEDS[name])
  })

  it('go from most to least: a director can do all, staff crew only their own leave, their own job steps, the purchase list and a fault', () => {
    expect(ROLE_CAN.director).toEqual(ABILITIES)
    for (const r of ROLES) for (const a of ROLE_CAN[r]) expect(ROLE_CAN.director).toContain(a)
    expect(ROLE_CAN.crew).toEqual(['fault', 'leave', 'steps', 'ask', 'answer', 'photos', 'debrief', 'products'])
    // Every member of staff says how a job went (ADR 0257); a freelancer does it from their link.
    expect(roleMayRun('crew', 'debrief.save')).toBe(true)
    expect(roleMayRun('freelancer', 'debrief.save')).toBe(false)
    // Staff crew put photos on a job (ADR 0182); a freelancer only sees them.
    expect(roleMayRun('crew', 'jobPhoto.save')).toBe(true)
    expect(roleMayRun('freelancer', 'jobPhoto.save')).toBe(false)
    // Staff answer their own offers in the app (ADR 0111); a freelancer's go through their link.
    expect(roleMayRun('crew', 'offer.respond')).toBe(true)
    expect(roleMayRun('freelancer', 'offer.respond')).toBe(false)
    expect(roleMayRun('head', 'move.record')).toBe(true)
    expect(roleMayRun('head', 'project.update')).toBe(false)
    // A freelancer signed in reports a fault; their own offers, timesheets and days off go through their link (ADR 0051).
    expect(ROLE_CAN.freelancer).toEqual(['fault', 'ask', 'products'])
    // Anyone signed in adds new products from Stock › Add products (ADR 0203); someone who runs the stock looks them over.
    expect(roleMayRun('freelancer', 'model.add')).toBe(true)
    expect(roleMayRun('freelancer', 'model.create')).toBe(false)
    expect(roleMayRun('crew', 'model.checked')).toBe(false)
    // Anyone signed in asks for kit to be bought and votes (ADR 0077); saying where it's at is stock's.
    expect(roleMayRun('freelancer', 'purchase.vote')).toBe(true)
    expect(roleMayRun('crew', 'purchase.status')).toBe(false)
    expect(roleMayRun('freelancer', 'leave.request')).toBe(false)
    expect(roleMayRun('freelancer', 'move.record')).toBe(false)
    // Job steps (ADR 0073) are staff's: a freelancer has none.
    expect(roleMayRun('freelancer', 'jobStep.set')).toBe(false)
    expect(roleMayRun('office', 'person.role')).toBe(false)
  })

  it("name money's changes, so a role that isn't sent money isn't told of them (audit of 3 December 2026, S1)", () => {
    // Every command that needs money, and the server's own changes to a quote, by one rule the history and the notices share.
    for (const name of Object.keys(COMMAND_NEEDS) as (keyof typeof COMMAND_NEEDS)[]) if (COMMAND_NEEDS[name] === 'money') expect(isMoneyChange(name), name).toBe(true)
    for (const name of ['quote.email', 'quote.emailNews', 'quote.acceptedOnline', 'quote.putBack', 'quote.delete', 'quoting.fuel-from-aa']) expect(isMoneyChange(name), name).toBe(true)
    for (const name of ['project.update', 'offer.send', 'call.create', 'move.record', 'person.upsert', 'quotes', 'prices.x']) expect(isMoneyChange(name), name).toBe(false)
  })

  it('are off until someone not archived is a director', () => {
    expect(roleForEmail([p('a', 'a@x.ie', { role: 'office' })], 'a@x.ie')).toEqual({ role: 'director', on: false })
    expect(roleForEmail([p('d', 'd@x.ie', { role: 'director', archived: true }), p('a', 'a@x.ie', { role: 'office' })], 'a@x.ie').on).toBe(false)
    expect(roleForEmail([p('d', 'd@x.ie', { role: 'director', kind: 'freelancer' })], 'd@x.ie').on).toBe(false)
  })

  it('find the account on the Crew tab by its email, and make anyone else staff crew', () => {
    const people = [p('d', 'd@x.ie', { role: 'director' }), p('w', ' W@X.ie ', { role: 'head' }), p('old', 'o@x.ie', { role: 'office', archived: true }), p('s', 's@x.ie'), p('f', 'f@x.ie', { kind: 'freelancer' }), p('sf', 'sf@x.ie', { role: 'freelancer' })]
    expect(roleForEmail(people, 'w@x.ie')).toEqual({ role: 'head', on: true, personId: 'w' })
    // A freelancer on the Crew tab, or a member of staff given the role, signs in as a freelancer, not staff crew.
    expect(roleForEmail(people, 'f@x.ie')).toEqual({ role: 'freelancer', on: true, personId: 'f' })
    expect(roleForEmail(people, 'sf@x.ie').role).toBe('freelancer')
    expect(roleForEmail(people, 's@x.ie').role).toBe('crew')
    expect(roleForEmail(people, 'o@x.ie').role).toBe('crew')
    expect(roleForEmail(people, 'stranger@x.ie')).toEqual({ role: 'crew', on: true })
    // A system admin (ADR 0060) acts as a director, whoever they are on the Crew tab; it doesn't switch roles on.
    expect(roleForEmail(people, 's@x.ie', true)).toEqual({ role: 'director', on: true, personId: 's' })
    expect(roleForEmail(people, 'stranger@x.ie', true)).toEqual({ role: 'director', on: true })
    expect(roleForEmail([p('s', 's@x.ie')], 's@x.ie', true).on).toBe(false)
    expect([isSystemAdmin(['a@x.ie'], ' A@X.ie '), isSystemAdmin(['a@x.ie'], 'b@x.ie'), isSystemAdmin(undefined, 'a@x.ie'), isSystemAdmin([''], '')]).toEqual([true, false, false, false])
  })

  it('say who can, and who to ask', () => {
    expect(refusalFor('freelancer', 'jobs')).toBe('Only the office and directors can change jobs, clients and venues. Your role is Freelancer; a director can change it on your person on the Crew tab.')
    expect(refusalFor('crew', 'stock')).toMatch(/^Only the office, heads of department, warehouse staff and directors can change stock and the warehouse\./)
    expect(refusalFor('office', 'company')).toMatch(/^Only directors can change roles, erase a person, delete a quote or start fresh\./)
  })

  it('give the warehouse kit and stock, and hold it to its own work as staff crew are (ADR 0351)', () => {
    expect(ROLES).toEqual(['director', 'office', 'head', 'warehouse', 'crew', 'freelancer'])
    expect((['kit', 'stock', 'fault', 'photos', 'steps'] as const).map((a) => roleCan('warehouse', a))).toEqual([true, true, true, true, true])
    expect((['crew', 'jobs', 'settings', 'company'] as const).map((a) => roleCan('warehouse', a))).toEqual([false, false, false, false])
    expect([undefined, 'director', 'office', 'head', 'warehouse', 'crew', 'freelancer'].map(ownWorkOnly)).toEqual([false, false, false, false, true, true, false])
    expect(readingFor('warehouse')).toMatchObject({ rates: false, links: 'own', details: 'phones' })
    expect(refusalFor('warehouse', 'crew')).toMatch(/^Only the office, heads of department and directors can .*Your role is Warehouse;/)
  })


  it("keeps the tick on the quote gone out and the client's answer to roles that can change jobs (ADR 0361)", () => {
    for (const step of JOB_STEPS) {
      const client = step === 'quote' || step === 'confirmed'
      for (const role of ROLES) expect(mayTickByHand(role, step), `${role} ${step}`).toBe(!client || roleCan(role, 'jobs'))
      // With nobody held to a role, as before roles are on, every tick is offered.
      expect(mayTickByHand(undefined, step)).toBe(true)
    }
    expect(mayTickByHand('head', 'confirmed')).toBe(false)
    expect(mayTickByHand('office', 'confirmed')).toBe(true)
    expect(clientStepRefusal('quote', 'warehouse')).toBe('Only the office and directors can tick Quote sent, or take its tick off: it says where the job stands with its client. Your role is Warehouse.')
  })

  it("lets the warehouse tick the two tasks a pick list closes on any job, and holds staff crew to their own (ADR 0355)", () => {
    const may = (role: string | undefined, step: JobStep, mine = false) => mayTickStep(role, step, mine)
    // Roles off, and everyone above, tick any task.
    for (const role of [undefined, 'director', 'office', 'head']) expect(JOB_STEPS.every((s) => may(role, s)), String(role)).toBe(true)
    // The warehouse: Picked and loaded and Back in, and whatever else is given to it.
    expect(JOB_STEPS.filter((s) => may('warehouse', s))).toEqual(['prep', 'back'])
    expect(JOB_STEPS.every((s) => may('warehouse', s, true))).toBe(true)
    // Staff crew: only their own.
    expect(JOB_STEPS.filter((s) => may('crew', s))).toEqual([])
    expect(JOB_STEPS.every((s) => may('crew', s, true))).toBe(true)
    expect(stepNotYours('warehouse')).toMatch(/^The warehouse can say the van's loaded and finish a check back on any job/)
    expect(stepNotYours('crew')).toBe(STEP_NOT_YOURS)
  })

  it("keep the email and type of someone who holds a role to the office and directors, and each email to one person (audit finding 12)", () => {
    expect([null, 'crew', 'freelancer', 'head', 'director'].map((role) => holdsARole({ role: role as RolePerson['role'] }))).toEqual([false, false, false, true, true])
    expect([undefined, 'director', 'office', 'head', 'crew', 'freelancer'].map((r) => mayChangeWhoSignsIn(r as RolePerson['role']))).toEqual([true, true, true, false, false, false])
    expect(whoSignsInRefusal('Colly', 'director', 'head')).toBe("Only directors can change Colly's email or type: it's how they sign in as Director. Your role is Head of department.")
    expect(whoSignsInRefusal('Seán', 'head', 'crew')).toBe("Only the office and directors can change Seán's email or type: it's how they sign in as Head of department. Your role is Staff crew.")
    // A director's needs a director (audit, 20 October 2026, finding 10).
    expect(['director', 'office', 'head'].map((r) => mayChangeWhoSignsIn('office', r as RolePerson['role']))).toEqual([false, true, true])
    // And someone who holds a role is archived by the same hands (ADR 0356); staff crew and freelancers by anyone who changes crew.
    const held = (role: RolePerson['role'], kind: RolePerson['kind'] = 'staff') => ({ kind, role })
    expect(['director', 'office', 'head', 'warehouse', 'crew', null].map((r) => mayArchive('head', held(r as RolePerson['role'])))).toEqual([false, false, false, false, true, true])
    expect(['director', 'office', 'head'].map((r) => mayArchive('office', held(r as RolePerson['role'])))).toEqual([false, true, true])
    expect([mayArchive('director', held('director')), mayArchive(undefined, held('director')), mayArchive('head', held('office', 'freelancer'))]).toEqual([true, true, true])
    expect(archiveRefusal('Colly', 'director', 'head')).toBe('Only directors can archive Colly, who signs in as Director. Your role is Head of department.')
    const people = [p('a', ' Colly@SessionHire.com '), p('b', 'sean@sessionhire.com', { archived: true }), p('c', null)]
    expect(emailTakenBy(people, 'x', 'colly@sessionhire.com')?.id).toBe('a')
    expect(emailTakenBy(people, 'a', 'colly@sessionhire.com')).toBeUndefined()
    // Someone who has left, or no email at all, takes nothing.
    expect(emailTakenBy(people, 'x', 'sean@sessionhire.com')).toBeUndefined()
    expect(emailTakenBy(people, 'x', null)).toBeUndefined()
  })
})

describe('the Not done list', () => {
  it('gives every change a device can send a title of its own (audit, 5 November 2026, finding 11)', async () => {
    // A change turned down later is told apart by its title alone: the default, "A change from an older version of the app", is for
    // changes kept from versions that are gone, never for one this version sends.
    const { readFileSync } = await import('node:fs')
    const problems = readFileSync(new URL('../../web/src/problems.tsx', import.meta.url), 'utf8')
    const titled = new Set([...problems.matchAll(/case '([a-zA-Z]+\.[a-zA-Z]+)'/g)].map((m) => m[1]))
    expect(Object.keys(COMMAND_NEEDS).filter((c) => !titled.has(c))).toEqual([])
  })
})
