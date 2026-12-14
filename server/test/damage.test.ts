import { newId, type CommandInput, type CommandName } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { dirStore } from '../src/backup/store.ts'
import { buildApp } from '../src/app.ts'
import { pgliteDb } from '../src/db.ts'
import { damageFaultsOf, damagePdf, damageSheetFor } from '../src/finance/damage.ts'
import { getDamageStatement } from '../src/finance/store.ts'

/** A job's damage and loss statement (ADR 0252): read from the faults reported against it, as a PDF for the client. */

let cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn()
  cleanup = []
})

async function ok<N extends CommandName>(app: FastifyInstance, name: N, args: CommandInput<N>) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/sync/push',
    payload: { clientId: 'office', mutations: [{ id: newId(), name, args, createdAt: new Date().toISOString() }] },
  })
  expect(res.json().results[0], `${name} ${JSON.stringify(args)}`).toMatchObject({ status: 'applied' })
}

it('sets out what came back damaged or missing from a job, with what each costs to replace', async () => {
  const db = await pgliteDb()
  const app = await buildApp({ db })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  const base = { department: 'audio', category: '', isCase: false, notes: '' } as const
  await ok(app, 'model.create', { id: 'y10p', name: 'd&b Y10P', tracking: 'serialised', valueCents: 150_000, ...base })
  await ok(app, 'model.create', { id: 'xlr', name: 'XLR 10 m', tracking: 'bulk', valueCents: null, ...base })
  await ok(app, 'place.upsert', { id: 'bay', name: 'Bay A3', notes: '' })
  await ok(app, 'asset.add', { id: 'spk', modelId: 'y10p', number: null, serial: '', placeId: 'bay', caseId: null, notes: '', fromCount: false })
  await ok(app, 'project.create', { id: 'job', name: 'Nissan launch', clientId: null, venueId: null, status: 'confirmed', notes: '' })
  await ok(app, 'phase.add', { id: newId(), projectId: 'job', name: 'Show', start: '2026-12-05', end: '2026-12-05', venueId: null, notes: '' })
  await ok(app, 'project.create', { id: 'quiet', name: 'A quiet one', clientId: null, venueId: null, status: 'confirmed', notes: '' })

  const at = '2026-12-06T10:00:00.000Z'
  const report = (args: Omit<CommandInput<'fault.report'>, 'id' | 'at' | 'usable' | 'projectId'> & { id: string }) =>
    ok(app, 'fault.report', { at, usable: false, projectId: 'job', ...args })
  await report({ id: 'blown', kind: 'damaged', assetId: 'spk', modelId: 'y10p', qty: 1, note: 'Blown driver' })
  await report({ id: 'lost', kind: 'missing', assetId: null, modelId: 'xlr', qty: 3, note: 'Not in the van' })
  await report({ id: 'wrong', kind: 'damaged', assetId: null, modelId: 'xlr', qty: 1, note: 'Looked cut' })
  await ok(app, 'fault.close', { id: 'wrong', outcome: 'not-faulty', at })

  const faults = await damageFaultsOf(db.reads, 'job')
  expect(faults.find((f) => f.id === 'blown')).toMatchObject({ number: expect.stringMatching(/\d/), name: 'd&b Y10P', valueCents: 150_000 })
  const sheet = (await damageSheetFor(db.reads, 'job', '2026-12-08'))!
  expect(sheet.damage.lines.map((l) => [l.state, l.valueCents])).toEqual([
    ['Damaged', 150_000],
    ['Not returned', null],
  ])
  expect(sheet.damage.valuedCents).toBe(150_000)
  expect(sheet.damage.unvalued).toBe(1)
  // Lost kit is charged at its value by default, here with none to charge; damage waits for the office.
  expect(sheet.damage.lines.map((l) => [l.ask, l.askedCents])).toEqual([
    [null, null],
    ['value', null],
  ])
  await ok(app, 'damage.charge', { id: 'blown', ask: 'amount', cents: 18_000 })
  await ok(app, 'damage.charge', { id: 'lost', ask: 'none', cents: null })
  const charged = (await damageSheetFor(db.reads, 'job', '2026-12-08'))!
  expect(charged.damage.lines.map((l) => [l.ask, l.askedCents])).toEqual([
    ['amount', 18_000],
    ['none', 0],
  ])
  expect(charged.damage.askedCents).toBe(18_000)
  // Back to the usual, and a fault that was never saved is turned down.
  await ok(app, 'damage.charge', { id: 'lost', ask: null, cents: null })
  expect((await damageSheetFor(db.reads, 'job', '2026-12-08'))!.damage.lines[1]!.chosen).toBe(false)
  const never = await app.inject({
    method: 'POST',
    url: '/api/sync/push',
    payload: {
      clientId: 'office',
      mutations: [{ id: newId(), name: 'damage.charge', args: { id: 'nope', ask: 'none', cents: null }, createdAt: new Date().toISOString() }],
    },
  })
  expect(never.json().results[0].status).toBe('rejected')
  expect((await damagePdf(sheet)).subarray(0, 5).toString()).toBe('%PDF-')

  // VAT is off unless it's turned on, and then added to the PDF's total (Colly: "Have VAT be toggleable").
  expect(sheet.vat).toBe(false)
  await ok(app, 'damage.vat', { projectId: 'job', on: true })
  const withVat = (await damageSheetFor(db.reads, 'job', '2026-12-08'))!
  expect(withVat.vat).toBe(true)
  expect((await damagePdf(withVat)).subarray(0, 5).toString()).toBe('%PDF-')
  await ok(app, 'damage.vat', { projectId: 'job', on: false })
  expect((await damageSheetFor(db.reads, 'job', '2026-12-08'))!.vat).toBe(false)

  // Sent from the office's own mail or by hand (user flows of 14 December 2026): said, kept with the VAT choice, and taken back.
  await ok(app, 'damage.sentOtherwise', { projectId: 'job', on: true })
  const sent = await getDamageStatement(db.reads, 'job')
  expect(sent).toMatchObject({ vat: false, sentOtherwise: { at: expect.any(String) } })
  await ok(app, 'damage.vat', { projectId: 'job', on: true })
  expect(await getDamageStatement(db.reads, 'job')).toMatchObject({ vat: true, sentOtherwise: sent!.sentOtherwise })
  await ok(app, 'damage.sentOtherwise', { projectId: 'job', on: false })
  expect((await getDamageStatement(db.reads, 'job'))!.sentOtherwise).toBeUndefined()
  await ok(app, 'damage.vat', { projectId: 'job', on: false })

  // Over the wire: the PDF to save, and a job with nothing wrong has none.
  const res = await app.inject({ method: 'GET', url: '/api/jobs/job/damage.pdf?download=1' })
  expect(res.statusCode).toBe(200)
  expect(res.headers['content-type']).toBe('application/pdf')
  expect(res.headers['content-disposition']).toContain('attachment; filename="Damage and loss - Nissan launch.pdf"')
  expect((await app.inject({ method: 'GET', url: '/api/jobs/quiet/damage.pdf' })).statusCode).toBe(404)
})

it('runs over more than one page with the letterhead on each', async () => {
  const many = Array.from({ length: 60 }, (_, i) => ({
    id: `f${i}`,
    kind: 'damaged' as const,
    assetId: null,
    number: null,
    name: `Item ${i}`,
    qty: 1,
    note: 'Scuffed',
    outcome: null,
    at: '2026-12-06T10:00:00.000Z',
    valueCents: 1_000,
  }))
  const { damageOf } = await import('@sh/shared')
  const office = {
    id: 'office',
    name: 'Session Hire office',
    phone: '01 555 0100',
    email: null,
    tradingName: 'Session Hire',
    legalName: 'Session Hire Productions Limited',
    croNumber: '612345',
    registeredAddress: 'Dublin 12',
    directors: 'A Byrne',
    vatNumber: 'IE 1234567T',
  }
  const pdf = await damagePdf({
    damage: damageOf(many)!,
    job: { name: 'Big show', span: undefined, venue: undefined, client: undefined },
    office,
    today: '2026-12-08',
    vat: false,
  })
  expect(pdf.toString('latin1')).toMatch(/\/Count [2-9]\b/)
})

it('keeps photos of the damage with the fault, out of the show, and prints them on the statement (step 2)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sh-damage-photos-'))
  const db = await pgliteDb()
  const app = await buildApp({ db, documentStore: dirStore(dir) })
  cleanup.push(async () => {
    await app.close()
    await db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const base = { department: 'audio', category: '', isCase: false, notes: '' } as const
  await ok(app, 'model.create', { id: 'xlr', name: 'XLR 10 m', tracking: 'bulk', valueCents: 2_500, ...base })
  await ok(app, 'project.create', { id: 'job', name: 'Nissan launch', clientId: null, venueId: null, status: 'confirmed', notes: '' })
  await ok(app, 'project.create', { id: 'other', name: 'Another job', clientId: null, venueId: null, status: 'confirmed', notes: '' })
  await ok(app, 'fault.report', { id: 'cut', kind: 'damaged', assetId: null, modelId: 'xlr', qty: 2, projectId: 'job', usable: false, note: 'Cut near the plug', at: '2026-12-06T10:00:00.000Z' })

  const jpeg = (what: string) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(what)])
  const put = (id: string, jobId: string, faultId?: string) => {
    const thumb = jpeg('small')
    const q = new URLSearchParams({ client: 'office', jobId, caption: '', tags: '[]', thumb: String(thumb.length), width: '2560', height: '1920', ...(faultId ? { faultId } : {}) })
    return app.inject({ method: 'POST', url: `/api/job-photos/${id}?${q}`, headers: { 'content-type': 'application/octet-stream' }, payload: Buffer.concat([thumb, jpeg('whole')]) })
  }
  expect((await put('of-cut', 'job', 'cut')).statusCode).toBe(200)
  expect((await put('of-show', 'job')).statusCode).toBe(200)
  // A fault is photographed on its own job only.
  const elsewhere = await put('stray', 'other', 'cut')
  expect(elsewhere.statusCode).toBe(409)
  expect(elsewhere.json().error).toBe("That damage or loss isn't on this job any more.")

  const changes = (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes.filter((c: { entity: string }) => c.entity === 'jobPhoto')
  const sent = Object.fromEntries(changes.map((c: { id: string; data: { faultId: string | null } }) => [c.id, c.data.faultId]))
  expect(sent).toEqual({ 'of-cut': 'cut', 'of-show': null })

  const sheet = (await damageSheetFor(db.reads, 'job', '2026-12-08', app.documents))!
  expect(sheet.photos).toEqual([{ what: 'XLR 10 m', data: jpeg('small') }])
  // A photo pdfkit can't read is left as its words: the statement is still made.
  expect((await damagePdf(sheet)).subarray(0, 5).toString()).toBe('%PDF-')
})
