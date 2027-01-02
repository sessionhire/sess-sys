import { afterEach, describe, expect, it, vi } from 'vitest'
import { FASTEST_SECONDS, JOIN_LIMIT, OPEN_FOR_HOURS, OPEN_TOO_LONG } from '../src/applications/routes.ts'
import { sendJoin, server, staff, WINDOWS } from './people.ts'

/**
 * Applications to join the crew (ADR 0190): anyone can send one from /join while the office has it on; it waits for the
 * office, which takes the person on as an applicant or turns them down, which deletes what they sent. Bots are shown
 * the same thank-you and nothing is kept; nothing is ever sent to the person who applied.
 */

const FORM = { 'content-type': 'application/x-www-form-urlencoded' }
const PERSON = { phone: null, skills: [], dayRateCents: null, notes: '' }

afterEach(() => vi.useRealTimers())

const FILLED = {
  firstName: 'Aoife',
  lastName: 'Ní Bhriain',
  email: 'Aoife.NiBhriain@example.com',
  phone: '087 123 4567',
  skills: 'FOH, monitors / RF',
  rate: '€250',
  tradesAs: 'sole-trader',
  basedIn: 'Galway',
  about: 'Ten years on festivals.',
  agree: 'yes',
}

async function setUp(more: Parameters<typeof server>[0] = {}) {
  const { app, db } = await server(more)
  const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
  const apply = async (fields: Record<string, string>) => sendJoin(app, fields)
  const waiting = async () => (await db.query<{ id: string; email: string; phone: string; skills: string[]; day_rate_cents: number | null }>('SELECT id, email, phone, skills, day_rate_cents FROM applications ORDER BY applied_at')).rows
  return { app, db, colly, apply, waiting }
}

describe('applying to join the crew (ADR 0190)', () => {
  it('is closed until the office turns it on, and keeps nothing sent while closed', async () => {
    const { app, colly, apply, waiting } = await setUp()
    const page = await app.inject({ url: '/join' })
    expect(page.statusCode).toBe(200)
    expect(page.body).toContain("We're not taking applications here just now")
    expect(page.body).not.toContain('<form')
    expect((await apply(FILLED)).body).toContain("We're not taking applications here just now")
    expect(await waiting()).toEqual([])
    expect(await colly.send('applications.use', { on: true })).toMatchObject({ status: 'applied' })
    const open = await app.inject({ url: '/join' })
    expect(open.body).toContain('Send my application')
    expect(open.headers['cache-control']).toBe('no-store')
  })

  it('reads the mobile with the country picked beside it, and keeps the pick when a field needs fixing', async () => {
    const { colly, apply, waiting } = await setUp()
    await colly.send('applications.use', { on: true })
    const wrong = await apply({ ...FILLED, country: '44', phone: '07700 900123', agree: '' })
    expect(wrong.statusCode).toBe(422)
    expect(wrong.body).toContain('<option value="44" selected>United Kingdom +44</option>')
    expect(wrong.body).toContain('value="07700 900123"')
    await apply({ ...FILLED, country: '44', phone: '07700 900123' })
    expect((await waiting())[0]).toMatchObject({ phone: '+447700900123' })
  })

  it('offers roles to pick as pills: the price list, crew quoted in Current RMS and the usual AV ones, and reads the department from them', async () => {
    const { app, db, colly, apply, waiting } = await setUp()
    await colly.send('applications.use', { on: true })
    await db.query(`INSERT INTO role_prices (id, role, day_cents) VALUES ('r1', 'Desk Op', 30000)`)
    await db.query(`INSERT INTO rms_opportunities (id) VALUES (1)`)
    const lines = [
      ['Monitor Engineer - per day', 'Service'],
      ['Delivery & Collection', 'Service'],
      ['Crew Chief', 'Service'],
      ['MA3 Light', 'Rental'],
    ]
    for (const [i, [name, type]] of lines.entries()) await db.query(`INSERT INTO rms_lines (id, opportunity_id, name, transaction_type) VALUES ($1, 1, $2, $3)`, [i + 1, name, type])
    const page = await app.inject({ url: '/join' })
    expect(page.body).not.toContain('Your department')
    for (const role of ['Desk Op', 'Monitor Engineer', 'Crew Chief', 'Rigger', 'Laser tech']) expect(page.body).toContain(`<option value="${role}">`)
    for (const not of ['Delivery', 'MA3 Light']) expect(page.body).not.toContain(`<option value="${not}`)
    // The pills are the page's one script, let in by its hash and no other.
    expect(page.body).toContain('<script>')
    expect(String(page.headers['content-security-policy'])).toMatch(/script-src 'sha256-[^']+' 'sha256-[^']+' 'sha256-[^']+'/)
    // Nothing picked is a thing to fix; picked, the department is the one the roles name.
    expect((await apply({ ...FILLED, skills: '' })).body).toContain('Pick or type at least one thing you do')
    await apply({ ...FILLED, skills: 'Laser tech, Rigger, Laser programmer' })
    const { rows } = await db.query<{ department: string | null }>('SELECT department FROM applications')
    expect(rows[0]?.department).toBe('Lasers')
    expect((await waiting())[0]?.skills).toEqual(['Laser tech', 'Rigger', 'Laser programmer'])
  })

  it('keeps an application as the office will read it, and says thanks', async () => {
    const { colly, apply, waiting } = await setUp()
    await colly.send('applications.use', { on: true })
    const sent = await apply(FILLED)
    expect(sent.statusCode).toBe(303)
    expect(sent.headers.location).toBe('/join/thanks')
    const [a] = await waiting()
    expect(a).toMatchObject({ email: 'aoife.nibhriain@example.com', phone: '+353871234567', skills: ['FOH', 'monitors', 'RF'], day_rate_cents: 25000 })
    const seen = await colly.record<Record<string, unknown>>('application', a!.id)
    expect(seen).toMatchObject({ firstName: 'Aoife', lastName: 'Ní Bhriain', department: 'Audio', tradesAs: 'sole-trader', basedIn: 'Galway', about: 'Ten years on festivals.' })
    // The history says one came in, and keeps none of what they sent.
    const history = JSON.stringify(await colly.history())
    expect(history).toContain('An application to join came in from the Apply page')
    expect(history).not.toContain('Aoife')
  })

  it('says what to fix under each field, keeping what was typed', async () => {
    const { colly, apply, waiting } = await setUp()
    await colly.send('applications.use', { on: true })
    const res = await apply({ ...FILLED, email: 'not an email', phone: '12', rate: 'lots', agree: '' })
    expect(res.statusCode).toBe(422)
    expect(res.body).toContain('<title>Error: Apply to join our crew</title>')
    expect(res.body).toContain('4 things to fix before it can go')
    expect(res.body).toContain('id="email-error"')
    expect(res.body).toContain('id="phone-error"')
    expect(res.body).toContain('id="rate-error"')
    expect(res.body).toContain('id="agree-error"')
    expect(res.body).toContain('value="Ní Bhriain"')
    expect(await waiting()).toEqual([])
  })

  it('shows a bot the same thanks and keeps nothing: the hidden field filled, or sent too fast', async () => {
    const { app, colly, apply, waiting } = await setUp()
    await colly.send('applications.use', { on: true })
    expect((await apply({ ...FILLED, website: 'https://spam.example' })).body).toContain('Thanks for applying')
    // Sent from the page the moment it opened.
    const t = /name="t" value="([^"]+)"/.exec((await app.inject({ url: '/join' })).body)![1]!
    const fast = await app.inject({ method: 'POST', url: '/join', headers: FORM, payload: new URLSearchParams({ ...FILLED, t }).toString() })
    expect(fast.body).toContain('Thanks for applying')
    expect(await waiting()).toEqual([])
  })

  it('tells the time a form took by its own mark on the page, and gives the form back as typed where there is none (ADR 0388)', async () => {
    let ahead = 0
    const { app, colly, waiting } = await setUp({ join: { now: () => Date.now() + ahead } })
    await colly.send('applications.use', { on: true })
    const open = async () => /name="t" value="([^"]+)"/.exec((await app.inject({ url: '/join' })).body)![1]!
    const send = (t: string | undefined, fields: Record<string, string> = FILLED) =>
      app.inject({ method: 'POST', url: '/join', headers: FORM, payload: new URLSearchParams({ ...fields, ...(t === undefined ? {} : { t }) }).toString() })

    // A person's pace: opened, and sent once there has been time to type it.
    const fresh = await open()
    ahead += FASTEST_SECONDS * 1000
    expect((await send(fresh)).statusCode).toBe(303)
    expect(await waiting()).toHaveLength(1)

    // A time the page never gave, none at all, another's mark, or a page left open past a day: the form again as typed,
    // with nothing kept and nothing lost.
    const other = { ...FILLED, email: 'niamh@example.com', firstName: 'Niamh' }
    const old = await open()
    ahead += OPEN_FOR_HOURS * 3_600_000 + 1000
    for (const t of [String(Date.now() - 60_000), undefined, '', `${Date.now() - 60_000}.${fresh.split('.')[1]}`, `${fresh.split('.')[0]}.`, old]) {
      const back = await send(t, other)
      expect(back.statusCode, String(t)).toBe(422)
      expect(back.body).toContain('<title>Error: Apply to join our crew</title>')
      expect(back.body).toContain(OPEN_TOO_LONG)
      expect(back.body).toContain('value="Niamh"')
      expect(back.body).toContain('value="niamh@example.com"')
      expect(back.body).not.toContain('things to fix')
    }
    expect(await waiting()).toHaveLength(1)
    // Sent again straight from that page, it goes: the page's new time is already a person's pace.
    const again = /name="t" value="([^"]+)"/.exec((await send('', other)).body)![1]!
    expect((await send(again, other)).statusCode).toBe(303)
    expect((await waiting()).map((a) => a.email)).toEqual(['aoife.nibhriain@example.com', 'niamh@example.com'])
  })

  it(`keeps ${JOIN_LIMIT.max} from one address in an hour, and gives the next its form back with how long to wait (ADR 0388)`, async () => {
    let ahead = 0
    const { app, colly, waiting } = await setUp({ join: { now: () => Date.now() + ahead } })
    await colly.send('applications.use', { on: true })
    const from = (address: string) => ({ 'x-forwarded-for': address })
    const person = (n: number) => ({ ...FILLED, firstName: `Person${n}`, email: `person${n}@example.com` })
    // Fixing a field is not a send: any number of those, and the ten still go.
    for (let n = 0; n < 12; n++) expect((await sendJoin(app, { ...person(0), agree: '' }, from('203.0.113.7'))).statusCode).toBe(422)
    for (let n = 1; n <= JOIN_LIMIT.max; n++) expect((await sendJoin(app, person(n), from('203.0.113.7'))).statusCode, `person ${n}`).toBe(303)
    const next = await sendJoin(app, person(11), from('203.0.113.7'))
    expect(next.statusCode).toBe(429)
    expect(Number(next.headers['retry-after'])).toBeGreaterThan(3500)
    expect(next.headers['content-type']).toContain('text/html')
    expect(next.body).toContain('Too many tries from here just now. Wait an hour and try again.')
    expect(next.body).toContain('value="Person11"')
    expect(next.body).toContain('value="person11@example.com"')
    expect(await waiting()).toHaveLength(JOIN_LIMIT.max)
    // Someone elsewhere is not held up by it, and the hour passes.
    expect((await sendJoin(app, person(12), from('198.51.100.9'))).statusCode).toBe(303)
    ahead += 40 * 60_000
    const later = await sendJoin(app, person(11), from('203.0.113.7'))
    expect(later.statusCode).toBe(429)
    expect(later.body).toMatch(/Wait (20|21) minutes and try again\./)
    ahead += 21 * 60_000
    expect((await sendJoin(app, person(11), from('203.0.113.7'))).statusCode).toBe(303)
    expect(await waiting()).toHaveLength(JOIN_LIMIT.max + 2)
  })

  it('keeps one application an email: sent again, the newer replaces it', async () => {
    const { colly, apply, waiting } = await setUp()
    await colly.send('applications.use', { on: true })
    await apply(FILLED)
    await apply({ ...FILLED, email: 'aoife.nibhriain@EXAMPLE.com', rate: '300' })
    const all = await waiting()
    expect(all).toHaveLength(1)
    expect(all[0]!.day_rate_cents).toBe(30000)
  })

  it('takes someone on as an applicant at Level 0 with what they sent, and the application goes', async () => {
    const { db, colly, apply, waiting } = await setUp()
    await colly.send('applications.use', { on: true })
    await apply(FILLED)
    const [a] = await waiting()
    expect(await colly.send('application.take', { id: a!.id, personId: 'aoife' })).toMatchObject({ status: 'applied' })
    const person = await colly.record<Record<string, unknown>>('person', 'aoife')
    expect(person).toMatchObject({
      name: 'Aoife Ní Bhriain',
      kind: 'freelancer',
      email: 'aoife.nibhriain@example.com',
      phone: '+353871234567',
      department: 'Audio',
      level: 0,
      skills: ['FOH', 'monitors', 'RF'],
      dayRateCents: 25000,
      company: { as: 'sole-trader', name: '' },
    })
    expect(String(person.notes)).toContain('Based in Galway.')
    expect(String(person.notes)).toContain('Ten years on festivals.')
    expect(await waiting()).toEqual([])
    // Gone from the feed too: no device ever gets what they sent as an application again.
    const { rows } = await db.query<{ n: string }>(`SELECT count(*) AS n FROM changes WHERE entity = 'application' AND data IS NOT NULL`)
    expect(Number(rows[0]!.n)).toBe(0)
    // Taken on twice, from a second device that hadn't heard: refused, in words.
    expect(await colly.send('application.take', { id: a!.id, personId: 'aoife-2' })).toMatchObject({ status: 'rejected', reason: { message: 'That application has already been taken on or turned down.' } })
    expect(JSON.stringify(await colly.history())).toContain('Took Aoife Ní Bhriain on from their application, as an applicant')
  })

  it('deletes what someone turned down sent, everywhere the app reads it', async () => {
    const { db, colly, apply, waiting } = await setUp()
    await colly.send('applications.use', { on: true })
    await apply(FILLED)
    const [a] = await waiting()
    expect(await colly.send('application.drop', { id: a!.id })).toMatchObject({ status: 'applied' })
    expect(await waiting()).toEqual([])
    const { rows } = await db.query<{ data: string }>(`SELECT data::text FROM changes WHERE data IS NOT NULL`)
    expect(rows.map((r) => r.data).join(' ')).not.toContain('Galway')
    expect(JSON.stringify(await colly.history())).toContain('Turned down an application to join; what they sent was deleted')
  })

  it('is read by the office, and not by staff crew once roles are on', async () => {
    const { app, db, colly, apply } = await setUp()
    await colly.send('person.upsert', { id: 'colly', name: 'Colly Hewson', kind: 'staff', email: 'colly@sessionhire.com', ...PERSON })
    await colly.send('person.upsert', { id: 'sean', name: 'Seán Ó Briain', kind: 'staff', email: 'sean@sessionhire.com', ...PERSON })
    await colly.send('person.role', { id: 'colly', role: 'director' })
    await colly.send('applications.use', { on: true })
    await apply(FILLED)
    const sean = await staff(app, db, 'Sean Briain', WINDOWS, 'crew-0001')
    const pulled = async (who: { cookies: Record<string, string> }) =>
      (await app.inject({ url: '/api/sync/pull?after=0', cookies: who.cookies })).json().changes.filter((c: { entity: string }) => c.entity === 'application')
    expect(await pulled(colly)).toHaveLength(1)
    expect(await pulled(sean)).toEqual([])
    expect(await sean.send('application.drop', { id: 'anything' })).toMatchObject({ status: 'rejected', reason: { code: 'forbidden' } })
  })

  it('says when one sent again adds payment details, or takes them off, and when its mobile changed (ADR 0360)', async () => {
    const { colly, apply, waiting } = await setUp({ paymentKey: 'a test key' })
    await colly.send('applications.use', { on: true })
    const PAY = { ppsn: '1234567 fa', vatNumber: '', accountName: 'Aoife Ní Bhriain', iban: 'IE29 AIBK 9311 5212 3456 78', bic: 'aibkie2d' }
    // None is a value like any other: details added to an application that had none are said, and taken off one that
    // had some; and the card is told when the mobile isn't the one it had, as that is the number to ring.
    const NONE = { email: 'cian@example.com', firstName: 'Cian', lastName: 'Byrne' }
    await apply({ ...FILLED, ...NONE })
    const cian = (await waiting()).find((w) => w.email === 'cian@example.com')!
    await apply({ ...FILLED, ...NONE })
    expect(await colly.record('application', cian.id)).not.toHaveProperty('paymentChanged')
    await apply({ ...FILLED, ...NONE, ...PAY, phone: '085 555 0199' })
    expect(await colly.record('application', cian.id)).toMatchObject({ paymentChanged: true, phoneChanged: true, paymentGiven: true })
    const NIAMH = { email: 'niamh@example.com', firstName: 'Niamh', lastName: 'Daly' }
    await apply({ ...FILLED, ...NIAMH, ...PAY })
    const niamh = (await waiting()).find((w) => w.email === 'niamh@example.com')!
    await apply({ ...FILLED, ...NIAMH })
    const off = await colly.record('application', niamh.id)
    expect(off).toMatchObject({ paymentChanged: true })
    expect(off).not.toHaveProperty('phoneChanged')
    expect(off).not.toHaveProperty('paymentGiven')
  })

  it('asks for payment details only while they can be locked, keeps them locked and out of the feed, and moves them to the person taken on (ADR 0193)', async () => {
    const without = await setUp()
    await without.colly.send('applications.use', { on: true })
    expect((await without.app.inject({ url: '/join' })).body).not.toContain('For paying you')

    const { app, db, colly, apply, waiting } = await setUp({ paymentKey: 'a test key' })
    await colly.send('applications.use', { on: true })
    const asking = (await app.inject({ url: '/join' })).body
    expect(asking).toContain('For paying you (optional)')
    // What the law asks they be told as their details are taken (GDPR article 13), payment details included.
    expect(asking).toContain('How we look after your details')
    expect(asking).toContain('tell Revenue what we paid you')
    expect(asking).toContain('https://www.dataprotection.ie')
    const PAY = { ppsn: '1234567 fa', vatNumber: '', accountName: 'Aoife Ní Bhriain', iban: 'IE29 AIBK 9311 5212 3456 78', bic: 'aibkie2d' }
    // Each wrong one is said under it, and nothing is kept.
    const wrong = await apply({ ...FILLED, ...PAY, ppsn: '1234567X', iban: 'IE29 AIBK 9311 5212 3456 79' })
    expect(wrong.statusCode).toBe(422)
    expect(wrong.body).toContain("That isn&#39;t a PPS number")
    expect(wrong.body).toContain('That IBAN doesn&#39;t add up')
    await apply({ ...FILLED, ...PAY })
    const [a] = await waiting()
    const { rows: sealed } = await db.query<{ payment_sealed: string }>('SELECT payment_sealed FROM applications')
    expect(sealed[0]!.payment_sealed).toMatch(/^p1\./)
    expect(sealed[0]!.payment_sealed).not.toContain('1234567')
    expect(await colly.record('application', a!.id)).toMatchObject({ paymentGiven: true })
    const feed = async () => (await db.query<{ data: string }>(`SELECT data::text FROM changes WHERE data IS NOT NULL`)).rows.map((r) => r.data).join(' ')
    expect(await feed()).not.toMatch(/1234567 ?fa|aibk|93115212/i)

    // Sent again with the same payment details: said as sent again, with when the first came in, and nothing to ring about.
    expect(await colly.record('application', a!.id)).not.toHaveProperty('firstAppliedAt')
    await apply({ ...FILLED, ...PAY })
    const same = (await colly.record('application', a!.id)) as { firstAppliedAt?: string; paymentChanged?: boolean; appliedAt: string }
    expect(same.firstAppliedAt).toBeDefined()
    expect(same.firstAppliedAt! <= same.appliedAt).toBe(true)
    expect(same).not.toHaveProperty('paymentChanged')
    // Sent again with another account: only the email has to match, so the card is told they differ (user flows of
    // 24 November 2026, gap 9), never what changed, and it stays said however often it's sent after.
    await apply({ ...FILLED, ...PAY, iban: 'IE70BOFI90001712345678' })
    expect(await colly.record('application', a!.id)).toMatchObject({ paymentChanged: true, firstAppliedAt: same.firstAppliedAt })
    await apply({ ...FILLED, ...PAY, iban: 'IE70BOFI90001712345678' })
    expect(await colly.record('application', a!.id)).toMatchObject({ paymentChanged: true })
    expect(await feed()).not.toMatch(/1234567 ?fa|aibk|bofi|93115212|90001712/i)
    await apply({ ...FILLED, ...PAY })
    expect(await colly.record('application', a!.id)).not.toHaveProperty('phoneChanged')

    await colly.send('application.take', { id: a!.id, personId: 'aoife' })
    const ask = (full = false) => app.inject({ url: `/api/people/aoife/payment${full ? '?full=1' : ''}`, cookies: colly.cookies })
    expect((await ask()).json()).toMatchObject({
      kept: true,
      full: false,
      details: { ppsn: '••••••7FA', accountName: 'Aoife Ní Bhriain', iban: 'IE•• •••• … 5678', bic: 'AIBKIE2D' },
      changedBy: 'The Apply page',
    })
    expect((await ask(true)).json()).toMatchObject({ full: true, details: { ppsn: '1234567FA', iban: 'IE29AIBK93115212345678' } })
    expect(JSON.stringify(await colly.history())).toContain("Looked at Aoife Ní Bhriain's payment details in full")

    // The office changes them, or takes them off; a wrong one is turned back, saying which.
    const put = (body: Record<string, string>) => app.inject({ method: 'PUT', url: '/api/people/aoife/payment', cookies: colly.cookies, payload: body })
    expect((await put({ ...PAY, iban: 'IE00' })).json()).toMatchObject({ errors: { iban: expect.stringContaining('IBAN') } })
    expect((await put({ ...PAY, vatNumber: 'ie 1234567t' })).json()).toMatchObject({ kept: true, details: { vatNumber: 'IE1234567T' } })
    expect(JSON.stringify(await colly.history())).toContain("Changed Aoife Ní Bhriain's payment details")
    expect((await put({})).json()).toMatchObject({ kept: false })
    expect((await db.query('SELECT 1 FROM payment_details')).rows).toEqual([])
    expect(await feed()).not.toMatch(/1234567 ?fa|aibk|93115212/i)
  })

  it('shows payment details only to those who see money (ADR 0193)', async () => {
    const { app, db, colly } = await setUp({ paymentKey: 'a test key' })
    await colly.send('person.upsert', { id: 'colly', name: 'Colly Hewson', kind: 'staff', email: 'colly@sessionhire.com', ...PERSON })
    await colly.send('person.upsert', { id: 'sean', name: 'Seán Ó Briain', kind: 'staff', email: 'sean@sessionhire.com', department: 'Audio', ...PERSON })
    await colly.send('person.role', { id: 'colly', role: 'director' })
    await colly.send('person.role', { id: 'sean', role: 'head' })
    const sean = await staff(app, db, 'Sean Briain', WINDOWS, 'head-0001')
    expect((await app.inject({ method: 'PUT', url: '/api/people/sean/payment', cookies: colly.cookies, payload: { ppsn: '1234567T' } })).statusCode).toBe(200)
    expect((await app.inject({ url: '/api/people/sean/payment', cookies: sean.cookies })).statusCode).toBe(403)
    expect((await app.inject({ method: 'PUT', url: '/api/people/sean/payment', cookies: sean.cookies, payload: {} })).statusCode).toBe(403)

    // The office sees them masked and can type them afresh; only a director sees them in full or takes them off.
    await colly.send('person.upsert', { id: 'orla', name: 'Orla Kenny', kind: 'staff', email: 'orla@sessionhire.com', ...PERSON })
    await colly.send('person.role', { id: 'orla', role: 'office' })
    const orla = await staff(app, db, 'Orla Kenny', WINDOWS, 'office-0002')
    expect((await app.inject({ url: '/api/people/sean/payment', cookies: orla.cookies })).json()).toMatchObject({ kept: true, full: false, details: { ppsn: '•••••67T' } })
    const inFull = await app.inject({ url: '/api/people/sean/payment?full=1', cookies: orla.cookies })
    expect(inFull.statusCode).toBe(403)
    expect(inFull.json().error).toBe('Only a director can see payment details in full.')
    expect((await app.inject({ method: 'PUT', url: '/api/people/sean/payment', cookies: orla.cookies, payload: {} })).statusCode).toBe(403)
    expect((await app.inject({ method: 'PUT', url: '/api/people/sean/payment', cookies: orla.cookies, payload: { ppsn: '1234567FA' } })).statusCode).toBe(200)
    expect((await app.inject({ url: '/api/people/sean/payment?full=1', cookies: colly.cookies })).json()).toMatchObject({ full: true, details: { ppsn: '1234567FA' } })
  })

  it('turns a flood away once there are too many waiting', async () => {
    const { db, colly, apply } = await setUp()
    await colly.send('applications.use', { on: true })
    await db.query(
      `INSERT INTO applications (id, first_name, last_name, email, phone) SELECT 'a' || i, 'A', 'B', 'a' || i || '@example.com', '+353871234567' FROM generate_series(1, 300) AS i`
    )
    expect((await apply(FILLED)).body).toContain('We have more applications than we can read just now')
  })
})
