import {
  DEBRIEF_ANSWER_LENGTH,
  DEBRIEF_QUESTIONS,
  dayLabel,
  debriefAsked,
  debriefOpen,
  irishToday,
  newId,
  wentToPlan,
  type DebriefKey,
  type DebriefView,
  type JobView,
  type PastDebriefs,
  type View,
} from '@sh/shared'
import { useState, type FormEvent } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { Heading } from '../Icon.tsx'
import { useAccess } from '../role.ts'
import { SavedLine } from '../stock/common.tsx'
import { client } from '../sync.ts'
import { useToday } from '../view.ts'

/**
 * How the job went (ADR 0257): each member of staff's debrief of it, three
 * questions while it's fresh. One job: get what the crew learnt written
 * down before it's forgotten, where the next job for this client or at
 * this venue can find it. It asks from the job's last day for a month, and
 * shows those already written for good. A blank one is a press: "It all
 * went to plan" is an answer too (Default Effect: the easiest path is
 * still an answer).
 *
 * Read in full by the office, directors and heads; anyone else sees their
 * own. Nothing here contacts anyone.
 */

type Answers = Record<DebriefKey, string>
const BLANK: Answers = { wrong: '', unused: '', venue: '' }

/** Whether the card is on the page at all: once the job is on, or once one is written. */
export const showsDebriefs = (view: View, job: JobView, today: string) => debriefOpen(job, today) || view.debriefs.of(job.id).length > 0

export function DebriefCard({ view, job }: { view: View; job: JobView }) {
  const today = useToday()
  const access = useAccess()
  const all = view.debriefs.of(job.id)
  const mine = view.debriefs.mine(job.id, access.personId)
  const mayWrite = access.can('debrief') && debriefOpen(job, today)
  const [editing, setEditing] = useState(false)
  const [said, setSaid] = useState('')
  const { run, error } = useAct()
  const others = all.filter((d) => d.id !== mine?.id)
  const edit = () => {
    setSaid('')
    setEditing(true)
  }
  const name = (by: string | null) => writerName(view, by)

  const save = (answers: Answers, seen?: number) =>
    run(() => client.mutate('debrief.save', { id: mine?.id ?? newId(), jobId: job.id, ...(mine ? {} : { by: access.personId ?? null }), ...answers }, seen)).then((ok) => {
      if (!ok) return
      setEditing(false)
      setSaid(wentToPlan(answers) ? 'Saved: it all went to plan.' : 'Debrief saved.')
    })

  return (
    <section className="card debrief" aria-label="How it went">
      <Heading icon="message">How it went</Heading>
      {mayWrite && !mine && !editing && (
        <>
          <p className="hint">
            {debriefAsked(job, today) ? "Three questions while it's fresh" : 'Three questions, once the show is done'}: what went wrong, what went out and wasn't used, and what
            the next crew should know about the venue.
          </p>
          <div className="actions">
            <button type="button" onClick={edit}>
              Answer the three questions
            </button>
            <button type="button" className="link" onClick={() => void save(BLANK)}>
              It all went to plan
            </button>
          </div>
          <Refusal error={error} />
        </>
      )}
      {editing && <DebriefForm said={mine ?? BLANK} onSave={save} onCancel={() => setEditing(false)} error={error} />}
      <SavedLine text={said} />
      {mine && !editing && <DebriefRead d={mine} who="You" onChange={access.can('debrief') ? edit : undefined} />}
      {others.map((d) => (
        <DebriefRead key={d.id} d={d} who={name(d.by)} />
      ))}
      {!mayWrite && all.length === 0 && <p className="empty">Nobody has said how it went yet.</p>}
    </section>
  )
}

function DebriefForm({ said, onSave, onCancel, error }: { said: Answers; onSave: (a: Answers, seen: number) => Promise<void>; onCancel: () => void; error: string }) {
  const { f, setF, overtaken, seen } = useBoxes<Answers>('debrief.save', { wrong: said.wrong, unused: said.unused, venue: said.venue })
  const [theirs, setTheirs] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const theirs = overtaken()
    setTheirs(theirs)
    if (!theirs) void onSave(f, seen)
  }
  return (
    <form className="grid-form" onSubmit={submit} aria-label="Your debrief">
      {DEBRIEF_QUESTIONS.map((q) => (
        <label key={q.key} className="wide">
          {q.ask}
          <textarea rows={3} value={f[q.key]} maxLength={DEBRIEF_ANSWER_LENGTH} placeholder={q.hint} onChange={(e) => setF({ ...f, [q.key]: e.target.value })} />
        </label>
      ))}
      <small className="wide">Leave one blank if there's nothing to say. The office and heads of department read it.</small>
      <Refusal error={theirs || error} className="wide" />
      <div className="actions wide">
        <button type="submit" className="primary">
          Save debrief
        </button>
        <button type="button" className="link quiet" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}

function DebriefRead({ d, who, onChange, venue = true }: { d: DebriefView; who: string; onChange?: () => void; venue?: boolean }) {
  const when = d.pending ? 'Waiting to send' : dayLabel(irishToday(new Date(d.savedAt)))
  // Of another venue, what was said about that venue isn't this one's.
  const shown = venue ? d : { ...d, venue: '' }
  return (
    <article className="debrief-one" aria-label={`${who === 'You' ? 'Your' : `${who}'s`} debrief`}>
      <p className="debrief-who">
        <strong>{who}</strong> <span className="muted">· {when}</span>
        {onChange && (
          <>
            {' '}
            <button type="button" className="link quiet" onClick={onChange} aria-label={`Change ${who === 'You' ? 'your' : `${who}'s`} debrief`}>
              Change
            </button>
          </>
        )}
      </p>
      {wentToPlan(shown) ? (
        <p>It all went to plan.</p>
      ) : (
        <dl className="facts debrief-answers">
          {DEBRIEF_QUESTIONS.filter((q) => shown[q.key]).map((q) => (
            <div key={q.key}>
              <dt>{q.shown}</dt>
              <dd className="lines">{d[q.key]}</dd>
            </div>
          ))}
        </dl>
      )}
    </article>
  )
}

/** "Sean Walsh" for a debrief's writer, or Someone. */
const writerName = (view: View, by: string | null) => (by ? (view.crew.people.find((p) => p.id === by)?.name ?? 'Someone') : 'Someone')

/** What it shares with the job or venue asking, in a few words. */
const SAME_WORDS: Record<PastDebriefs['same'], string> = { venue: 'Same venue', client: 'Same client, another venue', both: 'Same venue and client' }

/**
 * Past jobs and what was said of them (ADR 0257, step 2), latest first: on a venue's page, and as "Last time here" on a
 * quote. Each job goes to its own page; a job for the same client at another venue leaves out what was said about that
 * venue.
 */
export function PastDebriefsList({ view, past, same = true }: { view: View; past: readonly PastDebriefs<JobView>[]; same?: boolean }) {
  return (
    <ul className="past-debriefs">
      {past.map((p) => (
        <li key={p.job.id}>
          <p className="past-debrief-job">
            <a href={`#jobs/${encodeURIComponent(p.job.id)}`}>{p.job.name}</a>
            <span className="muted">
              {p.job.span ? ` · ${dayLabel(p.job.span.end)}` : ''}
              {same ? ` · ${SAME_WORDS[p.same]}` : ''}
            </span>
          </p>
          {p.debriefs.map((d) => (
            <DebriefRead key={d.id} d={d} who={writerName(view, d.by)} venue={p.same !== 'client'} />
          ))}
        </li>
      ))}
    </ul>
  )
}
