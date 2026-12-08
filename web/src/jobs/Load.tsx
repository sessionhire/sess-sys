import { dayLabel, kgWords, loadOf, plural, shownName, type JobView, type LoadLine, type ModelView, type OneWeighs, type View } from '@sh/shared'
import { Fold } from '../Fold.tsx'
import { Heading } from '../Icon.tsx'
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

/**
 * A job's load weight (ADR 0251), on the tab where its vans are booked: what
 * its kit weighs on the day the most of it is out, and which products have no
 * weight, so the figure is never read as the whole load when it isn't.
 */
export function LoadCard({ job, view }: { job: JobView; view: View }) {
  const today = useToday()
  const kit = view.kit.byJob.get(job.id) ?? []
  const models = new Map(kit.flatMap((l) => (l.model ? [[l.modelId, l.model] as const] : [])))
  const lines: LoadLine[] = kit.map((l) => ({ modelId: l.modelId, qty: l.qty, span: l.span }))
  const load = loadOf(lines, weighsIn(models, view.racks))
  if (!load) return null
  const none = load.missing > 0 && load.kg === 0
  return (
    <section className="card load" aria-label="Load weight">
      <Heading icon="case">Load weight</Heading>
      {none ? (
        <p>None of this job's kit has a weight on the stock list yet, so its load can't be worked out.</p>
      ) : (
        <p className="load-figure">
          <b>{load.missing ? `At least ${kgWords(load.kg)}` : kgWords(load.kg)}</b>
          {load.day ? `, on ${dayLabel(load.day, today)}, when the most of its kit is out at once` : ''}
          {load.missing ? `: ${plural(load.missing, 'thing')} on it ${load.missing === 1 ? 'has' : 'have'} no weight.` : '.'}
        </p>
      )}
      <p className="hint">
        {load.missing
          ? 'Add a weight to each product below, under Change details on its page, and the load counts it.'
          : `Every one of its ${plural(load.things, 'thing')} is weighed, from the weights on the stock list.`}
      </p>
      {load.unweighed.length > 0 && (
        <Fold label={`${plural(load.unweighed.length, 'product')} with no weight`}>
          <ul className="load-unweighed">
            {load.unweighed.map((u) => (
              <li key={u.modelId}>
                <a href={productHref(u.modelId)}>{u.name}</a>{' '}
                <span className="muted">
                  {u.missing === u.qty ? `× ${u.qty}` : `${plural(u.missing, 'thing')} in ${u.qty === 1 ? 'it' : `${u.qty} of them`} not weighed`}
                </span>
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </section>
  )
}
