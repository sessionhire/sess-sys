import { eachWords, MOST_TASK_MINUTES, TIME_KINDS, usualMinutes, type OfficeView, type TaskTimes } from '@sh/shared'
import { useState, type FormEvent } from 'react'
import { Refusal, useAct } from './act.tsx'
import { Pending } from './StatusPill.tsx'
import { client } from './sync.ts'

/**
 * How long tasks usually take (ADR 0288), for the office: one time for each
 * kind of work on the to-do list, in minutes. A kind that grows with the job
 * is a time for each one: a kit line picked, an item tested. Every row on
 * Home › To do takes its kind's time until someone says how long that one
 * takes, so most estimates are never typed. Only what the office changes is
 * kept; the rest follow the app's own.
 */
export function TaskTimesCard({ office }: { office: OfficeView }) {
  const [editing, setEditing] = useState<Record<string, string> | null>(null)
  const { run, error, refuse } = useAct()
  const times = office.taskTimes
  const start = () => setEditing(Object.fromEntries(TIME_KINDS.map((k) => [k.key, String(usualMinutes(times, k.key))])))
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!editing) return
    const changed: TaskTimes = {}
    for (const k of TIME_KINDS) {
      const typed = Number((editing[k.key] ?? '').trim())
      if (!Number.isInteger(typed) || typed < 1 || typed > MOST_TASK_MINUTES) return refuse(`${k.label}: a whole number of minutes, from 1 to ${MOST_TASK_MINUTES}.`)
      if (typed !== k.minutes) changed[k.key] = typed
    }
    setEditing(null)
    void run(() => client.mutate('todo.times', { times: changed }))
  }
  return (
    <section className="card task-times" aria-label="How long tasks take">
      <h2>
        How long tasks take <Pending pending={office.taskTimesPending} />
      </h2>
      <p className="hint">
        The usual time for each kind of task on Home › To do, in minutes. A task takes its kind's time until someone says how long that one takes, from
        its More menu.
      </p>
      {editing ? (
        <form onSubmit={save}>
          <ul className="plain task-time-rows">
            {TIME_KINDS.map((k) => (
              <li key={k.key}>
                <label>
                  <span>{k.label}</span>
                  <span className="task-time-field">
                    <input inputMode="numeric" value={editing[k.key] ?? ''} onChange={(e) => setEditing({ ...editing, [k.key]: e.target.value })} required aria-label={`${k.label}, minutes${'each' in k ? ` ${eachWords(k.each)}` : ''}`} />
                    <small>min{'each' in k ? ` ${eachWords(k.each)}` : ''}</small>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="actions">
            <button type="submit" className="primary">
              Save times
            </button>
            <button type="button" className="link" onClick={() => setEditing(Object.fromEntries(TIME_KINDS.map((k) => [k.key, String(k.minutes)])))}>
              Reset to usual times
            </button>
            <button type="button" className="link quiet" onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <ul className="plain task-time-list">
            {TIME_KINDS.map((k) => (
              <li key={k.key}>
                <span>{k.label}</span>
                <b>
                  {usualMinutes(times, k.key)} min{'each' in k ? ` ${eachWords(k.each)}` : ''}
                </b>
              </li>
            ))}
          </ul>
          <button type="button" onClick={start}>
            Change times
          </button>
        </>
      )}
      <Refusal error={error} />
    </section>
  )
}
