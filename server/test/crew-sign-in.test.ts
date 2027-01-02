import { GoogleError } from '../src/calendar/google.ts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { IN_APP_SCRIPT } from '../src/crew/in-app.ts'
import { WRONG_A_DAY, WRONG_A_DAY_ALL, WRONG_A_DAY_FROM } from '../src/crew/sign-in.ts'
import { describeDevice } from '../src/devices.ts'
import { readAlerts } from '../src/status-alerts.ts'
import { ANOTHER_SITE, scriptHash } from '../src/http.ts'
import { IPHONE, server, staff, WINDOWS } from './people.ts'

/**
 * Freelancers sign in to their own page with a code to their email
 * (ADR 0312): the page their link opens, at an address of its own that never
 * shows the link, and nothing else of the company's.
 */

const PERSON = { phone: null, skills: [], dayRateCents: null, notes: '' }
const FORM = { 'content-type': 'application/x-www-form-urlencoded' }

afterEach(() => vi.restoreAllMocks())

async function setUp({ on = true, mailbox = true }: { on?: boolean; mailbox?: boolean } = {}) {
  const { app, db } = await server()
  const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
  await colly.send('person.upsert', { id: 'dara', name: 'Dara Kelly', kind: 'freelancer', email: 'dara@example.com', ...PERSON, phone: '+353 87 123 4567' })
  await colly.send('person.upsert', { id: 'sile', name: 'Síle Ní Bhriain', kind: 'staff', email: 'sile@example.com', ...PERSON })
  if (on) expect(await colly.send('links.signIn', { on: true })).toMatchObject({ status: 'applied' })
  const sent: { to: string; code: string }[] = []
  if (mailbox) {
    vi.spyOn(app.assistantMailbox, 'sender').mockResolvedValue({ ok: true, token: 'key', account: 'operations@sessionhire.com' })
    vi.spyOn(app.assistantMailbox.gmail, 'send').mockImplementation(async (_t, raw) => {
      const text = raw.toString('utf8')
      sent.push({ to: text.match(/^To: (.*)$/m)![1]!.trim(), code: text.match(/^Subject: Your Session Hire code: (\d{6})/m)![1]! })
      return { id: 'm1', threadId: 't1' }
    })
  }
  const browser = () => {
    const jar = new Map<string, string>()
    const ask = async (method: 'GET' | 'POST', url: string, fields?: Record<string, string>, headers: Record<string, string> = {}) => {
      const res = await app.inject({
        method,
        url,
        headers: { ...(fields ? FORM : {}), 'user-agent': IPHONE, ...(jar.size ? { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {}), ...headers },
        ...(fields ? { payload: new URLSearchParams(fields).toString() } : {}),
      })
      for (const c of res.cookies) if (c.path === '/') (c.value ? jar.set(c.name, c.value) : jar.delete(c.name))
      return res
    }
    return { jar, get: (url: string) => ask('GET', url), post: (url: string, fields: Record<string, string> = {}, headers = {}) => ask('POST', url, fields, headers) }
  }
  /** A browser signed in as whoever has this address. */
  const signIn = async (who = 'dara@example.com') => {
    const b = browser()
    const before = sent.length
    await b.post('/signin', { who })
    expect(sent.length).toBe(before + 1)
    const res = await b.post('/signin/code', { who, code: sent.at(-1)!.code })
    expect(res.statusCode).toBe(303)
    expect(res.headers.location).toBe('/f/me')
    // The minute before another may be asked for.
    await db.query(`UPDATE crew_sign_in_codes SET sent_at = sent_at - interval '2 minutes'`)
    return b
  }
  const link = async (id: string) => (await db.query<{ link_token: string }>('SELECT link_token FROM people WHERE id = $1', [id])).rows[0]!.link_token
  return { app, db, colly, sent, browser, signIn, link }
}
const not = (code: string) => (code === '000000' ? '111111' : '000000')

describe('freelancers signing in with a code (ADR 0312)', () => {
  it('is off until the office turns it on: nothing sent, and no way in', async () => {
    const { browser, sent, colly, signIn } = await setUp({ on: false })
    expect((await browser().get('/signin')).body).toContain("isn't switched on")
    expect((await browser().post('/signin', { who: 'dara@example.com' })).body).toContain("isn't switched on")
    expect(sent).toEqual([])
    expect((await browser().get('/api/me')).json()).not.toHaveProperty('crew')
    await colly.send('links.signIn', { on: true })
    // Every device in the office is told, for the switch and the person's page.
    expect(await colly.record('setting', 'links')).toMatchObject({ crewSignIn: true })
    // Turned off again, someone signed in is not, and /link is the lost-link page as before.
    const dara = await signIn()
    expect((await dara.get('/f/me')).statusCode).toBe(200)
    await colly.send('links.signIn', { on: false })
    expect((await dara.get('/f/me')).headers.location).toBe('/signin')
    expect((await browser().get('/link')).statusCode).toBe(200)
  })

  it('lets them in by email, with the code going to it, and keeps them in', async () => {
    const { browser, sent, db } = await setUp()
    const dara = browser()
    const asked = await dara.post('/signin', { who: ' Dara@Example.com ' })
    expect(asked.statusCode).toBe(200)
    expect(asked.body).toContain('Type your code')
    expect(asked.body).not.toMatch(/ring (the office|them|us)|href="tel:/)
    expect(sent).toEqual([{ to: 'dara@example.com', code: expect.stringMatching(/^\d{6}$/) }])
    const wrong = await dara.post('/signin/code', { who: 'dara@example.com', code: not(sent[0]!.code) })
    expect(wrong.statusCode).toBe(422)
    expect(wrong.body).toContain('it has run out')
    const right = await dara.post('/signin/code', { who: 'dara@example.com', code: `${sent[0]!.code.slice(0, 3)} ${sent[0]!.code.slice(3)}` })
    expect(right.headers.location).toBe('/f/me')
    const set = String(right.headers['set-cookie'])
    expect(set).toContain('HttpOnly')
    expect(set).toContain(`Max-Age=${400 * 86_400}`)
    const page = await dara.get('/f/me')
    expect(page.body).toContain('Hi Dara')
    expect(page.body).toContain('signed in on this device as dara@example.com')
    expect((await dara.get('/signin')).headers.location).toBe('/f/me')
    expect((await dara.get('/api/me')).json()).toMatchObject({ crew: 'in' })
    expect((await browser().get('/api/me')).json()).toMatchObject({ crew: 'on' })
    // The code is spent.
    expect((await browser().post('/signin/code', { who: 'dara@example.com', code: sent[0]!.code })).statusCode).toBe(422)
    // Used on another day, it lasts from that day.
    await db.query(`UPDATE crew_sessions SET last_seen_at = now() - interval '2 days', expires_at = now() + interval '1 day'`)
    expect(String((await dara.get('/f/me')).headers['set-cookie'])).toContain('sh_crew=')
    expect((await db.query<{ far: boolean }>(`SELECT expires_at > now() + interval '399 days' AS far FROM crew_sessions`)).rows).toEqual([{ far: true }])
  })

  it('sends no second code when a browser already signed in goes back to the form', async () => {
    const { signIn, sent } = await setUp()
    const dara = await signIn()
    expect((await dara.post('/signin', { who: 'dara@example.com' })).headers.location).toBe('/f/me')
    expect((await dara.post('/signin/code', { who: 'dara@example.com', code: '000000' })).headers.location).toBe('/f/me')
    expect(sent).toHaveLength(1)
  })

  it("carries what the phone apps need on each of their pages, and nowhere else, let in by the pages' policy (ADR 0315)", async () => {
    const { signIn, browser, link, app } = await setUp()
    const dara = await signIn()
    const has = (res: { body: string; headers: Record<string, unknown> }) => res.body.includes(IN_APP_SCRIPT) && String(res.headers['content-security-policy']).includes(scriptHash(IN_APP_SCRIPT))
    for (const url of ['/f/me', '/f/me/broken', '/f/me/sheet/none', '/signin']) expect(has(await (url === '/signin' ? browser() : dara).get(url)), url).toBe(true)
    expect(has(await browser().get(`/f/${await link('dara')}`))).toBe(true)
    // A file under a link goes as it is, and a page of someone else's has none of it.
    expect((await dara.get('/f/me/data.json')).body).not.toContain('Capacitor')
    expect((await app.inject('/privacy')).body).not.toContain('Capacitor')
  })

  it('names the phone app where the office sees who is signed in', () => {
    expect(describeDevice(`${IPHONE} SessionHireApp`)).toBe('Session Hire app on iPhone')
    expect(describeDevice('Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0 Mobile Safari/537.36 SessionHireApp')).toBe('Session Hire app on Android')
  })

  it('answers the same whoever it is asked about, and sends only to a freelancer', async () => {
    const { browser, sent, colly } = await setUp()
    const bodyFor = async (who: string) => (await browser().post('/signin', { who })).body.replaceAll(who, 'WHO')
    const known = await bodyFor('dara@example.com')
    expect(sent).toHaveLength(1)
    // Nobody's, and staff's (who have Google).
    for (const who of ['nobody@example.com', 'sile@example.com']) expect(await bodyFor(who)).toBe(known)
    await colly.send('person.archive', { id: 'dara', archived: true })
    expect(await bodyFor('dara@example.com')).toBe(known)
    expect(sent).toHaveLength(1)
    // Not an email, or a mobile, known or not, which codes don't go to yet.
    for (const who of ['<b>dara', '087 123 4567', '+353 85 999 9999']) {
      const neither = await browser().post('/signin', { who })
      expect(neither.statusCode).toBe(422)
      expect(neither.body).toContain('Codes only go to an email for now, not to a mobile')
      expect(neither.body).not.toContain('<b>dara')
    }
    expect(sent).toHaveLength(1)
  })

  it('never shows their link, on any page or in any address it sends them to', async () => {
    const { signIn, link, app, colly } = await setUp()
    const dara = await signIn()
    const token = await link('dara')
    const seen = new Set<string>()
    const next = ['/f/me']
    while (next.length) {
      const url = next.pop()!
      if (seen.has(url)) continue
      seen.add(url)
      const res = await dara.get(url)
      expect([url, res.statusCode]).toEqual([url, 200])
      expect(res.body, url).not.toContain(token)
      // There is no link to keep to themselves: each page says they're signed in instead.
      expect(res.body, url).not.toContain('Keep this link')
      if (String(res.headers['content-type']).includes('html')) expect(res.body, url).toContain('signed in on this device')
      for (const [, to] of res.body.matchAll(/(?:href|action)="([^"]*)"/g)) {
        const path = to!.replace(/^https?:\/\/[^/]+/, '').split('#')[0]!
        if (path.startsWith('/f/')) {
          expect(path, `on ${url}`).toMatch(/^\/f\/me(\/|\?|$)/)
          if (new RegExp(`href="${to!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`).test(res.body)) next.push(path)
        }
      }
    }
    expect([...seen].length).toBeGreaterThan(3)
    // A post goes back to it, and is theirs.
    const saved = await dara.post('/f/me/details', { phone: '087 765 4321', country: '353' })
    expect(saved.headers.location).toMatch(/^\/f\/me\?/)
    expect((await colly.record<{ phone: string }>('person', 'dara')).phone?.replace(/\s/g, '')).toBe('+353877654321')
    for (const url of ['/f/me/', '/f/me/nowhere', '/f/me/buy/']) expect((await dara.get(url)).headers.location).toMatch(/^\/f\/me/)
    // The link itself goes on working, for anyone who has it, with nothing about signing in.
    const byLink = await app.inject({ url: `/f/${token}` })
    expect(byLink.statusCode).toBe(200)
    expect(byLink.body).toContain('Keep this link to yourself')
    expect(byLink.body).not.toContain('/signin/out')
    const under = await app.inject({ url: `/f/${token}/broken` })
    expect(under.body).toContain('Keep this link to yourself: anyone with it can report as you.')
    expect(under.body).not.toContain('signed in on this device')
  })

  it('puts what they open down to them in Admin › Use (ADR 0324)', async () => {
    const { db, signIn } = await setUp()
    await (await signIn()).get('/f/me')
    await vi.waitFor(async () => expect((await db.query(`SELECT person_id, screen FROM use_screens WHERE who = 'link'`)).rows).toEqual([{ person_id: 'dara', screen: '/f/:token' }]))
  })

  it('opens their page and nothing of the app', async () => {
    const { signIn, app } = await setUp()
    const dara = await signIn()
    for (const url of ['/api/sync/pull?after=0', '/api/history', '/api/people/dara/crew-sign-ins']) expect((await dara.get(url)).statusCode).toBe(401)
    expect((await app.inject({ url: '/f/me' })).headers.location).toBe('/signin')
    expect((await app.inject({ method: 'POST', url: '/f/me/details', headers: FORM, payload: 'phone=1' })).headers.location).toBe('/signin')
  })

  it('needs no code of the link’s own once signed in, whatever other phones the link knows', async () => {
    const { signIn, colly, link, browser } = await setUp()
    await colly.send('links.check', { on: true })
    const url = `/f/${await link('dara')}`
    const known = browser()
    const res = await known.get(url)
    await known.get(url)
    expect(res.statusCode).toBe(200)
    expect((await (await signIn()).get('/f/me')).statusCode).toBe(200)
  })

  it('signs out here, and everywhere from the office, by a new link, and when the address is no longer theirs', async () => {
    const { signIn, colly, app, db } = await setUp()
    const open = async (b: Awaited<ReturnType<typeof signIn>>) => (await b.get('/f/me')).statusCode === 200
    const one = await signIn()
    const two = await signIn()
    expect((await one.post('/signin/out')).headers.location).toBe('/signin?out=1')
    expect([await open(one), await open(two)]).toEqual([false, true])

    const list = async () => (await app.inject({ url: '/api/people/dara/crew-sign-ins', cookies: colly.cookies })).json()
    expect(await list()).toEqual({ devices: [{ device: expect.stringContaining('iPhone'), since: expect.any(String), lastUsed: expect.any(String) }] })
    const out = await app.inject({ method: 'POST', url: '/api/people/dara/crew-sign-out', cookies: colly.cookies })
    expect(out.json()).toEqual({ ended: 1 })
    expect(await open(two)).toBe(false)
    expect(await list()).toEqual({ devices: [] })
    expect(JSON.stringify(await colly.history())).toContain('Signed Dara Kelly out')

    const three = await signIn()
    await colly.send('person.newLink', { id: 'dara' })
    expect(await open(three)).toBe(false)

    // A wrong address put right: whoever had it is out at once.
    const four = await signIn()
    await db.query(`UPDATE people SET email = 'other@example.com' WHERE id = 'dara'`)
    expect(await open(four)).toBe(false)
    const five = await signIn('other@example.com')
    // A new phone number leaves them in. A new address from the office, with the old one kept as one they're found by, and
    // they sign in again all the same (ADR 0356).
    expect(await colly.send('person.contact', { id: 'dara', phone: '+353 87 765 4321' })).toMatchObject({ status: 'applied' })
    expect(await open(five)).toBe(true)
    expect(await colly.send('person.upsert', { id: 'dara', name: 'Dara Kelly', kind: 'freelancer', email: 'dara.kelly@example.com', keepEmail: true, ...PERSON, phone: '+353 87 765 4321' })).toMatchObject({ status: 'applied' })
    expect(await open(five)).toBe(false)
    const six = await signIn('other@example.com')
    await colly.send('person.archive', { id: 'dara', archived: true })
    expect(await open(six)).toBe(false)
  })

  it('stops guessing: five tries a code, ten wrong a day for one person, a hundred for everyone', async () => {
    const { browser, sent, db } = await setUp()
    const who = 'dara@example.com'
    const b = browser()
    const later = () => db.query(`UPDATE crew_sign_in_codes SET sent_at = sent_at - interval '2 minutes'`)
    await b.post('/signin', { who })
    // Asked again inside the minute, no second email.
    await b.post('/signin', { who })
    expect(sent).toHaveLength(1)
    // All at once, they are counted one by one.
    await Promise.all(Array.from({ length: 5 }, () => b.post('/signin/code', { who, code: not(sent[0]!.code) })))
    expect((await b.post('/signin/code', { who, code: sent[0]!.code })).statusCode).toBe(422)
    await later()
    await b.post('/signin', { who })
    expect(sent).toHaveLength(2)
    for (let i = 5; i < WRONG_A_DAY - 1; i++) await b.post('/signin/code', { who, code: not(sent[1]!.code) })
    await b.post('/signin/code', { who, code: not(sent[1]!.code) })
    expect((await b.post('/signin/code', { who, code: sent[1]!.code })).statusCode).toBe(422)
    await later()
    await b.post('/signin', { who })
    expect(sent).toHaveLength(2)
    // The day after, they're let in.
    await db.query(`UPDATE link_code_events SET at = at - interval '25 hours'`)
    await b.post('/signin', { who })
    expect(sent).toHaveLength(3)
    await db.query(`INSERT INTO link_code_events (person_id, link_hash, kind) SELECT 'p' || n, 'sign-in', 'wrong' FROM generate_series(1, ${WRONG_A_DAY_ALL}) n`)
    expect((await b.post('/signin/code', { who, code: sent[2]!.code })).body).toContain('stopped until tomorrow')
    expect((await b.post('/signin', { who })).body).toContain('stopped until tomorrow')
  })

  it('stops the wrong codes from one address well before everyone’s, and tells the office when everyone’s has stopped (ADR 0388)', async () => {
    const { app, browser, sent, db, colly } = await setUp()
    await colly.send('person.upsert', { id: 'noel', name: 'Noel Byrne', kind: 'freelancer', email: 'noel@example.com', ...PERSON })
    await colly.send('person.upsert', { id: 'una', name: 'Úna Daly', kind: 'freelancer', email: 'una@example.com', ...PERSON })
    const check = async () => (await app.inject({ url: '/api/status?again=1', cookies: colly.cookies })).json().checks.find((c: { id: string }) => c.id === 'crew-sign-in')
    const bell = async () => {
      await app.statusWatch.look()
      return readAlerts(db)
    }
    expect(await check()).toMatchObject({ state: 'ok', says: 'With a code by email.' })
    const later = () => db.query(`UPDATE crew_sign_in_codes SET sent_at = sent_at - interval '2 minutes'`)
    const venue = { 'x-forwarded-for': '203.0.113.7' }
    const b = browser()
    // Two people's ten each from the one address: twenty, and that address is stopped.
    for (const who of ['dara@example.com', 'noel@example.com']) {
      for (let code = 0; code < WRONG_A_DAY / 5; code++) {
        await b.post('/signin', { who }, venue)
        const wrong = await Promise.all(Array.from({ length: 5 }, () => b.post('/signin/code', { who, code: not(sent.at(-1)!.code) }, venue)))
        expect(wrong.map((r) => r.statusCode)).toEqual([422, 422, 422, 422, 422])
        await later()
      }
    }
    expect(WRONG_A_DAY_FROM).toBe(2 * WRONG_A_DAY)
    await b.post('/signin', { who: 'una@example.com' }, venue)
    const stopped = await b.post('/signin/code', { who: 'una@example.com', code: sent.at(-1)!.code }, venue)
    expect(stopped.statusCode).toBe(429)
    expect(Number(stopped.headers['retry-after'])).toBeGreaterThan(80_000)
    expect(stopped.body).toContain('Too many wrong codes have been typed from this Wi-Fi or network today')
    expect(stopped.body).toContain('Use the link the office sent you')
    // Her code was never looked at, so it still signs her in from anywhere else; a right code never counts against an address.
    const elsewhere = await browser().post('/signin/code', { who: 'una@example.com', code: sent.at(-1)!.code }, { 'x-forwarded-for': '198.51.100.9' })
    expect(elsewhere.statusCode).toBe(303)
    expect(await check()).toMatchObject({ state: 'ok', says: 'With a code by email. 20 wrong codes typed in the last day.' })
    expect(await bell()).not.toContainEqual(expect.objectContaining({ id: 'crew-sign-in' }))

    // Everyone's, reached from many addresses: the office is told under Admin › Status and on a director's bell.
    await db.query(`INSERT INTO link_code_events (person_id, link_hash, kind) SELECT 'p' || n, 'sign-in', 'wrong' FROM generate_series(1, ${WRONG_A_DAY_ALL - 20}) n`)
    const said = await check()
    expect(said).toMatchObject({ state: 'bad' })
    expect(said.says).toContain('Stopped until tomorrow: 100 wrong codes were typed in a day')
    expect(said.todo).toContain('It starts again by itself')
    expect(await bell()).toContainEqual(expect.objectContaining({ id: 'crew-sign-in', name: 'Freelancers’ sign-in' }))
    await colly.send('links.signIn', { on: false })
    expect(await check()).toMatchObject({ state: 'off' })
  })

  it('sends six codes a day at most, and a code lasts 15 minutes', async () => {
    const { browser, sent, db } = await setUp()
    const who = 'dara@example.com'
    const b = browser()
    for (let i = 0; i < 8; i++) {
      await b.post('/signin', { who })
      await db.query(`UPDATE crew_sign_in_codes SET sent_at = sent_at - interval '2 minutes'`)
    }
    expect(sent).toHaveLength(6)
    await db.query(`UPDATE crew_sign_in_codes SET expires_at = now() - interval '1 second'`)
    expect((await b.post('/signin/code', { who, code: sent[5]!.code })).statusCode).toBe(422)
  })

  it('says when codes can’t be sent, and frees the minute when one didn’t go', async () => {
    const none = await setUp({ mailbox: false })
    const res = await none.browser().post('/signin', { who: 'nobody@example.com' })
    expect(res.statusCode).toBe(503)
    expect(res.body).toContain("can't send codes just now")

    // Gmail turned it down before taking it: it didn't go, so the minute is freed.
    const { app, browser, db } = await setUp()
    vi.spyOn(app.assistantMailbox.gmail, 'send').mockRejectedValue(new GoogleError('busy', 429, '', 'Gmail answered 429'))
    await browser().post('/signin', { who: 'dara@example.com' })
    await vi.waitFor(async () => expect((await db.query('SELECT 1 FROM crew_sign_in_codes')).rows).toEqual([]))
  })

  it('keeps a code whose email Gmail never answered for, since it may arrive (ADR 0362)', async () => {
    const { app, browser, db } = await setUp()
    const send = vi.spyOn(app.assistantMailbox.gmail, 'send').mockRejectedValue(new GoogleError('busy', 0, 'unanswered', "Gmail didn't answer"))
    await browser().post('/signin', { who: 'dara@example.com' })
    await vi.waitFor(() => expect(send).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 200))
    expect((await db.query('SELECT 1 FROM crew_sign_in_codes')).rows).toHaveLength(1)
  })

  it('takes no form posted from another site, which could sign a browser in as someone else', async () => {
    const { browser, sent } = await setUp()
    const who = 'dara@example.com'
    const b = browser()
    await b.post('/signin', { who }, { origin: 'http://localhost:80', host: 'localhost:80' })
    expect(sent).toHaveLength(1)
    const res = await b.post('/signin/code', { who, code: sent[0]!.code }, { origin: 'https://elsewhere.example' })
    expect(res.statusCode).toBe(403)
    expect(b.jar.has('sh_crew')).toBe(false)
  })

  it("takes a change, or a live line, only from the app's own pages (ADR 0358)", async () => {
    // Proves: a page on another site, a sister address included, can't have a signed-in browser change anything here.
    const { app, db, signIn, colly } = await setUp()
    const b = await signIn()
    const phone = async () => (await db.query<{ phone: string }>(`SELECT phone FROM people WHERE id = 'dara'`)).rows[0]!.phone
    const was = await phone()
    // A form on a page, as a browser sends it: it wants a page back, so the refusal is words and not the app's JSON.
    const details = (headers: Record<string, string>) => b.post('/f/me/details', { phone: '087 765 4321', country: 'IE' }, { accept: 'text/html,application/xhtml+xml', ...headers })

    // What a browser says of a page that isn't ours: a sister address, another site, a frame with no address of its own.
    for (const site of ['same-site', 'cross-site']) {
      const res = await details({ 'sec-fetch-site': site, origin: 'https://other.letissier.ie' })
      expect([site, res.statusCode]).toEqual([site, 403])
      expect(res.body).toBe(ANOTHER_SITE)
    }
    expect((await details({ 'sec-fetch-site': 'cross-site', origin: 'null' })).statusCode).toBe(403)
    // An older browser names the page's address instead.
    expect((await details({ origin: 'https://other.letissier.ie' })).statusCode).toBe(403)
    expect((await details({ origin: 'not an address' })).statusCode).toBe(403)
    expect(await phone()).toBe(was)
    // The app's own send says so as JSON, as its other refusals are.
    const push = await app.inject({ method: 'POST', url: '/api/sync/push', cookies: colly.cookies, headers: { 'sec-fetch-site': 'same-site' }, payload: { clientId: 'office-c0ffee', mutations: [] } })
    expect(push.statusCode).toBe(403)
    expect(push.json()).toEqual({ error: ANOTHER_SITE })
    await expect(app.injectWS('/api/sync/live', { headers: { cookie: Object.entries(colly.cookies).map(([k, v]) => `${k}=${v}`).join('; '), origin: 'https://other.letissier.ie' } })).rejects.toThrow('403')

    // Reading is as it was, so a link in an email or on another site still opens.
    expect((await app.inject({ url: '/f/me', headers: { cookie: [...b.jar].map(([k, v]) => `${k}=${v}`).join('; '), 'sec-fetch-site': 'cross-site' } })).statusCode).toBe(200)
    // What another app sends with a code of its own isn't a page of ours, and is judged by the code.
    const feed = await app.inject({ method: 'POST', url: '/venue-feed/not-a-code/plan', headers: { 'sec-fetch-site': 'cross-site', origin: 'https://pixels.example' }, payload: {} })
    expect(feed.statusCode).toBe(404)

    // Our own page, however the browser says it: by name, as typed or bookmarked, by its address, or as a page that gives no referrer.
    expect((await details({ 'sec-fetch-site': 'none' })).statusCode).toBe(303)
    expect(await phone()).not.toBe(was)
    for (const headers of [{ 'sec-fetch-site': 'same-origin', origin: 'null' }, { origin: 'http://localhost:80', host: 'localhost:80' }, { origin: 'null' }, {}] as Record<string, string>[])
      expect((await b.post('/f/me/details', { phone: '087 111 2222', country: 'IE' }, headers)).statusCode).toBe(303)
    const ws = await app.injectWS('/api/sync/live', { headers: { cookie: Object.entries(colly.cookies).map(([k, v]) => `${k}=${v}`).join('; '), 'sec-fetch-site': 'same-origin' } })
    ws.terminate()
  })
})
