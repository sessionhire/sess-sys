import { DAY_CHOICES, eachWords, minutesWords, MOST_TASK_MINUTES, TIME_KINDS, usualMinutes, type OfficeView, type PersonView, type PickLearnt, type TaskTimes, type WorkDay } from '@sh/shared'
import { useState, type FormEvent } from 'react'
import { Refusal, useAct } from './act.tsx'
import { useBoxes } from './boxes.ts'
import { Pending } from './StatusPill.tsx'
import { client } from './sync.ts'

/** The boxes as they're said when somebody else changed one too: each kind of work has its own. */
const IN_WORDS = {
  as: Object.fromEntries(TIME_KINDS.map((k) => [k.key, `time for “${k.label}”`])),
  says: Object.fromEntries(TIME_KINDS.map((k) => [k.key, (v: string) => `${v} min`])),
}

/**
 * How long tasks usually take (ADR 0288), for the office: one time for each
 * kind of work on the to-do list, in minutes. A kind that grows with the job
 * is a time for each one: a kit line picked, an item tested. Every row on
 * Home › To do takes its kind's time until someone says how long that one
 * takes, so most estimates are never typed. Only what the office changes is
 * kept; the rest follow the app's own.
 */
export function TaskTimesCard({ office, learnt }: { office: OfficeView; learnt?: PickLearnt }) {
  const [editing, setEditing] = useState(false)
  const { run, error, refuse } = useAct()
  const times = office.taskTimes
  const { f, set, overtaken, seen, reset } = useBoxes<Record<string, string>>('todo.times', Object.fromEntries(TIME_KINDS.map((k) => [k.key, String(usualMinutes(times, k.key))])), IN_WORDS)
  const save = (e: FormEvent) => {
    e.preventDefault()
    const changed: TaskTimes = {}
    for (const k of TIME_KINDS) {
      const typed = Number((f[k.key] ?? '').trim())
      if (!Number.isInteger(typed) || typed < 1 || typed > MOST_TASK_MINUTES) return refuse(`${k.label}: a whole number of minutes, from 1 to ${MOST_TASK_MINUTES}.`)
      if (typed !== k.minutes) changed[k.key] = typed
    }
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    void run(() => client.mutate('todo.times', { times: changed }, seen)).then((ok) => ok && setEditing(false))
  }
  // What picks have really taken (ADR 0291), from the times items were scanned out. The office takes it or leaves it.
  const pick = TIME_KINDS.find((k) => k.key === 'step.prep')!
  const pickNow = usualMinutes(times, 'step.prep')
  const useLearnt = () => {
    if (!learnt) return
    const next: TaskTimes = { ...times }
    if (learnt.suggest === pick.minutes) delete next['step.prep']
    else next['step.prep'] = learnt.suggest
    void run(() => client.mutate('todo.times', { times: next }))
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
                    <input inputMode="numeric" value={f[k.key] ?? ''} onChange={(e) => set({ [k.key]: e.target.value })} required aria-label={`${k.label}, minutes${'each' in k ? ` ${eachWords(k.each)}` : ''}`} />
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
            <button type="button" className="link" onClick={() => set(Object.fromEntries(TIME_KINDS.map((k) => [k.key, String(k.minutes)])))}>
              Reset to usual times
            </button>
            <button type="button" className="link quiet" onClick={() => setEditing(false)}>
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
          <button type="button" onClick={() => (reset(), setEditing(true))}>
            Change times
          </button>
          <div className="task-times-learnt" role="group" aria-label="What picks have taken">
            <h3>What picks have taken</h3>
            {learnt ? (
              <>
                <p>
                  The last {learnt.picks} picks took about <b>{learnt.perLine} min a kit line</b>, going by the times items were scanned out. Breaks of more than 20 minutes aren't counted.
                </p>
                {learnt.suggest === pickNow ? (
                  <p className="hint">That is the usual time for "{pick.label}" now.</p>
                ) : (
                  <button type="button" onClick={useLearnt}>
                    Use {learnt.suggest} min a kit line
                  </button>
                )}
              </>
            ) : (
              <p className="hint">Nothing to go on yet. Once three picks of five products or more have been scanned out, this says how long a kit line really takes.</p>
            )}
          </div>
        </>
      )}
      <Refusal error={error} />
    </section>
  )
}

/**
 * The working day tasks are planned against (ADR 0289), for the office: the
 * hours a member of staff has for the list on a weekday, and anyone whose
 * day is shorter, longer, or who takes no tasks at all. Home › Plan the work
 * measures each day against it. Saved as each choice is made.
 */
export function WorkDayCard({ office, staff }: { office: OfficeView; staff: readonly PersonView[] }) {
  const { run, error } = useAct()
  const day = office.workDay
  const save = (next: WorkDay) => void run(() => client.mutate('todo.hours', next))
  const setPerson = (id: string, value: string) => {
    const people = { ...day.people }
    if (value === '') delete people[id]
    else people[id] = Number(value)
    save({ minutes: day.minutes, people })
  }
  const choices = (also: number | undefined) => [...new Set([...DAY_CHOICES.filter((m) => m > 0), ...(also ? [also] : [])])].sort((a, b) => a - b)
  return (
    <section className="card task-times" aria-label="The working day">
      <h2>
        The working day <Pending pending={office.workDayPending} />
      </h2>
      <p className="hint">The hours someone has for tasks on a weekday. Home › Plan the work shows each day against it, and says when a day is over.</p>
      <label>
        The usual day
        <select value={String(day.minutes)} onChange={(e) => save({ minutes: Number(e.target.value), people: day.people })}>
          {choices(day.minutes).map((m) => (
            <option key={m} value={m}>
              {minutesWords(m)}
            </option>
          ))}
        </select>
      </label>
      {staff.length > 0 && (
        <ul className="plain task-time-rows">
          {staff.map((p) => (
            <li key={p.id}>
              <label>
                <span>{p.name}</span>
                <select value={p.id in day.people ? String(day.people[p.id]) : ''} onChange={(e) => setPerson(p.id, e.target.value)} aria-label={`${p.name}'s day`}>
                  <option value="">The usual, {minutesWords(day.minutes)}</option>
                  {choices(day.people[p.id]).map((m) => (
                    <option key={m} value={m}>
                      {minutesWords(m)}
                    </option>
                  ))}
                  <option value="0">Takes no tasks</option>
                </select>
              </label>
            </li>
          ))}
        </ul>
      )}
      <Refusal error={error} />
    </section>
  )
}
