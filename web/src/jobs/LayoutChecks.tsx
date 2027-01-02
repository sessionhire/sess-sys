import {
  arrayOf,
  HALF_AS_WIDE,
  PLACES_TRIED,
  pointInWords,
  runInWords,
  runsTo,
  RUNS_ARE,
  SEATED,
  seatIn,
  sightlines,
  throughDoors,
  weightsOn,
  WEIGHTS_ARE,
  type LayoutItemView,
  type PlanSettings,
  type Sightline,
  type VenueMarkView,
} from '@sh/shared'
import type { RefObject } from 'react'
import { ShowAll } from '../Fold.tsx'
import { SeatsHear, type Hearing } from './SeatsHear.tsx'
import type { HeardMap, SeatAt } from './venueSound3d.ts'

/**
 * What a job's layout means (ADR 0338), under it: what lands on each rigging point, how far cable goes, what won't fit a
 * door, and what the seats see, with a look from one. Worked out as it's changed, so a problem is seen while it's a drawing.
 * Only what there's something to say about shows, and what's missing to say more is asked for by name.
 *
 * Where the job has line arrays it also says what the seats hear from them (ADR 0347, SeatsHear.tsx).
 */

const m = (n: number) => `${n.toLocaleString('en-IE', { maximumFractionDigits: 1 })} m`
const list = new Intl.ListFormat('en-IE')

function seen(s: Sightline): { said: string; warn: string[] } {
  const warn: string[] = []
  if (s.aside >= 90) warn.push('Some of these seats are beside or behind it, and can’t see it.')
  else if (s.aside > HALF_AS_WIDE) warn.push(`From the far side it’s ${Math.round(s.aside)}° off straight on, so it looks less than half as wide.`)
  if (s.hidden >= 0.1) warn.push(`Straight behind another head, the back row loses the bottom ${m(s.hidden)} of it. Its bottom edge would clear them ${m(Math.ceil(s.clears * 10) / 10)} up.`)
  for (const b of s.blocked) warn.push(`${b.name} hides some of it from ${b.from} of ${PLACES_TRIED} places tried in the block.`)
  return { said: `${m(Math.round(s.near))} to ${m(Math.round(s.far))} away`, warn }
}

/** The second card's name, the same whichever of the two it holds, so "On this screen" names it once. */
const SEATS_CARD = 'What the seats see and hear'

export function LayoutChecks({
  settings,
  marks,
  items,
  onSit,
  hearing,
  onHearing,
  onHeard,
  seatTapped,
  hidden = false,
}: {
  settings: PlanSettings
  marks: readonly VenueMarkView[]
  items: readonly LayoutItemView[]
  /** Shows it from a seat. */
  onSit: (from: [number, number, number], at: [number, number, number]) => void
  /** What of the seats' sound is being looked at, kept by the plan while the layout is changed. */
  hearing: Hearing
  onHearing: (next: Hearing) => void
  /** Draws what the seats hear over them on the plan, or takes it off. */
  onHeard: (map: HeardMap | undefined) => void
  /** A seat pressed on the plan while that's drawn. */
  seatTapped: RefObject<((at: SeatAt) => void) | undefined>
  /** Out of sight while something else is being placed on the plan. */
  hidden?: boolean
}) {
  if (!items.length) return null
  const weights = weightsOn(settings, marks, items)
  const hung = items.some((i) => i.hung)
  const runs = runsTo(settings, marks, items)
  const doors = throughDoors(marks, items)
  const views = sightlines(settings, items)
  const seats = items.filter((i) => i.kind === 'seats')
  const stuck = doors.doors.filter((d) => d.never.length || d.turned.length)
  const arrays = items.some((i) => arrayOf(i))
  if (!hung && !runs.power.length && !runs.signal.length && !runs.noPower && !(doors.tried && doors.doors.length) && !seats.length && !arrays) return null
  const over = weights.points.filter((p) => p.is === 'over')
  const cable = runs.power.length > 0 || runs.signal.length > 0 || runs.noPower
  const through = doors.tried > 0 && doors.doors.length > 0
  // Two cards (audit of 1 January 2027): what the building has to carry, reach and let through, then what the people in it see and hear.
  return (
    <>
      {(hung || cable || through) && (
    <section className="card venue-marks layout-checks" aria-label="Checks on this layout" hidden={hidden}>
      <h2>Checks on this layout</h2>
      {hung && (
        <div className="venue-marks-kind">
          <h3 className="group">On the rigging points</h3>
          {over.length > 0 && <p className="alert">{over.length === 1 ? `${over[0]!.name} has more on it than it holds.` : `${list.format(over.map((p) => p.name))} have more on them than they hold.`}</p>}
          <ShowAll items={weights.points} limit={8} what="points">
            {(shown) => (
              <ul>
                {shown.map((p) => (
                  <li key={p.id} className="row">
                    <div>
                      <b>{p.name}</b> {p.is === 'over' && <span className="pill bad">Over</span>}
                      <p>{pointInWords(p)}</p>
                      <p className="hint">
                        {[
                          `Holding ${list.format(p.holds)}`,
                          p.unweighed.length > 0 && `no weight given for ${list.format(p.unweighed)}`,
                          ...p.partly,
                          p.limitKg !== null && p.source && `limit from ${p.source}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </ShowAll>
          {weights.tips.length > 0 && <p className="warn-line">{list.format(weights.tips)} wouldn’t hang level: the middle isn’t between the points.</p>}
          {weights.off.map((o) => (
            <p key={o.name} className="warn-line">
              {`${list.format(o.points)} ${o.points.length === 1 ? 'isn’t' : 'aren’t'} over ${o.name}, so its weight is shared out evenly here.`}
            </p>
          ))}
          {weights.loose.length > 0 && <p className="hint">{`Not in these, as no points are picked for ${weights.loose.length === 1 ? 'it' : 'them'}: ${list.format(weights.loose)}.`}</p>}
          {weights.points.length > 0 && <p className="hint">{WEIGHTS_ARE}</p>}
        </div>
      )}
      {cable && (
        <div className="venue-marks-kind">
          <h3 className="group">Cable</h3>
          {runs.noPower && <p className="hint">Mark the building’s power on its 3D plan to see how far each thing is from it.</p>}
          {(['power', 'signal'] as const).map(
            (k) =>
              runs[k].length > 0 && (
                <ShowAll key={k} items={runs[k]} limit={6} what={`${k} runs`}>
                  {(shown) => (
                    <ul aria-label={k === 'power' ? 'Power' : 'Signal'}>
                      {shown.map((r) => (
                        <li key={r.id} className="row">
                          <div>
                            <b>{`${k === 'power' ? 'Power' : 'Signal'} to ${r.to}`}</b>
                            <p>{runInWords(r)}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </ShowAll>
              )
          )}
          {(runs.power.length > 0 || runs.signal.length > 0) && <p className="hint">{RUNS_ARE}</p>}
        </div>
      )}
      {through && (
        <div className="venue-marks-kind">
          <h3 className="group">Through the doors</h3>
          {stuck.length === 0 ? (
            <p>{doors.tried === 1 ? 'It goes through every door that’s measured.' : `All ${doors.tried} go through every door that’s measured.`}</p>
          ) : (
            <ul>
              {stuck.map((d) => (
                <li key={d.id} className="row">
                  <div>
                    <b>{d.name}</b>
                    <p>{`${m(d.wide)} wide, ${m(d.high)} high`}</p>
                    {d.never.length > 0 && <p className="warn-line">{`Too small for ${list.format(d.never)}, any way round.`}</p>}
                    {d.turned.length > 0 && <p>{`Only on ${d.turned.length === 1 ? 'its' : 'their'} side: ${list.format(d.turned)}.`}</p>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="hint">
            {`Going by the sizes here of speakers, projectors and anything else. Screens, truss, stage and seats come in parts. Cases are bigger than what’s in them.${doors.unmeasured.length ? ` Not measured yet: ${list.format(doors.unmeasured)}.` : ''}`}
          </p>
        </div>
      )}
    </section>
      )}
      {(seats.length > 0 || arrays) && (
    <section className="card venue-marks layout-checks" aria-label={SEATS_CARD} hidden={hidden}>
      <h2>{SEATS_CARD}</h2>
      {seats.length > 0 && (
        <div className="venue-marks-kind">
          <h3 className="group">What the seats see</h3>
          <ul>
            {seats.map((s) => (
              <li key={s.id} className="row">
                <div>
                  <b>{s.name}</b>
                  {views
                    .filter((v) => v.seatsId === s.id)
                    .map((v) => {
                      const { said, warn } = seen(v)
                      return (
                        <div key={v.screen}>
                          <p>{`${v.screen}: ${said}`}</p>
                          {warn.map((w) => (
                            <p key={w} className="warn-line">
                              {w}
                            </p>
                          ))}
                        </div>
                      )
                    })}
                </div>
                <div className="actions">
                  {(['back', 'front'] as const).map((row) => (
                    <button
                      key={row}
                      type="button"
                      aria-label={`See it from the ${row} row of ${s.name}`}
                      onClick={() => {
                        const seat = seatIn(settings, items, s.id, row)
                        if (seat) onSit(seat.from, seat.at)
                      }}
                    >
                      {row === 'back' ? 'From the back row' : 'From the front row'}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          <p className="hint">{`Sitting down, eyes ${m(SEATED.eye)} up, rows ${m(SEATED.row)} apart, on a flat floor or stepping up evenly where a block rises towards the back. Pillars and balconies aren’t counted: look from a seat to see them.`}</p>
        </div>
      )}
      {arrays && <SeatsHear settings={settings} items={items} view={hearing} onView={onHearing} onMap={onHeard} tapped={seatTapped} />}
    </section>
      )}
    </>
  )
}
