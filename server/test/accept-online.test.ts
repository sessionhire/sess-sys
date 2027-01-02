import { addDays, changeAsks, irishToday, jobMark, MOST_CHANGE_ASKS, newId, quotedJob, spanLabel, type CommandInput, type CommandName, type HistoryPage, type Mutation, type Quote, type QuoteLine } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { pgliteDb } from '../src/db.ts'

/**
 * The client accepts a quote online (ADR 0121): each version's own link,
 * which shows nothing and takes nothing until the office turns it on, then
 * shows the quote and takes a name and a tick, once, on the version with
 * the client while its prices hold.
 */

let cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn()
  cleanup = []
})

const today = irishToday()
const day = (n: number) => addDays(today, n)
const m = <N extends CommandName>(name: N, args: CommandInput<N>): Mutation => ({ id: newId(), name, args, createdAt: new Date().toISOString() }) as Mutation
const line = (l: Partial<QuoteLine> = {}): QuoteLine => ({ id: newId(), kind: 'kit', what: 'd&b Y10P', ref: null, group: 'Audio', qty: 8, days: 2, unitCents: 4500, vat: '23', ...l })

async function ok(app: FastifyInstance, ...mutations: Mutation[]) {
  const res = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations } })
  for (const r of res.json().results) expect(r, JSON.stringify(r)).toMatchObject({ status: 'applied' })
}

async function sent() {
  const db = await pgliteDb()
  const app = await buildApp({ db })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  await ok(
    app,
    m('client.upsert', { id: 'bw', name: 'Brightwater Events', contacts: [], notes: '' }),
    m('project.create', { id: 'gala', name: 'Autumn Gala', clientId: 'bw', venueId: null, status: 'quoted', notes: '' }),
    m('phase.add', { id: 'show', projectId: 'gala', name: 'Show', start: day(20), end: day(21), venueId: null, notes: '' }),
    m('quote.save', { id: 'v1', projectId: 'gala', lines: [line()], discountPct: 0, notes: '' }),
    m('quote.sent', { id: 'v1', on: today })
  )
  const quote = async (id: string): Promise<Quote> =>
    (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes.filter((c: { entity: string; id: string }) => c.entity === 'quote' && c.id === id).at(-1).data
  const accept = (token: string, form: Record<string, string>) =>
    app.inject({ method: 'POST', url: `/q/${token}`, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams(form).toString() })
  return { app, quote, accept }
}

describe("a quote's own link for the client (ADR 0121)", () => {
  it('has a key from the start, and shows nothing and takes nothing while the office has it off', async () => {
    const { app, quote, accept } = await sent()
    const token = (await quote('v1')).acceptToken!
    expect(token).toMatch(/^[A-Za-z0-9_-]{24}$/)
    const page = await app.inject({ url: `/q/${token}` })
    expect(page.statusCode).toBe(404)
    expect(page.body).toContain("Quotes can't be accepted online just now")
    expect(page.body).not.toContain('Autumn Gala')
    expect((await app.inject({ url: `/q/${token}/pdf` })).statusCode).toBe(404)
    expect((await accept(token, { name: 'Aoife Byrne', agree: 'yes' })).statusCode).toBe(404)
    expect(await quote('v1')).toMatchObject({ status: 'sent' })
    // A key that isn't one says nothing of whether the switch is on.
    expect((await app.inject({ url: '/q/not-a-real-key-at-all-here' })).body).toContain("This link doesn't open a quote")
  })

  it('once on, shows the quote and takes a name and a tick, once, into the history', async () => {
    const { app, quote, accept } = await sent()
    await ok(app, m('quoting.online', { on: true }))
    const token = (await quote('v1')).acceptToken!
    const page = await app.inject({ url: `/q/${token}` })
    expect(page.statusCode).toBe(200)
    expect(page.headers['cache-control']).toBe('no-store')
    expect(page.body).toContain('Autumn Gala')
    expect(page.body).toContain('Accept the quote')
    // Its terms are named only when there are some to read (audit of 22 December 2026, finding 9).
    expect(page.body).toContain('including VAT, for Brightwater Events.</span>')
    expect(page.body).not.toContain('its terms')
    await ok(app, m('quoting.update', { nextNumber: null, terms: 'Payment within 30 days.', bank: '' }))
    const withTerms = (await app.inject({ url: `/q/${token}` })).body
    expect(withTerms).toContain('including VAT, and its terms, for Brightwater Events.</span>')
    expect(withTerms).toContain('Payment within 30 days.')
    await ok(app, m('quoting.update', { nextNumber: null, terms: '', bank: '' }))
    expect((await app.inject({ url: `/q/${token}/pdf` })).headers['content-type']).toBe('application/pdf')

    // Said under the field, with what was typed kept.
    const noName = await accept(token, { name: ' x ', agree: 'yes' })
    expect(noName.statusCode).toBe(422)
    expect(noName.body).toContain('Type your full name')
    // Their own reference is theirs to give or not (user flows of 24 November 2026, gap 13), and kept when the page comes back.
    expect(page.body).toContain('Your PO number or reference <small>(optional)</small>')
    const noTick = await accept(token, { name: 'Aoife Byrne', ref: 'PO 4471' })
    expect(noTick.statusCode).toBe(422)
    expect(noTick.body).toContain('Tick the box')
    expect(noTick.body).toContain('value="Aoife Byrne"')
    expect(noTick.body).toContain('value="PO 4471"')
    expect(await quote('v1')).toMatchObject({ status: 'sent' })

    const yes = await accept(token, { name: '  Aoife   Byrne ', agree: 'yes', ref: '  PO   4471 ' })
    expect(yes.statusCode).toBe(303)
    expect(await quote('v1')).toMatchObject({ status: 'accepted', answeredOn: today, acceptedOnline: { name: 'Aoife Byrne', ref: 'PO 4471' } })
    const after = await app.inject({ url: `/q/${token}` })
    expect(after.body).toContain('Accepted by Aoife Byrne')
    expect(after.body).toContain(', your reference PO 4471. Thank you')
    expect(after.body).not.toContain('Accept the quote</button>')
    // A second press is a yes, and changes nothing.
    expect((await accept(token, { name: 'Someone Else', agree: 'yes' })).statusCode).toBe(303)
    expect((await quote('v1')).acceptedOnline).toMatchObject({ name: 'Aoife Byrne' })

    const history: HistoryPage = (await app.inject({ url: '/api/history?limit=10' })).json()
    expect(history.entries.map((e) => e.what)).toContain('Aoife Byrne accepted version 1 of the quote for Autumn Gala online, for the client')
    expect(history.entries.filter((e) => e.command === 'quote.acceptedOnline')).toHaveLength(1)

    // The office taking the answer back takes the name with it, and the link asks again.
    await ok(app, m('quote.answer', { id: 'v1', answer: 'none', on: today }))
    expect((await quote('v1')).acceptedOnline).toBeUndefined()
    expect((await app.inject({ url: `/q/${token}` })).body).toContain('Accept the quote')
  })

  it('takes a request for changes, in the client\'s words, onto the version and the history; still open to accept (user flows of 14 December 2026)', async () => {
    const { app, quote } = await sent()
    await ok(app, m('quoting.online', { on: true }))
    const token = (await quote('v1')).acceptToken!
    const ask = (form: Record<string, string>) =>
      app.inject({ method: 'POST', url: `/q/${token}/changes`, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams(form).toString() })
    const page = await app.inject({ url: `/q/${token}` })
    expect(page.body).toContain('Ask for changes</summary>')
    expect(page.body).toContain('ask for changes below')

    const noNote = await ask({ name: 'Aoife Byrne', note: ' ' })
    expect(noNote.statusCode).toBe(422)
    expect(noNote.body).toContain('Say what you would like changed.')
    expect(noNote.body).toContain('<details class="changes" open>')
    const noName = await ask({ name: '', note: 'Two more wedges please' })
    expect(noName.statusCode).toBe(422)
    expect(noName.body).toContain('Type your name')
    expect(noName.body).toContain('Two more wedges please</textarea>')

    const asked = await ask({ name: ' Aoife  Byrne ', note: 'Two more wedges please,\nand a start at 9.' })
    expect(asked.statusCode).toBe(303)
    expect(await quote('v1')).toMatchObject({ status: 'sent', changesAsked: { name: 'Aoife Byrne', note: 'Two more wedges please,\nand a start at 9.' } })
    const after = await app.inject({ url: `/q/${token}` })
    expect(after.body).toContain("Aoife Byrne asked for changes on")
    expect(after.body).toContain('Two more wedges please,\nand a start at 9.')
    expect(after.body).toContain('Accept the quote</button>')
    expect(after.body).toContain('Ask for more changes</summary>')
    const history: HistoryPage = (await app.inject({ url: '/api/history?limit=10' })).json()
    expect(history.entries.map((e) => e.what)).toContain('Aoife Byrne asked for changes to version 1 of the quote for Autumn Gala on their link: “Two more wedges please, and a start at 9.”')

    // Asked again, the first is kept (audit of 1 January 2027, finding 31; ADR 0375): the page offers more changes, and a second
    // request took the place of the first on the quote, the To do line and their own page, with only their name in the history.
    expect((await ask({ name: 'Cathal Byrne', note: 'And can the get-in move to 7am?' })).statusCode).toBe(303)
    const twice = await quote('v1')
    expect(twice.changesAsked).toMatchObject({ name: 'Cathal Byrne', note: 'And can the get-in move to 7am?', earlier: [{ name: 'Aoife Byrne', note: 'Two more wedges please,\nand a start at 9.' }] })
    expect(changeAsks(twice).map((a) => a.name)).toEqual(['Aoife Byrne', 'Cathal Byrne'])
    const both = (await app.inject({ url: `/q/${token}` })).body
    expect(both).toContain('Changes were asked for 2 times.')
    expect(both.indexOf('Two more wedges please')).toBeGreaterThan(-1)
    expect(both.indexOf('Two more wedges please')).toBeLessThan(both.indexOf('And can the get-in move to 7am?'))
    expect(both).toContain("It's added to what you've asked already.")
    const again: HistoryPage = (await app.inject({ url: '/api/history?limit=10' })).json()
    expect(again.entries.map((e) => e.what)).toEqual(
      expect.arrayContaining([
        'Cathal Byrne asked for changes to version 1 of the quote for Autumn Gala on their link: “And can the get-in move to 7am?”',
        'Aoife Byrne asked for changes to version 1 of the quote for Autumn Gala on their link: “Two more wedges please, and a start at 9.”',
      ]),
    )

    // A new version sent answers it: the old link points to the new one and takes nothing more.
    await ok(app, m('quote.save', { id: 'v2', projectId: 'gala', lines: [line({ qty: 10 })], discountPct: 0, notes: '' }), m('quote.sent', { id: 'v2', on: today }))
    expect((await quote('v2')).changesAsked).toBeUndefined()
    expect((await ask({ name: 'Aoife Byrne', note: 'And another thing' })).statusCode).toBe(409)
  })

  it('keeps so many requests for changes on one version, and says so rather than drop one (ADR 0375)', async () => {
    const { app, quote } = await sent()
    await ok(app, m('quoting.online', { on: true }))
    const token = (await quote('v1')).acceptToken!
    const ask = (note: string) =>
      app.inject({ method: 'POST', url: `/q/${token}/changes`, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams({ name: 'Aoife Byrne', note }).toString() })
    for (let i = 1; i <= MOST_CHANGE_ASKS; i++) expect((await ask(`Change number ${i}`)).statusCode, `request ${i}`).toBe(303)
    expect(changeAsks(await quote('v1')).map((a) => a.note)).toEqual(Array.from({ length: MOST_CHANGE_ASKS }, (_, i) => `Change number ${i + 1}`))
    const over = await ask('One more')
    expect(over.statusCode).toBe(422)
    expect(over.body.replace(/&#39;/g, "'")).toContain("That's more requests than this page keeps on one quote. Ring or email us with this one, so it isn't lost.")
    // Read out with the field: its hint and the refusal, in one attribute.
    expect(over.body).toContain('required aria-invalid="true" aria-describedby="ask-note-hint ask-note-error" autofocus>One more</textarea>')
    expect(over.body).toContain('One more</textarea>')
    expect(changeAsks(await quote('v1'))).toHaveLength(MOST_CHANGE_ASKS)
  })

  it('shows an LED screen as one line that comes to its kit, with its panels and pixels and what makes it (ADR 0207)', async () => {
    const { app, quote } = await sent()
    const screen = line({ id: 'screen', what: 'LED screen 5 × 3 m, hung', group: 'LED screen', qty: 1, unitCents: 0, includes: '10 panels wide by 6 high · 1,280 × 768 pixels', screen: { panel: 'absen', cols: 10, rows: 6, stands: 'hung' } })
    const kit = [line({ what: 'Absen NT 3.9', group: 'LED screen', qty: 60, unitCents: 2000, under: 'screen' }), line({ what: 'Absen fly bar', group: 'LED screen', qty: 10, unitCents: 500, under: 'screen' })]
    await ok(app, m('quoting.online', { on: true }), m('quote.save', { id: 'v2', projectId: 'gala', lines: [screen, ...kit], discountPct: 0, notes: '' }), m('quote.shows', { id: 'v2', shows: 'lines' }), m('quote.sent', { id: 'v2', on: today }))
    const page = (await app.inject({ url: `/q/${(await quote('v2')).acceptToken!}` })).body
    // Sixty panels and ten bars for two days, on the screen's own line, which says its kit is what it comes to.
    expect(page).toContain(
      'LED screen 5 × 3 m, hung<small>10 panels wide by 6 high · 1,280 × 768 pixels</small><small class="line-sum">Its kit, below · VAT\u00a023%</small></td><td class="n">€2,500.00</td>'
    )
    // Its kit under it, each with how many, for how long and what it comes to, as the printed quote has them (audit of 1 January 2027).
    expect(page).toContain('<tr class="under"><td>Absen NT 3.9<small class="line-sum">60 × 2 days</small></td><td class="n">€2,400.00</td></tr>')
    expect(page).toContain('<tr class="under last"><td>Absen fly bar<small class="line-sum">10 × 2 days</small></td><td class="n">€100.00</td></tr>')
    expect(page).not.toContain('€20.00')
  })

  it('shows each line as the printed quote does for what the office chose: how many, for how long and the VAT, and its price each only when asked (ADR 0295; audit of 1 January 2027)', async () => {
    const { app, quote } = await sent()
    const rack = line({ id: 'rack', what: 'Wireless rack', qty: 1, unitCents: 20000, packageId: 'p1', includes: 'Four channels, racked' })
    const lines = [
      line({ what: 'Shure SM58', qty: 10, unitCents: 1500, discountPct: 10 }),
      line({ what: 'Delivery', qty: 1, days: 1, per: 'once', unitCents: 15000, vat: '13.5' }),
      line({ what: 'Gaffer tape', qty: 3, unitCents: 0, included: true }),
      rack,
      line({ what: 'Shure ULX-D', qty: 4, unitCents: 0, under: 'rack' }),
    ]
    // What the client sees is chosen on the draft and stays as it went (ADR 0295), so each choice is its own version, sent.
    const shown = async (id: string, shows: 'lines' | 'prices') => {
      await ok(app, m('quote.save', { id, projectId: 'gala', lines, discountPct: 0, notes: '' }), m('quote.shows', { id, shows }), m('quote.sent', { id, on: today }))
      return (await app.inject({ url: `/q/${(await quote(id)).acceptToken!}` })).body
    }
    await ok(app, m('quoting.online', { on: true }))
    const plain = await shown('v2', 'lines')
    expect(plain).toContain('<th scope="col">What</th><th scope="col" class="n">Amount</th>')
    expect(plain).toContain('Shure SM58<small class="line-sum">10 × 2 days, less 10% · VAT\u00a023%</small></td><td class="n">€270.00<small>10% off, −€30.00</small></td>')
    expect(plain).toContain('Delivery<small class="line-sum">Once · VAT\u00a013.5%</small></td><td class="n">€150.00</td>')
    expect(plain).toContain('Gaffer tape<small class="line-sum">3, no charge · VAT\u00a023%</small></td><td class="n">No charge</td>')
    // A package at its own price names what is in it in a sentence, as before.
    expect(plain).toContain('Wireless rack<small>With 4 × Shure ULX-D</small><small class="line-sum">1 × 2 days · VAT\u00a023%</small></td><td class="n">€400.00</td>')
    // No price each anywhere: the amounts say what each comes to.
    expect(plain).not.toContain('€15.00')
    expect(plain).not.toContain('€200.00')
    const priced = await shown('v3', 'prices')
    expect(priced).toContain('Shure SM58<small class="line-sum">10 × €15.00 a day × 2 days, less 10% · VAT\u00a023%</small></td><td class="n">€270.00<small>10% off, −€30.00</small></td>')
    expect(priced).toContain('Delivery<small class="line-sum">€150.00 once · VAT\u00a013.5%</small></td><td class="n">€150.00</td>')
    expect(priced).toContain('Wireless rack<small>With 4 × Shure ULX-D</small><small class="line-sum">1 × €200.00 a day × 2 days · VAT\u00a023%</small></td><td class="n">€400.00</td>')
  })

  it("shows each group's total alone when the office chose that for the client (ADR 0295)", async () => {
    const { app, quote } = await sent()
    const lines = [line({ what: 'Shure SM58', group: 'Audio', qty: 10, unitCents: 1500 }), line({ what: 'Yamaha DM3', group: 'Audio', qty: 1, unitCents: 12000 }), line({ what: 'LED Tech', group: 'Crew', kind: 'crew', qty: 1, unitCents: 35000 })]
    await ok(app, m('quoting.online', { on: true }), m('quote.save', { id: 'v2', projectId: 'gala', lines, discountPct: 0, notes: '' }), m('quote.sent', { id: 'v2', on: today }))
    expect((await quote('v2')).clientShows).toBe('totals')
    const page = (await app.inject({ url: `/q/${(await quote('v2')).acceptToken!}` })).body
    expect(page).not.toContain('Shure SM58')
    expect(page).not.toContain('Yamaha DM3')
    expect(page).toContain('<th scope="row">Audio</th><td class="n">€540.00</td>')
    expect(page).toContain('<th scope="row">Crew</th><td class="n">€700.00</td>')
  })

  it('takes nothing on a version replaced by a newer one, or whose prices have stopped holding', async () => {
    const { app, quote, accept } = await sent()
    await ok(app, m('quoting.online', { on: true }))
    const old = (await quote('v1')).acceptToken!
    await ok(app, m('quote.save', { id: 'v2', projectId: 'gala', lines: [line({ qty: 10 })], discountPct: 0, notes: '' }), m('quote.sent', { id: 'v2', on: today }))
    const page = await app.inject({ url: `/q/${old}` })
    expect(page.body).toContain("This quote has been updated")
    expect((await accept(old, { name: 'Aoife Byrne', agree: 'yes' })).statusCode).toBe(409)
    expect(await quote('v1')).toMatchObject({ status: 'sent' })

    // Version 2, sent 40 days ago with 30 days' hold, has run out.
    await ok(app, m('quote.save', { id: 'v3', projectId: 'gala', lines: [line({ qty: 12 })], discountPct: 0, notes: '' }), m('quote.sent', { id: 'v3', on: day(-40) }))
    const lapsed = (await quote('v3')).acceptToken!
    expect((await app.inject({ url: `/q/${lapsed}` })).body).toContain('The prices on this quote held until')
    expect((await accept(lapsed, { name: 'Aoife Byrne', agree: 'yes' })).statusCode).toBe(409)
  })

  it('stays for the days and venue it went with when the job moves after, to read and to accept, and the next version goes for the new ones (ADR 0307)', async () => {
    const { app, quote, accept } = await sent()
    await ok(app, m('quoting.online', { on: true }), m('venue.upsert', { id: 'hall', name: 'Harbour Hall', address: '', notes: '' }))
    const [went, grown] = [spanLabel({ start: day(20), end: day(21) }), spanLabel({ start: day(20), end: day(24) })]
    const old = (await quote('v1')).acceptToken!
    await ok(app, m('phase.update', { id: 'show', start: day(20), end: day(24) }), m('project.update', { id: 'gala', name: 'Winter Gala', venueId: 'hall' }))
    const page = (await app.inject({ url: `/q/${old}` })).body
    expect(page).toContain(`<dd>${went}</dd>`)
    for (const since of [grown, 'Harbour Hall', 'Winter Gala']) expect(page).not.toContain(since)
    expect((await accept(old, { name: 'Aoife Byrne', agree: 'yes' })).statusCode).toBe(303)
    expect((await app.inject({ url: `/q/${old}` })).body).toContain(`<dd>${went}</dd>`)

    // The office says that version stands: who by isn't known with sign-in off, but when is, and it's taken back the same way.
    const now = jobMark(quotedJob({ name: 'Winter Gala', phases: [{ id: 'show', start: day(20), end: day(24) }], venue: { id: 'hall', name: 'Harbour Hall', address: '' }, client: { id: 'bw', name: 'Brightwater Events', contacts: [] } }))
    await ok(app, m('quote.stands', { id: 'v1', for: now }))
    expect((await quote('v1')).stands).toEqual({ for: now, at: expect.any(String), by: null })
    await ok(app, m('quote.stands', { id: 'v1', for: null }))
    expect((await quote('v1')).stands).toBeUndefined()

    // Amended: the draft is held to the days its lines came with until they're the job's, and goes to the client for the job as it is.
    await ok(app, m('quote.save', { id: 'v2', projectId: 'gala', lines: [line({ id: 'l2' })], discountPct: 0, notes: '' }))
    expect((await quote('v2')).forJob!.phases).toEqual([{ id: 'show', start: day(20), end: day(21) }])
    const early = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations: [m('quote.stands', { id: 'v2', for: now })] } })
    expect(early.json().results[0]).toMatchObject({ status: 'rejected', reason: { code: 'conflict' } })
    await ok(app, m('quote.save', { id: 'v2', projectId: 'gala', lines: [line({ id: 'l2', days: 5 })], discountPct: 0, notes: '' }), m('quote.sent', { id: 'v2', on: today }))
    const next = (await app.inject({ url: `/q/${(await quote('v2')).acceptToken!}` })).body
    for (const words of ['Winter Gala', `${grown} · Harbour Hall`]) expect(next).toContain(words)
  })

  it('takes nothing once its job is cancelled or lost, and says the job isn’t going ahead; back on, it takes a yes again (user flows of 24 November 2026, gap 3)', async () => {
    const { app, quote, accept } = await sent()
    await ok(app, m('quoting.online', { on: true }))
    const token = (await quote('v1')).acceptToken!
    for (const status of ['cancelled', 'lost'] as const) {
      await ok(app, m('project.update', { id: 'gala', status }))
      const page = await app.inject({ url: `/q/${token}` })
      expect(page.body).toContain("This job isn't going ahead. Get in touch if that's changed.")
      expect(page.body).not.toContain('Accept the quote')
      expect((await accept(token, { name: 'Aoife Byrne', agree: 'yes' })).statusCode).toBe(409)
      expect(await quote('v1')).toMatchObject({ status: 'sent' })
    }
    await ok(app, m('project.update', { id: 'gala', status: 'quoted' }))
    expect((await app.inject({ url: `/q/${token}` })).body).toContain('Accept the quote')
    expect((await accept(token, { name: 'Aoife Byrne', agree: 'yes' })).statusCode).toBe(303)
    expect(await quote('v1')).toMatchObject({ status: 'accepted' })
  })

  it("shows nothing of a version not yet sent, an amendment being drafted say, and takes nothing on it (ADR 0186)", async () => {
    const { app, quote, accept } = await sent()
    await ok(app, m('quoting.online', { on: true }), m('quote.save', { id: 'v2', projectId: 'gala', lines: [line({ what: 'L-Acoustics K2', qty: 10 })], discountPct: 0, notes: 'Secret note' }))
    const draft = (await quote('v2')).acceptToken!
    const page = await app.inject({ url: `/q/${draft}` })
    expect(page.body).toContain("This quote hasn't been sent yet")
    expect(page.body).not.toContain('L-Acoustics K2')
    expect(page.body).not.toContain('Secret note')
    expect(page.body).not.toContain('Accept the quote')
    expect((await app.inject({ url: `/q/${draft}/pdf` })).statusCode).toBe(404)
    expect((await accept(draft, { name: 'Aoife Byrne', agree: 'yes' })).statusCode).toBe(409)
    // The version with the client is still the one its link accepts.
    expect((await app.inject({ url: `/q/${(await quote('v1')).acceptToken!}` })).body).toContain('Accept the quote')
  })
})
