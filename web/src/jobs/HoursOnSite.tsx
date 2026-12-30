import {
  callTimeOn,
  addDays,
  againstPlan,
  dayLabel,
  daysLabel,
  hoursShort,
  irishClock,
  LONG_DAY_HOURS,
  minutesOnSite,
  type CallView,
  type JobView,
  type OfferView,
  type SiteTimeView,
  type View,
} from '@sh/shared'
import { useState } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { Fold, ShowAll } from '../Fold.tsx'
import { Heading } from '../Icon.tsx'
import { useAccess } from '../role.ts'
import { SavedLine } from '../stock/common.tsx'
import { StatusPill } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { useToday } from '../view.ts'

/**
 * Hours on site (ADR 0284): when each booked person got there and left, on each day of the job that has come. One job:
 * know how long the crew were really on site, so a long day is seen and a late start or an overrun is on the record
 * before anyone has to remember it. The person stamps their own as it happens, with one press each (Default Effect: the
 * time is now unless they change it); the office and heads fill in or put right anyone's. A day over twelve hours is
 * amber, as is a start after the call time; a finish after the planned one is said quietly. Nothing here contacts anyone.
 */

/** "20 min" under an hour, "1 h 15" over it. */
const span = (minutes: number) => (minutes < 60 ? `${minutes} min` : hoursShort(minutes))

interface Booking {
  offer: OfferView
  call: CallView
  day: string
}

/** The job's confirmed bookings on days that have come, latest day first; whose and which call. */
function bookingsOf(view: View, job: JobView, today: string): Booking[] {
  const out: Booking[] = []
  for (const call of view.crew.calls) {
    if (call.projectId !== job.id || call.status !== 'open') continue
    for (const offer of call.offers) {
      if (offer.status !== 'confirmed') continue
      for (const day of offer.days) if (day <= today) out.push({ offer, call, day })
    }
  }
  return out.sort((a, b) => b.day.localeCompare(a.day) || (a.offer.person?.name ?? '').localeCompare(b.offer.person?.name ?? ''))
}

/** Whether the card is on the job at all: once someone booked on it has a day that has come, that this reader can say or see. */
export function showsHoursOnSite(view: View, job: JobView, today: string, mayAll: boolean, personId: string | null | undefined): boolean {
  return bookingsOf(view, job, today).some((b) => mayAll || b.offer.personId === personId)
}

export function HoursOnSiteCard({ view, job }: { view: View; job: JobView }) {
  const today = useToday()
  const access = useAccess()
  const mayAll = access.can('crew')
  const mine = (b: Booking) => !!access.personId && b.offer.personId === access.personId
  const bookings = bookingsOf(view, job, today).filter((b) => mayAll || mine(b))
  if (bookings.length === 0) return null
  const days = [...new Set(bookings.map((b) => b.day))]
  const recent = days.slice(0, 2)
  const older = days.slice(2)
  const dayList = (list: string[]) =>
    list.map((day) => (
      <div key={day} className="site-day">
        <h3 className="site-day-head">{day === today ? `Today, ${dayLabel(day)}` : dayLabel(day)}</h3>
        <ul className="site-times">
          {bookings
            .filter((b) => b.day === day)
            .map((b) => (
              <SiteRow
                key={`${b.offer.id}.${day}`}
                booking={b}
                said={view.siteTimes.of(b.offer.id, day)}
                own={mine(b)}
                mayChange={mayAll || mine(b)}
                today={today}
              />
            ))}
        </ul>
      </div>
    ))
  return (
    <section className="card hours-on-site" aria-label="Hours on site">
      <Heading icon="time">Hours on site</Heading>
      <p className="hint">When each person got there and left. {mayAll ? 'Fill in or put right anyone’s.' : 'Say yours as you get there and as you leave.'}</p>
      {dayList(recent)}
      {older.length > 0 && <Fold label={`Earlier days (${older.length})`}>{dayList(older)}</Fold>}
    </section>
  )
}

function SiteRow({
  booking,
  said,
  own,
  mayChange,
  today,
}: {
  booking: Booking
  said: SiteTimeView | undefined
  own: boolean
  mayChange: boolean
  today: string
}) {
  const { offer, call, day } = booking
  const callTime = callTimeOn(call, day)
  const [editing, setEditing] = useState(false)
  const { f, set, overtaken, seen, reset } = useBoxes('siteTime.set', { arrived: said?.arrived ?? '', left: said?.left ?? '' })
  const { arrived, left } = f
  const [saved, setSaved] = useState('')
  const { run, error, refuse } = useAct()
  const name = own ? 'You' : (offer.person?.name ?? 'Someone')
  const minutes = said ? minutesOnSite(said) : undefined
  const plan = said ? againstPlan(said, { callTime, finishTime: call.finishTime ?? null }) : {}
  const long = minutes !== undefined && minutes > LONG_DAY_HOURS * 60

  const send = (a: string | null, l: string | null, words: string, seen?: number) =>
    run(() => client.mutate('siteTime.set', { offerId: offer.id, day, arrived: a, left: l }, seen)).then((ok) => {
      if (!ok) return
      setEditing(false)
      setSaved(words)
    })

  const edit = () => {
    reset()
    setSaved('')
    setEditing(true)
  }

  // The one next thing, for the person on the day: "I'm here", then "Finished".
  const stamp = own && day === today && !editing && (!said?.arrived || !said.left)
  return (
    <li className="site-time">
      <div className="site-time-line">
        <span className="site-who">
          <strong>{name}</strong>{' '}
          <span className="muted">
            {call.role}
            {callTime ? `, call ${callTime}` : ''}
            {call.finishTime ? ` to about ${call.finishTime}` : ''}
          </span>
        </span>
        <span className="site-said">
          {said?.arrived ? `${said.arrived} to ${said.left ?? '…'}` : <span className="muted">Not said</span>}
          {minutes !== undefined && <strong className="site-hours"> · {hoursShort(minutes)}</strong>}
        </span>
        {said?.pending && <StatusPill tone="pending" pending />}
        {!said?.pending && long && <StatusPill tone="pending">Long day</StatusPill>}
        {!said?.pending && plan.late !== undefined && <StatusPill tone="pending">{span(plan.late)} late</StatusPill>}
        {!said?.pending && plan.over !== undefined && <StatusPill tone="confirmed">{span(plan.over)} over</StatusPill>}
      </div>
      {editing ? (
        <form
          className="site-edit"
          onSubmit={(e) => {
            e.preventDefault()
            const theirs = overtaken()
            if (theirs) return refuse(theirs)
            void send(arrived || null, left || null, 'Hours saved.', seen)
          }}
        >
          <label>
            Got there
            <input type="time" value={arrived} onChange={(e) => set({ arrived: e.target.value })} />
          </label>
          <label>
            Left
            <input type="time" value={left} onChange={(e) => set({ left: e.target.value })} />
          </label>
          <div className="actions">
            <button type="submit">Save hours</button>
            <button type="button" className="link quiet" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="actions">
          {stamp && !said?.arrived && (
            <button type="button" className="primary" onClick={() => void send(irishClock(), null, `Got there at ${irishClock()}.`)}>
              I’m here
            </button>
          )}
          {stamp && said?.arrived && !said.left && (
            <button type="button" className="primary" onClick={() => void send(said.arrived, irishClock(), `Finished at ${irishClock()}.`)}>
              Finished
            </button>
          )}
          {mayChange && (
            <button type="button" className="link quiet" onClick={edit}>
              {said?.arrived ? 'Change' : 'Fill in'}
            </button>
          )}
        </div>
      )}
      <Refusal error={error} />
      <SavedLine text={saved} />
    </li>
  )
}

/** How far back Money › Owed looks for freelancers' days on site. */
const LOOK_BACK_DAYS = 45

interface Worked {
  offer: OfferView
  call: CallView
  /** Their days that have come, in the look-back. */
  days: string[]
  said: number
  minutes: number
  long: number
  over: number
}

/**
 * Freelancers' hours on site beside what's owed (user flows of 14 December 2026, finding 7): hours said on a job were
 * kept and shown on the job, and nowhere near where freelancers are paid. With timesheets off, as they are, this is the
 * one place a long day or an overrun is in front of whoever pays them. One row a booking, latest first: hours said, how
 * many of their days are said, and long days and time past the planned finish in amber.
 */
export function FreelancerHours({ view }: { view: View }) {
  const today = useToday()
  const from = addDays(today, -LOOK_BACK_DAYS)
  const rows: Worked[] = []
  for (const call of view.crew.calls) {
    if (call.status !== 'open' || !call.projectId) continue
    for (const offer of call.offers) {
      if (offer.status !== 'confirmed' || offer.person?.kind !== 'freelancer') continue
      const days = offer.days.filter((d) => d <= today && d >= from)
      if (days.length === 0) continue
      const w: Worked = { offer, call, days, said: 0, minutes: 0, long: 0, over: 0 }
      for (const d of days) {
        const t = view.siteTimes.of(offer.id, d)
        const min = t ? minutesOnSite(t) : undefined
        if (!t || min === undefined) continue
        w.said++
        w.minutes += min
        if (min > LONG_DAY_HOURS * 60) w.long++
        w.over += againstPlan(t, { callTime: callTimeOn(call, d), finishTime: call.finishTime ?? null }).over ?? 0
      }
      rows.push(w)
    }
  }
  if (rows.length === 0) return null
  rows.sort((a, b) => (b.days.at(-1) ?? '').localeCompare(a.days.at(-1) ?? '') || (a.offer.person?.name ?? '').localeCompare(b.offer.person?.name ?? ''))
  const row = (w: Worked) => (
    <div key={w.offer.id} className="row ts-row">
      <div>
        <b>{w.offer.person?.name ?? 'Someone'}</b>
        <p>
          <a href={`#jobs/${w.call.projectId}`}>{w.call.project}</a> · {w.call.role} · {daysLabel(w.days)}
        </p>
        {(w.long > 0 || w.over > 0) && (
          <p className="warn-line">
            {[w.long > 0 && `${w.long === 1 ? 'A day' : `${w.long} days`} over ${LONG_DAY_HOURS} hours`, w.over > 0 && `${span(w.over)} past the planned finish`]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
      </div>
      <div className="actions">
        {w.said > 0 ? <span className="amount">{hoursShort(w.minutes)}</span> : <span className="hint">Not said</span>}
        {w.said > 0 && w.said < w.days.length && <span className="hint">{`${w.said} of ${w.days.length} days said`}</span>}
      </div>
    </div>
  )
  return (
    <section className="card timesheets" aria-label="Freelancers' hours on site">
      <Heading icon="time">Freelancers' hours on site</Heading>
      <ShowAll items={rows} limit={5} what="bookings">
        {(list) => list.map(row)}
      </ShowAll>
      <p className="hint">
        Their days in the last {LOOK_BACK_DAYS} days, from Hours on site on each job, so a long day or an overrun is in front of you when you pay them. Put a
        time right on the job.
      </p>
    </section>
  )
}
