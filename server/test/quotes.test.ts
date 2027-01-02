import { addDays, dayLabel, draftBase, irishToday, newId, type CommandInput, type CommandName, type HistoryPage, type Mutation, type MutationResult, type Quote, type QuoteLine } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { pgliteDb } from '../src/db.ts'
import { FINANCE } from '../src/finance/schema.ts'

/**
 * Quotes and prices (ADR 0042), on the server, whatever the device sends:
 * one draft a job at a time, versions numbered in turn, a version that went
 * to the client kept as it went, the answer, invoice and payment on the one
 * that counts and in order, a job settled once invoiced, and a freelancer
 * marked paid only on an approved timesheet, which then stays approved.
 */

let cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn()
  cleanup = []
})

const today = irishToday()
const day = (n: number) => addDays(today, n)

function m<N extends CommandName>(name: N, args: CommandInput<N>): Mutation {
  return { id: newId(), name, args, createdAt: new Date().toISOString() } as Mutation
}

async function send(app: FastifyInstance, ...mutations: Mutation[]): Promise<MutationResult[]> {
  const res = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations } })
  return res.json().results
}
async function ok(app: FastifyInstance, ...mutations: Mutation[]) {
  for (const r of await send(app, ...mutations)) expect(r, JSON.stringify(r)).toMatchObject({ status: 'applied' })
}
async function refused(app: FastifyInstance, mutation: Mutation) {
  const [r] = await send(app, mutation)
  expect(r!.status).toBe('rejected')
  return r!.status === 'rejected' ? r!.reason.message : ''
}

const line = (l: Partial<QuoteLine> = {}): QuoteLine => ({ id: newId(), kind: 'kit', what: 'd&b Y10P', ref: null, group: 'Audio', qty: 8, days: 2, unitCents: 4500, vat: '23', ...l })
const save = (id: string, lines: QuoteLine[] = [line()], discountPct = 0) => m('quote.save', { id, projectId: 'gala', lines, discountPct, notes: '' })

async function gala() {
  const db = await pgliteDb()
  const app = await buildApp({ db })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  await ok(
    app,
    m('client.upsert', { id: 'bw', name: 'Brightwater Events', contacts: [], notes: '' }),
    m('project.create', { id: 'gala', name: 'Autumn Gala', clientId: 'bw', venueId: null, status: 'confirmed', notes: '' }),
    m('phase.add', { id: 'show', projectId: 'gala', name: 'Show', start: day(-3), end: day(-1), venueId: null, notes: '' })
  )
  const quote = async (id: string): Promise<Quote> => (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes.filter((c: { entity: string; id: string }) => c.entity === 'quote' && c.id === id).at(-1).data
  return { app, db, quote }
}

describe('a quote', () => {
  it('has one draft at a time, changed until it goes to the client, then kept as it went', async () => {
    const { app, quote } = await gala()
    await ok(app, save('v1', [line(), line({ kind: 'other', what: 'Delivery', qty: 1, days: 1, unitCents: 15000, vat: '13.5' })], 10))
    expect(await quote('v1')).toMatchObject({ version: 1, status: 'draft', discountPct: 10 })
    expect(await refused(app, save('other'))).toBe("There's already a draft of this quote, version 1: change that one.")

    await ok(app, save('v1', [line({ qty: 10 })]))
    expect((await quote('v1')).lines).toHaveLength(1)
    await ok(app, m('quote.sent', { id: 'v1', on: day(-10) }))
    expect(await quote('v1')).toMatchObject({ status: 'sent', sentOn: day(-10) })
    expect(await refused(app, save('v1'))).toBe('Version 1 has gone to the client, so it stays as it was. Start a new version to change it.')

    // A new version, numbered after it; the old one is still there to read.
    await ok(app, save('v2', [line({ days: 3 })]))
    expect(await quote('v2')).toMatchObject({ version: 2, status: 'draft' })
    expect((await quote('v1')).lines[0]).toMatchObject({ qty: 10 })
  })

  it('shows the client each group total alone until the office says otherwise, and a new version starts as the one before (ADR 0295)', async () => {
    const { app, quote } = await gala()
    await ok(app, save('v1'))
    expect((await quote('v1')).clientShows).toBe('totals')
    await ok(app, m('quote.shows', { id: 'v1', shows: 'lines' }))
    expect((await quote('v1')).clientShows).toBe('lines')
    // A save of the draft's lines leaves the choice as it was.
    await ok(app, save('v1', [line({ qty: 9 })]))
    expect((await quote('v1')).clientShows).toBe('lines')
    await ok(app, m('quote.sent', { id: 'v1', on: day(-10) }))
    expect(await refused(app, m('quote.shows', { id: 'v1', shows: 'prices' }))).toBe('Version 1 has gone to the client, so it shows what it went with.')
    await ok(app, save('v2'))
    expect((await quote('v2')).clientShows).toBe('lines')
    const history = (await app.inject({ url: '/api/history?limit=20' })).json() as { entries: { what: string }[] }
    expect(history.entries.map((e) => e.what)).toContain('Chose that version 1 of the quote for Autumn Gala shows the client its lines without their price each')
  })

  it('keeps what two people changed on one draft, each from what they had open (ADR 0113)', async () => {
    const { app, quote } = await gala()
    const a = line({ id: 'a' })
    const b = line({ id: 'b', what: 'Shure SM58', qty: 4 })
    await ok(app, save('v1', [a, b]))
    const opened = draftBase(await quote('v1'))
    // Someone else changes the first line and the discount; this save, from what was open before, changes the second.
    await ok(app, m('quote.save', { id: 'v1', projectId: 'gala', lines: [{ ...a, qty: 12 }, b], discountPct: 10, notes: '', base: opened }))
    await ok(app, m('quote.save', { id: 'v1', projectId: 'gala', lines: [a, { ...b, qty: 6 }, line({ id: 'c', what: 'DI box' })], discountPct: 0, notes: '', base: opened }))
    const q = await quote('v1')
    expect(q.lines.map((l) => [l.id, l.qty])).toEqual([
      ['a', 12],
      ['b', 6],
      ['c', 8],
    ])
    expect(q.discountPct).toBe(10)
    // A save with no base, from an app older than it, is the draft as it says.
    await ok(app, save('v1', [a]))
    expect((await quote('v1')).lines).toHaveLength(1)
  })

  it("takes the client's answer, the invoice and the payment in turn, and on the version that counts", async () => {
    const { app, quote } = await gala()
    await ok(app, save('v1'), m('quote.sent', { id: 'v1', on: day(-10) }), save('v2'), m('quote.sent', { id: 'v2', on: day(-8) }))
    expect(await refused(app, m('quote.answer', { id: 'v1', answer: 'accepted', on: day(-7) }))).toBe('Version 1 has been replaced by version 2, so this goes on that one.')
    expect(await refused(app, m('quote.invoiced', { id: 'v2', on: day(-1), ref: 'SH-1' }))).toBe('Only a quote the client accepted is invoiced. Record their answer first.')
    await ok(app, m('quote.answer', { id: 'v2', answer: 'accepted', on: day(-7) }))
    expect(await refused(app, m('quote.paid', { id: 'v2', on: day(0) }))).toBe('Mark it invoiced first: a payment is for an invoice.')
    await ok(app, m('quote.invoiced', { id: 'v2', on: day(-1), ref: ' SH-1042 ' }))
    await ok(app, m('quote.paid', { id: 'v2', on: day(0) }))
    expect(await quote('v2')).toMatchObject({ status: 'accepted', answeredOn: day(-7), invoicedOn: day(-1), invoiceRef: 'SH-1042', paidOn: day(0) })

    // Settled: no new version, and the records come off only in the opposite order.
    expect(await refused(app, save('v3'))).toBe('Version 2 is invoiced, so the quote for Autumn Gala is settled.')
    expect(await refused(app, m('quote.invoiced', { id: 'v2', on: null, ref: '' }))).toBe('This invoice is marked paid. Take the payment back first.')
    expect(await refused(app, m('quote.answer', { id: 'v2', answer: 'none', on: day(0) }))).toContain('Take the invoice back first.')
    await ok(app, m('quote.paid', { id: 'v2', on: null }), m('quote.invoiced', { id: 'v2', on: null, ref: '' }), m('quote.answer', { id: 'v2', answer: 'none', on: day(0) }))
    expect(await quote('v2')).toMatchObject({ status: 'sent', answeredOn: null, invoicedOn: null, invoiceRef: '', paidOn: null })

    // The same change twice, as a phone may send it, changes nothing more.
    await ok(app, m('quote.answer', { id: 'v2', answer: 'declined', on: day(0) }), m('quote.answer', { id: 'v2', answer: 'declined', on: day(0) }))
    expect(await quote('v2')).toMatchObject({ status: 'declined', declinedWhy: null, declinedNote: '' })

    // Why it was turned down (research/quoting.md, feature 5): kept with the answer, said in the history, gone with it.
    await ok(app, m('quote.answer', { id: 'v2', answer: 'declined', on: day(0), why: 'elsewhere', note: ' Went with a cheaper PA ' }))
    expect(await quote('v2')).toMatchObject({ status: 'declined', declinedWhy: 'elsewhere', declinedNote: 'Went with a cheaper PA' })
    await ok(app, m('quote.answer', { id: 'v2', answer: 'none', on: day(0) }))
    expect(await quote('v2')).toMatchObject({ status: 'sent', declinedWhy: null, declinedNote: '' })
    await ok(app, m('quote.answer', { id: 'v2', answer: 'declined', on: day(0), why: 'price' }))
    const history: HistoryPage = (await app.inject({ url: '/api/history' })).json()
    expect(history.entries.map((e) => e.what).join('\n')).not.toMatch(/€/)
    expect(history.entries.map((e) => e.what)).toContain(`Recorded that the client turned down version 2 of the quote for Autumn Gala on ${dayLabel(day(0))}: went with someone else`)
  })

  it("won't go to the client with nothing on it, or onto another job", async () => {
    const { app } = await gala()
    await ok(app, save('v1', []))
    expect(await refused(app, m('quote.sent', { id: 'v1', on: day(0) }))).toBe('This quote has no lines yet. Add what it is for first.')
    await ok(app, m('project.create', { id: 'other', name: 'Other', clientId: null, venueId: null, status: 'enquiry', notes: '' }))
    expect(await refused(app, m('quote.save', { id: 'v1', projectId: 'other', lines: [], discountPct: 0, notes: '' }))).toBe('That quote belongs to another job.')
  })
})

describe("a job's kit, following its quote (ADR 0365)", () => {
  const kitOn = async (app: FastifyInstance) => {
    const kit = new Map<string, { qty: number }>()
    for (const c of (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes as { entity: string; id: string; op: string; data: { qty: number } }[]) {
      if (c.entity !== 'kitLine') continue
      if (c.op === 'delete') kit.delete(c.id)
      else kit.set(c.id, c.data)
    }
    return Object.fromEntries([...kit].map(([id, l]) => [id, l.qty]))
  }
  const after = (first: Mutation, then: Mutation): Mutation => ({ ...then, after: first.id })

  it('stays as it was when the save it followed is turned down, and changes when the save is made', async () => {
    const { app, quote } = await gala()
    await ok(
      app,
      m('model.create', { id: 'y10p', name: 'd&b Y10P', department: 'audio', category: '', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }),
      m('model.create', { id: 'sub', name: 'd&b B6', department: 'audio', category: '', tracking: 'bulk', isCase: false, valueCents: null, notes: '' })
    )
    // The draft, and its kit on the job's list, each change following the save that asked for it.
    const first = save('v1', [line({ ref: 'y10p', qty: 8 })])
    await ok(app, first, after(first, m('kit.add', { id: 'tops', projectId: 'gala', phaseId: null, modelId: 'y10p', qty: 8, subhireQty: 0, supplier: '', notes: 'From the quote' })))
    expect(await kitOn(app)).toEqual({ tops: 8 })

    // A colleague sends the quote while this device still has the draft open: its next save is turned down,
    // and so is every change to the kit that followed that save, each saying which change it followed.
    await ok(app, m('quote.sent', { id: 'v1', on: day(-10) }))
    const late = save('v1', [line({ ref: 'y10p', qty: 12 }), line({ ref: 'sub', what: 'd&b B6', qty: 4 })])
    const results = await send(
      app,
      late,
      after(late, m('kit.update', { id: 'tops', qty: 12 })),
      after(late, m('kit.add', { id: 'subs', projectId: 'gala', phaseId: null, modelId: 'sub', qty: 4, subhireQty: 0, supplier: '', notes: 'From the quote' })),
      after(late, m('kit.remove', { id: 'tops' }))
    )
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected', 'rejected', 'rejected'])
    expect(results.map((r) => (r.status === 'rejected' ? r.reason.follows : 'made'))).toEqual([undefined, late.id, late.id, late.id])
    expect(results[0]).toMatchObject({ reason: { message: 'Version 1 has gone to the client, so it stays as it was. Start a new version to change it.' } })
    expect(await kitOn(app)).toEqual({ tops: 8 })
    expect((await quote('v1')).lines[0]).toMatchObject({ qty: 8 })

    // Sent again, as a phone does after a dropped answer: the same answers, and the kit still as it was.
    expect((await send(app, late, after(late, m('kit.update', { id: 'tops', qty: 12 })))).map((r) => r.status)).toEqual(['rejected', 'rejected'])
    expect(await kitOn(app)).toEqual({ tops: 8 })

    // A change to the kit made by hand follows nothing, and is made; so is one that follows a save that was made.
    await ok(app, m('kit.update', { id: 'tops', qty: 10 }))
    const next = save('v2', [line({ ref: 'y10p', qty: 6 })])
    await ok(app, next, after(next, m('kit.update', { id: 'tops', qty: 6 })))
    expect(await kitOn(app)).toEqual({ tops: 6 })
  })

  it("is changed by a change that names one the server never had, or another device's", async () => {
    const { app } = await gala()
    await ok(app, m('model.create', { id: 'y10p', name: 'd&b Y10P', department: 'audio', category: '', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }))
    await ok(app, { ...m('kit.add', { id: 'tops', projectId: 'gala', phaseId: null, modelId: 'y10p', qty: 8, subhireQty: 0, supplier: '', notes: '' }), after: 'never-sent' })
    // Another device's refused change is not this one's to follow.
    const theirs = save('v1', [])
    await ok(app, m('quote.save', { id: 'v1', projectId: 'gala', lines: [line()], discountPct: 0, notes: '' }), m('quote.sent', { id: 'v1', on: day(-10) }))
    const res = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'phone', mutations: [theirs] } })
    expect(res.json().results[0].status).toBe('rejected')
    await ok(app, after(theirs, m('kit.update', { id: 'tops', qty: 9 })))
    expect(await kitOn(app)).toEqual({ tops: 9 })
  })
})

describe('a quote number (ADR 0084)', () => {
  it('is given when a quote first goes, kept on every version, and carries on from the number Admin sets', async () => {
    const { app, quote } = await gala()
    await ok(
      app,
      m('project.create', { id: 'ball', name: 'Winter Ball', clientId: 'bw', venueId: null, status: 'enquiry', notes: '' }),
      m('quoting.update', { nextNumber: 1115, terms: 'Half up front, the rest within 30 days.', bank: 'IBAN IE00 BANK 0000 0000 0000 00' }),
      save('v1')
    )
    expect(await quote('v1')).toMatchObject({ number: null, validDays: 30, depositPct: null })
    await ok(app, m('quote.save', { id: 'v1', projectId: 'gala', lines: [line()], discountPct: 0, notes: '', validDays: 14, depositPct: 50 }), m('quote.sent', { id: 'v1', on: today }))
    expect(await quote('v1')).toMatchObject({ number: 1115, validDays: 14, depositPct: 50 })

    // A second version keeps the number, and the days and deposit unless it says otherwise; a save that doesn't say them leaves them.
    await ok(app, save('v2', [line({ qty: 9 })]), save('v2', [line({ qty: 10 })]), m('quote.sent', { id: 'v2', on: today }))
    expect(await quote('v2')).toMatchObject({ version: 2, number: 1115, validDays: 14, depositPct: 50 })

    // Another job's, answered straight from its draft, takes the next.
    await ok(app, m('quote.save', { id: 'b1', projectId: 'ball', lines: [line()], discountPct: 0, notes: '' }), m('quote.answer', { id: 'b1', answer: 'accepted', on: today }))
    expect(await quote('b1')).toMatchObject({ number: 1116 })

    // The next number can't go back over one given.
    expect(await refused(app, m('quoting.update', { nextNumber: 1116, terms: '', bank: '' }))).toBe('Quote 1116 has been given already, so the next number is 1117 or more.')
    await ok(app, m('quoting.update', { nextNumber: null, terms: '', bank: '' }))
  })

  it("goes to the client's address, which a save from an older app leaves as it was", async () => {
    const { app } = await gala()
    const client = async () => (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes.filter((c: { entity: string; id: string }) => c.entity === 'client' && c.id === 'bw').at(-1).data
    await ok(app, m('client.upsert', { id: 'bw', name: 'Brightwater Events', contacts: [], notes: '', address: '1 Quay Street\nGalway' }))
    expect(await client()).toMatchObject({ address: '1 Quay Street\nGalway' })
    await ok(app, m('client.upsert', { id: 'bw', name: 'Brightwater Events Ltd', contacts: [], notes: '' }))
    expect(await client()).toMatchObject({ name: 'Brightwater Events Ltd', address: '1 Quay Street\nGalway' })
    await ok(app, m('client.upsert', { id: 'bw', name: 'Brightwater Events Ltd', contacts: [], notes: '', address: '' }))
    expect(await client()).not.toHaveProperty('address')
  })

  it('keeps when a client pays (ADR 0119), which a save from an older app leaves as it was', async () => {
    const { app } = await gala()
    const client = async () => (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes.filter((c: { entity: string; id: string }) => c.entity === 'client' && c.id === 'bw').at(-1).data
    await ok(app, m('client.upsert', { id: 'bw', name: 'Brightwater Events', contacts: [], notes: '', paymentTerms: 30 }))
    expect(await client()).toMatchObject({ paymentTerms: 30 })
    await ok(app, m('client.upsert', { id: 'bw', name: 'Brightwater Events Ltd', contacts: [], notes: '' }))
    expect(await client()).toMatchObject({ name: 'Brightwater Events Ltd', paymentTerms: 30 })
    await ok(app, m('client.upsert', { id: 'bw', name: 'Brightwater Events Ltd', contacts: [], notes: '', paymentTerms: 'before' }))
    expect(await client()).toMatchObject({ paymentTerms: 'before' })
    await ok(app, m('client.upsert', { id: 'bw', name: 'Brightwater Events Ltd', contacts: [], notes: '', paymentTerms: 0 }))
    expect(await client()).toMatchObject({ paymentTerms: 0 })
    await ok(app, m('client.upsert', { id: 'bw', name: 'Brightwater Events Ltd', contacts: [], notes: '', paymentTerms: null }))
    expect(await client()).not.toHaveProperty('paymentTerms')
    const [r] = await send(app, m('client.upsert', { id: 'bw', name: 'Brightwater Events Ltd', contacts: [], notes: '', paymentTerms: 400 }))
    expect(r).toMatchObject({ status: 'rejected' })
  })

  it("keeps who to ask for at a venue (ADR 0119), which a save from an older app leaves as it was", async () => {
    const { app } = await gala()
    const venue = async () => (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes.filter((c: { entity: string; id: string }) => c.entity === 'venue' && c.id === 'hall').at(-1).data
    const grainne = { name: 'Gráinne Nolan', role: 'Venue technical manager', email: null, phone: '+353 87 123 4567' }
    await ok(app, m('venue.upsert', { id: 'hall', name: 'The Hall', address: '', notes: '', contact: grainne }))
    expect(await venue()).toMatchObject({ contact: grainne })
    await ok(app, m('venue.upsert', { id: 'hall', name: 'The Great Hall', address: '', notes: '' }))
    expect(await venue()).toMatchObject({ name: 'The Great Hall', contact: grainne })
    await ok(app, m('venue.upsert', { id: 'hall', name: 'The Great Hall', address: '', notes: '', contact: null }))
    expect(await venue()).not.toHaveProperty('contact')
  })
})

describe('travel and subsistence (ADR 0086)', () => {
  it('keeps how they are charged, moving the day the fuel price was set only when it changes', async () => {
    const { app } = await gala()
    const settings = async () => (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes.filter((c: { entity: string }) => c.entity === 'quoteSettings').at(-1)?.data
    // Printed quotes saved first leave travel to its defaults, and travel saved after leaves the printed quote's.
    await ok(app, m('quoting.update', { nextNumber: 1115, terms: 'Terms', bank: 'Bank' }))
    expect(await settings()).not.toHaveProperty('travelFromKm')
    await ok(app, m('quoting.travel', { travelFromKm: 60, fuelCentsPerLitre: 174.9, litresPer100Km: 9.5, perDiemCents: 3908, on: day(-40) }))
    expect(await settings()).toMatchObject({ nextNumber: 1115, terms: 'Terms', travelFromKm: 60, fuelCentsPerLitre: 174.9, litresPer100Km: 9.5, perDiemCents: 3908, fuelSetOn: day(-40) })
    await ok(app, m('quoting.travel', { travelFromKm: 80, fuelCentsPerLitre: 174.9, litresPer100Km: 9.5, perDiemCents: null, on: day(0) }))
    expect(await settings()).toMatchObject({ travelFromKm: 80, perDiemCents: null, fuelSetOn: day(-40) })
    await ok(app, m('quoting.travel', { travelFromKm: 80, fuelCentsPerLitre: 169.5, litresPer100Km: 9.5, perDiemCents: null, on: day(0) }))
    expect(await settings()).toMatchObject({ fuelCentsPerLitre: 169.5, fuelSetOn: day(0) })
    await ok(app, m('quoting.update', { nextNumber: null, terms: '', bank: '' }))
    expect(await settings()).toMatchObject({ travelFromKm: 80, fuelCentsPerLitre: 169.5 })
    expect(await refused(app, m('quoting.travel', { travelFromKm: 80, fuelCentsPerLitre: 174.95, litresPer100Km: 9.5, perDiemCents: null, on: day(0) }))).toMatch(/fuel price/)
  })

  it('keeps meals provided and the distance on a quote, and on its next version, and a save from an older app leaves them', async () => {
    const { app, quote } = await gala()
    await ok(app, m('quote.save', { id: 'v1', projectId: 'gala', lines: [line()], discountPct: 0, notes: '', mealsProvided: true, travelKm: 210 }))
    expect(await quote('v1')).toMatchObject({ mealsProvided: true, travelKm: 210 })
    await ok(app, save('v1', [line({ qty: 4 })]))
    expect(await quote('v1')).toMatchObject({ mealsProvided: true, travelKm: 210 })
    await ok(app, m('quote.sent', { id: 'v1', on: today }), save('v2'))
    expect(await quote('v2')).toMatchObject({ version: 2, mealsProvided: true, travelKm: 210 })
    await ok(app, m('quote.save', { id: 'v2', projectId: 'gala', lines: [line()], discountPct: 0, notes: '', mealsProvided: false, travelKm: null }))
    expect(await quote('v2')).toMatchObject({ mealsProvided: false, travelKm: null })
  })

  it("keeps whether the job puts the crew up on a quote and its next version, and the room price in the settings (ADR 0156)", async () => {
    const { app, quote } = await gala()
    const settings = async () => (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes.filter((c: { entity: string }) => c.entity === 'quoteSettings').at(-1)?.data
    await ok(app, m('quote.save', { id: 'v1', projectId: 'gala', lines: [line()], discountPct: 0, notes: '', accommodationProvided: true }))
    expect(await quote('v1')).toMatchObject({ accommodationProvided: true })
    await ok(app, save('v1', [line({ qty: 4 })]))
    expect(await quote('v1')).toMatchObject({ accommodationProvided: true })
    await ok(app, m('quote.sent', { id: 'v1', on: today }), save('v2'))
    expect(await quote('v2')).toMatchObject({ version: 2, accommodationProvided: true })
    await ok(app, m('quote.save', { id: 'v2', projectId: 'gala', lines: [line()], discountPct: 0, notes: '', accommodationProvided: false }))
    expect((await quote('v2'))?.accommodationProvided).toBeUndefined()
    await ok(app, m('quoting.travel', { travelFromKm: 50, fuelCentsPerLitre: 174.9, litresPer100Km: 10, perDiemCents: 3908, on: today, stayFromKm: 200, roomCents: 9500 }))
    expect(await settings()).toMatchObject({ stayFromKm: 200, roomCents: 9500 })
    // An older app's save, and the fuel switch, leave them as they were.
    await ok(app, m('quoting.travel', { travelFromKm: 60, fuelCentsPerLitre: 174.9, litresPer100Km: 10, perDiemCents: 3908, on: today, fuelAuto: false }))
    expect(await settings()).toMatchObject({ travelFromKm: 60, stayFromKm: 200, roomCents: 9500 })
    await ok(app, m('quoting.travel', { travelFromKm: 60, fuelCentsPerLitre: 174.9, litresPer100Km: 10, perDiemCents: 3908, on: today, stayFromKm: 200, roomCents: null }))
    expect((await settings())?.roomCents).toBeUndefined()
  })

  it('keeps the share travel and warehouse days are paid at beside the rest of the settings (ADR 0174)', async () => {
    const { app } = await gala()
    const settings = async () => (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes.filter((c: { entity: string }) => c.entity === 'quoteSettings').at(-1)?.data
    await ok(app, m('quoting.update', { nextNumber: 1115, terms: 'Terms', bank: 'Bank' }))
    expect(await settings()).not.toHaveProperty('reducedDayPct')
    await ok(app, m('quoting.reducedDays', { pct: 60 }))
    expect(await settings()).toMatchObject({ nextNumber: 1115, reducedDayPct: 60 })
    // Saving the other settings leaves it as it was.
    await ok(app, m('quoting.travel', { travelFromKm: 50, fuelCentsPerLitre: 174.9, litresPer100Km: 10, perDiemCents: 3908, on: today }), m('quoting.update', { nextNumber: null, terms: '', bank: '' }))
    expect(await settings()).toMatchObject({ reducedDayPct: 60, travelFromKm: 50 })
    expect(await refused(app, m('quoting.reducedDays', { pct: 5 }))).toMatch(/percentage/)
  })
})

describe('the price list', () => {
  it('sets and clears a day price for a product, a role and a discount for a client', async () => {
    const { app } = await gala()
    await ok(app, m('model.create', { id: 'y10p', name: 'd&b Y10P', department: 'audio', category: 'Speakers', tracking: 'bulk', isCase: false, valueCents: 0, notes: '' }))
    await ok(app, m('price.product', { modelId: 'y10p', dayCents: 4500 }), m('price.role', { role: '  Sound   No.1 ', dayCents: 42000 }), m('price.client', { clientId: 'bw', pct: 12.5 }))
    const changes = (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes as { entity: string; op: string; data: unknown }[]
    expect(changes.filter((c) => ['productPrice', 'rolePrice', 'clientDiscount'].includes(c.entity)).map((c) => c.data)).toEqual([
      { id: 'y10p', dayCents: 4500, rate: 'month8' },
      { id: 'sound no.1', role: 'Sound No.1', dayCents: 42000 },
      { id: 'bw', pct: 12.5 },
    ])
    await ok(app, m('price.role', { role: 'sound no.1', dayCents: null }))
    const after = (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes as { entity: string; op: string }[]
    expect(after.filter((c) => c.entity === 'rolePrice').map((c) => c.op)).toEqual(['put', 'delete'])
    expect(await refused(app, m('price.product', { modelId: 'gone', dayCents: 100 }))).toBe('That product is no longer in the stock list.')
  })
})

describe('rate rules and an agreed price (ADR 0085)', () => {
  it('charges every product by its day price, a week as 3 days and a month as 8, whatever rule an older device sends (ADR 0222)', async () => {
    const { app } = await gala()
    await ok(app, m('model.create', { id: 'y10p', name: 'd&b Y10P', department: 'audio', category: 'Speakers', tracking: 'bulk', isCase: false, valueCents: 0, notes: '' }))
    await ok(app, m('price.product', { modelId: 'y10p', dayCents: 4500, rate: 'weekly' }))
    const prices = (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes.filter((c: { entity: string }) => c.entity === 'productPrice')
    expect(prices.at(-1).data).toEqual({ id: 'y10p', dayCents: 4500, rate: 'month8' })
    expect(await refused(app, m('price.rulesFromRms', { all: false }))).toMatch(/a week as 3 days, a month as 8/)
  })

  it('moves the prices kept before onto the one rule, a week price over 3, and devices hear of it (ADR 0222)', async () => {
    const { app, db } = await gala()
    const model = (id: string) => m('model.create', { id, name: id, department: 'audio', category: 'Speakers', tracking: 'bulk', isCase: false, valueCents: 0, notes: '' })
    await ok(app, model('y10p'), model('lx'), model('sm58'), m('price.product', { modelId: 'y10p', dayCents: 1 }), m('price.product', { modelId: 'lx', dayCents: 1 }), m('price.product', { modelId: 'sm58', dayCents: 1 }))
    // As the rules from Current RMS left them.
    await db.exec(`
      ALTER TABLE product_prices DROP CONSTRAINT product_prices_rate_check;
      UPDATE product_prices SET day_cents = 4500, rate = 'week3' WHERE model_id = 'y10p';
      UPDATE product_prices SET day_cents = 15001, rate = 'weekly', from_rms = true WHERE model_id = 'lx';
      UPDATE product_prices SET day_cents = 500, rate = NULL WHERE model_id = 'sm58';
    `)
    await db.exec(FINANCE.migrations.findLast((x) => x.includes("SET day_cents = round(day_cents / 3.0) WHERE rate = 'weekly'"))!)
    const pulled = (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes as { entity: string; id: string; data: unknown }[]
    const now = (id: string) => pulled.filter((c) => c.entity === 'productPrice' && c.id === id).at(-1)!.data
    expect([now('y10p'), now('lx'), now('sm58')]).toEqual([
      { id: 'y10p', dayCents: 4500, rate: 'month8' },
      { id: 'lx', dayCents: 5000, rate: 'month8', fromRms: true },
      { id: 'sm58', dayCents: 500, rate: 'month8' },
    ])
  })

  it('holds a price agreed on its draft until it is cleared', async () => {
    const { app, quote } = await gala()
    await ok(app, m('quote.save', { id: 'q1', projectId: 'gala', lines: [line()], discountPct: 0, agreedCents: 60000, notes: '' }))
    expect((await quote('q1')).agreedCents).toBe(60000)
    // A save from an older app says nothing of it, and it stays.
    await ok(app, save('q1'))
    expect((await quote('q1')).agreedCents).toBe(60000)
    await ok(app, m('quote.save', { id: 'q1', projectId: 'gala', lines: [line()], discountPct: 0, agreedCents: null, notes: '' }))
    expect((await quote('q1')).agreedCents).toBeNull()
    expect(await refused(app, m('quote.save', { id: 'q1', projectId: 'gala', lines: [line()], discountPct: 0, agreedCents: -1, notes: '' }))).toBe("A price can't be less than nothing.")
  })
})

describe('a package (ADR 0087)', () => {
  it('is saved with what it holds, changed, and taken off the price list, and holds only products in the stock list', async () => {
    const { app } = await gala()
    await ok(app, m('model.create', { id: 'sm58', name: 'Shure SM58', department: 'audio', category: 'Mics', tracking: 'bulk', isCase: false, valueCents: 0, notes: '' }))
    const pkg = { id: 'mics', name: '  Mic package ', department: 'audio' as const, dayCents: 10000, rate: 'weekly' as const, items: [{ modelId: 'sm58', qty: 4 }], notes: 'with clips' }
    await ok(app, m('package.save', pkg), m('package.save', { ...pkg, dayCents: 12000 }))
    const pulled = async () => (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes.filter((c: { entity: string }) => c.entity === 'package')
    expect((await pulled()).at(-1).data).toEqual({ id: 'mics', name: 'Mic package', department: 'audio', dayCents: 12000, rate: 'weekly', items: [{ modelId: 'sm58', qty: 4 }], notes: 'with clips' })
    expect(await refused(app, m('package.save', { ...pkg, items: [{ modelId: 'gone', qty: 1 }] }))).toBe('One of the products in the package is no longer in the stock list.')
    expect(await refused(app, m('package.save', { ...pkg, items: [{ modelId: 'sm58', qty: 1 }, { modelId: 'sm58', qty: 2 }] }))).toBe('Each product is in a package once, with how many.')
    await ok(app, m('package.remove', { id: 'mics' }))
    expect((await pulled()).at(-1).op).toBe('delete')
  })
})

describe('an LED screen (ADR 0207)', () => {
  it('keeps the answers it was built from on its line, with its kit under it, through to the next version', async () => {
    const { app, quote } = await gala()
    const screen = { panel: 'absen-nt', cols: 10, rows: 6, stands: 'hung' } as const
    const head = line({ id: 'screen', what: 'LED screen 5 × 3 m, hung', group: 'LED screen', qty: 1, unitCents: 0, includes: '10 panels wide by 6 high · 1,280 × 768 pixels', screen })
    const kit = [
      line({ id: 'panels', what: 'Absen NT 3.9', modelId: 'absen-nt', group: 'LED screen', qty: 60, unitCents: 2000, under: 'screen' }),
      line({ id: 'bars', what: 'Absen fly bar', group: 'LED screen', qty: 10, unitCents: 500, under: 'screen' }),
    ]
    await ok(app, save('q1', [head, ...kit]))
    const kept = await quote('q1')
    expect(kept.lines[0]).toMatchObject({ what: 'LED screen 5 × 3 m, hung', unitCents: 0, includes: '10 panels wide by 6 high · 1,280 × 768 pixels', screen })
    expect(kept.lines.slice(1).map((l) => [l.what, l.qty, l.under])).toEqual([
      ['Absen NT 3.9', 60, 'screen'],
      ['Absen fly bar', 10, 'screen'],
    ])
    // Built again a metre wider, the same line holds the new answers.
    await ok(app, save('q1', [{ ...head, what: 'LED screen 6 × 3 m, hung', screen: { ...screen, cols: 12 } }, { ...kit[0]!, qty: 72 }, { ...kit[1]!, qty: 12 }]))
    expect((await quote('q1')).lines[0]).toMatchObject({ what: 'LED screen 6 × 3 m, hung', screen: { panel: 'absen-nt', cols: 12, rows: 6, stands: 'hung' } })
    // Answers no screen has are refused in words, and a line that isn't a screen has none.
    expect(await refused(app, save('q1', [{ ...head, screen: { ...screen, cols: 0 } }]))).toBe('Panels across is a whole number from 1 to 400.')
    expect(await refused(app, save('q1', [{ ...head, screen: { ...screen, rows: 201 } }]))).toBe('Panels down is a whole number from 1 to 200.')
    expect((await quote('q1')).lines.slice(1).every((l) => l.screen === undefined)).toBe(true)
    // Sent, it stays as it went; the next version starts from it, the screen's line with its answers still.
    await ok(app, m('quote.sent', { id: 'q1', on: day(-10) }))
    expect((await quote('q1')).lines[0]).toMatchObject({ screen: { cols: 12, rows: 6 } })
  })
})

describe('the cost side of a line (ADR 0089)', () => {
  it('keeps how many are hired in, who from and what a line costs, with the supplier trimmed, and refuses a cost below nothing', async () => {
    const { app, quote } = await gala()
    await ok(app, save('q1', [line({ qty: 8, subhireQty: 2, supplier: '  Hire Co ', costCents: 15000 })]))
    expect((await quote('q1')).lines[0]).toMatchObject({ qty: 8, subhireQty: 2, supplier: 'Hire Co', costCents: 15000 })
    expect(await refused(app, save('q1', [line({ costCents: -5 })]))).toBe("A price can't be less than nothing.")
    expect(await refused(app, save('q1', [line({ subhireQty: 1.5 })]))).toBe('How many are hired in is a whole number from 0 to 10,000.')
  })
})

describe("a freelancer's cost", () => {
  it('is marked paid only once approved, and the timesheet then stays approved', async () => {
    const { app } = await gala()
    await ok(
      app,
      m('person.upsert', { id: 'dara', name: 'Dara Quinn', kind: 'freelancer', email: 'dara@example.com', phone: null, skills: [], dayRateCents: 30000, notes: '' }),
      m('call.create', { id: 'sound', projectId: 'gala', phaseId: 'show', project: 'Autumn Gala', phase: 'Show', venue: '', role: 'Sound No.1', start: day(-2), end: day(-1), callTime: '08:00', needed: 1, dayRateCents: 32000, details: '', replyBy: null }),
      m('offer.send', { id: 'dara-sound', callId: 'sound', personId: 'dara', override: false }),
      m('offer.respond', { id: 'dara-sound', answer: 'accept', days: null, note: '' }),
      m('offer.confirm', { id: 'dara-sound' })
    )
    expect(await refused(app, m('cost.paid', { id: 'dara-sound', on: day(0) }))).toBe('Only an approved timesheet is marked paid. Approve it first.')
    await ok(app, m('timesheet.send', { id: 'dara-sound', days: [day(-2), day(-1)], extras: [], note: '' }))
    await ok(app, m('timesheet.approve', { id: 'dara-sound', days: [day(-2), day(-1)], dayRateCents: 32000, extras: [], officeNote: '' }))
    await ok(app, m('cost.paid', { id: 'dara-sound', on: day(0) }))
    expect(await refused(app, m('timesheet.reopen', { id: 'dara-sound' }))).toBe('This timesheet is marked paid, so it stays as approved. Take the payment back on Money first.')
    await ok(app, m('cost.paid', { id: 'dara-sound', on: null }), m('timesheet.reopen', { id: 'dara-sound' }))
  })
})

describe('deleting a quote (ADR 0135)', () => {
  const putBack = async (app: FastifyInstance, id: string) => {
    const res = await app.inject({ method: 'POST', url: `/api/quotes/${id}/restore` })
    return res.statusCode === 200 ? 'done' : (res.json().error as string)
  }
  const pulled = async (app: FastifyInstance) => (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes as { entity: string; id: string; op: string }[]
  const lastOp = async (app: FastifyInstance, entity: string, id: string) => (await pulled(app)).filter((c) => c.entity === entity && c.id === id).at(-1)?.op

  it('takes a version off every device once its number is typed, keeps it on the server, and puts it back as it was', async () => {
    const { app, db, quote } = await gala()
    await ok(app, save('v1'), m('quote.sent', { id: 'v1', on: day(-5) }), m('quote.answer', { id: 'v1', answer: 'accepted', on: day(-4) }))
    const n = (await quote('v1')).number!
    expect(n).toBeGreaterThan(0)

    // Anything but its number is turned down, on the server too, so a slip never deletes one.
    expect(await refused(app, m('quote.delete', { id: 'v1', typed: 'delete' }))).toBe(`Type ${n} to delete version 1 of this quote.`)
    expect(await refused(app, m('quote.delete', { id: 'v1', typed: String(n + 1) }))).toBe(`Type ${n} to delete version 1 of this quote.`)
    await ok(app, m('quote.delete', { id: 'v1', typed: ` ${n} ` }))
    expect(await lastOp(app, 'quote', 'v1')).toBe('delete')
    expect((await db.query<{ deleted: boolean }>('SELECT deleted_at IS NOT NULL AS deleted FROM quotes WHERE id = $1', ['v1'])).rows[0]).toEqual({ deleted: true })
    // Sending it twice, as a phone may, changes nothing; anything else done to it finds it gone.
    await ok(app, m('quote.delete', { id: 'v1', typed: String(n) }))
    expect(await refused(app, m('quote.invoiced', { id: 'v1', on: day(0), ref: 'INV-1' }))).toBe('That quote is no longer here.')

    // The history says who deleted which, and it comes back as it was, answer and number with it.
    const history: HistoryPage = (await app.inject({ url: '/api/history' })).json()
    expect(history.entries.find((e) => e.command === 'quote.delete')?.what).toBe(`Deleted version 1 of the quote for Autumn Gala, quote ${n}`)
    expect(await putBack(app, 'v1')).toBe('done')
    expect(await quote('v1')).toMatchObject({ id: 'v1', status: 'accepted', number: n, version: 1 })
    expect((await app.inject({ url: '/api/history' })).json().entries[0].what).toBe('Put back version 1 of the quote for Autumn Gala, deleted before')
  })

  it('asks for the word "delete" on a version never sent, and lets the job start a new draft after it', async () => {
    const { app, quote } = await gala()
    await ok(app, save('v1'))
    expect(await refused(app, m('quote.delete', { id: 'v1', typed: '' }))).toBe('Type delete to delete version 1 of this quote.')
    await ok(app, m('quote.delete', { id: 'v1', typed: 'Delete' }))
    // A phone that still had the draft open can't save it back.
    expect(await refused(app, save('v1'))).toBe('This quote has been deleted. An admin can put it back from the history.')

    // The next is numbered after the deleted one, so putting that back never finds its version taken.
    await ok(app, save('v2'))
    expect(await quote('v2')).toMatchObject({ version: 2, status: 'draft' })
    // Two drafts can't be the job's at once.
    expect(await putBack(app, 'v1')).toBe("Version 2 is the job's draft now, and a job has one at a time. Delete it or mark it sent first.")
    await ok(app, m('quote.sent', { id: 'v2', on: day(0) }))
    expect(await putBack(app, 'v1')).toBe('done')
    expect(await quote('v1')).toMatchObject({ version: 1, status: 'draft' })
  })

  it("keeps the job's quote number, and never gives a deleted one's number to another job", async () => {
    const { app, quote } = await gala()
    await ok(app, save('v1'), m('quote.sent', { id: 'v1', on: day(-2) }))
    const n = (await quote('v1')).number!
    await ok(app, m('quote.delete', { id: 'v1', typed: String(n) }), save('v2'), m('quote.sent', { id: 'v2', on: day(0) }))
    expect(await quote('v2')).toMatchObject({ version: 2, number: n })

    await ok(
      app,
      m('project.create', { id: 'other', name: 'Spring Ball', clientId: 'bw', venueId: null, status: 'enquiry', notes: '' }),
      m('quote.save', { id: 'o1', projectId: 'other', lines: [line()], discountPct: 0, notes: '' }),
      m('quote.sent', { id: 'o1', on: day(0) })
    )
    expect((await quote('o1')).number).toBe(n + 1)
  })

  it('lets the office drop an amendment never sent, and never a version that went or the only one (ADR 0173)', async () => {
    const { app, quote } = await gala()
    await ok(app, save('v1'))
    // A job's only quote has nothing to go back to: that's an admin's delete.
    expect(await refused(app, m('quote.drop', { id: 'v1' }))).toBe("Version 1 is the job's only quote, so there's nothing to go back to. An admin can delete it.")
    await ok(app, m('quote.sent', { id: 'v1', on: day(-1) }), save('v2'))
    expect(await refused(app, m('quote.drop', { id: 'v1' }))).toBe('Version 1 has gone to the client, so it stays.')
    await ok(app, m('quote.drop', { id: 'v2' }))
    expect(await lastOp(app, 'quote', 'v2')).toBe('delete')
    // Sent twice, as a phone may: nothing more. Version 1 is the quote again, as the client has it.
    await ok(app, m('quote.drop', { id: 'v2' }))
    expect(await quote('v1')).toMatchObject({ status: 'sent', version: 1 })
    const history: HistoryPage = (await app.inject({ url: '/api/history' })).json()
    expect(history.entries.find((e) => e.command === 'quote.drop')?.what).toBe('Discarded version 2 of the quote for Autumn Gala before it was sent')
    // The next amendment is version 3, so putting version 2 back never finds its number taken.
    await ok(app, save('v3'))
    expect(await quote('v3')).toMatchObject({ version: 3, status: 'draft' })
  })

  it("stops the client's link to a deleted version", async () => {
    const { app, quote } = await gala()
    await ok(app, m('quoting.online', { on: true }), save('v1'), m('quote.sent', { id: 'v1', on: day(0) }))
    const { acceptToken, number } = await quote('v1')
    expect((await app.inject(`/q/${acceptToken}`)).statusCode).toBe(200)
    await ok(app, m('quote.delete', { id: 'v1', typed: String(number) }))
    expect((await app.inject(`/q/${acceptToken}`)).statusCode).toBe(404)
  })
})
