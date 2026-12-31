import { ownWorkOnly, addDays, cellWords, dayLabel, firstName, isDay, listed, minutesWords, mondayOf, plural, taskPlan, weekOf, type ListFilter, type PersonView, type PlanCell, type TodoRow, type View } from '@sh/shared'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { arrive } from '../arrival.ts'
import { plain, wordsOf } from '../crew/People.tsx'
import { Empty } from '../Empty.tsx'
import { ShowAll } from '../Fold.tsx'
import { Top, useHash } from '../jobs/common.tsx'
import { ListTools, useListChoices } from '../ListTools.tsx'
import { Avatar, photoOf } from '../Picture.tsx'
import { SearchField } from '../SearchField.tsx'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { ViewChoice } from '../Views.tsx'
import { ABOUT_FILTER, HomeViews, PLAN_HREF, TODO_SORTS, useTodoRows } from './TodoScreen.tsx'
import './todo.css'

/**
 * Home › Plan the work (ADR 0289), at #home/plan: the to-do list as people
 * down the side and the week's days across, for the office, the heads and
 * the directors, who share the work out.
 *
 * One way to move a task, the same with a thumb, a mouse and the keys:
 * press it to pick it up, then press the day it goes on. What's picked up
 * stays in a bar at the foot with the other things to do with it (take it
 * off the plan, open it, put it down). With a mouse it can be dragged
 * instead. Putting a task on someone's day gives it to them in the same
 * change, and they see it in their bell and on their list.
 *
 * Every day says what's on it against the hours its person has, and why
 * they have none (a weekend, a holiday, away, on a job). Nothing stops a
 * task going on a full day: the day says how far over it is.
 *
 * A freelancer booked for a warehouse day has a row that week, open on the
 * days they're in (ADR 0290); what's put there shows on their own link.
 *
 * On a phone or a tablet the week is a day at a time, so nothing scrolls
 * inside the page.
 */

const WEEKDAY = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-IE', { weekday: 'short', timeZone: 'UTC' })
const DATE = (day: string) => String(Number(day.slice(8)))

/** "This week", "Next week", "Last week", or "Week of Mon 3 Nov". */
function weekName(monday: string, today: string): string {
  const now = mondayOf(today)
  if (monday === now) return 'This week'
  if (monday === addDays(now, 7)) return 'Next week'
  if (monday === addDays(now, -7)) return 'Last week'
  return `Week of ${dayLabel(monday, today)}`
}

export function PlanWorkScreen({ view }: { view: View }) {
  const hash = useHash()
  const { rows, me, today, access } = useTodoRows(view)
  const may = access.can('steps') && !ownWorkOnly(access.role)
  const asked = hash.split('/')[2] ?? ''
  const monday = mondayOf(isDay(asked) ? asked : today)
  const days = useMemo(() => weekOf(monday), [monday])
  const p = useMemo(() => taskPlan(view, rows, days, today), [view, rows, days, today])
  const by = me?.id ?? null
  const { run, error } = useAct()

  // A phone's one day: today in this week, else the week's Monday.
  const [dayAsked, setDay] = useState('')
  const day = days.includes(dayAsked) ? dayAsked : days.includes(today) ? today : monday

  const [held, setHeld] = useState('')
  const heldRow = held ? rows.find((r) => r.id === held && !r.done) : undefined
  useEffect(() => {
    if (held && !heldRow) setHeld('')
  }, [held, heldRow])
  // Esc puts it down, as it closes anything else that was opened.
  useEffect(() => {
    if (!held) return
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHeld('')
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [held])
  const [said, setSaid] = useState('')
  const fresh = useRef('')

  const put = (row: TodoRow, person: PersonView, on: string) =>
    void run(async () => {
      const said = row.title.slice(0, 300)
      if (row.step) {
        // A job's own task is given on its job, so the job and the plan say the same; then it takes its day.
        if (row.ownerId !== person.id) await client.mutate('jobStep.set', { projectId: row.step.projectId, step: row.step.step, ownerId: person.id, by })
        await client.mutate('task.plan', { id: row.id, planOn: on, said, by })
      } else await client.mutate('task.plan', { id: row.id, planOn: on, ownerId: person.id, said, by })
    }).then((ok) => {
      if (!ok) return
      fresh.current = row.id
      setHeld('')
      setSaid(`“${row.title}” is on ${person.id === me?.id ? 'your' : `${firstName(person)}'s`} ${dayLabel(on, today)}.`)
    })
  const takeOff = (row: TodoRow) =>
    void run(() => client.mutate('task.plan', { id: row.id, planOn: null, said: row.title.slice(0, 300), by })).then((ok) => {
      if (!ok) return
      setHeld('')
      setSaid(`“${row.title}” is off the plan, and back under To plan.`)
    })

  // What's still to plan: found, filtered and ordered as the list is.
  const [find, setFind] = useState('')
  const [choices, setChoices] = useListChoices('plan-tray')
  const words = wordsOf(find)
  const searched = words.length ? p.tray.filter((r) => words.every((w) => plain([r.title, r.line, r.why, r.owner?.name ?? '', r.job?.name ?? ''].join(' ')).includes(w))) : p.tray
  const filters = useMemo<ListFilter<TodoRow>[]>(() => {
    const owners = new Map<string, PersonView>()
    for (const r of p.tray) if (r.owner) owners.set(r.owner.id, r.owner)
    return [
      ABOUT_FILTER,
      {
        key: 'who',
        label: 'Who has it',
        any: 'Anyone',
        options: [{ key: 'nobody', label: 'Nobody yet', test: (r: TodoRow) => r.ownerId === null }, ...[...owners.values()].sort((a, b) => a.name.localeCompare(b.name)).map((o) => ({ key: o.id, label: o.name, test: (r: TodoRow) => r.ownerId === o.id }))],
      },
    ]
  }, [p.tray])
  const tray = listed(searched, filters, TODO_SORTS, choices)

  if (!may)
    return (
      <div className="app todo-page plan-work">
        <Top view={view} title="Home" heading="Plan the work" up={{ steps: [{ href: '#home', label: 'Home' }] }} />
        <Empty>The office, the heads and the directors plan the work. Your own tasks are on To do.</Empty>
      </div>
    )

  const planned = p.lanes.reduce((n, l) => n + l.minutes, 0)
  const at = (d: string) => `${PLAN_HREF}/${d}`
  const chip = (r: TodoRow, where: string) => (
    <li key={r.id} data-fresh={fresh.current === r.id ? '' : undefined}>
      <button
        type="button"
        className="plan-chip"
        data-tone={r.tone}
        aria-pressed={held === r.id}
        aria-label={`${r.title}, ${minutesWords(r.minutes)}, ${where}. ${held === r.id ? 'Picked up' : 'Pick it up to move it'}`}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('text/plain', r.id)
          e.dataTransfer.effectAllowed = 'move'
          setHeld(r.id)
        }}
        onClick={() => setHeld(held === r.id ? '' : r.id)}
      >
        <span className="plan-chip-title">{r.title}</span>
        <span className="plan-chip-mins">
          {minutesWords(r.minutes)}
          <Pending pending={r.pending} />
        </span>
      </button>
    </li>
  )

  const cell = (person: PersonView, c: PlanCell) => {
    const whose = person.id === me?.id ? 'your' : `${firstName(person)}'s`
    const here = !!heldRow && heldRow.ownerId === person.id && heldRow.planOn === c.day
    // A day gone by takes nothing, nor does a day a freelancer isn't booked in the warehouse (ADR 0290).
    const past = c.day < today
    const closed = past || (person.kind === 'freelancer' && c.off !== null)
    const full = c.room > 0 ? Math.min(100, Math.round((c.minutes / c.room) * 100)) : c.minutes > 0 ? 100 : 0
    return (
      <td
        key={c.day}
        data-day={c.day}
        data-shown={c.day === day ? '' : undefined}
        data-today={c.day === today ? '' : undefined}
        data-off={c.off ? '' : undefined}
        data-past={past ? '' : undefined}
        data-over={c.over > 0 ? '' : undefined}
        data-target={heldRow && !here && !closed ? '' : undefined}
        onDragOver={(e) => {
          if (heldRow && !here && !closed) e.preventDefault()
        }}
        onDrop={(e) => {
          e.preventDefault()
          if (heldRow && !here && !closed) put(heldRow, person, c.day)
        }}
      >
        <p className="plan-room">
          {c.over > 0 && <span className="sr-only">Over: </span>}
          {past && c.minutes === 0 ? '' : cellWords(c, minutesWords)}
        </p>
        {!past && (
          <span className="plan-meter" aria-hidden="true">
            <i style={{ inlineSize: `${full}%` }} />
          </span>
        )}
        {c.rows.length > 0 && <ul className="plan-chips">{c.rows.map((r) => chip(r, `on ${whose} ${dayLabel(c.day, today)}`))}</ul>}
        {heldRow && !here && !closed && (
          <button type="button" className="plan-put" aria-label={`Put it on ${whose} ${dayLabel(c.day, today)}`} onClick={() => put(heldRow, person, c.day)}>
            Put here
          </button>
        )}
      </td>
    )
  }

  return (
    <div className="app todo-page plan-work" data-holding={heldRow ? '' : undefined}>
      <Top
        view={view}
        title="Home"
        heading="Plan the work"
        views={<HomeViews view={view} current="plan" />}
      />
      {/* Under the views, not the title, so Home's three views keep their title and Views row in one place (Colly, 13 December 2026). */}
      <p className="home-under">
        {weekName(monday, today)}, {dayLabel(days[0]!, today)} to {dayLabel(days[6]!, today)}. {planned > 0 ? `${minutesWords(planned)} planned` : 'Nothing planned yet'}, {plural(p.tray.length, 'task')} still to plan.
      </p>
      <div className="plan-steps">
        <a className="button" href={at(addDays(monday, -7))} aria-label="Previous week">
          <span aria-hidden="true">‹ </span>Previous
        </a>
        <a className="button" href={PLAN_HREF} aria-current={days.includes(today) ? 'date' : undefined}>
          This week
        </a>
        <a className="button" href={at(addDays(monday, 7))} aria-label="Next week">
          Next<span aria-hidden="true"> ›</span>
        </a>
      </div>
      <div className="plan-day-choice">
        <ViewChoice label="Day" choices={days.map((d) => [d, `${WEEKDAY(d)} ${DATE(d)}`] as const)} current={day} onChoose={setDay} />
      </div>
      <p className="todo-said" role="status">
        {said}
      </p>
      <Refusal error={error} className="todo-refusal" />

      <section className="card plain" aria-label="The week">
        {p.lanes.length === 0 ? (
          <Empty>Nobody on staff has hours for the list. Set the working day under Admin › Company › The working day.</Empty>
        ) : (
          <table className="plan-table">
            <thead>
              <tr>
                <th scope="col" className="plan-who-head">
                  <span className="sr-only">Who</span>
                </th>
                {days.map((d) => (
                  <th key={d} scope="col" data-day={d} data-shown={d === day ? '' : undefined} data-today={d === today ? '' : undefined} aria-current={d === today ? 'date' : undefined}>
                    <span className="plan-weekday">{WEEKDAY(d)}</span> <span className="plan-date">{DATE(d)}</span>
                    {d === today && <span className="sr-only">, today</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {p.lanes.map((lane) => (
                <tr key={lane.person.id}>
                  <th scope="row" className="plan-who">
                    <Avatar name={lane.person.name} src={photoOf(lane.person)} size="small" />
                    <span className="plan-who-name">
                      {lane.person.id === me?.id ? `${firstName(lane.person)} (you)` : lane.person.name}
                      {lane.person.kind === 'freelancer' && <small className="plan-who-kind"> Freelancer</small>}
                    </span>
                    <span className="plan-who-week">{lane.minutes > 0 ? `${minutesWords(lane.minutes)} this week` : 'Nothing planned'}</span>
                  </th>
                  {lane.cells.map((c) => cell(lane.person, c))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card plain plan-tray" aria-label="To plan">
        <h2>
          To plan <span className="count">{p.tray.length}</span>
        </h2>
        <p className="hint">Press a task to pick it up, then press the day it goes on. In the order it's needed.</p>
        <SearchField className="search" type="search" placeholder="Task, job or person" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a task to plan" />
        <ListTools name="plan-tray" items={searched} filters={filters} sorts={TODO_SORTS} choices={choices} onChange={setChoices} shown={tray.length} what="tasks" />
        {p.tray.length === 0 ? <Empty>Everything open is on someone's day.</Empty> : tray.length === 0 && <p className="empty">No task matches.</p>}
        <ShowAll items={tray} limit={20} what="tasks" name="plan-tray">
          {(some) => (
            <ul className="plan-tray-rows">
              {some.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className="plan-task"
                    aria-pressed={held === r.id}
                    aria-label={`${r.title}, ${minutesWords(r.minutes)}. ${held === r.id ? 'Picked up' : 'Pick it up to plan it'}`}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', r.id)
                      e.dataTransfer.effectAllowed = 'move'
                      setHeld(r.id)
                    }}
                    onClick={() => setHeld(held === r.id ? '' : r.id)}
                  >
                    <b>
                      {r.first && <span className="todo-first">First</span>}
                      {r.title}
                    </b>
                    <span className="plan-task-line">
                      {(r.why || r.neededBy) && <span className={`todo-reason${r.tone ? ` ${r.tone}` : ''}`}>{r.why || `By ${dayLabel(r.neededBy!, today)}`}</span>}
                      {r.planLapsed && <span className="todo-reason warn">Was planned for {dayLabel(r.planLapsed, today)}</span>}
                      <span className="todo-mins">{minutesWords(r.minutes)}</span>
                      <span>{r.owner ? (r.owner.id === me?.id ? 'You have it' : `${firstName(r.owner)} has it`) : 'Nobody has it'}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </ShowAll>
      </section>

      {heldRow && (
        <div className="plan-held" role="region" aria-label="Picked up">
          <p>
            <b>{heldRow.title}</b>
            <span>
              {minutesWords(heldRow.minutes)}
              {heldRow.planOn && heldRow.owner ? ` · on ${heldRow.owner.id === me?.id ? 'your' : `${firstName(heldRow.owner)}'s`} ${dayLabel(heldRow.planOn, today)}` : ''} · Press a day to put it there.
            </span>
          </p>
          <div className="plan-held-acts">
            {heldRow.planOn && (
              <button type="button" onClick={() => takeOff(heldRow)}>
                Take off the plan
              </button>
            )}
            {heldRow.href && (
              <a className="button" href={heldRow.href} onClick={() => arrive({ hash: heldRow.href, part: heldRow.part, department: '' })}>
                Open it
              </a>
            )}
            <button type="button" className="link quiet" onClick={() => setHeld('')}>
              Put it down
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
