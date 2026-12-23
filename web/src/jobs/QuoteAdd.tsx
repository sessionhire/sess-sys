import { lineCents, money, behindRows, withDaysOf, type LineBehind, type JobChanges, type LineExtra, RATE_UNIT, type Package, FUEL_PRICE_FRESH_DAYS, type Extras, VEHICLE_KIND_LABELS, type Delivery, type JobView, type DeliveryBy, DELIVERY_BY, DELIVERY_BY_LABELS, DELIVERY_GROUP, type DeliveryTrips, DELIVERY_TRIPS, DELIVERY_TRIPS_LABELS, DELIVERY_OFTEN_LABELS, FLAT_FEE, type KitToQuote, type QuoteLine, ADDED_AT_PICK, notChargedNote, plural } from '@sh/shared'
import { useId, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { AdminWords } from '../AdminWords.tsx'
import { Refusal, useAct } from '../act.tsx'
import { useAccess } from '../role.ts'
import { client } from '../sync.ts'
import { Icon } from '../Icon.tsx'
import { toDraft, type LineDraft } from './lineDraft.ts'
import { UnitBox } from './QuoteLine.tsx'

/**
 * What's added to a draft quote beside its kit and crew (ADR 0042, ADR
 * 0086): the crew's travel, subsistence and accommodation (ADR 0156), transport, a package, crew, and
 * what's changed on the job since.
 */

/** Days since a day, for how old the fuel price is. */
const daysSince = (from: string, today: string) => Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000)

/** The ids the two worked-out rows open under, beside the lines' own, so one row is open at a time. */
export const TRAVEL_ROW = 'extra:travel'
export const TRAVEL_GROUP = 'Travel and subsistence'
export const ACCOMMODATION_ROW = 'extra:accommodation'

/**
 * The heading of a worked-out group (travel and subsistence, delivery and collection) that folds it, as the quote's other
 * groups' headings do (Colly, 8 December 2026): its name, and when folded how many lines it charges and what they come to.
 */
function FoldHead(p: { name: string; shut: boolean; onFold: (shut: boolean) => void; count: number; cents: number }) {
  return (
    <div className="group-head">
      <h3 className="group">
        <button type="button" className="fold" aria-expanded={!p.shut} onClick={() => p.onFold(!p.shut)}>
          {p.name}
          {p.shut && <small> {p.count ? `${plural(p.count, 'line')} · ${money(p.cents)}` : 'Nothing charged'}</small>}
        </button>
      </h3>
    </div>
  )
}
export const DELIVERY_ROW = 'extra:delivery'

/**
 * Delivery and collection (ADR 0183, ADR 0201), worked out by the quote as travel is. The quote says No delivery, Van or
 * Truck (Colly, 26 November 2026). A van is the km from the warehouse at Admin's prices; a truck is priced for each job,
 * so its price is typed here. Opening the row says where it goes and how it was measured; the address or venue itself is
 * the job's, changed under Change details.
 */
export function DeliveryRow(p: {
  delivery: Delivery
  job: Pick<JobView, 'id' | 'hire'>
  open: string | undefined
  setOpen: (id: string | undefined) => void
  setBy: (by: DeliveryBy) => void
  setTrips: (t: DeliveryTrips) => void
  /** Delivered and collected on each day of the job, or once (Colly, 10 December 2026). */
  setEachDay: (b: boolean) => void
  truck: string
  setTruck: (s: string) => void
  truckProblem: string | undefined
  onLeaveTruck: () => void
  /** Folded to its heading, as the quote's other groups fold. */
  shut: boolean
  onFold: (shut: boolean) => void
}) {
  const { delivery } = p
  const d = delivery.line
  const shown = p.open === DELIVERY_ROW
  const where = delivery.to === 'address' ? p.job.hire?.address?.trim() : undefined
  const name = useId()
  const tripsName = useId()
  const oftenName = useId()
  const truckId = useId()
  const pick = (by: DeliveryBy) => {
    p.setBy(by)
    // A truck has no price until one is typed, so its box opens with it.
    p.setOpen(by === 'truck' ? DELIVERY_ROW : by === 'none' ? undefined : p.open)
  }
  const what = d ? d.what : delivery.by === 'truck' ? 'Truck' : FLAT_FEE
  return (
    <section className={`quote-group quote-extras${p.shut ? ' folded' : ''}`} role="group" aria-label={DELIVERY_GROUP}>
      <FoldHead name={DELIVERY_GROUP} shut={p.shut} onFold={p.onFold} count={d ? 1 : 0} cents={d ? lineCents(d) : 0} />
      {!p.shut && (
      <>
      <fieldset className="delivery-q">
        <legend>How it goes</legend>
        <div className="choices delivery-by">
          {DELIVERY_BY.map((by) => (
            <label key={by} className="signal">
              <input type="radio" name={name} checked={delivery.by === by} onChange={() => pick(by)} />
              <span>
                <b>{DELIVERY_BY_LABELS[by]}</b>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {delivery.by !== 'none' && (
        <fieldset className="delivery-q">
          <legend>Which way</legend>
          <div className="choices delivery-by">
            {DELIVERY_TRIPS.map((t) => (
              <label key={t} className="signal">
                <input type="radio" name={tripsName} checked={delivery.trips === t} onChange={() => p.setTrips(t)} />
                <span>
                  <b>{DELIVERY_TRIPS_LABELS[t]}</b>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {delivery.by !== 'none' && (
        <fieldset className="delivery-q">
          <legend>How often</legend>
          <div className="choices delivery-by">
            {([false, true] as const).map((each) => (
              <label key={String(each)} className="signal">
                <input type="radio" name={oftenName} checked={delivery.eachDay === each} onChange={() => p.setEachDay(each)} />
                <span>
                  <b>{DELIVERY_OFTEN_LABELS[each ? 'daily' : 'once']}</b>
                  {each && (
                    <small>
                      {delivery.days} {delivery.days === 1 ? 'day' : 'days'}
                    </small>
                  )}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {delivery.by !== 'none' && (
        <div className={`quote-line-row extra${shown ? ' open' : ''}`}>
          <button type="button" className="quote-line-shut" aria-expanded={shown} aria-label={`${what}: ${delivery.by === 'truck' ? 'its price' : 'where it goes'}`} onClick={() => p.setOpen(shown ? undefined : DELIVERY_ROW)}>
            <span className="what">{what}</span>
            <span className="how">{d ? delivery.how : (delivery.none?.replace(/: .*$/, '.') ?? '')}</span>
            <span className="amount">{d ? money(lineCents(d)) : '–'}</span>
            <Icon name="edit" className="opener" />
          </button>
          {shown && (
            <div className="quote-line extra-open">
              {delivery.by === 'truck' && (
                <label className="field extra-km">
                  The truck's price
                  <UnitBox unit="€" before>
                    <input
                      inputMode="decimal"
                      value={p.truck}
                      onChange={(e) => p.setTruck(e.target.value)}
                      onBlur={p.onLeaveTruck}
                      aria-label={delivery.eachDay ? "The truck's price for a day, before VAT" : "The truck's price for this job, before VAT"}
                      aria-invalid={p.truckProblem ? true : undefined}
                      aria-describedby={p.truckProblem ? truckId : undefined}
                      autoFocus
                    />
                  </UnitBox>
                  {p.truckProblem ? (
                    <small className="error" id={truckId}>
                      {p.truckProblem}
                    </small>
                  ) : (
                    <small>
                      {delivery.eachDay
                        ? "Trucks are priced for each job: a day's trips as they're asked for, before VAT."
                        : "Trucks are priced for each job: the trip as it's asked for, before VAT."}
                    </small>
                  )}
                </label>
              )}
              {where && <p className="lines">Delivered to {where}</p>}
              <p className="hint">
                {delivery.km !== null
                  ? `About ${delivery.km} km by road from ${delivery.fromWarehouse ? 'the warehouse' : 'Dublin city centre, until the warehouse is on the map in Admin › Company'}, as the vans' drives are measured.`
                  : ''}{' '}
                <a href={`#jobs/${encodeURIComponent(p.job.id)}`}>{delivery.to === 'address' ? 'Change the delivery address' : 'Change the venue'} under Change details</a>.
              </p>
            </div>
          )}
        </div>
      )}
      {delivery.none?.includes('Admin ›') && (
        <p className="hint">
          <AdminWords>{`Set the van's price in ${delivery.none.slice(delivery.none.indexOf('Admin ›'))}`}</AdminWords>
        </p>
      )}
      </>
      )}
    </section>
  )
}

/**
 * The crew's travel and subsistence (ADR 0086), worked out by the quote, as two rows like any line: the line each comes
 * to, or why there isn't one. Pressing a row opens the one thing the office says about this job for it: the distance,
 * if the map's is wrong, and whether the job puts the crew up. Subsistence has its switch on the row itself (ADR 0223).
 */
export function TravelAndSubsistence(p: {
  extras: Extras
  /** Subsistence switched off on this quote (ADR 0223), kept under its first name. */
  meals: boolean
  setMeals: (b: boolean) => void
  rooms: boolean
  setRooms: (b: boolean) => void
  km: string
  setKm: (s: string) => void
  kmProblem: string | undefined
  onLeaveKm: () => void
  fuelSetOn: string | null
  today: string
  open: string | undefined
  setOpen: (id: string | undefined) => void
  /** Folded to its heading, as the quote's other groups fold. */
  shut: boolean
  onFold: (shut: boolean) => void
}) {
  const { travel, subsistence, accommodation, lines } = p.extras
  const kmId = useId()
  const subId = useId()
  const line = (extra: LineExtra) => lines.find((l) => l.extra === extra)
  const t = line('travel')
  const s = line('subsistence')
  const a = line('accommodation')
  // What's waiting on a figure in Admin: the per diem, and the room price on a job the crew would stay over for.
  const wants = [!s && subsistence.none, !a && accommodation.far && accommodation.none].filter((w): w is string => !!w && w.includes('Admin ›'))
  const old = t && p.fuelSetOn && daysSince(p.fuelSetOn, p.today) > FUEL_PRICE_FRESH_DAYS
  const row = (id: string, what: string, how: string, amount: string, label: string, body: ReactNode) => {
    const open = p.open === id
    return (
      <div className={`quote-line-row extra${open ? ' open' : ''}`}>
        <button type="button" className="quote-line-shut" aria-expanded={open} aria-label={label} onClick={() => p.setOpen(open ? undefined : id)}>
          <span className="what">{what}</span>
          <span className="how">{how}</span>
          <span className="amount">{amount}</span>
          <Icon name="edit" className="opener" />
        </button>
        {open && <div className="quote-line extra-open">{body}</div>}
      </div>
    )
  }
  return (
    <section className={`quote-group quote-extras${p.shut ? ' folded' : ''}`} role="group" aria-label={TRAVEL_GROUP}>
      <FoldHead name={TRAVEL_GROUP} shut={p.shut} onFold={p.onFold} count={lines.length} cents={lines.reduce((c, l) => c + lineCents(l), 0)} />
      {!p.shut && (
      <>
      {row(
        TRAVEL_ROW,
        t ? t.what : 'No travel',
        t ? `${t.qty} × ${money(t.unitCents)}, a car's fuel there and back${accommodation.stay ? ', once each as they stay over' : ''}` : (travel.none ?? ''),
        t ? money(lineCents(t)) : '–',
        `${t ? t.what : 'No travel'}: change the distance`,
        <label className="field extra-km">
          Distance each way
          <UnitBox unit="km">
            <input
              inputMode="numeric"
              value={p.km}
              onChange={(e) => p.setKm(e.target.value)}
              onBlur={p.onLeaveKm}
              placeholder={travel.from === 'none' ? '' : String(travel.km)}
              aria-label="Distance each way from Dublin city centre, km"
              aria-invalid={p.kmProblem ? true : undefined}
              aria-describedby={p.kmProblem ? kmId : undefined}
              autoFocus
            />
          </UnitBox>
          {p.kmProblem ? (
            <small className="error" id={kmId}>
              {p.kmProblem}
            </small>
          ) : (
            <small>{p.km.trim() ? 'As typed. Clear it to take it from the map again.' : travel.from === 'map' ? "From the map. Type the real distance if it's out." : 'From Dublin city centre to the venue.'}</small>
          )}
        </label>
      )}
      {old && <p className="kit-note warn-line">The fuel price was set {daysSince(p.fuelSetOn!, p.today)} days ago. Check it in <a href="#admin/company/travel">Admin › Company</a>.</p>}
      {/* Subsistence is switched on or off on its row (ADR 0223), seen and changed without opening anything: off takes its
          line off the quote and the printed copy. The switch is the row, so its name says what it charges or why not. */}
      <div className="quote-line-row extra">
        <label className="quote-line-shut switched">
          <span className="what">{s ? s.what : 'Crew subsistence'}</span>
          <span className="how" id={subId}>{s ? `${s.qty} × ${money(s.unitCents)} a day` : (subsistence.none?.replace(/: .*$/, '.') ?? '')}</span>
          <span className="amount">{s ? money(lineCents(s)) : '–'}</span>
          <input type="checkbox" role="switch" aria-label="Charge crew subsistence" aria-describedby={subId} checked={!p.meals} onChange={(e) => p.setMeals(!e.target.checked)} />
        </label>
      </div>
      {/* The crew's rooms (ADR 0156): only on a job far enough that they'd stay over, so a job near home doesn't say so. */}
      {(a || accommodation.far) &&
        row(
          ACCOMMODATION_ROW,
          a ? a.what : 'No accommodation',
          a ? `${a.qty} × ${money(a.unitCents)} a night` : (accommodation.none?.replace(/: .*$/, '.') ?? ''),
          a ? money(lineCents(a)) : '–',
          `${a ? a.what : 'No accommodation'}: say if the job puts the crew up`,
          <label className="signal">
            <input type="checkbox" role="switch" checked={p.rooms} onChange={(e) => p.setRooms(e.target.checked)} />
            <span>
              <b>Accommodation provided</b>
              <small>{p.rooms ? 'The job puts the crew up, so no accommodation is charged.' : 'On if the job puts the crew up.'}</small>
            </span>
          </label>
        )}
      {/* The way to the per diem and the room price, as a link, said once: the rows above are buttons, so they can't hold one. */}
      {wants.length > 0 && (
        <p className="hint">
          <AdminWords>{wants.length === 1 ? setWhere(wants[0]!) : `Set the per diem and the room price in ${wants[0]!.slice(wants[0]!.indexOf('Admin ›'))}`}</AdminWords>
        </p>
      )}
      </>
      )}
    </section>
  )
}

/** "No per diem set yet: set it in Admin › …" → "Set it in Admin › …": the way there, without saying again what's missing. */
const setWhere = (none: string) => {
  const rest = none.slice(none.indexOf(': ') + 2)
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}

/** "Van and driver", "Luton": how a vehicle reads on a quote. */
export const transportWords = (kind: keyof typeof VEHICLE_KIND_LABELS, driver: boolean) => `${kind === 'luton' ? 'Luton van' : VEHICLE_KIND_LABELS[kind]}${driver ? ' and driver' : ''}`

/** Transport to add (ADR 0089): one of the vans booked on the job, or transport typed. */
export function AddTransport({ vans, onAdd, onCancel }: { vans: { id: string; what: string; name: string }[]; onAdd: (what: string, ref: string | null) => void; onCancel: () => void }) {
  const [chosen, setChosen] = useState(vans[0]?.id ?? '')
  const van = vans.find((v) => v.id === chosen)
  const hint = useId()
  return (
    <div className="adding">
      <label className="field">
        Transport to add
        <select value={chosen} onChange={(e) => setChosen(e.target.value)} aria-describedby={hint} autoFocus>
          {vans.map((v) => (
            <option key={v.id} value={v.id}>
              {v.what}: {v.name}
            </option>
          ))}
          <option value="">Transport, typed</option>
        </select>
      </label>
      <small className="adding-hint" id={hint}>
        Charged once. What it costs us goes beside it, not printed.
      </small>
      <button type="button" onClick={() => onAdd(van ? van.what : 'Transport', van ? van.id : null)}>
        Add
      </button>
      <button type="button" className="link quiet" onClick={onCancel}>
        Cancel
      </button>
    </div>
  )
}

/** A package from the price list to add (ADR 0087). */
export function AddPackage({ packages, onAdd, onCancel }: { packages: readonly Package[]; onAdd: (id: string) => void; onCancel: () => void }) {
  const [chosen, setChosen] = useState(packages[0]?.id ?? '')
  const p = packages.find((x) => x.id === chosen)
  const hint = useId()
  return (
    <div className="adding">
      <label className="field">
        Package to add
        <select value={chosen} onChange={(e) => setChosen(e.target.value)} aria-describedby={hint} autoFocus>
          {packages.map((x) => (
            <option key={x.id} value={x.id}>
              {x.dayCents ? `${x.name}, ${money(x.dayCents)} a ${RATE_UNIT[x.rate ?? 'daily']}` : x.name}
            </option>
          ))}
        </select>
      </label>
      <small className="adding-hint" id={hint}>
        {p?.dayCents
          ? "At its price, with the kit it holds listed under it, each to change for this job."
          : "Its kit, each at the price list's price, listed under its name to change for this job."}
      </small>
      <button type="button" onClick={() => onAdd(chosen)} disabled={!chosen}>
        Add
      </button>
      <button type="button" className="link quiet" onClick={onCancel}>
        Cancel
      </button>
    </div>
  )
}

/** A crew role to add: one already priced or asked for, or one typed. */
export function AddCrew({ roles, onAdd, onCancel }: { roles: readonly string[]; onAdd: (role: string, count: number) => void; onCancel: () => void }) {
  const [typed, setTyped] = useState('')
  // How many of the role (research/quoting.md, feature 1), so two riggers is one line added, not one line and a change.
  const [count, setCount] = useState('1')
  const listId = useId()
  const hint = useId()
  const n = Number(count)
  const countOk = Number.isInteger(n) && n >= 1 && n <= 10_000
  const add = () => typed.trim() && countOk && onAdd(typed.trim().replace(/\s+/g, ' '), n)
  const enter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      add()
    }
  }
  return (
    <div className="adding adding-crew">
      <label className="field count">
        How many
        <input
          inputMode="numeric"
          value={count}
          onChange={(e) => setCount(e.target.value)}
          onFocus={(e) => e.target.select()}
          onKeyDown={enter}
          aria-invalid={!countOk}
          aria-describedby={hint}
        />
      </label>
      <label className="field">
        Crew role to add
        <input list={listId} value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={enter} placeholder="Audio tech" maxLength={100} aria-describedby={hint} autoFocus />
      </label>
      {/* Under both boxes, not inside one: a line under the role pushed How many out of line with it (Colly, 12 November 2026). */}
      <small className={countOk ? 'adding-hint' : 'adding-hint error'} id={hint}>
        {countOk ? "Priced from the price list, for the job's days." : 'How many is a whole number from 1 to 10,000.'}
      </small>
      <datalist id={listId}>
        {roles.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
      <button type="button" onClick={add} disabled={!typed.trim() || !countOk}>
        Add
      </button>
      <button type="button" className="link quiet" onClick={onCancel}>
        Cancel
      </button>
    </div>
  )
}

/**
 * The job's kit and crew since the quote was built from them: what's new on the job, what's gone, and how many have
 * changed, to take in with one press. "Leave as is" hides these until the job changes again, on this device.
 */
/**
 * A line of kit or crew new on the job since the quote, in a list of what's changed. Kit the warehouse added at the pick
 * list (Colly, 3 December 2026) says so, with why, and those who may change kit can leave it off the quote: spares, say,
 * that the client doesn't pay for. Putting it on is the list's own Update the quote, or Amend quote once it has gone.
 */
/** What's new on the job with kit added at the pick list first, as it's the office's to decide on. */
export function pickFirst(added: readonly QuoteLine[], kit: readonly KitToQuote[]): QuoteLine[] {
  const atPick = (l: QuoteLine) => (kit.some((k) => k.id === l.ref && k.atPick !== undefined) ? 0 : 1)
  return [...added].sort((a, b) => atPick(a) - atPick(b))
}

export function NewOnJob({ line, kit }: { line: QuoteLine; kit: readonly KitToQuote[] }) {
  const why = kit.find((k) => k.id === line.ref)?.atPick
  const mayKit = useAccess().can('kit')
  const { run, error } = useAct()
  return (
    <li>
      New on the job: {line.qty} × {line.what}
      {why !== undefined && (
        <>
          {' · '}
          <span className="at-pick">added at the pick list{why ? `: ${why}` : ''}</span>
          {mayKit && (
            <>
              {' '}
              <button
                type="button"
                className="link"
                onClick={() => void run(() => client.mutate('kit.update', { id: line.ref!, notes: notChargedNote(why ? `${ADDED_AT_PICK}: ${why}` : ADDED_AT_PICK) }))}
              >
                Leave it off the quote
              </button>
            </>
          )}
          <Refusal error={error} />
        </>
      )}
    </li>
  )
}

/** What "Leave as is" left, on this device, so a card stays hidden until what it lists changes again. */
function useLeft(storeKey: string) {
  const [left, setLeft] = useState(() => {
    try {
      return localStorage.getItem(storeKey)
    } catch {
      return null
    }
  })
  const leave = (print: string) => {
    setLeft(print)
    try {
      localStorage.setItem(storeKey, print)
    } catch {
      // Only for this visit, then.
    }
  }
  return [left, leave] as const
}

/**
 * Crew the quote asks for more of than the job does: most often the office raising the numbers on the quote, which isn't
 * the job changing. "Update the quote" took the job's numbers back over them (Colly, 15 December 2026), so these are
 * offered the other way first: the job asks for as many as the quote charges for. Nobody is asked until they're offered.
 */
export function MoreCrewCard({ more, quoteId, onTake }: { more: JobChanges['changed']; quoteId: string; onTake: (next: (ls: LineDraft[]) => LineDraft[]) => void }) {
  const mayCrew = useAccess().can('crew')
  const { run, error } = useAct()
  const [busy, setBusy] = useState(false)
  const print = JSON.stringify(more.map((c) => [c.line.id, c.line.qty, c.qty]))
  const [left, leave] = useLeft(`sh.quoteMoreCrew.${quoteId}`)
  if (more.length === 0 || left === print) return null
  const toJob = async () => {
    setBusy(true)
    await run(async () => {
      for (const c of more) await client.mutate('call.update', { id: c.line.ref!, needed: c.line.qty })
    })
    setBusy(false)
  }
  const jobsNumbers = () => onTake((ls) => ls.map((l) => {
    const c = more.find((x) => x.line.id === l.id)
    return c ? { ...l, qty: String(c.qty) } : l
  }))
  return (
    <section className="job-changes attention" aria-label="More crew on the quote than the job">
      <p>
        <b>This quote has more crew than the job asks for.</b>
      </p>
      <ul>
        {more.map((c) => (
          <li key={c.line.id}>
            {c.line.what}: {c.line.qty} on the quote, {c.qty} on the job
          </li>
        ))}
      </ul>
      {mayCrew && <p className="hint">Adding them asks for more places on the job. Nobody is asked until you offer them.</p>}
      <Refusal error={error} />
      <div className="actions">
        {mayCrew && (
          <button type="button" className="primary" onClick={() => void toJob()} disabled={busy}>
            Add them to the job
          </button>
        )}
        <button type="button" onClick={jobsNumbers} disabled={busy}>
          Use the job's numbers
        </button>
        <button type="button" className="link quiet" onClick={() => leave(print)}>
          Leave as is
        </button>
      </div>
    </section>
  )
}

/** Crew lines the quote charges for more of than the job's call asks for. */
export const moreOnQuote = (changed: JobChanges['changed']) => changed.filter((c) => c.line.kind === 'crew' && c.line.ref && c.line.qty > c.qty)

/**
 * What has changed on the job since a draft was built: kit and crew put on it, changed and gone, and the lines that still have the
 * days it had (ADR 0307). For the card that offers them to the quote, and for the check before it goes. "Leave as is" is this
 * device's, until what's changed changes again.
 */
export function useJobChanged(quoteId: string, all: JobChanges, days: { behind: readonly LineBehind[]; byHand: number }) {
  const more = moreOnQuote(all.changed)
  const changes = { ...all, changed: all.changed.filter((c) => !more.includes(c)) }
  const print = JSON.stringify([
    changes.added.map((l) => l.ref),
    changes.gone.map((l) => l.id),
    changes.changed.map((c) => [c.line.id, c.qty]),
    // Only when there are some, so a card left as it is before it said anything of the days stays left.
    ...(days.behind.length ? [days.behind.map((b) => [b.line.id, b.now])] : []),
  ])
  const [left, leaveAs] = useLeft(`sh.quoteLeft.${quoteId}`)
  return { more, changes, ...days, left: left === print, leave: () => leaveAs(print) }
}
export type JobChanged = ReturnType<typeof useJobChanged>

export function JobChangesCard({ since, quoteId, onTake, kit = [], at }: { since: JobChanged; quoteId: string; onTake: (next: (ls: LineDraft[]) => LineDraft[]) => void; kit?: readonly KitToQuote[]; /** Where the check before the quote goes leads to. */ at?: RefObject<HTMLElement | null> }) {
  return (
    <>
      <MoreCrewCard more={since.more} quoteId={quoteId} onTake={onTake} />
      <JobChangedCard since={since} onTake={onTake} kit={kit} {...(at ? { at } : {})} />
    </>
  )
}

function JobChangedCard({ since, onTake, kit, at }: { since: JobChanged; onTake: (next: (ls: LineDraft[]) => LineDraft[]) => void; kit: readonly KitToQuote[]; at?: RefObject<HTMLElement | null> }) {
  const { added, gone, changed } = since.changes
  const { behind, byHand } = since
  if (added.length + gone.length + changed.length + behind.length === 0 || since.left) return null
  const take = () =>
    onTake((ls) => [
      ...ls
        .filter((l) => !gone.some((g) => g.id === l.id))
        .map((l) => {
          const c = changed.find((x) => x.line.id === l.id)
          const b = behind.find((x) => x.line.id === l.id)
          // Charged by its own rule (ADR 0085) for the days the job has now.
          const now = b && withDaysOf(b.line, b.now)
          return { ...l, ...(c ? { qty: String(c.qty) } : {}), ...(now ? { days: String(now.days), out: String(now.out ?? now.days) } : {}) }
        }),
      ...added.map(toDraft),
    ])
  return (
    <section ref={at} className="job-changes attention" aria-label="The job has changed">
      <p>
        <b>The job has changed since this quote was built.</b>
      </p>
      <ul>
        {behindRows(behind).map((r) => (
          <li key={r.key}>{r.words}</li>
        ))}
        {pickFirst(added, kit).map((l) => (
          <NewOnJob key={l.id} line={l} kit={kit} />
        ))}
        {changed.map((c) => (
          <li key={c.line.id}>
            {c.line.what}: {c.qty} on the job, {c.line.qty} on the quote
          </li>
        ))}
        {gone.map((l) => (
          <li key={l.id}>No longer on the job: {l.what}</li>
        ))}
      </ul>
      {behind.length > 0 && byHand > 0 && (
        <p className="hint">{byHand === 1 ? '1 line has days of its own, and stays as it is.' : `${byHand} lines have days of their own, and stay as they are.`}</p>
      )}
      <div className="actions">
        <button type="button" className="primary" onClick={take}>
          Update the quote
        </button>
        <button type="button" className="link quiet" onClick={since.leave}>
          Leave as is
        </button>
      </div>
    </section>
  )
}
