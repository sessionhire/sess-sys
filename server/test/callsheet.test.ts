import { newId, type CommandInput, type CommandName, type HistoryPage, type Mutation, type MutationResult } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { pgliteDb, type Db } from '../src/db.ts'
import { dirStore, type BackupStore } from '../src/backup/store.ts'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { asRead } from '../src/reading.ts'
import { readingFor, readsAttachmentOf } from '@sh/shared'

/**
 * Call sheets on a person's private link (ADR 0021): only for a call
 * they've accepted or are booked on, with what their part lets them see.
 */

let cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn()
  cleanup = []
})

async function server(options: { documentStore?: BackupStore } = {}) {
  const db = await pgliteDb()
  const app = await buildApp({ db, ...options })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  return { app, db }
}

function m<N extends CommandName>(name: N, args: CommandInput<N>): Mutation {
  return { id: newId(), name, args, createdAt: new Date().toISOString() } as Mutation
}

async function send(app: FastifyInstance, ...mutations: Mutation[]): Promise<MutationResult[]> {
  const res = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations } })
  const results: MutationResult[] = res.json().results
  return results
}

async function ok(app: FastifyInstance, ...mutations: Mutation[]) {
  for (const r of await send(app, ...mutations)) expect(r).toMatchObject({ status: 'applied' })
}

const person = (id: string, name: string, phone: string | null, kind: 'staff' | 'freelancer' = 'freelancer') =>
  m('person.upsert', { id, name, kind, email: `${id}@example.com`, phone, skills: [], dayRateCents: 30000, notes: '' })

const call = (id: string, role: string, needed: number, callTime: string, details = '') =>
  m('call.create', {
    id,
    projectId: 'harbour',
    phaseId: 'show',
    project: 'Harbour Lights Festival',
    phase: 'Show',
    venue: 'Riverside Park, Limerick',
    role,
    start: '2031-06-06',
    end: '2031-06-07',
    callTime,
    needed,
    dayRateCents: 32000,
    details,
    replyBy: null,
  })

const booked = (offerId: string, callId: string, personId: string) => [
  m('offer.send', { id: offerId, callId, personId, override: false }),
  m('offer.respond', { id: offerId, answer: 'accept', days: null, note: '' }),
  m('offer.confirm', { id: offerId }),
]

/** A festival's show days: a contact on the day, two booked, one accepted, one only offered, and some kit. Confirmed, unless the client hasn't said yes yet. */
async function festival(status: 'confirmed' | 'quoted' = 'confirmed', options: { documentStore?: BackupStore } = {}) {
  const { app, db } = await server(options)
  await ok(
    app,
    m('client.upsert', { id: 'shannon', name: 'Shannonside Festivals', contacts: [{ name: 'Niamh Walsh', role: 'Producer', email: null, phone: '+44 7700 900200' }], notes: '' }),
    m('venue.upsert', { id: 'riverside', name: 'Riverside Park', address: 'Riverside Park\nLimerick', notes: 'Load in from the north gate. Park in the crew car park.' }),
    m('project.create', { id: 'harbour', name: 'Harbour Lights Festival', clientId: 'shannon', venueId: 'riverside', status, notes: 'Two stages; the main stage is ours.' }),
    m('phase.add', { id: 'show', projectId: 'harbour', name: 'Show', start: '2031-06-06', end: '2031-06-07', venueId: null, notes: '12:00 Crew call\n17:30 Doors\n23:00 Curfew' }),
    person('aoife', 'Aoife Brennan', '+44 7700 900101', 'staff'),
    person('dara', 'Dara Quinn', '+44 7700 900102'),
    person('eimear', 'Eimear Nolan', '+44 7700 900103'),
    person('fionn', 'Fionn Gallagher', '+44 7700 900104'),
    person('tadhg', 'Tadhg Brady', '+44 7700 900105'),
    call('sound', 'Sound No.1', 1, '10:00', 'Food on site. Blacks, please.'),
    call('hands', 'Stagehand', 2, '12:00'),
    call('lx', 'LX op', 1, '12:00'),
    ...booked('o1', 'sound', 'dara'),
    ...booked('o2', 'hands', 'tadhg'),
    m('offer.send', { id: 'o3', callId: 'hands', personId: 'eimear', override: false }),
    m('offer.respond', { id: 'o3', answer: 'accept', days: null, note: '' }),
    m('offer.send', { id: 'o4', callId: 'lx', personId: 'fionn', override: false }),
    m('model.create', { id: 'y10p', name: 'd&b Y10P', department: 'audio', category: 'Speakers', tracking: 'bulk', isCase: false, valueCents: 0, notes: '' }),
    m('kit.add', { id: 'k1', projectId: 'harbour', phaseId: null, modelId: 'y10p', qty: 12, subhireQty: 4, supplier: 'Lumen Hire', notes: '' }),
    m('phase.update', { id: 'show', contactId: 'aoife' })
  )
  const token = async (id: string) => (await db.query<{ t: string }>('SELECT link_token AS t FROM people WHERE id = $1', [id])).rows[0]!.t
  return { app, db, token }
}

const page = async (app: FastifyInstance, url: string) => {
  const res = await app.inject({ url })
  return { status: res.statusCode, html: res.body }
}

describe('a call sheet on a private link', () => {
  it('shows a booked freelancer the job, where, who to ring and who else is on, and nobody else\'s number', async () => {
    const { app, token } = await festival()
    const dara = await token('dara')
    // Linked from the booking on their page.
    expect((await page(app, `/f/${dara}`)).html).toContain(`/f/${dara}/sheet/sound`)

    const { status, html } = await page(app, `/f/${dara}/sheet/sound`)
    expect(status).toBe(200)
    for (const text of [
      'Harbour Lights Festival',
      'Sat 7 Jun',
      'For Shannonside Festivals',
      '<b>Riverside Park</b><br>Limerick',
      'Load in from the north gate. Park in the crew car park.',
      '12:00 Crew call<br>17:30 Doors<br>23:00 Curfew',
      'Two stages; the main stage is ours.',
      'Ring <b>Aoife Brennan</b> on <a href="tel:+447700900101">+44 7700 900101</a>',
      '<b>Sound No.1</b>, call <b>10:00</b>',
      // The call's department (ADR 0046), which its role suggests.
      ', Audio',
      'Food on site. Blacks, please.',
      'Dara Quinn (you)',
      'Tadhg Brady',
    ])
      expect(html).toContain(text)
    // Not who's only offered or yet to be confirmed, nor anyone's number but the contact's, nor rates or kit.
    for (const text of ['Fionn', 'Eimear', '900102', '900104', '900105', '900200', 'Niamh', '€', '320', 'Y10P'])
      expect(html).not.toContain(text)
  })

  it('shows the contact on the day everyone booked with their numbers, and the kit', async () => {
    const { app, token } = await festival()
    // Aoife isn't on a call, so she's booked on one to have the sheet on her link.
    await ok(app, call('chief', 'Crew chief', 1, '09:00'), ...booked('o5', 'chief', 'aoife'))
    const { status, html } = await page(app, `/f/${await token('aoife')}/sheet/chief`)
    expect(status).toBe(200)
    expect(html).toContain("You're the contact on the day")
    expect(html).toContain('Tadhg Brady · <a href="tel:+447700900105">+44 7700 900105</a>')
    expect(html).toContain('Eimear Nolan <small>to confirm</small> · <a href="tel:+447700900103">')
    expect(html).toContain('12 × d&amp;b Y10P <small>8 ours, 4 from Lumen Hire</small>')
    // Still not who's only been offered, or the client's own contacts.
    expect(html).not.toContain('Fionn')
    expect(html).not.toContain('Niamh')
  })

  it('is only for the person\'s own calls they\'ve said yes to, while they go ahead', async () => {
    const { app, token } = await festival()
    const [eimear, fionn, dara] = [await token('eimear'), await token('fionn'), await token('dara')]
    // Accepted, not yet confirmed: theirs to see, marked as such.
    const accepted = await page(app, `/f/${eimear}/sheet/hands`)
    expect(accepted.status).toBe(200)
    expect(accepted.html).toContain('(the office will confirm)')
    // Only offered, or someone else's call.
    expect((await page(app, `/f/${fionn}/sheet/lx`)).status).toBe(404)
    expect((await page(app, `/f/${dara}/sheet/hands`)).status).toBe(404)
    expect((await page(app, `/f/${dara}/sheet/nothing`)).html).toContain("There's no call sheet here for you")
    // A cancelled call, and a link that no longer works.
    await ok(app, m('call.cancel', { id: 'sound' }))
    expect((await page(app, `/f/${dara}/sheet/sound`)).status).toBe(404)
    expect((await page(app, `/f/not-a-real-token-at-all/sheet/sound`)).status).toBe(404)
  })

  it("says to hold the day on the page and the sheet until the client says yes, and never Booked", async () => {
    // Proves: finding 6 of the audit of 12 November 2026 (ADR 0150). HOLD is short for "hold the day". On a job the client hasn't
    // said yes to, the pill of someone the office has picked reads "Hold the day" where it read "Booked", every card and the
    // call sheet say what that means in the same words, and nothing a person reads says the job is "on hold".
    const { app, token } = await festival('quoted')
    const [dara, eimear, fionn] = [await token('dara'), await token('eimear'), await token('fionn')]
    const read = async (url: string) => (await page(app, url)).html.replace(/&#39;/g, "'")
    const card = (html: string, offerId: string) => {
      const from = html.indexOf(`id="o-${offerId}"`)
      expect(from).toBeGreaterThan(-1)
      return html.slice(from, html.indexOf('</article>', from))
    }

    // Dara, picked by the office for both days: the pill is the ask, and the line under it says what it means.
    const daras = card(await read(`/f/${dara}`), 'o1')
    expect(daras).toContain('<span class="tag hold">Hold the day</span>')
    expect(daras).toContain(`<p class="hold-line">The client hasn't said yes yet, so please keep your days free. Nothing is booked until they do.</p>`)
    expect(daras).not.toMatch(/>Booked</)
    // Eimear said yes and waits on the office: her pill is as it was, with the same line.
    const eimears = card(await read(`/f/${eimear}`), 'o3')
    expect(eimears).toContain('<span class="tag accepted">Accepted, the office will confirm</span>')
    expect(eimears).toContain(`<p class="hold-line">Hold the day: the client hasn't said yes yet, so please keep your days free. Nothing is booked until they do.</p>`)
    // Fionn hasn't answered: what a yes agrees to, before he gives it.
    const fionns = card(await read(`/f/${fionn}`), 'o4')
    expect(fionns).toContain('<span class="tag offered">Waiting on you</span>')
    expect(fionns).toContain(`<p class="hold-line">Hold the day: the client hasn't said yes yet. A yes from you means you'll keep your days free; nothing is booked until the client says yes.</p>`)

    // The call sheet opens with it, under the days.
    const sheet = await read(`/f/${dara}/sheet/sound`)
    expect(sheet).toContain(`<p class="hold-line">Hold the day: the client hasn't said yes yet, so please keep your days free. Nothing is booked until they do.</p>`)
    for (const html of [daras, eimears, fionns, sheet]) expect(html).not.toMatch(/on hold/i)

    // The client says yes: Booked, as on any job, and the line is gone from the page and the sheet.
    await ok(app, m('project.update', { id: 'harbour', status: 'confirmed' }))
    const after = card(await read(`/f/${dara}`), 'o1')
    expect(after).toContain('<span class="tag confirmed">Booked</span>')
    expect(after).not.toContain('<p class="hold-line">')
    expect(await read(`/f/${dara}/sheet/sound`)).not.toContain('<p class="hold-line">')
    expect(card(await read(`/f/${fionn}`), 'o4')).not.toContain('<p class="hold-line">')
  })

  it('says when a van leaves and is back on the sheet, and lists a drive on its driver\'s own page, on a call or not', async () => {
    const { app, token } = await festival()
    // Grace drives and is on no call: a van and a driver, as a delivery or an errand is.
    await ok(
      app,
      person('grace', 'Grace Daly', '+44 7700 900106'),
      m('venue.pin', { id: 'riverside', pin: { lat: 52.6638, lng: -8.6267 } }),
      m('vehicle.save', { id: 'van', name: 'Big Van', registration: '221-D-12345', kind: 'van', seats: 3, payloadKg: 1200, notes: '', checks: {} }),
      m('vehicleBooking.add', { id: 'b1', vehicleId: 'van', projectId: 'harbour', phaseId: 'show', start: '2031-06-06', end: '2031-06-07', driverId: 'grace', notes: '', override: false, leaveAt: '23:30' })
    )
    // Due for the crew's earliest call, 10:00, with the drive from the map; back the drive after 23:30, so after midnight.
    const sheet = (await page(app, `/f/${await token('dara')}/sheet/sound`)).html
    expect(sheet).toMatch(/<li>Big Van \(221-D-12345\): Grace Daly driving, leaves the warehouse about 0\d:\d\d, back about 0\d:\d\d Sun 8 Jun<\/li>/)

    const graces = (await page(app, `/f/${await token('grace')}`)).html
    expect(graces).toMatch(/<ul class="drives" aria-label="Driving"><li><b>Driving Big Van \(221-D-12345\)<\/b><span class="line">Harbour Lights Festival\u00a0· Fri 6 Jun 2031 to Sat 7 Jun 2031\u00a0· leaves the warehouse about 0\d:\d\d, back about 0\d:\d\d Sun 8 Jun<\/span><\/li><\/ul>/)
    expect(graces).not.toContain('No upcoming bookings.')
    // Nobody else's page lists it, and a job that isn't going ahead drops it.
    expect((await page(app, `/f/${await token('dara')}`)).html).not.toContain('class="drives"')
    await ok(app, m('project.update', { id: 'harbour', status: 'cancelled' }))
    expect((await page(app, `/f/${await token('grace')}`)).html).not.toContain('class="drives"')
  })

  it('has a contact on the day only from the people in the app, and says so in the history', async () => {
    const { app } = await festival()
    const [refused] = await send(app, m('phase.update', { id: 'show', contactId: 'nobody' }))
    expect(refused).toMatchObject({ status: 'rejected', reason: { message: "That person isn't in the app any more." } })
    await ok(app, m('phase.update', { id: 'show', contactId: null }))
    const history: HistoryPage = (await app.inject({ url: '/api/history' })).json()
    expect(history.entries.slice(0, 3).map((e) => [e.what, e.outcome])).toEqual([
      ['Changed Show on Harbour Lights Festival: no contact on the day', 'done'],
      ['Changed Show on Harbour Lights Festival: the contact on the day to someone', 'turned-down'],
      ['Changed Show on Harbour Lights Festival: the contact on the day to Aoife Brennan', 'done'],
    ])
  })
})

describe('documents for the crew on the call sheet (ADR 0196)', () => {
  const PDF = Buffer.from('%PDF-1.4\n% Made up for a test: not a real stage plot.\n')

  async function withDocuments() {
    const dir = mkdtempSync(join(tmpdir(), 'sh-sheet-docs-'))
    cleanup.push(async () => rmSync(dir, { recursive: true, force: true }))
    const f = await festival('confirmed', { documentStore: dirStore(dir) })
    const res = await f.app.inject({
      method: 'POST',
      url: `/api/attachments/plot/file?${new URLSearchParams({ client: 'office', owner: 'job', ownerId: 'harbour', kind: 'stage-plot', title: 'Main stage plot', link: '' })}`,
      headers: { 'content-type': 'application/octet-stream' },
      payload: PDF,
    })
    expect(res.statusCode).toBe(200)
    await ok(
      f.app,
      // The office's own, a venue's for the crew, a venue's kept for the office, and a client's.
      m('attachment.save', { id: 'budget', owner: 'job', ownerId: 'harbour', kind: 'other', title: 'Production budget', link: 'https://example.com/budget', crew: false }),
      m('attachment.save', { id: 'folder', owner: 'job', ownerId: 'harbour', kind: 'folder', title: 'Show folder', link: 'https://drive.google.com/drive/folders/made-up-harbour', crew: true }),
      m('attachment.save', { id: 'access', owner: 'venue', ownerId: 'riverside', kind: 'access', title: 'North gate access', link: 'https://example.com/access' }),
      m('attachment.save', { id: 'power', owner: 'venue', ownerId: 'riverside', kind: 'power', title: 'Generator hire terms', link: 'https://example.com/power', crew: false }),
      m('attachment.save', { id: 'contract', owner: 'client', ownerId: 'shannon', kind: 'contract', title: 'Festival contract', link: 'https://example.com/contract' })
    )
    return f
  }

  it("lists the job's and the venue's for the crew on everyone's sheet, and opens a file only through the sheet's own link", async () => {
    // Proves: the job's come first, then the venue's; one kept for the office and a client's are never on it; a file opens through the person's link while it's on their sheet, and not for someone only offered the job.
    const { app, token } = await withDocuments()
    const dara = await token('dara')
    const { html } = await page(app, `/f/${dara}/sheet/sound`)
    expect(html).toContain('<h2>Documents</h2>')
    expect(html).toContain(`/f/${dara}/sheet/sound/documents/plot"`)
    expect(html).toContain('href="https://example.com/access"')
    expect(html.indexOf('Main stage plot')).toBeLessThan(html.indexOf('North gate access'))
    expect(html).toContain("Stage plot · PDF")
    expect(html).toContain('from the venue')
    // A Google Drive folder opens in Drive, in a new tab, said as what it is.
    expect(html).toContain('href="https://drive.google.com/drive/folders/made-up-harbour" rel="noreferrer noopener" target="_blank">Show folder ›</a><small>Google Drive folder</small>')
    for (const text of ['Production budget', 'Generator hire terms', 'Festival contract']) expect(html).not.toContain(text)

    const file = await app.inject({ url: `/f/${dara}/sheet/sound/documents/plot` })
    expect(file.statusCode).toBe(200)
    expect(file.headers['content-type']).toBe('application/pdf')
    expect(file.rawPayload.equals(PDF)).toBe(true)
    // Not one kept for the office, by its id, nor through someone else's call, nor for someone only offered a call.
    expect((await app.inject({ url: `/f/${dara}/sheet/sound/documents/budget` })).statusCode).toBe(404)
    expect((await app.inject({ url: `/f/${dara}/sheet/hands/documents/plot` })).statusCode).toBe(404)
    expect((await app.inject({ url: `/f/${await token('fionn')}/sheet/lx/documents/plot` })).statusCode).toBe(404)
  })

  it('gives crew the latest rigging plot and its ArrayCalc file, as a download with its own ending, and how to open it (ADR 0342)', async () => {
    // Proves: an ArrayCalc file is taken by its name on a job's rigging plot and nowhere else; it goes out as it came, never as something a browser would run; one replaced is off the sheet and its file closed to crew; it can't become another kind; the history says whose it is.
    const { app, token } = await withDocuments()
    const dara = await token('dara')
    const bytes = Buffer.from('made up for a test, not how a real one starts')
    const put = (id: string, name: string, payload: Buffer, over: Record<string, string> = {}) =>
      app.inject({
        method: 'POST',
        url: `/api/attachments/${id}/file?${new URLSearchParams({ client: 'office', owner: 'job', ownerId: 'harbour', kind: 'rigging', title: 'Rigging plot', link: '', name, ...over })}`,
        headers: { 'content-type': 'application/octet-stream' },
        payload,
      })
    expect((await put('ac-old', 'a.dbev', bytes)).statusCode).toBe(200)
    expect((await put('ac', 'b.dbpr', bytes)).statusCode).toBe(200)
    expect((await put('pdf', 'plot.pdf', PDF)).statusCode).toBe(200)
    expect((await put('x', 'a.dbev', bytes, { kind: 'rider' })).statusCode).toBe(415)
    expect((await put('x', 'a.dbev', bytes, { owner: 'venue', ownerId: 'riverside' })).statusCode).toBe(415)
    expect((await put('x', 'a.exe', bytes)).statusCode).toBe(415)

    const { html } = await page(app, `/f/${dara}/sheet/sound`)
    expect(html).toContain('/sheet/sound/documents/ac"')
    expect(html).toContain('/sheet/sound/documents/pdf"')
    expect(html).not.toContain('/sheet/sound/documents/ac-old"')
    expect(html).toMatch(/Rigging plot · ArrayCalc file, 1 KB · added \w{3} \d{1,2} \w{3}, \d\d:\d\d/)
    expect(html.split('It opens in ArrayCalc Viewer')).toHaveLength(2)

    const file = await app.inject({ url: `/f/${dara}/sheet/sound/documents/ac` })
    expect(file.rawPayload.equals(bytes)).toBe(true)
    expect(file.headers['content-type']).toBe('application/octet-stream')
    expect(file.headers['content-disposition']).toMatch(/^attachment; filename="Harbour Lights Festival - Rigging plot\.dbpr"/)
    expect(file.headers['x-content-type-options']).toBe('nosniff')
    expect((await app.inject({ url: `/f/${dara}/sheet/sound/documents/ac-old` })).statusCode).toBe(404)

    const [changed] = await send(app, m('attachment.save', { id: 'ac', owner: 'job', ownerId: 'harbour', kind: 'rider', title: 'Rider', link: null, crew: true }))
    expect(changed).toMatchObject({ status: 'rejected' })
    // The one it replaced comes back once the newer is removed.
    await ok(app, m('attachment.remove', { id: 'ac' }))
    expect((await page(app, `/f/${dara}/sheet/sound`)).html).toContain('/sheet/sound/documents/ac-old"')
    const history: HistoryPage = (await app.inject({ url: '/api/history' })).json()
    expect(history.entries.map((e) => e.what)).toContain("Added Harbour Lights Festival's rigging plot, with its file (ArrayCalc file, 1 KB)")
  })

  it('takes one off the sheet, and closes its file, once the office keeps it for itself', async () => {
    const { app, token } = await withDocuments()
    const dara = await token('dara')
    await ok(app, m('attachment.save', { id: 'plot', owner: 'job', ownerId: 'harbour', kind: 'stage-plot', title: 'Main stage plot', link: null, crew: false }))
    expect((await page(app, `/f/${dara}/sheet/sound`)).html).not.toContain('Main stage plot')
    expect((await app.inject({ url: `/f/${dara}/sheet/sound/documents/plot` })).statusCode).toBe(404)
  })

  it('moves them with the job when two jobs are combined', async () => {
    const { app, token } = await withDocuments()
    await ok(
      app,
      m('project.create', { id: 'harbour-lx', name: 'Harbour Lights Festival LX', clientId: 'shannon', venueId: 'riverside', status: 'confirmed', notes: '' }),
      m('attachment.save', { id: 'rider', owner: 'job', ownerId: 'harbour-lx', kind: 'rider', title: 'Headliner rider', link: 'https://example.com/rider' }),
      m('project.merge', { id: 'harbour', from: ['harbour-lx'], name: 'Harbour Lights Festival' })
    )
    expect((await page(app, `/f/${await token('dara')}/sheet/sound`)).html).toContain('Headliner rider')
  })

  it('refuses a client\'s document for the crew', async () => {
    const { app } = await withDocuments()
    const [r] = await send(app, m('attachment.save', { id: 'po', owner: 'client', ownerId: 'shannon', kind: 'purchase-order', title: 'PO', link: 'https://example.com/po', crew: true }))
    expect(r).toMatchObject({ status: 'rejected' })
  })

  it('gives staff crew and freelancers only those for the crew, and the office every one', () => {
    for (const role of ['crew', 'freelancer'] as const) {
      const r = readingFor(role)
      expect(readsAttachmentOf(r, { owner: 'job', crew: true })).toBe(true)
      expect(readsAttachmentOf(r, { owner: 'venue', crew: false })).toBe(false)
      expect(readsAttachmentOf(r, { owner: 'client', crew: false })).toBe(false)
    }
    for (const role of ['office', 'director', 'head'] as const) expect(readsAttachmentOf(readingFor(role), { owner: 'job', crew: false })).toBe(true)
  })
})

describe('the venue in 3D for the crew (ADR 0330)', () => {
  const HALL = {
    format: 'letissier/venue', version: 1,
    venue: { id: 'a', name: 'Riverside', kind: 'plan', fileName: 'riverside-final.dwg', metresPerUnit: 0.001, origin: [20_000, 12_000], zUp: false, layers: [{ name: 'WALLS', use: 'walls', height: 4 }, { name: 'ALARMS', use: 'hidden', height: 4 }] },
    plan: [{ name: 'WALLS', lines: [{ points: [0, 0, 40_000, 0], closed: false }] }, { name: 'ALARMS', lines: [{ points: [1, 1, 2, 2], closed: false }] }],
  }
  const R1 = { id: 'r1', planId: 'hall', kind: 'rigging' as const, name: 'R1', points: [[25_000, 9_000]] as [number, number][], height: 7.5, loadKg: 500, source: '<b>House</b> plan', supply: '', width: null, high: null, note: 'Beam clamp', drawing: 'a' }

  async function withPlan(crew: '0' | '1') {
    const dir = mkdtempSync(join(tmpdir(), 'sh-sheet-3d-'))
    cleanup.push(async () => rmSync(dir, { recursive: true, force: true }))
    const f = await festival('confirmed', { documentStore: dirStore(dir) })
    const res = await f.app.inject({
      method: 'POST',
      url: `/api/attachments/hall/file?${new URLSearchParams({ client: 'office', owner: 'venue', ownerId: 'riverside', kind: 'plan-3d', title: '3D plan', link: '', crew })}`,
      headers: { 'content-type': 'application/octet-stream' },
      payload: Buffer.from(JSON.stringify(HALL)),
    })
    expect(res.statusCode, res.body).toBe(200)
    await ok(f.app, m('venueMark.save', R1), m('venueMark.save', { ...R1, id: 'p1', kind: 'power', name: 'P1', height: null, loadKg: null, source: '', supply: '63 A three-phase', note: '', drawing: 'another' }))
    return f
  }
  const crewsOwn = (crew: boolean) => m('attachment.save', { id: 'hall', owner: 'venue', ownerId: 'riverside', kind: 'plan-3d', title: '3D plan', link: null, crew })

  it('opens from the sheet of whoever said yes, with every mark in words and in metres, and no hidden layers', async () => {
    // Proves: the way in is under Where and not among the documents; the page says each mark, with the warning by the load limits, escaped; its policy lets this server's scripts run and no other page's does; the drawing leaves hidden layers and the file's name behind and says which marks are from another drawing; the raw file isn't given.
    const { app, token } = await withPlan('1')
    const dara = await token('dara')
    const sheet = (await page(app, `/f/${dara}/sheet/sound`)).html
    expect(sheet).toContain(`/f/${dara}/sheet/sound/venue/hall">See it in 3D ›`)
    expect(sheet).not.toContain('<h2>Documents</h2>')

    const res = await app.inject({ url: `/f/${dara}/sheet/sound/venue/hall` })
    expect(res.statusCode).toBe(200)
    for (const words of ['Holds up to 500 kg', '7.5 m up', 'Beam clamp', '63 A three-phase', 'Check them with the venue before anything is hung.', '&lt;b&gt;House&lt;/b&gt; plan']) expect(res.body).toContain(words)
    expect(res.headers['content-security-policy']).toMatch(/script-src 'self' 'wasm-unsafe-eval' 'sha256-/)
    expect((await app.inject({ url: `/f/${dara}/sheet/sound` })).headers['content-security-policy']).not.toContain("script-src 'self'")

    const drawing = await app.inject({ url: `/f/${dara}/sheet/sound/venue/hall/drawing` })
    expect(drawing.headers['cache-control']).toBe('no-store')
    expect(drawing.body).not.toMatch(/ALARMS|riverside-final/)
    const got = drawing.json()
    expect(got.file.plan).toHaveLength(1)
    expect(got.marks).toEqual([
      { kind: 'rigging', name: 'R1', at: [[5, 3]], height: 7.5 },
      { kind: 'power', name: 'P1', at: [[5, 3]], height: 0 },
    ])
    expect(got.moved).toContain('The drawing has changed since P1 was marked.')
    expect((await app.inject({ url: `/f/${dara}/sheet/sound/documents/hall` })).statusCode).toBe(404)
  })

  it("says a screen with no weight typed as at least its panels, never as the screen's weight (ADR 0368)", async () => {
    const { app, token } = await withPlan('1')
    const screen = { id: 'scr', projectId: 'harbour', planId: 'hall', kind: 'screen' as const, name: 'Main screen', at: R1.points[0]!, up: 4, turn: 0, width: 6, height: 3.5, depth: 0.1, hung: true, weightKg: null, hangsFrom: ['r1'], cols: 12, rows: 7, lineId: null, note: '', drawing: R1.drawing, panelsKg: 672 }
    await ok(app, m('layoutItem.save', screen))
    const at = `/f/${await token('dara')}/sheet/sound/venue/hall`
    expect((await app.inject({ url: at })).body).toContain('6 m by 3.5 m · hung, 4 m up · at least 672 kg, its panels alone')
    // All that hangs, once someone has worked it out and typed it.
    await ok(app, m('layoutItem.save', { ...screen, weightKg: 760 }))
    const typed = (await app.inject({ url: at })).body
    expect(typed).toContain('6 m by 3.5 m · hung, 4 m up · 760 kg')
    expect(typed).not.toContain('panels alone')
  })

  it('shows what the venue looks like to whoever has the plan, and to nobody else', async () => {
    const { app, token } = await withPlan('1')
    const [dara, fionn] = [await token('dara'), await token('fionn')]
    const photo = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
    const details = { planId: 'hall', kind: 'photo', name: 'Mix <position>', at: R1.points[0], up: 1.6, turn: 90, size: 1, note: '', drawing: R1.drawing }
    const added = await app.inject({ method: 'POST', url: `/api/venue-sights/mix/file?${new URLSearchParams({ client: 'office', details: JSON.stringify(details) })}`, headers: { 'content-type': 'application/octet-stream' }, payload: photo })
    expect(added.statusCode, added.body).toBe(200)
    expect((await app.inject({ url: `/f/${dara}/sheet/sound/venue/hall` })).body).toContain('data-sight="mix">Mix &lt;position&gt;</button>')
    expect((await app.inject({ url: `/f/${dara}/sheet/sound/venue/hall/drawing` })).json().sights).toEqual([{ id: 'mix', kind: 'photo', name: 'Mix <position>', up: 1.6, turn: 90, size: 1, bytes: photo.length, x: 5, z: 3 }])
    const got = await app.inject({ url: `/f/${dara}/sheet/sound/venue/hall/sight/mix` })
    expect([got.statusCode, got.headers['content-type'], got.rawPayload]).toEqual([200, 'image/jpeg', photo])
    for (const path of [`/f/${dara}/sheet/hands/venue/hall/sight/mix`, `/f/${fionn}/sheet/lx/venue/hall/sight/mix`, `/f/${dara}/sheet/sound/venue/hall/sight/other`]) expect((await app.inject({ url: path })).statusCode).toBe(404)
    await ok(app, crewsOwn(false))
    expect((await app.inject({ url: `/f/${dara}/sheet/sound/venue/hall/sight/mix` })).statusCode).toBe(404)
  })

  it("isn't there for anyone else, nor once the office keeps it for itself", async () => {
    const { app, token } = await withPlan('1')
    const [dara, fionn] = [await token('dara'), await token('fionn')]
    const both = async (path: string) => Promise.all(['', '/drawing'].map(async (end) => (await app.inject({ url: `${path}${end}` })).statusCode))
    expect(await both(`/f/${dara}/sheet/sound/venue/hall`)).toEqual([200, 200])
    // Someone else's call, one only offered, and a link nobody has.
    for (const path of [`/f/${dara}/sheet/hands/venue/hall`, `/f/${fionn}/sheet/lx/venue/hall`, '/f/nobody-has-this-link/sheet/sound/venue/hall']) expect(await both(path)).toEqual([404, 404])
    await ok(app, crewsOwn(false))
    expect(await both(`/f/${dara}/sheet/sound/venue/hall`)).toEqual([404, 404])
    expect((await page(app, `/f/${dara}/sheet/sound`)).html).not.toContain('in 3D')
  })

  it('sends its marks to staff crew only while the plan is for the crew, and again when that changes', async () => {
    // Proves: letting crew see a plan marked before sends them its marks, and taking it back takes them off their devices.
    const { app, db } = await withPlan('0')
    const crew = readingFor('crew')
    const since = async (after: number) => {
      const { changes, cursor } = (await app.inject({ url: `/api/sync/pull?after=${after}` })).json() as { changes: { entity: string; id: string; op: 'put' | 'delete'; data: unknown }[]; cursor: number }
      return { cursor, marks: (await asRead(db, changes.filter((c) => c.entity === 'venueMark'), crew)).map((c) => `${c.op} ${c.id}`).sort() }
    }
    const first = await since(0)
    expect(first.marks).toEqual(['delete p1', 'delete r1'])
    await ok(app, crewsOwn(true))
    const seen = await since(first.cursor)
    expect(seen.marks).toEqual(['put p1', 'put r1'])
    await ok(app, crewsOwn(false))
    expect((await since(seen.cursor)).marks).toEqual(['delete p1', 'delete r1'])
  })
})

describe("an LED screen's wiring plan on the call sheet (ADRs 0212 and 0214)", () => {
  const product = (id: string, name: string, more: Partial<CommandInput<'model.create'>> = {}) =>
    m('model.create', { id, name, department: 'video', category: 'Video equipment', tracking: 'bulk', isCase: false, valueCents: 0, notes: '', ...more })
  const line = (id: string, what: string, qty: number, unitCents: number, more: Record<string, unknown> = {}) => ({ id, kind: 'kit' as const, what, ref: null, group: 'LED screen', qty, days: 2, unitCents, vat: '23' as const, ...more })
  /** The festival with a hung screen 16 panels by 7 on its quote, and its processor and its distro under it, each at a price. */
  async function screened() {
    const f = await festival()
    await ok(
      f.app,
      product('nt39', 'Absen NT 3.9', { weightKg: 7.5, powerW: 160, panel: { widthMm: 500, heightMm: 500, pixelsW: 128, pixelsH: 128, card: 'A8s' } }),
      product('mx30', 'Novastar MX30', { category: 'LED Processor' }),
      product('ses18', 'SES 18 way video distro', { department: 'power', category: 'Power' }),
      m('quote.save', {
        id: 'q1',
        projectId: 'harbour',
        lines: [
          line('head', 'LED screen 8 m × 3.5 m, hung', 1, 0, { screen: { panel: 'nt39', cols: 16, rows: 7, stands: 'hung' } }),
          line('panels', 'Absen NT 3.9', 112, 987_654, { modelId: 'nt39', under: 'head' }),
          line('processor', 'Novastar MX30', 1, 12_345, { modelId: 'mx30', under: 'head' }),
          line('distro', 'SES 18 way video distro', 1, 4_567, { modelId: 'ses18', under: 'head' }),
        ],
        discountPct: 0,
        notes: '',
      })
    )
    return f
  }

  it('is linked from the sheet of whoever is on a call, and drawn there with no price', async () => {
    const { app, token } = await screened()
    const dara = await token('dara')
    const sheet = await page(app, `/f/${dara}/sheet/sound`)
    expect(sheet.html).toContain(`<a class="sheet-link" href="http://localhost:80/f/${dara}/sheet/sound/wiring">Wiring plan ›</a>`)
    expect(sheet.html).toContain('<h2>LED screen</h2>')

    const res = await app.inject({ url: `/f/${dara}/sheet/sound/wiring` })
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.headers['content-security-policy']).toContain("default-src 'none'")
    const html = res.body
    expect(html).toContain('<title>Wiring plan: Harbour Lights Festival</title>')
    expect(html).toContain('<h2>LED screen 8 m × 3.5 m, hung</h2>')
    expect(html).toContain('<p>16 panels across by 7 down of Absen NT 3.9: 112 panels.</p>')
    expect(html).toContain('<p>4 data lines from 1 × Novastar MX30. Cabled from the top in whole columns: no line has more than 28 panels.</p>')
    expect(html.match(/<svg class="wire-fig"/g)).toHaveLength(2)
    expect(html).toContain('<li><b>Port 1</b><span>28 panels: column 1, row 1 to column 4, row 1</span></li>')
    expect(html).toContain('<li><b>Way 8</b>')
    // What it is cabled with, and nothing of what it costs.
    for (const price of ['€', '9,876', '9876', 'unitCents']) expect(html).not.toContain(price)
    // Folded lists are written again for paper, which can't open them.
    expect(html.match(/<div class="wire-paper">/g)).toHaveLength(3)
  })

  it('is cabled the way whoever is looking asks for, on a page with no script', async () => {
    const { app, token } = await screened()
    const dara = await token('dara')
    const at = `http://localhost:80/f/${dara}/sheet/sound/wiring`
    const ways = (picked: string, suggested: string) =>
      [['top', 'From the top'], ['bottom', 'From the bottom'], ['left', 'From the left'], ['right', 'From the right'], ['fewest', 'Fewest cables']]
        .map(([from, says]) => `<option value="${from}"${from === picked ? ' selected' : ''}>${says}${from === suggested ? ' (suggested)' : ''}</option>`)
        .join('')
    // Two choices a screen, in a form that draws the page again where it stood: the plan's own way is the one picked, and marked.
    const html = (await page(app, `/f/${dara}/sheet/sound/wiring`)).html
    expect(html).toContain(
      `<form class="wire-ways" method="get" action="${at}#screen-1"><label>Data cabled<select name="data1">${ways('top', 'top')}</select></label><label>Power cabled<select name="power1">${ways('top', 'top')}</select></label><button type="submit">Draw it this way</button>`
    )
    expect(html).toContain("Left and right are as it's drawn, from behind. It opens as the office has it: another way is on this copy only, and isn't kept.")
    expect(html).not.toContain('Back to the suggested cabling')
    // Under the screen's name and before the facts a choice changes, as on the office's card.
    expect(html.indexOf('<form class="wire-ways"')).toBeGreaterThan(html.indexOf('<h2>'))
    expect(html.indexOf('<form class="wire-ways"')).toBeLessThan(html.indexOf('panels across by'))
    // Asked for in the address, each its own way: the lines from the bottom, the circuits from the left as it's drawn.
    const asked = (await page(app, `/f/${dara}/sheet/sound/wiring?data1=bottom&power1=left`)).html
    expect(asked).toContain('<li><b>Port 1</b><span>28 panels: column 1, row 7 to column 4, row 7</span></li>')
    expect(asked).toContain('<li><b>Way 1</b><span>16 panels, 2,560 W at most: column 16, row 1 to column 1, row 1</span></li>')
    expect(asked).toContain("<p>7 power circuits of 16 A from 1 × SES 18 way video distro. Cabled from the left as it&#39;s drawn (the audience&#39;s right) in whole rows: none feeds more than 16 panels.</p>")
    expect(asked).toContain(`<select name="data1">${ways('bottom', 'top')}</select>`)
    expect(asked).toContain(`<select name="power1">${ways('left', 'top')}</select>`)
    expect(asked).toContain(`<a class="sheet-link" href="${at}#screen-1">Back to the suggested cabling ›</a>`)
    // Anything else in the address is no choice, and the plan's own way asked for by name is no change to go back from.
    for (const said of ['data1=sideways&power1=', 'data1=top&power9=left', 'fed=other']) {
      const plain = (await page(app, `/f/${dara}/sheet/sound/wiring?${said}`)).html
      expect(plain).toContain('<li><b>Port 1</b><span>28 panels: column 1, row 1 to column 4, row 1</span></li>')
      expect(plain).not.toContain('Back to the suggested cabling')
    }
    // A second screen on the quote: each has its own two, and one screen's form carries what the other was asked for.
    await ok(
      app,
      m('quote.save', {
        id: 'q1',
        projectId: 'harbour',
        lines: [
          line('head', 'LED screen 8 m × 3.5 m, hung', 1, 0, { screen: { panel: 'nt39', cols: 16, rows: 7, stands: 'hung' } }),
          line('processor', 'Novastar MX30', 1, 12_345, { modelId: 'mx30', under: 'head' }),
          line('floor', 'LED screen 2 m × 2 m, ground stacked', 1, 0, { screen: { panel: 'nt39', cols: 4, rows: 4, stands: 'ground' } }),
          line('processor2', 'Novastar MX30', 1, 12_345, { modelId: 'mx30', under: 'floor' }),
        ],
        discountPct: 0,
        notes: '',
      })
    )
    const both = (await page(app, `/f/${dara}/sheet/sound/wiring?data2=left&power1=fewest`)).html
    expect(both).toContain(`<form class="wire-ways" method="get" action="${at}#screen-1"><input type="hidden" name="data2" value="left"><label>Data cabled<select name="data1">${ways('top', 'top')}</select>`)
    expect(both).toContain(`<form class="wire-ways" method="get" action="${at}#screen-2"><input type="hidden" name="power1" value="fewest"><label>Data cabled<select name="data2">${ways('left', 'bottom')}</select>`)
    // The way back from one screen's choice keeps the other's.
    expect(both).toContain(`<a class="sheet-link" href="${at}?data2=left#screen-1">Back to the suggested cabling ›</a>`)
    expect(both).toContain(`<a class="sheet-link" href="${at}?power1=fewest#screen-2">Back to the suggested cabling ›</a>`)
    expect(both).toContain('<section class="wire-sheet" id="screen-2" aria-label="LED screen 2 m × 2 m, ground stacked">')
  })

  it('opens on the way the office kept with the job, with the other ways still one choice away', async () => {
    const { app, token } = await screened()
    const dara = await token('dara')
    const at = `http://localhost:80/f/${dara}/sheet/sound/wiring`
    const head = { line: 'head', panel: 'nt39', cols: 16, rows: 7, stands: 'hung' as const, nth: 1, like: 1, of: 1 }
    await ok(app, m('project.update', { id: 'harbour', cabled: [{ ...head, data: 'bottom' }] }))
    // Drawn as the office has it, with the plan's way and the office's both marked in the list.
    const html = (await page(app, `/f/${dara}/sheet/sound/wiring`)).html
    expect(html).toContain('<li><b>Port 1</b><span>28 panels: column 1, row 7 to column 4, row 7</span></li>')
    expect(html).toContain('<select name="data1"><option value="top">From the top (suggested)</option><option value="bottom" selected>From the bottom (office&#39;s choice)</option><option value="left">')
    expect(html).toContain('<select name="power1"><option value="top" selected>From the top (suggested)</option><option value="bottom">From the bottom</option>')
    expect(html).toContain("It opens as the office has it: another way is on this copy only, and isn't kept.")
    // Nothing to go back from, and nothing to say of the office: its way is what is on the page.
    expect(html).not.toContain('Back to the')
    expect(html).not.toContain('The office has')
    // The form sends both choices, so the office's way arriving in the address is no change either.
    expect((await page(app, `/f/${dara}/sheet/sound/wiring?data1=bottom&power1=top`)).html).not.toContain('Back to the')
    // Something changed on site: another way on this copy, with the office's in words and one press back to it.
    const looked = (await page(app, `/f/${dara}/sheet/sound/wiring?data1=left&power1=top`)).html
    expect(looked).toContain('<option value="bottom">From the bottom (office&#39;s choice)</option><option value="left" selected>From the left</option>')
    expect(looked).toMatch(/Cabled from the left as it&#39;s drawn[^<]*The office has them cabled from the bottom[^<]*<\/p>/)
    expect(looked).toContain(`<a class="sheet-link" href="${at}#screen-1">Back to the office's cabling ›</a>`)
    // The plan's own way asked for by name is another way too, now the office has one.
    const plans = (await page(app, `/f/${dara}/sheet/sound/wiring?data1=top`)).html
    expect(plans).toContain('<li><b>Port 1</b><span>28 panels: column 1, row 1 to column 4, row 1</span></li>')
    expect(plans).toContain("Back to the office's cabling ›")
    // The quote's next version has new lines: the screen built the same opens the office's way still.
    const again = (tag: string, cols = 16) =>
      m('quote.save', {
        id: 'q1',
        projectId: 'harbour',
        lines: [
          line(`head${tag}`, 'LED screen 8 m × 3.5 m, hung', 1, 0, { screen: { panel: 'nt39', cols, rows: 7, stands: 'hung' } }),
          line(`processor${tag}`, 'Novastar MX30', 1, 12_345, { modelId: 'mx30', under: `head${tag}` }),
          line(`distro${tag}`, 'SES 18 way video distro', 1, 4_567, { modelId: 'ses18', under: `head${tag}` }),
        ],
        discountPct: 0,
        notes: '',
      })
    await ok(app, again('2'))
    expect((await page(app, `/f/${dara}/sheet/sound/wiring`)).html).toContain('<option value="bottom" selected>From the bottom (office&#39;s choice)</option>')
    // Made narrower, it is still the only screen there is.
    await ok(app, again('3', 12))
    expect((await page(app, `/f/${dara}/sheet/sound/wiring`)).html).toContain('<option value="bottom" selected>From the bottom (office&#39;s choice)</option>')
    // The office sets it back: the page opens on the plan's own again, with one mark in the list.
    await ok(app, m('project.update', { id: 'harbour', cabled: [] }))
    const back = (await page(app, `/f/${dara}/sheet/sound/wiring`)).html
    expect(back).toContain('<select name="data1"><option value="top" selected>From the top (suggested)</option><option value="bottom">From the bottom</option>')
    expect(back).not.toContain('office&#39;s choice')
  })

  it('is only for whoever the call sheet is for, while the call goes ahead and the quote has a screen', async () => {
    const { app, token } = await screened()
    const [eimear, fionn, dara] = [await token('eimear'), await token('fionn'), await token('dara')]
    // Accepted, not yet confirmed: theirs, as the call sheet is.
    expect((await page(app, `/f/${eimear}/sheet/hands/wiring`)).status).toBe(200)
    // Only offered, someone else's call, no such call, and a link that isn't anyone's.
    expect((await page(app, `/f/${fionn}/sheet/lx/wiring`)).status).toBe(404)
    expect((await page(app, `/f/${dara}/sheet/hands/wiring`)).status).toBe(404)
    expect((await page(app, `/f/${dara}/sheet/nothing/wiring`)).html).toContain('no wiring plan here for you: you may not be booked on it any more, or the job has no LED screen on its quote now.')
    expect((await page(app, `/f/not-a-real-token-at-all/sheet/sound/wiring`)).status).toBe(404)
    // The screen taken off the quote: no link on the sheet, and no plan behind the old one.
    await ok(app, m('quote.save', { id: 'q1', projectId: 'harbour', lines: [line('pa', 'PA system', 1, 50_000, { kind: 'other' as const, group: 'Other' })], discountPct: 0, notes: '' }))
    expect((await page(app, `/f/${dara}/sheet/sound`)).html).not.toContain('Wiring plan')
    expect((await page(app, `/f/${dara}/sheet/sound/wiring`)).status).toBe(404)
  })

  it('goes with the call: a cancelled call has no plan', async () => {
    const { app, token } = await screened()
    const dara = await token('dara')
    await ok(app, m('call.cancel', { id: 'sound' }))
    expect((await page(app, `/f/${dara}/sheet/sound/wiring`)).status).toBe(404)
  })
})
