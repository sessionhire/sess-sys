import { describe, expect, it } from 'vitest'
import { server, staff, WINDOWS } from './people.ts'

/**
 * Help with kit from a freelancer's private link (ADR 0248, step 2): the number on a label, or a product's name, to its
 * set-up notes, its manual and what fixed these before, with no sign-in. It never says who reported a fault.
 */

const PERSON = { phone: null, skills: [], dayRateCents: null, notes: '' }
const product = (id: string, name: string, more: Record<string, unknown> = {}) => ({ id, name, department: 'audio' as const, category: 'Consoles', tracking: 'serialised' as const, isCase: false, valueCents: 250000, notes: 'Office only: bought from Dave', ...more })

async function setUp() {
  const { app, db } = await server()
  const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
  await colly.send('person.upsert', { id: 'dara', name: 'Dara Kelly', kind: 'freelancer', email: null, department: 'Audio', ...PERSON })
  await colly.send('model.create', product('ql1', 'Yamaha QL1', { manualLink: 'https://usa.yamaha.com/files/ql1_en_om.pdf', setupNotes: 'Power from the UPS.\nDante: Primary port only.' }))
  await colly.send('model.create', product('ql5', 'Yamaha QL5'))
  expect(await colly.send('asset.add', { id: 'desk-1', modelId: 'ql1', number: 'SH-000042', serial: 'SECRET-SERIAL', placeId: null, caseId: null, notes: '', fromCount: false })).toMatchObject({ status: 'applied' })
  const at = (mins: number) => new Date(Date.now() - mins * 60_000).toISOString()
  await colly.send('fault.report', { id: 'f1', kind: 'damaged', assetId: 'desk-1', modelId: 'ql1', qty: 1, projectId: null, usable: false, note: "From Aoife Byrne's link: No Dante devices show up", at: at(90) })
  await colly.send('fault.update', { id: 'f1', repair: 'Secondary port was patched. Moved the cable to Primary.' })
  await colly.send('fault.close', { id: 'f1', outcome: 'fixed', at: at(60) })
  // One with nothing written about the repair, and one still open: neither helps the next person.
  await colly.send('fault.report', { id: 'f2', kind: 'damaged', assetId: 'desk-1', modelId: 'ql1', qty: 1, projectId: null, usable: true, note: 'Scratched lid', at: at(50) })
  await colly.send('fault.close', { id: 'f2', outcome: 'fixed', at: at(40) })
  await colly.send('fault.report', { id: 'f3', kind: 'damaged', assetId: 'desk-1', modelId: 'ql1', qty: 1, projectId: null, usable: true, note: 'Fader 3 sticks', at: at(30) })
  await colly.send('fault.update', { id: 'f3', repair: 'Waiting on a part' })
  const token = (await db.query<{ link_token: string }>('SELECT link_token FROM people WHERE id = $1', ['dara'])).rows[0]!.link_token
  const dara = `/f/${token}`
  const look = (q: Record<string, string>) => app.inject({ url: `${dara}/help?${new URLSearchParams(q)}` })
  return { app, db, dara, look }
}

describe('help with kit from a freelancer’s link', () => {
  it('is reached from their page, and a label’s number gives the notes, the manual and what fixed it before', async () => {
    const { app, dara, look } = await setUp()
    expect((await app.inject({ url: dara })).body).toMatch(/href="[^"]*\/help">Look it up ›<\/a>/)
    const empty = await app.inject({ url: `${dara}/help` })
    expect(empty.statusCode).toBe(200)
    expect(empty.body).toContain('Its number, from the label')
    expect(empty.body).not.toContain('id="found"')

    const res = await look({ number: 'sh 42' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toContain('no-store')
    expect(res.body).toContain('<h3>Yamaha QL1 <span>SH-000042</span></h3>')
    expect(res.body).toContain('<p class="setup-notes">Power from the UPS.<br>Dante: Primary port only.</p>')
    expect(res.body).toContain('<a class="sheet-link" href="https://usa.yamaha.com/files/ql1_en_om.pdf" target="_blank" rel="noreferrer noopener">Open the manual ›</a>')
    expect(res.body).toContain('Opens a PDF on usa.yamaha.com.')
    // What fixed it before, without who reported it; nothing of the open fault or the one with no repair written.
    expect(res.body).toContain('<b>No Dante devices show up</b><span>Fixed by: Secondary port was patched. Moved the cable to Primary.</span>')
    expect(res.body).not.toMatch(/Aoife|Scratched lid|Fader 3|Waiting on a part/)
    // Nothing of its value, its serial or the office's notes.
    expect(res.body).not.toMatch(/SECRET-SERIAL|bought from Dave|2,?500/)
    // On to reporting it, with its number already in the form.
    expect(res.body).toMatch(/href="[^"]*\/broken\?number=SH-000042">It's broken or missing: tell the warehouse ›<\/a>/)
    expect((await app.inject({ url: `${dara}/broken?number=SH-000042` })).body).toContain('name="number" autocomplete="off" placeholder="e.g. SH-001234" value="SH-000042"')
  })

  it('finds a product by its name or part of it, offers a choice when several match, and says so when nothing does', async () => {
    const { look } = await setUp()
    expect((await look({ product: 'yamaha ql1' })).body).toContain('<h3>Yamaha QL1</h3>')
    const plain = await look({ product: 'ql5' })
    expect(plain.body).toContain('<h3>Yamaha QL5</h3>')
    expect(plain.body).toContain('There are no set-up notes or manual for this yet.')
    const several = await look({ product: 'Yamaha' })
    expect(several.body).toContain('Which one?')
    const code = /help\?number=(\d{4})">Yamaha QL1 ›/.exec(several.body)?.[1]
    expect(code).toBeTruthy()
    // A product's own code, as on a bag of cables, opens the product.
    expect((await look({ number: code! })).body).toContain('<h3>Yamaha QL1</h3>')

    const none = await look({ number: 'SH-999999' })
    expect(none.statusCode).toBe(404)
    expect(none.body).toMatch(/aria-invalid="true" aria-describedby="number-error" value="SH-999999"><\/label><p class="field-error" id="number-error" role="alert">Nothing here has that number/)
    expect(none.body).toContain('<title>Error: Session Hire: help with kit</title>')
    const unknown = await look({ product: '100% <b>' })
    expect(unknown.statusCode).toBe(404)
    expect(unknown.body).toContain('There&#39;s no product called that.')
    expect(unknown.body).not.toContain('<b>"')
  })

  it('is nobody’s without their link', async () => {
    const { app } = await setUp()
    expect((await app.inject({ url: '/f/not-a-token/help?number=SH-000042' })).body).not.toContain('Yamaha')
  })
})
