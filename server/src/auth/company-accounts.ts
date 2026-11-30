import { createHash, randomBytes } from 'node:crypto'
import { accountFlag, IDLE_DAYS, type CompanyAccount, type CompanyAccountsStatus } from '@sh/shared'
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { open, seal } from '../calendar/crypto.ts'
import { GoogleError, type Google } from '../calendar/google.ts'
import type { Db } from '../db.ts'
import { faultForLog } from '../db.ts'
import { clearCookie, CONNECT_LIMIT, publicOrigin, readCookie, setCookie } from '../http.ts'

/**
 * Who holds a company email address (ADR 0221): the Google Workspace's
 * accounts beside the people on Crew and who signs in to the app, so a
 * director can see who has left but still holds an address. A Workspace
 * admin connects once under Admin › Connections, letting the app see the
 * list of accounts and nothing more: it can't read anyone's mail or change
 * an account. The list is read from Google each time the card is opened
 * and never kept; suspending or deleting is done in Google Admin.
 */

export const DIRECTORY_SCOPE = 'https://www.googleapis.com/auth/admin.directory.user.readonly'
const DIRECTORY_API = 'https://admin.googleapis.com/admin/directory/v1'
const LINK_ID = 'workspace'
const ATTEMPT_COOKIE = 'sh_accounts'
const ATTEMPT_PATH = '/api/company-accounts'

type Row = Record<string, any>
type Outcome = 'connected' | 'cancelled' | 'failed' | 'missing' | 'off'

/** An account as Google's directory lists it, the few fields read. */
interface DirectoryUser {
  id: string
  primaryEmail: string
  name?: { fullName?: string }
  suspended?: boolean
  archived?: boolean
  isAdmin?: boolean
  lastLoginTime?: string
  creationTime?: string
}

export class CompanyAccounts {
  private access: { token: string; until: number } | undefined

  constructor(
    private readonly db: Db,
    private readonly google: Google | undefined,
    private readonly secret: string | undefined,
    private readonly fetch: typeof globalThis.fetch = globalThis.fetch,
    private readonly log?: FastifyBaseLogger,
    private readonly now: () => Date = () => new Date()
  ) {}

  get available(): boolean {
    return !!this.google && !!this.secret
  }

  private async row(): Promise<Row | undefined> {
    return (await this.db.reads.query<Row>('SELECT * FROM company_accounts_link WHERE id = $1', [LINK_ID])).rows[0]
  }

  async connected(c: { email: string; sub: string; sealedKey: string; by: string | null }) {
    await this.db.query(
      `INSERT INTO company_accounts_link (id, state, account_email, account_sub, refresh_token, problem, connected_by, connected_at)
       VALUES ($1, 'on', $2, $3, $4, NULL, $5, $6)
       ON CONFLICT (id) DO UPDATE SET state = 'on', account_email = $2, account_sub = $3, refresh_token = $4, problem = NULL, connected_by = $5, connected_at = $6`,
      [LINK_ID, c.email, c.sub, c.sealedKey, c.by, this.now()]
    )
    this.access = undefined
  }

  /** Hands the key back. Nothing was kept from the list, so nothing else goes. */
  async disconnect(): Promise<void> {
    const r = await this.row()
    if (r?.refresh_token && r.account_sub && this.secret && this.google) {
      const key = open(this.secret, r.refresh_token, r.account_sub)
      if (key) await this.google.revoke(key)
    }
    await this.db.query(`UPDATE company_accounts_link SET state = 'off', refresh_token = NULL, problem = NULL WHERE id = $1`, [LINK_ID])
    this.access = undefined
  }

  /** How the connection stands, with the list read from Google just now when it's connected. */
  async status(): Promise<CompanyAccountsStatus> {
    const r = await this.row()
    const base: CompanyAccountsStatus = {
      available: this.available,
      state: (r?.state as CompanyAccountsStatus['state']) ?? 'off',
      account: r?.account_email ?? null,
      connectedAt: r?.connected_at ? new Date(r.connected_at).toISOString() : null,
      problem: r?.problem ?? null,
      accounts: null,
      noAccount: [],
      idleDays: IDLE_DAYS,
    }
    if (!this.available || base.state !== 'on') return base
    let users: DirectoryUser[]
    try {
      // Google's short-lived access can run out early; one more try with a fresh one.
      users = await this.directory(r!).catch((err) => (err instanceof GoogleError && err.problem === 'expired' ? this.directory(r!) : Promise.reject(err)))
    } catch (err) {
      const problem = await this.stopped(err)
      this.log?.warn({ err: faultForLog(err) }, 'Reading the company accounts failed')
      return { ...base, state: problem.lasting ? 'reconnect' : base.state, problem: problem.words }
    }
    return { ...base, ...(await this.compare(users)) }
  }

  /** Each account beside Crew and the app's own sign-ins, and the staff on Crew whose company address Google no longer has. */
  private async compare(users: DirectoryUser[]): Promise<Pick<CompanyAccountsStatus, 'accounts' | 'noAccount'>> {
    const { rows: people } = await this.db.reads.query<{ id: string; name: string; kind: 'staff' | 'freelancer'; email: string | null; other_emails: unknown; archived: boolean }>(
      `SELECT id, name, kind, email, other_emails, archived FROM people`
    )
    const { rows: signIns } = await this.db.reads.query<{ email: string; at: Date }>(
      `SELECT lower(email) AS email, max(last_sign_in_at) AS at FROM users WHERE email <> '' GROUP BY lower(email)`
    )
    const byEmail = new Map<string, (typeof people)[number]>()
    for (const p of people) {
      const others = Array.isArray(p.other_emails) ? p.other_emails.filter((e): e is string => typeof e === 'string') : []
      for (const e of [p.email, ...others]) {
        const key = e?.trim().toLowerCase()
        // A person still in use wins over an archived one with the same address.
        if (key && (!byEmail.has(key) || (byEmail.get(key)!.archived && !p.archived))) byEmail.set(key, p)
      }
    }
    const appSignIn = new Map(signIns.map((s) => [s.email, new Date(s.at).toISOString()]))
    const now = this.now()
    const held = new Set<string>()
    const accounts: CompanyAccount[] = users.map((u) => {
      const email = u.primaryEmail.toLowerCase()
      held.add(email)
      const p = byEmail.get(email)
      const a: Omit<CompanyAccount, 'flag'> = {
        id: u.id,
        email,
        name: u.name?.fullName ?? '',
        suspended: !!u.suspended,
        archived: !!u.archived,
        admin: !!u.isAdmin,
        lastSignIn: u.lastLoginTime && Date.parse(u.lastLoginTime) > Date.UTC(1971, 0, 1) ? u.lastLoginTime : null,
        created: u.creationTime ?? null,
        appSignIn: appSignIn.get(email) ?? null,
        person: p ? { id: p.id, name: p.name, kind: p.kind, archived: p.archived } : null,
      }
      return { ...a, flag: accountFlag(a, now) }
    })
    const domains = new Set(accounts.map((a) => a.email.split('@')[1]))
    const noAccount = people
      .filter((p) => p.kind === 'staff' && !p.archived)
      .flatMap((p) => {
        const email = p.email?.trim().toLowerCase()
        return email && domains.has(email.split('@')[1]) && !held.has(email) ? [{ id: p.id, name: p.name, email }] : []
      })
    return { accounts, noAccount }
  }

  private async directory(r: Row): Promise<DirectoryUser[]> {
    const token = await this.token(r)
    const users: DirectoryUser[] = []
    let page: string | undefined
    // A company's accounts fit on a page or two; ten is a guard against a page token that never ends.
    for (let i = 0; i < 10; i++) {
      const q = new URLSearchParams({ customer: 'my_customer', maxResults: '500', orderBy: 'email', projection: 'basic', viewType: 'admin_view' })
      if (page) q.set('pageToken', page)
      let res: Response
      try {
        res = await this.fetch(`${DIRECTORY_API}/users?${q}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) })
      } catch {
        throw new GoogleError('busy', 0, 'unreachable', "Couldn't reach Google")
      }
      if (!res.ok) {
        if (res.status === 401) this.access = undefined
        throw new GoogleError(res.status === 401 ? 'expired' : res.status === 403 ? 'access' : res.status === 429 || res.status >= 500 ? 'busy' : 'refused', res.status, '', `Google answered ${res.status}`)
      }
      const body = (await res.json()) as { users?: DirectoryUser[]; nextPageToken?: string }
      users.push(...(body.users ?? []).filter((u) => u && typeof u.primaryEmail === 'string'))
      page = body.nextPageToken
      if (!page) break
    }
    return users
  }

  private async token(r: Row): Promise<string> {
    if (this.access && this.access.until > Date.now()) return this.access.token
    const key = this.secret && r.refresh_token && r.account_sub ? open(this.secret, r.refresh_token, r.account_sub) : undefined
    if (!key || !this.google) throw new GoogleError('revoked', 0, '', 'The key can’t be unlocked')
    const t = await this.google.refresh(key)
    this.access = { token: t.accessToken, until: Date.now() + (t.expiresIn - 60) * 1000 }
    return t.accessToken
  }

  /** What went wrong in words for the card; a lasting problem is kept so the card asks to connect again. */
  private async stopped(err: unknown): Promise<{ words: string; lasting: boolean }> {
    const problem = err instanceof GoogleError ? err.problem : 'busy'
    if (problem === 'revoked' || problem === 'access') {
      const words =
        problem === 'access'
          ? 'Google won’t give the app the list of accounts. Check the Admin SDK API is on for the app in Google Cloud, then connect again as a Workspace admin.'
          : 'Google no longer accepts the app’s key for the list of accounts. Connect again as a Workspace admin.'
      await this.db.query(`UPDATE company_accounts_link SET state = 'reconnect', problem = $2 WHERE id = $1`, [LINK_ID, words])
      this.access = undefined
      return { words, lasting: true }
    }
    return { words: 'Google couldn’t be asked for the list just now. Try again in a minute.', lasting: false }
  }
}

/** Connecting under Admin › Connections and reading the list: directors only, as everything about who can get in is. */
export function registerCompanyAccountsRoutes(app: FastifyInstance, { accounts, google, secret }: { accounts: CompanyAccounts; google: Google | undefined; secret: string | undefined }) {
  const callbackUrl = (req: FastifyRequest) => `${publicOrigin(req)}/api/company-accounts/callback`
  const back = (reply: FastifyReply, outcome: Outcome) => reply.redirect(`/?accounts=${outcome}#admin/connections`, 303)

  app.get('/api/company-accounts', { config: { needs: 'company' } }, async (_req, reply): Promise<CompanyAccountsStatus> => {
    reply.header('cache-control', 'no-store')
    return accounts.status()
  })

  app.get('/api/company-accounts/connect', { config: { needs: 'company', rateLimit: CONNECT_LIMIT } }, async (req, reply) => {
    reply.header('cache-control', 'no-store')
    if (!google || !secret) return back(reply, 'off')
    const state = randomBytes(16).toString('base64url')
    const verifier = randomBytes(32).toString('base64url')
    setCookie(req, reply, ATTEMPT_COOKIE, [state, verifier].join('.'), { maxAge: 600, path: ATTEMPT_PATH })
    const codeChallenge = createHash('sha256').update(verifier).digest('base64url')
    return reply.redirect(google.authorizeUrl({ state, codeChallenge, redirectUri: callbackUrl(req), scopes: [DIRECTORY_SCOPE] }), 302)
  })

  app.get<{ Querystring: { code?: string; state?: string; error?: string } }>('/api/company-accounts/callback', { config: { needs: 'company', rateLimit: CONNECT_LIMIT } }, async (req, reply) => {
    reply.header('cache-control', 'no-store')
    if (!google || !secret) return back(reply, 'off')
    const [state, verifier] = (readCookie(req, ATTEMPT_COOKIE) ?? '').split('.')
    clearCookie(req, reply, ATTEMPT_COOKIE, ATTEMPT_PATH)
    if (req.query.error) return back(reply, req.query.error === 'access_denied' ? 'cancelled' : 'failed')
    // The state must match the one this browser left with, or someone is trying to connect their own account here.
    if (!state || !verifier || !req.query.code || req.query.state !== state) return back(reply, 'failed')
    let connected
    try {
      connected = await google.exchange({ code: req.query.code, codeVerifier: verifier, redirectUri: callbackUrl(req) })
    } catch (err) {
      req.log.warn({ err: faultForLog(err) }, 'Connecting the company accounts failed')
      return back(reply, 'failed')
    }
    if (!connected.scopes.includes(DIRECTORY_SCOPE) || !connected.refreshToken) {
      await google.revoke(connected.refreshToken ?? connected.accessToken)
      return back(reply, connected.refreshToken ? 'missing' : 'failed')
    }
    const { identity } = connected
    await accounts.connected({ email: identity.email, sub: identity.subject, sealedKey: seal(secret, connected.refreshToken, identity.subject), by: req.user?.id ?? null })
    return back(reply, 'connected')
  })

  app.post('/api/company-accounts/disconnect', { config: { needs: 'company' } }, async (_req, reply): Promise<CompanyAccountsStatus> => {
    reply.header('cache-control', 'no-store')
    await accounts.disconnect()
    return accounts.status()
  })
}
