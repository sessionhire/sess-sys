import {
  dayLabel,
  kgWords,
  loadOf,
  plural,
  runNamed,
  shownName,
  vanFitWords,
  vanRuns,
  vehicleName,
  type JobView,
  type Load,
  type LoadLine,
  type ModelView,
  type OneWeighs,
  type Unweighed,
  type VanRun,
  type View,
  numberTyped,
} from '@sh/shared'
import { useState, type FormEvent } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { Fold } from '../Fold.tsx'
import { Heading } from '../Icon.tsx'
import { useAccess } from '../role.ts'
import { client } from '../sync.ts'
import { useToday } from '../view.ts'

const productHref = (id: string) => `#stock/product/${encodeURIComponent(id)}`

/** What one of a product weighs, as the job's load counts it: a rack with what's built into it (ADR 0074), as its own page says. */
export function weighsIn(models: ReadonlyMap<string, ModelView>, racks: View['racks']) {
  return (modelId: string): OneWeighs | undefined => {
    const m = models.get(modelId)
    if (!m) return undefined
    const name = shownName(m) ?? m.name
    const rack = m.isRack ? racks.of(m.id) : undefined
    if (rack) return { name, kg: rack.layout.weightKg, missing: rack.layout.weightMissing }
    return { name, kg: m.weightKg ?? 0, missing: m.weightKg === null ? 1 : 0 }
  }
}

/** A job's kit lines as the load weighs them, with what one of each weighs. */
function jobLines(view: Pick<View, 'kit' | 'racks'>, jobId: string) {
  const kit = view.kit.byJob.get(jobId) ?? []
  const models = new Map(kit.flatMap((l) => (l.model ? [[l.modelId, l.model] as const] : [])))
  const lines: LoadLine[] = kit.map((l) => ({ modelId: l.modelId, qty: l.qty, span: l.span }))
  return { lines, weighs: weighsIn(models, view.racks) }
}

/** A job's load (ADR 0251), from its kit lines and the stock list; undefined with no kit. */
export function jobLoad(view: Pick<View, 'kit' | 'racks'>, jobId: string): Load | undefined {
  const { lines, weighs } = jobLines(view, jobId)
  return loadOf(lines, weighs)
}

/**
 * The job's load against the vans booked on it, day by day (ADR 0369): each
 * run with the kit that rides it. From today on when `from` is given, as the
 * pick list wants it.
 */
export function jobVanRuns(view: Pick<View, 'kit' | 'racks' | 'vehicles'>, jobId: string, from?: string): VanRun[] {
  const { lines, weighs } = jobLines(view, jobId)
  const booked = view.vehicles
    .ofJob(jobId)
    .filter((b) => b.vehicle && (!from || b.end >= from))
    .map((b) => ({ vehicleId: b.vehicleId, name: vehicleName(b.vehicle!), payloadKg: b.vehicle!.payloadKg, days: b.days }))
  return vanRuns(lines, weighs, booked)
}

/** How kit is matched to vans, said when a job has more than one run (ADR 0369). */
export const RIDES = 'Kit goes out with the vans booked on or just before its first day, and comes back with those booked on or just after its last.'

/** "At least 180 kg" while some of it has no weight, "180 kg" once it's all weighed. */
export const loadKg = (load: Load) => (load.missing ? `At least ${kgWords(load.kg)}` : kgWords(load.kg))

/**
 * A job's load weight (ADR 0251), on the tab where its vans are booked: what
 * its kit weighs on the day the most of it is out, what rides with the vans
 * booked each day against what they carry (ADR 0369), and which products have
 * no weight, so the figure is never read as the whole load when it isn't.
 * Those who keep the stock list weigh them here, a product at a time.
 */
export function LoadCard({ job, view }: { job: JobView; view: View }) {
  const today = useToday()
  const mayWeigh = useAccess().can('stock')
  const load = jobLoad(view, job.id)
  if (!load) return null
  const none = load.missing > 0 && load.kg === 0
  const runs = none ? [] : jobVanRuns(view, job.id)
  const named = runs.map((run) => runNamed(run, runs, load, today))
  return (
    <section className="card load" aria-label="Load weight">
      <Heading icon="case">Load weight</Heading>
      {none ? (
        <p>None of this job's kit has a weight on the stock list yet, so its load can't be worked out.</p>
      ) : (
        <p className="load-figure">
          <b>{loadKg(load)}</b>
          {load.day ? `, on ${dayLabel(load.day, today)}, when the most of its kit is out at once` : ''}
          {load.missing ? `: ${plural(load.missing, 'thing')} on it ${load.missing === 1 ? 'has' : 'have'} no weight.` : '.'}
        </p>
      )}
      {runs.map(({ fit, load: rides, days }, i) => (
        <p key={days[0]} className={`load-fit${fit.kind === 'over' ? ' warn' : ''}`}>
          {vanFitWords(fit, rides, named[i])}
          {fit.kind === 'unknown' && (
            <>
              {' '}
              Add {fit.noPayload.length === 1 ? 'it' : 'them'} on{' '}
              {fit.noPayload.map((v, i) => (
                <span key={v.vehicleId}>
                  {i > 0 && (i === fit.noPayload.length - 1 ? ' and ' : ', ')}
                  <a href={`#stock/vehicles/${encodeURIComponent(v.vehicleId)}`}>{fit.noPayload.length === 1 ? 'its page' : v.name}</a>
                </span>
              ))}
              , under Change details.
            </>
          )}
        </p>
      ))}
      {named.some(Boolean) && <p className="hint">{RIDES}</p>}
      <p className="hint">
        {load.missing
          ? mayWeigh
            ? 'Weigh one of each product below and type it in, and the load counts it.'
            : 'Once each product below has a weight on the stock list, the load counts it.'
          : `Every one of its ${plural(load.things, 'thing')} is weighed, from the weights on the stock list.`}{' '}
        Each is its own weight, without the case it travels in.
      </p>
      {load.unweighed.length > 0 && (
        <Fold label={`${plural(load.unweighed.length, 'product')} with no weight`}>
          <ul className="load-unweighed">
            {load.unweighed.map((u) => (
              <Unweighed key={u.modelId} u={u} mayWeigh={mayWeigh && !view.racks.of(u.modelId)} />
            ))}
          </ul>
        </Fold>
      )}
    </section>
  )
}

/** The most one thing can weigh, as the stock list takes it. */
const MOST_KG = 5000

/** A product with no weight, and a box to give it one where it's the product's own (a rack's is its parts', on its page). */
function Unweighed({ u, mayWeigh }: { u: Unweighed; mayWeigh: boolean }) {
  const [kg, setKg] = useState('')
  const { run, error, refuse } = useAct()
  const save = (e: FormEvent) => {
    e.preventDefault()
    const n = numberTyped(kg)
    if (!kg.trim() || !Number.isFinite(n) || n <= 0 || n > MOST_KG)
      return refuse(`The weight of one, in kilos, such as 12.5, up to ${MOST_KG.toLocaleString('en-IE')}.`)
    void run(() => client.mutate('model.update', { id: u.modelId, weightKg: n }))
  }
  return (
    <li>
      <span>
        <a href={productHref(u.modelId)}>{u.name}</a>{' '}
        <span className="muted">
          {u.missing === u.qty ? `× ${u.qty}` : `${plural(u.missing, 'thing')} in ${u.qty === 1 ? 'it' : `${u.qty} of them`} not weighed`}
        </span>
      </span>
      {mayWeigh && (
        <form className="load-weigh" onSubmit={save} aria-label={`Weight of ${u.name}`}>
          <label>
            <span className="sr-only">Weight of one {u.name}, in kg</span>
            <input inputMode="decimal" autoComplete="off" placeholder="kg" value={kg} onChange={(e) => setKg(e.target.value)} />
          </label>
          <button type="submit">Save</button>
          <Refusal error={error} />
        </form>
      )}
    </li>
  )
}
