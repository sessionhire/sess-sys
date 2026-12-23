import {
  acceptPath,
  behindRows,
  changesFromJob,
  dayLabel,
  inRacks,
  irishToday,
  linesBehind,
  money,
  movedLines,
  type QuoteView,
  type View,
} from '@sh/shared'
import { Refusal, useAct } from '../act.tsx'
import { useGiveWay } from '../giveWay.ts'
import { WAITING_TO_SYNC } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { useToday } from '../view.ts'
import { NewOnJob, pickFirst } from './QuoteAdd.tsx'
import { NewVersion } from './QuoteRecords.tsx'

/**
 * The job since its quote went, on the version that counts. The job may have moved: other days, another venue or client, while
 * the client's page and PDF stay as they went (ADR 0307). And work may have been put on it or taken off (user flows of 13
 * November 2026, finding 2): only a draft said so before, so kit or crew put on after sending, or after the client's yes, was on
 * nobody's quote. Either is answered by Amend quote, whose draft takes what has changed in one press; a job that has moved, by
 * Leave as is too, for a move the client knows of and is charged the same for.
 */
export function SinceSent({ q, view, plain, onMade }: { q: QuoteView; view: View; /** The job's own Next holds the page's one red. */ plain?: boolean; onMade: (id: string) => void }) {
  const today = useToday()
  const m = view.money
  const { run, error } = useAct()
  const stands = !!q.moved?.stands
  const { next, press } = useGiveWay<HTMLButtonElement>(stands)
  const say = (mark: string | null) => press(() => run(() => client.mutate('quote.stands', { id: q.id, for: mark })))

  const source = m.sourceOf(q.projectId)
  const racked = inRacks(q.lines)
  const packaged = new Set(q.lines.flatMap((l) => (l.packageId ? (m.package(l.packageId)?.items ?? []).map((i) => i.modelId) : [])))
  let n = 0
  const { added, gone, changed } = changesFromJob(
    q.lines.filter((l) => !racked.has(l)),
    source.kit,
    source.crew,
    { product: m.productPrice, role: m.rolePrice, rate: m.productRate },
    () => `since-${n++}`,
    packaged
  )
  const moved = q.moved && !stands ? movedLines(q, today) : []
  // A crew call made longer, or kit put on another part of the job. Where the job's own days have moved, its lines' days follow.
  const now = q.moved?.what.includes('days') ? undefined : m.jobNow(q.projectId, q.forName)
  const longer = now ? behindRows(linesBehind(q.lines, q.forJob, now).behind) : []
  const yes = q.status === 'accepted'
  const online = q.status === 'sent' && !!m.quoting.acceptOnline && !!q.acceptToken
  return (
    <>
      {moved.length + longer.length + added.length + gone.length + changed.length > 0 && (
        <section className="job-changes attention" aria-label={`The job has ${moved.length ? 'moved' : 'changed'} since the quote went`}>
          <p>
            <b>
              {moved.length
                ? `The job has moved since version ${q.version} went to the client${yes ? ', who has said yes to it' : ''}.`
                : yes
                  ? `The job has changed since the client said yes to version ${q.version}: this isn't on the quote they accepted.`
                  : `The job has changed since version ${q.version} went to the client.`}
            </b>
          </p>
          <ul>
            {moved.map((words) => (
              <li key={words}>{words}</li>
            ))}
            {longer.map((r) => (
              <li key={r.key}>{r.words}</li>
            ))}
            {pickFirst(added, source.kit).map((l) => (
              <NewOnJob key={l.id} line={l} kit={source.kit} />
            ))}
            {changed.map((c) => (
              <li key={c.line.id}>
                {c.line.what}: {c.qty} on the job, {c.line.qty} on the quote
              </li>
            ))}
            {gone.map((l) => (
              <li key={l.id}>No longer on the job: {l.what}</li>
            ))}
          </ul>
          {moved.length > 0 && (
            <p>
              {yes ? 'What they agreed to' : 'What they have'} stays as it went, at {money(q.totals.gross)} including VAT
              {online ? ', and they can still accept it on ' : '.'}
              {online && (
                <>
                  <a href={acceptPath(q.acceptToken!)} target="_blank" rel="noreferrer">
                    their link
                  </a>
                  .
                </>
              )}
            </p>
          )}
          <div className="actions">
            <NewVersion q={q} onMade={onMade} primary={moved.length > 0 && !plain} />
            {moved.length > 0 && (
              <button type="button" ref={next} className="link quiet" onClick={() => say(q.moved!.mark)}>
                Leave as is
              </button>
            )}
          </div>
          <Refusal error={error} />
        </section>
      )}
      {stands && q.stands && (
        <p className="hint quote-stands">
          {q.stands.by ? `${q.stands.by} left` : 'Left'} version {q.version} as it is on {dayLabel(irishToday(new Date(q.stands.at)), today)}
          {q.pending ? `, ${WAITING_TO_SYNC.toLowerCase()}` : ''}, though the job has moved since. {movedLines(q, today).join('. ')}.{' '}
          <button type="button" ref={next} className="link" onClick={() => say(null)} aria-label={`Undo: version ${q.version} left as it is`}>
            Undo
          </button>
        </p>
      )}
    </>
  )
}
