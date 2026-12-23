import {
  dayAndTime,
  deliveredTo,
  kindOf,
  oneLine,
  driverRefusal,
  driverUnknowns,
  firstName,
  newId,
  offRoadOn,
  roadWords,
  driveWords,
  spanLabel,
  STOPPED,
  vehicleName,
  vehicleRefusal,
  type BookingView,
  type JobView,
  type PersonView,
  type VehicleView,
  type View,
  NOT_YOURS,
  MAX_DRIVE_MINUTES,
} from '@sh/shared'
import { useState, type FormEvent } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { Empty } from '../Empty.tsx'
import { Fold } from '../Fold.tsx'
import { Heading } from '../Icon.tsx'
import { useAccess } from '../role.ts'
import { Pending } from '../StatusPill.tsx'
import { vehicleHref } from '../stock/Vehicles.tsx'
import '../stock/vehicles.css'
import { client } from '../sync.ts'
import { useToday } from '../view.ts'

/**
 * A job's vehicles (ADR 0047): which van goes, on which days, and who
 * drives it, for a gig or an errand alike. Each booking says what's wrong
 * with it in words, worst first: a check run out, another job on the same
 * van that day, the van off the road, a driver with no licence or one not
 * recorded. A road check run out or a driver who can't drive is refused
 * here before anything is sent, as the server would; a clash or a day off
 * the road asks first, and is booked anyway if the office says so. Booking
 * is done on the job's page, under its Next dock, so the form's submit is
 * plain: the dock holds the page's one filled red (ADR 0104; UX sweep,
 * 6 November 2026, move 1).
 */

export function VansCard({ job, view }: { job: JobView; view: View }) {
  const bookings = view.vehicles.ofJob(job.id)
  const mayBook = useAccess().can('kit')
  const stopped = STOPPED.includes(job.status)
  return (
    <section className="card vans" aria-label="Vehicles">
      <Heading icon="van">Vehicles</Heading>
      {stopped && bookings.length > 0 && <p className="hint">This job is {job.status}, so its vehicles are free for other jobs.</p>}
      <HireRun job={job} />
      {/* A role without a button is told who books them, not told to (UX sweep, 6 November 2026, move 4). */}
      {bookings.length === 0 && <Empty>{mayBook ? 'Book a van for the job, or for one phase of it, with a driver from the crew.' : `No vans booked yet. ${NOT_YOURS.vans}`}</Empty>}
      {bookings.map((b) => (
        <Booking key={b.id} b={b} job={job} view={view} mayBook={mayBook} />
      ))}
      {mayBook &&
        !stopped &&
        (view.vehicles.vehicles.length === 0 ? (
          <p className="hint">
            No vehicles yet: add them on <a href="#stock/vehicles">Stock › Vehicles</a>.
          </p>
        ) : !job.span ? (
          <p className="empty">Add a phase first, so the van has days.</p>
        ) : (
          <Fold label="Book a vehicle">
            <BookingForm job={job} view={view} />
          </Fold>
        ))}
    </section>
  )
}

/**
 * How a dry hire is handed over, said where its van is booked (user flows of 24 November 2026, gap 1): a delivery says
 * where to, by when and when it's brought back, so the van is booked for those two runs; a collection says the client
 * comes for it, so no van is the usual answer.
 */
function HireRun({ job }: { job: JobView }) {
  if (kindOf(job) !== 'hire' || !job.span || STOPPED.includes(job.status)) return null
  const d = deliveredTo(job)
  if (!d)
    return (
      <p className="hint">
        The client collects this hire on {dayAndTime(job.span.start, job.hire?.outTime)} and returns it {dayAndTime(job.span.end, job.hire?.backTime)}, so it needs no van of ours.
      </p>
    )
  const where = oneLine(d.address)
  return (
    <p className="hint">
      <b>We deliver this hire</b>
      {where ? ` to ${where}` : ''}: there by {dayAndTime(job.span.start, d.outTime)}, brought back {dayAndTime(job.span.end, d.backTime)}.{' '}
      {job.span.start === job.span.end ? 'Book the van for the day.' : 'Book a van for the day it goes and again for the day it comes back, so it’s free in between.'}
      {!where && ' The delivery address isn’t said yet: add it under Change details.'}
    </p>
  )
}

function Booking({ b, job, view, mayBook }: { b: BookingView; job: JobView; view: View; mayBook: boolean }) {
  const [doing, setDoing] = useState<'edit' | 'remove'>()
  const { run, error } = useAct()
  const name = b.vehicle ? vehicleName(b.vehicle) : 'A vehicle since removed'
  return (
    <article className="van-line">
      <div>
        {b.vehicle ? (
          <a href={vehicleHref(b.vehicle.id)}>
            <b>{name}</b>
          </a>
        ) : (
          <b>{name}</b>
        )}{' '}
        <Pending pending={b.pending} />
        <p>
          {b.phaseId ? (b.phase?.name ?? 'A phase since removed') : 'Whole job'} · {spanLabel(b)}
          {b.driver ? ` · ${b.driver.name} driving` : ''}
        </p>
        {/* Out on the road (ADR 0179): when it leaves the warehouse and is back, and the drive each way. */}
        <p className="van-road">{roadWords(b.road).join(' · ')}</p>
        {b.notes && <p>{b.notes}</p>}
      </div>
      {b.problems.map((p) => (
        <p key={p.text} className={`van-state ${p.tone}`}>
          {p.text}
        </p>
      ))}
      <Refusal error={error} />
      {doing === 'edit' && <BookingForm job={job} view={view} booking={b} onDone={() => setDoing(undefined)} />}
      {doing === 'remove' && (
        <Confirm
          question={`Take ${b.vehicle?.name ?? 'this vehicle'} off ${job.name}? It's free for other jobs on those days again.`}
          yes="Take it off"
          loss
          onYes={() => {
            setDoing(undefined)
            void run(() => client.mutate('vehicleBooking.remove', { id: b.id }))
          }}
          onNo={() => setDoing(undefined)}
        />
      )}
      {mayBook && !doing && (
        <div className="actions">
          <button type="button" className="link quiet" onClick={() => setDoing('edit')}>
            Change
          </button>
          <button type="button" className="link quiet" onClick={() => setDoing('remove')}>
            Remove
          </button>
        </div>
      )}
    </article>
  )
}

/** "Big Van (241-XX-101): on Harbour Lights then" for a choice that clashes, so the clash is seen while choosing. */
function vehicleChoice(v: VehicleView, start: string, end: string, today: string, view: View, except?: string): { label: string; refused: string | null } {
  const refused = vehicleRefusal(v, start, end, today)
  if (refused) return { label: `${vehicleName(v)}: can't be booked then`, refused }
  const clash = view.vehicles.clashesWith(v.id, start, end, except).find((c) => c.booking.end >= today)
  if (clash) return { label: `${vehicleName(v)}: on ${clash.booking.job?.name ?? 'another job'} then`, refused: null }
  if (offRoadOn(v, start, end, today)) return { label: `${vehicleName(v)}: off the road then`, refused: null }
  return { label: vehicleName(v), refused: null }
}

/** Who can drive these days, grouped: licence in date, licence not recorded, and those who can't, shown but not chosen. */
function driverGroups(people: readonly PersonView[], start: string, end: string, today: string) {
  const ok: PersonView[] = []
  const unknown: PersonView[] = []
  const no: { p: PersonView; why: string }[] = []
  for (const p of people) {
    if (p.archived) continue
    const refused = driverRefusal(p, start, end, today)
    if (refused) no.push({ p, why: refused })
    else if (driverUnknowns(p, start, end, today).length) unknown.push(p)
    else ok.push(p)
  }
  return { ok, unknown, no }
}

/** Book a vehicle on the job, or change a booking: the whole job or a phase, its days, the driver and a note. */
function BookingForm({ job, view, booking, onDone }: { job: JobView; view: View; booking?: BookingView; onDone?: () => void }) {
  const today = useToday()
  const spanOf = (phaseId: string) => (phaseId ? job.phases.find((p) => p.id === phaseId) : job.span) ?? job.span ?? { start: today, end: today }
  const [blank] = useState(() => {
    const span = spanOf('')
    // A delivery is two runs, out and back: the first booking starts on the day it goes, the next on the day it comes back.
    const run = deliveredTo(job) && job.span ? (view.vehicles.ofJob(job.id).some((b) => b.start === job.span!.start) ? job.span.end : job.span.start) : undefined
    return { vehicleId: '', phaseId: '', start: run ?? span.start, end: run ?? span.end, driverId: '', notes: '', driveMinutes: '', arriveBy: '', leaveAt: '' }
  })
  const { f, setF, overtaken, seen } = useBoxes(
    'vehicleBooking.update',
    booking
      ? {
          vehicleId: booking.vehicleId,
          phaseId: booking.phaseId ?? '',
          start: booking.start,
          end: booking.end,
          driverId: booking.driverId ?? '',
          notes: booking.notes,
          driveMinutes: booking.driveMinutes != null ? String(booking.driveMinutes) : '',
          arriveBy: booking.arriveBy ?? '',
          leaveAt: booking.leaveAt ?? '',
        }
      : blank,
    {
      says: {
        vehicleId: (id) => view.vehicles.get(id)?.name,
        phaseId: (id) => job.phases.find((p) => p.id === id)?.name,
        driverId: (id) => view.crew.people.find((p) => p.id === id)?.name,
      },
    }
  )
  const [asking, setAsking] = useState('')
  const { run, error, refuse } = useAct()
  const vehicles = view.vehicles.vehicles
  const drivers = driverGroups(view.crew.people, f.start, f.end, today)
  const fitted = f.start && f.end && f.start <= f.end
  const typedDrive = f.driveMinutes.trim() === '' ? null : Number(f.driveMinutes)
  const driveOk = typedDrive === null || (Number.isInteger(typedDrive) && typedDrive >= 0 && typedDrive <= MAX_DRIVE_MINUTES)
  // The road as it would be (ADR 0179): the days it's away, which is what a clash is checked against.
  const road = view.vehicles.roadOf({
    vehicleId: f.vehicleId,
    projectId: job.id,
    phaseId: f.phaseId || null,
    start: f.start,
    end: fitted ? f.end : f.start,
    driveMinutes: driveOk ? typedDrive : null,
    arriveBy: f.arriveBy || null,
    leaveAt: f.leaveAt || null,
  })
  const toAddress = road.place === 'address'
  // What the map makes the drive, for the field's example, whatever's typed over it.
  const mapRoad = view.vehicles.roadOf({ vehicleId: f.vehicleId, projectId: job.id, phaseId: f.phaseId || null, start: f.start, end: f.start, driveMinutes: null, arriveBy: null, leaveAt: null })

  const send = (override: boolean) => {
    setAsking('')
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    const fields = {
      vehicleId: f.vehicleId,
      phaseId: f.phaseId || null,
      start: f.start,
      end: f.end,
      driverId: f.driverId || null,
      notes: f.notes.trim(),
      driveMinutes: typedDrive,
      arriveBy: f.arriveBy || null,
      leaveAt: f.leaveAt || null,
    }
    const sent = booking
      ? run(() => {
          const changed = Object.fromEntries(Object.entries(fields).filter(([k, v]) => (booking[k as keyof typeof fields] ?? null) !== v))
          if (!Object.keys(changed).length) return Promise.resolve()
          return client.mutate('vehicleBooking.update', { id: booking.id, ...changed, ...(override ? { override } : {}) }, seen)
        })
      : run(() => client.mutate('vehicleBooking.add', { id: newId(), projectId: job.id, ...fields, override }))
    void sent.then((ok) => {
      if (!ok) return
      if (onDone) onDone()
      else {
        // A delivery's run out booked, the form moves on to the day it comes back.
        const backRun = deliveredTo(job) && job.span && f.start === job.span.start && f.end === f.start && job.span.end !== f.start ? job.span.end : undefined
        setF({ ...f, ...(backRun ? { start: backRun, end: backRun } : {}), vehicleId: '', driverId: '', notes: '', driveMinutes: '', arriveBy: '', leaveAt: '' })
      }
    })
  }

  const save = (e: FormEvent) => {
    e.preventDefault()
    const v = view.vehicles.get(f.vehicleId)
    if (!v) return refuse('Choose a vehicle.')
    if (!fitted) return refuse('The booking ends before it starts.')
    if (!driveOk) return refuse(`The drive each way is a whole number of minutes, up to ${MAX_DRIVE_MINUTES}, such as 165 for 2 h 45.`)
    const theirs = overtaken()
    refuse(theirs)
    if (theirs) return
    // The law first: refused here as the server would, with the fix.
    const moved = !booking || booking.vehicleId !== f.vehicleId || booking.start !== f.start || booking.end !== f.end || booking.road.start !== road.start || booking.road.end !== road.end
    const refused = moved ? vehicleRefusal(v, f.start, f.end, today) : null
    if (refused) return refuse(refused)
    const driver = f.driverId ? view.crew.people.find((p) => p.id === f.driverId) : undefined
    if (driver && (moved || booking?.driverId !== f.driverId)) {
      const no = driverRefusal(driver, f.start, f.end, today)
      if (no) return refuse(no)
    }
    // The office's judgement next: another job on it, or a day off the road, asks before booking anyway.
    if (moved) {
      const clash = view.vehicles.clashesWith(v.id, road.start, road.end, booking?.id).find((c) => c.booking.road.end >= today)
      if (clash)
        return setAsking(
          `${vehicleName(v)} is already on ${clash.booking.job?.name ?? 'another job'} on ${spanLabel({ start: clash.days[0]!, end: clash.days.at(-1)! })}. Book it anyway to have it on both?`
        )
      if (offRoadOn(v, f.start, f.end, today)) return setAsking(`${v.name} is off the road then. Book it anyway, if it will be back in time?`)
    }
    send(false)
  }

  return (
    <form className="grid-form" onSubmit={save} aria-label={booking ? `Change the booking of ${booking.vehicle?.name ?? 'this vehicle'}` : 'Book a vehicle'}>
      <label className="wide">
        Vehicle
        <select value={f.vehicleId} onChange={(e) => setF({ ...f, vehicleId: e.target.value })} required>
          <option value="">Choose…</option>
          {vehicles.map((v) => {
            const c = fitted ? vehicleChoice(v, f.start, f.end, today, view, booking?.id) : { label: vehicleName(v), refused: null }
            return (
              <option key={v.id} value={v.id}>
                {c.label}
              </option>
            )
          })}
        </select>
      </label>
      <label className="wide">
        For
        <select
          value={f.phaseId}
          onChange={(e) => {
            const span = spanOf(e.target.value)
            setF({ ...f, phaseId: e.target.value, start: span.start, end: span.end })
          }}
        >
          <option value="">Whole job{job.span ? ` · ${spanLabel(job.span)}` : ''}</option>
          {job.phases.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {spanLabel(p)}
            </option>
          ))}
        </select>
      </label>
      <div className="pair">
        <label>
          From <input type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} required />
        </label>
        <label>
          To <input type="date" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} required />
        </label>
      </div>
      {/* Out on the road (ADR 0179): when it's due and when it leaves, and the drive if the map's is wrong. */}
      <div className="pair">
        <label>
          {toAddress ? 'At the address by' : 'At the venue by'} <input type="time" value={f.arriveBy} onChange={(e) => setF({ ...f, arriveBy: e.target.value })} />
          <small>
            On its first day.{' '}
            {road.arriveFrom === 'crew'
              ? `Blank: the crew’s call, ${road.arriveBy}.`
              : road.arriveFrom === 'hire'
                ? `Blank: the hire’s time that day, ${road.arriveBy}.`
                : toAddress
                  ? 'Blank: the hire’s time that day, once it has one.'
                  : 'Blank: the crew’s call, once they have one.'}
          </small>
        </label>
        <label>
          {toAddress ? 'Leaves the address' : 'Leaves the venue'} <input type="time" value={f.leaveAt} onChange={(e) => setF({ ...f, leaveAt: e.target.value })} />
          <small>On its last day, once it’s {toAddress ? 'unloaded or loaded' : 'loaded'}.</small>
        </label>
      </div>
      <label className="wide">
        Drive each way, in minutes
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={MAX_DRIVE_MINUTES}
          step={5}
          value={f.driveMinutes}
          onChange={(e) => setF({ ...f, driveMinutes: e.target.value })}
          placeholder={mapRoad.minutes !== null ? String(mapRoad.minutes) : 'e.g. 165'}
        />
        <small>
          {mapRoad.minutes !== null
            ? `From the map: about ${driveWords(mapRoad.minutes)} (${mapRoad.km} km)${view.vehicles.from.set ? '' : ', measured from Dublin city centre until the warehouse is on the map'}. Type the real drive if you know it.`
            : toAddress
              ? 'The delivery address isn’t on the map, so the drive can’t be worked out: type it, or find the address under Change details.'
              : 'The venue isn’t on the map, so the drive can’t be worked out: type it, or put the venue on the map.'}
        </small>
      </label>
      {f.vehicleId && fitted && driveOk && road.minutes !== null && (
        <p className="van-road hint wide" aria-live="polite">
          {roadWords(road).join(' · ')}
        </p>
      )}
      <label className="wide">
        Driver
        <select value={f.driverId} onChange={(e) => setF({ ...f, driverId: e.target.value })}>
          <option value="">Not chosen yet</option>
          {drivers.ok.length > 0 && (
            <optgroup label="Driving licence in date">
              {drivers.ok.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          )}
          {drivers.unknown.length > 0 && (
            <optgroup label="Licence not recorded: check first">
              {drivers.unknown.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          )}
          {drivers.no.length > 0 && (
            <optgroup label="Can't drive then">
              {drivers.no.map(({ p }) => (
                <option key={p.id} value={p.id} disabled={p.id !== booking?.driverId}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      <label className="wide">
        Notes <input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="e.g. Collect the decks from Murt's on the way" />
      </label>
      {f.driverId && drivers.unknown.some((p) => p.id === f.driverId) && (
        <p className="van-state warn wide">
          {firstName(drivers.unknown.find((p) => p.id === f.driverId)!)}'s driving licence isn't recorded: check it before the job.
        </p>
      )}
      <Refusal error={error} className="wide" />
      {asking ? (
        <Confirm className="wide" question={asking} yes="Book anyway" no="Don't book it" onYes={() => send(true)} onNo={() => setAsking('')} />
      ) : (
        <div className="actions wide">
          <button type="submit">
            {booking ? 'Save booking' : 'Book vehicle'}
          </button>
          {onDone && (
            <button type="button" className="link quiet" onClick={onDone}>
              Cancel
            </button>
          )}
        </div>
      )}
    </form>
  )
}
