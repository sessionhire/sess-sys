import { FILE_HEAD_BYTES, fileTypeOf, MAX_FILE_BYTES, newId, REPORT_LENGTH, REPORT_SHOTS, reportSent, SHOT_TYPES, type Person, type ShotType } from '@sh/shared'
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { renderGone } from '../crew/page.ts'
import { renderReports, type ReportsPage } from '../crew/reports-page.ts'
import { personByToken } from '../crew/store.ts'
import type { Db } from '../db.ts'
import { describeDevice } from '../devices.ts'
import { NotKept, type DocumentFiles } from '../documents/files.ts'
import { NotAForm, readForm } from '../documents/form.ts'
import { claimFile } from '../documents/store.ts'
import { REPORT_SENT_ACTION } from '../history-words.ts'
import { ownPagePath, publicOrigin } from '../http.ts'
import { serverChange } from '../kernel.ts'
import { officeFor } from '../office/store.ts'
import type { ReportIssues } from './issues.ts'
import { reportsBy } from './store.ts'

/**
 * A bug in the app, or an idea for it, sent from a freelancer's own page (ADR 0317), with up to three screenshots (ADR
 * 0319): kept for the office and directors, who read it under Admin › Reports. A form with a file posts as multipart; one
 * from a server with nowhere to keep files, or a page opened before screenshots came, posts as the other forms do.
 */

/** Three screenshots at their largest, and room to be told in words that there were too many: a browser still sending drops an answer that comes early. */
const ROUTE_LIMIT = 40 * 1024 * 1024
/** The most files read out of a form, so choosing a few too many is said in words too. */
const FILES_READ = 20
/** The most bugs and ideas one person sends in a day: a link passed on can't fill the office's list. */
const REPORTS_A_DAY = 20
/** The id the page gives its form: one of the app's own (newId). */
const FORM_ID = /^[a-z0-9]{8,32}$/

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })

/** What the page says after a send, by the code in its address. */
const SAID = {
  bug: { ok: true, text: "Thanks, the office has it. You'll see here when it's fixed." },
  idea: { ok: true, text: "Thanks, the office has your idea. You'll see here where it's at." },
  'too-big': { ok: false, text: "Those screenshots were too big to send, so nothing went. Write it again with fewer, or without them." },
  'try-again': { ok: false, text: "That didn't go through. Try again." },
} as const

type Req = FastifyRequest<{ Params: { token: string }; Querystring: { m?: string } }>

const shotType = (b: Buffer): ShotType | undefined => {
  const found = fileTypeOf(b.subarray(0, FILE_HEAD_BYTES))
  return 'type' in found ? SHOT_TYPES.find((t) => t === found.type) : undefined
}

/** What's wrong with the files chosen, in words, or nothing. */
function shotsRefused(shots: readonly Buffer[], files: DocumentFiles): string | undefined {
  if (!shots.length) return undefined
  if (!files.on) return "Screenshots can't be kept here just now. Send it without them."
  if (shots.length > REPORT_SHOTS) return `That's ${shots.length} screenshots, and ${REPORT_SHOTS} is the most.`
  if (shots.some((s) => s.length > MAX_FILE_BYTES)) return 'One of those is over 10 MB.'
  if (shots.some((s) => !shotType(s))) return "One of those isn't a picture the office can open. Screenshots, and JPEG, PNG or WebP photos, are fine."
  return undefined
}

export function registerLinkReports(app: FastifyInstance, { db, files, issues }: { db: Db; files: DocumentFiles; issues: ReportIssues }) {
  const noStore = (reply: FastifyReply) => reply.header('cache-control', 'no-store').header('x-robots-tag', 'noindex')
  const gone = async (reply: FastifyReply) => noStore(reply).code(404).type('text/html').send(renderGone(await officeFor(db)))
  const back = (reply: FastifyReply, token: string, m: keyof typeof SAID) => noStore(reply).redirect(`/f/${encodeURIComponent(token)}/app?${new URLSearchParams({ m })}`, 303)
  const page = async (req: Req, person: Person, flash?: ReportsPage['flash'], kept?: URLSearchParams) =>
    renderReports({
      base: `${publicOrigin(req)}${ownPagePath(req, person.linkToken)}`,
      today: today(),
      office: await officeFor(db),
      reports: await reportsBy(db, person.id),
      files: files.on,
      flash,
      kept,
    })

  app.get('/f/:token/app', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person) return gone(reply)
    const m = req.query.m
    return noStore(reply)
      .type('text/html')
      .send(await page(req, person, m && Object.hasOwn(SAID, m) ? SAID[m as keyof typeof SAID] : undefined))
  })

  /** Whose link a form is being sent on, found before its body is read. */
  const sender = new WeakMap<FastifyRequest, Person>()

  void app.register(async (scope) => {
    scope.addContentTypeParser('multipart/form-data', { parseAs: 'buffer', bodyLimit: ROUTE_LIMIT }, (_req, body, done) => done(null, body))

    scope.post(
      '/f/:token/app',
      {
        // The link is looked up before the body is read, so a made-up link never has files read into the server's memory for it.
        onRequest: async (req: Req, reply) => {
          const person = await personByToken(db, req.params.token)
          if (!person) return gone(reply)
          sender.set(req, person)
        },
        errorHandler: (err: FastifyError, req: Req, reply) => {
          if (err.code === 'FST_ERR_CTP_BODY_TOO_LARGE') return back(reply, req.params.token, 'too-big')
          throw err
        },
      },
      async (req: Req, reply) => {
        const person = sender.get(req)!
        let form = new URLSearchParams()
        let shots: Buffer[] = []
        if (req.body instanceof URLSearchParams) form = req.body
        else if (Buffer.isBuffer(req.body)) {
          try {
            // Read past the longest there can be, so one too long is refused in words rather than cut short.
            const read = readForm(req.body, req.headers['content-type'], FILES_READ, REPORT_LENGTH * 3)
            form = new URLSearchParams(read.fields)
            shots = read.files.filter((f) => f.length > 0)
          } catch (err) {
            if (err instanceof NotAForm) return back(reply, person.linkToken, 'try-again')
            throw err
          }
        }
        // A page drawn again keeps what was typed, but no browser lets it keep the files.
        const turnedDown = async (text: string, field: 'kind' | 'what' | 'shots' | 'form') =>
          noStore(reply)
            .code(422)
            .type('text/html')
            .send(await page(req, person, { ok: false, text: shots.length && files.on ? `${text} Choose your screenshots again before you send it.` : text, field }, form))
        const read = reportSent.safeParse({ kind: form.get('kind') ?? '', what: form.get('what') ?? '' })
        if (!read.success) {
          const issue = read.error.issues[0]!
          return turnedDown(issue.message, issue.path[0] === 'kind' ? 'kind' : 'what')
        }
        const refused = shotsRefused(shots, files)
        if (refused) return turnedDown(refused, files.on ? 'shots' : 'form')
        const { kind, what } = read.data
        // The page gives the form an id of its own, so the same form sent twice is one report.
        const given = form.get('id') ?? ''
        const id = FORM_ID.test(given) ? given : newId()
        const { rows } = await db.query<{ again: boolean; today: number }>(
          `SELECT EXISTS (SELECT 1 FROM app_reports WHERE id = $1) AS again,
                  (SELECT count(*)::int FROM app_reports WHERE person_id = $2 AND sent_at > now() - interval '1 day') AS today`,
          [id, person.id]
        )
        if (!rows[0]!.again) {
          if (rows[0]!.today >= REPORTS_A_DAY) return turnedDown("That's a lot in one day. Send the rest tomorrow, or ring the office if it's urgent.", 'form')
          const keys: string[] = []
          try {
            for (const shot of shots) keys.push(await files.keep(shot))
            const device = describeDevice(req.headers['user-agent'])
            await serverChange(db, { name: REPORT_SENT_ACTION, args: { id, kind }, link: person.id, device }, async (ctx) => {
              const added = await ctx.tx.query<{ id: string }>(
                'INSERT INTO app_reports (id, kind, what, person_id, device) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING RETURNING id',
                [id, kind, what, person.id, device ?? null]
              )
              // Sent twice at once: the first has its own copies, and these stay on the list of files to delete.
              if (!added.rows.length) return
              for (const [place, key] of keys.entries()) {
                await claimFile(ctx.tx, key)
                await ctx.tx.query('INSERT INTO app_report_shots (id, report_id, place, file_key, file_type, file_bytes) VALUES ($1, $2, $3, $4, $5, $6)', [
                  newId(),
                  id,
                  place,
                  key,
                  shotType(shots[place]!)!,
                  shots[place]!.length,
                ])
              }
            })
          } catch (err) {
            for (const key of keys) await files.drop(key).catch(() => {})
            if (err instanceof NotKept) return turnedDown("The screenshots couldn't be kept just now, so nothing went. Try again in a minute, or send it without them.", 'shots')
            throw err
          }
        }
        void issues.kick()
        return back(reply, person.linkToken, kind)
      }
    )
  })
}
