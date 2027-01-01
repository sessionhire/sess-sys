import type { CommandArgs, Mutation } from '../commands.ts'
import { eachDay, firstName } from '../crew.ts'
import { deliveredTo, spanLabel } from '../jobs.ts'
import {
  checkReminders,
  driverRefusal,
  driverUnknowns,
  offRoadLine,
  offRoadOn,
  serviceDue,
  vehicleRefusal,
  vehicleName,
  vehicleUnknowns,
  type CheckReminder,
  type Vehicle,
  type VehicleBooking,
  type VehicleEntities,
} from '../vehicles.ts'
import { checkOfDocument, faultOrder, toCheck, vehicleDocumentOrder, type VehicleDocument, type VehicleFault, type VehiclePaperEntities } from '../vehicle-papers.ts'
import { earliestCall, roadFor, roadTimes, warehouseFrom, type Drive, type Road } from '../road.ts'
import type { Pin } from '../jobs.ts'
import type { CrewView, PersonView } from './crew-view.ts'
import type { JobsView, JobView, PhaseView } from './jobs-view.ts'
import { holdOf, type KitHold } from './kit-view.ts'

/**
 * Vans and drivers (ADR 0047) as a device sees them: the vehicles and
 * their bookings the server has sent, with this device's own waiting
 * changes laid over them, and what's wrong with each booking from today
 * on, in words. Worked out on the device, so it works with no signal.
 *
 * A booking on a confirmed job holds its vehicle; one on an enquiry or a
 * quote is pencilled in, as kit is (ADR 0014); one on a job cancelled or
 * lost holds nothing.
 */

export interface VehicleView extends Vehicle {
  pending: boolean
  /** Its bookings on jobs going ahead or pencilled in, soonest first. */
  bookings: BookingView[]
  /** Its documents (ADR 0353), as they're offered: the ones this reader is sent. */
  documents: VehicleDocumentView[]
  /** What's wrong with it: the open ones first, the ones not safe to drive before the rest. */
  faults: VehicleFaultView[]
}

export interface VehicleDocumentView extends VehicleDocument {
  pending: boolean
}
export interface VehicleFaultView extends VehicleFault {
  pending: boolean
}

export type BookingTone = 'bad' | 'warn' | 'quiet'

export interface BookingView extends VehicleBooking {
  pending: boolean
  vehicle: VehicleView | undefined
  job: JobView | undefined
  /** The phase it's for; undefined for the whole job, or a phase since removed. */
  phase: PhaseView | undefined
  driver: PersonView | undefined
  days: string[]
  hold: KitHold
  /** The drive to the venue and back, and when it leaves the warehouse and is back (ADR 0179); its start and end are the days it's away. */
  road: Road
  /** Other bookings of the same vehicle on jobs going ahead or pencilled in, and the days they share with this one. */
  clashes: { booking: BookingView; days: string[] }[]
  /** What needs sorting out from today on, worst first. Nothing for a booking that's over or holds nothing. */
  problems: { tone: BookingTone; text: string }[]
}

export interface VehiclesView {
  /** Not retired, by name. */
  vehicles: VehicleView[]
  /** Retired ones too. */
  all: VehicleView[]
  get(id: string): VehicleView | undefined
  /** Every booking, soonest first. */
  bookings: BookingView[]
  /** A job's, soonest first. */
  ofJob(jobId: string): BookingView[]
  /** Bookings of a vehicle on jobs going ahead or pencilled in that share days with these, but one, and the days they share. */
  clashesWith(vehicleId: string, start: string, end: string, except?: string): { booking: BookingView; days: string[] }[]
  /** Checks run out, or running out in the next 30 days, for every vehicle not retired, soonest first. */
  reminders: CheckReminder<VehicleView>[]
  /** With a fault still open (ADR 0353), by name. */
  withFaults: VehicleView[]
  /** With a document sent from its page that nobody has checked, by name. */
  toCheck: VehicleView[]
  /** Where the drives are measured from (ADR 0179): the warehouse's pin, or Dublin city centre while it isn't set. */
  from: { pin: Pin; set: boolean }
  /** The road a booking as it stands or as it's being changed would take: for the booking form, before it's sent. */
  roadOf(b: Pick<VehicleBooking, 'vehicleId' | 'projectId' | 'phaseId' | 'start' | 'end' | 'driveMinutes' | 'arriveBy' | 'leaveAt'>): Road
}

type Records = VehicleEntities & VehiclePaperEntities
type Tables = { [E in keyof Records]: Record<string, Records[E]> }

const soonest = (a: Pick<BookingView, 'start' | 'end' | 'id'>, b: Pick<BookingView, 'start' | 'end' | 'id'>) =>
  a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.id.localeCompare(b.id)

/** The days two spans share. */
function shared(a: { start: string; end: string }, b: { start: string; end: string }): string[] {
  const start = a.start > b.start ? a.start : b.start
  const end = a.end < b.end ? a.end : b.end
  return start <= end ? eachDay(start, end) : []
}

export function vehiclesView(
  entities: Partial<Tables>,
  outbox: readonly (Mutation & { appliedSeq?: number })[],
  cursor: number,
  jobs: JobsView,
  crew: CrewView,
  today: string,
  warehouse: Pin | null = null
): VehiclesView {
  const vehicles = new Map<string, Vehicle & { pending: boolean }>()
  // Snapshots saved before vehicles existed have no tables for them.
  for (const v of Object.values(entities.vehicle ?? {})) vehicles.set(v.id, { ...v, pending: false })
  const bookings = new Map<string, VehicleBooking & { pending: boolean }>()
  for (const b of Object.values(entities.vehicleBooking ?? {})) bookings.set(b.id, { ...b, pending: false })
  const documents = new Map<string, VehicleDocumentView>()
  for (const d of Object.values(entities.vehicleDocument ?? {})) documents.set(d.id, { ...d, pending: false })
  const faults = new Map<string, VehicleFaultView>()
  for (const f of Object.values(entities.vehicleFault ?? {})) faults.set(f.id, { ...f, pending: false })

  for (const m of outbox) {
    if (m.appliedSeq !== undefined && m.appliedSeq <= cursor) continue
    switch (m.name) {
      case 'vehicle.save': {
        const a = m.args as CommandArgs<'vehicle.save'>
        const was = vehicles.get(a.id)
        // As the server keeps it: the registration in capitals.
        vehicles.set(a.id, { ...a, name: a.name.trim(), registration: a.registration.trim().toUpperCase(), notes: a.notes.trim(), outOfService: was?.outOfService ?? null, archived: was?.archived ?? false, pending: true })
        break
      }
      case 'vehicle.offRoad': {
        const a = m.args as CommandArgs<'vehicle.offRoad'>
        const v = vehicles.get(a.id)
        if (v) vehicles.set(a.id, { ...v, outOfService: a.out, pending: true })
        break
      }
      case 'vehicle.archive': {
        const a = m.args as CommandArgs<'vehicle.archive'>
        const v = vehicles.get(a.id)
        if (v) vehicles.set(a.id, { ...v, archived: a.archived, pending: true })
        break
      }
      case 'vehicleDocument.save': {
        const { runsOut, ...a } = m.args as CommandArgs<'vehicleDocument.save'>
        const was = documents.get(a.id)
        documents.set(a.id, { ...a, file: was?.file ?? null, sender: was?.sender ?? '', checkedAt: was?.checkedAt ?? m.createdAt, addedAt: was?.addedAt ?? m.createdAt, pending: true })
        const check = checkOfDocument(a.kind)
        const v = vehicles.get(a.vehicleId)
        if (runsOut && check && v) vehicles.set(v.id, { ...v, checks: { ...v.checks, [check]: { needed: true, expires: runsOut } }, pending: true })
        break
      }
      case 'vehicleDocument.remove':
        documents.delete((m.args as CommandArgs<'vehicleDocument.remove'>).id)
        break
      case 'vehicleFault.report': {
        const a = m.args as CommandArgs<'vehicleFault.report'>
        if (!faults.has(a.id)) faults.set(a.id, { ...a, at: m.createdAt, file: null, closedAt: null, repair: '', pending: true })
        break
      }
      case 'vehicleFault.close': {
        const a = m.args as CommandArgs<'vehicleFault.close'>
        const f = faults.get(a.id)
        if (f) faults.set(a.id, { ...f, closedAt: a.closed ? (f.closedAt ?? m.createdAt) : null, repair: a.repair, pending: true })
        break
      }
      case 'vehicleBooking.add': {
        const a = m.args as CommandArgs<'vehicleBooking.add'>
        // The server refuses what it can't book: shown as asked until it says so.
        if (!bookings.has(a.id)) bookings.set(a.id, { ...a, driveMinutes: a.driveMinutes ?? null, arriveBy: a.arriveBy ?? null, leaveAt: a.leaveAt ?? null, pending: true })
        break
      }
      case 'vehicleBooking.update': {
        const a = m.args as CommandArgs<'vehicleBooking.update'>
        const b = bookings.get(a.id)
        if (!b) break
        const next = { ...b, pending: true }
        for (const [k, v] of Object.entries(a)) if (k !== 'id' && v !== undefined) (next as Record<string, unknown>)[k] = v
        bookings.set(a.id, next)
        break
      }
      case 'vehicleBooking.remove':
        bookings.delete((m.args as CommandArgs<'vehicleBooking.remove'>).id)
        break
    }
  }

  const jobById = new Map(jobs.jobs.map((j) => [j.id, j]))
  const people = new Map(crew.people.map((p) => [p.id, p]))
  const views = new Map<string, VehicleView>()
  for (const v of vehicles.values()) views.set(v.id, { ...v, bookings: [], documents: [], faults: [] })
  for (const d of [...documents.values()].sort(vehicleDocumentOrder)) views.get(d.vehicleId)?.documents.push(d)
  for (const f of [...faults.values()].sort(faultOrder)) views.get(f.vehicleId)?.faults.push(f)

  const from = warehouseFrom(warehouse)
  const roadOf: VehiclesView['roadOf'] = (b) => {
    const job = jobById.get(b.projectId)
    const phase = b.phaseId ? job?.phases.find((p) => p.id === b.phaseId) : undefined
    const venue = phase?.venue ?? job?.venue
    // A dry hire we deliver has no venue: the van drives to the delivery address, which the quote's delivery line is
    // measured to already, and is due there at the hire's From time going out and its To time for the run back
    // (user flows of 24 November 2026, gap 1).
    const delivered = job && deliveredTo(job)
    return roadFor(b, {
      from: from.pin,
      to: venue?.pin ?? (delivered ? delivered.pin : undefined),
      place: !venue && delivered ? 'address' : 'venue',
      kind: vehicles.get(b.vehicleId)?.kind ?? 'van',
      crewCall: earliestCall(crew.calls, b.projectId, b.phaseId, b.start),
      hireDue: delivered && job.span ? (b.start === job.span.start ? delivered.outTime : b.start === job.span.end ? delivered.backTime : null) : null,
    })
  }

  const all: BookingView[] = [...bookings.values()]
    .map((b) => {
      const job = jobById.get(b.projectId)
      return {
        ...b,
        vehicle: views.get(b.vehicleId),
        job,
        phase: b.phaseId ? job?.phases.find((p) => p.id === b.phaseId) : undefined,
        driver: b.driverId ? people.get(b.driverId) : undefined,
        days: eachDay(b.start, b.end),
        hold: job ? holdOf(job.status) : 'none',
        road: roadOf(b),
        clashes: [],
        problems: [],
      } satisfies BookingView
    })
    .sort(soonest)

  const live = all.filter((b) => b.hold !== 'none')
  for (const b of live) b.vehicle?.bookings.push(b)
  for (const b of live)
    for (const o of b.vehicle?.bookings ?? []) {
      if (o === b) continue
      // Away is away: a van driving back from Cork after midnight isn't free that morning (ADR 0179).
      const days = shared(b.road, o.road)
      if (days.length) b.clashes.push({ booking: o, days })
    }
  // Who drives what on each day, for a driver asked to drive two at once.
  const driving = new Map<string, BookingView[]>()
  for (const b of live) if (b.driverId) driving.set(b.driverId, [...(driving.get(b.driverId) ?? []), b])

  for (const b of live) {
    if (b.end < today || !b.vehicle) continue
    const v = b.vehicle
    const bad: string[] = []
    const warn: string[] = []
    const refused = vehicleRefusal(v, b.start, b.end, today)
    if (refused) bad.push(refused)
    // Two jobs on one van, or a van off the road, is a clash once the job is going ahead; pencilled in, it's one to watch.
    const clashTone = b.hold === 'held' ? bad : warn
    for (const c of b.clashes) {
      const days = c.days.filter((d) => d >= today)
      if (!days.length) continue
      const where = c.booking.job?.name ?? 'another job'
      const words = `Also on ${where} on ${spanLabel({ start: days[0]!, end: days.at(-1)! })}${c.booking.hold === 'pencilled' ? ', if it goes ahead' : ''}.`
      ;(c.booking.hold === 'held' ? clashTone : warn).push(words)
    }
    if (offRoadOn(v, b.start, b.end, today)) clashTone.push(offRoadLine(v))
    // Someone who had it says it shouldn't be driven (ADR 0353): said until whoever looks after it says it's fixed.
    for (const f of v.faults) if (!f.closedAt && !f.safe) clashTone.push(`${v.name} is reported not safe to drive: ${f.note}`)
    if (b.driver) {
      const no = driverRefusal(b.driver, b.start, b.end, today)
      if (no) bad.push(no)
      else warn.push(...driverUnknowns(b.driver, b.start, b.end, today))
      for (const o of driving.get(b.driver.id) ?? []) {
        if (o === b || o.vehicleId === b.vehicleId) continue
        const days = shared(b.road, o.road).filter((d) => d >= today)
        if (days.length) warn.push(`${firstName(b.driver)} is also driving ${o.vehicle?.name ?? 'another vehicle'} on ${spanLabel({ start: days[0]!, end: days.at(-1)! })}.`)
      }
    } else if (b.driverId) warn.push('Its driver is no longer on the crew list: choose another.')
    warn.push(...vehicleUnknowns(v, b.start, b.end, today), ...serviceDue(v, b.start, b.end, today))
    // A van run the day before can be right; one that shares no day with its phase was left behind when the phase moved.
    if (b.phase && !shared(b, b.phase).length) warn.push(`Not on its phase's days, which are now ${spanLabel(b.phase)}.`)
    b.problems = [...bad.map((text) => ({ tone: 'bad' as const, text })), ...warn.map((text) => ({ tone: 'warn' as const, text }))]
    if (!b.driverId) b.problems.push({ tone: 'quiet', text: 'No driver chosen yet.' })
  }

  const byJob = new Map<string, BookingView[]>()
  for (const b of all) byJob.set(b.projectId, [...(byJob.get(b.projectId) ?? []), b])
  const allVehicles = [...views.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  const kept = allVehicles.filter((v) => !v.archived)

  return {
    vehicles: kept,
    all: allVehicles,
    get: (id) => views.get(id),
    bookings: all,
    ofJob: (id) => byJob.get(id) ?? [],
    clashesWith: (vehicleId, start, end, except) =>
      (views.get(vehicleId)?.bookings ?? [])
        .filter((o) => o.id !== except)
        .map((o) => ({ booking: o, days: shared({ start, end }, o.road) }))
        .filter((c) => c.days.length > 0),
    reminders: checkReminders(kept, today),
    withFaults: kept.filter((v) => v.faults.some((f) => !f.closedAt)),
    toCheck: kept.filter((v) => v.documents.some(toCheck)),
    from,
    roadOf,
  }
}

/**
 * What someone is down to drive from today on, soonest first, on jobs going ahead or pencilled in (user flows of
 * 24 November 2026, gap 5): as their own page on the server lists them (server/src/vehicles/drives.ts), so Home › Me,
 * their page in Crew and their link say one thing.
 */
export function drivesOf(vehicles: VehiclesView, personId: string, today: string): Drive[] {
  return vehicles.bookings
    .filter((b) => b.driverId === personId && b.hold !== 'none' && b.road.end >= today)
    .map((b) => ({
      id: b.id,
      vehicle: b.vehicle ? vehicleName(b.vehicle) : 'A vehicle',
      job: b.job?.name ?? 'A job',
      jobId: b.projectId,
      start: b.start,
      end: b.end,
      awayFrom: b.road.start,
      awayTo: b.road.end,
      times: roadTimes(b.road, b),
      pencilled: b.hold !== 'held',
    }))
}
