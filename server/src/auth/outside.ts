import type { OutsideSignIn, OutsideSignInsStatus } from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import type { Db } from '../db.ts'
import type { AuthConfig } from './config.ts'

/**
 * Who signs in from outside the company's Workspace (ADR 0226): every
 * address of staff on Crew that isn't on a company domain, as any of them
 * can sign in with Google, with when each last did. For the directors, as
 * everything about who can get in is. Addresses the server's settings name
 * (STAFF_EMAILS) are left out: they get in whoever has them.
 */
export async function outsideSignIns(db: Db, auth: AuthConfig | undefined): Promise<OutsideSignInsStatus> {
  if (!auth) return { available: false, domains: [], people: [] }
  const { rows: people } = await db.reads.query<{ id: string; name: string; email: string | null; other_emails: unknown }>(
    `SELECT id, name, email, other_emails FROM people WHERE kind = 'staff' AND NOT archived ORDER BY lower(name), id`
  )
  const { rows: seen } = await db.reads.query<{ email: string; at: Date | string }>(
    `SELECT lower(email) AS email, max(last_sign_in_at) AS at FROM users WHERE outside GROUP BY lower(email)`
  )
  const last = new Map(seen.map((r) => [r.email, new Date(r.at).toISOString()]))
  const list: OutsideSignIn[] = []
  for (const p of people) {
    const others = Array.isArray(p.other_emails) ? p.other_emails.filter((e): e is string => typeof e === 'string') : []
    const addresses = [...new Set([p.email ?? '', ...others].map((e) => e.trim().toLowerCase()).filter(Boolean))]
    for (const email of addresses) {
      const domain = email.split('@')[1] ?? ''
      if (!domain || auth.domains.includes(domain) || auth.emails.includes(email)) continue
      const at = last.get(email)
      list.push({ personId: p.id, name: p.name, email, ...(at ? { lastSignIn: at } : {}) })
    }
  }
  return { available: true, domains: auth.domains, people: list }
}

export function registerOutsideSignIns(app: FastifyInstance, db: Db, auth: AuthConfig | undefined) {
  app.get('/api/outside-sign-ins', { config: { needs: 'company' } }, async (_req, reply): Promise<OutsideSignInsStatus> => {
    reply.header('cache-control', 'no-store')
    return outsideSignIns(db, auth)
  })
}
