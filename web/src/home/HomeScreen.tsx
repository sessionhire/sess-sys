import { bouncedEmail, hireHandover, canApproveLeave, hasSteps, crewByDay, kindOf, crewFill, departmentOf, jobsByMonth, jobsByWeek, monthPages, kitByDay, kitOf, moneyByMonth, myWeeks, dayLabel, daysLabel, eachDay, firstName, leaveDaysLabel, money, moneyMonth, narrower, plural, spanLabel, standing, STANDING_HEADINGS, listHeading, STATUS_LABELS, type Department, type JobView, type PersonView, type StandingKey, type View,
  minutesWords,
} from '@sh/shared'
import { lookAgain, moreSince, sinceLabel, stillInBack, type Looks } from '@sh/shared'
import { drivesOf, type Drive } from '@sh/shared'
import { DriveRows } from '../crew/DriveRows.tsx'
import { callTimeOn, glanceParts, HOLDING, OFFER_WORDS, nextBooking, OPEN, soonestFirst, type CallView, type OfferView, type ProjectStatus } from '@sh/shared'
import { Fragment, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { usePrinting } from '../printing.ts'
import { asBooking, BookingRow, stoppedBookings } from '../crew/BookingRow.tsx'
import { useMe } from '../crew/Leave.tsx'
import { linkFor } from '../crew/Messages.tsx'
import { useHoldTheDay } from '../crew/reach.tsx'
import { Empty } from '../Empty.tsx'
import { Top, useHash } from '../jobs/common.tsx'
import { ViewChoice } from '../Views.tsx'
import { BelowZero, MoneyFacts } from '../jobs/Money.tsx'
import { useToday, useView } from '../view.ts'
import { addDays, companyTiles, departmentsIn, jobsOn, SOON, TILES_FOR, tiles, weekAhead, type FirstGroup, type HomeFor, type Tile } from './standing.ts'
import { JobPosition } from '../jobs/JobPosition.tsx'
import { kitShort } from '../jobs/Kit.tsx'
import { Heading } from '../Icon.tsx'
import { Avatar, photoOf } from '../Picture.tsx'
import { arrive } from '../arrival.ts'
import { useAccess } from '../role.ts'
import { Chart, type Series } from './Chart.tsx'
import { Copying, STILL_ARRIVING, useCopying } from './copying.ts'
import { PlanWorkScreen } from './PlanWork.tsx'
import { HomeViews, PLAN_HREF, TODO_HREF, TodoScreen, useTodoRows } from './TodoScreen.tsx'
import { LongOverdue, splitStillOut, StillOutRow } from '../stock/StillOut.tsx'
import { thisDevice } from '../thisDevice.ts'

/**
 * Home (ADR 0033): how things stand, for whoever is looking. One screen,
 * shown for the whole company, a department, the warehouse, or me: the
 * personas in docs/personas.md. The view starts from who this person is
 * (their department, from their profile), which they can change, and the
 * phone remembers the choice, as a warehouse phone stays on the warehouse.
 * A count that's nothing isn't shown, so the few that are stand out
 * (healthy is quiet); each opens the screen that sorts it out.
 */

const KEY = 'sh.home'
export interface Saved {
  for: HomeFor
  department?: string
}

function load(): Saved | undefined {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null
    if (s && ['company', 'department', 'warehouse', 'me'].includes(s.for)) return s
  } catch {
    // Nothing saved, or storage is blocked: start from who they are.
  }
  return undefined
}

export function saveHomeFor(s: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // Private browsing can refuse storage; the choice lasts this visit.
  }
}

const FOR: readonly [HomeFor, string][] = [
  ['company', 'Company'],
  ['department', 'Department'],
  ['warehouse', 'Warehouse'],
  ['me', 'Me'],
]

export function HomeScreen() {
  const view = useView()
  // Home's other page, the shared to-do list (ADR 0286), along its row of views.
  const hash = useHash()
  // Its third, for whoever shares the work out (ADR 0289): the week, people by days.
  if (hash === PLAN_HREF || hash.startsWith(`${PLAN_HREF}/`)) return <PlanWorkScreen view={view} />
  return hash === TODO_HREF ? <TodoScreen view={view} /> : <HomeOverview view={view} />
}

function HomeOverview({ view }: { view: View }) {
  const today = useToday()
  const { me, pick } = useMe(view)
  const departments = departmentsIn(view.crew.people)
  const [saved, setSaved] = useState(load)
  // Nothing chosen yet: a role without crew (staff crew, a freelancer) starts on Me, their own work (audit, 20 October 2026,
  // finding 34); a head of department on their own; everyone else on the company.
  const mayCrew = useAccess().can('crew')
  // The head of the warehouse lands on the Warehouse view, which is their department's work (Move 10 of the sweep of 6 November 2026).
  // Staff crew and a freelancer signed in have one Home, their own (audit of 3 December 2026, U8): the Company, Department and
  // Warehouse views are the office's and the heads' work read-only, so the switcher isn't drawn for them, whatever was saved before.
  // The warehouse's own role (ADR 0351) has two: the Warehouse view, which is its work and where it starts, and Me.
  const warehouse = useAccess().role === 'warehouse'
  const shownFor: HomeFor = warehouse
    ? saved?.for === 'me' ? 'me' : 'warehouse'
    : !mayCrew ? 'me' : (saved?.for ?? (me?.department ? (/^warehouse$/i.test(me.department.trim()) ? 'warehouse' : 'department') : 'company'))
  const department = saved?.department ?? me?.department ?? departments[0]
  const choose = (next: Saved) => {
    saveHomeFor(next)
    setSaved(next)
  }

  return (
    <Copying.Provider value={view.copying !== false}>
      <div className="app home">
        {/* Today's date top right, so Home is the page's one title (Colly, 12 October 2026). The greeting is the line under it, and who it's
            shown for is the page's views, under the same Views heading and in the same row as every area's (Colly, 10 November 2026). */}
        <Top
          view={view}
          title="Home"
          root
          aside={<span className="top-date">{dayLabel(today)}</span>}
          views={
            <>
              <HomeViews view={view} current="overview" />
              {(mayCrew || warehouse) && (
                <ViewChoice label="Show for" choices={warehouse ? FOR.filter(([f]) => f === 'warehouse' || f === 'me') : FOR} current={shownFor} onChoose={(f) => choose({ for: f, department })} />
              )}
            </>
          }
        />
        {/* Under the views, not the title: Home's three views keep their title and Views row in one place, so moving between them
            doesn't shift the screen (Colly, 13 December 2026). */}
        {me && <p className="home-under">Hello, {firstName(me)}</p>}

        {/* An offer waiting on whoever is looking, on top of whichever view (audit of 12 November 2026, finding 17); Me lists them under
            Your bookings. Then the job steps given to them (ADR 0073): their to-do list, on top of whichever view. */}
        {me && shownFor !== 'me' && <MyOffers view={view} today={today} me={me} />}
        {/* A quote's email that bounced (ADR 0172), on top of every view for those who see money, until it's sent again. */}
        <BouncedQuotes view={view} />
        {me && <MySteps view={view} me={me} all={shownFor === 'me'} />}
        {shownFor === 'company' && <ForCompany view={view} today={today} me={me} />}
        {shownFor === 'department' && (
          <ForDepartment view={view} today={today} me={me} departments={departments} department={department} onDepartment={(d) => choose({ for: 'department', department: d })} />
        )}
        {shownFor === 'warehouse' && <ForWarehouse view={view} today={today} me={me} />}
        {shownFor === 'me' && <ForMe view={view} today={today} me={me} onPick={pick} />}
      </div>
    </Copying.Provider>
  )
}

/**
 * The counts that aren't nothing, as tiles; a word when all are. Grouped, what
 * stops the next fortnight's work comes first and the housekeeping after,
 * smaller (audit, 20 October 2026, finding 33); for the office, what's
 * waiting on them comes first (Move 10 of the sweep of 6 November 2026).
 */
function Tiles({
  all,
  keys,
  first = SOON,
  title = 'Needs attention',
  clear,
  department,
  grouped = true,
  folded = false,
  scope,
}: {
  all: Partial<Record<StandingKey, Tile>>
  keys: readonly StandingKey[]
  /** The group drawn first and full size, in the order of `keys`; the rest are the housekeeping. */
  first?: FirstGroup
  title?: string
  clear: string
  /** The department counted for; none for the company's or the warehouse's counts, whose lists then open on everyone's. */
  department?: string
  grouped?: boolean
  /** Housekeeping starts folded on this phone until it's opened (a director's Company view); open otherwise. */
  folded?: boolean
  /** Which counts these are, for the last look on this phone: the view, and its department. */
  scope: string
}) {
  const shown = keys.map((k) => all[k]).filter((t): t is Tile => !!t && t.count > 0)
  const copying = useCopying()
  const since = useLastLook(scope, shown, !copying)
  // Counts this role can't act on aren't offered (ADR 0034), so all clear is only this person's to say, not the company's (audit, 5 November 2026, finding 46).
  const withheld = keys.some((k) => !all[k])
  const soon = grouped ? shown.filter((t) => first.keys.has(t.key)) : shown
  const rest = grouped ? shown.filter((t) => !first.keys.has(t.key)) : []
  const list = (tiles: Tile[], className = 'tiles') => (
    <ul className={className}>
      {tiles.map((t) => (
        <li key={t.key}>
          <a className={`tile${t.tone ? ` ${t.tone}` : ''}`} href={t.href} onClick={() => arrive({ hash: t.href, part: t.part, department: department ?? '', filters: t.filters })}>
            <b>{t.count.toLocaleString('en-IE')}</b>
            <span>{t.label}</span>
            {/* The stat tile's delta, from the last look on this phone (Move 10 of the sweep of 6 November 2026); nothing when nothing rose. */}
            {since && since.more(t) > 0 && (
              <small className="delta">
                {since.more(t).toLocaleString('en-IE')} more {since.label}
              </small>
            )}
          </a>
        </li>
      ))}
    </ul>
  )
  return (
    <section className="card standing">
      <h2>{title}</h2>
      {copying ? (
        <p className="all-clear">{STILL_ARRIVING}</p>
      ) : shown.length === 0 ? (
        <p className="all-clear">{withheld ? 'Nothing here for you to sort out.' : clear}</p>
      ) : !grouped ? (
        list(shown)
      ) : (
        <>
          <p className="hint">
            {first.hint}
            {since?.any && ` "More since" counts from your last look at Home on ${thisDevice()}.`}
          </p>
          {soon.length > 0 && (
            <>
              <h3 className="group">{first.heading}</h3>
              {list(soon)}
            </>
          )}
          {rest.length > 0 && <Housekeeping tiles={rest} folded={folded} list={list} />}
        </>
      )}
    </section>
  )
}

const FOLD_KEY = 'sh.home.housekeeping'

/**
 * The housekeeping under the first group, as a fold (Move 10 of the sweep of 6 November 2026; Colly's question 5): closed
 * for a director, whose Home is the week and the money, and open for everyone else; opened or closed, this phone keeps it.
 */
function Housekeeping({ tiles, folded, list }: { tiles: Tile[]; folded: boolean; list: (tiles: Tile[], className?: string) => ReactNode }) {
  const [open, setOpen] = useState(() => {
    try {
      const kept = localStorage.getItem(FOLD_KEY)
      if (kept === 'open' || kept === 'closed') return kept === 'open'
    } catch {
      // Storage blocked: the role's default.
    }
    return !folded
  })
  return (
    <details
      className="housekeeping-fold"
      open={open}
      onToggle={(e) => {
        const now = e.currentTarget.open
        if (now === open) return
        setOpen(now)
        try {
          localStorage.setItem(FOLD_KEY, now ? 'open' : 'closed')
        } catch {
          // Private browsing: it lasts this visit.
        }
      }}
    >
      <summary>
        <h3 className="group">Housekeeping ({tiles.length})</h3>
      </summary>
      {list(tiles, 'tiles housekeeping')}
    </details>
  )
}

const LOOK_KEY = 'sh.home.looks'

/**
 * The last look at these counts on this phone (shared/src/last-look.ts): held a day at a time, so a count says how many
 * more there are since an earlier day's look. Kept once the copy has arrived, never from part of one.
 */
function useLastLook(scope: string, shown: readonly Tile[], ready: boolean): { more: (t: Tile) => number; label: string; any: boolean } | undefined {
  const today = useToday()
  const counts = Object.fromEntries(shown.map((t) => [t.key, t.count]))
  const said = JSON.stringify(counts)
  const stored = useMemo(() => {
    try {
      return (JSON.parse(localStorage.getItem(LOOK_KEY) ?? '{}') as Record<string, Looks>)[scope]
    } catch {
      return undefined
    }
  }, [scope])
  const { base, next } = lookAgain(stored, today, counts)
  useEffect(() => {
    if (!ready) return
    try {
      const all = JSON.parse(localStorage.getItem(LOOK_KEY) ?? '{}') as Record<string, Looks>
      all[scope] = next
      localStorage.setItem(LOOK_KEY, JSON.stringify(all))
    } catch {
      // Storage blocked: no "more since" on this phone.
    }
    // `next` is made from `said`, `today` and what was stored when this scope was opened.
  }, [scope, today, said, ready])
  if (!ready || !base) return undefined
  const more = (t: Tile) => moreSince(base, t.key, t.count)
  return { more, label: sinceLabel(base.day, today), any: shown.some((t) => more(t) > 0) }
}

/** What's on today, a line a job with its crew (audit finding 22); the next one when nothing is. */
function Today({ view, today }: { view: View; today: string }) {
  const seesMoney = useAccess().can('money')
  const on = jobsOn(view, today)
  const ahead = on.length === 0 ? weekAhead(view, today) : undefined
  const next = ahead && [...ahead.work, ...ahead.errands].sort((a, b) => a.span!.start.localeCompare(b.span!.start))[0]
  const copying = useCopying()
  const finished = justFinished(view, today, seesMoney)
  return (
    <section className="card">
      <Heading icon="time">Today{on.length > 0 && !copying ? ` (${on.length})` : ''}</Heading>
      {/* Part of a copy is no answer at all, so nothing here is said as if it were (audit, 5 November 2026, finding 45). */}
      {copying ? (
        <p className="empty">{STILL_ARRIVING}</p>
      ) : on.length === 0 ? (
        <p className="empty">Nothing on today.{next?.span && ` Next: ${next.name}, ${dayLabel(next.span.start)}.`}</p>
      ) : (
        <ul className="job-list">
          {on.map((j) => (
            <li key={j.id}>
              <JobLine job={j} view={view} />
            </li>
          ))}
        </ul>
      )}
      {/* A job whose dates passed is still someone's until its Back is done (Move 10 of the sweep of 6 November 2026). */}
      {!copying && finished.length > 0 && (
        <>
          <h3 className="group">Just finished ({finished.length})</h3>
          <ul className="job-list">
            {finished.map((j) => (
              <li key={j.id}>
                <JobLine job={j} view={view} unbilled={seesMoney && view.money.billing(j, today).state === 'due'} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

/** Jobs over in the last fortnight that are still in Back with work open on them, or still not billed for whoever reads money, the latest first. */
function justFinished(view: View, today: string, seesMoney: boolean): JobView[] {
  const from = addDays(today, -14)
  // A job with no kit and no crew now has nothing left to tick once it's over (audit of 22 December 2026, finding 17), and
  // would leave here the day after it ended: whoever reads money keeps it while it still isn't billed.
  const owed = (j: JobView) => seesMoney && !view.steps.of(j.id)?.stopped && view.money.billing(j, today).state === 'due'
  return view.jobs.jobs
    .filter((j) => j.span && j.span.end < today && j.span.end >= from && (stillInBack(view.steps.of(j.id)) || owed(j)))
    .sort((a, b) => b.span!.end.localeCompare(a.span!.end) || a.name.localeCompare(b.name))
}

/**
 * A job in one line: its name, then (in the week ahead) its first day, a quote not yet confirmed, its crew and kit short, as the
 * jobs list says them, and, once it's over, that it isn't billed (ADR 0306), for whoever reads money.
 */
function JobLine({ job, view, from, unbilled }: { job: JobView; view: View; from?: boolean; unbilled?: boolean }) {
  const crew = crewFill(job.calls)
  // A sale's kit would only be short if it went ahead, which its position (the quote's) doesn't say: the flag stays for it.
  const short = job.status !== 'confirmed' ? kitShort(view.kit.byJob.get(job.id)) : undefined
  return (
    <a className="job-row today-row" href={`#jobs/${job.id}`}>
      <b>{job.name}</b>
      <span className="side">
        {from && job.span && <small>{dayLabel(job.span.start)}</small>}
        {/* The job's position, compact, as the Jobs list, the Board and its head say it (Move 7 of the sweep of 6 November 2026):
            its tone carries a crew or kit shortfall, and its title the whole line. */}
        {/* An errand's or a meeting's position is its day, which the week ahead has just said. */}
        {(hasSteps(job) || !from) && <JobPosition job={job} view={view} compact />}
        {job.status !== 'confirmed' && <small>{STATUS_LABELS[job.status]}</small>}
        {crew.needed > 0 && (
          <small>
            Crew {crew.booked} of {crew.needed}
          </small>
        )}
        {short && <small className={`flag ${short}`}>Kit short</small>}
        {unbilled && <small>Not billed yet</small>}
      </span>
    </a>
  )
}

/**
 * The gigs and hires starting in the next seven days, a line a job as Today
 * has (audit, 20 October 2026, finding 32), counted in the heading as
 * listed; the errands and meetings behind one line that opens them.
 */
function WeekAhead({ view, today }: { view: View; today: string }) {
  const { work, errands } = weekAhead(view, today)
  const copying = useCopying()
  const rows = (jobs: JobView[]) => (
    <ul className="job-list">
      {jobs.map((j) => (
        <li key={j.id}>
          <JobLine job={j} view={view} from />
        </li>
      ))}
    </ul>
  )
  return (
    <section className="card week-ahead">
      <Heading icon="calendar">The week ahead{work.length > 0 && !copying ? ` (${work.length})` : ''}</Heading>
      {copying ? (
        <p className="empty">{STILL_ARRIVING}</p>
      ) : work.length === 0 && errands.length === 0 ? (
        <Empty>Nothing starts in the next seven days.</Empty>
      ) : (
        <>
          {work.length > 0 ? rows(work) : <p className="empty">No gigs or hires start in the next seven days.</p>}
          {errands.length > 0 && (
            <details className="phase-details errands">
              <summary>{errandsLine(errands, work.length > 0)}</summary>
              {rows(errands)}
            </details>
          )}
        </>
      )}
    </section>
  )
}

/** "and 2 errands and 1 meeting": what's folded, by kind. */
function errandsLine(jobs: readonly JobView[], after: boolean): string {
  const meetings = jobs.filter((j) => kindOf(j) === 'meeting').length
  const errands = jobs.length - meetings
  const said = [errands > 0 && plural(errands, 'errand'), meetings > 0 && plural(meetings, 'meeting')].filter(Boolean).join(' and ')
  return after ? `and ${said}` : said.charAt(0).toUpperCase() + said.slice(1)
}

/** Two columns from 1100px: the width at which, beside the sidebar, a card's chart and its rows still read at half the page. */
const twoAcross = typeof matchMedia === 'function' ? matchMedia('(min-width: 1100px)') : undefined
function useTwoAcross(): boolean {
  const is = useSyncExternalStore(
    (onChange) => {
      twoAcross?.addEventListener('change', onChange)
      return () => twoAcross?.removeEventListener('change', onChange)
    },
    () => twoAcross?.matches ?? false,
  )
  // One column on paper (printing.ts).
  return usePrinting() ? false : is
}

/**
 * A view's cards on a desk (Colly, 15 December 2026: Home on a desk read as a phone's). On a phone and a tablet they read one
 * under another in the order given. From 1100px each goes in the column it's given and each column reads down on its own, as a
 * page's main and side do (Split.tsx), rather than the cards zigzagging in pairs as tall as the taller, which left a hole the
 * height of Needs attention beside Today. Under 1100px, beside the sidebar, half the page is too narrow for a chart, so it's one
 * column the page's width there, as it was. A card that draws nothing leaves its column shorter; nothing moves across.
 */
function Board({ cards }: { cards: readonly (readonly [key: string, column: 'left' | 'right', card: ReactNode])[] }) {
  const two = useTwoAcross()
  if (!two)
    return (
      <>
        {cards.map(([key, , card]) => (
          <Fragment key={key}>{card}</Fragment>
        ))}
      </>
    )
  const column = (side: 'left' | 'right') => cards.filter(([, c]) => c === side).map(([key, , card]) => <Fragment key={key}>{card}</Fragment>)
  return (
    <div className="home-board">
      <div className="home-column">{column('left')}</div>
      <div className="home-column">{column('right')}</div>
    </div>
  )
}

function ForCompany({ view, today, me }: { view: View; today: string; me: PersonView | undefined }) {
  const { can, role } = useAccess()
  // The same counts in the order of whoever is looking: the office's own work first for the office (Move 10 of the sweep of 6 November 2026).
  const { keys, first } = companyTiles(role)
  const confirmed = view.jobs.jobs.filter((j) => j.status === 'confirmed' && j.span && j.span.end >= today).length
  const pencilled = view.jobs.jobs.filter((j) => (j.status === 'enquiry' || j.status === 'quoted') && (!j.span || j.span.end >= today)).length
  const season = jobsByMonth(view.jobs.jobs, today)
  const all = tiles(view, today, me, can)
  // Something in the first group stopping work turns the week's line into a notice.
  const bad = keys.some((k) => first.keys.has(k) && (all[k]?.count ?? 0) > 0 && all[k]?.tone === 'bad')
  return (
    <>
      <SetUp view={view} />
      <Verdict view={view} today={today} bad={bad} />
      {/* What needs someone first, then what's on (audit finding 22). Housekeeping folds for a director (Move 10 of the sweep of 6 November 2026).
          On a desk what needs doing and how the jobs stand down the left, what's on and the money down the right. */}
      <Board
        cards={[
          [
            'tiles',
            'left',
            <Tiles
              all={all}
              keys={keys}
              first={first}
              folded={role === 'director'}
              scope="company"
              clear="Nothing waiting on anyone. Everything else is as it should be."
            />,
          ],
          ['today', 'right', <Today view={view} today={today} />],
          ['week', 'right', <WeekAhead view={view} today={today} />],
          // Money on the second screen for whoever sees it, not the fifth (Move 10 of the sweep of 6 November 2026).
          ['money', 'right', <MoneyCard view={view} today={today} />],
          [
            'jobs',
            'left',
            <Chart
              title="Jobs by week"
              icon="calendar"
              series={JOBS}
              columns={jobsByWeek(view.jobs.jobs, today)}
              empty="No gigs or hires in the next eight weeks."
            />,
          ],
          ['crew', 'right', <CrewChart view={view} today={today} />],
          [
            'season',
            'left',
            <Chart
              title="The season"
              icon="calendar"
              series={JOBS}
              columns={season}
              pages={monthPages(season)}
              pagesLabel="Which months"
              empty="No gigs or hires in the six months either side of this one."
              more={
                <p className="hint">
                  {plural(confirmed, 'confirmed job')} from today on, and {plural(pencilled, 'enquiry or quote', 'enquiries and quotes')} not yet decided.{' '}
                  <a href="#jobs">All jobs</a>
                </p>
              }
            />,
          ],
        ]}
      />
    </>
  )
}

/**
 * Whether the week is all right, in one line above the counts (Move 10 of the sweep of 6 November 2026; Colly's question
 * 13): the confirmed gigs and hires on in the next seven days and how many are short of crew or kit, and for whoever sees
 * money, this month's confirmed of quoted in Money's own figures. Quiet when nothing in the first group stops work, a
 * notice when something does; nothing while the copy is still arriving.
 */
function Verdict({ view, today, bad }: { view: View; today: string; bad: boolean }) {
  const sees = useAccess().can('money')
  if (useCopying()) return null
  const end = addDays(today, 6)
  const on = view.jobs.jobs.filter(
    (j) => j.status === 'confirmed' && (kindOf(j) === 'gig' || kindOf(j) === 'hire') && j.phases.some((p) => p.start <= end && p.end >= today)
  )
  const short = on.filter((j) => {
    const crew = crewFill(j.calls)
    return crew.booked < crew.needed || !!kitShort(view.kit.byJob.get(j.id))
  }).length
  const week =
    on.length === 0
      ? 'The next seven days: no confirmed gigs or hires on'
      : `The next seven days: ${plural(on.length, 'confirmed job')} on, ${short === 0 ? (on.length === 1 ? 'crewed and kitted' : 'all crewed and kitted') : `${short.toLocaleString('en-IE')} short of crew or kit`}`
  const m = view.money
  const month = sees && m.any ? m.months.find((x) => x.key === moneyMonth(today).key) : undefined
  const said = sees && m.any ? ` · ${money(month?.confirmed ?? 0)} confirmed of ${money(month?.quoted ?? 0)} quoted for ${moneyMonth(today).label}` : ''
  return (
    <p className={bad ? 'warn-line verdict' : 'hint verdict'}>
      {week}
      {said}
    </p>
  )
}

/**
 * A new company's first steps, in the order that matters, while it has no crew or no stock yet: office details first, so
 * freelancer links can ring the office, then the crew list, the stock list and the vans. Each goes once it's done, and the card
 * with them (audit, 5 November 2026, finding 100). Only for who can set them up, and never while the copy is still arriving.
 */
function SetUp({ view }: { view: View }) {
  const { can } = useAccess()
  const copying = useCopying()
  if (copying || !can('settings')) return null
  const people = view.crew.people.length > 0
  const stock = view.warehouse.models.length > 0
  if (people && stock) return null
  const steps = [
    !view.office.details && { href: '#admin/company/office', what: 'Office details', why: 'So freelancer links can ring the office' },
    !people && { href: '#crew/import', what: 'The crew list', why: 'From a spreadsheet, or one at a time under Crew' },
    !stock && { href: '#stock/import', what: 'The stock list', why: 'From Current RMS or a spreadsheet, or one at a time under Stock' },
    view.vehicles.vehicles.length === 0 && { href: '#stock/vehicles', what: 'The vans', why: 'So they can be booked on jobs with a driver' },
  ].filter((x) => !!x)
  return (
    <section className="card set-up" aria-labelledby="set-up-title">
      <Heading icon="company" id="set-up-title">
        To set up
      </Heading>
      <ul className="job-list">
        {steps.map((step) => (
          <li key={step.href}>
            <a className="job-row" href={step.href}>
              <div>
                <b>{step.what}</b>
                <p>{step.why}</p>
              </div>
              <div className="side" aria-hidden="true">
                ›
              </div>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** For the director and the office (ADR 0042): this month's quotes and who owes, a tap from Money. */
function MoneyCard({ view, today }: { view: View; today: string }) {
  const sees = useAccess().can('money')
  const m = view.money
  if (!sees || !m.any) return null
  return (
    <Chart
      title="Money"
      icon="document"
      series={MONEY}
      columns={moneyByMonth(m.months, today)}
      // The sentence's own money words, so a month's column and the sentence under it say the same sum (Move 3 of the sweep of 6 November 2026).
      format={money}
      empty="No quotes in the three months either side of this one."
      more={
        <>
          {/* Money's own list of the month, in its words, so Home and Money never frame it differently (Move 10 of the sweep of 6 November 2026). */}
          <MoneyFacts view={view} today={today} />
          <p className="hint">
            Before VAT, except what's accepted and unpaid. <a href="#jobs/money">Money</a>
          </p>
          <BelowZero jobs={m.jobs} />
        </>
      }
    />
  )
}

/** Each chart's parts, bottom up: settled first, then not yet, then short (ADR 0054). */
const JOBS: Series[] = [
  { name: 'confirmed', tone: 'settled' },
  { name: 'not yet decided', tone: 'pending' },
]
const CREW: Series[] = [
  { name: 'booked', tone: 'settled' },
  { name: 'waiting to confirm', tone: 'pending' },
  { name: 'still needed', tone: 'short' },
]
const KIT: Series[] = [
  { name: 'for confirmed jobs', tone: 'settled' },
  { name: 'pencilled in', tone: 'pending' },
]
const DAYS: Series[] = [
  { name: 'confirmed', tone: 'settled' },
  { name: 'waiting to confirm', tone: 'pending' },
]
const MONEY: Series[] = [
  { name: 'confirmed', tone: 'settled' },
  { name: 'still a quote', tone: 'pending' },
]

/** Crew on each of the next fourteen days, for everyone or one department's calls. */
function CrewChart({ view, today, department }: { view: View; today: string; department?: string }) {
  return (
    <Chart
      title={department ? `${department} crew, the next fortnight` : 'Crew, the next fortnight'}
      icon="people"
      series={CREW}
      columns={crewByDay(view.crew.calls, today, 14, department)}
      empty={department ? `No ${department} calls in the next fourteen days.` : 'No crew called in the next fourteen days.'}
      more={
        <a className="link chart-more" href="#crew">
          Calls
        </a>
      }
    />
  )
}

/** Items held for jobs on each of the next fourteen days, for all the kit or one department's. */
function KitChart({ view, today, department }: { view: View; today: string; department?: Department }) {
  return (
    <Chart
      title="Kit booked out, the next fortnight"
      icon="kit"
      series={KIT}
      columns={kitByDay(view.kit.lines, today, 14, department ? (l) => l.model?.department === department : undefined)}
      format={(n) => n.toLocaleString('en-IE')}
      empty="No kit held for jobs in the next fourteen days."
      more={
        <a className="link chart-more" href="#stock">
          Stock
        </a>
      }
    />
  )
}

function ForDepartment({
  view,
  today,
  me,
  departments,
  department,
  onDepartment,
}: {
  view: View
  today: string
  me: PersonView | undefined
  departments: string[]
  department: string | undefined
  onDepartment: (d: string) => void
}) {
  const { can } = useAccess()
  if (!department)
    return (
      <section className="card">
        <Empty>Nobody has a department yet. Set one on each person's card on the Crew tab, and each head of department can see just theirs here.</Empty>
      </section>
    )
  const by = narrower(department)
  const week = addDays(today, 6)
  // Who in the department is working this week, and who's away: what a head of department plans around.
  const working = view.crew.calls
    .filter((c) => c.status === 'open' && c.end >= today && c.start <= week)
    .flatMap((c) => c.offers.filter((o) => o.status === 'confirmed' && o.person && !o.person.archived && by.person(o.person) && o.days.some((d) => d >= today && d <= week)).map((o) => ({ c, o })))
    .sort((a, b) => a.o.days[0]!.localeCompare(b.o.days[0]!) || a.o.person!.name.localeCompare(b.o.person!.name))
  const people = new Map(view.crew.people.map((p) => [p.id, p]))
  // Calls are counted by their own department (ADR 0046): those with none aren't in the tile, so it says how many.
  const fortnight = addDays(today, 14)
  const noDepartment = view.crew.calls.filter((c) => c.status === 'open' && c.end >= today && c.start <= fortnight && c.openDays.some((d) => d >= today) && !departmentOf(c)?.trim()).length
  const away = view.crew.unavailability
    .filter((u) => u.end >= today && u.start <= week && by.person(people.get(u.personId)) && !people.get(u.personId)?.archived)
    .sort((a, b) => a.start.localeCompare(b.start))
  return (
    <>
      <label className="field home-department">
        Department
        <select value={department} onChange={(e) => onDepartment(e.target.value)}>
          {(departments.includes(department) ? departments : [department, ...departments]).map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </label>
      {/* On a desk the department's own counts and its people down the left, its crew and kit charts down the right. */}
      <Board
        cards={[
          [
            'tiles',
            'left',
            <>
              <Tiles
                all={tiles(view, today, me, can, department)}
                keys={TILES_FOR.department}
                department={department}
                scope={`department:${department}`}
                title={`Needs attention in ${department}`}
                clear={`Nothing waiting in ${department}.`}
              />
              <p className="hint">
                {noDepartment > 0 &&
                  `${plural(noDepartment, 'call')} still needing crew in the next fortnight ${noDepartment === 1 ? "has no department, so it isn't" : "have no department, so they aren't"} counted here: give ${noDepartment === 1 ? 'it' : 'them'} one on Crew. `}
                Kit still out after a job is the job's, not a department's: it's on Stock.
              </p>
            </>,
          ],
          ['crew', 'right', <CrewChart view={view} today={today} department={department} />],
          ['kit', 'right', kitOf(department) && <KitChart view={view} today={today} department={kitOf(department)} />],
          [
            'working',
            'left',
            <section className="card">
              <Heading icon="people">Working this week{working.length > 0 ? ` (${working.length})` : ''}</Heading>
              {working.length === 0 ? (
                <Empty>Nobody in {department} is booked in the next seven days.</Empty>
              ) : (
                <ul className="job-list">
                  {working.map(({ c, o }) => (
                    <li key={o.id}>
                      <a className="job-row working-row" href={c.projectId ? `#jobs/${c.projectId}` : '#crew'}>
                        <Avatar name={o.person!.name} src={photoOf(o.person)} />
                        <div>
                          <b>{o.person!.name}</b>
                          <p>
                            {c.role} · {c.project}
                            {c.phase && `, ${c.phase}`}
                          </p>
                        </div>
                        <div className="side">
                          <small>{daysLabel(o.days.filter((d) => d >= today && d <= week))}</small>
                        </div>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>,
          ],
          [
            'away',
            'left',
            away.length > 0 && (
              <section className="card">
                <Heading icon="leave">Away this week ({away.length})</Heading>
                <ul className="job-list">
                  {away.map((u) => (
                    <li key={u.id}>
                      <div className="job-row">
                        <Avatar name={people.get(u.personId)?.name ?? ''} src={photoOf(people.get(u.personId))} />
                        <div>
                          <b>{people.get(u.personId)?.name ?? 'Someone'}</b>
                          <p>{u.source === 'leave' ? 'Approved leave' : u.note || 'Away'}</p>
                        </div>
                        <div className="side">
                          <small>{daysLabel(eachDay(u.start, u.end))}</small>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ),
          ],
        ]}
      />
    </>
  )
}

/**
 * The warehouse's own tasks for today (ADR 0290): what the to-do list holds about the warehouse, tests and vehicles that is
 * late, wanted today or planned for today, whoever has it, so the bench sees the day in one place. The same rows as Home ›
 * To do, which has the rest.
 */
function WarehouseTasks({ view, today, me }: { view: View; today: string; me: PersonView | undefined }) {
  const { rows } = useTodoRows(view)
  const mine = rows.filter((r) => !r.done && (r.about === 'warehouse' || r.about === 'tests' || r.about === 'vans') && (r.band === 'late' || r.band === 'today'))
  if (mine.length === 0) return null
  const shown = mine.slice(0, 6)
  const minutes = mine.reduce((n, r) => n + r.minutes, 0)
  return (
    <section className="card" aria-labelledby="warehouse-tasks-title">
      <Heading icon="warehouse" id="warehouse-tasks-title">
        Warehouse tasks for today ({mine.length})
      </Heading>
      <ul className="job-list">
        {shown.map((r) => (
          <li key={r.id}>
            <a className="job-row" href={r.from === 'hand' ? TODO_HREF : r.href} onClick={() => r.from !== 'hand' && arrive({ hash: r.href, part: r.part, department: '' })}>
              <div>
                <b>{r.title}</b>
                <p>{[r.why, minutesWords(r.minutes), r.owner ? (r.owner.id === me?.id ? 'You have it' : `${firstName(r.owner)} has it`) : 'Nobody has it yet'].filter(Boolean).join(' · ')}</p>
              </div>
              <div className="side">{r.band === 'late' || r.stops ? <small className="flag bad">{r.stops ? 'Stops kit' : 'Late'}</small> : r.planOn === today && <small className="flag">Planned</small>}</div>
            </a>
          </li>
        ))}
      </ul>
      <p className="hint">
        About {minutesWords(minutes)} of work. {mine.length > shown.length && `${plural(mine.length - shown.length, 'more task')}. `}
        <a href={TODO_HREF}>Open the to-do list</a>
      </p>
    </section>
  )
}

function ForWarehouse({ view, today, me }: { view: View; today: string; me: PersonView | undefined }) {
  const { can } = useAccess()
  const tomorrow = addDays(today, 1)
  const out = view.moves.soon.filter((p) => p.job.span && p.job.span.start <= addDays(today, 7))
  const stillOut = standing(view, today)['still-out']
  const word = (start: string) => (start <= today ? 'Today · ' : start === tomorrow ? 'Tomorrow · ' : '')
  return (
    <>
      {/* On a desk the bench's work and what's wrong down the left, what goes out and how much down the right. */}
      <Board
        cards={[
          ['tasks', 'left', <WarehouseTasks view={view} today={today} me={me} />],
          [
            'going',
            'right',
            <section className="card">
              <Heading icon="van">Going out{out.length > 0 ? ` (${out.length})` : ''}</Heading>
              {out.length === 0 ? (
                <Empty>No confirmed job needs kit in the next seven days.</Empty>
              ) : (
                <ul className="job-list">
                  {out.map((p) => (
                    <li key={p.job.id}>
                      <a className="job-row" href={`#jobs/${p.job.id}/pick`}>
                        <div>
                          <b>{p.job.name}</b>
                          <p>
                            {word(p.job.span!.start)}
                            {spanLabel(p.job.span!)}
                            {/* A dry hire says who moves it and when (user flows of 24 November 2026, gap 2). */}
                            {hireHandover(p.job) && ` · ${hireHandover(p.job)!.out}`}
                          </p>
                        </div>
                        <div className="side">
                          <small className={`flag ${p.out >= p.need ? 'ok' : ''}`}>
                            {p.out} of {p.need} out
                          </small>
                        </div>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>,
          ],
          [
            'tiles',
            'left',
            <Tiles all={tiles(view, today, me, can)} keys={TILES_FOR.warehouse} scope="warehouse" clear="Nothing back late, broken or due a test." />,
          ],
          ['kit', 'right', <KitChart view={view} today={today} />],
          [
            'still-out',
            'left',
            stillOut.length > 0 && (
              <section className="card">
                {/* Stock's name for the same list (audit, 5 November 2026, finding 79), and the count's own list (ADR 0109). */}
                <Heading icon="warehouse">{listHeading(STANDING_HEADINGS['still-out'], stillOut.length)}</Heading>
                <ul className="job-list">
                  {splitStillOut(stillOut).recent.map((k) => (
                    <StillOutRow key={k.job.id} k={k} />
                  ))}
                </ul>
                <LongOverdue view={view} kits={splitStillOut(stillOut).long} />
              </section>
            ),
          ],
        ]}
      />
    </>
  )
}

function ForMe({ view, today, me, onPick }: { view: View; today: string; me: PersonView | undefined; onPick: (id: string) => void }) {
  const { can } = useAccess()
  const answers = can('answer')
  const [id, setId] = useState('')
  // A place on a job the client hasn't said yes to yet is a day to hold, not a booking (ADR 0150).
  const holdTheDay = useHoldTheDay()
  if (!me) {
    const staff = view.leave.staff
    return (
      <section className="card">
        <h2>Who are you?</h2>
        {staff.length === 0 ? (
          <Empty>Add staff on the Crew tab, with Type set to Staff, to see your own work here.</Empty>
        ) : (
          <form
            className="who-form"
            onSubmit={(e) => {
              e.preventDefault()
              if (id) onPick(id)
            }}
          >
            <label className="field">
              Your name
              <select value={id} onChange={(e) => setId(e.target.value)}>
                <option value="">Pick your name…</option>
                {staff.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <p className="hint">Until sign-in is on, this device takes your word for it, and remembers the answer, as Leave does.</p>
            <button type="submit" className="primary" disabled={!id}>
              That's me
            </button>
          </form>
        )}
      </section>
    )
  }
  // Their bookings and the offers waiting on them, in the order their link and their own page list them, with theirs on a job
  // that was stopped in its place (UX sweep, 6 November 2026, move 6).
  const mine = soonestFirst<{ c: CallView; o: OfferView; job?: ProjectStatus }>(
    [
      ...view.crew.calls
        .filter((c) => c.status === 'open' && c.end >= today)
        .flatMap((c) => c.offers.filter((o) => o.personId === me.id && (HOLDING.includes(o.status) || OPEN.includes(o.status))).map((o) => ({ c, o }))),
      ...stoppedBookings(view, me.id, today),
    ],
    today,
    asBooking,
  )
  const booked = mine.filter(({ o }) => HOLDING.includes(o.status))
  const offered = mine.filter(({ o }) => OPEN.includes(o.status))
  const link = linkFor(me)
  const year = Number(today.slice(0, 4))
  const balance = me.kind === 'staff' ? view.leave.balance(me.id, year) : undefined
  const waiting = view.leave.requestsFor(me.id, year).filter((r) => r.status === 'waiting')
  const approver = canApproveLeave(me)
  const copying = useCopying()
  const weeks = myWeeks(view.crew.calls, me.id, today, 8, (c) => holdTheDay(c.projectId))
  // What they're down to drive, whether or not they're on a call on the job (user flows of 24 November 2026, gap 5).
  const drives = drivesOf(view.vehicles, me.id, today)
  return (
    <>
      {/* Today first, where a person looks first; leave after (audit, 5 November 2026, finding 97). On a desk their day and weeks down
          the left, their bookings and leave down the right. */}
      <Board
        cards={[
          ['day', 'left', <YourDay view={view} today={today} me={me} mine={booked} drives={drives.filter((d) => d.awayFrom <= today && today <= d.awayTo)} />],
          [
            'bookings',
            'right',
            <section className="card">
              {/* One name and one row for them on Home › Me, their own page and their link (UX sweep, 6 November 2026, move 6); booked and only
                  accepted said apart, as on their own page (audit, 20 October 2026, finding 36): an accepted day can still go to someone else.
                  Only bookings are counted: the glance line under it says the offers, and the strip's name for the card stays on a phone. */}
              <Heading icon="calendar">Your bookings{booked.length > 0 && !copying ? ` (${workCount(booked, (m) => holdTheDay(m.c.projectId))})` : ''}</Heading>
              {copying ? (
                <p className="empty">{STILL_ARRIVING}</p>
              ) : mine.length === 0 ? (
                drives.length === 0 && <Empty>No bookings coming up.</Empty>
              ) : (
                <>
                  <MyGlance offers={offered.length} next={nextBooking(booked, today, asBooking)} link={link} today={today} />
                  <ul className="job-list">
                    {mine.map(({ c, o, job }) => (
                      <li key={o.id}>
                        {/* An offer is answered on the job's page in the app by staff (ADR 0111), otherwise on their own page (audit, 20 October
                            2026, finding 35), so its row opens there. */}
                        <BookingRow
                          c={c}
                          o={o}
                          today={today}
                          href={jobHref(c)}
                          link={link}
                          {...(answers && c.projectId ? { answerAt: `${jobHref(c)}/answer` } : {})}
                          {...(job ? { job } : {})}
                          hold={holdTheDay(c.projectId)}
                        />
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {!copying && <DriveRows drives={drives} today={today} />}
            </section>,
          ],
          //  Only with something in it: an empty chart said nothing Your bookings hadn't (finding 97).
          [
            'weeks',
            'left',
            weeks.some((w) => w.parts.some((n) => n > 0)) && (
              <Chart
                title="Your weeks"
                icon="calendar"
                series={DAYS}
                columns={weeks}
                format={(n) => plural(n, 'day')}
                empty="No days booked in the next eight weeks."
              />
            ),
          ],
          [
            'leave',
            'right',
            balance && (
              <section className="card">
                <Heading icon="leave">Your leave</Heading>
                {copying ? (
                  <p className="empty">{STILL_ARRIVING}</p>
                ) : (
                  <p>
                    {leaveDaysLabel(balance.annual.left)} of annual leave left this year, {leaveDaysLabel(balance.lieu.left)} in lieu to take.
                    {/* A day in lieu waiting is said beside the requests, as Leave shows it (audit, 20 October 2026, finding 70). */}
                    {awaiting(waiting.length, balance.lieu.waitingToApprove)}
                  </p>
                )}
                <a className="button" href="#crew/leave">
                  Open leave
                </a>
              </section>
            ),
          ],
          [
            'waiting',
            'right',
            approver && (
              <Tiles
                all={tiles(view, today, me, can)}
                keys={TILES_FOR.me}
                scope="me"
                title="Waiting on you"
                clear="No time off waiting on you."
                grouped={false}
              />
            ),
          ],
        ]}
      />
    </>
  )
}

/**
 * Their own day, under Me (audit, 20 October 2026, finding 69): the
 * bookings whose days take in today, with the call time and venue, or their
 * leave; otherwise "Nothing on today", the next booking being in the glance
 * line over Your bookings (UX sweep, 6 November 2026, move 6). Never the
 * company's Today, whose jobs they may not be on (ADR 0033 §1: my bookings,
 * my leave).
 */
function YourDay({ view, today, me, mine, drives }: { view: View; today: string; me: PersonView; mine: readonly { c: View['crew']['calls'][number]; o: View['crew']['calls'][number]['offers'][number] }[]; drives: readonly Drive[] }) {
  const copying = useCopying()
  const booked = mine.filter(({ o }) => o.status === 'confirmed')
  const on = booked.filter(({ o }) => o.days.includes(today))
  const away = view.crew.unavailability.find((u) => u.personId === me.id && u.start <= today && u.end >= today)
  return (
    <section className="card your-day">
      <Heading icon="time">Your day{on.length + drives.length > 0 && !copying ? ` (${on.length + drives.length})` : ''}</Heading>
      {copying ? (
        <p className="empty">{STILL_ARRIVING}</p>
      ) : on.length === 0 && drives.length > 0 ? null : on.length === 0 ? (
        <p className="empty">
          {/* What's next is in the glance line over Your bookings, with its call time. */}
          {away ? (away.source === 'leave' ? 'On leave today.' : `Away today${away.note ? `: ${away.note}` : ''}.`) : 'Nothing on today.'}
        </p>
      ) : (
        <ul className="job-list">
          {on.map(({ c, o }) => (
            <li key={o.id}>
              <a className="job-row" href={c.projectId ? `#jobs/${c.projectId}` : '#crew'}>
                <div>
                  <b>{c.project}</b>
                  <p>
                    {c.role}
                    {c.phase && ` · ${c.phase}`}
                    {c.venue && ` · ${c.venue}`}
                  </p>
                </div>
                <div className="side">{callTimeOn(c, today) && <small>Call {callTimeOn(c, today)}</small>}</div>
              </a>
            </li>
          ))}
        </ul>
      )}
      {!copying && <DriveRows drives={drives} today={today} label="Driving today" />}
    </section>
  )
}

/**
 * The offers waiting on whoever is looking (audit of 12 November 2026, finding 17), on top of the Company, Department and
 * Warehouse views as their tasks are: someone who books crew opens those, and an offer to them was only under Me and in
 * the bell. The same rows as Me's, soonest first, under the name their own page gives the list, each opening where it's
 * answered: the job's page for someone who answers in the app (ADR 0111), otherwise their page. Nothing while there are none.
 */
function MyOffers({ view, today, me }: { view: View; today: string; me: PersonView }) {
  const answers = useAccess().can('answer')
  const holdTheDay = useHoldTheDay()
  const waiting = soonestFirst(
    view.crew.calls
      .filter((c) => c.status === 'open' && c.end >= today)
      .flatMap((c) => c.offers.filter((o) => o.personId === me.id && OPEN.includes(o.status)).map((o) => ({ c, o }))),
    today,
    asBooking,
  )
  if (waiting.length === 0) return null
  const link = linkFor(me)
  return (
    <section className="card my-offers" aria-labelledby="my-offers-title">
      <Heading icon="calendar" id="my-offers-title">
        Offers waiting on you ({waiting.length})
      </Heading>
      <ul className="job-list">
        {waiting.map(({ c, o }) => (
          <li key={o.id}>
            <BookingRow c={c} o={o} today={today} href={jobHref(c)} link={link} {...(answers && c.projectId ? { answerAt: `${jobHref(c)}/answer` } : {})} hold={holdTheDay(c.projectId)} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * Quotes whose email bounced (ADR 0172), on top of every Home view for whoever sees money: an email that never arrived
 * gets no answer, so it waits on the office until it's sent again. Each opens the job's Quote tab, where the email is.
 * Nothing while there are none.
 */
function BouncedQuotes({ view }: { view: View }) {
  const money = useAccess().can('money')
  if (!money) return null
  const bounced = view.jobs.jobs.flatMap((job) => {
    const q = view.money.currentOf(job.id)
    const e = q && q.status === 'sent' ? bouncedEmail(q.emails) : undefined
    return e?.bounced ? [{ job, e, bounce: e.bounced }] : []
  })
  if (bounced.length === 0) return null
  return (
    <section className="card bounced-quotes" aria-labelledby="bounced-quotes-title">
      <Heading icon="error" id="bounced-quotes-title">
        {bounced.length === 1 ? 'A quote email bounced' : `Quote emails that bounced (${bounced.length})`}
      </Heading>
      <ul className="job-list">
        {bounced.map(({ job, e, bounce }) => (
          <li key={e.id}>
            <a className="job-row" href={`#jobs/${job.id}/quote`}>
              <div>
                <b>{job.name}</b>
                <p>
                  {e.number ? `Quote ${e.number} · ` : ''}
                  {bounce.to.join(', ')}: {bounce.why}
                </p>
              </div>
              <div className="side">
                <small className="flag bad">Bounced</small>
              </div>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * The job tasks given to you (ADR 0073, ADR 0104), not done yet: the ones
 * to do now first, as the job is at them, then by the day each is due,
 * then by the job's first day. Each opens the job, whose stages are at the
 * top. On Me, all of them; on the other views, on top as they're yours
 * whichever you look at, only the first few to do now. Nothing at all
 * while there are none.
 */
const STEPS_ON_TOP = 5

function MySteps({ view, me, all }: { view: View; me: PersonView; all: boolean }) {
  const steps = view.steps.mine(me.id)
  const now = steps.filter((s) => s.next)
  const shown = all ? steps : now.slice(0, STEPS_ON_TOP)
  if (shown.length === 0) return null
  const more = steps.length - shown.length
  return (
    <section className="card my-steps" aria-labelledby="my-steps-title">
      <Heading icon="done" id="my-steps-title">{all ? `Your tasks (${steps.length})` : `Your tasks to do now (${now.length})`}</Heading>
      <ul className="job-list">
        {shown.map(({ job, step, next }) => {
          const at = view.steps.of(job.id)
          return (
            <li key={`${job.id}.${step.key}`}>
              <a className="job-row" href={`#jobs/${encodeURIComponent(job.id)}/task/${step.key}`}>
                <div>
                  <b>{step.label}</b>
                  <p>
                    {job.name}
                    {/* The stage the job is in, so the list says how far along each job is (ADR 0104). */}
                    {at?.stage && ` · ${at.stage.label}`}
                    {step.hint && ` · ${step.hint}`}
                  </p>
                </div>
                <div className="side">
                  {/* No "After …": tasks don't wait on one another (ADR 0104), so the stage in the line above says how far along it is. */}
                  {next && <small className="flag">Now</small>}
                  {step.dueOn ? <small className={step.late ? 'flag bad' : undefined}>{step.late ? 'Was due' : 'By'} {dayLabel(step.dueOn)}</small> : job.span && <small>{dayLabel(job.span.start)}</small>}
                </div>
              </a>
            </li>
          )
        })}
      </ul>
      {/* The whole list, with everything else that's theirs and what nobody has yet (ADR 0286). */}
      <p className="hint">
        {!all && more > 0 && `${plural(more, 'more task')} of yours. `}
        <a href={TODO_HREF}>Open your to-do list</a>
      </p>
    </section>
  )
}

/**
 * "3 booked, 2 to confirm", or the one kind there is, in the word table's words (UX sweep, 6 November 2026, move 4). One
 * the office has picked for a job the client hasn't said yes to yet is a day to hold, not a booking (ADR 0150), and is
 * counted as that: "1 booked, 1 to hold".
 */
function workCount<T extends { o: { status: string } }>(mine: readonly T[], hold: (m: T) => boolean) {
  const picked = mine.filter((m) => m.o.status === 'confirmed')
  const toHold = picked.filter(hold).length
  const booked = picked.length - toHold
  const toConfirm = mine.length - picked.length
  return [booked && `${booked} ${OFFER_WORDS.confirmed[0].toLowerCase()}`, toHold && `${toHold} to hold`, toConfirm && `${toConfirm} ${OFFER_WORDS.accepted[0].toLowerCase()}`]
    .filter(Boolean)
    .join(', ')
}

/** Where a booking of theirs opens in the app: its job, or Crew for a call made before jobs. */
const jobHref = (c: { projectId?: string | null }) => (c.projectId ? `#jobs/${c.projectId}` : '#crew')

/**
 * What's waiting on them and what's next, in the words of the glance line at the top of their own page (UX sweep, 6
 * November 2026, move 6): the offers open their page, where they're answered; the next booking opens its job. No
 * timesheets: Me is a member of staff's, and staff are paid through payroll.
 */
function MyGlance({ offers, next, link, today }: { offers: number; next: { booking: { c: CallView; o: OfferView }; day: string } | undefined; link: string; today: string }) {
  const parts = glanceParts({ offers, ...(next ? { next: { project: next.booking.c.project, callTime: callTimeOn(next.booking.c, next.day), day: next.day } } : {}) }, today)
  if (parts.length === 0) return null
  return (
    <p className="my-glance">
      {parts.map((p, i) => {
        const href = p.key === 'next' ? next && jobHref(next.booking.c) : link && `${link}#${p.key}`
        return (
          <Fragment key={p.key}>
            {i > 0 && <span aria-hidden="true"> · </span>}
            {href ? (
              <a className="link" href={href} {...(p.key === 'next' ? {} : { target: '_blank', rel: 'noreferrer' })}>
                {p.text}
              </a>
            ) : (
              p.text
            )}
          </Fragment>
        )
      })}
    </p>
  )
}

/** " 1 request and 1 day in lieu waiting to be approved.", or nothing while nothing is. */
export function awaiting(requests: number, lieuDays: number): string {
  const parts = [requests > 0 && plural(requests, 'request'), lieuDays > 0 && `${leaveDaysLabel(lieuDays)} in lieu`].filter(Boolean)
  return parts.length === 0 ? '' : ` ${parts.join(' and ')} waiting to be approved.`
}
