import { ownWorkOnly,
  addDays,
  dayLabel,
  dismissesTasks,
  irishToday,
  eachWords,
  firstName,
  isAutoTaskId,
  kindMinutes,
  listed,
  minutesWords,
  nextRepeat,
  TASK_REPEAT_LABELS,
  TASK_REPEATS,
  type TaskRepeat,
  newId,
  plural,
  STOPPED,
  TIME_CHOICES,
  TIME_KINDS,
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
  type TodoList,
  type TodoBand,
  type TodoRow,
  type TodoWhose,
  type View,
} from '@sh/shared'
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { arrive } from '../arrival.ts'
import { when } from '../format.ts'
import { ByClaude, useClaude } from '../jobs/Claude.tsx'
import { getJson, postJson, useAsked } from '../jobs/rms.ts'
import { useLate } from '../useLate.ts'
import { AnswerBox } from './Answer.tsx'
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
export const PLAN_HREF = '#home/plan'

/** Every row for whoever is looking, worked out again as the copy changes and as a ticked task's moment passes. */
export function useTodoRows(view: View, now?: number) {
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
export function HomeViews({ view, current }: { view: View; current: 'overview' | 'todo' | 'plan' }) {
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
        // Sharing the work out is the office's, the heads' and the directors' (ADR 0289).
        ...(!ownWorkOnly(access.role) ? [{ key: 'plan', href: PLAN_HREF, label: 'Plan the work' }] : []),
      ]}
    />
  )
}

/** Whose list was being looked at, for the tab's life, so Back from a job finds the same one. */
let keptWhose: TodoWhose | undefined

const ABOUT_ICONS: Record<TodoAbout, IconName> = { jobs: 'calendar', crew: 'people', warehouse: 'warehouse', tests: 'inspection', vans: 'van', buying: 'case', written: 'edit', claude: 'mail' }

export const TODO_SORTS: readonly ListSort<TodoRow>[] = [
  // The list's own order (byNeed), which todoRows has already put them in.
  { key: 'need', label: "When it's needed", compare: () => 0 },
  { key: 'job', label: 'Job, soonest first', compare: (a, b) => (a.job?.span?.start ?? '9999').localeCompare(b.job?.span?.start ?? '9999') || (a.job?.name ?? '').localeCompare(b.job?.name ?? '') },
  { key: 'who', label: 'Who has it', compare: (a, b) => (a.owner?.name ?? '￿').localeCompare(b.owner?.name ?? '￿') },
]

export const ABOUT_FILTER: ListFilter<TodoRow> = {
  key: 'about',
  label: 'About',
  any: 'Anything',
  options: TODO_ABOUT.map((k) => ({ key: k, label: TODO_ABOUT_LABELS[k], test: (r: TodoRow) => r.about === k })),
}

export function TodoScreen({ view }: { view: View }) {
  const [now, setNow] = useState(() => Date.now())
  const { rows, me, today, access } = useTodoRows(view, now)
  const isCrew = ownWorkOnly(access.role)
  const may = access.can('steps')
  const mayGive = may && !isCrew
  // The office and the directors say a task doesn't need doing, and bring one back (ADR 0292).
  const mayDismiss = may && dismissesTasks(access.role)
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
  const found = listed(searched, filters, TODO_SORTS, choices)
  const banded = (choices.sort || 'need') === 'need'

  // Nothing slides in under a thumb: a row that arrives from someone else while the list is being read waits behind a line
  // that says so, and is let in on a press. Changing the view, the search or a filter starts afresh, and what this person
  // adds here is theirs to see at once.
  const key = `${whose}|${find}|${choices.sort}|${JSON.stringify(choices.filters)}`
  const known = useRef<{ key: string; ids: Set<string> }>({ key: '', ids: new Set() })
  const own = useRef(new Set<string>())
  const [, letIn] = useState(0)
  // Asked for with Look again, Claude's own come straight in: they were sent for, so they aren't a surprise.
  const sentFor = useRef(0)
  // An empty list has nothing to slide under a thumb, so what arrives into one is the list (audit of 22 December 2026, finding
  // 19): a phone opening To do for the first time drew nothing but "46 new tasks · Show" when its first copy landed.
  const nothingShown = !found.some((r) => known.current.ids.has(r.id) || own.current.has(r.id))
  if (known.current.key !== key || view.copying || sentFor.current > Date.now() || nothingShown) known.current = { key, ids: new Set(found.map((r) => r.id)) }
  const waiting = found.filter((r) => !known.current.ids.has(r.id) && !own.current.has(r.id))
  const shown = waiting.length ? found.filter((r) => !waiting.includes(r)) : found
  const showWaiting = () => {
    known.current = { key, ids: new Set(found.map((r) => r.id)) }
    letIn((n) => n + 1)
  }

  // What was just done, said once where a screen reader hears it and anyone can read it: "Given to Ana.", "Added to Nobody's."
  const [said, setSaid] = useState('')
  const [opened, setOpened] = useState('')
  // The task just dismissed (ADR 0292), so it can be put back from where it went: the row itself is gone.
  const [gone, setGone] = useState<{ id: string; title: string; words: string } | null>(null)
  const act = useAct()
  const bringBack = (id: string, title: string) =>
    void act.run(() => {
      // Asked for here, so it comes straight back in, not behind "new tasks".
      own.current.add(id)
      return client.mutate('task.dismiss', { id, dismissed: false, by: me?.id ?? null })
    }).then((ok) => {
      if (!ok) return
      setGone(null)
      setSaid(`Back on the list: ${title}.`)
    })
  // What can be brought back: a worked-out task for as long as it would still be on the list, a written one for 30 days.
  const dismissed = useMemo(
    () => (mayDismiss ? todoRows(view, today, { me, can: access.can, dismissed: true }, now).filter((r) => !r.done && (r.from !== 'hand' || now - Date.parse(r.task?.dismissedAt ?? '') < DISMISSED_SHOWN_MS)) : []),
    [view, today, me?.id, access.role, now, mayDismiss],
  )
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
      mayDismiss={mayDismiss}
      onDismissed={() => {
        const words = `Dismissed: ${r.title}.`
        setGone({ id: r.id, title: r.title, words })
        setSaid(words)
      }}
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
        views={
          <>
            <HomeViews view={view} current="todo" />
            <ViewChoice label="Whose" choices={whoseChoices.map((w) => [w, `${WHOSE_LABELS[w]} ${counts[w]}`] as const)} current={whose} onChoose={chooseWhose} />
          </>
        }
      />
      {/* The search is under the views here, not over them: Home's three views keep their title and Views row in one place, so moving
          between them doesn't shift the screen (Colly, 13 December 2026). */}
      <SearchField className="search" type="search" placeholder="Task, job or person" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a task" />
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
        <ListTools name="todo" items={searched} filters={filters} sorts={TODO_SORTS} choices={choices} onChange={setChoices} shown={found.length} what="tasks" />
        <p className="todo-said" role="status">
          {said}
        </p>
        {/* Dismissed by a slip is put back from here (ADR 0292), until something else is done. */}
        {gone && said === gone.words && (
          <p className="todo-gone">
            <button type="button" className="link" aria-label={`Undo dismissing: ${gone.title}`} onClick={() => bringBack(gone.id, gone.title)}>
              Undo
            </button>
          </p>
        )}
        <Refusal error={act.error} className="todo-refusal" />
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
        <ClaudeLook view={view} onLooking={() => (sentFor.current = Date.now() + LOOKING_MS)} onLooked={() => (sentFor.current = Date.now() + 10_000)} />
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
        {dismissed.length > 0 && (
          <details className="retired todo-lately todo-dismissed">
            <summary>Dismissed ({dismissed.length})</summary>
            <ul className="todo-rows">
              {dismissed.map((r) => {
                const who = r.task?.dismissedBy ? view.crew.people.find((p) => p.id === r.task?.dismissedBy) : undefined
                const on = r.task?.dismissedAt ? irishToday(new Date(r.task.dismissedAt)) : today
                return (
                  <li key={r.id} className="todo-row" data-done="">
                    <div className="todo-line">
                      <span className="todo-kind" aria-hidden="true">
                        <Icon name="close" />
                      </span>
                      <div className="todo-main">
                        <b>
                          <span className="todo-title">{r.title}</span>
                        </b>
                        <p>
                          {[r.job?.name, `Dismissed ${who ? `by ${who.id === me?.id ? 'you' : firstName(who)} ` : ''}${on === today ? 'today' : dayLabel(on, today)}`].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <div className="todo-side">
                        <Pending pending={r.pending} />
                        <button type="button" className="link" aria-label={`Bring back: ${r.title}`} onClick={() => bringBack(r.id, r.title)}>
                          Bring back
                        </button>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          </details>
        )}
      </section>
    </div>
  )
}

/** A written task dismissed can be brought back for this long (ADR 0292); it's kept after that, off the screen. */
const DISMISSED_SHOWN_MS = 30 * 86_400_000

/** Claude reads the whole season to write its follow-ups, so asking waits as long as an enquiry does. */
const LOOKING_MS = 100_000

/**
 * Claude's morning look (ADR 0097, 0287), for the office and directors once Claude is on: each weekday from 7am it
 * raises the few things most worth following up as tasks on this list, and takes away yesterday's that nobody took
 * up. One quiet line under the list says when it last looked and what it made of the day, with a press to look again.
 */
function ClaudeLook({ view, onLooking, onLooked }: { view: View; onLooking: () => void; onLooked: () => void }) {
  const { offered, status } = useClaude(view)
  const loaded = useAsked(offered, 'todo', () => getJson<{ list: TodoList | null }>('/api/assistant/todo'))
  const [made, setMade] = useState<TodoList | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const late = useLate(busy)
  // Not while the server isn't set up for Claude: looking again could only fail.
  if (!offered || (status.state === 'ready' && !status.data.configured)) return null
  const list = made ?? (loaded.state === 'ready' ? loaded.data.list : null)
  const look = async () => {
    setBusy(true)
    setError('')
    onLooking()
    const l = await postJson<{ list: TodoList }>('/api/assistant/todo', {}, LOOKING_MS)
    onLooked()
    setBusy(false)
    if (l.state === 'ready') setMade(l.data.list)
    else setError(l.state === 'gone' ? l.error : 'Claude didn’t answer in time, or there’s no signal. Try again.')
  }
  return (
    <section className="todo-claude" aria-label="Claude's morning look">
      <ByClaude>
        {list
          ? `Claude looked ${when(list.madeAt)} and raised ${plural(list.items.length, 'thing')} to follow up${list.summary ? `: ${list.summary}` : '.'}`
          : 'Claude raises the few things most worth following up each weekday from 7am: quotes to chase, crew to book, and dates in jobs’ notes.'}
      </ByClaude>
      <button type="button" className="link quiet" onClick={() => void look()} disabled={busy} aria-busy={busy}>
        {late ? 'Looking…' : list ? 'Look again' : 'Look now'}
      </button>
      <span className="hint" aria-live="polite">
        {busy && late ? 'Claude is reading the season. This can take up to a minute.' : ''}
      </span>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
    </section>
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
  // What the band comes to (ADR 0288): its open rows' estimates added up.
  const takes = rows.reduce((sum, r) => (r.done ? sum : sum + r.minutes), 0)
  const name = (
    <>
      {TODO_BAND_LABELS[band]} ({open}){takes > 0 && <span className="todo-band-time"> · {minutesWords(takes)}</span>}
    </>
  )
  const list = (
    <ShowAll items={rows} limit={30} what={`tasks ${band === 'whenever' ? 'for whenever' : TODO_BAND_LABELS[band].toLowerCase()}`} name={`todo-${band}`}>
      {(some) => <ul className="todo-rows">{some.map(draw)}</ul>}
    </ShowAll>
  )
  if (folded)
    return (
      <details className="todo-band" data-band={band}>
        <summary>{name}</summary>
        {list}
      </details>
    )
  return (
    <section className="todo-band" data-band={band} aria-labelledby={`todo-${band}`}>
      <h2 className="todo-band-name" id={`todo-${band}`}>
        {name}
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
  mayDismiss,
  onDismissed,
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
  mayDismiss: boolean
  onDismissed: () => void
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
  // One of Claude's (ADR 0287) opens on what it's for, the answer or the job; its words are changed from More.
  const [changing, setChanging] = useState(false)
  const [timing, setTiming] = useState(false)
  const [planning, setPlanning] = useState(false)
  useEffect(() => {
    if (!opened) {
      setChanging(false)
      setTiming(false)
      setPlanning(false)
    }
  }, [opened])
  const mine = !!me && row.ownerId === me.id
  // Staff crew tick and change what is theirs: one they have, one they wrote, or one nobody has (the server says the same).
  const theirs = !isCrew || row.ownerId === null || mine || (!!me && row.task?.madeBy === me.id)
  const mayTick = hand && may && theirs
  const mayChange = hand && may && (!isCrew || (!!me && row.task?.madeBy === me.id))
  // How long it takes is said by whoever plans the work, and by staff crew of their own.
  const mayTime = may && isAutoOrHand(row) && (!isCrew || ((mine || (!!me && row.task?.madeBy === me.id)) && !!row.task))
  const time = (minutes: number | null) =>
    void run(() => client.mutate('task.time', { id: row.id, minutes, by })).then((ok) => {
      if (!ok) return
      onOpen(false)
      onSaid(minutes === null ? `Back to the usual ${minutesWords(row.usualMinutes)}.` : `Down as ${minutesWords(minutes)}.`)
    })

  // The day it's planned for (ADR 0289) is said by whoever plans the work; staff crew plan their own, taking one nobody has with it.
  const mayPlan = may && !row.done && isAutoOrHand(row) && (!isCrew || mine || (!row.owner && !row.step && !!me))
  const planFor = (on: string | null) =>
    void run(() => client.mutate('task.plan', { id: row.id, planOn: on, ...(isCrew && on && !row.owner && !row.step ? { ownerId: me!.id } : {}), said: row.title.slice(0, 300), by })).then((ok) => {
      if (!ok) return
      onOpen(false)
      onSaid(on === null ? 'Off the plan.' : `Planned for ${on === today ? 'today' : dayLabel(on, today)}.`)
    })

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
    void run(() => client.mutate('task.done', { id: row.id, done, on: today, by })).then((ok) => {
      if (!ok) return
      onTicked()
      // One that comes round again (ADR 0291) stays on the list, moved on to its next day.
      const repeat = row.task?.repeat
      if (repeat && done) return onSaid(`Done for this time. Next ${dayLabel(nextRepeat(row.task?.dueOn ?? null, repeat, today), today)}. Undo is on its row.`)
      onSaid(done ? 'Ticked off. Undo is on its row.' : repeat ? 'Not done again, and back on its day.' : 'Not done again.')
    })
  // Doesn't need doing (ADR 0292): off everyone's list, and kept, so it can be brought back.
  const dismiss = () =>
    void run(() => client.mutate('task.dismiss', { id: row.id, dismissed: true, said: row.title.slice(0, 300), by })).then((ok) => {
      if (!ok) return
      onOpen(false)
      onDismissed()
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
      {/* Said done from someone's own link (ADR 0290): the app closes it when the work is recorded. */}
      {row.saidDone && <p className="todo-said-done">{row.saidDone.by ? firstName(row.saidDone.by) : 'Whoever had it'} says this is done. Record it to close it.</p>}
      {/* One that comes round again (ADR 0291): how often, and when it was last done. */}
      {row.task?.repeat && !row.done && (
        <p className="todo-repeat">
          {TASK_REPEAT_LABELS[row.task.repeat]}
          {row.task.lastDoneOn && row.task.lastDoneOn !== today ? ` · last done ${dayLabel(row.task.lastDoneOn, today)}` : ''}
        </p>
      )}
      {row.done ? (
        <p className="todo-why">Done</p>
      ) : (
        <p className="todo-why">
          {(row.why || (!banded && row.neededBy)) && (
            <span className={`todo-reason${row.tone ? ` ${row.tone}` : ''}`}>
              {row.tone === 'bad' && <Icon name={row.stops ? 'attention' : 'late'} />}
              {row.why || `By ${dayLabel(row.neededBy!, today)}`}
            </span>
          )}
          {/* The day it's planned for (ADR 0289), or the plan that went by. */}
          {row.planOn && <span className="todo-plan">Planned {row.planOn === today ? 'today' : dayLabel(row.planOn, today)}</span>}
          {row.planLapsed && <span className="todo-reason warn">Was planned for {dayLabel(row.planLapsed, today)}</span>}
          {/* How long it's reckoned to take (ADR 0288): the kind's usual time, or what someone said of this one. */}
          <span className="todo-mins" title={row.minutesSet ? 'Set for this task' : 'The usual time for this kind of task'}>
            {minutesWords(row.minutes)}
          </span>
        </p>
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
                  mayChange && {
                    key: 'change',
                    label: 'Change',
                    onChoose: () => {
                      setChanging(true)
                      onOpen(true)
                    },
                  },
                  mayTime && {
                    key: 'time',
                    label: 'How long it takes',
                    onChoose: () => {
                      setChanging(false)
                      setPlanning(false)
                      setTiming(true)
                      onOpen(true)
                    },
                  },
                  mayPlan && {
                    key: 'plan',
                    label: 'Plan a day',
                    onChoose: () => {
                      setChanging(false)
                      setTiming(false)
                      setPlanning(true)
                      onOpen(true)
                    },
                  },
                  isCrew && mine && !row.step && { key: 'back', label: 'Hand it back', onChoose: () => give(null) },
                  mayDismiss && !row.done && isAutoOrHand(row) && { key: 'dismiss', label: 'Dismiss', onChoose: dismiss },
                ]}
                label={`More for ${row.title}`}
                iconOnly
              />
            </>
          )}
        </div>
      </div>
      {/* Today's tick of one that comes round again can be put back (ADR 0291); on its own line, so the row's words keep their width on a phone. */}
      {mayTick && !row.done && row.task?.repeat && row.task.lastDoneOn === today && (
        <p className="todo-undo">
          Done for today.{' '}
          <button type="button" className="link" aria-label={`Undo today's tick: ${row.title}`} onClick={() => tick(false)}>
            Undo
          </button>
        </p>
      )}
      <Refusal error={error} className="todo-refusal" />
      {opened && timing && (
        <div className="todo-detail">
          <label className="todo-time">
            How long it takes
            <select value={row.minutesSet ? String(row.minutes) : ''} onChange={(e) => time(e.target.value ? Number(e.target.value) : null)} aria-label={`How long: ${row.title}`}>
              <option value="">The usual, {minutesWords(row.usualMinutes)}</option>
              {[...new Set([...TIME_CHOICES, ...(row.minutesSet ? [row.minutes] : [])])]
                .sort((a, b) => a - b)
                .map((m) => (
                  <option key={m} value={m}>
                    {minutesWords(m)}
                  </option>
                ))}
            </select>
          </label>
          <p className="hint">{usualWords(row)}</p>
          <button type="button" className="link quiet" onClick={() => onOpen(false)}>
            Close
          </button>
        </div>
      )}
      {opened && planning && (
        <div className="todo-detail">
          <label className="todo-time">
            The day it's planned for
            <select value={row.planOn ?? ''} onChange={(e) => planFor(e.target.value || null)} aria-label={`Plan a day: ${row.title}`}>
              <option value="">Not planned</option>
              {[...new Set([...Array.from({ length: 14 }, (_, i) => addDays(today, i)), ...(row.planOn ? [row.planOn] : [])])].sort().map((d) => (
                <option key={d} value={d}>
                  {d === today ? 'Today' : dayLabel(d, today)}
                </option>
              ))}
            </select>
          </label>
          <p className="hint">{isCrew ? 'The day you mean to do it. The day it is needed by stays as it is.' : 'The day it is meant to be done. Home › Plan the work shows everyone’s week.'}</p>
          <button type="button" className="link quiet" onClick={() => onOpen(false)}>
            Close
          </button>
        </div>
      )}
      {hand && opened && !timing && !planning && row.task && (
        <div className="todo-detail">
          {mayChange && !row.done && (!row.raised || changing) ? (
            <TaskForm view={view} me={me} staff={staff} isCrew={isCrew} today={today} task={row.task} onSaved={() => onOpen(false)} onRemoved={() => onSaid(`Removed: ${row.title}.`)} />
          ) : row.raised === 'question' && mayTick ? (
            <>
              <ByClaude>Claude would ask the client this before the quote goes. Ask them, then write what they said.</ByClaude>
              <AnswerBox
                task={row.task}
                me={me}
                onSaved={() => {
                  onOpen(false)
                  onTicked()
                  onSaid(row.done ? 'Answer saved.' : 'Answered and ticked off. It is on the job too.')
                }}
              />
            </>
          ) : (
            <>
              {row.raised === 'follow-up' && <ByClaude>Raised by Claude from what the app knows. Tick it when it is done, or if it does not need doing.</ByClaude>}
              {/* Claude's reason is the row's own second line already. */}
              {row.task.note && row.raised !== 'follow-up' && <p className="todo-note">{row.task.note}</p>}
              {row.task.answer && <p className="todo-note">Answer: {row.task.answer}</p>}
              {!row.task.note && !row.task.answer && !row.job && <p className="hint">Nothing more was written about it.</p>}
            </>
          )}
          {row.job && (
            <a className="link" href={row.raised ? row.href : `#jobs/${encodeURIComponent(row.job.id)}`}>
              {row.raised && row.task.opens && row.task.opens !== 'job' ? `Open the ${row.task.opens} for ${row.job.name}` : `Open ${row.job.name}`}
            </a>
          )}
        </div>
      )}
      </div>
    </li>
  )
}

/** "Usually 3 min a kit line, so 45 min for this one. Set under Admin › Company." */
function usualWords(row: TodoRow): string {
  const kind = TIME_KINDS.find((k) => k.key === row.timeKind)!
  const each = 'each' in kind ? ` ${eachWords(kind.each)}, so ${minutesWords(row.usualMinutes)} for this one` : ''
  return `The usual time is for the kind of task: ${kind.label.toLowerCase()}${each ? `,${each}` : `, ${minutesWords(row.usualMinutes)}`}. The office sets the usual times under Admin.`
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
  const { f, set, overtaken, seen } = useBoxes(
    'task.save',
    {
      title: task?.title ?? '',
      ownerId: task ? (task.ownerId ?? '') : iAmStaff ? me!.id : '',
      dueOn: task?.dueOn ?? '',
      jobId: task?.jobId ?? '',
      note: task?.note ?? '',
      minutes: task?.minutes ? String(task.minutes) : '',
      repeat: (task?.repeat ?? '') as TaskRepeat | '',
    },
    {
      says: {
        ownerId: (id) => view.crew.people.find((p) => p.id === id)?.name,
        jobId: (id) => view.jobs.jobs.find((j) => j.id === id)?.name,
        minutes: (m) => minutesWords(Number(m)),
        repeat: (r) => (r ? `“${TASK_REPEAT_LABELS[r]}”` : undefined),
      },
    },
  )
  const { title, ownerId, dueOn, jobId, note, minutes, repeat } = f
  const usual = kindMinutes(view.office.taskTimes, task?.raised ?? 'written')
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
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    const id = task?.id ?? newId()
    void run(() => client.mutate('task.save', { id, title, note, jobId: jobId || null, ownerId: ownerId || null, dueOn: dueOn || null, minutes: minutes ? Number(minutes) : null, repeat: repeat || null, by: me?.id ?? null }, seen)).then((ok) => {
      if (!ok) return
      onSaved({ id, ownerId: ownerId || null })
      if (task) return
      set({ title: '', note: '', minutes: '', repeat: '' })
      what.current?.focus()
    })
  }
  return (
    <form className="grid-form todo-form" onSubmit={save} aria-label={task ? `Change ${task.title}` : 'Add a task'}>
      <label className="wide">
        What to do
        <input ref={what} value={title} onChange={(e) => set({ title: e.target.value })} maxLength={200} required placeholder="Ring the venue about load-in" />
      </label>
      <label>
        Who
        <select value={ownerId} onChange={(e) => set({ ownerId: e.target.value })}>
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
        <input type="date" value={dueOn} onChange={(e) => set({ dueOn: e.target.value })} />
      </label>
      <label>
        How long it takes
        <select value={minutes} onChange={(e) => set({ minutes: e.target.value })}>
          <option value="">The usual, {minutesWords(usual)}</option>
          {[...new Set([...TIME_CHOICES, ...(task?.minutes ? [task.minutes] : [])])]
            .sort((a, b) => a - b)
            .map((m) => (
              <option key={m} value={m}>
                {minutesWords(m)}
              </option>
            ))}
        </select>
      </label>
      {/* Claude's own are asked once; a written task can come round again (ADR 0291). */}
      {!task?.raised && (
        <label>
          Repeats
          <select value={repeat} onChange={(e) => set({ repeat: e.target.value as TaskRepeat | '' })}>
            <option value="">No, done once</option>
            {TASK_REPEATS.map((r) => (
              <option key={r} value={r}>
                {TASK_REPEAT_LABELS[r]}
              </option>
            ))}
          </select>
          {repeat && <small>Ticked, it moves on to its next day{dueOn ? '' : ', counted from the day it is ticked'}.</small>}
        </label>
      )}
      <label className="wide">
        Job, if it's about one
        <select value={jobId} onChange={(e) => set({ jobId: e.target.value })}>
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
        <textarea value={note} onChange={(e) => set({ note: e.target.value })} maxLength={2000} rows={2} />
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
