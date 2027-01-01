import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { newId, type CommandInput, type CommandName, type Mutation, type VehicleDocument, type VehicleFault, type VehiclePage } from '@sh/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { dirStore } from '../src/backup/store.ts'
import { pathForLog, scriptHash } from '../src/http.ts'
import { VEHICLE_SCRIPT } from '../src/vehicles/page.ts'
import { asOneFile } from '../src/vehicles/photos-pdf.ts'
import { scratchDb } from './scratch-db.ts'

/**
 * A vehicle's own page (ADR 0353), behind the QR code inside it: what's
 * shown in the vehicle opens with no sign-in and nothing else does; photos
 * sent from it arrive as one PDF and wait to be checked; a fault is logged
 * once however often it's sent; and a new code stops the one before it.
 */

const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn()
})

/** A JPEG as a phone's canvas makes one: its start, a JFIF block, then the frame that says its size. */
const jpeg = (width = 1200, height = 1600) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]),
    Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01]),
    Buffer.from('pixels'),
  ])
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\nendobj\ntrailer\n%%EOF')
const pagesIn = (pdf: Buffer) => pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g)?.length ?? 0

const m = <N extends CommandName>(name: N, args: CommandInput<N>): Mutation => ({ id: newId(), name, args, createdAt: new Date().toISOString() }) as Mutation
const checks = { test: { needed: true, expires: '2031-05-01' }, tax: { needed: true, expires: null }, insurance: { needed: true, expires: '2020-01-31' }, service: { needed: false, expires: null }, tacho: { needed: false, expires: null } }

async function yard({ store = true }: { store?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sh-vehicle-pages-'))
  const db = await scratchDb()
  const app = await buildApp({ db, ...(store ? { documentStore: dirStore(dir) } : {}) })
  cleanup.push(async () => {
    await app.close()
    await db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const send = async (...mutations: Mutation[]) => {
    const res = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations } })
    for (const r of res.json().results) expect(r.status === 'applied' ? 'applied' : JSON.stringify(r)).toBe('applied')
  }
  await send(
    m('vehicle.save', { id: 'van', name: 'Big Van', registration: '241-XX-101', kind: 'van', seats: 3, payloadKg: 1200, notes: 'Alarm code in the office', checks }),
    m('vehicle.save', { id: 'luton', name: 'The Luton', registration: '', kind: 'luton', seats: 3, payloadKg: null, notes: '', checks })
  )
  const codes = async () => {
    const res = await app.inject({ url: '/api/vehicle-pages' })
    return Object.fromEntries((res.json().pages as VehiclePage[]).map((p) => [p.vehicleId, new URL(p.url).pathname]))
  }
  const page = async (url: string) => {
    const res = await app.inject({ url })
    return { status: res.statusCode, html: res.body.replace(/&#39;/g, "'"), headers: res.headers, bytes: res.rawPayload }
  }
  const post = async (url: string, fields: Record<string, string>, files: Buffer[] = []) => {
    const boundary = '----van' + newId()
    const part = (head: string, body: Buffer) => Buffer.concat([Buffer.from(`--${boundary}\r\n${head}\r\n\r\n`), body, Buffer.from('\r\n')])
    const payload = Buffer.concat([
      ...Object.entries(fields).map(([k, v]) => part(`Content-Disposition: form-data; name="${k}"`, Buffer.from(v))),
      ...files.map((f) => part('Content-Disposition: form-data; name="file"; filename="photo.jpg"\r\nContent-Type: image/jpeg', f)),
      // The other file field, left empty, as a browser sends it.
      part('Content-Disposition: form-data; name="file"; filename=""\r\nContent-Type: application/octet-stream', Buffer.alloc(0)),
      Buffer.from(`--${boundary}--\r\n`),
    ])
    const res = await app.inject({ method: 'POST', url, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` }, payload })
    return { status: res.statusCode, to: res.headers.location as string | undefined, html: res.body.replace(/&#39;/g, "'") }
  }
  const records = async <T>(entity: string): Promise<T[]> => {
    const res = await app.inject({ url: '/api/sync/pull?after=0' })
    const last = new Map<string, T | null>()
    for (const c of res.json().changes) if (c.entity === entity) last.set(c.id, c.data)
    return [...last.values()].filter((x) => !!x) as T[]
  }
  return { app, db, send, codes, page, post, records }
}

describe("a vehicle's own page", () => {
  it('opens with its code alone, showing its documents, its checks and nothing that is only for the office', async () => {
    const { send, codes, page } = await yard()
    await send(
      m('vehicleDocument.save', { id: 'ins', vehicleId: 'van', kind: 'insurance', title: 'Insurance certificate', link: 'https://example.com/ins.pdf', shown: true }),
      m('vehicleDocument.save', { id: 'tyres', vehicleId: 'van', kind: 'receipt', title: 'Tyres, €640', link: 'https://example.com/tyres.pdf', shown: false }),
      m('vehicleDocument.save', { id: 'other', vehicleId: 'luton', kind: 'insurance', title: 'The Luton’s insurance', link: 'https://example.com/l.pdf', shown: true })
    )
    const at = await codes()
    expect(Object.keys(at).sort()).toEqual(['luton', 'van'])
    expect(at.van).toMatch(/^\/v\/[0-9a-f]{32}$/)
    expect(at.van).not.toBe(at.luton)
    const p = await page(at.van!)
    expect(p.status).toBe(200)
    expect(p.html).toContain('<h1>Big Van</h1>')
    expect(p.html).toContain('241-XX-101')
    expect(p.html).toContain('href="https://example.com/ins.pdf"')
    expect(p.html).toContain('Good to ')
    expect(p.html).toMatch(/class="bad">Ran out /)
    for (const hidden of ['Tyres', 'Luton', 'Alarm code', 'Motor tax</dt>']) expect(p.html).not.toContain(hidden)
    expect(p.headers['cache-control']).toBe('no-store')
    expect(p.headers['x-robots-tag']).toBe('noindex')
    expect(p.headers['content-security-policy']).toContain(scriptHash(VEHICLE_SCRIPT))
  })

  it('opens nothing for a code made up, one replaced, or a vehicle that has been retired', async () => {
    const { app, send, codes, page, post } = await yard()
    const before = (await codes()).van!
    expect((await page(`/v/${'0'.repeat(32)}`)).status).toBe(404)
    expect((await post(`/v/${'0'.repeat(32)}/faults`, { id: 'fault-0001', note: 'x', safe: 'yes', sender: 'A' })).status).toBe(404)
    const res = await app.inject({ method: 'POST', url: '/api/vehicles/van/new-page' })
    expect(res.statusCode).toBe(200)
    const now = (await codes()).van!
    expect(now).not.toBe(before)
    expect((await page(before)).html).toContain("This code doesn't open a vehicle any more")
    expect((await page(now)).status).toBe(200)
    await send(m('vehicle.archive', { id: 'van', archived: true }))
    expect((await page(now)).status).toBe(404)
    expect(Object.keys(await codes())).toEqual(['luton'])
  })

  it('keeps its code out of what devices are sent, and out of the log', async () => {
    const { app, codes } = await yard()
    const code = (await codes()).van!.slice(3)
    expect((await app.inject({ url: '/api/sync/pull?after=0' })).body).not.toContain(code)
    expect(pathForLog(`/v/${code}/documents/x?m=1`)).toBe('/v/:token/documents/x')
  })
})

describe("a document sent from a vehicle's page", () => {
  it('arrives as one PDF, a page a photo, and shows in the vehicle only once it is filed, which moves the check on', async () => {
    const { send, codes, page, post, records, app } = await yard()
    const van = (await codes()).van!
    const sent = { id: 'from-page-1', kind: 'test', sender: '  Aoife   Brennan ' }
    const first = await post(`${van}/documents`, sent, [jpeg(), jpeg(1600, 1200)])
    expect(first).toMatchObject({ status: 303, to: `${van}?m=document-sent` })
    expect((await page(first.to!)).html).toContain('The office will check it and file it.')
    // The same form again, as a phone that lost the answer sends it: kept once.
    expect((await post(`${van}/documents`, sent, [jpeg()])).status).toBe(303)
    const [doc, ...more] = await records<VehicleDocument>('vehicleDocument')
    expect(more).toEqual([])
    expect(doc).toMatchObject({ id: 'from-page-1', vehicleId: 'van', kind: 'test', title: 'CVRT certificate', sender: 'Aoife Brennan', shown: false, checkedAt: null, file: { type: 'pdf' } })
    const file = await app.inject({ url: '/api/vehicle-documents/from-page-1/file' })
    expect(file.headers['content-type']).toBe('application/pdf')
    expect(pagesIn(file.rawPayload)).toBe(2)

    // Waiting: not on the page, and not opened by guessing its address.
    expect((await page(van)).html).not.toContain('CVRT certificate ›')
    expect((await page(`${van}/documents/from-page-1`)).status).toBe(404)
    await send(m('vehicleDocument.save', { id: 'from-page-1', vehicleId: 'van', kind: 'test', title: 'CVRT certificate', link: null, shown: true, runsOut: '2032-05-01' }))
    expect((await page(van)).html).toContain(`href="${van}/documents/from-page-1"`)
    const shown = await page(`${van}/documents/from-page-1`)
    expect(shown.status).toBe(200)
    expect(shown.headers['content-disposition']).toMatch(/^inline; filename="Big Van \(241-XX-101\) - CVRT certificate\.pdf"/)
    expect(shown.bytes.equals(file.rawPayload)).toBe(true)
    // Another vehicle's code doesn't open it.
    expect((await page(`${(await codes()).luton}/documents/from-page-1`)).status).toBe(404)
    const [van1] = (await records<{ id: string; checks: Record<string, unknown> }>('vehicle')).filter((v) => v.id === 'van')
    expect(van1!.checks.test).toEqual({ needed: true, expires: '2032-05-01' })
    expect((await records<VehicleDocument>('vehicleDocument'))[0]!.checkedAt).not.toBeNull()
  })

  it('is refused in words, with what was typed kept, when it has no file, two kinds of file, or no name', async () => {
    const { codes, post, records } = await yard()
    const at = `${(await codes()).van}/documents`
    const none = await post(at, { id: 'from-page-2', kind: 'receipt', sender: 'Cian <b>' })
    expect(none.status).toBe(422)
    expect(none.html).toContain('Take a photo of it, or choose the file.')
    expect(none.html).toContain('value="Cian &lt;b&gt;"')
    expect(none.html).toContain('<option value="receipt" selected>')
    expect(none.html).toContain('<details id="add-document" open>')
    expect((await post(at, { id: 'from-page-2', kind: 'receipt', sender: 'Cian' }, [jpeg(), PDF])).html).toContain('Send one PDF, or photos, not both together.')
    expect((await post(at, { id: 'from-page-2', kind: 'receipt', sender: 'Cian' }, [Buffer.from('<html><script>')])).html).toContain('web page')
    expect((await post(at, { id: 'from-page-2', kind: 'receipt', sender: ' ' }, [jpeg()])).html).toContain('Your name is needed')
    expect((await post(at, { id: 'from-page-2', kind: 'receipt', sender: 'Cian' }, Array.from({ length: 11 }, () => jpeg()))).html).toContain('Send up to 10 photos')
    expect((await post(at, { id: 'from-page-2', kind: 'passport', sender: 'Cian' }, [jpeg()])).html).toContain('Choose what the document is.')
    expect(await records('vehicleDocument')).toEqual([])
    // A PDF goes in as it came.
    expect((await post(at, { id: 'from-page-3', kind: 'receipt', sender: 'Cian' }, [PDF])).status).toBe(303)
    expect(await records('vehicleDocument')).toMatchObject([{ kind: 'receipt', title: 'Receipt', file: { type: 'pdf', bytes: PDF.length } }])
  })

  it('waits for the storage: with nowhere to keep files the page takes faults in words and offers no more', async () => {
    const { codes, page, post, records } = await yard({ store: false })
    const van = (await codes()).van!
    const p = await page(van)
    expect(p.html).not.toContain('Add a document')
    expect(p.html).not.toContain('type="file"')
    expect((await post(`${van}/documents`, { id: 'from-page-4', kind: 'receipt', sender: 'Cian' }, [PDF])).status).toBe(422)
    expect((await post(`${van}/faults`, { id: 'fault-0002', note: 'Wiper torn', safe: 'yes', sender: 'Cian' })).status).toBe(303)
    expect(await records('vehicleFault')).toHaveLength(1)
  })
})

describe('a fault', () => {
  it('logged on the page is on it until it is fixed, and is told to whoever looks after the vehicles', async () => {
    const { app, db, send, codes, page, post, records } = await yard()
    const van = (await codes()).van!
    const fault = { id: 'fault-0001', note: 'Brakes grinding', safe: 'no', sender: 'Cian' }
    const first = await post(`${van}/faults`, fault, [jpeg()])
    expect(first).toMatchObject({ status: 303, to: `${van}?m=not-safe` })
    expect((await page(first.to!)).html).toContain("Don't drive it: ring the office now")
    expect((await post(`${van}/faults`, fault, [jpeg()])).status).toBe(303)
    const faults = await records<VehicleFault>('vehicleFault')
    expect(faults).toMatchObject([{ id: 'fault-0001', vehicleId: 'van', note: 'Brakes grinding', safe: false, reporter: 'Cian', closedAt: null, file: { type: 'pdf' } }])
    const p = await page(van)
    expect(p.html).toContain('Not safe to drive')
    expect(p.html).toContain('Brakes grinding')
    // Who said it is for the office.
    expect(p.html).not.toContain('Cian')
    expect((await app.inject({ url: '/api/vehicle-faults/fault-0001/file' })).statusCode).toBe(200)
    const { rows } = await db.query<{ client_id: string; name: string }>(`SELECT client_id, name FROM mutations WHERE name LIKE 'vehicleFault.%'`)
    expect(rows).toEqual([{ client_id: 'server', name: 'vehicleFault.sent' }])

    await send(m('vehicleFault.close', { id: 'fault-0001', closed: true, repair: 'New pads' }))
    expect((await page(van)).html).not.toContain('Brakes grinding')
    expect(await records('vehicleFault')).toMatchObject([{ repair: 'New pads' }])
  })

  it('has to say what is wrong and whether it is safe to drive', async () => {
    const { codes, post } = await yard()
    const at = `${(await codes()).van}/faults`
    expect((await post(at, { id: 'fault-0003', note: ' ', safe: 'yes', sender: 'Cian' })).html).toContain('What is wrong is needed.')
    const unsaid = await post(at, { id: 'fault-0003', note: 'Lights', sender: 'Cian' })
    expect(unsaid.html).toContain("Say whether it's safe to drive.")
    expect(unsaid.html).toContain('>Lights</textarea>')
  })

  it('is turned away once thirty are waiting, so a code passed round can not fill the app', async () => {
    const { db, codes, post } = await yard()
    await db.query(`INSERT INTO vehicle_faults (id, vehicle_id, note, safe) SELECT 'f' || n, 'van', 'x', true FROM generate_series(1, 30) n`)
    const at = `${(await codes()).van}/faults`
    expect((await post(at, { id: 'fault-0004', note: 'One more', safe: 'yes', sender: 'Cian' })).html).toContain('Ring the office instead')
  })
})

describe('photos as one file', () => {
  it('turns away a picture that would open to more than the server should hold', async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.from([0, 0, 0x75, 0x30, 0, 0, 0x75, 0x30, 8, 6, 0, 0, 0])])
    expect(await asOneFile([png], 'x')).toHaveProperty('refused')
  })
})
