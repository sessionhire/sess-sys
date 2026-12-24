import type { AppReports } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { FROM_THE_APP, type Issue } from '../src/reports/issues.ts'
import { IPHONE, server, staff, WINDOWS } from './people.ts'

/** Bugs and ideas as issues on GitHub (ADR 0322), with GitHub stood in for. */

const PERSON = { phone: null, skills: [], dayRateCents: null, notes: '', email: null, kind: 'freelancer' as const }
const HOUR = 60 * 60_000

function github() {
  const issues: (Issue & { title: string; body: string })[] = []
  const state = { down: false, sent: '' }
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
  const get = (async (url: string | URL | Request, init?: RequestInit) => {
    if (state.down) return answer(401, { message: 'Bad credentials' })
    const { pathname } = new URL(String(url))
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    state.sent += String(init?.body ?? '')
    const one = /\/issues\/(\d+)$/.exec(pathname)
    if (init?.method === 'POST') {
      const made = { number: 700 + issues.length, state: 'open' as const, title: body.title, body: body.body, labels: body.labels.map((name: string) => ({ name })) }
      issues.push(made)
      return answer(201, made)
    }
    if (!one) return answer(200, issues)
    const i = issues.find((x) => x.number === Number(one[1]))
    if (!i) return answer(404, {})
    if (init?.method === 'PATCH') Object.assign(i, body, { labels: body.labels.map((name: string) => ({ name })), closed_at: body.state === 'closed' ? new Date().toISOString() : null })
    return answer(200, i)
  }) as typeof fetch
  return { issues, state, fetch: get }
}

async function setUp(startedAt = new Date()) {
  const hub = github()
  const { app, db } = await server({ issues: { token: 'a-key', appUrl: 'https://app.example', fetch: hub.fetch, startedAt } })
  const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
  await colly.send('person.upsert', { ...PERSON, id: 'colly', name: 'Colly Hewson', kind: 'staff', email: 'colly@sessionhire.com' })
  await colly.send('person.role', { id: 'colly', role: 'director' })
  await colly.send('person.upsert', { ...PERSON, id: 'dara', name: 'Dara Kelly' })
  const link = `/f/${(await db.query<{ link_token: string }>("SELECT link_token FROM people WHERE id = 'dara'")).rows[0]!.link_token}`
  const send = async (id: string, kind: string, what: string) => {
    await app.inject({ method: 'POST', url: `${link}/app`, headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': IPHONE }, payload: new URLSearchParams({ id, kind, what }).toString() })
    await app.reportIssues.kick()
  }
  const one = async (id: string) => (await app.inject({ url: '/api/reports', cookies: colly.cookies })).json<AppReports>().reports.find((r) => r.id === id)!
  const say = async (id: string, state: string) => {
    await app.inject({ method: 'POST', url: `/api/reports/${id}`, cookies: colly.cookies, payload: { state } })
    await app.reportIssues.kick()
  }
  return { ...hub, app, db, colly, link, send, one, say }
}

describe('bugs and ideas as issues on GitHub', () => {
  it('opens one issue for each, which says nothing of who sent it or what they wrote', async () => {
    const { app, issues, state, send, one } = await setUp()
    await send('abcdef1234', 'bug', 'The map is blank for Electric Picnic')
    await send('abcdef1234', 'bug', 'The map is blank for Electric Picnic')
    await send('abcdef5678', 'idea', 'Show the weather')
    await app.reportIssues.kick()
    expect(issues.map((i) => [i.title, i.labels.map((l) => l.name)])).toEqual([
      ["A bug, from a freelancer's page", [FROM_THE_APP, 'bug']],
      ["An idea, from a freelancer's page", [FROM_THE_APP, 'enhancement']],
    ])
    expect(issues[0]!.body).toContain('https://app.example/#admin/reports')
    expect(state.sent).not.toMatch(/map is blank|Electric|weather|Dara|Kelly|iPhone|abcdef|\/f\//)
    expect((await one('abcdef1234')).issue).toEqual({ number: 700, url: 'https://github.com/sessionhire/sess-sys/issues/700' })
  })

  it('moves the report when its issue moves, and the sender reads it', async () => {
    const { app, colly, issues, link, send, one } = await setUp()
    await send('abcdef1234', 'bug', 'The map is blank')
    const issue = issues[0]!
    issue.labels.push({ name: 'being built' })
    await app.reportIssues.kick()
    expect((await one('abcdef1234')).state).toBe('building')
    expect((await app.inject({ url: `${link}/app` })).body).toContain('<span class="tag">Being built</span>')
    expect(JSON.stringify(await colly.history())).toContain('Marked a report about the app as being built')
    Object.assign(issue, { state: 'closed', state_reason: 'not_planned', closed_at: new Date().toISOString() })
    await app.reportIssues.kick()
    expect((await one('abcdef1234')).state).toBe('no')
  })

  it('says a fix is live only once a copy of the app that has it is running', async () => {
    const { app, issues, send, one } = await setUp(new Date(Date.now() - HOUR))
    await send('abcdef1234', 'bug', 'The map is blank')
    Object.assign(issues[0]!, { state: 'closed', state_reason: 'completed', closed_at: new Date().toISOString() })
    await app.reportIssues.kick()
    await app.reportIssues.kick()
    expect((await one('abcdef1234')).state).toBe('building')
    // Closed before this copy started, as the next copy sees it.
    issues[0]!.closed_at = new Date(Date.now() - 2 * HOUR).toISOString()
    await app.reportIssues.kick()
    expect((await one('abcdef1234')).state).toBe('done')
  })

  it('moves the issue when the office moves the report, its other labels kept, and stays there', async () => {
    const { app, issues, send, one, say } = await setUp(new Date(Date.now() - HOUR))
    await send('abcdef1234', 'idea', 'Show the weather')
    const labels = () => issues[0]!.labels.map((l) => l.name)
    issues[0]!.labels.push({ name: 'good first issue' })
    await say('abcdef1234', 'looking')
    expect(labels()).toEqual([FROM_THE_APP, 'enhancement', 'good first issue', 'looking into it'])
    await say('abcdef1234', 'done')
    expect([issues[0]!.state, issues[0]!.state_reason, labels()]).toEqual(['closed', 'completed', [FROM_THE_APP, 'enhancement', 'good first issue']])
    await app.reportIssues.kick()
    expect((await one('abcdef1234')).state).toBe('done')
    await say('abcdef1234', 'open')
    expect(issues[0]!.state).toBe('open')
  })

  it('still takes reports while GitHub says no, says so on Status, and opens them after', async () => {
    const { app, db, colly, issues, state, send, one } = await setUp()
    const status = async () => (await app.inject({ url: '/api/status?again=1', cookies: colly.cookies })).json().checks.find((c: { id: string }) => c.id === 'issues')
    state.down = true
    await send('abcdef1234', 'bug', 'The map is blank')
    expect(await one('abcdef1234')).toMatchObject({ state: 'open', issue: null })
    expect(await status()).toMatchObject({ state: 'warn', says: expect.stringContaining('401') })
    state.down = false
    await db.query("UPDATE app_reports SET issue_tried_at = now() - interval '11 minutes'")
    await app.reportIssues.kick()
    expect(issues).toHaveLength(1)
    expect(await status()).toMatchObject({ state: 'ok' })
  })
})
