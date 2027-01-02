import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { KIT_LIMIT_USED, newId, READ_ENOUGH_TODAY, READS_A_DAY, STILL_READING, type ProductRead, type ProductReading } from '@sh/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dirStore } from '../src/backup/store.ts'
import type { Ask, Asked } from '../src/assistant/claude.ts'
import { ReadPace } from '../src/assistant/routes.ts'
import { flashOf, IPHONE, server, staff } from './people.ts'

/**
 * Adding many new products quickly (ADR 0203): anyone adds a product, which
 * waits to be looked over unless they run the stock; a photo is read by
 * Claude (stood in for here) with a web search or two, and what it says is
 * only ever offered; and a freelancer does the same from their link.
 */

const folders: string[] = []
afterEach(() => {
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true })
})

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('a made-up microphone')])
const PERSON = { phone: null, skills: [], dayRateCents: null, notes: '' }

const reading: ProductReading = {
  known: true,
  name: 'Shure SM58',
  maker: 'Shure',
  model: 'SM58',
  otherNames: ['58'],
  department: 'audio',
  category: 'Microphones',
  tracking: 'serialised',
  isCase: false,
  lengthM: null,
  weightKg: 0.3,
  powerW: null,
  rackMount: false,
  rackUnits: null,
  depthMm: null,
  valueEuro: 109,
  needsPat: false,
  sameAs: '',
  sure: 'sure',
  said: 'The label says Shure SM58; Shure’s page gives its weight.',
  sources: [{ title: 'Shure SM58', url: 'https://www.shure.com/en-GB/products/microphones/sm58' }],
  photoToTake: '',
}

const add = (id: string, name: string, more: Record<string, unknown> = {}) => ({ id, name, department: 'audio' as const, category: 'Microphones', tracking: 'serialised' as const, isCase: false, valueCents: null, notes: '', ...more })

async function company({ answer = reading as unknown, claude = true, wait = undefined as { until?: Promise<void> } | undefined } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sh-add-products-'))
  folders.push(dir)
  const asked: Asked[] = []
  const ask: Ask = async (a) => {
    asked.push(a)
    await wait?.until
    return { json: answer, model: 'claude-opus-5-5', inputTokens: 6_000, outputTokens: 800, searches: 2 }
  }
  const { app, db } = await server({ documentStore: dirStore(dir), ...(claude ? { claude: { apiKey: 'test', model: 'claude-opus-5-5', limitCents: 5_000, ask } } : {}) })
  const colly = await staff(app, db, 'Colly Hewson', IPHONE, 'phonec0ffee')
  const sean = await staff(app, db, 'Sean Walsh', IPHONE, 'phonebeef')
  for (const [id, name] of [
    ['colly', 'Colly Hewson'],
    ['sean', 'Sean Walsh'],
  ] as const)
    expect(await colly.send('person.upsert', { id, name, kind: 'staff', email: `${id}@sessionhire.com`, ...PERSON })).toMatchObject({ status: 'applied' })
  expect(await colly.send('person.upsert', { id: 'dara', name: 'Dara Kelly', kind: 'freelancer', email: null, ...PERSON })).toMatchObject({ status: 'applied' })
  const token = (await db.query<{ link_token: string }>('SELECT link_token FROM people WHERE id = $1', ['dara'])).rows[0]!.link_token
  const model = async (id: string) => (await db.query('SELECT name, to_check, to_finish, finish_by, weight_kg::float8 AS weight_kg, photo_key, length_m::float8 AS length_m, pat_months, aliases FROM models WHERE id = $1', [id])).rows[0]
  return { app, db, colly, sean, asked, dara: `/f/${token}`, model }
}

describe('adding products (ADR 0203)', () => {
  it('lets staff crew and freelancers add, not change; what they add waits to be looked over', async () => {
    const { colly, sean, model } = await company()
    expect(await colly.send('person.role', { id: 'colly', role: 'director' })).toMatchObject({ status: 'applied' })
    expect(await colly.send('person.role', { id: 'sean', role: 'crew' })).toMatchObject({ status: 'applied' })

    expect(await sean.send('model.add', add('sm58', 'Shure SM58', { aliases: ['58'], weightKg: 0.3 }))).toMatchObject({ status: 'applied' })
    expect(await model('sm58')).toMatchObject({ name: 'Shure SM58', to_check: true, aliases: ['58'] })
    // Adding isn't changing: that stays with whoever runs the stock.
    expect(await sean.send('model.update', { id: 'sm58', name: 'Shure SM58 vocal' })).toMatchObject({ status: 'rejected' })
    expect(await sean.send('model.create', add('beta', 'Shure Beta 58'))).toMatchObject({ status: 'rejected' })
    expect(await sean.send('model.checked', { id: 'sm58' })).toMatchObject({ status: 'rejected' })

    // Someone who runs the stock adds without it waiting, and looks over the rest.
    expect(await colly.send('model.add', add('e935', 'Sennheiser e935'))).toMatchObject({ status: 'applied' })
    expect(await model('e935')).toMatchObject({ to_check: false })
    expect(await colly.send('model.checked', { id: 'sm58' })).toMatchObject({ status: 'applied' })
    expect(await model('sm58')).toMatchObject({ to_check: false })

    // A name taken is turned down, as on New product.
    expect(await sean.send('model.add', add('sm58b', 'shure sm58'))).toMatchObject({ status: 'rejected' })
  })

  it('flags what the office adds for the warehouse to finish (ADR 0224)', async () => {
    const { colly, sean, model } = await company()
    expect(await colly.send('person.role', { id: 'colly', role: 'director' })).toMatchObject({ status: 'applied' })
    expect(await colly.send('person.role', { id: 'sean', role: 'crew' })).toMatchObject({ status: 'applied' })

    // Added by someone who makes jobs: on the warehouse's To finish list, with who added it.
    expect(await colly.send('model.create', add('dl32', 'Midas DL32'))).toMatchObject({ status: 'applied' })
    expect(await model('dl32')).toMatchObject({ to_finish: true, to_check: false })
    expect((await model('dl32'))!.finish_by).toMatch(/@/)
    expect(await colly.send('model.add', add('e935', 'Sennheiser e935'))).toMatchObject({ status: 'applied' })
    expect(await model('e935')).toMatchObject({ to_finish: true })
    // Dry hire isn't ours to weigh or label.
    expect(await colly.send('model.create', add('led', 'Hired LED wall', { dryHire: true, supplier: 'Someone' }))).toMatchObject({ status: 'applied' })
    expect(await model('led')).toMatchObject({ to_finish: false })
    // What warehouse crew add waits to be looked over instead.
    expect(await sean.send('model.add', add('sm58', 'Shure SM58'))).toMatchObject({ status: 'applied' })
    expect(await model('sm58')).toMatchObject({ to_check: true, to_finish: false })

    // What warehouse crew fill in on one the office asked them to finish stands, with no look-over.
    expect(await sean.send('model.fill', { id: 'dl32', weightKg: 7.6, powerW: 100 })).toMatchObject({ status: 'applied' })
    expect(await model('dl32')).toMatchObject({ weight_kg: 7.6, to_check: false, to_finish: true })

    // Finished is stock's to say.
    expect(await sean.send('model.finished', { id: 'dl32' })).toMatchObject({ status: 'rejected' })
    expect(await colly.send('model.finished', { id: 'dl32' })).toMatchObject({ status: 'applied' })
    expect(await model('dl32')).toMatchObject({ to_finish: false, finish_by: '' })
  })

  it('gives the first photo of a product they added, and no other', async () => {
    const { app, colly, sean, model } = await company()
    expect(await colly.send('person.role', { id: 'colly', role: 'director' })).toMatchObject({ status: 'applied' })
    expect(await colly.send('person.role', { id: 'sean', role: 'crew' })).toMatchObject({ status: 'applied' })
    expect(await sean.send('model.add', add('sm58', 'Shure SM58'))).toMatchObject({ status: 'applied' })
    expect(await colly.send('model.create', add('ours', 'Old desk'))).toMatchObject({ status: 'applied' })
    const put = (id: string) =>
      app.inject({ method: 'POST', url: `/api/models/${id}/photo?client=phonebeef`, cookies: sean.cookies, headers: { 'content-type': 'application/octet-stream' }, payload: JPEG })
    expect((await put('sm58')).statusCode).toBe(200)
    expect((await model('sm58'))?.photo_key).toBeTruthy()
    // Not a second time, nor taking one down.
    expect((await put('sm58')).statusCode).toBe(403)
    // A product on the list without a photo gets its first from a photo of it (ADR 0219), and waits to be looked over; not a second.
    expect((await model('ours'))?.to_check).toBe(false)
    expect((await put('ours')).statusCode).toBe(200)
    expect((await model('ours'))?.to_check).toBe(true)
    expect((await put('ours')).statusCode).toBe(403)
    expect((await app.inject({ method: 'DELETE', url: '/api/models/sm58/photo?client=phonebeef', cookies: sean.cookies })).statusCode).toBe(403)
  })

  it('reads a photo with Claude, with web searches counted, only once Claude is on', async () => {
    const { app, colly, asked, db } = await company()
    await colly.send('model.create', add('y10p', 'd&b Y10P'))
    const read = () =>
      app.inject({ method: 'POST', url: '/api/products/read', cookies: colly.cookies, payload: { photos: [{ type: 'image/jpeg', data: JPEG.toString('base64') }], typed: '' } })
    expect((await app.inject({ url: '/api/products/read', cookies: colly.cookies })).json()).toMatchObject({ ok: false })
    expect((await read()).statusCode).toBe(409)
    expect(asked).toHaveLength(0)

    expect(await colly.send('assistant.use', { on: true })).toMatchObject({ status: 'applied' })
    expect((await app.inject({ url: '/api/products/read', cookies: colly.cookies })).json()).toEqual({ ok: true })
    const res = await read()
    expect(res.statusCode).toBe(200)
    const got = res.json() as ProductRead
    expect(got.reading).toMatchObject({ name: 'Shure SM58', weightKg: 0.3, valueEuro: 109 })
    // Words and two searches: 6,000 in at $4 a million, 800 out at $20, and a cent a search.
    expect(got.cents).toBe(2 + 2 + 2)
    expect(asked[0]!.images).toHaveLength(1)
    expect(asked[0]!.searches).toBeGreaterThan(0)
    // It's told what's already on the list, so it can say an item is one of them.
    expect(asked[0]!.user).toContain('d&b Y10P')
    expect((await db.query(`SELECT kind, cost_cents FROM assistant_uses`)).rows[0]).toMatchObject({ kind: 'product', cost_cents: 6 })
    // Nothing to read is turned down before asking.
    expect((await app.inject({ method: 'POST', url: '/api/products/read', cookies: colly.cookies, payload: { photos: [], typed: '' } })).statusCode).toBe(400)
  })

  it('reads leniently: anything out of range is left for the person to fill in', async () => {
    const { app, colly } = await company({ answer: { ...reading, weightKg: -2, department: 'sound', sources: [{ title: 'x', url: 'javascript:alert(1)' }], tracking: 'lots' } })
    await colly.send('assistant.use', { on: true })
    const got = (await app.inject({ method: 'POST', url: '/api/products/read', cookies: colly.cookies, payload: { photos: [], typed: 'SM58' } })).json() as ProductRead
    expect(got.reading).toMatchObject({ weightKg: null, department: 'other', tracking: 'serialised', sources: [] })
  })
})

describe('several things in one photo, and kit already on the list (ADR 0219)', () => {
  it('reads each kind of item in a photo, with how many show and where; an answer of one item is a list of one', async () => {
    const desk = { ...reading, name: 'Allen & Heath SQ-5', maker: 'Allen & Heath', model: 'SQ-5', category: 'Mixing desks', weightKg: 14, seen: 1, box: { left: 0.1, top: 0.2, right: 0.6, bottom: 0.7 } }
    const mics = { ...reading, sameAs: 'Shure SM58', seen: 4, box: { left: 0.6, top: 0.5, right: 0.95, bottom: 0.9 } }
    const { app, colly, asked } = await company({ answer: { items: [desk, mics] } })
    await colly.send('assistant.use', { on: true })
    const got = (await app.inject({ method: 'POST', url: '/api/products/read', cookies: colly.cookies, payload: { photos: [{ type: 'image/jpeg', data: JPEG.toString('base64') }], typed: '' } })).json() as ProductRead
    expect(got.items).toHaveLength(2)
    expect(got.reading).toMatchObject({ name: 'Allen & Heath SQ-5' })
    expect(got.items[1]).toMatchObject({ name: 'Shure SM58', sameAs: 'Shure SM58', seen: 4, box: { left: 0.6, top: 0.5, right: 0.95, bottom: 0.9 } })
    // Told to list each kind of item, and not to search for what's on the list.
    expect(asked[0]!.system).toContain('list each kind of item')
    expect(asked[0]!.system).toContain('Search for an item that is already on the list (below) too')

    const one = await company()
    await one.colly.send('assistant.use', { on: true })
    const single = (await one.app.inject({ method: 'POST', url: '/api/products/read', cookies: one.colly.cookies, payload: { photos: [], typed: 'SM58' } })).json() as ProductRead
    expect(single.items).toHaveLength(1)
    expect(single.items[0]).toMatchObject({ name: 'Shure SM58', seen: 1, box: null })
  })

  it('fills in only what a product on the list has nothing for; filled by crew, it waits to be looked over', async () => {
    const { colly, sean, db } = await company()
    expect(await colly.send('person.role', { id: 'colly', role: 'director' })).toMatchObject({ status: 'applied' })
    expect(await colly.send('person.role', { id: 'sean', role: 'crew' })).toMatchObject({ status: 'applied' })
    expect(await colly.send('model.create', add('sm58', 'Shure SM58', { category: '', valueCents: 10_000, aliases: ['58'] }))).toMatchObject({ status: 'applied' })
    // Finished, so off the warehouse's To finish list (ADR 0224), where what crew fill in would stand.
    expect(await colly.send('model.finished', { id: 'sm58' })).toMatchObject({ status: 'applied' })
    expect(await sean.send('model.fill', { id: 'sm58', category: 'Microphones', valueCents: 10_900, weightKg: 0.3, aliases: ['58', 'Fifty-eight'] })).toMatchObject({ status: 'applied' })
    const row = (await db.query('SELECT category, value_cents, weight_kg::float8 AS weight_kg, aliases, to_check FROM models WHERE id = $1', ['sm58'])).rows[0]
    // Its value stays as it was; the rest was empty and is filled in.
    expect(row).toMatchObject({ category: 'Microphones', value_cents: 10_000, weight_kg: 0.3, aliases: ['58', 'Fifty-eight'], to_check: true })
    // Changing it is still stock's.
    expect(await sean.send('model.update', { id: 'sm58', weightKg: 1 })).toMatchObject({ status: 'rejected' })
  })
})

describe('adding products from a freelancer’s link (ADR 0203)', () => {
  const FORM = { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': IPHONE }

  it('is reached from their page, reads what they typed, and adds it with their name, to be looked over', async () => {
    const { app, colly, dara, model, db } = await company()
    await colly.send('assistant.use', { on: true })
    await colly.send('model.create', add('sm58-old', 'Shure SM58 Vocal Mic'))
    expect((await app.inject({ url: dara })).body).toContain('/add">Add products ›</a>')
    const start = await app.inject({ url: `${dara}/add` })
    expect(start.statusCode).toBe(200)
    expect(start.body).toContain('Photos of it')

    const id = newId()
    const check = await app.inject({ method: 'POST', url: `${dara}/add/read`, headers: FORM, payload: new URLSearchParams({ id, typed: 'shure 58' }).toString() })
    expect(check.statusCode).toBe(200)
    expect(check.body).toContain('value="Shure SM58"')
    expect(check.body).toContain('Suggested by Claude.')
    // What's already on the list that it might be, to choose instead.
    expect(check.body).toContain('Shure SM58 Vocal Mic')
    expect(check.body).toContain("It's this one")

    const fields = { id, name: 'Shure SM58', otherNames: '58', department: 'audio', category: 'Microphones', tracking: 'serialised', length: '', value: '109', weight: '0.3', power: '', units: '', depth: '', notes: '' }
    const added = await app.inject({ method: 'POST', url: `${dara}/add`, headers: FORM, payload: new URLSearchParams(fields).toString() })
    expect(added.statusCode).toBe(303)
    expect(await model(id)).toMatchObject({ name: 'Shure SM58', to_check: true })
    const { rows } = await db.query(`SELECT client_id FROM mutations WHERE name = 'model.add'`)
    expect(rows[0]).toMatchObject({ client_id: 'link:dara' })
    const after = await app.inject({ url: (added.headers.location as string).replace(/^https?:\/\/[^/]+/, '') })
    expect(flashOf(after.body)).toMatchObject({ ok: true, message: expect.stringContaining('Shure SM58 is on the stock list') })

    // Sent again, it's added once.
    expect((await app.inject({ method: 'POST', url: `${dara}/add`, headers: FORM, payload: new URLSearchParams(fields).toString() })).statusCode).toBe(303)
    expect((await db.query(`SELECT count(*)::int AS n FROM models WHERE name = 'Shure SM58'`)).rows[0]).toMatchObject({ n: 1 })
  })

  it('lists several things in one photo, adds the new and fills in what is on the list, in one go (ADR 0219)', async () => {
    const hazer = { ...reading, name: 'Chauvet Hurricane Haze 4D', maker: 'Chauvet', model: 'Hurricane Haze 4D', department: 'lighting', category: 'Hazers', otherNames: [], seen: 1, box: null }
    const mics = { ...reading, sameAs: 'Shure SM58', seen: 4, box: null }
    const { app, colly, dara, model, db } = await company({ answer: { items: [hazer, mics] } })
    await colly.send('assistant.use', { on: true })
    await colly.send('model.create', add('sm58', 'Shure SM58', { category: '' }))
    const id = newId()
    const list = await app.inject({ method: 'POST', url: `${dara}/add/read`, headers: FORM, payload: new URLSearchParams({ id, typed: 'a shelf' }).toString() })
    expect(list.statusCode).toBe(200)
    expect(list.body).toContain('2 things in this photo')
    expect(list.body).toContain('4 seen')
    expect(list.body).toContain('<option value="same:sm58" selected>Already on the list: Shure SM58</option>')
    expect(list.body).toContain('Add one new product')

    // One opened on its own is the usual form.
    const one = await app.inject({ url: `${dara}/add/one?${new URLSearchParams({ g: id, i: '0' })}` })
    expect(one.body).toContain('value="Chauvet Hurricane Haze 4D"')

    const done = await app.inject({ method: 'POST', url: `${dara}/add/several`, headers: FORM, payload: new URLSearchParams({ id, n0: 'Chauvet Hurricane Haze 4D', c0: 'add', n1: 'Shure SM58', c1: 'same:sm58' }).toString() })
    expect(done.statusCode).toBe(303)
    expect(await model(`${id}-0`)).toMatchObject({ name: 'Chauvet Hurricane Haze 4D', to_check: true })
    expect((await db.query('SELECT category, weight_kg::float8 AS weight_kg, value_cents, to_check FROM models WHERE id = $1', ['sm58'])).rows[0]).toMatchObject({ category: 'Microphones', weight_kg: 0.3, value_cents: 10_900, to_check: true })
    const after = await app.inject({ url: (done.headers.location as string).replace(/^https?:\/\/[^/]+/, '') })
    expect(flashOf(after.body)).toMatchObject({ ok: true, message: expect.stringContaining('One product added, 1 already on the list, with what it was missing filled in') })
    // The list is done with: sent again, it goes back to the start.
    expect((await app.inject({ method: 'POST', url: `${dara}/add/several`, headers: FORM, payload: new URLSearchParams({ id, c0: 'add' }).toString() })).statusCode).toBe(303)
    expect((await db.query(`SELECT count(*)::int AS n FROM models WHERE name = 'Chauvet Hurricane Haze 4D'`)).rows[0]).toMatchObject({ n: 1 })
  })

  it("fills in what a product on the list is missing when it's this one (ADR 0219)", async () => {
    const { app, colly, dara, db } = await company()
    await colly.send('assistant.use', { on: true })
    await colly.send('model.create', add('sm58', 'Shure SM58', { valueCents: 9_900 }))
    const id = newId()
    const check = await app.inject({ method: 'POST', url: `${dara}/add/read`, headers: FORM, payload: new URLSearchParams({ id, typed: 'shure 58' }).toString() })
    expect(check.body).toContain(`k=${id}`)
    const already = await app.inject({ url: `${dara}/add?${new URLSearchParams({ m: 'already', p: 'sm58', k: id })}` })
    expect(flashOf(already.body)).toMatchObject({ ok: true, message: expect.stringContaining('Filled in its weight and other names') })
    expect((await db.query('SELECT weight_kg::float8 AS weight_kg, value_cents, aliases FROM models WHERE id = $1', ['sm58'])).rows[0]).toMatchObject({ weight_kg: 0.3, value_cents: 9_900, aliases: ['58'] })
  })

  it('keeps what was typed when it is refused, and says why', async () => {
    const { app, dara, db } = await company({ claude: false })
    const page = await app.inject({ url: `${dara}/add` })
    // What a freelancer reads says what to do, and nothing of how the office has Claude set up (audit of 1 January 2027).
    expect(page.body).toContain("Photos can't be read just now. Type what it is and fill it in yourself.")
    for (const offices of ['ANTHROPIC', 'Railway', 'Admin ›', 'turned off', 'set up on the server']) expect(page.body, offices).not.toContain(offices)
    const refused = await app.inject({ method: 'POST', url: `${dara}/add`, headers: FORM, payload: new URLSearchParams({ id: newId(), name: 'XLR 10m', department: 'audio', tracking: 'bulk', length: '' }).toString() })
    expect(refused.statusCode).toBe(422)
    expect(flashOf(refused.body).message).toMatch(/Length box/)
    expect(refused.body).toContain('value="XLR 10m"')
    expect((await db.query(`SELECT count(*)::int AS n FROM models`)).rows[0]).toMatchObject({ n: 0 })
  })

  it('puts the photo it read on the product it adds', async () => {
    const { app, colly, dara, model } = await company()
    await colly.send('assistant.use', { on: true })
    const id = newId()
    const boundary = '----add' + newId()
    const part = (head: string, body: Buffer | string) => Buffer.concat([Buffer.from(`--${boundary}\r\n${head}\r\n\r\n`), Buffer.isBuffer(body) ? body : Buffer.from(body), Buffer.from('\r\n')])
    const payload = Buffer.concat([
      part('Content-Disposition: form-data; name="id"', id),
      part('Content-Disposition: form-data; name="typed"', ''),
      part('Content-Disposition: form-data; name="file"; filename="photo.jpg"\r\nContent-Type: image/jpeg', JPEG),
      Buffer.from(`--${boundary}--\r\n`),
    ])
    const check = await app.inject({ method: 'POST', url: `${dara}/add/read`, headers: { 'content-type': `multipart/form-data; boundary=${boundary}`, 'user-agent': IPHONE }, payload })
    expect(check.statusCode).toBe(200)
    expect(check.body).toContain('Its photo goes on it too.')
    const fields = { id, name: 'Shure SM58', department: 'audio', tracking: 'serialised' }
    expect((await app.inject({ method: 'POST', url: `${dara}/add`, headers: FORM, payload: new URLSearchParams(fields).toString() })).statusCode).toBe(303)
    expect((await model(id))?.photo_key).toBeTruthy()
  })
})

describe('one person’s photos, and the month (ADR 0359)', () => {
  const FORM = { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': IPHONE }
  const typed = (app: Awaited<ReturnType<typeof company>>['app'], dara: string, id: string, what: string) =>
    app.inject({ method: 'POST', url: `${dara}/add/read`, headers: FORM, payload: new URLSearchParams({ id, typed: what }).toString() })
  const photo = (app: Awaited<ReturnType<typeof company>>['app'], dara: string, id: string, file: Buffer) => {
    const boundary = '----add' + newId()
    const part = (head: string, body: Buffer | string) => Buffer.concat([Buffer.from(`--${boundary}\r\n${head}\r\n\r\n`), Buffer.isBuffer(body) ? body : Buffer.from(body), Buffer.from('\r\n')])
    const payload = Buffer.concat([
      part('Content-Disposition: form-data; name="id"', id),
      part('Content-Disposition: form-data; name="typed"', ''),
      part('Content-Disposition: form-data; name="file"; filename="photo.jpg"\r\nContent-Type: image/jpeg', file),
      Buffer.from(`--${boundary}--\r\n`),
    ])
    return app.inject({ method: 'POST', url: `${dara}/add/read`, headers: { 'content-type': `multipart/form-data; boundary=${boundary}`, 'user-agent': IPHONE }, payload })
  }

  it('keeps a share of the month for the office’s email: kit stops first', async () => {
    const { app, colly, dara, asked, db } = await company()
    await colly.send('person.role', { id: 'colly', role: 'director' })
    await colly.send('assistant.use', { on: true })
    const read = () => app.inject({ method: 'POST', url: '/api/products/read', cookies: colly.cookies, payload: { photos: [], typed: 'shure 58' } })
    expect((await read()).statusCode).toBe(200)
    // Four fifths of the month's $50 is used: photos, look-ups and prices wait, and the office is still read for.
    await db.query(`INSERT INTO assistant_uses (kind, model, cost_cents) VALUES ('product', 'claude-opus-5-5', 3994)`)
    expect((await app.inject({ url: '/api/products/read', cookies: colly.cookies })).json()).toEqual({ ok: false, why: KIT_LIMIT_USED })
    const no = await read()
    expect(no.statusCode).toBe(429)
    expect(no.json()).toEqual({ error: KIT_LIMIT_USED })
    expect((await app.inject({ url: '/api/assistant/price', cookies: colly.cookies })).json()).toMatchObject({ ok: false, leftCents: 0 })
    // The month's limit is the office's to know: the link says only that photos can't be read.
    const limited = (await app.inject({ url: `${dara}/add` })).body
    expect(limited).toContain("Photos can't be read just now. Type what it is and fill it in yourself.")
    expect(limited).not.toContain('this month')
    const before = asked.length
    await app.inject({ method: 'POST', url: '/api/assistant/enquiry', cookies: colly.cookies, payload: { text: 'Can we hire a PA for Saturday the 14th in Galway?' } })
    expect(asked).toHaveLength(before + 1)
  })

  it('reads one at a time for each person: a form sent twice is read once, and another waits', async () => {
    let done = () => {}
    const wait = { until: new Promise<void>((r) => (done = r)) }
    const { app, colly, dara, asked } = await company({ wait })
    await colly.send('assistant.use', { on: true })
    const id = newId()
    const first = typed(app, dara, id, 'shure 58')
    await vi.waitFor(() => expect(asked).toHaveLength(1))
    const again = typed(app, dara, id, 'shure 58')
    const other = await typed(app, dara, newId(), 'sennheiser e935')
    expect(other.statusCode).toBe(200)
    expect(other.body).toContain(`${STILL_READING} Fill it in yourself, or go back and try again.`)
    expect(other.body).toContain('value="sennheiser e935"')
    // Someone signed in is read for all the while: it's each person's own.
    const theirs = app.inject({ method: 'POST', url: '/api/products/read', cookies: colly.cookies, payload: { photos: [], typed: 'shure 58' } })
    await vi.waitFor(() => expect(asked).toHaveLength(2))
    const second = await app.inject({ method: 'POST', url: '/api/products/read', cookies: colly.cookies, payload: { photos: [], typed: 'shure 58' } })
    expect(second.statusCode).toBe(429)
    expect(second.json().error).toContain(STILL_READING)
    done()
    const [a, b] = await Promise.all([first, again])
    expect(a.body).toContain('value="Shure SM58"')
    expect(b.body).toBe(a.body)
    expect((await theirs).statusCode).toBe(200)
    expect(asked).toHaveLength(2)
    // Answered, the next is read.
    expect((await typed(app, dara, newId(), 'sennheiser e935')).body).toContain('Suggested by Claude.')
  })

  it('reads so many for one person in a day, and starts again the next', () => {
    const pace = new ReadPace()
    for (let n = 0; n < READS_A_DAY; n++) {
      expect(pace.begin('link:dara', '2027-01-04')).toBeUndefined()
      pace.end('link:dara')
    }
    expect(pace.begin('link:dara', '2027-01-04')).toEqual({ why: READ_ENOUGH_TODAY, wait: false })
    expect(pace.enough('link:dara', '2027-01-04')).toBe(READ_ENOUGH_TODAY)
    expect(pace.enough('user:colly', '2027-01-04')).toBeUndefined()
    expect(pace.begin('link:dara', '2027-01-05')).toBeUndefined()
  })

  it('takes so many forms from one link in ten minutes, and says so on the page', async () => {
    const { app, dara } = await company({ claude: false })
    for (let n = 0; n < 120; n++) expect((await typed(app, dara, newId(), '')).headers.location).toMatch(/\/add$/)
    const slow = await typed(app, dara, newId(), 'shure 58')
    expect(slow.statusCode).toBe(303)
    expect(slow.headers.location).toMatch(/\/add\?m=slow$/)
    const fields = { id: newId(), name: 'Shure SM58', department: 'audio', tracking: 'serialised' }
    expect((await app.inject({ method: 'POST', url: `${dara}/add`, headers: FORM, payload: new URLSearchParams(fields).toString() })).headers.location).toMatch(/\/add\?m=slow$/)
    expect(flashOf((await app.inject({ url: `${dara}/add?m=slow` })).body)).toMatchObject({ ok: false, message: expect.stringContaining("That's a lot in a short while") })
  })

  it('holds one send’s worth of photos for each link: the oldest is let go, and its product added without one', async () => {
    const { app, dara, model } = await company({ claude: false })
    const big = Buffer.concat([JPEG, Buffer.alloc(7 * 1024 * 1024)])
    const ids = [newId(), newId(), newId()]
    for (const id of ids) expect((await photo(app, dara, id, big)).body).toContain('Its photo goes on it too.')
    for (const [n, id] of ids.entries()) {
      const fields = { id, name: `Shure SM58 number ${n + 1}`, department: 'audio', tracking: 'serialised' }
      expect((await app.inject({ method: 'POST', url: `${dara}/add`, headers: FORM, payload: new URLSearchParams(fields).toString() })).statusCode).toBe(303)
    }
    expect((await model(ids[0]!))?.photo_key).toBeNull()
    expect((await model(ids[1]!))?.photo_key).toBeTruthy()
    expect((await model(ids[2]!))?.photo_key).toBeTruthy()
  })
})
