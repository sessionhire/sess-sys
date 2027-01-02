import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addDays, irishToday, newId, type CommandInput, type CommandName, type Mutation, type Timesheet } from '@sh/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { dirStore } from '../src/backup/store.ts'
import { scratchDb } from './scratch-db.ts'

/**
 * Receipts and the freelancer's invoice with a timesheet (ADR 0390): sent
 * from their own link, the receipts once the timesheet is in and the
 * invoice once it's approved, and read by them and by whoever pays them.
 */

const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn()
})

const today = irishToday()
const PDF = Buffer.from('%PDF-1.7 an invoice')
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('a receipt')])
const m = <N extends CommandName>(name: N, args: CommandInput<N>): Mutation => ({ id: newId(), name, args, createdAt: new Date().toISOString() }) as Mutation

async function gig({ store = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sh-papers-'))
  const db = await scratchDb()
  const app = await buildApp({ db, ...(store ? { documentStore: dirStore(dir) } : {}) })
  cleanup.push(async () => {
    await app.close()
    await db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const push = async (...mutations: Mutation[]) =>
    (await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations } })).json().results
  const ok = async (...mutations: Mutation[]) => {
    for (const r of await push(...mutations)) expect(r.status === 'applied' ? 'applied' : JSON.stringify(r)).toBe('applied')
  }
  const person = (id: string, name: string) =>
    m('person.upsert', { id, name, kind: 'freelancer', email: `${id}@example.com`, phone: null, skills: [], dayRateCents: 30000, notes: '' })
  await ok(
    m('timesheets.use', { on: true, from: addDays(today, -30) }),
    m('project.create', { id: 'harbour', name: 'Harbour Lights', clientId: null, venueId: null, status: 'confirmed', kind: 'gig', notes: '' }),
    person('dara', 'Dara Quinn'),
    person('eimear', 'Eimear Nolan'),
    m('call.create', {
      id: 'hands',
      projectId: 'harbour',
      phaseId: null,
      project: 'Harbour Lights',
      phase: '',
      venue: '',
      role: 'Stagehand',
      start: addDays(today, -2),
      end: addDays(today, -1),
      callTime: null,
      needed: 2,
      dayRateCents: 30000,
      details: '',
      replyBy: null,
    }),
    m('offer.send', { id: 'o-dara', callId: 'hands', personId: 'dara', override: true }),
    m('offer.respond', { id: 'o-dara', answer: 'accept', days: null, note: '' }),
    m('offer.confirm', { id: 'o-dara' }),
  )
  const token = async (id: string) => (await db.query<{ link_token: string }>('SELECT link_token FROM people WHERE id = $1', [id])).rows[0]!.link_token
  const dara = `/f/${await token('dara')}/timesheet/o-dara`
  const page = async (url: string) => {
    const res = await app.inject({ url })
    return { status: res.statusCode, html: res.body.replace(/&#39;/g, "'"), type: res.headers['content-type'], body: res.rawPayload }
  }
  /** One of the page's two forms, as a browser with no script posts it. */
  const post = async (kind: 'receipt' | 'invoice', files: Buffer[], fields: Record<string, string> = {}, at = dara) => {
    const boundary = '----papers' + newId()
    const part = (head: string, body: Buffer) => Buffer.concat([Buffer.from(`--${boundary}\r\n${head}\r\n\r\n`), body, Buffer.from('\r\n')])
    const payload = Buffer.concat([
      ...Object.entries({ id: newId(), ...fields }).map(([k, v]) => part(`Content-Disposition: form-data; name="${k}"`, Buffer.from(v))),
      ...files.map((f) => part('Content-Disposition: form-data; name="file"; filename="scan"\r\nContent-Type: application/octet-stream', f)),
      Buffer.from(`--${boundary}--\r\n`),
    ])
    const res = await app.inject({
      method: 'POST',
      url: `${at}/papers?kind=${kind}`,
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload,
    })
    const to = res.headers.location as string | undefined
    return { status: res.statusCode, to, html: to ? (await page(to)).html : res.body }
  }
  const sheet = async (): Promise<Timesheet | undefined> => {
    const all = (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes as { entity: string; id: string; data: Timesheet | null }[]
    return all.filter((c) => c.entity === 'timesheet' && c.id === 'o-dara').at(-1)?.data ?? undefined
  }
  const sent = m('timesheet.send', { id: 'o-dara', days: [addDays(today, -2), addDays(today, -1)], extras: [{ what: 'Parking', cents: 1500 }], note: '' })
  const approved = m('timesheet.approve', {
    id: 'o-dara',
    days: [addDays(today, -2), addDays(today, -1)],
    dayRateCents: 30000,
    extras: [{ what: 'Parking', cents: 1500 }],
    officeNote: '',
  })
  const kept = () => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length
  return { app, db, ok, push, dara, page, post, sheet, sent, approved, kept, token }
}

describe('receipts and an invoice with a timesheet', () => {
  it('takes the receipts once it is sent and the invoice once it is approved, and holds it against what was approved', async () => {
    // Proves: each has its time, they travel with the timesheet, and a different total is seen by the office.
    const g = await gig()
    expect((await g.page(g.dara)).html).not.toContain('id="receipt"')
    expect((await g.post('receipt', [JPEG])).html).toContain("That can't go with this timesheet now.")
    await g.ok(g.sent)
    const got = await g.post('receipt', [JPEG, PDF])
    expect(got.to).toMatch(/#receipt$/)
    expect(got.html).toContain('Thanks, the office has them.')
    expect(got.html).toContain('Receipt 2 ›')
    expect(got.html).not.toContain('id="invoice"')
    expect((await g.post('invoice', [PDF], { total: '615' })).to).toContain('m=paper-not-now')

    await g.ok(g.approved)
    const open = (await g.page(g.dara)).html
    expect(open).toContain('Make it out for <b>€615</b>')
    // Approved, its receipts stay: no way to take one off.
    expect(open).not.toContain('Take off')
    const short = await g.post('invoice', [PDF], { number: '0042', total: 'lots' })
    expect(short.html).toContain('Put in what your invoice comes to before VAT')
    expect(short.html).toContain('value="0042"')
    expect((await g.post('invoice', [PDF], { number: '0042', total: '€640' })).html).toContain('Invoice 0042 for €640: €25 more than approved.')
    expect((await g.post('invoice', [PDF], { number: '0042', total: '615.00' })).html).toContain('Invoice 0042 for €615, as approved.')
    expect((await g.sheet())!.papers!.map((p) => [p.kind, p.type, p.via, p.number, p.cents])).toEqual([
      ['receipt', 'jpeg', 'link', undefined, undefined],
      ['receipt', 'pdf', 'link', undefined, undefined],
      ['invoice', 'pdf', 'link', '0042', 61500],
    ])
  })

  it('opens for them and the office, and for nobody else', async () => {
    // Proves: a paper is read through its own booking's link alone, and never by another freelancer's.
    const g = await gig()
    await g.ok(g.sent)
    await g.post('receipt', [JPEG])
    const id = (await g.sheet())!.papers![0]!.id
    const mine = await g.page(`${g.dara}/papers/${id}`)
    expect([mine.status, mine.type, mine.body.equals(JPEG)]).toEqual([200, 'image/jpeg', true])
    expect((await g.page(`/api/timesheet-papers/${id}/file`)).body.equals(JPEG)).toBe(true)
    const eimear = `/f/${await g.token('eimear')}/timesheet/o-dara`
    expect((await g.page(`${eimear}/papers/${id}`)).status).toBe(404)
    await g.post('receipt', [JPEG], {}, eimear)
    const off = await g.app.inject({ method: 'POST', url: `${eimear}/papers/${id}/remove` })
    expect(off.statusCode).toBe(303)
    expect((await g.sheet())!.papers).toHaveLength(1)
    expect(
      (
        await g.app.inject({
          method: 'POST',
          url: '/f/made-up/timesheet/o-dara/papers?kind=receipt',
          headers: { 'content-type': 'multipart/form-data; boundary=x' },
          payload: 'x',
        })
      ).statusCode,
    ).toBe(404)
  })

  it('takes one off until it is settled, and never after it is paid', async () => {
    // Proves: a mistake can be put right from the link, and what a payment was made on stays.
    const g = await gig()
    await g.ok(g.sent)
    await g.post('receipt', [JPEG])
    const first = (await g.sheet())!.papers![0]!.id
    expect((await g.app.inject({ method: 'POST', url: `${g.dara}/papers/${first}/remove` })).headers.location).toContain('m=paper-removed')
    expect((await g.sheet())!.papers ?? []).toEqual([])
    await g.post('receipt', [JPEG])
    await g.ok(g.approved)
    const receipt = (await g.sheet())!.papers![0]!.id
    expect((await g.app.inject({ method: 'POST', url: `${g.dara}/papers/${receipt}/remove` })).headers.location).toContain('m=paper-stays')
    await g.post('invoice', [PDF], { total: '615' })
    await g.ok(m('cost.paid', { id: 'o-dara', on: today }))
    const invoice = (await g.sheet())!.papers!.find((p) => p.kind === 'invoice')!.id
    expect((await g.app.inject({ method: 'POST', url: `${g.dara}/papers/${invoice}/remove` })).headers.location).toContain('m=paper-stays')
    expect((await g.post('invoice', [PDF], { total: '700' })).to).toContain('m=paper-not-now')
    expect((await g.push(m('timesheet.paperRemove', { id: 'o-dara', paper: invoice })))[0].status).toBe('rejected')
    expect((await g.sheet())!.papers).toHaveLength(2)
  })

  it('keeps each once however often its form is sent, and only what is a PDF or a photo', async () => {
    // Proves: a second tap doesn't double a receipt, and a wrong file is turned away with nothing half kept.
    const g = await gig()
    await g.ok(g.sent)
    const id = newId()
    await g.post('receipt', [JPEG, JPEG], { id })
    await g.post('receipt', [JPEG, JPEG], { id })
    expect((await g.sheet())!.papers).toHaveLength(2)
    expect((await g.post('receipt', [JPEG, Buffer.from('notes')])).to).toContain('m=doc-not-a-file')
    expect((await g.post('receipt', [])).to).toContain('m=doc-no-file')
    expect((await g.post('receipt', Array<Buffer>(6).fill(JPEG))).html).toContain('Up to 5 receipts go at a time')
    expect((await g.post('receipt', Array<Buffer>(9).fill(JPEG))).html).toContain('Up to 5 receipts go at a time')
    expect((await g.sheet())!.papers).toHaveLength(2)
  })

  it('goes on from the office, keeps its receipts when a new version is sent, and is in the history', async () => {
    // Proves: the office can add what came by email, and sending the days again loses nothing.
    const g = await gig()
    await g.ok(g.sent)
    const put = (q: string, body = PDF) =>
      g.app.inject({
        method: 'POST',
        url: `/api/timesheet-papers/${newId()}/file?client=office&offerId=o-dara&${q}`,
        headers: { 'content-type': 'application/octet-stream' },
        payload: body,
      })
    expect((await put('kind=receipt')).statusCode).toBe(200)
    expect((await put('kind=invoice&cents=61500')).statusCode).toBe(409)
    expect((await put('kind=receipt', Buffer.from('<html>'))).statusCode).toBe(415)
    await g.ok({ ...g.sent, id: newId() })
    expect((await g.sheet())!.papers!.map((p) => p.via)).toEqual(['app'])
    await g.ok(g.approved)
    expect((await put('kind=invoice')).statusCode).toBe(400)
    expect((await put('kind=invoice&number=7&cents=61500')).statusCode).toBe(200)
    const said = (await g.app.inject({ url: '/api/history' })).json().entries.map((e: { what: string }) => e.what)
    expect(said.filter((w: string) => /receipt|invoice/i.test(w))).toHaveLength(2)
    const before = g.kept()
    await g.ok(m('timesheet.paperRemove', { id: 'o-dara', paper: (await g.sheet())!.papers!.find((p) => p.kind === 'invoice')!.id }))
    expect((await g.sheet())!.papers!.map((p) => p.kind)).toEqual(['receipt'])
    expect(g.kept()).toBeLessThanOrEqual(before)
  })

  it('says to send them another way where files have nowhere to go', async () => {
    // Proves: a server with no bucket offers no form that would only fail.
    const g = await gig({ store: false })
    await g.ok(g.sent)
    const { html } = await g.page(g.dara)
    expect(html).toContain('Send them to the office by WhatsApp or email.')
    expect(html).not.toContain('type="file"')
  })
})
