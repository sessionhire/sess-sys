import { dayMinutesOf } from '../task-times.ts'
import { reducedDay } from '../travel.ts'
import type { View } from './client-types.ts'
import type { PersonView } from './crew-view.ts'
import { plan } from './plan.ts'
import type { TodoRow } from './todo.ts'

/**
 * Plan the work (ADR 0289): the to-do list laid out as people down the side
 * and days across, for whoever shares the work out. Worked out on each
 * device from the same rows as the list (todo.ts), so the two can't
 * disagree.
 *
 * A row is on someone's day once it's been given to them and planned for
 * that day. Each day says how much is on it against the hours the person
 * has (the working day, or their own), and why they have none: a weekend, a
 * public holiday, a day marked away, a day booked on a job. Nothing stops a
 * task going on such a day; the day says it's over, and the planner decides.
 *
 * A freelancer has a row on the weeks they're booked for a warehouse day
 * (ADR 0290), with room on those days only. Staff booked on a job's
 * warehouse day are in the warehouse, so that day is theirs for the list.
 *
 * Everything else open is still to plan: never planned, planned and then
 * left with nobody, or planned for a day that went by with it not done.
 */

export interface PlanCell {
  day: string
  rows: TodoRow[]
  /** What's planned, in minutes. */
  minutes: number
  /** The minutes they have for the list that day; none on a day off. */
  room: number
  /** Why they have none: "Weekend", a holiday's name, "Away", "On Harbour Lights". Null on a working day. */
  off: string | null
  /** The minutes planned past what they have; none on a day gone by. */
  over: number
}

export interface PlanLane {
  person: PersonView
  cells: PlanCell[]
  /** Planned across the days shown, in minutes. */
  minutes: number
}

export interface TaskPlan {
  days: string[]
  lanes: PlanLane[]
  /** Still to plan, in the list's own order. */
  tray: TodoRow[]
}

const isWeekend = (day: string) => {
  const d = new Date(`${day}T12:00:00Z`).getUTCDay()
  return d === 0 || d === 6
}

/** A row that's on someone's day: given, planned, and not done. */
export const isPlanned = (r: TodoRow) => !r.done && r.planOn !== null && r.ownerId !== null

export function taskPlan(view: View, rows: readonly TodoRow[], days: readonly string[], today: string): TaskPlan {
  const crew = plan(view, days, today)
  const where = new Map(crew.people.map((l) => [l.person.id, l.days]))
  const shown = new Set(days)
  const mine = new Map<string, TodoRow[]>()
  for (const r of rows) {
    if (!isPlanned(r) || !shown.has(r.planOn!)) continue
    mine.set(r.ownerId!, [...(mine.get(r.ownerId!) ?? []), r])
  }
  // Everyone on staff with hours for the list, and anyone else with something planned in these days.
  const people = new Map<string, PersonView>()
  for (const p of view.leave.staff) if (dayMinutesOf(view.office.workDay, p.id) > 0 || mine.has(p.id)) people.set(p.id, p)
  for (const r of rows) if (r.owner && mine.has(r.owner.id)) people.set(r.owner.id, r.owner)
  // Freelancers booked in the warehouse on one of these days (ADR 0290).
  const inWarehouse = (personId: string, day: string) => !!where.get(personId)?.[day]?.work.some((w) => w.booked && reducedDay(w.phase) === 'warehouse')
  for (const l of crew.people) if (l.person.kind === 'freelancer' && !l.person.archived && days.some((d) => inWarehouse(l.person.id, d))) people.set(l.person.id, l.person)

  const lanes: PlanLane[] = [...people.values()]
    // Staff first, then the freelancers in for the week.
    .sort((a, b) => Number(a.kind === 'freelancer') - Number(b.kind === 'freelancer') || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map((person) => {
      const theirs = mine.get(person.id) ?? []
      const cells = days.map((day): PlanCell => {
        const on = theirs.filter((r) => r.planOn === day)
        const minutes = on.reduce((n, r) => n + r.minutes, 0)
        const at = where.get(person.id)?.[day]
        // A day booked on a job is the job's, unless it's a day in the warehouse.
        const warehouse = inWarehouse(person.id, day)
        const job = warehouse ? undefined : at?.work.find((w) => w.booked)
        const off =
          person.kind === 'freelancer'
            ? warehouse
              ? null
              : 'Not booked'
            : warehouse
              ? null
              : (crew.holidays[day] ?? (isWeekend(day) ? 'Weekend' : at && at.away !== null ? 'Away' : job ? `On ${job.job}` : null))
        const room = off ? 0 : dayMinutesOf(view.office.workDay, person.id)
        return { day, rows: on, minutes, room, off, over: day < today ? 0 : Math.max(0, minutes - room) }
      })
      return { person, cells, minutes: cells.reduce((n, c) => n + c.minutes, 0) }
    })

  return { days: [...days], lanes, tray: rows.filter((r) => !r.done && !isPlanned(r)) }
}

/** "2 h of 8 h", "45 min over", "3 h 15 min": what a day holds against what the person has. */
export function cellWords(cell: Pick<PlanCell, 'minutes' | 'room' | 'over' | 'off'>, words: (minutes: number) => string): string {
  if (cell.minutes === 0) return cell.off ?? `${words(cell.room)} free`
  if (cell.off) return `${cell.off}, ${words(cell.minutes)} planned`
  return cell.over > 0 ? `${words(cell.minutes)} of ${words(cell.room)}, ${words(cell.over)} over` : `${words(cell.minutes)} of ${words(cell.room)}`
}
