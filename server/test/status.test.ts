import { APP_VERSION, compareVersions, versionInChangelog, type SystemStatus } from '@sh/shared'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp, type AppOptions } from '../src/app.ts'
import { dirStore } from '../src/backup/store.ts'
import { pgliteDb } from '../src/db.ts'
import { outsideLooks, rolesCheck } from '../src/status.ts'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Admin › Status (ADR 0093): every check in words, what to do when one needs someone, the looks outside stood in
 * for, and a newer version on main than the server runs said plainly, since Railway has skipped merges before.
 */

const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const c of cleanup.splice(0).reverse()) await c()
})

const fuel = async () => ({ centsPerLitre: 214.8, month: 'October 2026', source: 'aa' })

async function server(options: Omit<AppOptions, 'db'> = {}) {
  const db = await pgliteDb()
  const app = await buildApp({ db, fuel, ...options })
  cleanup.push(() => db.close())
  cleanup.push(() => app.close())
  return app
}

const read = async (app: Awaited<ReturnType<typeof server>>, again = false) => {
  const res = await app.inject({ url: `/api/status${again ? '?again=1' : ''}` })
  expect(res.statusCode).toBe(200)
  return res.json() as SystemStatus
}
const check = (s: SystemStatus, id: string) => s.checks.find((c) => c.id === id)!

const bump = (v: string) => v.replace(/\d+$/, (n) => String(Number(n) + 1))

describe('the status of everything the app relies on (ADR 0093)', () => {
  it('says how each stands in words, and what to do about what is off', async () => {
    const app = await server({ outside: { maps: async () => {}, latest: async () => APP_VERSION } })
    const s = await read(app)
    expect(s.version).toBe(APP_VERSION)
    expect(s.checks.map((c) => c.id)).toEqual(['server', 'updates', 'database', 'sign-in', 'crew-sign-in', 'roles', 'errors', 'live', 'backups', 'storage', 'calendar', 'own-calendars', 'current-rms', 'claude', 'mailbox', 'phones', 'whatsapp', 'issues', 'fuel', 'maps'])
    expect(check(s, 'updates')).toMatchObject({ state: 'ok' })
    // Offers on WhatsApp (ADR 0125): not set up without Meta's token, and said what to set.
    expect(check(s, 'whatsapp')).toMatchObject({ state: 'off', todo: expect.stringMatching(/WHATSAPP_TOKEN/) })
    // Tests keep the database in memory, which the live app never should.
    expect(check(s, 'database')).toMatchObject({ state: 'bad', says: expect.stringMatching(/memory/), todo: expect.stringMatching(/DATABASE_URL/) })
    expect(check(s, 'sign-in')).toMatchObject({ state: 'bad', todo: expect.stringMatching(/GOOGLE_CLIENT_ID/) })
    // Freelancers signing in with a code (ADR 0312) is the office's to turn on; what it says when it stops itself is in crew-sign-in.test.ts.
    expect(check(s, 'crew-sign-in')).toEqual({ id: 'crew-sign-in', group: 'app', name: 'Freelancers’ sign-in', state: 'off', says: 'Turned off: freelancers open their page with their own link.' })
    expect(check(s, 'errors')).toMatchObject({ state: 'warn', todo: expect.stringMatching(/SENTRY_DSN/) })
    expect(check(s, 'backups')).toMatchObject({ state: 'bad', todo: expect.stringMatching(/BACKUP_S3_/) })
    expect(check(s, 'storage').state).toBe('bad')
    expect(check(s, 'calendar')).toMatchObject({ state: 'off' })
    expect(check(s, 'own-calendars')).toMatchObject({ state: 'off' })
    expect(check(s, 'current-rms')).toMatchObject({ state: 'off', todo: expect.stringMatching(/CURRENT_RMS_API_KEY/) })
    expect(check(s, 'claude')).toMatchObject({ state: 'off', todo: expect.stringMatching(/ANTHROPIC_API_KEY/) })
    // Sending to phones (ADR 0363): with no key from Apple or Google, said with what to set.
    expect(check(s, 'phones')).toMatchObject({ state: 'off', todo: expect.stringMatching(/APNS_KEY_ID.*FCM_SERVICE_ACCOUNT/) })
    expect(check(s, 'fuel')).toMatchObject({ state: 'ok' })
    expect(check(s, 'maps')).toMatchObject({ state: 'ok' })
    for (const c of s.checks) if (c.state === 'bad' || c.state === 'warn') expect(c.todo, c.id).toBeTruthy()
  })

  it('says whether roles are on, which nothing else shows from outside (audit of 3 December 2026, S6)', async () => {
    // Proves: with sign-in on and no director on Crew, Status warns that everyone signed in can see and change everything, and says how to turn roles on.
    const open = await server()
    expect(check(await read(open), 'roles')).toMatchObject({ state: 'off', says: expect.stringMatching(/^Need sign-in/) })

    const db = await pgliteDb()
    const app = await buildApp({ db, fuel })
    cleanup.push(() => db.close())
    cleanup.push(() => app.close())
    expect((await rolesCheck(db, 'passcode')).state).toBe('off')
    const status = () => rolesCheck(db, 'google')
    expect(await status()).toMatchObject({ state: 'warn', says: expect.stringMatching(/^Off: nobody on Crew is a director/), todo: expect.stringMatching(/make them a director/) })
    await db.query(`INSERT INTO people (id, name, kind, role, link_token) VALUES ('p1', 'Aoife Byrne', 'staff', 'director', 't1'), ('p2', 'Sean Walsh', 'staff', NULL, 't2'), ('p3', 'Dara Kelly', 'freelancer', NULL, 't3')`)
    expect(await status()).toMatchObject({ state: 'ok', says: 'On: 1 director among 2 members of staff on Crew. Everyone else sees and changes what their role allows.' })
    // A director who has left doesn't keep roles on.
    await db.query(`UPDATE people SET archived = true WHERE id = 'p1'`)
    expect((await status()).state).toBe('warn')
  })

  it('says whether error reports stay in the EU (ADR 0193)', async () => {
    const outside = { maps: async () => {}, latest: async () => APP_VERSION }
    const eu = await read(await server({ outside, errorReporting: { dsn: 'https://abc@o1.ingest.de.sentry.io/2', environment: 'trial' } }))
    expect(check(eu, 'errors')).toMatchObject({ state: 'ok', says: expect.stringMatching(/in the EU/) })
    const us = await read(await server({ outside, errorReporting: { dsn: 'https://abc@o1.ingest.us.sentry.io/2', environment: 'trial' } }))
    expect(check(us, 'errors')).toMatchObject({ state: 'warn', says: expect.stringMatching(/leave the EU/), todo: expect.stringMatching(/de\.sentry\.io/) })
  })

  it('says when main has a newer version than the server runs, and what to do', async () => {
    const app = await server({ outside: { latest: async () => bump(APP_VERSION) } })
    const updates = check(await read(app), 'updates')
    expect(updates).toMatchObject({ state: 'warn', says: expect.stringContaining(`still runs ${APP_VERSION}`), todo: expect.stringMatching(/Deploy Latest Commit/) })
  })

  it("doesn't count GitHub or the map search not answering against the app itself", async () => {
    const down = async () => Promise.reject(new Error('down'))
    const app = await server({ outside: { latest: down, maps: down }, fuel: down })
    const s = await read(app)
    expect(check(s, 'updates').state).toBe('off')
    expect(check(s, 'maps')).toMatchObject({ state: 'off', says: expect.stringMatching(/Venues already pinned still show/) })
    expect(check(s, 'fuel')).toMatchObject({ state: 'warn', says: expect.stringMatching(/quotes still use it/) })
  })

  it('looks once a minute, unless asked to look again', async () => {
    let asked = 0
    const app = await server({ outside: { latest: async () => (asked++, APP_VERSION) } })
    const first = await read(app)
    expect((await read(app)).checkedAt).toBe(first.checkedAt)
    expect(asked).toBe(1)
    await read(app, true)
    expect(asked).toBe(2)
  })

  it('finds the bucket and the backups in it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sh-status-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    const app = await server({ backupStore: dirStore(dir), backupKey: Buffer.alloc(32, 7) })
    expect(check(await read(app), 'backups')).toMatchObject({ state: 'warn', todo: expect.stringMatching(/Back up now/) })
    expect((await app.inject({ method: 'POST', url: '/api/backups/run' })).statusCode).toBe(200)
    const s = await read(app, true)
    expect(check(s, 'backups')).toMatchObject({ state: 'ok', at: expect.any(String) })
    expect(check(s, 'storage')).toMatchObject({ state: 'ok', says: expect.stringMatching(/1 backup/) })
  }, 30_000)

  it('the health check says which version is live', async () => {
    const app = await server({ commit: 'abc123def456' })
    expect((await app.inject({ url: '/api/health' })).json()).toMatchObject({ version: APP_VERSION, commit: 'abc123def456' })
  })

  it('reads the newest version from the changelog as GitHub has it', async () => {
    const source = readFileSync(new URL('../../shared/src/changelog.ts', import.meta.url), 'utf8')
    expect(versionInChangelog(source)).toBe(APP_VERSION)
    const looks = outsideLooks({ fetch: (async () => new Response(source)) as typeof fetch })
    expect(await looks.latest!()).toBe(APP_VERSION)
    expect(compareVersions('1.10.0', '1.9.3')).toBe(1)
    expect(compareVersions('1.9.3', '1.9.3')).toBe(0)
  })
})
