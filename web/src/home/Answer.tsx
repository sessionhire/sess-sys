import { dayLabel, firstName, type PersonView, type TaskView, type View } from '@sh/shared'
import { useState } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'

/**
 * The answer to a question Claude raised from an email (ADR 0287): what the
 * client said, written by whoever asked them. One box and one press, on the
 * to-do list's row and on the job's page beside what Claude read. Saved, the
 * question is ticked off, the answer is kept with the job, and Claude reads
 * it the next time mail comes on the thread, so it isn't asked twice.
 */
export function AnswerBox({ task, me, onSaved, onCancel }: { task: TaskView; me: PersonView | undefined; onSaved?: () => void; onCancel?: () => void }) {
  const { f, set, overtaken, seen } = useBoxes('task.answer', { answer: task.answer ?? '' })
  const { answer } = f
  const { run, error, refuse } = useAct()
  const save = () => {
    if (!answer.trim()) return refuse('Write what the client said. If it no longer needs asking, tick it off instead.')
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    void run(() => client.mutate('task.answer', { id: task.id, answer, by: me?.id ?? null }, seen)).then((ok) => ok && onSaved?.())
  }
  // Not a form of its own: on a job's page it sits inside the quote's form, and a form can't hold another.
  return (
    <div className="answer-box" role="group" aria-label={`Answer: ${task.title}`}>
      <label>
        The answer
        <textarea value={answer} onChange={(e) => set({ answer: e.target.value })} rows={2} maxLength={2000} placeholder="What the client said" />
      </label>
      <p className="hint">Kept with the job, and Claude reads it when the next email comes.</p>
      <div className="actions">
        <button type="button" className="primary" onClick={save}>
          {task.answer ? 'Save the answer' : 'Save and tick off'}
        </button>
        {onCancel && (
          <button type="button" className="link quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
      <Refusal error={error} />
    </div>
  )
}

/** "Aoife · today": who answered or ticked a task, and when. */
export function doneWords(task: TaskView, view: View, me: PersonView | undefined, today: string): string {
  const by = task.doneBy ? view.crew.people.find((p) => p.id === task.doneBy) : undefined
  const on = task.doneAt ? task.doneAt.slice(0, 10) : today
  return [by ? (by.id === me?.id ? 'You' : firstName(by)) : '', on === today ? 'today' : dayLabel(on, today)].filter(Boolean).join(' · ')
}

/**
 * A thread's questions on the job's page, where Claude's reading of the email is: each with its answer, or the box to
 * give one. The same tasks as on Home › To do, so answering in either place answers both.
 */
export function Questions({ tasks, view, me, today }: { tasks: readonly TaskView[]; view: View; me: PersonView | undefined; today: string }) {
  const [open, setOpen] = useState('')
  return (
    <ul className="plain questions">
      {tasks.map((t) => (
        <li key={t.id} data-done={t.doneAt ? '' : undefined}>
          <p className="question">
            {t.title} <Pending pending={t.pending} />
          </p>
          {open === t.id ? (
            <AnswerBox task={t} me={me} onSaved={() => setOpen('')} onCancel={() => setOpen('')} />
          ) : (
            <>
              {t.answer ? (
                <p className="answer">
                  {t.answer}
                  <small className="hint"> {doneWords(t, view, me, today)}</small>
                </p>
              ) : (
                t.doneAt && <p className="hint">Ticked off with no answer written. {doneWords(t, view, me, today)}</p>
              )}
              <button type="button" className="link quiet" onClick={() => setOpen(t.id)} aria-label={`${t.answer ? 'Change the answer' : 'Answer'}: ${t.title}`}>
                {t.answer ? 'Change the answer' : 'Answer'}
              </button>
            </>
          )}
        </li>
      ))}
    </ul>
  )
}
