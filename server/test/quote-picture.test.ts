import { addDays, irishToday, newId, screensMark, type CommandInput, type CommandName, type HistoryPage, type Mutation, type Quote, type QuoteLine } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { pgliteDb } from '../src/db.ts'
import { drawingForClient, modelForClient, placedIn } from '../src/finance/client-room.ts'

/**
 * A picture of a quote's LED screens in the venue (ADR 0326): put on a draft, kept with the version that goes, copied to the
 * next, and shown to the client only while it's of the screens on the quote, where the job is.
 */

let cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn()
  cleanup = []
})

const today = irishToday()
const m = <N extends CommandName>(name: N, args: CommandInput<N>): Mutation => ({ id: newId(), name, args, createdAt: new Date().toISOString() }) as Mutation
const SCREEN: QuoteLine = { id: 'screen-line', kind: 'kit', what: 'LED screen 5 × 3 m, ground stacked', ref: null, group: 'LED screen', qty: 1, days: 1, unitCents: 0, vat: '23', screen: { panel: 'panel', cols: 10, rows: 6, stands: 'ground' } }
const lines: QuoteLine[] = [SCREEN, { id: 'panels', kind: 'kit', what: 'LED panel', ref: null, group: 'LED screen', qty: 60, days: 1, unitCents: 2000, vat: '23', under: 'screen-line' }]
/** A grey JPEG of 32 by 18, as a browser makes one. */
const JPEG =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAASACABAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/AOgooooooooooooA/9k='

async function draft() {
  const db = await pgliteDb()
  const app = await buildApp({ db })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  await ok(
    app,
    m('venue.upsert', { id: 'hall', name: 'The Long Hall', address: '', notes: '' }),
    m('venue.upsert', { id: 'other', name: 'Elsewhere', address: '', notes: '' }),
    m('project.create', { id: 'gala', name: 'Autumn Gala', clientId: null, venueId: 'hall', status: 'enquiry', notes: '' }),
    m('phase.add', { id: 'show', projectId: 'gala', name: 'Show', start: addDays(today, 20), end: addDays(today, 20), venueId: null, notes: '' }),
    m('quote.save', { id: 'v1', projectId: 'gala', lines, discountPct: 0, notes: '' }),
    m('quoting.online', { on: true })
  )
  // The plan on the venue's page, without the storage its file would be in.
  await db.query(`INSERT INTO attachments (id, venue_id, kind, title, added_at) VALUES ('plan', 'hall', 'plan-3d', 'Main hall', now())`)
  const quote = async (id: string): Promise<Quote> =>
    (await app.inject({ url: '/api/sync/pull?after=0' })).json().changes.filter((c: { entity: string; id: string }) => c.entity === 'quote' && c.id === id).at(-1).data
  const put = (id: string, over: { mark?: string; plan?: string; jpeg?: string; turns?: string } = {}) =>
    app.inject({ method: 'POST', url: `/api/quotes/${id}/picture?client=office`, payload: { of: { plan: over.plan ?? 'plan', mark: over.mark ?? screensMark(lines), places: [{ x: 0, z: -9, up: 1.2, turn: 0 }], ...(over.turns ? { turns: over.turns, screens: [{ w: 5, h: 3, cols: 10, rows: 6, hung: false }] } : {}) }, jpeg: over.jpeg ?? JPEG } })
  const pdfHasPicture = async (id: string) => (await app.inject({ url: `/api/quotes/${id}/pdf` })).rawPayload.includes('/DCTDecode')
  return { app, db, quote, put, pdfHasPicture }
}

async function ok(app: FastifyInstance, ...mutations: Mutation[]) {
  const res = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations } })
  for (const r of res.json().results) expect(r, JSON.stringify(r)).toMatchObject({ status: 'applied' })
}

describe("a quote's picture of its screens in the venue (ADR 0326)", () => {
  it('goes on the draft, its PDF and the client’s link, says so in the history, and comes off', async () => {
    const { app, quote, put, pdfHasPicture } = await draft()
    expect(await pdfHasPicture('v1')).toBe(false)
    expect((await put('v1')).statusCode).toBe(200)
    expect((await quote('v1')).picture).toMatchObject({ plan: 'plan', venueId: 'hall', venue: 'The Long Hall', width: 32, height: 18, places: [{ x: 0, z: -9, up: 1.2, turn: 0 }] })
    const got = await app.inject({ url: '/api/quotes/v1/picture' })
    expect(got.headers['content-type']).toBe('image/jpeg')
    expect(got.rawPayload.toString('base64')).toBe(JPEG)
    expect(await pdfHasPicture('v1')).toBe(true)

    // A draft's link shows nothing, its picture neither.
    const link = `/q/${(await quote('v1')).acceptToken}`
    expect((await app.inject({ url: `${link}/picture` })).statusCode).toBe(404)
    await ok(app, m('quote.sent', { id: 'v1', on: today }))
    const page = await app.inject({ url: link })
    expect(page.body).toContain('The LED screen in The Long Hall')
    expect(page.body).toContain(`src="${link}/picture"`)
    expect((await app.inject({ url: `${link}/picture` })).headers['content-type']).toBe('image/jpeg')

    // Gone to the client, it stays as it was.
    expect((await put('v1')).statusCode).toBe(409)
    expect((await app.inject({ method: 'DELETE', url: '/api/quotes/v1/picture' })).statusCode).toBe(409)
    // A new version starts with its own copy, and taking that off leaves the one that went.
    await ok(app, m('quote.save', { id: 'v2', projectId: 'gala', lines, discountPct: 0, notes: '' }))
    expect((await quote('v2')).picture).toMatchObject({ venue: 'The Long Hall' })
    expect((await app.inject({ method: 'DELETE', url: '/api/quotes/v2/picture' })).statusCode).toBe(200)
    expect((await quote('v2')).picture).toBeUndefined()
    expect((await app.inject({ url: '/api/quotes/v2/picture' })).statusCode).toBe(404)
    expect((await app.inject({ url: '/api/quotes/v1/picture' })).statusCode).toBe(200)

    const { entries } = (await app.inject({ url: '/api/history?limit=50' })).json() as HistoryPage
    const said = entries.map((e) => (e as { text?: string; what?: string }).text ?? (e as { what?: string }).what ?? JSON.stringify(e))
    expect(said.some((s) => s.includes('Put a picture of its LED screens in The Long Hall on version 1 of the quote for Autumn Gala'))).toBe(true)
    expect(said.some((s) => s.includes('Took the picture of its LED screens off version 2 of the quote for Autumn Gala'))).toBe(true)
  })

  it('isn’t shown to the client once the screens or the venue have changed, and is again when they’re put back', async () => {
    const { app, put, pdfHasPicture } = await draft()
    expect((await put('v1')).statusCode).toBe(200)
    const save = (ls: QuoteLine[]) => ok(app, m('quote.save', { id: 'v1', projectId: 'gala', lines: ls, discountPct: 0, notes: '' }))
    await save([{ ...SCREEN, screen: { ...SCREEN.screen!, cols: 12 } }, lines[1]!])
    expect(await pdfHasPicture('v1')).toBe(false)
    await save([...lines, { id: 'van', kind: 'other', what: 'Van', ref: null, group: 'Transport', qty: 1, days: 1, unitCents: 9000, vat: '23' }])
    expect(await pdfHasPicture('v1')).toBe(true)
    await ok(app, m('project.update', { id: 'gala', name: 'Autumn Gala', clientId: null, venueId: 'other', status: 'enquiry', notes: '' }))
    expect(await pdfHasPicture('v1')).toBe(false)
    // And one of the old venue's plan can't be put on.
    const late = await put('v1')
    expect(late.statusCode).toBe(409)
    expect(late.json().error).toContain('isn’t at The Long Hall any more')
  })

  it('refuses what isn’t a picture, a plan that isn’t there, and screens the quote doesn’t have', async () => {
    const { put, quote } = await draft()
    expect((await put('v1', { jpeg: Buffer.from('%PDF-1.4 not a picture').toString('base64') })).statusCode).toBe(415)
    expect((await put('v1', { jpeg: '' })).statusCode).toBe(400)
    expect((await put('v1', { plan: 'no-such-plan' })).statusCode).toBe(404)
    expect((await put('nope')).statusCode).toBe(404)
    const other = await put('v1', { mark: '2:panel:10x6:ground' })
    expect(other.statusCode).toBe(409)
    expect(other.json().error).toContain('Wait for the quote to say Saved')
    expect((await quote('v1')).picture).toBeUndefined()
  })
})

describe('what the client can turn in 3D (ADR 0336)', () => {
  const HALL = {
    format: 'letissier/venue',
    version: 1,
    venue: { id: 'secret-hash', name: 'Main hall', kind: 'plan', fileName: 'SECRET survey.dwg', metresPerUnit: 0.001, origin: [20_000, 12_000], zUp: false, layers: [{ name: 'A-WALL', use: 'walls', height: 6 }, { name: 'SECRET ducts', use: 'lines', height: 0 }, { name: 'STAGE', use: 'platform', height: 1.2 }, { name: 'SECRET alarms', use: 'hidden', height: 0 }], secret: 'SECRET' },
    plan: ['A-WALL', 'SECRET ducts', 'STAGE', 'SECRET alarms'].map((name) => ({ name, lines: [{ points: [0, 0, 1, 0], closed: false }] })),
  }

  it('sends a drawing’s walls and stage and nothing else of it', () => {
    const file = Buffer.from(JSON.stringify(HALL))
    const sent = drawingForClient(file)
    expect(JSON.stringify(sent)).not.toMatch(/SECRET|secret|Main hall|A-WALL/)
    expect(sent.venue).toMatchObject({ metresPerUnit: 0.001, origin: [20_000, 12_000], layers: [{ name: 'Walls 1', use: 'walls', height: 6 }, { name: 'Stage 3', use: 'platform', height: 1.2 }] })
    expect(sent.plan).toHaveLength(2)
    // Its size put right is another place for the same metres.
    expect(placedIn(Buffer.from(JSON.stringify({ ...HALL, venue: { ...HALL.venue, metresPerUnit: 0.01 } })))).not.toBe(placedIn(file))
  })

  it('sends a model without its names', () => {
    const words = Buffer.from(JSON.stringify({ asset: { version: '2.0', extras: { 'letissier/venue': { version: 1, venue: { id: 'secret-hash', name: 'Main hall', kind: 'model', fileName: 'SECRET.glb', metresPerUnit: 1, origin: [0, 0], zUp: true, layers: [] } } } } }).padEnd(400))
    const head = Buffer.alloc(20)
    head.write('glTF', 0, 'latin1')
    head.writeUInt32LE(2, 4)
    head.writeUInt32LE(420, 8)
    head.writeUInt32LE(words.length, 12)
    head.writeUInt32LE(0x4e4f534a, 16)
    const sent = modelForClient(Buffer.concat([head, words])).toString('latin1')
    expect(sent).not.toMatch(/SECRET|secret|Main hall/)
    expect(sent).toContain('"zUp":true')
  })

  it('opens from the quote while it stands, and stops when the office says', async () => {
    const { app, db, quote, put } = await draft()
    expect((await put('v1', { turns: 'screens' })).statusCode).toBe(200)
    const link = `/q/${(await quote('v1')).acceptToken}`
    const drawing = () => app.inject({ url: `${link}/3d/drawing` })
    expect((await drawing()).statusCode).toBe(404)
    await ok(app, m('quote.sent', { id: 'v1', on: today }))
    expect((await app.inject({ url: link })).body).toContain(`href="${link}/3d"`)
    const page = await app.inject({ url: `${link}/3d` })
    expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(page.body).toContain('The LED screen in The Long Hall')
    // With no room round it, it stands on the floor.
    expect((await drawing()).json()).toMatchObject({ room: null, model: false, screens: [{ name: 'Autumn Gala', w: 5, h: 3, up: 0 }] })
    expect((await app.inject({ url: `${link}/3d/model` })).statusCode).toBe(404)
    // The 3D page is one page opened: what it fetches for itself, its drawing and the quote's picture, isn't another (audit of 1 January 2027).
    expect((await app.inject({ url: `${link}/picture` })).statusCode).toBe(200)
    await new Promise((r) => setTimeout(r, 50))
    expect((await db.query<{ screen: string }>(`SELECT DISTINCT screen FROM use_screens WHERE who = 'client' ORDER BY screen`)).rows.map((r) => r.screen)).toEqual(['/q/:token', '/q/:token/3d'])

    // On a version that has gone, too.
    const say = (turns: string) => app.inject({ method: 'POST', url: '/api/quotes/v1/picture/turns?client=office', payload: { turns } })
    expect((await say('everything')).statusCode).toBe(400)
    expect((await say('nothing')).statusCode).toBe(200)
    expect((await quote('v1')).picture).toMatchObject({ turns: 'nothing' })
    expect((await drawing()).statusCode).toBe(404)
    expect((await app.inject({ url: link })).body).not.toContain(`${link}/3d`)
    expect((await app.inject({ url: `${link}/3d` })).headers.location).toBe(link)
    expect((await say('screens')).statusCode).toBe(200)
    // Turned down, there's nothing more to look at.
    await ok(app, m('quote.answer', { id: 'v1', answer: 'declined', on: today }))
    expect((await drawing()).statusCode).toBe(404)
  })

  it('leaves a picture from before it as it was', async () => {
    const { app, quote, put } = await draft()
    expect((await put('v1')).statusCode).toBe(200)
    await ok(app, m('quote.sent', { id: 'v1', on: today }))
    expect((await app.inject({ url: `/q/${(await quote('v1')).acceptToken}` })).body).not.toContain('/3d')
  })
})
