import type { CompanyAccountsStatus } from '@sh/shared'
import { accountFlag } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { seal } from '../src/calendar/crypto.ts'
import { server, staff, WINDOWS } from './people.ts'

/**
 * Who holds a company email address (ADR 0221): the Workspace's accounts read from Google's directory beside Crew and
 * the app's own sign-ins, for the directors, with the ones worth a look flagged. Google is stood in for here.
 */

const SECRET = 'google-secret'
const PERSON = { phone: null, skills: [], dayRateCents: null, notes: '' }
const DAY = 86_400_000
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()

function fakeGoogle(users: object[], answer = 200) {
  const asked: string[] = []
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    asked.push(url)
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('https://oauth2.googleapis.com/token')) return json({ access_token: 'access', expires_in: 3600 })
    if (url.startsWith('https://oauth2.googleapis.com/revoke')) return json({})
    if (url.startsWith('https://admin.googleapis.com/admin/directory/v1/users')) {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer access')
      if (answer !== 200) return json({ error: { code: answer } }, answer)
      const page = new URL(url).searchParams.get('pageToken')
      // Two pages, to show the list is read to its end.
      return json(page ? { users: users.slice(1) } : { users: users.slice(0, 1), nextPageToken: 'next' })
    }
    return new Response('{}', { status: 404 })
  }) as typeof globalThis.fetch
  return { fetch, asked }
}

const USERS = [
  { id: '1', primaryEmail: 'colly@sessionhire.com', name: { fullName: 'Colly Hewson' }, isAdmin: true, lastLoginTime: ago(1), creationTime: ago(900) },
  { id: '2', primaryEmail: 'Orla@sessionhire.com', name: { fullName: 'Orla Kenny' }, lastLoginTime: ago(3), creationTime: ago(400) },
  { id: '3', primaryEmail: 'sean@sessionhire.com', name: { fullName: 'Seán Ryan' }, lastLoginTime: ago(200), creationTime: ago(700) },
  { id: '4', primaryEmail: 'operations@sessionhire.com', name: { fullName: 'Operations' }, lastLoginTime: ago(2), creationTime: ago(800) },
  { id: '5', primaryEmail: 'old@sessionhire.com', name: { fullName: 'Old Hand' }, suspended: true, lastLoginTime: ago(300), creationTime: ago(900) },
  { id: '6', primaryEmail: 'new@sessionhire.com', name: { fullName: 'New Starter' }, lastLoginTime: '1970-01-01T00:00:00.000Z', creationTime: ago(5) },
]

async function setUp(users = USERS, answer = 200) {
  const google = fakeGoogle(users, answer)
  const { app, db } = await server({ calendar: { clientId: 'client', clientSecret: SECRET, fetch: google.fetch, gapMs: 0, settleMs: 3_600_000, pollMs: 0 } })
  const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'colly-desk')
  await colly.send('person.upsert', { id: 'colly', name: 'Colly Hewson', kind: 'staff', email: 'colly@sessionhire.com', ...PERSON })
  await colly.send('person.role', { id: 'colly', role: 'director' })
  await colly.send('person.upsert', { id: 'orla', name: 'Orla Kenny', kind: 'staff', email: 'orla@sessionhire.com', ...PERSON })
  await colly.send('person.role', { id: 'orla', role: 'office' })
  const orla = await staff(app, db, 'Orla Kenny', WINDOWS, 'orla-desk')
  await colly.send('person.upsert', { id: 'sean', name: 'Seán Ryan', kind: 'staff', email: 'sean@sessionhire.com', ...PERSON })
  await colly.send('person.upsert', { id: 'gone', name: 'Gráinne Doyle', kind: 'staff', email: 'grainne@sessionhire.com', ...PERSON })
  const connect = () =>
    db.query(`INSERT INTO company_accounts_link (id, state, account_email, account_sub, refresh_token, connected_at) VALUES ('workspace', 'on', 'colly@sessionhire.com', 'colly-sub', $1, now())`, [
      seal(SECRET, 'refresh', 'colly-sub'),
    ])
  const look = async (): Promise<CompanyAccountsStatus> => {
    const res = await app.inject({ url: '/api/company-accounts', cookies: colly.cookies })
    expect(res.statusCode).toBe(200)
    return res.json()
  }
  return { app, db, colly, orla, google, connect, look }
}

describe('who holds a company email address (ADR 0221)', () => {
  it('is off until a director connects, and the office can’t see it or connect it', async () => {
    const { app, orla, look } = await setUp()
    expect(await look()).toMatchObject({ available: true, state: 'off', accounts: null })
    expect((await app.inject({ url: '/api/company-accounts', cookies: orla.cookies })).statusCode).toBe(403)
    expect((await app.inject({ url: '/api/company-accounts/connect', cookies: orla.cookies })).statusCode).toBe(403)
  })

  it('asks Google only to see the list of accounts', async () => {
    const { app, colly } = await setUp()
    const res = await app.inject({ url: '/api/company-accounts/connect', cookies: colly.cookies })
    expect(res.statusCode).toBe(302)
    const scope = new URL(res.headers.location as string).searchParams.get('scope')
    expect(scope).toBe('openid email https://www.googleapis.com/auth/admin.directory.user.readonly')
  })

  it('lists every account beside Crew and the app, flagging the ones worth a look', async () => {
    const { colly, connect, look, google } = await setUp()
    await connect()
    await colly.send('person.archive', { id: 'sean', archived: true })
    const s = await look()
    expect(google.asked.filter((u) => u.startsWith('https://admin.googleapis.com'))).toHaveLength(2)
    const by = Object.fromEntries((s.accounts ?? []).map((a) => [a.email, a]))
    expect(Object.keys(by)).toHaveLength(6)
    // In use: on Crew, signed in to Google and the app lately.
    expect(by['colly@sessionhire.com']).toMatchObject({ flag: null, admin: true, person: { id: 'colly' } })
    expect(by['colly@sessionhire.com']!.appSignIn).not.toBeNull()
    expect(by['orla@sessionhire.com']).toMatchObject({ flag: null, person: { id: 'orla', archived: false } })
    // Archived on Crew but still holding an address: the strongest sign someone has left.
    expect(by['sean@sessionhire.com']).toMatchObject({ flag: 'archived', appSignIn: null })
    // A shared mailbox is nobody on Crew.
    expect(by['operations@sessionhire.com']).toMatchObject({ flag: 'not-on-crew', person: null })
    // Suspended already: not flagged.
    expect(by['old@sessionhire.com']).toMatchObject({ flag: null, suspended: true })
    // Made last week and never used yet: not idle, but nobody on Crew.
    expect(by['new@sessionhire.com']).toMatchObject({ flag: 'not-on-crew', lastSignIn: null })
    // Staff on Crew with a company address Google doesn't have.
    expect(s.noAccount).toEqual([{ id: 'gone', name: 'Gráinne Doyle', email: 'grainne@sessionhire.com' }])
  })

  it('asks to connect again when Google refuses, and hands the key back on Disconnect', async () => {
    const { app, colly, connect, look, google } = await setUp(USERS, 403)
    await connect()
    const s = await look()
    expect(s).toMatchObject({ state: 'reconnect', accounts: null })
    expect(s.problem).toContain('Admin SDK API')
    const off = await app.inject({ method: 'POST', url: '/api/company-accounts/disconnect', cookies: colly.cookies })
    expect(off.json()).toMatchObject({ state: 'off', accounts: null })
    expect(google.asked.some((u) => u.startsWith('https://oauth2.googleapis.com/revoke'))).toBe(true)
  })
})

describe('accountFlag', () => {
  const now = new Date()
  const base = { suspended: false, archived: false, lastSignIn: ago(1), created: ago(500), person: { id: 'p', name: 'P', kind: 'staff' as const, archived: false } }
  it('flags an account unused for 60 days, or never used and older than that', () => {
    expect(accountFlag(base, now)).toBeNull()
    expect(accountFlag({ ...base, lastSignIn: ago(61) }, now)).toBe('idle')
    expect(accountFlag({ ...base, lastSignIn: null, created: ago(61) }, now)).toBe('idle')
    expect(accountFlag({ ...base, lastSignIn: null, created: ago(10) }, now)).toBeNull()
  })
  it('puts archived on Crew first, and never flags a suspended or archived account', () => {
    expect(accountFlag({ ...base, lastSignIn: ago(100), person: { ...base.person, archived: true } }, now)).toBe('archived')
    expect(accountFlag({ ...base, suspended: true, person: null }, now)).toBeNull()
    expect(accountFlag({ ...base, archived: true, person: null }, now)).toBeNull()
  })
})
