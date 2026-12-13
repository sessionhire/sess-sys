import {
  dayLabel,
  firstName,
  isAutoTaskId,
  listed,
  newId,
  plural,
  STOPPED,
  TODO_ABOUT,
  TODO_ABOUT_LABELS,
  TODO_BAND_LABELS,
  TODO_BANDS,
  TODO_DONE_SHOWN_MS,
  todoDueCount,
  todoRows,
  todoWhose,
  type IconName,
  type ListFilter,
  type ListSort,
  type PersonView,
  type TaskView,
  type TodoAbout,
  type TodoBand,
  type TodoRow,
  type TodoWhose,
  type View,
} from '@sh/shared'
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { arrive } from '../arrival.ts'
import { useMe } from '../crew/Leave.tsx'
import { plain, wordsOf } from '../crew/People.tsx'
import { Empty } from '../Empty.tsx'
import { Fold, ShowAll } from '../Fold.tsx'
import { Icon } from '../Icon.tsx'
import { Top } from '../jobs/common.tsx'
import { ListTools, useListChoices } from '../ListTools.tsx'
import { More } from '../MoreMenu.tsx'
import { Avatar, photoOf } from '../Picture.tsx'
import { useAccess } from '../role.ts'
import { SearchField } from '../SearchField.tsx'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { useToday } from '../view.ts'
import { ViewChoice, Views } from '../Views.tsx'
import './todo.css'

/**
 * Home › To do (ADR 0286), at #home/todo: everything that wants doing, in
 * the order it's needed, each row saying why it's where it is. Mine first,
 * as that is the question asked many times a day; Everyone's and Nobody's
 * beside it for whoever shares the work out.
 *
 * A row the app works out (a job's task, kit to test, a repair) opens the
 * screen where that work is done and goes by itself once it's recorded
 * there, so the list can't say something is done that isn't. Only a task
 * someone wrote has a tick; ticked, it stays where it was for a moment with
 * Undo, then folds away.
 *
 * Anyone on staff adds a task, and takes one nobody has. The office, the
 * heads and the directors give any row to anyone on staff with one press,
 * and mark what is done first. Nothing here contacts anyone.
 */

export const TODO_HREF = '#home/todo'

/** Every row for whoever is looking, worked out again as the copy changes and as a ticked task's moment passes. */
function useTodoRows(view: View, now?: number) {
  const today = useToday()
  const access = useAccess()
  const { me } = useMe(view)
  const role = access.role
  // `can` is made anew on every draw; what it answers changes only with the role.
  const can = access.can
  const rows = useMemo(() => todoRows(view, today, { me, can }, now), [view, today, me?.id, role, now])
  return { rows, me, today, access }
}

/**
 * Home's own row of pages: how things stand, and what there is to do, with how many of this person's are wanted today or
 * late. The same row on both, as every area's is (Views.tsx), in the sidebar on a desk.
 */
export function HomeViews({ view, current }: { view: View; current: 'overview' | 'todo' }) {
  const { rows, me, access } = useTodoRows(view)
  // The list is the staff's (the `steps` ability): a freelancer signed in has one Home, and no row to choose from.
  if (!access.can('steps')) return null
  return (
    <Views
      label="Home pages"
      current={current}
      pages={[
        { key: 'overview', href: '#home', label: 'Overview' },
        { key: 'todo', href: TODO_HREF, label: 'To do', count: todoDueCount(rows, me?.id) },
      ]}
    />
  )
}

/** Whose list was being looked at, for the tab's life, so Back from a job finds the same one. */
let keptWhose: TodoWhose | undefined

const ABOUT_ICONS: Record<TodoAbout, IconName> = { jobs: 'calendar', crew: 'people', warehouse: 'warehouse', tests: 'inspection', vans: 'van', written: 'edit' }

const SORTS: readonly ListSort<TodoRow>[] = [
  // The list's own order (byNeed), which todoRows has already put them in.
  { key: 'need', label: "When it's needed", compare: () => 0 },
  { key: 'job', label: 'Job, soonest first', compare: (a, b) => (a.job?.span?.start ?? '9999').localeCompare(b.job?.span?.start ?? '9999') || (a.job?.name ?? '').localeCompare(b.job?.name ?? '') },
  { key: 'who', label: 'Who has it', compare: (a, b) => (a.owner?.name ?? '￿').localeCompare(b.owner?.name ?? '￿') },
]

const ABOUT_FILTER: ListFilter<TodoRow> = {
  key: 'about',
  label: 'About',
  any: 'Anything',
  options: TODO_ABOUT.map((k) => ({ key: k, label: TODO_ABOUT_LABELS[k], test: (r: TodoRow) => r.about === k })),
}

export function TodoScreen({ view }: { view: View }) {
  const [now, setNow] = useState(() => Date.now())
  const { rows, me, today, access } = useTodoRows(view, now)
  const isCrew = access.role === 'crew'
  const may = access.can('steps')
  const mayGive = may && !isCrew
  const staff = view.leave.staff

  // A ticked task's moment: drawn again as each one starts to fold and as it goes.
  useEffect(() => {
    const ends = rows.flatMap((r) => (r.done && r.task?.doneAt ? [Date.parse(r.task.doneAt) + TODO_DONE_SHOWN_MS - LEAVE_MS, Date.parse(r.task.doneAt) + TODO_DONE_SHOWN_MS] : [])).filter((t) => t > now)
    if (ends.length === 0) return
    const timer = setTimeout(() => setNow(Date.now()), Math.max(20, Math.min(...ends) - Date.now() + 20))
    return () => clearTimeout(timer)
  }, [rows, now])

  // Staff crew see their own and what nobody has, which they can take: everyone's is the office's and the heads' to share out.
  const whoseChoices = useMemo<TodoWhose[]>(() => (isCrew ? ['mine', 'nobody'] : ['mine', 'everyone', 'nobody']), [isCrew])
  // Mine until another is asked for, worked out on each draw: who is looking isn't known until the copy has arrived.
  const [whoseAsked, setWhoseAsked] = useState<TodoWhose | undefined>(() => keptWhose)
  const wanted = whoseAsked ?? 'mine'
  // Nobody chosen as "me" (sign-in off, a shared screen): Mine would be an empty list with no reason, so it opens on everyone's.
  const whose: TodoWhose = !me && wanted === 'mine' ? (isCrew ? 'nobody' : 'everyone') : whoseChoices.includes(wanted) ? wanted : 'mine'
  const chooseWhose = (w: TodoWhose) => {
    keptWhose = w
    setWhoseAsked(w)
  }
  const counts = { mine: todoWhose(rows, 'mine', me?.id).filter((r) => !r.done).length, everyone: rows.filter((r) => !r.done).length, nobody: todoWhose(rows, 'nobody', me?.id).filter((r) => !r.done).length }
  const WHOSE_LABELS: Record<TodoWhose, string> = { mine: 'Mine', everyone: "Everyone's", nobody: "Nobody's" }

  const [find, setFind] = useState('')
  const [choices, setChoices] = useListChoices('todo')
  const inView = todoWhose(rows, whose, me?.id)
  const words = wordsOf(find)
  const searched = words.length ? inView.filter((r) => words.every((w) => plain([r.title, r.line, r.why, r.owner?.name ?? '', r.job?.name ?? '', r.task?.note ?? ''].join(' ')).includes(w))) : inView
  // Who has it, as a filter, where more than one person's rows are on the list.
  const filters = useMemo<ListFilter<TodoRow>[]>(() => {
    const owners = new Map<string, PersonView>()
    for (const r of inView) if (r.owner) owners.set(r.owner.id, r.owner)
    const who: ListFilter<TodoRow> = {
      key: 'who',
      label: 'Who has it',
      any: 'Anyone',
      options: [...owners.values()].sort((a, b) => a.name.localeCompare(b.name)).map((p) => ({ key: p.id, label: p.name, test: (r: TodoRow) => r.ownerId === p.id })),
    }
    return whose === 'everyone' ? [ABOUT_FILTER, who] : [ABOUT_FILTER]
  }, [inView, whose])
  const found = listed(searched, filters, SORTS, choices)
  const banded = (choices.sort || 'need') === 'need'

  // Nothing slides in under a thumb: a row that arrives from someone else while the list is being read waits behind a line
  // that says so, and is let in on a press. Changing the view, the search or a filter starts afresh, and what this person
  // adds here is theirs to see at once.
  const key = `${whose}|${find}|${choices.sort}|${JSON.stringify(choices.filters)}`
  const known = useRef<{ key: string; ids: Set<string> }>({ key: '', ids: new Set() })
  const own = useRef(new Set<string>())
  const [, letIn] = useState(0)
  if (known.current.key !== key || view.copying) known.current = { key, ids: new Set(found.map((r) => r.id)) }
  const waiting = found.filter((r) => !known.current.ids.has(r.id) && !own.current.has(r.id))
  const shown = waiting.length ? found.filter((r) => !waiting.includes(r)) : found
  const showWaiting = () => {
    known.current = { key, ids: new Set(found.map((r) => r.id)) }
    letIn((n) => n + 1)
  }

  // What was just done, said once where a screen reader hears it and anyone can read it: "Given to Ana.", "Added to Nobody's."
  const [said, setSaid] = useState('')
  const [opened, setOpened] = useState('')
  // On everyone's and nobody's, Later and Whenever are folded until asked for, or until a search or filter is looking in them or a
  // task just written here has landed in one. Mine is short, and is shown whole.
  const looking = words.length > 0 || Object.values(choices.filters).some(Boolean)

  const row = (r: TodoRow) => (
    <Row
      key={r.id}
      row={r}
      me={me}
      staff={staff}
      today={today}
      mayGive={mayGive}
      isCrew={isCrew}
      may={may}
      banded={banded}
      leaving={r.done && !!r.task?.doneAt && now - Date.parse(r.task.doneAt) > TODO_DONE_SHOWN_MS - LEAVE_MS}
      fresh={own.current.has(r.id)}
      opened={opened === r.id}
      onOpen={(open) => setOpened(open ? r.id : '')}
      onSaid={setSaid}
      onTicked={() => setNow(Date.now())}
      view={view}
    />
  )

  const lately = view.tasks.all.filter((t) => t.kind === 'hand' && t.doneAt && now - Date.parse(t.doneAt) > TODO_DONE_SHOWN_MS && now - Date.parse(t.doneAt) < LATELY_MS && (whose !== 'mine' || t.ownerId === me?.id || t.doneBy === me?.id))

  if (!may)
    return (
      <div className="app todo-page">
        <Top view={view} title="Home" heading="To do" up={{ steps: [{ href: '#home', label: 'Home' }] }} />
        <Empty>The to-do list is the staff's own. Your bookings and offers are on Home.</Empty>
      </div>
    )
  return (
    <div className="app todo-page">
      <Top
        view={view}
        title="Home"
        heading="To do"
        add={may ? { key: 'task', label: 'Add a task' } : undefined}
        lead={<SearchField className="search" type="search" placeholder="Task, job or person" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a task" />}
        views={
          <>
            <HomeViews view={view} current="todo" />
            <ViewChoice label="Whose" choices={whoseChoices.map((w) => [w, `${WHOSE_LABELS[w]} ${counts[w]}`] as const)} current={whose} onChoose={chooseWhose} />
          </>
        }
      />
      <section className="card plain" aria-label="Things to do">
        {may && (
          <Fold label="Add a task" from="task">
            <TaskForm
              view={view}
              me={me}
              staff={staff}
              isCrew={isCrew}
              today={today}
              onSaved={(t) => {
                own.current.add(t.id)
                const goes: TodoWhose = t.ownerId === null ? 'nobody' : t.ownerId === me?.id ? 'mine' : 'everyone'
                const seen = whose === 'everyone' || whose === goes
                const whoHas = t.ownerId === null ? "Nobody's" : t.ownerId === me?.id ? 'Mine' : `${firstName(staff.find((p) => p.id === t.ownerId) ?? { name: 'their' })}'s list`
                setSaid(seen ? 'Added.' : `Added to ${whoHas}.`)
              }}
            />
          </Fold>
        )}
        <ListTools name="todo" items={searched} filters={filters} sorts={SORTS} choices={choices} onChange={setChoices} shown={found.length} what="tasks" />
        <p className="todo-said" role="status">
          {said}
        </p>
        {waiting.length > 0 && (
          <button type="button" className="todo-waiting" onClick={showWaiting}>
            <Icon name="refresh" />
            {plural(waiting.length, 'new task')} · Show
          </button>
        )}
        {inView.length === 0 && (
          <Empty>
            {whose === 'mine'
              ? `Nothing is down to you. ${counts.nobody > 0 ? `${plural(counts.nobody, 'task')} nobody has yet ${counts.nobody === 1 ? 'is' : 'are'} under Nobody's.` : 'Add a task of your own with Add a task, at the top.'}`
              : whose === 'nobody'
                ? 'Every task has someone.'
                : 'Nothing to do. The list fills itself from jobs, kit, tests and crew as work comes up.'}
          </Empty>
        )}
        {inView.length > 0 && shown.length === 0 && waiting.length === 0 && <p className="empty">No task matches.</p>}
        {banded ? (
          TODO_BANDS.map((band) => {
            const inBand = shown.filter((r) => r.band === band)
            if (inBand.length === 0) return null
            return <Band key={band} band={band} rows={inBand} folded={(band === 'later' || band === 'whenever') && !looking && whose !== 'mine' && !inBand.some((r) => own.current.has(r.id))} draw={row} />
          })
        ) : (
          <ShowAll items={shown} limit={40} what="tasks" name="todo">
            {(some) => <ul className="todo-rows">{some.map(row)}</ul>}
          </ShowAll>
        )}
        {lately.length > 0 && (
          <details className="retired todo-lately">
            <summary>Ticked off this week ({lately.length})</summary>
            <ul className="todo-rows">
              {lately
                .sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? ''))
                .map((t) => (
                  <Lately key={t.id} task={t} view={view} me={me} today={today} mayUntick={!isCrew || t.ownerId === me?.id || t.madeBy === me?.id || t.ownerId === null} />
                ))}
            </ul>
          </details>
        )}
      </section>
    </div>
  )
}

/** How long a ticked row takes to fold away, inside its moment on the list: the system's slowest step. */
const LEAVE_MS = 260
const LATELY_MS = 7 * 86_400_000

/**
 * One part of the list by when it's needed. Late, Today, Tomorrow and This week are open; Later and Whenever are behind
 * their count on everyone's and nobody's, as they are most of the list and none of today's work.
 */
function Band({ band, rows, folded, draw }: { band: TodoBand; rows: readonly TodoRow[]; folded: boolean; draw: (r: TodoRow) => ReactNode }) {
  const open = rows.filter((r) => !r.done).length
  const list = (
    <ShowAll items={rows} limit={30} what={`tasks ${band === 'whenever' ? 'for whenever' : TODO_BAND_LABELS[band].toLowerCase()}`} name={`todo-${band}`}>
      {(some) => <ul className="todo-rows">{some.map(draw)}</ul>}
    </ShowAll>
  )
  if (folded)
    return (
      <details className="todo-band" data-band={band}>
        <summary>
          {TODO_BAND_LABELS[band]} ({open})
        </summary>
        {list}
      </details>
    )
  return (
    <section className="todo-band" data-band={band} aria-labelledby={`todo-${band}`}>
      <h2 className="todo-band-name" id={`todo-${band}`}>
        {TODO_BAND_LABELS[band]} ({open})
      </h2>
      {list}
    </section>
  )
}

function Row({
  row,
  view,
  me,
  staff,
  today,
  may,
  mayGive,
  isCrew,
  banded,
  leaving,
  fresh,
  opened,
  onOpen,
  onSaid,
  onTicked,
}: {
  row: TodoRow
  view: View
  me: PersonView | undefined
  staff: readonly PersonView[]
  today: string
  may: boolean
  mayGive: boolean
  isCrew: boolean
  banded: boolean
  leaving: boolean
  fresh: boolean
  opened: boolean
  onOpen: (open: boolean) => void
  onSaid: (words: string) => void
  onTicked: () => void
}) {
  const { run, error } = useAct()
  const by = me?.id ?? null
  const hand = row.from === 'hand'
  const mine = !!me && row.ownerId === me.id
  // Staff crew tick and change what is theirs: one they have, one they wrote, or one nobody has (the server says the same).
  const theirs = !isCrew || row.ownerId === null || mine || (!!me && row.task?.madeBy === me.id)
  const mayTick = hand && may && theirs
  const mayChange = hand && may && (!isCrew || (!!me && row.task?.madeBy === me.id))

  const give = (ownerId: string | null) =>
    void run(async () => {
      if (row.step) await client.mutate('jobStep.set', { projectId: row.step.projectId, step: row.step.step, ownerId, by })
      else await client.mutate('task.give', { id: row.id, ownerId, by })
    }).then((ok) => {
      if (!ok) return
      const to = ownerId === null ? undefined : staff.find((p) => p.id === ownerId)
      onSaid(ownerId === null ? 'Nobody has it now.' : ownerId === me?.id ? 'Yours now. It is on Mine.' : `Given to ${to ? firstName(to) : 'them'}.`)
    })
  const tick = (done: boolean) =>
    void run(() => client.mutate('task.done', { id: row.id, done, by })).then((ok) => {
      if (!ok) return
      onTicked()
      onSaid(done ? 'Ticked off. Undo is on its row.' : 'Not done again.')
    })
  const first = (on: boolean) =>
    void run(() => client.mutate('task.first', { id: row.id, first: on, by })).then((ok) => {
      if (ok) onSaid(on ? 'Marked to do first, so wanted today.' : 'No longer marked to do first.')
    })

  const words = (
    <>
      <b>
        {row.first && !row.done && <span className="todo-first">First</span>}
        <span className="todo-title">{row.title}</span>
      </b>
      {row.line && <p>{row.line}</p>}
      {row.done ? (
        <p className="todo-why">Done</p>
      ) : (
        (row.why || (!banded && row.neededBy)) && (
          <p className={`todo-why${row.tone ? ` ${row.tone}` : ''}`}>
            {row.tone === 'bad' && <Icon name={row.stops ? 'attention' : 'late'} />}
            {row.why || `By ${dayLabel(row.neededBy!, today)}`}
          </p>
        )
      )}
    </>
  )

  // A member of staff no longer on the list who still has it stays named, so the picker doesn't claim nobody has it.
  const gone = row.owner && !staff.some((p) => p.id === row.owner!.id) ? row.owner : undefined
  const iAmStaff = !!me && staff.some((p) => p.id === me.id)
  const whoWords = row.owner ? (mine ? 'You' : firstName(row.owner)) : 'Nobody'

  return (
    <li className="todo-row" data-done={row.done ? '' : undefined} data-leaving={leaving ? '' : undefined} data-fresh={fresh ? '' : undefined} data-open={opened ? '' : undefined}>
      {/* One box, so the row can fold shut as a ticked task goes (todo.css). */}
      <div className="todo-row-in">
      <div className="todo-line">
        {mayTick ? (
          <button type="button" role="checkbox" aria-checked={row.done} className="todo-tick" aria-label={`Done: ${row.title}`} onClick={() => tick(!row.done)}>
            <Icon name="done" />
          </button>
        ) : (
          <span className="todo-kind" aria-hidden="true">
            <Icon name={ABOUT_ICONS[row.about]} />
          </span>
        )}
        {hand ? (
          <button type="button" className="todo-main" aria-expanded={opened} onClick={() => onOpen(!opened)}>
            {words}
          </button>
        ) : (
          <a className="todo-main" href={row.href} onClick={() => arrive({ hash: row.href, part: row.part, department: '' })}>
            {words}
          </a>
        )}
        <div className="todo-side">
          <Pending pending={row.pending} />
          {row.done ? (
            mayTick && (
              <button type="button" className="link" onClick={() => tick(false)}>
                Undo
              </button>
            )
          ) : (
            <>
              {mayGive ? (
                <label className="todo-who" data-none={row.owner ? undefined : ''} data-you={mine ? '' : undefined}>
                  {row.owner ? <Avatar name={row.owner.name} src={photoOf(row.owner)} size="small" /> : <Icon name="person" />}
                  <span>{whoWords}</span>
                  <select aria-label={`Who has: ${row.title}`} value={row.ownerId ?? ''} onChange={(e) => give(e.target.value || null)}>
                    <option value="">Nobody yet</option>
                    {iAmStaff && <option value={me!.id}>Me ({firstName(me!)})</option>}
                    {gone && <option value={gone.id}>{gone.name}</option>}
                    {staff
                      .filter((p) => p.id !== me?.id)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                </label>
              ) : may && !row.owner && !row.step && iAmStaff ? (
                // Staff crew take what nobody has; a job's own task is given by the office or a head (ADR 0073).
                <button type="button" className="todo-take" onClick={() => give(me!.id)} aria-label={`Take it: ${row.title}`}>
                  Take it
                </button>
              ) : (
                <span className="todo-who words" data-none={row.owner ? undefined : ''} data-you={mine ? '' : undefined}>
                  {row.owner ? <Avatar name={row.owner.name} src={photoOf(row.owner)} size="small" /> : <Icon name="person" />}
                  <span>{whoWords}</span>
                </span>
              )}
              <More
                items={[
                  mayGive && isAutoOrHand(row) && { key: 'first', label: row.first ? 'Not first any more' : 'Do first', onChoose: () => first(!row.first) },
                  mayChange && { key: 'change', label: 'Change', onChoose: () => onOpen(true) },
                  isCrew && mine && !row.step && { key: 'back', label: 'Hand it back', onChoose: () => give(null) },
                ]}
                label={`More for ${row.title}`}
                iconOnly
              />
            </>
          )}
        </div>
      </div>
      <Refusal error={error} className="todo-refusal" />
      {hand && opened && row.task && (
        <div className="todo-detail">
          {mayChange && !row.done ? (
            <TaskForm view={view} me={me} staff={staff} isCrew={isCrew} today={today} task={row.task} onSaved={() => onOpen(false)} onRemoved={() => onSaid(`Removed: ${row.title}.`)} />
          ) : (
            <>
              {row.task.note && <p className="todo-note">{row.task.note}</p>}
              {!row.task.note && !row.job && <p className="hint">Nothing more was written about it.</p>}
            </>
          )}
          {row.job && (
            <a className="link" href={`#jobs/${encodeURIComponent(row.job.id)}`}>
              Open {row.job.name}
            </a>
          )}
        </div>
      )}
      </div>
    </li>
  )
}

/** A row the server keeps a mark for: a written task, or a worked-out one whose id it knows. */
const isAutoOrHand = (row: TodoRow) => row.from === 'hand' || isAutoTaskId(row.id)

/** A task ticked off in the last week: what it was, who ticked it and when, and the way to put it back. */
function Lately({ task, view, me, today, mayUntick }: { task: TaskView; view: View; me: PersonView | undefined; today: string; mayUntick: boolean }) {
  const { run, error } = useAct()
  const by = task.doneBy ? view.crew.people.find((p) => p.id === task.doneBy) : undefined
  const on = task.doneAt ? task.doneAt.slice(0, 10) : today
  return (
    <li className="todo-row" data-done="">
      <div className="todo-line">
        <span className="todo-kind" aria-hidden="true">
          <Icon name="done" />
        </span>
        <div className="todo-main">
          <b>
            <span className="todo-title">{task.title}</span>
          </b>
          <p>
            {by ? `${by.id === me?.id ? 'You' : firstName(by)} · ` : ''}
            {on === today ? 'today' : dayLabel(on, today)}
          </p>
        </div>
        <div className="todo-side">
          <Pending pending={task.pending} />
          {mayUntick && (
            <button type="button" className="link" onClick={() => void run(() => client.mutate('task.done', { id: task.id, done: false, by: me?.id ?? null }))}>
              Not done
            </button>
          )}
        </div>
      </div>
      <Refusal error={error} className="todo-refusal" />
    </li>
  )
}

/**
 * A task someone writes, new or changed: what to do, who has it, the day it's wanted by, the job it's about, and a note.
 * Only the first is asked for. A new one starts with whoever is writing it, as most are notes to self; added, the form
 * stays open and empty with the cursor back in it, so a few can be written one after another.
 */
function TaskForm({
  view,
  me,
  staff,
  isCrew,
  today,
  task,
  onSaved,
  onRemoved,
}: {
  view: View
  me: PersonView | undefined
  staff: readonly PersonView[]
  isCrew: boolean
  today: string
  task?: TaskView
  onSaved: (t: { id: string; ownerId: string | null }) => void
  onRemoved?: () => void
}) {
  const iAmStaff = !!me && staff.some((p) => p.id === me.id)
  const [title, setTitle] = useState(task?.title ?? '')
  const [ownerId, setOwnerId] = useState(task ? (task.ownerId ?? '') : iAmStaff ? me!.id : '')
  const [dueOn, setDueOn] = useState(task?.dueOn ?? '')
  const [jobId, setJobId] = useState(task?.jobId ?? '')
  const [note, setNote] = useState(task?.note ?? '')
  const [removing, setRemoving] = useState(false)
  const { run, error, refuse } = useAct()
  const what = useRef<HTMLInputElement>(null)
  // Jobs still to happen or just back, the soonest first; the one a task is already about stays offered whatever became of it.
  const jobs = useMemo(
    () =>
      view.jobs.jobs
        .filter((j) => j.id === task?.jobId || (!STOPPED.includes(j.status) && (!j.span || j.span.end >= today)))
        .sort((a, b) => (a.span?.start ?? '9999').localeCompare(b.span?.start ?? '9999') || a.name.localeCompare(b.name)),
    [view.jobs.jobs, today, task?.jobId],
  )
  const gone = task?.ownerId && !staff.some((p) => p.id === task.ownerId) ? view.crew.people.find((p) => p.id === task.ownerId) : undefined
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return refuse('Say what there is to do.')
    const id = task?.id ?? newId()
    void run(() => client.mutate('task.save', { id, title, note, jobId: jobId || null, ownerId: ownerId || null, dueOn: dueOn || null, by: me?.id ?? null })).then((ok) => {
      if (!ok) return
      onSaved({ id, ownerId: ownerId || null })
      if (task) return
      setTitle('')
      setNote('')
      what.current?.focus()
    })
  }
  return (
    <form className="grid-form todo-form" onSubmit={save} aria-label={task ? `Change ${task.title}` : 'Add a task'}>
      <label className="wide">
        What to do
        <input ref={what} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required placeholder="Ring the venue about load-in" />
      </label>
      <label>
        Who
        <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
          <option value="">Nobody yet</option>
          {iAmStaff && <option value={me!.id}>Me ({firstName(me!)})</option>}
          {gone && <option value={gone.id}>{gone.name}</option>}
          {/* Staff crew write for themselves or leave it for someone to take (ADR 0073's rule for a job's tasks). */}
          {!isCrew &&
            staff
              .filter((p) => p.id !== me?.id)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
        </select>
      </label>
      <label>
        Wanted by, if it has a day
        <input type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
      </label>
      <label className="wide">
        Job, if it's about one
        <select value={jobId} onChange={(e) => setJobId(e.target.value)}>
          <option value="">No job</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.name}
              {j.span ? ` · ${dayLabel(j.span.start, today)}` : ''}
            </option>
          ))}
        </select>
      </label>
      <label className="wide">
        Note
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} rows={2} />
      </label>
      {removing && task ? (
        <Confirm
          className="wide"
          question={`Remove "${task.title}" from the list?`}
          yes="Remove it"
          loss
          onYes={() =>
            void run(() => client.mutate('task.remove', { id: task.id })).then((ok) => {
              if (ok) onRemoved?.()
            })
          }
          onNo={() => setRemoving(false)}
        />
      ) : (
        <div className="actions wide">
          <button type="submit" className={task ? undefined : 'primary'}>
            {task ? 'Save' : 'Add task'}
          </button>
          {task && (
            <button type="button" className="link danger" onClick={() => setRemoving(true)}>
              Remove
            </button>
          )}
        </div>
      )}
      <Refusal error={error} />
    </form>
  )
}
