import { createHash, randomBytes } from 'node:crypto'
import { APP_VERSION, newId } from '@sh/shared'
import type { FastifyInstance, LightMyRequestResponse } from 'fastify'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.ts'
import { assertPublicAddress, assertSignInKept, authFromEnv, passcodeFromEnv, passcodeWarning, type AuthConfig } from '../src/auth/config.ts'
import { googleProvider, identityFromIdToken, type Identity, type IdentityProvider } from '../src/auth/google.ts'
import { pgliteDb } from '../src/db.ts'
import { SIGN_IN_LIMIT, TOO_MANY } from '../src/http.ts'

/**
 * Staff sign-in, as the people involved see it: nothing but the sign-in
 * page for someone who isn't signed in, Google's account picker, and back
 * into the app. Google itself is played by a stand-in that checks what the
 * real one checks (the one-time code, and the PKCE verifier matching the
 * challenge the browser left with).
 */

function fakeGoogle() {
  const codes = new Map<string, { identity: Identity; challenge: string; redirectUri: string }>()
  let lastVisit: { state: string; codeChallenge: string; redirectUri: string } | undefined
  const provider: IdentityProvider = {
    authorizeUrl(p) {
      lastVisit = p
      return `https://accounts.example/pick?state=${p.state}`
    },
    async exchange({ code, codeVerifier, redirectUri }) {
      const c = codes.get(code)
      codes.delete(code)
      if (!c) throw new Error('Unknown or used code')
      if (createHash('sha256').update(codeVerifier).digest('base64url') !== c.challenge) throw new Error('Verifier does not match')
      if (redirectUri !== c.redirectUri) throw new Error('Redirect does not match')
      return c.identity
    },
  }
  return {
    provider,
    /** The person picks this account; Google sends the browser back with these. */
    pick(identity: Identity) {
      const code = randomBytes(8).toString('hex')
      codes.set(code, { identity, challenge: lastVisit!.codeChallenge, redirectUri: lastVisit!.redirectUri })
      return { code, state: lastVisit!.state }
    },
  }
}

const aoife: Identity = { subject: '1001', email: 'aoife@sessionhire.com', emailVerified: true, name: 'Aoife Byrne', hostedDomain: 'sessionhire.com' }

let cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn()
  cleanup = []
})

async function server(opts: { signIn?: boolean; emails?: string[] } = {}) {
  const db = await pgliteDb()
  const google = fakeGoogle()
  const auth: AuthConfig | undefined = opts.signIn === false ? undefined : { provider: google.provider, domains: ['sessionhire.com'], emails: opts.emails ?? [] }
  const app = await buildApp({ db, auth })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  return { app, db, google }
}

const cookie = (res: LightMyRequestResponse, name: string) => res.cookies.find((c) => c.name === name)

/** Tap "Sign in with Google", pick an account, and come back. */
async function signIn(app: FastifyInstance, google: ReturnType<typeof fakeGoogle>, identity: Identity, next = '#crew') {
  const start = await app.inject(`/api/auth/google/start?next=${encodeURIComponent(next)}`)
  expect(start.statusCode).toBe(302)
  expect(start.headers.location).toMatch(/^https:\/\/accounts\.example\/pick/)
  const attempt = cookie(start, 'sh_signin')!
  const { code, state } = google.pick(identity)
  const back = await app.inject({ url: `/api/auth/google/callback?code=${code}&state=${state}`, cookies: { sh_signin: attempt.value } })
  return { back, session: cookie(back, 'sh_session')?.value }
}

const pull = (app: FastifyInstance, session?: string) =>
  app.inject({ url: '/api/sync/pull?after=0', ...(session ? { cookies: { sh_session: session } } : {}) })

function push(app: FastifyInstance, session: string | undefined, name: string, args: unknown) {
  return app.inject({
    method: 'POST',
    url: '/api/sync/push',
    ...(session ? { cookies: { sh_session: session } } : {}),
    payload: { clientId: 'office-laptop', mutations: [{ id: newId(), name, args, createdAt: new Date().toISOString() }] },
  })
}

describe('staff sign-in', () => {
  it('is off until Google is set up, and says so', async () => {
    const { app } = await server({ signIn: false })
    expect((await app.inject('/api/me')).json()).toEqual({ auth: 'off' })
    // With no sign-in to ask for, the fuller answer is anyone's, as everything is.
    expect((await app.inject('/api/health/full')).json()).toMatchObject({ ok: true, auth: 'off' })
    expect((await app.inject('/api/health')).json()).toEqual({ ok: true, version: APP_VERSION, commit: null })
    expect((await pull(app)).statusCode).toBe(200)
  })

  it('keeps every API behind sign-in once it is on, but not health or freelancer links', async () => {
    const { app, google } = await server()
    expect((await pull(app)).statusCode).toBe(401)
    expect((await push(app, undefined, 'place.upsert', { id: 'a3', name: 'Bay A3', notes: '' })).statusCode).toBe(401)
    expect((await app.inject('/api/export')).statusCode).toBe(401)
    expect((await app.inject('/api/me')).statusCode).toBe(401)
    // Health answers anyone, and says only that it is up and on which version: how the server is set up is behind sign-in (ADR 0388).
    expect((await app.inject('/api/health')).json()).toEqual({ ok: true, version: APP_VERSION, commit: null })
    expect((await app.inject('/api/health/full')).statusCode).toBe(401)

    // Ops add a freelancer; the freelancer's link works with no sign-in.
    const { session } = await signIn(app, google, aoife)
    const res = await push(app, session, 'person.upsert', { id: 'p1', name: 'Dara Kelly', kind: 'freelancer', email: null, phone: null, skills: [], dayRateCents: null, notes: '' })
    expect(res.json().results[0].status).toBe('applied')
    const people = (await pull(app, session)).json().changes.filter((c: { entity: string }) => c.entity === 'person')
    const link = people[people.length - 1].data.linkToken
    expect((await app.inject(`/f/${link}`)).statusCode).toBe(200)
  })

  it('signs a member of staff in with Google and lands them where they were', async () => {
    const { app, google } = await server()
    const { back, session } = await signIn(app, google, aoife, '#crew')
    expect(back.statusCode).toBe(303)
    expect(back.headers.location).toBe('/#crew')
    const set = cookie(back, 'sh_session')!
    expect(set).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' })
    expect(set.maxAge).toBe(400 * 86_400)

    const me = await app.inject({ url: '/api/me', cookies: { sh_session: session! } })
    // Nobody is a director yet, so roles are off and she can do everything (ADR 0034).
    expect(me.json()).toEqual({ auth: 'google', user: { id: expect.any(String), email: 'aoife@sessionhire.com', name: 'Aoife Byrne' }, role: 'director', rolesOn: false })
    expect((await pull(app, session)).statusCode).toBe(200)
  })

  it('marks its cookies Secure when the app is on https', async () => {
    const { app } = await server()
    const start = await app.inject({ url: '/api/auth/google/start', headers: { 'x-forwarded-proto': 'https' } })
    expect(cookie(start, 'sh_signin')).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Lax', path: '/api/auth', maxAge: 600 })
  })

  it('records who made each change', async () => {
    const { app, google } = await server()
    const { session } = await signIn(app, google, aoife)
    const me = (await app.inject({ url: '/api/me', cookies: { sh_session: session! } })).json()
    await push(app, session, 'place.upsert', { id: 'a3', name: 'Bay A3', notes: '' })
    const exported = (await app.inject({ url: '/api/export', cookies: { sh_session: session! } })).json()
    expect(exported.mutations).toEqual([expect.objectContaining({ name: 'place.upsert', user_id: me.user.id })])
    expect(exported.users).toEqual([expect.objectContaining({ email: 'aoife@sessionhire.com' })])
    expect(exported).not.toHaveProperty('sessions')
  })

  it.each([
    ['a personal Google account', { ...aoife, subject: '2', email: 'aoife.byrne@gmail.com', hostedDomain: undefined }],
    ['a personal account made with a company address', { ...aoife, subject: '3', hostedDomain: undefined }],
    ["another company's Workspace", { ...aoife, subject: '4', email: 'sam@rentalco.ie', hostedDomain: 'rentalco.ie' }],
    ['an address Google has not verified', { ...aoife, subject: '5', emailVerified: false }],
  ])('turns away %s', async (_label, identity) => {
    const { app, google } = await server()
    const { back, session } = await signIn(app, google, identity)
    expect(back.headers.location).toBe('/?signin=denied#crew')
    expect(session).toBeUndefined()
  })

  it('lets in single accounts listed by email, such as a tester', async () => {
    const { app, google } = await server({ emails: ['colly.tester@gmail.com'] })
    const { back, session } = await signIn(app, google, { ...aoife, subject: '6', email: 'colly.tester@gmail.com', hostedDomain: undefined })
    expect(back.headers.location).toBe('/#crew')
    expect((await pull(app, session)).statusCode).toBe(200)
  })

  it('refuses a return from Google that did not start in this browser', async () => {
    const { app, google } = await server()
    const start = await app.inject('/api/auth/google/start')
    const { code, state } = google.pick(aoife)

    // No record of setting out: someone else's link to our callback.
    const forged = await app.inject(`/api/auth/google/callback?code=${code}&state=${state}`)
    expect(forged.headers.location).toBe('/?signin=failed')
    expect(cookie(forged, 'sh_session')).toBeUndefined()

    // The right browser, but the state has been tampered with.
    const attempt = cookie(start, 'sh_signin')!.value
    const tampered = await app.inject({ url: `/api/auth/google/callback?code=${code}&state=nope`, cookies: { sh_signin: attempt } })
    expect(tampered.headers.location).toBe('/?signin=failed')

    // The person pressed Cancel on Google's page.
    const cancelled = await app.inject({ url: '/api/auth/google/callback?error=access_denied', cookies: { sh_signin: attempt } })
    expect(cancelled.headers.location).toBe('/?signin=cancelled')
  })

  it('only lands on one of the app’s own areas, or a record in one', async () => {
    const { app, google } = await server()
    const { back } = await signIn(app, google, aoife, 'https://evil.example/')
    expect(back.headers.location).toBe('/')
    const job = await signIn(app, google, aoife, '#jobs/mg4x2k1q0abcdefghij12')
    expect(job.back.headers.location).toBe('/#jobs/mg4x2k1q0abcdefghij12')
    const item = await signIn(app, google, aoife, '#stock/item/mg4x2k1q0abcdefghij12')
    expect(item.back.headers.location).toBe('/#stock/item/mg4x2k1q0abcdefghij12')
    const odd = await signIn(app, google, aoife, '#jobs/../evil.example')
    expect(odd.back.headers.location).toBe('/')
  })

  it('keeps the screen the app opens on with the account, so it follows the person to every device (ADR 0122)', async () => {
    const { app, google } = await server()
    const { session } = await signIn(app, google, aoife)
    const me = async (s: string) => (await app.inject({ url: '/api/me', cookies: { sh_session: s } })).json().user
    const choose = (s: string, start: unknown) => app.inject({ method: 'POST', url: '/api/me/start', cookies: { sh_session: s }, payload: { start } })
    expect((await me(session!)).start).toBeUndefined()

    expect((await choose(session!, '#jobs/plan')).statusCode).toBe(200)
    // Her phone, signed in on its own, opens on the planner too.
    const phone = (await signIn(app, google, aoife)).session!
    expect((await me(phone)).start).toBe('#jobs/plan')

    // Home is the default, so choosing it clears the choice; an address not on the list does the same.
    await choose(phone, '#home')
    expect((await me(session!)).start).toBeUndefined()
    await choose(phone, '#quotes')
    await choose(phone, 'https://elsewhere.example/')
    expect((await me(session!)).start).toBeUndefined()

    // Signed out, there's no one to keep it for.
    expect((await app.inject({ method: 'POST', url: '/api/me/start', payload: { start: '#jobs' } })).statusCode).toBe(401)
  })

  it('signs out, and a session ends when it expires or the account is switched off', async () => {
    const { app, db, google } = await server()
    let { session } = await signIn(app, google, aoife)
    const out = await app.inject({ method: 'POST', url: '/api/auth/signout', cookies: { sh_session: session! } })
    expect(cookie(out, 'sh_session')).toMatchObject({ value: '', maxAge: 0 })
    expect((await pull(app, session)).statusCode).toBe(401)

    ;({ session } = await signIn(app, google, aoife))
    await db.query("UPDATE sessions SET expires_at = now() - interval '1 minute'")
    expect((await pull(app, session)).statusCode).toBe(401)

    ;({ session } = await signIn(app, google, aoife))
    await db.query('UPDATE users SET disabled = true')
    expect((await pull(app, session)).statusCode).toBe(401)
    const again = await signIn(app, google, aoife)
    expect(again.back.headers.location).toBe('/?signin=denied#crew')
  })

  it('keeps a session going while it is used, a day at a time', async () => {
    const { app, db, google } = await server()
    const { session } = await signIn(app, google, aoife)
    const quiet = await pull(app, session)
    expect(cookie(quiet, 'sh_session')).toBeUndefined()

    await db.query("UPDATE sessions SET last_seen_at = now() - interval '2 days', expires_at = now() + interval '398 days'")
    const renewed = await pull(app, session)
    expect(cookie(renewed, 'sh_session')).toMatchObject({ value: session, maxAge: 400 * 86_400 })
    const { rows } = await db.query<{ days: number }>("SELECT round(extract(epoch FROM expires_at - now()) / 86400)::int AS days FROM sessions")
    expect(rows[0]!.days).toBe(400)
  })

  it('keeps only a hash of the session secret', async () => {
    const { app, db, google } = await server()
    const { session } = await signIn(app, google, aoife)
    const { rows } = await db.query<{ id: string }>('SELECT id FROM sessions')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.id).not.toContain(session!)
    expect(rows[0]!.id).toBe(createHash('sha256').update(session!).digest('hex'))
  })

  it('only lets signed-in devices listen for changes', async () => {
    const { app, google } = await server()
    await app.ready()
    await expect(app.injectWS('/api/sync/live')).rejects.toThrow('401')
    const { session } = await signIn(app, google, aoife)
    const ws = await app.injectWS('/api/sync/live', { headers: { cookie: `sh_session=${session}` } })
    ws.terminate()
  })
})

describe("the phone app's sign-in (ADR 0112)", () => {
  /** The app opens Google in the phone's browser with a challenge, and the browser is sent back to the app with a code. */
  async function viaPhone(app: FastifyInstance, google: ReturnType<typeof fakeGoogle>, identity: Identity) {
    const verifier = randomBytes(32).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const start = await app.inject(`/api/auth/google/start?next=${encodeURIComponent('#stock')}&app=${challenge}`)
    const attempt = cookie(start, 'sh_signin')!
    const { code, state } = google.pick(identity)
    const back = await app.inject({ url: `/api/auth/google/callback?code=${code}&state=${state}`, cookies: { sh_signin: attempt.value } })
    return { back, verifier }
  }
  const claim = (app: FastifyInstance, code: string, verifier: string) =>
    app.inject({ method: 'POST', url: '/api/auth/app/claim', payload: { code, verifier } })

  it("hands the session to the app, not to the phone's browser, and the app swaps it once", async () => {
    const { app, google } = await server()
    const { back, verifier } = await viaPhone(app, google, aoife)
    expect(back.statusCode).toBe(303)
    expect(cookie(back, 'sh_session')).toBeUndefined()
    const to = new URL(back.headers.location as string)
    expect(to.protocol).toBe('com.sessionhire.app:')
    const code = to.searchParams.get('code')!
    const swapped = await claim(app, code, verifier)
    expect(swapped.statusCode).toBe(200)
    expect(swapped.json()).toEqual({ next: '#stock' })
    const session = cookie(swapped, 'sh_session')!.value
    expect((await pull(app, session)).statusCode).toBe(200)
    // Once only.
    expect((await claim(app, code, verifier)).statusCode).toBe(403)
  })

  it('refuses a code without the secret behind its challenge, and forgets it', async () => {
    const { app, google } = await server()
    const { back, verifier } = await viaPhone(app, google, aoife)
    const code = new URL(back.headers.location as string).searchParams.get('code')!
    const caught = await claim(app, code, randomBytes(32).toString('base64url'))
    expect(caught.statusCode).toBe(403)
    expect(cookie(caught, 'sh_session')).toBeUndefined()
    expect((await claim(app, code, verifier)).statusCode).toBe(403)
  })

  it('tells the app when Google turned the account away', async () => {
    const { app, google } = await server()
    const { back } = await viaPhone(app, google, { ...aoife, email: 'someone@gmail.com', hostedDomain: undefined })
    expect(back.headers.location).toBe('com.sessionhire.app://signed-in?signin=denied')
  })
})

describe("staff's own pages (ADR 0052)", () => {
  const niamh: Identity = { subject: '1002', email: 'niamh@sessionhire.com', emailVerified: true, name: 'Niamh Walsh', hostedDomain: 'sessionhire.com' }

  /** Aoife adds Niamh as staff and Dara as a freelancer; their links, as the office would send them. */
  async function withPeople() {
    const s = await server()
    const { session } = await signIn(s.app, s.google, aoife)
    const add = (id: string, name: string, kind: string, email: string | null) =>
      push(s.app, session, 'person.upsert', { id, name, kind, email, phone: null, skills: [], dayRateCents: null, notes: '' })
    expect((await add('p-niamh', 'Niamh Walsh', 'staff', 'Niamh@SessionHire.com')).json().results[0].status).toBe('applied')
    expect((await add('p-dara', 'Dara Kelly', 'freelancer', null)).json().results[0].status).toBe('applied')
    const people = (await pull(s.app, session)).json().changes.filter((c: { entity: string }) => c.entity === 'person')
    const link = (id: string) => people.findLast((c: { data: { id: string } }) => c.data.id === id).data.linkToken as string
    return { ...s, aoifeSession: session!, niamhLink: link('p-niamh'), daraLink: link('p-dara') }
  }

  it("asks for Google before a member of staff's link opens, and comes back to it", async () => {
    const { app, google, niamhLink, daraLink } = await withPeople()
    // A freelancer's link is still all they need.
    expect((await app.inject(`/f/${daraLink}`)).statusCode).toBe(200)

    const page = await app.inject(`/f/${niamhLink}`)
    expect(page.statusCode).toBe(401)
    expect(page.body).toContain('Sign in with Google')
    expect(page.body).toContain(`/api/auth/google/start?next=%2Ff%2F${niamhLink}`)
    // Nothing of hers shows, and nothing can be sent from it.
    expect(page.body).not.toContain('everything we hold')
    const post = await app.inject({ method: 'POST', url: `/f/${niamhLink}/details`, payload: 'phone=0871234567', headers: { 'content-type': 'application/x-www-form-urlencoded' } })
    expect(post.statusCode).toBe(401)
    expect((await app.inject(`/f/${niamhLink}/data.json`)).statusCode).toBe(401)
    expect((await app.inject(`/f/${niamhLink}/data`)).statusCode).toBe(401)
    // A calendar app can't sign in, so the feed stays as it was.
    expect((await app.inject(`/f/${niamhLink}/calendar.ics`)).statusCode).not.toBe(401)

    const { back, session } = await signIn(app, google, niamh, `/f/${niamhLink}`)
    expect(back.headers.location).toBe(`/f/${niamhLink}`)
    const mine = await app.inject({ url: `/f/${niamhLink}`, cookies: { sh_session: session! } })
    expect(mine.statusCode).toBe(200)
    expect(mine.body).toContain('Niamh')
  })

  it("lets the office in, but not another member of staff once roles are on", async () => {
    const { app, google, aoifeSession, niamhLink } = await withPeople()
    const sean: Identity = { subject: '1003', email: 'sean@sessionhire.com', emailVerified: true, name: 'Sean Roche', hostedDomain: 'sessionhire.com' }
    const { session: seanSession } = await signIn(app, google, sean)
    // Roles off: everyone signed in can do everything, here too.
    expect((await app.inject({ url: `/f/${niamhLink}`, cookies: { sh_session: seanSession! } })).statusCode).toBe(200)

    // Aoife names herself director; roles are on, and Sean is staff crew.
    await push(app, aoifeSession, 'person.upsert', { id: 'p-aoife', name: 'Aoife Byrne', kind: 'staff', email: 'aoife@sessionhire.com', phone: null, skills: [], dayRateCents: null, notes: '' })
    expect((await push(app, aoifeSession, 'person.role', { id: 'p-aoife', role: 'director' })).json().results[0].status).toBe('applied')

    const theirs = await app.inject({ url: `/f/${niamhLink}`, cookies: { sh_session: seanSession! } })
    expect(theirs.statusCode).toBe(403)
    expect(theirs.body).toContain("You're signed in as sean@sessionhire.com, which isn't Niamh's account.")
    expect((await app.inject({ url: `/f/${niamhLink}`, cookies: { sh_session: aoifeSession } })).statusCode).toBe(200)
  })

  it('says why, back on the page, when Google turned the account away', async () => {
    const { app, google, niamhLink } = await withPeople()
    const outsider: Identity = { subject: '2001', email: 'niamh@gmail.com', emailVerified: true, name: 'Niamh Walsh' }
    const { back } = await signIn(app, google, outsider, `/f/${niamhLink}`)
    expect(back.headers.location).toBe(`/f/${niamhLink}?signin=denied`)
    expect((await app.inject(back.headers.location!)).body).toContain("That account can't open Session Hire.")
  })
})

describe('Google', () => {
  const token = (claims: Record<string, unknown>) =>
    ['{"alg":"RS256"}', JSON.stringify(claims)].map((p) => Buffer.from(p).toString('base64url')).join('.') + '.signature'
  const good = {
    iss: 'https://accounts.google.com',
    aud: 'client-1',
    sub: '1001',
    email: 'Aoife@SessionHire.com',
    email_verified: true,
    name: 'Aoife Byrne',
    hd: 'sessionhire.com',
    exp: Math.floor(Date.now() / 1000) + 3600,
  }

  it('reads who the person is from the ID token', () => {
    expect(identityFromIdToken(token(good), 'client-1')).toEqual({
      subject: '1001',
      email: 'aoife@sessionhire.com',
      emailVerified: true,
      name: 'Aoife Byrne',
      hostedDomain: 'sessionhire.com',
    })
  })

  it.each([
    ['from someone other than Google', { iss: 'https://evil.example' }, 'not from Google'],
    ['meant for another app', { aud: 'client-2' }, 'another app'],
    ['expired', { exp: Math.floor(Date.now() / 1000) - 60 }, 'expired'],
    ['without an email', { email: undefined }, 'no account or email'],
  ])('refuses an ID token %s', (_label, change, message) => {
    expect(() => identityFromIdToken(token({ ...good, ...change }), 'client-1')).toThrow(message)
  })

  it('sends the person to Google with PKCE, and swaps the code using the secret', async () => {
    let sent: URLSearchParams | undefined
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      sent = init.body as URLSearchParams
      return new Response(JSON.stringify({ id_token: token(good) }), { status: 200 })
    }) as typeof fetch
    const google = googleProvider({ clientId: 'client-1', clientSecret: 'secret-1', hostedDomain: 'sessionhire.com', fetch: fakeFetch })

    const url = new URL(google.authorizeUrl({ state: 's1', codeChallenge: 'c1', redirectUri: 'https://app.example/api/auth/google/callback' }))
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'client-1',
      response_type: 'code',
      scope: 'openid email profile',
      state: 's1',
      code_challenge: 'c1',
      code_challenge_method: 'S256',
      hd: 'sessionhire.com',
    })

    const identity = await google.exchange({ code: 'code-1', codeVerifier: 'v1', redirectUri: 'https://app.example/api/auth/google/callback' })
    expect(identity.email).toBe('aoife@sessionhire.com')
    expect(Object.fromEntries(sent!)).toEqual({
      code: 'code-1',
      code_verifier: 'v1',
      client_id: 'client-1',
      client_secret: 'secret-1',
      redirect_uri: 'https://app.example/api/auth/google/callback',
      grant_type: 'authorization_code',
    })
  })
})

describe('demo passcode', () => {
  async function demo(opts: { signIn?: boolean } = {}) {
    const db = await pgliteDb()
    const google = fakeGoogle()
    const auth: AuthConfig | undefined = opts.signIn ? { provider: google.provider, domains: ['sessionhire.com'], emails: [] } : undefined
    const app = await buildApp({ db, auth, passcode: 'loud-speakers-42' })
    cleanup.push(async () => {
      await app.close()
      await db.close()
    })
    return { app, google, db }
  }
  const enter = (app: FastifyInstance, passcode: string) => app.inject({ method: 'POST', url: '/api/auth/passcode', payload: { passcode } })

  it('keeps the API behind the passcode, but not health', async () => {
    const { app } = await demo()
    expect((await pull(app)).statusCode).toBe(401)
    expect((await push(app, undefined, 'place.upsert', { id: 'a3', name: 'Bay A3', notes: '' })).statusCode).toBe(401)
    expect((await app.inject('/api/export')).statusCode).toBe(401)
    expect((await app.inject('/api/me')).json()).toEqual({ auth: 'passcode', error: 'Enter the passcode first.' })
    expect((await app.inject('/api/health')).json()).toEqual({ ok: true, version: APP_VERSION, commit: null })
    expect((await app.inject('/api/health/full')).statusCode).toBe(401)
    await app.ready()
    await expect(app.injectWS('/api/sync/live')).rejects.toThrow('401')
  })

  it('lets a browser in with the right passcode, and remembers it', async () => {
    const { app } = await demo()
    const ok = await enter(app, ' loud-speakers-42 ')
    expect(ok.statusCode).toBe(200)
    const set = cookie(ok, 'sh_passcode')!
    expect(set).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/', maxAge: 60 * 86_400 })
    expect(set.value).not.toContain('loud-speakers')
    const cookies = { sh_passcode: set.value }
    expect((await app.inject({ url: '/api/me', cookies })).json()).toEqual({ auth: 'passcode' })
    expect((await app.inject({ url: '/api/sync/pull?after=0', cookies })).statusCode).toBe(200)

    const out = await app.inject({ method: 'POST', url: '/api/auth/signout', cookies })
    expect(cookie(out, 'sh_passcode')).toMatchObject({ value: '', maxAge: 0 })
  })

  it('turns a wrong passcode away', async () => {
    const { app } = await demo()
    const wrong = await enter(app, 'quiet-speakers-42')
    expect(wrong.statusCode).toBe(403)
    expect(cookie(wrong, 'sh_passcode')).toBeUndefined()
    expect((await app.inject({ url: '/api/me', cookies: { sh_passcode: 'made-up' } })).statusCode).toBe(401)
  })

  it('turns away an address that has sent too many wrong ones, even with the right one, till a quarter of an hour is up', async () => {
    // Proves: guesses sent all at once, which the pause alone doesn't slow, stop at ten (audit finding 24).
    const { app } = await demo()
    const from = (address: string, passcode: string) =>
      app.inject({ method: 'POST', url: '/api/auth/passcode', payload: { passcode }, headers: { 'x-forwarded-for': `203.0.113.9, ${address}` } })
    const guesses = await Promise.all(Array.from({ length: 12 }, (_, i) => from('198.51.100.7', `guess-number-${i}`)))
    expect(guesses.map((r) => r.statusCode).sort()).toEqual([...Array(10).fill(403), 429, 429])
    const locked = await from('198.51.100.7', 'loud-speakers-42')
    expect(locked.statusCode).toBe(429)
    expect(locked.json()).toEqual({ error: 'Too many wrong passcodes from here. Try again in 15 minutes.' })
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(14 * 60)
    // Someone else, though the first address in the header is the same: only the last is the proxy's own.
    expect((await from('192.0.2.44', 'loud-speakers-42')).statusCode).toBe(200)

    const later = Date.now() + 15 * 60_000 + 1_000
    vi.spyOn(Date, 'now').mockReturnValue(later)
    cleanup.push(async () => void vi.restoreAllMocks())
    expect((await from('198.51.100.7', 'loud-speakers-42')).statusCode).toBe(200)
  })

  it("says on a freelancer's page that it's the demo, with the way back to choosing whose eyes (ADR 0033)", async () => {
    const { app, db } = await demo()
    const set = cookie(await enter(app, 'loud-speakers-42'), 'sh_passcode')!
    expect((await app.inject({ method: 'POST', url: '/api/data/made-up', cookies: { sh_passcode: set.value } })).statusCode).toBe(200)
    const { rows } = await db.query<{ link_token: string }>("SELECT link_token FROM people WHERE kind = 'freelancer' AND NOT archived LIMIT 1")
    const page = await app.inject(`/f/${rows[0]!.link_token}`)
    expect(page.statusCode).toBe(200)
    expect(page.body).toContain('class="demo-bar"')
    expect(page.body).toContain('href="/#preview"')
  })

  it('steps aside once Google sign-in is on', async () => {
    const { app } = await demo({ signIn: true })
    expect((await enter(app, 'loud-speakers-42')).statusCode).toBe(404)
    expect((await app.inject('/api/me')).json()).toMatchObject({ auth: 'google' })
  })

  it('is read from DEMO_PASSCODE, and refuses a short one', () => {
    expect(passcodeFromEnv({})).toBeUndefined()
    expect(passcodeFromEnv({ DEMO_PASSCODE: ' loud-speakers-42 ' })).toBe('loud-speakers-42')
    expect(() => passcodeFromEnv({ DEMO_PASSCODE: '1234' })).toThrow('too short: use at least 12 characters')
    // Eight to eleven still start, with a warning to change it (audit finding 24).
    expect(passcodeWarning('loud-speakers-42')).toBeUndefined()
    expect(passcodeWarning('speakers')).toBe(
      'DEMO_PASSCODE is 8 characters: change it to one of at least 12, such as three words joined by hyphens.'
    )
  })
})

describe('sign-in settings', () => {
  it('is off without Google settings, and refuses half of them', () => {
    expect(authFromEnv({})).toBeUndefined()
    expect(() => authFromEnv({ GOOGLE_CLIENT_ID: 'id' })).toThrow('both')
    expect(() => authFromEnv({ GOOGLE_CLIENT_SECRET: 'secret' })).toThrow('both')
  })

  it('lets sessionhire.com in by default, and extra accounts by email', () => {
    expect(authFromEnv({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' })).toMatchObject({ domains: ['sessionhire.com'], emails: [] })
    expect(
      authFromEnv({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', STAFF_DOMAINS: 'sessionhire.com, Example.ie', STAFF_EMAILS: ' Colly@Gmail.com ' })
    ).toMatchObject({ domains: ['sessionhire.com', 'example.ie'], emails: ['colly@gmail.com'], admins: [] })
    expect(authFromEnv({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', SYSTEM_ADMINS: ' Colly@SessionHire.com , ' })).toMatchObject({ admins: ['colly@sessionhire.com'] })
    expect(() => authFromEnv({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', STAFF_DOMAINS: '' })).toThrow('nobody')
  })

  it('never narrows Google’s account picker to the company, as staff may use their own accounts (ADR 0226)', () => {
    const hint = (env: NodeJS.ProcessEnv) =>
      new URL(authFromEnv({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', ...env })!.provider.authorizeUrl({ state: 's', codeChallenge: 'c', redirectUri: 'https://x/cb' })).searchParams.get('hd')
    expect(hint({})).toBeNull()
    expect(hint({ STAFF_EMAILS: 'colly@gmail.com' })).toBeNull()
  })

  it('will not start without sign-in once someone has signed in, unless told to', async () => {
    const { app, db, google } = await server()
    await expect(assertSignInKept(db, undefined, {})).resolves.toBeUndefined()
    await signIn(app, google, aoife)
    await expect(assertSignInKept(db, undefined, {})).rejects.toThrow('Refusing to start without sign-in')
    await expect(assertSignInKept(db, undefined, { AUTH_MODE: 'open' })).resolves.toBeUndefined()
    await expect(assertSignInKept(db, { provider: google.provider, domains: ['sessionhire.com'], emails: [] }, {})).resolves.toBeUndefined()
  })

  it('will not start with sign-in on and no address of its own (audit of 3 December 2026, S3)', async () => {
    // Proves: a lost PUBLIC_URL stops the deploy, so an emailed link never takes its address from a request someone could forge.
    const { google } = await server()
    const on: AuthConfig = { provider: google.provider, domains: ['sessionhire.com'], emails: [] }
    expect(() => assertPublicAddress(on, {})).toThrow('PUBLIC_URL is not set')
    expect(() => assertPublicAddress(on, { PUBLIC_URL: '  ' })).toThrow('PUBLIC_URL is not set')
    expect(() => assertPublicAddress(on, { PUBLIC_URL: 'app.example.com' })).toThrow("isn't a web address")
    expect(() => assertPublicAddress(on, { PUBLIC_URL: 'https://app.example.com/' })).not.toThrow()
    expect(() => assertPublicAddress(on, { PUBLIC_URL: 'http://localhost:3030' })).not.toThrow()
    // Sign-in off (a demo copy, a developer's machine): nothing is emailed with a link, so nothing is asked.
    expect(() => assertPublicAddress(undefined, {})).not.toThrow()
  })
})

describe('the ways in, limited by address (ADR 0105)', () => {
  it('turns one address away after a minute’s allowance of sign-ins, in words, and lets others in', async () => {
    const { app } = await server()
    const from = (address: string) => app.inject({ url: '/api/auth/google/start', headers: { 'x-forwarded-for': `10.0.0.1, ${address}` } })
    for (let i = 0; i < SIGN_IN_LIMIT.max; i++) expect((await from('203.0.113.7')).statusCode).toBe(302)
    const refused = await from('203.0.113.7')
    expect(refused.statusCode).toBe(429)
    expect(refused.json()).toEqual({ error: TOO_MANY })
    expect(refused.headers['retry-after']).toBeDefined()
    // Only the address the proxy saw counts: another phone is counted on its own, and writing another in front gets nowhere.
    expect((await from('198.51.100.2')).statusCode).toBe(302)
    expect((await app.inject({ url: '/api/auth/google/start', headers: { 'x-forwarded-for': '198.51.100.9, 203.0.113.7' } })).statusCode).toBe(429)
    // Routes that don't ask for a limit have none: every phone in the warehouse shares one address.
    expect((await app.inject({ url: '/api/health', headers: { 'x-forwarded-for': '203.0.113.7' } })).statusCode).toBe(200)
  })

  it('answers a page opened from a link with a page, and the app with its words (ADR 0388)', async () => {
    const { app } = await server()
    const lost = (accept?: string) =>
      app.inject({
        method: 'POST',
        url: '/link',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '203.0.113.7', ...(accept ? { accept } : {}) },
        payload: 'email=dara%40example.com',
      })
    for (let i = 0; i < SIGN_IN_LIMIT.max; i++) expect((await lost()).statusCode).toBe(200)
    // A browser asks for a page, and gets one: the words, and the way back to where it was.
    const page = await lost('text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8')
    expect(page.statusCode).toBe(429)
    expect(page.headers['content-type']).toContain('text/html')
    expect(page.headers['retry-after']).toBeDefined()
    expect(page.body).toContain('<title>Error: Too many tries</title>')
    expect(page.body).toContain(TOO_MANY)
    expect(page.body).toContain('href="/link"')
    expect(page.body).not.toContain('{"error"')
    // Anything else that asks is answered as before.
    expect((await lost()).json()).toEqual({ error: TOO_MANY })
  })
})

describe('staff signing in with their own Google account (ADR 0226)', () => {
  const gmail: Identity = { subject: '2001', email: 'niamh.walsh@gmail.com', emailVerified: true, name: 'Niamh Walsh' }
  const person = (id: string, name: string, kind: 'staff' | 'freelancer', email: string | null) => ({ id, name, kind, email, phone: null, skills: [], dayRateCents: null, notes: '' })

  async function withNiamh(kind: 'staff' | 'freelancer' = 'staff') {
    const s = await server()
    const { session: office } = await signIn(s.app, s.google, aoife)
    expect((await push(s.app, office, 'person.upsert', person('p-niamh', 'Niamh Walsh', kind, 'niamh.walsh@gmail.com'))).json().results[0].status).toBe('applied')
    return { ...s, office: office! }
  }

  it('lets in staff on Crew with the address on their page, and nobody is added by signing in', async () => {
    const { app, google, db } = await withNiamh()
    const { back, session } = await signIn(app, google, gmail)
    expect(back.headers.location).toBe('/#crew')
    expect((await pull(app, session)).statusCode).toBe(200)
    const { rows } = await db.query<{ n: string }>(`SELECT count(*) AS n FROM people`)
    expect(Number(rows[0]!.n)).toBe(1)
  })

  it('lets in an address kept among their other addresses', async () => {
    const { app, google, office } = await withNiamh()
    // Their company address becomes the main one, and the Gmail is kept as another.
    await push(app, office, 'person.upsert', { ...person('p-niamh', 'Niamh Walsh', 'staff', 'niamh@sessionhire.com'), keepEmail: true })
    expect((await signIn(app, google, gmail)).session).toBeDefined()
  })

  it.each([
    ['an address nobody on Crew has', { ...gmail, email: 'stranger@gmail.com' }, 'staff' as const],
    ['an address Google has not verified', { ...gmail, emailVerified: false }, 'staff' as const],
    ['a freelancer, who keeps their link', gmail, 'freelancer' as const],
    ['a personal account made with a company address, even one on Crew', { ...gmail, email: 'aoife@sessionhire.com' }, 'staff' as const],
  ])('turns away %s', async (_label, identity, kind) => {
    const { app, google, office } = await withNiamh(kind)
    await push(app, office, 'person.upsert', person('p-aoife', 'Aoife Byrne', 'staff', 'aoife@sessionhire.com'))
    const { back, session } = await signIn(app, google, identity)
    expect(back.headers.location).toBe('/?signin=denied#crew')
    expect(session).toBeUndefined()
  })

  it.each([
    ['archived', 'person.archive', { id: 'p-niamh', archived: true }],
    ['made a freelancer', 'person.upsert', { ...person('p-niamh', 'Niamh Walsh', 'freelancer', 'niamh.walsh@gmail.com') }],
    ['given another address', 'person.upsert', { ...person('p-niamh', 'Niamh Walsh', 'staff', 'niamh@sessionhire.com') }],
  ])('signs them out at once when they are %s', async (_label, command, args) => {
    const { app, google, office } = await withNiamh()
    const { session } = await signIn(app, google, gmail)
    expect((await pull(app, session)).statusCode).toBe(200)
    const res = await push(app, office, command, args)
    expect(res.json().results[0].status).toBe('applied')
    expect((await pull(app, session)).statusCode).toBe(401)
    expect((await app.inject({ url: '/api/me', cookies: { sh_session: session! } })).statusCode).toBe(401)
    // The company's own accounts are not held to Crew.
    expect((await pull(app, office)).statusCode).toBe(200)
  })

  it('lists for Admin the addresses that can sign in from outside, and when each last did', async () => {
    const { app, google, office } = await withNiamh()
    await push(app, office, 'person.upsert', person('p-aoife', 'Aoife Byrne', 'staff', 'aoife@sessionhire.com'))
    await push(app, office, 'person.upsert', person('p-dara', 'Dara Kelly', 'freelancer', 'dara@gmail.com'))
    await push(app, office, 'person.upsert', person('p-sean', 'Sean Roche', 'staff', 'sean@icloud.com'))
    await signIn(app, google, gmail)
    const list = (await app.inject({ url: '/api/outside-sign-ins', cookies: { sh_session: office } })).json()
    expect(list).toEqual({
      available: true,
      domains: ['sessionhire.com'],
      people: [
        { personId: 'p-niamh', name: 'Niamh Walsh', email: 'niamh.walsh@gmail.com', lastSignIn: expect.any(String) },
        { personId: 'p-sean', name: 'Sean Roche', email: 'sean@icloud.com' },
      ],
    })
  })
})
