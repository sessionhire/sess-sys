import {
  hasSteps,
  HOLDING,
  departmentKey,
  departmentOf,
  kitOf,
  sameDepartment,
  crewFill,
  dayLabel,
  KIND_LABELS,
  KIND_PHASE,
  kindOf,
  addDays,
  mondayOf,
  newId,
  PHASE_NAMES,
  phaseNames,
  PROJECT_KINDS,
  PROJECT_STATUSES,
  STATUS_LABELS,
  STOPPED,
  spanLabel,
  type ClientView,
  type JobView,
  JOB_STEPS,
  type JobStep,
  type KitLineView,
  type ProjectKind,
  type ProjectStatus,
  type VenueView,
  type View,
  activeFilters,
  jobFilters,
  departmentsOfJob,
  JOB_DEPARTMENTS,
  JOB_DEPARTMENT_LABELS,
  jobDepartmentsInWords,
  jobSorts,
  listed,
  sortOf,
  sortKeyOf,
  sortReversed,
  REVERSED,
  assigneeOf,
  quoteRows,
  type QuoteShow,
  type ListSort,
  PLACE_SORTS,
  placeFilters,
  type PlaceForList,
  stillInBack,
} from '@sh/shared'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { Empty } from '../Empty.tsx'
import { Fold, ShowAll } from '../Fold.tsx'
import { LeftTyped } from '../LeftTyped.tsx'
import { hasKept, useTyped } from '../typed.ts'
import { Pending } from '../StatusPill.tsx'
import { useAccess } from '../role.ts'
import { useMyDepartment } from '../Narrowed.tsx'
import { useMe } from '../crew/Leave.tsx'
import { client } from '../sync.ts'
import { useToday, useView, useWide } from '../view.ts'
import { Beside, ClientField, clientNamed, NewOrNear, JobStatusPill, Top, useHash, VenueField, venueNamed, useJobAdd } from './common.tsx'
import { JobPosition } from './JobPosition.tsx'
import { ImportScreen } from './ImportScreen.tsx'
import { TidyScreen } from './TidyScreen.tsx'
import { JOB_PARTS, JobScreen, type JobPart } from './JobScreen.tsx'
import { kitShort } from './Kit.tsx'
import { MoneyScreen, PricesScreen, type MoneyPart } from './Money.tsx'
import { MatchScreen, PastQuoteScreen, PastQuotesScreen } from './PastQuotes.tsx'
import { NotesKitListScreen, NotesKitScreen } from './NotesKit.tsx'
import { PickScreen } from './PickScreen.tsx'
import { SheetScreen } from './SheetScreen.tsx'
import { BoardScreen } from './BoardScreen.tsx'
import { PhotosScreen } from './PhotosScreen.tsx'
import { JobViews, PlanScreen } from './PlanScreen.tsx'
import { CalendarScreen } from './CalendarScreen.tsx'
import { ClientScreen } from './ClientScreen.tsx'
import { jobsAt, VenueScreen } from './VenueScreen.tsx'
import { VenuePlanScreen } from './VenuePlanScreen.tsx'
import { VenuesMapCard } from './VenueMaps.tsx'
import { Heading, Icon } from '../Icon.tsx'
import { plain, wordsOf } from '../crew/People.tsx'
import { JOBS } from '../Up.tsx'
import { useWindowed } from '../windowed.ts'
import { ListTools, PillGroup, useListChoices } from '../ListTools.tsx'
import { DepartmentFilter, useJobDepartments } from './Departments.tsx'
import { HireFields, hireDraftOf, hireTermsOf, placed as placedOnMap, type HireDraft } from './HireFields.tsx'
import { arrival } from '../arrival.ts'
import { ClaudeMark } from './Claude.tsx'
import { SearchField } from '../SearchField.tsx'

/**
 * Jobs (ADR 0007): every job, who it's for, where and when, made of phases.
 * A job opens on its own page (#jobs/<id>) with its phases, kit and crew,
 * its pick list on another (#jobs/<id>/pick, ADR 0017), each phase's call
 * sheet on another (#jobs/<id>/sheet/<phase>, ADR 0021), the
 * planner (#jobs/plan, ADR 0010) shows them by week or month, the master
 * calendar (#jobs/calendar, ADR 0123) a month with enquiries and quotes, the clients
 * and venues have a list each (#jobs/clients, #jobs/venues, ADR 0041) and
 * a page each with its documents (#jobs/venues/<id>, ADR 0032), each job's
 * quote is its Quote tab, #jobs/<id>/quote, money is on #jobs/money (ADR 0042), jobs
 * already on Google Calendar can be brought in (#jobs/import, ADR 0011) and
 * what came in tidied up (#jobs/tidy, ADR 0050), and
 * the kit their notes list turned into kit lines, a job at a time
 * (#jobs/<id>/notes-kit) or a season at a time (#jobs/notes-kit, ADR 0043).
 * Everything works with no signal and syncs later, like the rest of the app.
 */

type Filter = 'coming' | 'past' | 'stopped'
const FILTERS: [Filter, string][] = [
  ['coming', 'Coming up'],
  ['past', 'Past'],
  ['stopped', 'Not going ahead'],
]

/** Said over what a search found in the other Whens when the one picked has none of it. */
const NONE_HERE: Record<Filter, string> = {
  coming: 'Nothing coming up matches.',
  past: 'No past job matches.',
  stopped: 'No job that isn’t going ahead matches.',
}

function filterOf(j: JobView, day: string): Filter {
  if (STOPPED.includes(j.status)) return 'stopped'
  return j.span && j.span.end < day ? 'past' : 'coming'
}

export function JobsScreen() {
  const view = useView()
  const hash = useHash()
  const wide = useWide()
  if (hash === '#jobs/plan' || hash.startsWith('#jobs/plan/')) return <PlanScreen view={view} hash={hash} />
  if (hash === '#jobs/board') return <BoardScreen view={view} />
  if (hash === '#jobs/calendar' || hash.startsWith('#jobs/calendar/')) return <CalendarScreen view={view} hash={hash} />
  if (hash === '#jobs/import') return <ImportScreen view={view} />
  if (hash === '#jobs/tidy') return <TidyScreen view={view} />
  if (hash === '#jobs/clients') return <ClientsScreen view={view} />
  if (hash === '#jobs/venues') return <VenuesScreen view={view} />
  if (hash === '#jobs/photos') return <PhotosScreen view={view} />
  if (hash === '#jobs/money') return <MoneyScreen view={view} />
  // Money's parts, each at its own address (review of 11 November 2026, finding 20).
  const moneyPart = /^#jobs\/money\/(owed|margins|accountant)$/.exec(hash)?.[1] as MoneyPart | undefined
  if (moneyPart) return <MoneyScreen view={view} part={moneyPart} />
  // The quotes waiting on the office, on Money since Quotes stopped being a page of its own (Colly, 12 November 2026).
  if (hash === '#jobs/money/follow-up') return <MoneyScreen view={view} part="follow" />
  if (hash === '#jobs/money/prices') return <PricesScreen view={view} />
  if (hash === '#jobs/money/current-rms') return <PastQuotesScreen view={view} />
  if (hash === '#jobs/money/current-rms/match') return <MatchScreen view={view} />
  if (hash.startsWith('#jobs/money/current-rms/')) return <PastQuoteScreen view={view} id={decodeURIComponent(hash.slice('#jobs/money/current-rms/'.length))} />
  if (hash === '#jobs/notes-kit') return <NotesKitListScreen view={view} />
  // A record and the tab it's on: #jobs/venues/<id>/<part> (Move 11 of the sweep of 6 November 2026).
  if (hash.startsWith('#jobs/venues/')) {
    const [id = '', part, planId, , planJob] = hash.slice('#jobs/venues/'.length).split('/')
    // One of its 3D plans on a page of its own, and from a job with that job laid out in it (design review, 27 December 2026, step 4).
    if (part === 'plan' && planId) return <VenuePlanScreen key={planId} view={view} venueId={decodeURIComponent(id)} id={decodeURIComponent(planId)} jobId={planJob ? decodeURIComponent(planJob) : undefined} />
    return <VenueScreen view={view} id={decodeURIComponent(id)} part={part} />
  }
  if (hash.startsWith('#jobs/clients/')) {
    const [id = '', part] = hash.slice('#jobs/clients/'.length).split('/')
    return <ClientScreen view={view} id={decodeURIComponent(id)} part={part} />
  }
  const [, fromNotes] = /^#jobs\/([^/]+)\/notes-kit$/.exec(hash) ?? []
  if (fromNotes) return <NotesKitScreen view={view} jobId={decodeURIComponent(fromNotes)} />
  const [, pick] = /^#jobs\/(.+)\/pick$/.exec(hash) ?? []
  if (pick) return <PickScreen view={view} id={decodeURIComponent(pick)} />
  const [, sheetJob, sheetPhase] = /^#jobs\/([^/]+)\/sheet\/([^/]+)$/.exec(hash) ?? []
  if (sheetJob && sheetPhase) return <SheetScreen view={view} jobId={decodeURIComponent(sheetJob)} phaseId={decodeURIComponent(sheetPhase)} />
  // A job's page with one of its tasks open, as Your tasks on Home links it (audit, 5 November 2026, finding 17).
  const [, taskOf, taskKey] = /^#jobs\/([^/]+)\/task\/([a-z]+)$/.exec(hash) ?? []
  if (taskOf && JOB_STEPS.includes(taskKey as JobStep)) return <JobScreen key={taskOf} view={view} id={decodeURIComponent(taskOf)} task={taskKey as JobStep} />
  // A job's page at the person's own offer to answer, as "Answer it" on Home and on their own page links it (audit of 1 January
  // 2027, finding 26): it opened the top of the page, with Yes and No out of sight under the bar.
  const [, answerOf] = /^#jobs\/([^/]+)\/answer$/.exec(hash) ?? []
  if (answerOf) return <JobScreen key={answerOf} view={view} id={decodeURIComponent(answerOf)} answer />
  // A job's page, at a part of it when the address names one.
  // The quote is the job's Quote tab (ADR 0140, part 4); #jobs/<id>/money, its tab's old address, opens it too.
  const [, partOf, named] = /^#jobs\/([^/]+)\/([a-z]+)$/.exec(hash) ?? []
  const part = named === 'money' ? 'quote' : named
  const open = partOf && JOB_PARTS.includes(part as JobPart) ? decodeURIComponent(partOf) : hash.startsWith('#jobs/') ? decodeURIComponent(hash.slice('#jobs/'.length)) : undefined
  // A job has the whole width, on a laptop too: the list beside it took a third of the desk from it. The way up goes back to the list.
  if (open) return <JobScreen key={open} view={view} id={open} part={partOf ? (part as JobPart) : undefined} />
  // On a laptop the list keeps a column of its own (audit finding 25), with its search and filter, beside the rest of the tab; on a phone it's above it.
  if (wide) return <JobsBeside view={view} />
  return <JobList view={view} />
}

/**
 * At a desk the list has the page's whole width, as a table: a job a line, its dates, client, venue, status, who has it and its crew in
 * columns, sorted by a column's head (review of 11 November 2026, finding 14). New job's form opens over it when asked for.
 */
function JobsBeside({ view }: { view: View }) {
  return (
    <div className="app crew jobs jobs-wide">
      <Top view={view} views={<JobViews />} heading="Jobs" add={useJobAdd()} lead={<JobSearch />} />
      <JobsRest view={view} />
      <JobsCard view={view} table />
    </div>
  )
}

function JobList({ view }: { view: View }) {
  return (
    <div className="app crew jobs">
      <Top view={view} views={<JobViews />} heading="Jobs" add={useJobAdd()} lead={<JobSearch />} />

      <JobsCard view={view} phone />

      <JobsRest view={view} phone />
    </div>
  )
}

/** The list's search, kept for the tab's life so Back from a job finds the list as it was searched. */
let jobSearch = ''
const searchListeners = new Set<() => void>()
const onSearch = (fn: () => void) => {
  searchListeners.add(fn)
  return () => void searchListeners.delete(fn)
}
function useJobSearch(): [string, (next: string) => void] {
  const now = useSyncExternalStore(onSearch, () => jobSearch)
  return [
    now,
    (next) => {
      jobSearch = next
      for (const fn of searchListeners) fn()
    },
  ]
}

/** Straight under the title, before the views: finding a job is the first thing most do here. */
function JobSearch() {
  const [search, setSearch] = useJobSearch()
  return <SearchField className="search" type="search" placeholder="Find a job, client or venue" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Find" />
}

/** Beside the list on a laptop: the new job's form once New job is pressed. Tidying up and kit in the notes live under Menu and Admin, not here (Colly, 10 November 2026). */
function JobsRest({ view, phone = false }: { view: View; phone?: boolean }) {
  const mayAdd = useAccess().can('jobs')
  // Open again when it was left with something typed and not added (ADR 0380).
  const [left] = useState(() => hasKept(NEW_JOB_FORM))
  return (
    <>
      {mayAdd && !phone && (
        // Beside the list, where there's room for it, as it was before New job moved to the title's line; nothing until it's pressed.
        <section className="card new-job-card" aria-label="New job">
          {/* The fold's own head says what it is: a second heading under it, "New", said it twice (audit of 1 January 2027). */}
          <Fold label="New job" from="job" left={left}>
            <NewJob view={view} />
          </Fold>
        </section>
      )}
    </>
  )
}

/** A client or venue in its list, with what the list counts and filters by (ADR 0099). */
type Placed<T> = PlaceForList & { of: T }

/** What a list of clients or venues counts of each: its jobs, the latest one's first day, the ones still to come, its documents. */
function placed<T extends { id: string; name: string }>(items: readonly T[], jobsOf: (item: T) => readonly JobView[], docs: (item: T) => number, today: string, pinned?: (item: T) => boolean): Placed<T>[] {
  return items.map((of) => {
    const jobs = jobsOf(of)
    return {
      of,
      name: of.name,
      jobs: jobs.length,
      lastJob: jobs.reduce<string | undefined>((last, j) => (j.span && (!last || j.span.start > last) ? j.span.start : last), undefined),
      comingUp: jobs.filter((j) => j.span && j.span.end >= today).length,
      docs: docs(of),
      pinned: pinned?.(of),
    }
  })
}

/**
 * Every client, on a page along Jobs' row (ADR 0041): each opens its own page, with its documents and its jobs. Found by name or a
 * contact's, and filtered and sorted as the other long lists are (ADR 0099).
 */
function ClientsScreen({ view }: { view: View }) {
  const { jobs, clients } = view.jobs
  const today = useToday()
  const [find, setFind] = useState('')
  const [choices, setChoices] = useListChoices('clients')
  const mayAdd = useAccess().can('jobs')
  const filters = useMemo(() => placeFilters(false), [])
  const all = useMemo(
    () => placed(clients, (c) => jobs.filter((j) => j.clientId === c.id), (c) => view.attachments.of('client', c.id).length, today),
    [clients, jobs, view.attachments, today],
  )
  const words = wordsOf(find)
  const searched = words.length ? all.filter((c) => words.every((w) => plain([c.of.name, ...c.of.contacts.map((x) => x.name)].join(' ')).includes(w))) : all
  const shown = listed(searched, filters, PLACE_SORTS, choices)
  return (
    <div className="app crew jobs">
      <Top view={view} views={<JobViews current="clients" />} heading="Clients" add={mayAdd ? { key: 'client', label: 'New client' } : undefined} />
      <section className="card plain" aria-label="Every client">
        {mayAdd && (
          <Fold label="New client" from="client">
            <NewNamed what="client" taken={(n) => clients.find((c) => plain(c.name) === plain(n))?.name} make={(id, name) => client.mutate('client.upsert', { id, name, contacts: [], notes: '' })} href={(id) => `#jobs/clients/${id}`} />
          </Fold>
        )}
        {clients.length === 0 && <Empty>Add one with New client, at the top, or type a new one into a job.</Empty>}
        {clients.length > 0 && (
          <>
            <SearchField className="search" type="search" placeholder="Name or contact" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a client" />
            <ListTools name="clients" items={searched} filters={filters} sorts={PLACE_SORTS} choices={choices} onChange={setChoices} shown={shown.length} what="clients" />
          </>
        )}
        {clients.length > 0 && shown.length === 0 && <p className="empty">No client matches.</p>}
        {/* The first twenty, the rest a press away (audit of 3 December 2026, U7): the search over it finds any of them. */}
        <ShowAll items={shown} limit={20} what="clients" name="clients">
          {(rows) => (
            <ul className="job-list">
              {rows.map((c) => (
                <li key={c.of.id}>
                  <ClientRow view={view} c={c.of} jobs={c.jobs} docs={c.docs} />
                </li>
              ))}
            </ul>
          )}
        </ShowAll>
      </section>
    </div>
  )
}

/**
 * New client or New venue, opened from the title's line (Colly, 10 November 2026): the name (and a venue's address), then its own
 * page, where the rest is filled in. A name already here is said, with the way to it, rather than made twice.
 */
function NewNamed({
  what,
  address: withAddress = false,
  taken,
  make,
  href,
}: {
  what: 'client' | 'venue'
  address?: boolean
  taken: (name: string) => string | undefined
  make: (id: string, name: string, address: string) => Promise<unknown>
  href: (id: string) => string
}) {
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const { run, error, refuse } = useAct()
  const add = (e: FormEvent) => {
    e.preventDefault()
    const n = name.trim()
    if (!n) return
    const was = taken(n)
    if (was) return refuse(`There's already a ${what} called ${was}.`)
    const id = newId()
    void run(() => make(id, n, address.trim())).then((ok) => {
      if (ok) location.hash = href(id)
    })
  }
  return (
    <form className="grid-form" onSubmit={add} aria-label={`New ${what}`}>
      <label>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
      </label>
      {withAddress && (
        <label>
          Address
          <textarea value={address} onChange={(e) => setAddress(e.target.value)} rows={2} maxLength={500} placeholder="With the Eircode, for the map" />
        </label>
      )}
      <button type="submit" className="primary">
        Add {what}
      </button>
      <Refusal error={error} />
    </form>
  )
}

/**
 * Every venue, on a page along Jobs' row (ADR 0041), with a map of them all above the list (ADR 0057). Sixty and more is a long
 * list, so it has People's find box at its top, by name or address with or without the fadas (audit, 20 October 2026, finding 76),
 * and the long lists' filter and sort (ADR 0099).
 */
function VenuesScreen({ view }: { view: View }) {
  const { jobs, venues } = view.jobs
  const today = useToday()
  const [find, setFind] = useState('')
  const [choices, setChoices] = useListChoices('venues')
  const mayAdd = useAccess().can('jobs')
  const filters = useMemo(() => placeFilters(true), [])
  const all = useMemo(
    () => placed(venues, (v) => jobsAt(jobs, v.id), (v) => view.attachments.of('venue', v.id).length, today, (v) => !!v.pin),
    [venues, jobs, view.attachments, today],
  )
  const words = wordsOf(find)
  const searched = words.length ? all.filter((v) => words.every((w) => plain([v.of.name, v.of.address].filter(Boolean).join(' ')).includes(w))) : all
  const shown = listed(searched, filters, PLACE_SORTS, choices)
  return (
    <div className="app crew jobs">
      <Top view={view} views={<JobViews current="venues" />} heading="Venues" add={mayAdd ? { key: 'venue', label: 'New venue' } : undefined} />
      {mayAdd && (
        <section className="card plain" aria-label="New venue">
          <Fold label="New venue" from="venue">
            <NewNamed what="venue" address taken={(n) => venues.find((v) => plain(v.name) === plain(n))?.name} make={(id, name, address) => client.mutate('venue.upsert', { id, name, address, notes: '' })} href={(id) => `#jobs/venues/${id}`} />
          </Fold>
        </section>
      )}
      <VenuesMapCard venues={venues} jobsAt={(id) => jobsAt(jobs, id).length} />
      <section className="card plain" aria-label="Every venue">
        {venues.length === 0 && <Empty>Add one with New venue, at the top, or type a new one into a job.</Empty>}
        {venues.length > 0 && (
          <>
            <SearchField className="search" type="search" placeholder="Name or address" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a venue" />
            <ListTools name="venues" items={searched} filters={filters} sorts={PLACE_SORTS} choices={choices} onChange={setChoices} shown={shown.length} what="venues" />
          </>
        )}
        {venues.length > 0 && shown.length === 0 && <p className="empty">No venue matches.</p>}
        {/* The first twenty, the rest a press away (audit of 3 December 2026, U7): seven screens of a phone came down to two. */}
        <ShowAll items={shown} limit={20} what="venues" name="venues">
          {(rows) => (
            <ul className="job-list">
              {rows.map((v) => (
                <li key={v.of.id}>
                  <VenueRow view={view} v={v.of} jobs={v.jobs} docs={v.docs} />
                </li>
              ))}
            </ul>
          )}
        </ShowAll>
      </section>
    </div>
  )
}

/** A row of the list: the heading of a week, or a job with its place among the jobs. */
type Row = { week: string; label: string } | { job: JobView; n: number }
const rowKey = (r: Row) => ('job' in r ? r.job.id : `week:${r.week}`)

/** Coming up shows the next fortnight until Show all (audit finding 22). */
const SOON_DAYS = 14
/** Show all, kept for the tab's life, so Back from a job finds the same list and its place on it (places.ts). */
let showingAll = false

/** "This week", "Next week", "Last week", or "Week of Mon 3 Nov". */
function weekLabel(monday: string, today: string): string {
  const now = mondayOf(today)
  if (monday === now) return 'This week'
  if (monday === addDays(now, 7)) return 'Next week'
  if (monday === addDays(now, -7)) return 'Last week'
  return `Week of ${dayLabel(monday)}`
}

/** Jobs under the heading of their week: a job already going is in this week's; one with no dates under "No dates yet". */
function byWeek(jobs: readonly JobView[], today: string): Row[] {
  const rows: Row[] = []
  let last: string | undefined
  jobs.forEach((job, n) => {
    const week = job.span ? mondayOf(job.span.start < today && job.span.end >= today ? today : job.span.start) : ''
    if (week !== last) rows.push({ week, label: week ? weekLabel(week, today) : 'No dates yet' })
    last = week
    rows.push({ job, n })
  })
  return rows
}

/**
 * The week headings stay at the top while their jobs scroll under them: on
 * a phone just under the top bar, whatever its height; in a column of its
 * own on a laptop, at the column's top.
 */
function useUnderTop(phone: boolean) {
  const card = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = card.current
    const top = document.querySelector<HTMLElement>('.top')
    if (!phone || !el || !top || typeof ResizeObserver === 'undefined') return
    const set = () => el.style.setProperty('--under-top', `${(parseFloat(getComputedStyle(top).top) || 0) + top.offsetHeight}px`)
    const watch = new ResizeObserver(set)
    watch.observe(top)
    set()
    return () => watch.disconnect()
  }, [phone])
  return card
}

/** A head's department starts the Jobs list once a tab; widened, it stays so (Move 9 of the sweep of 6 November 2026). */
let jobsLensSet = false

/**
 * Whose a job is, for the Jobs list's first filters (Move 9 of the sweep of 6 November 2026): the jobs someone is booked on, by
 * their own bookings (a yes waiting to be confirmed counts), and each department named on a call, a job being a department's when
 * one of its calls is, or a line of its kit is in that department's stock. Read from what this role is sent, so it never counts
 * more than the list holds.
 */
function jobLens(jobs: readonly JobView[], view: View, me: string | undefined) {
  const mine = me ? (j: JobView) => j.calls.some((c) => c.offers.some((o) => o.personId === me && HOLDING.includes(o.status))) : undefined
  const names = new Map<string, string>()
  for (const j of jobs) for (const c of j.calls) {
    const d = departmentOf(c)?.trim()
    if (d && !names.has(departmentKey(d))) names.set(departmentKey(d), d)
  }
  const departments = [...names.values()]
    .sort((a, b) => a.localeCompare(b, 'en-IE'))
    .map((name) => {
      const stock = kitOf(name)
      return {
        name,
        test: (j: JobView) =>
          j.calls.some((c) => sameDepartment(departmentOf(c), name)) || (!!stock && (view.kit.byJob.get(j.id) ?? []).some((l) => l.model?.department === stock)),
      }
    })
  return { ...(mine && jobs.some(mine) ? { mine } : {}), departments }
}

/** Every job, searched and filtered, by week. */
function JobsCard({ view, phone = false, table = false }: { view: View; phone?: boolean; table?: boolean }) {
  const { jobs } = view.jobs
  const [filter, setFilter] = useState<Filter>('coming')
  const [search] = useJobSearch()
  const [all, setAll] = useState(showingAll)
  const mayAdd = useAccess().can('jobs')
  // The New job form opens again when it was left with something typed and not added (ADR 0380).
  const [newJobLeft] = useState(() => hasKept(NEW_JOB_FORM))
  const card = useUnderTop(phone || table)
  const day = useToday()
  // The departments picked (ADR 0137), as on the calendar, the planner and the Board.
  const { picked, setPicked, involves } = useJobDepartments(view)
  // Worked out again only when the jobs, the day or what's asked for change, not on every render (audit, 20 October 2026, finding 2).
  const counts = useMemo(() => {
    const counted = new Map<Filter, number>()
    for (const j of jobs) if (involves(j)) counted.set(filterOf(j, day), (counted.get(filterOf(j, day)) ?? 0) + 1)
    return counted
  }, [jobs, day, involves])
  const count = (f: Filter) => counts.get(f) ?? 0
  // Filter and sort (ADR 0099): the filters narrow the tab chosen above them, and the order is the tab's own until another is picked.
  // A count on Home of jobs with a task late, or down to nobody, opens the list on just those, its other filters off (audit, 5 November 2026, finding 20).
  const [asked] = useState(() => arrival()?.filters)
  // The lens (Move 9 of the sweep of 6 November 2026): a head's list opens on their department, once a tab, as Crew's and Stock's
  // do; widened, it stays widened for the tab. A count on Home for a department passes it the same way.
  const department = useMyDepartment()
  const [choices, setChoices] = useListChoices('jobs', asked && { mine: '', department: '', status: '', kind: '', crew: '', kit: '', stage: '', tasks: '', ...asked })
  // Read as it's known: a head's department can come with the first copy, after the list first drew.
  useEffect(() => {
    if (!department || jobsLensSet) return
    jobsLensSet = true
    if (!asked) setChoices({ ...choices, filters: { ...choices.filters, department: departmentKey(department) } })
  })
  const sorts = useMemo(() => jobSorts(filter !== 'coming', (j) => view.steps.of(j.id)), [filter, view.steps])
  // Who they are as Home › Me and the job's "You on this job" read it: signed in, by their email; with sign-in off, their word.
  const me = useMe(view).me?.id
  const whose = useMemo(() => jobLens(jobs, view, me), [jobs, view, me])
  // Where each job's quote stands, for whoever reads the money: the quote is part of its job (Colly, 12 November 2026).
  const seesMoney = useAccess().can('money')
  const quoteOf = useMemo(() => {
    if (!seesMoney) return undefined
    const by = new Map(quoteRows(view.money).map((r) => [r.job.id, r.quote.status as QuoteShow]))
    return (j: JobView) => by.get(j.id)
  }, [seesMoney, view.money])
  const filters = useMemo(
    () => jobFilters((j) => !!kitShort(view.kit.byJob.get(j.id)), filter === 'stopped', (j) => view.steps.of(j.id), whose, quoteOf),
    [view.kit.byJob, view.steps, filter, whose, quoteOf]
  )
  const { rows, shownCount, listedCount, alsoCount, searched, byDepartment, total } = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const matches = (j: JobView) => {
      const text = [j.name, j.client?.name, j.venue?.name, ...j.phases.map((p) => p.venue?.name)].filter(Boolean).join(' ').toLowerCase()
      return words.every((w) => text.includes(w))
    }
    const inTab = jobs.filter((j) => filterOf(j, day) === filter && matches(j))
    // The departments row (ADR 0137) narrows before the filters, so their counts are of the jobs it leaves.
    const searched = inTab.filter(involves)
    const shown = listed(searched, filters, sorts, choices)
    const byDate = sortOf(sorts, choices.sort)?.key === 'date'
    const reversed = sortReversed(choices.sort)
    const narrowed = activeFilters(filters, choices.filters).length > 0 || picked.length > 0
    // The next fortnight, and the ones with no dates yet, until Show all; a search or a filter looks through them all, as does another order.
    const soonOnly = filter === 'coming' && !all && words.length === 0 && !narrowed && byDate && !reversed
    const soonEnd = addDays(day, SOON_DAYS)
    const listedJobs = soonOnly ? shown.filter((j) => !j.span || j.span.start < soonEnd) : shown
    // Under the heading of their week while they're by date; in any other order a week heading would come round again and again.
    // Past opens on the jobs still in Back with work open on them, under a head of their own, before the weeks (Move 10 of the
    // sweep of 6 November 2026): a job whose dates passed isn't finished while its Back isn't.
    const back = filter === 'past' && byDate && !reversed ? listedJobs.filter((j) => stillInBack(view.steps.of(j.id))) : []
    const rest = back.length ? listedJobs.filter((j) => !back.includes(j)) : listedJobs
    const rows: Row[] = byDate
      ? [
          ...(back.length ? [{ week: 'back', label: `Still in Back (${back.length.toLocaleString('en-IE')})` }, ...back.map((job, n) => ({ job, n }))] : []),
          ...byWeek(rest, day).map((r) => ('job' in r ? { ...r, n: r.n + back.length } : r)),
        ]
      : listedJobs.map((job, n) => ({ job, n }))
    // A search looks through the other Whens too (Colly, 14 December 2026: "Can the jobs search field also search old jobs too?"):
    // what it finds there follows the tab's own, under a head saying where it's from, past ones newest first while the list is by date, with the same
    // departments and filters, so an old job is a search away without first knowing to pick Past.
    const also: Row[] = []
    let alsoCount = 0
    if (words.length) {
      for (const [other, label] of FILTERS) {
        if (other === filter) continue
        const found = listed(
          jobs.filter((j) => filterOf(j, day) === other && matches(j) && involves(j)),
          filters,
          jobSorts(other !== 'coming', (j) => view.steps.of(j.id)),
          byDate && !reversed ? { ...choices, sort: '' } : choices
        )
        if (!found.length) continue
        also.push({ week: `also-${other}`, label: `Found in ${label} (${found.length.toLocaleString('en-IE')})` })
        for (const job of found) also.push({ job, n: listedJobs.length + alsoCount++ })
      }
    }
    rows.push(...also)
    const byDepartment = new Map(JOB_DEPARTMENTS.map((d) => [d, inTab.filter((j) => departmentsOfJob(j, view.kit.byJob.get(j.id)).has(d)).length]))
    // What "of" counts once the list is narrowed: every job the search finds, whenever it is, so "12 of 1,760 jobs" says how much is left out.
    const total = words.length ? jobs.filter(matches).length : jobs.length
    return { rows, shownCount: shown.length, listedCount: listedJobs.length, alsoCount, searched, byDepartment, total }
  }, [jobs, day, filter, search, all, filters, sorts, choices, view.steps, view.kit.byJob, involves, picked])
  const win = useWindowed(table ? 'jobs-table' : 'jobs', rows, rowKey, table ? 56 : 110)

  // When, the departments and Mine are in the filter panel as pills (Colly, 10 November 2026), with the list's other filters, rather
  // than three rows between the search and the jobs. Each one on away from the list's start shows as a chip under Filter, as every
  // filter does, so a list that's Past or Lighting never looks like the whole of it.
  const whenLabel = (f: Filter) => FILTERS.find(([k]) => k === f)![1]
  const leadActive = [
    ...(filter === 'coming' ? [] : [{ key: 'when', label: whenLabel(filter), off: () => setFilter('coming') }]),
    ...picked.map((d) => ({ key: `department-${d}`, label: JOB_DEPARTMENT_LABELS[d], off: () => setPicked(picked.filter((x) => x !== d)) })),
  ]
  const lead = (
    <>
      <PillGroup label="When">
        {FILTERS.map(([f, label]) => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {label} ({count(f).toLocaleString('en-IE')})
          </button>
        ))}
      </PillGroup>
      <DepartmentFilter pills picked={picked} onChange={setPicked} count={(d) => byDepartment.get(d) ?? 0} />
    </>
  )

  return (
    <section className="card plain jobs-card" aria-label="Jobs" ref={card}>
      {mayAdd && phone && (
        <Fold label="New job" from="job" left={newJobLeft}>
          <NewJob view={view} />
        </Fold>
      )}
      {jobs.length > 0 && (
        <ListTools
          name="jobs"
          items={searched}
          filters={filters}
          sorts={sorts}
          choices={choices}
          onChange={setChoices}
          shown={shownCount}
          what="jobs"
          lead={lead}
          leadActive={leadActive}
          onClear={() => {
            setFilter('coming')
            setPicked([])
          }}
          pills={['mine']}
          total={total}
        />
      )}
      {shownCount === 0 && searched.length > 0 && <p className="empty">No job here matches those filters.</p>}
      {searched.length === 0 && picked.length > 0 && jobs.length > 0 && alsoCount === 0 && <p className="empty">No job here involves {jobDepartmentsInWords(picked)}.</p>}
      {searched.length === 0 && picked.length === 0 && alsoCount === 0 && <Empty>{jobs.length === 0 && (mayAdd ? 'Add the first one with New, at the top.' : 'The office adds jobs.')}</Empty>}
      {searched.length === 0 && alsoCount > 0 && <p className="hint">{NONE_HERE[filter]}</p>}
      {shownCount > 0 && listedCount === 0 && alsoCount === 0 && <p className="hint">Nothing in the next fortnight.</p>}
      {/* A long list (audit finding 11, ADR 0050): only the rows near the screen are drawn, and Back finds its place by them (places.ts). */}
      {table && listedCount + alsoCount > 0 && <TableHead sorts={sorts} chosen={choices.sort} onSort={(sort) => setChoices({ ...choices, sort })} />}
      <ul className={`job-list windowed${table ? ' job-table' : ''}`} ref={win.list} style={win.style}>
        {win.rows.map((r) =>
          'job' in r ? (
            <li key={r.job.id} ref={win.row(r.job.id)} data-place={r.job.id} aria-setsize={listedCount + alsoCount} aria-posinset={r.n + 1}>
              <JobRow job={r.job} kit={view.kit.byJob.get(r.job.id)} view={view} current={false} table={table} />
            </li>
          ) : (
            <li key={rowKey(r)} ref={win.row(rowKey(r))} data-place={rowKey(r)} className="week-head">
              <h3 className="group">{r.label}</h3>
            </li>
          )
        )}
      </ul>
      {listedCount < shownCount && (
        <button
          type="button"
          className="link quiet show-all"
          onClick={() => {
            showingAll = true
            setAll(true)
          }}
        >
          Show all {shownCount.toLocaleString('en-IE')} coming up
        </button>
      )}
    </section>
  )
}

/**
 * The table's heads at a desk, each sorting by its column (Colly, 12 November 2026): pressed once it sorts the way the Sort
 * select names it (A to Z, soonest first), pressed again the other way round, and again back. The one sorting is marked, with an
 * arrow for which way, and says it in words to a screen reader.
 */
const TABLE_COLUMNS: [string, string][] = [
  ['Job', 'name'],
  ['When', 'date'],
  ['Client', 'client'],
  ['Venue', 'venue'],
  ['Status', 'status'],
  ['Assignee', 'assignee'],
  ['Crew', 'crew'],
]
function TableHead({ sorts, chosen, onSort }: { sorts: readonly ListSort<JobView>[]; chosen: string; onSort: (key: string) => void }) {
  const on = sortOf(sorts, chosen)
  const reversed = sortReversed(chosen) && on?.key === sortKeyOf(chosen)
  return (
    <div className="job-table-head" role="group" aria-label="Sort by a column">
      {TABLE_COLUMNS.map(([label, key]) => {
        const sort = sorts.find((x) => x.key === key)
        if (!sort) return <span key={label}>{label}</span>
        const pressed = on?.key === key
        return (
          <button
            key={label}
            type="button"
            aria-pressed={pressed}
            data-way={pressed ? (reversed ? 'reversed' : 'forward') : undefined}
            title={pressed ? `Sorted ${reversed ? `the other way from ${sort.label.toLowerCase()}` : sort.label.toLowerCase()}. Press to turn it round.` : `Sort: ${sort.label.toLowerCase()}`}
            onClick={() => onSort(pressed && !reversed ? `${key}${REVERSED}` : key)}
          >
            {label}
            {pressed && <span className="sr-only">{reversed ? ', the other way round' : `, ${sort.label.toLowerCase()}`}</span>}
          </button>
        )
      })}
    </div>
  )
}

/** A job in the next fortnight with neither is worth a prompt; on every other row the empty line is noise (audit of 16 October, finding 8). */
const PROMPT_DAYS = 14

const sameWord = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export function JobRow({ job, kit, view, current, table = false }: { job: JobView; kit: readonly KitLineView[] | undefined; view: View; current: boolean; table?: boolean }) {
  const crew = crewFill(job.calls)
  // A sale's kit would only be short if it went ahead, which its position (the quote's) doesn't say: the flag stays for it.
  const short = job.status !== 'confirmed' ? kitShort(kit) : undefined
  const today = useToday()
  const where = [job.client?.name, job.venue?.name].filter(Boolean).join(' · ')
  // An errand or a meeting never has a client to name, so it isn't prompted for one (review of 11 November 2026, finding 5).
  const soon = hasSteps(job) && !!job.span && job.span.end >= today && job.span.start <= addDays(today, PROMPT_DAYS)
  // The crew count once a row: when the position already says it ("Planning · 5 of 10 booked"), it isn't said again at the side.
  const steps = view.steps.of(job.id)
  const crewHint = steps?.steps.find((s) => s.key === 'crew')?.hint
  const crewSaid = hasSteps(job) && !!crewHint && !!steps?.stage?.hint?.includes(crewHint)
  const assignee = table && hasSteps(job) ? assigneeOf(steps) : undefined
  const kindWords = kindOf(job) !== 'gig' && !sameWord(KIND_LABELS[kindOf(job)], phaseNames(job.phases)) ? `${KIND_LABELS[kindOf(job)]} · ` : ''
  if (table)
    return (
      <a className="job-row in-table" href={`#jobs/${job.id}`} aria-current={current ? 'page' : undefined}>
        <span className="c-name">
          <b>{job.name}</b>
          {(kindWords || job.phases.length > 0) && <small>{`${kindWords}${phaseNames(job.phases)}`.replace(/ · $/, '')}</small>}
        </span>
        <span className="c-when">{job.span ? spanLabel(job.span) : <span className="muted">No dates yet</span>}</span>
        {/* An errand or a meeting never has a client to name, so its cells stay empty rather than saying "None" (finding 5). */}
        <span className="c-client">{job.client?.name ?? (hasSteps(job) && <span className="muted">None yet</span>)}</span>
        <span className="c-venue">{job.venue?.name ?? (hasSteps(job) && <span className="muted">None yet</span>)}</span>
        <span className="c-where">
          {hasSteps(job) && job.status === 'confirmed' && !job.pending ? <JobPosition job={job} view={view} /> : <JobStatusPill status={job.status} pending={job.pending} />}
          {short && <small className={`flag ${short}`}>Kit short</small>}
          <ClaudeMark view={view} of="jobs" id={job.id} />
        </span>
        {/* Who has the stage the job is in, as its Board card says (ADR 0144); nothing for a job with nothing to hand anyone. */}
        <span className="c-assignee">{assignee === undefined ? null : assignee ? assignee : <span className="muted">Nobody yet</span>}</span>
        <span className="c-crew">
          {crew.needed > 0 ? (
            <>
              {crew.booked} of {crew.needed}
              {crew.toConfirm > 0 && <small>{crew.toConfirm} to confirm</small>}
            </>
          ) : (
            <span className="muted">None asked</span>
          )}
        </span>
      </a>
    )
  return (
    <a className="job-row" href={`#jobs/${job.id}`} aria-current={current ? 'page' : undefined}>
      <div>
        <b>{job.name}</b>
        {(where || soon) && <p>{where || 'No client or venue yet'}</p>}
        <p>
          {/* The kind once: a meeting whose one phase is called Meeting doesn't say it twice (audit, 20 October 2026, finding 77a). */}
          {kindOf(job) !== 'gig' && !sameWord(KIND_LABELS[kindOf(job)], phaseNames(job.phases)) && `${KIND_LABELS[kindOf(job)]} · `}
          {job.span ? spanLabel(job.span) : 'No dates yet'}
          {job.phases.length > 0 && ` · ${phaseNames(job.phases)}`}
        </p>
        {/* Where the job stands, under its dates (ADR 0104; Move 7 of the sweep of 6 November 2026): the one position part, the
            same as the job's head, Home and the Board say it, which carries a kit shortfall in its words and its tone. */}
        {/* An errand or a meeting already says its kind and day on the line above. */}
        {hasSteps(job) && <JobPosition job={job} view={view} />}
      </div>
      <div className="side">
        {/* The pill for a sale or a stopped job; once confirmed, the position says where it stands, so Confirmed isn't the biggest word. */}
        {(job.status !== 'confirmed' || job.pending || !hasSteps(job)) && <JobStatusPill status={job.status} pending={job.pending} />}
        {crew.needed > 0 && !crewSaid && (
          <small>
            {/* Booked, as the sheet, the link and Calls say it, so this line's Confirmed is only ever the job's (UX sweep, 6 November 2026, move 4). */}
            Crew {crew.booked} of {crew.needed} booked
            {crew.toConfirm > 0 && `, ${crew.toConfirm} to confirm`}
          </small>
        )}
        {short && <small className={`flag ${short}`}>Kit short</small>}
        <ClaudeMark view={view} of="jobs" id={job.id} />
      </div>
    </a>
  )
}

interface PhaseDraft {
  key: string
  name: string
  start: string
  end: string
}

/**
 * What each kind asks for once it's picked (Colly, 12 November 2026: "ask the kind question first, and then the questions
 * afterwards should change"). The name's example, what the day or days are called, and what Add says.
 */
const KIND_FORM: Record<ProjectKind, { about: string; example: string; add: string }> = {
  gig: { about: 'Crew and kit at a venue, over a day or more', example: 'e.g. Nissan launch', add: 'Add gig' },
  hire: { about: 'Kit delivered to a client or collected, no crew', example: 'e.g. Murt LX hire', add: 'Add dry hire' },
  errand: { about: 'A van run, a collection or a drop-off', example: 'e.g. Collect from Screwfix', add: 'Add errand' },
  meeting: { about: 'A site visit, a recce or a meeting', example: 'e.g. Ryder Cup site visit', add: 'Add meeting' },
}

/**
 * Something new for the jobs (Colly, 12 November 2026): what kind it is first, then only what that kind needs.
 *
 * - A gig: its name, client and venue, where the sale stands, and its phases with their days, as every job was asked before.
 * - A dry hire: its name, the client, where it stands, delivered or collected, and its first and last days with their
 *   times: one Hire phase (ADR 0183).
 * - An errand: what it is, the day, where to, and a note for whoever goes. It's going ahead, so it's added confirmed.
 * - A meeting: what it is, the day, who with and where, and a note. Added confirmed, as an errand is.
 *
 * Clients and venues not yet known are added as typed. What's typed is kept when the kind is changed, so a slip costs nothing.
 */
/** The name the New job form keeps its unsaved typing under (typed.ts). */
const NEW_JOB_FORM = 'job:new'

function NewJob({ view }: { view: View }) {
  const { clients, venues } = view.jobs
  const today = useToday()
  const kindId = useId()
  const first = (): PhaseDraft => ({ key: newId(), name: 'Show', start: today, end: today })
  const blank = () => ({ name: '', client: '', venue: '', status: 'enquiry' as ProjectStatus, kind: 'gig' as ProjectKind, notes: '', start: today, end: today })
  // What's typed is kept on the device until the job is added (ADR 0380): a name, a client, a venue or a note is worth
  // keeping, a form only looked at isn't. `handover` is a dry hire's delivery or collection, its times and where it goes (ADR 0183).
  const {
    typed: { f, phases, handover },
    setTyped,
    back,
    letGo,
  } = useTyped(
    NEW_JOB_FORM,
    () => ({ f: blank(), phases: [first()], handover: hireDraftOf(undefined) }),
    ({ f }) => ![f.name, f.client, f.venue, f.notes].some((words) => words.trim())
  )
  type Boxes = ReturnType<typeof blank>
  const setF = (next: Boxes | ((now: Boxes) => Boxes)) => setTyped((all) => ({ ...all, f: typeof next === 'function' ? next(all.f) : next }))
  const setPhases = (next: PhaseDraft[] | ((now: PhaseDraft[]) => PhaseDraft[])) => setTyped((all) => ({ ...all, phases: typeof next === 'function' ? next(all.phases) : next }))
  const setHandover = (next: HireDraft | ((now: HireDraft) => HireDraft)) => setTyped((all) => ({ ...all, handover: typeof next === 'function' ? next(all.handover) : next }))
  const { run, error } = useAct()
  const form = KIND_FORM[f.kind]
  // A gig and a dry hire are sold; an errand or a meeting is just done, so it has no status to ask about.
  const sold = f.kind === 'gig' || f.kind === 'hire'
  const setPhase = (key: string, changes: Partial<PhaseDraft>) =>
    setPhases(
      phases.map((p) => {
        if (p.key !== key) return p
        const next = { ...p, ...changes }
        if (next.end < next.start) next.end = next.start
        return next
      })
    )
  const setDays = (changes: Partial<{ start: string; end: string }>) =>
    setF((now) => {
      const next = { ...now, ...changes }
      if (next.end < next.start) next.end = next.start
      return next
    })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!f.name.trim()) return
    const id = newId()
    const was = f
    const wasPhases = phases
    // The days it's on: a gig's phases as typed; a dry hire's one Hire from going out to coming back; an errand's or a meeting's one day.
    const days =
      f.kind === 'gig'
        ? phases.filter((p) => p.name.trim()).map((p) => ({ name: p.name.trim(), start: p.start, end: p.end }))
        : [{ name: KIND_PHASE[f.kind], start: f.start, end: f.kind === 'hire' ? f.end : f.start }]
    // A refusal brings what was typed back, unless the next thing has been typed since.
    const cleared = { ...blank(), kind: f.kind }
    const clearedPhases = [first()]
    setF(cleared)
    setPhases(clearedPhases)
    void run(async () => {
      const clientId = f.kind === 'errand' ? null : await clientNamed(f.client, clients)
      const venueId = f.kind === 'hire' ? null : await venueNamed(f.venue, venues)
      const hire = was.kind === 'hire' ? hireTermsOf(await placedOnMap(handover)) : undefined
      await client.mutate('project.create', {
        ...(hire ? { hire } : {}),
        id,
        name: f.name.trim(),
        clientId,
        venueId,
        status: sold ? f.status : 'confirmed',
        kind: f.kind,
        notes: sold ? '' : f.notes.trim(),
      })
      for (const d of days) await client.mutate('phase.add', { id: newId(), projectId: id, name: d.name, start: d.start, end: d.end, venueId: null, notes: '' })
    }).then((ok) => {
      if (ok) location.hash = `#jobs/${id}`
      else {
        setF((now) => (now === cleared ? was : now))
        setPhases((now) => (now === clearedPhases ? wasPhases : now))
      }
    })
  }

  return (
    <form className="grid-form new-job" onSubmit={submit} aria-label={`New ${KIND_LABELS[f.kind].toLowerCase()}`}>
      <LeftTyped back={back} onStartAgain={() => letGo()} />
      {/* The kind first: everything under it is asked for that kind (Colly, 12 November 2026). */}
      <fieldset className="choices new-job-kind wide">
        <legend>What is it?</legend>
        {PROJECT_KINDS.map((k) => (
          <label className="signal" key={k}>
            <input
              type="radio"
              name={`${kindId}-kind`}
              value={k}
              checked={f.kind === k}
              onChange={() => setF((now) => ({ ...now, kind: k }))}
              aria-labelledby={`${kindId}-${k}-name`}
              aria-describedby={`${kindId}-${k}-about`}
            />
            <span>
              <b id={`${kindId}-${k}-name`}>{KIND_LABELS[k]}</b> <span id={`${kindId}-${k}-about`}>{KIND_FORM[k].about}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <label className="wide">
        Name <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={form.example} required maxLength={200} />
      </label>
      {f.kind !== 'errand' && (
        <>
          <ClientField jobs={view.jobs} optional label={f.kind === 'meeting' ? 'Who with' : 'Client'} value={f.client} onChange={(c) => setF((now) => ({ ...now, client: c }))} />
          <NewOrNear value={f.client} names={clients} what="client" onPick={(n) => setF({ ...f, client: n })} />
        </>
      )}
      {f.kind !== 'hire' && (
        <>
          <VenueField jobs={view.jobs} optional label={f.kind === 'errand' ? 'Where to' : f.kind === 'meeting' ? 'Where' : 'Venue'} value={f.venue} onChange={(v) => setF((now) => ({ ...now, venue: v }))} />
          <NewOrNear value={f.venue} names={venues} what="venue" onPick={(n) => setF({ ...f, venue: n })} />
        </>
      )}
      {sold && (
        <>
          <label className="wide">
            Status
            <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as ProjectStatus })}>
              {PROJECT_STATUSES.filter((s) => !STOPPED.includes(s)).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          {f.status === 'confirmed' && <p className="hint wide">A confirmed job goes on the jobs calendar and holds its kit.</p>}
        </>
      )}
      {f.kind === 'gig' && (
        <fieldset className="wide phase-rows">
          <legend>Phases</legend>
          {phases.map((p, i) => (
            <div className="phase-row" key={p.key}>
              <input list="phase-names" value={p.name} onChange={(e) => setPhase(p.key, { name: e.target.value })} aria-label={`Phase ${i + 1}`} placeholder="Build, Show…" />
              <input type="date" value={p.start} onChange={(e) => setPhase(p.key, { start: e.target.value })} aria-label={`Phase ${i + 1} from`} />
              <input type="date" value={p.end} min={p.start} onChange={(e) => setPhase(p.key, { end: e.target.value })} aria-label={`Phase ${i + 1} to`} />
              <button type="button" className="link quiet" onClick={() => setPhases(phases.filter((x) => x.key !== p.key))} aria-label={`Remove phase ${i + 1}`}>
                Remove
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => {
              const last = phases.at(-1)
              setPhases([...phases, { key: newId(), name: '', start: last?.end ?? today, end: last?.end ?? today }])
            }}
          >
            Add a phase
          </button>
        </fieldset>
      )}
      {f.kind === 'hire' && <HireFields value={handover} onChange={setHandover} days={{ start: f.start, end: f.end, set: setDays }} />}
      {!sold && (
        <>
          <label className="wide">
            Day
            <input type="date" value={f.start} onChange={(e) => setDays({ start: e.target.value, end: e.target.value })} required />
          </label>
          <label className="wide">
            {f.kind === 'errand' ? 'Notes for whoever goes' : 'Notes'} <span className="optional">(optional)</span>
            <textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={2} maxLength={4000} placeholder={f.kind === 'errand' ? 'What to bring back, who to ask for' : 'Who is going, what to bring'} />
          </label>
          <p className="hint wide">It's going ahead, so it goes on the jobs calendar as soon as it's added.</p>
        </>
      )}
      <Refusal error={error} className="wide" />
      <button type="submit" className="primary wide">
        {form.add}
      </button>
      <datalist id="phase-names">
        {PHASE_NAMES.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
    </form>
  )
}

/** A client in the list: opens their own page, with their documents and their jobs (ADR 0032). */
function ClientRow({ view, c, jobs, docs }: { view: View; c: ClientView; jobs: number; docs: number }) {
  return (
    <a className="job-row" href={`#jobs/clients/${encodeURIComponent(c.id)}`}>
      <div>
        <b>{c.name}</b>
        <p>
          {jobs} job{jobs === 1 ? '' : 's'}
          {docs > 0 && ` · ${docs} document${docs === 1 ? '' : 's'}`}
          {c.contacts.length > 0 && ` · ${c.contacts.map((x) => x.name).join(', ')}`}
        </p>
      </div>
      <div className="side">
        <Pending pending={c.pending} />
        <ClaudeMark view={view} of="clients" id={c.id} />
      </div>
    </a>
  )
}

/** A venue in the list: opens its own page, with its documents and its jobs (ADR 0032). */
function VenueRow({ view, v, jobs, docs }: { view: View; v: VenueView; jobs: number; docs: number }) {
  return (
    <a className="job-row" href={`#jobs/venues/${encodeURIComponent(v.id)}`}>
      <div>
        <b>{v.name}</b>
        <p>
          {jobs} job{jobs === 1 ? '' : 's'}
          {docs > 0 && ` · ${docs} document${docs === 1 ? '' : 's'}`}
          {v.address && ` · ${v.address.split('\n')[0]}`}
          {!v.pin && ' · not on the map yet'}
        </p>
      </div>
      <div className="side">
        <Pending pending={v.pending} />
        <ClaudeMark view={view} of="venues" id={v.id} />
      </div>
    </a>
  )
}
