import {
  aimsSaid,
  allSaid,
  bandNamed,
  blockSaid,
  earsOver,
  HEARD_IS,
  HEARD_OURS,
  heardIn,
  heardNotes,
  heardTable,
  pinSaid,
  quietestSeat,
  seatSaid,
  soundOf,
  type Heard,
  type HeardAsk,
  type LayoutItemView,
  type PlanSettings,
} from '@sh/shared'
import { useEffect, useMemo, useState, type RefObject } from 'react'
import { heardFor } from './venueSound.ts'
import type { HeardMap, SeatAt } from './venueSound3d.ts'

/**
 * What the seats hear from a job's line arrays (ADR 0344), among the checks on its layout: how far under the loudest seat
 * each block's seats are, band by band, and how even they are among themselves. All of it is in words and a table, so
 * it's read with no colour and no 3D; the same can be drawn over the seats on the plan, where a tap on one says it in full.
 *
 * Our own sum, and it says so each time, with what it leaves out. A family of boxes is worked out on its own: nothing
 * here says how loud one maker's box is against another's.
 */

/** What's being looked at, which stays as it was while something in the layout is changed. */
export interface Hearing {
  shown: boolean
  /** Which band, counted from 0. */
  band: number
  /** Which family of boxes, where the layout has more than one. */
  box?: string | undefined
}
/** High first: it's where an array's angles show. */
export const HEARING: Hearing = { shown: false, band: 2 }

export function SeatsHear({
  settings,
  items,
  view,
  onView,
  onMap,
  tapped,
}: {
  settings: PlanSettings
  items: readonly LayoutItemView[]
  view: Hearing
  onView: (next: Hearing) => void
  /** Draws it over the seats on the plan, or takes it off. */
  onMap: (map: HeardMap | undefined) => void
  /** A seat pressed on the plan while it's drawn there. */
  tapped: RefObject<((at: SeatAt) => void) | undefined>
}) {
  const sound = useMemo(() => soundOf(settings, items), [settings, items])
  const group = sound.groups.find((g) => g.box === view.box) ?? sound.groups[0]
  // The question as text, so it's asked again only when something in it changes.
  const key = group && sound.seats.length ? JSON.stringify({ arrays: group.arrays, seats: sound.seats } satisfies HeardAsk) : ''
  const [got, setGot] = useState<{ key: string; heard: Heard | null }>()
  useEffect(() => {
    if (!key) return
    let live = true
    const { answer, stop } = heardFor(JSON.parse(key) as HeardAsk)
    answer.then(
      (heard) => live && setGot({ key, heard }),
      () => live && setGot({ key, heard: null }),
    )
    return () => {
      live = false
      stop()
    }
  }, [key])
  // Arrays that play to none of the seats, which is said before a figure can be read as cover.
  const clear = useMemo(() => (group ? aimsSaid(group.arrays, sound.seats) : []), [group, sound.seats])
  // Nothing yet while it's worked out, and null where it couldn't be.
  const heard = got?.key === key ? got.heard : undefined
  const band = heard ? Math.min(view.band, heard.bands.length - 1) : view.band

  // The seat that's said in full: one pressed on the plan, and until then the quietest there is.
  const [pressed, setPressed] = useState<{ key: string; at: SeatAt }>()
  useEffect(() => {
    tapped.current = (at) => setPressed({ key, at })
    return () => {
      tapped.current = undefined
    }
  })
  const mine = pressed?.key === key ? pressed.at : undefined
  const at = heard ? (mine ?? quietestSeat(heard, band) ?? undefined) : undefined
  const block = at && heard?.blocks.find((b) => b.id === at.block)
  const seat = at && sound.seats.find((s) => s.id === at.block)
  const say = heard && at && block && seat ? `${mine ? '' : 'The quietest seat: '}${seatSaid(heard, seat, block, at.ix, at.iz)}` : ''
  const title = heard && group ? `${bandNamed(heard.bands[band]!)}, from the ${group.name}` : ''

  useEffect(() => {
    if (!view.shown || !heard || !group) return onMap(undefined)
    const i = at && block ? (at.iz * block.nx + at.ix) * 3 : -1
    const ears = seat && i >= 0 ? earsOver(seat, heard.step).points : undefined
    onMap({
      seats: sound.seats,
      heard,
      band,
      picked: at,
      pressed: !!mine,
      title,
      say,
      pin: ears && block ? { label: pinSaid(block.down[band]?.[i / 3] ?? 0), at: [ears[i]!, ears[i + 1]!, ears[i + 2]!] } : undefined,
    })
  }, [view.shown, heard, band, say, title])
  // It goes from the plan with the check.
  useEffect(() => () => onMap(undefined), [onMap])

  if (!group) return null
  return (
    <div className="venue-marks-kind heard">
      <h3 className="group">What the seats hear</h3>
      {sound.groups.length > 1 && (
        <div className="filters" role="group" aria-label="From which boxes">
          {sound.groups.map((g) => (
            <button key={g.box} type="button" aria-pressed={g.box === group.box} onClick={() => onView({ ...view, box: g.box })}>
              {g.name}
            </button>
          ))}
        </div>
      )}
      {!sound.seats.length ? (
        <p className="hint">{`Put the seats in to see what they hear from the ${group.name}.`}</p>
      ) : heard === null ? (
        <p className="hint">This couldn’t be worked out here.</p>
      ) : !heard ? (
        <p className="hint" aria-live="polite">
          Working it out…
        </p>
      ) : (
        <>
          {/* Before any figure of it, so none is read as a design. */}
          <p className="hint">{HEARD_OURS}</p>
          {clear.map((line) => (
            <p key={line} className="warn-line">
              {line}
            </p>
          ))}
          <div className="filters" role="group" aria-label="Which band">
            {heard.bands.map((f, i) => (
              <button key={f} type="button" aria-pressed={i === band} onClick={() => onView({ ...view, band: i })}>
                {bandNamed(f)}
              </button>
            ))}
          </div>
          <p>{allSaid(heard, band)}</p>
          <ul>
            {heardIn(heard, sound.seats, band).map((b, i) => {
              const { said, warn } = blockSaid(b, heard.blocks[i]!)
              return (
                <li key={b.id} className="row">
                  <div>
                    <b>{b.name}</b>
                    <p>{said}</p>
                    {warn && <p className="warn-line">{warn}</p>}
                  </div>
                </li>
              )
            })}
          </ul>
          {/* Among the filters for how one that's on looks: it's a switch, and says so by being filled. */}
          <div className="filters">
            <button type="button" aria-pressed={view.shown} onClick={() => onView({ ...view, shown: !view.shown })}>
              Show on the plan
            </button>
          </div>
          <details className="heard-table">
            <summary>Show as table</summary>
            {heard.blocks.map((b) => {
              const of = sound.seats.find((s) => s.id === b.id)
              if (!of) return null
              const t = heardTable(heard, of, b)
              return (
                <table key={b.id}>
                  <caption>{t.caption}</caption>
                  <thead>
                    <tr>
                      {t.head.map((h) => (
                        <th key={h} scope="col">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {t.rows.map((r) => (
                      <tr key={r.from}>
                        <th scope="row">{r.from}</th>
                        {r.cells.map((c, n) => (
                          <td key={n}>{c}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            })}
          </details>
          <p className="hint">{HEARD_IS}</p>
          <p className="hint">{heardNotes(sound, group, heard.step).join(' ')}</p>
        </>
      )}
    </div>
  )
}
