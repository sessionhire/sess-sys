import {
  addDays,
  addMonths,
  dayLabel,
  initials,
  isDay,
  mondayOf,
  monthLabel,
  monthOf,
  phaseCode,
  plan,
  shortSoon,
  spanLabel,
  STATUS_LABELS,
  weekOf,
  type JobCell,
  type JobLane,
  type PersonCell,
  type VanCell,
  type VanLane,
  type VanWork,
  type Plan,
  type PlanProblem,
  type ShortSoon,
  type VanProblem,
  type View,
  STILL_NEEDS_CREW,
  jobDepartmentOfCall,
  jobDepartmentsInWords,
} from '@sh/shared'
import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { personHref } from '../crew/PersonScreen.tsx'
import { useMoreEdges } from '../more.tsx'
import { useAccess } from '../role.ts'
import { StatusPill, WAITING_TO_SYNC } from '../StatusPill.tsx'
import { useUnderTop } from '../useUnderTop.ts'
import { useToday, useWide } from '../view.ts'
import { Top, useJobAdd } from './common.tsx'
import { ViewFilter } from '../ListTools.tsx'
import { QuickQuote, type QuickAt } from './QuickQuote.tsx'
import { departmentChips, DepartmentFilter, useJobDepartments } from './Departments.tsx'
import { StockViews, Views } from '../Views.tsx'
import { calendarHref } from './CalendarScreen.tsx'
import { DrivesFrom, VehicleShow, vehicleHref } from '../stock/Vehicles.tsx'

/**
 * The planner (ADR 0010): a week or a month of jobs, of people, or of the
 * company's vehicles (ADR 0047), with the crew still to find and the
 * clashes to sort out: a person or a van on two jobs at once. It only shows: changes are
 * made on the job's page or the Crew tab, a tap away.
 */

type Scale = 'week' | 'month'
type Rows = 'jobs' | 'people' | 'vans' | 'days'
interface Place {
  scale: Scale
  day: string
  rows: Rows
}

/**
 * Where the planner is: Jobs › Week and Month, or the vehicles' own on Stock › Vehicles (ADR 0179), which is the
 * same days with only the vans' rows, or the week as a list of its days.
 */
export type PlanHome = 'jobs' | 'stock'

/** What the address says is on screen: #jobs/plan/week/2026-10-05, or #jobs/plan/month/2026-10-01/people, or …/vans; #stock/vehicles/week/2026-10-05[/days]. */
function placeOf(hash: string, now: string, home: PlanHome = 'jobs'): Place {
  if (home === 'stock') {
    const [, , scale, day, rows] = hash.split('/')
    const s: Scale = scale === 'month' ? 'month' : 'week'
    return { scale: s, day: day && isDay(day) ? day : now, rows: rows === 'days' && s === 'week' ? 'days' : 'vans' }
  }
  const [, , scale, day, rows] = hash.split('/')
  const s: Scale = scale === 'month' ? 'month' : 'week'
  // Days is a week's way of drawing (review of 11 November 2026, finding 16): a month asked for by days is drawn by jobs.
  return { scale: s, day: day && isDay(day) ? day : now, rows: rows === 'people' || rows === 'vans' || (rows === 'days' && s === 'week') ? rows : 'jobs' }
}

function hashOf(p: Place, home: PlanHome = 'jobs'): string {
  if (home === 'stock') return vansPlanHref(p.scale, p.day, p.rows === 'days')
  return `#jobs/plan/${p.scale}/${p.scale === 'week' ? mondayOf(p.day) : addMonths(p.day, 0)}${p.rows === 'jobs' ? '' : `/${p.rows}`}`
}

/** The vehicles' planner (ADR 0179): a week, by day or as a grid, or a month. */
export function vansPlanHref(scale: Scale, day: string, byDay = false): string {
  return `#stock/vehicles/${scale}/${scale === 'week' ? mondayOf(day) : addMonths(day, 0)}${byDay && scale === 'week' ? '/days' : ''}`
}

const daysOf = (scale: Scale, day: string) => (scale === 'week' ? weekOf(day) : monthOf(day))

/**
 * Jobs' row (Views.tsx): List, Board, Calendar, Week and Month, the same
 * jobs five ways; then, on the line under it, the clients and the venues
 * they're for and the money (review of 11 November 2026, finding 8). From the planner, the other
 * scale opens on the same days.
 */
export function JobViews({ place, current }: { place?: Place; current?: 'board' | 'calendar' | 'clients' | 'venues' | 'photos' | 'money' | 'none' }) {
  const now = useToday()
  // Money is the office's and directors' (ADR 0042): a role that isn't sent it has no page for it.
  const money = useAccess().can('money')
  const days = place && daysOf(place.scale, place.day)
  const day = days && !days.includes(now) ? days[0]! : now
  // On a phone Week opens as a list of its days (review of 11 November 2026, finding 16); the grid is a press away on Jobs.
  const wide = useWide()
  const rows = place?.rows ?? (wide ? 'jobs' : 'days')
  return (
    <Views
      label="Jobs pages"
      current={current ?? place?.scale ?? 'list'}
      pages={[
        { key: 'list', href: '#jobs', label: 'List' },
        { key: 'board', href: '#jobs/board', label: 'Board' },
        // Everything on and everything that might be, a month at a time (ADR 0124).
        { key: 'calendar', href: calendarHref({ month: place ? place.day : now }), label: 'Calendar' },
        { key: 'week', href: hashOf({ scale: 'week', day, rows }), label: 'Week' },
        { key: 'month', href: hashOf({ scale: 'month', day, rows: rows === 'days' ? 'jobs' : rows }), label: 'Month' },
      ]}
      more={[
        { key: 'clients', href: '#jobs/clients', label: 'Clients' },
        { key: 'venues', href: '#jobs/venues', label: 'Venues' },
        // What shows looked like, across every job (ADR 0182).
        { key: 'photos', href: '#jobs/photos', label: 'Photos' },
        ...(money ? [{ key: 'money', href: '#jobs/money', label: 'Money' }] : []),
      ]}
    />
  )
}

export function PlanScreen({ view, hash, home = 'jobs' }: { view: View; hash: string; home?: PlanHome }) {
  const now = useToday()
  const stock = home === 'stock'
  const place = placeOf(hash, now, home)
  const { scale, day, rows } = place
  const days = useMemo(() => daysOf(scale, day), [scale, day])
  // The departments picked (ADR 0137) narrow the job rows to the jobs involving one of them; people and vans stay whole.
  const { picked, setPicked, involves } = useJobDepartments(view)
  const p = useMemo(() => {
    const all = plan(view, days, now)
    if (!picked.length) return all
    const byId = new Map(view.jobs.jobs.map((j) => [j.id, j]))
    // Crew asked for outside Jobs have a row by the name typed: it stays when one of its calls is for a department picked.
    const outside = (key: string) =>
      view.crew.calls.some((c) => c.status === 'open' && !byId.has(c.projectId ?? '') && `call:${c.project.trim().toLowerCase()}` === key && (picked as readonly string[]).includes(jobDepartmentOfCall(c) ?? ''))
    return { ...all, jobs: all.jobs.filter((l) => (l.jobId ? !!byId.get(l.jobId) && involves(byId.get(l.jobId)!) : outside(l.key))) }
  }, [view, days, now, picked, involves])
  const [everyone, setEveryone] = useState(false)
  const at = (changes: Partial<Place>) => hashOf({ ...place, ...changes }, home)
  // Jobs or people is a toggle, not a move, so it keeps focus (audit finding 22). Safari, and Firefox on a Mac, don't focus a button they press, so it takes focus itself: the Shell sees a toggle in focus and leaves it there.
  const toggle = (to: Rows) => (e: MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.focus()
    location.hash = at({ rows: to })
  }
  const step = (n: number) => (scale === 'week' ? addDays(mondayOf(day), 7 * n) : addMonths(day, n))
  const title = scale === 'week' ? `${spanLabel({ start: days[0]!, end: days.at(-1)! })} ${days.at(-1)!.slice(0, 4)}` : monthLabel(day)
  const busy = p.people.filter((l) => Object.keys(l.days).length > 0)
  const people = everyone ? p.people : busy
  const lanes = rows === 'days' && stock ? p.vans.length : rows === 'jobs' || rows === 'days' ? p.jobs.length : rows === 'people' ? people.length : p.vans.length
  const rowWord = rows === 'jobs' ? 'job' : rows === 'people' ? 'person' : 'vehicle'
  // A quote can start from a day of the week (ADR 0120), for those who make quotes, on the jobs' rows where the work is: a card
  // opens on the day, as a calendar makes an event, and the day stays in view behind it (ADR 0124).
  const quoting = useAccess().can('money') && !stock && (rows === 'jobs' || rows === 'days')
  const [quick, setQuick] = useState<QuickAt>()

  // On a phone the days start at today, so the day that matters most is in view: when the days change, and once there is something to show.
  const scroller = useRef<HTMLDivElement>(null)
  // The days stay along the top of a long month: the timeline scrolls inside a frame that ends at the foot of the screen, under the bar.
  // Again when the grid comes back from the list of days, so its days row finds the bar's foot.
  const card = useUnderTop<HTMLElement>(rows !== 'days')
  const shown = lanes > 0
  useEffect(() => {
    const el = scroller.current
    const names = el?.querySelector<HTMLElement>('thead th')
    const first = el?.querySelector<HTMLElement>('thead .today')
    // Today starts where the fade ends (audit of 22 December 2026, finding 27): flush against the names, its first half sat
    // under the fade that says there are days before it. The fade is 48px (.more-edges, app.css), over the end of yesterday.
    if (el && names && first) el.scrollLeft = Math.max(0, first.offsetLeft - names.offsetWidth - 48)
  }, [hash, shown])
  const head = (
      <thead>
        <tr>
          <th scope="col">{rows === 'jobs' ? 'Job' : rows === 'people' ? 'Person' : 'Vehicle'}</th>
          {days.map((d) => (
            <th scope="col" key={d} className={dayClass(d, now, p.holidays)} aria-current={d === now ? 'date' : undefined} title={p.holidays[d]}>
              {scale === 'week' ? (
                <>
                  {dayLabel(d)}
                  {d === now && <small className="today-word">Today</small>}
                  {/* A public holiday (ADR 0024) is named on its day, so nobody counts it as a working day. */}
                  {p.holidays[d] && <small className="holiday-name">{p.holidays[d]}</small>}
                  {quoting && d >= now && (
                    <button
                      type="button"
                      className="day-quote"
                      aria-label={`Quote: a new one starting ${dayLabel(d)}`}
                      title={`New quote starting ${dayLabel(d)}`}
                      aria-haspopup="dialog"
                      onClick={(e) => setQuick({ day: d, anchor: e.currentTarget })}
                    >
                      <span aria-hidden="true">+ </span>Quote
                    </button>
                  )}
                </>
              ) : (
                <a href={at({ scale: 'week', day: d })} aria-label={`${dayLabel(d)}${p.holidays[d] ? `, ${p.holidays[d]}` : ''}: open its week`}>
                  <small>{dayLabel(d).slice(0, 2)}</small>
                  {Number(d.slice(8))}
                </a>
              )}
            </th>
          ))}
        </tr>
      </thead>
  )
  // On a phone the planner adds to the page's height rather than scrolling inside a box (1.64.4), so its own days row can't stick: a copy
  // of it sticks under the bar once the real one has scrolled away, moved sideways with the days. Hidden from screen readers and taps,
  // which have the real row.
  const float = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = scroller.current
    const copy = float.current
    const clip = copy?.firstElementChild
    if (!el || !copy || !(clip instanceof HTMLElement)) return
    const days = el.querySelector('thead')
    const side = () => (clip.scrollLeft = el.scrollLeft)
    const place = () => {
      const line = copy.getBoundingClientRect().top
      const box = el.getBoundingClientRect()
      copy.classList.toggle('on', !!days && box.top + days.offsetHeight < line + 1 && box.bottom > line + days.offsetHeight)
    }
    side()
    place()
    el.addEventListener('scroll', side, { passive: true })
    addEventListener('scroll', place, { passive: true })
    addEventListener('resize', place)
    return () => {
      el.removeEventListener('scroll', side)
      removeEventListener('scroll', place)
      removeEventListener('resize', place)
    }
  }, [hash, shown, lanes])
  // A week is wider than a phone: the edge with more days past it fades, as Money's tables do (audit, 20 October 2026, finding 77).
  useMoreEdges(scroller, shown)

  // What the rows are: a choice of how to draw the days, not a filter, so it stays on the page, with Filter at its right while the rows are jobs.
  const rowsGroup = (
    <div className="filters" role="group" aria-label="Rows">
      {/* The week as a list of its days, the phone's first way (review of 11 November 2026, finding 16). */}
      {scale === 'week' && (
        <button type="button" aria-pressed={rows === 'days'} onClick={toggle('days')}>
          Days
        </button>
      )}
      <button type="button" aria-pressed={rows === 'jobs'} onClick={toggle('jobs')}>
        Jobs
      </button>
      <button type="button" aria-pressed={rows === 'people'} onClick={toggle('people')}>
        People
      </button>
      {/* Only once there are vehicles to plan (ADR 0047). */}
      {(p.vans.length > 0 || rows === 'vans') && (
        <button type="button" aria-pressed={rows === 'vans'} onClick={toggle('vans')}>
          Vans
        </button>
      )}
    </div>
  )

  // A row for each vehicle: the jobs it's on each day, and the road either side (ADR 0179).
  const vanRows = p.vans.map((lane) => {
    const joined = scale === 'month' ? joins(days, (d) => codeRun(lane.days[d], (w) => w.held)) : {}
    return (
      <tr key={lane.vehicle.id}>
        <th scope="row">
          <a href={vehicleHref(lane.vehicle.id)}>
            <b>{lane.vehicle.name}</b>
          </a>
          {lane.vehicle.registration && <small>{lane.vehicle.registration}</small>}
        </th>
        {days.map((d) => (
          <VanDay key={d} lane={lane} cell={lane.days[d]} scale={scale} className={dayClass(d, now, p.holidays)} join={joined[d]} />
        ))}
      </tr>
    )
  })

  if (stock)
    return (
      <div className="app crew jobs plan vans-plan">
        <Top view={view} title="Stock" views={<StockViews view={view} current="vehicles" />} heading={title} sub={<p>{vansSummary(p, scale)}</p>} />
        <div className="plan-controls">
          <div className="plan-bar">
            <div className="steps">
              <a className="button" href={at({ day: step(-1) })} aria-label={`Previous ${scale}`}>
                <span aria-hidden="true">‹ </span>Previous
              </a>
              <a className="button" href={at({ day: now })} aria-current={days.includes(now) ? 'date' : undefined}>
                This {scale}
              </a>
              <a className="button" href={at({ day: step(1) })} aria-label={`Next ${scale}`}>
                Next<span aria-hidden="true"> ›</span>
              </a>
            </div>
          </div>
          <div className="plan-show">
            <VehicleShow current={scale} day={day} />
            {scale === 'week' && (
              <div className="filters" role="group" aria-label="Draw the week">
                <button type="button" aria-pressed={rows === 'days'} onClick={toggle('days')}>
                  By day
                </button>
                <button type="button" aria-pressed={rows === 'vans'} onClick={toggle('vans')}>
                  Grid
                </button>
              </div>
            )}
          </div>
        </div>
        <DrivesFrom view={view} />
        <SortOut problems={[]} vanProblems={p.vanProblems} />
        {rows === 'days' ? (
          <VanDaysList days={days} now={now} p={p} />
        ) : (
          <section className="card timeline-card" ref={card}>
            {lanes === 0 && <p className="empty">No vehicles yet: add them on the list.</p>}
            {lanes > 0 && (
              <div className="days-float" ref={float} aria-hidden="true" inert>
                <div className="days-clip">
                  <table className={`timeline ${scale}`} style={{ '--days': days.length } as CSSProperties}>
                    <colgroup>
                      <col className="names" />
                    </colgroup>
                    {head}
                  </table>
                </div>
              </div>
            )}
            {lanes > 0 && (
              <div className="scroller more-edges" ref={scroller} tabIndex={0} role="region" aria-label={`${title}, by vehicle`}>
                <table className={`timeline ${scale}`} style={{ '--days': days.length } as CSSProperties}>
                  <colgroup>
                    <col className="names" />
                  </colgroup>
                  {head}
                  <tbody>{vanRows}</tbody>
                </table>
              </div>
            )}
            <Legend rows="vans" />
          </section>
        )}
      </div>
    )

  return (
    <div className="app crew jobs plan">
      {/* The days shown are the page's name (ADR 0082), what's on them the line under it; moving and what the rows are sit together under that. */}
      <Top view={view} views={<JobViews place={place} />} heading={title} add={useJobAdd(true)} sub={<p>{summary(p, scale)}</p>} />

      {/* At a desk the moves and the rows' choice and Filter share one row, so the days start higher (finding 16). */}
      <div className="plan-controls">
      <div className="plan-bar">
        <div className="steps">
          <a className="button" href={at({ day: step(-1) })} aria-label={`Previous ${scale}`}>
            <span aria-hidden="true">‹ </span>Previous
          </a>
          <a className="button" href={at({ day: now })} aria-current={days.includes(now) ? 'date' : undefined}>
            This {scale}
          </a>
          <a className="button" href={at({ day: step(1) })} aria-label={`Next ${scale}`}>
            Next<span aria-hidden="true"> ›</span>
          </a>
        </div>
      </div>

      {/* The departments in Filter, as on the list (Colly, 10 November 2026), while the rows are jobs: a person or a van isn't a
          department's. The rows' choice stays put either way, so a press on it keeps its focus. */}
      <ViewFilter
        name="plan"
        what="jobs"
        start={rowsGroup}
        pills={rows === 'jobs' || rows === 'days' ? <DepartmentFilter pills picked={picked} onChange={setPicked} /> : undefined}
        active={rows === 'jobs' || rows === 'days' ? departmentChips(picked, setPicked) : []}
        onClear={() => setPicked([])}
      />
      </div>

      <SortOut problems={p.problems} vanProblems={p.vanProblems} short={shortSoon(view.crew, now)} />

      {rows === 'days' ? (
        <DaysList days={days} now={now} p={p} picked={picked.length > 0} quoting={quoting} onQuote={(d, anchor) => setQuick({ day: d, anchor })} />
      ) : (
      <section className="card timeline-card" ref={card}>
        {lanes === 0 && (
          <p className="empty">
            {rows === 'jobs'
              ? picked.length
                ? `Nothing on this ${scale} with ${jobDepartmentsInWords(picked)}.`
                : `Nothing on this ${scale}.`
              : rows === 'vans'
                ? 'No vehicles yet: add them on Stock › Vehicles.'
                : p.people.length
                  ? `No one is booked, offered work, unavailable or busy this ${scale}.`
                  : 'No people yet: add them on the Crew tab.'}
          </p>
        )}
        {lanes > 0 && (
          <div className="days-float" ref={float} aria-hidden="true" inert>
            <div className="days-clip">
              <table className={`timeline ${scale}`} style={{ '--days': days.length } as CSSProperties}>
                <colgroup>
                  <col className="names" />
                </colgroup>
                {head}
              </table>
            </div>
          </div>
        )}
        {lanes > 0 && (
          <div className="scroller more-edges" ref={scroller} tabIndex={0} role="region" aria-label={`${title}, by ${rowWord}`}>
            <table className={`timeline ${scale}`} style={{ '--days': days.length } as CSSProperties}>
              <colgroup>
                <col className="names" />
              </colgroup>
              {head}
              <tbody>
                {rows === 'jobs'
                  ? p.jobs.map((lane) => {
                      const joined = joins(days, (d) => lane.days[d] && jobRun(lane.days[d]))
                      return (
                        <tr key={lane.key}>
                          <JobName lane={lane} />
                          {days.map((d) => (
                            <td key={d} className={dayClass(d, now, p.holidays)}>
                              {lane.days[d] && <JobDay lane={lane} cell={lane.days[d]} scale={scale} join={joined[d]} />}
                            </td>
                          ))}
                        </tr>
                      )
                    })
                  : rows === 'vans'
                    ? vanRows
                    : people.map((lane) => {
                      const joined = scale === 'month' ? joins(days, (d) => codeRun(lane.days[d], (w) => w.booked)) : {}
                      return (
                      <tr key={lane.person.id}>
                        <th scope="row">
                          <a href={personHref(lane.person.id)}>
                            <b>{lane.person.name}</b>
                          </a>
                          {lane.person.kind === 'staff' && <small>Staff</small>}
                        </th>
                        {days.map((d) => (
                          <PersonDay key={d} cell={lane.days[d]} scale={scale} className={dayClass(d, now, p.holidays)} join={joined[d]} />
                        ))}
                      </tr>
                      )
                    })}
              </tbody>
            </table>
          </div>
        )}
        {rows === 'people' && busy.length < p.people.length && (
          <label className="everyone">
            <input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} />
            Show everyone ({p.people.length - busy.length} with nothing on this {scale})
          </label>
        )}
        <Legend rows={rows} />
      </section>
      )}
      {quick && <QuickQuote view={view} at={quick} onClose={() => setQuick(undefined)} />}
    </div>
  )
}

/**
 * The week as a list of its days (review of 11 November 2026, finding 16): on a phone the grid shows two days at a time, mostly
 * empty squares; this is every day under the next, each with what's on it, as the Calendar's day list is. A job's day opens the job,
 * or its crew when it's short, as its block in the grid does. + Quote is a thumb's size here.
 */
function DaysList({ days, now, p, picked, quoting, onQuote }: { days: readonly string[]; now: string; p: Plan; picked: boolean; quoting: boolean; onQuote: (day: string, anchor: HTMLElement) => void }) {
  return (
    <section className="card days-list" aria-label="The week, day by day">
      {p.jobs.length === 0 && <p className="empty">{picked ? 'Nothing on this week with the departments picked.' : 'Nothing on this week.'}</p>}
      {days.map((d) => {
        const on = p.jobs.filter((lane) => lane.days[d])
        return (
          <div key={d} className={`day${d === now ? ' today' : ''}`} aria-current={d === now ? 'date' : undefined}>
            <div className="day-head">
              <h3>
                {dayLabel(d)}
                {d === now && <small> · Today</small>}
                {p.holidays[d] && <small> · {p.holidays[d]}</small>}
              </h3>
              {quoting && d >= now && (
                <button type="button" className="day-quote" aria-label={`Quote: a new one starting ${dayLabel(d)}`} aria-haspopup="dialog" onClick={(e) => onQuote(d, e.currentTarget)}>
                  <span aria-hidden="true">+ </span>Quote
                </button>
              )}
            </div>
            {on.length === 0 ? (
              <p className="hint">Nothing on.</p>
            ) : (
              <ul className="plain">
                {on.map((lane) => {
                  const cell = lane.days[d]!
                  const phases = cell.phases.map((x) => x.label).join(', ') || (cell.stray ? 'No phase this day' : '')
                  const crew = cell.needed > 0 ? `${cell.booked} of ${cell.needed} crew${cell.asked ? `, ${cell.asked} asked` : ''}` : ''
                  const href = lane.jobId ? `#jobs/${lane.jobId}${tone(cell) === 'short' ? '/crew' : ''}` : '#crew'
                  return (
                    <li key={lane.key} className={['blk', lane.tentative ? 'dashed' : 'solid', tone(cell), cell.stray && 'stray'].filter(Boolean).join(' ')}>
                      <a href={href}>
                        <b>{lane.name}</b>
                        <small>{[phases, crew, lane.tentative && lane.status ? STATUS_LABELS[lane.status] : '', lane.pending ? WAITING_TO_SYNC : ''].filter(Boolean).join(' · ')}</small>
                        {cell.late?.map((l) => (
                          <small key={l} className="late">
                            {l}
                          </small>
                        ))}
                        {cell.vans?.length ? <small>Vehicles: {cell.vans.join(', ')}</small> : null}
                      </a>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )
      })}
    </section>
  )
}

function summary(p: Plan, scale: Scale): string {
  const parts = [p.jobs.length ? `${p.jobs.length} job${p.jobs.length === 1 ? '' : 's'} this ${scale}` : `Nothing on this ${scale}`]
  const crew = p.jobs.some((l) => Object.values(l.days).some((x) => x.needed > 0))
  if (crew) parts.push(p.short ? `crew still needed on ${p.short} day${p.short === 1 ? '' : 's'}` : 'crew found for every day')
  const all = [...p.problems, ...p.vanProblems]
  const clashes = all.filter((x) => x.severity === 'clash').length
  const checks = all.length - clashes
  if (clashes) parts.push(`${clashes} clash${clashes === 1 ? '' : 'es'}`)
  if (checks) parts.push(`${checks} to check`)
  return parts.join(' · ')
}

function dayClass(d: string, now: string, holidays: Record<string, string>): string | undefined {
  const weekend = [0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay())
  return [weekend && 'weekend', d in holidays && 'holiday', d === now && 'today'].filter(Boolean).join(' ') || undefined
}

/** How a day's block meets the days either side: a phase over several days reads as one bar, as on a wall planner. */
type Join = 'l' | 'r' | 'lr' | undefined

/**
 * Days next to each other with the same run join up. A day with nothing on, or something to sort out, says undefined, so a clash or a
 * check always stands on its own.
 */
function joins(days: readonly string[], run: (d: string) => string | undefined): Record<string, Join> {
  const runs = days.map(run)
  const out: Record<string, Join> = {}
  days.forEach((d, i) => {
    const l = !!runs[i] && runs[i] === runs[i - 1]
    const r = !!runs[i] && runs[i] === runs[i + 1]
    out[d] = l && r ? 'lr' : l ? 'l' : r ? 'r' : undefined
  })
  return out
}

/** A job's days join while they're the same phase, looking the same: a build over three days, not the build into the show. */
function jobRun(cell: JobCell): string | undefined {
  const phases = cell.phases.map((x) => x.name).join(' + ')
  if (!phases) return undefined
  return [phases, tone(cell), cell.stray].join('|')
}

/** A person's or a vehicle's day in a month joins the next while it's the same job, held the same way, with nothing to sort out. */
function codeRun<W extends { job: string }>(cell: { work: W[]; severity: unknown } | undefined, held: (w: W) => boolean): string | undefined {
  if (!cell || cell.severity || cell.work.length !== 1) return undefined
  const w = cell.work[0]!
  return `${w.job}|${held(w)}`
}

const tone = (cell: JobCell) => (cell.needed === 0 ? '' : cell.booked < cell.needed ? 'short' : 'full')
const joinClass = (join: Join) => (join ? `join-${join}` : undefined)

function JobName({ lane }: { lane: JobLane }) {
  return (
    <th scope="row">
      <a href={lane.jobId ? `#jobs/${lane.jobId}` : '#crew'}>{lane.name}</a>
      {lane.pending ? <small>{WAITING_TO_SYNC}</small> : lane.tentative && lane.status && <small>{STATUS_LABELS[lane.status]}</small>}
      {!lane.jobId && <small>On the Crew tab</small>}
    </th>
  )
}

/** A job's day: its phase, as the calendar titles it, and its crew. Amber when crew are still to find. */
function JobDay({ lane, cell, scale, join }: { lane: JobLane; cell: JobCell; scale: Scale; join: Join }) {
  const phases = cell.phases.map((x) => x.label).join(', ')
  // Crew for a job rather than one of its phases can be on a day with no phase; that's only worth a look when their phase moved.
  const label = phases || (cell.stray ? 'No phase this day' : '')
  const crew = cell.needed > 0 ? `${cell.booked} of ${cell.needed} crew${cell.asked ? `, ${cell.asked} asked` : ''}` : ''
  const moved = phases && cell.stray ? 'Crew here from a phase that moved' : ''
  const vans = cell.vans?.length ? `Vehicles: ${cell.vans.join(', ')}` : ''
  const words = [label, crew, moved, ...(cell.late ?? []), vans].filter(Boolean).join(', ')
  const className = ['blk', lane.tentative ? 'dashed' : 'solid', tone(cell), cell.stray && 'stray', lane.pending && 'pending', joinClass(join)].filter(Boolean).join(' ')
  // The day opens its job, as the name does; a call from the Crew tab has no job to open.
  const Block = lane.jobId ? 'a' : 'div'
  // A day short of crew opens the job's crew, where it's sorted out, not the top of the job (audit, 5 November 2026, finding 90).
  const href = lane.jobId ? `#jobs/${lane.jobId}${tone(cell) === 'short' ? '/crew' : ''}` : undefined
  if (scale === 'month')
    return (
      <Block className={className} href={href} title={`${lane.name}: ${words}`}>
        {/* A run says its code once, on its first day. */}
        <span aria-hidden="true">{join === 'l' || join === 'lr' ? '' : cell.phases[0] ? phaseCode(cell.phases[0].name) : cell.stray ? '?' : '•'}</span>
        <span className="sr-only">{words}</span>
      </Block>
    )
  return (
    <Block className={className} href={href}>
      {label ? <b>{label}</b> : null}
      {crew && (label ? <small>{crew}</small> : <b>{crew}</b>)}
      {moved && <small>{moved}</small>}
      {/* Said on their link today (ADR 0028), so whoever plans the day sees it where they look. */}
      {cell.late?.map((l) => (
        <small key={l} className="late">
          {l}
        </small>
      ))}
      {/* The vans going (ADR 0047), with who drives. */}
      {vans && <small className="vans">{vans}</small>}
    </Block>
  )
}

/** A person's day: where they're booked, offered or unavailable, and a clash or a check to sort out. */
function PersonDay({ cell, scale, className, join }: { cell: PersonCell | undefined; scale: Scale; className: string | undefined; join?: Join }) {
  const cls = [className, cell?.severity].filter(Boolean).join(' ') || undefined
  if (!cell) return <td className={cls} />
  const tag = cell.severity === 'clash' ? 'Clash' : cell.severity === 'check' ? 'Check' : ''
  if (scale === 'month') {
    const first = cell.work.find((w) => w.booked) ?? cell.work[0]
    const words = [
      tag && `${tag}: ${cell.problem}`,
      ...cell.work.map((w) => `${w.confirmed ? 'Booked on' : w.booked ? 'To confirm on' : 'Offered'} ${w.job}${w.phase ? `, ${w.phase}` : ''}${w.late ? `, ${w.late}` : ''}`),
      cell.away !== null && `Unavailable${cell.away ? ` (${cell.away})` : ''}`,
      cell.busy !== null && `Busy in their own calendar (${cell.busy})`,
      ...(cell.rest ?? []),
    ]
      .filter(Boolean)
      .join('. ')
    return (
      <td className={cls}>
        {/* Busy in their own calendar and nothing else: hatched and empty, the words for a screen reader and on hover (ADR 0044). */}
        <div className={['code', first ? (first.booked ? 'booked' : 'offered') : cell.away !== null ? 'away' : 'busy', joinClass(join)].filter(Boolean).join(' ')} title={words}>
          <span aria-hidden="true">{join === 'l' || join === 'lr' ? '' : first ? initials(first.job) : cell.away !== null ? 'Off' : ''}</span>
          <span className="sr-only">{words}</span>
        </div>
      </td>
    )
  }
  return (
    <td className={cls} title={cell.problem ?? undefined}>
      {tag && <span className="tag">{tag}</span>}
      {cell.work.map((w) => (
        <div key={w.callId} className={`item ${w.booked ? 'booked' : 'offered'}`}>
          {w.jobId ? <a href={`#jobs/${w.jobId}`}>{w.job}</a> : <b>{w.job}</b>}
          <small>{[!w.booked && 'Offered', w.phase, w.role].filter(Boolean).join(' · ')}</small>
          {w.late && <small className="late">{w.late}</small>}
        </div>
      ))}
      {/* The rest guard (ADR 0250): said on the day, in amber as something to know; never a clash or a check. */}
      {cell.rest?.map((r) => (
        <small key={r} className="rest">
          {r}
        </small>
      ))}
      {cell.away !== null && (
        <div className="item away">
          <b>Unavailable</b>
          {cell.away && <small>{cell.away}</small>}
        </div>
      )}
      {/* Read from their own calendar (ADR 0044): shown, never a clash, since it may be something they can move. */}
      {cell.busy !== null && (
        <div className="item busy">
          <b>Busy (own calendar)</b>
          <small>{cell.busy}</small>
        </div>
      )}
    </td>
  )
}

/** A vehicle's day: the jobs it's on, with who drives, and off the road; a clash or a check as for a person. */
function VanDay({ lane, cell, scale, className, join }: { lane: VanLane; cell: VanCell | undefined; scale: Scale; className: string | undefined; join?: Join }) {
  const cls = [className, cell?.severity].filter(Boolean).join(' ') || undefined
  if (!cell) return <td className={cls} />
  const tag = cell.severity === 'clash' ? 'Clash' : cell.severity === 'check' ? 'Check' : ''
  const offRoad = cell.offRoad !== null ? `Off the road${cell.offRoad ? ` (${cell.offRoad})` : ''}` : ''
  if (scale === 'month') {
    const first = cell.work.find((w) => w.held) ?? cell.work[0]
    const words = [
      tag && `${tag}: ${cell.problem}`,
      ...cell.work.map((w) => `${w.driving ? `Driving ${w.driving === 'there' ? 'to' : 'back from'}` : w.held ? 'On' : 'Pencilled in for'} ${w.job}${w.phase ? `, ${w.phase}` : ''}${roadBits(w).map((b) => `, ${b.toLowerCase()}`).join('')}${w.driver ? `, ${w.driver} driving` : ', no driver yet'}`),
      offRoad,
    ]
      .filter(Boolean)
      .join('. ')
    return (
      <td className={cls}>
        <div className={['code', first ? (first.held ? 'booked' : 'offered') : 'away', joinClass(join)].filter(Boolean).join(' ')} title={`${lane.vehicle.name}: ${words}`}>
          <span aria-hidden="true">{join === 'l' || join === 'lr' ? '' : first ? initials(first.job) : 'Off'}</span>
          <span className="sr-only">{words}</span>
        </div>
      </td>
    )
  }
  return (
    <td className={cls} title={cell.problem ?? undefined}>
      {tag && <span className="tag">{tag}</span>}
      {cell.work.map((w) => (
        <div key={w.bookingId} className={`item ${w.held ? 'booked' : 'offered'}${w.driving ? ' driving' : ''}`}>
          <a href={`#jobs/${w.jobId}/vans`}>{w.job}</a>
          <small>{[w.driving ? (w.driving === 'there' ? 'Driving there' : 'Driving back') : '', !w.held && 'Pencilled in', w.phase, w.driver ? `${w.driver} driving` : 'No driver yet'].filter(Boolean).join(' · ')}</small>
          {/* Out on the road (ADR 0179): when it leaves the warehouse and when it's back, on those days. */}
          {roadBits(w).map((b) => (
            <small key={b} className="road">
              {b}
            </small>
          ))}
        </div>
      ))}
      {offRoad && (
        <div className="item away">
          <b>Off the road</b>
          {cell.offRoad && <small>{cell.offRoad}</small>}
        </div>
      )}
    </td>
  )
}

/** "Leaves 05:10", "Back 01:40", "2 h 45 each way": the road on a van's day, where it's known (ADR 0179). */
function roadBits(w: VanWork): string[] {
  const out: string[] = []
  if (w.leaves) out.push(`Leaves ${w.leaves}`)
  if (w.back) out.push(`Back ${w.back}`)
  if (w.drive && (w.leaves || w.back || !w.driving)) out.push(`${w.drive} each way`)
  return out
}

/**
 * The vehicles' week as a list of its days (ADR 0179), the phone's way, as Jobs' Days is: under each day, each vehicle
 * out, the job, who drives, and when it leaves and is back. A vehicle with nothing on isn't listed; one off the road is.
 */
function VanDaysList({ days, now, p }: { days: readonly string[]; now: string; p: Plan }) {
  return (
    <section className="card days-list" aria-label="The week, day by day">
      {p.vans.length === 0 && <p className="empty">No vehicles yet: add them on the list.</p>}
      {days.map((d) => {
        const out = p.vans.filter((lane) => lane.days[d])
        return (
          <div key={d} className={`day${d === now ? ' today' : ''}`} aria-current={d === now ? 'date' : undefined}>
            <div className="day-head">
              <h3>
                {dayLabel(d)}
                {d === now && <small> · Today</small>}
                {p.holidays[d] && <small> · {p.holidays[d]}</small>}
              </h3>
            </div>
            {out.length === 0 ? (
              <p className="hint">Every vehicle in the warehouse.</p>
            ) : (
              <ul className="plain">
                {out.map((lane) => {
                  const cell = lane.days[d]!
                  return (
                    <li key={lane.vehicle.id} className={['van-day', cell.severity].filter(Boolean).join(' ')}>
                      <a href={vehicleHref(lane.vehicle.id)}>
                        <b>{lane.vehicle.name}</b>
                      </a>
                      {cell.severity && (
                        <p className="problem">
                          <StatusPill tone={cell.severity === 'clash' ? 'bad' : 'pending'}>{cell.severity === 'clash' ? 'Clash' : 'Check'}</StatusPill> {cell.problem}
                        </p>
                      )}
                      {cell.work.map((w) => (
                        <p key={w.bookingId} className={w.held ? 'booked' : 'offered'}>
                          <a href={`#jobs/${w.jobId}/vans`}>{w.job}</a>
                          <small>
                            {[w.driving ? (w.driving === 'there' ? 'Driving there' : 'Driving back') : '', !w.held && 'Pencilled in', w.phase, w.driver ? `${w.driver} driving` : 'No driver yet', ...roadBits(w)]
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                        </p>
                      ))}
                      {cell.offRoad !== null && <p className="away">Off the road{cell.offRoad ? `: ${cell.offRoad}` : ''}</p>}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )
      })}
    </section>
  )
}

/** "3 vehicles out this week · 1 clash": the vehicles' week or month in a line. */
function vansSummary(p: Plan, scale: Scale): string {
  const out = p.vans.filter((l) => Object.values(l.days).some((c) => c.work.length > 0)).length
  const parts = [p.vans.length === 0 ? 'No vehicles yet' : out ? `${out} of ${p.vans.length} vehicle${p.vans.length === 1 ? '' : 's'} out this ${scale}` : `No vehicle out this ${scale}`]
  const clashes = p.vanProblems.filter((x) => x.severity === 'clash').length
  const checks = p.vanProblems.length - clashes
  if (clashes) parts.push(`${clashes} clash${clashes === 1 ? '' : 'es'}`)
  if (checks) parts.push(`${checks} to check`)
  return parts.join(' · ')
}

function Legend({ rows }: { rows: Rows }) {
  const keys: [string, string][] =
    rows === 'vans'
      ? [
          ['item booked', 'On a confirmed job'],
          ['item offered', 'Pencilled in: an enquiry or quote'],
          ['item away', 'Off the road'],
          ['item booked driving', 'Driving there the night before, or back after midnight'],
          ['swatch clash', 'Clash: on two jobs, or booked while off the road or with a check run out'],
          ['swatch check', 'Check: would clash if the pencilled job goes ahead'],
          ['swatch holiday', 'Public holiday'],
        ]
      : rows === 'jobs'
      ? [
          ['blk solid', 'Confirmed'],
          ['blk dashed', 'Enquiry or quote'],
          ['blk solid short', STILL_NEEDS_CREW],
          ['blk solid stray', 'Crew on a day their phase moved off'],
          ['swatch holiday', 'Public holiday'],
        ]
      : [
          ['item booked', 'Booked, or to confirm'],
          ['item offered', 'Offered, no answer yet'],
          ['item away', 'Unavailable, or on leave'],
          ['item busy', 'Busy in their own calendar: they may still say yes'],
          ['swatch clash', 'Clash: booked twice, or while unavailable'],
          ['swatch check', 'Check: would clash if they said yes'],
          ['swatch holiday', 'Public holiday'],
        ]
  return (
    <ul className="legend" aria-label="Key">
      {keys.map(([cls, label]) => (
        <li key={label}>
          <i className={cls} aria-hidden="true" />
          {label}
        </li>
      ))}
    </ul>
  )
}

/**
 * Clashes first, then checks, for people and then vans, each with the job
 * to open. Days gone are left out (ADR 0069). The planner shows it for the
 * days on screen, the notifications for the next four weeks.
 */
export function SortOut({
  problems,
  vanProblems,
  short = [],
  hint,
}: {
  problems: readonly PlanProblem[]
  vanProblems: readonly VanProblem[]
  /** Calls still short of crew within three days, first: they need someone now (audit, 5 November 2026, finding 60). */
  short?: readonly ShortSoon[]
  hint?: string
}) {
  if (problems.length + vanProblems.length + short.length === 0) return null
  const clashes = [...problems, ...vanProblems].filter((x) => x.severity === 'clash').length
  return (
    <section className={`card ${clashes || short.length ? 'attention' : 'checks'}`}>
      <h2>To sort out</h2>
      {hint && <p className="hint">{hint}</p>}
      {short.map(({ call, short: n, inDays }) => (
        <div className="row problem" key={`short ${call.id}`}>
          <div>
            <b>{call.project}</b> <StatusPill tone="bad">{n} short</StatusPill>
            <p>
              {call.role}
              {call.phase ? ` · ${call.phase}` : ''} · {inDays === 0 ? 'today' : inDays === 1 ? 'tomorrow' : `in ${inDays} days`}
            </p>
          </div>
          <a className="button" href={call.projectId ? `#jobs/${call.projectId}/crew` : '#crew'}>
            Find crew
          </a>
        </div>
      ))}
      {problems.map((x) => (
        <div className="row problem" key={`${x.person.id} ${x.day}`}>
          <div>
            <b>{x.person.name}</b> <StatusPill tone={x.severity === 'clash' ? 'bad' : 'pending'}>{x.severity === 'clash' ? 'Clash' : 'Check'}</StatusPill>
            <p>
              {dayLabel(x.day)}: {x.text}
            </p>
          </div>
          <a className="button" href={x.jobId ? `#jobs/${x.jobId}/crew` : '#crew'}>
            {x.jobId ? 'Open job' : 'Open Crew'}
          </a>
        </div>
      ))}
      {/* A van on two jobs, or booked while off the road or with a check run out (ADR 0047). */}
      {vanProblems.map((x) => (
        <div className="row problem" key={`van ${x.vehicle.id} ${x.day}`}>
          <div>
            <b>{x.vehicle.name}</b> <StatusPill tone={x.severity === 'clash' ? 'bad' : 'pending'}>{x.severity === 'clash' ? 'Clash' : 'Check'}</StatusPill>
            <p>
              {dayLabel(x.day)}: {x.text}
            </p>
          </div>
          <a className="button" href={x.jobId ? `#jobs/${x.jobId}/vans` : vehicleHref(x.vehicle.id)}>
            {x.jobId ? 'Open job' : 'Open vehicle'}
          </a>
        </div>
      ))}
    </section>
  )
}
